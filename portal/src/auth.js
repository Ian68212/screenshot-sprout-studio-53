import crypto from "node:crypto";
import { MAINTENANCE_OWNER_EMAIL, isMaintenanceOwner } from "./maintenance-owner.js";
import bcrypt from "bcryptjs";
import { q, auditar, transaction } from "./db.js";
import { garantirDispositivos, vincularDispositivo, revogarDispositivo } from "./auth-dispositivo.js";
import { ensureAuthSchema } from "./auth-schema.js";
import { pode, MAX_TENTATIVAS, BLOQUEIO_MINUTOS } from "./permissions.js";
import { validarSenhaHostinger, EmailAuthUnavailableError } from "./hostinger-auth.js";

import { sessionPolicy, cookieOptions, shouldRenew, renewSession } from "./session-persistence.js";

export const COOKIE = "rp_sessao";
const POLICY = sessionPolicy();
const MAX_AGE = POLICY.seconds * 1000;
const hash = (t) => crypto.createHash("sha256").update(t).digest("hex");
const dummyHash = "$2a$12$C6UzMDM.H6dfI/f/IKcEe.3dS1MGwu3tUy.CjG3qS7xY9l7N5A0bG";
export const usernameValido = (username) => /^[a-z0-9][a-z0-9._-]{2,63}$/.test(username);
export const senhaValida = (senha) => typeof senha === "string" && [...senha].length >= 12 && Buffer.byteLength(senha) <= 72;
export const mensagemSenha = "Use uma senha de pelo menos 12 caracteres e até 72 bytes.";
export const gerarHash = (senha) => bcrypt.hash(senha, 12);
const bloqueado = (u) => u.bloqueado_ate && new Date(u.bloqueado_ate) > new Date();

export async function login(identificador, senha, ip, validarCaixa = validarSenhaHostinger, dispositivo = null, somenteAdmin = false) {
  await ensureAuthSchema();
  const endereco = identificador.trim().toLowerCase();
  const corporativo = endereco.includes("@");
  if (somenteAdmin && endereco !== MAINTENANCE_OWNER_EMAIL) return null;
  const [u] = await q(corporativo
    ? "SELECT * FROM usuarios WHERE email = ?"
    : "SELECT * FROM usuarios WHERE username = ? AND email IS NULL", [endereco]);
  if (!u?.ativo || bloqueado(u)) {
    if (!corporativo) await bcrypt.compare(senha, dummyHash);
    return null;
  }

  let ok;
  try {
    ok = corporativo
      ? await validarCaixa(u.email, senha)
      : Buffer.byteLength(senha) <= 72 && await bcrypt.compare(senha, u.senha_hash || dummyHash) && !!u.senha_hash;
  } catch (error) {
    if (error instanceof EmailAuthUnavailableError) return { indisponivel: true };
    throw error;
  }

  if (ok && dispositivo) await garantirDispositivos();

  // Validação IMAP/bcrypt fora da transação. A revisão impede que um login
  // concorrente com uma migração ou redefinição emita uma sessão obsoleta.
  return transaction(async execute => {
    const [atual] = await execute("SELECT * FROM usuarios WHERE id=? FOR UPDATE", [u.id]);
    if (!atual?.ativo || bloqueado(atual) || atual.auth_revision !== u.auth_revision) return null;
    if (!ok) {
      const n = atual.tentativas_falhas + 1;
      const limitar = n >= MAX_TENTATIVAS;
      await execute("UPDATE usuarios SET tentativas_falhas=?, bloqueado_ate=? WHERE id=?",
        [limitar ? 0 : n, limitar ? new Date(Date.now() + BLOQUEIO_MINUTOS * 60000) : null, u.id]);
      await auditar(u.id, "login_falhou", "Credenciais recusadas", ip, execute);
      return null;
    }
    if (somenteAdmin && !isMaintenanceOwner({...atual, senha_provisoria: !atual.email && !!atual.senha_provisoria})) return null;
    await execute("UPDATE usuarios SET tentativas_falhas=0, bloqueado_ate=NULL WHERE id=?", [u.id]);
    const token = await criarSessao(u.id, execute);
    if (dispositivo && (atual.email || !atual.senha_provisoria)) await vincularDispositivo(execute, dispositivo, atual, token);
    await auditar(u.id, "login", corporativo ? "Hostinger (IMAP)" : "Senha do portal", ip, execute);
    const usuario = corporativo ? {
      id: atual.id, email: atual.email.trim().toLowerCase(), perfil: atual.perfil,
      setor_id: atual.setor_id, cargo_id: atual.cargo_id, auth_revision: atual.auth_revision,
    } : null;
    return { token, maxAge: MAX_AGE, usuario };
  });
}

async function criarSessao(id, execute) {
  const token = crypto.randomBytes(32).toString("hex");
  await execute("INSERT INTO sessoes (token_hash, usuario_id, expira_em) VALUES (?,?,DATE_ADD(NOW(), INTERVAL ? SECOND))",
    [hash(token), id, POLICY.seconds]);
  return token;
}

export async function criarSessaoDispositivo(id, execute) {
  return { token: await criarSessao(id, execute), maxAge: MAX_AGE };
}

export async function alterarSenha(usuario, token, atual, nova, ip, dispositivo = null) {
  const [u] = await q("SELECT senha_hash, auth_revision FROM usuarios WHERE id=? AND email IS NULL", [usuario.id]);
  if (!u?.senha_hash || !await bcrypt.compare(atual, u.senha_hash)) return null;
  if (await bcrypt.compare(nova, u.senha_hash)) return null;
  const novoHash = await gerarHash(nova);
  if (dispositivo) await garantirDispositivos();
  return transaction(async execute => {
    const [conta] = await execute("SELECT auth_revision, ativo FROM usuarios WHERE id=? FOR UPDATE", [usuario.id]);
    if (!conta?.ativo || conta.auth_revision !== u.auth_revision) return null;
    const [sessao] = await execute("SELECT usuario_id FROM sessoes WHERE token_hash=? AND usuario_id=? AND expira_em>NOW()", [hash(token), usuario.id]);
    if (!sessao) return null;
    await execute("UPDATE usuarios SET senha_hash=?, senha_provisoria=0, auth_revision=auth_revision+1 WHERE id=?", [novoHash, usuario.id]);
    await execute("DELETE FROM sessoes WHERE usuario_id=?", [usuario.id]);
    const novoToken = await criarSessao(usuario.id, execute);
    if (dispositivo) await vincularDispositivo(execute, dispositivo, {
      id: usuario.id, auth_revision: conta.auth_revision + 1,
    }, novoToken);
    await auditar(usuario.id, "alterou_senha_interna", null, ip, execute);
    return { token: novoToken, maxAge: MAX_AGE };
  });
}

export async function logout(token, doApp = false) {
  if (!token) return;
  if (!doApp) {
    await q("DELETE FROM sessoes WHERE token_hash = ?", [hash(token)]);
    return;
  }
  await garantirDispositivos();
  await transaction(async execute => {
    await revogarDispositivo(execute, token);
    await execute("DELETE FROM sessoes WHERE token_hash = ?", [hash(token)]);
  });
}

export async function carregarUsuario(req, res, next) {
  const token = req.cookies?.[COOKIE];
  req.usuario = null;
  if (typeof token === "string" && /^[a-f0-9]{64}$/.test(token)) {
    await ensureAuthSchema();
    const tokenHash = hash(token);
    const selecionar = () => q(
      `SELECT u.id, u.nome, u.email, u.username, u.perfil, u.setor_id, u.cargo_id, u.ativo,
              u.senha_provisoria, s.nome AS setor, c.nome AS cargo,
              TIMESTAMPDIFF(MICROSECOND, NOW(6), x.expira_em)/1000000 AS sessao_restante
         FROM sessoes x JOIN usuarios u ON u.id = x.usuario_id
         LEFT JOIN setores s ON s.id = u.setor_id LEFT JOIN cargos c ON c.id = u.cargo_id
        WHERE x.token_hash = ? AND x.expira_em > NOW()
          AND u.ativo=1 AND (u.bloqueado_ate IS NULL OR u.bloqueado_ate<=NOW())`,
      [tokenHash],
    );
    let [u] = await selecionar();
    // Não reemite o cookie nas rotas que fazem a troca ou revogação de credenciais.
    const rota = (req.originalUrl || req.url || "").split("?")[0].replace(/\/+$/, "");
    const controlaSessao = /\/api\/(?:login|logout|senha|sessao-app\/[^/]+)$/i.test(rota);
    if (u?.ativo && !u.senha_provisoria && !controlaSessao && !req.sessaoRenovada) {
      req.sessaoRenovada = true;
      const renovar = shouldRenew(Number(u.sessao_restante), POLICY);
      if (renovar) {
        await renewSession(q, tokenHash, POLICY);
        [u] = await selecionar();
      }
      // Reemite o mesmo token para sincronizar o vencimento do navegador e WebView,
      // mesmo se outra aba ou cliente nativo já tiver prorrogado o registro.
      if (u?.ativo && (renovar || /\/api\/eu$/i.test(rota))) {
        res.set("Cache-Control", "no-store");
        res.cookie(COOKIE, token, cookieOptions(Math.max(1, Math.floor(Number(u.sessao_restante) * 1000))));
      }
    }
    if (u?.ativo) {
      const { sessao_restante, ...usuario } = u;
      req.usuario = { ...usuario, ativo: true, senha_provisoria: !u.email && !!u.senha_provisoria };
    }
  }
  next();
}

export const exigir = (permissao) => (req, res, next) => {
  if (!req.usuario) return res.status(401).json({ erro: "Não autenticado" });
  if (!pode(req.usuario, permissao)) return res.status(403).json({ erro: "Acesso negado" });
  next();
};

import { Router } from "express";
import { createCipheriv, randomBytes } from "node:crypto";
import { ensureProfilePhotoSchema } from "./profile-photo.js";
import { exigir } from "./auth.js";
import { auditar, q, transaction } from "./db.js";

const router = Router();
router.use(exigir("admin.usuarios"), (_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

let schema;
function prepararTabela() {
  schema ??= q(`CREATE TABLE IF NOT EXISTS uservoz_ramais (
    numero VARCHAR(16) PRIMARY KEY,
    usuario_id BIGINT UNIQUE,
    usuario_sip VARCHAR(190) NOT NULL DEFAULT '',
    senha_sip_cifrada VARCHAR(768),
    ativo TINYINT NOT NULL DEFAULT 0
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`).catch(error => {
    schema = undefined;
    throw error;
  });
  return schema;
}

function chaveTelefonia() {
  const hex = process.env.USERVOZ_CREDENTIAL_KEY || "";
  return /^[0-9a-f]{64}$/i.test(hex) ? Buffer.from(hex, "hex") : null;
}

function cifrarSenha(senha, numero, usuarioSip, chave) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", chave, iv);
  cipher.setAAD(Buffer.from(JSON.stringify([numero, usuarioSip])));
  const texto = Buffer.concat([cipher.update(senha, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), texto]).toString("base64");
}

router.get("/", async (_req, res, next) => {
  try {
    await prepararTabela();
    const [ramais, pessoas] = await Promise.all([
      q("SELECT numero, usuario_id, usuario_sip, ativo, senha_sip_cifrada IS NOT NULL AS tem_senha FROM uservoz_ramais ORDER BY numero"),
      q("SELECT id, nome, ativo FROM usuarios ORDER BY nome, id"),
    ]);
    res.json({ ramais, pessoas, credenciaisConfiguradas: Boolean(chaveTelefonia()) });
  } catch (error) {
    next(error);
  }
});

router.put("/:numero", async (req, res, next) => {
  const { numero } = req.params;
  const { usuarioId, usuarioSip, senha = "", ativo } = req.body || {};
  if (!/^\d{1,16}$/.test(numero) ||
      (usuarioId !== null && (!Number.isSafeInteger(usuarioId) || usuarioId < 1)) ||
      typeof usuarioSip !== "string" || usuarioSip.length > 190 ||
      typeof senha !== "string" || Buffer.byteLength(senha) > 512 ||
      typeof ativo !== "boolean") {
    return res.status(400).json({ erro: "Confira os dados do ramal." });
  }

  const login = usuarioSip.trim();
  const chave = chaveTelefonia();
  if (senha && (!chave || !login)) {
    return res.status(422).json({
      erro: chave ? "Informe o usuário SIP." : "O servidor ainda precisa da chave de proteção das credenciais SIP.",
    });
  }

  try {
    await prepararTabela();
    const erro = await transaction(async execute => {
      const [anterior] = await execute("SELECT usuario_sip, senha_sip_cifrada FROM uservoz_ramais WHERE numero=? FOR UPDATE", [numero]);
      if (usuarioId !== null) {
        const [pessoa] = await execute("SELECT ativo FROM usuarios WHERE id=? FOR UPDATE", [usuarioId]);
        if (!pessoa || (ativo && !pessoa.ativo)) return "Selecione um colaborador ativo para ativar o ramal.";
      }

      const credencial = senha
        ? cifrarSenha(senha, numero, login, chave)
        : anterior?.usuario_sip === login ? anterior.senha_sip_cifrada : null;
      if (ativo && (!usuarioId || !login || !credencial || !chave)) {
        return "Para ativar, vincule um colaborador e configure as credenciais SIP.";
      }

      if (anterior) {
        await execute("UPDATE uservoz_ramais SET usuario_id=?, usuario_sip=?, senha_sip_cifrada=?, ativo=? WHERE numero=?",
          [usuarioId, login, credencial, Number(ativo), numero]);
      } else {
        await execute("INSERT INTO uservoz_ramais (numero, usuario_id, usuario_sip, senha_sip_cifrada, ativo) VALUES (?,?,?,?,?)",
          [numero, usuarioId, login, credencial, Number(ativo)]);
      }
      await auditar(req.usuario.id, "telefonia.ramal.salvar", `Ramal ${numero}, colaborador ${usuarioId ?? "sem vínculo"}, ativo ${ativo}`, req.ip, execute);
    });
    if (erro) return res.status(422).json({ erro });
    res.json({ ok: true });
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({ erro: "O colaborador já tem um ramal ou esse ramal foi cadastrado em outra sessão. Atualize a lista." });
    }
    next(error);
  }
});

async function ramalAtivo(usuarioId) {
  await prepararTabela();
  const [ramal] = await q(
    "SELECT numero, usuario_sip FROM uservoz_ramais WHERE usuario_id=? AND ativo=1 AND senha_sip_cifrada IS NOT NULL",
    [usuarioId],
  );
  return ramal;
}

function webphoneDoRamal(ramal) {
  if (ramal?.numero !== "100") return null;
  let url;
  try {
    url = new URL(process.env.USERVOZ_WEBPHONE_100_URL ?? "");
  } catch {
    return null;
  }
  const dominio = url.hostname === "uservoz.com.br" || url.hostname.endsWith(".uservoz.com.br");
  if (!dominio || url.origin !== "https://" + url.hostname || url.username || url.password || url.hash ||
      url.pathname !== "/suite/softphone_web.php" || !url.searchParams.get("token") ||
      url.searchParams.get("ramal") !== ramal.usuario_sip) return null;
  return url;
}

export async function consultarMeuRamal(req, res) {
  const ramal = await ramalAtivo(req.usuario.id);
  const url = webphoneDoRamal(ramal);
  if (ramal) await ensureProfilePhotoSchema();
  const ramais = ramal ? await q(
    `SELECT r.numero, u.nome, u.foto_url, c.nome AS cargo
     FROM uservoz_ramais r
     JOIN usuarios u ON u.id = r.usuario_id
     LEFT JOIN cargos c ON c.id = u.cargo_id
     WHERE r.ativo = 1 AND u.ativo = 1
     ORDER BY u.nome, r.numero`,
  ) : [];
  res.set("Cache-Control", "no-store").json({
    ramal: ramal?.numero ?? null,
    webphoneDisponivel: Boolean(url),
    webphoneOrigem: url?.origin ?? null,
    ramais,
  });
}

export async function abrirMeuWebphone(req, res) {
  const url = webphoneDoRamal(await ramalAtivo(req.usuario.id));
  res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
  if (!url) return res.status(404).json({ erro: "Discador web indisponível para este ramal." });
  return res.redirect(303, url.href);
}

export default router;

import { Router } from "express";
import rateLimit from "express-rate-limit";
import { createCipheriv, createDecipheriv, randomBytes, timingSafeEqual } from "node:crypto";
import { ensureProfilePhotoSchema } from "./profile-photo.js";
import { exigir } from "./auth.js";
import { auditar, q, transaction } from "./db.js";
import { DOMINIO_SIP, SERVIDOR_SIP, respostaDigestSip } from "./uservoz-sip.js";

const router = Router();
router.use(exigir("admin.usuarios"), (_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

let schema;
function prepararTabela() {
  schema ??= (async () => {
    await q(`CREATE TABLE IF NOT EXISTS uservoz_ramais (
      numero VARCHAR(16) PRIMARY KEY,
      usuario_id BIGINT UNIQUE,
      usuario_sip VARCHAR(190) NOT NULL DEFAULT '',
      senha_sip_cifrada VARCHAR(768),
      link_webphone_cifrado TEXT,
      ativo TINYINT NOT NULL DEFAULT 0
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    await q(`CREATE TABLE IF NOT EXISTS uservoz_toques (
      destino VARCHAR(16) NOT NULL, origem VARCHAR(16) NOT NULL,
      inicio DATETIME(3) NOT NULL, PRIMARY KEY (destino, origem)
    ) ENGINE=InnoDB`);
    const colunas = await q("SHOW COLUMNS FROM uservoz_ramais LIKE 'link_webphone_cifrado'");
    if (!colunas.length) {
      try {
        await q("ALTER TABLE uservoz_ramais ADD COLUMN link_webphone_cifrado TEXT NULL");
      } catch (error) {
        if (error.code !== "ER_DUP_FIELDNAME") throw error;
      }
    }
  })().catch(error => {
    schema = undefined;
    throw error;
  });
  return schema;
}

function chaveTelefonia() {
  const hex = process.env.USERVOZ_CREDENTIAL_KEY || "";
  return /^[0-9a-f]{64}$/i.test(hex) ? Buffer.from(hex, "hex") : null;
}

function cifrarCredencial(valor, chave, identificadores) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", chave, iv);
  cipher.setAAD(Buffer.from(JSON.stringify(identificadores)));
  const texto = Buffer.concat([cipher.update(valor, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), texto]).toString("base64");
}

function contextoWebphone(numero, usuarioSip) {
  return ["webphone", numero, usuarioSip];
}

function lerCredencial(credencial, chave, identificadores) {
  if (!credencial || !chave) return "";
  try {
    const bytes = Buffer.from(credencial, "base64");
    const decipher = createDecipheriv("aes-256-gcm", chave, bytes.subarray(0, 12));
    decipher.setAuthTag(bytes.subarray(12, 28));
    decipher.setAAD(Buffer.from(JSON.stringify(identificadores)));
    return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8");
  } catch {
    return "";
  }
}

router.get("/", async (_req, res, next) => {
  try {
    await prepararTabela();
    const [ramais, pessoas] = await Promise.all([
      q("SELECT numero, usuario_id, usuario_sip, ativo, link_webphone_cifrado, senha_sip_cifrada IS NOT NULL AS tem_senha FROM uservoz_ramais ORDER BY numero"),
      q("SELECT id, nome, ativo FROM usuarios ORDER BY nome, id"),
    ]);
    const chave = chaveTelefonia();
    res.json({
      ramais: ramais.map(({ link_webphone_cifrado, ...ramal }) => ({
        ...ramal,
        tem_webphone: Boolean(webphoneDoRamal({ ...ramal, link_webphone_cifrado }, chave)),
      })),
      pessoas,
      credenciaisConfiguradas: Boolean(chave),
    });
  } catch (error) {
    next(error);
  }
});

router.put("/:numero", async (req, res, next) => {
  const { numero } = req.params;
  const { usuarioId, usuarioSip, senha = "", linkWebphone = "", ativo } = req.body || {};
  if (!/^\d{1,16}$/.test(numero) ||
      (usuarioId !== null && (!Number.isSafeInteger(usuarioId) || usuarioId < 1)) ||
      typeof usuarioSip !== "string" || usuarioSip.length > 190 ||
      typeof senha !== "string" || Buffer.byteLength(senha) > 512 ||
      typeof linkWebphone !== "string" || Buffer.byteLength(linkWebphone) > 2048 ||
      typeof ativo !== "boolean") {
    return res.status(400).json({ erro: "Confira os dados do ramal." });
  }

  const login = usuarioSip.trim();
  const chave = chaveTelefonia();
  if ((senha || linkWebphone.trim()) && (!chave || !login)) {
    return res.status(422).json({
      erro: chave ? "Informe o usuário SIP." : "O servidor ainda precisa da chave de proteção das credenciais SIP.",
    });
  }
  const url = linkWebphone.trim() ? validarUrlWebphone(linkWebphone.trim(), login) : null;
  if (linkWebphone.trim() && !url) {
    return res.status(422).json({ erro: "Informe o link HTTPS do Webphone da UserVoz para esse mesmo usuário SIP." });
  }

  try {
    await prepararTabela();
    const erro = await transaction(async execute => {
      const [anterior] = await execute("SELECT usuario_sip, senha_sip_cifrada, link_webphone_cifrado FROM uservoz_ramais WHERE numero=? FOR UPDATE", [numero]);
      if (usuarioId !== null) {
        const [pessoa] = await execute("SELECT ativo FROM usuarios WHERE id=? FOR UPDATE", [usuarioId]);
        if (!pessoa || (ativo && !pessoa.ativo)) return "Selecione um colaborador ativo para ativar o ramal.";
      }

      const credencial = senha
        ? cifrarCredencial(senha, chave, [numero, login])
        : anterior?.usuario_sip === login ? anterior.senha_sip_cifrada : null;
      const webphone = url
        ? cifrarCredencial(url.href, chave, contextoWebphone(numero, login))
        : anterior?.usuario_sip === login ? anterior.link_webphone_cifrado : null;
      if (ativo && (!login || !credencial || !chave)) {
        return "Configure as credenciais SIP para ativar o ramal.";
      }
      if (ativo && usuarioId === null && !webphoneDoRamal({
        numero, usuario_sip: login, link_webphone_cifrado: webphone,
      }, chave)) {
        return "Configure o link da UserVoz para deixar o ramal pronto para atribuição.";
      }

      if (anterior) {
        await execute("UPDATE uservoz_ramais SET usuario_id=?, usuario_sip=?, senha_sip_cifrada=?, link_webphone_cifrado=?, ativo=? WHERE numero=?",
          [usuarioId, login, credencial, webphone, Number(ativo), numero]);
      } else {
        await execute("INSERT INTO uservoz_ramais (numero, usuario_id, usuario_sip, senha_sip_cifrada, link_webphone_cifrado, ativo) VALUES (?,?,?,?,?,?)",
          [numero, usuarioId, login, credencial, webphone, Number(ativo)]);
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
    `SELECT r.numero, r.usuario_sip, r.link_webphone_cifrado, r.senha_sip_cifrada
     FROM uservoz_ramais r
     JOIN usuarios u ON u.id = r.usuario_id AND u.ativo = 1
     WHERE r.usuario_id = ? AND r.ativo = 1 AND r.senha_sip_cifrada IS NOT NULL`,
    [usuarioId],
  );
  return ramal;
}

function validarUrlWebphone(valor, usuarioSip) {
  let url;
  try {
    url = new URL(valor);
  } catch {
    return null;
  }
  const dominio = url.hostname === "uservoz.com.br" || url.hostname.endsWith(".uservoz.com.br");
  const tokens = url.searchParams.getAll("token");
  const ramais = url.searchParams.getAll("ramal");
  if (!dominio || url.origin !== "https://" + url.hostname || url.username || url.password || url.hash ||
      url.pathname !== "/suite/softphone_web.php" || tokens.length !== 1 || !tokens[0].trim() ||
      ramais.length !== 1 || !usuarioSip || ramais[0] !== usuarioSip) return null;
  return url;
}

function webphoneDoRamal(ramal, chave = chaveTelefonia()) {
  if (!ramal || !/^\d{1,16}$/.test(ramal.numero)) return null;
  return validarUrlWebphone(lerCredencial(ramal.link_webphone_cifrado, chave, contextoWebphone(ramal.numero, ramal.usuario_sip)), ramal.usuario_sip)
    ?? validarUrlWebphone(process.env[`USERVOZ_WEBPHONE_${ramal.numero}_URL`], ramal.usuario_sip);
}

function configuracaoDiscadorFixo(ramal, url = webphoneDoRamal(ramal)) {
  if (process.env.USERVOZ_DISCADOR_FIXO === "0" || url?.hostname !== DOMINIO_SIP ||
      !/^[a-z0-9_.-]{1,64}$/i.test(ramal.usuario_sip) || !chaveTelefonia()) return null;
  return { login: ramal.usuario_sip, dominio: DOMINIO_SIP, servidor: SERVIDOR_SIP };
}


let consultaCentral;
let proximaConsulta = 0;
function chamadasOnline() {
  if (!consultaCentral || Date.now() >= proximaConsulta) {
    proximaConsulta = Date.now() + 9000;
    consultaCentral = fetch("https://suite.uservoz.com.br/suite/api/listar_chamadas_online", {
      headers: { usuario: "rodrinox_alertas", token: process.env.USERVOZ_API_TOKEN },
      redirect: "error", signal: AbortSignal.timeout(8000)
    }).then(async resposta => {
      if (resposta.status === 404) return [];
      if (!resposta.ok) throw new Error("HTTP " + resposta.status);
      const corpo = await resposta.json();
      const envelope = Array.isArray(corpo) ? corpo[0] : corpo;
      if (Number(envelope?.http_response_code) === 404 || Number(envelope?.qtd_total_resultados) === 0 && Number(envelope?.http_response_code) === 200) return [];
      if (envelope?.http_response_code && Number(envelope.http_response_code) !== 200) throw new Error("API " + Number(envelope.http_response_code));
      if (!Array.isArray(envelope?.dados)) throw new Error("Resposta inválida da central");
      return envelope.dados;
    }).finally(() => { proximaConsulta = Date.now() + 900; });
  }
  return consultaCentral;
}
function chaveFluxo() {
  const token = process.env.USERVOZ_WEBHOOK_TOKEN || "";
  return token.length >= 32 ? token : "";
}

export async function receberEventoRamal(req, res) {
  const chave = Buffer.from(chaveFluxo());
  const recebido = Buffer.from(req.get("Authorization")?.replace(/^Bearer /, "") || "");
  if (!chave.length || recebido.length !== chave.length || !timingSafeEqual(chave, recebido)) { console.info("[uservoz-fluxo] autenticacao recusada"); return res.sendStatus(403); }
  const { evento, origem, destino } = req.body || {};
  const tipoCampo = v => v == null ? "ausente" : typeof v === "string" && v.includes("%") ? "variavel-nao-resolvida" : typeof v;
  console.info("[uservoz-fluxo] recebido", JSON.stringify({ evento: ["tocando","atendida","encerrada"].includes(evento) ? evento : "desconhecido", origemTipo: tipoCampo(origem), destinoTipo: tipoCampo(destino) }));
  if (!["tocando", "atendida", "encerrada"].includes(evento) ||
      ![origem, destino].every(v => typeof v === "string" && /^[a-z0-9_.-]{1,100}$/i.test(v))) return res.sendStatus(400);
  await prepararTabela();
  const ramais = await q("SELECT numero, usuario_sip FROM uservoz_ramais WHERE ativo=1 AND (numero IN (?,?) OR usuario_sip IN (?,?))",
    [origem, destino, origem, destino]);
  const numero = id => ramais.find(r => String(r.numero) === id || r.usuario_sip === id)?.numero;
  const de = numero(origem), para = numero(destino);
  console.info("[uservoz-fluxo] ramais", JSON.stringify({ evento, origem: de ?? null, destino: para ?? null }));
  if (de && para && de !== para) {
    if (evento === "tocando") {
      await q("INSERT INTO uservoz_toques (destino,origem,inicio) VALUES (?,?,UTC_TIMESTAMP(3)) ON DUPLICATE KEY UPDATE inicio=UTC_TIMESTAMP(3)", [para,de]);
    } else {
      // A central pode inverter origem e destino ao desligar um ramal.
      if (evento === "encerrada") {
        await q("DELETE FROM uservoz_toques WHERE (destino=? AND origem=?) OR (destino=? AND origem=?)", [para,de,de,para]);
      } else {
        await q("DELETE FROM uservoz_toques WHERE destino=? AND origem=?", [para,de]);
      }
    }
  }
  return res.sendStatus(204);
}

export async function consultarMeuRamal(req, res) {
  const ramal = await ramalAtivo(req.usuario.id);
  if (req.query.consulta === "chamada") {
    res.set("Cache-Control", "no-store");
    if (ramal && chaveFluxo()) {
      const [toque] = await q("SELECT origem FROM uservoz_toques WHERE destino=? AND inicio > UTC_TIMESTAMP(3) - INTERVAL 60 SECOND ORDER BY inicio DESC LIMIT 1", [ramal.numero]);
      return res.json({ origem: toque?.origem ?? null });
    }
    if (!ramal || !process.env.USERVOZ_API_TOKEN) return res.sendStatus(503);
    try {
      const chamadas = await chamadasOnline();
      const toque = chamadas.find(c => [ramal.usuario_sip, String(ramal.numero)].includes(String(c.destino)) &&
        /^(ring|ringing|chamando|tocando|alerting)$/i.test(String(c.status).trim()));
      return res.json({ origem: toque ? String(toque.origem).slice(0,100) : null });
    } catch (erro) {
      const motivo = /^(HTTP|API) \d{3}$/.test(erro.message) ? erro.message : erro.name === "TimeoutError" ? "Tempo de resposta excedido" : "Resposta indisponível";
      return res.status(502).json({ erro: motivo });
    }
  }
  const url = webphoneDoRamal(ramal);
  const discadorFixo = (req.query.discador === "fixo" || process.env.USERVOZ_DISCADOR_FIXO === "1") ? configuracaoDiscadorFixo(ramal, url) : null;
  if (ramal) await ensureProfilePhotoSchema();
  const ramais = ramal ? await q(
    `SELECT ${(discadorFixo || process.env.USERVOZ_API_TOKEN) ? "r.usuario_sip AS identificadorSip, " : ""}r.numero, u.nome, u.foto_url, c.nome AS cargo
     FROM uservoz_ramais r
     JOIN usuarios u ON u.id = r.usuario_id
     LEFT JOIN cargos c ON c.id = u.cargo_id
     WHERE r.ativo = 1 AND u.ativo = 1
     ORDER BY u.nome, r.numero`,
  ) : [];
  if (/Android/i.test(req.get("User-Agent") || "")) console.info("[telefonia] disponibilidade", JSON.stringify({ ramalVinculado: Boolean(ramal), webphoneDisponivel: Boolean(url), discadorFixo: Boolean(discadorFixo), consultaFixo: req.query.discador === "fixo" }));
  res.set("Cache-Control", "no-store").json({
    ramal: ramal?.numero ?? null,
    consultaChamadas: Boolean(ramal && (chaveFluxo() || process.env.USERVOZ_API_TOKEN)),
    webphoneDisponivel: Boolean(url),
    webphoneOrigem: url?.origin ?? null,
    discadorFixo,
    ramais,
  });
}

export const limitarAssinaturaSip = rateLimit({
  windowMs: 60000, limit: 45, keyGenerator: req => String(req.usuario.id),
  standardHeaders: true, legacyHeaders: false,
});

export async function assinarMeuRamal(req, res) {
  res.set("Cache-Control", "no-store");
  const ramal = await ramalAtivo(req.usuario.id);
  if (!configuracaoDiscadorFixo(ramal)) return res.sendStatus(404);
  const senha = lerCredencial(ramal.senha_sip_cifrada, chaveTelefonia(), [ramal.numero, ramal.usuario_sip]);
  const assinatura = respostaDigestSip(req.body, ramal.usuario_sip, senha);
  if (!assinatura) return res.status(422).json({ erro: "Desafio SIP inválido." });
  return res.json({ assinatura });
}

export async function abrirMeuWebphone(req, res) {
  const url = webphoneDoRamal(await ramalAtivo(req.usuario.id));
  res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
  if (!url) return res.status(404).json({ erro: "Discador web indisponível para este ramal." });
  return res.redirect(303, url.href);
}

export default router;

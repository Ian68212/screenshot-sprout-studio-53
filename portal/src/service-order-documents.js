import { createHash } from "node:crypto";
import multer from "multer";
import { fileTypeFromBuffer } from "file-type";
import { isBlingId } from "./bling-finance.js";

const types = new Set(["application/pdf", "image/png", "image/jpeg"]);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 0 } }).single("arquivo");
const validOrigin = req => req.get("origin") === "https://rodrinoxpro.com.br";

export function orderExtras(body) {
  const { comissoes, campos } = body ?? {};
  if (!Array.isArray(comissoes) || comissoes.length > 40 || !Array.isArray(campos) || campos.length > 40) return null;
  const commissions = [];
  for (const item of comissoes) {
    if (!["pecas", "servicos"].includes(item?.tipo) || typeof item.responsavel !== "string" || !item.responsavel.trim() ||
        item.responsavel.length > 120 || typeof item.percentual !== "number" || !Number.isFinite(item.percentual) ||
        item.percentual < 0 || item.percentual > 100) return null;
    commissions.push({ tipo: item.tipo, responsavel: item.responsavel.trim(), percentual: item.percentual });
  }
  const fields = [];
  for (const item of campos) {
    if (typeof item?.nome !== "string" || !item.nome.trim() || item.nome.length > 120 ||
        typeof item.valor !== "string" || item.valor.length > 2000) return null;
    fields.push({ nome: item.nome.trim(), valor: item.valor });
  }
  return { comissoes: commissions, campos: fields };
}

export function mountServiceOrderDocuments(router, { guard, q, cachedDetail, lock, audit }) {
  const view = "bling.vendas.ver";
  const edit = "bling.vendas.editar_os";
  const base = "/ordens-servico/:id";
  let schema;
  const ensure = () => schema ??= (async () => {
    await q(`CREATE TABLE IF NOT EXISTS rp_os_dados (
      ordem_id VARCHAR(18) PRIMARY KEY, dados JSON NOT NULL, revisao INT UNSIGNED NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    await q(`CREATE TABLE IF NOT EXISTS rp_os_anexos (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, ordem_id VARCHAR(18) NOT NULL,
      nome VARCHAR(200) NOT NULL, mime VARCHAR(32) NOT NULL, arquivo MEDIUMBLOB NOT NULL,
      hash BINARY(32) NOT NULL, autor_id BIGINT UNSIGNED NOT NULL,
      criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE KEY unico (ordem_id, hash)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  })().catch(error => { schema = undefined; throw error; });

  async function validOrder(req, res) {
    if (!isBlingId(req.params.id)) { res.sendStatus(400); return false; }
    const result = await cachedDetail("ordensServico", req.params.id);
    if (String(result.data?.id) !== req.params.id) {
      res.status(result.status === 429 ? 429 : 404).json({ erro: "Não foi possível confirmar a ordem. Atualize a consulta." });
      return false;
    }
    await ensure();
    return true;
  }

  router.get(base + "/complementos", ...guard(view, async (req, res) => {
    if (!await validOrder(req, res)) return;
    const [saved] = await q("SELECT dados,revisao FROM rp_os_dados WHERE ordem_id=?", [req.params.id]);
    const dados = saved ? typeof saved.dados === "string" ? JSON.parse(saved.dados) : saved.dados : { comissoes: [], campos: [] };
    const anexos = await q("SELECT id,nome,mime,OCTET_LENGTH(arquivo) tamanho,criado_em FROM rp_os_anexos WHERE ordem_id=? ORDER BY id DESC", [req.params.id]);
    res.json({ ...dados, revisao: saved?.revisao ?? 0, anexos });
  }));

  router.put(base + "/complementos", ...guard(edit, async (req, res) => {
    if (!validOrigin(req) || !req.is("application/json")) return res.sendStatus(403);
    const revision = req.body?.revisao;
    const dados = orderExtras(req.body);
    if (!dados || !Number.isSafeInteger(revision) || revision < 0) return res.status(400).json({ erro: "Revise os campos e as comissões." });
    if (!await validOrder(req, res)) return;
    await lock("os/dados/" + req.params.id, async () => {
      const [saved] = await q("SELECT revisao FROM rp_os_dados WHERE ordem_id=?", [req.params.id]);
      if ((saved?.revisao ?? 0) !== revision) return res.status(409).json({ erro: "Os dados foram alterados. Reabra os complementos." });
      await q(`INSERT INTO rp_os_dados (ordem_id,dados,revisao) VALUES (?,?,1)
        ON DUPLICATE KEY UPDATE dados=VALUES(dados), revisao=revisao+1`, [req.params.id, JSON.stringify(dados)]);
      await audit(req.usuario.id, "ordensServico", req.params.id, "COMPLEMENTOS", ["campos", "comissoes"]).catch(() => {});
      res.json({ ok: true, revisao: revision + 1 });
    }, res);
  }));

  router.post(base + "/anexos", ...guard(edit, async (req, res) => {
    if (!validOrigin(req) || !req.is("multipart/form-data")) return res.sendStatus(403);
    if (!await validOrder(req, res)) return;
    const error = await new Promise(resolve => upload(req, res, resolve));
    if (error || !req.file?.buffer) return res.status(400).json({ erro: "Selecione um PDF, PNG ou JPEG de até 5 MB." });
    const { buffer, originalname } = req.file;
    const fileType = await fileTypeFromBuffer(buffer).catch(() => null);
    if (!types.has(fileType?.mime)) return res.status(400).json({ erro: "O arquivo precisa ser um PDF, PNG ou JPEG válido." });
    const name = (originalname.replace(/[\\/\r\n\x00-\x1f]/g, "_").trim() || "Anexo").slice(0, 200);
    await lock("os/anexos/" + req.params.id, async () => {
      const [count] = await q("SELECT COUNT(*) total FROM rp_os_anexos WHERE ordem_id=?", [req.params.id]);
      if (Number(count.total) >= 20) return res.status(409).json({ erro: "Limite de vinte anexos por ordem." });
      const result = await q(`INSERT INTO rp_os_anexos (ordem_id,nome,mime,arquivo,hash,autor_id) VALUES (?,?,?,?,?,?)
        ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)`,
        [req.params.id, name, fileType.mime, buffer, createHash("sha256").update(buffer).digest(), req.usuario.id]);
      await audit(req.usuario.id, "ordensServico", req.params.id, "ANEXO_INCLUIDO", [String(result.insertId)]).catch(() => {});
      res.status(201).json({ id: result.insertId });
    }, res);
  }));

  router.get(base + "/anexos/:arquivo", ...guard(view, async (req, res) => {
    if (!isBlingId(req.params.id) || !isBlingId(req.params.arquivo)) return res.sendStatus(400);
    await ensure();
    const [file] = await q("SELECT nome,mime,arquivo FROM rp_os_anexos WHERE ordem_id=? AND id=?", [req.params.id, req.params.arquivo]);
    if (!file) return res.sendStatus(404);
    res.set({ "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox" });
    res.attachment(file.nome).type(file.mime).send(file.arquivo);
  }));

  router.delete(base + "/anexos/:arquivo", ...guard(edit, async (req, res) => {
    if (!validOrigin(req) || !req.is("application/json")) return res.sendStatus(403);
    if (!isBlingId(req.params.id) || !isBlingId(req.params.arquivo)) return res.sendStatus(400);
    await ensure();
    const result = await q("DELETE FROM rp_os_anexos WHERE ordem_id=? AND id=?", [req.params.id, req.params.arquivo]);
    if (!result.affectedRows) return res.sendStatus(404);
    await audit(req.usuario.id, "ordensServico", req.params.id, "ANEXO_EXCLUIDO", [req.params.arquivo]).catch(() => {});
    res.json({ ok: true });
  }));
}

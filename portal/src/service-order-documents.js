import { createHash } from "node:crypto";
import multer from "multer";
import { fileTypeFromBuffer } from "file-type";
import { isBlingId } from "./bling-finance.js";
import { mergeServiceOrderHistory, parseServiceOrderHistory } from "./service-order-history.js";

const types = new Set(["application/pdf", "image/png", "image/jpeg"]);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 0 } }).single("arquivo");
const validOrigin = req => req.get("origin") === "https://rodrinoxpro.com.br";

export const orderAttachmentsDDL = `CREATE TABLE IF NOT EXISTS rp_os_anexos (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, ordem_id VARCHAR(18) NOT NULL,
      nome VARCHAR(200) NOT NULL, mime VARCHAR(32) NOT NULL, arquivo MEDIUMBLOB NOT NULL,
      hash BINARY(32) NOT NULL, autor_id BIGINT UNSIGNED NOT NULL,
      criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE KEY unico (ordem_id, hash)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;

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

export function mountServiceOrderDocuments(router, { guard, q, cachedDetail, lock, runLocked, audit, queuePhoto, archiveDetail }) {
  const view = "bling.vendas.ver";
  const edit = "bling.vendas.editar_os";
  const base = "/ordens-servico/:id";
  let schema;
  const ensure = () => schema ??= (async () => {
    await q(`CREATE TABLE IF NOT EXISTS rp_os_dados (
      ordem_id VARCHAR(18) PRIMARY KEY, dados JSON NOT NULL, revisao INT UNSIGNED NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    await q(orderAttachmentsDDL);
  })().catch(error => { schema = undefined; throw error; });

  async function validOrder(req, res) {
    if (!isBlingId(req.params.id)) { res.sendStatus(400); return false; }
    const saved = await archiveDetail?.(req.params.id);
    const result = saved ? { data:saved } : await cachedDetail("ordensServico", req.params.id);
    if (String(result.data?.id) !== req.params.id) {
      res.status(result.status === 429 ? 429 : 404).json({ erro: "Não foi possível confirmar a ordem. Atualize a consulta." });
      return false;
    }
    await ensure();
    return result.data;
  }

  async function loadComplements(id) {
    const [stored] = await q("SELECT dados,revisao FROM rp_os_dados WHERE ordem_id=?", [id]);
    const dados = stored ? typeof stored.dados === "string" ? JSON.parse(stored.dados) : stored.dados : { comissoes: [], campos: [] };
    return { dados, revisao: stored?.revisao ?? 0 };
  }

  async function storeComplements(id, dados) {
    await q(`INSERT INTO rp_os_dados (ordem_id,dados,revisao) VALUES (?,?,1)
      ON DUPLICATE KEY UPDATE dados=VALUES(dados), revisao=revisao+1`, [id, JSON.stringify(dados)]);
  }

  router.post("/ordens-servico/historico", ...guard(edit, async (req, res) => {
    if (!validOrigin(req) || !req.is("application/json")) return res.sendStatus(403);
    if (typeof req.body?.confirmar !== "boolean") return res.status(400).json({ erro: "Informe se deseja visualizar ou confirmar a importação." });
    let orders;
    try { orders = parseServiceOrderHistory(req.body.csv); }
    catch (error) { return res.status(400).json({ erro: error.message }); }
    const { confirmar, revisoes } = req.body;
    if (confirmar && (!revisoes || typeof revisoes !== "object" || Array.isArray(revisoes) ||
        !Object.keys(revisoes).length || Object.entries(revisoes).some(([id, version]) =>
          !orders.has(id) || !Number.isSafeInteger(version) || version < 0))) {
      return res.status(400).json({ erro: "Faça a prévia e selecione as ordens a importar." });
    }
    await ensure();
    const resultado = [];
    for (const [id, incoming] of orders) {
      if (confirmar && !Object.hasOwn(revisoes, id)) continue;
      const detail = await cachedDetail("ordensServico", id).catch(() => null);
      if (String(detail?.data?.id) !== id) {
        resultado.push({ id, status: detail?.status === 404 ? "nao_encontrada" : "indisponivel" });
        continue;
      }
      const identity = { id, numero: detail.data.numero, cliente: detail.data.contato?.nome };
      const check = async () => {
        const { dados, revisao } = await loadComplements(id);
        if (confirmar && revisao !== revisoes[id]) return { ...identity, status: "alterada" };
        const plan = mergeServiceOrderHistory(dados, incoming);
        const row = { ...identity, revisao, novos: plan.novos, repetidos: plan.repetidos, conflitos: plan.conflitos };
        if (plan.limite) return { ...row, status: "limite" };
        if (!confirmar || !plan.novos) return { ...row, status: "previa" };
        await storeComplements(id, plan.dados);
        await audit(req.usuario.id, "ordensServico", id, "OS_HISTORICO", ["novos:" + plan.novos]).catch(() => {});
        return { ...row, status: "importada" };
      };
      resultado.push(confirmar
        ? await runLocked("os/dados/" + id, check, () => ({ ...identity, status: "ocupada" }))
        : await check());
    }
    res.json({ resultado });
  }));

  router.get(base + "/complementos", ...guard(view, async (req, res) => {
    if (!await validOrder(req, res)) return;
    const { dados, revisao } = await loadComplements(req.params.id);
    const anexos = await q("SELECT id,nome,mime,OCTET_LENGTH(arquivo) tamanho,criado_em FROM rp_os_anexos WHERE ordem_id=? ORDER BY id DESC", [req.params.id]);
    res.json({ ...dados, revisao, anexos });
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
      await storeComplements(req.params.id, dados);
      await audit(req.usuario.id, "ordensServico", req.params.id, "COMPLEMENTOS", ["campos", "comissoes"]).catch(() => {});
      res.json({ ok: true, revisao: revision + 1 });
    }, res);
  }));

  router.post(base + "/anexos", ...guard(edit, async (req, res) => {
    if (!validOrigin(req) || !req.is("multipart/form-data")) return res.sendStatus(403);
    const order = await validOrder(req, res);
    if (!order) return;
    if (req.query.numero != null && String(order.numero) !== req.query.numero)
      return res.status(409).json({ erro: "O número selecionado diverge da ficha. Reabra a ordem." });
    const error = await new Promise(resolve => upload(req, res, resolve));
    if (error || !req.file?.buffer) return res.status(400).json({ erro: "Selecione um PDF, PNG ou JPEG de até 5 MB." });
    const { buffer, originalname } = req.file;
    const fileType = await fileTypeFromBuffer(buffer).catch(() => null);
    if (!types.has(fileType?.mime)) return res.status(400).json({ erro: "O arquivo precisa ser um PDF, PNG ou JPEG válido." });
    const image = fileType.mime.startsWith("image/");
    if (image && !isBlingId(order.numero)) return res.status(409).json({ erro: "Aguarde a confirmação do número da OS no Bling." });
    const name = (originalname.replace(/[\\/\r\n\x00-\x1f]/g, "_").trim() || "Anexo").slice(0, 200);
    await lock("os/anexos/" + req.params.id, async () => {
      const hash = createHash("sha256").update(buffer).digest();
      const [existing] = await q("SELECT id FROM rp_os_anexos WHERE ordem_id=? AND hash=?", [req.params.id, hash]);
      let attachmentId = existing?.id;
      if (!existing) {
        const [count] = await q("SELECT COUNT(*) total FROM rp_os_anexos WHERE ordem_id=?", [req.params.id]);
        if (Number(count.total) >= 20) return res.status(409).json({ erro: "Limite de vinte anexos por ordem." });
        const result = await q(`INSERT INTO rp_os_anexos (ordem_id,nome,mime,arquivo,hash,autor_id) VALUES (?,?,?,?,?,?)
          ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)`, [req.params.id, name, fileType.mime, buffer, hash, req.usuario.id]);
        attachmentId = result.insertId;
        await audit(req.usuario.id, "ordensServico", req.params.id, "ANEXO_INCLUIDO", [String(attachmentId)]).catch(() => {});
      }
      const foto = image && req.query.destino !== "portal" ? await queuePhoto(req.params.id, String(order.numero), buffer, fileType.mime, req.usuario.id) : undefined;
      res.status(existing ? 200 : 201).json({ id: attachmentId, ordem: req.params.id, numero: String(order.numero), repetido: Boolean(existing), foto });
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

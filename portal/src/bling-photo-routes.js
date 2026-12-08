import { createHash, randomBytes } from "node:crypto";
import multer from "multer";
import { fileTypeFromBuffer } from "file-type";
import { isBlingId } from "./bling-finance.js";

const upload = multer({ storage: multer.memoryStorage(), limits: { files: 1, fields: 0, fileSize: 5 * 1024 * 1024 } }).single("arquivo");
const hash = data => createHash("sha256").update(data).digest("hex");
const edit = "bling.vendas.editar_os";
const origin = "https://rodrinoxpro.com.br";
const fileName = row => "OS-" + row.numero + "-" + row.hash.slice(0, 32) + (row.mime === "image/png" ? ".png" : ".jpg");

export function mountBlingPhotos(router, { guard, request, lock, q, audit }) {
  let schema;
  const ensure = () => schema ??= q(`CREATE TABLE IF NOT EXISTS rp_os_fotos_fila (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY, ordem_id VARCHAR(18) NOT NULL, numero VARCHAR(18) NOT NULL,
    hash CHAR(64) CHARACTER SET ascii NOT NULL, mime VARCHAR(32) NOT NULL, arquivo MEDIUMBLOB NULL,
    autor_id BIGINT UNSIGNED NOT NULL, criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, confirmado_em DATETIME NULL,
    proxima DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, reserva CHAR(64) CHARACTER SET ascii NULL,
    operador_id BIGINT UNSIGNED NULL, validade DATETIME NULL, revisao CHAR(64) CHARACTER SET ascii NULL,
    tentou TINYINT NOT NULL DEFAULT 0, detalhe VARCHAR(30) NULL,
    UNIQUE KEY foto_unica (ordem_id,hash), KEY fila (confirmado_em,proxima)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`).catch(error => { schema = undefined; throw error; });

  const stations = new Set();
  let stationSchema;
  const ensureStation = () => stationSchema ??= q(`CREATE TABLE IF NOT EXISTS rp_os_fotos_estacao (
    id TINYINT UNSIGNED PRIMARY KEY, consulta DATETIME NOT NULL
  ) ENGINE=InnoDB`).catch(error => { stationSchema = undefined; throw error; });

  async function stationPolledRecently() {
    await ensureStation();
    const [row] = await q("SELECT id FROM rp_os_fotos_estacao WHERE id=1 AND consulta>=DATE_SUB(NOW(), INTERVAL 150 SECOND)");
    return Boolean(row);
  }

  async function queuePhoto(id, numero, bytes, mime, author) {
    await ensure();
    const digest = hash(bytes);
    await q(`INSERT INTO rp_os_fotos_fila (ordem_id,numero,hash,mime,arquivo,autor_id)
      VALUES (?,?,?,?,?,?) ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)`, [id, numero, digest, mime, bytes, author]);
    const [item] = await q("SELECT id,confirmado_em FROM rp_os_fotos_fila WHERE ordem_id=? AND hash=?", [id, digest]);
    const confirmado = Boolean(item.confirmado_em);
    if (!confirmado) for (const station of stations) station.write("event: fila\ndata: consultar\n\n");
    return { id, numero, foto: String(item.id), confirmado, pendente: !confirmado };
  }

  async function readOrder(id, number) {
    const response = await request("ordens/servico/" + id);
    if (!response.ok) { await response.body?.cancel().catch(() => {}); return null; }
    const { data } = await response.json();
    return String(data?.id) === id && String(data?.numero) === number ? data : null;
  }
  function desktop(req, res, next) {
    if (req.usuario?.perfil !== "admin" || req.get("Origin") !== origin || !req.is("application/json")) return res.sendStatus(403);
    return next();
  }
  // Existing cached clients also use this resource before opening their camera.
  router.get("/ordens-servico/conexao-fotos", ...guard(edit, async (_req, res) =>
    res.set("Cache-Control", "private, no-store").json({ disponivel: true, modo: "fila-chrome", estacaoRecente: await stationPolledRecently() })));

  router.post("/ordens-servico/:id/fotos-bling", ...guard(edit, async (req, res) => {
    const id = req.params.id, numero = req.query.numero;
    if (req.get("Origin") !== origin || !req.is("multipart/form-data")) return res.sendStatus(403);
    if (!isBlingId(id) || !isBlingId(numero) || typeof numero !== "string") return res.sendStatus(400);
    const err = await new Promise(resolve => upload(req, res, resolve));
    const bytes = req.file?.buffer;
    if (err || !bytes?.length) return res.status(400).json({ erro: "Selecione uma foto JPEG ou PNG de até 5 MB." });
    const type = await fileTypeFromBuffer(bytes).catch(() => null);
    if (!["image/jpeg","image/png"].includes(type?.mime)) return res.status(400).json({ erro: "A foto precisa ser JPEG ou PNG." });
    await ensure();
    await lock("ordem-servico/" + id, async () => {
      if (!await readOrder(id, numero)) return res.status(409).json({ erro: "Não foi possível conferir o número da ordem no Bling. Tente novamente." });
      const receipt = await queuePhoto(id, numero, bytes, type.mime, req.usuario.id);
      res.status(receipt.confirmado ? 200 : 202).json(receipt);
    }, res);
  }));

  router.get("/ordens-servico/fotos-resumo", ...guard(edit, async (req, res) => {
    const ids = [...new Set(String(req.query.ids || "").split(","))];
    if (ids.length > 100 || !ids.every(isBlingId)) return res.sendStatus(400);
    const fotos = req.query.fotos ? [...new Set(String(req.query.fotos).split(","))] : [];
    if (fotos.length > 100 || !fotos.every(isBlingId)) return res.sendStatus(400);
    await ensure();
    const rows = await q(`SELECT ordem_id, SUM(confirmado_em IS NULL) pendentes, COUNT(confirmado_em) anexadas,
      SUM(confirmado_em IS NULL AND detalhe='conferir') conferir,
      SUM(confirmado_em IS NULL AND detalhe='aguardando') aguardando FROM rp_os_fotos_fila
      WHERE ordem_id IN (${ids.map(() => "?").join(",")}) GROUP BY ordem_id`, ids);
    const recibos = fotos.length ? await q(`SELECT id,ordem_id,confirmado_em IS NOT NULL AS confirmado FROM rp_os_fotos_fila
      WHERE ordem_id IN (${ids.map(() => "?").join(",")}) AND id IN (${fotos.map(() => "?").join(",")})`, [...ids, ...fotos]) : [];
    res.set("Cache-Control", "private, no-store").json({ ordens: rows, recibos, estacaoRecente: await stationPolledRecently() });
  }));

  const onlyDesktop = (handler) => [...guard(edit, async (req, res) => desktop(req, res, () => handler(req, res)))];
  router.post("/ordens-servico/:id/fotos-pendentes", ...onlyDesktop(async (req, res) => {
    const { id } = req.params;
    const numero = req.body?.numero;
    if (!isBlingId(id) || typeof numero !== "string" || !isBlingId(numero)) return res.sendStatus(400);
    await ensure();
    await lock("os/fotos-chrome", async () => {
      if (!await readOrder(id, numero)) return res.status(409).json({ erro: "Confira o número da OS antes de recuperar as fotos." });
      const rows = await q(`SELECT id,numero,hash,mime,detalhe,operador_id,(validade>NOW()) ativa
        FROM rp_os_fotos_fila WHERE ordem_id=? AND numero=? AND confirmado_em IS NULL ORDER BY id LIMIT 20`, [id, numero]);
      if (rows.some(row => row.ativa && (row.detalhe !== "manual" || String(row.operador_id) !== String(req.usuario.id)))) {
        return res.status(409).json({ erro: "Há um envio em andamento nesta ordem. Tente novamente após a conclusão." });
      }
      const reserva = randomBytes(32).toString("hex");
      if (rows.length) {
        await q(`UPDATE rp_os_fotos_fila SET reserva=?, operador_id=?, validade=DATE_ADD(NOW(), INTERVAL 20 MINUTE),
          detalhe='manual', tentou=1 WHERE id IN (${rows.map(() => "?").join(",")})`, [hash(reserva), req.usuario.id, ...rows.map(row => row.id)]);
      }
      res.set("Cache-Control", "private, no-store").json({ reserva, fotos: rows.map(row => ({ tarefa: String(row.id), nome: fileName(row) })) });
    }, res);
  }));

  router.get("/ordens-servico/:id/fotos-pendentes/:tarefa/arquivo", ...guard(edit, async (req, res) => {
    const { id, tarefa } = req.params;
    if (req.usuario?.perfil !== "admin") return res.sendStatus(403);
    if (![id, tarefa].every(isBlingId)) return res.sendStatus(400);
    await ensure();
    const [row] = await q(`SELECT numero,hash,mime,arquivo FROM rp_os_fotos_fila WHERE ordem_id=? AND id=? AND operador_id=?
      AND detalhe='manual' AND validade>NOW() AND confirmado_em IS NULL`, [id, tarefa, req.usuario.id]);
    if (!row?.arquivo) return res.status(404).send("Reabra as fotos pendentes desta OS.");
    res.set({ "Cache-Control": "private, no-store", "Cross-Origin-Resource-Policy": "same-origin",
      "X-Content-Type-Options": "nosniff", "Content-Disposition": 'attachment; filename="' + fileName(row) + '"' }).type(row.mime).send(row.arquivo);
  }));

  router.get("/ordens-servico/fotos-chrome/avisos", ...guard(edit, async (req, res) => {
    if (req.usuario?.perfil !== "admin") return res.sendStatus(403);
    if (stations.size >= 32) return res.sendStatus(503);
    res.set({ "Content-Type": "text/event-stream", "Cache-Control": "private, no-store, no-transform", "X-Accel-Buffering": "no" });
    res.write(": conectado\n\n");
    stations.add(res);
    const keepAlive = setInterval(() => res.write(": conectado\n\n"), 25000);
    res.on("close", () => { clearInterval(keepAlive); stations.delete(res); });
  }));

  router.post("/ordens-servico/fotos-chrome/proxima", ...onlyDesktop(async (req, res) => {
    await ensureStation();
    await q("INSERT INTO rp_os_fotos_estacao (id,consulta) VALUES (1,NOW()) ON DUPLICATE KEY UPDATE consulta=NOW()");
    await ensure();
    await lock("os/fotos-chrome", async () => {
      const [active] = await q("SELECT id FROM rp_os_fotos_fila WHERE confirmado_em IS NULL AND validade>NOW() AND COALESCE(detalhe,'')<>'manual' LIMIT 1");
      if (active) return res.json({ foto: null });
      const [row] = await q(`SELECT id,ordem_id,numero,hash,mime,arquivo,tentou FROM rp_os_fotos_fila
        AS fila WHERE confirmado_em IS NULL AND proxima<=NOW() AND (validade IS NULL OR validade<=NOW())
        AND NOT EXISTS (SELECT 1 FROM rp_os_fotos_fila AS manual WHERE manual.ordem_id=fila.ordem_id
          AND manual.confirmado_em IS NULL AND manual.detalhe='manual' AND manual.validade>NOW()) ORDER BY proxima,id LIMIT 1`);
      if (!row) return res.json({ foto: null });
      const order = await readOrder(row.ordem_id, row.numero);
      if (!order) {
        await q("UPDATE rp_os_fotos_fila SET proxima=DATE_ADD(NOW(), INTERVAL 5 MINUTE), detalhe='conferir' WHERE id=?", [row.id]);
        return res.status(409).json({ erro: "O Bling ainda não confirmou o número da OS." });
      }
      const ticket = randomBytes(32).toString("hex");
      await q(`UPDATE rp_os_fotos_fila SET reserva=?, operador_id=?, validade=DATE_ADD(NOW(), INTERVAL 4 MINUTE),
        detalhe=NULL, revisao=? WHERE id=?`, [hash(ticket), req.usuario.id, hash(JSON.stringify(order)), row.id]);
      res.json({ foto: { tarefa: String(row.id), id: row.ordem_id, numero: row.numero, nome: fileName(row), mime: row.mime,
        imagem: row.arquivo.toString("base64"), tentou: Boolean(row.tentou), reserva: ticket } });
    }, res);
  }));

  router.post("/ordens-servico/fotos-chrome/:tarefa/:acao", ...onlyDesktop(async (req, res) => {
    const { tarefa, acao } = req.params;
    if (!isBlingId(tarefa) || !["registrar","revisar","confirmar","adiar"].includes(acao) ||
        !/^[a-f0-9]{64}$/.test(req.body?.reserva || "")) return res.sendStatus(400);
    await ensure();
    await lock("os/fotos-chrome", async () => {
      const [row] = await q(`SELECT id,ordem_id,numero,hash,mime,revisao,detalhe FROM rp_os_fotos_fila
        WHERE id=? AND operador_id=? AND reserva=? AND validade>NOW() AND confirmado_em IS NULL`, [tarefa, req.usuario.id, hash(req.body.reserva)]);
      if (!row) return res.status(409).json({ erro: "A reserva de envio expirou." });
      if (acao === "adiar") {
        const reason = req.body.motivo === "conferir" ? "conferir" : "aguardando";
        await q(`UPDATE rp_os_fotos_fila SET reserva=NULL,validade=NULL,detalhe=?,proxima=DATE_ADD(NOW(), INTERVAL 2 MINUTE) WHERE id=?`, [reason, tarefa]);
      } else if (acao === "confirmar") {
        if (row.detalhe === "manual" && req.body.conferida !== true) return res.sendStatus(400);
        if (req.body.nome !== fileName(row) || req.body.ordem !== row.ordem_id || req.body.numero !== row.numero) return res.sendStatus(409);
        await q(`UPDATE rp_os_fotos_fila SET confirmado_em=NOW(),arquivo=NULL,reserva=NULL,validade=NULL,detalhe=NULL WHERE id=?`, [tarefa]);
        await audit(req.usuario.id, "ordensServico", row.ordem_id, row.detalhe === "manual" ? "FOTO_BLING_CONFERIDA" : "FOTO_BLING", [fileName(row)]).catch(() => {});
      } else {
        if (acao === "revisar") {
          const current = await readOrder(row.ordem_id, row.numero);
          if (!current || hash(JSON.stringify(current)) !== row.revisao) return res.status(409).json({ erro: "A OS mudou durante o envio. Ela será reaberta." });
        }
        await q("UPDATE rp_os_fotos_fila SET tentou=1, validade=DATE_ADD(NOW(), INTERVAL 4 MINUTE) WHERE id=?", [tarefa]);
      }
      res.json({ ok: true });
    }, res);
  }));
  return queuePhoto;
}

import { createHash } from "node:crypto";
import multer from "multer";
import { fileTypeFromBuffer } from "file-type";
import { isBlingId } from "./bling-finance.js";
import { photoSetupStatus, PhotoError, sendPhotoThroughEditor, withPhotoBrowser } from "./bling-photo-browser.js";

const receive = multer({ storage: multer.memoryStorage(), limits: { files: 1, fields: 0, fileSize: 5 * 1024 * 1024 } }).single("arquivo");
const hash = data => createHash("sha256").update(data).digest("hex");
const edit = "bling.vendas.editar_os";

export function mountBlingPhotos(router, { guard, request, lock, q, audit, ready = photoSetupStatus, run = withPhotoBrowser }) {
  let schema;
  function ensureAttempts() {
    return schema ??= q(`CREATE TABLE IF NOT EXISTS rp_os_fotos_bling (
      ordem_id VARCHAR(18) NOT NULL, hash CHAR(64) CHARACTER SET ascii NOT NULL,
      autor_id BIGINT UNSIGNED NOT NULL, confirmado_em DATETIME NULL,
      PRIMARY KEY (ordem_id, hash)
    ) ENGINE=InnoDB`).catch(error => { schema = undefined; throw error; });
  }
  router.get("/ordens-servico/conexao-fotos", ...guard(edit, async (req, res) => {
    const status = await ready({ testar: req.usuario.perfil === "admin" });
    res.set("Cache-Control", "private, no-store").json(req.usuario.perfil === "admin" ? status : { disponivel: status.disponivel });
  }));
  router.post("/ordens-servico/:id/fotos-bling", ...guard(edit, async (req, res) => {
    res.set("Cache-Control", "private, no-store");
    if (req.get("Origin") !== "https://rodrinoxpro.com.br" || !req.is("multipart/form-data")) return res.sendStatus(403);
    const id = req.params.id, numero = req.query.numero;
    if (!isBlingId(id) || typeof numero !== "string" || !isBlingId(numero)) return res.sendStatus(400);
    if (!(await ready()).disponivel) return res.status(503).json({ erro: "A administração precisa conectar o serviço de fotos da Rodrinox ao Bling." });
    async function readOrder() {
      const response = await request("ordens/servico/" + id);
      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        throw new PhotoError(response.status === 429 ? 429 : 409, "Não foi possível confirmar a OS no Bling.");
      }
      const { data } = await response.json();
      if (String(data?.id) !== id || String(data?.numero) !== numero) throw new PhotoError(409, "O número da ordem mudou. Reabra a OS.");
      return data;
    }
    await lock(["os/fotos-bling/perfil", "ordem-servico/" + id], async () => {
      try {
        const err = await new Promise(resolve => receive(req, res, resolve));
        if (err || !req.file?.buffer) throw new PhotoError(400, "Selecione uma foto JPEG ou PNG de até 5 MB.");
        const buffer = req.file.buffer;
        const type = await fileTypeFromBuffer(buffer).catch(() => null);
        if (!["image/jpeg", "image/png"].includes(type?.mime)) throw new PhotoError(400, "O arquivo precisa ser uma imagem JPEG ou PNG válida.");
        const order = await readOrder();
        const revision = hash(JSON.stringify(order)), digest = hash(buffer);
        const name = "OS-" + numero + "-" + digest.slice(0, 32) + "." + type.ext;
        await ensureAttempts();
        const [previous] = await q("SELECT autor_id FROM rp_os_fotos_bling WHERE ordem_id=? AND hash=?", [id, digest]);
        await run(page => sendPhotoThroughEditor(page, {
          order, file: { name, mimeType: type.mime, buffer }, attempted: Boolean(previous),
          markAttempt: () => q("INSERT INTO rp_os_fotos_bling (ordem_id,hash,autor_id) VALUES (?,?,?)", [id, digest, req.usuario.id]),
          checkRevision: async () => {
            if (hash(JSON.stringify(await readOrder())) !== revision) throw new PhotoError(409, "A OS foi alterada durante o envio. Reabra a ordem e confira a foto.");
          },
        }));
        // The saved ERP record is authoritative even if the local audit is temporarily unavailable.
        await Promise.allSettled([
          q("UPDATE rp_os_fotos_bling SET confirmado_em=NOW() WHERE ordem_id=? AND hash=?", [id, digest]),
          audit(req.usuario.id, "ordensServico", id, "FOTO_BLING", [name]),
        ]);
        res.json({ confirmado: true, id, numero, nome: name });
      } catch (error) {
        if (error instanceof PhotoError) return res.status(error.status).json({ erro: error.message });
        res.status(502).json({ erro: "O envio da foto não foi confirmado. Confira novamente com a mesma imagem." });
      }
    }, res);
  }));
}

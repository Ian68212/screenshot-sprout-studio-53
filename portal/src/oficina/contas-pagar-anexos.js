import multer from "multer";
import { fileTypeFromBuffer } from "file-type";
import { q, transaction, auditar } from "../db.js";
import { falhar } from "./base.js";
import { requireContasPagar, payableId, loadPayableOrigins } from "./contas-pagar.js";

export const LIMITE_ARQUIVO = 5 * 1024 * 1024;
export const LIMITE_ANEXOS = 12;
const tipos = new Map([
  ["application/pdf", "pdf"],
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
]);
const campos = "id,registro_id,nome,mime,tamanho,autor,criado";
export const esquema = `CREATE TABLE IF NOT EXISTS rp_cp_anexo (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  registro_id BIGINT UNSIGNED NOT NULL,
  nome VARCHAR(180) NOT NULL,
  mime VARCHAR(40) NOT NULL,
  tamanho INT UNSIGNED NOT NULL,
  corpo MEDIUMBLOB NOT NULL,
  autor BIGINT UNSIGNED NOT NULL,
  criado TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY por_registro(registro_id,id),
  FOREIGN KEY(registro_id) REFERENCES rp_erp_registro(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;

function nomeSeguro(nome, extensao) {
  const base = String(nome || "anexo").split(/[\\/]/).at(-1)
    .normalize("NFC")
    .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, "")
    .replace(/[<>:"|?*]/g, "_")
    .replace(/\.[^.]*$/, "")
    .replace(/^[.\s]+|[.\s]+$/g, "")
    .slice(0, 160) || "anexo";
  return base + "." + extensao;
}

export async function validarAnexoConta(file) {
  if (!Buffer.isBuffer(file?.buffer) || !file.buffer.length)
    falhar(422, "Selecione um arquivo PDF, JPG, PNG ou WebP.");
  if (file.buffer.length > LIMITE_ARQUIVO)
    falhar(413, "Cada arquivo deve ter até 5 MB.");
  let detectado;
  try {
    detectado = await fileTypeFromBuffer(file.buffer);
  } catch {
    falhar(422, "O arquivo está incompleto ou possui um formato inválido.");
  }
  const extensao = tipos.get(detectado?.mime);
  if (!extensao)
    falhar(422, "O conteúdo do arquivo deve ser PDF, JPG, PNG ou WebP.");
  if (detectado.mime === "application/pdf" &&
      (!/^%PDF-\d\.\d/.test(file.buffer.subarray(0, 12).toString("ascii")) ||
       !file.buffer.subarray(-2048).includes(Buffer.from("%%EOF"))))
    falhar(422, "Envie um PDF completo e válido.");
  return {
    nome: nomeSeguro(file.originalname, extensao),
    mime: detectado.mime,
    tamanho: file.buffer.length,
    corpo: file.buffer,
  };
}

function autorizar(req, escrita = false) {
  requireContasPagar(req, escrita ? "manage" : "read");
  if (escrita && req.usuario?.perfil !== "admin")
    falhar(403, "Apenas administradores podem alterar anexos de contas a pagar.");
}

function origemResposta(origem) {
  const tipo = origem?.type || "manual";
  const url = origem?.url || origem?.href;
  return {
    tipo,
    ...(typeof url === "string" && /^\/colaborador\/(?!\/)/.test(url) ? { url } : {}),
    mensagem: tipo === "manual" ? "" : "Os documentos deste título são gerenciados no módulo de origem.",
  };
}

// As dependências são injetáveis para verificar transações e acesso sem um banco real.
export function criarServicoAnexos({
  consultar = q,
  transacionar = transaction,
  auditoria = auditar,
  origens = loadPayableOrigins,
} = {}) {
  let preparando;
  function preparar() {
    return preparando ??= consultar(esquema).catch(error => {
      preparando = null;
      throw error;
    });
  }
  async function registro(run, value, bloquear = false) {
    const id = payableId(value);
    const [item] = await run(
      "SELECT id FROM rp_erp_registro WHERE id=? AND modulo='contas_pagar'" +
        (bloquear ? " FOR UPDATE" : ""), [id],
    );
    if (!item) falhar(404, "Conta a pagar não encontrada.");
    const mapa = await origens(run, [id], { lock: bloquear });
    const origem = mapa.get(String(id));
    if (!origem) throw new Error("Origem da conta a pagar não determinada.");
    return { id, origem };
  }
  function exigirManual(origem) {
    if (origem.type !== "manual")
      falhar(403, "Altere os documentos deste título pelo módulo de origem.");
  }
  return {
    async listar(req, value) {
      autorizar(req);
      await preparar();
      const { id, origem } = await registro(consultar, value);
      const anexos = await consultar(`SELECT ${campos} FROM rp_cp_anexo WHERE registro_id=? ORDER BY id`, [id]);
      const editar = req.usuario?.perfil === "admin" && origem.type === "manual";
      return {
        anexos,
        podeAnexar: editar && anexos.length < LIMITE_ANEXOS,
        podeExcluir: editar,
        limites: { porArquivo: LIMITE_ARQUIVO, porConta: LIMITE_ANEXOS },
        origem: origemResposta(origem),
      };
    },
    async ler(req, value, arquivo) {
      autorizar(req);
      await preparar();
      const { id } = await registro(consultar, value);
      const [anexo] = await consultar(
        `SELECT ${campos},corpo FROM rp_cp_anexo WHERE registro_id=? AND id=?`,
        [id, payableId(arquivo)],
      );
      if (!anexo) falhar(404, "Anexo não encontrado nesta conta.");
      return anexo;
    },
    async incluir(req, value, file) {
      autorizar(req, true);
      const anexo = await validarAnexoConta(file);
      await preparar();
      return transacionar(async run => {
        const { id, origem } = await registro(run, value, true);
        exigirManual(origem);
        // A trava da conta serializa uploads e exclusões, inclusive quando não há anexos.
        const existentes = await run("SELECT id FROM rp_cp_anexo WHERE registro_id=? FOR UPDATE", [id]);
        if (existentes.length >= LIMITE_ANEXOS)
          falhar(409, "Esta conta já possui o limite de 12 anexos.");
        const inserido = await run(
          "INSERT INTO rp_cp_anexo(registro_id,nome,mime,tamanho,corpo,autor) VALUES(?,?,?,?,?,?)",
          [id, anexo.nome, anexo.mime, anexo.tamanho, anexo.corpo, req.usuario.id],
        );
        await auditoria(req.usuario.id, "contas_pagar_anexo_incluir", JSON.stringify({
          registro: id, anexo: inserido.insertId, nome: anexo.nome, mime: anexo.mime, tamanho: anexo.tamanho,
        }), req.ip, run);
        const [salvo] = await run(`SELECT ${campos} FROM rp_cp_anexo WHERE registro_id=? AND id=?`, [id, inserido.insertId]);
        if (!salvo) throw new Error("Não foi possível confirmar o anexo gravado.");
        return salvo;
      });
    },
    async excluir(req, value, arquivo) {
      autorizar(req, true);
      await preparar();
      return transacionar(async run => {
        const { id, origem } = await registro(run, value, true);
        exigirManual(origem);
        const arquivoId = payableId(arquivo);
        const [anexo] = await run(
          `SELECT ${campos} FROM rp_cp_anexo WHERE registro_id=? AND id=? FOR UPDATE`, [id, arquivoId],
        );
        if (!anexo) falhar(404, "Anexo não encontrado nesta conta.");
        await run("DELETE FROM rp_cp_anexo WHERE registro_id=? AND id=?", [id, arquivoId]);
        await auditoria(req.usuario.id, "contas_pagar_anexo_excluir", JSON.stringify({
          registro: id, anexo: arquivoId, nome: anexo.nome,
        }), req.ip, run);
        return { ok: true };
      });
    },
  };
}

const servicoPadrao = criarServicoAnexos();
const receber = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: LIMITE_ARQUIVO, files: 1, fields: 0, parts: 2 },
}).single("arquivo");

function metadados(req, anexo) {
  const registro = payableId(anexo.registro_id);
  const id = payableId(anexo.id);
  const url = `${req.baseUrl}/contas-pagar/${registro}/anexos/${id}`;
  return {
    id, registro, nome: anexo.nome, mime: anexo.mime,
    tamanho: Number(anexo.tamanho), autor: anexo.autor, criado: anexo.criado,
    url, urlDownload: url + "?download=1",
  };
}

export function montarAnexos(r, exigir, wrap, servico = servicoPadrao) {
  const prefixo = "/contas-pagar/:id/anexos";
  const leitura = exigir("contas-pagar");
  const escrita = wrap((req, _res, next) => { autorizar(req, true); next(); });
  const privado = (_req, res, next) => {
    res.set({ "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" });
    next();
  };
  r.get(prefixo, leitura, privado, wrap(async (req, res) => {
    const result = await servico.listar(req, req.params.id);
    res.json({ ...result, anexos: result.anexos.map(anexo => metadados(req, anexo)) });
  }));
  r.post(prefixo, leitura, privado, escrita, (req, res, next) => {
    receber(req, res, error => {
      if (!error) return next();
      if (error instanceof multer.MulterError) return res.status(error.code === "LIMIT_FILE_SIZE" ? 413 : 422)
        .json({ erro: "Envie um único arquivo PDF, JPG, PNG ou WebP de até 5 MB no campo arquivo." });
      next(error);
    });
  }, wrap(async (req, res) => {
    const anexo = await servico.incluir(req, req.params.id, req.file);
    res.status(201).json({ anexo: metadados(req, anexo) });
  }));
  r.get(prefixo + "/:arquivo", leitura, privado, wrap(async (req, res) => {
    const anexo = await servico.ler(req, req.params.id, req.params.arquivo);
    res.set({
      "Content-Security-Policy": "default-src 'none'; script-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'; sandbox",
      "Cross-Origin-Resource-Policy": "same-origin",
      "X-Frame-Options": "SAMEORIGIN",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex, nofollow",
    }).attachment(anexo.nome).type(anexo.mime);
    if (req.query.download !== "1")
      res.set("Content-Disposition", String(res.getHeader("Content-Disposition")).replace(/^attachment/, "inline"));
    res.send(anexo.corpo);
  }));
  r.post(prefixo + "/:arquivo/excluir", leitura, privado, escrita, wrap(async (req, res) => {
    res.json(await servico.excluir(req, req.params.id, req.params.arquivo));
  }));
}

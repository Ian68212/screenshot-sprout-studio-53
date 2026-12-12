import { iniciar, painel, simular } from "./evaporador.js";
import { Router } from "express";
import multer from "multer";
import { fileTypeFromBuffer } from "file-type";
import { q, transaction } from "../db.js";
import { moduleActions } from "../module-actions.js";
import { podeAcessarMenu } from "../menu-permissoes.js";
import { natural, chave, falhar } from "../oficina/base.js";
import { baseLocal } from "../erp-local.js";
import { buscarMaterial } from "../oficina/materiais.js";
import { preparar, carregar, salvar } from "./base.js";
import { disponivel, ok, prever } from "./plano.js";
import { operar, revisarReservas } from "./producao.js";
import { comprar, titulos } from "./compras.js";
import { createHash } from "node:crypto";
const router = Router(),
  wrap = (f) => (req, res, next) => Promise.resolve(f(req, res, next)).catch(next);
async function direitos(u) {
  if (!u?.ativo || u.senha_provisoria) falhar(403, "Acesso restrito.");
  const a = u.perfil === "admin";
  const ac = async (k, acao) =>
    a || ((await podeAcessarMenu(u, k)) && (!acao || (await moduleActions(u, k))[acao]));
  const p = await ac("pcp"),
    e = await ac("estoque-local", "movimentar"),
    c = await ac("contas-pagar", "criar"),
    f = await ac("emissao-notas", "emitir"),
    v = await ac("contas-pagar", "baixar"),
    r = await ac("contas-receber", "baixar"),
    t = await ac("qualidade"),
    os = await ac("ordem-servico", "orcamento");
  if (!(p || e || c || f || v || r || t || os)) falhar(403, "Sem acesso ao módulo industrial.");
  return {
    admin: a,
    material: e,
    entrada: e,
    ficha: p,
    prever: p,
    previsao: p,
    confirmar: p,
    cancelar: p,
    retirar: e,
    devolver: e,
    etapa: p,
    qualidade: t,
    expedir: e,
    definir: c,
    proposta: c,
    enviar: c,
    decidir: a,
    revisar: c,
    pedido: c,
    receber: e,
    pagar: c,
    faturar: f,
    contas_pagar: v,
    contas_receber: r,
    os,
  };
}
router.use(
  wrap(async (req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    req.ind = await direitos(req.usuario);
    if (req.path === "/piloto" || req.path.startsWith("/piloto/")) return next();
    await preparar();
    await transaction((db) => revisarReservas(db, req.usuario));
    ok(await baseLocal(), "Base local indisponível.");
    next();
  }),
);
router.get(
  "/buscar",
  wrap(async (req, res) => {
    if (!req.ind.material) falhar(403, "Sem acesso.");
    res.json(await buscarMaterial(q, req.query.busca || ""));
  }),
);
router.get(
  "/arquivos/:id",
  wrap(async (req, res) => {
    const [f] = await q("SELECT * FROM ind_arquivo WHERE id=?", [natural(req.params.id)]);
    const g = req.ind;
    if (
      !f ||
      !(
        g.admin ||
        (f.tipo === "proposta"
          ? g.proposta
          : ["baixa", "documento"].some((k) => f.tipo.startsWith(k + "_"))
            ? f.tipo.endsWith("receber")
              ? g.contas_receber || g.faturar
              : g.contas_pagar || g.pagar
            : g.receber || g.qualidade || g.etapa)
      )
    )
      return res.sendStatus(403);
    res
      .set({
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "sandbox; default-src 'none'",
      })
      .attachment(f.nome)
      .type(f.mime)
      .send(f.corpo);
  }),
);
router.get(
  "/",
  wrap(async (req, res) => {
    const s = await transaction(async (db) => {
      const s = await carregar(db, false),
        g = req.ind;
      const pool = disponivel(s);
      for (const m of Object.values(s.itens)) {
        m.livre = pool[m.id].livre;
        if (!g.prever && !g.material && !g.proposta && !g.os) {
          delete m.custo;
          delete m.media;
        }
      }
      for (const t of Object.values(s.titulos))
        if (!g[t.tipo] && !(t.tipo === "contas_receber" ? g.faturar : g.pagar))
          delete s.titulos[t.id];
      await titulos(db, s);
      if (!g.prever) s.previsoes = {};
      for (const o of Object.values(s.ordens)) {
        if (!g.faturar && !g.contas_receber) delete o.documento;
        if (!g.prever && !g.material && !g.proposta && !g.os) {
          delete o.previsto;
          delete o.taxa;
          delete o.indireto;
          for (const l of o.linhas) {
            delete l.gasto;
            for (const mov of l.saidas || []) {
              delete mov.valor;
              delete mov.custo;
            }
          }
        }
      }
      if (!g.prever && !g.material && !g.proposta && !g.os)
        for (const x of Object.values(s.series)) delete x.valor;
      if (!g.proposta)
        for (const c of Object.values(s.compras)) {
          delete c.ofertas;
          delete c.documento;
          delete c.historico;
        }
      if (!g.admin) s.eventos = [];
      else
        s.eventos = await db(
          "SELECT id,nome,acao,criado,JSON_UNQUOTE(JSON_EXTRACT(dados,'$.id')) referencia FROM ind_evento ORDER BY id DESC LIMIT 100",
        );
      s.g = g;
      return s;
    });
    res.json(s);
  }),
);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { files: 1, fileSize: 5 * 1024 * 1024, fields: 1, fieldSize: 102400 },
}).single("arquivo");
let preparandoPiloto;
async function tabelasPiloto() {
  return (preparandoPiloto ??= (async () => {
    await q(
      "CREATE TABLE IF NOT EXISTS ind_treino (usuario BIGINT PRIMARY KEY, dados LONGTEXT NOT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
    );
    await q(
      "CREATE TABLE IF NOT EXISTS ind_treino_anexo (id BIGINT AUTO_INCREMENT PRIMARY KEY, usuario BIGINT NOT NULL, mime VARCHAR(50), corpo MEDIUMBLOB, INDEX(usuario)) ENGINE=InnoDB",
    );
  })().catch((e) => {
    preparandoPiloto = null;
    throw e;
  }));
}
router.use(
  "/piloto",
  wrap(async (req, res, next) => {
    if (!req.ind.prever) falhar(403, "Acesso reservado ao PCP.");
    await tabelasPiloto();
    next();
  }),
);
router.get(
  "/piloto",
  wrap(async (req, res) => {
    const [r] = await q("SELECT dados FROM ind_treino WHERE usuario=?", [req.usuario.id]);
    const s = painel(r ? JSON.parse(r.dados) : iniciar());
    s.g = Object.fromEntries(Object.keys(req.ind).map((k) => [k, !["material", "os"].includes(k)]));
    res.json(s);
  }),
);
router.get(
  "/piloto/arquivos/:id",
  wrap(async (req, res) => {
    const [r] = await q("SELECT mime,corpo FROM ind_treino_anexo WHERE usuario=? AND id=?", [
      req.usuario.id,
      natural(req.params.id),
    ]);
    if (!r) return res.sendStatus(404);
    res
      .set({
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "sandbox; default-src 'none'",
      })
      .attachment("piloto-" + req.params.id + "." + r.mime.split("/")[1].replace("plain", "txt"))
      .type(r.mime)
      .send(r.corpo);
  }),
);
router.post(
  "/piloto",
  upload,
  wrap(async (req, res) => {
    const u = req.usuario;
    let b = req.body;
    if (req.is("multipart/form-data")) {
      try {
        b = JSON.parse(b.dados);
      } catch {
        falhar(422, "Dados inválidos.");
      }
    }
    ok(b && typeof b.acao === "string");
    const r = await transaction(async (db) => {
      await db("INSERT IGNORE INTO ind_treino(usuario,dados) VALUES(?,?)", [
        u.id,
        JSON.stringify(iniciar()),
      ]);
      const [row] = await db("SELECT dados FROM ind_treino WHERE usuario=? FOR UPDATE", [u.id]);
      let s = JSON.parse(row.dados);
      const anexo = async (tipo, id, exemplo) => {
        if (!exemplo && !req.file && (tipo.startsWith("documento_") || tipo === "comprovante"))
          exemplo =
            "TREINAMENTO • SEM VALOR FISCAL OU COMERCIAL\n" +
            tipo +
            " • " +
            id +
            " • " +
            (b.numero || "Retirada de treinamento");
        if (!exemplo && !req.file) return null;
        const mime = exemplo ? "text/plain" : (await fileTypeFromBuffer(req.file.buffer))?.mime;
        ok(
          exemplo || ["image/jpeg", "image/webp", "image/png", "application/pdf"].includes(mime),
          "Use uma imagem ou PDF.",
        );
        return (
          await db("INSERT INTO ind_treino_anexo(usuario,mime,corpo) VALUES(?,?,?)", [
            u.id,
            mime,
            exemplo ? Buffer.from(exemplo) : req.file.buffer,
          ])
        ).insertId;
      };
      let result = { ok: true };
      if (b.acao === "reiniciar") {
        chave(b.chave);
        ok(s.versao === b.versao, "Atualize o piloto.");
        s = { ...iniciar(), versao: s.versao + 1 };
        await db("DELETE FROM ind_treino_anexo WHERE usuario=?", [u.id]);
      } else result = await simular(s, u, b, anexo);
      if (b.acao !== "prever")
        await db("UPDATE ind_treino SET dados=? WHERE usuario=?", [JSON.stringify(s), u.id]);
      return result;
    });
    res.json(r);
  }),
);

export async function executar(db, u, g, b, file) {
  chave(b.chave);
  const s = await carregar(db);
  const permissao = b.acao === "baixa" ? s.titulos[b.id]?.tipo : b.acao;
  if (!Object.hasOwn(g, permissao) || g[permissao] !== true)
    falhar(403, "Sem permissão para esta ação.");
  if (b.acao === "prever") {
    const { ordens, compras } = prever(s, b);
    return {
      ordens,
      compras,
      assinatura: createHash("sha256")
        .update(JSON.stringify([ordens, compras]))
        .digest("hex"),
    };
  }
  const [repetido] = await db("SELECT usuario,acao FROM ind_evento WHERE chave=? FOR UPDATE", [
    b.chave,
  ]);
  if (repetido) {
    ok(repetido.usuario === u.id && repetido.acao === b.acao);
    return { repetido: true };
  }
  ok(s.versao === b.versao, "Outro lançamento alterou o painel. Atualize e confira novamente.");
  const anexo = async (tipo, origem) => {
    if (!file) return null;
    const mime = (await fileTypeFromBuffer(file.buffer))?.mime;
    ok(
      ["image/jpeg", "image/webp", "image/png", "application/pdf"].includes(mime),
      "Use PDF, PNG, JPG ou WebP até 5 MB.",
    );
    return (
      await db("INSERT INTO ind_arquivo(tipo,origem,nome,mime,corpo,autor) VALUES(?,?,?,?,?,?)", [
        tipo,
        origem,
        file.originalname.replace(/[^a-zA-Z0-9_.-]/g, "_").slice(-150),
        mime,
        file.buffer,
        u.id,
      ])
    ).insertId;
  };
  if (!(await operar(db, s, u, b, anexo))) await comprar(db, s, u, b, anexo);
  await salvar(db, s, u, b);
  return { ok: true };
}
router.post(
  "/",
  upload,
  wrap(async (req, res) => {
    let b = req.body;
    if (req.is("multipart/form-data")) {
      try {
        b = JSON.parse(req.body.dados);
      } catch {
        falhar(422, "Formulário inválido.");
      }
    }
    ok(b && typeof b.acao === "string");
    res.json(await transaction((db) => executar(db, req.usuario, req.ind, b, req.file)));
  }),
);
router.use((e, req, res, next) => {
  if (e.oficina) return res.status(e.status).json({ erro: e.message });
  if (e instanceof multer.MulterError)
    return res.status(422).json({ erro: "Confira o anexo de até 5 MB." });
  if (e.code === "ER_DUP_ENTRY") return res.status(409).json({ erro: "Registro já existente." });
  console.error("[industrial]", e.code || e.name);
  res.status(500).json({ erro: "Falha na operação. Atualize o painel para conferir." });
});
export default router;

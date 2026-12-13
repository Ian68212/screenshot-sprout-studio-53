import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import express from "express";
import sharp from "sharp";
import { PDFDocument } from "pdf-lib";
import {
  criarServicoAnexos,
  montarAnexos,
  validarAnexoConta,
  LIMITE_ARQUIVO,
  LIMITE_ANEXOS,
} from "../src/oficina/contas-pagar-anexos.js";

const admin = { usuario: { id: 7, nome: "Administrador de teste", perfil: "admin", ativo: 1 }, of: { "contas-pagar": true }, ip: "127.0.0.1" };
const leitor = { ...admin, usuario: { ...admin.usuario, id: 8, perfil: "colaborador" } };
const pdf = Buffer.from(await (await PDFDocument.create()).save());
const arquivo = (buffer = pdf, originalname = "Documento.pdf", mimetype = "application/pdf") => ({ buffer, originalname, mimetype, size: buffer.length });
const status = code => error => error?.status === code;

function repositorio(origens = new Map([["1", { type: "manual" }], ["2", { type: "manual" }]])) {
  const estado = { arquivos: [], auditoria: [], proximo: 1, consultas: [], falhaAuditoria: false, falhaBanco: null };
  const copiar = files => files.map(f => ({ ...f, corpo: Buffer.from(f.corpo) }));
  const somenteMeta = row => {
    if (!row) return undefined;
    const { corpo, ...meta } = row;
    return { ...meta };
  };
  const consultar = async (sql, p = []) => {
    estado.consultas.push(sql);
    if (estado.falhaBanco) throw estado.falhaBanco;
    if (sql.startsWith("CREATE TABLE IF NOT EXISTS rp_cp_anexo")) return [];
    if (sql.startsWith("SELECT id FROM rp_erp_registro"))
      return [1, 2, 3].includes(p[0]) ? [{ id: p[0] }] : [];
    if (sql.startsWith("SELECT id FROM rp_cp_anexo"))
      return estado.arquivos.filter(f => f.registro_id === p[0]).map(f => ({ id: f.id }));
    if (sql.startsWith("INSERT INTO rp_cp_anexo")) {
      const [registro_id, nome, mime, tamanho, corpo, autor] = p;
      const id = estado.proximo++;
      estado.arquivos.push({ id, registro_id, nome, mime, tamanho, corpo: Buffer.from(corpo), autor, criado: "2026-12-13 00:00:00" });
      return { insertId: id, affectedRows: 1 };
    }
    if (sql.startsWith("SELECT id,registro_id,nome,mime,tamanho,autor,criado")) {
      const rows = estado.arquivos.filter(f => f.registro_id === p[0] && (p.length < 2 || f.id === p[1]));
      return rows.map(row => sql.includes(",corpo FROM") ? { ...row, corpo: Buffer.from(row.corpo) } : somenteMeta(row));
    }
    if (sql.startsWith("DELETE FROM rp_cp_anexo")) {
      const antes = estado.arquivos.length;
      estado.arquivos = estado.arquivos.filter(f => !(f.registro_id === p[0] && f.id === p[1]));
      return { affectedRows: antes - estado.arquivos.length };
    }
    throw new Error("Consulta inesperada no repositório de teste: " + sql);
  };
  let fila = Promise.resolve();
  const transacionar = async fn => {
    const anterior = fila;
    let liberar;
    fila = new Promise(resolve => { liberar = resolve; });
    await anterior;
    const copia = { arquivos: copiar(estado.arquivos), auditoria: estado.auditoria.slice(), proximo: estado.proximo };
    try { return await fn(consultar); }
    catch (error) { Object.assign(estado, copia); throw error; }
    finally { liberar(); }
  };
  const servico = criarServicoAnexos({
    consultar, transacionar,
    origens: async (_run, ids) => new Map(ids.map(id => [String(id), origens.get(String(id)) || { type: "manual" }])),
    auditoria: async (autor, acao, detalhe, ip) => {
      if (estado.falhaAuditoria) throw new Error("AUDITORIA_INDISPONIVEL");
      estado.auditoria.push({ autor, acao, detalhe: JSON.parse(detalhe), ip });
    },
  });
  return { servico, estado };
}

test("upload confere assinatura, preserva os bytes e não confia em MIME ou extensão", async () => {
  const validado = await validarAnexoConta(arquivo(pdf, "../../cobranca.html", "text/html"));
  assert.equal(validado.mime, "application/pdf");
  assert.equal(validado.nome, "cobranca.pdf");
  assert.deepEqual(validado.corpo, pdf);
  await assert.rejects(validarAnexoConta(arquivo(Buffer.from('<html><script>alert(1)</script></html>'), "falso.pdf")), status(422));
  await assert.rejects(validarAnexoConta(arquivo(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), "falso.png", "image/png")), status(422));
  await assert.rejects(validarAnexoConta(arquivo(Buffer.from("%PDF-1.7\nDocumento truncado"))), status(422));
  await assert.rejects(validarAnexoConta(arquivo(Buffer.alloc(LIMITE_ARQUIVO + 1))), status(413));
  await assert.rejects(validarAnexoConta(undefined), status(422));
  const nome = await validarAnexoConta(arquivo(pdf, 'C:\\pasta\\\r\nnota".exe'));
  assert.equal(nome.nome, "nota_.pdf");
});

test("formatos de imagem permitidos são identificados pelo conteúdo", async () => {
  for (const [formato, mime, ext] of [["png", "image/png", "png"], ["jpeg", "image/jpeg", "jpg"], ["webp", "image/webp", "webp"]]) {
    const bytes = await sharp({ create: { width: 2, height: 2, channels: 3, background: "white" } }).toFormat(formato).toBuffer();
    const result = await validarAnexoConta(arquivo(bytes, "imagem.pdf", "application/pdf"));
    assert.equal(result.mime, mime);
    assert.equal(result.nome, "imagem." + ext);
    assert.deepEqual(result.corpo, bytes);
  }
});

test("consulta exige permissão e alterações exigem administrador antes de acessar o banco", async () => {
  const { servico, estado } = repositorio();
  await assert.rejects(servico.listar({ ...admin, of: { "contas-pagar": false } }, 1), status(403));
  await assert.rejects(servico.incluir(leitor, 1, arquivo()), status(403));
  await assert.rejects(servico.excluir(leitor, 1, 1), status(403));
  assert.equal(estado.consultas.length, 0);
  const result = await servico.listar(leitor, 1);
  assert.equal(result.podeAnexar, false);
  assert.equal(result.podeExcluir, false);
});

test("anexo pertence ao registro ERP correto; lista não carrega o corpo", async () => {
  const { servico, estado } = repositorio();
  const salvo = await servico.incluir(admin, 1, arquivo());
  assert.equal(salvo.registro_id, 1);
  assert.equal("corpo" in salvo, false);
  assert.equal(estado.auditoria[0].acao, "contas_pagar_anexo_incluir");
  assert.equal(estado.auditoria[0].detalhe.registro, 1);
  assert.ok(estado.consultas.some(sql => sql.includes("rp_erp_registro") && sql.endsWith("FOR UPDATE")));
  const lista = await servico.listar(leitor, 1);
  assert.equal(lista.anexos.length, 1);
  assert.equal("corpo" in lista.anexos[0], false);
  assert.deepEqual((await servico.ler(leitor, 1, salvo.id)).corpo, pdf);
  await assert.rejects(servico.ler(leitor, 2, salvo.id), status(404));
  await assert.rejects(servico.excluir(admin, 2, salvo.id), status(404));
  await assert.rejects(servico.listar(leitor, 99), status(404));
  await servico.excluir(admin, 1, salvo.id);
  assert.equal(estado.arquivos.length, 0);
  assert.equal(estado.auditoria.at(-1).acao, "contas_pagar_anexo_excluir");
});

test("títulos com origem OS, alimentação e industrial permanecem somente leitura", async () => {
  for (const type of ["os", "alimentacao", "industrial"]) {
    const { servico, estado } = repositorio(new Map([["1", { type, id: 8, url: "/colaborador/oficina/ordens.html?os=8" }]]));
    const lista = await servico.listar(admin, 1);
    assert.equal(lista.origem.tipo, type);
    assert.equal(lista.podeAnexar, false);
    assert.equal(lista.podeExcluir, false);
    await assert.rejects(servico.incluir(admin, 1, arquivo()), status(403));
    await assert.rejects(servico.excluir(admin, 1, 1), status(403));
    assert.equal(estado.arquivos.length, 0);
    assert.equal(estado.auditoria.length, 0);
  }
});

test("limite de 12 anexos é aplicado dentro da transação", async () => {
  const { servico, estado } = repositorio();
  const resultados = await Promise.allSettled(Array.from({ length: LIMITE_ANEXOS + 1 }, () => servico.incluir(admin, 1, arquivo())));
  assert.equal(resultados.filter(r => r.status === "fulfilled").length, LIMITE_ANEXOS);
  const erro = resultados.find(r => r.status === "rejected");
  assert.equal(erro.reason.status, 409);
  assert.equal(estado.arquivos.length, LIMITE_ANEXOS);
  assert.equal((await servico.listar(admin, 1)).podeAnexar, false);
});

test("falha de auditoria desfaz inclusão e exclusão; falha de banco não vira lista vazia", async () => {
  const { servico, estado } = repositorio();
  estado.falhaAuditoria = true;
  await assert.rejects(servico.incluir(admin, 1, arquivo()), /AUDITORIA_INDISPONIVEL/);
  assert.equal(estado.arquivos.length, 0);
  estado.falhaAuditoria = false;
  const salvo = await servico.incluir(admin, 1, arquivo());
  estado.falhaAuditoria = true;
  await assert.rejects(servico.excluir(admin, 1, salvo.id), /AUDITORIA_INDISPONIVEL/);
  assert.equal(estado.arquivos.length, 1);
  estado.falhaBanco = Object.assign(new Error("CONEXAO_INDISPONIVEL"), { code: "ECONNREFUSED" });
  await assert.rejects(servico.listar(admin, 1), /CONEXAO_INDISPONIVEL/);
});

test("rotas multipart, metadados e download autenticado mantêm cabeçalhos seguros", async t => {
  const { servico } = repositorio();
  const app = express();
  const router = express.Router();
  app.use((req, _res, next) => {
    const papel = req.get("X-Test-Role");
    const pessoa = papel === "leitor" ? leitor : admin;
    req.usuario = pessoa.usuario;
    req.of = pessoa.of;
    if (papel === "sem-acesso") req.of = { "contas-pagar": false };
    next();
  });
  const wrap = fn => (req, res, next) => Promise.resolve().then(() => fn(req, res, next)).catch(next);
  const exigir = nome => (req, res, next) => req.of[nome] ? next() : res.status(403).json({ erro: "Sem acesso." });
  montarAnexos(router, exigir, wrap, servico);
  app.use("/colaborador/api/oficina", router);
  app.use((error, _req, res, _next) => res.status(error.status || 500).json({ erro: error.message }));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const base = `http://127.0.0.1:${server.address().port}/colaborador/api/oficina/contas-pagar/1/anexos`;
  const form = bytes => {
    const value = new FormData();
    value.set("arquivo", new Blob([bytes], { type: "application/pdf" }), "nota.pdf");
    return value;
  };
  assert.equal((await fetch(base, { headers: { "X-Test-Role": "sem-acesso" } })).status, 403);
  assert.equal((await fetch(base, { method: "POST", headers: { "X-Test-Role": "leitor" }, body: form(pdf) })).status, 403);
  const created = await fetch(base, { method: "POST", body: form(pdf) });
  assert.equal(created.status, 201, await created.clone().text());
  const { anexo } = await created.json();
  assert.equal(anexo.mime, "application/pdf");
  assert.equal(anexo.url, `/colaborador/api/oficina/contas-pagar/1/anexos/${anexo.id}`);
  assert.equal("corpo" in anexo, false);
  const view = await fetch(base + "/" + anexo.id, { headers: { "X-Test-Role": "leitor" } });
  assert.equal(view.status, 200);
  assert.match(view.headers.get("content-disposition"), /^inline;/);
  assert.match(view.headers.get("cache-control"), /no-store/);
  assert.equal(view.headers.get("x-content-type-options"), "nosniff");
  assert.match(view.headers.get("content-security-policy"), /sandbox/);
  assert.equal(view.headers.get("cross-origin-resource-policy"), "same-origin");
  assert.deepEqual(Buffer.from(await view.arrayBuffer()), pdf);
  const download = await fetch(base + "/" + anexo.id + "?download=1");
  assert.match(download.headers.get("content-disposition"), /^attachment;/);
  assert.equal((await fetch(base, { method: "POST", body: form(Buffer.alloc(LIMITE_ARQUIVO + 1)) })).status, 413);
  assert.equal((await fetch(base + "/" + anexo.id + "/excluir", { method: "POST", headers: { "X-Test-Role": "leitor" } })).status, 403);
  const remove = await fetch(base + "/" + anexo.id + "/excluir", { method: "POST" });
  assert.equal(remove.status, 200);
  assert.equal((await remove.json()).ok, true);
});

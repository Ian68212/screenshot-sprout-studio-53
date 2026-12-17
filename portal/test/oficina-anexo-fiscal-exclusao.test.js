import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const server=await readFile(new URL("../src/oficina/notas-anexadas.js",import.meta.url),"utf8");
const ui=await readFile(new URL("../public/oficina/operacao.js",import.meta.url),"utf8");

test("exclusão simples fica restrita a remessa/retorno anexados somente em PDF",()=>{
  const start=server.indexOf("export async function excluirDocumentoFiscalAnexado");
  const end=server.indexOf("export async function importarRemessaPdf",start);
  const block=server.slice(start,end);
  assert.match(block,/remessaPdfAutomatico/);
  assert.match(block,/remessaPdfManual/);
  assert.match(block,/retornoPdfManual/);
  assert.match(block,/of_titulo/);
  assert.match(block,/retorno vinculado/);
  assert.match(block,/possui XML ou validação fiscal/);
  assert.match(block,/DELETE FROM of_documento_arquivo/);
});

test("interface diferencia PDF recebido de XML fiscal validado",()=>{
  assert.match(ui,/Documento recebido · validação eletrônica pendente/);
  assert.match(ui,/Anexe o XML autorizado para confirmar a NF-e eletronicamente/);
  assert.match(ui,/Excluir documento anexado/);
  assert.match(ui,/Esta ação não cancela uma NF-e na SEFAZ/);
});

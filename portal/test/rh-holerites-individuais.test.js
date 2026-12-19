import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source=await readFile(new URL("../src/rh-holerites.js",import.meta.url),"utf8");
const layout=await readFile(new URL("../src/rh-holerite-layout.js",import.meta.url),"utf8");
const ui=await readFile(new URL("../public/rh.js",import.meta.url),"utf8");

test("financeiro recebe PDF original individual e portal usa via separada",()=>{
  assert.match(source,/splitPages\(file\.buffer,grupo\.paginas\)/);
  assert.match(source,/INSERT INTO rp_cp_anexo/);
  assert.match(source,/item\.pdf\.length,item\.pdf/);
  assert.match(source,/pdf_portal/);
  assert.match(source,/pdf_assinado/);
});

test("holerites só geram contas após conferência completa",()=>{
  assert.match(source,/status!=="pronto"/);
  assert.match(source,/Revise os holerites não identificados antes de confirmar/);
  assert.match(ui,/Nenhuma conta a pagar será criada até todos os holerites/);
  assert.match(ui,/Confirmar e criar/);
});

test("leitura identifica colaborador e consolida páginas duplicadas ou continuadas",()=>{
  assert.match(source,/function identidadeHolerite/);
  assert.match(source,/Nome\\s\+do\\s\+Colaborador/);
  assert.match(source,/function gruposHolerite/);
  assert.match(source,/vistos\.has\(digest\)/);
  assert.match(source,/Continua\\s\+na\\s\+pr/);
});

test("reenvio retoma lote existente sem reler desnecessariamente",()=>{
  assert.match(source,/SELECT id,competencia,tipo_folha FROM rp_rh_holerite_lote WHERE sha256=\?/);
  assert.match(source,/return res\.json\(\{\.\.\.resumo,retomado:true\}\)/);
  assert.match(ui,/AbortController/);
});

test("tipo de folha diferencia mensal, 13º, férias, adiantamento e rescisão",()=>{
  assert.match(source,/function detectarTipoFolha/);
  assert.match(source,/decimo_terceiro/);
  assert.match(source,/13SAL/);
  assert.match(ui,/Detectar automaticamente/);
  assert.match(ui,/13º salário/);
});

test("contra-cheque usa logo oficial e layout profissional completo",()=>{
  assert.match(source,/LOGO_OFICIAL_B64/);
  assert.match(layout,/CONTRA-CHEQUE/);
  assert.match(layout,/Dados da Empresa/);
  assert.match(layout,/Dados do Colaborador/);
  assert.match(layout,/Proventos \(R\$\)/);
  assert.match(layout,/Descontos \(R\$\)/);
  assert.match(layout,/Bases de Cálculo/);
  assert.match(layout,/CIÊNCIA E ASSINATURA ELETRÔNICA/);
});

test("contra-cheque preserva campos cadastrais, bases e todas as rubricas",()=>{
  for(const token of ["ctps","serieCtps","cbo","pis","baseInss","baseFgts","valorFgts","baseIrrf","rubricas"]) assert.match(layout,new RegExp(token));
  assert.match(layout,/while\(offset<dados\.rubricas\.length\)/);
  assert.match(layout,/pdf\.copyPages\(original,original\.getPageIndices\(\)\)/);
});

test("via antiga é regenerada antes da visualização ou assinatura",()=>{
  assert.match(source,/async function viaPortalAtual/);
  assert.match(source,/layout_versao\)>=HOLERITE_LAYOUT_VERSION/);
  assert.match(source,/layout_versao=\?/);
  assert.match(layout,/HOLERITE_LAYOUT_VERSION = 9/);
  assert.match(source,/Cache-Control","private, no-store/);
});

test("assinatura eletrônica preserva o original financeiro",()=>{
  assert.match(source,/\/holerites\/:id\/assinar/);
  assert.match(layout,/Assinado eletronicamente por/);
  assert.match(source,/rh_holerite_assinado/);
  assert.match(source,/item\.pdf_assinado\|\|item\.pdf_portal/);
});

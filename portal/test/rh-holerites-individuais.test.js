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
  assert.match(layout,/wr\.fit\("HOLERITE"/);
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
  assert.doesNotMatch(layout,/pdf\.copyPages\(original/);
});

test("via antiga é regenerada antes da visualização ou assinatura",()=>{
  assert.match(source,/async function viaPortalAtual/);
  assert.match(source,/layout_versao\)>=HOLERITE_LAYOUT_VERSION/);
  assert.match(source,/layout_versao=\?/);
  assert.match(layout,/HOLERITE_LAYOUT_VERSION = 11/);
  assert.match(source,/Cache-Control","private, no-store/);
});

test("assinatura eletrônica preserva o original financeiro",()=>{
  assert.match(source,/\/holerites\/:id\/assinar/);
  assert.match(layout,/Assinado eletronicamente por/);
  assert.match(source,/rh_holerite_assinado/);
  assert.match(source,/item\.pdf_assinado\|\|item\.pdf_portal/);
});

test("original is restricted to RH at route level and absent from Meu RH",async()=>{
  const start=source.indexOf('router.get("/holerites/:id/via.pdf",');
  const end=source.indexOf('router.post("/holerites/:id/assinar",',start);
  const snippet=source.slice(start,end);
  let route,queries=0;
  const router={get:(_path,handler)=>{route=handler}};
  const q=async()=>{queries++;return [{id:1,pdf:Buffer.from("original"),competencia:"2026-12",nome:"Teste"}]};
  const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
  await new AsyncFunction("router","q","ready","safeName","viaPortalAtual","holeriteModeloConferido",snippet)(router,q,async()=>{} ,x=>x,async()=>({pdf_atual:Buffer.from("modelo"),competencia:"2026-12",nome:"Teste"}),async()=>true);
  function response(){return {code:200,status(n){this.code=n;return this},json(x){this.body=x;return this},set(){return this},attachment(x){this.filename=x;return this},type(){return this},send(x){this.body=x;return this}}}
  const req={params:{id:"1"},query:{original:"1"},usuario:{id:1},acessoRh:{equipe:false}},next=e=>{throw e};
  let res=response();await route(req,res,next);assert.equal(res.code,403);assert.equal(queries,0);
  res=response();await route({...req,acessoRh:{equipe:true}},res,next);assert.equal(res.code,200);assert.equal(res.body.toString(),"original");
  res=response();await route({...req,query:{}},res,next);assert.equal(res.body.toString(),"modelo");
  const meu=ui.slice(ui.indexOf('if(view==="holerites")'),ui.indexOf('if(view==="folhasAssinar")'));
  assert.doesNotMatch(meu,/Baixar original|original=1/);assert.match(meu,/Assinar holerite/);
  assert.match(ui,/Consultar originais da competência/);
});

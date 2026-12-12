import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../public/"+p,import.meta.url),"utf8");
test("Gestão de Alimentação disponível nos dois painéis com controle de acesso",()=>{
 for(const [html,js] of [["homologacao/index.html","homologacao/homologacao.js"],["painel/homologacao/index.html","painel/homologacao/colaborador-base.js"]]){
  assert.match(read(html),/<button\b[^>]*data-tab="gestao-alimentacao"[^>]*data-matriz="gestao-alimentacao"[^>]*hidden/);
  assert.match(read(js),/if\(tab==="gestao-alimentacao"\)/);
  assert.match(read(js),/\/colaborador\/alimentacao-gestao\.html/);
 }
 assert.match(read("menu-organizacao.js"),/gestao-alimentacao/);
 assert.match(read("rh.js"),/Minha Refeição/);
});

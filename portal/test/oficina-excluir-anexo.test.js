import test from "node:test";
import assert from "node:assert/strict";
import { excluirDocumentoFiscalAnexado } from "../src/oficina/notas-anexadas.js";
function fixture({tipo="Retorno",semTabela=true,dependencia=false,titulo=false,validado=false}={}) {
 const chamadas=[];
 const db=async(sql,args)=>{chamadas.push(sql);if(sql.startsWith("SELECT id,tipo"))return [{id:19,tipo,estado:"Registrado",dados:JSON.stringify(validado?{}:tipo==="Retorno"?{retornoPdfManual:true}:{remessaPdfManual:true})}];if(sql.startsWith("SELECT id FROM of_titulo"))return titulo?[{id:1}]:[];if(sql.startsWith("SELECT id FROM of_documento"))return dependencia?[{id:20}]:[];if(sql.startsWith("DELETE FROM of_nota_externa")&&semTabela)throw Object.assign(Error("Tabela inexistente"),{code:"ER_NO_SUCH_TABLE"});if(sql.startsWith("DELETE"))return {affectedRows:1};throw Error(sql);};return {db,chamadas};}
test("exclui PDF de retorno legado sem tabela de anexos externos",async()=>{const f=fixture();assert.deepEqual(await excluirDocumentoFiscalAnexado(f.db,{id:95},19),{id:19,tipo:"Retorno",excluido:true});assert.ok(f.chamadas.some(s=>s.startsWith("DELETE FROM of_documento WHERE")));});
test("exclui remessa PDF sem retorno vinculado",async()=>{const f=fixture({tipo:"Remessa"});assert.equal((await excluirDocumentoFiscalAnexado(f.db,{id:95},19)).excluido,true);});
test("preserva bloqueios de remessa vinculada, título e documento validado",async()=>{for(const opt of [{tipo:"Remessa",dependencia:true},{titulo:true},{validado:true}]){const f=fixture(opt);await assert.rejects(excluirDocumentoFiscalAnexado(f.db,{id:95},19));assert.ok(!f.chamadas.some(s=>s.startsWith("DELETE")));}});

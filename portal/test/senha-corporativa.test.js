import test from "node:test";
import assert from "node:assert/strict";
import {alterarCorporativa} from "../src/senha-corporativa.js";

const usuario = {id:1,email:"conta@example.invalid"};
function ambiente(falhaCommit) {
  let commits=0, alteracoes=0;
  let estado={revisao:3,sessoes:1,reservado:false};
  const servicos={
    preparar:async()=>{}, validar:async()=>true, auditar:async()=>{}, sincronizar:async()=>{},
    api:{localizar:async()=>"caixa",alterar:async()=>{
      assert.deepEqual(estado,{revisao:4,sessoes:0,reservado:true});
      alteracoes++;
    }},
    async transacao(fn) {
      const temp={...estado};
      const resultado=await fn(async sql=>{
        if(sql.startsWith("SELECT") && sql.includes("FROM usuarios")) return [{...usuario,ativo:1,auth_revision:temp.revisao,reservado:temp.reservado}];
        if(sql.startsWith("SELECT usuario_id"))return temp.sessoes?[{usuario_id:1}]:[];
        if(sql.includes("auth_revision=auth_revision+1")){temp.revisao++;temp.reservado=true;}
        if(sql.startsWith("DELETE FROM sessoes"))temp.sessoes=0;
        if(sql.includes("SET bloqueado_ate=NULL"))temp.reservado=false;
      });
      if(++commits===falhaCommit)throw Error("Commit indisponível");
      estado=temp;
      return resultado;
    }
  };
  return {servicos,estado:()=>estado,alteracoes:()=>alteracoes};
}
const trocar=ctx=>alterarCorporativa(usuario,"sessao","anterior","Nova-Sintetica42!","local",ctx.servicos);
test("queda no primeiro commit impede o PATCH",async()=>{
  const ctx=ambiente(1);await assert.rejects(trocar(ctx));assert.equal(ctx.alteracoes(),0);
});
test("queda após o PATCH conserva a revogação já confirmada e informa pendência",async()=>{
  const ctx=ambiente(2);assert.equal((await trocar(ctx)).pendente,true);
  assert.equal(ctx.alteracoes(),1);assert.deepEqual(ctx.estado(),{revisao:4,sessoes:0,reservado:true});
});
test("troca confirmada libera novo login sem restaurar sessões anteriores",async()=>{
  const ctx=ambiente();assert.ok((await trocar(ctx)).mensagem);assert.equal(ctx.alteracoes(),1);
  assert.deepEqual(ctx.estado(),{revisao:4,sessoes:0,reservado:false});
});

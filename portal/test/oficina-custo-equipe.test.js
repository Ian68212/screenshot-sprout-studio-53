import test from "node:test";
import assert from "node:assert/strict";
import { registrarCustoEtapa, apurarCustoEquipe } from "../src/oficina/custo-equipe.js";
function fixture(){
 let total=0, dados=null, taxas={1:6000,2:3000};
 const db=async(sql,args)=>{
  if(sql.startsWith("SELECT segundos"))return [{total}];
  if(sql.startsWith("SELECT dados"))return dados?[{dados}]:[];
  if(sql.startsWith("SELECT u.id"))return args.map(id=>({id,custo_hora:taxas[id]??null}));
  if(sql.startsWith("INSERT INTO of_custo_etapa")){dados=args[1];return {affectedRows:1};}
  throw Error(sql);
 };
 return {set(t){total=t;},taxas,async registrar(ids,ativo=true){await registrarCustoEtapa(db,1,{responsaveis:ids.map(id=>({id}))},ativo);},apurar(){return apurarCustoEquipe([{id:1,segundos:total}],dados?[{item:1,dados}]:[]);}};
}
test("custo de equipe conserva tarifas anteriores e desconta pausas",async()=>{
 const f=fixture();await f.registrar([1,2]);f.set(1800);await f.registrar([1,2],false);
 assert.deepEqual(f.apurar(),{custo:4500,segundosCobertos:1800,segundosTotais:1800,completo:true});
 f.taxas[1]=8000;await f.registrar([1]);f.set(3600);await f.registrar([1],false);
 assert.deepEqual(f.apurar(),{custo:8500,segundosCobertos:3600,segundosTotais:3600,completo:true});
});
test("mudança de equipe durante execução não reprecifica período anterior",async()=>{
 const f=fixture();await f.registrar([1]);f.set(900);await f.registrar([1,2]);f.set(2700);
 assert.deepEqual(f.apurar(),{custo:6000,segundosCobertos:2700,segundosTotais:2700,completo:true});
});
test("tempo legado e equipe sem tarifa ficam fora da cobertura",async()=>{
 const f=fixture();f.set(600);await f.registrar([1,3]);f.set(1200);await f.registrar([1]);f.set(1800);
 assert.deepEqual(f.apurar(),{custo:1000,segundosCobertos:600,segundosTotais:1800,completo:false});
});
test("sem apontamentos não apresenta cobertura completa",()=>{
 assert.deepEqual(apurarCustoEquipe([{id:1,segundos:0}],[]),{custo:0,segundosCobertos:0,segundosTotais:0,completo:false});
});

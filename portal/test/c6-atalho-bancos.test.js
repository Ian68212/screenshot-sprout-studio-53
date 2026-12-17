import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
const ui=readFileSync(new URL("../public/oficina/contas-bancarias.js",import.meta.url),"utf8");
const receiving=readFileSync(new URL("../public/oficina/contas-receber.js",import.meta.url),"utf8");
const bankSource=ui.slice(ui.indexOf("async function loadC6Status()"),ui.indexOf("async function load(){"));
function bank(status,payload){
 const els=Object.fromEntries(["c6Open","c6Summary","c6BankStatus","c6Manage"].map(id=>[id,{hidden:true,dataset:{}}]));
 const urls=[];const scope={$:id=>els[id],fetch:async()=>({status,ok:status===200,json:async()=>payload}),location:{assign:x=>urls.push(x)}};
 vm.createContext(scope);vm.runInContext(bankSource,scope);
 return {els,urls,scope};
}
test("atalhos C6 usam os mesmos diálogos de Contas a Receber",async()=>{
 const b=bank(200,{ambiente:"homologacao",config:{ready:false},conta:null});
 await b.scope.loadC6Status();assert.equal(b.els.c6Open.hidden,false);assert.match(b.els.c6BankStatus.textContent,/Aguardando credenciamento/);
 b.els.c6Open.onclick();b.els.c6Manage.onclick();
 assert.deepEqual(b.urls,["contas-receber.html?c6=configuracao&origem=contas-bancarias","contas-receber.html?c6=gestao&origem=contas-bancarias"]);
});
test("status de credenciais não confirma conexão, emissão permanece bloqueada",async()=>{
 const b=bank(200,{ambiente:"homologacao",config:{ready:true},conta:{label:"Conta oficial"}});
 await b.scope.loadC6Status();assert.match(b.els.c6BankStatus.textContent,/teste de conexão necessário/);assert.match(b.els.c6BankStatus.textContent,/Emissão real bloqueada/);
});
test("sem autorização não exibe configuração bancária",async()=>{
 const b=bank(403);await b.scope.loadC6Status();assert.match(b.els.c6BankStatus.textContent,/reservada ao administrador/);
});
async function landing(mode,permissions,stale=false){
 const actions=[];const btn={hidden:true};
 const scope={URLSearchParams,location:{search:"?c6="+mode+"&origem=contas-bancarias",assign:x=>actions.push(x)},$:()=>btn,permissions,stale,notice:s=>actions.push(s),c6Open:()=>actions.push("config"),c6ManageOpen:()=>actions.push("gestao"),alertIn:()=>{},c6InitialLoad:Promise.resolve()};
 vm.createContext(scope);vm.runInContext(receiving.slice(receiving.indexOf("// Entrada pelo atalho")),scope);await Promise.resolve();return {actions,btn};
}
test("a entrada direta mantém as permissões do servidor e permite retornar",async()=>{
 let r=await landing("configuracao",{c6:true});assert.deepEqual(r.actions,["config"]);assert.equal(r.btn.hidden,false);r.btn.onclick();assert.equal(r.actions[1],"contas-bancarias.html");
 r=await landing("gestao",{c6Gestao:true});assert.deepEqual(r.actions,["gestao"]);
 r=await landing("configuracao",{});assert.match(r.actions[0],/não possui permissão/);
 r=await landing("configuracao",{c6:true},true);assert.match(r.actions[0],/Não foi possível/);
});

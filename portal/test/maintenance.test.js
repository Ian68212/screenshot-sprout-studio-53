import test from "node:test";
import assert from "node:assert/strict";
import { maintenanceDecision, isGlobalAdmin } from "../src/maintenance.js";
const decision=(overrides={})=>maintenanceDecision({active:true,admin:false,route:"/api/contas",method:"GET",emergencyLogin:false,...overrides});
test("portal normal e administrador autenticado mantêm acesso",()=>{
  assert.equal(decision({active:false}),"allow");
  assert.equal(decision({admin:true}),"allow");
  assert.equal(isGlobalAdmin({ativo:true,perfil:"admin",senha_provisoria:false}),true);
  assert.equal(isGlobalAdmin({ativo:true,perfil:"gestor"}),false);
  assert.equal(isGlobalAdmin({ativo:true,perfil:"admin",senha_provisoria:true}),false);
});
test("manutenção bloqueia operações, arquivos e login comum",()=>{
  for(const route of ["/","/painel/oficial/","/api/eu","/api/contas","/documentos/arq.pdf","/api/sessao-app/desafio"])
    assert.equal(decision({route}),"block");
  assert.equal(decision({route:"/api/login",method:"POST"}),"block");
  assert.equal(decision({route:"/api/contas",method:"POST",emergencyLogin:true}),"block");
});
test("exceções restritas ao login administrativo e tela de espera",()=>{
  for(const route of ["/manutencao.html","/manutencao.css","/manutencao.js","/admin-acesso.html","/admin-acesso.js"])
    assert.equal(decision({route}),"allow");
  assert.equal(decision({route:"/admin-acesso.html",method:"POST"}),"block");
  assert.equal(decision({route:"/api/login",method:"POST",emergencyLogin:true}),"allow");
});
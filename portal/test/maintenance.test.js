import test from "node:test";
import assert from "node:assert/strict";
import { maintenanceDecision } from "../src/maintenance.js";
import { MAINTENANCE_OWNER_EMAIL, isMaintenanceOwner } from "../src/maintenance-owner.js";
const decision=(overrides={})=>maintenanceDecision({active:true,admin:false,route:"/api/contas",method:"GET",emergencyLogin:false,...overrides});
test("portal normal e somente o administrador principal mantêm acesso",()=>{
  assert.equal(decision({active:false}),"allow");
  assert.equal(decision({admin:true}),"allow");
  assert.equal(isMaintenanceOwner({ativo:true,perfil:"admin",senha_provisoria:false,email:MAINTENANCE_OWNER_EMAIL}),true);
  assert.equal(isMaintenanceOwner({ativo:1,perfil:"admin",senha_provisoria:false,email:MAINTENANCE_OWNER_EMAIL.toUpperCase()}),true);
  const otherAdmin = isMaintenanceOwner({ativo:true,perfil:"admin",email:"outro@rodrinoxpro.com.br"});
  assert.equal(otherAdmin,false);
  assert.equal(decision({admin:otherAdmin,route:"/painel/oficial/"}),"block");
  assert.equal(decision({admin:otherAdmin,route:"/api/manutencao/admin",method:"POST"}),"block");
  assert.equal(isMaintenanceOwner({ativo:true,perfil:"admin",email:"arraian@rodriguespro.com.br"}),false);
  assert.equal(isMaintenanceOwner({ativo:false,perfil:"admin",email:MAINTENANCE_OWNER_EMAIL}),false);
  assert.equal(isMaintenanceOwner({ativo:true,perfil:"gestor",email:MAINTENANCE_OWNER_EMAIL}),false);
  assert.equal(isMaintenanceOwner({ativo:true,perfil:"admin",senha_provisoria:true,email:MAINTENANCE_OWNER_EMAIL}),false);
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
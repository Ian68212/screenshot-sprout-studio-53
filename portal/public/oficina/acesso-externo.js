import { montarPainel } from "./rede-painel.js?v=dashboard-largura-total-20261218";
const loginCard=document.getElementById("loginCard"),painelExterno=document.getElementById("painelExterno"),form=document.getElementById("loginForm"),status=document.getElementById("status"),root=document.getElementById("painel");
let token=sessionStorage.getItem("rp_acesso_externo")||"";
async function apiPainel(params){
  const r=await fetch("/colaborador/api/acompanhamento-os/rede/painel?"+params,{cache:"no-store",credentials:"omit",headers:{Authorization:"Bearer "+token}});
  if(r.status===404||r.status===401){sessionStorage.removeItem("rp_acesso_externo");token="";mostrarLogin();throw Error("Sua sessão expirou. Entre novamente.");}
  if(!r.ok)throw Error("Não foi possível consultar os equipamentos.");
  return r.json();
}
async function enviarRemessa(os,dados){
  const r=await fetch("/colaborador/api/acompanhamento-os/rede/remessas/"+os,{method:"POST",cache:"no-store",credentials:"omit",headers:{Authorization:"Bearer "+token,"X-Portal":"1"},body:dados});
  if(!r.ok){let m="Não foi possível anexar a nota de remessa.";try{const e=await r.json();m=e.erro||e.message||m}catch{}throw Error(m)}
  return r.json();
}
function mostrarLogin(mensagem=""){document.body.classList.remove("rede-dashboard-ativa");loginCard.hidden=false;painelExterno.hidden=true;status.textContent=mensagem;}
async function abrirPainel(){document.body.classList.add("rede-dashboard-ativa");loginCard.hidden=true;painelExterno.hidden=false;root.replaceChildren();await montarPainel(root,apiPainel,false,enviarRemessa);}
form.addEventListener("submit",async e=>{e.preventDefault();const botao=form.querySelector("button");botao.disabled=true;status.textContent="Validando acesso…";try{
 const r=await fetch("/colaborador/api/acompanhamento-os/rede/login",{method:"POST",credentials:"omit",cache:"no-store",headers:{"Content-Type":"application/json","X-Portal":"1"},body:JSON.stringify({usuario:form.usuario.value.trim(),senha:form.senha.value})});
 const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.erro||"Usuário ou senha inválidos.");
 token=d.token;sessionStorage.setItem("rp_acesso_externo",token);form.reset();status.textContent="";await abrirPainel();
}catch(err){status.textContent=err.message}finally{botao.disabled=false}});
document.getElementById("sair").addEventListener("click",()=>{sessionStorage.removeItem("rp_acesso_externo");token="";root.replaceChildren();mostrarLogin();});
if(token)abrirPainel().catch(()=>mostrarLogin("Sua sessão expirou. Entre novamente."));
"use strict";(async()=>{try{const r=await fetch("/colaborador/api/eu",{credentials:"same-origin",cache:"no-store"});if(r.status===401){location.replace("/colaborador/");return}if(!r.ok)throw Error("Falha ao validar sessão");const u=await r.json();const policy=await fetch("/colaborador/api/menu/minhas",{credentials:"same-origin",cache:"no-store"}).then(r=>r.ok?r.json():null);if(u.perfil!=="admin"&&!policy?.botoes?.["admin.pessoas"]){document.body.innerHTML='<main style="max-width:600px;margin:12vh auto;padding:30px;font:16px Arial;color:#142c46;background:#fff;border-radius:14px"><h1>Acesso restrito</h1><p>Este ambiente é exclusivo para administradores da Rodrinox Pro.</p><a href="/colaborador/painel.html">Voltar ao Portal do Colaborador</a></main>';document.body.style.visibility="visible";return}if(u.perfil!=="admin"){
  const button=document.querySelector('[data-admin-tab="permissoes"]');
  const allowed=policy?.botoes?.["admin.permissoes"]===true;
  if(button){
    button.hidden=!allowed;
    if(allowed){
      const openMatrix=()=>location.assign("/colaborador/matriz-delegada.html");
      if(new URLSearchParams(location.search).get("aba")==="permissoes"){openMatrix();return;}
      button.addEventListener("click",event=>{
        event.preventDefault();
        event.stopImmediatePropagation();
        openMatrix();
      },true);
    }
  }
}
window.rpPeoplePolicy=policy;window.rpGlobalAdmin=u.perfil==="admin";document.body.style.visibility="visible";const menu=document.createElement("script");menu.src="./menu-acesso.js?v=matriz-modulos-2";menu.async=false;document.body.appendChild(menu);const cp=document.createElement("script");cp.src="./central-permissoes.js?v=matriz-20261204";cp.async=false;document.body.appendChild(cp);const ge=document.createElement("script");ge.src="/colaborador/homologacao/gestao-empresarial.js?v=favorecido-0e3d3cf1";ge.async=false;document.body.appendChild(ge);const wm=document.createElement("script");wm.src="/colaborador/homologacao/central-meta.js?v=1";wm.async=false;document.body.appendChild(wm);const ca=document.createElement("script");ca.src="/colaborador/homologacao/central-atendimento.js?v=os-whatsapp-20261202";ca.async=false;document.body.appendChild(ca);const nt=document.createElement("script");nt.src="/colaborador/atendimento-alerta.js?v=alerta-sonoro-20261128";nt.async=false;document.body.appendChild(nt);const sc=document.createElement("script");sc.src="./colaborador-base.js?v=shared-navigation-2";sc.async=false;document.body.appendChild(sc);const ad=document.createElement("script");ad.src="./admin-integracao.js?v=shared-people-2";ad.async=false;document.body.appendChild(ad)}catch{document.body.innerHTML='<main style="padding:40px;color:#fff;font:16px Arial"><h2>Não foi possível validar seu acesso.</h2><a style="color:#9bd2ff" href="/colaborador/">Voltar ao login</a></main>';document.body.style.visibility="visible"}})();
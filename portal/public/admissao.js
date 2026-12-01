(()=>{"use strict";
const form=document.getElementById("cadastro"),status=document.getElementById("status"),button=form.querySelector("button");
let token=new URLSearchParams(location.hash.slice(1)).get("token");
history.replaceState(null,"",location.pathname);
const api=async(action,body)=>{const r=await fetch("./api/admissao-publica/"+action,{method:"POST",credentials:"omit",cache:"no-store",referrerPolicy:"no-referrer",headers:{"Content-Type":"application/json","X-Portal":"1"},body:JSON.stringify(body)});if(!r.ok){const e=await r.json().catch(()=>({}));throw Error(r.status===404?"Convite inválido, expirado ou já utilizado. Solicite outro ao RH.":e.erro||"Não foi possível concluir. Tente novamente ou contate o RH.");}return r.json();};
if(!token||!/^[A-Za-z0-9_-]{43}$/.test(token)){status.textContent="Abra o link individual enviado pelo RH.";return;}
api("consultar",{token}).then(()=>{status.textContent="Convite válido. Preencha os campos abaixo.";form.hidden=false;}).catch(e=>{status.textContent=e.message;});
form.addEventListener("submit",async e=>{e.preventDefault();button.disabled=true;status.textContent="Enviando cadastro...";const dados=Object.fromEntries(new FormData(form));dados.uf=dados.uf.trim().toUpperCase();try{await api("enviar",{token,dados});token=null;form.reset();form.hidden=true;status.textContent="Cadastro recebido! Aguarde o contato do RH para as próximas etapas.";}catch(err){status.textContent=err.message;}finally{button.disabled=false;}});
})();
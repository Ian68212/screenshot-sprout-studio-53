"use strict";
document.querySelector("button").onclick = async () => {
  try {
    const res = await fetch("/colaborador/api/logout", {method:"POST",headers:{"X-Portal":"1"}});
    if (!res.ok) throw Error();
    location.replace("/colaborador/");
  } catch { document.querySelector("[role=status]").textContent="Não foi possível sair. Tente novamente."; }
};
async function conferir() {
  try {
    const res=await fetch("/colaborador/api/eu",{cache:"no-store"});
    if(res.status===401) return location.replace("/colaborador/");
    if(res.ok && (await res.json()).semModulos===false) location.replace("/colaborador/oficial/");
  } catch { /* Tentar novamente quando a conexão voltar. */ }
}
window.addEventListener("focus",conferir);
setInterval(()=>{if(!document.hidden) conferir();},15000);

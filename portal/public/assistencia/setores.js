(() => {
 const api="/colaborador/api/assistencia-tecnica";
 window.renderAssistenciaSetor=async function(container,setor){
  const nav=document.querySelector('#menu [data-tab="assistencia-tecnica"]');
  if(!nav||nav.hidden||!["pcp","almoxarifado","qualidade"].includes(setor))return;
  const panel=document.createElement("section");panel.className="cp cp-pcp";container.prepend(panel);
  try{
   const resp=await fetch(api+"/setor/"+setor,{credentials:"same-origin",cache:"no-store"});
   if(!resp.ok)throw Error();const rows=await resp.json();if(!rows.length||!panel.isConnected){panel.remove();return;}
   const title=document.createElement("h3");title.textContent={pcp:"Fabricação para assistência",almoxarifado:"Componentes solicitados pela assistência",qualidade:"Equipamentos aguardando teste técnico"}[setor];panel.append(title);
   for(const row of rows){
    const b=document.createElement("button");b.type="button";b.className="cp-link";b.textContent=[row.protocolo,row.modelo,row.dados?.produto,row.dados?.quantidade].filter(Boolean).join(" · ");
    b.onclick=()=>{window.rpAssistenciaOrigem="?chamado="+encodeURIComponent(row.id);nav.click();};
    const p=document.createElement("p");p.append(b);panel.append(p);
   }
  }catch{panel.remove();}
 };
})();

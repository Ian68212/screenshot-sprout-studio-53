(()=>{
 const el=id=>document.getElementById("rh-"+id);
 const campos=[
  ["entradas","Registraram entrada hoje","#62a9ff","M3 12h13m-5-5 5 5-5 5M18 4h3v16h-3"],
  ["presentes","Presentes na empresa","#54d29c","M3 21h18M5 20V4h14v16M9 8h2m2 0h2m-6 4h2m2 0h2"],
  ["almoco","Em horário de almoço","#f3c04d","M4 3v6q3 4 6 0V3M7 3v18M18 3q-6 7 0 11v7M18 3v11"],
  ["retornos","Retornaram do almoço","#56d9cf","M9 5l-6 6 6 6M4 11h10q6 0 6 7"],
  ["encerrados","Encerraram o expediente","#bd97ff","M4 4h7v16H4zM9 12h12m-5-5 5 5-5 5"],
  ["faltas","Ausências / faltas","#ff8386","M12 3L2 21h20zM12 9v5m0 2v2"]
 ];
 const nomes=Object.fromEntries(campos.map(([k,n])=>[k,n]));
 const endpoint="/colaborador/api/monitoramento/presenca-rh";
 let busy=false,ultimo=null,selecionado=null,pessoas=[],versao=0;
 function listar(){
   const termo=el("busca").value.trim().toLocaleLowerCase("pt-BR");
   const filtrados=pessoas.filter(p=>(p.nome+" "+p.setor).toLocaleLowerCase("pt-BR").includes(termo));
   el("quantidade").textContent=filtrados.length+" colaborador(es)";el("lista").replaceChildren();
   for(const p of filtrados){
     const item=document.createElement("article"),info=document.createElement("div"),nome=document.createElement("strong"),dados=document.createElement("small");
     if(p.foto?.startsWith("/colaborador/")){const img=document.createElement("img");img.src=p.foto;img.alt="";item.append(img);}
     nome.textContent=[p.nome,p.setor].filter(Boolean).join(" · ");
     dados.textContent="Entrada "+(p.entrada||"—")+" · Intervalo "+(p.intervalo||"—")+" · Retorno "+(p.retorno||"—")+" · Saída "+(p.saida||"—")+" · "+(nomes[p.situacao]||"Situação pendente");
     info.append(nome,dados);item.append(info);el("lista").append(item);
   }
 }
 async function detalhes(k){
   const n=++versao;selecionado=k;pessoas=[];el("lista").replaceChildren();el("busca").value="";el("titulo").textContent=nomes[k];el("quantidade").textContent="Consultando…";el("detalhes").showModal();
   try{const r=await fetch(endpoint+"?grupo="+k,{cache:"no-store"});if(!r.ok)throw Error();const d=await r.json();if(n!==versao)return;if(d.desatualizado||d.indicadores[k]==null)throw Error();pessoas=d.pessoas;listar();}
   catch{if(n===versao)el("quantidade").textContent="Detalhes indisponíveis";}
 }
 const botoes=new Map();
 for(const [k,n,cor,path] of campos){
   const b=document.createElement("button");b.disabled=true;
   b.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="'+cor+'" stroke-width="2"><path d="'+path+'"/></svg><span></span><b>—</b>';
   b.querySelector("span").textContent=n;b.querySelector("b").style.color=cor;b.onclick=()=>detalhes(k);
   botoes.set(k,b);el("indicadores").append(b);
 }
 el("fechar").onclick=()=>el("detalhes").close();
 el("detalhes").onclose=()=>{versao++;selecionado=null;pessoas=[];el("lista").replaceChildren();};el("busca").oninput=listar;
 async function atualizar(){
   if(busy)return;busy=true;let falha=false;
   try{const r=await fetch(endpoint,{cache:"no-store",signal:AbortSignal.timeout(25000)});if([401,403].includes(r.status)){ultimo=null;if(selecionado)el("detalhes").close();}if(!r.ok)throw Error();ultimo=await r.json();}
   catch{falha=true;}finally{busy=false;}
   if(ultimo?.data!==new Date().toLocaleDateString("sv-SE",{timeZone:"America/Sao_Paulo"}))ultimo=null;
   for(const [k,b] of botoes){const v=ultimo?.indicadores[k];b.querySelector("b").textContent=v??"—";b.disabled=!(ultimo?.detalhes && v!=null && !falha && !ultimo.desatualizado);}
   el("atualizacao").textContent=(ultimo?.atualizado_em?(falha||ultimo.desatualizado?"Desatualizado · ":"Atualizado ")+new Date(ultimo.atualizado_em).toLocaleTimeString("pt-BR",{timeZone:"America/Sao_Paulo"}):"Aguardando dados")+" · Gestão de Ponto";
 }
 atualizar();setInterval(atualizar,30000);
})();

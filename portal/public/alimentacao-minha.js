"use strict";
const el=id=>document.getElementById(id);
const api=new URL("api/alimentacao/",location.href);
const labels={registrado:"Pedido confirmado",visualizado:"Visualizado pelo restaurante",producao:"Em produção",pronto:"Pronto",transporte:"Em transporte",entregue:"Entregue",cancelado:"Cancelado"};
async function request(path,body){
 const res=await fetch(new URL(path,api),{credentials:"same-origin",...(body===undefined?{}:{method:"POST",headers:{"Content-Type":"application/json","X-Portal":"1"},body:JSON.stringify(body)})});
 if(!res.ok){let error;try{error=await res.json()}catch{}throw Error(error?.erro||"Não foi possível acessar. Entre no portal e tente novamente.");}
 return res.json();
}
function node(tag,value){const n=document.createElement(tag);n.textContent=value;return n;}
function action(name,callback){const b=node("button",name);b.addEventListener("click",async()=>{b.disabled=true;try{await callback();await load();el("mensagem").textContent="Atualização registrada."}catch(e){el("mensagem").textContent=e.message}finally{b.disabled=false}});return b;}
async function load(){
 const data=await request("minha");
 el("cardapio").replaceChildren();el("pedido").replaceChildren();el("mimos").replaceChildren();
 if(!data.cardapio.length)el("cardapio").append(node("p","Nenhum cardápio publicado para hoje."));
 for(const m of data.cardapio){
 const c=node("article","");if(Number(m.tem_foto)){const img=document.createElement("img");img.src=new URL("minha/foto/"+m.refeicao_id,api).href;img.alt="Foto de "+m.nome;img.className="foto-refeicao";img.loading="lazy";c.append(img);}c.append(node("h3",m.nome),node("p",m.descricao||""),node("small",m.restaurante));
 const b=action("Confirmar refeição",()=>request("minha/pedido",{cardapioId:m.id}));
 b.disabled=Boolean(data.pedido&&data.pedido.status!=="registrado");c.append(b);el("cardapio").append(c);
 }
 const selected=data.cardapio.find(m=>String(m.id)===String(data.pedido?.cardapio_id));
 el("pedido").append(node("p",data.pedido?(selected?.nome||"Refeição registrada")+" — "+(labels[data.pedido.status]||data.pedido.status):"Você ainda não solicitou uma refeição."));
 el("cortesias").hidden=!data.mimos.length;
 for(const m of data.mimos){const c=node("article","");c.append(node("h3",m.nome),node("p",m.descricao||""),node("p",m.aceitou===null?"Você aceita?":Number(m.aceitou)?"Você aceitou.":"Você recusou."),action("Sim, quero",()=>request("minha/mimos/"+m.id,{aceitou:true})),action("Não, obrigado",()=>request("minha/mimos/"+m.id,{aceitou:false})));el("mimos").append(c);}
}
load().catch(e=>el("mensagem").textContent=e.message);
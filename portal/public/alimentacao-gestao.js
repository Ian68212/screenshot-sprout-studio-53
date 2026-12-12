"use strict";
const el=id=>document.getElementById(id);
const api=new URL("api/alimentacao/gestao",location.href);
const brl=v=>Number(v).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
const status={registrado:"Registrado",visualizado:"Visualizado",producao:"Em produção",pronto:"Pronto",transporte:"Em transporte",entregue:"Entregue",cancelado:"Cancelado",revisao:"Em revisão",aguardando_nf:"Aguardando nota fiscal",aguardando_pagamento:"Aguardando pagamento",pago:"Pago"};
const next={registrado:"visualizado",visualizado:"producao",producao:"pronto",pronto:"transporte",transporte:"entregue"};
let busy=false;
async function request(path="",body){
 const u=new URL(api.href+(path?"/"+path:""));if(body===undefined)u.searchParams.set("dia",el("dia").value);
 const r=await fetch(u,{credentials:"same-origin",...(body===undefined?{}:{method:"POST",headers:{"Content-Type":"application/json","X-Portal":"1"},body:JSON.stringify(body)})});
 let data;try{data=await r.json()}catch{}if(!r.ok)throw Error(data?.erro||"Acesso administrativo necessário ou serviço indisponível.");return data;
}
function node(tag,value){const n=document.createElement(tag);n.textContent=value;return n;}
function card(title,...lines){const n=node("article","");n.append(node("h3",title),...lines.map(x=>node("p",x)));return n;}
function render(id,items,fn){const n=el(id);n.replaceChildren(...items.map(fn));if(!items.length)n.append(node("p","Nenhum registro."));}
function options(name,items){for(const s of document.querySelectorAll("select[name='"+name+"']")){const old=s.value;s.replaceChildren(new Option("Selecione",""),...items.map(x=>new Option(x.nome,String(x.id))));s.value=old;}}
async function operate(fn){if(busy)return;busy=true;try{await fn();await load();el("mensagem").textContent="Operação concluída."}catch(e){el("mensagem").textContent=e.message}finally{busy=false}}
async function load(){
 const d=await request();options("restauranteId",d.restaurantes.filter(x=>Number(x.ativo)));options("refeicaoId",d.refeicoes.filter(x=>Number(x.ativo)));
 const valid=d.pedidos.filter(p=>p.status!=="cancelado");const metrics=[["Pedidos",valid.length],["Em produção",valid.filter(p=>p.status==="producao").length],["Entregues",valid.filter(p=>p.status==="entregue").length],["Custo previsto",brl(valid.reduce((a,p)=>a+Number(p.preco),0))]];
 render("indicadores",metrics,x=>card(x[0],String(x[1])));
 render("pedidos",d.pedidos,p=>{const c=card(p.refeicao,"Colaborador #"+p.usuario_id,status[p.status]||p.status,brl(p.preco));if(next[p.status]){const b=node("button","Marcar: "+status[next[p.status]]);b.onclick=()=>operate(()=>request("pedidos/"+p.id+"/status",{status:next[p.status]}));c.append(b);}return c;});
 render("lista-restaurantes",d.restaurantes,x=>{const c=card(x.nome,x.cnpj||"",x.contato||"");const link=document.createElement("input");link.readOnly=true;link.hidden=true;link.setAttribute("aria-label","Link exclusivo do restaurante");const gerar=node("button","Gerar novo link de acesso");gerar.onclick=async()=>{if(!confirm("Gerar um novo link invalida o acesso anterior. Continuar?"))return;gerar.disabled=true;try{const r=await fetch(new URL("api/alimentacao-fornecedor/credencial/"+x.id,location.href),{method:"POST",credentials:"same-origin",headers:{"X-Portal":"1","Content-Type":"application/json"},body:"{}"});if(!r.ok)throw Error("Não foi possível gerar o acesso.");const d=await r.json();const url=new URL("alimentacao-restaurante.html",location.href);url.hash="acesso="+encodeURIComponent(d.token);link.value=url.href;link.hidden=false;link.select();el("mensagem").textContent="Link válido por 30 dias. Compartilhe somente com o restaurante.";}catch(e){el("mensagem").textContent=e.message}finally{gerar.disabled=false}};const revogar=node("button","Revogar acesso");revogar.onclick=async()=>{if(!confirm("Revogar o acesso deste restaurante?"))return;revogar.disabled=true;try{const r=await fetch(new URL("api/alimentacao-fornecedor/revogar/"+x.id,location.href),{method:"POST",credentials:"same-origin",headers:{"X-Portal":"1","Content-Type":"application/json"},body:"{}"});if(!r.ok)throw Error("Não foi possível revogar.");link.value="";link.hidden=true;el("mensagem").textContent="Acesso revogado.";}catch(e){el("mensagem").textContent=e.message}finally{revogar.disabled=false}};c.append(gerar,link,revogar);return c;});
 render("lista-refeicoes",d.refeicoes,x=>card(x.nome,x.descricao||"",brl(x.preco)));
 render("lista-cardapios",d.cardapios,x=>card(d.refeicoes.find(r=>String(r.id)===String(x.refeicao_id))?.nome||"Refeição",brl(x.preco),String(x.limite)));
 render("lista-mimos",d.mimos,x=>card(x.nome,"Aceitos: "+x.aceitos+" de "+x.quantidade));
 render("lista-fechamentos",d.fechamentos,x=>card("Fechamento #"+x.id,d.restaurantes.find(r=>String(r.id)===String(x.restaurante_id))?.nome||"Restaurante",brl(x.total),status[x.status]||x.status));
}
el("dia").value=new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date());
for(const input of document.querySelectorAll("form input[type=date]"))input.value=el("dia").value;
for(const f of document.querySelectorAll("form"))f.addEventListener("submit",e=>{e.preventDefault();const b=Object.fromEntries(new FormData(f));if(f.id==="mimos")b.quantidade=Number(b.quantidade);operate(()=>request(f.id,b));});
el("atualizar").onclick=()=>operate(async()=>{});
load().catch(e=>el("mensagem").textContent=e.message);

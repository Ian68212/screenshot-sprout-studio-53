"use strict";
const $=id=>document.getElementById(id),base="/colaborador/api/erp-historico/fiscal",url=base+"/rapida";
const br=n=>(n/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
const today=()=>new Date().toLocaleDateString("sv-SE",{timeZone:"America/Sao_Paulo"});
const notice=msg=>{$("notice").textContent=msg;$("notice").hidden=!msg};
const el=(tag,text)=>{const e=document.createElement(tag);e.textContent=text;return e};
const btn=(label,fn)=>{const b=el("button",label);b.type="button";b.onclick=fn;return b};
let tipo="produto",client,cart=[],busy=false,version=0,loading=0;
const storage="vr-pendente";
async function api(path="",body){
 const res=await fetch(url+path,body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{cache:"no-store"});
 const data=await res.json().catch(()=>null);
 if(!res.ok||!data)throw Object.assign(Error(data?.erro||"Confira sua sessão e a permissão de administrador."),{salva:data?.salva});
 return data;
}
const subtotal=()=>cart.reduce((a,x)=>a+x.qtd*x.preco,0);
const discount=()=>{
 const cents=Math.round(Number($("discount").value)*100);
 return $("percent").classList.contains("on")?Math.round(subtotal()*cents/10000):cents;
};
for(const id of ["percent","real"])$(id).onclick=()=>{
 for(const key of ["percent","real"])$(key).classList.toggle("on",key===id);
 $("discount").value=0;calc();$("discount").focus();
};
const total=()=>subtotal()-discount();
function calc(){
 document.querySelector(".count").textContent=cart.length;
 $("subtotal").textContent=br(subtotal());$("off").textContent=br(discount());
 $("total").textContent=br(total());
 $("effect").textContent=(tipo==="produto"?"Após autorização, baixa no estoque e ":"Após autorização, ")+($("paid").checked?"registro como recebido.":"lançamento em Contas a Receber.");
}
function render(){
 $("cart").replaceChildren();
 if(!cart.length)$("cart").append(el("small","Selecione um item para ver preço e quantidade."));
 for(const x of cart){
  const row=el("div",""),name=el("div",x.nome),amount=el("strong",br(x.qtd*x.preco));
  row.className="line";name.append(el("small",[x.codigo,x.deposito,br(x.preco)+" / "+(x.unidade||"un.")].filter(Boolean).join(" · ")));
  const q=el("input","");q.type="number";q.min=1;q.max=99999;q.required=true;q.value=x.qtd;q.setAttribute("aria-label","Quantidade de "+x.nome);
  q.oninput=()=>{x.qtd=Number(q.value);amount.textContent=br(x.qtd*x.preco);calc()};
  row.append(name,q,amount,btn("Remover",()=>{cart=cart.filter(i=>i!==x);render()}));$("cart").append(row);
 }
 calc();
}
api("?tipo=naturezas").then(rows=>{
 $("nature").replaceChildren(new Option(rows.length?"Escolha a operação":"Configure a natureza de Venda na série 1",""));
 for(const n of rows)$("nature").add(new Option(n.nome,JSON.stringify({id:n.id,versao:n.versao}),false,n.padrao||rows.length===1));
}).catch(e=>{$("nature").replaceChildren(new Option("Não foi possível carregar as naturezas",""));notice(e.message)});
function switchType(next){
 if(next===tipo||busy)return;
 if(cart.length&&!confirm("Remover os itens atuais para mudar o tipo da venda?"))return;
 version++;tipo=next;$("natureLabel").hidden=$("nature").disabled=tipo==="servico";cart=[];$("item").value="";$("items").replaceChildren();
 for(const id of ["produto","servico"]){$(id).setAttribute("aria-pressed",String(id===tipo));$(id).classList.toggle("on",id===tipo)}
 $("searchLabel").textContent=$(tipo).textContent;
 $("save").textContent="Salvar, finalizar e emitir "+(tipo==="produto"?"NF-e":"NFS-e");
 render();
}
$("produto").onclick=()=>switchType("produto");$("servico").onclick=()=>switchType("servico");
function search(id){
 const input=$(id),results=$(id+"s"),customer=id==="client";
 let timer;
 input.oninput=()=>{
  clearTimeout(timer);if(customer)client=null;
  const query=input.value.trim(),current=++version;
  results.replaceChildren();
  if(!query)return;
  timer=setTimeout(async()=>{
   try{
    const list=await api("?tipo="+(customer?"cliente":tipo)+"&q="+encodeURIComponent(query));
    if(current!==version)return;
    if(!list.length)results.append(el("small","Nenhum cadastro encontrado."));
    for(const x of list){
     const label=customer?[x.nome,x.documento]:[x.codigo,x.nome,x.deposito,x.livre!=null?"Livre "+x.livre:""];
     results.append(btn(label.filter(Boolean).join(" · "),async()=>{
      results.replaceChildren();notice("");
      if(customer){client=x;input.value=x.nome+" · "+x.documento;$("item").focus();return}
      input.value="";input.focus();loading++;
      const category=tipo;
      try{
       const item=await api("?tipo=item&produto="+Number(tipo==="produto")+"&id="+encodeURIComponent(x.id));
       if(tipo!==category)return;
       if(!(item.preco>0))return notice("Cadastre o preço de venda de "+item.nome+".");
       const old=cart.find(i=>i.id===item.id);
       if(old)old.qtd++;else cart.push({...item,qtd:1});
       render();
      }catch(e){notice(e.message)}finally{loading--}
     }));
    }
   }catch(e){notice(e.message)}
  },200);
 };
}
search("client");search("item");
$("discount").oninput=calc;
const methods=document.querySelectorAll("[data-pay]");
$("method").onchange=()=>{
 const value=$("method").value;
 $("card").hidden=!value.startsWith("Cartão");
 methods.forEach((b,i)=>b.classList.toggle("on",i===1?!$("card").hidden:value===b.textContent.trim()));
};
methods.forEach((b,i)=>b.onclick=()=>{
 $("method").value=i===1?"Cartão de crédito":b.textContent.trim();
 $("method").onchange();
});
$("due").min=$("due").value=today();
$("paid").onchange=async()=>{
 const yes=$("paid").checked;
 $("parts").disabled=$("due").disabled=yes;
 $("bankLabel").hidden=$("bank").disabled=!yes;
 if(yes){
  $("parts").value=1;$("due").value=today();
  if($("bank").options.length===1)try{
   const r=await fetch("/colaborador/api/contas-bancarias/opcoes");
   if(!r.ok)throw Error();
   const options=await r.json();
   for(const a of options)$("bank").add(new Option(a.label,a.label));
   if(options.length===1)$("bank").selectedIndex=1;
   if(!options.length)notice("Cadastre uma conta financeira para registrar o recebimento.");
  }catch{notice("Não foi possível carregar as contas financeiras.")}
 }
 calc();
};
$("sale").onsubmit=e=>e.preventDefault();
$("save").onclick=()=>{
 if(busy||!$("sale").reportValidity())return;
 if(!client||!cart.length||loading||$("item").value.trim()||total()<=0)return notice("Selecione o cliente e os itens da lista e confira o total.");
 const body={id:crypto.randomUUID(),tipo,natureza:tipo==="produto"?JSON.parse($("nature").value):null,cliente:client.id,forma:$("method").value,parcelas:Number($("parts").value),vencimento:$("due").value,pago:$("paid").checked,conta:$("bank").value,desconto:discount(),total:total(),itens:cart.map(({id,qtd,preco})=>({id,qtd,preco})),confirmar:true};
 const doc=tipo==="produto"?"NF-e":"NFS-e";
 if(!confirm(["Emitir "+doc+" oficial em produção?",client.nome+" · "+client.documento,
  ...cart.map(x=>x.qtd+" × "+x.nome),br(body.total)+" · "+body.forma+" · "+body.parcelas+"x",$("effect").textContent].join("\n")))return;
 sessionStorage.setItem(storage,JSON.stringify(body));submit(body);
};
function result(r){
 const box=$("result"),prod=r.tipo==="produto",doc=(prod?"NF-e":"NFS-e")+(r.numero?" "+r.numero:"");
 box.hidden=false;$("sale").hidden=true;box.replaceChildren(el("h2",doc+" · "+r.estado),el("p",r.cliente+" · "+br(r.total)),el("p",r.mensagem||""));
 if(r.estado==="pendente"){
  box.append(el("p","Aguardando autorização. Consulte esta mesma venda."),btn("Retomar venda",()=>submit({id:r.id,retomar:true,confirmar:true})));
 }else if(r.estado==="concluída"){
  const pdf=prod?base+"/central/danfe/prod/"+r.ref+"?abrir=1":url+"/"+r.id+"/pdf";
  const xml=prod?base+"/producao/notas/"+r.ref+"/xml":base+"/central/nfse-avulsa/"+r.ref+"/xml";
  box.append(el("p",(prod?"Estoque atualizado. Protocolo ":"Verificação ")+r.protocolo+" · Contas a Receber nº "+r.titulos.join(", ")));
  const link=(label,href)=>{const a=el("a",label);a.href=href;a.target="_blank";a.rel="noopener";box.append(a)};
  link(prod?"Abrir DANFE":"Abrir PDF oficial",pdf);link("Baixar XML",xml);
  box.append(btn("Imprimir",()=>{const f=window.open(pdf);if(f)f.onload=()=>f.print();else notice("Permita a abertura do PDF para imprimir.")}));
  if(navigator.share&&navigator.canShare){
   const share=btn("Compartilhar PDF",async()=>{
    try{
     if(!share.file){
      share.disabled=true;
      const response=await fetch(pdf);
      if(!response.ok||!response.headers.get("content-type")?.includes("application/pdf"))throw Error();
      share.file=new File([await response.blob()],doc+".pdf",{type:"application/pdf"});
     }
     const payload={files:[share.file],title:doc};
     if(!navigator.canShare(payload))throw Error();
     if(navigator.userActivation&&!navigator.userActivation.isActive){share.textContent="Enviar PDF agora";return}
     await navigator.share(payload);
    }catch(e){if(e.name!=="AbortError")notice("Abra o PDF e selecione Compartilhar no seu leitor.")}
    finally{share.disabled=false}
   });
   box.append(share);
  }
  const phone=String(r.telefone||"").replace(/\D/g,"");
  link("WhatsApp · mensagem","https://wa.me/"+(phone.length===10||phone.length===11?"55"+phone:phone)+"?text="+encodeURIComponent("Olá! A "+doc+" de "+br(r.total)+" foi autorizada. Rodrinox Pro"));
 }else box.append(el("p","Confira a rejeição em Emissão de Notas antes de qualquer reenvio."));
 box.append(btn("Nova venda",()=>location.reload()));
}
async function submit(body){
 if(busy)return;
 busy=true;$("fields").disabled=true;$("historyBtn").disabled=true;
 try{
  notice("Processando a venda. Aguarde a confirmação fiscal.");
  let r=await api("",body);
  for(let i=0;r.estado==="pendente"&&i<4;i++){
   notice("Aguardando retorno fiscal. Consultando a mesma venda…");
   await new Promise(resolve=>setTimeout(resolve,4000));
   r=await api("",{id:r.id,retomar:true,confirmar:true});
  }
  sessionStorage.removeItem(storage);notice("");result(r);
 }catch(e){
  notice(e.message);
  if(e.salva===false&&!body.retomar){sessionStorage.removeItem(storage);$("fields").disabled=false}
  else{
   $("sale").hidden=true;$("result").hidden=false;
   $("result").replaceChildren(el("p","Consulte a venda antes de fazer outra. A tentativa mantém o mesmo identificador."),btn("Retomar esta venda",()=>submit(body)));
  }
 }finally{busy=false;$("historyBtn").disabled=false}
}
$("historyBtn").onclick=async()=>{
 try{
  const rows=await api();
  $("rows").replaceChildren();
  if(!rows.length)$("rows").append(el("p","Nenhuma venda rápida registrada."));
  for(const r of rows)$("rows").append(btn([r.dia,r.cliente,r.tipo,r.numero,br(r.total),r.estado].filter(Boolean).join(" · "),()=>{$("history").close();notice("");result(r)}));
  $("history").showModal();
 }catch(e){notice(e.message)}
};
$("close").onclick=()=>$("history").close();
render();
const previous=JSON.parse(sessionStorage.getItem(storage)||"null");
if(previous){
 $("fields").disabled=true;$("result").hidden=false;
 $("result").append(el("p","Existe uma tentativa anterior de "+br(previous.total)+". Confira o histórico antes de continuar."),btn("Retomar e emitir a mesma venda",()=>submit(previous)));
}

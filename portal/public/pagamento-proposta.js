"use strict";
(()=>{
 const $=id=>document.getElementById(id),token=location.hash.slice(1),root="/colaborador/api/public/proposta-pagamento";
 const money=n=>new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL"}).format(n/100);
 let data;
 function message(s,error=false){$("message").textContent=s;$("message").hidden=!s;$("message").classList.toggle("error",error)}
 async function req(path="",options={}){
  if(!/^[a-f0-9]{64}$/.test(token))throw Error("Link de pagamento inválido.");
  const r=await fetch(root+path,{...options,cache:"no-store",credentials:"omit",headers:{Authorization:"Bearer "+token,"X-Portal":"1"}});
  if(!r.ok){const d=await r.json().catch(()=>({}));throw Error(d.erro||"Não foi possível consultar este protocolo.");}return r;
 }
 async function load(){
  try{data=await (await req()).json();$("content").hidden=false;$("numero").textContent="Proposta "+data.numero;$("titulo").textContent=data.titulo;$("cliente").textContent=data.cliente;$("situacao").textContent=data.situacao;$("valor").textContent=money(data.valor);$("saldo").textContent=data.saldo===null?"Em conferência":money(data.saldo);$("vencimento").textContent=data.vencimento?data.vencimento.split("-").reverse().join("/"):"—";
   const open=data.saldo>0&&["Em aberto","Atrasada","Parcial"].includes(data.situacao);$("payment").hidden=!open;$("boleto").hidden=!data.boleto;$("pix").hidden=!data.pix;$("pixText").textContent=data.pix;$("aguardando").hidden=!!data.boleto||!!data.pix;
   $("receipt").hidden=!data.podeAnexar&&!(data.comprovante&&open);$("comprovante").hidden=!data.podeAnexar;$("enviado").hidden=!data.comprovante;message("");
  }catch(e){$("content").hidden=true;message(e.message,true)}
 }
 $("baixar").onclick=async()=>{try{const r=await req("/boleto"),u=URL.createObjectURL(await r.blob());const a=document.createElement("a");a.href=u;a.download="boleto-"+data.numero.replace(/[^a-z0-9-]/gi,"-")+".pdf";a.click();setTimeout(()=>URL.revokeObjectURL(u),10000)}catch(e){message(e.message,true)}};
 $("copiarPix").onclick=async()=>{try{await navigator.clipboard.writeText(data.pix);message("Informações Pix copiadas.")}catch{message("Selecione e copie as informações Pix acima.",true)}};
 $("comprovante").onsubmit=async e=>{e.preventDefault();const file=$("arquivo").files[0];if(!file||file.size>8*1024*1024)return message("Selecione um arquivo de até 8 MB.",true);$("anexar").disabled=true;try{const fd=new FormData();fd.append("arquivo",file);await req("/comprovante",{method:"POST",body:fd});await load()}catch(e){message(e.message,true)}finally{$("anexar").disabled=false}};
 void load();
})();

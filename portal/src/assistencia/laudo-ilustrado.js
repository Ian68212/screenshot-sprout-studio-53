import path from "node:path";
import {readFile} from "node:fs/promises";
import {PDFDocument,StandardFonts,rgb,PDFString,PDFName} from "pdf-lib";
import QRCode from "qrcode";
import {arquivo} from "./repositorio.js";

const azul=rgb(.025,.19,.34), tinta=rgb(.06,.12,.17), branco=rgb(1,1,1), laranja=rgb(.93,.43,.02);
const dataBr=value=>typeof value==="string" && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0,10).split("-").reverse().join("/") : "";
const horaBr=value=>value ? new Date(value).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo",dateStyle:"short",timeStyle:"short"}) : "";
function linhas(texto,font,tamanho,largura){
 const resultado=[];
 for(const paragrafo of texto.split("\n")){
  let linha="";
  for(const palavra of paragrafo.split(/\s+/).filter(Boolean)){
   const proxima=linha ? linha+" "+palavra : palavra;
   if(font.widthOfTextAtSize(proxima,tamanho)<=largura){linha=proxima;continue;}
   if(linha)resultado.push(linha);linha="";
   for(const ch of palavra){
    if(linha && font.widthOfTextAtSize(linha+ch,tamanho)>largura){resultado.push(linha);linha="";}
    linha+=ch;
   }
  }
  resultado.push(linha);
 }
 return resultado;
}
export async function laudoIlustrado(id,reg,publicDir,linkCliente,carregarFoto=arquivo){
 const d=reg.dados,c=d.cabecalho,previa=reg.tipo==="recebimento";
 const pdf=await PDFDocument.create(), fonte=await pdf.embedFont(StandardFonts.Helvetica), negrito=await pdf.embedFont(StandardFonts.HelveticaBold);
 const caracteres=new Set(fonte.getCharacterSet());
 const limpar=v=>Array.from(String(v??"").replace(/\r\n?/g,"\n").replace(/\t/g," ")).map(ch=>ch==="\n"||caracteres.has(ch.codePointAt(0))?ch:" ").join("").trim();
 const pagina=pdf.addPage([595.28,841.89]),s=pagina.getWidth()/1086,altura=1448*s,margem=(pagina.getHeight()-altura)/2;
 const Y=y=>pagina.getHeight()-margem-y*s;
 const extras=[];
 const titulo=previa?"Laudo de recebimento – Prévia":"Laudo técnico final";
 pdf.setTitle(titulo+" | "+c.protocolo);pdf.setAuthor("Rodrinox Pro");
 pdf.setCreationDate(new Date(reg.criado_em));pdf.setModificationDate(new Date(reg.criado_em));
 const pasta=path.join(publicDir,"assistencia");
 const arte=await pdf.embedJpg(Uint8Array.from(await readFile(path.join(pasta,"laudo-"+reg.tipo+".jpg"))));
 const logo=await pdf.embedPng(await readFile(path.join(pasta,"logo-oficial-laudos.png")));
 const topoCorpo=previa?376:400;
 pagina.drawImage(arte,{x:0,y:Y(topoCorpo+arte.height),width:pagina.getWidth(),height:arte.height*s});
 function faixa(x,y,w,h,color){
  pagina.drawRectangle({x:x*s,y:Y(y+h),width:w*s,height:h*s,color});
 }
 function marca(x,y,w,h){
  const tamanho=logo.scaleToFit(w*s,h*s);
  pagina.drawImage(logo,{x:x*s+(w*s-tamanho.width)/2,y:Y(y+h)+(h*s-tamanho.height)/2,...tamanho});
 }
 function caixa(rotulo,valor,x,y,w,h,{tam=18,min=13,font=fonte,cor=tinta,centro=false}={}){
  const t=limpar(valor)||"—";let size=tam,ls;
  for(;;){ls=linhas(t,font,size,w);if(ls.length*size*1.16<=h || size<=min)break;size--;}
  if(ls.length*size*1.16>h){
   const ref=extras.push([rotulo,t]),n=Math.max(1,Math.floor(h/(size*1.16)));
   ls=ls.slice(0,n);ls[n-1]="Ver complemento "+ref;
  }
  for(const [i,l] of ls.entries()){
   const left=centro ? x+(w-font.widthOfTextAtSize(l,size))/2 : x;
   pagina.drawText(l,{x:left*s,y:Y(y+size*.88+i*size*1.16),size:size*s,font,color:cor});
  }
 }
 const compacto={tam:17,min:12};
 function tabela(rotulos,coords,x,w){
  rotulos.forEach(([r,v],i)=>{
   const label=r+":",nomeLargura=negrito.widthOfTextAtSize(label,16)+9;
   caixa(r,label,x,coords[i],nomeLargura,22,{tam:16,min:14,font:negrito});
   caixa(r,v,x+nomeLargura,coords[i],w-nomeLargura,22,compacto);
  });
 }
 faixa(0,0,1086,91,azul);
 marca(26,7,224,76);
 caixa("Setor","Assistência Técnica",665,30,395,40,{tam:31,font:negrito,cor:branco});
 faixa(0,91,1086,4,laranja);
 caixa("Laudo",titulo,25,111,724,54,{tam:36,font:negrito,cor:azul});
 caixa("Protocolo","Nº DO PROTOCOLO",772,110,289,22,{tam:14,font:negrito,cor:azul});
 caixa("Protocolo",c.protocolo,772,136,289,35,{tam:24,font:negrito,cor:azul});
 function identificacao(x,w,secao,campos){
  faixa(x,182,w,topoCorpo-193,rgb(.94,.97,.99));
  faixa(x,182,w,32,azul);
  caixa("Seção",secao,x+13,188,w-26,24,{tam:18,font:negrito,cor:branco});
  const espaco=(topoCorpo-230)/campos.length;
  tabela(campos,campos.map((_,i)=>222+i*espaco),x+13,w-26);
 }
 identificacao(22,507,"1. DADOS DO CLIENTE",[["Empresa",c.empresa],["CNPJ / CPF",c.documento],["Telefone / WhatsApp",c.telefone],["E-mail",c.email]]);
 identificacao(542,522,"2. DADOS DO EQUIPAMENTO",[["Nº de série",c.serie],["Modelo",c.modelo],["Data da compra",dataBr(c.compra)],["Garantia",c.garantia],["Local de instalação",c.local]]);
 caixa("Relato do cliente",c.problema,previa?42:46,previa?425:452,previa?641:690,previa?50:49);
 const dataRegistro=horaBr(reg.criado_em);
 if(previa){
  caixa("Chegada","Chegada · "+dataRegistro,776,390,273,43,{tam:17,font:negrito});
  caixa("Forma de envio","Envio · "+(d.transportadora||"Não informado"),776,447,274,29,compacto);
 }else{
  caixa("Data de abertura","Abertura · "+(horaBr(c.abertura)||"Não informada"),817,426,237,32,compacto);
  caixa("Origem do chamado","Origem · "+(c.origem||"Não informada"),817,464,237,30,compacto);
 }
 const colunas=previa?[[24,275],[288,538],[551,801],[814,1064]]:[[22,285],[296,537],[550,805],[815,1064]];
 const top=previa?548:569,base=previa?765:806,legenda=previa?791:835,fim=previa?822:870;
 for(const [i,[x,r]] of colunas.entries()){
  const fid=d.fotos?.[i],w=r-x;
  pagina.drawRectangle({x:x*s,y:Y(fim),width:w*s,height:(fim-top)*s,borderWidth:.5,borderColor:rgb(.57,.66,.73)});
  if(fid){
   const a=await carregarFoto(id,fid),foto=a.mime==="image/png"?await pdf.embedPng(a.buffer):await pdf.embedJpg(Uint8Array.from(a.buffer));
   const dim=foto.scaleToFit(w*s,(base-top)*s);
   pagina.drawImage(foto,{x:x*s+(w*s-dim.width)/2,y:Y(base)+((base-top)*s-dim.height)/2,width:dim.width,height:dim.height});
   const categoria=d.fotoCategorias?.[fid]||a.categoria||"Fotografia";
   caixa("Categoria da foto "+(i+1),categoria,x+4,base+3,w-8,legenda-base-5,{tam:16,min:12,cor:branco,font:negrito,centro:true});
   caixa("Legenda da foto "+(i+1),d.fotoLegendas?.[fid]||a.legenda||categoria,x+5,legenda+2,w-10,fim-legenda-3,{tam:15,min:12,centro:true});
  }else{
   caixa("Foto","Sem foto anexada",x+7,top+(base-top)/2-9,w-14,24,{tam:15,centro:true});
  }
  pagina.drawCircle({x:(x+26)*s,y:Y(top+24),size:20*s,color:previa?laranja:azul,borderColor:branco,borderWidth:1.2});
  caixa("Posição",i+1,x+9,top+8,34,30,{tam:24,font:negrito,cor:branco,centro:true});
 }
 if(previa){
  const itens=[["Estado geral",d.estado],["Embalagem",d.embalagem],["Avarias",d.avarias],["Acessórios",d.acessorios],["Conferência",d.check]];
  tabela(itens,[876,905,935,964,993],48,500);
  const checklist=(d.checklist||[]).filter(i=>i.resultado!=="Não verificado"||i.obs||i.foto);
  if(checklist.length || d.observacoes || d.entregador){
   const notas=[d.entregador?"Responsável pela entrega · "+d.entregador:"",d.observacoes,...checklist.map(i=>[i.item,i.resultado,i.obs,i.foto?"Foto #"+i.foto:""].filter(Boolean).join(" · "))].filter(Boolean).join("\n");
   caixa("Observações e checklist",notas,695,1165,355,48,{tam:15,min:12});
  }else caixa("Situação","Equipamento recebido · Aguardando diagnóstico técnico",695,1165,355,45,{tam:16,centro:true});
 }else{
  caixa("Análise técnica",d.diagnostico,52,937,480,112,{tam:19,min:14});
  const acoes=[["OS",d.os],["Serviços",d.servicos],["Peças",d.pecas],["Testes",d.testes]].filter(([,v])=>v).map(([k,v])=>k+" · "+v).join("\n");
  caixa("Ações realizadas",acoes,610,932,433,118,{tam:18,min:14});
  caixa("Parecer e orientações",[d.parecer,d.orientacoes].filter(Boolean).join("\n"),58,1129,530,91,{tam:19,min:14});
  const etapa=c.etapaEmissao||"";
  pagina.drawRectangle({x:730*s,y:Y(1179),width:291*s,height:53*s,color:rgb(.05,.5,.18)});
  caixa("Etapa na emissão",etapa==="Concluído"?"CONCLUÍDO":"LAUDO FINAL EMITIDO",735,1139,280,33,{tam:24,min:14,cor:branco,font:negrito,centro:true});
  caixa("Emissão",[etapa,"Emissão "+dataRegistro].filter(Boolean).join(" · "),702,1191,343,30,{tam:17,min:13,centro:true});
 }
 const destino=linkCliente||"https://rodrinoxpro.com.br/colaborador/assistencia-tecnica"+(id?"?chamado="+encodeURIComponent(id):"");
 const qr=await pdf.embedPng(await QRCode.toBuffer(destino,{width:300,margin:4,errorCorrectionLevel:"M"}));
 pagina.drawImage(qr,{x:965*s,y:Y(1341),width:96*s,height:96*s});
 caixa("Acesso",linkCliente?"Visualizar e baixar o laudo":"Consultar no portal da equipe",27,1264,907,34,{tam:20,font:negrito,cor:azul});
 caixa("Documento",[c.protocolo,reg.numero,"Revisão "+(d.revisao||1)].filter(Boolean).join(" · "),27,1300,907,35,compacto);
 pagina.node.set(PDFName.of("Annots"),pdf.context.obj([pdf.context.register(pdf.context.obj({Type:"Annot",Subtype:"Link",Rect:[24*s,Y(1342),1062*s,Y(1245)],Border:[0,0,0],A:{Type:"Action",S:"URI",URI:PDFString.of(destino)}}))]));
 faixa(0,1347,1086,101,azul);
 marca(370,1351,346,62);
 caixa("Contato","contato@rodrinoxpro.com.br",25,1419,1036,24,{tam:17,cor:branco,centro:true});
 if(extras.length){
  let p,y;
  function nova(){p=pdf.addPage([595.28,841.89]);p.drawText(titulo+" · Complementos",{x:36,y:795,size:16,font:negrito,color:azul});p.drawText(c.protocolo+" · "+reg.numero,{x:36,y:775,size:10,font:fonte});y=744;}
  nova();
  for(const [i,[campo,conteudo]] of extras.entries()){
   if(y<95)nova();p.drawText((i+1)+". "+campo,{x:36,y,size:11,font:negrito,color:azul});y-=18;
   for(const linha of linhas(conteudo,fonte,10,518)){if(y<46)nova();p.drawText(linha,{x:36,y,size:10,font:fonte});y-=14;}y-=9;
  }
 }
 return Buffer.from(await pdf.save());
}

export function modeloLaudo(tipo,publicDir){
 const previa=tipo==="recebimento",reg={tipo,numero:"LT-MODELO",autor:"Equipe técnica",criado_em:"2026-01-15T13:00:00Z",
  dados:{cabecalho:{protocolo:"MODELO",empresa:"Empresa de exemplo",solicitante:"Solicitante de exemplo",modelo:"Máquina de sorvete",serie:"SÉRIE-EXEMPLO",problema:"Equipamento apresenta ruído durante a operação.",origem:"Portal",abertura:"2026-01-15T12:00:00Z",etapaEmissao:previa?"Equipamento recebido":"Concluído"},
   embalagem:"Embalagem íntegra",estado:"Recebido para análise",avarias:"Marcas de uso",acessorios:"Kit de acessórios",check:"Conforme",transportadora:"Transporte do cliente",
   diagnostico:"A inspeção identificou desgaste no conjunto de vedação.",servicos:"Substituição da vedação e higienização do conjunto.",testes:"Teste de funcionamento concluído.",parecer:"Equipamento liberado após os testes.",orientacoes:"Seguir o plano de manutenção do fabricante.",
   revisao:1,fotos:[1,2,3,4],fotoCategorias:{1:"Visão geral",2:"Placa de identificação",3:"Detalhe do componente",4:"Painel do equipamento"},
   fotoLegendas:{1:"Equipamento completo",2:"Modelo e número de série",3:"Ponto de inspeção",4:"Registro do painel"}}};
 return laudoIlustrado(null,reg,publicDir,null,async(_id,f)=>({mime:"image/jpeg",buffer:await readFile(path.join(publicDir,"assistencia","guia-"+f+".jpg"))}));
}

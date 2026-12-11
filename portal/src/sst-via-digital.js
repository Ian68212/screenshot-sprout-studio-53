import {PDFDocument, StandardFonts, rgb} from "pdf-lib";
import {gerarPdfInstitucional} from "./sst-layout-institucional.mjs";
import {createHash} from "node:crypto";

export const formato = "sst-modelo-v1";
export const identityLabels={nome:"Colaborador",cpf:"CPF",matricula:"Matrícula",funcao:"Função",setor:"Setor",admissao:"Data de admissão",rg:"RG"};
export const identityDefault=["nome","cpf","matricula"];
export function validIdentity(v){return Array.isArray(v)&&v.length<=7&&new Set(v).size===v.length&&v.every(k=>typeof k==="string"&&Object.hasOwn(identityLabels,k));}
export async function readIdentity(run){const [r]=await run("SELECT config_json,revisao FROM sst_config_documentos_digitais WHERE chave='identificacao'");const campos=r?(typeof r.config_json==="string"?JSON.parse(r.config_json):r.config_json):identityDefault;if(!validIdentity(campos))throw Error("Identificação inválida");return {campos,revisao:Number(r?.revisao||0)};}
export function identityFields(keys,data){return keys.map(k=>({rotulo:identityLabels[k],valor:String(data[k]??"")}));}
export function modelo(corpo) {
  try {
    const value = JSON.parse(corpo);
    return value?.tipo === formato ? value : null;
  } catch { return null; }
}
export function validarModelo(m) {
  return Array.isArray(m.blocos) && m.blocos.length > 0 && m.blocos.length <= 150 &&
    m.blocos.every(b => b && ["texto","titulo","negrito","lista"].includes(b.estilo) &&
      ["esquerda","centro","direita"].includes(b.alinhar) && typeof b.texto === "string" &&
      b.texto.trim() && !Array.from(b.texto.matchAll(/\{\{([^{}]*)\}\}/g)).some(x =>
        !["nome","cpf","matricula","funcao","setor"].includes(x[1]))) &&
    typeof m.instrutor === "boolean" && (m.identificacao==null||validIdentity(m.identificacao));
}
export const hash = s => createHash("sha256").update(s).digest("hex");
export function personalizar(doc, m, p, instrutor, keys=m.identificacao??identityDefault) {
  const cpf=String(p.cpf||"").replace(/\D/g,"");
  if((keys.includes("cpf")||m.blocos.some(b=>b.texto.includes("{{cpf}}")))&&cpf.length!==11) throw Error("Complete o CPF no prontuário de "+p.nome+".");
  const dados={...p,cpf:cpf.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/,"$1.$2.$3-$4")};
  for(const k of keys)if(!String(dados[k]??"").trim())throw Error("Complete "+identityLabels[k]+" no cadastro de "+p.nome+".");
   const blocos=m.blocos.map(b=>({...b,texto:b.texto.replace(/\{\{(\w+)\}\}/g,(_,k)=>{
    if(!String(dados[k]??"").trim())throw Error("Complete "+k+" no cadastro de "+p.nome+".");
    return dados[k];
  })}));
  return {layout:"sst-institucional-v2",titulo:doc.titulo,nome:p.nome,cpf:dados.cpf,blocos,instrutor,identificacao:identityFields(keys,dados)};
}
const horario=s=>new Date(s).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"})+" (Brasília)";
export async function gerarPdf(via, prova, codigo) {
  if (["sst-institucional-v1","sst-institucional-v2"].includes(via.layout)) return gerarPdfInstitucional(via, prova, codigo);
  const pdf=await PDFDocument.create();
  pdf.setTitle(via.titulo);
  const regular=await pdf.embedFont(StandardFonts.Helvetica), bold=await pdf.embedFont(StandardFonts.HelveticaBold);
  const suportados=new Set(regular.getCharacterSet());
  const tinta=rgb(.07,.15,.23), azul=rgb(.05,.23,.36);
  let page,y;
  function nova(){page=pdf.addPage([595,842]);y=781;page.drawText("RODRINOXPRO  |  SEGURANÇA DO TRABALHO",{x:44,y:805,font:bold,size:10,color:azul});}
  function espaco(n){if(y-n<42)nova();}
  function texto(value,font=regular,size=11,align="esquerda"){
    for(const linha of String(value).split(/\r?\n/)){
      let atual="";
      function imprimir(){
        espaco(size+6);
        const w=font.widthOfTextAtSize(atual,size);
        const x=align==="centro"?(595-w)/2:align==="direita"?551-w:44;
        page.drawText(atual,{x,y,font,size,color:tinta});y-=size+5;atual="";
      }
      for(const palavra of linha.split(/\s+/)){
        const limpa=Array.from(palavra,c=>suportados.has(c.codePointAt(0))?c:"?").join("");
        if(atual && font.widthOfTextAtSize(atual+" "+limpa,size)>507)imprimir();
        if(atual)atual+=" ";
        for(const c of limpa){if(font.widthOfTextAtSize(atual+c,size)>507)imprimir();atual+=c;}
      }
      imprimir();
    }
  }
  async function assinatura(label,p){
    espaco(140);texto(label,bold,12);
    const foto=await pdf.embedJpg(Uint8Array.from(Buffer.from(p.foto,"base64")));
    const traco=await pdf.embedPng(Uint8Array.from(Buffer.from(p.assinatura,"base64")));
    for(const [img,x,w] of [[foto,44,80],[traco,143,240]]){
      const dim=img.scaleToFit(w,60);
      page.drawImage(img,{x,y:y-61,...dim});
    }
    y-=77;texto(p.nome+" · "+horario(p.instante),regular,10);
  }
  nova();texto(via.titulo,bold,17);y-=6;
  texto("Colaborador: "+via.nome+"   |   CPF: "+via.cpf,bold,10);y-=12;
  for(const b of via.blocos){
    texto((b.estilo==="lista"?"• ":"")+b.texto,["titulo","negrito"].includes(b.estilo)?bold:regular,b.estilo==="titulo"?14:11,b.alinhar);y-=5;
  }
  if(via.instrutor)await assinatura("Identificação e assinatura do instrutor",via.instrutor);
  if(prova){await assinatura("Ciência e assinatura do colaborador",prova);texto("Código de verificação: "+codigo,regular,9);}
  else {espaco(40);texto("Assinatura do colaborador · aguardando confirmação",bold,11);}
  return Buffer.from(await pdf.save());
}

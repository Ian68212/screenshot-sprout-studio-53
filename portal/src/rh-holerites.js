import multer from "multer";
import { createHash, randomUUID } from "node:crypto";
import { fileTypeFromBuffer } from "file-type";
import { readFile } from "node:fs/promises";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { q, transaction, auditar } from "./db.js";
import { contasPagarService } from "./oficina/contas-pagar.js";
import { esquema as esquemaAnexos } from "./oficina/contas-pagar-anexos.js";
import { requireAction, moduleActions } from "./module-actions.js";
import { podeAcessarMenu } from "./menu-permissoes.js";

const upload=multer({storage:multer.memoryStorage(),limits:{files:1,fileSize:15*1024*1024,fields:8,fieldSize:2000}}).single("arquivo");
let schema;
const tables=[
 `CREATE TABLE IF NOT EXISTS rp_rh_holerite_lote(
   id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, chave CHAR(36) NOT NULL UNIQUE,
   nome VARCHAR(200) NOT NULL, sha256 CHAR(64) NOT NULL UNIQUE, competencia CHAR(7) NOT NULL,
   tipo_folha VARCHAR(24) NOT NULL DEFAULT 'mensal', paginas INT UNSIGNED NOT NULL, arquivo LONGBLOB NOT NULL, autor BIGINT NOT NULL,
   criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
 `CREATE TABLE IF NOT EXISTS rp_rh_holerite_item(
   id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,lote BIGINT UNSIGNED NOT NULL,pagina_inicio INT UNSIGNED NOT NULL,pagina_fim INT UNSIGNED NOT NULL,
   usuario_id BIGINT NULL,nome_extraido VARCHAR(200) NOT NULL,liquido BIGINT UNSIGNED NULL,status VARCHAR(24) NOT NULL DEFAULT 'conferir',
   pdf MEDIUMBLOB NOT NULL,pdf_portal MEDIUMBLOB NULL,layout_versao INT UNSIGNED NOT NULL DEFAULT 1,pdf_assinado MEDIUMBLOB NULL,assinado_em DATETIME NULL,evidencia CHAR(64) NULL,conta_pagar BIGINT UNSIGNED NULL,arquivo_rh BIGINT UNSIGNED NULL,
   UNIQUE KEY holerite_lote_paginas(lote,pagina_inicio,pagina_fim),UNIQUE KEY holerite_conta(conta_pagar),INDEX(usuario_id,status),
   FOREIGN KEY(lote) REFERENCES rp_rh_holerite_lote(id)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
];
async function ready(){return schema??=(async()=>{for(const sql of tables)await q(sql);for(const [table,col,sql] of [["rp_rh_holerite_lote","tipo_folha","ADD COLUMN tipo_folha VARCHAR(24) NOT NULL DEFAULT \'mensal\' AFTER competencia"],["rp_rh_holerite_item","pdf_portal","ADD COLUMN pdf_portal MEDIUMBLOB NULL AFTER pdf"],["rp_rh_holerite_item","layout_versao","ADD COLUMN layout_versao INT UNSIGNED NOT NULL DEFAULT 1 AFTER pdf_portal"],["rp_rh_holerite_item","pdf_assinado","ADD COLUMN pdf_assinado MEDIUMBLOB NULL AFTER pdf_portal"],["rp_rh_holerite_item","assinado_em","ADD COLUMN assinado_em DATETIME NULL AFTER pdf_assinado"],["rp_rh_holerite_item","evidencia","ADD COLUMN evidencia CHAR(64) NULL AFTER assinado_em"]]){const [found]=await q("SELECT 1 ok FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=? LIMIT 1",[table,col]);if(!found){try{await q("ALTER TABLE "+table+" "+sql);}catch(e){if(e.code!=="ER_DUP_FIELDNAME")throw e;}}}await q(esquemaAnexos);})().catch(e=>{schema=null;throw e;});}
const norm=v=>String(v||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-zA-Z0-9 ]/g," ").replace(/\s+/g," ").trim().toLowerCase();
function cents(text){
 const matches=[...String(text).matchAll(/(?:sal[aá]rio\s+l[ií]quido|l[ií]quido(?:\s+a\s+pagar)?|valor\s+l[ií]quido)\s*[:\-]?\s*R?\$?\s*([\d.]+,\d{2})/gi)];
 if(!matches.length)return null;
 const raw=matches.at(-1)[1].replace(/\./g,"").replace(",",".");
 const n=Math.round(Number(raw)*100);return Number.isSafeInteger(n)&&n>0?n:null;
}
function identidadeHolerite(text){
 const s=String(text||"").replace(/\s+/g," ").trim();
 const codigo=/\bC[oó]digo\s+(\d{6})\b/i.exec(s)?.[1]||
   /\b(\d{6})\s+(?:CBO\s*:|[A-ZÀ-Ý][A-ZÀ-Ý' .-]{4,90}\s+Admiss[aã]o\s*:)/i.exec(s)?.[1]||"";
 let nome=/Nome\s+do\s+Colaborador\s+([A-ZÀ-Ý][A-ZÀ-Ý' .-]{4,100}?)(?=\s+(?:PIS\s*:|Dezembro\/|Janeiro\/|Fevereiro\/|Março\/|Marco\/|Abril\/|Maio\/|Junho\/|Julho\/|Agosto\/|Setembro\/|Outubro\/|Novembro\/|CTPS\s*:|CBO\s*:|Admiss[aã]o\s*:|CPF\s*:))/i.exec(s)?.[1]||"";
 if(!nome&&codigo){
   const m=new RegExp("\\b"+codigo+"\\s+([A-ZÀ-Ý][A-ZÀ-Ý' .-]{4,100}?)(?=\\s+(?:Admiss[aã]o\\s*:|CBO\\s*:|CPF\\s*:))","i").exec(s);
   nome=m?.[1]||"";
 }
 const cpf=/CPF\s*:\s*(\d{3}\.\d{3}\.\d{3}-\d{2})/i.exec(s)?.[1]||"";
 return {codigo,nome:nome.replace(/\s+/g," ").trim(),cpf};
}
function distance(a,b){
 a=norm(a).replace(/ /g,"");b=norm(b).replace(/ /g,"");
 const row=Array.from({length:b.length+1},(_,i)=>i);
 for(let i=1;i<=a.length;i++){let prev=row[0];row[0]=i;for(let j=1;j<=b.length;j++){const old=row[j];row[j]=Math.min(row[j]+1,row[j-1]+1,prev+(a[i-1]===b[j-1]?0:1));prev=old;}}
 return row[b.length];
}
function employeeByName(nome,people){
 const alvo=norm(nome);if(!alvo)return null;
 const exact=people.filter(p=>norm(p.nome)===alvo);if(exact.length===1)return exact[0];
 const tokens=alvo.split(" ").filter(x=>x.length>=2),primeiro=tokens[0]||"",ultimo=tokens.at(-1)||"";
 const candidatos=people.map(p=>{
   const n=norm(p.nome),pt=n.split(" ").filter(x=>x.length>=2),common=tokens.filter(t=>pt.includes(t)).length;
   const d=distance(alvo,p.nome),len=Math.max(alvo.replace(/ /g,"").length,n.replace(/ /g,"").length);
   const bordas=(primeiro&&pt[0]===primeiro?1:0)+(ultimo&&pt.at(-1)===ultimo?1:0);
   const score=common*5+bordas*4-d;
   return {p,d,len,common,bordas,score};
 }).filter(x=>x.len>=5&&(x.d<=Math.max(2,Math.floor(x.len*0.18))||x.common>=Math.max(2,Math.ceil(tokens.length*0.6))||x.bordas===2))
   .sort((a,b)=>b.score-a.score||a.d-b.d);
 return candidatos.length&&(!candidatos[1]||candidatos[0].score>=candidatos[1].score+2)?candidatos[0].p:null;
}
async function pages(buffer){
 const {getDocument}=await import("pdfjs-dist/legacy/build/pdf.mjs");
 const task=getDocument({data:new Uint8Array(buffer),useSystemFonts:true,isEvalSupported:false});
 const pdf=await task.promise,out=[];
 try{
   if(!Number.isSafeInteger(pdf.numPages)||pdf.numPages<1||pdf.numPages>300)throw Error("Quantidade de páginas inválida.");
   for(let i=1;i<=pdf.numPages;i++){
     const page=await pdf.getPage(i),content=await page.getTextContent({includeMarkedContent:false});
     out.push(content.items.map(x=>typeof x.str==="string"?x.str:"").join(" ").replace(/\s+/g," ").trim());
   }
 }finally{await pdf.destroy();}
 return out;
}
async function splitPages(buffer,indexes){
 const source=await PDFDocument.load(buffer,{updateMetadata:false}),target=await PDFDocument.create();
 for(const page of await target.copyPages(source,indexes))target.addPage(page);
 return Buffer.from(await target.save({useObjectStreams:false,addDefaultPage:false}));
}
function gruposHolerite(textos){
 const unicos=[],vistos=new Set();
 for(let i=0;i<textos.length;i++){
   const texto=textos[i],digest=createHash("sha256").update(norm(texto)).digest("hex");
   if(vistos.has(digest))continue;
   vistos.add(digest);
   const identidade=identidadeHolerite(texto);
   const anterior=unicos.at(-1);
   const continua=/Continua\s+na\s+pr[oó]xima\s+p[aá]gina/i.test(texto);
   if(anterior&&identidade.codigo&&anterior.identidade.codigo===identidade.codigo&&
      (anterior.continua||!anterior.liquido)&&anterior.paginas.at(-1)===i-1){
     anterior.paginas.push(i);anterior.texto+=" "+texto;anterior.liquido=cents(anterior.texto);anterior.continua=continua&&!anterior.liquido;
   }else unicos.push({paginas:[i],texto,identidade,liquido:cents(texto),continua:continua&&!cents(texto)});
 }
 return unicos;
}

const LOGO_OFICIAL_B64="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";
let logoHolerite,heroHolerite;
async function logoRodrinox(){
 if(logoHolerite!==undefined)return logoHolerite;
 try{logoHolerite=await readFile(new URL("../public/assets/logo-horizontal-oficial-colorida.png",import.meta.url));}
 catch{try{logoHolerite=Buffer.from(LOGO_OFICIAL_B64,"base64");}catch{logoHolerite=null;}}
 if(!logoHolerite?.length)try{logoHolerite=Buffer.from(LOGO_OFICIAL_B64,"base64");}catch{}
 return logoHolerite;
}
async function heroRodrinox(){
 if(heroHolerite!==undefined)return heroHolerite;
 try{heroHolerite=await readFile(new URL("../public/assets/hero-laser-homologacao.jpg",import.meta.url));}
 catch{heroHolerite=null;}
 return heroHolerite;
}
const brl=v=>String(v||"").trim();
function primeiroRecibo(texto){
 const s=String(texto||"").replace(/\s+/g," ").trim(),tag="RECIBO DE PAGAMENTO DE SALÁRIO";
 const a=s.indexOf(tag),b=a>=0?s.indexOf(tag,a+tag.length):-1;
 return a>=0&&b>a?s.slice(a,b).trim():s;
}
function dadosHolerite(texto,nomeFallback,liquidoFallback){
 texto=primeiroRecibo(texto);
 const s=String(texto||"").replace(/\s+/g," ").trim(),id=identidadeHolerite(s);
 const pick=(re,def="")=>re.exec(s)?.[1]?.trim()||def;
 const colaborador=id.nome||nomeFallback||"Colaborador";
 const cnpj=pick(/CNPJ\s*:\s*([\d.\/-]+)/i);
 const endereco=pick(/(RODOVIA\s+PRESIDENTE\s+TANCREDO\s+DE\s+ALMEIDA\s+NEVES,\s*\d+)/i)||pick(/(RODOVIA\s+.+?,?\s+\d+)\s+CEP/i);
 const cep=pick(/CEP\s+([\d-]+)/i),cidade=pick(/CEP\s+[\d-]+\s+([A-ZÀ-Ý]+\/[A-Z]{2})/i,"JUNDIAÍ/SP");
 const admissao=pick(/Admiss[aã]o\s*:\s*(\d{2}\/\d{2}\/\d{4})/i);
 const cbo=pick(/CBO\s*:\s*([\d-]+)/i),funcao=pick(/Funç[aã]o\s*:\s*(.+?)\s+CPF\s*:/i);
 const cpf=pick(/CPF\s*:\s*([\d.-]+)/i,id.cpf),pis=pick(/PIS\s*:\s*([0-9. -]*?)(?=\s+CTPS\s*:)/i).replace(/\s+/g,"");\n const ctps=pick(/CTPS\s*:\s*([0-9.]+)/i),serieCtps=pick(/S[eé]rie\s*:\s*(\d+)/i);
 const salarioBase=pick(/Sal[aá]rio\s+base\s+([\d.]+,\d{2})/i),baseInss=pick(/Base\s+INSS\s+([\d.]+,\d{2})/i);
 const baseFgts=pick(/Base\s+FGTS\s+([\d.]+,\d{2})/i),valorFgts=pick(/Valor\s+FGTS(?:\s*\(8%\))?\s+([\d.]+,\d{2})/i);
 const baseIrrf=pick(/Base\s+IRRF\s+([\d.]+,\d{2})/i);
 const liquido=pick(/SAL[AÁ]RIO\s+L[IÍ]QUIDO\s+R?\$?\s*([\d.]+,\d{2})/i,liquidoFallback?(liquidoFallback/100).toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2}):"");
 const totalMatch=/Totais\s+([\d.]+,\d{2})\s+([\d.]+,\d{2})/i.exec(s);\n const codigoEmpresa=pick(/^\s*(\d{5})\s+/i);\n const declaracao=pick(/(Declaro ter recebido o valor l[ií]quido deste recibo\.)/i);
 const inicio=s.search(/C[ÓO]DIGOS\s+DESCRI[ÇC][ÕO]ES/i),fim=inicio>=0?s.indexOf(" Totais ",inicio):-1,zona=inicio>=0&&fim>inicio?s.slice(inicio,fim):"";
 const afterHeader=zona.replace(/^.*?C[ÓO]DIGOS\s+DESCRI[ÇC][ÕO]ES\s+REFER[ÊE]NCIAS\s+PROVENTOS\s+DESCONTOS\s+/i,"");
 const rubricas=[],matches=[...afterHeader.matchAll(/(?:^|\s)(\d{1,6})\s+/g)];
 for(let i=0;i<matches.length;i++){
   const codigo=matches[i][1],from=matches[i].index+matches[i][0].length,to=i+1<matches.length?matches[i+1].index:afterHeader.length;
   const seg=afterHeader.slice(from,to).trim();if(!seg)continue;
   const tokens=[...seg.matchAll(/(?:\d{1,3}(?:\.\d{3})*,\d{2}|\d{1,3}(?:,\d{2})?%|\d{1,3}:\d{2})/g)];
   const first=tokens[0]?.index??seg.length,descricao=seg.slice(0,first).trim().replace(/\s+/g," ");
   if(!descricao||/SCI Ambiente|QUALIFAST|RODOVIA|CNPJ/i.test(descricao))continue;
   const nums=tokens.map(x=>x[0]),money=nums.filter(n=>/,\d{2}$/.test(n)&&!/%$/.test(n));
   const referencia=nums.find(n=>/%$/.test(n)||/:/.test(n))||(money.length>=2?nums.find(n=>n!==money.at(-1)&&n!==money.at(-2))||"":nums.length>money.length?nums[0]||"":"");
   let provento="",desconto="";
   const debito=/INSS|IRRF|desconto|adiantamento|pensão|pensao|falta|vale transporte/i.test(descricao);
   if(money.length===1){if(debito)desconto=money[0];else provento=money[0];}
   else if(money.length>=2){
     if(debito){desconto=money.at(-1);if(money.length>2)provento=money.at(-2);}
     else {provento=money.at(-1);}
   }
   rubricas.push({codigo,descricao,referencia,provento,desconto});
 }
 const horasExtras=rubricas.filter(r=>/hora.*extra|horas extras/i.test(r.descricao)&&r.provento).reduce((a,r)=>a+Number(r.provento.replace(/\./g,"").replace(",",".")),0);
 const beneficios=rubricas.filter(r=>/insalubr|benef[ií]cio|vale/i.test(r.descricao)&&r.provento).reduce((a,r)=>a+Number(r.provento.replace(/\./g,"").replace(",",".")),0);
 const observacoes=[];if(/Feliz Anivers[aá]rio!!!/i.test(s))observacoes.push("Feliz Aniversário!!!");\n return {empresa:"Rodrinox Pro",codigoEmpresa,cnpj,endereco,cep,cidade,matricula:id.codigo,colaborador,admissao,cbo,funcao,cpf,pis,ctps,serieCtps,salarioBase,baseInss,baseFgts,valorFgts,baseIrrf,liquido,totalProventos:totalMatch?.[1]||"",totalDescontos:totalMatch?.[2]||"",rubricas,horasExtras,beneficios,declaracao,observacoes};
}
async function pdfPortalRodrinox({nome,competencia,liquido,textoOriginal,tipo="mensal"}) {
 const dados=dadosHolerite(textoOriginal,nome,liquido),pdf=await PDFDocument.create(),page=pdf.addPage([900,600]);
 const font=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
 const navy=rgb(.02,.13,.24),navy2=rgb(.015,.22,.38),blue=rgb(.015,.36,.64),blue2=rgb(.03,.48,.82),pale=rgb(.93,.97,1),pale2=rgb(.88,.94,.99),line=rgb(.76,.84,.90),white=rgb(1,1,1),orange=rgb(1,.39,.02),gray=rgb(.28,.35,.42);
 const chars=new Set(font.getCharacterSet()),clean=s=>Array.from(String(s??""),x=>chars.has(x.codePointAt(0))?x:"?").join("");
 const draw=(s,x,y,size=9,f=font,color=navy)=>page.drawText(clean(s),{x,y,size,font:f,color});
 const box=(x,y,w,h,fill=pale,border=line,r=0)=>page.drawRectangle({x,y,width:w,height:h,color:fill,borderColor:border,borderWidth:1});
 const label=(t,x,y)=>draw(t,x,y,7.5,bold,gray);
 const value=(t,x,y,size=9)=>draw(t||"—",x,y,size,bold,navy);
 // Banner superior: logo oficial à esquerda + imagem industrial à direita
 page.drawRectangle({x:0,y:495,width:900,height:105,color:navy});
 page.drawRectangle({x:0,y:495,width:540,height:105,color:navy2});
 const hero=await heroRodrinox();
 if(hero){try{const img=await pdf.embedJpg(hero),scale=Math.max(360/img.width,105/img.height),w=img.width*scale,h=img.height*scale;page.drawImage(img,{x:540,y:495,width:w,height:h});}catch{}}
 page.drawRectangle({x:500,y:495,width:18,height:105,color:orange});
 page.drawRectangle({x:518,y:495,width:10,height:105,color:blue2});
 const logo=await logoRodrinox();
 if(logo){try{const img=await pdf.embedPng(logo),scale=Math.min(330/img.width,82/img.height);page.drawImage(img,{x:36,y:507,width:img.width*scale,height:img.height*scale});}catch{}}
 if(!logo)draw("Rodrinoxpro",40,548,28,bold,white);
 // Faixa de título
 page.drawRectangle({x:0,y:445,width:900,height:50,color:rgb(.965,.98,1)});
 page.drawRectangle({x:30,y:454,width:36,height:36,color:orange});

 const titulo="CONTRA-CHEQUE";
 draw(titulo,82,458,25,bold,navy);
 if(tipo!=="mensal")draw(rotuloTipoFolha(tipo).toUpperCase(),610,468,9,bold,orange);
 page.drawLine({start:{x:335,y:453},end:{x:335,y:487},thickness:1,color:navy});
 box(365,453,220,36,pale2,line);label("Competência",402,477);value(competencia.split("-").reverse().join("/"),402,460,13);
 // Dados da empresa / colaborador
 box(30,355,390,75,pale,line);box(435,355,435,75,pale,line);
 page.drawRectangle({x:30,y:405,width:390,height:25,color:pale2});page.drawRectangle({x:435,y:405,width:435,height:25,color:pale2});
 page.drawRectangle({x:42,y:408,width:32,height:32,color:blue});page.drawRectangle({x:447,y:408,width:32,height:32,color:orange});

 draw("Dados da Empresa",86,414,11,bold,navy);draw("Dados do Colaborador",490,414,11,bold,navy);
 value(dados.empresa||"Rodrinox Pro",86,389,10);draw((dados.codigoEmpresa?"Código: "+dados.codigoEmpresa+" · ":"")+"CNPJ: "+(dados.cnpj||"—"),86,373,8,font,navy);
 draw([dados.endereco,dados.cep,dados.cidade].filter(Boolean).join(" · ")||"—",86,359,7.4,font,gray);
 label("Matrícula:",490,389);value(dados.matricula,545,389);label("Nome:",635,389);value(dados.colaborador,672,389,8.4);
 label("CPF:",490,373);value(dados.cpf,520,373,7.6);label("PIS:",635,373);value(dados.pis,662,373,7.6);
 label("Cargo:",490,358);value(dados.funcao,530,358,7.4);label("Admissão:",635,358);value(dados.admissao,684,358,7.4);
 label("CBO:",490,346);value(dados.cbo,520,346,7.2);label("CTPS:",585,346);value(dados.ctps,620,346,7.2);label("Série:",705,346);value(dados.serieCtps,738,346,7.2);
 // Tabela principal e cards laterais
 const tx=30,ty=118,tw=610,th=220,headerH=28,rowH=21;
 box(tx,ty,tw,th,white,line);
 const cols=[0,70,350,445,525,610].map(v=>tx+v);
 page.drawRectangle({x:tx,y:ty+th-headerH,width:tw,height:headerH,color:blue});
 ["Cód.","Descrição","Referência","Proventos (R$)","Descontos (R$)"].forEach((h,i)=>draw(h,cols[i]+8,ty+th-19,8.5,bold,white));
 for(let i=1;i<cols.length-1;i++)page.drawLine({start:{x:cols[i],y:ty},end:{x:cols[i],y:ty+th},thickness:.65,color:line});
 const maxRows=12,rows=(dados.rubricas||[]).slice(0,maxRows),dynRowH=Math.min(21,(th-headerH-24)/Math.max(1,maxRows));
 for(let i=0;i<maxRows;i++){
   const y=ty+th-headerH-(i+1)*dynRowH;if(i%2===1)page.drawRectangle({x:tx,y,width:tw,height:dynRowH,color:rgb(.94,.97,.99)});
   page.drawLine({start:{x:tx,y},end:{x:tx+tw,y},thickness:.4,color:line});const rr=rows[i];if(!rr)continue;
   draw(rr.codigo,cols[0]+8,y+4.5,7.3,font,navy);draw(clean(rr.descricao).slice(0,50),cols[1]+6,y+4.5,7.3,font,navy);
   draw(rr.referencia,cols[2]+8,y+4.5,7.3,font,navy);draw(rr.provento,cols[3]+8,y+4.5,7.3,font,navy);draw(rr.desconto,cols[4]+8,y+4.5,7.3,font,navy);
 }
 page.drawRectangle({x:tx,y:ty,width:tw,height:24,color:pale2});draw("Totais",tx+12,ty+8,9.5,bold,white);
 page.drawRectangle({x:tx,y:ty,width:72,height:24,color:blue});draw("Totais",tx+12,ty+8,9.5,bold,white);
 draw(dados.totalProventos||"—",cols[3]+10,ty+8,9.5,bold,navy);draw(dados.totalDescontos||"—",cols[4]+10,ty+8,9.5,bold,navy);
 const sx=655,sw=215;
 box(sx,276,sw,62,white,line);label("Salário-base",sx+18,319);value(dados.salarioBase?"R$ "+dados.salarioBase:"—",sx+18,294,16);
 box(sx,210,sw,54,white,line);label("Horas extras",sx+18,245);value(dados.horasExtras?dados.horasExtras.toLocaleString("pt-BR",{style:"currency",currency:"BRL"}):"—",sx+18,224,13);
 box(sx,144,sw,54,white,line);label("Benefícios",sx+18,179);value(dados.beneficios?dados.beneficios.toLocaleString("pt-BR",{style:"currency",currency:"BRL"}):"—",sx+18,158,13);
 page.drawRectangle({x:sx,y:76,width:sw,height:58,color:blue,borderColor:orange,borderWidth:2});draw("Salário líquido",sx+18,113,12,bold,white);draw(dados.liquido?"R$ "+dados.liquido:"—",sx+18,86,20,bold,white);
 // Bases de cálculo
 box(30,58,840,46,white,line);page.drawRectangle({x:30,y:58,width:175,height:46,color:navy});page.drawRectangle({x:188,y:58,width:17,height:46,color:orange});
 draw("Bases de Cálculo",52,72,12,bold,white);
 const bases=[["Base INSS",dados.baseInss],["Base FGTS",dados.baseFgts],["Valor FGTS (8%)",dados.valorFgts],["Base IRRF",dados.baseIrrf]];
 bases.forEach(([n,v],i)=>{const x=230+i*155;label(n,x,86);value(v?"R$ "+v:"—",x,65,11);if(i<3)page.drawLine({start:{x:x+135,y:63},end:{x:x+135,y:96},thickness:.7,color:navy});});
 // assinatura
 box(30,12,840,34,rgb(.98,.99,1),line);draw("CIÊNCIA E ASSINATURA ELETRÔNICA",48,33,8.5,bold,navy);draw("Declaro que tive acesso ao demonstrativo desta competência.",48,18,7.4,font,gray);draw("Aguardando assinatura do colaborador",670,19,8.3,bold,orange);

 if(dados.observacoes?.length)draw(dados.observacoes.join(" · "),32,50,7.2,bold,orange);
 if(dados.declaracao)draw(dados.declaracao,220,18,6.7,font,gray);
 const restantes=(dados.rubricas||[]).slice(maxRows);
 if(restantes.length){
   for(let offset=0;offset<restantes.length;offset+=20){
     const pg=pdf.addPage([900,600]);
     pg.drawRectangle({x:0,y:535,width:900,height:65,color:navy});
     pg.drawText(clean("Rodrinox Pro · "+titulo+" · Continuação"),{x:32,y:561,size:18,font:bold,color:white});
     pg.drawText(clean("Colaborador: "+dados.colaborador+" · Competência: "+competencia.split("-").reverse().join("/")),{x:32,y:541,size:9,font,color:white});
     const x0=30,y0=70,w0=840,h0=440,hh=28,rh=19,cc=[0,75,480,590,700,840].map(v=>x0+v);
     pg.drawRectangle({x:x0,y:y0,width:w0,height:h0,color:white,borderColor:line,borderWidth:1});
     pg.drawRectangle({x:x0,y:y0+h0-hh,width:w0,height:hh,color:blue});
     ["Cód.","Descrição","Referência","Proventos (R$)","Descontos (R$)"].forEach((h,i)=>pg.drawText(clean(h),{x:cc[i]+8,y:y0+h0-19,size:8.5,font:bold,color:white}));
     const bloco=restantes.slice(offset,offset+20);
     bloco.forEach((rr,i)=>{const yy=y0+h0-hh-(i+1)*rh;if(i%2===1)pg.drawRectangle({x:x0,y:yy,width:w0,height:rh,color:rgb(.94,.97,.99)});pg.drawText(clean(rr.codigo),{x:cc[0]+8,y:yy+5,size:7.5,font,color:navy});pg.drawText(clean(rr.descricao).slice(0,70),{x:cc[1]+8,y:yy+5,size:7.5,font,color:navy});pg.drawText(clean(rr.referencia),{x:cc[2]+8,y:yy+5,size:7.5,font,color:navy});pg.drawText(clean(rr.provento),{x:cc[3]+8,y:yy+5,size:7.5,font,color:navy});pg.drawText(clean(rr.desconto),{x:cc[4]+8,y:yy+5,size:7.5,font,color:navy});});
     pg.drawText(clean("Todos os valores acima foram extraídos do recibo original arquivado no RH."),{x:32,y:35,size:7,font,color:gray});
   }
 }
 return Buffer.from(await pdf.save());
}
function sprintf(fmt,...args){let i=0;return fmt.replace(/%s/g,()=>String(args[i++]??""));}

function safeName(name){return norm(name).replace(/\s+/g,"-").slice(0,80)||"colaborador";}
function isoMonth(v){return /^\d{4}-(0[1-9]|1[0-2])$/.test(v||"")?v:null;}
function tipoFolha(v){
 const tipos=new Set(["mensal","decimo_terceiro","ferias","adiantamento","rescisao","outros"]);
 return tipos.has(v)?v:null;
}
function detectarTipoFolha(textos){
 const s=norm(textos.join(" "));
 if(/13\s*(?:o|º|°)?\s*salario|decimo terceiro/.test(s))return "decimo_terceiro";
 if(/recibo de ferias|demonstrativo de ferias/.test(s)&&!/salario mensalista/.test(s))return "ferias";
 if(/adiantamento salarial|recibo de adiantamento/.test(s))return "adiantamento";
 if(/rescisao|termo de rescisao/.test(s))return "rescisao";
 return "mensal";
}
const rotuloTipoFolha=t=>({mensal:"Folha mensal",decimo_terceiro:"13º salário",ferias:"Férias",adiantamento:"Adiantamento salarial",rescisao:"Rescisão",outros:"Outros"}[t]||"Folha mensal");

function sendMulter(req,res,next){upload(req,res,e=>e?res.status(e.code==="LIMIT_FILE_SIZE"?413:422).json({erro:"Envie um único PDF de até 15 MB."}):next());}
async function resumoLote(db,lote){
 const [batch]=await db("SELECT id,competencia,tipo_folha,paginas FROM rp_rh_holerite_lote WHERE id=?",[lote]);
 if(!batch)return null;
 const rows=await db("SELECT i.id,i.pagina_inicio,i.usuario_id,i.nome_extraido,i.liquido,i.status,i.conta_pagar,u.nome FROM rp_rh_holerite_item i LEFT JOIN usuarios u ON u.id=i.usuario_id WHERE i.lote=? ORDER BY i.pagina_inicio,i.id",[lote]);
 return {id:batch.id,competencia:batch.competencia,tipo_folha:batch.tipo_folha||"mensal",tipo_rotulo:rotuloTipoFolha(batch.tipo_folha||"mensal"),retomado:true,itens:rows.map(x=>({id:x.id,pagina:Number(x.pagina_inicio),usuario_id:x.usuario_id,colaborador:x.nome||x.nome_extraido,nome_extraido:x.nome_extraido,liquido:x.liquido==null?null:Number(x.liquido),status:x.status,conta:x.conta_pagar?String(x.conta_pagar):null}))};
}


async function viaPortalAtual(id){
 const [item]=await q("SELECT i.id,i.usuario_id,i.pagina_inicio,i.pagina_fim,i.liquido,i.pdf_portal,i.pdf_assinado,i.assinado_em,i.layout_versao,l.competencia,l.tipo_folha,l.arquivo,u.nome FROM rp_rh_holerite_item i JOIN rp_rh_holerite_lote l ON l.id=i.lote JOIN usuarios u ON u.id=i.usuario_id WHERE i.id=?",[id]);
 if(!item)return null;
 if(item.pdf_assinado||item.assinado_em)return {...item,pdf_atual:item.pdf_assinado||item.pdf_portal};
 if(Number(item.layout_versao)>=6&&item.pdf_portal)return {...item,pdf_atual:item.pdf_portal};
 const textos=await pages(item.arquivo);
 const inicio=Math.max(0,Number(item.pagina_inicio)-1),fim=Math.max(inicio,Number(item.pagina_fim)-1);
 const textoOriginal=textos.slice(inicio,fim+1).join(" ");
 const portal=await pdfPortalRodrinox({nome:item.nome,competencia:item.competencia,liquido:Number(item.liquido),textoOriginal,tipo:item.tipo_folha||"mensal"});
 await q("UPDATE rp_rh_holerite_item SET pdf_portal=?,layout_versao=8 WHERE id=? AND assinado_em IS NULL",[portal,item.id]);
 return {...item,pdf_portal:portal,layout_versao:8,pdf_atual:portal};
}

export function mountRhHolerites(router){
 router.post("/holerites/analisar",requireAction("rh.gerenciar","criar"),sendMulter,async(req,res,next)=>{
  try{
   await ready();const competencia=isoMonth(req.body?.competencia);if(!competencia)return res.status(422).json({erro:"Informe a competência do holerite."});
   const tipoSolicitado=req.body?.tipo_folha==="auto"||!req.body?.tipo_folha?null:tipoFolha(req.body.tipo_folha);if(req.body?.tipo_folha&&req.body.tipo_folha!=="auto"&&!tipoSolicitado)return res.status(422).json({erro:"Selecione um tipo de folha válido."});
   const file=req.file,tipo=file&&await fileTypeFromBuffer(file.buffer).catch(()=>null);
   if(tipo?.mime!=="application/pdf")return res.status(422).json({erro:"Selecione o PDF original dos holerites."});
   const sha=createHash("sha256").update(file.buffer).digest("hex");
   const [loteExistente]=await q("SELECT id,competencia,tipo_folha FROM rp_rh_holerite_lote WHERE sha256=?",[sha]);
   if(loteExistente){
     if(loteExistente.competencia!==competencia)return res.status(409).json({erro:"Este PDF já foi carregado em outra competência ("+loteExistente.competencia+")."});
     const [pendenteLayout]=await q("SELECT id FROM rp_rh_holerite_item WHERE lote=? AND layout_versao<8 AND conta_pagar IS NULL LIMIT 1",[loteExistente.id]);
     if(pendenteLayout){
       const [batch]=await q("SELECT arquivo,tipo_folha FROM rp_rh_holerite_lote WHERE id=?",[loteExistente.id]);
       const textos=await pages(batch.arquivo),pessoas=await q("SELECT id,nome FROM usuarios WHERE ativo=1 ORDER BY nome");
       const grupos=gruposHolerite(textos),existentes=await q("SELECT id,pagina_inicio FROM rp_rh_holerite_item WHERE lote=? ORDER BY pagina_inicio",[loteExistente.id]);
       for(const item of existentes){
         const grupo=grupos.find(g=>g.paginas[0]+1===Number(item.pagina_inicio));if(!grupo)continue;
         const pessoa=employeeByName(grupo.identidade.nome,pessoas),liquido=grupo.liquido;
         if(!pessoa||!liquido)continue;
         const portal=await pdfPortalRodrinox({nome:pessoa.nome,competencia,tipo:batch.tipo_folha||"mensal",liquido,textoOriginal:grupo.texto});
         await q("UPDATE rp_rh_holerite_item SET usuario_id=?,nome_extraido=?,liquido=?,status='pronto',pdf_portal=?,layout_versao=8 WHERE id=? AND conta_pagar IS NULL",[pessoa.id,pessoa.nome,liquido,portal,item.id]);
       }
     }
     const resumo=await resumoLote(q,loteExistente.id);
     if(resumo?.itens?.length){
       res.set("Cache-Control","private, no-store");
       return res.json({...resumo,retomado:true});
     }
   }
   const textos=await pages(file.buffer);
   if(!textos.length||textos.length>300)return res.status(422).json({erro:"O PDF precisa conter entre 1 e 300 páginas."});
   const tipoDetectado=detectarTipoFolha(textos),tipoFinal=tipoSolicitado||tipoDetectado;
   const pessoas=await q("SELECT id,nome FROM usuarios WHERE ativo=1 ORDER BY nome"),key=req.body.chave||randomUUID();
   const result=await transaction(async db=>{
    const [old]=await db("SELECT id,competencia,tipo_folha FROM rp_rh_holerite_lote WHERE sha256=? FOR UPDATE",[sha]);if(old){if(old.competencia!==competencia)throw Object.assign(Error("Este PDF já foi carregado em outra competência ("+old.competencia+")."),{status:409});return {id:old.id,repetido:true};}
    const grupos=gruposHolerite(textos);
    const saved=await db("INSERT INTO rp_rh_holerite_lote(chave,nome,sha256,competencia,tipo_folha,paginas,arquivo,autor) VALUES(?,?,?,?,?,?,?,?)",[key,String(file.originalname||"holerites.pdf").slice(0,200),sha,competencia,tipoFinal,textos.length,file.buffer,req.usuario.id]);
    const itens=[];
    for(const grupo of grupos){
      const pessoa=employeeByName(grupo.identidade.nome,pessoas),liquido=grupo.liquido,pdf=await splitPages(file.buffer,grupo.paginas);
      const nome=grupo.identidade.nome||"Não identificado",status=pessoa&&liquido?"pronto":"conferir";
      const pdfPortal=pessoa&&liquido?await pdfPortalRodrinox({nome:pessoa.nome,competencia,liquido,textoOriginal:grupo.texto,tipo:tipoFinal}):null;
      const inicio=grupo.paginas[0]+1,fim=grupo.paginas.at(-1)+1;
      const row=await db("INSERT INTO rp_rh_holerite_item(lote,pagina_inicio,pagina_fim,usuario_id,nome_extraido,liquido,status,pdf,pdf_portal,layout_versao) VALUES(?,?,?,?,?,?,?,?,?,8)",[saved.insertId,inicio,fim,pessoa?.id||null,nome.slice(0,200),liquido,status,pdf,pdfPortal]);
      itens.push({id:row.insertId,pagina:inicio,pagina_fim:fim,codigo:grupo.identidade.codigo,usuario_id:pessoa?.id||null,colaborador:pessoa?.nome||nome,liquido,status});
    }
    await auditar(req.usuario.id,"rh_holerite_analisou",String(saved.insertId),req.ip,db);
    return {id:saved.insertId,itens};
   });
   if(result.repetido){
     const [usado]=await q("SELECT id FROM rp_rh_holerite_item WHERE lote=? AND conta_pagar IS NOT NULL LIMIT 1",[result.id]);
     if(!usado){
       await transaction(async db=>{
         await db("DELETE FROM rp_rh_holerite_item WHERE lote=?",[result.id]);
         const grupos=gruposHolerite(textos);
         for(const grupo of grupos){
           const pessoa=employeeByName(grupo.identidade.nome,pessoas),liquido=grupo.liquido,pdf=await splitPages(file.buffer,grupo.paginas);
           const nome=grupo.identidade.nome||"Não identificado",status=pessoa&&liquido?"pronto":"conferir";
           const pdfPortal=pessoa&&liquido?await pdfPortalRodrinox({nome:pessoa.nome,competencia,liquido,textoOriginal:grupo.texto,tipo:tipoFinal}):null;
           await db("INSERT INTO rp_rh_holerite_item(lote,pagina_inicio,pagina_fim,usuario_id,nome_extraido,liquido,status,pdf,pdf_portal,layout_versao) VALUES(?,?,?,?,?,?,?,?,?,8)",[result.id,grupo.paginas[0]+1,grupo.paginas.at(-1)+1,pessoa?.id||null,nome.slice(0,200),liquido,status,pdf,pdfPortal]);
         }
         await auditar(req.usuario.id,"rh_holerite_reprocessou",String(result.id),req.ip,db);
       });
     }
     const existente=await resumoLote(q,result.id);return res.json(existente||{id:result.id,retomado:true,itens:[]});
   }
   res.status(201).json(result);
  }catch(e){
    console.error("[rh-holerites] falha ao analisar PDF",{code:e?.code||e?.name||"ERRO",message:String(e?.message||"").slice(0,180)});
    if(e?.name==="PasswordException")return res.status(422).json({erro:"Este PDF está protegido por senha. Salve uma cópia sem senha e tente novamente."});
    if(/PDF|Invalid|format|xref|document/i.test(String(e?.message||"")))return res.status(422).json({erro:"Não foi possível ler este PDF. Confirme se o arquivo abre normalmente e não está protegido."});
    next(e);
  }
 });
 router.post("/holerites/:lote/itens/:item/revisar",requireAction("rh.gerenciar","criar"),async(req,res,next)=>{
  try{
   await ready();
   const lote=Number(req.params.lote),itemId=Number(req.params.item),usuarioId=Number(req.body?.usuario_id),liquido=Number(req.body?.liquido);
   if(!Number.isSafeInteger(lote)||lote<1||!Number.isSafeInteger(itemId)||itemId<1||!Number.isSafeInteger(usuarioId)||usuarioId<1||!Number.isSafeInteger(liquido)||liquido<=0)
     return res.status(422).json({erro:"Selecione o colaborador e confira o valor líquido."});
   const resultado=await transaction(async db=>{
     const [item]=await db("SELECT i.id,i.lote,i.pagina_inicio,i.conta_pagar,l.competencia,l.tipo_folha,l.arquivo FROM rp_rh_holerite_item i JOIN rp_rh_holerite_lote l ON l.id=i.lote WHERE i.id=? AND i.lote=? FOR UPDATE",[itemId,lote]);
     if(!item)return null;
     if(item.conta_pagar)throw Object.assign(Error("Este holerite já gerou uma conta a pagar e não pode ser remapeado."),{status:409});
     const [usuario]=await db("SELECT id,nome FROM usuarios WHERE id=? AND ativo=1",[usuarioId]);
     if(!usuario)throw Object.assign(Error("Colaborador ativo não encontrado."),{status:404});
     const textos=await pages(item.arquivo),texto=textos[Number(item.pagina_inicio)-1]||"";
     const pdfPortal=await pdfPortalRodrinox({nome:usuario.nome,competencia:item.competencia,liquido,textoOriginal:texto,tipo:item.tipo_folha||"mensal"});
     await db("UPDATE rp_rh_holerite_item SET usuario_id=?,nome_extraido=?,liquido=?,status='pronto',pdf_portal=?,layout_versao=8 WHERE id=? AND lote=?",[usuario.id,usuario.nome,liquido,pdfPortal,item.id,lote]);
     await auditar(req.usuario.id,"rh_holerite_revisou",String(item.id),req.ip,db);
     return resumoLote(db,lote);
   });
   if(!resultado)return res.status(404).json({erro:"Holerite não encontrado neste lote."});
   res.json(resultado);
  }catch(e){if(e?.status)return res.status(e.status).json({erro:e.message});next(e);}
 });
 router.post("/holerites/:lote/confirmar",requireAction("rh.gerenciar","criar"),async(req,res,next)=>{
  try{
   await ready();const lote=Number(req.params.lote),due=req.body?.vencimento;
   if(!Number.isSafeInteger(lote)||lote<1||!/^\d{4}-\d{2}-\d{2}$/.test(due||""))return res.status(422).json({erro:"Confira o lote e a data de vencimento."});
   const [batch]=await q("SELECT id,competencia,tipo_folha FROM rp_rh_holerite_lote WHERE id=?",[lote]);if(!batch)return res.status(404).json({erro:"Lote não encontrado."});
   const itens=await q("SELECT i.*,u.nome FROM rp_rh_holerite_item i LEFT JOIN usuarios u ON u.id=i.usuario_id WHERE i.lote=? ORDER BY i.id",[lote]);
   if(itens.some(x=>x.status!=="pronto"||!x.usuario_id||!x.liquido))return res.status(409).json({erro:"Revise os holerites não identificados antes de confirmar a importação."});
   const [menuPagar,acoesPagar]=await Promise.all([podeAcessarMenu(req.usuario,"contas-pagar"),moduleActions(req.usuario,"contas-pagar")]);
   if(!menuPagar||!acoesPagar?.criar)return res.status(403).json({erro:"Seu usuário precisa de permissão para criar lançamentos em Contas a Pagar."});
   const financeiroOf={"contas-pagar":true,comprar:true,pagar:!!acoesPagar.baixar};
   const results=[];
   for(const item of itens){
    if(item.conta_pagar){results.push({id:item.id,conta:String(item.conta_pagar),repetido:true});continue;}
    const fake={...req,of:{...(req.of||{}),...financeiroOf},body:{operation:randomUUID(),record:{supplier:item.nome,history:rotuloTipoFolha(batch.tipo_folha||"mensal")+" "+batch.competencia+" · "+item.nome,method:"Transferência bancária",bank:"",category:(batch.tipo_folha==="decimo_terceiro"?"13º salário":batch.tipo_folha==="ferias"?"Férias":"Folha de pagamento"),due,competence:batch.competencia+"-01",discount:0,amount:Number(item.liquido),type:"Única",document:(batch.tipo_folha==="decimo_terceiro"?"13SAL":"HOL")+"-"+batch.competencia+"-"+item.usuario_id,taxId:"",email:"",notes:"Documento de "+rotuloTipoFolha(batch.tipo_folha||"mensal")+" importado pelo RH. Original individual anexado."}}};
    const saved=await contasPagarService.save(fake),conta=Number(saved.id);
    await transaction(async db=>{
      const [locked]=await db("SELECT conta_pagar FROM rp_rh_holerite_item WHERE id=? FOR UPDATE",[item.id]);if(locked?.conta_pagar)return;
      const nome="holerite-original-"+batch.competencia+"-"+safeName(item.nome)+".pdf";
      await db("INSERT INTO rp_cp_anexo(registro_id,nome,mime,tamanho,corpo,autor) VALUES(?,?,?,?,?,?)",[conta,nome,"application/pdf",item.pdf.length,item.pdf,req.usuario.id]);
      const viaPortal=item.pdf_portal||item.pdf,portalNome="holerite-rodrinox-"+batch.competencia+"-"+safeName(item.nome)+".pdf";
      const arquivo=await db("INSERT INTO rp_rh_arquivos(evento_id,usuario_id,autor_id,chave,titulo,nome,mime,tamanho,bytes) VALUES(NULL,?,?,?,?,?,?,?,?)",[item.usuario_id,req.usuario.id,randomUUID(),"Holerite "+batch.competencia,portalNome,"application/pdf",viaPortal.length,viaPortal]);
      await db("UPDATE rp_rh_holerite_item SET conta_pagar=?,arquivo_rh=?,status='publicado' WHERE id=?",[conta,arquivo.insertId,item.id]);
      await auditar(req.usuario.id,"rh_holerite_publicou",String(item.id),req.ip,db);
    });
    results.push({id:item.id,conta:String(conta)});
   }
   res.json({ok:true,total:results.length,itens:results});
  }catch(e){
    console.error("[rh-holerites] falha ao criar contas",{code:e?.code||e?.name||"ERRO",status:e?.status||0,message:String(e?.message||"").slice(0,220)});
    if(e?.status>=400&&e?.status<500)return res.status(e.status).json({erro:e.message});
    return res.status(500).json({erro:"Não foi possível criar as contas a pagar. Nenhum novo lançamento deve ser confirmado até a conferência do erro."});
  }
 });
 router.get("/holerites/meus",async(req,res,next)=>{
  try{await ready();const itens=await q("SELECT i.id,l.competencia,i.liquido,i.status,i.assinado_em,i.evidencia FROM rp_rh_holerite_item i JOIN rp_rh_holerite_lote l ON l.id=i.lote WHERE i.usuario_id=? AND i.status IN ('publicado','assinado') ORDER BY l.competencia DESC,i.id DESC",[req.usuario.id]);res.json({itens:itens.map(x=>({...x,liquido:Number(x.liquido)}))});}catch(e){next(e);}
 });
 router.get("/holerites/:id/via.pdf",async(req,res,next)=>{
  try{
   await ready();const id=Number(req.params.id);
   const [permitido]=await q("SELECT i.id FROM rp_rh_holerite_item i WHERE i.id=? AND (i.usuario_id=? OR ?=1)",[id,req.usuario.id,Number(req.acessoRh?.equipe||0)]);
   if(!permitido)return res.status(404).json({erro:"Holerite indisponível."});
   const item=await viaPortalAtual(id);if(!item?.pdf_atual)return res.status(409).json({erro:"Via do holerite ainda não foi gerada."});
   res.set("Cache-Control","private, no-store");
   res.attachment("holerite-rodrinox-"+item.competencia+"-"+safeName(item.nome)+".pdf").type("application/pdf").send(item.pdf_atual);
  }catch(e){next(e);}
 });
 router.post("/holerites/:id/assinar",async(req,res,next)=>{
  try{
   await ready();const id=Number(req.params.id),aceito=req.body?.aceito===true||req.body?.aceito==="true",senha=String(req.body?.senha||"");
   if(!Number.isSafeInteger(id)||id<1||!aceito||!senha||senha.length>512)return res.status(422).json({erro:"Confirme a ciência e sua senha para assinar."});
   let [item]=await q("SELECT i.*,l.competencia,l.tipo_folha,u.nome,u.email,u.senha_hash,u.senha_provisoria FROM rp_rh_holerite_item i JOIN rp_rh_holerite_lote l ON l.id=i.lote JOIN usuarios u ON u.id=i.usuario_id WHERE i.id=? AND i.usuario_id=? AND i.status='publicado' AND i.assinado_em IS NULL",[id,req.usuario.id]);
   if(!item)return res.status(409).json({erro:"Reabra o holerite antes de assinar."});
   if(Number(item.layout_versao)<3||!item.pdf_portal){const atual=await viaPortalAtual(id);item={...item,pdf_portal:atual?.pdf_portal||item.pdf_portal,layout_versao:atual?.layout_versao||item.layout_versao};}
   const {default:bcrypt}=await import("bcryptjs");let valid=false;
   if(item.email){const {validarSenhaHostinger}=await import("./hostinger-auth.js");valid=await validarSenhaHostinger(item.email,senha);}else valid=!!item.senha_hash&&Buffer.byteLength(senha)<=72&&await bcrypt.compare(senha,item.senha_hash);
   if(!valid)return res.status(401).json({erro:"Senha incorreta."});
   const instante=new Date(),evidencia=createHash("sha256").update(JSON.stringify([item.id,item.usuario_id,item.competencia,item.liquido,instante.toISOString()])).digest("hex");
   const base=await PDFDocument.load(item.pdf_portal),page=base.getPages().at(-1),font=await base.embedFont(StandardFonts.Helvetica),bold=await base.embedFont(StandardFonts.HelveticaBold),navy=rgb(.04,.16,.27),green=rgb(.03,.48,.28);
   page.drawRectangle({x:30,y:12,width:840,height:34,color:rgb(.93,.97,.95),borderColor:green,borderWidth:1});
   page.drawText("CIÊNCIA E ASSINATURA ELETRÔNICA",{x:48,y:33,size:8.5,font:bold,color:navy});
   page.drawText("Assinado eletronicamente por "+item.nome,{x:48,y:18,size:7.8,font:bold,color:green});
   page.drawText("Data: "+instante.toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"})+" | Evidência: "+evidencia.slice(0,20),{x:620,y:18,size:6.8,font,color:navy});
   const assinado=Buffer.from(await base.save());
   await transaction(async db=>{const x=await db("UPDATE rp_rh_holerite_item SET pdf_assinado=?,assinado_em=?,evidencia=?,status='assinado' WHERE id=? AND usuario_id=? AND assinado_em IS NULL",[assinado,instante,evidencia,id,req.usuario.id]);if(!x.affectedRows)throw Object.assign(Error("Holerite já assinado."),{status:409});await auditar(req.usuario.id,"rh_holerite_assinado",String(id),req.ip,db);});
   res.json({ok:true,evidencia});
  }catch(e){next(e);}
 });

}

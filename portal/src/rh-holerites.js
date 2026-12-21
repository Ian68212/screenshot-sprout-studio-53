import multer from "multer";
import { createHash, randomUUID } from "node:crypto";
import { fileTypeFromBuffer } from "file-type";
import { readFile } from "node:fs/promises";
import { PDFDocument } from "pdf-lib";
import { HOLERITE_LAYOUT_VERSION, renderHolerite, stampHolerite, holeriteModeloConferido } from "./rh-holerite-layout.js";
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
let logoHolerite;
async function logoRodrinox(){
 if(logoHolerite!==undefined)return logoHolerite;
 try{logoHolerite=await readFile(new URL("../public/assets/logo-horizontal-oficial-colorida.png",import.meta.url));}
 catch{try{logoHolerite=Buffer.from(LOGO_OFICIAL_B64,"base64");}catch{logoHolerite=null;}}
 if(!logoHolerite?.length)try{logoHolerite=Buffer.from(LOGO_OFICIAL_B64,"base64");}catch{}
 return logoHolerite;
}
async function pdfPortalRodrinox({nome,competencia,liquido,originalPdf,tipo="mensal"}) {
  return renderHolerite({nome,competencia,liquido,originalPdf,tipo,logo:await logoRodrinox()});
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
 const [item]=await q("SELECT i.id,i.usuario_id,i.arquivo_rh,i.liquido,i.pdf,i.pdf_portal,i.pdf_assinado,i.assinado_em,i.layout_versao,l.competencia,l.tipo_folha,u.nome FROM rp_rh_holerite_item i JOIN rp_rh_holerite_lote l ON l.id=i.lote JOIN usuarios u ON u.id=i.usuario_id WHERE i.id=?",[id]);
 if(!item)return null;
 if(item.pdf_assinado||item.assinado_em)return {...item,pdf_atual:item.pdf_assinado||item.pdf_portal};
 if(Number(item.layout_versao)>=HOLERITE_LAYOUT_VERSION&&item.pdf_portal)return {...item,pdf_atual:item.pdf_portal};
 const portal=await pdfPortalRodrinox({nome:item.nome,competencia:item.competencia,liquido:Number(item.liquido),originalPdf:item.pdf,tipo:item.tipo_folha||"mensal"});
 const result=await q("UPDATE rp_rh_holerite_item SET pdf_portal=?,layout_versao=? WHERE id=? AND assinado_em IS NULL",[portal,HOLERITE_LAYOUT_VERSION,item.id]);
 if(!result.affectedRows){
   const [signed]=await q("SELECT pdf_assinado,pdf_portal,assinado_em FROM rp_rh_holerite_item WHERE id=?",[id]);
   if(signed?.assinado_em)return {...item,...signed,pdf_atual:signed.pdf_assinado||signed.pdf_portal};
 }
 return {...item,pdf_portal:portal,layout_versao:HOLERITE_LAYOUT_VERSION,pdf_atual:portal};
}

// The report can be opened from either "Meus holerites" or "Meus documentos".
export async function viaHoleriteArquivo(arquivoId,usuarioId){
 await ready();
 const [item]=await q("SELECT id FROM rp_rh_holerite_item WHERE arquivo_rh=? AND usuario_id=? LIMIT 1",[arquivoId,usuarioId]);
 if(!item)return null;
 const atual=await viaPortalAtual(item.id);
 return await holeriteModeloConferido(atual?.pdf_atual)?atual.pdf_atual:null;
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
     const pendentes=await q("SELECT id FROM rp_rh_holerite_item WHERE lote=? AND layout_versao<? AND usuario_id IS NOT NULL AND liquido IS NOT NULL AND assinado_em IS NULL AND conta_pagar IS NULL",[loteExistente.id,HOLERITE_LAYOUT_VERSION]);
     for(const item of pendentes)await viaPortalAtual(item.id);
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
      const pdfPortal=pessoa&&liquido?await pdfPortalRodrinox({nome:pessoa.nome,competencia,liquido,originalPdf:pdf,tipo:tipoFinal}):null;
      const inicio=grupo.paginas[0]+1,fim=grupo.paginas.at(-1)+1;
      const row=await db("INSERT INTO rp_rh_holerite_item(lote,pagina_inicio,pagina_fim,usuario_id,nome_extraido,liquido,status,pdf,pdf_portal,layout_versao) VALUES(?,?,?,?,?,?,?,?,?,?)",[saved.insertId,inicio,fim,pessoa?.id||null,nome.slice(0,200),liquido,status,pdf,pdfPortal,HOLERITE_LAYOUT_VERSION]);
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
           const pdfPortal=pessoa&&liquido?await pdfPortalRodrinox({nome:pessoa.nome,competencia,liquido,originalPdf:pdf,tipo:tipoFinal}):null;
           await db("INSERT INTO rp_rh_holerite_item(lote,pagina_inicio,pagina_fim,usuario_id,nome_extraido,liquido,status,pdf,pdf_portal,layout_versao) VALUES(?,?,?,?,?,?,?,?,?,?)",[result.id,grupo.paginas[0]+1,grupo.paginas.at(-1)+1,pessoa?.id||null,nome.slice(0,200),liquido,status,pdf,pdfPortal,HOLERITE_LAYOUT_VERSION]);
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
     const [item]=await db("SELECT i.id,i.lote,i.pdf,i.conta_pagar,l.competencia,l.tipo_folha FROM rp_rh_holerite_item i JOIN rp_rh_holerite_lote l ON l.id=i.lote WHERE i.id=? AND i.lote=? FOR UPDATE",[itemId,lote]);
     if(!item)return null;
     if(item.conta_pagar)throw Object.assign(Error("Este holerite já gerou uma conta a pagar e não pode ser remapeado."),{status:409});
     const [usuario]=await db("SELECT id,nome FROM usuarios WHERE id=? AND ativo=1",[usuarioId]);
     if(!usuario)throw Object.assign(Error("Colaborador ativo não encontrado."),{status:404});

     const pdfPortal=await pdfPortalRodrinox({nome:usuario.nome,competencia:item.competencia,liquido,originalPdf:item.pdf,tipo:item.tipo_folha||"mensal"});
     await db("UPDATE rp_rh_holerite_item SET usuario_id=?,nome_extraido=?,liquido=?,status='pronto',pdf_portal=?,layout_versao=? WHERE id=? AND lote=?",[usuario.id,usuario.nome,liquido,pdfPortal,HOLERITE_LAYOUT_VERSION,item.id,lote]);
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
      const viaPortal=(Number(item.layout_versao)<HOLERITE_LAYOUT_VERSION||!item.pdf_portal?await pdfPortalRodrinox({nome:item.nome,competencia:batch.competencia,liquido:Number(item.liquido),originalPdf:item.pdf,tipo:batch.tipo_folha||"mensal"}):item.pdf_portal),portalNome="holerite-rodrinox-"+batch.competencia+"-"+safeName(item.nome)+".pdf";
      const arquivo=await db("INSERT INTO rp_rh_arquivos(evento_id,usuario_id,autor_id,chave,titulo,nome,mime,tamanho,bytes) VALUES(NULL,?,?,?,?,?,?,?,?)",[item.usuario_id,req.usuario.id,randomUUID(),"Holerite "+batch.competencia,portalNome,"application/pdf",viaPortal.length,viaPortal]);
      await db("UPDATE rp_rh_holerite_item SET conta_pagar=?,arquivo_rh=?,status='publicado',pdf_portal=?,layout_versao=? WHERE id=?",[conta,arquivo.insertId,viaPortal,HOLERITE_LAYOUT_VERSION,item.id]);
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
 router.get("/holerites/equipe",async(req,res,next)=>{
  try{
   if(!req.acessoRh?.equipe)return res.status(403).json({erro:"Acesso exclusivo da Central de RH."});
   await ready();const competencia=isoMonth(req.query.competencia);
   if(!competencia)return res.status(422).json({erro:"Informe a competência."});
   const itens=await q("SELECT i.id,i.status,l.tipo_folha,COALESCE(u.nome,i.nome_extraido) nome FROM rp_rh_holerite_item i JOIN rp_rh_holerite_lote l ON l.id=i.lote LEFT JOIN usuarios u ON u.id=i.usuario_id WHERE l.competencia=? ORDER BY nome,i.id DESC",[competencia]);
   res.set("Cache-Control","private, no-store").json({itens});
  }catch(e){next(e);}
 });
 router.get("/holerites/:id/via.pdf",async(req,res,next)=>{
  try{
   if(req.query.original==="1"&&!req.acessoRh?.equipe)return res.status(403).json({erro:"O arquivo original é exclusivo da Central de RH."});
   await ready();const id=Number(req.params.id);
   const [permitido]=await q("SELECT i.id FROM rp_rh_holerite_item i WHERE i.id=? AND (i.usuario_id=? OR ?=1)",[id,req.usuario.id,Number(req.acessoRh?.equipe||0)]);
   if(!permitido)return res.status(404).json({erro:"Holerite indisponível."});
   if(req.query.original==="1"){
     const [original]=await q("SELECT i.pdf,l.competencia,COALESCE(u.nome,i.nome_extraido,'colaborador') nome FROM rp_rh_holerite_item i JOIN rp_rh_holerite_lote l ON l.id=i.lote LEFT JOIN usuarios u ON u.id=i.usuario_id WHERE i.id=?",[id]);
     if(!original?.pdf)return res.status(404).json({erro:"Original indisponível."});
     return res.set("Cache-Control","private, no-store").attachment("holerite-original-"+original.competencia+"-"+safeName(original.nome)+".pdf").type("application/pdf").send(original.pdf);
   }
   const item=await viaPortalAtual(id);if(!item?.pdf_atual)return res.status(409).json({erro:"Via do holerite ainda não foi gerada."});
   if(!await holeriteModeloConferido(item.pdf_atual))return res.status(409).json({erro:"Holerite em conferência pela Central de RH."});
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
   if(Number(item.layout_versao)<HOLERITE_LAYOUT_VERSION||!item.pdf_portal){const atual=await viaPortalAtual(id);item={...item,pdf_portal:atual?.pdf_portal||item.pdf_portal,layout_versao:atual?.layout_versao||item.layout_versao};}
   const {default:bcrypt}=await import("bcryptjs");let valid=false;
   if(item.email){const {validarSenhaHostinger}=await import("./hostinger-auth.js");valid=await validarSenhaHostinger(item.email,senha);}else valid=!!item.senha_hash&&Buffer.byteLength(senha)<=72&&await bcrypt.compare(senha,item.senha_hash);
   if(!valid)return res.status(401).json({erro:"Senha incorreta."});
   const instante=new Date(),evidencia=createHash("sha256").update(JSON.stringify([item.id,item.usuario_id,item.competencia,item.liquido,instante.toISOString()])).digest("hex");
   if(!item.pdf_portal||Number(item.layout_versao)<HOLERITE_LAYOUT_VERSION)return res.status(409).json({erro:"Não foi possível atualizar o holerite. Reabra o documento."});
   if(!await holeriteModeloConferido(item.pdf_portal))return res.status(409).json({erro:"Holerite em conferência pela Central de RH."});
   const assinado=await stampHolerite(item.pdf_portal,item.nome,instante,evidencia);
   await transaction(async db=>{const x=await db("UPDATE rp_rh_holerite_item SET pdf_assinado=?,assinado_em=?,evidencia=?,status='assinado' WHERE id=? AND usuario_id=? AND assinado_em IS NULL",[assinado,instante,evidencia,id,req.usuario.id]);if(!x.affectedRows)throw Object.assign(Error("Holerite já assinado."),{status:409});await auditar(req.usuario.id,"rh_holerite_assinado",String(id),req.ip,db);});
   res.json({ok:true,evidencia});
  }catch(e){next(e);}
 });

}

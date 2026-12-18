import multer from "multer";
import { createHash, randomUUID } from "node:crypto";
import { fileTypeFromBuffer } from "file-type";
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
   pdf MEDIUMBLOB NOT NULL,pdf_portal MEDIUMBLOB NULL,pdf_assinado MEDIUMBLOB NULL,assinado_em DATETIME NULL,evidencia CHAR(64) NULL,conta_pagar BIGINT UNSIGNED NULL,arquivo_rh BIGINT UNSIGNED NULL,
   UNIQUE KEY holerite_lote_paginas(lote,pagina_inicio,pagina_fim),UNIQUE KEY holerite_conta(conta_pagar),INDEX(usuario_id,status),
   FOREIGN KEY(lote) REFERENCES rp_rh_holerite_lote(id)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
];
async function ready(){return schema??=(async()=>{for(const sql of tables)await q(sql);for(const [table,col,sql] of [["rp_rh_holerite_lote","tipo_folha","ADD COLUMN tipo_folha VARCHAR(24) NOT NULL DEFAULT \'mensal\' AFTER competencia"],["rp_rh_holerite_item","pdf_portal","ADD COLUMN pdf_portal MEDIUMBLOB NULL AFTER pdf"],["rp_rh_holerite_item","pdf_assinado","ADD COLUMN pdf_assinado MEDIUMBLOB NULL AFTER pdf_portal"],["rp_rh_holerite_item","assinado_em","ADD COLUMN assinado_em DATETIME NULL AFTER pdf_assinado"],["rp_rh_holerite_item","evidencia","ADD COLUMN evidencia CHAR(64) NULL AFTER assinado_em"]]){const [found]=await q("SELECT 1 ok FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=? LIMIT 1",[table,col]);if(!found){try{await q("ALTER TABLE rp_rh_holerite_item "+sql);}catch(e){if(e.code!=="ER_DUP_FIELDNAME")throw e;}}}await q(esquemaAnexos);})().catch(e=>{schema=null;throw e;});}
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
async function pdfPortalRodrinox({nome,competencia,liquido,textoOriginal,tipo="mensal"}) {
 const pdf=await PDFDocument.create(),page=pdf.addPage([595,842]),font=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
 const navy=rgb(.04,.16,.27),blue=rgb(.03,.38,.67),pale=rgb(.93,.96,.98),white=rgb(1,1,1),orange=rgb(.96,.43,.05),gray=rgb(.35,.42,.48);
 const chars=new Set(font.getCharacterSet()),clean=s=>Array.from(String(s??""),x=>chars.has(x.codePointAt(0))?x:"?").join("");
 const draw=(s,x,y,size=10,f=font,color=navy)=>page.drawText(clean(s),{x,y,size,font:f,color});
 page.drawRectangle({x:0,y:752,width:595,height:90,color:navy});
 draw("RODRINOXPRO | RECURSOS HUMANOS",30,804,18,bold,white);
 draw((tipo==="decimo_terceiro"?"13º SALÁRIO":tipo==="ferias"?"RECIBO DE FÉRIAS":tipo==="adiantamento"?"ADIANTAMENTO SALARIAL":tipo==="rescisao"?"RESCISÃO":"HOLERITE INDIVIDUAL"),30,780,12,bold,white);
 page.drawRectangle({x:30,y:712,width:535,height:25,color:blue});draw("IDENTIFICAÇÃO DO COLABORADOR",42,720,10,bold,white);
 draw("Colaborador",42,688,8,bold,gray);draw(nome,42,671,13,bold,navy);
 draw("Competência",390,688,8,bold,gray);draw(competencia.split("-").reverse().join("/"),390,671,13,bold,navy);
 page.drawRectangle({x:30,y:615,width:535,height:35,color:pale});draw("VALOR LÍQUIDO",42,628,10,bold,navy);
 draw((liquido/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"}),390,625,17,bold,blue);
 page.drawRectangle({x:30,y:565,width:535,height:25,color:blue});draw("DEMONSTRATIVO DO HOLERITE",42,573,10,bold,white);
 const lines=clean(textoOriginal).replace(/\s+/g," ").match(/.{1,92}(?:\s|$)/g)||[];
 let y=542;for(const line of lines.slice(0,25)){draw(line.trim(),42,y,8,font,gray);y-=14;}
 page.drawRectangle({x:30,y:105,width:535,height:88,borderColor:rgb(.72,.78,.83),borderWidth:1});
 draw("CIÊNCIA DO COLABORADOR",42,171,10,bold,navy);
 draw("Declaro que tive acesso ao demonstrativo desta competência.",42,148,9,font,gray);
 draw("Assinatura eletrônica: aguardando assinatura",42,124,9,bold,orange);
 draw("Documento disponibilizado pelo Portal Rodrinox Pro.",30,55,8,font,gray);
 draw("O documento original permanece arquivado no RH e vinculado ao lançamento financeiro.",30,40,8,font,gray);
 return Buffer.from(await pdf.save());
}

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
      const row=await db("INSERT INTO rp_rh_holerite_item(lote,pagina_inicio,pagina_fim,usuario_id,nome_extraido,liquido,status,pdf,pdf_portal) VALUES(?,?,?,?,?,?,?,?,?)",[saved.insertId,inicio,fim,pessoa?.id||null,nome.slice(0,200),liquido,status,pdf,pdfPortal]);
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
           await db("INSERT INTO rp_rh_holerite_item(lote,pagina_inicio,pagina_fim,usuario_id,nome_extraido,liquido,status,pdf,pdf_portal) VALUES(?,?,?,?,?,?,?,?,?)",[result.id,grupo.paginas[0]+1,grupo.paginas.at(-1)+1,pessoa?.id||null,nome.slice(0,200),liquido,status,pdf,pdfPortal]);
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
     await db("UPDATE rp_rh_holerite_item SET usuario_id=?,nome_extraido=?,liquido=?,status='pronto',pdf_portal=? WHERE id=? AND lote=?",[usuario.id,usuario.nome,liquido,pdfPortal,item.id,lote]);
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
  try{await ready();const [item]=await q("SELECT i.id,i.usuario_id,i.pdf_portal,i.pdf_assinado,l.competencia,u.nome FROM rp_rh_holerite_item i JOIN rp_rh_holerite_lote l ON l.id=i.lote JOIN usuarios u ON u.id=i.usuario_id WHERE i.id=? AND (i.usuario_id=? OR ?=1)",[Number(req.params.id),req.usuario.id,Number(req.acessoRh?.equipe||0)]);if(!item)return res.status(404).json({erro:"Holerite indisponível."});const pdf=item.pdf_assinado||item.pdf_portal;if(!pdf)return res.status(409).json({erro:"Via do holerite ainda não foi gerada."});res.attachment("holerite-rodrinox-"+item.competencia+"-"+safeName(item.nome)+".pdf").type("application/pdf").send(pdf);}catch(e){next(e);}
 });
 router.post("/holerites/:id/assinar",async(req,res,next)=>{
  try{
   await ready();const id=Number(req.params.id),aceito=req.body?.aceito===true||req.body?.aceito==="true",senha=String(req.body?.senha||"");
   if(!Number.isSafeInteger(id)||id<1||!aceito||!senha||senha.length>512)return res.status(422).json({erro:"Confirme a ciência e sua senha para assinar."});
   const [item]=await q("SELECT i.*,l.competencia,u.nome,u.email,u.senha_hash,u.senha_provisoria FROM rp_rh_holerite_item i JOIN rp_rh_holerite_lote l ON l.id=i.lote JOIN usuarios u ON u.id=i.usuario_id WHERE i.id=? AND i.usuario_id=? AND i.status='publicado' AND i.assinado_em IS NULL",[id,req.usuario.id]);
   if(!item)return res.status(409).json({erro:"Reabra o holerite antes de assinar."});
   const {default:bcrypt}=await import("bcryptjs");let valid=false;
   if(item.email){const {validarSenhaHostinger}=await import("./hostinger-auth.js");valid=await validarSenhaHostinger(item.email,senha);}else valid=!!item.senha_hash&&Buffer.byteLength(senha)<=72&&await bcrypt.compare(senha,item.senha_hash);
   if(!valid)return res.status(401).json({erro:"Senha incorreta."});
   const instante=new Date(),evidencia=createHash("sha256").update(JSON.stringify([item.id,item.usuario_id,item.competencia,item.liquido,instante.toISOString()])).digest("hex");
   const base=await PDFDocument.load(item.pdf_portal),page=base.getPages().at(-1),font=await base.embedFont(StandardFonts.Helvetica),bold=await base.embedFont(StandardFonts.HelveticaBold),navy=rgb(.04,.16,.27),green=rgb(.03,.48,.28);
   page.drawRectangle({x:30,y:105,width:535,height:88,color:rgb(.93,.97,.95),borderColor:green,borderWidth:1});
   page.drawText("CIÊNCIA DO COLABORADOR",{x:42,y:171,size:10,font:bold,color:navy});
   page.drawText("Assinado eletronicamente por "+item.nome,{x:42,y:148,size:9,font:bold,color:green});
   page.drawText("Data: "+instante.toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"})+" | Evidência: "+evidencia.slice(0,20),{x:42,y:128,size:8,font,color:navy});
   const assinado=Buffer.from(await base.save());
   await transaction(async db=>{const x=await db("UPDATE rp_rh_holerite_item SET pdf_assinado=?,assinado_em=?,evidencia=?,status='assinado' WHERE id=? AND usuario_id=? AND assinado_em IS NULL",[assinado,instante,evidencia,id,req.usuario.id]);if(!x.affectedRows)throw Object.assign(Error("Holerite já assinado."),{status:409});await auditar(req.usuario.id,"rh_holerite_assinado",String(id),req.ip,db);});
   res.json({ok:true,evidencia});
  }catch(e){next(e);}
 });

}

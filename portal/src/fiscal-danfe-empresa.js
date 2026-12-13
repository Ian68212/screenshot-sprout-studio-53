import { q, transaction, auditar } from "./db.js";
import { createHash } from "node:crypto";
import sharp from "sharp";

const url="/fiscal/central/informacoes-empresa";
const empty=()=>({nomeExibicao:"",telefone:"(11) 4863-1292",email:"contato@rodrinoxpro.com.br",site:"",rodape:"",logo:null});
let ready;
const ensure=()=>ready??=q("CREATE TABLE IF NOT EXISTS rp_fiscal_danfe_empresa (id TINYINT UNSIGNED PRIMARY KEY, dados TEXT NOT NULL, logo MEDIUMBLOB NULL, tipo_logo VARCHAR(12) NULL, versao INT UNSIGNED NOT NULL DEFAULT 1, atualizado_por BIGINT UNSIGNED NOT NULL, atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4").catch(e=>{ready=null;throw e;});
const clean=(v,n)=>typeof v==="string"&&v.length<=n&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v)?v.trim():null;
export function validarInformacoesEmpresa(body){
 if(!body||typeof body!=="object"||Array.isArray(body))return null;
 const fields=["nomeExibicao","telefone","email","site","rodape"];
 if(Object.keys(body).some(k=>!fields.includes(k)))return null;
 const x={};
 for(const [key,limit] of [["nomeExibicao",90],["telefone",65],["email",160],["site",160],["rodape",300]]){const v=clean(body[key]??"",limit);if(v===null)return null;x[key]=v;}
 if(x.email&&!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(x.email))return null;
 if(x.site&&!/^(?:https:\/\/)?[a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s]*)?$/i.test(x.site))return null;
 return x;
}
export async function processarLogoDanfe(raw){
 // O arquivo original pode chegar com até 5 MB. Apenas a versão reduzida é
 // armazenada, sem metadados EXIF, para manter o PDF e a prévia leves.
 const maxOriginal=5*1024*1024;
 if(typeof raw!=="string"||raw.length>Math.ceil(maxOriginal*4/3)+8||!/^[A-Za-z0-9+/]+={0,2}$/.test(raw))
  throw Error("Escolha uma imagem PNG, JPEG ou WebP de até 5 MB.");
 const image=Buffer.from(raw,"base64");
 if(image.length<100||image.length>maxOriginal)
  throw Error("A imagem deve ter no máximo 5 MB.");
 let meta;
 try{meta=await sharp(image,{limitInputPixels:24000000,failOn:"error"}).metadata();}
 catch{throw Error("A imagem não pôde ser lida. Utilize um PNG, JPEG ou WebP válido.");}
 if(!["png","jpeg","webp"].includes(meta.format)||!meta.width||!meta.height||meta.pages>1)
  throw Error("Use uma imagem PNG, JPEG ou WebP estática.");
 let data,mime;
 try{
  const pipeline=()=>sharp(image,{limitInputPixels:24000000,failOn:"error"}).rotate().resize({
   width:1400,height:900,fit:"inside",withoutEnlargement:true
  });
  if(meta.hasAlpha){
   data=await pipeline().png({compressionLevel:9,effort:8}).toBuffer();mime="image/png";
   // Preserva a transparência da logo; evita, porém, arquivos excessivamente
   // grandes ao gerar os documentos.
   if(data.length>3*1024*1024)data=await sharp(image,{limitInputPixels:24000000,failOn:"error"}).rotate().resize({width:900,height:600,fit:"inside",withoutEnlargement:true}).png({compressionLevel:9,effort:8}).toBuffer();
   if(data.length>3*1024*1024)throw Error("A imagem PNG é muito complexa para uso na DANFE. Utilize uma logo com fundo simples.");
  }else{
   data=await pipeline().jpeg({quality:85,mozjpeg:true}).toBuffer();mime="image/jpeg";
  }
 }catch(e){throw Error(e.message?.includes("complexa")?e.message:"Não foi possível otimizar a imagem para a DANFE.");}
 return {data,mime};
}

export async function lerInformacoesDanfe(includeImage=false){
 await ensure();const [row]=await q("SELECT dados,logo,tipo_logo,versao FROM rp_fiscal_danfe_empresa WHERE id=1");
 if(!row)return {...empty(),versao:0};
 const dados=JSON.parse(row.dados);
 return {...dados,logo:includeImage&&row.logo?{mime:row.tipo_logo,base64:Buffer.from(row.logo).toString("base64")}:null,
  temLogo:!!row.logo,versao:Number(row.versao)};
}
export function montarInformacoesDanfe(router,wrap){
 router.get(url,wrap(async(req,res)=>{res.set("Cache-Control","private, no-store");const profile=await lerInformacoesDanfe(true);res.json(profile);}));
 router.post(url,wrap(async(req,res)=>{
  if(req.usuario?.perfil!=="admin")return res.sendStatus(403);
  const dados=validarInformacoesEmpresa(req.body?.dados),version=req.body?.versao,logoAction=req.body?.logoAction??"manter";
  if(!dados||!Number.isSafeInteger(version)||version<0||!["manter","trocar","excluir"].includes(logoAction))return res.status(422).json({erro:"Confira os campos da empresa e a versão dos dados."});
  let logo;
  try {logo=logoAction==="trocar"?await processarLogoDanfe(req.body?.logoBase64):{data:null,mime:null};}
  catch(e){return res.status(422).json({erro:e.message});}
  await ensure();
  const saved=await transaction(async run=>{
   const [row]=await run("SELECT versao FROM rp_fiscal_danfe_empresa WHERE id=1 FOR UPDATE");
   const current=Number(row?.versao??0);if(current!==version)return false;
   if(row){
    if(logoAction==="manter")await run("UPDATE rp_fiscal_danfe_empresa SET dados=?,versao=versao+1,atualizado_por=? WHERE id=1",[JSON.stringify(dados),req.usuario.id]);
    else await run("UPDATE rp_fiscal_danfe_empresa SET dados=?,logo=?,tipo_logo=?,versao=versao+1,atualizado_por=? WHERE id=1",[JSON.stringify(dados),logo.data,logo.mime,req.usuario.id]);
   }else await run("INSERT INTO rp_fiscal_danfe_empresa(id,dados,logo,tipo_logo,versao,atualizado_por) VALUES(1,?,?,?,?,?)",[JSON.stringify(dados),logo.data,logo.mime,1,req.usuario.id]);
   await auditar(req.usuario.id,"danfe_informacoes_empresa",createHash("sha256").update(JSON.stringify(dados)).digest("hex").slice(0,16),req.ip,run);
   return true;
  });
  if(!saved)return res.status(409).json({erro:"Informações alteradas em outra janela. Reabra o painel."});
  res.set("Cache-Control","private, no-store");res.json(await lerInformacoesDanfe(true));
 }));
}

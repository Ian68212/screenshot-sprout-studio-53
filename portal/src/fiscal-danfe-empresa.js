import { q, transaction, auditar } from "./db.js";
import { createHash } from "node:crypto";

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
function decodeLogo(raw){
 if(raw==null)return {data:null,mime:null};
 if(typeof raw!=="string"||raw.length>600000||!/^[A-Za-z0-9+/]+={0,2}$/.test(raw))throw Error("Imagem inválida: use PNG ou JPEG com até 400 KB.");
 const image=Buffer.from(raw,"base64");if(image.length>400000||image.length<100)throw Error("Logo deve ter no máximo 400 KB.");
 const png=image.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
 const jpg=image[0]===255&&image[1]===216&&image[image.length-2]===255&&image[image.length-1]===217;
 if(!png&&!jpg)throw Error("Apenas arquivos PNG ou JPEG são aceitos.");
 return {data:image,mime:png?"image/png":"image/jpeg"};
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
  try {logo=logoAction==="trocar"?decodeLogo(req.body?.logoBase64):{data:null,mime:null};}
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

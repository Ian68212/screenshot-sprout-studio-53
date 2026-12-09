import {requireAction} from "./module-actions.js";
import { dadosAssinatura, modeloAssinatura, salvarAssinatura, camposAssinatura, visibilidadePadrao, salvarContatosOficiais } from "./assinatura-colaborador.js";
import { Router } from "express";
import crypto from "node:crypto";
import { setTimeout as esperar } from "node:timers/promises";
import { ImapFlow } from "imapflow";
import nodemailer from "nodemailer";
import MailComposer from "nodemailer/lib/mail-composer/index.js";
import { simpleParser } from "mailparser";
import multer from "multer";
import { q, auditar } from "./db.js";
import { COOKIE, exigir } from "./auth.js";

const router=Router();
const uploadEmail=multer({storage:multer.memoryStorage(),limits:{fileSize:10*1024*1024,files:5,fields:12}});
const emailRx=/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;
const IMAP_HOST=process.env.EMAIL_IMAP_HOST||"imap.hostinger.com";
const SMTP_HOST=process.env.EMAIL_SMTP_HOST||"smtp.hostinger.com";
const IMAP_PORT=Number(process.env.EMAIL_IMAP_PORT||993);
const SMTP_PORT=Number(process.env.EMAIL_SMTP_PORT||465);
const timeout=Number(process.env.EMAIL_AUTH_TIMEOUT_MS||15000);
let schemaReady;
const notificationCache=new Map();
const messageDetailCache=new Map();
const mailboxListCache=new Map();
const MAILBOX_LIST_TTL=30000;
const MESSAGE_CACHE_TTL=5*60*1000;
const signatureUpload=multer({storage:multer.memoryStorage(),limits:{fileSize:2*1024*1024,files:1}});
function key() {
  const raw = (process.env.EMAIL_CREDENTIALS_KEY || "").trim();
  if (/^[0-9a-f]{64}$/i.test(raw)) return Buffer.from(raw, "hex");
  if (/^[A-Za-z0-9+/]{43}=$/.test(raw)) return Buffer.from(raw, "base64");
  if (/^[A-Za-z0-9_-]{43}$/.test(raw)) return Buffer.from(raw, "base64url");
  throw Object.assign(new Error("EMAIL_CREDENTIALS_KEY ausente ou inválida."), { code: "EMAIL_CREDENTIALS_KEY_INVALID" });
}
function encrypt(value){const iv=crypto.randomBytes(12),c=crypto.createCipheriv("aes-256-gcm",key(),iv);const data=Buffer.concat([c.update(value,"utf8"),c.final()]);return {data:data.toString("base64"),iv:iv.toString("base64"),tag:c.getAuthTag().toString("base64")}}
function decrypt(row){const d=crypto.createDecipheriv("aes-256-gcm",key(),Buffer.from(row.cred_iv,"base64"));d.setAuthTag(Buffer.from(row.cred_tag,"base64"));return Buffer.concat([d.update(Buffer.from(row.cred_enc,"base64")),d.final()]).toString("utf8")}
async function schema(){if(!schemaReady)schemaReady=(async()=>{
 await q(`CREATE TABLE IF NOT EXISTS email_caixas (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,endereco VARCHAR(254) NOT NULL UNIQUE,nome VARCHAR(120) NOT NULL,tipo ENUM('individual','compartilhada') NOT NULL,usuario_dono_id BIGINT NULL,ativo TINYINT(1) NOT NULL DEFAULT 1,criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
 await q(`CREATE TABLE IF NOT EXISTS email_assinaturas (caixa_id BIGINT UNSIGNED PRIMARY KEY, imagem LONGBLOB NOT NULL, mime VARCHAR(32) NOT NULL, atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, FOREIGN KEY(caixa_id) REFERENCES email_caixas(id) ON DELETE CASCADE) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
 await q(`CREATE TABLE IF NOT EXISTS email_caixa_acessos (caixa_id BIGINT UNSIGNED NOT NULL,usuario_id BIGINT UNSIGNED NOT NULL,pode_ler TINYINT(1) NOT NULL DEFAULT 1,pode_enviar TINYINT(1) NOT NULL DEFAULT 0,pode_excluir TINYINT(1) NOT NULL DEFAULT 0,PRIMARY KEY(caixa_id,usuario_id),FOREIGN KEY(caixa_id) REFERENCES email_caixas(id) ON DELETE CASCADE) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
 const cols=await q("SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='email_caixas'");const names=new Set(cols.map(x=>x.COLUMN_NAME));
 for(const [name,definition] of [["cred_enc","TEXT NULL"],["cred_iv","VARCHAR(32) NULL"],["cred_tag","VARCHAR(32) NULL"]]){
   if(names.has(name))continue;
   try{await q(`ALTER TABLE email_caixas ADD COLUMN ${name} ${definition}`)}
   catch(error){if(error.code!=="ER_DUP_FIELDNAME")throw error}
 }
 })().catch(e=>{schemaReady=null;throw e});return schemaReady}

export async function prepararCredenciais() { key(); await schema(); }

export async function salvarSenhaDaCaixaDoLogin(usuario, senha, verificar = false) {
  if (!emailRx.test(usuario.email)) return;
  const { data, iv, tag } = encrypt(senha);
  await schema();
  await q(`INSERT INTO email_caixas (endereco, nome, tipo, usuario_dono_id, cred_enc, cred_iv, cred_tag)
    SELECT LOWER(TRIM(u.email)), CONCAT(LEFT(u.nome, 90), ' (Pessoal)'), 'individual', u.id, ?, ?, ?
    FROM usuarios u WHERE u.id=? AND u.ativo=1 AND LOWER(TRIM(u.email))=? AND u.auth_revision=?
    ON DUPLICATE KEY UPDATE
      cred_enc=IF(email_caixas.tipo='individual' AND email_caixas.usuario_dono_id=VALUES(usuario_dono_id) AND email_caixas.ativo=1, VALUES(cred_enc), email_caixas.cred_enc),
      cred_iv=IF(email_caixas.tipo='individual' AND email_caixas.usuario_dono_id=VALUES(usuario_dono_id) AND email_caixas.ativo=1, VALUES(cred_iv), email_caixas.cred_iv),
      cred_tag=IF(email_caixas.tipo='individual' AND email_caixas.usuario_dono_id=VALUES(usuario_dono_id) AND email_caixas.ativo=1, VALUES(cred_tag), email_caixas.cred_tag)`,
    [data, iv, tag, usuario.id, usuario.email, usuario.auth_revision]);
  if (verificar) {
    const [box] = await q("SELECT id FROM email_caixas WHERE usuario_dono_id=? AND endereco=? AND tipo='individual' AND ativo=1 AND cred_tag=?", [usuario.id, usuario.email, tag]);
    if (!box) throw new Error("Reconexão pendente");
    const idle = idleImap.get(String(box.id));
    if (idle) {
      idleImap.delete(String(box.id));
      clearTimeout(idle.timer);
      idle.client.close();
    }
  }
}

async function garantirCaixaIndividual(usuario) {
  const email = usuario.email?.trim().toLowerCase();
  if (!emailRx.test(email || "")) return;
  const [exists] = await q("SELECT id FROM email_caixas WHERE endereco=?", [email]);
  if (!exists) {
    await q("INSERT IGNORE INTO email_caixas (endereco,nome,tipo,usuario_dono_id) VALUES (?,?,'individual',?)",
      [email, usuario.nome.slice(0, 90) + " (Pessoal)", usuario.id]);
  }
}

function senhaIndividual(row) {
  if (!row.cred_enc) return null;
  try {
    return decrypt(row);
  } catch (error) {
    console.warn("[email] Falha ao recuperar a credencial da caixa", row.id, error.code || error.name);
    return null;
  }
}
async function caixaPermitida(req,id,send=false){await schema();const [c]=await q("SELECT * FROM email_caixas WHERE id=? AND ativo=1",[id]);if(!c)return null;let allowed=false,permissions={pode_ler:0,pode_enviar:0,pode_excluir:0};if(c.tipo==="individual"&&Number(c.usuario_dono_id)===Number(req.usuario.id)&&c.endereco.toLowerCase()===req.usuario.email?.trim().toLowerCase()){allowed=true;permissions={pode_ler:1,pode_enviar:1,pode_excluir:1}}else if(c.tipo==="compartilhada"&&req.usuario.perfil==="admin"){allowed=true;permissions={pode_ler:1,pode_enviar:1,pode_excluir:1}}else if(c.tipo==="compartilhada"){const [a]=await q("SELECT pode_ler,pode_enviar,pode_excluir FROM email_caixa_acessos WHERE caixa_id=? AND usuario_id=?",[id,req.usuario.id]);permissions=a||permissions;allowed=!!a&&(send?!!a.pode_enviar:!!a.pode_ler)}if(!allowed)return null;if(c.tipo==="individual")return {...c,...permissions,senha:senhaIndividual(c)};if(!c.cred_enc)return {...c,...permissions,senha:null};return {...c,...permissions,senha:decrypt(c)}}

function imap(c) {
  const client = new ImapFlow({ host: IMAP_HOST, port: IMAP_PORT, secure: true,
    auth: { user: c.endereco, pass: c.senha }, logger: false,
    socketTimeout: timeout, greetingTimeout: timeout, connectionTimeout: timeout });
  client.on("error", () => client.close());
  return client;
}

export async function abrirImapCompartilhado(endereco) {
  await schema();
  const [box] = await q("SELECT * FROM email_caixas WHERE ativo=1 AND endereco=? AND tipo='compartilhada'", [endereco]);
  const senha = process.env.CENTRAL_PEDIDOS_IMAP_PASSWORD || (box?.cred_enc ? decrypt(box) : null);
  if (!senha) throw Object.assign(new Error("Caixa compartilhada sem credencial configurada"), { code: "CAIXA_SEM_CREDENCIAL" });
  return imap({ endereco, senha });
}

const IMAP_ERROS_TEMPORARIOS = new Set([
  "NoConnection", "EConnectionClosed", "ETIMEOUT", "ETIMEDOUT", "ECONNRESET", "ECONNREFUSED",
  "EPIPE", "EAI_AGAIN", "ENETUNREACH", "EHOSTUNREACH", "GREETING_TIMEOUT", "CONNECT_TIMEOUT",
  "ClosedAfterConnectTLS", "ClosedAfterConnectText",
]);

async function tentarImap(c, operacao) {
  try {
    return await operacao();
  } catch (error) {
    if (!falhaTemporariaImap(error)) throw error;
    console.warn("[email] Reconectando ao IMAP", c.id, error.code);
    await esperar(200);
    return operacao();
  }
}

function falhaTemporariaImap(error) {
  return !error.authenticationFailed && IMAP_ERROS_TEMPORARIOS.has(error.code);
}

async function conectarImap(c) {
  const client = imap(c);
  try {
    await client.connect();
    return client;
  } catch (error) {
    client.close();
    throw error;
  }
}

const idleImap = new Map();

async function acquireImap(box) {
  const key = String(box.id);
  const credentials = crypto.createHash("sha256").update(JSON.stringify([box.endereco, box.senha])).digest("hex");
  const idle = idleImap.get(key);
  if (idle) {
    idleImap.delete(key);
    clearTimeout(idle.timer);
    if (idle.credentials === credentials && idle.client.usable) {
      return { client: idle.client, key, credentials };
    }
    idle.client.close();
  }
  return { client: await conectarImap(box), key, credentials };
}

function releaseImap(lease) {
  if (!lease) return;
  const { client, key } = lease;
  if (!client.usable || idleImap.has(key) || idleImap.size >= 24) {
    client.close();
    return;
  }
  const timer = setTimeout(() => {
    idleImap.delete(key);
    client.close();
  }, 30000);
  timer.unref();
  idleImap.set(key, { ...lease, timer });
}

async function lerImap(c, pasta, ler) {
  return tentarImap(c, async () => {
    const lease = await acquireImap(c);
    let lock;
    try {
      if (pasta) lock = await lease.client.getMailboxLock(pasta);
      return await ler(lease.client);
    } catch (error) {
      if (falhaTemporariaImap(error)) lease.client.close();
      throw error;
    } finally {
      if (lock) lock.release();
      releaseImap(lease);
    }
  });
}

function smtp(c){return nodemailer.createTransport({host:SMTP_HOST,port:SMTP_PORT,secure:SMTP_PORT===465,auth:{user:c.endereco,pass:c.senha},connectionTimeout:timeout,greetingTimeout:timeout,socketTimeout:timeout})}
router.use((req,res,next)=>{if(!["POST","PUT","PATCH","DELETE"].includes(req.method))return next();const origin=req.get("Origin"),expected=`${req.protocol}://${req.get("host")}`;if(!origin||origin!==expected)return res.status(403).json({erro:"Origem não autorizada."});next()});
const contatoInbox = "contato@rodrinoxpro.com.br";
let inboxCount;
export function contarEntradaContato() {
  const now = Date.now();
  const day = new Date(now).toLocaleDateString("sv-SE",{timeZone:"America/Sao_Paulo"});
  if (inboxCount?.day === day && inboxCount.until > now) return inboxCount.job;
  const start = Date.parse(day + "T00:00:00-03:00");
  const job = (async () => {
    const client = await abrirImapCompartilhado(contatoInbox);
    try {
      await client.connect();
      await client.mailboxOpen("INBOX",{readOnly:true});
      let total = 0;
      // IMAP SINCE e BEFORE usam datas sem horário. Refine pelo recebimento no fuso do painel.
      if (client.mailbox.exists === 0) return {total:0,caixas:1,escopo:"entrada_contato",dia:day};
      const candidates = await client.search({since:new Date(start-86400000),before:new Date(start+2*86400000)},{uid:true});
      const ranges=[];
      if(Array.isArray(candidates)){
        for(let index=0;index<candidates.length;index+=250) ranges.push(candidates.slice(index,index+250).join(","));
      } else {
        ranges.push("1:*");
      }
      for(const range of ranges){
        for await(const message of client.fetch(range,{internalDate:true},{uid:true})){
          const at=new Date(message.internalDate).getTime();
          if(at>=start && at<start+86400000) total++;
        }
      }
      return {total,caixas:1,escopo:"entrada_contato",dia:day};
    } finally { client.close(); }
  })();
  inboxCount={day,until:now+30000,job};
  job.catch(()=>{if(inboxCount?.job===job)inboxCount=null;});
  return job;
}
router.get("/monitoramento/entrada",exigir("painel"),async(req,res,next)=>{
 try{
 const {podeAcessarMenu}=await import("./menu-permissoes.js");
 if(!await podeAcessarMenu(req.usuario,"monitoramento"))return res.sendStatus(403);
 res.set("Cache-Control","no-store").json(await contarEntradaContato());
 }catch{res.status(502).json({erro:"Consulta de e-mail indisponível"});}
});
router.get("/minhas",exigir("painel"),async(req,res,next)=>{try{await schema();const id=Number(req.usuario.id),email=String(req.usuario.email||"").trim().toLowerCase(),adminFlag=req.usuario.perfil==="admin"?1:0;await garantirCaixaIndividual(req.usuario);const rows=await q(`SELECT c.id,c.endereco,c.nome,c.tipo,c.cred_enc,c.cred_iv,c.cred_tag,IF(c.tipo='individual' AND c.usuario_dono_id=?,1,a.pode_ler) pode_ler,IF(c.tipo='individual' AND c.usuario_dono_id=?,1,a.pode_enviar) pode_enviar,IF(c.tipo='individual' AND c.usuario_dono_id=?,1,a.pode_excluir) pode_excluir,(c.cred_enc IS NOT NULL) conectado FROM email_caixas c LEFT JOIN email_caixa_acessos a ON a.caixa_id=c.id AND a.usuario_id=? WHERE c.ativo=1 AND ((c.tipo='individual' AND c.usuario_dono_id=? AND c.endereco=?) OR (c.tipo='compartilhada' AND (a.pode_ler=1 OR ?=1))) ORDER BY c.tipo,c.nome`,[id,id,id,id,id,email,adminFlag]);res.set("Cache-Control","no-store").json({caixas:rows.map(({cred_enc,cred_iv,cred_tag,...c})=>c.tipo==="individual"?{...c,conectado:Boolean(senhaIndividual({...c,cred_enc,cred_iv,cred_tag}))}:{...c,pode_enviar:adminFlag||c.pode_enviar})})}catch(e){next(e)}});
router.get("/notificacoes",exigir("painel"),async(req,res,next)=>{try{const userId=Number(req.usuario.id),adminFlag=req.usuario.perfil==="admin"?1:0,now=Date.now(),cacheKey=req.cookies?.[COOKIE],cached=notificationCache.get(cacheKey);if(cached&&now-cached.at<60000)return res.set("Cache-Control","no-store").json(cached.data);await schema();await garantirCaixaIndividual(req.usuario);const rows=await q(`SELECT c.id,c.tipo,c.endereco,c.cred_enc,c.cred_iv,c.cred_tag FROM email_caixas c LEFT JOIN email_caixa_acessos a ON a.caixa_id=c.id AND a.usuario_id=? WHERE c.ativo=1 AND ((c.tipo='individual' AND c.usuario_dono_id=? AND c.endereco=?) OR (c.tipo='compartilhada' AND c.cred_enc IS NOT NULL AND (a.pode_ler=1 OR ?=1)))`,[userId,userId,req.usuario.email,adminFlag]);let total=0;const contas=[];for(const row of rows){let client,lock;try{const senha=row.tipo==="individual"?senhaIndividual(row):decrypt(row);if(!senha)continue;const c={...row,senha};client=imap(c);await client.connect();lock=await client.getMailboxLock("INBOX");const unseen=await client.search({seen:false},{uid:true});const count=Array.isArray(unseen)?unseen.length:0;total+=count;contas.push({endereco:row.endereco,naoLidas:count})}catch(error){contas.push({endereco:row.endereco,naoLidas:null,indisponivel:true})}finally{if(lock)lock.release();if(client)try{await client.logout()}catch{client.close()}}}const data={naoLidas:total,contas,verificadoEm:new Date().toISOString()};notificationCache.set(cacheKey,{at:now,data});if(notificationCache.size>120)notificationCache.delete(notificationCache.keys().next().value);res.set("Cache-Control","no-store").json(data)}catch(e){next(e)}});
router.post("/:id/conectar",exigir("painel"),async(req,res,next)=>{try{let c=await caixaPermitida(req,req.params.id);if(!c&&req.usuario.perfil==="admin"){await schema();const [box]=await q("SELECT * FROM email_caixas WHERE id=? AND ativo=1",[req.params.id]);if(box&&box.tipo==="compartilhada")c=box}if(!c)return res.status(404).json({erro:"Caixa não encontrada ou sem permissão."});if(c.tipo==="compartilhada"&&req.usuario.perfil!=="admin")return res.status(403).json({erro:"Somente administrador pode configurar uma caixa compartilhada."});const password=String(req.body?.senha||"");if(password.length<1||password.length>1024)return res.status(400).json({erro:"Informe a senha da caixa."});const test=imap({...c,senha:password});try{await test.connect();await test.logout();const mailTransport=nodemailer.createTransport({host:SMTP_HOST,port:SMTP_PORT,secure:SMTP_PORT===465,auth:{user:c.endereco,pass:password},connectionTimeout:timeout,greetingTimeout:timeout,socketTimeout:timeout});await mailTransport.verify();mailTransport.close()}catch(e){try{test.close()}catch{}return res.status(400).json({erro:"Não foi possível validar IMAP e SMTP para esta caixa. Confira os servidores, portas e a senha no hPanel."})}const enc=encrypt(password);await q("UPDATE email_caixas SET cred_enc=?,cred_iv=?,cred_tag=? WHERE id=?",[enc.data,enc.iv,enc.tag,c.id]);notificationCache.delete(req.cookies?.[COOKIE]);await auditar(req.usuario.id,"email_caixa_conectada",c.endereco,req.ip);res.json({ok:true,conectado:true})}catch(e){next(e)}});
router.get("/:id/pastas",exigir("painel"),async(req,res,next)=>{try{const c=await caixaPermitida(req,req.params.id);if(!c)return res.status(404).json({erro:"Caixa não encontrada ou sem permissão."});if(!c.senha)return res.status(409).json({erro:"Caixa ainda não conectada."});const boxes=await lerImap(c,null,imapClient=>imapClient.list());res.set("Cache-Control","no-store").json({pastas:boxes.map(b=>({path:b.path,name:b.name,specialUse:b.specialUse||null}))})}catch(e){next(e)}});
router.get("/:id/mensagens",exigir("painel"),async(req,res,next)=>{try{const c=await caixaPermitida(req,req.params.id);if(!c)return res.status(404).json({erro:"Caixa não encontrada ou sem permissão."});if(!c.senha)return res.status(409).json({erro:"Caixa ainda não conectada."});const folder=String(req.query.pasta||"INBOX").slice(0,200);const cacheKey=String(c.id)+":"+folder;const cached=mailboxListCache.get(cacheKey);if(req.query.refresh!=="1"&&cached&&Date.now()-cached.at<MAILBOX_LIST_TTL)return res.set("Cache-Control","private, no-store").json(cached.data);const data=await lerImap(c,folder,async client=>{const mb=client.mailbox;const messages=[];if(mb.exists){for await(const msg of client.fetch(`${Math.max(1,Number(mb.exists)-49)}:${mb.exists}`,{uid:true,envelope:true,flags:true,internalDate:true,size:true})){messages.push({uid:msg.uid,assunto:msg.envelope?.subject||"(Sem assunto)",de:msg.envelope?.from?.[0]?.name||msg.envelope?.from?.[0]?.address||"",email:msg.envelope?.from?.[0]?.address||"",para:msg.envelope?.to?.[0]?.address||"",data:msg.internalDate,naoLida:!msg.flags?.has("\\Seen"),favorita:msg.flags?.has("\\Flagged"),tamanho:msg.size})}}messages.sort((a,b)=>new Date(b.data)-new Date(a.data));return {mensagens:messages,pasta:folder,total:mb.exists||0}});mailboxListCache.set(cacheKey,{at:Date.now(),data});if(mailboxListCache.size>120)mailboxListCache.delete(mailboxListCache.keys().next().value);res.set("Cache-Control","private, no-store").json(data)}catch(e){next(e)}});
router.get("/:id/mensagens/:uid",exigir("painel"),async(req,res,next)=>{try{const c=await caixaPermitida(req,req.params.id);if(!c)return res.status(404).json({erro:"Caixa não encontrada ou sem permissão."});if(!c.senha)return res.status(409).json({erro:"Caixa ainda não conectada."});const folder=String(req.query.pasta||"INBOX").slice(0,200);const uid=Number(req.params.uid);if(!Number.isSafeInteger(uid)||uid<1)return res.status(400).json({erro:"Mensagem inválida."});const cacheKey=String(c.id)+":"+folder+":"+uid;const cached=messageDetailCache.get(cacheKey);if(cached&&Date.now()-cached.at<MESSAGE_CACHE_TTL)return res.set("Cache-Control","private, no-store").json({mensagem:cached.mensagem});const item=await lerImap(c,folder,client=>client.fetchOne(uid,{source:true,envelope:true,uid:true},{uid:true}));if(!item?.source)return res.status(404).json({erro:"Mensagem não encontrada."});const parsed=await simpleParser(item.source);const mensagem={uid:item.uid,assunto:parsed.subject||"",de:parsed.from?.text||"",para:parsed.to?.text||"",cc:parsed.cc?.text||"",data:parsed.date,texto:parsed.text||"",html:parsed.html||"",anexos:(parsed.attachments||[]).map((a,indice)=>({indice,nome:a.filename,tipo:a.contentType,tamanho:a.size,incorporado:Boolean(parsed.html&&a.related&&a.contentId)}))};messageDetailCache.set(cacheKey,{at:Date.now(),mensagem});if(messageDetailCache.size>150){const oldest=messageDetailCache.keys().next().value;messageDetailCache.delete(oldest)}res.set("Cache-Control","private, no-store").json({mensagem})}catch(e){next(e)}});
router.patch("/:id/mensagens/:uid/flags",requireAction("link.email","editar"),exigir("painel"),async(req,res,next)=>{let lease,lock;try{const c=await caixaPermitida(req,req.params.id);if(!c)return res.status(403).json({erro:"Sem permissão para acessar esta caixa."});if(!c.senha)return res.status(409).json({erro:"Caixa ainda não conectada."});const uid=Number(req.params.uid);if(!Number.isSafeInteger(uid)||uid<1)return res.status(400).json({erro:"Mensagem inválida."});const folder=String(req.body?.pasta||"INBOX").slice(0,200);lease=await tentarImap(c,()=>acquireImap(c));const {client}=lease;lock=await client.getMailboxLock(folder);if(typeof req.body?.lida==="boolean"){if(req.body.lida)await client.messageFlagsAdd(uid,["\\Seen"],{uid:true});else await client.messageFlagsRemove(uid,["\\Seen"],{uid:true})}if(typeof req.body?.favorita==="boolean"){if(req.body.favorita)await client.messageFlagsAdd(uid,["\\Flagged"],{uid:true});else await client.messageFlagsRemove(uid,["\\Flagged"],{uid:true})}mailboxListCache.delete(String(c.id)+":"+folder);notificationCache.delete(req.cookies?.[COOKIE]);res.set("Cache-Control","no-store").json({ok:true,lida:req.body?.lida})}catch(e){next(e)}finally{if(lock)lock.release();releaseImap(lease)}});
router.post("/:id/mensagens/:uid/mover",requireAction("link.email","editar"),exigir("painel"),async(req,res,next)=>{let client,lock;try{const c=await caixaPermitida(req,req.params.id);if(!c||!c.pode_excluir)return res.status(403).json({erro:"Sem permissão para mover mensagens desta caixa."});if(!c.senha)return res.status(409).json({erro:"Caixa ainda não conectada."});const uid=Number(req.params.uid);if(!Number.isSafeInteger(uid)||uid<1)return res.status(400).json({erro:"Mensagem inválida."});const origem=String(req.body?.pasta||"INBOX"),destino=String(req.body?.destino||"");if(!origem||!destino||origem.length>200||destino.length>200||origem===destino)return res.status(400).json({erro:"Selecione uma pasta de destino diferente."});client=await tentarImap(c,()=>conectarImap(c));const boxes=await client.list();if(!boxes.some(b=>b.path===origem)||!boxes.some(b=>b.path===destino))return res.status(400).json({erro:"Pasta de origem ou destino não encontrada."});lock=await client.getMailboxLock(origem);const item=await client.fetchOne(uid,{uid:true},{uid:true});if(!item)return res.status(404).json({erro:"Mensagem não encontrada na pasta de origem."});const moved=await client.messageMove(uid,destino,{uid:true});if(moved===false)return res.status(502).json({erro:"Servidor IMAP não confirmou a movimentação."});await auditar(req.usuario.id,"email_mensagem_movida",c.endereco+"; uid:"+uid+"; de:"+origem+"; para:"+destino,req.ip);res.json({ok:true})}catch(e){next(e)}finally{if(lock)lock.release();if(client)try{await client.logout()}catch{client.close()}}});
router.post("/:id/mensagens/:uid/excluir",requireAction("link.email","excluir"),exigir("painel"),async(req,res,next)=>{let client,lock;try{const c=await caixaPermitida(req,req.params.id);if(!c||!c.pode_excluir)return res.status(403).json({erro:"Você não tem permissão para excluir mensagens desta caixa."});if(!c.senha)return res.status(409).json({erro:"Caixa ainda não conectada."});const uid=Number(req.params.uid);if(!Number.isSafeInteger(uid)||uid<1)return res.status(400).json({erro:"Mensagem inválida."});const folder=String(req.body?.pasta||"INBOX").slice(0,200);client=await tentarImap(c,()=>conectarImap(c));lock=await client.getMailboxLock(folder);const boxes=await client.list();const trash=boxes.find(b=>b.specialUse==="\\Trash")||boxes.find(b=>/trash|lixeira/i.test(b.name));if(!trash)return res.status(409).json({erro:"A pasta Lixeira não foi identificada nesta caixa."});await client.messageMove(uid,trash.path,{uid:true});await auditar(req.usuario.id,"email_mensagem_excluida",c.endereco+"; uid:"+uid,req.ip);res.json({ok:true})}catch(e){next(e)}finally{if(lock)lock.release();if(client)try{await client.logout()}catch{client.close()}}});
router.get("/:id/mensagens/:uid/anexos/:index",exigir("painel"),async(req,res,next)=>{try{const c=await caixaPermitida(req,req.params.id);if(!c)return res.status(403).json({erro:"Sem permissão para acessar esta caixa."});if(!c.senha)return res.status(409).json({erro:"Caixa ainda não conectada."});const uid=Number(req.params.uid),index=Number(req.params.index);if(!Number.isSafeInteger(uid)||uid<1||!Number.isSafeInteger(index)||index<0)return res.status(400).json({erro:"Anexo inválido."});const folder=String(req.query.pasta||"INBOX").slice(0,200);const item=await lerImap(c,folder,imapClient=>imapClient.fetchOne(uid,{source:true},{uid:true}));if(!item?.source)return res.status(404).json({erro:"Mensagem não encontrada."});const parsed=await simpleParser(item.source),file=parsed.attachments?.[index];if(!file)return res.status(404).json({erro:"Anexo não encontrado."});res.set("Cache-Control","no-store");res.type(file.contentType||"application/octet-stream");res.attachment(String(file.filename||"anexo").replace(/[\\\\/\\r\\n]/g,"_"));res.send(file.content)}catch(e){next(e)}});

// Assinatura por caixa, persistida no MySQL; cada titular só altera sua própria caixa.
async function assinaturaDaCaixa(box, userId) {
  const dados = await dadosAssinatura(userId);
  const [imagem] = dados?.usaModelo ? [] : await q("SELECT imagem,mime FROM email_assinaturas WHERE caixa_id=?", [box.id]);
  if (imagem) return { imagem };
  if (!dados) return {};
  if (box.tipo === "compartilhada") dados.personalizados.email = box.endereco;
  return { modelo: modeloAssinatura(dados), gerenciada: dados.usaModelo };
}

router.put("/admin/assinatura-contatos",requireAction("admin.email","editar"), exigir("admin.usuarios"), async (req, res, next) => {
  try {
    const telefone = String(req.body?.telefone ?? "").trim();
    const whatsapp = String(req.body?.whatsapp ?? "").trim();
    const numeroValido = valor => /^[+\d(). -]{8,40}$/.test(valor) && valor.replace(/\D/g, "").length >= 8;
    if (!numeroValido(telefone) || !numeroValido(whatsapp)) {
      return res.status(400).json({ erro: "Informe telefone e WhatsApp válidos." });
    }
    await salvarContatosOficiais(telefone, whatsapp);
    await auditar(req.usuario.id, "email_assinatura_contatos_oficiais_atualizados", "Contatos oficiais", req.ip);
    res.json({ ok: true });
  } catch (error) { next(error); }
});

router.get("/admin/assinaturas/:id", exigir("admin.usuarios"), async (req, res, next) => {
  try {
    const dados = await dadosAssinatura(req.params.id);
    if (String(req.params.id) === "0" || !dados) return res.status(404).json({ erro: "Colaborador não encontrado." });
    await schema();
    const [imagem] = dados.usaModelo ? [] : await q(`SELECT a.imagem,a.mime FROM email_assinaturas a
      JOIN email_caixas c ON c.id=a.caixa_id WHERE c.usuario_dono_id=? AND c.endereco=? AND c.tipo='individual' AND c.ativo=1`,
      [req.params.id,dados.cadastro.email]);
    res.set("Cache-Control","no-store").json({
      ...dados, ...modeloAssinatura(dados),
      imagem: imagem ? "data:"+imagem.mime+";base64,"+imagem.imagem.toString("base64") : null,
    });
  } catch (error) { next(error); }
});

router.put("/admin/assinaturas/:id",requireAction("admin.email","editar"), exigir("admin.usuarios"), async (req, res, next) => {
  try {
    const dados = await dadosAssinatura(req.params.id);
    if (!dados) return res.status(404).json({ erro: "Colaborador não encontrado." });
    const campos = { visibilidade: { ...dados.visibilidade } };
    for (const campo of Object.keys(visibilidadePadrao)) {
      const marcado = req.body?.visibilidade?.[campo];
      if (typeof marcado === "boolean") campos.visibilidade[campo] = marcado;
    }
    for (const [campo, limite] of Object.entries(camposAssinatura)) {
      const valor = String(req.body?.[campo] ?? "").trim();
      if (valor.length > limite || (/^email/.test(campo) && valor && !emailRx.test(valor))) {
        return res.status(400).json({ erro: "Confira os dados da assinatura." });
      }
      if (valor) campos[campo] = valor;
    }
    await salvarAssinatura(req.params.id, campos);
    await auditar(req.usuario.id, "email_assinatura_colaborador_atualizada", req.params.id, req.ip);
    res.json({ ok: true });
  } catch (error) { next(error); }
});

router.get("/:id/assinatura", exigir("painel"), async (req, res, next) => {
  try {
    const box = await caixaPermitida(req, req.params.id) || await caixaPermitida(req, req.params.id, true);
    if (!box) return res.status(403).json({ erro: "Sem permissão." });
    const { imagem, modelo, gerenciada } = await assinaturaDaCaixa(box, req.usuario.id);
    res.set("Cache-Control","no-store").json({
      configurada: Boolean(imagem || modelo),
      imagemUrl: imagem ? "/colaborador/api/email-corporativo/"+box.id+"/assinatura/imagem" : null,
      html: modelo?.html,
      gerenciada: Boolean(gerenciada),
    });
  } catch (error) { next(error); }
});
router.get("/:id/assinatura/imagem",exigir("painel"),async(req,res,next)=>{try{const c=await caixaPermitida(req,req.params.id)||await caixaPermitida(req,req.params.id,true);if(!c)return res.status(403).end();const [a]=await q("SELECT imagem,mime FROM email_assinaturas WHERE caixa_id=?",[c.id]);if(!a)return res.status(404).end();res.set({"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'; sandbox"});res.type(a.mime);res.send(a.imagem)}catch(e){next(e)}});
router.post("/:id/assinatura",requireAction("link.email","editar"),exigir("painel"),signatureUpload.single("imagem"),async(req,res,next)=>{try{const c=await caixaPermitida(req,req.params.id,true);if(!c)return res.status(403).json({erro:"Sem permissão."});if((await dadosAssinatura(req.usuario.id))?.usaModelo)return res.status(409).json({erro:"Esta assinatura é gerenciada no cadastro de colaboradores."});const file=req.file;if(!file)return res.status(400).json({erro:"Selecione uma imagem PNG ou JPEG."});const b=file.buffer;const png=b.length>8&&b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));const jpg=b.length>3&&b[0]===255&&b[1]===216&&b[2]===255;const mime=png?"image/png":jpg?"image/jpeg":null;if(!mime)return res.status(400).json({erro:"Somente PNG ou JPEG válidos."});await q("INSERT INTO email_assinaturas(caixa_id,imagem,mime) VALUES(?,?,?) ON DUPLICATE KEY UPDATE imagem=VALUES(imagem),mime=VALUES(mime)",[c.id,b,mime]);await auditar(req.usuario.id,"email_assinatura_atualizada",c.endereco,req.ip);res.json({ok:true})}catch(e){next(e)}});
async function entregarMensagem(c,message,destinatarios) {
 const raw=await new MailComposer(message).compile().build();const transport=smtp(c);let sent;try{sent=await transport.sendMail({envelope:{from:c.endereco,to:destinatarios},raw})}finally{transport.close()}let savedToSent=false;let sentFolder=null;let saveClient;try{saveClient=await tentarImap(c,()=>conectarImap(c));const boxes=await saveClient.list();const sentBox=boxes.find(b=>b.specialUse==="\\Sent")||boxes.find(b=>/^(sent|sent items|enviados)$/i.test(b.name));if(sentBox){sentFolder=sentBox.path;await saveClient.append(sentFolder,raw,["\\Seen"],new Date());savedToSent=true;mailboxListCache.delete(String(c.id)+":"+sentFolder)}}catch(saveError){console.error("[email] Falha ao salvar cópia em Enviados",saveError.message)}finally{if(saveClient)try{await saveClient.logout()}catch{saveClient.close()}}return {sent,savedToSent,sentFolder};
}
export async function prepararEnvioCorporativo(req,id) {
 const caixa=await caixaPermitida(req,id,true);
 if(!caixa?.pode_enviar)throw Object.assign(Error("Sem permissão de envio por esta caixa."),{status:403,operacional:true});
 if(!caixa.senha)throw Object.assign(Error("Conecte esta caixa no E-mail Corporativo."),{status:409,operacional:true});
 return async message=>{
  const result=await entregarMensagem(caixa,{...message,from:caixa.endereco},[message.to]);
  if(!result.sent.accepted?.length)throw Error("Destinatário não aceito.");
  return result.sent.messageId;
 };
}
router.post("/:id/enviar",requireAction("link.email","criar"),exigir("painel"),uploadEmail.array("anexos",5),async(req,res,next)=>{try{const c=await caixaPermitida(req,req.params.id,true);if(!c)return res.status(403).json({erro:"Sem permissão para enviar por esta caixa."});if(!c.senha)return res.status(409).json({erro:"Caixa ainda não conectada."});const to=String(req.body?.para||"").trim(),subject=String(req.body?.assunto||"").slice(0,998),textBody=String(req.body?.texto||"").slice(0,100000),htmlBody=String(req.body?.html||"").slice(0,300000);const validList=v=>String(v||"").split(/[;,]/).map(x=>x.trim()).filter(Boolean).every(x=>emailRx.test(x));if(!validList(to)||!to||!validList(req.body?.cc)||!validList(req.body?.cco)||!subject&&!textBody&&!htmlBody)return res.status(400).json({erro:"Informe destinatários válidos e o conteúdo da mensagem."});const files=(req.files||[]).map(x=>({filename:x.originalname.replace(/[\\\\/\\r\\n]/g,"_"),content:x.buffer,contentType:x.mimetype}));const { imagem:signature, modelo }=await assinaturaDaCaixa(c,req.usuario.id);const signatureCid="rodrinox-signature@portal";const signatureTag='<div style="margin-top:18px"><img src="cid:'+signatureCid+'" alt="Assinatura corporativa" style="max-width:620px;width:auto;height:auto"></div>';const signatureHtml=signature?signatureTag:modelo?.html;
const effectiveHtml=signatureHtml?(htmlBody||'<div>'+textBody.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/\n/g,"<br>")+'</div>')+signatureHtml:htmlBody;
const effectiveText=signatureHtml?textBody+"\n\n"+(modelo?.texto||"[Assinatura corporativa]"):textBody;
if(signature)files.push({filename:"assinatura."+ (signature.mime==="image/png"?"png":"jpg"),content:signature.imagem,contentType:signature.mime,cid:signatureCid,contentDisposition:"inline"});const message={from:c.endereco,to,cc:req.body?.cc||undefined,bcc:req.body?.cco||undefined,subject,text:effectiveText,html:effectiveHtml||undefined,attachments:files};const {sent,savedToSent,sentFolder}=await entregarMensagem(c,message,[...to.split(/[;,]/),...String(req.body?.cc||"").split(/[;,]/),...String(req.body?.cco||"").split(/[;,]/)].map(x=>x.trim()).filter(Boolean));await auditar(req.usuario.id,"email_enviado",c.endereco+" -> "+to+"; anexos:"+files.length,req.ip);res.json({ok:true,messageId:sent.messageId,savedToSent,sentFolder})}catch(e){next(e)}});

// Administração original das caixas e concessões, mantida nesta versão integrada.
router.get("/admin/caixas",exigir("admin.usuarios"),async(_req,res,next)=>{try{await schema();res.set("Cache-Control","no-store").json({caixas:await q("SELECT id,endereco,nome,tipo,usuario_dono_id,ativo FROM email_caixas ORDER BY tipo,nome")})}catch(e){next(e)}});
router.post("/admin/caixas",requireAction("admin.email","criar"),exigir("admin.usuarios"),async(req,res,next)=>{try{const endereco=String(req.body?.endereco||"").trim().toLowerCase(),nome=String(req.body?.nome||"").trim(),tipo=req.body?.tipo,dono=Number(req.body?.usuario_dono_id);if(!emailRx.test(endereco)||endereco.length>254||!nome||nome.length>120||!["individual","compartilhada"].includes(tipo)||tipo==="individual"&&(!Number.isSafeInteger(dono)||dono<1))return res.status(400).json({erro:"Dados da caixa inválidos."});if(tipo==="individual"){const [u]=await q("SELECT id,email FROM usuarios WHERE id=? AND ativo=1",[dono]);if(!u||u.email.toLowerCase()!==endereco)return res.status(400).json({erro:"Caixa individual deve corresponder ao e-mail do colaborador."})}await schema();const result=await q("INSERT INTO email_caixas(endereco,nome,tipo,usuario_dono_id) VALUES(?,?,?,?)",[endereco,nome,tipo,tipo==="individual"?dono:null]);await auditar(req.usuario.id,"email_caixa_criada",endereco,req.ip);res.status(201).json({id:result.insertId})}catch(e){if(e.code==="ER_DUP_ENTRY")return res.status(409).json({erro:"Caixa já cadastrada."});next(e)}});
router.get("/admin/caixas/:id/acessos",exigir("admin.usuarios"),async(req,res,next)=>{try{await schema();res.set("Cache-Control","no-store").json({acessos:await q("SELECT usuario_id,pode_ler,pode_enviar,pode_excluir FROM email_caixa_acessos WHERE caixa_id=?",[req.params.id])})}catch(e){next(e)}});
router.put("/admin/caixas/:id/acessos/:usuarioId",requireAction("admin.email","editar"),exigir("admin.usuarios"),async(req,res,next)=>{try{const caixa=Number(req.params.id),usuario=Number(req.params.usuarioId);if(!Number.isSafeInteger(caixa)||caixa<1||!Number.isSafeInteger(usuario)||usuario<1)return res.status(400).json({erro:"Identificador inválido."});if(["pode_ler","pode_enviar","pode_excluir"].some(k=>typeof req.body?.[k]!=="boolean")||req.body.pode_excluir&&!req.body.pode_ler||req.body.pode_enviar&&!req.body.pode_ler)return res.status(400).json({erro:"Permissões inválidas."});await schema();const [box]=await q("SELECT id,tipo FROM email_caixas WHERE id=? AND ativo=1",[caixa]);const [u]=await q("SELECT id FROM usuarios WHERE id=? AND ativo=1",[usuario]);if(!box||!u)return res.status(404).json({erro:"Caixa ou usuário não encontrado."});if(box.tipo!=="compartilhada")return res.status(403).json({erro:"A caixa individual é exclusiva do titular."});await q(`INSERT INTO email_caixa_acessos(caixa_id,usuario_id,pode_ler,pode_enviar,pode_excluir) VALUES(?,?,?,?,?) ON DUPLICATE KEY UPDATE pode_ler=VALUES(pode_ler),pode_enviar=VALUES(pode_enviar),pode_excluir=VALUES(pode_excluir)`,[caixa,usuario,+req.body.pode_ler,+req.body.pode_enviar,+req.body.pode_excluir]);await auditar(req.usuario.id,"email_permissao_alterada",`caixa:${caixa};usuario:${usuario}`,req.ip);res.json({ok:true})}catch(e){next(e)}});
router.use((error, _req, res, next) => {
  if (!falhaTemporariaImap(error)) return next(error);
  res.set("Cache-Control", "no-store").status(503).json({ erro: "E-mail temporariamente indisponível. Tente novamente em instantes." });
});

export default router;

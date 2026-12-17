import path from "node:path";
import { q, transaction, auditar } from "./db.js";
import { MAINTENANCE_OWNER_EMAIL, isMaintenanceOwner } from "./maintenance-owner.js";
let schema, cached = null, at = 0, pending;
async function ensure() {
  if (!schema) schema = (async () => {
    await q("CREATE TABLE IF NOT EXISTS rp_portal_manutencao (id TINYINT PRIMARY KEY, ativo BOOLEAN NOT NULL DEFAULT 0, atualizado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, atualizado_por BIGINT NULL)");
    await q("INSERT IGNORE INTO rp_portal_manutencao (id,ativo) VALUES (1,0)");
  })().catch(err => { schema = null; throw err; });
  return schema;
}
async function state(fresh = false) {
  if (!fresh && cached && Date.now()-at < 2000) return cached;
  if (!fresh && pending) return pending;
  const read = (async () => {
    await ensure();
    const [row] = await q("SELECT ativo, atualizado_em FROM rp_portal_manutencao WHERE id=1");
    if (!row) throw Error("Configuração da manutenção ausente");
    cached = { ativo: !!row.ativo, atualizado_em: row.atualizado_em };
    at = Date.now();
    return cached;
  })();
  if (fresh) return read;
  pending = read;
  try { return await read; } finally { pending = null; }
}
export function maintenanceDecision({active, admin, route, method, emergencyLogin}) {
  const read = method === "GET" || method === "HEAD";
  if (!active || admin) return "allow";
  if (read && ["/health","/manutencao.html","/manutencao.css","/manutencao.js","/admin-acesso.html","/admin-acesso.js"].includes(route)) return "allow";
  if (method === "POST" && route === "/api/login" && emergencyLogin) return "allow";
  return "block";
}
export function installMaintenance(app, {publicDir,base,carregarUsuario,COOKIE}) {
  const variants = p => [base+p,p];
  const relative = req => req.path.startsWith(base+"/") ? req.path.slice(base.length) : req.path===base ? "/" : req.path;
  const noStore = res => res.set("Cache-Control","no-store, max-age=0");
  const auth = async (req,res) => {
    if (!req.cookies?.[COOKIE]) return false;
    await carregarUsuario(req,res,()=>{});
    return isMaintenanceOwner(req.usuario);
  };
  const wrap = fn => (req,res,next) => Promise.resolve(fn(req,res,next)).catch(next);
  const send = (res,file,status=200) => noStore(res).status(status).sendFile(path.resolve(publicDir,file));
  app.get(["/admin","/admin/","/adm","/adm/",base+"/admin",base+"/adm"], (_req,res) => noStore(res).redirect(302,base+"/admin-acesso.html"));
  app.get(variants("/api/manutencao/status"),wrap(async(req,res)=>{
    const info = await state();
    // Uma consulta em modo de espera mantém a sessão válida segundo a política
    // normal de inatividade, sem criar sessão nem revalidar um token revogado.
    let admin = false;
    if (info.ativo && req.cookies?.[COOKIE]) {
      try { admin = await auth(req,res); } catch { /* mantém o bloqueio quando a sessão não puder ser confirmada */ }
    }
    noStore(res).json({ativo:info.ativo,admin});
  }));
  // Endpoint para o proxy institucional: HTTP 403 ativa o bloqueio.
  // Não expõe o painel nem dados de usuário; deve ser chamado pelo proxy.
  app.get(variants("/api/manutencao/gateway"),wrap(async(req,res)=>{
    const info = await state();
    noStore(res).set("X-Portal-Maintenance",info.ativo?"1":"0").sendStatus(info.ativo ? 403 : 204);
  }));
  app.get(variants("/api/manutencao/admin"),wrap(async(req,res)=>{
    if (!await auth(req,res)) return noStore(res).status(403).json({erro:"Acesso exclusivo do administrador principal."});
    noStore(res).json(await state(true));
  }));
  app.post(variants("/api/manutencao/admin"),wrap(async(req,res)=>{
    if (req.get("X-Portal")!=="1" || !await auth(req,res)) return noStore(res).status(403).json({erro:"Acesso exclusivo do administrador principal."});
    if (typeof req.body?.ativo !== "boolean") return res.status(400).json({erro:"Informe o estado da manutenção."});
    await ensure();
    await transaction(async execute => {
      await execute("UPDATE rp_portal_manutencao SET ativo=?, atualizado_por=?, atualizado_em=CURRENT_TIMESTAMP WHERE id=1",[req.body.ativo?1:0,req.usuario.id]);
      await auditar(req.usuario.id,"modo_manutencao",req.body.ativo?"Ativado":"Desativado",req.ip,execute);
    });
    at=0;
    noStore(res).json(await state(true));
  }));
  if (publicDir) {
    app.get(variants("/manutencao-admin.html"),wrap(async(req,res)=>{
      if (!await auth(req,res)) return noStore(res).redirect(302,base+"/admin-acesso.html");
      send(res,"manutencao-admin.html");
    }));
    for (const file of ["manutencao.html","manutencao.css","manutencao.js","admin-acesso.html","admin-acesso.js"]) {
      app.get(variants("/"+file),(_req,res)=>send(res,file));
    }
  }
  app.use(wrap(async(req,res,next)=>{
    const route=relative(req).replace(/\/+$/,"")||"/";
    if (route==="/health") return next();
    let info;
    try { info=await state(); }
    catch(e) {
      // Não derruba o portal quando a instalação ainda não está pronta.
      // Se o último estado conhecido era ativo, mantém o bloqueio.
      info=cached||{ativo:false};
      console.warn("[manutencao] configuração indisponível",e.code||e.name);
    }
    if (!info.ativo) return next();
    let admin=false;
    try { admin=await auth(req,res); } catch { /* sessão não comprovada */ }
    const loginRequest = route === "/api/login" && req.method === "POST";
    const identifier = req.body?.identificador ?? req.body?.email;
    const ownerLogin = loginRequest && typeof identifier === "string" &&
      identifier.trim().toLowerCase() === MAINTENANCE_OWNER_EMAIL;
    if (ownerLogin) req.maintenanceOwnerOnly = true;
    if ((!loginRequest || ownerLogin) &&
      maintenanceDecision({active:true,admin,route,method:req.method,emergencyLogin:ownerLogin})==="allow") return next();
    noStore(res).set("Retry-After","15").set("X-Portal-Maintenance","1");
    if (route.startsWith("/api/") || !["GET","HEAD"].includes(req.method) || !req.accepts("html"))
      return res.status(503).json({codigo:"MANUTENCAO",erro:"Servidor em processo de atualização. Por favor, aguarde para novas implementações."});
    if (publicDir) return send(res,"manutencao.html",503);
    return res.status(503).type("text").send("Servidor em processo de atualização. Por favor, aguarde para novas implementações.");
  }));
}

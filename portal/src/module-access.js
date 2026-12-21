import { pedidoModuleKeys } from "./central-pedidos-config.js";
import { q } from "./db.js";

export const MODULE_LEVELS = Object.freeze(["none","colaborador","admin"]);
export const NEW_MENU_MODULES = ["e-commerce","central-demandas","central-vendas","assistencia-tecnica","ambiente-virtual","marketing","projetos-patentes","ordem-servico","monitoramento-os","gestao-arcos-dourados","cadastro-clientes","acessos-externos","emissao-notas","contas-pagar","contas-receber","contas-bancarias","estoque-local","gestao-compras","gestao-alimentacao","cadastro-fornecedores"];
export const CONTROLLED_MENU_MODULES = ["inicio","seguranca","propostas","rh","rh.gerenciar","link.email","ligacao-telefonica",...NEW_MENU_MODULES];
export const MODULE_KEYS = Object.freeze(["inicio",...NEW_MENU_MODULES,...pedidoModuleKeys,"alimentacao.receber","monitoramento","documentos","pcp","tarefas","gestao-empresarial","contratos","almoxarifado","qualidade","rh","rh.gerenciar","seguranca","comunicados","treinamentos","ferramentas","aplicativos","contatos","suporte","admin.visao","ligacao-telefonica","telefonia","admin.permissoes","admin.organograma","admin.pessoas","admin.candidaturas","admin.site","link.drive","admin.email","propostas","atendimento","chat-interno","link.email","link.cameras","link.bling","atendimento.fila"]);
let ready;
export function ensureModuleAccess(){
 if(!ready)ready=q(`CREATE TABLE IF NOT EXISTS usuario_acesso_modulo (
 usuario_id BIGINT NOT NULL, modulo VARCHAR(64) NOT NULL,
 nivel ENUM('none','colaborador','admin') NOT NULL,
 atualizado_por BIGINT NOT NULL,
 atualizado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 PRIMARY KEY(usuario_id,modulo)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`).catch(e=>{ready=null;throw e});
 return ready;
}
export function resolveModuleLevel(usuario, modulo, rules, fallback="none"){
 if(!usuario?.ativo||!MODULE_KEYS.includes(modulo))return "none";
 if(usuario.perfil==="admin")return "admin";
 if(modulo==="admin.permissoes")fallback="none";
 const level=rules.find(r=>r.modulo===modulo)?.nivel;
 return MODULE_LEVELS.includes(level)?level:MODULE_LEVELS.includes(fallback)?fallback:"none";
}
export async function moduleLevel(usuario,modulo,fallback="none"){
 if(!usuario?.ativo||!MODULE_KEYS.includes(modulo))return "none";
 if(usuario.perfil==="admin")return "admin";
 await ensureModuleAccess();
 const rows=await q("SELECT modulo,nivel FROM usuario_acesso_modulo WHERE usuario_id=? AND modulo=?",[usuario.id,modulo]);
 return resolveModuleLevel(usuario,modulo,rows,fallback);
}
export function requireModule(modulo,minimum="colaborador"){
 if(!MODULE_KEYS.includes(modulo)||!["colaborador","admin"].includes(minimum))throw Error("Invalid module authorization");
 return async(req,res,next)=>{
  try{
   const level=await moduleLevel(req.usuario,modulo);
   if(level==="admin"||(minimum==="colaborador"&&level==="colaborador"))return next();
   return res.status(req.usuario?403:401).json({erro:"Acesso ao módulo não autorizado"});
  }catch(e){next(e)}
 };
}

const optionalModules = [...NEW_MENU_MODULES,"alimentacao.receber"];
const editableModules = MODULE_KEYS.filter(key => key !== "admin.permissoes" && !key.startsWith("pedidos."));

export async function todosModulosBloqueados(usuario) {
  if (!usuario || usuario.perfil === "admin") return false;
  await ensureModuleAccess();
  const rows = await q("SELECT modulo FROM usuario_acesso_modulo WHERE usuario_id=? AND nivel='none'", [usuario.id]);
  const denied = new Set(rows.map(row => row.modulo));
  if (!editableModules.filter(key=>!optionalModules.includes(key)).every(key=>denied.has(key))) return false;
  const grants=await q("SELECT modulo FROM usuario_acesso_modulo WHERE usuario_id=? AND modulo IN ("+optionalModules.map(()=>"?").join(",")+") AND nivel IN ('colaborador','admin')",[usuario.id,...optionalModules]);
  return grants.length===0 && (await moduleLevel(usuario,"admin.permissoes"))==="none";
}

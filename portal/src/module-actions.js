import {q} from "./db.js";
import {ensureModuleAccess} from "./module-access.js";

export const gestorSstAnterior = u => u.perfil==="admin" || String(u.email).toLowerCase()==="eduardo.lazaretti@rodrinoxpro.com.br";
const all=["criar","editar","excluir"];
export const ACTION_CATALOG=Object.freeze({
  "cadastro-clientes":all,"ordem-servico":["receber","executar","orcamento","aprovar","publicar","configurar","configurarexecucao","excluir"],"emissao-notas":["emitir"],"contas-pagar":["criar","baixar"],"contas-receber":["criar","baixar"],"estoque-local":["movimentar"],"gestao-compras":["cotar","aprovar","emitir"],almoxarifado:["emprestar"],
  "admin.site":all,"gestao-empresarial":all,"chat-interno":all,atendimento:["criar","editar"],"link.email":all,
  "admin.email":["criar","editar"],rh:["criar"],"rh.gerenciar":["criar","editar","excluir"],
  "assistencia-tecnica":["criar","editar","excluir","laudos","garantia","orcamentos","integrar","configurar","exportar"], marketing:all, documentos:all, contratos:all, propostas:all, "projetos-patentes":all,
  seguranca:[...all,"fichas","entregas","excluirassinatura","configurardocumentos"], "central-pedidos":["criar","editar","excluir"], "link.drive":["criar","excluir"],
  "admin.pessoas":all, "admin.candidaturas":["editar","excluir"], monitoramento:["criar","editar"]
});

export function validActionKey(key){
  const match=/^acao\.(.+)\.([a-z]+)$/.exec(key);
  return !!match && ACTION_CATALOG[match[1]]?.includes(match[2])===true;
}

export async function moduleActions(user,key){
  const actions=ACTION_CATALOG[key];
  if(!actions)throw Error("Módulo sem catálogo de ações");
  if(!user?.ativo)return Object.fromEntries(actions.map(a=>[a,false]));
  if(user.perfil==="admin")return Object.fromEntries(actions.map(a=>[a,true]));
  await ensureModuleAccess();
  const keys=[key,...actions.map(a=>"acao."+key+"."+a)];
  const rows=await q("SELECT modulo,nivel FROM usuario_acesso_modulo WHERE usuario_id=? AND modulo IN ("+keys.map(()=>"?").join(",")+")",[user.id,...keys]);
  const levels=Object.fromEntries(rows.map(r=>[r.modulo,r.nivel]));
  return Object.fromEntries(actions.map(a=>{
    const override=levels["acao."+key+"."+a];
    if(key==="seguranca" && ["excluirassinatura","configurardocumentos"].includes(a)){
      return [a,levels[key]!=="none" && (override ? override!=="none" : levels[key]==="admin")];
    }
    if(key==="seguranca" && ["fichas","entregas"].includes(a)) {
      return [a,levels[key]!=="none" && (levels[key]==="admin" || (override ? override!=="none" : gestorSstAnterior(user)))];
    }
    return [a,levels[key]!=="none" && (levels[key]==="admin" || (override ? override!=="none" : !["assistencia-tecnica","marketing","rh.gerenciar","cadastro-clientes","ordem-servico","emissao-notas","contas-pagar","contas-receber","estoque-local","almoxarifado","gestao-compras"].includes(key)))];
  }));
}

export function requireAction(module,action){
  if(!ACTION_CATALOG[module]?.includes(action))throw Error("Ação não registrada");
  return async(req,res,next)=>{
    try{
      const grants=await moduleActions(req.usuario,module);
      if(!grants[action] && action==="excluir")res.set("X-Permissao-Negada","excluir");
      if(!grants[action])return res.status(req.usuario?403:401).json({erro:action==="excluir" ? "Você não tem permissão para excluir esse item." : "Ação não autorizada neste módulo."});
      next();
    }catch(error){next(error);}
  };
}


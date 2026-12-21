import {gestorSstAnterior,ACTION_CATALOG,validActionKey,moduleActions} from "./module-actions.js";
import {TASK_ACTIONS, inheritedTaskPolicy} from "./access-profiles.js";
import {pedidoActions} from "./central-pedidos-config.js";
import { CONTROLLED_MENU_MODULES, NEW_MENU_MODULES, MODULE_KEYS, MODULE_LEVELS, ensureModuleAccess, moduleLevel, requireModule, resolveModuleLevel } from "./module-access.js";
import { Router } from "express";
import { q, auditar, transaction } from "./db.js";
import { exigir } from "./auth.js";
import { BLING_PERMISSIONS, blingAccess } from "./bling-access.js";
import { setorRh } from "./rh-politicas.js";

// Controle de VISIBILIDADE da navegação. Autorizações de APIs permanecem independentes.
export const MENU_KEYS = Object.freeze(["e-commerce","central-demandas","central-vendas","inicio","assistencia-tecnica","ambiente-virtual","propostas","marketing","projetos-patentes","monitoramento","documentos","chat-interno","pcp","tarefas","gestao-empresarial","ordem-servico","monitoramento-os","gestao-arcos-dourados","cadastro-clientes","cadastro-fornecedores","acessos-externos","emissao-notas","contas-pagar","contas-receber","contas-bancarias","estoque-local","gestao-compras","gestao-alimentacao","atendimento","atendimento.fila","almoxarifado","qualidade","rh","seguranca","comunicados","treinamentos","ferramentas","aplicativos","contatos","suporte","link.email","ligacao-telefonica","link.drive","link.cameras","link.bling","admin.visao","admin.controle","admin.telefonia","admin.ordem","admin.permissoes","admin.organograma","admin.pessoas","admin.candidaturas","admin.site","admin.email","admin.drive"]);
// Category preferences are navigation visibility only; module authorizations remain independent.
export const MENU_CATEGORIES = Object.freeze([
  {
    "key": "categoria.cadastros",
    "label": "Cadastros",
    "modules": [
      "cadastro-clientes",
      "admin.pessoas",
      "contatos",
      "cadastro-fornecedores",
      "acessos-externos"
    ]
  },
  {
    "key": "categoria.pedidos-servicos",
    "label": "Pedidos e Serviços",
    "modules": [
      "central-demandas",
      "central-pedidos",
      "ordem-servico",
      "monitoramento-os",
      "gestao-arcos-dourados",
      "assistencia-tecnica",
      "contratos"
    ]
  },
  {
    "key": "categoria.producao-pcp",
    "label": "Produção e PCP",
    "modules": [
      "pcp"
    ]
  },
  {
    "key": "categoria.estoque-almoxarifado",
    "label": "Estoque e Almoxarifado",
    "modules": [
      "almoxarifado",
      "estoque-local",
      "gestao-compras"
    ]
  },
  {
    "key": "categoria.gestao-empresarial",
    "label": "Gestão Empresarial",
    "modules": [
      "gestao-empresarial",
      "monitoramento",
      "tarefas"
    ]
  },
  {
    "key": "categoria.financeiro",
    "label": "Financeiro",
    "modules": [
      "emissao-notas",
      "contas-pagar",
      "contas-receber",
      "contas-bancarias"
    ]
  },
  {
    "key": "categoria.rh",
    "label": "Recursos Humanos (RH)",
    "modules": [
      "rh",
      "rh.gerenciar",
      "admin.organograma",
      "admin.candidaturas",
      "gestao-alimentacao",
      "alimentacao.receber"
    ]
  },
  {
    "key": "categoria.sst",
    "label": "SST – Segurança do Trabalho",
    "modules": [
      "seguranca"
    ]
  },
  {
    "key": "categoria.qualidade",
    "label": "Qualidade",
    "modules": [
      "qualidade"
    ]
  },
  {
    "key": "categoria.projetos-patentes",
    "label": "Projetos e Patentes",
    "modules": [
      "projetos-patentes"
    ]
  },
  {
    "key": "categoria.comercial",
    "label": "Comercial",
    "modules": [
      "e-commerce",
      "central-vendas",
      "propostas",
      "marketing"
    ]
  },
  {
    "key": "categoria.documentos-arquivos",
    "label": "Documentos e Arquivos",
    "modules": [
      "documentos",
      "comunicados",
      "treinamentos",
      "link.drive"
    ]
  },
  {
    "key": "categoria.administrativo-sistema",
    "label": "Administrativo e Sistema",
    "modules": [
      "admin.visao",
      "admin.controle",
      "admin.telefonia",
      "telefonia",
      "admin.permissoes",
      "admin.ordem",
      "admin.site",
      "admin.email",
      "admin.drive",
      "ambiente-virtual",
      "ferramentas",
      "aplicativos",
      "suporte"
    ]
  }
]);
const CATEGORY_KEYS = new Set(MENU_CATEGORIES.map(c=>c.key));
export function categoryVisibility(user, levels) {
 return Object.fromEntries(MENU_CATEGORIES.map(c=>[c.key,user.perfil==="admin" || levels[c.key]!=="none"]));
}
const RH_MANAGER_KEY = "rh.gerenciar";
const CONFIG_KEYS = MENU_KEYS.flatMap(key => key === "rh" ? [key, RH_MANAGER_KEY] : [key]).concat(Object.keys(BLING_PERMISSIONS));
const comunicacao = {"e-commerce":"E-commerce","central-demandas":"Central de Demandas","central-vendas":"Central de Vendas","alimentacao.receber":"Receber pedidos de alimentação","cadastro-fornecedores":"Cadastro de Fornecedores","acessos-externos":"Acessos Externos","gestao-alimentacao":"Gestão de Alimentação","cadastro-clientes":"Cadastro de clientes","emissao-notas":"Emissão de Notas","contas-pagar":"Contas a Pagar","contas-receber":"Contas a Receber","contas-bancarias":"Gestão de Contas Bancárias","estoque-local":"Estoque","gestao-compras":"Gestão de Compras","ordem-servico":"Ordem de Serviço","monitoramento-os":"Monitoramento de OS","gestao-arcos-dourados":"Gestão Arcos Dourados","assistencia-tecnica":"Assistência Técnica","link.email":"Minha caixa de e-mails","ligacao-telefonica":"Ligação telefônica"};
const ROTULOS = { ...comunicacao, "admin.controle":"Controle", "admin.telefonia":"Telefonia UserVoz", "admin.ordem":"Organização do Menu", "admin.email":"Gerenciar Caixas de E-mail", "admin.drive":"Gestão de Arquivos", marketing: "Marketing", monitoramento: "Monitoramento · Central de operações", ...BLING_PERMISSIONS, rh: "Meu RH · Solicitações próprias", [RH_MANAGER_KEY]: "Painel do RH · Solicitações de todos os colaboradores" };
const DELEGATED = new Set(["admin.pessoas","admin.organograma","admin.candidaturas"]);
const ADMIN_KEYS = new Set(["admin.visao","admin.controle","admin.telefonia","admin.ordem","admin.permissoes","admin.organograma","admin.pessoas","admin.candidaturas","admin.site","admin.email","admin.drive"]);
const SCOPES = new Set(["perfil","setor","cargo","usuario"]);
const router = Router();
let schemaPromise;
function schema() {
  if (!schemaPromise) schemaPromise = q(`CREATE TABLE IF NOT EXISTS menu_permissoes (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    escopo VARCHAR(20) NOT NULL,
    alvo VARCHAR(64) NOT NULL,
    botao VARCHAR(64) NOT NULL,
    permitido TINYINT(1) NOT NULL,
    atualizado_por BIGINT NULL,
    atualizado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uk_menu_escopo_alvo_botao (escopo, alvo, botao)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`).catch(e => { schemaPromise = null; throw e; });
  return schemaPromise;
}
function target(u, scope) {
  if (scope === "perfil") return String(u.perfil);
  if (scope === "setor") return u.setor_id == null ? null : String(u.setor_id);
  if (scope === "cargo") return u.cargo_id == null ? null : String(u.cargo_id);
  return String(u.id);
}
export function resolve(u, rows, { vincularFila = true } = {}) {
  const visible = Object.fromEntries(MENU_KEYS.map(k => [k, (k === "monitoramento" || k === "atendimento" || k === "atendimento.fila") ? u.perfil === "admin" : (!ADMIN_KEYS.has(k) || u.perfil === "admin")]));
  for(const key of NEW_MENU_MODULES)visible[key]=u.perfil==="admin";
  visible[RH_MANAGER_KEY] = u.perfil === "admin" || setorRh(u.setor);
  // Mais específico prevalece: perfil < setor < cargo < usuário.
  for (const scope of ["perfil","setor","cargo","usuario"]) {
    const alvo = target(u, scope);
    if (alvo == null) continue;
    for (const row of rows) if (row.escopo === scope && String(row.alvo) === alvo && Object.hasOwn(visible,row.botao) && (!ADMIN_KEYS.has(row.botao) || u.perfil === "admin")) visible[row.botao] = Number(row.permitido) === 1;
  }
  // Administradores sempre conservam acesso ao menu e à central de controle.
  if (u.perfil === "admin") {
    visible["admin.permissoes"] = true;
    visible.atendimento = true;
    visible["atendimento.fila"] = true;
  }
  if (!u.email) visible["link.email"] = false;
  visible.seguranca = true; // SST disponível a todos os usuários autenticados.
  if (vincularFila) visible["atendimento.fila"] = visible.atendimento && visible["atendimento.fila"];
  return visible;
}
const central = "atendimento";
const assistencia = "assistencia-tecnica";
const fila = "atendimento.fila";
const chavesAtendimento = [central, fila, assistencia];

export function resolverAtendimentoDoPortal(usuario, regras, niveis, menu = resolve(usuario, regras, { vincularFila: false })) {
  const habilitado = (modulo, herdado) => resolveModuleLevel(usuario, modulo, niveis, herdado ? "colaborador" : "none") !== "none";
  const recebe = habilitado(central, menu.atendimento);
  const regraPropria = regras.some(regra => regra.botao === assistencia &&
    SCOPES.has(regra.escopo) && String(regra.alvo) === target(usuario, regra.escopo));
  const herdaAssistencia = regraPropria ? menu[assistencia] : recebe;
  return { atendimento: recebe, [fila]: recebe && habilitado(fila,menu[fila]), [assistencia]: habilitado(assistencia, herdaAssistencia), herdaAssistencia };
}

async function carregarAtendimentoDoPortal(usuario) {
  await Promise.all([schema(), ensureModuleAccess()]);
  const [regras, niveis] = await Promise.all([
    q("SELECT escopo,alvo,botao,permitido FROM menu_permissoes WHERE botao IN (?,?,?)", chavesAtendimento),
    q("SELECT modulo,nivel FROM usuario_acesso_modulo WHERE usuario_id=? AND modulo IN (?,?,?)", [usuario.id, ...chavesAtendimento])
  ]);
  return resolverAtendimentoDoPortal(usuario, regras, niveis);
}

export async function podeAcessarMenu(usuario, botao) {
  if(botao==="monitoramento-os")return (await podeAcessarMenu(usuario,"ordem-servico"))&&(await moduleLevel(usuario,botao,"colaborador"))!=="none";
  // O administrador geral não pode perder o acesso operacional à Oficina
  // por uma regra antiga ou por uma configuração de menu desatualizada.
  if (
    usuario?.perfil === "admin" &&
    ["ordem-servico", "gestao-arcos-dourados"].includes(botao)
  )
    return true;
  if (botao==="gestao-empresarial" || botao==="link.bling") return false;
  if (chavesAtendimento.includes(botao)) {
    if (!usuario?.ativo) return false;
    return (await carregarAtendimentoDoPortal(usuario))[botao];
  }
  await schema();
  const rules = await q("SELECT escopo,alvo,botao,permitido FROM menu_permissoes WHERE botao=?", [botao]);
  const legacy = resolve(usuario, rules)[botao] === true;
  if(CONTROLLED_MENU_MODULES.includes(botao))return (await moduleLevel(usuario,botao,legacy?"colaborador":"none"))!=="none";
  if(botao==="pcp")return (await moduleLevel(usuario,"pcp",legacy?"colaborador":"none"))!=="none";
  return legacy;
}
export async function resolverAcessoRh(usuario) {
  await schema();
  const rows = await q("SELECT escopo,alvo,botao,permitido FROM menu_permissoes WHERE botao IN ('rh','rh.gerenciar')");
  const access = resolve(usuario, rows);
  const [pessoal,equipe]=await Promise.all([
    moduleLevel(usuario,"rh",access.rh?"colaborador":"none"),
    moduleLevel(usuario,RH_MANAGER_KEY,access[RH_MANAGER_KEY]?"colaborador":"none")
  ]);
  return { pessoal:pessoal!=="none", equipe:equipe!=="none" };
}
export async function resolverAcessoBling(usuario) {
  await schema();
  const rules = await q("SELECT escopo,alvo,botao,permitido FROM menu_permissoes WHERE botao LIKE 'bling.%'");
  const result=blingAccess(usuario,rules);
  const grants=await moduleActions(usuario,"gestao-empresarial");
  for(const key of Object.keys(result.permissions)){
    const op=key.split(".").pop();
    if(["ver","exportar"].includes(op))continue;
    const action=op.startsWith("excluir")?"excluir":/^(criar|incluir)/.test(op)?"criar":"editar";
    result.permissions[key] &&= grants[action];
  }
  return result;
}
export async function podeAcessarEmail(usuario) {
  if (!usuario?.email) return false;
  return podeAcessarMenu(usuario,"link.email");
}
export async function podeAcessarAtendimento(usuario) {
  if (!usuario?.ativo) return false;
  return (await carregarAtendimentoDoPortal(usuario)).atendimento;
}
export async function atendentesDoPortal() {
  await Promise.all([schema(), ensureModuleAccess()]);
  const [usuarios, regras, niveis] = await Promise.all([
    q("SELECT u.id,u.nome,u.ativo,u.perfil,u.setor_id,u.cargo_id,u.foto_url,s.nome AS setor,c.nome AS cargo FROM usuarios u LEFT JOIN setores s ON s.id=u.setor_id LEFT JOIN cargos c ON c.id=u.cargo_id WHERE u.ativo=1 ORDER BY u.nome"),
    q("SELECT escopo,alvo,botao,permitido FROM menu_permissoes WHERE botao=?", [central]),
    q("SELECT usuario_id,modulo,nivel FROM usuario_acesso_modulo WHERE modulo=?", [central])
  ]);
  const porUsuario = new Map(niveis.map(nivel => [String(nivel.usuario_id), [nivel]]));
  return usuarios.filter(u => resolverAtendimentoDoPortal(u, regras, porUsuario.get(String(u.id)) || []).atendimento);
}
export async function exigirAtendimento(req,res,next) {
  try { if (!await podeAcessarAtendimento(req.usuario)) return res.status(403).json({erro:"Central de Atendimento não autorizada para este colaborador."}); next(); }
  catch(e) { next(e); }
}
router.get("/minhas", exigir("painel"), async (req,res,next) => {
  try { await schema(); const rows = await q("SELECT escopo,alvo,botao,permitido FROM menu_permissoes"); const botoes=resolve(req.usuario,rows);botoes["gestao-empresarial"]=false;botoes["link.bling"]=false;await ensureModuleAccess();
 const linhasNiveis = await q("SELECT modulo,nivel FROM usuario_acesso_modulo WHERE usuario_id=?",[req.usuario.id]);
 const niveis = Object.fromEntries(linhasNiveis.map(r=>[r.modulo,r.nivel]));
 // During rollout only explicit denials affect existing navigation.
 // Grants must wait for each module's server-side authorization integration.
 if(req.usuario.perfil!=="admin"){
  for(const [key,level] of Object.entries(niveis)){
   if(level==="none" && Object.hasOwn(botoes,key) && key!=="seguranca")botoes[key]=false;
  }
  for(const key of CONTROLLED_MENU_MODULES)if(Object.hasOwn(niveis,key))botoes[key]=niveis[key]!=="none";
 botoes["gestao-alimentacao"]=(await moduleLevel(req.usuario,"gestao-alimentacao"))==="admin";
 botoes["cadastro-fornecedores"]=(await moduleLevel(req.usuario,"cadastro-fornecedores"))==="admin";
  if(["admin","colaborador"].includes(niveis.pcp))botoes.pcp=true;
 }
 const acessoAtendimento = resolverAtendimentoDoPortal(req.usuario,rows,linhasNiveis);
 botoes.atendimento=acessoAtendimento.atendimento;
 botoes[assistencia]=acessoAtendimento[assistencia];
 botoes[fila]=acessoAtendimento[fila];
 if(!req.usuario.email)botoes["link.email"]=false;
 botoes["admin.permissoes"]=(await moduleLevel(req.usuario,"admin.permissoes"))!=="none";
 for(const key of DELEGATED) botoes[key]=(await moduleLevel(req.usuario,key))!=="none" && (req.usuario.perfil!=="admin" || botoes[key]);
 botoes.contratos=(await moduleLevel(req.usuario,"contratos"))!=="none";
 botoes["gestao-arcos-dourados"]=Boolean(botoes["gestao-arcos-dourados"] && await podeAcessarMenu(req.usuario,"ordem-servico"));
 botoes["monitoramento-os"]=await podeAcessarMenu(req.usuario,"monitoramento-os");
 res.set("Cache-Control","no-store").json({ inicio:botoes.inicio, botoes, categorias:categoryVisibility(req.usuario,niveis), niveis: req.usuario.perfil==="admin"?Object.fromEntries(MODULE_KEYS.map(k=>[k,"admin"])):niveis }); }
  catch(e) { next(e); }
});
router.get("/regras", exigir("admin.usuarios"), async (_req,res,next) => {
  try { await schema(); res.set("Cache-Control","no-store").json({ botoes:CONFIG_KEYS, rotulos:ROTULOS, regras:await q("SELECT escopo,alvo,botao,permitido FROM menu_permissoes ORDER BY escopo,alvo,botao") }); }
  catch(e) { next(e); }
});
router.put("/regras", exigir("admin.usuarios"), async (req,res,next) => {
  try {
    const { escopo, alvo, botoes } = req.body || {};
    if (!SCOPES.has(escopo) || typeof alvo !== "string" || !/^[a-zA-Z0-9_-]{1,64}$/.test(alvo) || !botoes || typeof botoes !== "object" || Array.isArray(botoes))
      return res.status(400).json({ erro:"Escopo, alvo ou regras inválidos." });
    if (escopo === "perfil" && !["admin","gestor","colaborador"].includes(alvo))
      return res.status(400).json({ erro:"Perfil inválido." });
    if (escopo !== "perfil" && (!/^\d+$/.test(alvo) || Number(alvo) < 1))
      return res.status(400).json({ erro:"Identificador inválido." });
    
    const keys = Object.keys(botoes);
    if (!keys.length || keys.some(k => !CONFIG_KEYS.includes(k) || k === "admin.permissoes" && botoes[k] === false || (botoes[k] !== true && botoes[k] !== false && botoes[k] !== null)))
      return res.status(400).json({ erro:"Envie somente botões válidos com true, false ou null (herdar)." });
    if (escopo === "usuario") {
      const [u] = await q("SELECT id,perfil FROM usuarios WHERE id=?", [Number(alvo)]);
      if (!u) return res.status(404).json({ erro:"Colaborador não encontrado." });
      
    }
    if (escopo === "setor" || escopo === "cargo") {
      const table = escopo === "setor" ? "setores" : "cargos";
      const [record] = await q(`SELECT id FROM ${table} WHERE id=?`, [Number(alvo)]);
      if (!record) return res.status(404).json({ erro:"Setor ou cargo não encontrado." });
    }
    // Atribuições administrativas nunca podem ser concedidas por regras de menu.
    if (keys.some(k => ADMIN_KEYS.has(k)) && escopo === "perfil" && alvo !== "admin") return res.status(403).json({ erro:"Itens administrativos são exclusivos do perfil admin." });
    if (keys.some(k => ADMIN_KEYS.has(k)) && escopo === "usuario") {
      const [alvoUsuario] = await q("SELECT perfil FROM usuarios WHERE id=?", [Number(alvo)]);
      if (alvoUsuario?.perfil !== "admin") return res.status(403).json({ erro:"Itens administrativos só podem ser configurados para administradores." });
    }
    if (keys.some(k => ADMIN_KEYS.has(k)) && (escopo === "setor" || escopo === "cargo")) return res.status(403).json({ erro:"Itens administrativos devem ser configurados por administrador." });
    await schema();
    for (const key of keys) {
      if (botoes[key] === null) await q("DELETE FROM menu_permissoes WHERE escopo=? AND alvo=? AND botao=?", [escopo,alvo,key]);
      else await q(`INSERT INTO menu_permissoes (escopo,alvo,botao,permitido,atualizado_por)
        VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE permitido=VALUES(permitido), atualizado_por=VALUES(atualizado_por)`,
        [escopo,alvo,key,botoes[key]?1:0,req.usuario.id]);
    }
    await auditar(req.usuario.id,"atualizou_permissoes_menu",`${escopo}:${alvo} - ${keys.join(",")}`,req.ip);
    res.json({ ok:true });
  } catch(e) { next(e); }
});
const consultarMatriz = requireModule("admin.permissoes");
router.get("/matriz/pessoas", exigir("painel"), consultarMatriz, async(req,res,next)=>{
 try {
  const people=await q("SELECT u.id,u.nome,u.perfil,u.foto_url,s.nome AS setor,c.nome AS cargo FROM usuarios u LEFT JOIN setores s ON s.id=u.setor_id LEFT JOIN cargos c ON c.id=u.cargo_id ORDER BY u.nome");
  res.set("Cache-Control","no-store").json(people);
 }catch(e){next(e)}
});
router.get("/niveis/:id", exigir("painel"), consultarMatriz, async(req,res,next)=>{
 try{
  const id=Number(req.params.id);
  if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({erro:"Colaborador inválido"});
  const [u]=await q("SELECT u.id,u.perfil,u.ativo,u.setor_id,u.cargo_id,u.email,s.nome AS setor FROM usuarios u LEFT JOIN setores s ON s.id=u.setor_id WHERE u.id=?",[id]);
  if(!u)return res.status(404).json({erro:"Colaborador não encontrado"});
  await ensureModuleAccess();
  const rows=await q("SELECT modulo,nivel FROM usuario_acesso_modulo WHERE usuario_id=?",[id]);
  await schema();
  const rules=await q("SELECT escopo,alvo,botao,permitido FROM menu_permissoes");
  const herdados=resolve(u,rules);
  herdados[assistencia]=resolverAtendimentoDoPortal(u,rules,rows,herdados).herdaAssistencia;
  herdados.inicio=true;
  herdados["gestao-empresarial"] &&= blingAccess(u,rules).resources.length>0;
  res.set("Cache-Control","no-store").json({gestorSstAnterior:gestorSstAnterior(u),actionCatalog:ACTION_CATALOG,taskActions:TASK_ACTIONS,taskDefaults:(await inheritedTaskPolicy(u)).grants,herdados,ativo:!!u.ativo,modulos:MODULE_KEYS,categorias:MENU_CATEGORIES,rotulos:{rh:"Meu RH",[RH_MANAGER_KEY]:"Painel do RH",...comunicacao,"ambiente-virtual":"Ambiente virtual","central-pedidos":"Central de Pedidos",...Object.fromEntries(Object.entries(pedidoActions).map(([key,label])=>["pedidos."+key,label]))},perfil:u.perfil,niveis:Object.fromEntries(rows.map(r=>[r.modulo,r.nivel])),somenteConsulta:req.usuario.perfil!=="admin" && (Number(req.usuario.id)===id || await moduleLevel(req.usuario,"admin.permissoes")!=="admin"),protegidos:req.usuario.perfil==="admin"?[]:["admin.permissoes"]});
 }catch(e){next(e)}
});
router.put("/niveis/:id", exigir("painel"), requireModule("admin.permissoes","admin"), async(req,res,next)=>{
 try{
  const id=Number(req.params.id), levels=req.body?.niveis;
  if(!Number.isSafeInteger(id)||id<1||!levels||typeof levels!=="object"||Array.isArray(levels))return res.status(400).json({erro:"Dados inválidos"});
  const entries=Object.entries(levels);
  if(req.usuario.perfil!=="admin" && (Number(req.usuario.id)===id || entries.some(([key])=>key==="admin.permissoes")))return res.status(403).json({erro:"Somente o administrador geral pode alterar esta autorização."});
  if(!entries.length||entries.some(([k,v])=>!(MODULE_KEYS.includes(k)||(CATEGORY_KEYS.has(k)&&["","none","colaborador"].includes(v))||(validActionKey(k)&&["","none","colaborador"].includes(v))||(k.startsWith("tarefa.")&&TASK_ACTIONS.includes(k.slice(7))&&["","none","colaborador"].includes(v)))||(v!==""&&!MODULE_LEVELS.includes(v))))return res.status(400).json({erro:"Nível ou módulo inválido"});
  const [u]=await q("SELECT id,perfil FROM usuarios WHERE id=?",[id]);
  if(!u)return res.status(404).json({erro:"Colaborador não encontrado"});
  if(u.perfil==="admin")return res.status(409).json({erro:"Administrador geral protegido"});
  await ensureModuleAccess();
  const expected=req.body.anteriores;
  if(expected!==undefined && (!expected || typeof expected!=="object" || entries.some(([key])=>!Object.hasOwn(expected,key))))
    return res.status(400).json({erro:"Versão anterior inválida."});
  const result=await transaction(async execute=>{
    const [target]=await execute("SELECT perfil FROM usuarios WHERE id=? FOR UPDATE",[id]);
    if(!target || target.perfil==="admin")return {status:409,erro:"Cadastro alterado ou protegido."};
    const current=Object.fromEntries((await execute("SELECT modulo,nivel FROM usuario_acesso_modulo WHERE usuario_id=? FOR UPDATE",[id])).map(row=>[row.modulo,row.nivel]));
    if(expected && entries.some(([key])=>(current[key]??"")!==expected[key]))
      return {status:409,erro:"Outro administrador alterou estas permissões. Reabra o colaborador para revisar."};
    for(const [key,value] of entries){
      const previous=current[key]??"";
      if(value===previous)continue;
      if(value){
        await execute("INSERT INTO usuario_acesso_modulo(usuario_id,modulo,nivel,atualizado_por) VALUES(?,?,?,?) ON DUPLICATE KEY UPDATE nivel=VALUES(nivel),atualizado_por=VALUES(atualizado_por)",[id,key,value,req.usuario.id]);
        current[key]=value;
      }else{
        await execute("DELETE FROM usuario_acesso_modulo WHERE usuario_id=? AND modulo=?",[id,key]);
        delete current[key];
      }
      await auditar(req.usuario.id,"atualizou_niveis_modulo",JSON.stringify({usuario_id:id,modulo:key,anterior:previous,novo:value}),req.ip,execute);
    }
    return {ok:true,niveis:current};
  });
  res.status(result.status||200).json(result);
 }catch(e){next(e)}
});

const fixedMenuPosition=k=>k==="inicio"||k==="agenda"||k.startsWith("shortcut.")||["admin.controle","admin.ordem"].includes(k);
export function validMenuAssignments(value){
 return value!==null && typeof value==="object" && !Array.isArray(value) && Object.keys(value).length<=100
  && Object.entries(value).every(([k,v])=>/^[a-z0-9.:-]{1,80}$/.test(k)&&!["constructor","prototype","__proto__"].includes(k)&&!fixedMenuPosition(k)&&CATEGORY_KEYS.has(v));
}
export function normalizeOrder(value){
 const config=Array.isArray(value)?{ordem:value}:value;
 const ativo=k=>k!=="gestao-empresarial" && k!=="link.bling";
 const ordem=(config.ordem||[]).filter(ativo);
 // Only legacy layouts pre-dating the workshop need the assistance shortcut.
 if(ordem.includes("central-pedidos") && !ordem.some(k=>["assistencia-tecnica","ordem-servico","cadastro-clientes"].includes(k))){
   ordem.splice(ordem.indexOf("central-pedidos")+1,0,"assistencia-tecnica");
 }
 return {ordem,ocultos:config.ocultos||[],nomes:config.nomes||{},categorias:validMenuAssignments(config.categorias)?config.categorias:{}};
}
let orderSchema;
function ensureOrder(){return orderSchema??=q("CREATE TABLE IF NOT EXISTS portal_menu_ordem (escopo VARCHAR(80) PRIMARY KEY, ordem TEXT NOT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4").catch(e=>{orderSchema=null;throw e});}
async function readOrder(scope){const [row]=await q("SELECT ordem FROM portal_menu_ordem WHERE escopo=?",[scope]);return row?JSON.parse(row.ordem):null;}
async function effectiveOrder(user){return await readOrder("user:"+user.id)||(user.perfil==="admin"?await readOrder("admin"):await readOrder("staff"))||await readOrder("all")||[];}
router.get("/ordem",exigir("painel"),async(req,res,next)=>{try{await ensureOrder();res.set("Cache-Control","no-store").json(normalizeOrder(await effectiveOrder(req.usuario)));}catch(e){next(e)}});
router.get("/ordem/usuarios",exigir("admin.usuarios"),async(req,res,next)=>{try{if(req.usuario.perfil!=="admin")return res.sendStatus(403);res.json(await q("SELECT id,nome FROM usuarios ORDER BY nome"));}catch(e){next(e)}});
router.get("/ordem/config/:scope",exigir("admin.usuarios"),async(req,res,next)=>{try{if(req.usuario.perfil!=="admin")return res.sendStatus(403);const scope=req.params.scope;if(!/^(all|admin|staff|user:[1-9][0-9]{0,18})$/.test(scope))return res.sendStatus(400);await ensureOrder();res.set("Cache-Control","no-store").json(normalizeOrder(await readOrder(scope)||await readOrder("all")||[]));}catch(e){next(e)}});
router.put("/ordem/config/:scope",exigir("admin.usuarios"),async(req,res,next)=>{try{if(req.usuario.perfil!=="admin")return res.sendStatus(403);const scope=req.params.scope,ordem=req.body?.ordem,ocultos=req.body?.ocultos||[],nomes=req.body?.nomes||{},categorias=req.body?.categorias??{};if(!validMenuAssignments(categorias))return res.status(400).json({erro:"Categoria de menu inválida."});if(typeof nomes!=="object"||Array.isArray(nomes)||Object.keys(nomes).length>100||Object.entries(nomes).some(([k,v])=>!/^[a-z0-9.:-]{1,80}$/.test(k)||["constructor","prototype"].includes(k)||typeof v!=="string"||!v.trim()||v.length>80||/[\x00-\x1f\x7f]/.test(v)))return res.sendStatus(400);if(!Array.isArray(ocultos)||ocultos.length>100||ocultos.some(k=>typeof k!=="string"||!/^[a-z0-9.:-]{1,80}$/.test(k)||k==="admin.ordem"))return res.sendStatus(400);if(!/^(all|admin|staff|user:[1-9][0-9]{0,18})$/.test(scope)||!(ordem===null||Array.isArray(ordem)&&ordem.length<=100&&new Set(ordem).size===ordem.length&&ordem.every(k=>typeof k==="string"&&/^[a-z0-9.:-]{1,80}$/.test(k))))return res.sendStatus(400);await ensureOrder();if(ordem===null)await q("DELETE FROM portal_menu_ordem WHERE escopo=?",[scope]);else await q("INSERT INTO portal_menu_ordem(escopo,ordem) VALUES(?,?) ON DUPLICATE KEY UPDATE ordem=VALUES(ordem)",[scope,JSON.stringify({ordem,ocultos,nomes,categorias})]);await auditar(req.usuario.id,"organizou_menu",scope,req.ip);res.json({ok:true});}catch(e){next(e)}});

export default router;

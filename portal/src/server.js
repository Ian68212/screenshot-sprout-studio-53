import { installMaintenance } from "./maintenance.js";
import { demands, sales, store, iniciarDemandas } from "./centrais.js";
import {requireAction} from "./module-actions.js";
import { todosModulosBloqueados, moduleLevel as delegatedLevel, requireModule as delegatedModule } from "./module-access.js";
import { alterarCorporativa } from "./senha-corporativa.js";
import { ErroCaixa } from "./hostinger-mail-api.js";
import centralPedidosRouter from "./central-pedidos.js";
import { colaboradoresAtivos } from "./colaboradores-diretorio.js";
import { iniciarPedidosWorker } from "./central-pedidos-import.js";
import admissaoPublicaRouter from "./admissao-publica.js";
import monitoramentoRouter from "./monitoramento.js";
import { ensureAuthSchema } from "./auth-schema.js";
import {pessoal as epiPessoal, gestao as epiGestao, estoque as epiEstoque} from "./epi/routes.js";
import sstRouter,{documentosPessoais} from "./seguranca-trabalho.js";
import rhRouter from "./rh.js";
import alimentacaoRouter from "./alimentacao.js";
import {iniciarPedidosAutomaticos} from "./alimentacao-automatico.js";
import fornecedoresRouter from "./fornecedores.js";
import alimentacaoFornecedorRouter from "./alimentacao-fornecedor.js";
import prontuariosRouter from "./prontuarios.js";
import { iniciarSincronizacao } from "./assistencia/digisac.js";
import { importarBasePrivada } from "./oficina/cadastro-inicial.js";
import {instalarCatalogo,catalogoAplicado} from "./industrial/catalogo-evaporador.js";
import industrial from "./industrial/router.js";
import corporativas from "./solicitacoes-corporativas.js";
import contasBancarias from "./contas-bancarias.js";
import {rotasOficina,rotasPublicas} from "./oficina/rotas.js";
import { criarAssistencia, clienteAssistencia } from "./assistencia-tecnica.js";
import contratosRouter from "./contratos.js";
import contratosAssinaturasRouter from "./contratos-assinaturas.js";
import marketingRouter from "./marketing.js";
import {tvAdmin,tvPublic} from "./tv-publicacoes.js";
import tvEntry from "./tv-entry.js";
import ecommerceRouter from "./ecommerce.js";
import empresaDocsRouter from "./documentos-empresa.js";
import projetosPatentesRouter from "./projetos-patentes.js";
import propostasComerciaisRouter,{propostaVisualizacaoPublica} from "./propostas-comerciais.js";
import {propostaPagamentoPublico} from "./proposta-financeiro.js";
import { tasksRouter } from "./tasks-official.js";
import { taskAttachmentsRouter } from "./task-attachments.js";
import { testeBaseLocal } from "./erp-local.js";
import historicoEmpresarial from "./erp-historico.js";
import { blingRouter } from "./bling-oauth.js";
import { googleDriveRouter } from "./google-drive-oauth.js";
import { uploadDriveFile, readDriveFile, deleteDriveFile } from "./drive-storage.js";
import chatInternoRouter from "./chat-interno.js";
import pushNotificacoesRouter from "./push-notificacoes.js";
import uservozRamaisRouter, { abrirMeuWebphone, assinarMeuRamal, consultarMeuRamal, receberEventoRamal, limitarAssinaturaSip } from "./uservoz-ramais.js";
import { SERVIDOR_SIP } from "./uservoz-sip.js";
import gestaoArquivosRouter from "./gestao-arquivos.js";
import { accessProfilesRouter } from "./access-profiles.js";
import atendimentoRodrinoxRouter, { atribuirAtendimento, classificarChamadosCorporativos, reservarAtendimentoCorporativo } from "./atendimento-rodrinox.js";
import { assinarMensagemDigiSac, autorDigiSac, identidadeDigiSac } from "./digisac-identidade.js";
import whatsappMetaRouter from "./whatsapp-meta.js";
import "dotenv/config";
import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import express from "express";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import rateLimit from "express-rate-limit";
import multer from "multer";
import { q, auditar, pool, transaction } from "./db.js";
import { cookieOptions } from "./session-persistence.js";
import { chaveDispositivo, criarDesafio, renovarDispositivo } from "./auth-dispositivo.js";
import { COOKIE, login, logout, criarSessaoDispositivo, carregarUsuario, exigir, gerarHash, alterarSenha, usernameValido, senhaValida, mensagemSenha } from "./auth.js";
import { PERFIS, podeVerFerramenta } from "./permissions.js";
import { siteRouter } from "./site-cms.js";
import { mediaRouter } from "./site-media.js";
import { publicSiteRouter } from "./public-site.js";
import menuPermissoesRouter, { podeAcessarMenu, atendentesDoPortal, exigirAtendimento, podeAcessarAtendimento, podeAcessarEmail, resolve as resolverMenu } from "./menu-permissoes.js";
import emailCorporativoRouter, { salvarSenhaDaCaixaDoLogin } from "./email-corporativo.js";
import { profilePhotoRouter, ensureProfilePhotoSchema } from "./profile-photo.js";

const BASE = process.env.BASE_PATH || "/colaborador";
const dir = path.dirname(fileURLToPath(import.meta.url));
const app = express();

// O Nitro pode empacotar este handler em .output/server, mudando import.meta.url.
// Localize a pasta pública tanto no checkout original quanto no diretório de execução.
function localizarPastaPublica() {
  const candidatos = [
    process.env.PORTAL_PUBLIC_DIR,
    path.resolve(process.cwd(), ".output", "server", "portal-public"),
    path.resolve(process.cwd(), "server", "portal-public"),
    path.resolve(process.cwd(), "portal-public"),
    path.resolve(dir, "portal-public"),
    path.resolve(dir, "..", "portal-public"),
    // Durante o build Nitro copia publicAssets para .output/public.
    path.resolve(process.cwd(), ".output", "public", "colaborador"),
    path.resolve(process.cwd(), "public", "colaborador"),
    path.resolve(process.cwd(), "nodejs", "public", "colaborador"),
    path.resolve(process.cwd(), ".output", "public"),
    path.resolve(process.cwd(), "portal", "public"),
    path.resolve(process.cwd(), "public"),
    path.resolve(dir, "..", "public"),
    path.resolve(dir, "..", "..", "portal", "public"),
    path.resolve(dir, "..", "..", "..", "portal", "public"),
  ].filter(Boolean);
  for (const pasta of candidatos) {
    if (
      fs.existsSync(path.join(pasta, "index.html")) &&
      fs.existsSync(path.join(pasta, "portal.css"))
    ) return pasta;
  }
  // Busca também subindo a árvore de diretórios, útil em instalações com raiz variável.
  for (const inicio of [process.cwd(), dir]) {
    let atual = path.resolve(inicio);
    for (let nivel = 0; nivel < 7; nivel++) {
      for (const relativa of [
        path.join(".output", "server", "portal-public"),
        path.join("server", "portal-public"),
        "portal-public",
        path.join(".output", "public", "colaborador"),
        path.join("public", "colaborador"),
        path.join("nodejs", "public", "colaborador"),
        path.join(".output", "public"),
        path.join("portal", "public"),
        "public",
      ]) {
        const pasta = path.join(atual, relativa);
        if (fs.existsSync(path.join(pasta, "index.html"))) return pasta;
      }
      const pai = path.dirname(atual);
      if (pai === atual) break;
      atual = pai;
    }
  }
  console.error("Portal: pasta pública não encontrada", { cwd: process.cwd(), moduleDir: dir, candidatos });
  return null;
}
const publicDir = localizarPastaPublica();
app.locals.portalPublicDir=publicDir;
const uploadDir = path.join(dir, "..", "private", "curriculos");
fs.mkdirSync(uploadDir, { recursive: true });
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const allowed = [".pdf", ".doc", ".docx"];
    if (!allowed.includes(ext)) return cb(new Error("Envie o currículo em PDF, DOC ou DOCX"));
    cb(null, true);
  },
});
app.set("trust proxy", 1);
const portalSecurity = helmet({ contentSecurityPolicy: { directives: { "script-src": ["'self'"] } } });
const assinaturasSecurity = helmet({contentSecurityPolicy:{directives:{"script-src":["'self'"],"frame-src":["'self'","blob:"]}}});
const telefoniaSecurity = helmet({ contentSecurityPolicy: { directives: {
  "script-src": ["'self'"],
  "connect-src": ["'self'", SERVIDOR_SIP],
  "frame-src": ["'self'", "blob:", "https://uservoz.com.br", "https://*.uservoz.com.br"],
  "img-src": ["'self'", "data:", "https:"],
} } });
const telefoniaPaths = new Set(["/oficial", "/homologacao", "/painel/oficial", "/painel/homologacao"].map(rota => BASE + rota));
const mailReaderSecurity = helmet({
  contentSecurityPolicy: {
    directives: {
      "script-src": ["'self'"],
      "img-src": ["'self'", "data:", "https:"],
    },
  },
});
const mailReaderPaths = new Set([
  BASE + "/homologacao/email-corporativo.html",
  BASE + "/oficial/email-corporativo.html",
]);
app.use((req, res, next) => {
  const rota = req.path.replace(/\/(?:index\.html)?$/, "");
  const security = [BASE+"/contratos-assinaturas.html","/contratos-assinaturas.html"].includes(req.path) ? assinaturasSecurity : mailReaderPaths.has(req.path) ? mailReaderSecurity :
    telefoniaPaths.has(rota) ? telefoniaSecurity : portalSecurity;
  security(req, res, next);
});
app.post([BASE + "/api/bling/eventos-estoque", BASE + "/api/bling/webhook"],
  (_req,res) => res.sendStatus(410));
// Rich invoice item drafts have a separate bounded payload; all other JSON APIs
// keep their existing limit. Authentication, origin and item validation still
// run in the protected fiscal router before any draft is persisted.
app.post(["/fiscal/central/preparacoes", "/fiscal/central/naturezas", "/fiscal/central/naturezas/aplicar"].flatMap(path => [BASE + "/api/erp-historico" + path, "/api/erp-historico" + path]), express.json({ limit: "2mb" }));
// Base64 de imagens de até 5 MB pode superar 6 MB no JSON; rota restrita ao cadastro de logo.
app.post([BASE + "/api/erp-historico/fiscal/central/informacoes-empresa", "/api/erp-historico/fiscal/central/informacoes-empresa"],express.json({limit:"8mb"}));
app.use(express.json({ limit: "100kb", verify(req,_res,buf){ if(req.originalUrl?.includes("/api/whatsapp-meta/webhook")) req.rawBody=Buffer.from(buf); } }));
app.use(cookieParser());
installMaintenance(app, { publicDir, base: BASE, carregarUsuario, COOKIE });


const r = express.Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
let ferramentaImagemSchema;
async function garantirColunaImagemFerramentas() {
  if (!ferramentaImagemSchema) {
    ferramentaImagemSchema = (async () => {
      const colunas = await q("SHOW COLUMNS FROM ferramentas LIKE 'imagem_url'");
      if (!Array.isArray(colunas)) throw new Error("O banco retornou um formato inesperado ao verificar imagem_url.");
      if (colunas.length === 0) {
        await q("ALTER TABLE ferramentas ADD COLUMN imagem_url VARCHAR(500) NULL AFTER url");
      }
    })().catch((error) => { ferramentaImagemSchema = null; throw error; });
  }
  await ferramentaImagemSchema;
}
// Publicação oficial dos dois painéis, reutilizando os mesmos componentes validados.
// URLs próprias; homologação continua intacta para testes futuros.
function exigirModuloMenu(key){
  return wrap(async(req,res,next)=>{
    if(!req.usuario || !await podeAcessarMenu(req.usuario,key))return res.status(req.usuario?403:401).set("Cache-Control","no-store").send("Acesso ao módulo não autorizado.");
    next();
  });
}
r.get("/ecommerce.html",wrap(carregarUsuario),exigir("painel"),delegatedModule("e-commerce"));
const paginasControladas={
 "ambiente-virtual":["/ambiente-virtual.html","/ambiente-virtual-windows.zip"],
 marketing:["/marketing.html","/marketing-tv.html"],
 "projetos-patentes":["/projetos-patentes.html"],
 propostas:["/propostas-comerciais.html"],
 "emissao-notas":["/emissao-notas.html"],
 "monitoramento-os":["/oficina/monitoramento-os.html"]
};
for(const [key,pages] of Object.entries(paginasControladas))r.get(pages,wrap(carregarUsuario),exigirModuloMenu(key));
// A revogação total inclui atalhos avulsos e páginas legadas fora da matriz.
r.get(["/oficial", "/painel/oficial", "/homologacao", "/painel/homologacao", /\.html$/i, "/ambiente-virtual-windows.zip"], wrap(async (req,res,next)=>{
  if (!req.cookies?.[COOKIE] || ["/sem-modulos.html","/index.html"].includes(req.path)) return next();
  await carregarUsuario(req,res,()=>{});
  if (await todosModulosBloqueados(req.usuario)) return res.set("Cache-Control","no-store").redirect(302, BASE+"/sem-modulos.html");
  next();
}));
r.use(["/oficial", "/painel/oficial"], wrap(async (req, res, next) => {
  await new Promise((resolve, reject) => carregarUsuario(req, res, err => err ? reject(err) : resolve()));
  res.setHeader("Cache-Control", "no-store");
  if (!req.usuario || req.usuario.senha_provisoria) return res.redirect(302, BASE + "/");
  if (req.path === "/email-corporativo.html" && !await podeAcessarEmail(req.usuario)) return res.sendStatus(403);
  if (req.baseUrl.endsWith("/painel/oficial") && req.usuario.perfil !== "admin" && await delegatedLevel(req.usuario,"admin.pessoas")==="none")
    return res.status(403).type("text/plain").send("Acesso restrito a administradores da Rodrinox Pro.");
  next();
}));
if (publicDir) {
  r.get("/tv-player.html",tvEntry);
  r.get(["/assistencia-tecnica","/assistencia/painel.html"],wrap(carregarUsuario),exigir("painel"),exigirModuloMenu("assistencia-tecnica"),(req,res)=>req.usuario.senha_provisoria?res.redirect(302,BASE+"/"):res.set("Cache-Control","no-store").sendFile(path.resolve(publicDir,"assistencia/painel.html")));
  r.get("/suporte",(_req,res)=>res.set("Cache-Control","no-store").sendFile(path.resolve(publicDir,"assistencia/cliente.html")));
  r.get("/historico-empresarial.html",wrap(carregarUsuario),(req,res)=>{
    if(!req.usuario || req.usuario.senha_provisoria) return res.redirect(302,BASE+"/");
    if(req.usuario.perfil!=="admin" || !req.usuario.ativo) return res.sendStatus(403);
    res.set("Cache-Control","no-store").sendFile(path.resolve(publicDir,"historico-empresarial.html"));
  });
  const employeeSource = path.join(publicDir, "homologacao");
  const adminSource = path.join(publicDir, "painel", "homologacao");
  r.use("/oficial", express.static(employeeSource, { index: false, fallthrough: true, setHeaders(res) { res.setHeader("Cache-Control", "no-store, max-age=0"); } }));
  r.get(["/oficial", "/oficial/"], (_req, res) => {
    const html = fs.readFileSync(path.join(employeeSource, "index.html"), "utf8")
      .replaceAll("AMBIENTE DE HOMOLOGAÇÃO", "PORTAL OFICIAL")
      .replaceAll("Homologação | Rodrinox Pro", "Portal Oficial | Rodrinox Pro")
      .replaceAll("/colaborador/painel.html", "/colaborador/oficial/");
    res.type("html").send(html);
  });
  r.use("/painel/oficial", express.static(adminSource, { index: false, fallthrough: true, setHeaders(res) { res.setHeader("Cache-Control", "no-store, max-age=0"); } }));
  r.get(["/painel/oficial", "/painel/oficial/"], (_req, res) => {
    const html = fs.readFileSync(path.join(adminSource, "index.html"), "utf8")
      .replaceAll("PAINEL ADMINISTRATIVO · HOMOLOGAÇÃO", "PAINEL ADMINISTRATIVO · OFICIAL")
      .replaceAll("AMBIENTE DE HOMOLOGAÇÃO", "AMBIENTE OFICIAL")
      .replaceAll("/colaborador/painel.html", "/colaborador/oficial/");
    res.type("html").send(html);
  });
}

// A homologação administrativa é restrita exclusivamente ao perfil admin.
// A checagem acontece ANTES do express.static para impedir acesso direto aos arquivos.
r.use("/painel/homologacao", wrap(async (req, res, next) => {
  await new Promise((resolve, reject) => carregarUsuario(req, res, (err) => err ? reject(err) : resolve()));
  res.setHeader("Cache-Control", "no-store");
  if (!req.usuario || req.usuario.senha_provisoria) return res.redirect(302, BASE + "/");
  if (req.usuario.perfil !== "admin" && await delegatedLevel(req.usuario,"admin.pessoas")==="none") return res.status(403).type("text/plain").send("Acesso restrito a administradores da Rodrinox Pro.");
  next();
}));

r.get("/homologacao/email-corporativo.html", wrap(async (req, res, next) => {
  await carregarUsuario(req, res, () => {});
  if (!req.usuario || req.usuario.senha_provisoria) return res.redirect(302, BASE + "/");
  if (!await podeAcessarEmail(req.usuario)) return res.sendStatus(403);
  next();
}));

// Arquivos públicos do portal não dependem do MySQL nem de sessão.
if (publicDir) {
  console.info("Portal: arquivos públicos servidos de", publicDir);
  const matrizDelegada = [wrap(carregarUsuario), exigir("painel"), delegatedModule("admin.permissoes")];
  r.get("/matriz-delegada.html", ...matrizDelegada, (_req,res)=>{
    const page=fs.readFileSync(path.join(publicDir,"painel/homologacao/matriz-permissoes.html"),"utf8")
      .replace(/src="\.\/matriz-permissoes\.js(?:\?[^"]*)?"/, 'src="/colaborador/matriz-delegada-ui.js?v=categorias-20261212"')
      .replace("</body>",'<script src="/colaborador/matriz-delegada-inicio.js"></script></body>');
    res.set("Cache-Control","no-store").type("html").send(page);
  });
  r.get("/matriz-delegada-ui.js", ...matrizDelegada, (_req,res)=>res.set("Cache-Control","no-store").sendFile(path.join(publicDir,"painel/homologacao/matriz-permissoes.js")));
  r.get("/telefonia-admin.html", wrap(carregarUsuario), (req, res, next) => {
    if (!req.usuario || req.usuario.senha_provisoria) return res.redirect(302, BASE + "/");
    next();
  }, exigir("admin.usuarios"), (_req, res) => {
    res.set("Cache-Control", "no-store").sendFile(path.join(publicDir, "telefonia-admin.html"));
  });
  r.use(express.static(publicDir, {
    index: "index.html",
    fallthrough: true,
    setHeaders(res, filePath) {
      if (/\.(?:html?|js|mjs|css)$/i.test(filePath)) {
        res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0");
        res.setHeader("Pragma", "no-cache");
        res.setHeader("Expires", "0");
      }
    }
  }));
} else {
  r.get("/", (_req, res) => res.status(500).type("text/plain").send("Portal: arquivos da interface não encontrados no servidor."));
}
r.use("/api/public/proposta-pagamento", propostaPagamentoPublico);
r.use("/api/public/proposta-comercial", propostaVisualizacaoPublica(publicDir));
r.post("/api/telefonia/evento", wrap(receberEventoRamal));
r.use(wrap(carregarUsuario));
r.use((req, res, next) => {
  const permitidas = ["/api/eu", "/api/login", "/api/logout", "/api/senha"];
  if (req.usuario?.senha_provisoria && req.path.startsWith("/api/") && !permitidas.includes(req.path))
    return res.status(403).json({ erro: "Troque a senha provisória para continuar." });
  next();
});

r.use("/api", wrap(async(req,res,next)=>{
  if (!req.usuario || req.method==="OPTIONS" || ["/login","/logout","/senha"].includes(req.path.toLowerCase().replace(/\/$/,""))) return next();
  const blocked = await todosModulosBloqueados(req.usuario);
  if (req.path.toLowerCase().replace(/\/$/,"")==="/eu") {
    req.semModulos=blocked;
    return next();
  }
  if (blocked) return res.status(403).set("Cache-Control","no-store").json({erro:"Nenhum módulo liberado.",codigo:"SEM_MODULOS"});
  next();
}));

// CORS restrito ao site institucional para receber candidaturas sem expor a API administrativa.
const siteOrigins = new Set(["https://rodrinoxpro.com.br", "https://www.rodrinoxpro.com.br"]);
r.use((req, res, next) => {
  const origin = req.get("Origin");
  if (origin && siteOrigins.has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Portal");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  }
  if (req.method === "OPTIONS") return res.sendStatus(origin && siteOrigins.has(origin) ? 204 : 403);
  next();
});

// API pública de leitura do CMS: sem sessão, somente conteúdo publicado.
r.use("/api/public/site", publicSiteRouter);

// Proteção CSRF: toda escrita exige cabeçalho próprio (não enviável por formulários de outros sites)
r.use((req, res, next) => {
  if (req.method !== "GET" && req.method !== "OPTIONS" && req.get("X-Portal") !== "1") {
    // Compatibilidade com clientes oficiais: alguns proxies removem cabeçalhos personalizados.
    // Permitir somente PUT JSON da API de tarefas vindo da MESMA origem HTTPS e com sessão validada pela rota.
    const origin = req.get("Origin");
    const host = req.get("Host");
    const sameOriginTasks = req.method === "PUT"
      && req.path === "/api/tasks-official/board"
      && !!host && origin === "https://" + host
      && req.is("application/json");
    // Upload multipart do atendimento: alguns proxies descartam X-Portal.
    // Exceção limitada à rota autenticada, POST multipart e origem HTTPS idêntica.
    const sameOriginAttachment = req.method === "POST"
      && req.path === "/api/atendimento/enviar-anexo"
      && !!host && origin === "https://" + host
      && req.is("multipart/form-data");
    const mesmoFormularioSst = req.method === "POST" && origin === "https://rodrinoxpro.com.br"
      && (/^\/api\/(?:meu-sst|sst\/minha-ficha)\/registros\/[1-9]\d{0,14}\/assinar$/.test(req.path)
        || /^\/api\/sst\/fichas-epi\/registros\/[1-9]\d{0,14}\/assinatura-presencial\/confirmar$/.test(req.path)
        || /^\/api\/(?:meu-sst\/documentos|sst\/meus-documentos)\/[1-9]\d{0,14}\/assinar$/.test(req.path)
        || req.path === "/api/sst/upload")
      && req.is("multipart/form-data");
    const sameOriginBling = req.path.startsWith("/api/bling/")
      && origin === "https://rodrinoxpro.com.br"
      && req.is("application/json");
    const sameOriginHistory = req.method === "POST" && origin === "https://rodrinoxpro.com.br" && (
      (req.path === "/api/erp-historico/fiscal/rapida" && req.is("application/json")) ||
      (/^\/api\/erp-historico\/(?:importar|ordens\/importar|fiscal\/rascunho|fiscal\/producao\/modelo|fiscal\/central\/(?:venda-teste\/(?:modelo|gerar)|eventos|nfse-avulsa|vendas\/[1-9]\d{0,15}\/preparar|naturezas(?:\/(?:aplicar|padroes|[1-9]\d{0,15}\/estado))?|consultas\/importar|certificado-digital\/excluir)|local\/conferir|local\/(?:registros|baixas)\/[a-z_]+)$/.test(req.path) && req.is("application/json")) ||
      (/^\/api\/erp-historico\/fiscal\/(?:testar\/(?:status|autorizar|nfse-(?:conexao|enviar|consultar))|producao\/(?:rascunhos|operar\/(?:status|autorizar|consultar))|central\/(?:eventos\/[1-9]\d{0,15}\/enviar|nfse-avulsa\/[1-9]\d{0,15}\/operar|certificado-digital))$/.test(req.path) && req.is("multipart/form-data")) ||
      (/^\/api\/bling\/ordens-servico\/[1-9]\d{0,17}\/anexos$/.test(req.path) && req.is("multipart/form-data"))
    );
    const mesmaOficina = req.method === "POST" && origin === "https://rodrinoxpro.com.br" && req.path.startsWith("/api/oficina/") && (req.is("application/json") || req.is("multipart/form-data"));
    // Cadastro bancário: exceção restrita aos POSTs JSON do portal oficial, com autorização na rota.
    const sameOriginBank = req.method === "POST" && origin === "https://rodrinoxpro.com.br"
      && /^\/api\/contas-bancarias\/(?:salvar|movimentar|conciliar|[1-9]\d{0,15}\/(?:ativa|excluir))$/.test(req.path)
      && req.is("application/json");
    // Acesso externo da rede: aceitar somente as duas escritas da origem oficial,
    // no formato esperado, caso o proxy remova X-Portal. O login e o token
    // continuam validados pelas rotas; anexos exigem também o Bearer.
    const mesmaRedeExterna = req.method === "POST" && origin === "https://rodrinoxpro.com.br" && (
      (req.path === "/api/acompanhamento-os/rede/login" && req.is("application/json")) ||
      (/^\/api\/acompanhamento-os\/rede\/remessas\/[1-9]\d{0,15}$/.test(req.path)
        && req.is("multipart/form-data")
        && /^Bearer (?:[1-9]\d{0,15}\.)?[a-f0-9]{64}$/.test(req.get("Authorization") || ""))
    );
    if (!mesmaRedeExterna && !mesmoFormularioSst && !mesmaOficina && !sameOriginTasks && !sameOriginAttachment && !sameOriginBling && !sameOriginHistory && !sameOriginBank) return res.status(403).json({ erro: "Requisição inválida", etapa: "csrf", codigo: 403 });
  }
  next();
});

// CMS administrativo e biblioteca privada de imagens (exigem sessão/permissão).
r.use("/api/admissao-publica", admissaoPublicaRouter);
r.use("/api/site", siteRouter);
r.use("/api/site/midias", mediaRouter);

const limiteLogin = rateLimit({ windowMs: 15 * 60000, limit: 20, standardHeaders: true, legacyHeaders: false });

function cookieSessao(res, sessao) {
  res.set("Cache-Control", "no-store");
  res.cookie(COOKIE, sessao.token, cookieOptions(sessao.maxAge));
}

const clienteDispositivo = req => /(?:^|\s)RodrinoxDevice\/1(?:\s|$)/.test(req.get("User-Agent") || "");
const limiteDispositivo = rateLimit({ windowMs: 60000, limit: 40, standardHeaders: true, legacyHeaders: false });

r.post("/api/sessao-app/desafio", limiteDispositivo, wrap(async (req, res) => {
  res.set("Cache-Control", "no-store");
  if (!clienteDispositivo(req)) return res.sendStatus(404);
  const desafio = await criarDesafio(req.body?.id);
  if (!desafio) return res.sendStatus(401);
  res.json({ desafio });
}));

r.post("/api/sessao-app/renovar", limiteDispositivo, wrap(async (req, res) => {
  res.set("Cache-Control", "no-store");
  if (!clienteDispositivo(req)) return res.sendStatus(404);
  const { id, desafio, assinatura } = req.body || {};
  const sessao = await renovarDispositivo(id, desafio, assinatura, criarSessaoDispositivo);
  if (!sessao) return res.sendStatus(401);
  cookieSessao(res, sessao);
  res.json({ ok: true });
}));

r.post("/api/login", limiteLogin, wrap(async (req, res) => {
  const { identificador = req.body?.email, senha } = req.body || {};
  if (typeof identificador !== "string" || !identificador.trim() || identificador.length > 190 ||
      typeof senha !== "string" || !senha || senha.length > 1024)
    return res.status(400).json({ erro: "Informe o e-mail corporativo ou nome de usuário e a senha." });
  const dispositivo = clienteDispositivo(req) ? chaveDispositivo(req.body?.chaveDispositivo) : null;
  const somenteAdmin = req.maintenanceOwnerOnly === true || req.body?.maintenanceAdmin === true;
  const sessao = await login(identificador, senha, req.ip, undefined, somenteAdmin ? null : dispositivo, somenteAdmin);
  if (sessao?.indisponivel) return res.status(503).json({ erro: "Serviço de autenticação temporariamente indisponível." });
  if (!sessao) return res.status(401).json({ erro: "Não foi possível entrar. Confira suas credenciais ou tente mais tarde." });
  if (sessao.usuario) {
    try {
      if (await podeAcessarEmail(sessao.usuario)) await salvarSenhaDaCaixaDoLogin(sessao.usuario, senha);
    } catch (error) {
      console.error("[email] Falha ao gravar a credencial do login corporativo", error.code || error.name);
    }
  }
  cookieSessao(res, sessao);
  res.json({ ok: true });
}));

r.post("/api/logout", wrap(async (req, res) => {
  await logout(req.cookies?.[COOKIE], clienteDispositivo(req));
  res.clearCookie(COOKIE, { path: BASE });
  res.json({ ok: true });
}));

r.post("/api/senha", limiteLogin, exigir("painel"), wrap(async (req, res) => {
  const body = req.body || {};
  if (Object.keys(body).some(k => !["atual","nova","confirmacao","chaveDispositivo"].includes(k)))
    return res.status(400).json({erro:"Solicitação inválida."});
  if ((req.usuario.email || "confirmacao" in body) && body.confirmacao !== body.nova)
    return res.status(400).json({erro:"A nova senha e a confirmação precisam ser iguais."});
  if (req.usuario.email) {
    if (!req.secure || typeof body.atual !== "string" || !body.atual || body.atual.length > 1024)
      return res.status(400).json({erro:"Solicitação inválida."});
    try {
      const resultado = await alterarCorporativa(req.usuario,req.cookies[COOKIE],body.atual,body.nova,req.ip);
      res.clearCookie(COOKIE,{path:BASE});
      return res.status(resultado.pendente ? 202 : 200).json(resultado);
    } catch(e) {
      if (e instanceof ErroCaixa) return res.status(e.status).json({erro:e.message});
      throw e;
    }
  }
  const { atual, nova } = req.body || {};
  if (typeof atual !== "string" || !atual || Buffer.byteLength(atual) > 72 || !senhaValida(nova))
    return res.status(400).json({ erro: mensagemSenha });
  const dispositivo = clienteDispositivo(req) ? chaveDispositivo(req.body?.chaveDispositivo) : null;
  const sessao = await alterarSenha(req.usuario, req.cookies[COOKIE], atual, nova, req.ip, dispositivo);
  if (!sessao) return res.status(400).json({ erro: "Confira a senha atual e escolha uma senha diferente." });
  cookieSessao(res, sessao);
  res.json({ ok: true });
}));

r.get("/api/eu", exigir("painel"), wrap(async (req, res) => { await ensureProfilePhotoSchema(); const [u]=await q("SELECT foto_url FROM usuarios WHERE id=?",[req.usuario.id]); res.set("Cache-Control","no-store").json({...req.usuario,semModulos:req.semModulos===true,foto_url:u?.foto_url||null}); }));

 // Ambiente Virtual: snapshots individuais com controle otimista de revisão.
 let ambienteCloudSchema;
 function garantirAmbienteCloud(){
   if(!ambienteCloudSchema) ambienteCloudSchema=q(`CREATE TABLE IF NOT EXISTS ambiente_cloud (
     usuario_id BIGINT UNSIGNED NOT NULL, revisao INT UNSIGNED NOT NULL,
     dados JSON NOT NULL, criado_em DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
     PRIMARY KEY(usuario_id,revisao)
   ) ENGINE=InnoDB`).catch(e=>{ambienteCloudSchema=null;throw e;});
   return ambienteCloudSchema;
 }
 const cloudGuard=[exigir("painel"),exigirModuloMenu("ambiente-virtual")];
 r.get("/api/ambiente-cloud", ...cloudGuard, wrap(async(req,res)=>{
   await garantirAmbienteCloud();
   const [row]=await q("SELECT revisao,dados FROM ambiente_cloud WHERE usuario_id=? ORDER BY revisao DESC LIMIT 1",[req.usuario.id]);
   res.set("Cache-Control","no-store").json(row?{revisao:row.revisao,dados:typeof row.dados==="string"?JSON.parse(row.dados):row.dados}:{revisao:0,dados:null});
 }));
 r.get("/api/ambiente-cloud/historico", ...cloudGuard, wrap(async(req,res)=>{
   await garantirAmbienteCloud();
   const rows=await q("SELECT revisao,criado_em FROM ambiente_cloud WHERE usuario_id=? ORDER BY revisao DESC LIMIT 30",[req.usuario.id]);
   res.set("Cache-Control","no-store").json(rows);
 }));
 r.get("/api/ambiente-cloud/historico/:rev", ...cloudGuard, wrap(async(req,res)=>{
   if(!/^[1-9][0-9]{0,9}$/.test(req.params.rev))return res.sendStatus(400);
   await garantirAmbienteCloud();
   const [row]=await q("SELECT revisao,dados FROM ambiente_cloud WHERE usuario_id=? AND revisao=?",[req.usuario.id,req.params.rev]);
   if(!row)return res.sendStatus(404);
   res.set("Cache-Control","no-store").json({revisao:row.revisao,dados:typeof row.dados==="string"?JSON.parse(row.dados):row.dados});
 }));
 r.put("/api/ambiente-cloud", ...cloudGuard, wrap(async(req,res)=>{
   const {revisao,dados}=req.body||{};
   if(!Number.isSafeInteger(revisao)||revisao<0||!dados||!Array.isArray(dados.perfis)||dados.perfis.length<1||dados.perfis.length>30)return res.sendStatus(400);
   const ids=new Set();
   const perfis=[];
   for(const p of dados.perfis){
     if(!p||!Number.isInteger(p.id)||p.id<1||p.id>30||ids.has(p.id)||typeof p.nome!=="string"||p.nome.length>80||typeof p.simbolo!=="string"||p.simbolo.length>24||!Number.isInteger(p.cor)||p.cor< -2147483648||p.cor>2147483647||!Array.isArray(p.urls)||p.urls.length>50)return res.sendStatus(400);
     ids.add(p.id);
     for(const url of p.urls){
       if(typeof url!=="string"||url.length>2048)return res.sendStatus(400);
       try{const u=new URL(url);if(!["https:","http:"].includes(u.protocol)||u.username||u.password)return res.sendStatus(400);}catch{return res.sendStatus(400);}
     }
     perfis.push({id:p.id,nome:p.nome,simbolo:p.simbolo,cor:p.cor,urls:p.urls});
   }
   await garantirAmbienteCloud();
   const result=await transaction(async execute=>{
     await execute("SELECT id FROM usuarios WHERE id=? FOR UPDATE",[req.usuario.id]);
     const [last]=await execute("SELECT revisao FROM ambiente_cloud WHERE usuario_id=? ORDER BY revisao DESC LIMIT 1",[req.usuario.id]);
     const current=last?.revisao||0;
     if(current!==revisao)return {conflito:true,revisao:current};
     const next=current+1;
     await execute("INSERT INTO ambiente_cloud(usuario_id,revisao,dados) VALUES(?,?,?)",[req.usuario.id,next,JSON.stringify({perfis})]);
     if(next>30)await execute("DELETE FROM ambiente_cloud WHERE usuario_id=? AND revisao<=?",[req.usuario.id,next-30]);
     return {revisao:next};
   });
   res.set("Cache-Control","no-store").status(result.conflito?409:200).json(result);
 }));

r.use("/api/perfil", profilePhotoRouter);
r.use("/api/chat-interno", chatInternoRouter);
r.use("/api/propostas-comerciais", exigirModuloMenu("propostas"), propostasComerciaisRouter);
r.use("/api/push", pushNotificacoesRouter);
r.use("/api/admin/telefonia/ramais", uservozRamaisRouter);
r.use("/api/telefonia", exigirModuloMenu("ligacao-telefonica"), (req, res, next) => {
  if (req.method === "GET" && ["/discador", "/meu-ramal"].includes(req.path) && req.query.consulta !== "chamada") {
    const rota = req.path;
    const android = /RodrinoxAndroid|Android/i.test(req.get("User-Agent") || "");
    res.once("finish", () => console.info("[telefonia] diagnostico", JSON.stringify({ rota, android, autenticado: Boolean(req.usuario), status: res.statusCode })));
  }
  next();
});
r.get("/api/telefonia/meu-ramal", exigir("painel"), wrap(consultarMeuRamal));
r.post("/api/telefonia/assinar", exigir("painel"), limitarAssinaturaSip, wrap(assinarMeuRamal));
r.get("/api/telefonia/discador", (req, res, next) => {
  if (req.get("Sec-Fetch-Dest") !== "document") return next();
  res.set("Cache-Control", "no-store");
  if (!req.usuario || req.usuario.senha_provisoria) return res.redirect(302, BASE + "/");
  next();
}, exigir("painel"), wrap(abrirMeuWebphone));
r.use("/api/gestao-arquivos", gestaoArquivosRouter);
r.use("/api/meu-sst/documentos", exigirModuloMenu("rh"), documentosPessoais);
r.use("/api/meu-sst", exigirModuloMenu("rh"), epiPessoal);
r.use("/api/sst/meus-documentos", exigirModuloMenu("seguranca"), documentosPessoais);
r.use("/api/sst/minha-ficha", exigirModuloMenu("seguranca"), epiPessoal);
r.use("/api/estoque-local/epis", exigirModuloMenu("estoque-local"), epiEstoque);
r.use("/api/sst/fichas-epi", exigirModuloMenu("seguranca"), epiGestao);
r.use("/api/sst", exigirModuloMenu("seguranca"), sstRouter);
r.use("/api/central-demandas", exigir("painel"), demands);
r.use("/api/ecommerce", exigir("painel"), delegatedModule("e-commerce"), ecommerceRouter);
r.use("/api/central-vendas", exigir("painel"), sales);
r.use("/api/public/loja", store);
r.use("/api/contas-bancarias", exigir("painel"), contasBancarias);
r.use("/api/solicitacoes-corporativas", exigir("painel"), corporativas);
r.use("/api/oficina/industrial", exigir("painel"), industrial);
r.use("/api/oficina", exigir("painel"), rotasOficina(publicDir));
r.use("/api/acompanhamento-os",rotasPublicas(publicDir));
r.use("/api/suporte-cliente", clienteAssistencia);
r.use("/api/assistencia-tecnica", exigir("painel"), exigirModuloMenu("assistencia-tecnica"), criarAssistencia({chamarDigiSac}));
r.use("/api/contratos", contratosRouter);
r.use("/api/contratos-assinaturas", contratosAssinaturasRouter);
r.use("/api/marketing-tv", tvAdmin);
r.use("/api/tv-publicacoes", tvPublic);
r.use("/api/marketing", marketingRouter);
r.use("/api/documentos-empresa", empresaDocsRouter);
r.use("/api/projetos-patentes", exigirModuloMenu("projetos-patentes"), projetosPatentesRouter);

// Exigir permissão real no servidor, inclusive em chamadas diretas à API.
r.use("/api/atendimento", exigir("painel"), exigirAtendimento, (req, res, next) => {
  req.identidadeDigiSac = identidadeDigiSac();
  if (!req.identidadeDigiSac.valida) {
    return res.status(503).json({ erro: "Identidade corporativa da Central de Atendimento inválida." });
  }
  next();
});

// Estado da integração de atendimento: nunca expõe token, URL interna ou credenciais.
// Disponível somente a usuários autenticados do portal.
async function podeVerFila(req) {
  return podeAcessarMenu(req.usuario,"atendimento.fila");
}
r.get("/api/atendimento/status", exigir("painel"), wrap(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json({
    configurada: Boolean(process.env.DIGISAC_API_TOKEN && process.env.DIGISAC_API_BASE_URL),
    ativa: Boolean(process.env.DIGISAC_API_TOKEN && process.env.DIGISAC_API_BASE_URL),
    modo: "oficial",
    podeVerFila: await podeVerFila(req),
    identidadeCorporativa: req.identidadeDigiSac.corporativa,
    usuario: { id: req.usuario.id, perfil: req.usuario.perfil }
  });
}));

// Download de mídia já vinculada à mensagem: evita consultar /files/:id (404).
// A URL assinada vem do histórico DigiSac, nunca de um host arbitrário.
r.get("/api/atendimento/midia", exigir("painel"), wrap(async(req,res)=>{
 res.setHeader("Cache-Control","private, no-store");
 if(!req.usuario?.ativo)return res.sendStatus(403);
 let url;
 try{url=new URL(String(req.query.url||""));}catch{return res.sendStatus(400);}
 if(url.protocol!=="https:"||url.username||url.password||
    !url.hostname.endsWith(".objectstorage.sa-vinhedo-1.oraclecloud.com")||
    !url.pathname.startsWith("/digisac-storage-"))return res.sendStatus(400);
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),18000);
 try{
  const upstream=await fetch(url,{signal:controller.signal,redirect:"error"});
  if(!upstream.ok)return res.status(upstream.status===404?404:502).json({erro:"Mídia DigiSac indisponível.",codigo:upstream.status});
  const mime=String(upstream.headers.get("content-type")||"").split(";")[0].trim().toLowerCase();
  if(!/^(image\/(jpeg|png|webp|gif)|application\/pdf|text\/plain|application\/octet-stream)$/.test(mime))return res.sendStatus(415);
  const size=Number(upstream.headers.get("content-length")||0);
  if(size>16*1024*1024)return res.sendStatus(413);
  const bytes=Buffer.from(await upstream.arrayBuffer());
  if(bytes.length>16*1024*1024)return res.sendStatus(413);
  res.setHeader("Content-Type",mime);
  res.setHeader("X-Content-Type-Options","nosniff");
  res.setHeader("Content-Disposition","inline");
  return res.send(bytes);
 }catch(err){console.warn("[digisac-midia] falha",err?.name||"erro");return res.status(502).json({erro:"Não foi possível recuperar a mídia."});}
 finally{clearTimeout(timer);}
}));

// Mídia DigiSac: proxy autenticado evita links assinados expirados no navegador.
r.get("/api/atendimento/arquivo/:id", exigir("painel"), wrap(async(req,res)=>{
 res.setHeader("Cache-Control","private, no-store");
 if(!req.usuario?.ativo)return res.sendStatus(403);
 const id=String(req.params.id||"");
 if(!/^[a-f0-9-]{36}$/i.test(id))return res.sendStatus(400);
 const base=(process.env.DIGISAC_API_BASE_URL||"").replace(/\/+$/,""),token=process.env.DIGISAC_API_TOKEN;
 if(!base||!token)return res.sendStatus(503);
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),18000);
 try{
  const metaUrl=new URL(base+"/files/"+id);
  if(metaUrl.protocol!=="https:"||metaUrl.hostname!=="rodrinoxpro.digisac.app"||!metaUrl.pathname.startsWith("/api/v1/"))return res.sendStatus(503);
  const metaResponse=await fetch(metaUrl,{headers:{Authorization:"Bearer "+token,Accept:"application/json"},signal:controller.signal,redirect:"error"});
  if(!metaResponse.ok){console.warn("[digisac-arquivo] metadata",metaResponse.status,id);return res.status(502).json({erro:"Falha ao consultar os metadados do arquivo na DigiSac.",etapa:"metadados",codigo:metaResponse.status});}
  const metadata=await metaResponse.json();
  const file=metadata?.data||metadata;
  const raw=file?.url||file?.downloadUrl||file?.publicUrl||file?.fileUrl||file?.uri||file?.data?.url||file?.data?.downloadUrl;
  if(typeof raw!=="string"){console.warn("[digisac-arquivo] metadata without URL",id,Object.keys(file||{}));return res.status(502).json({erro:"A DigiSac não forneceu URL de download.",etapa:"url"});}
  const url=new URL(raw);
  if(url.protocol!=="https:"||!url.hostname.endsWith(".objectstorage.sa-vinhedo-1.oraclecloud.com"))return res.sendStatus(502);
  const upstream=await fetch(url,{signal:controller.signal,redirect:"error"});
  if(!upstream.ok){console.warn("[digisac-arquivo] storage",upstream.status,id);return res.status(502).json({erro:"Armazenamento recusou o download.",etapa:"armazenamento",codigo:upstream.status});}
  const mime=String(upstream.headers.get("content-type")||"application/octet-stream").split(";")[0].trim().toLowerCase();
  const allowed=/^(image\/(jpeg|png|webp|gif)|application\/pdf|text\/plain|application\/octet-stream)$/.test(mime);
  if(!allowed)return res.sendStatus(415);
  const bytes=Buffer.from(await upstream.arrayBuffer());
  if(bytes.length>16*1024*1024)return res.sendStatus(413);
  res.setHeader("Content-Type",mime);
  res.setHeader("X-Content-Type-Options","nosniff");
  res.setHeader("Content-Disposition","inline");
  return res.send(bytes);
 }catch(err){console.warn("[digisac-arquivo] network",id,err?.name||"erro");return res.status(502).json({erro:"Não foi possível carregar o arquivo DigiSac.",etapa:"conexao"});}
 finally{clearTimeout(timer)}
}));

// Proxy de leitura DigiSac. Token fica exclusivamente no servidor.
// Nesta fase, apenas admin pode consultar dados de clientes: usuários comuns não herdam
// acesso irrestrito às filas pelo simples fato de possuir sessão do portal.
const digiPaths = Object.freeze({contacts:"contacts",tickets:"tickets",messages:"messages",departments:"departments",users:"users",tags:"tags","ticket-topics":"ticket-topics"});
r.get("/api/atendimento/consultar/:recurso", exigir("painel"), wrap(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (!req.usuario?.ativo) return res.status(403).json({erro:"Acesso não autorizado para consultar a DigiSac."});
  const endpoint = digiPaths[req.params.recurso];
  if (!endpoint) return res.status(404).json({erro:"Consulta não disponível."});
  const base = (process.env.DIGISAC_API_BASE_URL || "").replace(/\/+$/, "");
  const token = process.env.DIGISAC_API_TOKEN;
  if (!base || !token) return res.status(503).json({erro:"Credenciais DigiSac não configuradas."});
  let url;
  try {
    url = new URL(base + "/" + endpoint);
    if (url.protocol !== "https:" || url.hostname !== "rodrinoxpro.digisac.app" || !url.pathname.startsWith("/api/v1/")) throw Error("Destino inválido");
  } catch { return res.status(503).json({erro:"URL da API DigiSac inválida."}); }
  url.searchParams.set("perPage", req.params.recurso === "tickets" ? "100" : "100");
  if (endpoint === "contacts") url.searchParams.set("include[0]", "avatar");
  if (req.params.recurso === "tickets") {
    // A listagem geral mistura chamados encerrados com conversas ativas.
    // A API DigiSac documenta o filtro Sequelize por isOpen.
    url.searchParams.set("query", JSON.stringify({where:{isOpen:true},perPage:100}));
  }
  if (req.params.recurso === "messages") {
    const contactId = String(req.query.contactId || "");
    if (!/^[a-zA-Z0-9-]{1,80}$/.test(contactId)) return res.status(400).json({erro:"Selecione um contato válido."});
    url.searchParams.set("where[contactId]", contactId);
    // A API DigiSac aceita consulta Sequelize: buscar as mensagens mais recentes,
    // em vez de receber apenas a primeira página (mensagens antigas).
    url.searchParams.set("query", JSON.stringify({where:{contactId},order:[["createdAt","DESC"]],perPage:100,include:[{model:"file"}]}));
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 9000);
  try {
    const options={headers:{Authorization:"Bearer " + token, Accept:"application/json"},signal:controller.signal,redirect:"error"};
    let upstream = await fetch(url, options);
    if(endpoint==="contacts" && [400,422].includes(upstream.status)){url.searchParams.delete("include[0]");upstream=await fetch(url,options);}
    if (!upstream.ok) return res.status(502).json({erro:"DigiSac recusou a consulta.",codigo:upstream.status});
    const raw = await upstream.text();
    if (raw.length > 500000) return res.status(502).json({erro:"Resposta da DigiSac excedeu o limite."});
    let payload;
    try { payload = JSON.parse(raw); } catch { return res.status(502).json({erro:"DigiSac retornou resposta inválida."}); }
    if (endpoint === "tickets" && req.identidadeDigiSac.corporativa) {
      const chamados = Array.isArray(payload) ? payload :
        [payload?.rows, payload?.data, payload?.items, payload?.results].find(Array.isArray);
      if (chamados) {
        await classificarChamadosCorporativos(chamados, req.usuario.id);
        if (!await podeVerFila(req)) {
          for (let i=chamados.length-1;i>=0;i--) if(chamados[i].rodrinoxFila==="fila") chamados.splice(i,1);
        }
      }
    }
    res.json(payload);
  } catch (err) {
    console.warn("Consulta DigiSac falhou:", err.name === "AbortError" ? "timeout" : "erro de comunicação");
    res.status(502).json({erro:"Não foi possível comunicar com a DigiSac."});
  } finally { clearTimeout(timeout); }
}));

async function chamarDigiSac(endpoint, method="GET", body) {
 const base=(process.env.DIGISAC_API_BASE_URL||"").replace(/\/+$/,""),token=process.env.DIGISAC_API_TOKEN;
 if(!base||!token)throw Object.assign(new Error("Integração DigiSac não configurada."),{status:503});
 let url;try{url=new URL(base+endpoint);if(url.protocol!=="https:"||url.hostname!=="rodrinoxpro.digisac.app"||!url.pathname.startsWith("/api/v1/"))throw Error("Destino inválido")}catch{throw Object.assign(new Error("URL da API DigiSac inválida."),{status:503})}
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),12000);
 try{const options={method,headers:{Authorization:"Bearer "+token,Accept:"application/json"},signal:controller.signal,redirect:"error"};if(body!==undefined){options.headers["Content-Type"]="application/json";options.body=JSON.stringify(body)}const upstream=await fetch(url,options),raw=await upstream.text();let payload={};try{payload=raw?JSON.parse(raw):{}}catch{payload={mensagem:raw.slice(0,300)}}if(!upstream.ok)throw Object.assign(new Error(payload?.message||payload?.error||"DigiSac recusou a operação."),{status:upstream.status});return payload}catch(err){if(err.name==="AbortError")throw Object.assign(new Error("Tempo limite ao comunicar com a DigiSac."),{status:504});throw err}finally{clearTimeout(timeout)}
}

const digiId = id => /^[a-f0-9-]{36}$/i.test(String(id ?? ""));

const contactRows = p => Array.isArray(p)?p:(p?.rows||p?.data||p?.items||p?.results||[]);
async function whatsappConnections(){
 const data=await chamarDigiSac("/services?perPage=100");
 const rows=contactRows(data);
 return (Array.isArray(rows)?rows:[]).filter(s=>digiId(s.id)&&!s.archivedAt&&!s.deletedAt&&/^whatsapp(?:-|$)/i.test(s.type||"")).map(s=>({id:s.id,name:s.name||"WhatsApp"}));
}

let equipmentReady;
function prepareEquipment() {
  if (!equipmentReady) equipmentReady = (async () => {
    await q("CREATE TABLE IF NOT EXISTS monitor_equipamentos (id INT PRIMARY KEY AUTO_INCREMENT, nome VARCHAR(100) NOT NULL, ligado TINYINT(1) NOT NULL DEFAULT 0) ENGINE=InnoDB");
    const names = ["Máquina de corte a laser","Máquina de corte e dobra","Prensa hidráulica","Calandra de chapas","Guilhotina hidráulica","Serra de fita","Compressor de ar"];
    await q("INSERT INTO monitor_equipamentos (id,nome,ligado) VALUES " + names.map(() => "(?,?,1)").join(",") + " ON DUPLICATE KEY UPDATE id=monitor_equipamentos.id", names.flatMap((name,index)=>[index+1,name]));
  })().catch(error => { equipmentReady = null; throw error; });
  return equipmentReady;
}
r.use("/api/monitoramento/equipamentos", exigir("painel"), wrap(async (req,res,next)=>{
  const rules=await q("SELECT escopo,alvo,botao,permitido FROM menu_permissoes WHERE botao='monitoramento'");
  if (!resolverMenu(req.usuario,rules).monitoramento) return res.sendStatus(403);
  await prepareEquipment();
  next();
}));
r.get("/api/monitoramento/equipamentos",wrap(async(req,res)=>{
  res.set("Cache-Control","no-store").json(await q("SELECT id,nome,ligado FROM monitor_equipamentos ORDER BY id"));
}));
r.post("/api/monitoramento/equipamentos",requireAction("monitoramento","criar"),wrap(async(req,res)=>{
  const nome=typeof req.body?.nome==="string"?req.body.nome.trim():"";
  if (!nome || nome.length>100) return res.sendStatus(400);
  await q("INSERT INTO monitor_equipamentos (nome,ligado) VALUES (?,0)",[nome]);
  res.sendStatus(201);
}));
r.patch("/api/monitoramento/equipamentos/:id",requireAction("monitoramento","editar"),wrap(async(req,res)=>{
  const id=Number(req.params.id);
  if (!Number.isSafeInteger(id)||id<1||typeof req.body?.ligado!=="boolean") return res.sendStatus(400);
  await q("UPDATE monitor_equipamentos SET ligado=? WHERE id=?",[req.body.ligado?1:0,id]);
  res.sendStatus(204);
}));

r.get("/api/monitoramento/equipe", exigir("painel"), wrap(async (req, res) => {
  const rules = await q("SELECT escopo,alvo,botao,permitido FROM menu_permissoes WHERE botao='monitoramento'");
  if (!resolverMenu(req.usuario, rules).monitoramento) return res.sendStatus(403);
  const [row] = await q("SELECT COUNT(*) AS total FROM usuarios WHERE ativo=1");
  res.set("Cache-Control", "no-store").json({ total: Number(row.total) });
}));

r.get("/api/monitoramento/movimentos",exigir("painel"),wrap(async(req,res)=>{
 const rules=await q("SELECT escopo,alvo,botao,permitido FROM menu_permissoes WHERE botao='monitoramento'");
 if(!resolverMenu(req.usuario,rules).monitoramento)return res.sendStatus(403);
 res.set("Cache-Control","no-store");
 res.json({total:null, desativado:true});
}));
r.get("/api/monitoramento/whatsapp",exigir("painel"),wrap(async(req,res)=>{
 const rules=await q("SELECT escopo,alvo,botao,permitido FROM menu_permissoes WHERE botao='monitoramento'");
 if(!resolverMenu(req.usuario,rules).monitoramento)return res.sendStatus(403);
 res.set("Cache-Control","no-store");
 try{
 const services=await whatsappConnections();
 const ids=new Set(services.map(s=>String(s.id)));
 if(!ids.size)return res.status(503).json({erro:"Nenhuma conexão WhatsApp identificada"});
 const now=Date.now();
 const day=new Date(now).toLocaleDateString("sv-SE",{timeZone:"America/Sao_Paulo"});
 const start=Date.parse(day+"T00:00:00-03:00");
 const seen=new Set();
 let total=0;
 for(let page=1;;page++){
   const query={where:{createdAt:{$gte:new Date(start).toISOString(),$lte:new Date(now).toISOString()}},order:[["createdAt","DESC"],["id","DESC"]],page,perPage:100};
   const params=new URLSearchParams({page:String(page),perPage:"100",query:JSON.stringify(query)});
   const payload=await chamarDigiSac("/messages?"+params);
   const rows=Array.isArray(payload)?payload:[payload?.rows,payload?.data,payload?.items,payload?.results].find(Array.isArray);
   if(!rows)throw Error("Resposta de mensagens inválida");
   const previous=seen.size;
   for(const message of rows){
     const at=Date.parse(message.createdAt);
     if(!message.id||!Number.isFinite(at))throw Error("Mensagem sem identificação ou data");
     if(seen.has(message.id))continue;
     seen.add(message.id);
     if(at<start||at>now)continue;
     if(message.isFromMe===true||message.fromMe===true||message.direction==="outbound"||["user","system","bot"].includes(message.origin))continue;
     if(!(message.isFromMe===false||message.fromMe===false||message.direction==="inbound"||message.origin==="contact"))throw Error("Direção desconhecida");
     const service=message.serviceId||message.service?.id||message.contact?.serviceId;
     if(!service)throw Error("Canal desconhecido");
     if(ids.has(String(service)))total++;
   }
   if(!rows.length||Date.parse(rows.at(-1).createdAt)<start||Number(payload.lastPage)===page||
     (rows.length<100&&!payload.nextPage&&!(Number(payload.lastPage)>page)))return res.json({total});
   if(seen.size===previous)throw Error("Página repetida");
 }
 }catch{res.status(502).json({erro:"Atendimentos indisponíveis"});}
}));
r.get("/api/atendimento/conexoes-whatsapp",wrap(async(req,res)=>{
 res.set("Cache-Control","no-store");try{res.json(await whatsappConnections());}catch(e){res.status(502).json({erro:"Não foi possível consultar as conexões de WhatsApp."});}
}));
r.post("/api/atendimento/contatos",requireAction("atendimento","criar"),wrap(async(req,res)=>{
 res.set("Cache-Control","no-store");
 const {nome,numero,serviceId}=req.body||{};
 if(typeof nome!=="string"||!nome.trim()||nome.length>150||typeof numero!=="string"||!/^\+?[1-9][0-9]{7,14}$/.test(numero)||!digiId(serviceId))return res.status(400).json({erro:"Informe nome, número internacional e conexão válidos."});
 const number=numero.replace(/^\+/,"");
 try{
 if(!(await whatsappConnections()).some(s=>s.id===serviceId))return res.status(400).json({erro:"Conexão de WhatsApp indisponível."});
 const query=new URLSearchParams({"where[data.number][$iLike]":number,"where[serviceId]":serviceId});
 const existing=contactRows(await chamarDigiSac("/contacts?"+query));
 const found=Array.isArray(existing)&&existing.find(c=>digiId(c.id)&&String(c.data?.number||c.number||"").replace(/\D/g,"")===number);
 if(found)return res.json({contato:found,existente:true});
 const result=await chamarDigiSac("/contacts","POST",{name:nome.trim(),internalName:nome.trim(),number,serviceId});
 const contato=result?.data||result;
 if(!digiId(contato?.id))return res.status(502).json({erro:"Cadastro sem identificação confirmada. Pesquise o número antes de repetir."});
 await auditar(req.usuario.id,"atendimento_contato_criado",JSON.stringify({contactId:contato.id}),req.ip).catch(()=>{});
 res.status(201).json({contato});
 }catch(e){res.status(502).json({erro:"Não foi possível confirmar o cadastro. Pesquise o número antes de tentar novamente."});}
}));


r.get("/api/atendimento/contato/:id",exigir("painel"),wrap(async(req,res)=>{res.setHeader("Cache-Control","no-store");if(!req.usuario?.ativo)return res.status(403).json({erro:"Acesso restrito ao administrador."});const id=String(req.params.id||"");if(!/^[a-f0-9-]{36}$/i.test(id))return res.status(400).json({erro:"Contato inválido."});try{res.json(await chamarDigiSac("/contacts/"+encodeURIComponent(id)+"?include[0]=tags"))}catch(e){res.status(e.status||502).json({erro:e.message||"Falha ao consultar contato."})}}));
r.get("/api/atendimento/atendentes", wrap(async (_req, res) => {
  await ensureProfilePhotoSchema();
  const atendentes = await atendentesDoPortal();
  res.setHeader("Cache-Control", "no-store");
  res.json(atendentes.map(({ id, nome, foto_url, setor, cargo }) => ({ id, name: nome, foto_url, setor, cargo })));
}));

r.post("/api/atendimento/transferir",requireAction("atendimento","editar"), exigir("painel"), wrap(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const { contactId, departmentId, userId, comments = "", assumir = false, portalUserId = null } = req.body || {};
  const byUserId = autorDigiSac(req.identidadeDigiSac, req.body?.byUserId);
  if (!digiId(contactId) || !digiId(departmentId) || (userId && !digiId(userId)) ||
      (byUserId && !digiId(byUserId)) || typeof assumir !== "boolean") {
    return res.status(400).json({ erro: "Selecione um setor e um atendente válido." });
  }
  if (typeof comments !== "string" || comments.length > 500) {
    return res.status(400).json({ erro: "Comentário inválido." });
  }
  const assumirNoPortal = assumir && req.identidadeDigiSac.corporativa;
  let responsavel = assumirNoPortal ? req.usuario : null;
  if (portalUserId != null) {
    const destinoPortal = Number(portalUserId);
    if (!req.identidadeDigiSac.corporativa || assumir || userId || !Number.isSafeInteger(destinoPortal) || destinoPortal < 1) {
      return res.status(400).json({ erro: "Selecione um atendente válido do portal." });
    }
    [responsavel] = await q("SELECT id,perfil,setor_id,cargo_id,ativo FROM usuarios WHERE id=?", [destinoPortal]);
    if (!await podeAcessarAtendimento(responsavel)) {
      return res.status(400).json({ erro: "O colaborador precisa estar ativo e ter acesso à Central de Atendimento." });
    }
  }
  const destino = responsavel ? byUserId : userId;
  try {
    const data = await chamarDigiSac("/contacts/" + encodeURIComponent(contactId) + "/ticket/transfer", "POST", {
      departmentId, ...(destino ? { userId: destino } : {}), comments: comments.trim(), ...(byUserId ? { byUserId } : {}),
    });
    if (req.identidadeDigiSac.corporativa) await atribuirAtendimento(contactId, responsavel?.id ?? null, responsavel?.setor_id ?? null, req.usuario.id);
    await auditar(req.usuario.id, "digisac_transferencia", JSON.stringify({ contactId, departmentId, userId: destino || null, portalUserId: responsavel?.id ?? null }), req.ip);
    res.json({ ok: true, data });
  } catch (e) {
    const arquivado = e.message === "Cannot assign ticket to an archived user.";
    res.status(e.status || 502).json({ erro: arquivado ? "O atendente selecionado está arquivado na DigiSac." : e.message || "Não foi possível transferir o atendimento." });
  }
}));

r.post("/api/atendimento/etiquetas",requireAction("atendimento","editar"),exigir("painel"),wrap(async(req,res)=>{res.setHeader("Cache-Control","no-store");const {contactId,tagIds}=req.body||{};if(!digiId(contactId)||!Array.isArray(tagIds)||tagIds.length>50||!tagIds.every(digiId))return res.status(400).json({erro:"Contato ou etiquetas inválidos."});try{const data=await chamarDigiSac("/contacts/"+encodeURIComponent(contactId),"PUT",{tagIds});await auditar(req.usuario.id,"digisac_etiquetas",JSON.stringify({contactId,tagIds}),req.ip);res.json({ok:true,data})}catch(e){res.status(e.status||502).json({erro:e.message||"Não foi possível atualizar as etiquetas."})}}));
r.post("/api/atendimento/finalizar",requireAction("atendimento","editar"),exigir("painel"),wrap(async(req,res)=>{res.setHeader("Cache-Control","no-store");const {contactId,ticketTopicIds=[],comments=""}=req.body||{};const byUserId=autorDigiSac(req.identidadeDigiSac,req.body?.byUserId);if(!digiId(contactId)||!Array.isArray(ticketTopicIds)||ticketTopicIds.length>10||!ticketTopicIds.every(digiId)||(byUserId&&!digiId(byUserId)))return res.status(400).json({erro:"Contato ou assunto inválido."});if(typeof comments!=="string"||comments.length>500)return res.status(400).json({erro:"Comentário inválido."});try{const data=await chamarDigiSac("/contacts/"+encodeURIComponent(contactId)+"/ticket/close","POST",{ticketTopicIds,comments:comments.trim(),...(byUserId?{byUserId}:{})});if(req.identidadeDigiSac.corporativa)await atribuirAtendimento(contactId,null,null,req.usuario.id);await auditar(req.usuario.id,"digisac_atendimento_finalizado",JSON.stringify({contactId,ticketTopicIds}),req.ip);res.json({ok:true,data})}catch(e){res.status(e.status||502).json({erro:e.message||"Não foi possível finalizar o atendimento."})}}));

async function auditarEnvioDigiSac(req, acao, contactId, mensagemId) {
  try {
    await auditar(req.usuario.id, acao, JSON.stringify({ contactId, mensagemId }), req.ip);
  } catch (err) {
    console.error("[digisac] Falha na auditoria do envio", acao, req.usuario.id, err.code || err.name);
  }
}

// O autor enviado à DigiSac é corporativo quando configurado no servidor.
r.post("/api/atendimento/enviar",requireAction("atendimento","criar"), exigir("painel"), wrap(async (req,res)=>{
  res.setHeader("Cache-Control","no-store");
  const {contactId,text:message}=req.body||{};
  const userId=autorDigiSac(req.identidadeDigiSac,req.body?.userId);
  if(!/^[a-f0-9-]{36}$/i.test(String(contactId||""))||!/^[a-f0-9-]{36}$/i.test(String(userId||"")))return res.status(400).json({erro:"Contato ou atendente inválido."});
  if(typeof message!=="string"||!message.trim()||message.length>2000)return res.status(400).json({erro:"Digite uma mensagem de até 2.000 caracteres."});
  const base=(process.env.DIGISAC_API_BASE_URL||"").replace(/\/+$/,""),token=process.env.DIGISAC_API_TOKEN;
  if(!base||!token)return res.status(503).json({erro:"Integração não configurada."});
  const url=new URL(base+"/messages");
  if(url.protocol!=="https:"||url.hostname!=="rodrinoxpro.digisac.app"||!url.pathname.startsWith("/api/v1/"))return res.status(503).json({erro:"Destino DigiSac inválido."});
  if(req.identidadeDigiSac.corporativa && !await reservarAtendimentoCorporativo(contactId,req.usuario))return res.status(409).json({erro:"Atendimento de outro colaborador. Solicite a transferência."});
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),12000);
  try{
    const text = assinarMensagemDigiSac(message, req.usuario, req.identidadeDigiSac);
    const upstream=await fetch(url,{method:"POST",headers:{Authorization:"Bearer "+token,Accept:"application/json","Content-Type":"application/json"},body:JSON.stringify({text,type:"chat",contactId,userId,origin:"user"}),signal:controller.signal,redirect:"error"});
    if(!upstream.ok)return res.status(502).json({erro:"DigiSac não confirmou o envio.",codigo:upstream.status});
    const raw=await upstream.text();
    let result={};try{result=JSON.parse(raw)}catch{}
    const id=result?.id||result?.data?.id||null;
    await auditarEnvioDigiSac(req,"digisac_mensagem_enviada",contactId,id);
    return res.json({enviado:true,id,text});
  }catch(err){
    return res.status(502).json({erro:err.name==="AbortError"?"Tempo limite: confira na DigiSac antes de tentar novamente.":"Falha de comunicação: confira na DigiSac antes de tentar novamente."});
  }finally{clearTimeout(timeout)}
}));

// Envio experimental de mídia: faz upload na DigiSac e só envia mensagem após receber um ID válido.
// Não reenvia automaticamente em caso de timeout, para evitar duplicação.
const digiMediaUpload=multer({storage:multer.memoryStorage(),limits:{fileSize:15*1024*1024,files:1}});
r.post("/api/atendimento/enviar-anexo",requireAction("atendimento","criar"),exigir("painel"),(req,res,next)=>digiMediaUpload.single("arquivo")(req,res,err=>err?res.status(400).json({erro:err.code==="LIMIT_FILE_SIZE"?"Arquivo acima de 15 MB.":"Falha ao receber arquivo."}):next()),wrap(async(req,res)=>{
 res.setHeader("Cache-Control","no-store");
 if(!req.usuario?.ativo)return res.status(403).json({erro:"Acesso não autorizado."});
 const {contactId,text:caption=""}=req.body||{};
 const userId=autorDigiSac(req.identidadeDigiSac,req.body?.userId);
 if(!/^[a-f0-9-]{36}$/i.test(String(contactId||""))||!/^[a-f0-9-]{36}$/i.test(String(userId||"")))return res.status(400).json({erro:"Contato ou atendente inválido."});
 if(!req.file)return res.status(400).json({erro:"Selecione um arquivo."});
 const ext=path.extname(req.file.originalname).toLowerCase();
 const mimeMap={".jpg":"image/jpeg",".jpeg":"image/jpeg",".png":"image/png",".webp":"image/webp",".gif":"image/gif",".pdf":"application/pdf",".doc":"application/msword",".docx":"application/vnd.openxmlformats-officedocument.wordprocessingml.document",".xls":"application/vnd.ms-excel",".xlsx":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",".txt":"text/plain",".csv":"text/csv",".webm":"audio/webm",".ogg":"audio/ogg",".m4a":"audio/mp4",".mp3":"audio/mpeg"};
 if(!mimeMap[ext])return res.status(400).json({erro:"Formato não permitido."});
 if(typeof caption!=="string"||caption.length>2000)return res.status(400).json({erro:"Legenda inválida."});
 const base=(process.env.DIGISAC_API_BASE_URL||"").replace(/\/+$/,""),token=process.env.DIGISAC_API_TOKEN;
 if(!base||!token)return res.status(503).json({erro:"Integração DigiSac não configurada."});
 const serviceId=req.body?.serviceId;
 if(!/^[a-f0-9-]{36}$/i.test(String(serviceId||"")))return res.status(400).json({erro:"Serviço DigiSac não identificado. Atualize o histórico do chamado antes de enviar.",etapa:"preparacao"});
 const prepareUrl=new URL(base+"/files/create-to-upload"),messageUrl=new URL(base+"/messages");
 if([prepareUrl,messageUrl].some(u=>u.protocol!=="https:"||u.hostname!=="rodrinoxpro.digisac.app"||!u.pathname.startsWith("/api/v1/")))return res.status(503).json({erro:"Destino DigiSac inválido."});
 const filename=path.basename(req.file.originalname).slice(0,120),mimetype=mimeMap[ext];
 const sendAsDocument=![".jpg",".jpeg",".png",".webp",".gif"].includes(ext);
 if(req.identidadeDigiSac.corporativa && !await reservarAtendimentoCorporativo(contactId,req.usuario))return res.status(409).json({erro:"Atendimento de outro colaborador. Solicite a transferência."});
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),45000);
 const apiHeaders={Authorization:"Bearer "+token,Accept:"application/json","Content-Type":"application/json"};
 const fail=async(upstream,etapa)=>{const detail=(await upstream.text().catch(()=>"")).slice(0,1200);let parsed={};try{parsed=JSON.parse(detail)}catch{};return res.status(502).json({erro:"A DigiSac recusou a etapa "+etapa+".",etapa,codigo:upstream.status,detalhe:String(parsed?.message||parsed?.error||parsed?.errors?.[0]?.message||"").slice(0,240)})};
 try{
  const prepared=await fetch(prepareUrl,{method:"POST",headers:apiHeaders,body:JSON.stringify({attachedType:"message.file",mimetype,name:filename,sendAsDocument,serviceId}),signal:controller.signal,redirect:"error"});
  if(!prepared.ok)return await fail(prepared,"preparacao");
  const preparedData=await prepared.json().catch(()=>({}));
  const fileId=preparedData?.id||preparedData?.data?.id;
  const signed=preparedData?.urlToUpload||preparedData?.data?.urlToUpload;
  if(!/^[a-f0-9-]{36}$/i.test(String(fileId||""))||typeof signed!=="string")return res.status(502).json({erro:"A DigiSac não retornou ID e URL de upload válidos.",etapa:"preparacao"});
  const signedUrl=new URL(signed);
  if(signedUrl.protocol!=="https:"||!signedUrl.hostname.endsWith(".objectstorage.sa-vinhedo-1.oraclecloud.com"))return res.status(502).json({erro:"Destino do armazenamento não permitido.",etapa:"upload"});
  const uploaded=await fetch(signedUrl,{method:"PUT",headers:{"Content-Type":mimetype},body:req.file.buffer,signal:controller.signal,redirect:"error"});
  if(!uploaded.ok)return res.status(502).json({erro:"Armazenamento recusou o arquivo. Nenhuma mensagem foi enviada.",etapa:"upload",codigo:uploaded.status});
  const payload={type:"chat",contactId,fileId,isComment:false,itemIndex:0,sendAsDocument,text:assinarMensagemDigiSac(caption,req.usuario,req.identidadeDigiSac),userId,origin:"user"};
  const sent=await fetch(messageUrl,{method:"POST",headers:apiHeaders,body:JSON.stringify(payload),signal:controller.signal,redirect:"error"});
  if(!sent.ok)return await fail(sent,"mensagem");
  const result=await sent.json().catch(()=>({}));
  const id=result?.id||result?.data?.id||null;
  await auditarEnvioDigiSac(req,"digisac_anexo_enviado",contactId,id);
  return res.json({enviado:true,id});
 }catch(err){return res.status(502).json({erro:err.name==="AbortError"?"Tempo limite; confira a DigiSac antes de repetir.":"Falha na comunicação com a DigiSac; confira antes de repetir."});}
 finally{clearTimeout(timer)}
}));

// Diagnóstico de esquema sem conteúdo pessoal, para mapear os campos da API DigiSac.
r.get("/api/atendimento/diagnostico", exigir("painel"), wrap(async (req,res)=>{
  res.setHeader("Cache-Control","no-store");
  if(!req.usuario?.ativo)return res.status(403).json({erro:"Acesso restrito."});
  const base=(process.env.DIGISAC_API_BASE_URL||"").replace(/\/+$/,"");
  const token=process.env.DIGISAC_API_TOKEN;
  if(!base||!token)return res.status(503).json({erro:"Integração não configurada."});
  const url=new URL(base+"/tickets");
  if(url.protocol!=="https:"||url.hostname!=="rodrinoxpro.digisac.app"||!url.pathname.startsWith("/api/v1/"))return res.status(503).json({erro:"Destino inválido."});
  url.searchParams.set("perPage","2");
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),9000);
  try{
    const upstream=await fetch(url,{headers:{Authorization:"Bearer "+token,Accept:"application/json"},signal:controller.signal,redirect:"error"});
    if(!upstream.ok)return res.status(502).json({erro:"Falha na consulta.",codigo:upstream.status});
    const payload=await upstream.json();
    const list=Array.isArray(payload)?payload:Array.isArray(payload?.data)?payload.data:Array.isArray(payload?.rows)?payload.rows:Array.isArray(payload?.items)?payload.items:[];
    const structure=o=>o&&typeof o==="object"&&!Array.isArray(o)?Object.fromEntries(Object.entries(o).map(([k,v])=>[k,v===null?"null":Array.isArray(v)?"array":typeof v==="object"?Object.keys(v):typeof v])):{};
    res.json({camposResposta:structure(payload),quantidadeAmostra:list.length,camposChamado:list.slice(0,2).map(structure)});
  }catch(e){res.status(502).json({erro:"Diagnóstico indisponível."})}finally{clearTimeout(timeout)}
}));

// Permissões de navegação: sessões reais e alterações exclusivas do administrador.
r.use("/api/menu", menuPermissoesRouter);
r.use("/api/central-pedidos/:ambiente", centralPedidosRouter);
r.use("/api/monitoramento", monitoramentoRouter);
r.use("/api/alimentacao-fornecedor", alimentacaoFornecedorRouter);
r.use("/api/alimentacao", alimentacaoRouter);
r.use("/api/fornecedores", fornecedoresRouter);
r.use("/api/rh", rhRouter);
r.use("/api/prontuarios", prontuariosRouter);
r.use("/api/email-corporativo", exigir("painel"), wrap(async (req, res, next) => {
  if (req.method === "GET" && req.path === "/monitoramento/entrada") return next();
  if (!req.usuario.email) return res.status(403).json({ erro: "Uma caixa postal corporativa é necessária." });
  if (!await podeAcessarEmail(req.usuario)) return res.status(403).json({ erro: "E-mail corporativo não autorizado." });
  next();
}), emailCorporativoRouter);
r.use("/api/access-profiles", accessProfilesRouter);
r.use("/api/tasks-official", tasksRouter);
r.use("/api/task-attachments", taskAttachmentsRouter);
r.use("/api/google-drive", googleDriveRouter);
r.use("/api/erp-historico", historicoEmpresarial);
r.use("/api/bling", blingRouter);
r.use("/api/atendimento/rodrinox", atendimentoRodrinoxRouter);
r.use("/api/whatsapp-meta", whatsappMetaRouter);

// Diretório de colaboradores ativos para delegação de tarefas.
r.get("/api/tarefas/responsaveis", exigir("painel"), wrap(async (_req, res) => {
  const rows = await colaboradoresAtivos();
  res.json(rows.map(({id,nome,email,departamento,foto_url,cargo})=>({id,nome,email,foto_url:foto_url||null,cargo:cargo||null,departamento:departamento||"Sem departamento"})));
}));

r.get("/api/contatos", exigir("painel"), wrap(async (_req, res) => {
  const contatos = await q(`SELECT u.nome, u.email, s.nome AS departamento
    FROM usuarios u LEFT JOIN setores s ON s.id = u.setor_id
    WHERE u.ativo = 1 AND LOWER(u.email) LIKE '%@rodrinoxpro.com.br'
    ORDER BY s.nome, u.nome`);
  res.json(contatos.map(({ nome, email, departamento }) => ({
    nome, email, departamento: departamento || "Sem departamento cadastrado"
  })));
}));

r.get("/api/ferramentas", exigir("painel"), wrap(async (req, res) => {
  await garantirColunaImagemFerramentas();
  const ferramentas = await q("SELECT id, nome, descricao, url, imagem_url, categoria FROM ferramentas WHERE ativo = 1 ORDER BY nome");
  const regras = await q("SELECT * FROM ferramenta_acessos");
  res.json(ferramentas.filter((f) => podeVerFerramenta(req.usuario, regras.filter((x) => x.ferramenta_id === f.id))));
}));


// ---------- Candidaturas (formulário público + gestão restrita) ----------
const limiteCandidaturas = rateLimit({ windowMs: 60 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false });
r.post("/api/candidaturas", limiteCandidaturas, upload.single("curriculo"), wrap(async (req, res) => {
  const { nome, email, telefone, area, cargo_pretendido } = req.body || {};
  if (!nome?.trim() || !email?.trim() || !telefone?.trim() || !area?.trim() || !req.file || req.body?.consent !== "on") {
    
    return res.status(400).json({ erro: "Preencha os campos obrigatórios, anexe seu currículo e confirme o consentimento." });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))
    return res.status(400).json({ erro: "Informe um e-mail válido." });
  const ext = path.extname(req.file.originalname).toLowerCase();
  const allowedMime = ["application/pdf", "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/octet-stream"];
  if (![".pdf", ".doc", ".docx"].includes(ext) || !allowedMime.includes(req.file.mimetype)) {
    return res.status(400).json({ erro: "Formato de currículo não permitido." });
  }
  const driveId = await uploadDriveFile({category:"Curriculos",name:req.file.originalname,mime:req.file.mimetype,buffer:req.file.buffer});
  try{
    await q(
      "INSERT INTO candidaturas (nome,email,telefone,area,cargo_pretendido,arquivo_nome,arquivo_path,consent_at) VALUES (?,?,?,?,?,?,?,NOW())",
      [nome.trim().slice(0,150), email.trim().toLowerCase().slice(0,180), telefone.trim().slice(0,30), area.trim().slice(0,100), String(cargo_pretendido || "").trim().slice(0,120) || null, path.basename(req.file.originalname).slice(0,255), "gdrive:"+driveId],
    );
  }catch(e){console.error("[candidaturas] Arquivo salvo no Drive, mas registro falhou",driveId);throw e;}
  res.status(201).json({ ok: true });
}));

r.get("/api/delegados/organograma", exigir("painel"), delegatedModule("admin.organograma"), wrap(async(req,res)=>{
 res.set("Cache-Control","no-store").json(await q("SELECT u.id,u.nome,s.nome setor,c.nome cargo FROM usuarios u LEFT JOIN setores s ON s.id=u.setor_id LEFT JOIN cargos c ON c.id=u.cargo_id WHERE u.ativo=1 ORDER BY s.nome,u.nome"));
}));
r.get("/api/delegados/recrutamento", exigir("painel"), delegatedModule("admin.candidaturas"), wrap(async(req,res)=>{
 await auditar(req.usuario.id,"recrutamento_consultado","delegado",req.ip);
 res.set("Cache-Control","no-store").json(await q("SELECT id,nome,area,cargo_pretendido,status,criado_em FROM candidaturas ORDER BY criado_em DESC LIMIT 500"));
}));
r.get("/api/admin/candidaturas", exigir("painel"), delegatedModule("admin.candidaturas", "admin"), wrap(async (_req, res) => {
  res.json(await q("SELECT id,nome,email,telefone,area,cargo_pretendido,status,criado_em FROM candidaturas ORDER BY criado_em DESC LIMIT 500"));
}));

r.patch("/api/admin/candidaturas/:id",requireAction("admin.candidaturas","editar"), exigir("painel"), delegatedModule("admin.candidaturas", "admin"), wrap(async (req, res) => {
  const status = String(req.body?.status || "");
  const validos = ["recebido","em_analise","entrevista","aprovado","reprovado"];
  if (!validos.includes(status)) return res.status(400).json({ erro: "Status inválido." });
  await q("UPDATE candidaturas SET status=? WHERE id=?", [status, Number(req.params.id)]);
  await auditar(req.usuario.id, "atualizou_candidatura", `#${req.params.id}: ${status}`, req.ip);
  res.json({ ok: true });
}));

r.delete("/api/admin/candidaturas/:id",requireAction("admin.candidaturas","excluir"), exigir("painel"), delegatedModule("admin.candidaturas", "admin"), wrap(async (req, res) => {
  const id=Number(req.params.id);
  if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({erro:"Identificador inválido."});
  const [item]=await q("SELECT arquivo_path FROM candidaturas WHERE id=?",[id]);
  if(!item)return res.status(404).json({erro:"Candidatura não encontrada."});
  const stored=String(item.arquivo_path||"");
  if(stored.startsWith("gdrive:")) await deleteDriveFile(stored.slice(7));
  else if(stored){
    const root=path.resolve(uploadDir);
    // Registros antigos podem guardar caminhos absolutos de uma implantação anterior.
    const target=path.isAbsolute(stored)?path.resolve(stored):path.resolve(root,stored);
    const candidates=[target];
    for(const candidate of candidates){
      let info;
      try{info=await fs.promises.lstat(candidate);}catch(e){if(e.code==="ENOENT"||e.code==="ENOTDIR")continue;throw e;}
      if(path.dirname(candidate)!==root||!info.isFile()||info.isSymbolicLink())return res.status(409).json({erro:"Currículo antigo localizado fora da pasta autorizada. É necessário migrar o arquivo antes de excluir."});
      const realRoot=await fs.promises.realpath(root), realFile=await fs.promises.realpath(candidate);
      if(path.dirname(realFile)!==realRoot)return res.status(409).json({erro:"Localização do currículo não autorizada."});
      // Não remover arquivo compartilhado por outra candidatura.
      const [shared]=await q("SELECT id FROM candidaturas WHERE id<>? AND (arquivo_path=? OR arquivo_path=?) LIMIT 1",[id,stored,candidate]);
      if(shared)return res.status(409).json({erro:"Arquivo vinculado a outra candidatura."});
      await fs.promises.unlink(candidate);
    }
  }
  await q("DELETE FROM candidaturas WHERE id=?",[id]);
  await auditar(req.usuario.id,"excluiu_candidatura",`#${id}`,req.ip);
  res.json({ok:true});
}));

r.get("/api/admin/candidaturas/:id/curriculo", exigir("painel"), delegatedModule("admin.candidaturas", "admin"), wrap(async (req, res) => {
  const [item] = await q("SELECT arquivo_nome,arquivo_path FROM candidaturas WHERE id=?", [Number(req.params.id)]);
  if(!item)return res.status(404).json({erro:"Currículo não encontrado."});
  if(String(item.arquivo_path||"").startsWith("gdrive:")){
    const buffer=await readDriveFile(item.arquivo_path.slice(7));
    res.set("Cache-Control","private, no-store");
    res.set("Content-Type","application/octet-stream");
    res.set("X-Content-Type-Options","nosniff");
    res.set("Content-Disposition","attachment; filename*=UTF-8''"+encodeURIComponent(item.arquivo_nome));
    return res.send(buffer);
  }
  if(!fs.existsSync(item.arquivo_path))return res.status(404).json({erro:"Currículo não encontrado."});
  res.download(item.arquivo_path,item.arquivo_nome);
}));

// ---------- Administração ----------
r.get("/api/admin/estrutura", exigir("painel"), delegatedModule("admin.pessoas"), wrap(async (_req, res) => {
  res.json({ setores: await q("SELECT * FROM setores ORDER BY nome"), cargos: await q("SELECT * FROM cargos ORDER BY nome"), perfis: PERFIS });
}));
for (const tabela of ["setores", "cargos"]) {
  r.post(`/api/admin/${tabela}`, exigir("admin.estrutura"), wrap(async (req, res) => {
    const nome = String(req.body?.nome || "").trim();
    if (!nome) return res.status(400).json({ erro: "Informe o nome" });
    await q(`INSERT INTO ${tabela} (nome) VALUES (?)`, [nome]);
    await auditar(req.usuario.id, `criou_${tabela}`, nome, req.ip);
    res.json({ ok: true });
  }));
  r.patch(`/api/admin/${tabela}/:id`, exigir("admin.estrutura"), wrap(async (req, res) => {
    const id = Number(req.params.id);
    const nome = typeof req.body?.nome === "string" ? req.body.nome.trim() : "";
    if (!Number.isSafeInteger(id) || id < 1 || !nome || nome.length > 120)
      return res.status(400).json({ erro: "Informe um nome válido (até 120 caracteres)." });
    const [atual] = await q(`SELECT id,nome FROM ${tabela} WHERE id=?`, [id]);
    if (!atual) return res.status(404).json({ erro: "Registro não encontrado." });
    if (atual.nome === nome) return res.json({ ok: true });
    const duplicados = await q(`SELECT id FROM ${tabela} WHERE nome=? AND id<>?`, [nome,id]);
    if (duplicados.length) return res.status(409).json({ erro: "Já existe um registro com esse nome." });
    try {
      await q(`UPDATE ${tabela} SET nome=? WHERE id=?`, [nome,id]);
    } catch (err) {
      if (err.code === "ER_DUP_ENTRY") return res.status(409).json({ erro: "Já existe um registro com esse nome." });
      throw err;
    }
    await auditar(req.usuario.id, `editou_${tabela}`, JSON.stringify({id, anterior: atual.nome, nome}), req.ip);
    res.json({ ok: true });
  }));
}

r.get("/api/admin/usuarios", exigir("painel"), delegatedModule("admin.pessoas"), wrap(async (_req, res) => {
  await ensureProfilePhotoSchema();
  await ensureAuthSchema();
  res.json(await q(`SELECT u.id, u.nome, u.email, u.username, u.foto_url, u.perfil, u.ativo, u.setor_id, u.cargo_id, s.nome setor, c.nome cargo
    FROM usuarios u LEFT JOIN setores s ON s.id=u.setor_id LEFT JOIN cargos c ON c.id=u.cargo_id ORDER BY u.nome`));
}));

const normalize = (value) => typeof value === "string" ? value.trim().toLowerCase() || null : null;
const emailValido = (email) => email.length <= 190 && /^[^\s@]+@rodrinoxpro\.com\.br$/.test(email);
const statusValido = (ativo) => [true, false, 0, 1].includes(ativo);
const validarVinculo = (valor) => valor === "" || valor == null ? null : Number(valor);

r.post("/api/admin/usuarios",requireAction("admin.pessoas","criar"), exigir("admin.usuarios"), wrap(async (req, res) => {
  const { nome, email, username, senha, perfil = "colaborador", setor_id, cargo_id, ativo = true } = req.body || {};
  const caixa = normalize(email);
  const usuario = normalize(username);
  const setor = validarVinculo(setor_id), cargo = validarVinculo(cargo_id);
  if (typeof nome !== "string" || !nome.trim() || nome.trim().length > 160 || !PERFIS.includes(perfil) ||
      !statusValido(ativo) || [setor, cargo].some(id => id !== null && (!Number.isSafeInteger(id) || id < 1)))
    return res.status(400).json({ erro: "Confira nome, perfil, setor, cargo e status." });
  if (caixa && !emailValido(caixa)) return res.status(400).json({ erro: "Informe um e-mail corporativo válido da Rodrinoxpro." });
  if ((!caixa || usuario) && !usernameValido(usuario || "")) return res.status(400).json({ erro: "Use de 3 a 64 caracteres no nome de usuário (letras, números, pontos, hífen ou sublinhado)." });
  if (caixa ? Boolean(senha) : !senhaValida(senha))
    return res.status(400).json({ erro: caixa ? "A senha corporativa é gerenciada pela Hostinger." : mensagemSenha });
  await ensureAuthSchema();
  const senhaHash = caixa ? null : await gerarHash(senha);
  const id = await transaction(async execute => {
    const result = await execute(`INSERT INTO usuarios (nome,email,username,senha_hash,senha_provisoria,perfil,setor_id,cargo_id,ativo)
      VALUES (?,?,?,?,?,?,?,?,?)`, [nome.trim(), caixa, usuario, senhaHash, Number(!caixa), perfil, setor, cargo, Number(ativo)]);
    await auditar(req.usuario.id, "criou_usuario", String(result.insertId), req.ip, execute);
    return result.insertId;
  });
  res.json({ ok: true, id });
}));

r.patch("/api/admin/usuarios/:id",requireAction("admin.pessoas","editar"), exigir("admin.usuarios"), wrap(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ erro: "Identificador inválido." });
  const body = req.body || {};
  await ensureAuthSchema();
  const senha = body.senha;
  if (senha !== undefined && !senhaValida(senha)) return res.status(400).json({ erro: mensagemSenha });
  const senhaHash = senha === undefined ? undefined : await gerarHash(senha);
  const result = await transaction(async execute => {
    const [alvo] = await execute("SELECT id, perfil, ativo, email, username FROM usuarios WHERE id=? FOR UPDATE", [id]);
    if (!alvo) return { status: 404, erro: "Colaborador não encontrado." };
    const campos = [], valores = [];
    const add = (campo, valor) => { campos.push(campo + "=?"); valores.push(valor); };
    const invalido = (erro) => ({ status: 400, erro });
    const email = body.email === undefined ? alvo.email : normalize(body.email);
    const username = body.username === undefined ? alvo.username : normalize(body.username);
    if (email && email !== alvo.email && !emailValido(email)) return invalido("Informe um e-mail corporativo válido da Rodrinoxpro.");
    if ((!email || username) && !usernameValido(username || "")) return invalido("Informe um nome de usuário válido e exclusivo.");
    if (email && senhaHash) return invalido("A senha corporativa é gerenciada pela Hostinger.");
    if (alvo.email && !email && !senhaHash) return invalido("Defina uma nova senha provisória para remover o e-mail corporativo.");
    if (body.nome !== undefined) {
      if (typeof body.nome !== "string" || !body.nome.trim() || body.nome.trim().length > 160) return invalido("Informe um nome válido.");
      add("nome", body.nome.trim());
    }
    if (body.perfil !== undefined) {
      if (!PERFIS.includes(body.perfil)) return invalido("Perfil inválido.");
      if (id === req.usuario.id && body.perfil !== "admin") return invalido("Você não pode retirar seu próprio perfil de administrador.");
      add("perfil", body.perfil);
    }
    for (const campo of ["setor_id", "cargo_id"]) {
      if (body[campo] === undefined) continue;
      const valor = validarVinculo(body[campo]);
      if (valor !== null && (!Number.isSafeInteger(valor) || valor < 1)) return invalido("Setor ou cargo inválido.");
      add(campo, valor);
    }
    if (body.ativo !== undefined) {
      if (!statusValido(body.ativo)) return invalido("Status inválido.");
      if (id === req.usuario.id && !body.ativo) return invalido("Você não pode desativar seu próprio acesso.");
      if (!body.ativo && alvo.perfil === "admin" && alvo.ativo) {
        const [contagem] = await execute("SELECT COUNT(*) total FROM usuarios WHERE perfil='admin' AND ativo=1");
        if (Number(contagem.total) <= 1) return invalido("Não é possível desativar o último administrador ativo.");
      }
      add("ativo", Number(body.ativo));
    }
    if (body.email !== undefined) add("email", email);
    if (body.username !== undefined) add("username", username);
    const trocouEmail = email !== alvo.email;
    const revogar = trocouEmail || username !== alvo.username || !!senhaHash || body.ativo === false || body.ativo === 0;
    if (trocouEmail || senhaHash) {
      add("senha_hash", senhaHash ?? null);
      add("senha_provisoria", Number(!!senhaHash));
      add("tentativas_falhas", 0);
      add("bloqueado_ate", null);
    }
    if (!campos.length) return invalido("Nenhuma informação para atualizar.");
    if (revogar) campos.push("auth_revision=auth_revision+1");
    await execute("UPDATE usuarios SET " + campos.join(", ") + " WHERE id=?", [...valores, id]);
    if (revogar) await execute("DELETE FROM sessoes WHERE usuario_id=?", [id]);
    await auditar(req.usuario.id, "alterou_usuario", String(id), req.ip, execute);
    if (trocouEmail) await auditar(req.usuario.id, "alterou_email_corporativo", String(id), req.ip, execute);
    if (senhaHash) await auditar(req.usuario.id, "redefiniu_senha_interna", String(id), req.ip, execute);
    return { ok: true };
  });
  if (result.status) return res.status(result.status).json({ erro: result.erro });
  res.json(result);
}));

// Revogação explícita de todos os dispositivos sem alterar a senha ou permissões.
r.post("/api/admin/usuarios/:id/revogar-sessoes", requireAction("admin.pessoas","editar"), exigir("admin.usuarios"), wrap(async (req,res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ erro:"Identificador inválido." });
  await ensureAuthSchema();
  const result = await transaction(async execute => {
    const [alvo] = await execute("SELECT id FROM usuarios WHERE id=? FOR UPDATE", [id]);
    if (!alvo) return null;
    await execute("UPDATE usuarios SET auth_revision=auth_revision+1 WHERE id=?", [id]);
    const removidas = await execute("DELETE FROM sessoes WHERE usuario_id=?", [id]);
    await auditar(req.usuario.id,"revogou_sessoes",String(id),req.ip,execute);
    return { ok:true, sessoes:removidas.affectedRows };
  });
  if (!result) return res.status(404).json({ erro:"Colaborador não encontrado." });
  if (id === req.usuario.id) res.clearCookie(COOKIE,{path:BASE});
  res.json(result);
}));

r.delete("/api/admin/usuarios/:id",requireAction("admin.pessoas","excluir"), exigir("admin.usuarios"), wrap(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ erro: "Identificador inválido." });
  if (id === req.usuario.id) return res.status(400).json({ erro: "Você não pode excluir o próprio usuário." });
  const [alvo] = await q("SELECT id, email, perfil, ativo FROM usuarios WHERE id=?", [id]);
  if (!alvo) return res.status(404).json({ erro: "Colaborador não encontrado." });
  if (alvo.perfil === "admin" && alvo.ativo) {
    const [contagem] = await q("SELECT COUNT(*) total FROM usuarios WHERE perfil='admin' AND ativo=1");
    if (Number(contagem.total) <= 1) return res.status(400).json({ erro: "Não é possível excluir o último administrador ativo." });
  }
  await q("DELETE FROM usuarios WHERE id=?", [id]);
  await auditar(req.usuario.id, "excluiu_usuario", alvo.email, req.ip);
  res.json({ ok: true });
}));

r.get("/api/admin/ferramentas", exigir("admin.ferramentas"), wrap(async (_req, res) => {
  await garantirColunaImagemFerramentas();
  res.json({ ferramentas: await q("SELECT * FROM ferramentas ORDER BY categoria,nome"), regras: await q("SELECT * FROM ferramenta_acessos") });
}));
r.post("/api/admin/ferramentas", exigir("admin.ferramentas"), wrap(async (req, res) => {
  const { nome, descricao = null, url, imagem_url = null, categoria = "ferramentas", regras = [] } = req.body || {};
  if (!nome || String(nome).trim().length > 160 || !url || String(url).length > 500 || !/^(https:\/\/|\/)/.test(url))
    return res.status(400).json({ erro: "Informe nome e um link https:// ou /" });
  if (!["documentos","comunicados","treinamentos","ferramentas"].includes(categoria))
    return res.status(400).json({ erro: "Categoria inválida." });
  if (imagem_url != null && !/^\/colaborador\/api\/site\/midias\/\d+\/arquivo$/.test(imagem_url))
    return res.status(400).json({ erro: "Imagem inválida. Envie uma imagem pelo formulário." });

  let conexao;
  let etapa = "verificar estrutura da tabela ferramentas";
  const referencia = crypto.randomUUID().slice(0,8);
  try {
    await garantirColunaImagemFerramentas();
    etapa = "conectar ao banco";
    conexao = await pool.getConnection();
    await conexao.beginTransaction();

    etapa = "gravar ferramenta/documento";
    const [out] = await conexao.execute(
      "INSERT INTO ferramentas (nome, descricao, url, imagem_url, categoria) VALUES (?,?,?,?,?)",
      [String(nome).trim(), String(descricao || "").trim().slice(0,255) || null, url, imagem_url, categoria]
    );

    for (const g of (Array.isArray(regras) ? regras : [])) {
      const setorId = g.setor_id ? Number(g.setor_id) : null;
      const cargoId = g.cargo_id ? Number(g.cargo_id) : null;
      const perfil = PERFIS.includes(g.perfil) ? g.perfil : null;

      if (setorId !== null) {
        etapa = "validar setor selecionado";
        const [setoresEncontrados] = await conexao.execute("SELECT id FROM setores WHERE id=?", [setorId]);
        if (!setoresEncontrados.length) {
          const erro = new Error("O setor selecionado não existe mais. Atualize a página e tente novamente.");
          erro.code = "SETOR_INEXISTENTE";
          throw erro;
        }
      }
      if (cargoId !== null) {
        etapa = "validar cargo selecionado";
        const [cargosEncontrados] = await conexao.execute("SELECT id FROM cargos WHERE id=?", [cargoId]);
        if (!cargosEncontrados.length) {
          const erro = new Error("O cargo selecionado não existe mais. Atualize a página e tente novamente.");
          erro.code = "CARGO_INEXISTENTE";
          throw erro;
        }
      }

      etapa = "gravar permissões de acesso";
      await conexao.execute(
        "INSERT INTO ferramenta_acessos (ferramenta_id, setor_id, cargo_id, perfil) VALUES (?,?,?,?)",
        [out.insertId, setorId, cargoId, perfil]
      );
    }

    etapa = "registrar auditoria";
    await conexao.execute(
      "INSERT INTO auditoria (usuario_id, acao, detalhe, ip) VALUES (?,?,?,?)",
      [req.usuario.id ?? null, "criou_ferramenta", String(out.insertId) + ": " + String(nome), req.ip ?? null]
    );

    etapa = "confirmar cadastro";
    await conexao.commit();
    res.status(201).json({ ok: true, id: out.insertId });
  } catch (erro) {
    if (conexao) await conexao.rollback().catch(() => {});
    console.error("[ferramentas] Falha no cadastro", {
      referencia, etapa, code: erro?.code || null,
      message: erro?.message || String(erro), sqlMessage: erro?.sqlMessage || null
    });
    const mensagem = erro?.code === "ER_BAD_FIELD_ERROR"
      ? "A tabela do portal precisa de atualização."
      : erro?.code === "ER_NO_SUCH_TABLE"
        ? "Uma tabela necessária do portal não foi encontrada."
        : erro?.code === "ER_NO_REFERENCED_ROW_2"
          ? "O setor ou cargo selecionado não corresponde ao banco de dados. Atualize a página e tente novamente."
          : erro?.message || "Falha ao salvar o cadastro.";
    res.status(500).json({ erro: "Falha ao " + etapa + ": " + mensagem + " Referência: " + referencia, referencia, etapa, codigo: erro?.code || null });
  } finally {
    conexao?.release();
  }
}));
r.patch("/api/admin/ferramentas/:id", exigir("admin.ferramentas"), wrap(async (req,res) => {
  await garantirColunaImagemFerramentas();
  const id = Number(req.params.id);
  const {nome,descricao,url,categoria,imagem_url,regras} = req.body || {};
  if (!Number.isSafeInteger(id) || id<1 || typeof nome!=="string" || !nome.trim() || nome.trim().length>160 || typeof url!=="string" || url.length>500 || !/^(https:\/\/|\/(?!\/))/.test(url) || !["documentos","comunicados","treinamentos","ferramentas"].includes(categoria))
    return res.status(400).json({erro:"Confira nome, link e categoria."});
  if (imagem_url !== undefined && imagem_url !== null && !/^\/colaborador\/api\/site\/midias\/\d+\/arquivo$/.test(imagem_url)) return res.status(400).json({erro:"Imagem inválida."});
  if (regras !== undefined && (!Array.isArray(regras) || !regras.length || regras.some(g=>!g || typeof g!=="object" || [g.setor_id,g.cargo_id].some(v=>v && (!Number.isSafeInteger(Number(v)) || Number(v)<1)) || (g.perfil && !PERFIS.includes(g.perfil))))) return res.status(400).json({erro:"Permissões inválidas."});
  const cx=await pool.getConnection();
  try {
    await cx.beginTransaction();
    const [[item]]=await cx.execute("SELECT * FROM ferramentas WHERE id=? FOR UPDATE",[id]);
    if(!item){await cx.rollback();return res.status(404).json({erro:"Cadastro não encontrado."});}
    await cx.execute("UPDATE ferramentas SET nome=?,descricao=?,url=?,categoria=?,imagem_url=? WHERE id=?",[nome.trim(),String(descricao||"").trim().slice(0,255)||null,url,categoria,imagem_url===undefined?item.imagem_url:imagem_url,id]);
    if(regras!==undefined){
      await cx.execute("DELETE FROM ferramenta_acessos WHERE ferramenta_id=?",[id]);
      for(const g of regras) await cx.execute("INSERT INTO ferramenta_acessos (ferramenta_id,setor_id,cargo_id,perfil) VALUES (?,?,?,?)",[id,g.setor_id?Number(g.setor_id):null,g.cargo_id?Number(g.cargo_id):null,g.perfil||null]);
    }
    await cx.execute("INSERT INTO auditoria (usuario_id,acao,detalhe,ip) VALUES (?,?,?,?)",[req.usuario.id,"editou_ferramenta",String(id)+": "+nome,req.ip??null]);
    await cx.commit();res.json({ok:true});
  }catch(err){await cx.rollback();if(err.code==="ER_NO_REFERENCED_ROW_2")return res.status(400).json({erro:"Setor ou cargo inválido."});throw err;}finally{cx.release();}
}));
r.delete("/api/admin/ferramentas/:id", exigir("admin.ferramentas"), wrap(async (req, res) => {
  await garantirColunaImagemFerramentas();
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ erro: "Identificador inválido." });
  const [item] = await q("SELECT id,nome FROM ferramentas WHERE id=?", [id]);
  if (!item) return res.status(404).json({ erro: "Ferramenta ou documento não encontrado." });
  await q("DELETE FROM ferramentas WHERE id=?", [id]);
  await auditar(req.usuario.id, "excluiu_ferramenta", String(id) + ": " + item.nome, req.ip);
  res.json({ ok: true });
}));

r.get("/api/admin/auditoria", exigir("admin.auditoria"), wrap(async (req, res) => {
  res.json(await q(`SELECT a.acao, a.detalhe, a.ip, a.criado_em, u.email FROM auditoria a
    LEFT JOIN usuarios u ON u.id=a.usuario_id
    WHERE (? = 1 OR a.acao NOT IN ('anexou_documento_tarefa','excluiu_documento_tarefa'))
    ORDER BY a.id DESC LIMIT 200`, [req.usuario.perfil==="admin"?1:0]));
}));

r.use((err, req, res, _next) => {
  if (err?.code === "LIMIT_FILE_SIZE") return res.status(413).json({ erro: "O arquivo enviado deve ter no máximo 5 MB." });
  if (err?.message?.includes("currículo")) return res.status(400).json({ erro: err.message });
  if (err?.code === "ER_DUP_ENTRY") return res.status(409).json({ erro: "Registro já existe" });
  const referencia = crypto.randomUUID().slice(0,8);
  console.error("[portal] Erro não tratado", {
    referencia, method: req.method, path: req.originalUrl,
    code: err?.code || null, message: err?.message || String(err),
    sqlMessage: err?.sqlMessage || null, stack: err?.stack || null,
  });
  if (err?.code === "ER_BAD_FIELD_ERROR")
    return res.status(500).json({ erro: "A estrutura do banco está desatualizada. Referência: " + referencia, referencia });
  if (err?.code === "ER_NO_SUCH_TABLE")
    return res.status(500).json({ erro: "Uma tabela necessária não existe no banco. Referência: " + referencia, referencia });
  if (err?.code === "EACCES" || err?.code === "EPERM")
    return res.status(500).json({ erro: "O servidor não tem permissão para acessar a pasta de arquivos. Referência: " + referencia, referencia });
  if (err?.code === "ENOSPC")
    return res.status(507).json({ erro: "Não há espaço disponível no servidor. Referência: " + referencia, referencia });
  res.status(500).json({ erro: "Erro interno. Referência: " + referencia, referencia });
});

// Nitro pode entregar ao handler Node o caminho relativo ao padrão da rota
// (por exemplo, "/" ou "/portal.css"), enquanto o Express está montado em BASE.
// Normalize nos dois cenários: com ou sem o prefixo, sem duplicá-lo.
app.use((req, _res, next) => {
  const current = req.url || "/";
  const queryAt = current.indexOf("?");
  const pathname = queryAt < 0 ? current : current.slice(0, queryAt);
  const search = queryAt < 0 ? "" : current.slice(queryAt);
  if (pathname !== BASE && !pathname.startsWith(BASE + "/")) {
    req.url = `${BASE}${pathname.startsWith("/") ? pathname : `/${pathname}`}${search}`;
  }
  next();
});

// Health check sem dependência do banco, para validar o roteamento HTTP.
app.get(`${BASE}/health`, (_req, res) => {
  if(catalogoAplicado) res.set("X-Portal-Catalog-Version","20261212.1");
  res.status(200).json({ ok: true, service: "portal-colaborador" });
});

app.get(["/tv","/tv/"],tvEntry);
app.use(BASE, r);
if (process.env.DB_NAME && process.env.DB_USER) {
  setImmediate(() => instalarCatalogo().catch(e=>console.warn("[industrial] Cadastro inicial pendente",e.code||e.name)));
  setImmediate(() => importarBasePrivada().then(r => {
    if (r) console.info("[oficina] Cadastro de unidades", JSON.stringify(r));
  }).catch(e => console.warn("[oficina] Cadastro inicial pendente", e.code || e.name)));
  setImmediate(() => testeBaseLocal().then(t => {
    if (t) console.info("[erp-local] Conferência inicial", JSON.stringify({
      ok:t.ok, linhas:t.categorias.reduce((n,m)=>n+m.vinculados,0), documentos:t.documentos,
      escritaRevertida:t.escritaRevertida, homologacaoConferida:!!t.homologacao
    }));
  }).catch(e => console.warn("[erp-local] Conferência pendente", e.code || e.name)));
}
iniciarPedidosWorker();
if (process.env.DB_NAME && process.env.DB_USER) iniciarDemandas();
iniciarPedidosAutomaticos();
iniciarSincronizacao(chamarDigiSac);
export default app;


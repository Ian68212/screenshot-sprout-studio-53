import {mountNovoPonto} from "./rh-novo-ponto.js";
import {exportarCHP} from "./rh-chp-export.js";
import {listarModelosCHP,salvarModeloCHP,aplicarLoteCHP,listarRascunhosCHP,listarVinculosCHP,salvarVinculoCHP,sugerirModeloCHP} from "./rh-chp-modelos.js";
import {historicoCHP,salvarCHP,equipeCHP,dashboardCHP,evolucaoCHP} from "./rh-chp.js";
import {createHash} from "node:crypto";
import sharp from "sharp";
import bcrypt from "bcryptjs";
import {validarSenhaHostinger} from "./hostinger-auth.js";
import {contarPendenciasSst} from "./epi/pendencias.js";
import { fontesMarcacoes, listarFuncionariosSecullum, listarBatidasSecullum, calcularSecullum, listarJustificativasSecullum, listarAfastamentosSecullum, listarHorariosSecullum, enfileirar, sincronizarFila, estadoLocal, arquivarConflito, manuaisLocais, dadosEmissaoFolhas, dadosEmissaoIndividual } from "./rh-secullum-local.js";
import * as secullumOnline from "./secullum-client.js";
import { moduleLevel } from "./module-access.js";
import { relatorioOficial, somarDuracoes } from "./rh-ponto-relatorio.js";
import { pdfFolhaColaborador, viaFolhaColaborador, FOLHA_MODELO_VERSAO, TOLERANCIA_VISUAL_PADRAO, TOLERANCIA_VISUAL_MAXIMA, toleranciaVisualValida } from "./rh-ponto-folha.js";
import { avaliarPendencias, fontesRecentes, transicaoAutomatica, motivoAutomatico } from "./rh-ponto-pendencias.js";
import {moduleActions,requireAction} from "./module-actions.js";
import path from "node:path";
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import multer from "multer";
import { fileTypeFromBuffer } from "file-type";
import { exigir } from "./auth.js";
import { auditar, q, transaction } from "./db.js";
import { resolverAcessoRh } from "./menu-permissoes.js";
import { ensureProfilePhotoSchema } from "./profile-photo.js";
import { acoesDisponiveisRh, assuntosRh, dataRhValida, estadosRh, transicaoRh } from "./rh-politicas.js";
import { mountRhHolerites, viaHoleriteArquivo } from "./rh-holerites.js";

const router = Router();
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
let schema;
const tables = [
  `CREATE TABLE IF NOT EXISTS rp_rh_calculos_confirmados (
    inicio DATE NOT NULL, fim DATE NOT NULL, funcionario_id BIGINT NOT NULL,
    consultado_ms BIGINT NOT NULL, resultado JSON NOT NULL,
    PRIMARY KEY (inicio,fim,funcionario_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS rp_rh_pedidos (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    usuario_id INT NOT NULL,
    assunto VARCHAR(24) NOT NULL,
    status VARCHAR(24) NOT NULL,
    responsavel_id INT NULL,
    data_inicio DATE NULL,
    data_fim DATE NULL,
    horario TIME NULL,
    tipo_documento VARCHAR(120) NULL,
    versao INT UNSIGNED NOT NULL DEFAULT 1,
    versao_equipe INT UNSIGNED NOT NULL DEFAULT 0,
    versao_colaborador INT UNSIGNED NOT NULL DEFAULT 0,
    criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    atualizado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    excluido_em DATETIME NULL,
    INDEX rh_pedidos_usuario (usuario_id,id),
    INDEX rh_pedidos_status (status,id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS rp_rh_eventos (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    pedido_id BIGINT UNSIGNED NOT NULL,
    autor_id INT NOT NULL,
    acao VARCHAR(24) NOT NULL,
    origem ENUM('equipe','colaborador') NOT NULL,
    status VARCHAR(24) NOT NULL,
    mensagem TEXT NOT NULL,
    chave CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY rh_eventos_operacao (autor_id,chave),
    INDEX rh_eventos_pedido (pedido_id,id),
    FOREIGN KEY (pedido_id) REFERENCES rp_rh_pedidos(id) ON DELETE RESTRICT
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS rp_rh_arquivos (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    evento_id BIGINT UNSIGNED NULL,
    usuario_id INT NOT NULL,
    autor_id INT NOT NULL,
    chave CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
    titulo VARCHAR(160) NOT NULL,
    nome VARCHAR(200) NOT NULL,
    mime VARCHAR(50) NOT NULL,
    tamanho INT UNSIGNED NOT NULL,
    bytes MEDIUMBLOB NOT NULL,
    criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    lido_em DATETIME NULL,
    UNIQUE KEY rh_arquivos_operacao (autor_id,chave),
    INDEX rh_arquivos_usuario (usuario_id,evento_id,id),
    INDEX rh_arquivos_evento (evento_id),
    FOREIGN KEY (evento_id) REFERENCES rp_rh_eventos(id) ON DELETE RESTRICT
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS rp_rh_leituras (
    pedido_id BIGINT UNSIGNED NOT NULL,
    usuario_id INT NOT NULL,
    visao ENUM('equipe','colaborador') NOT NULL,
    versao INT UNSIGNED NOT NULL,
    PRIMARY KEY (pedido_id,usuario_id,visao),
    FOREIGN KEY (pedido_id) REFERENCES rp_rh_pedidos(id) ON DELETE RESTRICT
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
];

function garantirTabelas() {
  schema ??= (async () => {
    for (const sql of tables) await q(sql);
    const [coluna] = await q("SHOW COLUMNS FROM rp_rh_pedidos LIKE 'excluido_em'");
    if (!coluna) {
      try {
        await q("ALTER TABLE rp_rh_pedidos ADD COLUMN excluido_em DATETIME NULL");
      } catch (error) {
        if (error.code !== "ER_DUP_FIELDNAME") throw error;
      }
    }
  })().catch(error => { schema = null; throw error; });
  return schema;
}

class ErroRh extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { files: 1, fileSize: 5 * 1024 * 1024, fields: 12, fieldSize: 8500, parts: 14 },
}).single("arquivo");
const limiteEscrita = rateLimit({ windowMs: 60000, limit: 25, standardHeaders: true, legacyHeaders: false,
  keyGenerator: req => String(req.usuario.id),
  message: { erro: "Aguarde um minuto antes de enviar novamente." },
});
const extensoes = new Set(["pdf", "jpg", "png", "webp"]);

const limpar = valor => typeof valor === "string" ? valor.trim() : "";
const protocolo = id => `RH-${String(id).padStart(4, "0")}`;
const formatarPedido = ({ id, nao_lido, ...pedido }) => ({ id, protocolo: protocolo(id), nao_lido: Boolean(nao_lido), ...pedido });
const equipe = (req, origem) => {
  const gerenciar = origem === "equipe";
  if (gerenciar && !req.acessoRh.equipe) throw new ErroRh(403, "Acesso exclusivo à equipe de RH.");
  if (!gerenciar && !req.acessoRh.pessoal) throw new ErroRh(403, "Meu RH indisponível para este perfil.");
  return gerenciar;
};
const exigirEquipe = (req, _res, next) => {
  if (!req.acessoRh.equipe) return next(new ErroRh(403, "Acesso exclusivo à equipe de RH."));
  next();
};

function identificador(valor) {
  const id = Number(valor);
  if (typeof valor !== "string" && typeof valor !== "number" ||
      !/^\d+$/.test(String(valor)) || !Number.isSafeInteger(id) || id < 1) {
    throw new ErroRh(400, "Identificador inválido.");
  }
  return id;
}

function chaveOperacao(valor) {
  const chave = limpar(valor).toLowerCase();
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(chave)) {
    throw new ErroRh(400, "Identificador da operação inválido.");
  }
  return chave;
}

async function conferirArquivo(file) {
  if (!file) return null;
  const tipo = await fileTypeFromBuffer(file.buffer).catch(() => null);
  if (!tipo || !extensoes.has(tipo.ext)) throw new ErroRh(400, "Envie um PDF ou uma imagem JPG, PNG ou WebP válida.");
  const base = path.basename(file.originalname.replace(/\\/g, "/")).replace(/[\x00-\x1f\x7f]/g, "").slice(0, 190);
  return { nome: base || `documento.${tipo.ext}`, mime: tipo.mime, buffer: file.buffer };
}

function detalhesIniciais(body, assunto, abertoPeloRh, arquivo) {
  const { data_inicio: data, data_fim: fim, horario } = body;
  const tipo = limpar(body.tipo_documento);
  const mensagem = limpar(body.mensagem);
  if (mensagem.length > 2000 || tipo.length > 120) throw new ErroRh(400, "Reduza o tamanho do texto informado.");
  if (abertoPeloRh || !["atestado", "ponto", "documento"].includes(assunto)) {
    if (!mensagem) throw new ErroRh(400, "Descreva a solicitação.");
  }
  if (!abertoPeloRh && ["atestado", "documento"].includes(assunto) && !arquivo) {
    throw new ErroRh(400, "Anexe o documento para enviar a solicitação.");
  }
  if (assunto === "ponto" && !abertoPeloRh) {
    if (!dataRhValida(data) || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(horario || "") || !mensagem) {
      throw new ErroRh(400, "Informe a data, o horário correto e o motivo do ajuste.");
    }
    return [data, null, horario, null, mensagem];
  }
  if (assunto === "atestado" && !abertoPeloRh) {
    if (!dataRhValida(data) || fim && (!dataRhValida(fim) || fim < data)) throw new ErroRh(400, "Confira o período informado.");
    return [data, fim || null, null, null, mensagem];
  }
  if (assunto === "documento" && !abertoPeloRh && !tipo) throw new ErroRh(400, "Informe o tipo de documento.");
  return [null, null, null, assunto === "documento" ? tipo || null : null, mensagem];
}

function visao(req, origem) {
  const gerenciar = equipe(req, origem);
  const campo = gerenciar ? "versao_equipe" : "versao_colaborador";
  const nome = gerenciar ? "equipe" : "colaborador";
  return { gerenciar, campo, nome };
}

const pedidoAtivo = "p.excluido_em IS NULL";
const escopoPedido = gerenciar => gerenciar ? pedidoAtivo : `${pedidoAtivo} AND p.usuario_id=?`;
const juntarLeituras = "LEFT JOIN rp_rh_leituras l ON l.pedido_id=p.id AND l.usuario_id=? AND l.visao=?";
const campoNaoLido = campo => `(p.${campo}>COALESCE(l.versao,0))`;
const totalNaoLido = campo => `COALESCE(SUM(${pedidoAtivo} AND ${campoNaoLido(campo)}),0)`;
const camposPedido = `p.id,p.usuario_id,p.assunto,p.status,p.responsavel_id,p.versao,UNIX_TIMESTAMP(p.criado_em) AS criado_em,UNIX_TIMESTAMP(p.atualizado_em) AS atualizado_em,
  COALESCE(u.nome,'Colaborador removido') AS colaborador, r.nome AS responsavel`;
const juntarPessoas = "LEFT JOIN usuarios u ON u.id=p.usuario_id LEFT JOIN usuarios r ON r.id=p.responsavel_id";
const fotoColaborador = ", u.foto_url AS colaborador_foto_url";
// Ler ou assumir o protocolo não substitui a resposta ao último envio do colaborador.
const pendenciaResposta = `(p.status IN ('recebido','em_analise') AND (
  SELECT e.origem FROM rp_rh_eventos e
  WHERE e.pedido_id=p.id AND e.acao<>'assumir'
  ORDER BY e.id DESC LIMIT 1
)='colaborador')`;

async function adicionarArquivo(execute, { arquivo, usuario, autor, evento = null, titulo = arquivo.nome, chave = null }) {
  const result = await execute(`INSERT INTO rp_rh_arquivos
    (evento_id,usuario_id,autor_id,chave,titulo,nome,mime,tamanho,bytes) VALUES (?,?,?,?,?,?,?,?,?)`,
  [evento, usuario, autor, chave, titulo, arquivo.nome, arquivo.mime, arquivo.buffer.length, arquivo.buffer]);
  return result.insertId;
}

async function salvarEvento(execute, { id, autor, acao, origem, status, mensagem, chave, arquivo, usuario }) {
  const result = await execute(`INSERT INTO rp_rh_eventos (pedido_id,autor_id,acao,origem,status,mensagem,chave)
    VALUES (?,?,?,?,?,?,?)`, [id, autor, acao, origem, status, mensagem, chave]);
  if (arquivo) await adicionarArquivo(execute, { arquivo, usuario, autor, evento: result.insertId });
}

// Encaminha cópias de um mesmo envio ao protocolo já gravado, inclusive em requisições simultâneas.
async function gravarPedido(autor, chave, gravar) {
  const existente = async () => (await q("SELECT pedido_id FROM rp_rh_eventos WHERE autor_id=? AND chave=?", [autor, chave]))[0];
  const anterior = await existente();
  if (anterior) return anterior.pedido_id;
  try {
    return await transaction(gravar);
  } catch (error) {
    if (error.code !== "ER_DUP_ENTRY") throw error;
    const salvo = await existente();
    if (!salvo) throw error;
    return salvo.pedido_id;
  }
}

router.use(exigir("painel"));
router.use((req, res, next) => {
  res.set("Cache-Control", "no-store, private");
  resolverAcessoRh(req.usuario).then(access => {
    if (!access.pessoal && !access.equipe) return next(new ErroRh(403, "Acesso ao RH indisponível para este perfil."));
    req.acessoRh = access;
    return garantirTabelas().then(() => next());
  }).catch(next);
});

// Self-service: identity comes exclusively from the authenticated session.
const cadastroFields={nome_social:150,cep:10,logradouro:200,numero:20,complemento:100,bairro:100,cidade:100,uf:2,celular:30,email_pessoal:254};
let cadastroSchema;
function initCadastro(){return cadastroSchema??=(async()=>{
 await q("CREATE TABLE IF NOT EXISTS rp_prontuarios (usuario_id INT NOT NULL PRIMARY KEY,dados JSON NOT NULL,revisao INT UNSIGNED NOT NULL DEFAULT 1,atualizado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP)");
 await q("CREATE TABLE IF NOT EXISTS rp_rh_cadastro_alteracoes (pedido_id BIGINT UNSIGNED PRIMARY KEY,alteracoes JSON NOT NULL,aprovadas JSON NULL,aprovador INT NULL,aplicado_em DATETIME NULL)");
})().catch(e=>{cadastroSchema=null;throw e;});}
const parseJson=v=>typeof v==="string"?JSON.parse(v):v;
router.get("/meu-cadastro",wrap(async(req,res)=>{
 equipe(req,"colaborador");
 const [u]=await q("SELECT id,nome,email FROM usuarios WHERE id=? AND ativo=1",[req.usuario.id]);if(!u)throw new ErroRh(404,"Cadastro indisponível.");
 const exists=(await q("SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='rp_prontuarios'")).length>0;
 const [p]=exists?await q("SELECT dados FROM rp_prontuarios WHERE usuario_id=?",[u.id]):[];
 const raw=typeof p?.dados==="string"?JSON.parse(p.dados):p?.dados||{};
 const fields=["nome_social","cep","logradouro","numero","complemento","bairro","cidade","uf","celular","email_pessoal"];
 const dados=Object.fromEntries(fields.map(k=>[k,typeof raw[k]==="string"?raw[k]:""]));
 await auditar(req.usuario.id,"rh_consultou_proprio_cadastro",String(u.id),req.ip);
 res.json({nome:u.nome,email_corporativo:u.email,dados});
}));
router.get("/configuracao", (req, res) => res.json({ ...req.acessoRh, assuntos: assuntosRh, estados: estadosRh }));

router.get("/solicitacoes", wrap(async (req, res) => {
  const { gerenciar, campo, nome } = visao(req, req.query.visao);
  if (gerenciar) await ensureProfilePhotoSchema();
  const where = [escopoPedido(gerenciar)];
  const params = gerenciar ? [] : [req.usuario.id];
  if (gerenciar && req.query.pendentes === "1") where.push(pendenciaResposta);
  const busca = limpar(req.query.busca).slice(0, 160);
  if (busca) {
    const termo = busca.replace(/[!%_]/g, "!$&");
    where.push("(u.nome LIKE ? ESCAPE '!' OR CAST(p.id AS CHAR)=?)");
    params.push(`%${termo}%`, busca.replace(/^RH-/i, "").replace(/^0+(?=\d)/, ""));
  }
  if (Object.hasOwn(assuntosRh, req.query.assunto)) {
    where.push("p.assunto=?");
    params.push(req.query.assunto);
  }
  if (Object.hasOwn(estadosRh, req.query.status)) {
    where.push("p.status=?");
    params.push(req.query.status);
  }
  const pagina = req.query.pagina === undefined ? 1 : identificador(req.query.pagina);
  if (pagina > 1000000) throw new ErroRh(400, "Página inválida.");
  const [rows, totals] = await Promise.all([
    q(`SELECT ${camposPedido}, ${campoNaoLido(campo)} AS nao_lido${gerenciar ? `${fotoColaborador}, ${pendenciaResposta} AS pendente_resposta` : ""}
      FROM rp_rh_pedidos p ${juntarPessoas} ${juntarLeituras}
      WHERE ${where.join(" AND ")} ORDER BY p.atualizado_em DESC,p.id DESC LIMIT 26 OFFSET ?`,
    [req.usuario.id, nome, ...params, (pagina - 1) * 25]),
    gerenciar ? q(`SELECT p.status,COUNT(*) AS total FROM rp_rh_pedidos p WHERE ${pedidoAtivo} GROUP BY p.status`) : [],
  ]);
  res.json({ itens: rows.slice(0, 25).map(formatarPedido), proxima: rows.length > 25,
    totais: Object.fromEntries(totals.map(({ status, total }) => [status, Number(total)])) });
}));

router.get("/solicitacoes/:id", wrap(async (req, res) => {
  const id = identificador(req.params.id);
  const { gerenciar, campo, nome } = visao(req, req.query.visao);
  if (gerenciar) await ensureProfilePhotoSchema();
  const [pedido] = await q(`SELECT ${camposPedido}, ${campoNaoLido(campo)} AS nao_lido${gerenciar ? fotoColaborador : ""},
    DATE_FORMAT(p.data_inicio,'%Y-%m-%d') AS data_inicio,DATE_FORMAT(p.data_fim,'%Y-%m-%d') AS data_fim,
    TIME_FORMAT(p.horario,'%H:%i') AS horario,p.tipo_documento
    FROM rp_rh_pedidos p ${juntarPessoas} ${juntarLeituras} WHERE p.id=? AND ${escopoPedido(gerenciar)}`,
  [req.usuario.id, nome, id, ...(gerenciar ? [] : [req.usuario.id])]);
  if (!pedido) throw new ErroRh(404, "Solicitação não encontrada.");
  const eventos = await q(`SELECT e.id,e.acao,e.origem,e.status,e.mensagem,UNIX_TIMESTAMP(e.criado_em) AS criado_em,
    COALESCE(u.nome,'Usuário removido') AS autor,a.id AS arquivo_id,a.nome AS arquivo_nome
    FROM rp_rh_eventos e LEFT JOIN usuarios u ON u.id=e.autor_id
    LEFT JOIN rp_rh_arquivos a ON a.evento_id=e.id WHERE e.pedido_id=? ORDER BY e.id`, [id]);
  await auditar(req.usuario.id, "rh_consultou_solicitacao", protocolo(id), req.ip);
  let cadastro=null;
  if(pedido.assunto==="cadastro"){await initCadastro();const [row]=await q("SELECT alteracoes,aprovadas,aplicado_em FROM rp_rh_cadastro_alteracoes WHERE pedido_id=?",[id]);if(row)cadastro={alteracoes:parseJson(row.alteracoes),aprovadas:parseJson(row.aprovadas),aplicado_em:row.aplicado_em};}
  res.json({ ...formatarPedido(pedido), eventos,cadastro, acoes: acoesDisponiveisRh(pedido, gerenciar) });
}));

router.post("/solicitacoes",requireAction("rh","criar"), limiteEscrita, upload, wrap(async (req, res) => {
  const body = req.body || {};
  const gerenciar = equipe(req, body.visao);
  const autor = req.usuario.id;
  const usuario = gerenciar ? identificador(body.usuario_id) : autor;
  const chave = chaveOperacao(body.chave);
  const assunto = limpar(body.assunto);
  if (!Object.hasOwn(assuntosRh, assunto) || gerenciar && !["atestado", "documento"].includes(assunto)) {
    throw new ErroRh(400, "Selecione um assunto válido.");
  }
  const arquivo = await conferirArquivo(req.file);
  const [data, fim, horario, tipo, mensagem] = detalhesIniciais(body, assunto, gerenciar, arquivo);
  let propostas=null;
  if(assunto==="cadastro"&&body.alteracoes){
    try{propostas=JSON.parse(body.alteracoes);}catch{throw new ErroRh(400,"Alterações inválidas.");}
    if(!propostas||typeof propostas!=="object"||Array.isArray(propostas)||!Object.keys(propostas).length||Object.entries(propostas).some(([k,v])=>!Object.hasOwn(cadastroFields,k)||typeof v!=="string"||v.length>cadastroFields[k]))throw new ErroRh(400,"Campos inválidos.");
    await initCadastro();
  }
  const status = gerenciar ? "aguardando" : "recebido";
  const id = await gravarPedido(autor, chave, async execute => {
    if (gerenciar) {
      const [pessoa] = await execute("SELECT id FROM usuarios WHERE id=? AND ativo=1 FOR UPDATE", [usuario]);
      if (!pessoa) throw new ErroRh(404, "Colaborador ativo não encontrado.");
    }
    const result = await execute(`INSERT INTO rp_rh_pedidos
      (usuario_id,assunto,status,responsavel_id,data_inicio,data_fim,horario,tipo_documento,versao_equipe,versao_colaborador)
      VALUES (?,?,?,?,?,?,?,?,?,?)`, [usuario, assunto, status, gerenciar ? autor : null, data, fim, horario, tipo, gerenciar ? 0 : 1, gerenciar ? 1 : 0]);
    if(propostas){
      await execute("SELECT id FROM usuarios WHERE id=? FOR UPDATE",[usuario]);
      const [p]=await execute("SELECT dados FROM rp_prontuarios WHERE usuario_id=? FOR UPDATE",[usuario]);
      const atual=parseJson(p?.dados)||{};
      const changes=Object.fromEntries(Object.entries(propostas).filter(([k,v])=>(atual[k]||"")!==v.trim()).map(([k,v])=>[k,{anterior:atual[k]||"",novo:v.trim()}]));
      if(!Object.keys(changes).length)throw new ErroRh(400,"Nenhuma alteração encontrada.");
      await execute("INSERT INTO rp_rh_cadastro_alteracoes(pedido_id,alteracoes) VALUES(?,?)",[result.insertId,JSON.stringify(changes)]);
    }
    await salvarEvento(execute, { id: result.insertId, autor, acao: gerenciar ? "solicitado_pelo_rh" : "enviado",
      origem: gerenciar ? "equipe" : "colaborador", status, mensagem, chave, arquivo, usuario });
    await auditar(autor, "rh_abriu_solicitacao", protocolo(result.insertId), req.ip, execute);
    return result.insertId;
  });
  res.status(201).json({ id, protocolo: protocolo(id) });
}));

router.post("/solicitacoes/:id/respostas",requireAction("rh.gerenciar","editar"), limiteEscrita, upload, wrap(async (req, res) => {
  const id = identificador(req.params.id);
  const body = req.body || {};
  const { gerenciar, nome } = visao(req, body.visao);
  const autor = req.usuario.id;
  const acao = limpar(body.acao);
  const chave = chaveOperacao(body.chave);
  const versao = identificador(body.versao);
  const mensagem = limpar(body.mensagem);
  const arquivo = await conferirArquivo(req.file);
  if (mensagem.length > 2000 || gerenciar && !mensagem && !["assumir", "validar"].includes(acao) || !gerenciar && !mensagem && !arquivo) {
    throw new ErroRh(400, "Informe a resposta ou o complemento solicitado (até 2.000 caracteres).");
  }
  if(gerenciar&&acao==="validar")await initCadastro();
  const registrado = await gravarPedido(autor, chave, async execute => {
    const [pedido] = await execute(`SELECT p.id,p.usuario_id,p.status,p.assunto,p.responsavel_id,p.versao,p.data_inicio
      FROM rp_rh_pedidos p WHERE p.id=? AND ${escopoPedido(gerenciar)} FOR UPDATE`,
    [id, ...(gerenciar ? [] : [autor])]);
    if (!pedido) throw new ErroRh(404, "Solicitação não encontrada.");
    const [copia] = await execute("SELECT pedido_id FROM rp_rh_eventos WHERE autor_id=? AND chave=?", [autor, chave]);
    if (copia) return copia.pedido_id;
    if (pedido.versao !== versao) throw new ErroRh(409, "O pedido foi atualizado. Abra o protocolo novamente para continuar.");
    const status = transicaoRh(pedido.status, acao, gerenciar);
    if (!status) throw new ErroRh(409, "Esta ação não está disponível para o estado atual da solicitação.");
    if (!gerenciar && !arquivo && ["atestado", "documento"].includes(pedido.assunto)) {
      const [anexo] = await execute(`SELECT a.id FROM rp_rh_arquivos a JOIN rp_rh_eventos e ON e.id=a.evento_id
        WHERE e.pedido_id=? AND e.origem='colaborador' LIMIT 1`, [id]);
      if (!anexo) throw new ErroRh(400, "Anexe o documento solicitado.");
    }
    let data = null, fim = null;
    if (!gerenciar && pedido.assunto === "atestado" && !pedido.data_inicio) {
      data = body.data_inicio;
      fim = body.data_fim || null;
      if (!dataRhValida(data) || fim && (!dataRhValida(fim) || fim < data)) throw new ErroRh(400, "Confira o período informado.");
    }
    if(gerenciar&&acao==="validar"&&pedido.assunto==="cadastro"){
      const [row]=await execute("SELECT alteracoes,aplicado_em FROM rp_rh_cadastro_alteracoes WHERE pedido_id=? FOR UPDATE",[id]);
      if(row){
        if(req.usuario.perfil!=="admin")throw new ErroRh(403,"Aplicação cadastral exclusiva de administradores nesta etapa.");
        let keys;try{keys=JSON.parse(body.campos_aprovados||"null");}catch{}
        const changes=parseJson(row.alteracoes);
        if(row.aplicado_em||!Array.isArray(keys)||!keys.length||new Set(keys).size!==keys.length||keys.some(k=>!Object.hasOwn(changes,k)||!Object.hasOwn(cadastroFields,k)))throw new ErroRh(400,"Selecione os campos a aprovar.");
        await execute("SELECT id FROM usuarios WHERE id=? FOR UPDATE",[pedido.usuario_id]);
        const [p]=await execute("SELECT dados FROM rp_prontuarios WHERE usuario_id=? FOR UPDATE",[pedido.usuario_id]);const atual=parseJson(p?.dados)||{};
        for(const k of keys){if((atual[k]||"")!==changes[k].anterior)throw new ErroRh(409,"Cadastro alterado desde a solicitação. Solicite uma nova atualização.");atual[k]=changes[k].novo;}
        await execute("INSERT INTO rp_prontuarios(usuario_id,dados) VALUES(?,?) ON DUPLICATE KEY UPDATE dados=VALUES(dados),revisao=revisao+1",[pedido.usuario_id,JSON.stringify(atual)]);
        await execute("UPDATE rp_rh_cadastro_alteracoes SET aprovadas=?,aprovador=?,aplicado_em=NOW() WHERE pedido_id=?",[JSON.stringify(keys),autor,id]);
        await auditar(autor,"rh_cadastro_aplicado",protocolo(id),req.ip,execute);
      }
    }
    const responsavel = gerenciar && (acao === "assumir" || !pedido.responsavel_id) ? autor : pedido.responsavel_id;
    if (acao === "assumir" && responsavel === pedido.responsavel_id && status === pedido.status) return id;
    const campo = gerenciar ? "versao_colaborador" : "versao_equipe";
    const novaVersao = pedido.versao + 1;
    await execute(`UPDATE rp_rh_pedidos SET status=?,responsavel_id=?,versao=?,${campo}=?,data_inicio=COALESCE(?,data_inicio),data_fim=COALESCE(?,data_fim),atualizado_em=NOW() WHERE id=?`,
      [status, responsavel, novaVersao, novaVersao, data, fim, id]);
    await salvarEvento(execute, { id, autor, acao, origem: nome, status, mensagem, chave, arquivo, usuario: pedido.usuario_id });
    await auditar(autor, "rh_atualizou_solicitacao", `${protocolo(id)} ${acao}`, req.ip, execute);
    return id;
  });
  if (Number(registrado) !== id) throw new ErroRh(409, "Identificador já utilizado em outro pedido.");
  res.json({ ok: true });
}));

router.post("/solicitacoes/:id/excluir",requireAction("rh.gerenciar","excluir"), exigirEquipe, limiteEscrita, wrap(async (req, res) => {
  const id = identificador(req.params.id);
  const versao = identificador(req.body?.versao);
  await transaction(async execute => {
    const [pedido] = await execute("SELECT versao,excluido_em FROM rp_rh_pedidos WHERE id=? FOR UPDATE", [id]);
    if (!pedido) throw new ErroRh(404, "Solicitação não encontrada.");
    if (pedido.excluido_em) return;
    if (pedido.versao !== versao) throw new ErroRh(409, "O pedido foi atualizado. Abra o protocolo novamente antes de excluir.");
    const novaVersao = pedido.versao + 1;
    await execute("UPDATE rp_rh_pedidos SET excluido_em=NOW(),versao=?,versao_colaborador=? WHERE id=?",
      [novaVersao, novaVersao, id]);
    await auditar(req.usuario.id, "rh_excluiu_solicitacao", protocolo(id), req.ip, execute);
  });
  res.json({ ok: true });
}));

router.get("/notificacoes", wrap(async (req, res) => {
  const usuario = req.usuario.id;
  const [[proprias], [externas], [arquivos], [pendentes], seguranca, folhas] = await Promise.all([
    // Inclui a revisão de protocolos excluídos para atualizar listas já abertas no Meu RH.
    req.acessoRh.pessoal ? q(`SELECT ${totalNaoLido("versao_colaborador")} AS total,
      COALESCE(SUM(p.versao_colaborador),0) AS revisao FROM rp_rh_pedidos p ${juntarLeituras}
      WHERE p.usuario_id=?`, [usuario, "colaborador", usuario]) : [],
    req.acessoRh.equipe ? q(`SELECT ${totalNaoLido("versao_equipe")} AS total,
      COALESCE(SUM(p.excluido_em IS NOT NULL),0) AS exclusoes
      FROM rp_rh_pedidos p ${juntarLeituras}`, [usuario, "equipe"]) : [],
    req.acessoRh.pessoal ? q("SELECT COUNT(*) AS total FROM rp_rh_arquivos WHERE usuario_id=? AND evento_id IS NULL AND lido_em IS NULL", [usuario]) : [],
    req.acessoRh.equipe ? q(`SELECT COUNT(*) AS total FROM rp_rh_pedidos p WHERE ${pedidoAtivo} AND ${pendenciaResposta}`) : [],
    req.acessoRh.pessoal ? contarPendenciasSst(usuario) : 0,
    req.acessoRh.pessoal ? initFolhas().then(()=>q("SELECT COUNT(*) total FROM rp_rh_folhas_assinatura WHERE usuario_id=? AND assinado_em IS NULL",[usuario])).then(rows=>Number(rows[0]?.total||0)) : 0,
  ]);
  res.json({ seguranca, folhas, minhas: Number(proprias?.total || 0), minhas_revisao: String(proprias?.revisao ?? 0),
    equipe: Number(externas?.total || 0), equipe_exclusoes: Number(externas?.exclusoes || 0),
    documentos: Number(arquivos?.total || 0), pendentes: Number(pendentes?.total || 0) });
}));

router.post("/solicitacoes/:id/leitura", wrap(async (req, res) => {
  const id = identificador(req.params.id);
  const versao = identificador(req.body?.versao);
  const { gerenciar, nome } = visao(req, req.body?.visao);
  await q(`INSERT INTO rp_rh_leituras (pedido_id,usuario_id,visao,versao)
    SELECT p.id,?,?,LEAST(p.versao,?) FROM rp_rh_pedidos p WHERE p.id=? AND ${escopoPedido(gerenciar)}
    ON DUPLICATE KEY UPDATE versao=GREATEST(rp_rh_leituras.versao,VALUES(versao))`,
  [req.usuario.id, nome, versao, id, ...(gerenciar ? [] : [req.usuario.id])]);
  res.json({ ok: true });
}));

router.get("/colaboradores", exigirEquipe, wrap(async (_req, res) => {
  res.json(await q("SELECT id,nome FROM usuarios WHERE ativo=1 ORDER BY nome,id"));
}));

router.get("/documentos", wrap(async (req, res) => {
  const gerenciar = equipe(req, req.query.visao);
  if (gerenciar) await ensureProfilePhotoSchema();
  const pagina = req.query.pagina === undefined ? 1 : identificador(req.query.pagina);
  if (pagina > 1000000) throw new ErroRh(400, "Página inválida.");
  const dono = gerenciar ? (req.query.usuario_id ? identificador(req.query.usuario_id) : null) : req.usuario.id;
  const rows = await q(`SELECT a.id,a.titulo,a.nome,a.tamanho,UNIX_TIMESTAMP(a.criado_em) AS criado_em,a.lido_em,
    COALESCE(u.nome,'Colaborador removido') AS colaborador${gerenciar ? fotoColaborador : ""}
    FROM rp_rh_arquivos a LEFT JOIN usuarios u ON u.id=a.usuario_id
    WHERE a.evento_id IS NULL ${dono ? "AND a.usuario_id=?" : ""} ORDER BY a.id DESC LIMIT 26 OFFSET ?`,
  [...(dono ? [dono] : []), (pagina - 1) * 25]);
  res.json({ itens: rows.slice(0, 25), proxima: rows.length > 25 });
}));

router.post("/documentos",requireAction("rh.gerenciar","criar"), exigirEquipe, limiteEscrita, upload, wrap(async (req, res) => {
  const body = req.body || {};
  const usuario = identificador(body.usuario_id);
  const autor = req.usuario.id;
  const chave = chaveOperacao(body.chave);
  const titulo = limpar(body.titulo);
  const arquivo = await conferirArquivo(req.file);
  if (!arquivo || !titulo || titulo.length > 160) throw new ErroRh(400, "Informe um título e selecione o arquivo.");
  let id;
  try {
    id = await transaction(async execute => {
      const [pessoa] = await execute("SELECT id FROM usuarios WHERE id=? AND ativo=1 FOR UPDATE", [usuario]);
      if (!pessoa) throw new ErroRh(404, "Colaborador ativo não encontrado.");
      const novo = await adicionarArquivo(execute, { arquivo, usuario, autor, titulo, chave });
      await auditar(autor, "rh_publicou_documento", String(novo), req.ip, execute);
      return novo;
    });
  } catch (error) {
    if (error.code !== "ER_DUP_ENTRY") throw error;
    const [salvo] = await q("SELECT id FROM rp_rh_arquivos WHERE autor_id=? AND chave=?", [autor, chave]);
    if (!salvo) throw error;
    id = salvo.id;
  }
  res.status(201).json({ id });
}));

router.get("/arquivos/:id", wrap(async (req, res) => {
  const id = identificador(req.params.id);
  const [arquivo] = await q(`SELECT a.id,a.evento_id,a.usuario_id,a.nome,a.mime,a.bytes
    FROM rp_rh_arquivos a LEFT JOIN rp_rh_eventos e ON e.id=a.evento_id
    LEFT JOIN rp_rh_pedidos p ON p.id=e.pedido_id
    WHERE a.id=? AND (a.usuario_id=? OR ?=1) AND (a.evento_id IS NULL OR (p.id IS NOT NULL AND ${pedidoAtivo}))`,
  [id, req.usuario.id, Number(req.acessoRh.equipe)]);
  if (!arquivo) throw new ErroRh(404, "Arquivo não encontrado.");
  if (!arquivo.evento_id && arquivo.usuario_id === req.usuario.id) {
    await q("UPDATE rp_rh_arquivos SET lido_em=NOW() WHERE id=? AND lido_em IS NULL", [id]);
  }
  await auditar(req.usuario.id, "rh_baixou_arquivo", String(id), req.ip);
  if(arquivo.nome.startsWith("holerite-original-")&&!req.acessoRh.equipe)throw new ErroRh(403,"O arquivo original é exclusivo da Central de RH.");
  const holerite=!arquivo.evento_id&&arquivo.mime==="application/pdf"&&arquivo.nome.startsWith("holerite-rodrinox-");
  const viaAtual=holerite ? await viaHoleriteArquivo(id,arquivo.usuario_id) : null;
  if(holerite&&!viaAtual)throw new ErroRh(409,"Holerite em conferência pela Central de RH.");
  if(viaAtual)res.set("Cache-Control","private, no-store");
  res.attachment(arquivo.nome).type(arquivo.mime).send(viaAtual||arquivo.bytes);
}));


let schemaProtocolos;
function initProtocolos(){
 return schemaProtocolos??=q("CREATE TABLE IF NOT EXISTS rp_rh_atestado_protocolo (chave CHAR(36) PRIMARY KEY, pedido_id BIGINT UNSIGNED NOT NULL, autor_id INT NOT NULL, criado_em DATETIME DEFAULT CURRENT_TIMESTAMP, INDEX(pedido_id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4").catch(e=>{schemaProtocolos=null;throw e;});
}
const pedidosParaPonto=` FROM rp_rh_pedidos p JOIN rp_rh_ponto_vinculos v ON v.usuario_id=p.usuario_id
 WHERE v.secullum_id=? AND p.excluido_em IS NULL`;
async function vincularProtocolo(exec,sid,pedido,chave,autor){
 const [permitido]=await exec("SELECT p.id"+pedidosParaPonto+" AND p.id=? FOR UPDATE",[sid,pedido]);
 if(!permitido)throw new ErroRh(409,"Selecione um protocolo ativo do colaborador vinculado à Secullum.");
 // A linha do pedido permanece bloqueada até o commit. A leitura atual inclui vínculos recém-confirmados.
 const [utilizado]=await exec("SELECT chave FROM rp_rh_atestado_protocolo WHERE pedido_id=? LIMIT 1 FOR UPDATE",[pedido]);
 if(utilizado)throw new ErroRh(409,"Este protocolo já foi vinculado a outro lançamento. Reabra a seleção.");
 await exec("INSERT INTO rp_rh_atestado_protocolo(chave,pedido_id,autor_id) VALUES (?,?,?)",[chave,pedido,autor]);
}
router.get(["/ponto/protocolos","/ponto/protocolos-atestado"],exigirEquipe,wrap(async(req,res)=>{
 const sid=identificador(req.query.funcionario),dia=req.query.dia;
 if(!dataRhValida(dia))throw new ErroRh(400,"Data inválida.");
 await Promise.all([initPonto(),initProtocolos()]);
 const rows=await q("SELECT p.id,p.assunto,p.status"+pedidosParaPonto+" AND NOT EXISTS (SELECT 1 FROM rp_rh_atestado_protocolo l WHERE l.pedido_id=p.id) ORDER BY p.id DESC",[sid]);
 res.set("Cache-Control","private, no-store");
 res.json({itens:rows.map(r=>({id:r.id,protocolo:protocolo(r.id),assunto:assuntosRh[r.assunto],status:estadosRh[r.status]}))});
}));
router.post(["/ponto/vincular-justificativa","/ponto/vincular-atestado"],exigirEquipe,requireAction("rh.gerenciar","editar"),limiteEscrita,wrap(async(req,res)=>{
 const {dia,grupo,codigo}=req.body,sid=identificador(req.body.funcionario),pedido=identificador(req.body.pedido);
 if(!dataRhValida(dia)||!Number.isInteger(grupo)||grupo<1||grupo>5||(typeof codigo!=="string"||!codigo.trim()||codigo.length>7))throw new ErroRh(400,"Selecione uma justificativa.");
 const row=(await listarBatidasSecullum(dia,dia)).find(b=>Number(b.FuncionarioId)===sid);
 if(!row||![row["Entrada"+grupo],row["Saida"+grupo]].includes(codigo))throw new ErroRh(409,"O ponto mudou. Consulte novamente.");
 await initProtocolos();
 await transaction(async exec=>{
   const [j]=await exec("SELECT chave,codigo,estado FROM rp_rh_ponto_justificativas WHERE secullum_id=? AND dia=? AND grupo=? ORDER BY criado_em DESC,chave DESC LIMIT 1 FOR UPDATE",[sid,dia,grupo]);
   if(!j||j.codigo!==codigo||j.estado!=="enviado")throw new ErroRh(409,"Não há lançamento confirmado pelo portal para este par.");
   try{await vincularProtocolo(exec,sid,pedido,j.chave,req.usuario.id);}catch(e){if(e.code==="ER_DUP_ENTRY")throw new ErroRh(409,"Este lançamento já tem protocolo.");throw e;}
 });
 res.json({ok:true});
}));
async function protocolosDaGrade(sid,inicio,fim){
 await initProtocolos();
 try{return await q(`SELECT DATE_FORMAT(j.dia,'%Y-%m-%d') dia,j.grupo,j.codigo,p.id FROM rp_rh_atestado_protocolo l
 JOIN rp_rh_ponto_justificativas j ON j.chave=l.chave JOIN rp_rh_pedidos p ON p.id=l.pedido_id
 JOIN rp_rh_ponto_vinculos v ON v.usuario_id=p.usuario_id AND v.secullum_id=j.secullum_id
 WHERE j.secullum_id=? AND j.dia BETWEEN ? AND ? AND j.estado='enviado' AND p.excluido_em IS NULL
 AND NOT EXISTS(SELECT 1 FROM rp_rh_ponto_justificativas n WHERE n.secullum_id=j.secullum_id AND n.dia=j.dia AND n.grupo=j.grupo AND (n.criado_em,n.chave)>(j.criado_em,j.chave))`,[sid,inicio,fim]);}
 catch(e){if(e.code==="ER_NO_SUCH_TABLE")return [];throw e;}
}
async function registrarOperacaoPonto(req,sid,chave,tipo,dados,sql,params){
 const pedido=req.body.pedido==null?null:identificador(req.body.pedido);
 if(pedido)await initProtocolos();
 await transaction(async exec=>{
   await exec(sql,params);
   if(pedido)await vincularProtocolo(exec,sid,pedido,chave,req.usuario.id);
   await enfileirar(exec,chave,sid,tipo,dados);
   if(tipo==="excluir")await auditar(req.usuario.id,"rh_solicitou_exclusao_horario",sid+":"+dados.data+":"+dados.coluna,req.ip,exec);
 });
}
function recebidoLocal(res){
 resumosPainel.clear();
 sincronizarFila().catch(()=>{});
 return res.status(202).json({ok:true,estado:"pendente"});
}
async function protocolosHorarios(sid,inicio,fim){
 const consultas=[
   ["rp_rh_ponto_ajustes","DATE_FORMAT(j.dia,'%Y-%m-%d')","j.coluna","j.dia BETWEEN ? AND ?"],
   ["rp_rh_ponto_trocas","LEFT(j.destino,10)","SUBSTRING(j.destino,12)","LEFT(j.destino,10) BETWEEN ? AND ?"]
 ];
 const registros=[];
 for(const [tabela,dia,coluna,filtro] of consultas){
   try{
     const rows=await q(`SELECT ${dia} dia,${coluna} coluna,j.hora codigo,p.id,j.criado_em,j.chave
       FROM ${tabela} j LEFT JOIN rp_rh_atestado_protocolo l ON l.chave=j.chave
       LEFT JOIN rp_rh_ponto_vinculos v ON v.secullum_id=j.secullum_id
       LEFT JOIN rp_rh_pedidos p ON p.id=l.pedido_id AND p.usuario_id=v.usuario_id AND p.excluido_em IS NULL
       WHERE j.secullum_id=? AND ${filtro} AND j.estado='confirmado'`,[sid,inicio,fim]);
     registros.push(...rows);
   }catch(e){if(e.code!=="ER_NO_SUCH_TABLE")throw e;}
 }
 const recentes=new Map();
 registros.sort((a,b)=>new Date(a.criado_em)-new Date(b.criado_em)||a.chave.localeCompare(b.chave));
 for(const r of registros)recentes.set(r.dia+"/"+r.coluna,r);
 return [...recentes.values()].filter(r=>r.id && r.codigo).map(({dia,coluna,codigo,id})=>({dia,coluna,codigo,id}));
}
router.get("/ponto/justificativas", exigirEquipe, wrap(async(req,res)=>res.json({justificativas:await listarJustificativasSecullum()})));
router.post("/ponto/justificativa", exigirEquipe, requireAction("rh.gerenciar","editar"), limiteEscrita, wrap(async(req,res)=>{
 const sid=identificador(req.body.funcionario), chave=chaveOperacao(req.body.chave);
 const {data,grupo,confirmado}=req.body, codigo=limpar(req.body.justificativa), motivo=limpar(req.body.motivo);
 if(!dataRhValida(data)||!Number.isInteger(grupo)||grupo<1||grupo>5||!codigo||codigo.length>7||!motivo||motivo.length>150||confirmado!==true)throw new ErroRh(400,"Confira os dados e confirme a substituição do grupo.");
 if(!(await listarJustificativasSecullum()).some(j=>j.codigo===codigo))throw new ErroRh(400,"Justificativa não cadastrada na Secullum.");
 const f=(await listarFuncionariosSecullum()).find(f=>Number(f.Id)===sid);
 if(!f)throw new ErroRh(404,"Funcionário não localizado.");
 await q("CREATE TABLE IF NOT EXISTS rp_rh_ponto_justificativas (chave CHAR(36) PRIMARY KEY, autor_id INT NOT NULL, secullum_id INT NOT NULL, dia DATE NOT NULL, grupo INT NOT NULL, anterior TEXT, codigo VARCHAR(7) NOT NULL, motivo VARCHAR(150) NOT NULL, estado VARCHAR(24) NOT NULL, criado_em DATETIME DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
 const rows=await listarBatidasSecullum(data,data);
 const anterior=JSON.stringify(rows.filter(b=>Number(b.FuncionarioId)===sid).map(b=>[b["Entrada"+grupo]??null,b["Saida"+grupo]??null]));
 try {
   await registrarOperacaoPonto(req,sid,chave,"justificar",{data,grupo,codigo,anterior},"INSERT INTO rp_rh_ponto_justificativas (chave,autor_id,secullum_id,dia,grupo,anterior,codigo,motivo,estado) VALUES (?,?,?,?,?,?,?,?,?)",[chave,req.usuario.id,sid,data,grupo,anterior,codigo,motivo,"pendente"]);
 }catch(error){if(error.code==="ER_DUP_ENTRY")throw new ErroRh(409,"Operação já registrada. Consulte a folha.");throw error;}
 recebidoLocal(res);
}));

router.get("/ponto/afastamentos", exigirEquipe, wrap(async(req,res)=>{
 const sid=identificador(req.query.funcionario), {inicio,fim}=req.query;
 if(!dataRhValida(inicio)||!dataRhValida(fim)||fim<inicio||(Date.parse(fim)-Date.parse(inicio))/86400000>31)throw new ErroRh(400,"Período inválido.");
 const f=(await listarFuncionariosSecullum()).find(f=>Number(f.Id)===sid);
 if(!f)throw new ErroRh(404,"Funcionário não localizado.");
 res.json({afastamentos:(await listarAfastamentosSecullum(f,inicio,fim)).map(afastamentoResumo)});
}));

router.post("/ponto/afastamentos", exigirEquipe, requireAction("rh.gerenciar","criar"), limiteEscrita, wrap(async(req,res)=>{
 const sid=identificador(req.body.funcionario), chave=chaveOperacao(req.body.chave);
 const {inicio,fim,confirmado}=req.body, motivo=limpar(req.body.motivo), codigo=limpar(req.body.justificativa);
 if(!dataRhValida(inicio)||!dataRhValida(fim)||fim<inicio||!motivo||motivo.length>150||!codigo||confirmado!==true)throw new ErroRh(400,"Confira os dados e confirme o afastamento.");
 if(!(await listarJustificativasSecullum()).some(j=>j.codigo===codigo))throw new ErroRh(400,"Justificativa inválida.");
 const f=(await listarFuncionariosSecullum()).find(f=>Number(f.Id)===sid);
 if(!f)throw new ErroRh(404,"Funcionário não localizado.");
 await q("CREATE TABLE IF NOT EXISTS rp_rh_ponto_afastamentos_audit (chave CHAR(36) PRIMARY KEY, autor_id INT NOT NULL, secullum_id INT NOT NULL, inicio DATE NOT NULL, fim DATE NOT NULL, motivo VARCHAR(150) NOT NULL, codigo VARCHAR(7) NOT NULL, estado VARCHAR(24) NOT NULL, criado_em DATETIME DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
 try {
   await registrarOperacaoPonto(req,sid,chave,"afastar",{inicio,fim,motivo,codigo},"INSERT INTO rp_rh_ponto_afastamentos_audit (chave,autor_id,secullum_id,inicio,fim,motivo,codigo,estado) VALUES (?,?,?,?,?,?,?,?)",[chave,req.usuario.id,sid,inicio,fim,motivo,codigo,"pendente"]);
 }catch(error){if(error.code==="ER_DUP_ENTRY")throw new ErroRh(409,"Operação já registrada. Consulte a folha.");throw error;}
 recebidoLocal(res);
}));
router.get("/ponto/horarios", exigirEquipe, wrap(async(req,res)=>res.json({horarios:await listarHorariosSecullum()})));
// Secullum: explicit links, deny by default, authenticated RH routes.
let pontoSchema;
function initPonto(){
 return pontoSchema??=q("CREATE TABLE IF NOT EXISTS rp_rh_ponto_vinculos (usuario_id INT PRIMARY KEY, secullum_id INT NOT NULL UNIQUE, liberado TINYINT NOT NULL DEFAULT 0)").catch(e=>{pontoSchema=null;throw e;});
}
router.get("/ponto/equipe", exigirEquipe, wrap(async(req,res)=>{
 await initPonto();
 const [funcionarios,usuarios,vinculos]=await Promise.all([listarFuncionariosSecullum(),q("SELECT id,nome FROM usuarios WHERE ativo=1 ORDER BY nome"),q("SELECT * FROM rp_rh_ponto_vinculos")]);
 res.json({acoes:await moduleActions(req.usuario,"rh.gerenciar"),reabrir:await moduleLevel(req.usuario,"rh.gerenciar")==="admin",funcionarios:funcionarios.map(f=>({id:f.Id,nome:f.Nome})),usuarios,vinculos});
}));
router.post("/ponto/vinculo", exigirEquipe, requireAction("rh.gerenciar","editar"), limiteEscrita, wrap(async(req,res)=>{
 await initPonto();
 const uid=identificador(req.body.usuario_id), sid=identificador(req.body.secullum_id);
 if(typeof req.body.liberado!=="boolean") throw new ErroRh(400,"Liberação inválida.");
 const [u]=await q("SELECT id FROM usuarios WHERE id=? AND ativo=1",[uid]);
 if(!u || !(await listarFuncionariosSecullum()).some(f=>Number(f.Id)===sid)) throw new ErroRh(404,"Cadastro não localizado.");
 await transaction(async execute=>{
 const links=await execute("SELECT usuario_id FROM rp_rh_ponto_vinculos WHERE secullum_id=? FOR UPDATE",[sid]);
 if(links.some(l=>Number(l.usuario_id)!==uid)) throw new ErroRh(409,"Funcionário já vinculado.");
 await execute("DELETE FROM rp_rh_ponto_vinculos WHERE usuario_id=?",[uid]);
 await execute("INSERT INTO rp_rh_ponto_vinculos (usuario_id,secullum_id,liberado) VALUES (?,?,?)",[uid,sid,req.body.liberado?1:0]);
 await auditar(req.usuario.id,"rh_ponto_vinculo",String(uid)+":"+sid+":"+req.body.liberado,req.ip,execute);
 });
 res.json({ok:true});
}));
router.get("/ponto/status",wrap(async(req,res)=>{
 await initPonto();
 const [v]=await q("SELECT liberado FROM rp_rh_ponto_vinculos WHERE usuario_id=?",[req.usuario.id]);
 res.json({liberado:!!(req.acessoRh.pessoal&&v?.liberado)});
}));
const colunasPonto=Array.from({length:5},(_,i)=>["Entrada"+(i+1),"Saida"+(i+1)]).flat();
const horarioPonto=v=>String(v??"").trim();
async function manuaisConfirmadas(f,inicio,fim,rows){
 const fontes=await fontesMarcacoes(f,inicio,fim).catch(()=>[]);
 const editaveis=[];
 for(const row of rows){
   const dia=String(row.Data).slice(0,10);
   for(const coluna of colunasPonto){
     const hora=horarioPonto(row[coluna]);
     if(!hora || colunasPonto.filter(k=>horarioPonto(row[k])===hora).length!==1)continue;
     const matches=fontes.filter(x=>Number(x.FuncionarioId)===Number(f.Id)&&String(x.Data).slice(0,10)===dia&&horarioPonto(x.Hora).slice(0,5)===hora.slice(0,5));
     if(matches.length===1 && String(matches[0].Tipo)==="1")editaveis.push(dia+"/"+coluna);
   }
 }
 return [...new Set([...editaveis,...await manuaisLocais(f,inicio,fim,rows)])];
}
router.get("/ponto/folha",wrap(async(req,res)=>{
 await initPonto();
 let sid;
 if(req.query.visao==="equipe"){equipe(req,"equipe");sid=identificador(req.query.funcionario);}
 else {equipe(req,"colaborador");const [v]=await q("SELECT secullum_id FROM rp_rh_ponto_vinculos WHERE usuario_id=? AND liberado=1",[req.usuario.id]);if(!v)throw new ErroRh(403,"Folha de ponto não liberada.");sid=Number(v.secullum_id);}
 const inicio=req.query.inicio,fim=req.query.fim;
 if(typeof inicio!=="string"||typeof fim!=="string"||!dataRhValida(inicio)||!dataRhValida(fim)||fim<inicio||(Date.parse(fim)-Date.parse(inicio))/86400000>31)throw new ErroRh(400,"Período inválido.");
 const f=(await listarFuncionariosSecullum()).find(f=>Number(f.Id)===sid);
 if(!f)throw new ErroRh(404,"Funcionário não localizado.");
 const ajusteManual=req.query.visao==="equipe" && req.query.consulta==="marcacoes";
 const [batidas,calculos]=await Promise.all([
   listarBatidasSecullum(inicio,fim),
   ajusteManual ? null : calcularSecullum(f,inicio,fim).catch(()=>({Colunas:[],Totais:[],Linhas:[]}))
 ]);
 const marcacoes=batidas.filter(b=>Number(b.FuncionarioId)===sid).map(b=>Object.fromEntries(["Data",...Array.from({length:5},(_,i)=>["Entrada"+(i+1),"Saida"+(i+1)]).flat()].map(k=>[k,b[k]??null])));
 const referencia={marcacoesEm:batidas.consultadoEm,marcacoesAte:batidas.consultadoAte,calculosEm:calculos?.consultadoEm,calculosAte:calculos?.calculadoAte};
 if(ajusteManual)return res.json({referencia,nome:f.Nome,batidas:marcacoes,protocolos:[...await protocolosDaGrade(sid,inicio,fim),...await protocolosHorarios(sid,inicio,fim)],editaveis:await manuaisConfirmadas(f,inicio,fim,marcacoes)});

 res.json({referencia,nome:f.Nome,numeroFolha:f.NumeroFolha??null, ...(req.query.visao==="equipe" && calculos.Colunas.length ? {relatorio:relatorioOficial(calculos)} : {}),batidas:marcacoes,totais:(calculos.Colunas||[]).map((nome,i)=>({nome,valor:calculos.Totais?.[i]})),calculosDiarios:(Array.isArray(calculos.Linhas)?calculos.Linhas:[]).filter(l=>typeof l.Key==="string"&&l.Key.slice(0,10)>=inicio&&l.Key.slice(0,10)<=fim&&Array.isArray(l.Value)).map(l=>({data:l.Key.slice(0,10),valores:(calculos.Colunas||[]).map((nome,i)=>({nome,valor:l.Value[i]??null}))}))});
}));


router.post("/ponto/manual", exigirEquipe, requireAction("rh.gerenciar","editar"), limiteEscrita, wrap(async(req,res)=>{
 const sid=identificador(req.body.funcionario), chave=chaveOperacao(req.body.chave);
 const {data,coluna,hora}=req.body, motivo=limpar(req.body.motivo);
 if(!dataRhValida(data)||! /^(Entrada|Saida)[1-5]$/.test(coluna)||! /^([01]\d|2[0-3]):[0-5]\d$/.test(hora)||!motivo||motivo.length>150) throw new ErroRh(400,"Confira data, coluna, horário e motivo.");
 const f=(await listarFuncionariosSecullum()).find(f=>Number(f.Id)===sid);
 if(!f)throw new ErroRh(404,"Funcionário não localizado.");
 await q("CREATE TABLE IF NOT EXISTS rp_rh_ponto_ajustes (chave CHAR(36) PRIMARY KEY, autor_id INT NOT NULL, secullum_id INT NOT NULL, dia DATE NOT NULL, coluna VARCHAR(15) NOT NULL, anterior VARCHAR(40), hora CHAR(5) NOT NULL, motivo VARCHAR(150) NOT NULL, estado VARCHAR(24) NOT NULL, criado_em DATETIME DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
 const rows=await listarBatidasSecullum(data,data);
 const anterior=rows.find(b=>Number(b.FuncionarioId)===sid)?.[coluna]??null;
 const diaAtual=rows.find(b=>Number(b.FuncionarioId)===sid);
 const par=coluna.startsWith("Entrada")?"Saida"+coluna.slice(-1):"Entrada"+coluna.slice(-1);
 if([anterior,diaAtual?.[par]].some(v=>horarioPonto(v)&&!/^\d{2}:\d{2}(:\d{2})?$/.test(horarioPonto(v))))throw new ErroRh(409,"O período contém uma justificativa. Consulte a folha.");
 if(req.body.anterior!==undefined && horarioPonto(anterior)!==horarioPonto(req.body.anterior))throw new ErroRh(409,"A marcação mudou. Consulte novamente.");
 if(horarioPonto(anterior) && !(await manuaisConfirmadas(f,data,data,[diaAtual])).includes(data+"/"+coluna))throw new ErroRh(409,"Marcação protegida. O horário registrado será preservado.");
 try {
   await registrarOperacaoPonto(req,sid,chave,"manual",{data,coluna,hora,motivo,anterior},"INSERT INTO rp_rh_ponto_ajustes (chave,autor_id,secullum_id,dia,coluna,anterior,hora,motivo,estado) VALUES (?,?,?,?,?,?,?,?,?)",[chave,req.usuario.id,sid,data,coluna,anterior,hora,motivo,"pendente"]);
 }catch(error){if(error.code==="ER_DUP_ENTRY")throw new ErroRh(409,"Operação já registrada. Consulte a folha.");throw error;}
 recebidoLocal(res);
}));



router.post("/ponto/manual/excluir",exigirEquipe,requireAction("rh.gerenciar","excluir"),limiteEscrita,wrap(async(req,res)=>{
 const sid=identificador(req.body.funcionario),chave=chaveOperacao(req.body.chave);
 const {data,coluna,anterior}=req.body,motivo=limpar(req.body.motivo);
 if(!dataRhValida(data)||!colunasPonto.includes(coluna)||!motivo||motivo.length>150||req.body.confirmado!==true)throw new ErroRh(400,"Confira os dados e confirme a exclusão.");
 const f=(await listarFuncionariosSecullum()).find(f=>Number(f.Id)===sid);
 if(!f)throw new ErroRh(404,"Funcionário não localizado.");
 const ler=async()=>(await listarBatidasSecullum(data,data)).filter(b=>Number(b.FuncionarioId)===sid);
 const rows=await ler(),row=rows[0],hora=horarioPonto(row?.[coluna]);
 if(rows.length!==1||!/^\d{2}:\d{2}(:\d{2})?$/.test(hora)||hora!==horarioPonto(anterior)||!(await manuaisConfirmadas(f,data,data,rows)).includes(data+"/"+coluna))throw new ErroRh(409,"Marcação protegida ou alterada. Consulte novamente.");
 await q("CREATE TABLE IF NOT EXISTS rp_rh_ponto_ajustes (chave CHAR(36) PRIMARY KEY, autor_id INT NOT NULL, secullum_id INT NOT NULL, dia DATE NOT NULL, coluna VARCHAR(15) NOT NULL, anterior VARCHAR(40), hora CHAR(5) NOT NULL, motivo VARCHAR(150) NOT NULL, estado VARCHAR(24) NOT NULL, criado_em DATETIME DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
 try {
   await registrarOperacaoPonto(req,sid,chave,"excluir",{data,coluna,anterior:hora,motivo},"INSERT INTO rp_rh_ponto_ajustes (chave,autor_id,secullum_id,dia,coluna,anterior,hora,motivo,estado) VALUES (?,?,?,?,?,?,?,?,'pendente')",[chave,req.usuario.id,sid,data,coluna,hora,"","Exclusão: "+motivo.slice(0,141)]);
 }catch(error){if(error.code==="ER_DUP_ENTRY")throw new ErroRh(409,"Operação já registrada. Consulte a folha.");throw error;}
 recebidoLocal(res);
}));

router.post("/ponto/remanejar",exigirEquipe,requireAction("rh.gerenciar","editar"),limiteEscrita,wrap(async(req,res)=>{
 const sid=identificador(req.body.funcionario),chave=chaveOperacao(req.body.chave);
 const {dia,coluna,diaDestino,destino,anterior}=req.body,motivo=limpar(req.body.motivo);
 const mesmoDia=dia===diaDestino;
 if(!dataRhValida(dia)||!dataRhValida(diaDestino)||!colunasPonto.includes(coluna)||!colunasPonto.includes(destino)||!motivo||motivo.length>150||
   (mesmoDia?coluna===destino:(Math.abs(Date.parse(dia)-Date.parse(diaDestino))!==86400000||coluna!==destino)))throw new ErroRh(400,"Confira o destino e o motivo.");
 const f=(await listarFuncionariosSecullum()).find(x=>Number(x.Id)===sid);
 if(!f)throw new ErroRh(404,"Funcionário não localizado.");
 const ler=async()=>{const datas=[dia,diaDestino].sort();const rows=await listarBatidasSecullum(...datas);return rows.filter(b=>Number(b.FuncionarioId)===sid);};
 const linha=(rows,d)=>rows.find(b=>String(b.Data).slice(0,10)===d)||{};
 const rows=await ler(),origem=horarioPonto(linha(rows,dia)[coluna]),alvo=linha(rows,diaDestino);
 if(!/^\d{2}:\d{2}(:\d{2})?$/.test(origem)||origem!==anterior||horarioPonto(alvo[destino])||(!mesmoDia&&colunasPonto.some(k=>horarioPonto(alvo[k])===origem)))throw new ErroRh(409,"Confira a origem e escolha um destino livre.");
 await q("CREATE TABLE IF NOT EXISTS rp_rh_ponto_trocas (chave CHAR(36) PRIMARY KEY, autor_id INT NOT NULL, secullum_id INT NOT NULL, origem VARCHAR(40), destino VARCHAR(40), hora VARCHAR(10), motivo VARCHAR(150), estado VARCHAR(24), criado_em DATETIME DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
 try {
   await registrarOperacaoPonto(req,sid,chave,"mover",{dia,coluna,diaDestino,destino,origem,motivo},"INSERT INTO rp_rh_ponto_trocas (chave,autor_id,secullum_id,origem,destino,hora,motivo,estado) VALUES (?,?,?,?,?,?,?,'pendente')",[chave,req.usuario.id,sid,dia+" "+coluna,diaDestino+" "+destino,origem,motivo]);
 }catch(error){if(error.code==="ER_DUP_ENTRY")throw new ErroRh(409,"Operação já registrada. Consulte a folha.");throw error;}
 recebidoLocal(res);
}));

router.get("/ponto/historico", exigirEquipe, wrap(async(req,res)=>{
 const sid=identificador(req.query.funcionario);
 const existe=await q("SHOW TABLES LIKE 'rp_rh_ponto_ajustes'");
 if(!existe.length)return res.json({ajustes:[]});
 const ajustes=await q("SELECT a.dia,a.coluna,a.anterior,a.hora,a.motivo,a.estado,a.criado_em,u.nome AS responsavel FROM rp_rh_ponto_ajustes a LEFT JOIN usuarios u ON u.id=a.autor_id WHERE a.secullum_id=? ORDER BY a.criado_em DESC LIMIT 200",[sid]);
 res.json({ajustes});
}));
const afastamentoResumo = item => {
  const campos = Object.fromEntries(Object.entries(item).map(([chave,valor])=>[chave.toLowerCase(),valor]));
  return { inicio:String(campos.inicio||"").slice(0,10), fim:String(campos.fim||"").slice(0,10),
    motivo: String(campos.motivo||""), justificativaNome:String(campos.justificativanome||"") };
};
router.post("/ponto/afastamentos/excluir", exigirEquipe, requireAction("rh.gerenciar","excluir"), limiteEscrita, wrap(async(req,res)=>{
  const sid=identificador(req.body.funcionario), chave=chaveOperacao(req.body.chave);
  const {inicio,fim,confirmado,anterior}=req.body, motivo=limpar(req.body.motivo);
  if(!dataRhValida(inicio)||!dataRhValida(fim)||fim<inicio||!motivo||motivo.length>150||confirmado!==true||
     anterior?.inicio!==inicio || anterior?.fim!==fim) throw new ErroRh(400,"Confira o afastamento e confirme a exclusão.");
  const f=(await listarFuncionariosSecullum()).find(f=>Number(f.Id)===sid);
  if(!f)throw new ErroRh(404,"Funcionário não localizado.");
  const consultar=async()=>(await listarAfastamentosSecullum(f,inicio,inicio)).map(afastamentoResumo)
    .filter(a=>a.inicio===inicio && a.fim===fim);
  const anteriores=await consultar();
  if(anteriores.length!==1 || anteriores[0].motivo!==anterior.motivo || anteriores[0].justificativaNome!==anterior.justificativaNome)
    throw new ErroRh(409,"Afastamento ausente, duplicado ou alterado. Consulte novamente.");
  await q(`CREATE TABLE IF NOT EXISTS rp_rh_ponto_exclusoes (chave CHAR(36) PRIMARY KEY,
    autor_id INT NOT NULL, secullum_id INT NOT NULL, inicio DATE NOT NULL, fim DATE NOT NULL,
    anterior TEXT NOT NULL, motivo VARCHAR(150) NOT NULL, estado VARCHAR(24) NOT NULL,
    criado_em DATETIME DEFAULT CURRENT_TIMESTAMP, INDEX(secullum_id,inicio,fim)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
 try {
   await registrarOperacaoPonto(req,sid,chave,"remover",{inicio,fim,motivo,anterior},"INSERT INTO rp_rh_ponto_exclusoes (chave,autor_id,secullum_id,inicio,fim,anterior,motivo,estado) VALUES(?,?,?,?,?,?,?,'pendente')",
      [chave,req.usuario.id,sid,inicio,fim,JSON.stringify(anteriores[0]),motivo]);
 }catch(error){if(error.code==="ER_DUP_ENTRY")throw new ErroRh(409,"Operação já registrada. Consulte a folha.");throw error;}
 recebidoLocal(res);
}));

router.get("/ponto/jornada", exigirEquipe, wrap(async (req, res) => {
  const sid = identificador(req.query.funcionario);
  const f = (await listarFuncionariosSecullum()).find(item => Number(item.Id) === sid);
  if (!f) throw new ErroRh(404, "Funcionário não localizado.");
  const horarios = await listarHorariosSecullum();
  const horario = horarios.find(h => f.HorarioNumero != null && String(h.Numero) === String(f.HorarioNumero))
    ?? horarios.find(h => f.HorarioId != null && String(h.Id) === String(f.HorarioId));
  res.json({ nome: horario?.Descricao || "", dias: (horario?.Dias || []).map(d => ({
    dia: d.DiaSemana, intervalos: [1,2,3,4,5].map(i => [d["Entrada"+i], d["Saida"+i]].filter(Boolean).join(" – ")).filter(Boolean).join(" / ")
  })) });
}));

const tiposControleRh = new Set(["Ocorrências","Férias","13º Salário","Causas Trabalhistas"]);
const tabelaControlesRh = `CREATE TABLE IF NOT EXISTS rp_rh_controles (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, chave CHAR(36) NOT NULL UNIQUE, tipo VARCHAR(32) NOT NULL,
 secullum_id INT NOT NULL, nome VARCHAR(200) NOT NULL, dia DATE NOT NULL, descricao VARCHAR(1500) NOT NULL,
 estado VARCHAR(32) NOT NULL DEFAULT 'Aguardando validação', autor_id INT NOT NULL, INDEX(tipo,dia)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;
router.get("/gestao/registros", exigirEquipe, wrap(async(req,res)=>{
 const {inicio,fim}=req.query;
 if(!dataRhValida(inicio)||!dataRhValida(fim)||fim<inicio||Date.parse(fim)-Date.parse(inicio)>31*86400000)throw new ErroRh(400,"Período inválido.");
 await q(tabelaControlesRh);
 const registros=await q("SELECT id,tipo,secullum_id,nome,DATE_FORMAT(dia,'%Y-%m-%d') dia,descricao,estado FROM rp_rh_controles WHERE dia BETWEEN ? AND ? ORDER BY dia DESC,id DESC",[inicio,fim]);
 const ajustes=await q("SELECT status,COUNT(*) total FROM rp_rh_pedidos WHERE assunto='ponto' AND excluido_em IS NULL AND criado_em>=? AND criado_em<DATE_ADD(?,INTERVAL 1 DAY) GROUP BY status",[inicio,fim]);
 res.json({registros,ajustes});
}));
router.post("/gestao/registros", exigirEquipe, requireAction("rh.gerenciar","criar"),limiteEscrita,wrap(async(req,res)=>{
 const {tipo,dia}=req.body, sid=identificador(req.body.funcionario),descricao=limpar(req.body.descricao),chave=chaveOperacao(req.body.chave);
 if(!tiposControleRh.has(tipo)||!dataRhValida(dia)||!descricao||descricao.length>1500)throw new ErroRh(400,"Confira o tipo, a data e a descrição.");
 const f=(await listarFuncionariosSecullum()).find(x=>Number(x.Id)===sid);
 if(!f)throw new ErroRh(404,"Colaborador indisponível.");
 await q(tabelaControlesRh);
 await transaction(async execute=>{
   try{const result=await execute("INSERT INTO rp_rh_controles(chave,tipo,secullum_id,nome,dia,descricao,autor_id) VALUES(?,?,?,?,?,?,?)",[chave,tipo,sid,f.Nome,dia,descricao,req.usuario.id]);
   await auditar(req.usuario.id,"rh_registrou_controle",tipo+" #"+result.insertId,req.ip,execute);}
   catch(error){if(error.code==="ER_DUP_ENTRY")throw new ErroRh(409,"Registro já recebido. Consulte a lista.");throw error;}
 });
 res.json({ok:true});
}));
router.post("/gestao/validar",exigirEquipe,requireAction("rh.gerenciar","editar"),limiteEscrita,wrap(async(req,res)=>{
 const id=identificador(req.body.id);
 await transaction(async execute=>{
   const r=await execute("UPDATE rp_rh_controles SET estado='Validado' WHERE id=? AND estado='Aguardando validação'",[id]);
   if(!r.affectedRows)throw new ErroRh(409,"Registro indisponível ou já validado.");
   await auditar(req.usuario.id,"rh_validou_controle",String(id),req.ip,execute);
 });
 res.json({ok:true});
}));

// Compartilha consultas simultâneas do painel. A autorização da equipe precede o cache.
const resumosPainel = new Map();
async function lerCalculosConfirmados(inicio,fim){
  const rows=await q("SELECT funcionario_id,consultado_ms,resultado FROM rp_rh_calculos_confirmados WHERE inicio=? AND fim=?",[inicio,fim]);
  return new Map(rows.map(row=>{
    const dados=typeof row.resultado==="string"?JSON.parse(row.resultado):row.resultado;
    return [Number(row.funcionario_id),{...dados,em:Number(row.consultado_ms)}];
  }));
}

const tabelaPendenciasPonto = `CREATE TABLE IF NOT EXISTS rp_rh_ponto_pendencias (
 secullum_id INT NOT NULL,dia DATE NOT NULL,tipo ENUM('ausencia','ajuste') NOT NULL,nome VARCHAR(200) NOT NULL,
 estado ENUM('pendente','concluido') NOT NULL DEFAULT 'pendente',motivo VARCHAR(500),autor_id INT,
 criado_em DATETIME DEFAULT CURRENT_TIMESTAMP,tratado_em DATETIME NULL,
 PRIMARY KEY(secullum_id,dia,tipo),INDEX(estado,dia)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;
async function registrarPendenciasDiarias(f,batidas,calculo,inicio,fim){
 const agora=Date.now();
 if(!fontesRecentes({inicio,fim,marcacoesAte:batidas.consultadoAte,calculadoAte:calculo?.calculadoAte,marcacoesEm:batidas.consultadoEm,calculosEm:calculo?.consultadoEm,agora})||!Array.isArray(batidas.confirmadas))return;
 const hoje=new Date(agora).toLocaleDateString("sv-SE",{timeZone:"America/Sao_Paulo"});
 const adm=String(f.Admissao??"").slice(0,10),dem=String(f.Demissao??"").slice(0,10);
 const de=dataRhValida(adm)&&adm>inicio?adm:inicio,ate=dataRhValida(dem)&&dem<fim?dem:fim;
 const marcacoes=batidas.confirmadas.filter(b=>Number(b.FuncionarioId)===Number(f.Id)).map(b=>({dia:String(b.Data).slice(0,10),pares:Array.from({length:5},(_,i)=>[b["Entrada"+(i+1)]??null,b["Saida"+(i+1)]??null])}));
 const evidencias=avaliarPendencias({inicio:de,fim:ate,hoje,marcacoes,calculo});
 if(!evidencias.length)return;
 await q(tabelaPendenciasPonto);
 await transaction(async exec=>{
   // Changes not yet confirmed, conflicts, or operations newer than either snapshot
   // are not grounds for closing or reopening an attendance occurrence.
   const [sync]=await exec("SELECT id FROM rp_rh_secullum_fila WHERE banco=? AND sid=? AND (estado IN ('pendente','enviando','conflito') OR (estado='confirmado' AND em>=?)) LIMIT 1 FOR UPDATE",[String(process.env.SECULLUM_DATABASE_ID||""),f.Id,Math.min(batidas.consultadoEm,calculo.consultadoEm)]);
   if(sync)return;
   for(const e of evidencias){
     const args=[f.Id,e.dia,e.tipo];
     const [atual]=await exec("SELECT estado,motivo,autor_id,tratado_em FROM rp_rh_ponto_pendencias WHERE secullum_id=? AND dia=? AND tipo=? FOR UPDATE",args);
     const acao=transicaoAutomatica(atual,e.pendente);
     if(acao==="inserir"){
       await exec("INSERT IGNORE INTO rp_rh_ponto_pendencias(secullum_id,dia,tipo,nome) VALUES(?,?,?,?)",[...args,f.Nome]);
     }else if(acao==="concluir"||acao==="reabrir"){
       const estado=acao==="concluir"?"concluido":"pendente";
       await exec("UPDATE rp_rh_ponto_pendencias SET estado=?,motivo=?,autor_id=NULL,tratado_em=? WHERE secullum_id=? AND dia=? AND tipo=?",[estado,acao==="concluir"?motivoAutomatico:"Pendência voltou a constar na Secullum.",acao==="concluir"?new Date():null,...args]);
       await auditar(null,"rh_ponto_reconciliacao",args.join(":")+":"+estado+":marcações="+batidas.consultadoEm+":cálculos="+calculo.consultadoEm,null,exec);
     }
   }
 });
}
router.get("/ponto/pendencias",exigirEquipe,wrap(async(req,res)=>{
 await q(tabelaPendenciasPonto);
 const itens=await q("SELECT secullum_id,nome,DATE_FORMAT(dia,'%Y-%m-%d') dia,tipo,estado,motivo,tratado_em FROM rp_rh_ponto_pendencias WHERE estado='pendente' ORDER BY dia,nome");
 res.json({itens,ausencias:itens.filter(x=>x.tipo==="ausencia").length,ajustes:itens.filter(x=>x.tipo==="ajuste").length});
}));
router.post("/ponto/pendencias/tratar",exigirEquipe,requireAction("rh.gerenciar","editar"),limiteEscrita,wrap(async(req,res)=>{
 const sid=identificador(req.body.funcionario),{dia,tipo,estado}=req.body,motivo=limpar(req.body.motivo);
 if(!dataRhValida(dia)||!["ausencia","ajuste"].includes(tipo)||!["pendente","concluido"].includes(estado)||!motivo||motivo.length>500)throw new ErroRh(400,"Informe a tratativa e o motivo.");
 await q(tabelaPendenciasPonto);
 await transaction(async exec=>{
 const [item]=await exec("SELECT estado FROM rp_rh_ponto_pendencias WHERE secullum_id=? AND dia=? AND tipo=? FOR UPDATE",[sid,dia,tipo]);
 if(!item)throw new ErroRh(404,"Pendência não localizada.");
 await exec("UPDATE rp_rh_ponto_pendencias SET estado=?,motivo=?,autor_id=?,tratado_em=NOW() WHERE secullum_id=? AND dia=? AND tipo=?",[estado,motivo,req.usuario.id,sid,dia,tipo]);
 await auditar(req.usuario.id,"rh_ponto_tratativa",sid+":"+dia+":"+tipo+":"+estado+":"+motivo,req.ip,exec);
 });
 res.json({ok:true});
}));

async function atualizarPainel(inicio,fim){
  const salvos=await lerCalculosConfirmados(inicio,fim);
  try{
    return await calcularEquipe(inicio,fim,true,salvos);
  }catch(error){
    if(!salvos.size)throw error;
    return {individuais:[...salvos.values()].map(x=>({...x,calculadoEm:x.em,calculoAnterior:true,calculoDisponivel:false})),consolidado:[],consultaAnterior:true};
  }
}
async function calcularEquipe(inicio,fim,mostrarMarcacoes,historico,selecionados){
  const funcionarios=(await listarFuncionariosSecullum()).filter(f=>
    (!f.Admissao||String(f.Admissao).slice(0,10)<=fim)&&(!f.Demissao||String(f.Demissao).slice(0,10)>=inicio));
  if(selecionados && selecionados.some(id=>!funcionarios.some(f=>String(f.Id)===id)))throw new ErroRh(400,"Colaborador indisponível no período.");
  if(selecionados) funcionarios.splice(0,funcionarios.length,...funcionarios.filter(f=>selecionados.includes(String(f.Id))));
  const batidas=mostrarMarcacoes?await listarBatidasSecullum(inicio,fim):[];
  const individuais=[];
  let limiteAtingido=false;
  const ordem = historico ? [...funcionarios].sort((a,b)=>
    (historico.get(Number(a.Id))?.em || 0) - (historico.get(Number(b.Id))?.em || 0)) : funcionarios;
  for(const f of ordem){
    let colunas=[],totais=[],calculoDisponivel=false,calculoDiario=null;
    const anterior=historico?.get(Number(f.Id));
    let calculoAnterior=false;
    let consultadoEm,calculadoAte;
    if(!limiteAtingido){
      try{
        const resposta=await calcularSecullum(f,inicio,fim,!mostrarMarcacoes);
        consultadoEm=resposta.consultadoEm;calculadoAte=resposta.calculadoAte;
        calculoAnterior=calculadoAte!==fim||Date.now()-consultadoEm>300000;
        if(mostrarMarcacoes)calculoDiario=resposta;
        const relatorio=relatorioOficial({...resposta,Linhas:[]});
        colunas=relatorio.colunas;totais=relatorio.totais;calculoDisponivel=true;

      }catch(error){
        if(!mostrarMarcacoes)throw error;
        limiteAtingido=error.upstreamStatus===429;
      }
    }
    if(!calculoDisponivel && anterior){
      ({colunas,totais}=anterior);
      calculoAnterior=true;
    }
    const marcacoes=batidas.filter(b=>Number(b.FuncionarioId)===Number(f.Id)).map(b=>({
      dia:String(b.Data).slice(0,10),pares:Array.from({length:5},(_,i)=>[b["Entrada"+(i+1)]??null,b["Saida"+(i+1)]??null])
    })).sort((a,b)=>a.dia.localeCompare(b.dia));
    if(mostrarMarcacoes&&historico&&calculoDisponivel&&!calculoAnterior)await registrarPendenciasDiarias(f,batidas,calculoDiario,inicio,fim);
    const linha={...(mostrarMarcacoes?{id:f.Id,setor:f.DepartamentoDescricao??"",marcacoes,calculoDisponivel,calculoAnterior,calculadoAte,calculadoEm:calculoDisponivel?consultadoEm:anterior?.em}:{}),nome:f.Nome,numeroFolha:f.NumeroFolha??null,colunas,totais};
    if(historico && calculoDisponivel && calculadoAte===fim && batidas.consultadoAte===fim){
      await q(`INSERT INTO rp_rh_calculos_confirmados (inicio,fim,funcionario_id,consultado_ms,resultado)
        VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE
        resultado=IF(VALUES(consultado_ms)>=consultado_ms,VALUES(resultado),resultado),
        consultado_ms=GREATEST(consultado_ms,VALUES(consultado_ms))`,[inicio,fim,f.Id,consultadoEm,JSON.stringify(linha)]);
    }
    individuais.push(linha);
  }
  if(historico) individuais.sort((a,b)=>a.nome.localeCompare(b.nome,"pt-BR"));
  return {individuais,limiteAtingido,consolidado:individuais.some(i=>i.calculoDisponivel===false)?[]:somarDuracoes(individuais)};
}

router.get("/ponto/relatorio-contabilidade/colaboradores", exigirEquipe, wrap(async(req,res)=>{
 const {inicio,fim}=req.query;
 if(!dataRhValida(inicio)||!dataRhValida(fim)||fim<inicio||Date.parse(fim)-Date.parse(inicio)>31*86400000)throw new ErroRh(400,"Período inválido.");
 const lista=(await listarFuncionariosSecullum()).filter(f=>(!f.Admissao||String(f.Admissao).slice(0,10)<=fim)&&(!f.Demissao||String(f.Demissao).slice(0,10)>=inicio)).map(f=>({id:String(f.Id),nome:f.Nome})).sort((a,b)=>a.nome.localeCompare(b.nome,"pt-BR"));
 res.json({colaboradores:lista});
}));
router.get("/ponto/relatorio-contabilidade", exigirEquipe, limiteEscrita, wrap(async(req,res)=>{
 const {inicio,fim}=req.query;
 if(!dataRhValida(inicio)||!dataRhValida(fim)||fim<inicio||Date.parse(fim)-Date.parse(inicio)>31*86400000)throw new ErroRh(400,"Período inválido.");
 const filtro=req.query.colaboradores;
 if(filtro!==undefined && (typeof filtro!=="string"||!/^\d+(,\d+)*$/.test(filtro)||filtro.length>4000))throw new ErroRh(400,"Seleção inválida.");
 const selecionados=filtro===undefined?undefined:[...new Set(filtro.split(","))];
 const {individuais}=await calcularEquipe(inicio,fim,false,undefined,selecionados);
 const campos=["NORMAIS","DSR","CARGA","EX50%","EX60%","EX80%","EX100%","EX150%","FALTAS.D","ATRAS."];
 const norm=v=>String(v??"").toUpperCase().replace(/[^A-Z0-9]/g,"");
 const linhas=individuais.map(r=>[r.numeroFolha??"—",r.nome,...campos.map(k=>{const i=r.colunas.findIndex(c=>norm(c)===norm(k));return i<0?"—":String(r.totais[i]??"");})]);
 const totais=campos.map((k,i)=>{const vs=linhas.map(l=>l[i+2]).filter(v=>v!=="");if(!vs.length)return "";if(k==="FALTAS.D"){if(!vs.every(v=>/^\d+(?:[.,]\d+)?$/.test(v)))return "—";return vs.reduce((a,v)=>a+Number(v.replace(",",".")),0).toFixed(2).replace(".",",");}if(!vs.every(v=>/^-?\d+:[0-5]\d$/.test(v)))return "—";const n=vs.reduce((a,v)=>{const [h,m]=v.replace("-","").split(":").map(Number);return a+(v.startsWith("-")?-1:1)*(h*60+m);},0);return (n<0?"-":"")+Math.floor(Math.abs(n)/60)+":"+String(Math.abs(n)%60).padStart(2,"0");});
 const {PDFDocument,StandardFonts,rgb}=await import("pdf-lib");
 const pdf=await PDFDocument.create(),font=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);

 let logo=null;
 const {readFile}=await import("node:fs/promises");
 try {logo=await pdf.embedPng(await readFile(new URL("../public/assets/Logo Horizontal Rodrinoxpro Soluções Inovação Resultados Branca PNG.png",import.meta.url)));} catch(error){
 try {logo=await pdf.embedPng(Buffer.from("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","base64"));} catch(error){console.warn("RH PDF: logomarca indisponível",error.message);}
 }
 const W=842,H=595, x0=24, widths=[88,210,53,45,50,47,47,47,47,47,58,55];
 const navy=rgb(.035,.14,.24), orange=rgb(.91,.42,.08), white=rgb(1,1,1), ink=rgb(.08,.14,.20), pale=rgb(.93,.95,.97), green=rgb(.12,.46,.32), red=rgb(.65,.18,.19);
 const br=v=>v.split("-").reverse().join("/");
 const extras=totais.slice(3,8);
 const extraTotal=extras.some(v=>v==="—")?"—":(()=>{const n=extras.reduce((a,v)=>{if(!v)return a;const [h,m]=v.replace("-","").split(":").map(Number);return a+(v.startsWith("-")?-1:1)*(h*60+m);},0);return extras.every(v=>!v)?"":(n<0?"-":"")+Math.floor(Math.abs(n)/60)+":"+String(Math.abs(n)%60).padStart(2,"0");})();
 const pages=Math.max(1,Math.ceil(linhas.length/12));
 const emitido=new Date().toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"});
 for(let p=0;p<pages;p++){
 const page=pdf.addPage([W,H]);
 const rect=(x,y,width,height,color)=>page.drawRectangle({x,y,width,height,color});
 const clean=v=>String(v??"").replace(/[^\x20-\x7e\xa0-\xff—]/g,"?");
 const draw=(v,x,y,size=9,f=font,color=ink)=>page.drawText(clean(v),{x,y,size,font:f,color});
 const right=(v,x,y,size=9,f=font,color=ink)=>draw(v,x-f.widthOfTextAtSize(clean(v),size),y,size,f,color);
 rect(0,505,W,90,navy);rect(0,502,W,3,orange);
 if(logo){const scale=Math.min(220/logo.width,72/logo.height);page.drawImage(logo,{x:24,y:505+(90-logo.height*scale)/2,width:logo.width*scale,height:logo.height*scale});}else{draw("Rodrinoxpro",24,548,22,bold,white);}
 right("RELATÓRIO DE APONTAMENTO DE JORNADA",W-24,558,18,bold,white);
 right("Recursos Humanos | Controle de ponto",W-24,538,10,font,white);
 draw("EXTRATO DO PERÍODO",30,470,16,bold,navy);draw("Período de apuração: "+br(inicio)+" até "+br(fim),30,452,10);
 const cards=[["COLABORADORES",String(linhas.length).padStart(2,"0"),navy],["HORAS NORMAIS",totais[0],navy],["HORAS EXTRAS",extraTotal,green],["CARGA HORÁRIA",totais[2],navy],["FALTAS (DIAS)",totais[8],red],["ATRASOS",totais[9],orange]];
 const cw=(W-48-5*4)/6;
 cards.forEach(([label,value,color],i)=>{let x=x0+i*(cw+4);rect(x,381,cw,57,pale);draw(label,x+8,420,8,bold,color);draw(value,x+8,394,19,bold,color);});
 const row=(vals,y,f=font,color=ink)=>{let x=x0;vals.forEach((v,i)=>{let t=clean(v),size=8;while(size>5&&f.widthOfTextAtSize(t,size)>widths[i]-7)size-=.25;const tx=i<2?x+5:x+(widths[i]-f.widthOfTextAtSize(t,size))/2;draw(t,tx,y,size,f,color);x+=widths[i];});};
 const tw=widths.reduce((a,b)=>a+b,0);
 rect(x0,343,tw,25,navy);row(["Nº FOLHA","NOME",...campos],352,bold,white);
 const chunk=linhas.slice(p*12,p*12+12);
 chunk.forEach((l,i)=>{const y=343-(i+1)*20;if(i%2===1)rect(x0,y,tw,20,pale);row(l,y+7);});
 if(p===pages-1){const y=343-chunk.length*20-26;rect(x0,y,tw,26,navy);rect(x0+tw-widths[10]-widths[11],y,widths[10],26,red);rect(x0+tw-widths[11],y,widths[11],26,orange);row(["TOTAIS GERAIS","",...totais],y+9,bold,white);}
 rect(0,0,W,25,navy);draw("rodrinoxpro.com.br | Uso interno e contábil",24,9,8,font,white);right("Emitido em "+emitido+" | Página "+(p+1)+" de "+pages,W-24,9,8,font,white);
 }
 res.set({"Content-Type":"application/pdf","Content-Disposition":'attachment; filename="extrato-contabilidade-'+inicio+'-'+fim+'.pdf"',"Cache-Control":"no-store"}).send(Buffer.from(await pdf.save()));
}));

router.get("/ponto/calculos-confirmados", exigirEquipe, wrap(async(req,res)=>{
  const {inicio,fim}=req.query;
  if(!dataRhValida(inicio)||!dataRhValida(fim)||fim<inicio||Date.parse(fim)-Date.parse(inicio)>31*86400000)
    throw new ErroRh(400,"Período inválido.");
  res.json([...((await lerCalculosConfirmados(inicio,fim)).values())]);
}));

router.post("/ponto/sincronizacao/arquivar",exigirEquipe,requireAction("rh.gerenciar","editar"),limiteEscrita,wrap(async(req,res)=>{
  if(req.body.confirmado!==true)throw new ErroRh(400,"Confirme a conferência da operação.");
  if(!await arquivarConflito(chaveOperacao(req.body.chave),req.usuario.id,req.ip,auditar))throw new ErroRh(409,"O conflito já foi tratado.");
  recebidoLocal(res);
}));
router.get("/ponto/consolidado", exigirEquipe, limiteEscrita, wrap(async(req,res)=>{
  const {inicio,fim}=req.query;
  if(!dataRhValida(inicio)||!dataRhValida(fim)||fim<inicio||Date.parse(fim)-Date.parse(inicio)>31*86400000)
    throw new ErroRh(400,"Período inválido.");
  if(req.query.painel!=="1")return res.json(await calcularEquipe(inicio,fim,false));
  const chave=inicio+"/"+fim;
  for(const [key,r] of resumosPainel)if(r.ate+3600000<Date.now())resumosPainel.delete(key);
  let cache=resumosPainel.get(chave);
  if(!cache || cache.ate<=Date.now()){

    if(!cache && resumosPainel.size>=12)resumosPainel.delete(resumosPainel.keys().next().value);
    cache={ate:Date.now()+300000,resultado:atualizarPainel(inicio,fim)};
    resumosPainel.set(chave,cache);
  }
  try {res.json({...await cache.resultado,sincronizacao:await estadoLocal()});}
  catch(error){if(resumosPainel.get(chave)===cache)resumosPainel.delete(chave);throw error;}
}));

const tabelaEscalas = `CREATE TABLE IF NOT EXISTS rp_rh_ponto_escalas (
  secullum_id INT NOT NULL, inicio DATE NOT NULL, horario VARCHAR(50) NOT NULL, descricao VARCHAR(180) NOT NULL,
  motivo VARCHAR(150) NOT NULL, autor_id INT NOT NULL, criado_em DATETIME DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(secullum_id,inicio)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;
router.get("/ponto/escalas", exigirEquipe, wrap(async(req,res)=>{
  const sid=identificador(req.query.funcionario);
  await q(tabelaEscalas);
  const escalas=await q(`SELECT DATE_FORMAT(e.inicio,'%Y-%m-%d') inicio,e.descricao,e.motivo,u.nome responsavel
    FROM rp_rh_ponto_escalas e LEFT JOIN usuarios u ON u.id=e.autor_id WHERE secullum_id=? ORDER BY inicio`,[sid]);
  res.json({escalas});
}));
router.post("/ponto/escalas", exigirEquipe,requireAction("rh.gerenciar","editar"),limiteEscrita,wrap(async(req,res)=>{
  const sid=identificador(req.body.funcionario), {inicio,horario,confirmado}=req.body, motivo=limpar(req.body.motivo);
  if(!dataRhValida(inicio)||!motivo||motivo.length>150||confirmado!==true)throw new ErroRh(400,"Confira a vigência e o motivo.");
  const [funcionarios,horarios]=await Promise.all([listarFuncionariosSecullum(),listarHorariosSecullum()]);
  const h=horarios.find(h=>h.Numero!=null&&String(h.Numero)===String(horario));
  if(!h||!funcionarios.some(f=>Number(f.Id)===sid))throw new ErroRh(404,"Funcionário ou horário indisponível.");
  await q(tabelaEscalas);
  await transaction(async execute=>{
    try{
      await execute("INSERT INTO rp_rh_ponto_escalas (secullum_id,inicio,horario,descricao,motivo,autor_id) VALUES(?,?,?,?,?,?)",
        [sid,inicio,String(h.Numero),h.Descricao||String(h.Numero),motivo,req.usuario.id]);
    }catch(error){if(error.code==="ER_DUP_ENTRY")throw new ErroRh(409,"Já existe uma escala com esse início.");throw error;}
    await auditar(req.usuario.id,"rh_programou_escala",sid+" "+inicio+" horário "+h.Numero+" "+motivo,req.ip,execute);
  });
  res.json({ok:true});
}));

const tabelaFechamentos = `CREATE TABLE IF NOT EXISTS rp_rh_ponto_competencias (
  competencia CHAR(7) NOT NULL, secullum_id INT NOT NULL, fechado TINYINT NOT NULL,
  versao INT UNSIGNED NOT NULL DEFAULT 0, nome VARCHAR(255), resumo JSON,
  autor_id INT NOT NULL, atualizado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (competencia,secullum_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;
function periodoCompetencia(mes) {
  if (typeof mes !== "string" || !/^20\d{2}-(0[1-9]|1[0-2])$/.test(mes)) throw new ErroRh(400, "Competência inválida.");
  const [ano, numero] = mes.split("-").map(Number);
  return [mes+"-01", new Date(Date.UTC(ano, numero, 0)).toISOString().slice(0,10)];
}
router.get("/ponto/competencia", exigirEquipe, wrap(async (req, res) => {
  const mes = req.query.mes;
  periodoCompetencia(mes);
  await q(tabelaFechamentos);
  const rows = await q(`SELECT c.secullum_id,c.nome,c.versao,c.fechado,c.resumo,c.atualizado_em,u.nome responsavel
    FROM rp_rh_ponto_competencias c LEFT JOIN usuarios u ON u.id=c.autor_id WHERE competencia=? ORDER BY c.nome`, [mes]);
  const fechados = rows.filter(r => Number(r.fechado));
  res.json({ registros: rows, consolidado: somarDuracoes(fechados.map(r => r.resumo)) });
}));
router.post("/ponto/competencia", exigirEquipe, requireAction("rh.gerenciar","editar"), limiteEscrita, wrap(async (req, res) => {
  const { mes, fechar, versao, confirmado } = req.body;
  const sid = identificador(req.body.funcionario), motivo = limpar(req.body.motivo);
  const [inicio,fim] = periodoCompetencia(mes);
  if (confirmado !== true || typeof fechar !== "boolean" || !Number.isSafeInteger(versao) || versao < 0 ||
      !motivo || motivo.length > 150) throw new ErroRh(400, "Confirme a operação e informe o motivo.");
  if (!fechar && await moduleLevel(req.usuario,"rh.gerenciar") !== "admin") throw new ErroRh(403,"Reabertura exclusiva da administração do RH.");
  if (fechar && fim >= new Date().toLocaleDateString("sv-SE",{timeZone:"America/Sao_Paulo"})) throw new ErroRh(409,"A competência ainda está em curso.");
  let nome = null, resumo = null;
  if (fechar) {
    const f = (await listarFuncionariosSecullum()).find(item => Number(item.Id) === sid);
    if (!f) throw new ErroRh(404,"Funcionário não localizado.");
    const [calculo,batidas] = await Promise.all([secullumOnline.calcularSecullum(f,inicio,fim),secullumOnline.listarBatidasSecullum(inicio,fim)]);
    const fila=await q("SELECT 1 FROM rp_rh_secullum_fila WHERE banco=? AND sid=? AND estado IN ('pendente','enviando','conflito') LIMIT 1",[process.env.SECULLUM_DATABASE_ID,sid]);
    if(fila.length)throw new ErroRh(409,"Há alterações aguardando sincronização ou revisão.");
    const relatorio = relatorioOficial(calculo);
    if (!relatorio.linhas.length) throw new ErroRh(409,"Sem cálculos oficiais para fechar a competência.");
    const impar = batidas.filter(b=>Number(b.FuncionarioId)===sid).some(b=>
      Object.entries(b).filter(([k,v])=>/^(Entrada|Saida)[1-5]$/.test(k) && /^\d{2}:\d{2}/.test(String(v))).length%2===1);
    if (impar) throw new ErroRh(409,"Há dias com quantidade ímpar de marcações. Revise a folha.");
    for (const [tabela,data] of [["rp_rh_ponto_ajustes","dia"],["rp_rh_ponto_justificativas","dia"],["rp_rh_ponto_afastamentos_audit","inicio"],["rp_rh_ponto_exclusoes","inicio"]]) {
      try {
        const filtro = data==="inicio" ? "inicio<=? AND fim>=?" : "dia BETWEEN ? AND ?";
        const args = data==="inicio" ? [fim,inicio] : [inicio,fim];
        const pendentes = await q(`SELECT 1 FROM ${tabela} WHERE secullum_id=? AND ${filtro} AND estado IN ('pendente','verificar') LIMIT 1`,[sid,...args]);
        if (pendentes.length) throw new ErroRh(409,"Há operações de ponto pendentes de conferência.");
      } catch (error) { if (error.code !== "ER_NO_SUCH_TABLE") throw error; }
    }
    nome = f.Nome;
    resumo = JSON.stringify({colunas:relatorio.colunas,totais:relatorio.totais});
  }
  await q(tabelaFechamentos);
  await transaction(async execute => {
    await execute(`INSERT INTO rp_rh_ponto_competencias (competencia,secullum_id,fechado,autor_id)
      VALUES (?,?,0,?) ON DUPLICATE KEY UPDATE competencia=VALUES(competencia)`,[mes,sid,req.usuario.id]);
    const [atual] = await execute("SELECT fechado,versao FROM rp_rh_ponto_competencias WHERE competencia=? AND secullum_id=? FOR UPDATE",[mes,sid]);
    if (Number(atual.versao)!==versao || Boolean(atual.fechado)===fechar) throw new ErroRh(409,"A situação mudou. Consulte novamente.");
    await execute(`UPDATE rp_rh_ponto_competencias SET fechado=?,versao=versao+1,nome=COALESCE(?,nome),resumo=COALESCE(?,resumo),
      autor_id=?,atualizado_em=CURRENT_TIMESTAMP WHERE competencia=? AND secullum_id=?`,[fechar,nome,resumo,req.usuario.id,mes,sid]);
    await auditar(req.usuario.id, fechar?"rh_fechou_competencia":"rh_reabriu_competencia",mes+" #"+sid+" "+motivo,req.ip,execute);
  });
  res.json({ok:true});
}));

router.get("/ponto/auditoria", exigirEquipe, wrap(async (req, res) => {
  const sid = identificador(req.query.funcionario);
  const { inicio, fim } = req.query;
  if (!dataRhValida(inicio) || !dataRhValida(fim) || fim < inicio ||
      Date.parse(fim) - Date.parse(inicio) > 31 * 86400000) {
    throw new ErroRh(400, "Selecione até 32 dias de operações.");
  }
  const fontes = [
    ["rp_rh_ponto_exclusoes", "Exclusão de afastamento", "CONCAT(a.inicio, ' a ', a.fim)", "a.anterior", "NULL"],
    ["rp_rh_ponto_trocas","Remanejamento","a.hora","a.origem","a.destino"],
    ["rp_rh_ponto_ajustes", "Ajuste", "a.coluna", "a.anterior", "a.hora"],
    ["rp_rh_ponto_justificativas", "Justificativa", "CONCAT('Grupo ', a.grupo)", "a.anterior", "a.codigo"],
    ["rp_rh_ponto_afastamentos_audit", "Cadastro de afastamento", "CONCAT(a.inicio, ' a ', a.fim)", "NULL", "a.codigo"]
  ];
  const registros = [];
  for (const [tabela, tipo, campo, anterior, posterior] of fontes) {
    try {
      const itens = await q(`SELECT ? AS tipo, ${campo} AS campo, ${anterior} AS anterior,
        ${posterior} AS posterior, a.motivo, a.estado, a.criado_em, u.nome AS responsavel
        FROM ${tabela} a LEFT JOIN usuarios u ON u.id=a.autor_id
        WHERE a.secullum_id=? AND a.criado_em>=? AND a.criado_em<DATE_ADD(?, INTERVAL 1 DAY)`,
        [tipo, sid, inicio, fim]);
      registros.push(...itens);
    } catch (error) {
      if (error.code !== "ER_NO_SUCH_TABLE") throw error;
    }
  }
  registros.sort((a, b) => new Date(b.criado_em) - new Date(a.criado_em));
  res.json({ registros });
}));

let schemaFolhas;
function initFolhas(){return schemaFolhas??=q("CREATE TABLE IF NOT EXISTS rp_rh_folhas_assinatura (id BIGINT AUTO_INCREMENT PRIMARY KEY, usuario_id INT NOT NULL, inicio CHAR(10) NOT NULL, fim CHAR(10) NOT NULL, titulo VARCHAR(200) NOT NULL, via MEDIUMTEXT NOT NULL, revisao CHAR(64) NOT NULL, autor_id INT NOT NULL, criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP, assinado_em DATETIME NULL, provas MEDIUMBLOB NULL, evidencia CHAR(64) NULL, UNIQUE KEY folha_revisao(usuario_id,inicio,fim,revisao)) ENGINE=InnoDB").catch(e=>{schemaFolhas=null;throw e;});}
const hashFolha=v=>createHash("sha256").update(v).digest("hex");
let schemaToleranciaVisual;
function initToleranciaVisual(){return schemaToleranciaVisual??=q("CREATE TABLE IF NOT EXISTS rp_rh_folha_visual (id TINYINT UNSIGNED PRIMARY KEY, tolerancia_minutos TINYINT UNSIGNED NOT NULL, atualizado_por INT NOT NULL, atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP) ENGINE=InnoDB").catch(e=>{schemaToleranciaVisual=null;throw e;});}
async function toleranciaFolhaAtual(){
 await initToleranciaVisual();const [r]=await q("SELECT tolerancia_minutos FROM rp_rh_folha_visual WHERE id=1");
 const n=r?Number(r.tolerancia_minutos):TOLERANCIA_VISUAL_PADRAO;return toleranciaVisualValida(n)?n:TOLERANCIA_VISUAL_PADRAO;
}
const revisaoFolhaVisual=(revisao,tolerancia)=>hashFolha(JSON.stringify([revisao,FOLHA_MODELO_VERSAO,tolerancia]));
router.get("/ponto/assinaturas/tolerancia-visual",exigirEquipe,wrap(async(req,res)=>{
 res.set("Cache-Control","private, no-store").json({minutos:await toleranciaFolhaAtual(),padrao:TOLERANCIA_VISUAL_PADRAO,maximo:TOLERANCIA_VISUAL_MAXIMA});
}));
router.post("/ponto/assinaturas/tolerancia-visual",exigirEquipe,requireAction("rh.gerenciar","editar"),limiteEscrita,wrap(async(req,res)=>{
 const minutos=req.body?.minutos;
 if(!toleranciaVisualValida(minutos))throw new ErroRh(400,"Informe minutos inteiros entre 0 e "+TOLERANCIA_VISUAL_MAXIMA+".");
 await initToleranciaVisual();
 await transaction(async run=>{
   await run("INSERT INTO rp_rh_folha_visual(id,tolerancia_minutos,atualizado_por) VALUES(1,?,?) ON DUPLICATE KEY UPDATE tolerancia_minutos=VALUES(tolerancia_minutos),atualizado_por=VALUES(atualizado_por)",[minutos,req.usuario.id]);
   await auditar(req.usuario.id,"rh_folha_tolerancia_visual",String(minutos)+" min/dia",req.ip,run);
 });
 res.json({ok:true,minutos});
}));
function periodoFolhas(i,f){if(!dataRhValida(i)||!dataRhValida(f)||f<i||Date.parse(f)-Date.parse(i)>31*86400000||f>=new Date().toLocaleDateString("sv-SE",{timeZone:"America/Sao_Paulo"}))throw new ErroRh(400,"Selecione um período encerrado de até 32 dias.");}
const brFolha=d=>String(d).slice(0,10).split("-").reverse().join("/");
function montarFolha(f,u,i,z,batidas,calc,afast){
 const rel=relatorioOficial(calc),dias=new Map(),marcas=new Map();
 for(const l of calc.Linhas){const d=String(l.Key??"").slice(0,10);if(dataRhValida(d)&&d>=i&&d<=z){if(dias.has(d))throw Error("Cálculo duplicado.");dias.set(d,l.Value);}}
 for(const b of batidas){if(Number(b.FuncionarioId)!==Number(f.Id))continue;const d=String(b.Data).slice(0,10);if(d<i||d>z)continue;if(marcas.has(d))throw Error("Marcações duplicadas.");marcas.set(d,b);}
 if(!dias.size)throw Error("Nenhuma linha diária de cálculo retornada pela Secullum.");
 const linhas=[];for(let t=Date.parse(i);t<=Date.parse(z);t+=86400000){const d=new Date(t).toISOString().slice(0,10),v=dias.get(d),b=marcas.get(d);if(!v&&colunasPonto.some(k=>String(b?.[k]??"").trim()))throw Error("Cálculo indisponível: "+brFolha(d));linhas.push({dia:d,marcacoes:colunasPonto.map(k=>String(b?.[k]??"")),calculos:v?rel.colunas.map((nome,j)=>({nome:String(nome),valor:String(v[j]??"")})):[{nome:"Registro diário",valor:"Sem marcações e sem linha de cálculo retornada pela Secullum"}]});}
 return {nome:u.nome,numeroFolha:String(f.NumeroFolha??""),inicio:i,fim:z,linhas,totais:rel.colunas.map((nome,j)=>({nome:String(nome),valor:String(rel.totais[j]??"")})),afastamentos:afast.map(a=>({inicio:String(a.Inicio??a.inicio??"").slice(0,10),fim:String(a.Fim??a.fim??"").slice(0,10),tipo:String(a.JustificativaNome??a.justificativaNome??"")}))};
}
async function pdfFolhaDetalhada(v){
 const {PDFDocument,StandardFonts,rgb}=await import("pdf-lib");const pdf=await PDFDocument.create(),font=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold),navy=rgb(.04,.16,.27),pale=rgb(.93,.96,.98),white=rgb(1,1,1);
 const chars=new Set(font.getCharacterSet()),clean=s=>Array.from(String(s??""),x=>chars.has(x.codePointAt(0))?x:"?").join("");let page,y;
 function draw(s,x,yy,size=10,f=font,color=navy){page.drawText(clean(s),{x,y:yy,size,font:f,color});}
 function nova(){page=pdf.addPage([842,595]);page.drawRectangle({x:0,y:535,width:842,height:60,color:navy});draw("RODRINOXPRO | RECURSOS HUMANOS",24,565,17,bold,white);draw("ESPELHO INDIVIDUAL DE FOLHA DE PONTO",24,545,11,bold,white);y=512;texto(v.nome+" | Nº folha: "+(v.numeroFolha||"—")+" | "+brFolha(v.inicio)+" a "+brFolha(v.fim),bold,12);}
 function texto(s,f=font,size=10){let line="";for(const ch of clean(s)){if(f.widthOfTextAtSize(line+ch,size)>790){if(y<40)nova();draw(line,24,y,size,f);y-=size+5;line="";}line+=ch;}if(y<40)nova();draw(line,24,y,size,f);y-=size+5;}
 function cab(){if(y<80)nova();page.drawRectangle({x:24,y:y-14,width:794,height:22,color:navy});draw("DATA",28,y-6,9,bold,white);for(let j=0;j<10;j++)draw((j%2?"SAÍDA ":"ENTRADA ")+(Math.floor(j/2)+1),115+j*70,y-6,8,bold,white);y-=32;}
 nova();cab();for(const l of v.linhas){if(y<105){nova();cab();}page.drawRectangle({x:24,y:y-5,width:794,height:19,color:pale});draw(brFolha(l.dia),28,y,9,bold);l.marcacoes.forEach((m,j)=>{let z=clean(m||"—"),sz=9;while(sz>5&&font.widthOfTextAtSize(z,sz)>65)sz-=.5;draw(z,115+j*70,y,sz);});y-=19;texto(l.calculos.map(x=>x.nome+": "+(x.valor||"—")).join(" | "),font,9);y-=4;}
 texto("Totais do período",bold,13);for(const t of v.totais)texto(t.nome+": "+(t.valor||"—"));
 if(v.afastamentos.length){texto("Afastamentos",bold,12);for(const a of v.afastamentos)texto(brFolha(a.inicio)+" a "+brFolha(a.fim)+" | "+a.tipo);}
 texto("Relatório técnico para conferência. A assinatura eletrônica consta na via do colaborador.",bold,10);
 for(const [j,p] of pdf.getPages().entries())p.drawText("Rodrinoxpro | "+(j+1)+"/"+pdf.getPageCount(),{x:24,y:18,size:8,font,color:navy});return Buffer.from(await pdf.save());
}
router.get("/ponto/assinaturas/pendentes",exigirEquipe,wrap(async(req,res)=>{await initFolhas();const [r]=await q("SELECT COUNT(*) total FROM rp_rh_folhas_assinatura WHERE assinado_em IS NULL");res.json({total:Number(r?.total||0)});}));
router.get("/ponto/assinaturas/colaboradores",exigirEquipe,wrap(async(req,res)=>{await initPonto();const {inicio,fim}=req.query;periodoFolhas(inicio,fim);const [fs,links]=await Promise.all([listarFuncionariosSecullum(),q("SELECT v.secullum_id,u.id,u.nome FROM rp_rh_ponto_vinculos v JOIN usuarios u ON u.id=v.usuario_id WHERE u.ativo=1 AND v.liberado=1")]);res.json({colaboradores:fs.filter(f=>(!f.Admissao||String(f.Admissao).slice(0,10)<=inicio)&&(!f.Demissao||String(f.Demissao).slice(0,10)>=fim)).map(f=>({id:String(f.Id),nome:f.Nome,vinculado:links.some(u=>Number(u.secullum_id)===Number(f.Id))}))});}));
router.post("/ponto/assinaturas/enviar",exigirEquipe,requireAction("rh.gerenciar","criar"),limiteEscrita,wrap(async(req,res)=>{
 await initPonto();await initFolhas();const {inicio,fim,colaboradores}=req.body||{};periodoFolhas(inicio,fim);if(!Array.isArray(colaboradores)||!colaboradores.length||colaboradores.length>100)throw new ErroRh(400,"Seleção inválida.");const ids=[...new Set(colaboradores.map(identificador))];
 let fonte;try{fonte=await dadosEmissaoFolhas(inicio,fim);}catch(e){throw new ErroRh(503,"Dados completos do período ainda indisponíveis. A sincronização está temporariamente limitada; tente novamente após atualizar os dados do portal.");}const {equipe:fs,batidas,marcacoesEm}=fonte;
 if(!Array.isArray(batidas)||batidas.some(b=>!b.FuncionarioId||!dataRhValida(String(b.Data).slice(0,10))))throw new ErroRh(503,"Marcações incompletas.");
 const preparados=[],tolerancia=await toleranciaFolhaAtual();
 for(const sid of ids){const f=fs.find(f=>Number(f.Id)===sid),[u]=await q("SELECT u.id,u.nome FROM rp_rh_ponto_vinculos v JOIN usuarios u ON u.id=v.usuario_id WHERE v.secullum_id=? AND v.liberado=1 AND u.ativo=1",[sid]);if(!f||!u||f.Admissao&&String(f.Admissao).slice(0,10)>inicio||f.Demissao&&String(f.Demissao).slice(0,10)<fim)throw new ErroRh(422,"Colaborador sem vínculo ativo ou período fora do vínculo: "+(f?.Nome??sid));
 const pend=await q("SELECT id FROM rp_rh_secullum_fila WHERE banco=? AND sid=? AND estado IN ('pendente','enviando','conflito') LIMIT 1",[String(process.env.SECULLUM_DATABASE_ID||""),sid]);if(pend.length)throw new ErroRh(409,"Existem ajustes não sincronizados de "+u.nome+".");
 let etapa="consulta de cálculos e afastamentos no cache";try{const {calc,afast}=await dadosEmissaoIndividual(f,inicio,fim,marcacoesEm);etapa="conferência dos registros";const via=montarFolha(f,u,inicio,fim,batidas,calc,afast);etapa="geração do PDF";await pdfFolhaColaborador(via,null,null,{tolerancia});preparados.push({sid,u,via:JSON.stringify(via)});}catch(e){const detalhe=/^(Há ajustes posteriores aos dados consultados\. Sincronize antes de emitir\.|Dados do período incompletos\.|Sincronização temporariamente indisponível|Cálculo indisponível: \d{2}\/\d{2}\/\d{4}|Cálculo duplicado\.|Marcações duplicadas\.|Nenhuma linha diária de cálculo retornada pela Secullum\.|Cálculo oficial incompleto|Linha de cálculo incompleta|Secullum: HTTP \d{3})$/.test(e.message)?e.message:"";console.warn("[rh] emissão de folha", {etapa,code:e.code||e.upstreamStatus||"INTERNO"});throw new ErroRh(422,"Não foi possível emitir a jornada completa de "+u.nome+". Etapa: "+etapa+(detalhe?" — "+detalhe:".")+" Nenhuma folha deste lote foi enviada.");}}
 const enviados=await transaction(async run=>{let n=0;for(const x of preparados){const [link]=await run("SELECT usuario_id FROM rp_rh_ponto_vinculos WHERE secullum_id=? AND liberado=1 FOR UPDATE",[x.sid]);if(Number(link?.usuario_id)!==Number(x.u.id))throw new ErroRh(409,"Vínculo alterado. Reabra a seleção.");const r=await run("INSERT IGNORE INTO rp_rh_folhas_assinatura(usuario_id,inicio,fim,titulo,via,revisao,autor_id) VALUES(?,?,?,?,?,?,?)",[x.u.id,inicio,fim,"Folha de ponto — "+brFolha(inicio)+" a "+brFolha(fim),x.via,hashFolha(x.via),req.usuario.id]);n+=r.affectedRows;}await auditar(req.usuario.id,"rh_folhas_enviadas",inicio+" a "+fim+" | "+n+" novas",req.ip,run);return n;});res.json({enviados,existentes:preparados.length-enviados});
}));
router.get("/ponto/assinaturas",wrap(async(req,res)=>{await initFolhas();const admin=req.query.visao==="equipe";equipe(req,admin?"equipe":"colaborador");res.json({itens:await q("SELECT a.id,a.titulo,a.inicio,a.fim,a.criado_em,a.assinado_em,u.nome FROM rp_rh_folhas_assinatura a JOIN usuarios u ON u.id=a.usuario_id"+(admin?"":" WHERE a.usuario_id=?")+" ORDER BY a.id DESC LIMIT 500",admin?[]:[req.usuario.id])});}));
router.get(["/ponto/assinaturas/:id/via.pdf","/ponto/assinaturas/:id/folha-v2.pdf"],wrap(async(req,res)=>{await initFolhas();const admin=req.query.visao==="equipe";equipe(req,admin?"equipe":"colaborador");const [a]=await q("SELECT * FROM rp_rh_folhas_assinatura WHERE id=?"+(admin?"":" AND usuario_id=?"),admin?[identificador(req.params.id)]:[identificador(req.params.id),req.usuario.id]);if(!a)throw new ErroRh(404,"Folha indisponível.");res.set("Cache-Control","private, no-store").attachment("folha-de-ponto-"+a.inicio+"-a-"+a.fim+".pdf");const via=JSON.parse(a.via);if(admin&&req.query.detalhado==="1")return res.type("application/pdf").send(await pdfFolhaDetalhada(via));if(admin&&a.assinado_em)return res.type("application/pdf").send(Buffer.from(JSON.parse(String(a.provas)).pdf,"base64"));const tolerancia=await toleranciaFolhaAtual();res.set("X-Via-Revisao",revisaoFolhaVisual(a.revisao,tolerancia));res.type("application/pdf").send(await viaFolhaColaborador(a,tolerancia));}));
const uploadFolha=multer({storage:multer.memoryStorage(),limits:{fileSize:2*1024*1024,files:2,fields:4,fieldSize:512}}).fields([{name:"foto",maxCount:1},{name:"assinatura",maxCount:1}]);
const limiteAssinarFolha=rateLimit({windowMs:15*60000,limit:5,standardHeaders:true,legacyHeaders:false,keyGenerator:req=>String(req.usuario.id)});
router.post("/ponto/assinaturas/:id/assinar",limiteAssinarFolha,uploadFolha,wrap(async(req,res)=>{
 equipe(req,"colaborador");await initFolhas();const [a]=await q("SELECT * FROM rp_rh_folhas_assinatura WHERE id=? AND usuario_id=? AND assinado_em IS NULL",[identificador(req.params.id),req.usuario.id]);const tolerancia=await toleranciaFolhaAtual();if(!a||req.body.revisao!==revisaoFolhaVisual(a.revisao,tolerancia)||req.body.aceito!=="true")throw new ErroRh(409,"Reabra a folha antes de assinar.");
 const [u]=await q("SELECT id,nome,email,senha_hash,senha_provisoria FROM usuarios WHERE id=? AND ativo=1",[req.usuario.id]);const senha=req.body.senha;if(!u||typeof senha!=="string"||!senha||senha.length>512||(!u.email&&u.senha_provisoria))throw new ErroRh(400,"Confirme sua senha.");
 const valid=u.email?await validarSenhaHostinger(u.email,senha):!!u.senha_hash&&Buffer.byteLength(senha)<=72&&await bcrypt.compare(senha,u.senha_hash);if(!valid)throw new ErroRh(401,"Senha incorreta.");
 let foto,assinatura;try{const f=req.files?.foto?.[0]?.buffer,s=req.files?.assinatura?.[0]?.buffer;if(!f||!s||f[0]!==255||f[1]!==216||s.subarray(0,8).toString("hex")!=="89504e470d0a1a0a")throw Error();foto=(await sharp(f,{limitInputPixels:12000000}).rotate().resize({width:540,withoutEnlargement:true}).jpeg().toBuffer()).toString("base64");assinatura=(await sharp(s,{limitInputPixels:12000000}).resize({width:720,withoutEnlargement:true}).png().toBuffer()).toString("base64");}catch{throw new ErroRh(400,"Foto e assinatura obrigatórias.");}
 const instante=new Date(),prova={nome:u.nome,usuario:u.id,instante:instante.toISOString(),foto,assinatura,ip:req.ip,toleranciaVisual:tolerancia},evidencia=hashFolha(JSON.stringify([a.id,a.revisao,prova])),pdf=await pdfFolhaColaborador(JSON.parse(a.via),prova,evidencia,{tolerancia});
 await transaction(async run=>{const r=await run("UPDATE rp_rh_folhas_assinatura SET assinado_em=?,provas=?,evidencia=? WHERE id=? AND usuario_id=? AND revisao=? AND assinado_em IS NULL",[instante,JSON.stringify({...prova,modeloFolha:FOLHA_MODELO_VERSAO,pdf:pdf.toString("base64")}),evidencia,a.id,u.id,a.revisao]);if(!r.affectedRows)throw new ErroRh(409,"Folha já assinada.");await auditar(u.id,"rh_folha_assinada",String(a.id),req.ip,run);});res.json({ok:true,evidencia});
}));

// CHP: composição financeira restrita a administradores do RH.
const exigirCHP=(req,res,next)=>moduleLevel(req.usuario,"rh.gerenciar").then(level=>{if(level!=="admin")throw new ErroRh(403,"Acesso restrito à composição de custos do RH.");next();}).catch(next);
const chpWrap=fn=>wrap(async(req,res)=>{try{await fn(req,res);}catch(e){if([400,404,422].includes(e.status))throw new ErroRh(e.status,e.message);throw e;}});
router.get("/chp",exigirEquipe,exigirCHP,chpWrap(async(req,res)=>res.json(await equipeCHP())));
router.get("/chp/dashboard",exigirEquipe,exigirCHP,chpWrap(async(req,res)=>res.json(await dashboardCHP())));
router.get("/chp/modelos",exigirEquipe,exigirCHP,chpWrap(async(req,res)=>res.json(await listarModelosCHP())));
router.post("/chp/modelos",exigirEquipe,exigirCHP,requireAction("rh.gerenciar","editar"),limiteEscrita,chpWrap(async(req,res)=>res.status(201).json(await salvarModeloCHP(req.body,req.usuario.id,req.ip))));
router.post("/chp/lote",exigirEquipe,exigirCHP,requireAction("rh.gerenciar","editar"),limiteEscrita,chpWrap(async(req,res)=>res.json(await aplicarLoteCHP(req.body,req.usuario.id,req.ip))));
router.get("/chp/:id/rascunhos",exigirEquipe,exigirCHP,chpWrap(async(req,res)=>res.json(await listarRascunhosCHP(identificador(req.params.id)))));
router.get("/chp/exportar/:formato",exigirEquipe,exigirCHP,chpWrap(async(req,res)=>{
 const f=req.params.formato;if(!["xlsx","pdf"].includes(f))throw new ErroRh(404,"Formato indisponível.");
 const filtros={};for(const k of ["departamento","cargo","estado"]){if(typeof req.query[k]==="string")filtros[k]=req.query[k].slice(0,150);}
 const bytes=await exportarCHP(filtros,f);await auditar(req.usuario.id,"rh_chp_exportacao",f,req.ip);
 res.attachment("rodrinox-chp."+f).type(f==="pdf"?"application/pdf":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet").send(bytes);
}));
router.get("/chp/evolucao",exigirEquipe,exigirCHP,chpWrap(async(req,res)=>{
 const filtros={};for(const k of ["cargo","departamento"])if(typeof req.query[k]==="string")filtros[k]=req.query[k].slice(0,150);
 res.json(await evolucaoCHP(filtros));
}));
router.get("/chp/vinculos",exigirEquipe,exigirCHP,chpWrap(async(req,res)=>res.json(await listarVinculosCHP())));
router.post("/chp/vinculos",exigirEquipe,exigirCHP,requireAction("rh.gerenciar","editar"),limiteEscrita,chpWrap(async(req,res)=>res.json(await salvarVinculoCHP(req.body,req.usuario.id,req.ip))));
router.get("/chp/:id/modelo-sugerido",exigirEquipe,exigirCHP,chpWrap(async(req,res)=>res.json(await sugerirModeloCHP(identificador(req.params.id),req.query.vigencia))));
router.get("/chp/:id",exigirEquipe,exigirCHP,chpWrap(async(req,res)=>res.json(await historicoCHP(identificador(req.params.id)))));
router.post("/chp/:id",exigirEquipe,exigirCHP,requireAction("rh.gerenciar","editar"),limiteEscrita,chpWrap(async(req,res)=>res.status(201).json(await salvarCHP(identificador(req.params.id),req.body,req.usuario.id,req.ip))));
mountRhHolerites(router);
mountNovoPonto(router,{exigirEquipe,requireAction,limiteEscrita,wrap});

router.use((error, req, res, _next) => {
  if (error instanceof ErroRh) return res.status(error.status).json({ erro: error.message });
  if (error instanceof multer.MulterError) {
    const grande = error.code === "LIMIT_FILE_SIZE";
    return res.status(grande ? 413 : 400).json({ erro: grande ? "O arquivo deve ter até 5 MB." : "Confira os campos e envie apenas um arquivo." });
  }
  // Campos e anexos do RH nunca devem aparecer nos logs de erro.
  console.error("[rh] falha na operação", { method: req.method, code: error?.code || "INTERNO" });
  res.status(500).json({ erro: "Não foi possível concluir a operação do RH. Tente novamente." });
});


export default router;

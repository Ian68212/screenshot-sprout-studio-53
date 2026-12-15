import { participantesPedidos } from "./participantes-pedidos.js";
import { cancelarOSHistorica } from "./oficina/cancelamento-historico.js";
import { serviceOperationExists } from "./service-order-operations.js";
import { ensureHistory } from "./erp-historico-db.js";
import { salvarPrevisao, statusPrevisao } from "./oficina/previsoes.js";
import {prepararOficina} from "./oficina/base.js";
import {requireAction,moduleActions} from "./module-actions.js";
import { randomInt } from "node:crypto";
import { Router } from "express";
import multer from "multer";
import { q, transaction } from "./db.js";
import { exigir } from "./auth.js";
import { ensureProfilePhotoSchema } from "./profile-photo.js";
import { taskPolicy } from "./access-profiles.js";
import { canReadProject, findTaskInBoard } from "./task-board-privacy.js";
import { ensureTaskBoard } from "./tasks-official.js";
import { pedidoMode, pedidoPermissions } from "./central-pedidos-access.js";
import { colaboradoresAtivos } from "./colaboradores-diretorio.js";
import { ensurePedidosSchema } from "../migrations/20261201-central-pedidos.js";
import { evento, guardarArquivo, nomeArquivo, sincronizarPedidos } from "./central-pedidos-import.js";
import { decodificarPedidos } from "./pedidos-mcd.js";
import { resolverAcessoBling } from "./menu-permissoes.js";

import { permissaoCriarOS, podeEnviarOS, statusEnviadoOS } from "./central-pedidos-ordem-servico.js";

const router = Router({ mergeParams: true });
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 0 } });
const statuses = ["novo", "em_analise", "planejamento", statusPrevisao, "pcp", "producao", "expedicao", statusEnviadoOS, "concluido", "cancelado"];
const tipos = ["fabricacao", "manutencao", "avaliacao", "assistencia", "outros"];
const priorities = ["baixa", "normal", "alta", "urgente"];
const validId = value => /^[1-9]\d*$/.test(String(value)) && Number.isSafeInteger(Number(value));
const text = (value, max) => typeof value === "string" ? value.trim().slice(0, max) : "";
const validDay = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && value >= "1000-01-01"
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const json = value => typeof value === "string" ? JSON.parse(value) : value;
const at = column => `DATE_FORMAT(${column},'%Y-%m-%dT%H:%i:%sZ')`;
const day = column => `DATE_FORMAT(${column},'%Y-%m-%d')`;
const hoje = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo", dateStyle: "short" }).format(new Date());

function amanha(date) {
  const value = new Date(date + "T00:00:00Z");
  value.setUTCDate(value.getUTCDate() + 1);
  return value.toISOString().slice(0, 10);
}

function limiteUtc(date) {
  // São Paulo observa UTC-03 desde 2019. Para datas antigas, calcula o
  // deslocamento vigente no início do dia, inclusive durante o horário de verão.
  const utc = Date.parse(date + "T00:00:00Z");
  const tz = new Intl.DateTimeFormat("en", { timeZone: "America/Sao_Paulo", timeZoneName: "shortOffset" });
  const offset = value => Number(tz.formatToParts(value).find(part => part.type === "timeZoneName").value.replace("GMT", ""));
  const base = utc - offset(utc) * 3600000;
  const local = utc - offset(base) * 3600000;
  return new Date(Math.max(base, local)).toISOString().slice(0, 19).replace("T", " ");
}

function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

const handle = fn => (req, res, next) => Promise.resolve().then(() => fn(req, res, next)).catch(error => {
  if ([400, 403, 404, 409, 413, 422, 429, 503].includes(error.status)) return res.status(error.status).json({ erro: error.message, codigo: error.code });
  console.error("[central-pedidos] Falha na API", error.code || "ERRO");
  res.status(500).json({ erro: "Falha ao consultar ou registrar pedidos." });
});

router.use(exigir("painel"), (req, res, next) => {
  if (req.params.ambiente !== pedidoMode()) return res.sendStatus(404);
  res.set("Cache-Control", "private, no-store");
  next();
}, handle(async (req, res, next) => {
  req.pedidoAccess = await pedidoPermissions(req.usuario);
  if (!req.pedidoAccess.visualizar) return res.status(403).json({ erro: "Central de Pedidos não autorizada." });
  await ensurePedidosSchema();
  next();
}));

function action(req, key) {
  if (!req.pedidoAccess[key]) fail(403, "Ação não autorizada para este colaborador.");
}

const orderJoins = `FROM cp_pedidos p JOIN cp_versoes v ON v.id=p.versao_id
  LEFT JOIN cp_itens i ON i.versao_id=v.id AND i.ordem=1
  LEFT JOIN usuarios u ON u.id=p.responsavel_id`;
const fields = `p.id,p.cliente,p.numero,p.status,p.tipo,p.arquivado,${at("p.excluido_em")} AS excluido_em,p.excluido_por,(SELECT nome FROM usuarios WHERE id=p.excluido_por) AS excluido_por_nome,p.responsavel_id,u.nome AS responsavel_interno,
  ${day("p.prazo")} AS prazo,${day("v.emissao")} AS emissao,${at("p.recebido_em")} AS recebido_em,
  v.restaurante,v.cnpj_formatado AS cnpj,i.descricao,i.responsavel`;
const archived = "p.arquivado=0 AND p.excluido_em IS NULL";
const unread = "m.pedido_id IS NULL";
const neverRead = "NOT EXISTS (SELECT 1 FROM cp_visualizacoes x WHERE x.pedido_id=p.id)";
const overdue = "p.prazo<? AND p.status NOT IN ('concluido','cancelado','enviado_os')";

async function serviceOrderAccess(req) {
  if (req.params.ambiente !== "oficial" || !req.pedidoAccess.status || !req.pedidoAccess.pcp) return null;
  const access = await resolverAcessoBling(req.usuario);
  return access.permissions[permissaoCriarOS] && access.permissions["bling.estoque.ver"] ? access.permissions : null;
}

function filters(query, userId) {
  const rules = [];
  const params = [userId];
  rules.push(query.excluidos === "1" ? "p.excluido_em IS NOT NULL" : query.arquivado === "1" ? "p.arquivado=1 AND p.excluido_em IS NULL" : archived);
  const dates = [["inicio", ">=", false], ["fim", "<", true]];
  for (const [key, operator, inclusive] of dates) {
    if (!query[key]) continue;
    if (!validDay(query[key]) || query[key] >= "9999-12-31") fail(400, "Período inválido.");
    rules.push(`p.recebido_em${operator}?`);
    params.push(limiteUtc(inclusive ? amanha(query[key]) : query[key]));
  }
  if (query.inicio && query.fim && query.inicio > query.fim) fail(400, "Período inválido.");
  if (query.status) {
    if (!statuses.includes(query.status)) fail(400, "Status inválido.");
    rules.push("p.status=?");
    params.push(query.status);
  }
  if (query.atrasados === "1") {
    rules.push(overdue);
    params.push(hoje());
  }
  if (query.visualizacao === "minha") rules.push(unread);
  if (query.visualizacao === "nenhuma") rules.push(neverRead);
  if (query.visualizacao === "visualizado") rules.push("NOT " + neverRead);
  for (const [key, column] of [["cliente", "p.cliente"], ["restaurante", "v.restaurante"], ["cnpj", "p.cnpj"], ["numero", "p.numero"]]) {
    const value = text(query[key], 100);
    if (!value) continue;
    rules.push(`LOCATE(?,${column})>0`);
    params.push(key === "cnpj" ? value.replace(/\D/g, "") : value);
  }
  for (const key of ["responsavel", "descricao"]) {
    const value = text(query[key], 200);
    if (!value) continue;
    const exists = `EXISTS (SELECT 1 FROM cp_itens filtro WHERE filtro.versao_id=v.id AND LOCATE(?,filtro.${key})>0)`;
    rules.push(key === "responsavel" ? `(${exists} OR LOCATE(?,u.nome)>0)` : exists);
    params.push(value);
    if (key === "responsavel") params.push(value);
  }
  return { sql: `${orderJoins} LEFT JOIN cp_visualizacoes m ON m.pedido_id=p.id AND m.usuario_id=?
    WHERE ${rules.join(" AND ")}`, params };
}

export async function statsPedidos(userId) {
  await ensurePedidosSchema();
  const date = hoje();
  const [counts] = await q(`SELECT
    COUNT(CASE WHEN p.recebido_em>=? AND p.recebido_em<? THEN 1 END) AS hoje,
    COUNT(CASE WHEN p.recebido_em>=? AND p.recebido_em<? THEN 1 END) AS mes,
    COUNT(CASE WHEN p.recebido_em>=? AND p.recebido_em<? THEN 1 END) AS ano,
    COUNT(CASE WHEN ${unread} THEN 1 END) AS nao_vistos,
    COUNT(CASE WHEN ${overdue} THEN 1 END) AS atrasados,
    ${statuses.map(status => `COUNT(CASE WHEN p.status='${status}' THEN 1 END) AS ${status}`).join(",")}
    FROM cp_pedidos p LEFT JOIN cp_visualizacoes m ON m.pedido_id=p.id AND m.usuario_id=?
    WHERE ${archived}`, [limiteUtc(date), limiteUtc(amanha(date)),
    limiteUtc(date.slice(0, 8) + "01"), limiteUtc(amanha(date)),
    limiteUtc(date.slice(0, 4) + "-01-01"), limiteUtc(amanha(date)), date, userId]);
  const [trash] = await q("SELECT COUNT(*) AS excluidos FROM cp_pedidos WHERE excluido_em IS NOT NULL");
  return { ...counts, excluidos:trash.excluidos, data: date };
}

router.get("/resumo", handle(async (req, res) => {
  const counts = await statsPedidos(req.usuario.id);
  const [unreadAlerts] = req.pedidoAccess.notificacoes ? await q(`SELECT COUNT(*) total FROM cp_notificacoes n
    JOIN cp_pedidos p ON p.id=n.pedido_id LEFT JOIN cp_visualizacoes m ON m.pedido_id=p.id AND m.usuario_id=n.usuario_id
    WHERE n.usuario_id=? AND ${archived} AND ${unread}`, [req.usuario.id]) : [{ total: 0 }];
  const avisos = req.pedidoAccess.notificacoes ? await q(`SELECT ${fields}
    ${orderJoins} JOIN cp_notificacoes n ON n.pedido_id=p.id AND n.usuario_id=?
    LEFT JOIN cp_visualizacoes m ON m.pedido_id=p.id AND m.usuario_id=n.usuario_id
    WHERE ${archived} AND ${unread} ORDER BY p.recebido_em DESC,p.id DESC LIMIT 10`, [req.usuario.id]) : [];
  res.json({ counts, avisos, totalAvisos: unreadAlerts.total, permissions: { ...req.pedidoAccess, excluir: !!req.pedidoAccess.excluir && !!(await moduleActions(req.usuario,"central-pedidos")).excluir, enviarOS: !!req.pedidoAccess.status && !!(await moduleActions(req.usuario,"ordem-servico")).receber, verificarEnvioAnterior: false } });
}));

router.get("/pedidos", handle(async (req, res) => {
  await ensureProfilePhotoSchema();
  const { sql, params } = filters(req.query, req.usuario.id);
  const page = Math.min(100000, validId(req.query.pagina) ? Number(req.query.pagina) : 1);
  const [rows, [total]] = await Promise.all([
    q(`SELECT ${fields},u.foto_url AS responsavel_foto,${unread} AS nao_visto,${neverRead} AS nunca_visto ${sql} ORDER BY ${req.query.excluidos==="1" ? "p.excluido_em DESC," : ""}p.recebido_em DESC,p.id DESC LIMIT 40 OFFSET ?`,
      [...params, (page - 1) * 40]),
    q(`SELECT COUNT(*) AS total ${sql}`, params),
  ]);
  await prepararOficina();
  await participantesPedidos(q,rows);
  res.json({ rows, total: total.total, page });
}));

router.get("/exportar", handle(async (req, res) => {
  action(req, "exportar");
  const { sql, params } = filters(req.query, req.usuario.id);
  const rows = await q(`SELECT ${fields} ${sql} ORDER BY p.recebido_em DESC,p.id DESC LIMIT 20001`, params);
  if (rows.length > 20000) fail(413, "Selecione um período menor para exportar até 20 mil pedidos.");
  const columns = { cliente: "Cliente", restaurante: "Restaurante", cnpj: "CNPJ", numero: "Pedido", emissao: "Emissão",
    recebido_em: "Recebimento UTC", descricao: "Descrição", responsavel: "Responsável do cliente",
    responsavel_interno: "Responsável interno", prazo: "Prazo", tipo: "Classificação", status: "Status" };
  const csv = value => {
    const safe = String(value ?? "").replace(/^([\s\u200b]*[=+@-])/u, "'$1");
    return '"' + safe.replaceAll('"', '""') + '"';
  };
  res.attachment("central-de-pedidos.csv").type("text/csv").send("\uFEFF" + [
    Object.values(columns).map(csv).join(";"),
    ...rows.map(row => Object.keys(columns).map(key => csv(row[key])).join(";")),
  ].join("\r\n"));
}));

router.get("/integracao", handle(async (req, res) => {
  action(req, "integracao");
  const [runs, erros] = await Promise.all([
    q(`SELECT id,${at("inicio")} inicio,${at("fim")} fim,historico,status,totais,erro FROM cp_sincronizacoes ORDER BY id DESC LIMIT 15`),
    q(`SELECT id,nome,pasta,mensagem_id,${at("recebido_em")} recebido_em,erro FROM cp_importacoes
      WHERE erro IS NOT NULL ORDER BY id DESC LIMIT 50`),
  ]);
  const [last] = await q(`SELECT ${at("fim")} fim FROM cp_sincronizacoes WHERE status='concluida' ORDER BY id DESC LIMIT 1`);
  res.json({ ativo: process.env.CENTRAL_PEDIDOS_IMAP === "1", ultima: last?.fim ?? null, runs, erros });
}));

router.post("/integracao",requireAction("central-pedidos","editar"), handle(async (req, res) => {
  action(req, "integracao");
  if (process.env.CENTRAL_PEDIDOS_IMAP !== "1") fail(503, "Sincronização IMAP desativada neste ambiente.");
  const sync = sincronizarPedidos();
  sync.conclusao.catch(error => console.warn("[central-pedidos] Sincronização manual falhou", error.code || "ERRO"));
  res.status(202).json({ iniciada: sync.iniciada });
}));

router.get("/integracao/erros/:id", handle(async (req, res) => {
  action(req, "integracao");
  if (!validId(req.params.id)) fail(404, "Arquivo não encontrado.");
  const [file] = await q(`SELECT imp.nome, a.conteudo FROM cp_importacoes imp JOIN cp_arquivos a ON a.id=imp.arquivo_id
    WHERE imp.id=? AND imp.erro IS NOT NULL`, [req.params.id]);
  if (!file?.conteudo.length) fail(404, "Arquivo indisponível.");
  res.attachment(nomeArquivo(file.nome)).type("application/octet-stream").send(file.conteudo);
}));

router.get("/responsaveis", handle(async (req, res) => {
  action(req, "delegar");
  res.json(await colaboradoresAtivos());
}));

router.get("/projetos", handle(async (req, res) => {
  action(req, "tarefas");
  const policy = await taskPolicy(req.usuario);
  if (req.usuario.perfil !== "admin" && !policy.grants["tasks.create"]) fail(403, "Criação de tarefas não autorizada.");
  await ensureTaskBoard();
  const [row] = await q("SELECT state_json FROM rp_task_board WHERE id=1");
  res.json(json(row.state_json).projects.filter(project => !project.archivedAt && project.visibility !== "private")
    .map(({ id, name }) => ({ id, name })));
}));

router.get("/pcp", handle(async (req, res) => {
  const { podeAcessarMenu } = await import("./menu-permissoes.js");
  if (!await podeAcessarMenu(req.usuario, "pcp")) fail(403, "PCP não autorizado.");
  const rows = await q(`SELECT ${fields},l.referencia AS encaminhamento ${orderJoins}
    JOIN cp_vinculos l ON l.pedido_id=p.id AND l.tipo='pcp'
    WHERE ${archived} AND p.status NOT IN ('cancelado','concluido','enviado_os','previsao_os') ORDER BY p.prazo IS NULL,p.prazo,l.criado_em DESC LIMIT 100`);
  res.json(rows);
}));

router.get("/pedidos/:id", handle(async (req, res) => {
  const { id } = req.params;
  if (!validId(id)) fail(404, "Pedido não encontrado.");
  await ensureProfilePhotoSchema();
  const [pedido] = await q(`SELECT ${fields},u.foto_url AS responsavel_foto,p.versao_id ${orderJoins} WHERE p.id=?`, [id]);
  if (!pedido) fail(404, "Pedido não encontrado.");
  const queries = [
    q("SELECT * FROM cp_itens WHERE versao_id=? ORDER BY ordem", [pedido.versao_id]),
    q(`SELECT imp.id,imp.nome,imp.mensagem_id,imp.pasta,imp.remetente,imp.assunto,imp.origem,${at("imp.recebido_em")} recebido_em
      FROM cp_versao_origens o JOIN cp_importacoes imp ON o.importacao_id=imp.id
      WHERE o.versao_id=? ORDER BY imp.recebido_em,imp.id`, [pedido.versao_id]),
    q("SELECT id,nome FROM cp_anexos WHERE pedido_id=? ORDER BY id", [id]),
    q(`SELECT tipo,referencia,${at("criado_em")} criado_em FROM cp_vinculos WHERE pedido_id=?`, [id]),
    q(`SELECT e.id,u.nome AS autor,e.acao,e.detalhe,${at("e.criado_em")} criado_em FROM cp_eventos e
      LEFT JOIN usuarios u ON u.id=e.usuario_id WHERE e.pedido_id=? AND e.acao IN ('comentario','ocorrencia') ORDER BY e.id DESC LIMIT 200`, [id]),
  ];
  if (req.pedidoAccess.historico) queries.push(
    q(`SELECT e.id,u.nome AS autor,e.acao,e.detalhe,${at("e.criado_em")} criado_em FROM cp_eventos e
      LEFT JOIN usuarios u ON u.id=e.usuario_id WHERE e.pedido_id=? ORDER BY e.id DESC LIMIT 300`, [id]),
    q(`SELECT usuario_id,nome,foto_url,${at("primeira")} primeira,${at("ultima")} ultima
      FROM cp_visualizacoes WHERE pedido_id=? ORDER BY primeira`, [id]),
    q(`SELECT id,restaurante,cnpj_formatado,${day("emissao")} emissao,${at("recebido_em")} recebido_em
      FROM cp_versoes WHERE pedido_id=? ORDER BY recebido_em DESC,id DESC`, [id]),
  );
  const [itens, origens, anexos, vinculos, comentarios, eventos, visualizacoes, versoes] = await Promise.all(queries);
  await prepararOficina();
  await participantesPedidos(q,[pedido]);
  const [oficina] = await q("SELECT id FROM of_os WHERE excluida_em IS NULL AND (pedido=? OR JSON_UNQUOTE(JSON_EXTRACT(dados,'$.destino.pedido.id'))=?) ORDER BY id DESC LIMIT 1", [id,String(id)]);
  const [previsao] = await q("SELECT pedido,os,convertida_em FROM of_previsao WHERE pedido=?", [id]);
  const [ordemServico] = await q("SELECT t.op_numero,t.bling_id,t.bling_numero,c.motivo cancelamento_motivo,c.criado_em cancelada_em FROM cp_ordens_servico t LEFT JOIN of_historico_cancelamento c ON c.pedido=t.pedido_id WHERE t.pedido_id=?", [id]);
  const [oficinaHistorica] = ordemServico?.bling_id ? await q("SELECT id,fase FROM of_os WHERE origem_id=? OR pedido=? ORDER BY id LIMIT 1",[ordemServico.bling_id,id]) : [];
  const cancelarOS=!!(req.pedidoAccess.status && req.usuario.perfil==="admin" && ordemServico?.bling_id && !pedido.arquivado && pedido.status==="enviado_os");
  if (vinculos.some(link => link.tipo === "tarefa")) {
    const [board] = await q("SELECT state_json FROM rp_task_board WHERE id=1");
    for (const link of vinculos.filter(link => link.tipo === "tarefa")) {
      const found = board && findTaskInBoard(json(board.state_json), link.referencia);
      if (!found || !canReadProject(found.project, req.usuario)) {
        link.indisponivel = true;
        delete link.referencia;
      } else {
        link.tarefa = { title: found.task.title, status: found.task.status, projectId: found.project.id, arquivada: found.trashed };
      }
    }
  }
  res.json({ pedido, itens, origens, anexos, vinculos, comentarios, eventos, visualizacoes, versoes, ordemServico, cancelarOS, oficinaHistorica, previsao, oficinaId: oficina?.id || null });
}));

router.post("/pedidos/:id/visualizar", handle(async (req, res) => {
  const { id } = req.params;
  if (!validId(id)) fail(404, "Pedido não encontrado.");
  await ensureProfilePhotoSchema();
  const result = await q(`INSERT INTO cp_visualizacoes (pedido_id,usuario_id,nome,foto_url,primeira,ultima)
    SELECT p.id,u.id,u.nome,u.foto_url,UTC_TIMESTAMP(3),UTC_TIMESTAMP(3)
    FROM cp_pedidos p JOIN usuarios u ON u.id=? WHERE p.id=?
    ON DUPLICATE KEY UPDATE nome=VALUES(nome),foto_url=VALUES(foto_url),ultima=VALUES(ultima)`, [req.usuario.id, id]);
  // MySQL can report zero when two requests share the same timestamp.
  if (!result.affectedRows && !(await q("SELECT id FROM cp_pedidos WHERE id=?", [id])).length) fail(404, "Pedido não encontrado.");
  res.sendStatus(204);
}));

router.get("/pedidos/:id/versoes/:vid", handle(async (req, res) => {
  action(req, "historico");
  const { id, vid } = req.params;
  if (!validId(id) || !validId(vid)) fail(404, "Versão não encontrada.");
  const [versao] = await q(`SELECT id,restaurante,cnpj_formatado,${day("emissao")} emissao,${at("recebido_em")} recebido_em
    FROM cp_versoes WHERE id=? AND pedido_id=?`, [vid, id]);
  if (!versao) fail(404, "Versão não encontrada.");
  const [itens, arquivos] = await Promise.all([
    q("SELECT * FROM cp_itens WHERE versao_id=? ORDER BY ordem", [vid]),
    q(`SELECT i.id,i.nome FROM cp_importacoes i JOIN cp_versao_origens o ON o.importacao_id=i.id WHERE o.versao_id=?`, [vid]),
  ]);
  res.json({ versao, itens, arquivos });
}));

router.get("/pedidos/:id/:tipo/:arquivo", handle(async (req, res) => {
  const { id, tipo, arquivo } = req.params;
  if (!validId(id) || !validId(arquivo) || !["originais", "anexos"].includes(tipo)) fail(404, "Arquivo não encontrado.");
  const original = tipo === "originais";
  const [file] = original ? await q(`SELECT imp.nome,a.conteudo,p.versao_id=v.id AS atual
      FROM cp_importacoes imp JOIN cp_arquivos a ON imp.arquivo_id=a.id
      JOIN cp_versao_origens o ON o.importacao_id=imp.id JOIN cp_versoes v ON v.id=o.versao_id
      JOIN cp_pedidos p ON p.id=v.pedido_id WHERE p.id=? AND imp.id=? ORDER BY atual DESC LIMIT 1`, [id, arquivo])
    : await q(`SELECT c.nome,a.conteudo FROM cp_anexos c JOIN cp_arquivos a ON a.id=c.arquivo_id
      WHERE c.pedido_id=? AND c.id=?`, [id, arquivo]);
  if (!file) fail(404, "Arquivo não encontrado.");
  if (original && !file.atual) action(req, "historico");
  if (original && req.query.ver === "1") return res.type("text/plain").send(decodificarPedidos(file.conteudo));
  res.attachment(nomeArquivo(file.nome)).type("application/octet-stream").send(file.conteudo);
}));

function mutation(work, {lixeira=false}={}) {
  return handle(async (req, res) => {
    if (!validId(req.params.id)) fail(404, "Pedido não encontrado.");
    const result = await transaction(async execute => {
      const [order] = await execute(`SELECT p.id,p.status,p.tipo,p.arquivado,p.excluido_em,p.responsavel_id,p.cliente,p.numero,
        ${day("p.prazo")} prazo,v.restaurante FROM cp_pedidos p JOIN cp_versoes v ON v.id=p.versao_id WHERE p.id=? FOR UPDATE`, [req.params.id]);
      if (!order) fail(404, "Pedido não encontrado.");
      if(order.excluido_em && !lixeira)fail(409,"Pedido na lixeira. Restaure antes de alterar.");
      return work(req, order, execute);
    });
    res.json(result ?? { ok: true });
  });
}

router.post("/pedidos/:id/lixeira",requireAction("central-pedidos","excluir"),mutation(async(req,order,db)=>{
  action(req,"excluir");
  const restaurar=req.body?.restaurar;
  if(typeof restaurar!=="boolean")fail(400,"Escolha excluir ou restaurar.");
  if(restaurar){
    if(!order.excluido_em)return {ok:true};
    await db("UPDATE cp_pedidos SET arquivado=excluido_arquivado_anterior,excluido_em=NULL,excluido_por=NULL,excluido_arquivado_anterior=0 WHERE id=?",[order.id]);
    await evento(db,order.id,req.usuario.id,"pedido_restaurado",{});
  }else{
    if(order.excluido_em)return {ok:true};
    const [pendente]=await db("SELECT pedido_id FROM cp_ordens_servico WHERE pedido_id=? AND bling_id IS NULL",[order.id]);
    if(pendente)fail(409,"Confirme o encaminhamento pendente no ERP antes de excluir.");
    // O arquivamento impede que o pedido excluído seja usado por fluxos existentes.
    // Os vínculos, itens, versões e anexos são preservados; nenhuma OS é excluída.
    await db("UPDATE cp_pedidos SET excluido_arquivado_anterior=arquivado,arquivado=1,excluido_em=UTC_TIMESTAMP(3),excluido_por=? WHERE id=?",[req.usuario.id,order.id]);
    await evento(db,order.id,req.usuario.id,"pedido_excluido",{statusAnterior:order.status});
  }
  return {ok:true};
},{lixeira:true}));

router.post("/pedidos/:id/cancelar-os",requireAction("central-pedidos","editar"),handle(async(req,res)=>{
  action(req,"status");
  if(req.usuario.perfil!=="admin")fail(403,"Cancelamento de OS histórica reservado à administração.");
  await prepararOficina();await ensureHistory();
  return mutation((request,order,db)=>cancelarOSHistorica(db,order,request.body,request.usuario,{operacoes:serviceOperationExists,registrarEvento:evento}))(req,res);
}));

router.patch("/pedidos/:id",requireAction("central-pedidos","editar"), mutation(async (req, order, execute) => {
  const updates = { status: "status", tipo: "status", prazo: "status", arquivado: "arquivar", responsavel_id: "delegar" };
  const received = Object.entries(req.body || {});
  if (!received.length || received.some(([key]) => !Object.hasOwn(updates, key))) fail(400, "Alteração inválida.");
  for (const [key] of received) action(req, updates[key]);
  const { status, tipo, prazo, arquivado, responsavel_id: responsavel } = req.body;
  if (responsavel != null) {
    if (!validId(responsavel)) fail(400, "Selecione um colaborador ativo.");
    const [user] = await execute("SELECT id FROM usuarios WHERE id=? AND ativo=1 FOR UPDATE", [responsavel]);
    if (!user) fail(400, "Selecione um colaborador ativo.");
  }
  if (status !== undefined && (!statuses.includes(status) || [statusEnviadoOS,statusPrevisao].includes(status))) fail(400, "Status inválido.");
  if (tipo != null && !tipos.includes(tipo)) fail(400, "Classificação inválida.");
  if (prazo != null && !validDay(prazo)) fail(400, "Prazo inválido.");
  if (arquivado !== undefined && typeof arquivado !== "boolean") fail(400, "Arquivamento inválido.");
  if (order.status === statusPrevisao && (status !== undefined && status !== statusPrevisao || arquivado === true)) fail(409, "Gerencie o encaminhamento na previsão de OS.");
  if (status !== undefined || tipo !== undefined || prazo !== undefined || arquivado !== undefined) {
    const [transfer] = await execute("SELECT bling_id FROM cp_ordens_servico WHERE pedido_id=?", [order.id]);
    if (transfer && !transfer.bling_id) fail(409, "Verifique o envio da ordem de serviço antes de alterar o andamento ou arquivar.");
    if(transfer?.bling_id && order.status==="cancelado" && status!==undefined && status!=="cancelado")fail(409,"Uma OS vinculada cancelada não pode ser reativada por alteração de status.");
    if (order.status === statusEnviadoOS && (status !== undefined || tipo !== undefined || prazo !== undefined)) {
      fail(409, "Este pedido segue em atendimento na Gestão Empresarial.");
    }
  }
  if (status === "pcp" || status === "producao") {
    const [link] = await execute("SELECT referencia FROM cp_vinculos WHERE pedido_id=? AND tipo='pcp'", [order.id]);
    if (!link) fail(409, "Use a ação Encaminhar ao PCP antes de avançar para este status.");
  }
  const changes = received.filter(([key, value]) => String(order[key]) !== String(key === "arquivado" ? Number(value) : value));
  if (!changes.length) return;
  await execute(`UPDATE cp_pedidos SET ${changes.map(([key]) => `${key}=?`).join(",")} WHERE id=?`,
    [...changes.map(([, value]) => value), order.id]);
  await evento(execute, order.id, req.usuario.id, "pedido_alterado",
    Object.fromEntries(changes.map(([key, value]) => [key, { de: order[key], para: value }])));
}));

router.post("/pedidos/:id/previsao-os",requireAction("central-pedidos","editar"), handle(async(req,res)=>{
  action(req,"status");
  if(!(await moduleActions(req.usuario,"ordem-servico")).receber)fail(403,"Previsão de OS não autorizada.");
  if(!validId(req.params.id))fail(404,"Pedido não encontrado.");
  await prepararOficina();await ensureProfilePhotoSchema();
  const result=await transaction(async db=>{
    const f=await salvarPrevisao(db,req.params.id,{},req.usuario);
    await db(`INSERT INTO cp_visualizacoes(pedido_id,usuario_id,nome,foto_url,primeira,ultima)
      SELECT ?,id,nome,foto_url,UTC_TIMESTAMP(3),UTC_TIMESTAMP(3) FROM usuarios WHERE id=?
      ON DUPLICATE KEY UPDATE ultima=VALUES(ultima)`,[f.pedido,req.usuario.id]);
    if(f.criada)await evento(db,f.pedido,req.usuario.id,"previsao_os_enviada",{responsavel_id:f.responsavel,responsavel_anterior:f.responsavelAnterior});
    return {pedido:f.pedido};
  });
  res.json(result);
}));

router.post("/pedidos/:id/ordem-servico",requireAction("central-pedidos","criar"),
  (_req,res) => res.status(410).json({erro:"Integração encerrada. Use Enviar para OS na oficina local."}));

router.post("/pedidos/:id/comentarios",requireAction("central-pedidos","criar"), mutation(async (req, order, execute) => {
  action(req, "comentar");
  const message = text(req.body?.texto, 4000);
  if (!message) fail(400, "Escreva um comentário.");
  await evento(execute, order.id, req.usuario.id, req.body?.ocorrencia === true ? "ocorrencia" : "comentario", { texto: message });
}));

router.post("/pedidos/:id/anexos",requireAction("central-pedidos","criar"), (req, res, next) => {
  if (!req.pedidoAccess.comentar) return res.status(403).json({ erro: "Anexo não autorizado." });
  upload.single("arquivo")(req, res, next);
}, mutation(async (req, order, execute) => {
  if (!req.file?.size) fail(400, "Selecione um arquivo.");
  const nome = nomeArquivo(req.file.originalname);
  const arquivo = await guardarArquivo(execute, req.file.buffer);
  const saved = await execute(`INSERT INTO cp_anexos (pedido_id,arquivo_id,nome) VALUES (?,?,?)
    ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)`, [order.id, arquivo, nome]);
  await evento(execute, order.id, req.usuario.id, "anexo_adicionado", { nome, anexo: saved.insertId });
  return { id: saved.insertId };
}));

router.post("/pedidos/:id/pcp",requireAction("central-pedidos","editar"), mutation(async (req, order, execute) => {
  action(req, "pcp");
  const [link] = await execute("SELECT referencia FROM cp_vinculos WHERE pedido_id=? AND tipo='pcp'", [order.id]);
  if (link) return link;
  const [transfer] = await execute("SELECT pedido_id FROM cp_ordens_servico WHERE pedido_id=? AND bling_id IS NULL", [order.id]);
  if (transfer) fail(409, "Verifique o envio da ordem de serviço antes de encaminhar ao PCP.");
  if (order.arquivado || ["cancelado",statusEnviadoOS,statusPrevisao].includes(order.status) ||
      (order.status === "concluido" && (req.body?.paraOrdemServico !== true || !await serviceOrderAccess(req)))) fail(409, "Pedido inativo.");
  if (!order.tipo) fail(409, "Classifique o pedido antes de encaminhar ao PCP.");
  await execute(`INSERT INTO cp_vinculos VALUES (?,'pcp',?,?,UTC_TIMESTAMP(3))`, [order.id, order.id, req.usuario.id]);
  await execute("UPDATE cp_pedidos SET status='pcp' WHERE id=?", [order.id]);
  await evento(execute, order.id, req.usuario.id, "encaminhado_pcp", { statusAnterior: order.status, tipo: order.tipo });
  return { referencia: order.id };
}));

router.post("/pedidos/:id/op",requireAction("central-pedidos","editar"), mutation(async (req, order, execute) => {
  action(req, "pcp");
  const referencia = req.body?.referencia;
  if (!validId(referencia)) fail(400, "Informe o número da ordem de produção existente.");
  const [pcp] = await execute("SELECT referencia FROM cp_vinculos WHERE pedido_id=? AND tipo='pcp'", [order.id]);
  if (!pcp || order.arquivado || order.status === statusEnviadoOS) fail(409, "O pedido precisa estar ativo e encaminhado ao PCP.");
  const [transfer] = await execute("SELECT pedido_id FROM cp_ordens_servico WHERE pedido_id=?", [order.id]);
  if (transfer) fail(409, "Verifique o envio da ordem de serviço antes de alterar o vínculo da produção.");
  const [existing] = await execute("SELECT referencia FROM cp_vinculos WHERE pedido_id=? AND tipo='op'", [order.id]);
  if (existing) {
    if (String(existing.referencia) === String(referencia)) return existing;
    if (req.body?.corrigir !== true || !await serviceOrderAccess(req)) fail(409, "O pedido já tem uma ordem de produção vinculada.");
  }
  try {
    if (existing) {
      await execute("UPDATE cp_vinculos SET referencia=?,ator_id=?,criado_em=UTC_TIMESTAMP(3) WHERE pedido_id=? AND tipo='op'",
        [referencia, req.usuario.id, order.id]);
    } else {
      await execute("INSERT INTO cp_vinculos VALUES (?,'op',?,?,UTC_TIMESTAMP(3))", [order.id, referencia, req.usuario.id]);
    }
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") fail(409, "A ordem de produção já está vinculada a outro pedido.");
    throw error;
  }
  await evento(execute, order.id, req.usuario.id, "op_vinculada", { referencia, anterior: existing?.referencia });
  return { referencia: Number(referencia) };
}));

router.post("/pedidos/:id/tarefa",requireAction("central-pedidos","criar"), handle(async (req, res) => {
  action(req, "tarefas");
  if (!validId(req.params.id)) fail(404, "Pedido não encontrado.");
  const policy = await taskPolicy(req.usuario);
  if (req.usuario.perfil !== "admin" && !policy.grants["tasks.create"]) fail(403, "Criação de tarefas não autorizada.");
  req.taskPolicy = policy;
  await ensureTaskBoard();
  return criarTarefa(req, res);
}));

const criarTarefa = mutation(async (req, order, execute) => {
  const [link] = await execute("SELECT referencia FROM cp_vinculos WHERE pedido_id=? AND tipo='tarefa'", [order.id]);
  if (link) return link;
  if (order.arquivado) fail(409, "Pedido arquivado.");
  const { projeto: projectId, prioridade = "normal" } = req.body || {};
  if (!validId(projectId) || !priorities.includes(prioridade)) fail(400, "Projeto ou prioridade inválidos.");
  const [row] = await execute("SELECT state_json FROM rp_task_board WHERE id=1 FOR UPDATE");
  const state = json(row.state_json);
  const project = state.projects.find(project => String(project.id) === String(projectId));
  if (!project || project.archivedAt || project.visibility === "private") fail(409, "Escolha um projeto de equipe ativo.");
  const user = req.usuario;
  const grant = key => user.perfil === "admin" || req.taskPolicy.grants[key];
  const [owner] = order.responsavel_id && grant("tasks.assign") ? await execute("SELECT id,nome,email FROM usuarios WHERE id=? AND ativo=1", [order.responsavel_id]) : [];
  const taskOwner = owner || user;
  let id;
  do { id = Date.now() * 1000 + randomInt(1000); } while (findTaskInBoard(state, id));
  const section = pedidoMode() === "homologacao" ? "/colaborador/homologacao/" : "/colaborador/oficial/";
  state.tasks.push({
    id, projectId: Number(projectId), title: `Pedido #${order.numero} · ${order.restaurante}`, owner: taskOwner.nome,
    ownerId: taskOwner.id, ownerEmail: taskOwner.email || "", status: "a_fazer",
    due: grant("tasks.due") ? order.prazo || "" : "", manager: user.nome, createdById: user.id,
    note: `${order.cliente}\n${section}?pedido=${order.id}`,
    priority: grant("tasks.priority") ? prioridade : "normal", checklist: [], comments: [],
  });
  const payload = JSON.stringify(state);
  if (state.tasks.length > 10000 || payload.length > 3000000) fail(409, "O quadro de tarefas atingiu o limite.");
  await execute("UPDATE rp_task_board SET state_json=?,revision=revision+1 WHERE id=1", [payload]);
  await execute("INSERT INTO cp_vinculos VALUES (?,'tarefa',?,?,UTC_TIMESTAMP(3))", [order.id, id, user.id]);
  await evento(execute, order.id, user.id, "tarefa_criada", { id, projeto: projectId });
  return { referencia: id };
});

export default router;




import { randomUUID } from "node:crypto";
import { q, transaction } from "./db.js";
import { contactPayload, normalizeCnpj } from "./bling-catalog.js";
import { evento } from "./central-pedidos-import.js";

export const statusEnviadoOS = "enviado_os";
export const podeEnviarOS = status => !["novo", "cancelado", statusEnviadoOS].includes(status);
export const permissaoCriarOS = "bling.vendas.criar_os";
const pageSize = 100;
const pendingOrderMessage = "A criação da OS ainda não pôde ser confirmada. Use Verificar no Bling para consultar o envio e evitar uma segunda ordem.";
const isoDate = field => `DATE_FORMAT(${field},'%Y-%m-%d')`;
const validId = id => /^[1-9]\d{0,15}$/.test(String(id)) && Number.isSafeInteger(Number(id));
const datePtBr = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" });

function fail(status, message, code) {
  throw Object.assign(new Error(message), { status, code });
}

function rejected(status, operation) {
  if (status === 401 || status === 403) fail(403, `O Bling não autorizou ${operation}. Confira os escopos e reconecte a integração.`);
  if (status === 429) fail(429, "O Bling atingiu o limite de consultas. Tente novamente em instantes.");
  if (status === 400 || status === 422) fail(409, `O Bling recusou os dados para ${operation}. Confira os dados do pedido e do cadastro no ERP.`);
  fail(503, `O Bling está indisponível para ${operation}.`);
}

async function read(bling, path, operation, options) {
  const response = await bling.request(path, options).catch(() => null);
  if (!response?.ok) rejected(response?.status, operation);
  const result = await response.json().catch(() => null);
  if (result?.data == null) rejected(502, operation);
  return result.data;
}

async function page(bling, resource, params, pagina, operation) {
  const query = new URLSearchParams({ ...params, pagina, limite: pageSize });
  const rows = await read(bling, resource + "?" + query, operation);
  if (!Array.isArray(rows)) rejected(502, operation);
  return rows;
}

async function findRecord(bling, resource, params, match, operation) {
  for (let number = 1; number <= 20; number++) {
    const rows = await page(bling, resource, params, number, operation);
    const matches = rows.filter(match);
    if (matches.length > 1 || (matches.length && !validId(matches[0].id))) {
      fail(409, "O Bling retornou registros sem identificação única. Confira o cadastro no ERP.");
    }
    if (matches.length) return matches[0];
    if (rows.length < pageSize) return null;
  }
  fail(409, "A busca no Bling excedeu o limite de páginas sem localizar o registro.");
}

async function post(bling, resource, body, discard, operation, pendingMessage) {
  const result = await bling.request(resource, { method: "POST", body }).catch(() => null);
  if (result && [400, 401, 403, 404, 405, 422, 429].includes(result.status)) {
    await result.body?.cancel().catch(() => {});
    await discard();
    rejected(result.status, operation);
  }
  const payload = await result?.json().catch(() => null);
  if (!result?.ok || !validId(payload?.data?.id)) fail(409, pendingMessage, resource === "ordens/servico" ? "ordem_pendente" : undefined);
  return String(payload.data.id);
}

async function findContact(bling, order, name, userId, canCreate) {
  const document = normalizeCnpj(order.cnpj);
  if (!document) fail(409, "O pedido precisa de um CNPJ válido para localizar o cliente no Bling.");
  const operation = "consultar contatos pelo CNPJ";
  return bling.lockContact(document, async () => {
    const rows = await page(bling, "contatos", { numeroDocumento: document }, 1, operation);
    const matches = rows.filter(row => normalizeCnpj(row.numeroDocumento) === document);
    if (rows.length >= pageSize || matches.length > 1 || (matches.length && !validId(matches[0].id))) {
      fail(409, "Não foi possível identificar um único cliente para este CNPJ. Confira os contatos do Bling.");
    }
    const discard = () => q("DELETE FROM cp_contatos_bling_pendentes WHERE cnpj=?", [document]);
    const [customer] = matches;
    if (customer) {
      if (["I", "E"].includes(customer.situacao)) fail(409, "O cadastro deste CNPJ está inativo ou excluído. Regularize-o no Bling.");
      await discard();
      return String(customer.id);
    }
    const pending = "A criação do contato já foi solicitada. Confira o cadastro pelo CNPJ no Bling antes de prosseguir.";
    const [reserved] = await q("SELECT cnpj FROM cp_contatos_bling_pendentes WHERE cnpj=?", [document]);
    if (reserved) fail(409, pending);
    if (!canCreate) fail(403, "CNPJ sem cadastro. A operação requer permissão para incluir o cliente no Bling.");
    const payload = contactPayload({ nome: name, fantasia: order.restaurante, tipo: "J", numeroDocumento: document }, true);
    if (!payload) fail(409, "CNPJ sem cadastro no Bling. Informe a razão social da unidade para cadastrar o cliente.", "razao_social");
    await q("INSERT INTO cp_contatos_bling_pendentes (cnpj) VALUES (?)", [document]);
    const id = await post(bling, "contatos", payload, discard, "cadastrar o contato", pending);
    // A reserva só é liberada quando uma consulta pelo CNPJ já consegue localizar o contato.
    await bling.confirmWrite(userId, "contatos", id, payload);
    return id;
  }, () => fail(409, "O CNPJ já está sendo processado. Tente novamente em instantes."));
}

export function buildServiceOrder(order, items, transfer) {
  const line = item => [
    item.codigo && `Item ${item.codigo}`, item.descricao, item.observacao,
    item.quantidade != null ? `Qtd. ${Number(item.quantidade)}` : null,
    item.reais != null ? `R$ ${Number(item.reais).toLocaleString("pt-BR")}` : null,
    item.dolares != null ? `US$ ${Number(item.dolares).toLocaleString("pt-BR")}` : null
  ].filter(Boolean).join(" · ");
  return {
    contato: { id: Number(transfer.contato_id) },
    data: transfer.data_os,
    ...(transfer.prazo ? { dataPrevista: transfer.prazo } : {}),
    equipamento: order.restaurante,
    descricaoProblema: items.map(item => item.descricao).filter(Boolean).join("\n"),
    observacoes: [
      `Pedido #${order.numero} · ${order.cliente} · ${order.restaurante}`,
      `Emissão do pedido ${order.emissao.split("-").reverse().join("/")} · Recebimento ${datePtBr.format(new Date(order.recebido_em))}`,
      ...items.map(line)
    ].join("\n"),
    observacoesInternas: [
      transfer.marcador, `Central de Pedidos #${order.numero}`,
      transfer.op_numero && `Ordem de produção #${transfer.op_numero}`,
      `Classificação ${transfer.tipo}`, order.responsavel_interno && `Responsável interno ${order.responsavel_interno}`
    ].filter(Boolean).join("\n")
  };
}

async function confirmOrder(transfer, id, number) {
  return transaction(async execute => {
    const [order] = await execute("SELECT status FROM cp_pedidos WHERE id=? FOR UPDATE", [transfer.pedido_id]);
    const [current] = await execute("SELECT bling_id,bling_numero FROM cp_ordens_servico WHERE pedido_id=? AND marcador=?",
      [transfer.pedido_id, transfer.marcador]);
    if (!current) fail(409, pendingOrderMessage, "ordem_pendente");
    if (current.bling_id) return current;
    const bling_numero = number == null ? null : String(number).slice(0, 32);
    const [pcp] = await execute("SELECT referencia FROM cp_vinculos WHERE pedido_id=? AND tipo='pcp'", [transfer.pedido_id]);
    if (!pcp) {
      await execute("INSERT INTO cp_vinculos VALUES (?,'pcp',?,?,UTC_TIMESTAMP(3))",
        [transfer.pedido_id, transfer.pedido_id, transfer.ator_id]);
      await evento(execute, transfer.pedido_id, transfer.ator_id, "encaminhado_pcp",
        { statusAnterior: order.status, tipo: transfer.tipo });
    }
    await execute("UPDATE cp_ordens_servico SET bling_id=?,bling_numero=? WHERE pedido_id=?", [id, bling_numero, transfer.pedido_id]);
    await execute("UPDATE cp_pedidos SET status=?,tipo=?,prazo=? WHERE id=?",
      [statusEnviadoOS, transfer.tipo, transfer.prazo, transfer.pedido_id]);
    await evento(execute, transfer.pedido_id, transfer.ator_id, "ordem_servico_enviada",
      { referencia: id, numero: bling_numero, op: transfer.op_numero });
    return { bling_id: id, bling_numero };
  });
}

async function confirmPending(bling, transfer) {
  const match = row => String(row.contato?.id) === transfer.contato_id
    && row.observacoesInternas?.split(/\r?\n/).includes(transfer.marcador);
  const { data_os, contato_id } = transfer;
  const row = await findRecord(bling, "ordens/servico", { idContato: contato_id, dataInicial: data_os, dataFinal: data_os },
    match, "verificar a ordem de serviço");
  if (!row) fail(409, pendingOrderMessage, "ordem_pendente");
  const confirmed = await confirmOrder(transfer, String(row.id), row.numero);
  await bling.refresh().catch(() => {});
  return confirmed;
}

export async function enviarOrdemServico({ bling, orderId, userId, canCreateContact, today, tipo, prazo, razaoSocial }) {
  const [existing] = await q(`SELECT *,${isoDate("data_os")} data_os,${isoDate("prazo")} prazo FROM cp_ordens_servico WHERE pedido_id=?`, [orderId]);
  if (existing?.bling_id) return { bling_id: existing.bling_id, bling_numero: existing.bling_numero };
  if (!bling.configured()) fail(503, "A conexão com o Bling precisa ser configurada na Gestão Empresarial.");
  await bling.ready();
  if (existing) return confirmPending(bling, existing);

  const [order] = await q(`SELECT p.id,p.versao_id,p.numero,p.cnpj,p.cliente,p.status,p.arquivado,p.tipo,${isoDate("p.prazo")} prazo,
    ${isoDate("v.emissao")} emissao,DATE_FORMAT(p.recebido_em,'%Y-%m-%dT%H:%i:%sZ') recebido_em,
    v.restaurante,u.nome responsavel_interno,op.referencia op_numero
    FROM cp_pedidos p JOIN cp_versoes v ON v.id=p.versao_id LEFT JOIN usuarios u ON u.id=p.responsavel_id
    LEFT JOIN cp_vinculos pcp ON pcp.pedido_id=p.id AND pcp.tipo='pcp'
    LEFT JOIN cp_vinculos op ON op.pedido_id=pcp.pedido_id AND op.tipo='op' WHERE p.id=?`, [orderId]);
  if (!order) fail(404, "Pedido não encontrado.");
  if (order.arquivado || !podeEnviarOS(order.status)) fail(409, "O pedido precisa estar ativo e analisado para seguir para a OS.");
  if (!tipo) fail(409, "Classifique o pedido antes de enviar para ordem de serviço.");
  const production = order.op_numero
    ? await findRecord(bling, "ordens-producao", {}, row => String(row.numero) === String(order.op_numero), "consultar a ordem de produção")
    : null;
  if (order.op_numero && !production) fail(409, "A ordem de produção vinculada não foi localizada no Bling. Confira seu número no PCP.");
  // Verifica a consulta do módulo antes de tentar criar um contato.
  await page(bling, "ordens/servico", { dataInicial: today, dataFinal: today }, 1, "consultar ordens de serviço");
  const items = await q("SELECT codigo,descricao,observacao,quantidade,reais,dolares FROM cp_itens WHERE versao_id=? ORDER BY ordem", [order.versao_id]);
  const contact = await findContact(bling, order, razaoSocial, userId, canCreateContact);
  const transfer = {
    pedido_id: order.id, versao_id: order.versao_id, ator_id: userId, marcador: "Rodrinoxpro CP " + randomUUID(),
    contato_id: contact, op_id: production ? String(production.id) : null,
    op_numero: production ? String(production.numero) : null, data_os: today, tipo, prazo,
  };
  const payload = buildServiceOrder(order, items, transfer);
  await transaction(async execute => {
    const [current] = await execute(`SELECT p.status,p.versao_id,p.arquivado,p.tipo,${isoDate("p.prazo")} prazo,l.referencia op_numero
      FROM cp_pedidos p LEFT JOIN cp_vinculos l ON l.pedido_id=p.id AND l.tipo='op' WHERE p.id=? FOR UPDATE`, [order.id]);
    if (!current || current.arquivado || current.status !== order.status || current.versao_id !== order.versao_id ||
        current.op_numero !== order.op_numero || current.tipo !== order.tipo || current.prazo !== order.prazo) {
      fail(409, "O pedido mudou durante a preparação. Reabra-o e confira os dados.");
    }
    const [reserved] = await execute("SELECT pedido_id FROM cp_ordens_servico WHERE pedido_id=?", [order.id]);
    if (reserved) fail(409, pendingOrderMessage, "ordem_pendente");
    await execute(`INSERT INTO cp_ordens_servico
      (pedido_id,versao_id,ator_id,marcador,contato_id,op_id,op_numero,data_os,tipo,prazo) VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [order.id, order.versao_id, userId, transfer.marcador, contact, transfer.op_id, transfer.op_numero, today, tipo, prazo]);
  });
  const discard = () => q("DELETE FROM cp_ordens_servico WHERE pedido_id=? AND marcador=? AND bling_id IS NULL",
    [order.id, transfer.marcador]);
  const id = await post(bling, "ordens/servico", payload, discard, "criar a ordem de serviço", pendingOrderMessage);
  const result = await confirmOrder(transfer, id, null);
  await bling.confirmWrite(userId, "ordensServico", id, payload);
  try {
    const detail = await read(bling, "ordens/servico/" + id, "consultar o número da ordem de serviço");
    if (String(detail.id) === id && detail.numero != null) {
      result.bling_numero = String(detail.numero).slice(0, 32);
      await q("UPDATE cp_ordens_servico SET bling_numero=? WHERE pedido_id=? AND bling_id=?", [result.bling_numero, order.id, id]);
    }
  } catch {
    // O ID confirmado já permite abrir a ordem no ERP.
  }
  return result;
}

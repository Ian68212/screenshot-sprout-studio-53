import { createHash } from "node:crypto";
import { serviceOperationExists } from "./service-order-operations.js";
import { isBlingDate, isBlingId } from "./bling-finance.js";
import { normalizeServiceValue, orderValues, serviceTotals } from "./bling-service-order-values.js";

const dateRanges = ["data", "dataPrevista", "dataConclusao", "dataSaida", "dataGarantia"];
const dates = ["data", "dataPrevista", "dataConclusao", "dataSaida"];
const times = ["horaInicio", "horaFim"];
const textFields = ["equipamento", "numeroSerieEquipamento", "descricaoProblema", "observacoes",
  "observacoesServico", "observacoesInternas", "garantia", "tecnico"];
const numbers = ["diasGarantia"];
const flags = ["orcar", "orcado"];
const editable = new Set([...dates, ...times, ...textFields, ...numbers, ...flags, ...orderValues]);
const orderFields = ["numero", ...editable, "totalPecas", "totalServicos", "total"];
const marker = /^Rodrinoxpro CP [a-f0-9-]{36}$/i;
const officialOrigin = req => req.is("application/json") && req.get("origin") === "https://rodrinoxpro.com.br";
const path = "ordens/servico";

export function serviceOrderFilters(input) {
  const filters = new URLSearchParams();
  for (const field of dateRanges) {
    const from = input[field + "Inicial"];
    const to = input[field + "Final"];
    if ((from && !isBlingDate(from)) || (to && !isBlingDate(to)) || (from && to && from > to)) return null;
    if (from) filters.set(field + "Inicial", from);
    if (to) filters.set(field + "Final", to);
  }
  for (const key of ["numero", "numeroSerie", "idContato", "idVendedor", "situacao"]) {
    const value = input[key];
    if (!value) continue;
    if (typeof value !== "string" || (["numero", "numeroSerie"].includes(key) ? value.length > 100 : !isBlingId(value))) return null;
    filters.set(key === "situacao" ? "idsSituacoes[]" : key, value.trim());
  }
  return filters;
}

function version(order) {
  return createHash("sha256").update(JSON.stringify(order)).digest("hex");
}

export function serviceOrderUpdate(order, changes) {
  if (!changes || typeof changes !== "object" || Array.isArray(changes) || !isBlingId(order?.contato?.id)) return null;
  const fields = Object.keys(changes);
  if (!fields.length || fields.some(key => !editable.has(key))) return null;
  const body = Object.fromEntries(orderFields.filter(key => Object.hasOwn(order, key)).map(key => [key, order[key]]));
  for (const [key, value] of Object.entries(changes)) {
    if (orderValues.has(key)) {
      const normalized = normalizeServiceValue(key, value);
      if (normalized === undefined) return null;
      if (normalized === null) delete body[key];
      else body[key] = normalized;
      continue;
    }
    if (dates.includes(key) && value !== "" && !isBlingDate(value)) return null;
    if (times.includes(key) && (typeof value !== "string" || (value && !/^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(value)))) return null;
    if (textFields.includes(key) && (typeof value !== "string" || value.length > 16000)) return null;
    if (numbers.includes(key) && (!Number.isSafeInteger(value) || value < 0 || value > 36500)) return null;
    if (flags.includes(key) && typeof value !== "boolean") return null;
    if ((dates.includes(key) || times.includes(key)) && value === "") delete body[key];
    else body[key] = value;
  }
  if (Object.hasOwn(changes, "observacoesInternas")) {
    const technical = String(order.observacoesInternas ?? "").split(/\r?\n/).filter(line => marker.test(line));
    const content = changes.observacoesInternas.split(/\r?\n/).filter(line => !marker.test(line));
    body.observacoesInternas = [...technical, ...content].join("\n");
  }
  return serviceTotals(body, fields) ? body : null;
}

function remoteError(res, response, operation) {
  const status = response?.status;
  const retry = response?.headers.get("Retry-After");
  if (status === 429 && retry) res.set("Retry-After", retry);
  const message = {
    400: "O ERP recusou os dados enviados. Revise os campos da ordem.",
    403: "A integração precisa de permissão para esta operação.",
    404: "O registro solicitado não foi encontrado.",
    429: "O ERP pediu uma pausa entre consultas. Tente novamente em instantes.",
  }[status] ?? (operation === "write"
    ? "A gravação não foi confirmada. Consulte a ordem antes de tentar novamente."
    : "Não foi possível consultar o ERP.");
  return res.status([400,403,404,429].includes(status) ? status : 502).json({ erro: message, statusBling: status });
}

export function mountServiceOrders(router, { guard, request, lock, audit, invalidate, configured, readStored, saveStored, q }) {
  const view = "bling.vendas.ver";
  const edit = "bling.vendas.editar_os";
  const create = "bling.vendas.criar_os";
  const remove = "bling.vendas.excluir_os";
  let statusRequest;
  const statusKey = "service-orders:statuses";

  async function listStatuses() {
    const cached = await readStored(statusKey);
    if (cached) return { data: cached };
    if (!statusRequest) statusRequest = (async () => {
      const modules = await request("situacoes/modulos");
      if (!modules.ok) return { error: modules };
      const normalize = value => String(value ?? "").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();
      const candidates = ((await modules.json())?.data ?? []).filter(item =>
        [item.nome, item.descricao].some(name => /^(ordem|ordens) (de )?servico(s)?$/.test(normalize(name))));
      if (candidates.length !== 1 || !isBlingId(candidates[0].id)) return { data: [] };
      const response = await request("situacoes/modulos/" + candidates[0].id);
      if (!response.ok) return { error: response };
      const data = ((await response.json())?.data ?? []).filter(item => isBlingId(item.id) && typeof item.nome === "string")
        .map(({ id, nome }) => ({ id, nome }));
      if (data.length) await saveStored(statusKey, data, 300);
      return { data };
    })().finally(() => { statusRequest = null; });
    return statusRequest;
  }

  async function loadOrder(req, res) {
    if (!configured()) { res.status(503).json({ erro: "Configure a integração do ERP." }); return null; }
    if (!isBlingId(req.params.id)) { res.sendStatus(400); return null; }
    const upstream = await request(path + "/" + req.params.id).catch(() => null);
    if (!upstream?.ok) {
      await upstream?.body?.cancel().catch(() => {});
      remoteError(res, upstream, "read");
      return null;
    }
    const order = (await upstream.json())?.data;
    if (String(order?.id) !== req.params.id || !isBlingId(order?.contato?.id)) {
      res.status(502).json({ erro: "O ERP retornou uma ficha incompleta. Atualize a consulta." });
      return null;
    }
    return order;
  }

  async function complete(req, res, url, method, fields, body) {
    const response = await request(url, { method, body }).catch(() => null);
    await response?.body?.cancel().catch(() => {});
    if (!response?.ok) return remoteError(res, response, "write");
    const outcomes = await Promise.allSettled([invalidate(), audit(req.usuario.id, "ordensServico", req.params.id, method, fields)]);
    res.json({ ok: true, aviso: outcomes.some(outcome => outcome.status === "rejected")
      ? "Gravação confirmada. A atualização da consulta ou da auditoria está pendente." : undefined });
  }

  let requestsTable;
  const ensureRequests = () => requestsTable ??= q(`CREATE TABLE IF NOT EXISTS rp_os_criacoes (
    request_id CHAR(36) PRIMARY KEY, usuario_id BIGINT UNSIGNED NOT NULL, revisao CHAR(64) NOT NULL,
    ordem_id VARCHAR(18) NULL
  ) ENGINE=InnoDB`).catch(error => { requestsTable = undefined; throw error; });

  router.post("/ordens-servico", ...guard(create, async (req, res) => {
    if (!officialOrigin(req)) return res.sendStatus(403);
    if (!configured()) return res.status(503).json({ erro: "Configure a integração do ERP." });
    const { requestId, dados } = req.body ?? {};
    if (typeof requestId !== "string" || !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(requestId)) return res.sendStatus(400);
    const body = serviceOrderUpdate({ contato: dados?.contato }, dados);
    if (!body) return res.status(400).json({ erro: "Confira o cliente, os itens e o total das parcelas." });
    const revision = version(body);
    await ensureRequests();
    await lock("os/criar/" + requestId, async () => {
      const [saved] = await q("SELECT usuario_id,revisao,ordem_id FROM rp_os_criacoes WHERE request_id=?", [requestId]);
      if (saved) {
        if (String(saved.usuario_id) !== String(req.usuario.id)) return res.sendStatus(404);
        if (saved.ordem_id && saved.revisao === revision) return res.json({ id: saved.ordem_id });
        return res.status(409).json({ pendente: true, erro: "O envio já foi registrado. Confira a lista de ordens antes de criar outra." });
      }
      await q("INSERT INTO rp_os_criacoes (request_id,usuario_id,revisao) VALUES (?,?,?)", [requestId, req.usuario.id, revision]);
      const result = await request(path, { method: "POST", body }).catch(() => null);
      if (result && [400,401,403,404,405,422,429].includes(result.status)) {
        await result.body?.cancel().catch(() => {});
        await q("DELETE FROM rp_os_criacoes WHERE request_id=?", [requestId]);
        return remoteError(res, result, "write");
      }
      const data = await result?.json().catch(() => null);
      if (!result?.ok || !isBlingId(data?.data?.id)) {
        return res.status(502).json({ pendente: true, erro: "Envio sem confirmação. Confira se a ordem apareceu na lista." });
      }
      const id = String(data.data.id);
      await q("UPDATE rp_os_criacoes SET ordem_id=? WHERE request_id=?", [id, requestId]);
      await Promise.allSettled([invalidate(), audit(req.usuario.id, "ordensServico", id, "POST", Object.keys(body))]);
      res.status(201).json({ id });
    }, res);
  }));

  router.get("/ordens-servico/referencias/:tipo", ...guard(view, async (req, res) => {
    if (!configured()) return res.status(503).json({ erro: "Configure a integração do ERP." });
    const term = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const type = req.params.tipo;
    const products = ["peca","servico"].includes(type);
    const params = new URLSearchParams({ pagina: "1", limite: "20" });
    const lookups = { contato: ["contatos", "pesquisa"], vendedor: ["vendedores", "nomeContato"], pagamento: ["formas-pagamentos", "descricao"] };
    if (products) {
      if (term.length < 2 || term.length > 100) return res.sendStatus(400);
      params.set("tipo", type === "peca" ? "P" : "S");
      params.set(req.query.codigo === "1" ? "codigos[]" : "nome", term);
    } else if (!Object.hasOwn(lookups, type) || term.length < 2 || term.length > 100) return res.sendStatus(400);
    else params.set(lookups[type][1], term);
    const result = await request((products ? "produtos" : lookups[type][0]) + "?" + params).catch(() => null);
    if (!result?.ok) {
      await result?.body?.cancel().catch(() => {});
      return remoteError(res, result, "read");
    }
    const { data } = await result.json();
    const rows = Array.isArray(data) ? data : data?.id ? [data] : [];
    res.json({ data: rows.filter(row => isBlingId(row.id) && !["I", "E"].includes(row.situacao)).map(row => ({
      id: String(row.id), nome: row.nome || row.contato?.nome || row.descricao || "Cadastro " + row.id,
      ...(products ? { codigo: row.codigo, unidade: row.unidade, preco: row.preco } : {}),
    })) });
  }));

  router.get("/ordens-servico/situacoes", ...guard(view, async (_req, res) => {
    if (!configured()) return res.status(503).json({ erro: "Configure a integração do ERP." });
    const result = await listStatuses();
    if (result.error) return remoteError(res, result.error, "read");
    res.json({ data: result.data });
  }));

  router.get("/ordens-servico/:id/edicao", ...guard(edit, async (req, res) => {
    const order = await loadOrder(req, res);
    if (order) res.json({ data: order, versao: version(order) });
  }));

  router.patch("/ordens-servico/:id", ...guard(edit, async (req, res) => {
    if (!officialOrigin(req)) return res.sendStatus(403);
    if (!isBlingId(req.params.id) || !/^[a-f0-9]{64}$/.test(req.body?.versao ?? "")) return res.sendStatus(400);
    await lock("ordem-servico/" + req.params.id, async () => {
      const order = await loadOrder(req, res);
      if (!order) return;
      if (version(order) !== req.body.versao) return res.status(409).json({ erro: "A ordem mudou desde a consulta. Reabra a ficha antes de alterar." });
      const body = serviceOrderUpdate(order, req.body.dados);
      if (!body) return res.status(400).json({ erro: "Revise os dados da ordem e confira se a soma das parcelas corresponde ao total." });
      const financialFields = ["contato", "loja", "vendedor", "categoria", "pecas", "servicos", "parcelas", "desconto", "valorFrete"];
      if (Object.keys(req.body.dados).some(key => financialFields.includes(key)) && await serviceOperationExists(q, req.params.id)) {
        return res.status(409).json({ erro: "Esta OS tem lançamentos registrados. Os dados de faturamento e itens precisam ser revisados junto com os lançamentos." });
      }
      await complete(req, res, path + "/" + req.params.id, "PUT", Object.keys(req.body.dados), body);
    }, res);
  }));

  router.patch("/ordens-servico/:id/situacao", ...guard(edit, async (req, res) => {
    if (!officialOrigin(req)) return res.sendStatus(403);
    if (!configured()) return res.status(503).json({ erro: "Configure a integração do ERP." });
    const { situacao } = req.body ?? {};
    if (!isBlingId(req.params.id) || !isBlingId(situacao)) return res.sendStatus(400);
    const result = await listStatuses();
    if (result.error) return remoteError(res, result.error, "read");
    if (!result.data.some(item => String(item.id) === String(situacao))) {
      return res.status(400).json({ erro: "A situação selecionada não está disponível para ordens de serviço." });
    }
    await lock("ordem-servico/" + req.params.id,
      () => complete(req, res, path + "/" + req.params.id + "/situacoes/" + situacao, "PATCH", ["situacao"]), res);
  }));

  router.delete("/ordens-servico/:id", ...guard(remove, async (req, res) => {
    if (!officialOrigin(req)) return res.sendStatus(403);
    if (!isBlingId(req.params.id) || req.body?.confirmar !== req.params.id) {
      return res.status(400).json({ erro: "Confirme o identificador da ordem que será excluída." });
    }
    await lock("ordem-servico/" + req.params.id, async () => {
      const order = await loadOrder(req, res);
      if (!order) return;
      if (await serviceOperationExists(q, req.params.id)) {
        return res.status(409).json({ erro: "Esta OS tem operações financeiras, fiscais ou de estoque registradas." });
      }
      // Uma exclusão no ERP não deve deixar um pedido de origem apontando para uma OS removida.
      const linked = await q("SELECT pedido_id FROM cp_ordens_servico WHERE bling_id=? LIMIT 1", [req.params.id])
        .catch(error => { if (error.code !== "ER_NO_SUCH_TABLE") throw error; return []; });
      if (linked.length || String(order.observacoesInternas ?? "").split(/\r?\n/).some(line => marker.test(line))) {
        return res.status(409).json({ erro: "Esta OS tem vínculo ativo com a Central de Pedidos e precisa ser desvinculada antes da exclusão." });
      }
      const pendingPhotos = await q("SELECT id FROM rp_os_fotos_fila WHERE ordem_id=? AND confirmado_em IS NULL LIMIT 1", [req.params.id])
        .catch(error => { if (error.code !== "ER_NO_SUCH_TABLE") throw error; return []; });
      if (pendingPhotos.length) return res.status(409).json({ erro: "Esta OS tem fotos pendentes de envio ao Bling." });
      const attachment = await q("SELECT id FROM rp_os_anexos WHERE ordem_id=? LIMIT 1", [req.params.id])
        .catch(error => { if (error.code !== "ER_NO_SUCH_TABLE") throw error; return []; });
      if (attachment.length) return res.status(409).json({ erro: "Esta OS possui anexos arquivados no portal. A exclusão ficaria com documentos sem vínculo." });
      await complete(req, res, path + "/" + req.params.id, "DELETE", ["exclusao"]);
    }, res);
  }));
}

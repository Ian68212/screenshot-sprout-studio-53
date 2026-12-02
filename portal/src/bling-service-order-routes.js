import { createHash } from "node:crypto";
import { isBlingDate, isBlingId } from "./bling-finance.js";

const dateRanges = ["data", "dataPrevista", "dataConclusao", "dataSaida", "dataGarantia"];
const dates = ["data", "dataPrevista", "dataConclusao", "dataSaida"];
const times = ["horaInicio", "horaFim"];
const textFields = ["equipamento", "numeroSerieEquipamento", "descricaoProblema", "observacoes",
  "observacoesServico", "observacoesInternas", "garantia", "tecnico"];
const numbers = ["diasGarantia"];
const flags = ["orcar", "orcado"];
const editable = new Set([...dates, ...times, ...textFields, ...numbers, ...flags]);
const orderFields = ["numero", ...editable, "desconto", "valorFrete", "totalPecas", "totalServicos",
  "total", "tecnicos", "loja", "contato", "vendedor", "categoria", "servicos", "pecas", "parcelas"];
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
  return body;
}

function remoteError(res, response, operation) {
  const status = response?.status;
  const retry = response?.headers.get("Retry-After");
  if (status === 429 && retry) res.set("Retry-After", retry);
  const message = {
    400: "O Bling recusou os dados enviados. Revise os campos da ordem.",
    403: "O aplicativo do Bling precisa de permissão para esta operação.",
    404: "O registro solicitado não foi encontrado no Bling.",
    429: "O Bling pediu uma pausa entre consultas. Tente novamente em instantes.",
  }[status] ?? (operation === "write"
    ? "O Bling não confirmou a gravação. Consulte a ordem antes de tentar novamente."
    : "Não foi possível consultar o Bling.");
  return res.status([400,403,404,429].includes(status) ? status : 502).json({ erro: message, statusBling: status });
}

export function mountServiceOrders(router, { guard, request, lock, audit, invalidate, configured, readStored, saveStored }) {
  const view = "bling.vendas.ver";
  const edit = "bling.vendas.editar_os";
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
    if (!configured()) { res.status(503).json({ erro: "Configure a conexão com o Bling." }); return null; }
    if (!isBlingId(req.params.id)) { res.sendStatus(400); return null; }
    const upstream = await request(path + "/" + req.params.id).catch(() => null);
    if (!upstream?.ok) {
      await upstream?.body?.cancel().catch(() => {});
      remoteError(res, upstream, "read");
      return null;
    }
    const order = (await upstream.json())?.data;
    if (String(order?.id) !== req.params.id || !isBlingId(order?.contato?.id)) {
      res.status(502).json({ erro: "O Bling retornou uma ficha incompleta. Abra a ordem diretamente no Bling." });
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
      ? "Gravação confirmada no Bling. A atualização da consulta ou da auditoria está pendente." : undefined });
  }

  router.get("/ordens-servico/situacoes", ...guard(view, async (_req, res) => {
    if (!configured()) return res.status(503).json({ erro: "Configure a conexão com o Bling." });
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
      if (version(order) !== req.body.versao) return res.status(409).json({ erro: "A ordem mudou no Bling. Reabra a ficha antes de alterar." });
      const body = serviceOrderUpdate(order, req.body.dados);
      if (!body) return res.status(400).json({ erro: "Revise os dados editáveis da ordem." });
      await complete(req, res, path + "/" + req.params.id, "PUT", Object.keys(req.body.dados), body);
    }, res);
  }));

  router.patch("/ordens-servico/:id/situacao", ...guard(edit, async (req, res) => {
    if (!officialOrigin(req)) return res.sendStatus(403);
    if (!configured()) return res.status(503).json({ erro: "Configure a conexão com o Bling." });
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
}

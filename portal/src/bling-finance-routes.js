import {
  cents, createFinancePayload, editFinancePayload, financeRevision, isBlingId,
  isFinanceResource, linkedBordero, settlementIsCurrent, settlementPayload,
} from "./bling-finance.js";

const accountPath = (resource, id) => "contas/" + resource + (id ? "/" + id : "");

function remoteError(res, status, message) {
  const mapped = [403, 404, 429].includes(status) ? status : 502;
  return res.status(mapped).json({ erro: message, statusBling: status });
}

export function mountBlingFinance(router, { guard, request, lock, audit, invalidate }) {
  async function lookup(res, path) {
    let response;
    try {
      response = await request(path);
    } catch {
      res.status(502).json({ erro: "Não foi possível consultar o registro no Bling." });
      return null;
    }
    if (!response.ok) {
      await response.body?.cancel();
      remoteError(res, response.status, "Não foi possível consultar o registro no Bling.");
      return null;
    }
    const data = (await response.json().catch(() => null))?.data;
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      res.status(502).json({ erro: "O Bling retornou um registro em formato inesperado." });
      return null;
    }
    return data;
  }

  async function write(req, res, { path, method, body, operation, id, fields = Object.keys(body ?? {}) }) {
    let response;
    try {
      response = await request(path, { method, body });
    } catch {
      await audit(req.usuario.id, req.params.resource, id ?? "indisponivel", operation + "_INCERTA", fields).catch(() => {});
      return res.status(502).json({ erro: "Resultado incerto. Confira o registro no Bling antes de repetir." });
    }
    if (!response.ok) {
      await response.body?.cancel();
      await audit(req.usuario.id, req.params.resource, id ?? "indisponivel", operation + "_ERRO",
        [...fields, "status:" + response.status]).catch(() => {});
      return remoteError(res, response.status, response.status >= 500
        ? "Resultado incerto. Confira o registro no Bling antes de repetir."
        : "Operação não confirmada pelo Bling.");
    }
    const payload = await response.json().catch(() => null);
    const record = id ?? String(payload?.data?.id ?? payload?.id ?? "");
    const borderoId = payload?.bordero?.id ?? payload?.data?.bordero?.id;
    let warning = null;
    const followup = await Promise.allSettled([
      invalidate(),
      audit(req.usuario.id, req.params.resource, record || "indisponivel", operation, fields),
    ]);
    if (followup.some(result => result.status === "rejected")) {
      warning = "Operação confirmada pelo Bling. Atualização local ou auditoria pendente.";
    }
    res.json({ ok: true, id: record, borderoId: isBlingId(borderoId) ? String(borderoId) : null, warning });
  }

  function route(handler, { action = "ver", item = true } = {}) {
    return guard(async (req, res) => {
      const mutation = req.method !== "GET";
      const { resource, id } = req.params;
      if (!isFinanceResource(resource) || (item && !isBlingId(id))) return res.sendStatus(400);
      if (mutation && (!req.is("application/json") || req.get("origin") !== "https://rodrinoxpro.com.br")) {
        return res.sendStatus(403);
      }
      if (!mutation || !item) return handler(req, res);
      return lock(resource + "/" + id, () => handler(req, res), res);
    }, action);
  }

  router.post("/financeiro/:resource/incluir", route((req, res) => {
    const body = createFinancePayload(req.body);
    if (!body) return res.status(400).json({ erro: "Confira o contato, o vencimento, o valor e os demais campos." });
    return write(req, res, { path: accountPath(req.params.resource), method: "POST", body, operation: "POST" });
  }, { action: "incluir", item: false }));

  router.get("/financeiro/:resource/:id/editar", route(async (req, res) => {
    const row = await lookup(res, accountPath(req.params.resource, req.params.id));
    if (!row) return;
    if (!editFinancePayload(row, { vencimento: row.vencimento })) {
      return res.status(409).json({ erro: "A conta precisa estar em aberto, sem baixas ou vínculo de origem e sem recorrência." });
    }
    const { vencimento, valor, historico, numeroDocumento, categoria, portador, formaPagamento, contaContabil } = row;
    res.json({ revision: financeRevision(row), data: {
      vencimento, valor, historico, numeroDocumento,
      categoria: categoria?.id, portador: (portador ?? contaContabil)?.id, formaPagamento: formaPagamento?.id,
    } });
  }, { action: "editar" }));

  router.put("/financeiro/:resource/:id", route(async (req, res) => {
    const { resource, id } = req.params;
    const { revision, changes } = req.body ?? {};
    if (typeof revision !== "string" || !/^[a-f0-9]{64}$/.test(revision)) return res.sendStatus(400);
    const path = accountPath(resource, id);
    const row = await lookup(res, path);
    if (!row) return;
    if (financeRevision(row) !== revision) {
      return res.status(409).json({ erro: "A conta mudou no Bling. Reabra a edição para carregar os dados atuais." });
    }
    const body = editFinancePayload(row, changes);
    if (!body) return res.status(400).json({ erro: "Conta ou campos inválidos para edição." });
    return write(req, res, { path, id, method: "PUT", body, operation: "EDICAO", fields: Object.keys(changes) });
  }, { action: "editar" }));

  router.post("/financeiro/:resource/:id/baixar", route(async (req, res) => {
    const { resource, id } = req.params;
    if (req.body?.confirmar !== true) return res.sendStatus(400);
    const path = accountPath(resource, id);
    const row = await lookup(res, path);
    if (!row) return;
    const body = settlementPayload(req.body, row);
    if (!body) return res.status(400).json({ erro: "Confira a data, a conta financeira e os valores da baixa." });
    if (!settlementIsCurrent(req.body, row)) {
      return res.status(409).json({ erro: "O saldo mudou, está indisponível ou a conta não pode ser baixada. Atualize a consulta." });
    }
    return write(req, res, { path: path + "/baixar", id, method: "POST", body, operation: "BAIXA" });
  }, { action: "baixar" }));

  router.delete("/financeiro/:resource/:id", route(async (req, res) => {
    const { resource, id } = req.params;
    if (req.body?.confirmar !== true) return res.sendStatus(400);
    const path = accountPath(resource, id);
    const row = await lookup(res, path);
    if (!row) return;
    if (Number(row.situacao?.id ?? row.situacao) !== 1 || cents(row.saldo) <= 0 ||
        cents(row.saldo) !== cents(row.valor) || (Array.isArray(row.borderos) && row.borderos.length)) {
      return res.status(409).json({ erro: "Exclusão permitida somente para conta em aberto com saldo integral." });
    }
    return write(req, res, { path, id, method: "DELETE", operation: "EXCLUSAO" });
  }, { action: "excluir" }));

  async function paymentEvidence(req, res) {
    const { resource, id, borderoId } = req.params;
    if (!isBlingId(borderoId)) { res.sendStatus(400); return null; }
    const row = await lookup(res, accountPath(resource, id));
    if (!row) return null;
    if (!Array.isArray(row.borderos) || !row.borderos.some(item => String(item?.id ?? item) === borderoId)) {
      res.status(404).json({ erro: "A conta não possui esse borderô no Bling." });
      return null;
    }
    const bordero = await lookup(res, "borderos/" + borderoId);
    if (!bordero) return null;
    const evidence = linkedBordero(row, borderoId, bordero);
    if (!evidence) {
      res.status(409).json({ erro: "Não foi possível identificar a baixa desta conta no borderô." });
      return null;
    }
    return { row, bordero, ...evidence };
  }

  router.get("/financeiro/:resource/:id/borderos/:borderoId", route(async (req, res) => {
    const evidence = await paymentEvidence(req, res);
    if (!evidence) return;
    const { row, bordero, payment, single } = evidence;
    res.json({
      id: bordero.id,
      data: bordero.data,
      contato: row.contato?.nome ?? payment.contato?.nome ?? null,
      contatoId: row.contato.id,
      portador: bordero.portador?.descricao ?? bordero.portador?.nome ?? bordero.portador?.id ?? null,
      historico: bordero.historico,
      documento: payment.numeroDocumento,
      valorPago: payment.valorPago,
      juros: payment.juros,
      desconto: payment.desconto,
      acrescimo: payment.acrescimo,
      tarifa: payment.tarifa,
      podeEstornar: single,
    });
  }));

  router.delete("/financeiro/:resource/:id/borderos/:borderoId", route(async (req, res) => {
    if (req.body?.confirmar !== true) return res.sendStatus(400);
    const evidence = await paymentEvidence(req, res);
    if (!evidence) return;
    if (!evidence.single) {
      return res.status(409).json({ erro: "Este borderô inclui outras baixas. Confira os lançamentos no Bling." });
    }
    return write(req, res, {
      path: "borderos/" + req.params.borderoId, id: req.params.id, method: "DELETE", operation: "ESTORNO",
      fields: ["bordero:" + req.params.borderoId],
    });
  }, { action: "estornar" }));
}

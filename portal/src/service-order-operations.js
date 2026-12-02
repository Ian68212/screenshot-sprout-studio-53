import { createHash, randomUUID } from "node:crypto";
import { cents, createFinancePayload, isBlingId } from "./bling-finance.js";
import { manualNfePayload } from "./bling-nfe-manual.js";
import { serviceLineTotal } from "./bling-service-order-values.js";

const route = "/ordens-servico/operacoes";
const table = "rp_os_operacoes";
const knownRefusal = new Set([400, 401, 403, 404, 405, 422, 429]);
const schemaSql = `CREATE TABLE IF NOT EXISTS rp_os_operacoes (
  os_id VARCHAR(18) NOT NULL, grupo VARCHAR(12) NOT NULL, job CHAR(36) NOT NULL,
  revisao CHAR(64) NOT NULL, modelo VARCHAR(5) NOT NULL, usuario_id BIGINT UNSIGNED NOT NULL,
  estado VARCHAR(12) NOT NULL, resultados JSON NOT NULL, remoto_id VARCHAR(18) NULL, numero VARCHAR(9) NULL,
  atualizado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (os_id, grupo), INDEX (modelo, remoto_id), INDEX (modelo, numero)
) ENGINE=InnoDB`;

const groupFor = { contas: "contas", estoque: "estoque", nfe: "nota", nfce: "nota" };
const permissions = { contas: "bling.financeiro.incluir", estoque: "bling.estoque.movimentar",
  nfe: "bling.fiscal.incluir", nfce: "bling.fiscal.incluir_nfce" };
const allowed = (condition, message, status = 422) => {
  if (!condition) throw Object.assign(Error(message), { status });
};
const digest = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const asId = value => isBlingId(value) && Number.isSafeInteger(Number(value)) ? Number(value) : null;
const noteMarker = "Rodrinoxpro · OS";
const missing = error => error.code === "ER_NO_SUCH_TABLE";
const emptyRows = error => { if (missing(error)) return []; throw error; };

function pieces(order) {
  const rows = order.pecas ?? [];
  const valid = rows.every(row => asId(row.produto?.id) && typeof row.quantidade === "number" &&
    row.quantidade > 0 && row.quantidade <= 1000000 && Number.isFinite(row.quantidade));
  allowed(valid && rows.length > 0, "A OS " + order.numero + " precisa ter peças com cadastro e quantidade válidos.");
  return rows;
}

export function serviceAccountPlan(order) {
  const installments = order.parcelas ?? [];
  const total = cents(order.total);
  allowed(installments.length > 0 && installments.length <= 36 && total > 0,
    "Informe as parcelas na OS antes de lançar as contas a receber.");
  const steps = installments.map((row, index) => {
    const body = createFinancePayload({
      contato: order.contato.id, vencimento: row.dataVencimento, valor: row.valor,
      formaPagamento: row.formaPagamento?.id,
      numeroDocumento: "OS-" + order.id + "-" + (index + 1),
      historico: "Rodrinoxpro · OS " + order.numero + " · Parcela " + (index + 1) + "/" + installments.length,
    });
    allowed(body, "Confira o vencimento, valor e forma de pagamento de todas as parcelas da OS.");
    return { body, label: "Parcela " + (index + 1), data: row.dataVencimento, valor: row.valor };
  });
  allowed(steps.reduce((sum, step) => sum + cents(step.valor), 0) === total,
    "A soma das parcelas precisa ser igual ao total da OS.");
  return steps;
}

export function serviceStockPlan(order, warehouse, products) {
  const grouped = new Map();
  for (const row of pieces(order)) {
    const id = asId(row.produto.id);
    const product = products.get(id);
    allowed(product?.tipo === "P" && product.situacao === "A" && product.formato === "S",
      "Confira a peça " + (product?.nome || id) + ". A saída pela OS exige produto simples ativo.");
    const amount = Math.round(row.quantidade * 1e6);
    allowed(Math.abs(row.quantidade * 1e6 - amount) < 0.01, "A quantidade da peça tem precisão incompatível com o estoque.");
    const previous = grouped.get(id);
    grouped.set(id, { product, units: amount + (previous?.units ?? 0) });
  }
  return [...grouped].map(([id, { product, units }]) => {
    const quantidade = units / 1e6;
    return { label: product.nome, quantidade, body: {
      deposito: { id: asId(warehouse.id) }, produto: { id }, operacao: "S", quantidade,
      observacoes: noteMarker + " " + order.numero + " · ID " + order.id,
    } };
  });
}

export function serviceFiscalPlan(orders, contact, products, action, options) {
  const rows = orders.flatMap(pieces);
  allowed(rows.length <= 100, "A nota pode incluir até 100 linhas de peças.");
  allowed(orders.every(order => asId(order.contato?.id) === asId(contact.id)),
    "Selecione ordens do mesmo cliente para gerar uma única nota.");
  const store = asId(orders[0].loja?.id);
  const unit = asId(orders[0].loja?.unidadeNegocio?.id);
  allowed(orders.every(order => asId(order.loja?.id) === store && asId(order.loja?.unidadeNegocio?.id) === unit),
    "Selecione ordens da mesma loja e unidade de negócio para agrupar.");
  const nfce = action === "nfce";
  const address = contact.endereco?.geral;
  if (nfce) {
    allowed(contact.tipo === "F" && address?.uf === "SP",
      "A NFC-e pela OS está habilitada para consumidor pessoa física com cadastro em São Paulo.");
  }
  let freight = 0;
  let discount = 0;
  let nominal = 0;
  const installments = [];
  let hasServices = false;
  for (const order of orders) {
    const hasService = Boolean(order.servicos?.length) || Number(order.totalServicos ?? 0) > 0;
    hasServices ||= hasService;
    const freightCents = cents(order.valorFrete ?? 0);
    const discountValue = Number(order.desconto?.valor ?? 0);
    const discountUnit = order.desconto?.unidade;
    allowed(freightCents !== null && freightCents >= 0 && Number.isFinite(discountValue) && discountValue >= 0 &&
      (!discountValue || ["REAL", "PERCENTUAL"].includes(discountUnit)) && (discountUnit !== "PERCENTUAL" || discountValue <= 100),
      "Confira o frete e o desconto da OS " + order.numero + ".");
    allowed(!(hasService && (freightCents || discountValue)),
      "A OS " + order.numero + " mistura serviços e peças com frete ou desconto geral. Separe os valores antes de gerar a nota.");
    const orderNet = order.pecas.reduce((sum, row) => sum + Math.round(serviceLineTotal(row, "quantidade") * 100), 0);
    const deduction = discountUnit === "PERCENTUAL" ? Math.round((orderNet + freightCents) * discountValue / 100) : cents(discountValue);
    allowed(deduction !== null && deduction <= orderNet + freightCents &&
      cents(order.totalPecas) === orderNet && (hasService || cents(order.total) === orderNet + freightCents - deduction),
      "Os valores das peças não conferem com a OS " + order.numero + ".");
    freight += freightCents;
    discount += deduction;
    nominal += orderNet;
    if (!hasService) for (const row of order.parcelas ?? []) installments.push({
      data: row.dataVencimento, valor: String(row.valor), formaPagamento: row.formaPagamento?.id,
    });
  }
  const amount = nominal + freight - discount;
  allowed(Number.isSafeInteger(amount) && amount > 0, "A nota precisa ter valor positivo.");
  allowed(!nfce || (!freight && !hasServices && installments.length),
    "Para NFC-e, use ordens somente de mercadorias, sem frete e com as formas de pagamento informadas na OS.");
  allowed(!hasServices || !installments.length, "Agrupe separadamente as OS exclusivamente de peças e as OS que também contêm serviços.");
  allowed(!installments.length || installments.reduce((sum, row) => sum + cents(row.valor), 0) === amount,
    "As parcelas precisam somar o valor da nota. Confira as ordens selecionadas.");

  const items = rows.map(row => {
    const product = products.get(asId(row.produto.id));
    allowed(product?.tipo === "P" && product.situacao === "A" && Number.isFinite(row.valorUnitario) &&
      row.valorUnitario >= 0 && Number.isFinite(row.desconto ?? 0) && (row.desconto ?? 0) >= 0 && (row.desconto ?? 0) <= 100,
      "Confira o cadastro, o preço e o desconto da peça " + (product?.nome || row.produto.id) + ".");
    const price = Math.round(row.valorUnitario * (1 - (row.desconto ?? 0) / 100) * 10000) / 10000;
    allowed(Math.round(price * row.quantidade * 100) === Math.round(serviceLineTotal(row, "quantidade") * 100),
      "O desconto da peça " + product.nome + " exige ajuste para preservar o valor da linha fiscal.");
    return {
      tipo: "P", codigo: product.codigo, descricao: product.nome, unidade: row.unidade || product.unidade,
      quantidade: String(row.quantidade), valor: String(price),
      classificacaoFiscal: product.tributacao?.ncm, origem: product.tributacao?.origem,
    };
  });
  allowed(!freight || [0, 1, 2, 3, 4].includes(Number(options.fretePorConta ?? NaN)) && options.fretePorConta !== "",
    "Selecione a modalidade do frete.");
  const { payload, erro } = manualNfePayload({
    numero: options.numero, data: options.data, hora: options.hora, natureza: options.natureza,
    finalidade: 1, loja: store, frete: String(freight / 100), fretePorConta: options.fretePorConta ?? (freight ? "" : 9),
    desconto: String(discount / 100), contato: {
      id: contact.id, nome: contact.nome, tipoPessoa: contact.tipo, numeroDocumento: contact.numeroDocumento,
      contribuinte: contact.indicadorIe, ie: contact.ie, telefone: contact.telefone || contact.celular,
      email: contact.emailNotaFiscal || contact.email, endereco: address,
    },
    itens: items, parcelas: installments, observacoes: "Rodrinoxpro · Ordens de serviço " + orders.map(order => "#" + order.numero).join(", "),
  });
  allowed(payload, erro);
  return { body: payload, valor: amount / 100, hasServices, store, unit };
}

export function mountServiceOperations(router, { guard, request, q, lock, audit, invalidate, configured }) {
  let schema;
  const ready = () => schema ??= q(schemaSql).catch(error => { schema = undefined; throw error; });
  async function read(path) {
    const response = await request(path).catch(() => null);
    if (!response?.ok) {
      await response?.body?.cancel().catch(() => {});
      const status = response?.status;
      allowed(false, status === 403 ? "A integração precisa de permissão para consultar o registro."
        : status === 429 ? "O ERP limitou as consultas. Aguarde e tente novamente."
          : "Não foi possível consultar os dados no ERP.", [403, 404, 429].includes(status) ? status : 502);
    }
    return response.json().catch(() => null);
  }

  async function record(path, id) {
    const { data } = await read(path + "/" + id) ?? {};
    allowed(String(data?.id) === String(id), "O ERP retornou um registro diferente do solicitado.", 502);
    return data;
  }

  async function references(path) {
    const { data } = await read(path + "?pagina=1&limite=100&situacao=1") ?? {};
    allowed(Array.isArray(data), "O ERP não retornou os cadastros para seleção.", 502);
    return data.filter(row => isBlingId(row.id) &&
      (path === "depositos" ? Number(row.situacao) === 1 : ![2, 5, 8].includes(Number(row.padrao)))).map(row => ({
      id: String(row.id), nome: row.descricao || row.nome || String(row.id),
    }));
  }

  async function currentJobs(ids, group) {
    return q("SELECT * FROM " + table + " WHERE os_id IN (" + ids.map(() => "?").join(",") + ") AND grupo=?",
      [...ids, group]);
  }

  function previousResponse(rows) {
    const first = rows[0];
    const results = typeof first.resultados === "string" ? JSON.parse(first.resultados) : first.resultados;
    return { estado: first.estado, modelo: first.modelo, id: first.remoto_id, resultados: results };
  }

  async function plan(action, ids, options) {
    const orders = [];
    for (const id of ids) {
      const order = await record("ordens/servico", id);
      allowed(isBlingId(order.contato?.id), "A OS " + order.numero + " precisa de um cliente no ERP.");
      allowed(!isBlingId(order.idNotaFiscal) && (!isBlingId(order.idNotaServico) || action !== "contas"),
        "A OS " + order.numero + " já tem documento fiscal no ERP. Confira os lançamentos pela nota vinculada.", 409);
      orders.push(order);
    }
    const summary = { ordens: orders.map(({ numero, contato }) => ({ numero, cliente: contato.nome || String(contato.id) })) };
    const group = groupFor[action];
    if (group === "contas") {
      const accounts = serviceAccountPlan(orders[0]);
      return { ...summary, total: orders[0].total, path: "contas/receber", steps: accounts };
    }
    const products = new Map();
    for (const id of new Set(orders.flatMap(order => pieces(order).map(row => asId(row.produto.id))))) {
      allowed(products.size < 100, "Selecione ordens com até 100 peças distintas.");
      products.set(id, await record("produtos", id));
    }
    if (group === "estoque") {
      allowed(isBlingId(options.deposito), "Selecione o depósito.");
      const warehouse = await record("depositos", options.deposito);
      allowed(Number(warehouse.situacao) === 1, "Selecione um depósito ativo.");
      const steps = serviceStockPlan(orders[0], warehouse, products);
      return { ...summary, path: "estoques", steps, deposito: warehouse.descricao, depositoId: String(warehouse.id) };
    }
    const natureId = asId(options.natureza);
    allowed(natureId, "Selecione a natureza de operação.");
    const nature = await record("naturezas-operacoes", natureId);
    allowed(Number(nature.situacao) === 1 && ![2, 5, 8].includes(Number(nature.padrao)),
      "Selecione uma natureza de operação de saída ativa.");
    const contact = await record("contatos", orders[0].contato.id);
    const fiscal = serviceFiscalPlan(orders, contact, products, action, options);
    return { ...summary, path: action, steps: [{ body: fiscal.body, label: action === "nfce" ? "NFC-e" : "NF-e" }],
      total: fiscal.valor, natureza: nature.descricao, hasServices: fiscal.hasServices, loja: fiscal.store, unidade: fiscal.unit };
  }

  async function checkStock(plan, steps = plan.steps) {
    const params = new URLSearchParams();
    for (const step of steps) params.append("idsProdutos[]", step.body.produto.id);
    const { data } = await read("estoques/saldos/" + plan.depositoId + "?" + params) ?? {};
    for (const step of steps) {
      const entry = Array.isArray(data) && data.find(row => String(row.produto?.id) === String(step.body.produto.id));
      const row = entry?.depositos?.find(deposit => String(deposit.id) === plan.depositoId);
      const saldo = row?.saldoFisico;
      allowed(saldo != null && saldo !== "" && Number.isFinite(Number(saldo)) && Number(saldo) >= step.quantidade,
        "Saldo físico insuficiente ou indisponível no depósito para " + step.label + ".", 409);
    }
  }

  async function checkFiscalNumber(plan) {
    const numero = plan.steps[0].body.numero;
    allowed(!await serviceFiscalNumberExists(q, plan.path, numero), "Já existe uma operação de OS registrada para esse número.", 409);
    if (plan.path === "nfe") {
      const manual = await q("SELECT numero FROM rp_bling_nfe_manual WHERE numero=? LIMIT 1", [numero]).catch(emptyRows);
      allowed(!manual.length, "Já existe uma inclusão manual registrada para esse número.", 409);
    }
    for (const situacao of ["", "2"]) {
      const params = new URLSearchParams({ numero, limite: "100" });
      if (plan.path === "nfe") params.set("tipo", "1");
      if (situacao) params.set("situacao", situacao);
      const { data } = await read(plan.path + "?" + params) ?? {};
      allowed(Array.isArray(data), "Não foi possível confirmar a numeração fiscal.", 502);
      allowed(data.length < 100 && !data.some(row => String(row.numero).replace(/^0+/, "") === numero),
        "Esse número já aparece no modelo selecionado. Confira a numeração e a série com o fiscal.", 409);
    }
  }

  async function run(req, res, action, ids, options, group) {
    const previous = await currentJobs(ids, group);
    let resumed;
    if (previous.length) {
      const same = previous.length === ids.length && previous.every(row => row.job === previous[0].job && row.modelo === action);
      if (same && previous[0].estado === "confirmado") return res.json(previousResponse(previous));
      if (same && previous[0].estado === "parcial") resumed = previous[0];
      else return res.status(409).json({ erro: "Há uma operação já registrada para pelo menos uma OS. Confira o histórico antes de repetir.",
        anterior: previousResponse(previous) });
    }
    const prepared = await plan(action, ids, options);
    const revision = digest(prepared);
    allowed(!resumed || resumed.revisao === revision, "Os dados divergem do lançamento parcial. Confira o histórico da OS.", 409);
    const results = resumed ? previousResponse([resumed]).resultados.filter(row => row.estado === "confirmado") : [];
    const steps = prepared.steps.slice(results.length);
    allowed(steps.length, "Nenhuma etapa pendente nesta operação.", 409);
    if (req.body.confirmar !== true) {
      if (action === "estoque") await checkStock(prepared, steps);
      return res.json({ revisao: revision, ordens: prepared.ordens, total: prepared.total, jaConfirmados: results.length,
        deposito: prepared.deposito, natureza: prepared.natureza, somentePecas: prepared.hasServices,
        loja: prepared.loja, unidade: prepared.unidade,
        itens: steps.map(({ label, quantidade, valor, data, body }) => ({
          label, quantidade, valor, data, numero: body.numero, itens: body.itens, parcelas: body.parcelas,
          frete: body.transporte?.frete, desconto: body.desconto,
        })),
      });
    }
    allowed(req.body.revisao === revision, "Os dados mudaram desde a conferência. Carregue a prévia novamente.", 409);
    if (action === "estoque") await checkStock(prepared, steps);
    if (group === "nota") await checkFiscalNumber(prepared);
    const job = resumed?.job ?? randomUUID();
    if (resumed) await q("UPDATE " + table + " SET estado='pendente' WHERE job=?", [job]);
    else await q("INSERT INTO " + table +
      " (os_id,grupo,job,revisao,modelo,usuario_id,estado,resultados,numero) VALUES " +
      ids.map(() => "(?,?,?,?,?,?,'pendente',?,?)").join(","),
    ids.flatMap(id => [id, group, job, revision, action, req.usuario.id, "[]", prepared.steps[0].body.numero ?? null]));

    for (const [index, step] of steps.entries()) {
      const response = await request(prepared.path, { method: "POST", body: step.body }).catch(() => null);
      const data = response?.ok ? await response.json().catch(() => null) : null;
      const id = data?.data?.id;
      if (response?.ok && isBlingId(id)) {
        results.push({ item: step.label, id: String(id), estado: "confirmado" });
        const last = index === steps.length - 1;
        await q("UPDATE " + table + " SET estado=?,resultados=?,remoto_id=? WHERE job=?",
          [last ? "confirmado" : "pendente", JSON.stringify(results), group === "nota" ? String(id) : null, job]);
        continue;
      }
      const refused = knownRefusal.has(response?.status);
      await response?.body?.cancel().catch(() => {});
      results.push({ item: step.label, estado: refused ? "recusado" : "incerto" });
      const hasConfirmed = results.length > 1;
      if (refused && !hasConfirmed) await q("DELETE FROM " + table + " WHERE job=?", [job]);
      else await q("UPDATE " + table + " SET estado=?,resultados=? WHERE job=?",
        [refused ? "parcial" : "incerto", JSON.stringify(results), job]);
      await audit(req.usuario.id, "ordensServico", ids[0], "OS_INTERROMPIDA", [action, ...ids]).catch(() => {});
      if (hasConfirmed || !refused) await invalidate().catch(() => {});
      return res.status(refused ? ([403, 429].includes(response.status) ? response.status : 422) : 502).json({
        erro: refused ? "O ERP recusou a operação. " + (hasConfirmed ? "Abra a operação novamente para conferir as etapas pendentes." : "Confira os cadastros e as permissões.")
          : "O ERP não confirmou a resposta. A operação ficou bloqueada para conferência e para evitar duplicidade.",
        anterior: { resultados: results },
      });
    }
    await Promise.allSettled([
      invalidate(), audit(req.usuario.id, "ordensServico", ids[0], "OS_CONFIRMADA", [action, ...ids]),
    ]);
    return res.json({ estado: "confirmado", modelo: action, id: group === "nota" ? results[0].id : null, resultados: results });
  }

  const respond = handler => async (req, res) => {
    if (!configured()) return res.status(503).json({ erro: "Configure a integração do ERP." });
    try { return await handler(req, res); }
    catch (error) {
      if (!error.status) throw error;
      return res.status(error.status).json({ erro: error.message });
    }
  };

  for (const [action, permission] of Object.entries(permissions)) {
    const permit = handler => guard(["bling.vendas.ver", permission], respond(handler));
    const group = groupFor[action];
    if (group !== "contas") router.get(route + "/" + action + "/referencias", ...permit(async (_req, res) => {
      res.json({ data: await references(group === "estoque" ? "depositos" : "naturezas-operacoes") });
    }));
    router.post(route + "/" + action, ...permit(async (req, res) => {
      if (!req.is("application/json") || req.get("origin") !== "https://rodrinoxpro.com.br") return res.sendStatus(403);
      const { ordens, ...options } = req.body ?? {};
      if (!Array.isArray(ordens) || !ordens.length || ordens.length > (group === "nota" ? 10 : 1) ||
        !ordens.every(id => isBlingId(id)) || new Set(ordens.map(String)).size !== ordens.length) return res.sendStatus(400);
      const ids = ordens.map(String).sort();
      await ready();
      const execute = () => run(req, res, action, ids, options, group);
      if (req.body.confirmar !== true) return execute();
      const keys = ids.map(id => "ordem-servico/" + id);
      if (group === "contas") return lock(keys, execute, res);
      if (group === "estoque") {
        if (!isBlingId(options.deposito)) return res.status(400).json({ erro: "Selecione o depósito." });
        return lock([...keys, "os-estoque/" + options.deposito], execute, res);
      }
      const number = String(options.numero ?? "").replace(/^0+/, "");
      if (!/^[1-9]\d{0,8}$/.test(number)) return res.status(400).json({ erro: "Informe a numeração da nota." });
      return lock([...keys, (action === "nfe" ? "nfe/manual/" : "os-nfce/") + number], execute, res);
    }));
  }

  router.get(route + "/:id/historico", ...guard(["bling.vendas.ver"], respond(async (req, res) => {
    if (!isBlingId(req.params.id)) return res.sendStatus(400);
    const rows = await q("SELECT * FROM " + table + " WHERE os_id=? ORDER BY atualizado_em DESC", [req.params.id]).catch(emptyRows);
    const access = req.blingAccess.permissions;
    res.json({ data: rows.filter(row => ({
      contas: access["bling.financeiro.ver"], estoque: access["bling.estoque.ver"], nota: access["bling.fiscal.ver"],
    })[row.grupo]).map(previous => previousResponse([previous])) });
  })));

  router.get(route + "/:id/boletos", ...guard(["bling.vendas.ver", "bling.financeiro.ver"], respond(async (req, res) => {
    if (!isBlingId(req.params.id)) return res.sendStatus(400);
    const order = await record("ordens/servico", req.params.id);
    const [local] = await currentJobs([req.params.id], "nota").catch(emptyRows);
    const note = isBlingId(order.idNotaFiscal) ? String(order.idNotaFiscal) : local?.remoto_id;
    if (!isBlingId(note)) return res.json({ data: [], semNota: true });
    const payload = await read("contas/receber/boletos?" + new URLSearchParams({ idOrigem: note }));
    const data = payload?.data ?? payload;
    allowed(Array.isArray(data?.contas), "O ERP não retornou a relação de boletos para a nota.", 502);
    res.json({ data: data.contas.map(({ id, numeroExterno, vencimento, valor, situacao }) => ({
      id, numeroExterno, vencimento, valor, situacao,
    })) });
  })));
}

export async function serviceOperationExists(q, id, isNote = false) {
  const rows = await q("SELECT os_id FROM " + table + (isNote ? " WHERE modelo='nfe' AND remoto_id=?" : " WHERE os_id=?") + " LIMIT 1", [id]).catch(emptyRows);
  return rows.length > 0;
}

export async function serviceFiscalNumberExists(q, model, number) {
  const rows = await q("SELECT os_id FROM " + table + " WHERE modelo=? AND numero=? LIMIT 1", [model, number]).catch(emptyRows);
  return rows.length > 0;
}

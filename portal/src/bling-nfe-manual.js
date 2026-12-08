import { createHash } from "node:crypto";
import { createNfeManualTable, createAutomaticNfeTable } from "../migrations/20261201-bling-nfe-manual.js";
import { isBlingId, isBlingDate } from "./bling-finance.js";

const endpoint = "/fiscal/saidas/manual";
const deniedStatuses = new Set([400, 401, 403, 404, 422, 429]);
const states = new Set("AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" "));
const value = (input, max = 120) => typeof input === "string" && input.trim().length <= max ? input.trim() : "";
const options = (input, allowed) => allowed.includes(input) ? input : null;
const digits = input => value(input).replace(/[.\-/\s]/g, "");
const numeric = (input, precision = 2, min = 0) => {
  if (typeof input !== "string" || !new RegExp("^\\d{1,9}([.,]\\d{1," + precision + "})?$").test(input.trim())) return null;
  const number = Number(input.replace(",", "."));
  return number >= min ? number : null;
};

function normalizeContact(input) {
  const tipoPessoa = options(input?.tipoPessoa, ["F", "J"]);
  const numeroDocumento = digits(input?.numeroDocumento).toUpperCase();
  const contribuinte = options(Number(input?.contribuinte), [1, 2, 9]);
  const nome = value(input?.nome);
  const ie = value(input?.ie, 25);
  const email = value(input?.email, 200);
  const address = input?.endereco;
  const endereco = value(address?.endereco);
  const bairro = value(address?.bairro, 70);
  const municipio = value(address?.municipio, 70);
  const numero = value(address?.numero, 20);
  const uf = value(address?.uf, 2).toUpperCase();
  const cep = digits(address?.cep);
  if (!nome || !tipoPessoa || !contribuinte || (contribuinte === 1 && !ie) ||
      !(tipoPessoa === "J" ? /^(?:\d{14}|[A-Z0-9]{12}\d{2})$/ : /^\d{11}$/).test(numeroDocumento) ||
      !endereco || !bairro || !municipio || !numero || !states.has(uf) || !/^\d{8}$/.test(cep) ||
      (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))) return null;
  return {
    ...(isBlingId(input.id) ? { id: Number(input.id) } : {}), nome, tipoPessoa, numeroDocumento, contribuinte,
    ...(ie ? { ie } : {}), email, telefone: value(input.telefone, 30),
    endereco: { endereco, numero, complemento: value(address.complemento, 70), bairro, municipio, uf, cep },
  };
}

function normalizeItem(input) {
  const tipo = options(input?.tipo, ["P", "S"]);
  const codigo = value(input?.codigo, 60);
  const descricao = value(input?.descricao);
  const unidade = value(input?.unidade, 10);
  const quantidade = numeric(input?.quantidade, 4, 0.0001);
  const valor = numeric(input?.valor, 4);
  const classificacaoFiscal = digits(input?.classificacaoFiscal);
  const origem = options(Number(input?.origem === "" ? NaN : input?.origem ?? NaN), [0, 1, 2, 3, 4, 5, 6, 7, 8]);
  if (!codigo || !descricao || !unidade || !tipo || quantidade === null || valor === null ||
    (tipo === "P" && (!/^\d{8}$/.test(classificacaoFiscal) || origem === null))) return null;
  const cfop = String(input.cfop ?? "").trim().replace(".", "");
  if (cfop && !/^[1-7]\d{3}$/.test(cfop)) return null;
  const gtin = value(input.gtin, 14), cest = digits(input.cest);
  if ((input.gtin && gtin !== "SEM GTIN" && !/^(?:\d{8}|\d{12,14})$/.test(gtin)) || (input.cest && !/^\d{7}$/.test(cest))) return null;
  const extras = {};
  if (gtin) extras.gtin = gtin;
  if (cest) extras.cest = cest;
  if (input.numeroPedidoCompra) {
    extras.numeroPedidoCompra = value(input.numeroPedidoCompra, 15);
    if (!extras.numeroPedidoCompra) return null;
  }
  for (const key of ["pesoBruto", "pesoLiquido"]) {
    if (!input[key]) continue;
    extras[key] = numeric(input[key], 3);
    if (extras[key] === null) return null;
  }
  if (input.codigoServico) {
    extras.codigoServico = value(input.codigoServico, 30);
    if (!extras.codigoServico) return null;
  }
  if (input.unidadeTributaria || input.quantidadeTributaria) {
    const unidade = value(input.unidadeTributaria, 10);
    const quantidade = numeric(input.quantidadeTributaria, 4, 0.0001);
    if (!unidade || quantidade === null) return null;
    extras.unidadeTributavel = { unidade, quantidade };
  }
  if (input.chaveItem || input.numeroItemOrigem) {
    if (!/^\d{44}$/.test(input.chaveItem) || !/^[1-9]\d{0,2}$/.test(input.numeroItemOrigem)) return null;
    extras.documentoReferenciado = { chaveAcesso: input.chaveItem, numeroItem: input.numeroItemOrigem };
  }
  if (input.drawback || input.registroExportacao || input.chaveExportacao) {
    const exportacao = {};
    for (const key of ["drawback", "registroExportacao"]) {
      if (!input[key]) continue;
      exportacao[key] = value(input[key], 20);
      if (!exportacao[key]) return null;
    }
    if (input.chaveExportacao) {
      if (!/^\d{44}$/.test(input.chaveExportacao)) return null;
      exportacao.chaveAcessoNFe = input.chaveExportacao;
    }
    extras.exportacao = exportacao;
  }
  const impostos = {}, icms = {};
  if (input.tributosAproximados) {
    impostos.valorAproximadoTotalTributos = numeric(input.tributosAproximados);
    if (impostos.valorAproximadoTotalTributos === null) return null;
  }
  for (const [key, field, pattern] of [
    ["st", "icmsSt", /^\d{1,3}$/], ["origem", "icmsOrigem", /^[0-8]$/], ["modalidade", "icmsModalidade", /^[0-3]$/]
  ]) {
    if (!input[field]) continue;
    if (!pattern.test(input[field])) return null;
    icms[key] = Number(input[field]);
  }
  for (const [key, field, precision] of [["aliquota", "icmsAliquota", 4], ["valor", "icmsValor", 2]]) {
    if (!input[field]) continue;
    icms[key] = numeric(input[field], precision);
    if (icms[key] === null || (key === "aliquota" && icms[key] > 100)) return null;
  }
  if (Object.keys(icms).length) impostos.icms = icms;
  if (Object.keys(impostos).length) extras.impostos = impostos;
  return { codigo, descricao, unidade, quantidade, valor, tipo, ...extras, ...(cfop ? { cfop } : {}),
    ...(classificacaoFiscal ? { classificacaoFiscal } : {}), ...(origem !== null ? { origem } : {}),
    informacoesAdicionais: value(input.informacoesAdicionais, 500),
  };
}

function deliveryDetails(body) {
  const carrier = body.transportadora ?? {}, volume = body.volume ?? {}, intermediary = body.intermediador ?? {};
  const transport = {};
  const uf = value(carrier.uf, 2).toUpperCase(), ufVeiculo = value(carrier.ufVeiculo, 2).toUpperCase();
  if ((carrier.uf && !states.has(uf)) || (carrier.ufVeiculo && !states.has(ufVeiculo))) return { erro: "Confira a UF do transporte." };
  if ([carrier.nome, carrier.numeroDocumento, carrier.ie, carrier.endereco, carrier.municipio, uf].some(Boolean)) {
    const nome = value(carrier.nome), numeroDocumento = digits(carrier.numeroDocumento).toUpperCase();
    if (!nome || (carrier.numeroDocumento && !/^(?:\d{11}|[A-Z0-9]{12}\d{2})$/.test(numeroDocumento))) return { erro: "Confira nome e documento da transportadora." };
    transport.transportador = { nome, numeroDocumento, ie: value(carrier.ie, 25), endereco: { endereco: value(carrier.endereco), municipio: value(carrier.municipio, 70), uf } };
  }
  if (carrier.placa || ufVeiculo || carrier.marcaVeiculo) transport.veiculo = { placa: value(carrier.placa, 8), uf: ufVeiculo, marca: value(carrier.marcaVeiculo, 60) };
  if (Object.values(volume).some(Boolean)) {
    const data = {};
    for (const key of ["quantidade", "pesoBruto", "pesoLiquido"]) {
      if (!volume[key]) continue;
      if (key === "quantidade" && !/^\d{1,9}$/.test(volume[key])) return { erro: "Confira a quantidade de volumes." };
      data[key] = numeric(volume[key], 3);
      if (data[key] === null) return { erro: "Confira os pesos do volume." };
    }
    if (volume.especie) {
      if (!/^[1-8]$/.test(volume.especie)) return { erro: "Espécie de volume inválida." };
      data.especie = Number(volume.especie);
    }
    if (volume.numero) data.numero = value(volume.numero, 60);
    transport.volume = data;
  }
  let intermediador;
  if (intermediary.cnpj || intermediary.nomeUsuario) {
    const cnpj = digits(intermediary.cnpj).toUpperCase(), nomeUsuario = value(intermediary.nomeUsuario, 60);
    if (!/^[A-Z0-9]{12}\d{2}$/.test(cnpj) || !nomeUsuario) return { erro: "Confira o CNPJ e o usuário do intermediador." };
    intermediador = { cnpj, nomeUsuario };
  }
  return { transport, intermediador };
}

export function manualNfePayload(body, { automatic = false } = {}) {
  const numero = value(body?.numero, 9).replace(/^0+/, "");
  const date = value(body?.data, 10);
  const time = value(body?.hora, 5);
  const natureza = body?.natureza;
  const finalidade = options(Number(body?.finalidade), [1, 2, 3, 4]);
  if ((!automatic && !/^[1-9]\d{0,8}$/.test(numero)) || !isBlingDate(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) ||
      !isBlingId(natureza) || !finalidade || (body.loja && !isBlingId(body.loja))) {
    return { erro: "Confira número, natureza de operação, finalidade e data de saída." };
  }
  const contato = normalizeContact(body.contato);
  if (!contato) return { erro: "Confira os dados do destinatário, o documento, a inscrição estadual e o endereço." };
  const itens = Array.isArray(body.itens) && body.itens.length <= 100 ? body.itens.map(normalizeItem) : [];
  if (!itens.length || itens.some(item => !item)) return { erro: "Confira os dados dos itens, inclusive NCM, CFOP, ICMS, unidade tributária e documento de origem." };
  const documents = value(body.chaves, 3000).split(/[\s,;]+/).filter(Boolean);
  if ((body.chaves && !value(body.chaves, 3000)) || documents.length > 50 || documents.some(key => !/^\d{44}$/.test(key)) ||
      ([2, 4].includes(finalidade) && !documents.length)) return { erro: "Informe as chaves de 44 dígitos das notas referenciadas." };
  const amounts = Object.fromEntries(["seguro", "despesas", "desconto", "frete"].map(key => [key, numeric(body[key] || "0")]));
  if (Object.values(amounts).some(amount => amount === null)) return { erro: "Confira os valores de frete, seguro, desconto e despesas." };
  const { frete, ...values } = amounts;
  const fretePorConta = options(Number(body.fretePorConta), [0, 1, 2, 3, 4, 9]);
  if (fretePorConta === null || (frete && fretePorConta === 9)) return { erro: "Confira a modalidade do frete." };
  const installments = body.parcelas ?? [];
  if (!Array.isArray(installments) || installments.length > 36) return { erro: "Informe até 36 parcelas." };
  const parcelas = installments.map(row => {
    const due = value(row?.data, 10);
    const amount = numeric(row?.valor, 2, 0.01);
    return isBlingDate(due) && amount !== null && isBlingId(row.formaPagamento)
      ? { data: due, valor: amount, ...(row.observacoes ? { observacoes: value(row.observacoes, 500) } : {}), formaPagamento: { id: Number(row.formaPagamento) } } : null;
  });
  if (parcelas.some(row => !row)) return { erro: "Confira data, valor e forma de pagamento de cada parcela." };
  const delivery = deliveryDetails(body);
  if (delivery.erro) return delivery;
  return { payload: {
    tipo: body.entrada === true ? 0 : 1, ...(automatic ? {} : { numero }), dataOperacao: date + " " + time + ":00", naturezaOperacao: { id: Number(natureza) }, finalidade,
    ...(body.loja ? { loja: { id: Number(body.loja) } } : {}), contato, itens, ...values,
    transporte: { fretePorConta, frete, ...delivery.transport },
    ...(delivery.intermediador ? { intermediador: delivery.intermediador } : {}),
    ...(parcelas.length ? { parcelas } : {}),
    ...(documents.length ? { documentosReferenciados: [...new Set(documents)].map(chaveAcesso => ({ modelo: "55", chaveAcesso })) } : {}),
    observacoes: value(body.observacoes, 2000),
  } };
}

const baseQuery = { pagina: "1", limite: "25" };
const searchable = {
  naturezas: query => "naturezas-operacoes?" + new URLSearchParams({ ...baseQuery, situacao: "1", descricao: query }),
  contatos: query => "contatos?" + new URLSearchParams({ ...baseQuery, pesquisa: query }),
  produtos: query => "produtos?" + new URLSearchParams({ ...baseQuery, criterio: "2", nome: query }),
  codigos: query => "produtos?" + new URLSearchParams({ ...baseQuery, criterio: "2", "codigos[]": query }),
  formas: () => "formas-pagamentos?" + new URLSearchParams({ pagina: "1", limite: "100", situacao: "1" }),
};
const contactDetails = row => ({
  id: String(row.id), nome: row.nome, tipoPessoa: row.tipo, numeroDocumento: row.numeroDocumento,
  contribuinte: row.indicadorIe, ie: row.ie, telefone: row.telefone || row.celular,
  email: row.emailNotaFiscal || row.email, endereco: row.endereco?.geral,
});

export function mountManualNfe(router, { guard, request, getJson, q, lock, audit, configured, officialOrigin, checkOsNumber }) {
  let schema;
  const permit = (handler) => guard("bling.fiscal.incluir", handler);
  function failed(res, error) {
    const status = [403, 404, 429].includes(error.status) ? error.status : 502;
    const message = status === 403 ? "O aplicativo precisa da permissão correspondente no Bling."
      : "Não foi possível carregar a informação no Bling.";
    return res.status(status).json({ erro: message });
  }

  let lastIssuer;
  router.get(endpoint + "/emitente", permit(async (_req, res) => {
    if (!configured()) return res.sendStatus(503);
    try {
      const company = await getJson("empresas/me/dados-basicos");
      const cnpj = digits(company?.cnpj);
      if (!/^\d{14}$/.test(cnpj)) return res.json({ codigoUf: null });
      if (lastIssuer?.cnpj === cnpj && lastIssuer.until > Date.now()) return res.json({ codigoUf: lastIssuer.code });
      const notes = await getJson("nfe?tipo=1&pagina=1&limite=100");
      if (!Array.isArray(notes)) throw Error("Lista fiscal indisponível");
      const issued = notes.filter(note => [5, 6].includes(Number(note?.situacao?.id ?? note?.situacao)));
      const statesFromKeys = new Set();
      function inspect(note) {
        const key = String(note?.chaveAcesso ?? "").trim();
        if (/^\d{44}$/.test(key) && key.slice(6, 20) === cnpj && key.slice(20, 22) === "55") statesFromKeys.add(key.slice(0, 2));
      }
      issued.forEach(inspect);
      if (!statesFromKeys.size) {
        for (const note of issued.filter(row => isBlingId(row.id) && !row.chaveAcesso).slice(0, 3)) {
          inspect(await getJson("nfe/" + note.id));
          if (statesFromKeys.size) break;
        }
      }
      const code = statesFromKeys.size === 1 ? [...statesFromKeys][0] : null;
      lastIssuer = { cnpj, code, until: Date.now() + (code ? 300000 : 30000) };
      return res.json({ codigoUf: code });
    } catch (error) { return failed(res, error); }
  }));

  router.get(endpoint + "/referencias/:kind", permit(async (req, res) => {
    const kind = req.params.kind;
    if (!configured()) return res.sendStatus(503);
    const search = value(req.query.q, 100);
    if (!Object.hasOwn(searchable, kind) || (kind !== "formas" && kind !== "naturezas" && search.length < (kind === "codigos" ? 1 : 2))) return res.sendStatus(400);
    try {
      const data = await getJson(searchable[kind](search));
      if (!Array.isArray(data)) throw new Error("Unexpected Bling response");
      res.json({ data: data.filter(row => isBlingId(row?.id)).map(row => ({
        id: String(row.id), nome: row.nome ?? row.descricao ?? "", codigo: row.codigo ?? "",
      })) });
    } catch (error) { failed(res, error); }
  }));

  router.get(endpoint + "/historico-item", permit(async (req, res) => {
    if (!req.blingAccess?.permissions["bling.vendas.ver"]) return res.sendStatus(403);
    if (!configured()) return res.sendStatus(503);
    const { contato, pagina = "1" } = req.query;
    const codigo = value(req.query.codigo, 60);
    if (!isBlingId(contato) || !codigo || !/^[1-9]\d{0,5}$/.test(pagina)) return res.sendStatus(400);
    try {
      const limit = 5;
      const orders = await getJson("pedidos/vendas?" + new URLSearchParams({ idContato: contato, pagina, limite: String(limit) }));
      if (!Array.isArray(orders)) throw new Error("Resposta inválida");
      const data = [];
      for (const order of orders) {
        if (!isBlingId(order.id) || String(order.contato?.id) !== contato) continue;
        const detail = await getJson("pedidos/vendas/" + order.id);
        if (String(detail?.contato?.id) !== contato || !Array.isArray(detail.itens)) throw new Error("Pedido não confirmado");
        for (const item of detail.itens) {
          if (String(item.codigo ?? item.produto?.codigo) !== codigo) continue;
          data.push({ pedido: detail.numero, data: detail.data, unidade: item.unidade, quantidade: item.quantidade, valor: item.valor });
        }
      }
      return res.json({ data, consultados: orders.length, mais: orders.length === limit });
    } catch (error) { failed(res, error); }
  }));

  router.get(endpoint + "/referencias/:kind/:id", permit(async (req, res) => {
    const { kind, id } = req.params;
    if (!configured()) return res.sendStatus(503);
    if (!["contatos", "produtos", "naturezas"].includes(kind) || !isBlingId(id)) return res.sendStatus(400);
    try {
      if (kind === "naturezas") {
        for (let page = 1; page <= 10; page++) {
          const rows = await getJson("naturezas-operacoes?limite=100&pagina=" + page);
          const nature = rows.find(entry => String(entry.id) === id);
          if (nature) return res.json({ id, nome: nature.descricao ?? nature.nome });
          if (rows.length < 100) break;
        }
        return res.sendStatus(404);
      }
      const row = await getJson(kind + "/" + id);
      if (String(row?.id) !== id) return res.sendStatus(404);
      if (kind === "contatos") return res.json(contactDetails(row));
      return res.json({
        codigo: row.codigo, descricao: row.nome, unidade: row.unidade, valor: row.preco, tipo: row.tipo,
        classificacaoFiscal: row.tributacao?.ncm, origem: row.tributacao?.origem, gtin: row.gtin, cest: row.tributacao?.cest,
        pesoBruto: row.pesoBruto, pesoLiquido: row.pesoLiquido,
      });
    } catch (error) { failed(res, error); }
  }));

  let automaticSchema;
  async function verifyFiscalItems(id, expected, detail) {
    const fiscalFields = [
      ["CFOP", item => item.cfop, v => String(v).replace(".", "")],
      ["GTIN", item => item.gtin, String],
      ["Tributos aproximados", item => item.impostos?.valorAproximadoTotalTributos, Number],
      ...[["st", "Situação tributária"], ["origem", "Origem ICMS"], ["modalidade", "Modalidade ICMS"],
        ["aliquota", "Alíquota ICMS"], ["valor", "Valor ICMS"]].map(([key, label]) => [label, item => item.impostos?.icms?.[key], Number])
    ];
    if (!expected.some(item => fiscalFields.some(([, get]) => get(item) != null))) return {};
    if (!Array.isArray(detail?.itens)) {
      try { detail = await getJson("nfe/" + id); } catch { detail = null; }
    }
    if (String(detail?.id) !== String(id) || !Array.isArray(detail?.itens))
      return { conferenciaFiscal: ["O ERP ainda não devolveu os itens para conferência."] };
    const warnings = [];
    if (detail.itens.length !== expected.length) warnings.push("A quantidade de itens devolvida difere do rascunho.");
    expected.forEach((item, index) => {
      const saved = detail.itens[index];
      const label = "Item " + (index + 1) + " (" + item.codigo + ")";
      if (!saved || String(saved.codigo) !== item.codigo) {
        warnings.push(label + " não foi identificado na posição esperada.");
        return;
      }
      for (const [name, get, normal] of fiscalFields) {
        const before = get(item), after = get(saved);
        if (before == null || (after != null && after !== "" && normal(before) === normal(after))) continue;
        warnings.push(label + " · " + name + " solicitado " + before + ", retorno do ERP " + (after == null || after === "" ? "não informado" : after) + ".");
      }
    });
    return warnings.length ? { conferenciaFiscal: warnings } : {};
  }

  async function saveAutomatic(req, res, payload, attemptId) {
    automaticSchema ||= q(createAutomaticNfeTable).catch(error => { automaticSchema = null; throw error; });
    await automaticSchema;
    const userId = req.usuario.id;
    const hash = createHash("sha256").update(JSON.stringify(payload)).digest("hex");
    return lock("nfe/auto/" + attemptId, async () => {
      const [prior] = await q("SELECT * FROM rp_bling_nfe_auto WHERE tentativa=?", [attemptId]);
      if (prior && (Number(prior.user_id) !== Number(userId) || prior.payload_hash !== hash))
        return res.status(409).json({ erro: "Esta tentativa já corresponde a outra gravação. Confira a lista de notas." });
      if (prior?.numero && prior.serie != null)
        return res.json({ id: prior.nfe_id, numero: prior.numero, serie: prior.serie, ...await verifyFiscalItems(prior.nfe_id, payload.itens) });
      if (prior && !prior.nfe_id)
        return res.status(409).json({ erro: "A gravação anterior aguarda conferência. Consulte as notas antes de iniciar outra inclusão." });

      let id = prior?.nfe_id;
      let result;
      if (!prior) {
        await q("INSERT INTO rp_bling_nfe_auto (tentativa,user_id,payload_hash) VALUES (?,?,?)", [attemptId, userId, hash]);
        try {
          const response = await request("nfe", { method: "POST", body: payload });
          if (deniedStatuses.has(response.status)) {
            const refusal = await response.json().catch(() => ({}));
            const fields = Array.isArray(refusal?.error?.fields) ? refusal.error.fields : [];
            const reason = fields.map(field => field?.msg || field?.message).filter(message => typeof message === "string").join("\n").slice(0, 4000);
            await q("DELETE FROM rp_bling_nfe_auto WHERE tentativa=?", [attemptId]);
            await audit(userId, "notas", attemptId, "NFE_RECUSADA", ["automatica", "status:" + response.status]).catch(() => {});
            return res.status([403, 429].includes(response.status) ? response.status : 422).json({ erro: reason || "O ERP recusou a gravação da NF-e." });
          }
          if (response.ok) result = (await response.json())?.data;
        } catch {
          // O pedido pode ter chegado ao ERP antes da interrupção.
        }
        if (!isBlingId(result?.id))
          return res.status(502).json({ erro: "O ERP não confirmou a gravação. Confira a lista de notas antes de iniciar outra inclusão." });
        id = String(result.id);
        await q("UPDATE rp_bling_nfe_auto SET nfe_id=? WHERE tentativa=?", [id, attemptId]);
        await audit(userId, "notas", id, "NFE_CONFIRMADA", ["automatica"]).catch(() => {});
      }

      const hasNumber = note => String(note?.id) === id && /^\d{1,9}$/.test(note?.numero) &&
        Number(note.numero) > 0 && /^\d{1,3}$/.test(note.serie);
      if (!hasNumber(result)) {
        try { result = await getJson("nfe/" + id); } catch { result = null; }
      }
      if (!hasNumber(result))
        return res.status(503).json({ erro: "Nota salva no ERP. Tente novamente para consultar o número e a série desta mesma nota." });
      const numero = String(result.numero), serie = String(result.serie);
      await q("UPDATE rp_bling_nfe_auto SET numero=?, serie=? WHERE tentativa=?", [numero, serie, attemptId]);
      return res.status(prior ? 200 : 201).json({ id, numero, serie, ...await verifyFiscalItems(id, payload.itens, result) });
    }, res);
  }

  router.post(endpoint, permit(async (req, res) => {
    if (!officialOrigin(req)) return res.sendStatus(403);
    if (!configured()) return res.sendStatus(503);
    if (req.body?.confirmar !== true) return res.sendStatus(400);
    const attemptId = req.body.tentativa;
    const automatic = attemptId !== undefined;
    if (automatic && (typeof attemptId !== "string" || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(attemptId) || req.body.numero !== undefined))
      return res.status(400).json({ erro: "Pedido de numeração automática inválido." });
    const { payload, erro } = manualNfePayload(req.body, { automatic });
    if (!payload) return res.status(400).json({ erro });
    if (automatic) return saveAutomatic(req, res, payload, attemptId);
    const { numero } = payload;
    const hash = createHash("sha256").update(JSON.stringify(payload)).digest("hex");
    schema ||= q(createNfeManualTable).catch(error => { schema = null; throw error; });
    await schema;
    return lock("nfe/manual/" + numero, async () => {
      const [saved] = await q("SELECT state, payload_hash, nfe_id, user_id FROM rp_bling_nfe_manual WHERE numero=?", [numero]);
      if (saved?.state === "confirmed" && saved.payload_hash === hash && Number(saved.user_id) === Number(req.usuario.id)) {
        return res.json({ id: saved.nfe_id, numero });
      }
      if (checkOsNumber && await checkOsNumber(numero)) {
        return res.status(409).json({ erro: "Já existe uma operação de OS registrada para esse número." });
      }
      if (saved) return res.status(409).json({ erro: "Já existe uma tentativa para este número. Confira a nota no Bling." });
      try {
        const search = new URLSearchParams({ tipo: String(payload.tipo), numero, limite: "100" });
        for (const situacao of ["", "2"]) {
          if (situacao) search.set("situacao", situacao);
          const rows = await getJson("nfe?" + search);
          if (!Array.isArray(rows)) throw new Error("Unexpected NF-e lookup");
          if (rows.length >= 100 || rows.some(row => String(row.numero).replace(/^0+/, "") === numero)) {
            return res.status(409).json({ erro: "O número já está em uso no Bling. Confira a numeração e a série." });
          }
        }
      } catch (error) { return failed(res, error); }
      await q("INSERT INTO rp_bling_nfe_manual (numero,payload_hash,user_id) VALUES (?,?,?)", [numero, hash, req.usuario.id]);
      let upstream;
      let id;
      try {
        upstream = await request("nfe", {
          method: "POST", body: payload,
        });
        if (upstream.ok) id = (await upstream.json())?.data?.id;
      } catch {
        // A nota pode ter sido gravada antes da interrupção da conexão.
      }
      if (upstream && deniedStatuses.has(upstream.status)) {
        const rejection = await upstream.json().catch(() => ({}));
        const details = Array.isArray(rejection?.error?.fields)
          ? rejection.error.fields.map(field => field?.msg ?? field?.message).filter(message => typeof message === "string").slice(0, 20)
          : [];
        await q("DELETE FROM rp_bling_nfe_manual WHERE numero=?", [numero]);
        await audit(req.usuario.id, "notas", numero, "NFE_RECUSADA", ["manual", "status:" + upstream.status]).catch(() => {});
        return res.status([403, 429].includes(upstream.status) ? upstream.status : 422).json({
          erro: upstream.status === 403 ? "O aplicativo precisa de permissão para incluir notas no Bling."
            : details.length ? details.join("\n").slice(0, 4000) : "O Bling recusou a gravação. Confira os campos, a série e a natureza de operação.",
        });
      }
      const confirmed = isBlingId(id);
      await q("UPDATE rp_bling_nfe_manual SET state=?, nfe_id=? WHERE numero=?",
        [confirmed ? "confirmed" : "uncertain", confirmed ? String(id) : null, numero]);
      await audit(req.usuario.id, "notas", confirmed ? String(id) : numero, confirmed ? "NFE_CONFIRMADA" : "NFE_INCERTA", ["manual"]).catch(() => {});
      if (!confirmed) return res.status(502).json({ erro: "O resultado ficou pendente de confirmação. Confira o número no Bling antes de tentar de novo." });
      return res.status(201).json({ id: String(id), numero });
    }, res);
  }));
}

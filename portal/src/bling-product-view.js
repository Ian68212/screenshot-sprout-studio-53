import { isBlingDate, isBlingId } from "./bling-finance.js";

const prefix = "/catalogo/produtos";
const pageSizeMax = 20;
const metadataTtl = 900;
const sourceLimit = 100;
const pageLimit = 20;
const base = { pagina: "1", limite: "100" };
const goods = ["T", "P", "S", "E", "PS", "C", "V"];

function filters(query = {}) {
  const { criterio = "1", tipo = "T", loja = "", de = "", ate = "", pesquisa = "", pagina = "1", limite = String(pageSizeMax) } = query;
  if (!["1","2","3","4","5"].includes(criterio) || !goods.includes(tipo) || (loja && !isBlingId(loja)) ||
    typeof pesquisa !== "string" || pesquisa.length > 120 || typeof pagina !== "string" || !/^\d{1,3}$/.test(pagina) ||
    Number(pagina) < 1 || typeof limite !== "string" || !/^[1-9]\d?$/.test(limite) || Number(limite) > pageSizeMax || (de && !isBlingDate(de)) || (ate && !isBlingDate(ate)) || (de && ate && de > ate)) return null;
  return { criterio, tipo, loja, de, ate, pesquisa: pesquisa.trim(), pagina: Number(pagina), limite: Number(limite) };
}

function productQuery(query) {
  const params = new URLSearchParams({ ...base, criterio: query.criterio, tipo: query.tipo });
  if (query.loja) params.set("idLoja", query.loja);
  if (query.de) params.set("dataInclusaoInicial", query.de);
  if (query.ate) params.set("dataInclusaoFinal", query.ate);
  return params;
}

const str = value => typeof value === "string" ? value : "";
const num = value => value == null || value === "" || !Number.isFinite(Number(value)) ? null : Number(value);
const fold = value => str(value).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

function imageUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password && url.href.length <= 2500) return url.href;
  } catch {}
  return "";
}

function productImages(data) {
  const images = data.midia?.imagens;
  const internal = images?.internas?.[0];
  const external = images?.externas?.[0];
  const urls = [...new Set([internal?.linkMiniatura, internal?.link, data.imagemURL, external?.link]
    .map(imageUrl).filter(Boolean))];
  return { imagem: urls[0] ?? "", ...(urls.length > 1 ? { imagensAlternativas: urls.slice(1) } : {}) };
}

export function catalogProduct(row) {
  if (!isBlingId(row?.id)) return null;
  return { id: String(row.id), nome: str(row.nome), codigo: str(row.codigo), tipo: str(row.tipo),
    situacao: str(row.situacao), formato: str(row.formato), preco: num(row.preco), imagem: imageUrl(row.imagemURL),
    unidade: str(row.unidade), gtin: str(row.gtin) };
}

export function mountProductView(router, { guard, request, cachedDetail, readStored, saveStored, configured, generation }) {
  const jobs = new Map();
  const detailKey = id => "produto:visual:v2:" + id;

  async function productMetadata(id) {
    const key = detailKey(id);
    const stored = await readStored(key).catch(() => null);
    if (stored) return stored;
    const version = generation();
    const { data } = await cachedDetail("produtos", id);
    if (String(data?.id) !== id) return null;
    const details = { unidade: str(data.unidade), gtin: str(data.gtin), ...productImages(data) };
    if (version === generation()) await saveStored(key, details, metadataTtl).catch(() => {});
    return details;
  }
  const read = handler => guard("bling.cadastros.ver", handler);
  async function getList(path) {
    const response = await request(path);
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw Object.assign(new Error("Consulta Bling não concluída."), { status: response.status });
    }
    const { data } = await response.json();
    if (!Array.isArray(data)) throw new Error("Formato inesperado.");
    return data;
  }
  function sendError(res, error) {
    const status = [403, 404, 429, 503].includes(error.status) ? error.status : 502;
    res.status(status).json({ erro: "Não foi possível consultar os produtos no Bling.", statusBling: error.status ?? null });
  }
  async function catalogRows(params, refresh, singlePage = false) {
    const revision = generation();
    const key = "produto:list:v1:" + params + ":" + singlePage;
    const jobKey = revision + ":" + key;
    if (jobs.has(jobKey)) return jobs.get(jobKey);
    const completeKey = "produto:list:v1:" + params + ":false";
    const stored = refresh ? null : await readStored(singlePage ? completeKey : key) ?? await readStored(key);
    if (stored) return stored;
    if (jobs.has(jobKey)) return jobs.get(jobKey);
    if (jobs.size >= 6) throw Object.assign(new Error("Consultas em andamento"), { status: 429 });
    const job = (async () => {
      const firstPage = !singlePage ? await readStored("produto:list:v1:" + params + ":true") : null;
      const products = new Map((firstPage?.products ?? []).map(row => [row.id, row]));
      let complete = firstPage?.complete ?? false;
      let nextPage = firstPage?.nextPage ?? false;
      for (let page = firstPage ? 2 : 1; !complete && page <= (singlePage ? 1 : pageLimit); page++) {
        const query = new URLSearchParams(params);
        query.set("pagina", String(page));
        const rows = await getList("produtos?" + query);
        for (const row of rows) {
          const product = catalogProduct(row);
          if (product) products.set(product.id, product);
        }
        nextPage = rows.length >= sourceLimit;
        if (!nextPage) { complete = true; break; }
      }
      const result = { products: [...products.values()], complete, nextPage };
      if (revision === generation()) await saveStored(key, result, singlePage ? 90 : 180).catch(() => {});
      return result;
    })().finally(() => jobs.delete(jobKey));
    jobs.set(jobKey, job);
    return job;
  }

  router.get(prefix, read(async (req, res) => {
    if (!configured()) return res.sendStatus(503);
    const query = filters(req.query);
    if (!query) return res.status(400).json({ erro: "Confira o período e os filtros." });
    const params = productQuery(query);
    const refresh = req.query.atualizar === "1";
    try {
      const fast = req.query.previa === "1" && query.pagina === 1 && !query.pesquisa;
      const catalog = await catalogRows(params, refresh, fast);
      const term = fold(query.pesquisa);
      let products = catalog.products;
      if (term) {
        const matching = new Map(products.filter(row => [row.nome, row.codigo, row.gtin].some(text => fold(text).includes(term))).map(row => [row.id, row]));
        if (/^(\d{8}|\d{12,14})$/.test(term)) {
          params.set("gtins[]", term);
          const gtin = await catalogRows(params, refresh, true);
          for (const product of gtin.products) matching.set(product.id, product);
        }
        products = [...matching.values()];
      }
      const totalPages = Math.max(1, Math.ceil(products.length / query.limite));
      const page = Math.min(query.pagina, totalPages);
      const visible = req.query.somenteTotal === "1" ? [] : products.slice((page - 1) * query.limite, page * query.limite);
      const data = await Promise.all(visible.map(async product => {
        const detail = await readStored(detailKey(product.id)).catch(() => null);
        return detail ? { ...product, unidade: detail.unidade || product.unidade, gtin: detail.gtin || product.gtin,
          imagem: detail.imagem || product.imagem, imagensAlternativas: [...new Set([
            ...(detail.imagensAlternativas ?? []), ...(detail.imagem && product.imagem && detail.imagem !== product.imagem ? [product.imagem] : []),
          ])], detalhesCarregados: true } : product;
      }));
      res.json({ data, pagina: page, paginas: totalPages, quantidade: products.length, completo: catalog.complete,
        consultarQuantidade: fast && !catalog.complete });
    } catch (error) { sendError(res, error); }
  }));

  router.get(prefix + "/detalhes", read(async (req, res) => {
    if (!configured()) return res.sendStatus(503);
    const ids = typeof req.query.ids === "string" ? [...new Set(req.query.ids.split(","))] : [];
    if (!ids.length || ids.length > 6 || !ids.every(isBlingId)) return res.sendStatus(400);
    const results = await Promise.allSettled(ids.map(async id => {
      const detail = await productMetadata(id);
      return detail ? [id, detail] : null;
    }));
    res.json({ data: Object.fromEntries(results.filter(entry => entry.status === "fulfilled" && entry.value).map(entry => entry.value)) });
  }));

  router.get(prefix + "/opcoes", read(async (_req, res) => {
    if (!configured()) return res.sendStatus(503);
    const key = "catalogo:lojas:v1";
    try {
      let data = await readStored(key);
      if (!data) {
        const rows = await getList("canais-venda?" + new URLSearchParams(base));
        data = rows.filter(row => isBlingId(row?.id) && str(row.descricao)).map(row => ({ id: String(row.id), nome: row.descricao }));
        await saveStored(key, data, 600).catch(() => {});
      }
      res.json({ data });
    } catch (error) { sendError(res, error); }
  }));

  router.get(prefix + "/:id/fornecedores", guard("bling.estoque.ver", async (req, res) => {
    if (!configured()) return res.sendStatus(503);
    const { id } = req.params;
    const { pagina = "1" } = req.query;
    if (!isBlingId(id) || typeof pagina !== "string" || !/^[1-9]\d{0,2}$/.test(pagina)) return res.sendStatus(400);
    try {
      const limit = 10;
      const params = new URLSearchParams({ idProduto: id, pagina, limite: String(limit) });
      const rows = await getList("produtos/fornecedores?" + params);
      res.json({ data: rows, hasMore: rows.length >= limit });
    } catch (error) { sendError(res, error); }
  }));
}

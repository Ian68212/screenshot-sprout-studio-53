import express from "express";
import { createHash } from "node:crypto";
import { isBlingDate, isBlingId } from "./bling-finance.js";

const prefix = "/catalogo/produtos";
const pageSizeMax = 20;
const metadataTtl = 900;
const sourceLimit = 100;
const base = { pagina: "1", limite: "100" };
const goods = ["T", "P", "S", "E", "PS", "C", "V"];

function filters(query = {}) {
  const { criterio = "1", tipo = "T", loja = "", de = "", ate = "", pesquisa = "", pagina = "1", limite = String(pageSizeMax) } = query;
  const { tag = "", classificacao = "", presencaNcm = "", lote = "", categoria = "", estoque = "", imagens = "", ncm = "" } = query;
  if (typeof tag !== "string" || tag.length > 65) return null;
  if (typeof classificacao !== "string" || !/^(?:0[0-9]|10|99)?$/.test(classificacao) || !["", "com", "sem"].includes(presencaNcm)) return null;
  if (typeof lote !== "string" || lote.length > 100) return null;
  if ((categoria && !isBlingId(categoria)) || !["", "positivo", "zero", "negativo"].includes(estoque) ||
      !["", "sim", "nao"].includes(imagens) || typeof ncm !== "string" || !/^\d{0,8}$/.test(ncm)) return null;
  if (!["1","2","3","4","5"].includes(criterio) || !goods.includes(tipo) || (loja && !isBlingId(loja)) ||
    typeof pesquisa !== "string" || pesquisa.length > 120 || typeof pagina !== "string" || !/^\d{1,3}$/.test(pagina) ||
    Number(pagina) < 1 || typeof limite !== "string" || !/^[1-9]\d?$/.test(limite) || Number(limite) > pageSizeMax || (de && !isBlingDate(de)) || (ate && !isBlingDate(ate)) || (de && ate && de > ate)) return null;
  return { tag, classificacao, presencaNcm, lote: lote.trim(), categoria, estoque, imagens, ncm, criterio, tipo, loja, de, ate, pesquisa: pesquisa.trim(), pagina: Number(pagina), limite: Number(limite) };
}

function productQuery(query) {
  const params = new URLSearchParams({ ...base, criterio: query.criterio, tipo: query.tipo });
  if (query.categoria) params.set("idCategoria", query.categoria);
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

function visibleDetail(data, stockAccess) {
  if (stockAccess) return data;
  const { estoque, fornecedor, precoCusto, variacoes, ...visible } = data;
  if (Array.isArray(variacoes)) visible.variacoes = variacoes.map(item => visibleDetail(item, false));
  return visible;
}

function nameCategory(data, snapshot) {
  const category = data.categoria;
  const name = snapshot?.categories?.[String(category?.id)];
  return name && !category.descricao ? { ...data, categoria: { ...category, descricao: name } } : data;
}

function nameDeposits(stock, snapshot) {
  if (!Array.isArray(stock.depositos)) return stock;
  return { ...stock, depositos: stock.depositos.map(item => ({ ...item,
    nome: snapshot?.deposits?.[String(item.id)] || item.nome,
  })) };
}

export function mountProductView(router, { guard, request, cachedDetail, readStored, saveStored, configured, generation, sync, q }) {
  const jobs = new Map();
  const detailKey = id => "produto:visual:v2:" + id;

  async function productMetadata(id) {
    const key = detailKey(id);
    const stored = await readStored(key).catch(() => null);
    if (stored) return stored;
    const version = generation();
    const { data } = await (sync ? sync.detail(id) : cachedDetail("produtos", id));
    if (String(data?.id) !== id) return null;
    const details = { unidade: str(data.unidade), gtin: str(data.gtin), ...productImages(data) };
    if (version === generation()) await saveStored(key, details, metadataTtl).catch(() => {});
    return details;
  }
  const read = handler => guard("bling.cadastros.ver", handler);
  let photosReady;
  function ensurePhotos() {
    photosReady ??= q("CREATE TABLE IF NOT EXISTS rp_product_photos (product_id VARCHAR(18) NOT NULL, digest CHAR(64) NOT NULL, photo MEDIUMBLOB NOT NULL, created_at TIMESTAMP(6) DEFAULT CURRENT_TIMESTAMP(6), PRIMARY KEY(product_id,digest)) ENGINE=InnoDB")
      .catch(error => { photosReady = null; throw error; });
    return photosReady;
  }
  router.get(prefix + "/:id/fotos", read(async (req, res) => {
    if (!isBlingId(req.params.id)) return res.sendStatus(400);
    await ensurePhotos();
    const data = await q("SELECT digest FROM rp_product_photos WHERE product_id=? ORDER BY created_at,digest", [req.params.id]);
    res.json({ data });
  }));
  router.get(prefix + "/:id/fotos/:digest", read(async (req, res) => {
    const { id, digest } = req.params;
    if (!isBlingId(id) || !/^[a-f0-9]{64}$/.test(digest)) return res.sendStatus(400);
    await ensurePhotos();
    const [row] = await q("SELECT photo FROM rp_product_photos WHERE product_id=? AND digest=?", [id,digest]);
    if (!row) return res.sendStatus(404);
    res.set("Cache-Control", "private, no-store").set("X-Content-Type-Options","nosniff").type("image/jpeg").send(row.photo);
  }));
  function uploadPhoto(permission, suffix) {
    router.post(prefix + "/:id/fotos/" + suffix, guard(permission, async (req, res) => {
      const { id } = req.params;
      if (!isBlingId(id) || req.get("origin") !== "https://rodrinoxpro.com.br" || !req.is("image/jpeg")) return res.sendStatus(403);
      if (suffix === "inclusao") {
        const [audit] = await q("SELECT id FROM rp_bling_write_audit WHERE resource='produtos' AND record_id=? AND user_id=? AND operation='POST' LIMIT 1", [id, req.usuario.id]);
        if (!audit) return res.sendStatus(403);
      }
      await new Promise((resolve, reject) => express.raw({ type: "image/jpeg", limit: "3mb" })(req,res,error => error ? reject(error) : resolve()));
      const bytes = req.body;
      if (!Buffer.isBuffer(bytes) || bytes.length < 4 || bytes.readUInt16BE(0) !== 0xffd8 || bytes.readUInt16BE(bytes.length-2) !== 0xffd9) return res.sendStatus(400);
      await ensurePhotos();
      const digest = createHash("sha256").update(bytes).digest("hex");
      await q("INSERT INTO rp_product_photos(product_id,digest,photo) VALUES(?,?,?) ON DUPLICATE KEY UPDATE digest=VALUES(digest)", [id,digest,bytes]);
      res.json({ digest });
    }));
  }
  uploadPhoto("bling.cadastros.criar","inclusao");
  uploadPhoto("bling.cadastros.editar","edicao");
  let tagsReady;
  function ensureTags() {
    tagsReady ??= q("CREATE TABLE IF NOT EXISTS rp_product_tags (product_id VARCHAR(18) NOT NULL, tag VARCHAR(64) NOT NULL, created_by BIGINT NOT NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(product_id,tag), INDEX(tag)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4")
      .catch(error => { tagsReady = null; throw error; });
    return tagsReady;
  }
  router.get(prefix + "/tags", read(async (_req, res) => {
    await ensureTags();
    const rows = await q("SELECT DISTINCT tag FROM rp_product_tags ORDER BY tag");
    res.json({ data: rows.map(row => row.tag) });
  }));
  router.post(prefix + "/tags", guard("bling.cadastros.editar", async (req, res) => {
    if (req.get("origin") !== "https://rodrinoxpro.com.br" || !req.is("application/json")) return res.sendStatus(403);
    const tag = typeof req.body?.tag === "string" ? req.body.tag.trim() : "";
    const ids = req.body?.ids;
    if (!tag || tag.length > 64 || !Array.isArray(ids) || !ids.length || ids.length > 200 ||
        !ids.every(id => typeof id === "string" && isBlingId(id))) return res.sendStatus(400);
    const unique = [...new Set(ids)];
    await ensureTags();
    if (req.body.acao === "remover") {
      const placeholders = unique.map(() => "?").join(",");
      await q("DELETE FROM rp_product_tags WHERE tag=? AND product_id IN (" + placeholders + ")", [tag, ...unique]);
      return res.json({ ok: true });
    }
    if (req.body.acao && req.body.acao !== "incluir") return res.sendStatus(400);
    const values = unique.map(() => "(?, ?, ?)").join(",");
    await q("INSERT INTO rp_product_tags(product_id,tag,created_by) VALUES " + values +
      " ON DUPLICATE KEY UPDATE tag = rp_product_tags.tag", unique.flatMap(id => [id, tag, req.usuario.id]));
    res.json({ ok: true });
  }));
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
      for (let page = firstPage ? 2 : 1; !complete; page++) {
        const query = new URLSearchParams(params);
        query.set("pagina", String(page));
        const rows = await getList("produtos?" + query);
        const previousCount = products.size;
        for (const row of rows) {
          const product = catalogProduct(row);
          if (product) products.set(product.id, product);
        }
        nextPage = rows.length >= sourceLimit;
        if (!nextPage) { complete = true; break; }
        if (singlePage) break;
        if (products.size === previousCount) throw new Error("O Bling repetiu a página de resultados.");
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
      const snapshot = await sync?.getCatalog(refresh).catch(() => null);
      const defaultCatalog = query.criterio === "1" && query.tipo === "T" && !query.categoria && !query.loja && !query.de && !query.ate;
      const fast = req.query.previa === "1" && query.pagina === 1 && !query.pesquisa && !query.estoque && !query.imagens && !query.ncm && !query.lote && !query.classificacao && !query.presencaNcm && !query.tag;
      const catalog = defaultCatalog && snapshot ? { products: snapshot.products, complete: true }
        : await catalogRows(params, refresh, fast);
      const stockAccess = req.blingAccess?.permissions["bling.estoque.ver"] === true;
      const term = fold(query.pesquisa);
      let products = catalog.products;
      if (term) {
        const matching = new Map(products.filter(row => [row.nome, row.codigo, row.gtin].some(text => fold(text).includes(term))).map(row => [row.id, row]));
        if (/^(\d{8}|\d{12,14})$/.test(term) && !(defaultCatalog && snapshot?.gtinIndexed)) {
          params.set("gtins[]", term);
          const gtin = await catalogRows(params, refresh, true);
          for (const product of gtin.products) matching.set(product.id, product);
        }
        products = [...matching.values()];
      }
      if (query.tag) {
        await ensureTags();
        const without = query.tag === "-";
        const tagged = without ? await q("SELECT DISTINCT product_id FROM rp_product_tags")
          : await q("SELECT product_id FROM rp_product_tags WHERE tag=?", [query.tag.slice(1)]);
        const ids = new Set(tagged.map(row => String(row.product_id)));
        products = products.filter(row => ids.has(row.id) !== without);
      }
      if (query.lote) {
        if (!stockAccess) return res.sendStatus(403);
        const matches = new Set();
        for (let offset = 0; offset < products.length; offset += 50) {
          const lotParams = new URLSearchParams({ limite: "100", "codigosLotes[]": query.lote });
          for (const row of products.slice(offset, offset + 50)) lotParams.append("idsProdutos[]", row.id);
          const seen = new Set();
          for (let page = 1; ; page++) {
            lotParams.set("pagina", String(page));
            const lots = await getList("produtos/lotes?" + lotParams);
            const count = seen.size;
            for (const lot of lots) {
              seen.add(String(lot.idLote));
              if (fold(lot.codigoLote) === fold(query.lote)) matches.add(String(lot.produto?.id));
            }
            if (lots.length < 100) break;
            if (count === seen.size) throw new Error("A consulta de lotes repetiu uma página.");
          }
        }
        products = products.filter(row => matches.has(row.id));
      }
      if (query.estoque) {
        if (!stockAccess) return res.sendStatus(403);
        const balances = snapshot?.stock ?? {};
        if (products.some(row => num(balances[row.id]?.saldoFisicoTotal) === null)) {
          return res.status(503).json({ erro: "Ainda faltam saldos na sincronização do estoque." });
        }
        products = products.filter(row => {
          const balance = Number(balances[row.id].saldoFisicoTotal);
          return query.estoque === "positivo" ? balance > 0 : query.estoque === "negativo" ? balance < 0 : balance === 0;
        });
      }
      if (query.ncm || query.imagens || query.classificacao || query.presencaNcm) {
        const filtered = [];
        for (let offset = 0; offset < products.length; offset += 100) {
          const batch = products.slice(offset, offset + 100);
          const details = await sync?.readDetails(batch.map(row => row.id));
          for (const row of batch) {
            const detail = details?.[row.id]?.data;
            if (!detail && (query.ncm || query.classificacao || query.presencaNcm || !row.imagem)) {
              return res.status(503).json({ erro: "As fichas dos produtos ainda estão sincronizando. Tente novamente em instantes." });
            }
            if (query.classificacao && String(detail.tributacao?.spedTipoItem ?? "") !== query.classificacao) continue;
            if (query.presencaNcm && Boolean(String(detail.tributacao?.ncm ?? "").trim()) !== (query.presencaNcm === "com")) continue;
            if (query.ncm && !String(detail.tributacao?.ncm ?? "").replace(/\D/g, "").startsWith(query.ncm)) continue;
            if (query.imagens && Boolean(row.imagem || productImages(detail || {}).imagem) !== (query.imagens === "sim")) continue;
            filtered.push(row);
          }
        }
        products = filtered;
      }
      const totalPages = Math.max(1, Math.ceil(products.length / query.limite));
      const page = Math.min(query.pagina, totalPages);
      const visible = req.query.somenteTotal === "1" ? [] : products.slice((page - 1) * query.limite, page * query.limite);
      const saved = await sync?.readDetails(visible.map(product => product.id)).catch(() => ({}));
      const data = await Promise.all(visible.map(async product => {
        const ficha = saved?.[product.id]?.data;
        const detail = ficha ? { unidade: str(ficha.unidade), gtin: str(ficha.gtin), ...productImages(ficha) }
          : await readStored(detailKey(product.id)).catch(() => null);
        const stock = stockAccess ? snapshot?.stock[product.id] : null;
        const row = detail ? { ...product, unidade: detail.unidade || product.unidade, gtin: detail.gtin || product.gtin,
          imagem: detail.imagem || product.imagem, imagensAlternativas: [...new Set([
            ...(detail.imagensAlternativas ?? []), ...(detail.imagem && product.imagem && detail.imagem !== product.imagem ? [product.imagem] : []),
          ])], detalhesCarregados: true } : product;
        if (stock) Object.assign(row, { estoque: num(stock.saldoFisicoTotal), saldos: nameDeposits(stock, snapshot), estoqueCarregado: true });
        if (ficha && req.query.fichas === "1") row.ficha = visibleDetail(nameCategory(ficha, snapshot), stockAccess);
        return row;
      }));
      res.json({ data, pagina: page, paginas: totalPages, quantidade: products.length, completo: catalog.complete,
        consultarQuantidade: fast && !catalog.complete, sincronizadoEm: defaultCatalog ? snapshot?.updatedAt : undefined });
    } catch (error) { sendError(res, error); }
  }));

  router.get(prefix + "/:id/ficha", read(async (req, res) => {
    if (!configured()) return res.sendStatus(503);
    const { id } = req.params;
    if (!isBlingId(id)) return res.sendStatus(400);
    try {
      const result = await (sync ? sync.detail(id) : cachedDetail("produtos", id));
      if (String(result?.data?.id) !== id) return sendError(res, { status: result?.status ?? 404 });
      const snapshot = await sync?.getCatalog().catch(() => null);
      res.json({ data: visibleDetail(nameCategory(result.data, snapshot), req.blingAccess?.permissions["bling.estoque.ver"] === true) });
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

  router.get([prefix + "/listas-precos", prefix + "/listas-precos/:lista/produtos"], read(async (req, res) => {
    if (!configured()) return res.sendStatus(503);
    const { lista } = req.params;
    const pagina = req.query.pagina ?? "1";
    if ((lista && !isBlingId(lista)) || typeof pagina !== "string" || !/^[1-9]\d{0,3}$/.test(pagina)) return res.sendStatus(400);
    try {
      const route = lista ? "listas-precos/" + lista + "/produtos" : "listas-precos";
      const data = await getList(route + "?" + new URLSearchParams({ pagina, limite: "50" }));
      res.json({ data, hasMore: data.length === 50 });
    } catch (error) {
      if (error.status === 403) return res.status(403).json({ erro: "O ERP recusou a consulta. Confira o escopo Listas de Preços do aplicativo." });
      sendError(res, error);
    }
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

  router.get(prefix + "/:id/lojas", read(async (req, res) => {
    const id = req.params.id;
    if (!isBlingId(id)) return res.sendStatus(400);
    const links = [];
    const seen = new Set();
    try {
      for (let page = 1; ; page++) {
        const params = new URLSearchParams({ idProduto: id, pagina: String(page), limite: "100" });
        const rows = await getList("produtos/lojas?" + params);
        const previous = seen.size;
        for (const item of rows) {
          if (seen.has(item.id)) continue;
          seen.add(item.id);
          if (String(item.produto?.id) === id) links.push({ id: String(item.id), fornecedor: item.fornecedorLoja?.id ?? 0, marca: item.marcaLoja?.id ?? 0, precoPromocional: num(item.precoPromocional), loja: String(item.loja?.id ?? ""), codigo: str(item.codigo), preco: num(item.preco) });
        }
        if (rows.length < 100) break;
        if (previous === seen.size) throw new Error("A consulta repetiu uma página.");
      }
      res.json({ data: links });
    } catch (error) { sendError(res, error); }
  }));

  router.get(prefix + "/:id/fornecedores", guard("bling.estoque.ver", async (req, res) => {
    if (!configured()) return res.sendStatus(503);
    const { id } = req.params;
    const { pagina = "1" } = req.query;
    if (!isBlingId(id) || typeof pagina !== "string" || !/^[1-9]\d{0,2}$/.test(pagina)) return res.sendStatus(400);
    try {
      const limit = 10;
      const snapshot = await sync?.getCatalog().catch(() => null);
      if (snapshot?.suppliers && snapshot.products.some(product => product.id === id)) {
        const rows = snapshot.suppliers[id] ?? [];
        const offset = (Number(pagina) - 1) * limit;
        return res.json({ data: rows.slice(offset, offset + limit), hasMore: rows.length > offset + limit });
      }
      const params = new URLSearchParams({ idProduto: id, pagina, limite: String(limit) });
      const rows = await getList("produtos/fornecedores?" + params);
      res.json({ data: rows, hasMore: rows.length >= limit });
    } catch (error) { sendError(res, error); }
  }));
}








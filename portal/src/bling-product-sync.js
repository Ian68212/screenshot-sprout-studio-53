import { setTimeout as delay } from "node:timers/promises";

const pageSize = 100;
const catalogMaxAge = 3 * 60_000;
const detailMaxAge = 60 * 60_000;
const tickMs = 15_000;
const persistence = 7 * 24 * 60 * 60;

export function createProductSync({ request, readSnapshots, writeSnapshot, removeSnapshots, catalogProduct }) {
  let catalog;
  let enumeration;
  let warming = false;
  let offset = 0;
  let revision = 0;
  let forceCatalog = false;
  let retryCatalogAt = 0;
  let writes = Promise.resolve();
  const detailsPending = new Map();

  function persist(operation) {
    const next = writes.then(operation);
    writes = next.catch(() => {});
    return next;
  }

  async function readList(resource, params) {
    const response = await request(resource + "?" + params);
    if (!response.ok) {
      await response.body?.cancel();
      throw Object.assign(new Error("Consulta Bling não concluída."), { status: response.status });
    }
    const { data } = await response.json();
    if (!Array.isArray(data)) throw new Error("Lista de produtos inválida.");
    return data;
  }

  async function collect(resource, params, getId) {
    const records = new Map();
    for (let page = 1; ; page++) {
      const rows = await readList(resource, new URLSearchParams({ ...params, pagina: page, limite: pageSize }));
      const oldCount = records.size;
      for (const row of rows) records.set(getId(row), row);
      if (rows.length < pageSize) return [...records.values()];
      if (records.size === oldCount) throw new Error("O Bling repetiu a página de resultados.");
    }
  }

  async function refreshCatalog() {
    if (enumeration) return enumeration;
    if (Date.now() < retryCatalogAt) return catalog;
    const version = revision;
    enumeration = (async () => {
      const raw = await collect("produtos", { criterio: "1", tipo: "T" }, product => String(product.id));
      const products = raw.map(catalogProduct).filter(Boolean);
      const stock = Object.create(null);
      let gtinIndexed = true;
      for (let index = 0; index < products.length; index += pageSize) {
        const batch = products.slice(index, index + pageSize);
        const details = await readDetails(batch.map(product => product.id));
        for (const product of batch) {
          if (details[product.id]) product.gtin = details[product.id].data.gtin || product.gtin;
          else gtinIndexed = false;
        }
        const params = new URLSearchParams();
        for (const product of batch) params.append("idsProdutos[]", product.id);
        try {
          for (const item of await readList("estoques/saldos", params)) stock[String(item.produto?.id)] = item;
        } catch (error) {
          if (error.status === 403 || error.status === 404) { gtinIndexed = false; break; }
          throw error;
        }
      }
      const indexById = rows => Object.fromEntries(rows.map(row => [String(row.id), row.descricao]));
      const categories = await collect("categorias/produtos", {}, row => String(row.id)).then(indexById)
        .catch(() => catalog?.categories ?? {});
      const deposits = await collect("depositos", {}, row => String(row.id)).then(indexById)
        .catch(() => catalog?.deposits ?? {});
      const suppliers = await collect("produtos/fornecedores", {}, row => String(row.id)).then(rows => {
        const links = Object.create(null);
        for (const row of rows) {
          if (!row.produto?.id) continue;
          (links[String(row.produto.id)] ??= []).push(row);
        }
        return links;
      }).catch(() => catalog?.suppliers);
      const result = { products, stock, categories, deposits, suppliers, gtinIndexed, updatedAt: Date.now() };
      await persist(async () => {
        if (version !== revision) return;
        await writeSnapshot("catalogo", result, persistence);
        if (version === revision) {
          catalog = result;
          forceCatalog = false;
        }
      });
      return result;
    })().catch(error => {
      retryCatalogAt = Date.now() + 30_000;
      throw error;
    }).finally(() => { enumeration = null; });
    return enumeration;
  }

  async function currentCatalog() {
    if (catalog) return catalog;
    const version = revision;
    const saved = await readSnapshots(["catalogo"]);
    if (version === revision) catalog ??= saved.catalogo;
    return catalog;
  }

  async function getCatalog(refresh = false) {
    const current = await currentCatalog();
    if (current && (refresh || forceCatalog || current.needsRefresh || Date.now() - current.updatedAt >= catalogMaxAge)) {
      void refreshCatalog().catch(() => {});
    }
    return current;
  }

  async function fetchDetail(id, loader) {
    if (detailsPending.has(id)) return detailsPending.get(id);
    const version = revision;
    const job = (async () => {
      const result = await loader(id);
      if (String(result?.data?.id) === id) {
        await persist(async () => {
          if (version === revision) await writeSnapshot("ficha:" + id, { data: result.data, updatedAt: Date.now() }, persistence);
        }).catch(() => {});
      }
      return result;
    })().finally(() => {
      if (detailsPending.get(id) === job) detailsPending.delete(id);
    });
    detailsPending.set(id, job);
    return job;
  }

  async function liveDetail(id) {
    const response = await request("produtos/" + id);
    if (response.ok) return response.json();
    await response.body?.cancel();
    return { status: response.status };
  }

  async function readDetails(ids) {
    if (!ids.length) return {};
    const saved = await readSnapshots(ids.map(id => "ficha:" + id));
    return Object.fromEntries(ids.filter(id => saved["ficha:" + id]?.data).map(id => [id, saved["ficha:" + id]]));
  }

  async function detail(id, loader = liveDetail) {
    const result = (await readDetails([id]))[id];
    return result ? { data: result.data, updatedAt: result.updatedAt } : fetchDetail(id, loader);
  }

  async function warm() {
    if (warming) return;
    warming = true;
    try {
      const version = revision;
      let current = await currentCatalog();
      if (!current || forceCatalog || current.needsRefresh || Date.now() - current.updatedAt >= catalogMaxAge) current = await refreshCatalog();
      if (!current?.products.length || version !== revision) return;
      const candidates = current.products.slice(offset, offset + 12);
      offset = offset + 12 >= current.products.length ? 0 : offset + 12;
      const existing = await readDetails(candidates.map(product => product.id));
      for (const { id } of candidates) {
        if (version !== revision) break;
        if (existing[id] && Date.now() - existing[id].updatedAt < detailMaxAge) continue;
        const result = await fetchDetail(id, liveDetail);
        if ([401, 403, 429, 503].includes(result.status)) break;
        await delay(450, undefined, { ref: false });
      }
    } finally { warming = false; }
  }

  async function invalidate(id, changes) {
    revision++;
    forceCatalog = true;
    retryCatalogAt = 0;
    if (id) {
      detailsPending.delete(id);
      return persist(async () => {
        await removeSnapshots(["ficha:" + id]);
        const current = await currentCatalog();
        if (!current) return;
        const updates = Object.fromEntries(["nome", "codigo", "situacao", "preco", "unidade", "gtin"]
          .filter(key => Object.hasOwn(changes, key)).map(key => [key, changes[key]]));
        const products = current.products.map(product => product.id === id ? { ...product, ...updates } : product);
        if (!products.some(product => product.id === id) && changes.codigo) products.unshift(catalogProduct({ id, ...changes }));
        catalog = { ...current, products, gtinIndexed: false, needsRefresh: true };
        await writeSnapshot("catalogo", catalog, persistence);
      });
    } else {
      catalog = undefined;
      offset = 0;
      detailsPending.clear();
      await persist(() => removeSnapshots());
      catalog = undefined;
    }
  }

  return { getCatalog, readDetails, detail, warm, invalidate, tickMs };
}

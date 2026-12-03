import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import express from "express";
import { productPayload } from "../src/bling-catalog.js";
import { catalogProduct, mountProductView } from "../src/bling-product-view.js";
import { createProductSync } from "../src/bling-product-sync.js";

test("catálogo conta páginas do Bling, filtra pelo nome ou código e consulta GTIN documentado", async t => {
  const app = express();
  const recent = Array.from({ length: 100 }, (_, i) => ({ id: i + 100, nome: "Produto " + i, codigo: "A-" + i, preco: 0 }));
  const last = { id: 290, nome: "Chapéu de oficina", codigo: "CD-99", preco: 8 };
  const cache = new Map();
  const upstreamPages = [];
  const supplierQueries = [];
  let detailCalls = 0;
  mountProductView(app, {
    guard: (permission, handler) => (req, res) => req.get("x-test") === permission ? handler(req, res) : res.sendStatus(403),
    request: async path => {
      const url = new URL(path, "https://example.test");
      if (url.pathname === "/produtos/fornecedores") {
        supplierQueries.push(Object.fromEntries(url.searchParams));
        return Response.json({ data: [{ id: 45, fornecedor: { id: 72 }, produto: { id: 290 } }] });
      }
      if (url.searchParams.get("gtins[]") === "7891234567890") return Response.json({ data: [last] });
      upstreamPages.push(url.searchParams.get("pagina"));
      return Response.json({ data: url.searchParams.get("pagina") === "1" ? recent : [last] });
    },
    cachedDetail: async (_resource, id) => {
      detailCalls++;
      return { data: { id: Number(id), unidade: "UN", imagemURL: "javascript:ignored",
        midia: { imagens: { internas: [{ linkMiniatura: "https://example.test/thumb.png", link: "https://example.test/photo.png" }],
          externas: [{ link: "https://example.test/photo.png" }] } } } };
    },
    readStored: async key => cache.get(key),
    saveStored: async (key, data) => cache.set(key, data),
    generation: () => 1,
    configured: () => true,
  });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));
  const call = (suffix, allowed = true) => fetch("http://127.0.0.1:" + server.address().port + "/catalogo/produtos" + suffix,
    { headers: allowed ? { "x-test": allowed === true ? "bling.cadastros.ver" : allowed } : {} });
  assert.equal((await call("", false)).status, 403);
  assert.equal((await call("?tipo=desconhecido")).status, 400);
  const preview = await (await call("?previa=1")).json();
  assert.equal(preview.consultarQuantidade, true);
  assert.equal(preview.data.length, 20);
  const full = await (await call("?pagina=6")).json();
  assert.equal(full.quantidade, 101);
  assert.equal(full.data[0].id, "290");
  assert.deepEqual(upstreamPages, ["1", "2"]);
  const fitted = await (await call("?previa=1&limite=8")).json();
  assert.equal(fitted.data.length, 8);
  assert.equal(fitted.consultarQuantidade, false);
  assert.equal(fitted.paginas, 13);
  assert.equal((await call("?limite=21")).status, 400);
  const summary = await (await call("?somenteTotal=1")).json();
  assert.equal(summary.quantidade, 101);
  assert.deepEqual(summary.data, []);
  for (const term of ["chapeu", "cd-99", "7891234567890"]) {
    const found = await (await call("?pesquisa=" + term)).json();
    assert.equal(found.quantidade, 1);
    assert.equal(found.data[0].id, "290");
  }
  const detail = await (await call("/detalhes?ids=290")).json();
  assert.deepEqual(detail.data["290"], { unidade: "UN", gtin: "", imagem: "https://example.test/thumb.png",
    imagensAlternativas: ["https://example.test/photo.png"] });
  await call("/detalhes?ids=290");
  const cached = await (await call("?pagina=6")).json();
  assert.equal(cached.data[0].unidade, "UN");
  assert.equal(cached.data[0].imagem, "https://example.test/thumb.png");
  assert.deepEqual(cached.data[0].imagensAlternativas, ["https://example.test/photo.png"]);
  assert.equal(cached.data[0].detalhesCarregados, true);
  assert.equal(detailCalls, 1);
  assert.equal((await call("/290/fornecedores")).status, 403);
  assert.equal((await call("/290/fornecedores?pagina=0", "bling.estoque.ver")).status, 400);
  const suppliers = await (await call("/290/fornecedores?pagina=2", "bling.estoque.ver")).json();
  assert.equal(suppliers.data[0].fornecedor.id, 72);
  assert.equal(suppliers.hasMore, false);
  assert.deepEqual(supplierQueries, [{ idProduto: "290", pagina: "2", limite: "10" }]);
});

test("edição da ficha preserva zero e falso e valida os campos de características", () => {
  const fields = { marca: " Rodrinox ", condicao: 1, freteGratis: false, pesoLiquido: 0, volumes: 2,
    dataValidade: "2027-02-21", gtin: "7891234567890" };
  assert.deepEqual(productPayload(fields), { ...fields, marca: "Rodrinox" });
  assert.equal(productPayload({ dataValidade: "2027-02-30" }), null);
  assert.equal(productPayload({ freteGratis: "false" }), null);
  assert.equal(productPayload({ volumes: 1.5 }), null);
  assert.deepEqual(productPayload({ tributacao: { ncm: "12345678", origem: 0 } }), { tributacao: { ncm: "12345678", origem: 0 } });
  assert.equal(productPayload({ estoque: { saldoVirtualTotal: 1 } }), null);
});

test("alterar categoria mantém o PATCH restrito ao identificador documentado", () => {
  assert.deepEqual(productPayload({ categoria: { id: 20 } }), { categoria: { id: 20 } });
  assert.equal(productPayload({ categoria: { id: "20" } }), null);
  assert.equal(productPayload({ categoria: { id: 20, outro: true } }), null);
  assert.equal(productPayload({ categoria: { id: 20 } }, true), null);
});

test("catálogo sincronizado serve contagem, estoque e ficha sem consultar o Bling", async t => {
  const products = Array.from({ length: 103 }, (_, index) => ({ id: index + 100, nome: "Produto " + index, preco: 0 }));
  const saved = new Map(products.slice(0, 12).map(product => ["ficha:" + product.id, {
    updatedAt: Date.now(),
    data: { ...product, unidade: "UN", gtin: "7891234567890", categoria: { id: 53 }, estoque: { localizacao: "A4" } },
  }]));
  const upstream = [];
  let online = true;
  const dependencies = {
    async request(path) {
      upstream.push(path);
      assert.equal(online, true);
      const url = new URL(path, "https://example.test");
      const page = Number(url.searchParams.get("pagina"));
      const ids = url.searchParams.getAll("idsProdutos[]");
      const data = {
        "/produtos": products.slice((page - 1) * 100, page * 100),
        "/estoques/saldos": ids.map(id => ({ produto: { id }, saldoFisicoTotal: 0, depositos: [{ id: 5, saldoFisico: 0 }] })),
        "/categorias/produtos": [{ id: 53, descricao: "EPI" }],
        "/depositos": [{ id: 5, descricao: "Almoxarifado" }],
        "/produtos/fornecedores": [{ id: 71, produto: { id: 100 }, fornecedor: { id: 88 } }],
      };
      return Response.json({ data: data[url.pathname] ?? [] });
    },
    readSnapshots: async keys => Object.fromEntries(keys.filter(key => saved.has(key)).map(key => [key, saved.get(key)])),
    writeSnapshot: async (key, value) => saved.set(key, value),
    removeSnapshots: async keys => keys ? keys.forEach(key => saved.delete(key)) : saved.clear(),
    catalogProduct,
  };
  const hot = createProductSync(dependencies);
  await hot.warm();
  assert.equal(upstream.filter(path => path.startsWith("produtos?")).length, 2);
  assert.equal(upstream.filter(path => path.startsWith("estoques/saldos?")).length, 2);

  const sync = createProductSync(dependencies);
  const app = express();
  mountProductView(app, {
    guard: (_permission, handler) => (req, res) => {
      req.blingAccess = { permissions: { "bling.estoque.ver": req.get("x-stock") === "yes" } };
      return handler(req, res);
    },
    request: dependencies.request,
    configured: () => true, generation: () => 1,
    readStored: async () => null,
    sync,
  });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));
  const call = async (path, stock = true) => {
    const response = await fetch("http://127.0.0.1:" + server.address().port + "/catalogo/produtos" + path,
      { headers: { "x-stock": stock ? "yes" : "no" } });
    assert.equal(response.status, 200);
    return response.json();
  };
  const before = upstream.length;
  online = false;
  const list = await call("?previa=1&limite=8&fichas=1");
  assert.equal(list.quantidade, 103);
  assert.equal(list.paginas, 13);
  assert.equal(list.consultarQuantidade, false);
  assert.equal(list.data[0].unidade, "UN");
  assert.equal(list.data[0].estoque, 0);
  assert.equal(list.data[0].saldos.depositos[0].nome, "Almoxarifado");
  assert.equal(list.data[0].ficha.categoria.descricao, "EPI");
  assert.equal((await call("/100/ficha", false)).data.estoque, undefined);
  assert.equal((await call("?previa=1&limite=8&fichas=1", false)).data[0].estoque, undefined);
  assert.equal((await call("/100/fornecedores")).data[0].fornecedor.id, 88);
  assert.equal(upstream.length, before);
  await sync.invalidate("100", { nome: "Produto corrigido", preco: 30 });
  assert.equal(saved.has("ficha:100"), false);
  assert.equal(saved.get("catalogo").products[0].nome, "Produto corrigido");
});


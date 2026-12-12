import { q } from "../db.js";
import { baseLocal } from "../erp-local.js";
import { numero, decimal, natural, prepararOficina } from "../oficina/base.js";
import { saldoMaterial, gravarSaldoMaterial, reservaOficina } from "../oficina/materiais.js";
import { ok, nome, disponivel, validar, Q, qtd, planejar } from "./plano.js";
import { categoriasPadrao, classificarMaterial, sugerirClassificacao } from "./categorias.js";
let init;
export function preparar() {
  return (init ??= (async () => {
    await prepararOficina();
    for (const [t, cols] of Object.entries({
      controle: "id INT PRIMARY KEY, versao BIGINT NOT NULL, seq BIGINT NOT NULL",
      registro: "grupo VARCHAR(20), id BIGINT, dados LONGTEXT NOT NULL, PRIMARY KEY(grupo,id)",
      reserva: "estoque BIGINT UNSIGNED PRIMARY KEY, quantidade BIGINT NOT NULL",
      evento:
        "id BIGINT AUTO_INCREMENT PRIMARY KEY, chave CHAR(36) UNIQUE, usuario BIGINT, nome VARCHAR(180), acao VARCHAR(40), dados LONGTEXT, criado TIMESTAMP DEFAULT CURRENT_TIMESTAMP",
      arquivo:
        "id BIGINT AUTO_INCREMENT PRIMARY KEY, tipo VARCHAR(24), origem BIGINT, nome VARCHAR(180), mime VARCHAR(60), corpo MEDIUMBLOB, autor BIGINT",
      documento:
        "tipo VARCHAR(32), pessoa VARCHAR(180), numero VARCHAR(120), origem BIGINT, PRIMARY KEY(tipo,pessoa,numero)",
    }))
      await q(
        "CREATE TABLE IF NOT EXISTS ind_" +
          t +
          " (" +
          cols +
          ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
      );
    await q("INSERT IGNORE INTO ind_controle VALUES(1,0,0)");
  })().catch((e) => {
    init = null;
    throw e;
  }));
}
export async function inserir(db, modulo, obj) {
  const base = ok(await baseLocal(), "Importe a base de estoque local.");
  const cols = base.resumo[modulo].colunas;
  return (
    await db("INSERT INTO rp_erp_registro(modulo,dados) VALUES(?,?)", [
      modulo,
      JSON.stringify(cols.map((k) => obj[k] ?? "")),
    ])
  ).insertId;
}
export async function cadastrar(db, s, b) {
  let id = Number(b.item);
  if (!id) {
    const codigo = nome(b.codigo, 64),
      descricao = nome(b.nome),
      unidade = nome(b.unidade, 15),
      deposito = nome(b.deposito);
    const base = ok(await baseLocal()),
      cols = base.resumo.produtos.colunas;
    for (const k of ["Código", "ID", "Unidade", "Descrição"])
      ok(cols.includes(k), "Confira as colunas do cadastro.");
    const rows = await db(
      "SELECT id FROM rp_erp_registro WHERE modulo='produtos' AND (JSON_UNQUOTE(JSON_EXTRACT(dados,?))=? OR JSON_UNQUOTE(JSON_EXTRACT(dados,?))=?) LIMIT 1 FOR UPDATE",
      ["$[" + cols.indexOf("Código") + "]", codigo, "$[" + cols.indexOf("ID") + "]", codigo],
    );
    ok(!rows.length, "Código já cadastrado. Vincule o saldo existente.");
    const custo = decimal(numero(b.custo));
    await inserir(db, "produtos", {
      ID: codigo,
      Código: codigo,
      Descrição: descricao,
      Unidade: unidade,
      Situação: "Ativo",
      "Preço de custo": custo,
    });
    id = await inserir(db, "saldos_estoque", {
      "ID Produto": codigo,
      "Código SKU*": codigo,
      "Nome do Produto": descricao,
      "Depósito*": deposito,
      "Movimentação de Estoque*": "0,0000",
      "Preço de Custo": custo,
    });
  }
  const raw = await saldoMaterial(db, id, true),
    anterior = s.itens[id];
  ok(
    raw.unidade && raw.saldo !== null && raw.indice >= 0,
    "Confira o cadastro de unidade e saldo.",
  );
  const barra = !!b.barra,
    inteiro = !!b.inteiro || /^(un|und|unid|pc|pç|peça|unidade)$/i.test(raw.unidade),
    fator = qtd(b.fator);
  const m = {
    ...anterior,
    id,
    barra,
    inteiro,
    fator,
    embalagem: nome(b.embalagem, 40),
    fabricar: !!b.fabricar,
    minimo: numero(b.minimo || 0, 4),
    alvo: numero(b.alvo || 0, 4),
    bloqueio: numero(b.bloqueio || 0, 4),
    multiplo: natural(b.multiplo || 1),
    minimoCompra: natural(b.minimoCompra || 1),
    gatilhoLivre: !!b.gatilhoLivre,
    local: typeof b.local === "string" ? b.local.slice(0, 120) : "",
    barras: anterior?.barras || [],
  };
  ok(!m.fabricar || inteiro, "Fabricação por unidade requer controle inteiro.");
  ok(!m.alvo || m.alvo >= m.minimo, "Alvo menor que o mínimo.");
  if (anterior)
    ok(
      m.barra === anterior.barra &&
        m.inteiro === anterior.inteiro &&
        (!barra || anterior.fator === fator) &&
        (!anterior.ficha || m.fabricar),
      "Preserve o tipo e a unidade técnica do item vinculado.",
    );
  if (barra) {
    ok(!inteiro && !m.fabricar && m.bloqueio === 0, "Use unidade de comprimento para barras.");
    if (!anterior && raw.saldo)
      m.barras = nome(b.medidas, 5000)
        .split(";")
        .map((x) => qtd(x.trim()));
    ok(
      m.barras.reduce((a, v) => a + v, 0) === raw.saldo,
      "Informe os comprimentos existentes separados por ponto e vírgula, somando o saldo físico.",
    );
  }
  classificarMaterial(s, m, b);
  s.itens[id] = m;
  await hidratar(db, m, true);
  sugerirClassificacao(m);
  if (b.custo !== "" && b.custo != null) {
    const novo = numero(b.custo);
    if (novo !== m.custo) m.media = novo;
    m.custo = novo;
  }
  validar(m, m.fator);
  validar(m, m.fisico);
  validar(m, m.bloqueio);
  return id;
}
async function hidratar(db, m, lock) {
  const r = await saldoMaterial(db, m.id, lock);
  ok(r.saldo !== null && r.indice >= 0, "Saldo industrial inválido.");
  if (Math.round(m.media) !== r.custo) m.media = r.custo;
  Object.assign(m, {
    codigo: r.codigo,
    nome: r.nome,
    deposito: r.deposito,
    unidade: r.unidade,
    fisico: r.saldo,
    custo: r.custo,
    externo: await reservaOficina(db, m.id, lock),
  });
  Object.defineProperty(m, "raw", { value: r, configurable: true });
}
const grupos = ["itens", "ordens", "compras", "series", "previsoes", "titulos", "categorias"];
export async function carregar(db, lock = true) {
  const [h] = await db("SELECT * FROM ind_controle WHERE id=1" + (lock ? " FOR UPDATE" : ""));
  const s = { ...h, ...Object.fromEntries(grupos.map((g) => [g, {}])) };
  const rows = await db("SELECT grupo,id,dados FROM ind_registro" + (lock ? " FOR UPDATE" : ""));
  s.categorias = categoriasPadrao();
  for (const r of rows) if (Object.hasOwn(s, r.grupo) && grupos.includes(r.grupo)) s[r.grupo][r.id] = JSON.parse(r.dados);
  Object.defineProperty(s, "originais", {
    value: new Map(rows.map((r) => [r.grupo + r.id, r.dados])),
  });
  for (const m of Object.values(s.itens)) {
    await hidratar(db, m, lock);
    sugerirClassificacao(m);
  }
  return s;
}
export async function salvar(db, s, u, b, detalhe = {}) {
  const pool = disponivel(s);
  for (const m of Object.values(s.itens)) {
    const r = m.raw;
    ok(pool[m.id].livre >= 0, "Saldo insuficiente para " + m.nome);
    if (m.fontes)
      ok(
        m.fontes.reduce((s, f) => s + f.n, 0) === m.fisico,
        "Confira as origens do saldo de " + m.nome,
      );
    if (m.barra)
      ok(m.barras.reduce((a, v) => a + v, 0) === m.fisico, "Confira os comprimentos das barras.");
    const retido = m.fisico - m.externo - pool[m.id].livre;
    await db(
      "INSERT INTO ind_reserva VALUES(?,?) ON DUPLICATE KEY UPDATE quantidade=VALUES(quantidade)",
      [m.id, retido],
    );
    if (m.custo !== r.custo) {
      const i = (await baseLocal()).resumo.saldos_estoque.colunas.indexOf("Preço de Custo");
      ok(i >= 0, "Confira o preço de custo do saldo.");
      r.linha[i] = decimal(m.custo);
    }
    if (r.saldo !== m.fisico || r.custo !== m.custo) await gravarSaldoMaterial(db, r, m.fisico);
  }
  for (const g of grupos)
    for (const [id, x] of Object.entries(s[g] || {})) {
      const registro = { ...x };
      if (g === "itens")
        for (const key of ["fisico", "externo", "nome", "codigo", "unidade", "custo", "deposito"])
          delete registro[key];
      const json = JSON.stringify(registro);
      if (json !== s.originais.get(g + id))
        await db(
          "INSERT INTO ind_registro VALUES(?,?,?) ON DUPLICATE KEY UPDATE dados=VALUES(dados)",
          [g, id, json],
        );
    }
  await db("UPDATE ind_controle SET versao=versao+1,seq=? WHERE id=1", [s.seq]);
  await db("INSERT INTO ind_evento(chave,usuario,nome,acao,dados) VALUES(?,?,?,?,?)", [
    b.chave,
    u.id,
    u.nome,
    b.acao,
    JSON.stringify({ ...b, ...detalhe }),
  ]);
}

export async function renomearProduto(db, m, descricao) {
  const { produtos, saldos_estoque } = (await baseLocal()).resumo;
  const pc = produtos.colunas,
    sc = saldos_estoque.colunas;
  const indice = sc.indexOf("Nome do Produto"),
    campo = pc.indexOf("Descrição");
  const cod = m.raw.linha[sc.indexOf("ID Produto")];
  ok(cod && campo >= 0 && indice >= 0, "Confira o cadastro de origem.");
  const registros = await db(
    "SELECT id,modulo,dados FROM rp_erp_registro WHERE (modulo='produtos' AND JSON_UNQUOTE(JSON_EXTRACT(dados,?))=?) OR (modulo='saldos_estoque' AND JSON_UNQUOTE(JSON_EXTRACT(dados,?))=?) FOR UPDATE",
    ["$[" + pc.indexOf("ID") + "]", cod, "$[" + sc.indexOf("ID Produto") + "]", cod],
  );
  const produto = registros.find((x) => x.modulo === "produtos");
  ok(
    produto && registros.length === 2 && registros.some((x) => x.id === m.id),
    "Cadastro compartilhado entre depósitos. Edite o nome na origem.",
  );
  const linha = JSON.parse(produto.dados);
  linha[campo] = descricao;
  m.raw.linha[indice] = descricao;
  for (const [id, dados] of [
    [produto.id, linha],
    [m.id, m.raw.linha],
  ])
    await db("UPDATE rp_erp_registro SET dados=?,versao=versao+1 WHERE id=?", [
      JSON.stringify(dados),
      id,
    ]);
  m.nome = descricao;
}

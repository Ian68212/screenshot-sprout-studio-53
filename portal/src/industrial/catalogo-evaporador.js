import { transaction } from "../db.js";
import { baseLocal } from "../erp-local.js";
import { preparar, cadastrar, salvar } from "./base.js";
import { iniciar } from "./evaporador.js";
import { Q, ficha, ok } from "./plano.js";
import { saldoMaterial } from "../oficina/materiais.js";

const chave = "b1e9bf41-3e12-49d9-88d6-69ad7c5bab30";
const autor = { id: 0, nome: "Sistema • Cadastro industrial" };
export let catalogoAplicado = false;
export async function instalarCatalogo() {
  await preparar();
  ok(await baseLocal(), "Base local indisponível.");
  const resultado = await transaction(async (db) => {
    const [controle] = await db("SELECT seq FROM ind_controle WHERE id=1 FOR UPDATE");
    const [feito] = await db("SELECT id FROM ind_evento WHERE chave=? FOR UPDATE", [chave]);
    if (feito) return false;
    // Gravar somente os itens deste lote, sem reprocessar as reservas de terceiros.
    const s = {
      seq: controle.seq,
      originais: new Map(),
      itens: {},
      ordens: {},
      compras: {},
      previsoes: {},
      series: {},
      titulos: {},
    };
    const modelo = iniciar(),
      ids = {},
      em = new Date().toISOString();
    for (const m of Object.values(modelo.itens)) {
      const id = await cadastrar(db, s, {
        codigo: "PIL-" + m.codigo,
        nome: "* " + m.nome,
        unidade: m.unidade,
        deposito: "Almoxarifado",
        fabricar: m.fabricar,
        inteiro: m.inteiro,
        barra: m.barra,
        embalagem: m.embalagem,
        fator: m.fator / Q,
        custo: m.custo / 100,
      });
      ids[m.id] = id;
      const criado = s.itens[id];
      criado.origemEvaporador = m.id;
      ok(
        criado.nome === "* " + m.nome && criado.fisico === 0 && criado.codigo === "PIL-" + m.codigo,
      );
    }
    for (const k of [2, 3, 1]) {
      const m = s.itens[ids[k]];
      const linhas = modelo.itens[k].ficha.linhas.map((l) => ({
        item: ids[l.item],
        uso: l.uso / Q,
        perda: l.perda / Q,
        etapa: l.etapa,
      }));
      m.ficha = {
        ...ficha(s.itens, m.id, { linhas, teste: "Registrar inspeção de qualidade • " + m.nome }),
        autor: autor.nome,
        em,
      };
      if (k === 3) m.ficha.gas = modelo.gas;
    }
    await salvar(db, s, autor, {
      chave,
      acao: "Cadastro • * Evaporador completo",
      id: ids[1],
      ids,
    });
    const linhas = await db(
      "SELECT id,dados FROM ind_registro WHERE grupo='itens' AND id IN (" +
        Object.keys(ids)
          .map(() => "?")
          .join(",") +
        ")",
      Object.values(ids),
    );
    ok(linhas.length === 28);
    let fichas = 0;
    for (const row of linhas) {
      const item = JSON.parse(row.dados);
      const saldo = await saldoMaterial(db, row.id);
      ok(saldo.nome === "* " + modelo.itens[item.origemEvaporador].nome && saldo.saldo === 0);
      if (item.ficha) {
        fichas++;
        ok(item.ficha.linhas.every((l) => s.itens[l.item]));
      }
    }
    ok(fichas === 3);
    return true;
  });
  catalogoAplicado = true;
  return resultado;
}

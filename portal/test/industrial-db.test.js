import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { q, pool, transaction } from "../src/db.js";
import { baseLocal } from "../src/erp-local.js";
import { ensureHistory } from "../src/erp-historico-db.js";
import { sections } from "../src/erp-backup.js";
import { preparar, carregar } from "../src/industrial/base.js";
import { executar } from "../src/industrial/router.js";
import { vincularOS } from "../src/industrial/producao.js";
import { reservaMaterial } from "../src/oficina/materiais.js";
import { disponivel } from "../src/industrial/plano.js";
test(
  "Base isolada: OP, OS, cotação, recebimento, financeiro e séries",
  {
    skip:
      process.env.IND_TEST !== "sim" ||
      process.env.DB_NAME !== "industria" ||
      process.env.DB_HOST !== "127.0.0.1",
  },
  async (t) => {
    t.after(() => pool.end());
    await ensureHistory();
    const resumo = Object.fromEntries(
      Object.keys(sections).map((x) => [x, { quantidade: 0, colunas: [] }]),
    );
    resumo.produtos.colunas = ["ID", "Código", "Descrição", "Unidade", "Preço de custo"];
    resumo.saldos_estoque.colunas = [
      "ID Produto",
      "Código SKU*",
      "Nome do Produto",
      "Depósito*",
      "Movimentação de Estoque*",
      "Preço de Custo",
    ];
    for (const tipo of ["contas_pagar", "contas_receber"])
      resumo[tipo].colunas = [
        "Valor documento",
        "Valor pago",
        "Valor recebido",
        "Número documento",
        "Situação",
        "Data liquidação",
        "Conta financeira",
        "Cliente",
        "Fornecedor",
      ];
    resumo.caixa_bancos.colunas = ["Data", "Tipo", "Valor", "Histórico"];
    await q("INSERT INTO rp_hist_lote(hash,nome,resumo) VALUES(?,?,?)", [
      "a".repeat(64),
      "Teste",
      JSON.stringify(resumo),
    ]);
    await baseLocal();
    await preparar();
    const u = { nome: "Teste", id: 1 };
    const get = () => transaction((db) => carregar(db, false));
    const arquivo = {
      originalname: "teste.pdf",
      buffer: Buffer.from("%PDF-1.4\n" + "A".repeat(4200)),
    };
    const run = async (acao, x = {}, file = null) => {
      const b = { acao, chave: randomUUID(), versao: (await get()).versao, ...x };
      return transaction((db) =>
        executar(db, u, { [acao]: true, contas_pagar: true, contas_receber: true }, b, file),
      );
    };
    for (const [i, nome] of ["Máquina", "Cilindro", "Tubo", "Parafuso"].entries())
      await run("material", {
        nome,
        codigo: "M" + i,
        unidade: i === 2 ? "M" : "UN",
        deposito: "A",
        embalagem: "caixa",
        fator: [1, 1, 6, 100][i],
        custo: "0,35",
        barra: i === 2,
        fabricar: i < 2,
      });
    const [maquina, cilindro, tubo, parafuso] = Object.values((await get()).itens).map((m) => m.id);
    await run("entrada", { id: parafuso, caixas: 1, documento: "E1", valor: 35 });
    const line = (item, uso) => ({ item, uso, etapa: "Montagem" });
    await run("ficha", {
      id: maquina,
      criterios: ["Dimensões", "Acabamento"],
      linhas: [line(cilindro, 2), line(parafuso, 10)],
    });
    await run("ficha", { id: cilindro, teste: "Teste", linhas: [line(tubo, 1)] });
    const dados = { item: maquina, quantidade: 3, prazo: "2030-01-02", responsavel: "PCP" };
    const prev = await run("prever", dados);
    assert.equal(prev.compras.length, 1);
    await run("confirmar", { ...dados, assinatura: prev.assinatura });
    const [op, sub] = prev.ordens;
    await q("INSERT INTO of_maquina() VALUES()");
    await q(
      "INSERT INTO of_os(operacao,maquina,fase,dados,responsavel,autor) VALUES(UUID(),1,'Em execução','{}','Teste',1)",
    );
    await transaction((db) =>
      vincularOS(
        db,
        { id: 1 },
        { planejar: true, chave: randomUUID(), materiais: [{ estoque: parafuso, quantidade: 10 }] },
        u,
        { id: 1, situacao: "Aprovado" },
      ),
    );
    const os = Object.values((await get()).ordens).find((x) => x.os);
    assert.equal(await reservaMaterial(q, parafuso), 400000);
    const chave = randomUUID();
    const retirar = {
      id: os.id,
      retirada: "Operador",
      linhas: [{ linha: 1, quantidade: 10 }],
      chave,
    };
    await run("retirar", retirar);
    assert.equal((await run("retirar", retirar)).repetido, true);
    await run("devolver", { id: os.id, linha: 1, saida: 1, quantidade: 2, motivo: "Sobra" });
    const id = prev.compras[0].id;
    await assert.rejects(run("enviar", { id }));
    for (let i = 1; i <= 3; i++)
      await run(
        "proposta",
        {
          id,
          slot: i,
          fornecedor: "F" + i,
          cnpj: "1234567890123" + i,
          numero: "P1",
          caixas: 1,
          fator: 6,
          preco: 1290,
          forma: "Pix",
          validade: "2030-01-01",
          prevista: "2030-01-01",
        },
        arquivo,
      );
    await run("enviar", { id });
    await run("decidir", { id, rev: 4, decisao: "Aprovada", escolha: 1, motivo: "Prazo" });
    await run("pedido", { id, obs: "confirmado" });
    await run("receber", { id, caixas: 1, documento: "NF 1", conferencia: "C1" });
    await run(
      "pagar",
      { id, numero: "NF 1", forma: "Pix", data: "2026-12-01", vencimentos: "2026-12-28" },
      arquivo,
    );
    for (const ordem of [sub, op]) {
      const id = ordem.id;
      await run("retirar", {
        id,
        retirada: "Operador",
        linhas: ordem.linhas.map((l, i) => ({ linha: i + 1, quantidade: l.total / 10000 })),
      });
      for (const comando of ["Iniciar", "Concluir"]) await run("etapa", { id, etapa: 1, comando });
      const respostas = ordem.criterios.map((criterio) => ({ criterio, conforme: true }));
      if (id === op.id) {
        assert.equal(respostas.length, 2);
        const dados = { id, serie: id + "-0", aprovado: true, local: "PA", horas: 0 };
        await assert.rejects(run("qualidade", dados), /critérios/);
        await assert.rejects(
          run("qualidade", { ...dados, respostas: respostas.slice(1) }),
          /critérios/,
        );
        const falha = [
          respostas[0],
          { ...respostas[1], conforme: false, obs: "Revisar", anexo: true },
        ];
        await assert.rejects(
          run("qualidade", { ...dados, respostas: falha }, arquivo),
          /resultado/,
        );
        await run("qualidade", { ...dados, respostas: falha, aprovado: false, laudo: true }, [
          arquivo,
          arquivo,
        ]);
        const estado = await get(),
          t = estado.ordens[id].testes[0];
        assert.equal(estado.ordens[id].status, "Retrabalho");
        assert.equal(estado.itens[maquina].fisico, 0);
        assert.equal(t.usuario, u.id);
        assert.equal(t.autor, u.nome);
        assert.ok(t.foto && t.resultados[1].arquivo && t.foto !== t.resultados[1].arquivo);
        for (const comando of ["Iniciar", "Concluir"])
          await run("etapa", { id, etapa: 1, comando });
      }
      for (let i = 0; i < ordem.quantidade; i++)
        await run("qualidade", {
          id,
          serie: id + "-" + i,
          local: "PA",
          obs: "Ok",
          aprovado: true,
          respostas,
          horas: 0,
        });
    }
    const s = await get();
    assert.equal(disponivel(s)[parafuso].livre, 620000);
    assert.equal(s.itens[cilindro].fisico, 0);
    assert.equal(s.itens[maquina].fisico, 30000);
    await run(
      "faturar",
      {
        id: op.id,
        cliente: "Exemplo",
        numero: "NF 2",
        valor: 9000,
        forma: "Pix",
        data: "2026-12-01",
        vencimentos: "2026-12-28;2027-01-28;2027-02-28",
      },
      arquivo,
    );
    const fim = await get();
    assert.match(fim.ordens[sub.id].linhas[0].saidas[0].origens[0].origem, /SC-.*PC-.*NF 1/);
    assert.equal(
      fim.itens[parafuso].fontes.reduce((s, x) => s + x.n, 0),
      620000,
    );
    assert.equal(fim.ordens[op.id].linhas[0].saidas[0].origens.length, 6);
    const ts = Object.values(fim.titulos);
    assert.equal(ts.length, 4);
    for (const t of [ts[0], ts[1]])
      await run("baixa", { id: t.id, valor: 500, rev: 1, data: "2026-12-20", conta: "Banco" });
    assert.equal(
      (await q("SELECT COUNT(*) n FROM rp_erp_registro WHERE modulo='caixa_bancos'"))[0].n,
      2,
    );

    const { instalarCatalogo } = await import("../src/industrial/catalogo-evaporador.js");
    const antes = await get();
    const resultados = await Promise.all([instalarCatalogo(), instalarCatalogo()]);
    assert.deepEqual(resultados.sort(), [false, true]);
    const apos = await get();
    for (const k of ["ordens", "compras", "titulos", "series"]) assert.deepEqual(apos[k], antes[k]);
    for (const m of Object.values(antes.itens)) assert.deepEqual(apos.itens[m.id], m);
    const novos = Object.values(apos.itens).filter((m) => m.origemEvaporador);
    assert.equal(novos.length, 28);
    assert.ok(novos.every((m) => m.nome.startsWith("* ") && m.fisico === 0));
    assert.equal(novos.filter((m) => m.ficha).length, 3);
    const produto = novos.find((m) => m.origemEvaporador === 1);
    assert.equal(produto.nome, "* Evaporador completo");
    const resultado = await run("prever", { ...dados, item: produto.id });
    assert.equal(resultado.ordens.length, 3);
    assert.equal(resultado.compras.length, 25);
    assert.equal(resultado.ordens[0].previsto, 189540);
    assert.ok(resultado.compras.every((c) => apos.itens[c.item].nome.startsWith("* ")));

    const cilindroCatalogo = novos.find((m) => m.origemEvaporador === 3);
    const sim = { ...dados, item: cilindroCatalogo.id, quantidade: 1 };
    await run("previsao", sim);
    const salva = Object.values((await get()).previsoes).at(-1);
    const converter = async () => {
      const r = await run("prever", sim);
      return run("confirmar", { ...sim, previsao: salva.id, assinatura: r.assinatura });
    };
    const gerada = await converter();
    const atual = await get();
    assert.equal(atual.previsoes[salva.id].op, gerada.op);
    assert.equal(atual.ordens[gerada.op].previsao, salva.id);
    assert.equal(atual.ordens[gerada.op].produto, cilindroCatalogo.id);
    await assert.rejects(converter(), /já gerou/);
    await assert.rejects(
      run("excluirProduto", { id: cilindroCatalogo.id, motivo: "Teste" }),
      /vinculada/,
    );
    await run("produto", {
      codigo: "Teste-1",
      nome: "Novo produto",
      deposito: "A",
      classe: "Produto acabado",
    });
    const cadastro = Object.values((await get()).itens).find((m) => m.codigo === "Teste-1");
    assert.ok(cadastro.fabricar && cadastro.fisico === 0);
    await run("produto", { id: cadastro.id, nome: "Renomeado", classe: "Componente" });
    assert.equal((await get()).itens[cadastro.id].nome, "Renomeado");
    await run("excluirProduto", { id: cadastro.id, motivo: "Teste" });
    assert.equal((await get()).itens[cadastro.id].fabricar, false);
  },
);

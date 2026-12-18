import { ETR, ETPM } from "../public/oficina/evidencias.js";
import express from "express";
import { rotasPublicas } from "../src/oficina/rotas.js";
import sharp from "sharp";
import { rotasEntrega } from "../src/oficina/entregas.js";
import {
  anexarFaturamento,
  conferirServico,
  importarRemessa,
  lerNfeProtocolada,
} from "../src/oficina/notas-anexadas.js";
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { pool, q, transaction } from "../src/db.js";
import { sections } from "../src/erp-backup.js";
import { ensureHistory, saveBackup } from "../src/erp-historico-db.js";
import { baseLocal } from "../src/erp-local.js";
import { workbook } from "../src/planilha.js";
import { lerClientesXlsx } from "../src/oficina/planilha-clientes.js";
import { lerPlanilha, mapear, importar } from "../src/oficina/unidades.js";
import { alterar, obter, prepararOficina, decimal } from "../src/oficina/base.js";
import {
  abrir,
  ficha,
  transicao,
  reabrirEtapa,
  foto,
  excluirEvidenciaFoto,
  excluirEvidenciaVideo,
  item,
  listarOrdens,
  moverLixeira,
  excluirEmLote,
} from "../src/oficina/ordens.js";
import { movimentar, ferramenta, orcar } from "../src/oficina/materiais.js";
import {
  parcelar,
  documento,
  baixar,
  titulos,
  conciliar,
  revisarDocumento,
  prepararNfeDaOficina,
  enviarContasReceber,
  saldoRemessas,
} from "../src/oficina/financeiro.js";
import {
  publicar,
  publicado,
  consultarLaudo,
  relatorioParaImpressao,
  pdfOS,
  fotoPublica,
} from "../src/oficina/relatorio.js";
import {
  produtosEquipamento,
  tiposEquipamento,
  produtoEquipamento,
} from "../src/oficina/catalogo.js";
import {
  acessoExterno,
  novoAcesso,
  painelRecebimentos,
  listarAcessos,
  ordemDoAcesso,
  caminhoDocumento,
} from "../src/oficina/rede.js";
import {
  listarClientes,
  obterCliente,
  gravarCliente,
  arquivoCliente,
  importarClientes,
} from "../src/oficina/clientes.js";
import {
  confirmarDestino,
  consultarPedidoDestino,
  retirarPedidoDestino,
} from "../src/oficina/destino.js";
import { clienteArcos } from "../src/central-pedidos-config.js";
import { PDFDocument } from "pdf-lib";

import { diaDaChegada, somarDiasCorridos } from "../public/oficina/calendario-coleta.js";

test("a previsão de coleta soma dias no calendário da chegada em São Paulo", () => {
  const chegada = diaDaChegada("2026-12-11T02:59:59Z");
  assert.equal(chegada, "2026-12-10");
  assert.equal(somarDiasCorridos(chegada, 40), "2027-01-19");
  assert.equal(somarDiasCorridos(chegada, 0), chegada);
  assert.equal(somarDiasCorridos(chegada, -1), "");
  assert.equal(somarDiasCorridos(chegada, 1.5), "");
});

test("prévia XLSX respeita zeros, conflitos, repetições e unidades ambíguas", () => {
  const dados = lerPlanilha(
    workbook([
      ["SIGLA", "NOME DO RESTAURANTE", "CNPJ"],
      ["01", "Unidade Um", "00000000000191"],
      ["01", "Unidade Um", "00000000000191"],
      ["01", "Outra unidade", "12345678000195"],
      ["02", "", "12345678000195"],
    ]),
  );
  const a = mapear(dados);
  assert.equal(a.registros.length, 2);
  assert.deepEqual(a.ambiguas, ["01"]);
  assert.equal(a.pendencias.length, 2);
  assert.equal(a.registros[0].cnpj, "00000000000191");
});
test("planilha de clientes preserva campos dos restaurantes e identifica CNPJs divergentes", () => {
  const planilha = lerClientesXlsx(workbook([
    ["CNPJ", "SIGLA", "NOME DO RESTAURANTE", "ENDEREÇO", "CEP", "DT ABERTURA CIA OP", "CNPJ", "INSCRIÇÃO ESTADUAL", "TIPO RESTAURANTE", "AREA DE VENDA"],
    ["191", "r01", "Restaurante 1", "AVENIDA, 12", "4074031", "43831", "00000000000191", "001-23", "Drive-Thru", "Área 1"],
    ["191", "r02", "Restaurante 2", "", "", "", "12345678000195", "", "", ""],
  ]));
  assert.equal(planilha.registros.length, 1);
  const { dados } = planilha.registros[0];
  assert.equal(dados.siglaRestaurante, "R01");
  assert.equal(dados.documento, "00000000000191");
  assert.equal(dados.cep, "04074031");
  assert.equal(dados.aberturaCia, "01/01/2020");
  assert.equal(dados.endereco, "AVENIDA");
  assert.equal(dados.numero, "12");
  assert.equal(dados.ie, "001-23");
  assert.equal(dados.tipoRestaurante, "Drive-Thru");
  assert.equal(dados.areaVenda, "Área 1");
  assert.equal(planilha.pendencias[0].linha, 3);
});
test("parcelas preservam os centavos", () => {
  assert.deepEqual(
    parcelar(10000, Array(3).fill({ data: "2026-12-10" })).map((p) => p.valor),
    [3333, 3333, 3334],
  );
});
test("laudo da OS usa a matriz A4 em HTML e PDF com todas as fotos selecionadas e os textos longos", async () => {
  const dir = new URL("../public/", import.meta.url).pathname;
  const arquivo = await readFile(dir + "assistencia/previa/exemplo-1.png");
  const fotos = Array.from({ length: 6 }, (_, i) => ({
    id: i + 1,
    categoria: i < 4 ? ETR : ETPM,
    legenda: "Inspeção " + (i + 1),
  }));
  const p = {
    os: 73,
    etapa: "Em teste",
    atualizado: "2026-12-09T12:00:00Z",
    cliente: "Empresa & Filhos",
    proximos: "Conferir o equipamento. ".repeat(100) + "ÚLTIMA ETAPA",
    conclusao: "Aguardando retorno.",
    fotos,
  };
  const lidas = [];
  const db = async (_, [id, os]) => {
    assert.equal(os, p.os);
    lidas.push(id);
    return [{ arquivo, mime: "image/png" }];
  };
  const html = (await pdfOS(db, p, dir, true)).toString();
  assert.deepEqual(
    lidas,
    fotos.map((f) => f.id),
  );
  assert.match(html, /1\. ORIGEM DO EQUIPAMENTO/);
  assert.doesNotMatch(html, /1\. DADOS DO CLIENTE/);
  assert.match(html, /Empresa &amp; Filhos/);
  assert.match(html, /5\. REGISTRO FOTOGRÁFICO – EVIDÊNCIA TÉCNICA PÓS-MANUTENÇÃO/);
  assert.match(html, /CONCLUSÃO DA ORDEM DE SERVIÇO/);
  assert.match(html, /ÚLTIMA ETAPA/);
  assert.match(html, /Baixar PDF completo/);
  assert.equal((html.match(/class="foto"/g) || []).length, 6);
  assert.doesNotMatch(html, /STATUS DO CHAMADO|EM ANÁLISE/);
  const doc = await PDFDocument.load(await pdfOS(db, p, dir));
  assert.equal(doc.getPageCount(), (html.match(/<svg id="pagina-/g) || []).length);
  assert.ok(doc.getPageCount() >= 2);
  for (const quantidade of [4,6]) {
    const ordem = {...p, proximos:"A definir.", fotos:fotos.slice(0,quantidade)};
    const visual = (await pdfOS(db,ordem,dir,true)).toString();
    assert.equal((visual.match(/<svg id="pagina-/g)||[]).length,1);
    assert.equal((visual.match(/class="foto"/g)||[]).length,quantidade);
    assert.match(visual,quantidade===6 ? /7\. PRÓXIMOS PASSOS/ : /6\. PRÓXIMOS PASSOS/);
    assert.equal((await PDFDocument.load(await pdfOS(db,ordem,dir))).getPageCount(),1);
  }
  const { width, height } = doc.getPages()[0].getSize();
  assert.deepEqual([width, height], [595.28, 841.89]);
});
test("ETR no laudo mantém quatro legendas e posições fixas no HTML e PDF", async () => {
  const dir = new URL("../public/", import.meta.url).pathname;
  const arquivo = await readFile(dir+"assistencia/previa/exemplo-1.png");
  const p = {os:94,etapa:"Recebida",atualizado:"2026-12-09T12:00:00Z",fotos:[
    {id:2,categoria:ETR,legenda:"Cilindro externo",origem:"Recebimento"},
    {id:1,categoria:ETR,legenda:"Cilindro interno",origem:"Recebimento"},
    {id:3,categoria:ETR,legenda:"Desmontagem",origem:"Desmontagem"},
  ]};
  const lidas=[];
  const db=async (_, [id])=>{lidas.push(id);return [{arquivo,mime:"image/png"}];};
  const html=(await pdfOS(db,p,dir,true)).toString();
  for(const [i,nome] of ["Capa","Cilindro interno","Cuba","Cilindro externo"].entries())
    assert.match(html,new RegExp("Foto 0"+(i+1)+" — "+nome));
  assert.equal((html.match(/Aguardando foto/g)||[]).length,2);
  assert.match(html,/aria-label="Foto 02 — Cilindro interno"/);
  assert.match(html,/aria-label="Foto 04 — Cilindro externo"/);
  assert.deepEqual(lidas,[1,2,3]);
  assert.equal((await PDFDocument.load(await pdfOS(db,p,dir))).getPageCount(),2);
  const vazio=(await pdfOS(db,{...p,fotos:[]},dir,true)).toString();
  assert.equal((vazio.match(/Aguardando foto/g)||[]).length,4);
  assert.match(vazio,/Foto 04 — Cilindro externo/);
  const legado=(await pdfOS(db,{...p,fotos:[{id:7,categoria:ETR,legenda:"Inspeção"}]},dir,true)).toString();
  assert.match(legado,/vista não verificada/i);
});
test(
  "oficina e financeiro integrados no MySQL descartável",
  { skip: process.env.DB_NAME !== "rodrinox_oficina_test" || process.env.OFICINA_TESTE !== "1" },
  async (t) => {
    t.after(() => pool.end());
    await ensureHistory();
    await prepararOficina();
    await q("CREATE TABLE usuarios(id BIGINT PRIMARY KEY)");
    await q("INSERT INTO usuarios VALUES(1),(2)");
    await q(
      "CREATE TABLE auditoria(usuario_id BIGINT,acao VARCHAR(80),detalhe TEXT,ip VARCHAR(80))",
    );
    const colunas = {
      contatos: [
        "Nome",
        "CNPJ / CPF",
        "Tipo pessoa",
        "Fantasia",
        "Tipo contato",
        "Situação",
        "Código",
        "Coluna preservada",
        "ID",
        "IE / RG",
        "IE isento",
        "Observações",
        "Regime tributário",
      ],
      produtos: ["ID", "Código", "Descrição", "Unidade", "Preço de custo"],
      saldos_estoque: [
        "ID Produto",
        "Código SKU*",
        "Nome do Produto",
        "Depósito*",
        "Movimentação de Estoque*",
        "Preço de Custo",
      ],
      contas_receber: [
        "Cliente",
        "Situação",
        "Valor documento",
        "Valor recebido",
        "Data liquidação",
        "Conta financeira",
        "Número documento",
        "Data vencimento",
        "Forma pagamento",
      ],
      contas_pagar: [
        "Fornecedor",
        "Situação",
        "Valor documento",
        "Valor pago",
        "Data liquidação",
        "Conta financeira",
        "Número documento",
        "Data vencimento",
      ],
      caixa_bancos: ["Data", "Tipo", "Valor", "Histórico"],
    };
    const amostras = {
      contatos: [
        [
          "Oficina Exemplo",
          "12.345.678/0001-95",
          "Pessoa Jurídica",
          "Referência Exemplo",
          "Cliente",
          "Ativo",
          "L001",
          "original",
          "700001",
          "00001234",
          "N",
          "Observação do backup",
          "SN",
        ],
        ["Fornecedor reservado", "", "Pessoa Jurídica", "", "Fornecedor", "Ativo", "", ""],
        ["Novo contato", "", "Pessoa Física", "", "", "Ativo", "", ""],
        ["Exemplo excluído", "", "Pessoa Física", "", "Cliente", "Excluído", "", ""],
      ],
      produtos: [
        ["1", "AN", "Anel", "UN", "10,00"],
        ["2", "ES", "Estanho", "KG", "20,00"],
      ],
      saldos_estoque: [
        ["1", "AN", "Anel", "Oficina", "4", "10,00"],
        ["2", "ES", "Estanho", "Oficina", "2", "20,00"],
      ],
    };
    const tables = Object.keys(sections)
      .filter((k) => !["nfe", "guiasPagamento"].includes(k))
      .map((module) => ({
        module,
        columns: colunas[module] || ["Código"],
        rows: amostras[module] || [],
      }));
    await saveBackup(
      { tables, documents: [], digest: "b".repeat(64) },
      "teste.zip",
      1,
      "127.0.0.1",
    );
    await baseLocal();
    const u = { id: 1, nome: "Técnico de teste" },
      v = { id: 2, nome: "Outra pessoa" },
      create = (b = {}, who = u) =>
        transaction((db) => abrir(db, { chave: randomUUID(), ...b }, who));
    const [os, os2] = await Promise.all([create(), create({}, v)]);
    await q(
      "CREATE TABLE cp_pedidos(id BIGINT PRIMARY KEY,numero VARCHAR(15),cliente VARCHAR(80),versao_id BIGINT,status VARCHAR(40),arquivado INT)",
    );
    await q(
      "CREATE TABLE cp_versoes(id BIGINT PRIMARY KEY,restaurante VARCHAR(80),cnpj_formatado VARCHAR(25))",
    );
    await q(
      "CREATE TABLE cp_itens(versao_id BIGINT,ordem INT,codigo VARCHAR(20),descricao VARCHAR(80),quantidade INT)",
    );
    await q("CREATE TABLE cp_ordens_servico(pedido_id BIGINT,bling_id VARCHAR(30))");
    await q("CREATE TABLE cp_vinculos(pedido_id BIGINT)");
    await q(
      "CREATE TABLE cp_eventos(id BIGINT AUTO_INCREMENT PRIMARY KEY,pedido_id BIGINT,usuario_id BIGINT,acao VARCHAR(40),detalhe TEXT,criado_em DATETIME)",
    );
    await q("INSERT INTO cp_pedidos VALUES(1,'50','Teste',1,'recebido',0)");
    await q("INSERT INTO cp_versoes VALUES(1,'Unidade de teste','00000000000191')");
    await q("INSERT INTO cp_itens VALUES(1,1,'EQ','Equipamento',1)");
    const vinculo = await create({ pedido: 1 });
    assert.equal((await create({ pedido: 1 })).id, vinculo.id);
    assert.equal((await obter(q, vinculo.id)).dados.itensPedido.length, 1);
    assert.equal((await q("SELECT status FROM cp_pedidos WHERE id=1"))[0].status, "enviado_os");
    assert.equal((await q("SELECT * FROM cp_eventos")).length, 1);
    assert.ok((await listarOrdens(q, {})).some((o) => o.id === vinculo.id));
    assert.ok(
      (
        await listarOrdens(q, { busca: "Equipamento", fase: "Rascunho", responsavel: "Técnico" })
      ).some((o) => o.id === vinculo.id),
    );
    assert.deepEqual(await listarOrdens(q, { pagina: "200" }), []);
    let original = await obter(q, os.id);
    assert.notEqual(original.maquina, (await obter(q, os2.id)).maquina);
    const dadosPainel = await listarOrdens(q, { grupo: "abertas", prioridade: "Normal" }, true);
    assert.equal(dadosPainel.total, 3);
    assert.equal(Number(dadosPainel.indicadores.abertas), 3);
    assert.equal(dadosPainel.ordens.length, 3);
    const copia = await create({ duplicar: vinculo.id });
    const duplicada = await obter(q, copia.id);
    assert.equal(duplicada.pedido, null);
    assert.equal(duplicada.maquina, (await obter(q, vinculo.id)).maquina);
    assert.equal(duplicada.dados.cliente, "Teste");
    const v2 = await create({ plaqueta: original.plaqueta });
    assert.equal((await obter(q, v2.id)).maquina, original.maquina);
    const unidade = {
      sigla: "EX",
      unidade: "Unidade de teste",
      cnpj: "12345678000195",
      cliente: "Cliente sintético",
    };
    assert.equal((await transaction((db) => importar(db, [unidade]))).inseridos, 1);
    assert.equal((await transaction((db) => importar(db, [unidade]))).iguais, 1);
    const [cad] = await q("SELECT id FROM of_unidade WHERE sigla='EX'");
    const mut = (o, k, fn, b = {}, who = u) =>
      transaction((db) =>
        alterar(db, o.id, { chave: b.chave || randomUUID() }, who, k, (row) => fn(db, row, b, who)),
      );
    await mut(os, "ficha", ficha, {
      cliente: unidade.cliente,
      cnpj: unidade.cnpj,
      canal: "direto",
      conferido: true,
      versao: 1,
    });
    const png = await readFile(new URL("../public/assistencia/previa/logo.png", import.meta.url));
    async function evidencias(o, categoria, quantidade, item) {
      for (let i=0;i<quantidade;i++) await transaction(async db =>
        foto(db, await obter(db,o.id,true),{chave:randomUUID(),categoria,item},u,{buffer:png}));
    }
    assert.equal((await obter(q,os.id)).fase,"Rascunho");
    const ph = await Promise.all(
      Array.from({ length: 2 }, () =>
        transaction(async (db) =>
          foto(db, await obter(db, os.id, true), { chave: randomUUID() }, u, { buffer: png }),
        ),
      ),
    );
    await mut(os,"receber",transicao,{fase:"Recebida"});
    assert.equal((await obter(q,os.id)).entrada.fotos.length,2);
    const key = randomUUID();
    const repet = () =>
      transaction(async (db) =>
        foto(db, await obter(db, os.id, true), { chave: key, categoria:ETR,vistaETR:2 }, u, { buffer: png }),
      );
    assert.equal((await repet()).id, (await repet()).id);
    const atual = await obter(q, os.id);
    assert.equal(atual.entrada.fotos.length, 3);
    const [anel, estanho] = await q(
      "SELECT id FROM rp_erp_registro WHERE modulo='saldos_estoque' ORDER BY id",
    );
    const or = await mut(os, "orcar", orcar, {
      nome: "Reparo",
      preco: "3000",
      materiais: [{ estoque: anel.id, quantidade: "2" }],
    });
    assert.equal(or.previsto, 2000);
    const desmontagem = await mut(os, "item", item, {
      id: atual.entrada.desmontagemId,
      etapa: "Desmontagem",
      descricao: "",
      executor: "Instalador",
    });
    assert.equal(desmontagem.descricao, "Desmontagem");
    assert.equal(desmontagem.situacao, "Pendente");
    const [novaEtapa] = await q("SELECT inicio,fim FROM of_item WHERE id=?", [desmontagem.id]);
    assert.deepEqual(novaEtapa, { inicio: null, fim: null });
    const inicial = await transaction(db => publicar(db, atual, {etapa:"Recebida"}));
    assert.equal((await publicado(q,inicial.token)).fotos.length,3);
    await evidencias(os,"Execução",1,desmontagem.id);
    assert.equal((await publicado(q,inicial.token)).fotos.length,4);
    await assert.rejects(mut(os,"item",item,{...desmontagem,situacao:"Concluído"}),/duas fotos da desmontagem/);
    await evidencias(os,"Execução",1,desmontagem.id);
    assert.deepEqual((await publicado(q,inicial.token)).fotos.map(f=>f.origem),["Recebimento","Recebimento","Recebimento","Desmontagem","Desmontagem"]);
    await mut(os, "item", item, { ...desmontagem, situacao: "Concluído" });
    const i = await mut(os, "item", item, {
      etapa: "Montagem",
      descricao: "Instalar",
      executor: "Instalador",
      situacao: "Concluído",
    });
    const tarefa = { id: i.id, etapa: "Montagem", descricao: "Instalar", executor: "Instalador" };
    await mut(os, "item", item, { ...tarefa, situacao: "Em execução" });
    await q("UPDATE of_tempo_item SET retomado=NOW()-INTERVAL 34 SECOND WHERE item=?", [i.id]);
    await mut(os, "item", item, { ...tarefa, situacao: "Pausada" });
    const [pausa] = await q("SELECT segundos,retomado FROM of_tempo_item WHERE item=?", [i.id]);
    assert.ok(pausa.segundos >= 34);
    assert.equal(pausa.retomado, null);
    await mut(os, "item", item, { ...tarefa, situacao: "Concluído" });
    const consumo = {
      estoque: anel.id,
      tipo: "Entrega",
      quantidade: "3",
      retirada: "Oficina",
      finalidade: "Peça",
      chave: randomUUID(),
    };
    const saida = await mut(os, "mov", movimentar, consumo);
    assert.equal((await mut(os, "mov", movimentar, consumo)).id, saida.id);
    await mut(os, "mov", movimentar, {
      origem: saida.id,
      tipo: "Instalação",
      quantidade: "2",
      executor: "Instalador",
      item: i.id,
    });
    await mut(os, "mov", movimentar, {
      origem: saida.id,
      tipo: "Devolução",
      quantidade: "1",
      finalidade: "Sobra",
    });
    await mut(os, "mov", movimentar, {
      estoque: estanho.id,
      tipo: "Consumo",
      quantidade: "0,25",
      retirada: "Oficina",
      finalidade: "Solda",
    });
    const ultima = await Promise.allSettled(
      [os, os2].map((o) =>
        mut(o, "mov", movimentar, { ...consumo, quantidade: "2", chave: randomUUID() }),
      ),
    );
    assert.equal(ultima.filter((p) => p.status === "fulfilled").length, 1);
    await q(
      "INSERT INTO of_ferramenta(codigo,nome,situacao) VALUES('F-03','Furadeira','Disponível')",
    );
    await mut(os, "ferramenta", ferramenta, {
      tipo: "Emprestar",
      codigo: "F-03",
      pessoa: "Exemplo",
    });
    await assert.rejects(
      mut(os2, "ferramenta", ferramenta, { tipo: "Emprestar", codigo: "F-03", pessoa: "Teste" }),
    );
    await mut(os, "ferramenta", ferramenta, {
      tipo: "Devolver",
      codigo: "F-03",
      pessoa: "Exemplo",
      condicao: "Disponível",
    });
    const pub = await transaction((db) =>
      publicar(db, atual, { fotos: ph.map((p) => p.id), etapa: "Diagnóstico" }),
    );
    const complementar = await transaction(async db => foto(db, await obter(db, os.id, true), { chave: randomUUID() }, u, { buffer: png }));
    // Uma publicação anterior pode conter fotos complementares no JSON salvo.
    const legado = {...pub.dados, fotos: [...pub.dados.fotos, complementar]};
    await q("UPDATE of_publicacao SET dados=? WHERE os=?", [JSON.stringify(legado), os.id]);
    const snapshot = await publicado(q, inicial.token);
    assert.deepEqual(snapshot.fotos.map(f => f.id), pub.dados.fotos.map(f => f.id));
    await assert.rejects(fotoPublica(q, snapshot, complementar.id), /indisponível/);
    assert.equal(snapshot.cliente, unidade.cliente);
    const assinatura = pub.url.split("/").at(-1);
    assert.deepEqual(await consultarLaudo(q, os.id, assinatura), snapshot);
    assert.deepEqual(await relatorioParaImpressao(q, atual, true), snapshot);
    assert.equal((await relatorioParaImpressao(q, atual)).fotos.length, 6);
    const pdf = await pdfOS(q, snapshot, new URL("../public/", import.meta.url).pathname);
    assert.equal((await PDFDocument.load(pdf)).getPageCount(), 2); // Desmontagem em página complementar.
    await assert.rejects(fotoPublica(q, snapshot, 99999));
    await transaction((db) => publicar(db, atual, { revogar: true }));
    await assert.rejects(publicado(q, inicial.token));
    await assert.rejects(consultarLaudo(q, os.id, assinatura));
    const info = {
      numero: "TESTE",
      data: "2026-12-10",
      valor: "3000",
      forma: "Boleto",
      parcelas: [{ data: "2027-01-10" }, { data: "2027-02-10" }],
    };
    await assert.rejects(mut(os, "doc", documento, { ...info, tipo: "NF-e" }), /Aguardando coleta/);
    async function concluirDesmontagem(ordem) {
      const {entrada} = await obter(q, ordem.id);
      const [etapa] = await q("SELECT * FROM of_item WHERE os=? AND id=?", [ordem.id,entrada.desmontagemId]);
      if (etapa.situacao === "Concluído") return;
      await evidencias(ordem,"Execução",2,etapa.id);
      await mut(ordem,"item",item,{...etapa,executor:"Instalador",situacao:"Concluído"});
    }
    const concluirOficina = async (ordem) => {
      for (const fase of ["Em diagnóstico","Em orçamento","Em execução","Em teste",ETPM,"Concluída"]) {
        await mut(ordem, "etapa", transicao, { fase, resultado:"Testada",condicao:"Pronta" });
        if (fase==="Em execução") await concluirDesmontagem(ordem);
        if (fase===ETPM) {
          await assert.rejects(mut(ordem,"etapa",transicao,{fase:"Concluída"}),/duas fotos/);
          await evidencias(ordem,ETPM,2);
          await assert.rejects(evidencias(ordem,ETPM,1),/já foram/);
        }
      }
    };
    await concluirOficina(os);
    const nf = await mut(os, "doc", documento, { ...info, tipo: "NF-e" });
    const fiscal = "3".repeat(44);
    await q(
      "CREATE TABLE rp_nfe_producao(chave VARCHAR(44),estado VARCHAR(45),valor DECIMAL(12,2),autorizada TEXT,protocolo VARCHAR(30),codigo VARCHAR(3))",
    );
    const xml =
      '<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe"><NFe><infNFe><ide><tpNF>1</tpNF><tpAmb>1</tpAmb></ide><dest><CNPJ>' +
      unidade.cnpj +
      "</CNPJ></dest><total><ICMSTot><vNF>3000.00</vNF></ICMSTot></total></infNFe></NFe><protNFe><infProt><chNFe>" +
      fiscal +
      "</chNFe></infProt></protNFe></nfeProc>";
    await q("INSERT INTO rp_nfe_producao VALUES(?,'pendente',3000,NULL,NULL,NULL)", [fiscal]);
    assert.equal(
      (await mut(os, "conciliar", conciliar, { doc: nf.id, chaveFiscal: fiscal })).estado,
      "Aguardando autorização",
    );
    await q(
      "UPDATE rp_nfe_producao SET estado='autorizada',autorizada=?,protocolo='TESTE',codigo='100'",
      [xml],
    );
    for (let j = 0; j < 2; j++)
      await mut(os, "conciliar", conciliar, { doc: nf.id, chaveFiscal: fiscal });
    // A autorização fiscal não cria títulos automaticamente.
    assert.deepEqual(await titulos(q, os.id, "contas_receber"), []);
    const enviar = () => mut(os, "enviar-contas-receber", enviarContasReceber, {
      forma: info.forma, vencimento: "2027-01-10",
    });
    assert.equal((await enviar()).registrado, 300000);
    assert.equal((await enviar()).registrado, 300000);
    const rec = await titulos(q, os.id, "contas_receber");
    assert.deepEqual(rec.map((i) => i.total), [300000]);
    // Simula vínculo fiscal legado para verificar o tratamento do cancelamento.
    await q("UPDATE of_titulo SET doc=? WHERE id=?", [nf.id, rec[0].id]);
    await mut(os, "baixa", (db, o, b, who) => baixar(db, o, b, who, "contas_receber"), {
      ...rec[0],
      chave: randomUUID(),
      valor: "500",
      data: "2026-12-10",
      conta: "Conta de teste",
    });
    assert.equal(
      (await titulos(q, os.id, "contas_receber")).reduce((a, t) => a + t.saldo, 0),
      250000,
    );
    await q("ALTER TABLE rp_nfe_producao ADD COLUMN xml TEXT");
    const rascunho = xml.replace("<infNFe>", '<infNFe Id="NFe' + fiscal + '">');
    await q("UPDATE rp_nfe_producao SET xml=?", [rascunho]);
    assert.equal(
      (await revisarDocumento(q, await obter(q, os.id), { doc: nf.id, chaveFiscal: fiscal })).id,
      nf.id,
    );
    await q("UPDATE rp_nfe_producao SET xml=?", [rascunho.replace("3000.00", "2000.00")]);
    await assert.rejects(
      revisarDocumento(q, await obter(q, os.id), { doc: nf.id, chaveFiscal: fiscal }),
    );
    await t.test(
      "NF-e preparada na coleta vincula chave e cadastro com conferência do XML",
      async () => {
        const nova = await create();
        await mut(nova, "ficha", ficha, {
          cliente: unidade.cliente,
          cnpj: unidade.cnpj,
          canal: "direto",
          conferido: true,
          versao: 1,
        });
        await evidencias(nova, ETR, 3);
        await mut(nova, "receber", transicao, { fase: "Recebida" });
        await concluirOficina(nova);
        const [produto] = await produtosEquipamento(q, "", "Anel");
        const chave = "8".repeat(44);
        const nota = {
          chave,
          numero: 21,
          destinatario: unidade.cliente,
          data: info.data,
          valor: "3000.00",
          xml: rascunho
            .replaceAll(fiscal, chave)
            .replace("<dest>", "<det><prod><cProd>AN</cProd></prod></det><dest>"),
        };
        const vincular = (notaXml) =>
          transaction(async (db) =>
            prepararNfeDaOficina(
              db,
              await obter(db, nova.id, true),
              { ...nota, xml: notaXml },
              { forma: info.forma, parcelas: info.parcelas, produtos: [produto.id] },
            ),
          );
        await assert.rejects(vincular(nota.xml.replace("<cProd>AN", "<cProd>ES")), /códigos/);
        const doc = await vincular(nota.xml);
        assert.equal(await vincular(nota.xml), doc);
        await mut(nova, "etapa", transicao, { fase: "Entregue" });
        assert.equal((await obter(q, nova.id)).fase, "Entregue");
        await q(
          "INSERT INTO rp_nfe_producao(chave,estado,valor,xml,autorizada,protocolo,codigo) VALUES(?,'autorizada',3000,?,?,'TESTE','100')",
          [chave, nota.xml, nota.xml],
        );
        await mut(nova, "conciliar", conciliar, { doc });
        assert.equal((await obter(q, nova.id)).dados.finalizacao, "com-nota");
      },
    );
    await t.test(
      "remessa importada, retorno autorizado e NFS-e conferida permanecem distintos",
      async (sub) => {
        const cnpjAnterior = process.env.SEFAZ_CNPJ;
        process.env.SEFAZ_CNPJ = "00000000000191";
        sub.after(() => {
          if (cnpjAnterior === undefined) delete process.env.SEFAZ_CNPJ;
          else process.env.SEFAZ_CNPJ = cnpjAnterior;
        });
        const ordem = await create();
        await mut(ordem, "ficha", ficha, {
          cliente: unidade.cliente,
          cnpj: unidade.cnpj,
          canal: "direto",
          conferido: true,
          versao: 1,
        });
        const cnpjRodrinox = "00000000000191",
          chaveEntrada = "6".repeat(44);
        const bytes = Buffer.from("<xml-teste/>");
        assert.throws(() => lerNfeProtocolada(bytes), /produção com assinatura/);
        const entrada = {
          emitente: unidade.cnpj,
          destinatario: cnpjRodrinox,
          chave: chaveEntrada,
          protocolo: "123456789012345",
          pessoa: unidade.cliente,
          numero: "70",
          data: info.data,
          itens: [{ codigo: "AN", qtd: 20000 }],
        };
        const importar = () =>
          transaction(async (db) =>
            importarRemessa(db, await obter(db, ordem.id, true), entrada, bytes, cnpjRodrinox),
          );
        const remessa = await importar();
        assert.equal((await importar()).id, remessa.id);
        await evidencias(ordem, ETR, 3);
        await mut(ordem, "receber", transicao, { fase: "Recebida" });
        await concluirOficina(ordem);
        await assert.rejects(saldoRemessas(q, ordem.id), /Autorize o retorno/);
        const retorno = await mut(ordem, "doc", documento, {
          tipo: "Retorno",
          origem: remessa.id,
          data: info.data,
          itens: [{ codigo: "AN", quantidade: "2" }],
        });
        const chaveRetorno = "352612" + cnpjRodrinox + "5".repeat(24);
        const xmlRetorno = rascunho
          .replaceAll(fiscal, chaveRetorno)
          .replace("<dest>", "<emit><CNPJ>" + cnpjRodrinox + "</CNPJ></emit><dest>")
          .replace("</ide>", "<NFref><refNFe>" + chaveEntrada + "</refNFe></NFref></ide>")
          .replace("<dest>", "<det><prod><cProd>AN</cProd><qCom>2.0000</qCom></prod></det><dest>");
        const preparar = (xml) =>
          transaction(async (db) =>
            prepararNfeDaOficina(
              db,
              await obter(db, ordem.id, true),
              { xml, chave: chaveRetorno, numero: 71, data: info.data },
              { retorno: retorno.id },
            ),
          );
        await assert.rejects(
          preparar(xmlRetorno.replace(chaveEntrada, "4".repeat(44))),
          /remessa original/,
        );
        assert.equal(await preparar(xmlRetorno), retorno.id);
        await q(
          "INSERT INTO rp_nfe_producao(chave,estado,autorizada,protocolo,codigo) VALUES(?,'autorizada',?,'TESTE-RETORNO','100')",
          [chaveRetorno, xmlRetorno],
        );
        await mut(ordem, "conciliar", conciliar, { doc: retorno.id });
        await saldoRemessas(q, ordem.id);
        assert.equal((await titulos(q, ordem.id, "contas_receber")).length, 0);
        await mut(ordem, "etapa", transicao, {
          fase: "Entregue",
        });
        const pdf = Buffer.from("%PDF-teste");
        const conferencia = {
          tipo: "NFS-e",
          numero: "NFS-70",
          codigo: "VERIFICA70",
          emissor: "giss",
          prestador: cnpjRodrinox,
          tomador: unidade.cnpj,
          valor: info.valor,
          data: info.data,
          forma: info.forma,
          vencimentos: "2027-01-10",
        };
        assert.throws(() => conferirServico(pdf, conferencia), /Confira a NFS-e/);
        const validada = conferirServico(pdf, { ...conferencia, conferida: "1" });
        const anexar = () =>
          transaction(async (db) =>
            anexarFaturamento(
              db,
              await obter(db, ordem.id, true),
              conferencia,
              validada,
              pdf,
              u,
              cnpjRodrinox,
            ),
          );
        const anexada = await anexar();
        assert.equal((await anexar()).id, anexada.id);
        assert.equal(anexada.conferencia, "manual");
        assert.equal((await obter(q, ordem.id)).dados.finalizacao, "com-nota");
        assert.equal((await titulos(q, ordem.id, "contas_receber")).length, 0);
      },
    );
    const rem = await mut(os, "doc", documento, {
      tipo: "Remessa",
      numero: "R-1",
      data: info.data,
      itens: [{ codigo: "MAQ", quantidade: "2" }],
    });
    await mut(os, "doc", documento, {
      tipo: "Retorno",
      origem: rem.id,
      data: info.data,
      itens: [{ codigo: "MAQ", quantidade: "1" }],
    });
    await assert.rejects(
      mut(os, "doc", documento, {
        tipo: "Retorno",
        origem: rem.id,
        data: info.data,
        itens: [{ codigo: "MAQ", quantidade: "2" }],
      }),
    );
    const compra = await mut(os, "doc", documento, {
      ...info,
      tipo: "Compra",
      pessoa: "Fornecedor de teste",
      rateio: [
        { os: os.id, valor: "2000" },
        { os: os2.id, valor: "1000" },
      ],
    });
    assert.deepEqual(
      (await q("SELECT valor FROM of_compra_os WHERE doc=? ORDER BY valor", [compra.id])).map((r) =>
        Number(r.valor),
      ),
      [100000, 200000],
    );
    assert.equal((await titulos(q, os2.id, "contas_pagar")).length, 0);
    assert.equal((await titulos(q, os.id, "contas_pagar")).length, 2);
    await q("CREATE TABLE rp_nfe_cancelamento(chave CHAR(44) PRIMARY KEY, protocolo VARCHAR(20))");
    await q("INSERT INTO rp_nfe_cancelamento VALUES(?,?)", [fiscal, "100000000000001"]);
    await q("UPDATE rp_nfe_producao SET estado='cancelada',codigo='101' WHERE chave=?", [fiscal]);
    await mut(os, "conciliar", conciliar, { doc: nf.id });
    const cancelados = await titulos(q, os.id, "contas_receber");
    assert.equal(
      cancelados.reduce((n, t) => n + t.saldo, 0),
      0,
    );
    assert.equal(
      cancelados.filter((t) => t.situacao === "cancelado com recebimento a tratar")[0].pago,
      50000,
    );
    const serv = await mut(os, "doc", documento, { ...info, tipo: "NFS-e" });
    await assert.rejects(mut(os, "conciliar", conciliar, { doc: serv.id, chaveFiscal: "teste" }));
    const relatorio = await transaction(async (db) =>
      publicar(db, await obter(db, os.id, true), { fotos: [ph[0].id], etapa: "Teste" }),
    );
    const ordemPublicada = await obter(q, os.id);
    await transaction((db) =>
      moverLixeira(db, os.id, { versao: ordemPublicada.versao, chave: randomUUID() }, u, true),
    );
    await assert.rejects(publicado(q, relatorio.token), /indisponível/);
    await transaction((db) =>
      moverLixeira(db, os.id, { versao: ordemPublicada.versao + 1, chave: randomUUID() }, u, false),
    );
    await assert.rejects(publicado(q, relatorio.token), /indisponível/);
    assert.equal(
      (await q("SELECT id FROM of_foto WHERE os=? AND id=?", [os.id, ph[0].id])).length,
      1,
    );
    const antes = await obter(q, vinculo.id);
    const listaAntes = await listarOrdens(q, {}, true);
    const excl = { versao: antes.versao, chave: randomUUID() };
    const mover = (b, excluir) => transaction((db) => moverLixeira(db, vinculo.id, b, u, excluir));
    await assert.rejects(mover({ ...excl, versao: antes.versao + 1 }, true), /ordem mudou/);
    assert.deepEqual(
      await Promise.all([mover(excl, true), mover(excl, true)]),
      Array(2).fill({ id: vinculo.id, excluida: true }),
    );
    await assert.rejects(obter(q, vinculo.id), /não encontrada/);
    await assert.rejects(create({ pedido: 1 }), /lixeira/);
    const removida = await listarOrdens(q, {}, true);
    assert.equal(removida.total, listaAntes.total - 1);
    assert.equal(Number(removida.indicadores.abertas), Number(listaAntes.indicadores.abertas) - 1);
    await assert.rejects(
      transaction((db) => alterar(db, vinculo.id, { chave: randomUUID() }, u, "ficha", () => ({}))),
      /não encontrada/,
    );
    await mover({ versao: antes.versao + 1, chave: randomUUID() }, false);
    assert.equal((await obter(q, vinculo.id)).versao, antes.versao + 2);
    assert.equal((await create({ pedido: 1 })).id, vinculo.id);
    assert.equal((await listarOrdens(q, {}, true)).total, listaAntes.total);

    await t.test(
      "exclusão em lote é atômica, pode ser repetida e mantém ordens fora da seleção",
      async () => {
        const primeira = await create();
        const segunda = await create();
        const fora = await create();
        const ordens = [
          { id: primeira.id, versao: 1 },
          { id: segunda.id, versao: 1 },
        ];
        const chave = randomUUID();
        await assert.rejects(
          transaction((db) =>
            excluirEmLote(db, { chave, ordens: [ordens[0], { ...ordens[1], versao: 2 }] }, u),
          ),
          /ordem mudou/,
        );
        assert.equal((await obter(q, primeira.id)).versao, 1);
        const excluir = () => transaction((db) => excluirEmLote(db, { chave, ordens }, u));
        const confirmadas = await excluir();
        assert.deepEqual((await excluir()).ordens, confirmadas.ordens);
        await assert.rejects(obter(q, primeira.id), /não encontrada/);
        await assert.rejects(obter(q, segunda.id), /não encontrada/);
        assert.equal((await obter(q, fora.id)).versao, 1);
        await transaction((db) =>
          moverLixeira(db, primeira.id, { chave: randomUUID(), versao: 2 }, u, false),
        );
        assert.equal((await obter(q, primeira.id)).versao, 3);
      },
    );
    await t.test(
      "catálogo de equipamentos, produto e saldo sem movimentação de entrada",
      async () => {
        const [tipo] = await tiposEquipamento(q, "sorvete");
        assert.equal(tipo.nome, "Máquina de sorvete");
        const [produto] = await produtosEquipamento(q, tipo.nome, "Anel");
        const antes = await produtoEquipamento(q, produto.id, true);
        const eq = await create();
        await mut(eq, "ficha", ficha, {
          versao: 1,
          tipo: "maquina de sorvete",
          produtoId: produto.id,
        });
        const os = await obter(q, eq.id);
        assert.equal(os.dados.tipoId, tipo.id);
        assert.equal(os.dados.tipo, tipo.nome);
        assert.equal(os.dados.produto.id, produto.id);
        assert.equal((await produtosEquipamento(q, tipo.nome, ""))[0].id, produto.id);
        assert.ok(antes.depositos.some((d) => d.nome === "Oficina"));
        assert.deepEqual(await produtoEquipamento(q, produto.id, true), antes);
        await mut(eq, "ficha", ficha, { versao: 2, tipo: "Equipamento de ensaio" });
        const atual = await obter(q, eq.id);
        assert.equal(atual.dados.produto, undefined);
        assert.equal((await tiposEquipamento(q, "de ensaio"))[0].id, atual.dados.tipoId);
      },
    );
    await t.test(
      "clientes migrados, CPF, seleção na OS e exclusão preservam o histórico",
      async () => {
        const registros = (await listarClientes(q, {})).registros;
        assert.deepEqual(
          registros.map((c) => c.nome),
          ["Oficina Exemplo"],
        );
        for (const busca of ["12345678000195", "L001", "referencia"])
          assert.equal(
            (await listarClientes(q, { busca })).registros[0]?.id,
            registros[0].id,
            "Busca por " + busca,
          );
        assert.equal((await listarClientes(q, {}, true)).registros[0].nome, "Novo contato");
        const gravar = (id, b, excluir = false) =>
          transaction((db) => gravarCliente(db, id, b, u, "127.0.0.1", excluir));
        const cadastrado = await obterCliente(q, registros[0].id);
        assert.equal(cadastrado.ie, "00001234");
        assert.equal(cadastrado.observacoes, "Observação do backup");
        assert.equal(cadastrado.regime, "SN");
        assert.deepEqual(cadastrado.adicionais, [{ nome: "Coluna preservada", valor: "original" }]);
        await q("INSERT INTO rp_contato_ficha(contato,dados) VALUES(?,?)", [
          "700001",
          JSON.stringify({ observacoes: "Anotação complementar", im: "00021" }),
        ]);
        const anexo = randomUUID();
        await q(
          "INSERT INTO rp_contato_arquivo(id,contato,tipo,nome,conteudo) VALUES(?,?,'foto','Logo.png',?)",
          [anexo, "700001", png],
        );
        const completa = await obterCliente(q, cadastrado.id);
        assert.equal(completa.im, "00021");
        assert.equal(completa.arquivos[0].id, anexo);
        assert.equal(completa.adicionais.at(-1).valor, "Anotação complementar");
        assert.equal((await arquivoCliente(q, cadastrado.id, anexo)).mime, "image/png");
        const revisao = (await listarClientes(q, {}, true)).registros[0];
        await assert.rejects(arquivoCliente(q, revisao.id, anexo), /não encontrado/);
        const semFoto = await obterCliente(q, cadastrado.id, true);
        assert.ok(!("observacoes" in semFoto) && !("arquivos" in semFoto));
        await gravar(cadastrado.id, {
          versao: cadastrado.versao,
          nome: "Nome corrigido",
          observacoes: "Observação atualizada",
        });
        const alterada = await obterCliente(q, cadastrado.id);
        assert.equal(alterada.observacoes, "Observação atualizada");
        assert.equal(alterada.adicionais.at(-1).valor, "Anotação complementar");
        assert.equal(alterada.arquivos[0].id, anexo);
        assert.equal(
          JSON.parse(
            (await q("SELECT dados FROM rp_erp_registro WHERE id=?", [cadastrado.id]))[0].dados,
          )[7],
          "original",
        );
        await assert.rejects(gravar(cadastrado.id, cadastrado), /mudou/);
        const pessoa = {
          nome: "Pessoa de teste",
          pessoa: "Pessoa Física",
          documento: "529.982.247-25",
          operacao: randomUUID(),
        };
        const comFoto = (id, b, foto) =>
          transaction((db) => gravarCliente(db, id, b, u, "127.0.0.1", false, foto));
        const imagem = { originalname: "Foto.png", buffer: png };
        await assert.rejects(
          comFoto(null, pessoa, { originalname: "falsa.jpg", buffer: Buffer.from("texto") }),
          /imagem/,
        );
        const nova = await comFoto(null, { ...pessoa, im: "008" }, imagem);
        assert.equal((await comFoto(null, { ...pessoa, im: "008" }, imagem)).id, nova.id);
        const comLogo = await obterCliente(q, nova.id);
        assert.equal(comLogo.im, "008");
        assert.equal((await arquivoCliente(q, nova.id, comLogo.arquivos[0].id)).mime, "image/png");
        await gravar(nova.id, { versao: 1, removerFoto: true });
        assert.deepEqual((await obterCliente(q, nova.id)).arquivos, []);

        await assert.rejects(gravar(null, { ...pessoa, operacao: randomUUID() }), /Já existe/);
        const alvo = await create();
        await mut(alvo, "ficha", ficha, {
          clienteId: nova.id,
          canal: "direto",
          versao: 1,
          conferido: true,
          cliente: "Digitado",
          cnpj: "",
        });
        const vinculo = await obter(q, alvo.id);
        assert.equal(vinculo.dados.clienteId, nova.id);
        assert.equal(vinculo.dados.cliente, pessoa.nome);
        assert.equal(vinculo.dados.cnpj, "52998224725");
        assert.equal(vinculo.dados.conferido, true);
        await gravar(nova.id, { versao: 2 }, true);
        assert.equal((await listarClientes(q, { busca: pessoa.nome })).registros.length, 0);
        assert.equal((await obter(q, alvo.id)).dados.cliente, pessoa.nome);
        await assert.rejects(obterCliente(q, nova.id, true), /indisponível/);
        const paraFornecedor=await gravar(null,{...pessoa,documento:"11222333000181",pessoa:"Pessoa Jurídica",nome:"Contato para reclassificar",operacao:randomUUID()});
        const inicial=await obterCliente(q,paraFornecedor.id);
        await assert.rejects(gravar(paraFornecedor.id,{versao:inicial.versao,classificacao:"Outro"}),/classificação válida/);
        await gravar(paraFornecedor.id,{versao:inicial.versao,classificacao:"Cliente, Fornecedor"});
        const duplo=await obterCliente(q,paraFornecedor.id);assert.equal(duplo.papel,"Cliente, Fornecedor");
        await gravar(paraFornecedor.id,{versao:duplo.versao,classificacao:"Fornecedor"});
        const raw=(await q("SELECT dados FROM rp_erp_registro WHERE id=?",[paraFornecedor.id]))[0];
        const vals=JSON.parse(raw.dados);assert.ok(vals.includes("Fornecedor"));assert.ok(!vals.includes("Cliente, Fornecedor"));assert.ok(vals.includes("Ativo"));
        assert.equal((await listarClientes(q,{busca:"Contato para reclassificar"})).registros.length,0);

      },
    );
    await t.test("importar restaurantes cruza CNPJ, preserva a ficha e permite buscar pela sigla", async () => {
      const planilha = lerClientesXlsx(workbook([
        ["SIGLA", "NOME DO RESTAURANTE", "CNPJ", "CIDADE", "ESTADO"],
        ["r102", "Nome no Excel", "12345678000195", "Jundiaí", "SP"],
        ["r103", "Restaurante de teste", "00000000000191", "São Paulo", "SP"],
      ]));
      const importarFicha = () => importarClientes(planilha, { usuario: u, ip: "127.0.0.1" });
      const primeira = await importarFicha();
      assert.deepEqual(primeira, { inseridos: 1, atualizados: 1, iguais: 0, pendencias: [] });
      const [match] = (await listarClientes(q, { busca: "r102" })).registros;
      const ficha = await obterCliente(q, match.id);
      assert.equal(ficha.codigo, "L001");
      assert.equal(ficha.siglaRestaurante, "R102");
      assert.equal(ficha.cidade, "Jundiaí");
      assert.equal(ficha.nome, "Nome corrigido");
      assert.ok(ficha.adicionais.some(({ valor }) => valor === "Nome no Excel"));
      assert.deepEqual(await importarFicha(), { inseridos: 0, atualizados: 0, iguais: 2, pendencias: [] });
    });
    await t.test(
      "rede geral visualiza cadastro sem fotos e preserva o escopo de cada unidade",
      async () => {
        await q(
          "CREATE TABLE at_chamados(id BIGINT PRIMARY KEY,empresa VARCHAR(80),documento VARCHAR(25),serie VARCHAR(40),modelo VARCHAR(80),protocolo VARCHAR(40),dados LONGTEXT NOT NULL)",
        );
        await q("CREATE TABLE at_registros(id BIGINT PRIMARY KEY,chamado_id BIGINT NOT NULL,tipo VARCHAR(40) NOT NULL,dados LONGTEXT NOT NULL)");
        await q("INSERT INTO at_chamados(id,empresa,documento,serie,modelo,protocolo,dados) VALUES(1,'Oficina de teste',NULL,?,'Teste','CH-1','{}')", [
          original.plaqueta,
        ]);
        const retorno = await obter(q, (await create({ chamado: 1 })).id);
        assert.equal(retorno.maquina, original.maquina);
        assert.notEqual(retorno.dados.serieFabricante, original.plaqueta);
        await q("ALTER TABLE cp_pedidos ADD cnpj CHAR(14), ADD recebido_em DATETIME, ADD excluido_em DATETIME NULL");
        await q("INSERT INTO cp_versoes VALUES(2,'EX - Restaurante','12345678000195')");
        for (const [id, num, cliente] of [
          [2, "0081", clienteArcos],
          [3, "0082", clienteArcos],
          [4, "0083", "Outro"],
        ])
          await q("INSERT INTO cp_pedidos(id,numero,cliente,versao_id,status,arquivado,cnpj,recebido_em) VALUES(?,?,?,2,'novo',0,'12345678000195',NOW())", [
            id,
            num,
            cliente,
          ]);
        await q("INSERT INTO cp_versoes VALUES(3,'Outro restaurante','12345678000195')");
        await q("INSERT INTO cp_pedidos(id,numero,cliente,versao_id,status,arquivado,cnpj,recebido_em) VALUES(5,'0084',?,3,'novo',0,'12345678000195',NOW())", [
          clienteArcos,
        ]);
        const redeOS = await create();
        const entrada = {
          canal: "rede",
          sigla: "EX",
          unidadeId: cad.id,
          conferido: true,
          versao: 1,
          romaneio: "R-teste",
          prazoDias: 40,
        };
        await mut(redeOS, "ficha", ficha, entrada);
        const gestor = await novoAcesso(q, { nome: "Gestor de teste", escopo: "rede" }, u);
        const token = gestor.caminho.split("#")[1];
        const geral = await acessoExterno(q, token);
        assert.equal((await painelRecebimentos(q, {}, geral)).ordens.length, 0);
        const pendente = (await painelRecebimentos(q, { visao: "todos" }, geral)).ordens.find(o => o.id === redeOS.id);
        assert.ok(pendente.documento);
        assert.equal(pendente.recebimentoConfirmado, false);
        const previa = await ordemDoAcesso(q, gestor.id, redeOS.id, pendente.documento.split("/").at(-1));
        assert.equal(previa.entrada, null);
        const previaRelatorio = await relatorioParaImpressao(q, previa, true);
        assert.equal(previaRelatorio.recebida, null);
        assert.equal(previaRelatorio.etapa, "Recebimento pendente");
        assert.deepEqual(previaRelatorio.fotos, []);
        assert.match(previaRelatorio.conclusao, /Não comprova/);
        const pdfPrevia = await PDFDocument.load(await pdfOS(q, previaRelatorio, new URL("../public/", import.meta.url).pathname));
        assert.ok(pdfPrevia.getPageCount() >= 1);
        const unidadePrevia = await novoAcesso(q, { nome: "Unidade antes da chegada", escopo: "unidade", unidade: cad.id }, u);
        const escopoPrevia = await acessoExterno(q, unidadePrevia.caminho.split("#")[1]);
        assert.ok(!(await painelRecebimentos(q, { visao: "todos" }, escopoPrevia)).ordens.some(o => o.id === redeOS.id));
        await assert.rejects(ordemDoAcesso(q, unidadePrevia.id, redeOS.id, caminhoDocumento(escopoPrevia, redeOS.id).split("/").at(-1)), /indisponível/);
        await evidencias(redeOS, ETR, 3);
        await mut(redeOS, "etapa", transicao, { fase: "Recebida" });
        const painel = await painelRecebimentos(q, { canal: "direto" }, geral);
        const interno = (await painelRecebimentos(q, { visao: "andamento" })).ordens.find(
          (o) => o.id === redeOS.id,
        );
        const recebimento = await obter(q, redeOS.id);
        const previsto = somarDiasCorridos(diaDaChegada(recebimento.entrada.horario), 40);
        assert.equal(interno.previsao, previsto);
        assert.equal(painel.ordens[0].previsao, previsto);
        assert.equal(
          interno.documento,
          "/colaborador/api/oficina/ordens/" + redeOS.id + "/impressao?visualizar=1",
        );
        const [existente] = (await listarAcessos(q)).filter((a) => a.id === gestor.id);
        assert.equal(existente.caminho, gestor.caminho);
        const doc = painel.ordens[0].documento.split("/").at(-1);
        assert.equal((await ordemDoAcesso(q, gestor.id, redeOS.id, doc)).id, redeOS.id);
        await assert.rejects(
          ordemDoAcesso(q, gestor.id, redeOS.id, "f".repeat(64)),
          /indisponível/,
        );
        await assert.rejects(acessoExterno(q, gestor.id + "." + doc), /indisponível/);
        const antigo = "ab".repeat(32);
        const legado = await q(
          "INSERT INTO of_rede_acesso(nome,assinatura,autor) VALUES('Anterior',SHA2(?,256),1)",
          [antigo],
        );
        const [linkAntigo] = (await listarAcessos(q)).filter((a) => a.id === legado.insertId);
        assert.equal(
          (await acessoExterno(q, antigo)).id,
          (await acessoExterno(q, linkAntigo.caminho.split("#")[1])).id,
        );
        assert.equal(Number(painel.resumo.hoje), 1);
        assert.equal(painel.ordens[0].pedido, "");
        assert.equal(painel.ordens[0].destino, "");
        assert.ok(!("observacoes" in painel.ordens[0]));
        await mut(redeOS, "ficha", ficha, { ...entrada, versao: 3, pedidoRomaneio: 2 });
        await mut(redeOS, "orcamento", orcar, {
          nome: "Teste",
          preco: "10",
          materiais: [],
          situacao: "Aprovado",
          prazo: "2027-02-08",
        });
        const [recebida] = (await painelRecebimentos(q, { visao: "andamento" }, geral)).ordens;
        assert.equal(recebida.pedido, "");
        assert.equal(recebida.previsao, "2027-02-08");
        assert.equal((await obter(q, redeOS.id)).dados.prazoDias, undefined);
        assert.equal(recebida.plaqueta, (await obter(q, redeOS.id)).plaqueta);
        assert.equal(recebida.destino, "");
        assert.equal((await q("SELECT status FROM cp_pedidos WHERE id=2"))[0].status, "novo");
        await importar(q, [{ ...unidade, sigla: "XX", cnpj: "00000000000191" }]);
        const [outra] = await q("SELECT id FROM of_unidade WHERE sigla='XX'");
        const acesso = await novoAcesso(
          q,
          { nome: "Outra unidade", escopo: "unidade", unidade: outra.id },
          u,
        );
        const restrito = await acessoExterno(q, acesso.caminho.split("#")[1]);
        await assert.rejects(ordemDoAcesso(q, acesso.id, redeOS.id, doc), /indisponível/);
        assert.equal(
          (await painelRecebimentos(q, { unidade: cad.id, canal: "direto" }, restrito)).ordens
            .length,
          0,
        );
        for (const fase of [
          "Em diagnóstico",
          "Em orçamento",
          "Em execução",
          "Em teste",
          ETPM,
          "Concluída",
        ]) { await mut(redeOS, "etapa", transicao, {
            fase,
            resultado: "Testada",
            condicao: "Pronta",
            precoFinal: "",
          });
          if (fase==="Em execução") await concluirDesmontagem(redeOS);
          if (fase===ETPM) await evidencias(redeOS,ETPM,2);
        }
        assert.equal(
          (await painelRecebimentos(q, { visao: "coleta" }, geral)).ordens[0].fase,
          "Concluída · aguardando coleta",
        );
        await assert.rejects(mut(redeOS, "etapa", transicao, { fase: "Entregue" }), /destino/);

        const osColeta = await obter(q, redeOS.id);
        assert.equal(osColeta.dados.precoFinal, undefined);
        assert.equal(osColeta.dados.faturamento, "Aguardando faturamento");
        const destino = { versao: osColeta.versao, unidadeId: outra.id, numero: "0081" };
        assert.equal((await consultarPedidoDestino(q, osColeta, destino)).pedido, null);
        await assert.rejects(
          mut(redeOS, "destino", confirmarDestino, { ...destino, pedidoId: 2 }),
          /Consulte/,
        );
        await q(
          "ALTER TABLE cp_pedidos MODIFY id BIGINT AUTO_INCREMENT, MODIFY status VARCHAR(40) DEFAULT 'novo', MODIFY arquivado INT DEFAULT 0, ADD UNIQUE KEY(cliente,cnpj,numero)",
        );
        await q(
          "ALTER TABLE cp_versoes MODIFY id BIGINT AUTO_INCREMENT, ADD pedido_id BIGINT, ADD hash BINARY(32), ADD emissao DATE, ADD recebido_em DATETIME",
        );
        await assert.rejects(
          mut(redeOS, "destino", confirmarDestino, {
            ...destino,
            cadastrar: true,
            emissao: "2026-12-10",
          }),
          /permissão/,
        );
        const definir = (db, o, b, u) =>
          confirmarDestino(db, o, b, u, { criar: true, baixar: true });
        await mut(redeOS, "destino", definir, {
          ...destino,
          cadastrar: true,
          emissao: "2026-12-10",
        });
        let definida = await obter(q, redeOS.id);
        const localizado = (await consultarPedidoDestino(q, definida, destino)).pedido;
        assert.equal(localizado.numero, "0081");
        assert.notEqual(localizado.id, 2);
        await mut(redeOS, "destino", definir, {
          ...destino,
          versao: definida.versao,
          pedidoId: localizado.id,
          baixar: true,
        });
        definida = await obter(q, redeOS.id);
        assert.equal(definida.entrada.sigla, "EX");
        assert.equal(definida.dados.destino.sigla, "XX");
        assert.equal(definida.dados.destino.documento, "00000000000191");
        assert.equal(
          (await q("SELECT status FROM cp_pedidos WHERE id=?", [localizado.id]))[0].status,
          "concluido",
        );
        assert.equal((await q("SELECT status FROM cp_pedidos WHERE id=2"))[0].status, "novo");
        assert.equal(
          (await painelRecebimentos(q, { visao: "coleta" }, { unidade: cad.id })).ordens[0].pedido,
          "",
        );
        assert.equal(
          (await painelRecebimentos(q, { visao: "coleta" }, geral)).ordens[0].pedido,
          "0081",
        );
        await q(
          "INSERT INTO cp_pedidos(numero,cliente,versao_id,cnpj) VALUES('0089',?,(SELECT versao_id FROM cp_pedidos WHERE id=?),?)",
          [clienteArcos, localizado.id, "00000000000191"],
        );
        const [pedidoCorreto] = (await consultarPedidoDestino(q, definida, { unidadeId: outra.id }))
          .pedidos;
        assert.equal(pedidoCorreto.numero, "0089");
        await mut(redeOS, "etapa", transicao, {
          fase: "Entregue",
        });
        let entregue = await obter(q, redeOS.id);
        await assert.rejects(
          mut(redeOS, "destino", definir, {
            ...destino,
            versao: entregue.versao,
            numero: pedidoCorreto.numero,
            pedidoId: pedidoCorreto.id,
            baixar: true,
          }),
          /Aguardando coleta/,
        );
        await mut(redeOS, "reabrir-etapa", reabrirEtapa, {
          fase: "Concluída",
          versao: entregue.versao,
          motivo: "Corrigir pedido",
        });
        definida = await obter(q, redeOS.id);
        assert.equal(definida.dados.entrega, undefined);
        assert.equal(definida.dados.finalizacao, undefined);
        assert.deepEqual(definida.entrada, entregue.entrada);
        const trocar = {
          ...destino,
          versao: definida.versao,
          numero: pedidoCorreto.numero,
          pedidoId: pedidoCorreto.id,
          baixar: true,
          cancelarAnterior: true,
        };
        await mut(redeOS, "destino", definir, trocar);
        assert.equal(
          (await q("SELECT status FROM cp_pedidos WHERE id=?", [localizado.id]))[0].status,
          "cancelado",
        );
        assert.equal(
          (await q("SELECT status FROM cp_pedidos WHERE id=?", [pedidoCorreto.id]))[0].status,
          "concluido",
        );
        definida = await obter(q, redeOS.id);
        assert.equal(definida.dados.destino.pedido.numero, "0089");
        const retirar = (db, o, b, u) => retirarPedidoDestino(db, o, b, u, { baixar: true });
        await assert.rejects(
          mut(redeOS, "retirar-pedido", retirar, {
            versao: definida.versao,
            cancelarAnterior: true,
          }),
          /cadastrado nesta coleta/,
        );
        await mut(redeOS, "retirar-pedido", retirar, { versao: definida.versao });
        assert.equal(
          (await q("SELECT status FROM cp_pedidos WHERE id=?", [pedidoCorreto.id]))[0].status,
          "novo",
        );
        definida = await obter(q, redeOS.id);
        await mut(redeOS, "reabrir-etapa", reabrirEtapa, {
          fase: "Em teste",
          versao: definida.versao,
          motivo: "Rever teste",
        });
        assert.equal((await obter(q, redeOS.id)).fase, "Em teste");
        await mut(redeOS,"etapa",transicao,{fase:ETPM});
        await mut(redeOS, "etapa", transicao, {
          fase: "Concluída",
          resultado: "Testada",
          condicao: "Pronta",
        });
        definida = await obter(q, redeOS.id);
        await mut(redeOS, "destino", definir, {
          ...trocar,
          versao: definida.versao,
          cancelarAnterior: false,
        });
        definida = await obter(q, redeOS.id);
        const origem = await novoAcesso(
          q,
          { nome: "Unidade de origem", escopo: "unidade", unidade: cad.id },
          u,
        );
        const autorizado = await acessoExterno(q, origem.caminho.split("#")[1]);
        const [linha] = (await painelRecebimentos(q, { visao: "coleta" }, autorizado)).ordens;
        assert.equal(linha.destino, "");
        const laudo = await ordemDoAcesso(
          q,
          origem.id,
          redeOS.id,
          linha.documento.split("/").at(-1),
        );
        assert.equal(laudo.dados.unidade, unidade.unidade);
        const relatorioRede = await relatorioParaImpressao(q, laudo, true);
        assert.ok(relatorioRede.identificacao.restauranteDestino.includes(definida.dados.destino.documento));
        assert.equal(relatorioRede.identificacao.pedidoDestino, "0089");
        const htmlRede = (await pdfOS(q, relatorioRede, new URL("../public/", import.meta.url).pathname, true)).toString();
        assert.match(htmlRede, /Número pedido Rede Arcos Dourados/);
        assert.match(htmlRede, /0089/);
        const externas = relatorioRede.fotos;
        assert.deepEqual(externas.map(f => f.categoria), [ETR,ETR,ETR,ETR,ETR,ETPM,ETPM]);
        const appRede = express();
        appRede.use("/colaborador/api/acompanhamento-os", rotasPublicas(new URL("../public/", import.meta.url).pathname));
        const servidorRede = await new Promise(resolve => {
          const srv = appRede.listen(0,"127.0.0.1",()=>resolve(srv));
        });
        try {
          const url = "http://127.0.0.1:" + servidorRede.address().port + linha.documento;
          const resposta = await fetch(url);
          assert.equal(resposta.status,200);
          const pdf = await PDFDocument.load(await resposta.arrayBuffer());
          assert.equal(pdf.getPageCount(),2); // Vistas de desmontagem não ocupam a matriz de recebimento.
          for (const f of externas) {
            const foto = await fetch(url+"?foto="+f.id);
            assert.equal(foto.status,200);
            assert.match(foto.headers.get("content-type"),/^image\//);
          }
          assert.equal((await fetch(url+"?foto=9999999")).status,404);
        } finally { await new Promise(resolve => servidorRede.close(resolve)); }
        const notaDestino = await mut(redeOS, "doc", documento, {
          ...info,
          tipo: "NF-e",
          pessoa: "Origem incorreta",
        });
        const payload = JSON.parse(
          (await q("SELECT dados FROM of_documento WHERE id=?", [notaDestino.id]))[0].dados,
        );
        assert.equal(payload.destinatario, definida.dados.cnpj);
        assert.equal(payload.pessoa, definida.dados.cliente);
        const chaveDestino = "7".repeat(44);
        const xmlDestino = rascunho.replaceAll(fiscal, chaveDestino);
        await q("INSERT INTO rp_nfe_producao(chave,estado,valor,xml) VALUES(?,'rascunho',3000,?)", [
          chaveDestino,
          xmlDestino.replace(unidade.cnpj, definida.dados.destino.documento),
        ]);
        const docDestino = { doc: notaDestino.id, chaveFiscal: chaveDestino };
        await assert.rejects(revisarDocumento(q, definida, docDestino), /Confira cliente/);
        await q("UPDATE rp_nfe_producao SET xml=? WHERE chave=?", [
          xmlDestino.replace(unidade.cnpj, payload.destinatario),
          chaveDestino,
        ]);
        assert.equal((await revisarDocumento(q, definida, docDestino)).id, notaDestino.id);
        await mut(redeOS, "etapa", transicao, {
          fase: "Entregue",
        });
        assert.equal((await obter(q, redeOS.id)).fase, "Entregue");
        assert.equal((await painelRecebimentos(q, { visao: "coleta" }, geral)).ordens.length, 0);
        assert.ok((await painelRecebimentos(q, { visao: "entregues" }, geral)).ordens[0].entregue);
        await q("UPDATE of_rede_acesso SET revogado_em=NOW() WHERE id=?", [gestor.id]);
        await assert.rejects(acessoExterno(q, token), /indisponível/);
        await assert.rejects(ordemDoAcesso(q, gestor.id, redeOS.id, doc), /indisponível/);
      },
    );
    await t.test("retirada em lote é atômica e vincula o mesmo comprovante a cada OS", async () => {
      const primeira = await create(), segunda = await create();
      await q("UPDATE of_os SET fase='Concluída' WHERE id IN (?,?)", [primeira.id,segunda.id]);
      const itens = [];
      for (const {id} of [primeira,segunda]) itens.push({id, versao:(await obter(q,id)).versao});
      const app = express();
      app.use((req,_res,next) => { req.usuario = u; next(); });
      rotasEntrega(app, () => (_req,_res,next)=>next(), fn => (req,res,next)=>fn(req,res).catch(next));
      app.use((e,_req,res,_next)=>res.status(e.status || 500).json({erro:e.message}));
      const server = await new Promise(resolve => { const srv=app.listen(0,"127.0.0.1",()=>resolve(srv)); });
      try {
        const url="http://127.0.0.1:"+server.address().port, protocolo=randomUUID();
        const enviar = async (lista, cpf = '12345678909', assinatura = '[[[10,40],[18,20],[30,42]]]') => {
          const form=new FormData();
          for (const [k,v] of Object.entries({itens:JSON.stringify(lista), chave:protocolo, cpf, assinatura, coletor:"Motorista de teste"})) form.append(k,v);
          return fetch(url+"/entregas",{method:"POST",body:form});
        };
        const previa = new FormData();
        for (const [k,v] of Object.entries({itens:JSON.stringify(itens.map(i=>i.id)),chave:protocolo,cpf:"12345678909",coletor:"Teste",assinatura:"[[[10,40],[18,20],[30,42]]]"})) previa.append(k,v);
        const resposta = await fetch(url+"/entregas/previa",{method:"POST",body:previa});
        if (!resposta.ok) assert.fail(await resposta.text());
        assert.equal((await PDFDocument.load(await resposta.arrayBuffer())).getPageCount(),1);
        assert.equal((await obter(q,primeira.id)).fase,"Concluída");
        assert.equal((await enviar(itens,"00000000000")).status,422);
        assert.equal((await enviar(itens,"12345678909","[]")).status,422);
        assert.equal((await enviar([itens[0],{...itens[1],versao:-1}])).status,409);
        assert.equal((await obter(q,primeira.id)).fase,"Concluída");
        for (let n=0;n<2;n++) {
          const r=await enviar(itens);
          assert.equal(r.status,200,await r.text());
        }
        for (const {id} of itens) {
          assert.equal((await obter(q,id)).fase,"Entregue");
          const r=await fetch(url+"/ordens/"+id+"/entregas/"+protocolo);
          if (!r.ok) assert.fail(await r.text());
          const pdf = await PDFDocument.load(await r.arrayBuffer());
          assert.equal(pdf.getPageCount(),1);
          assert.deepEqual(pdf.getPages()[0].getSize(),{width:595.28,height:841.89});
        }
      } finally { await new Promise(resolve=>server.close(resolve)); }
    });
    await t.test("recebimento rápido exige série digitada e bloqueia duplicidade sem alterar outras OS",async()=>{
      const primeira=await create({recebimentoRapido:true}), segunda=await create({recebimentoRapido:true});
      let a=await obter(q,primeira.id),b=await obter(q,segunda.id);
      assert.equal(a.dados.numeroSerie,undefined);
      assert.equal(a.dados.recebimentoRapido,true);
      await assert.rejects(mut(primeira,"ficha",ficha,{versao:a.versao,recebimentoRapido:true,plaqueta:""}),/número de série/);
      await assert.rejects(mut(primeira,"etapa",transicao,{fase:"Recebida"}),/número de série/);
      await mut(primeira,"ficha",ficha,{versao:a.versao,recebimentoRapido:true,plaqueta:"000987654321",canal:"direto"});
      a=await obter(q,primeira.id);
      assert.equal(a.dados.numeroSerie,"000987654321");
      await assert.rejects(mut(segunda,"ficha",ficha,{versao:b.versao,recebimentoRapido:true,plaqueta:"RX-987654321",canal:"direto"}),/já está cadastrado/);
      b=await obter(q,segunda.id);
      assert.equal(b.dados.numeroSerie,undefined);
      await mut(primeira,"etapa",transicao,{fase:"Recebida"});
      assert.equal((await obter(q,primeira.id)).fase,"Recebida");
    });
    await t.test("exclusão individual mantém vistas ETR, OS vizinhas e histórico",async()=>{
      const primeira=await create(), segunda=await create();
      await mut(primeira,"ficha",ficha,{canal:"direto",versao:(await obter(q,primeira.id)).versao});
      const gravar=v=>transaction(async db=>foto(db,await obter(db,primeira.id,true),{chave:randomUUID(),categoria:ETR,vistaETR:v},u,{buffer:png}));
      const capa=await gravar(0),cuba=await gravar(2);
      await mut(primeira,"etapa",transicao,{fase:"Recebida"});
      const excluir=(o,id,perms)=>mut(o,"excluir-foto",(db,os)=>excluirEvidenciaFoto(db,os,id,perms));
      await assert.rejects(excluir(segunda,capa.id,{receber:true}),/não encontrada/);
      await assert.rejects(excluir(primeira,capa.id,{executar:true}),/Permissão/);
      await excluir(primeira,capa.id,{receber:true});
      assert.deepEqual((await obter(q,primeira.id)).entrada.fotos.map(f=>Number(f.id)),[Number(cuba.id)]);
      const atual=await q("SELECT id,legenda FROM of_foto WHERE os=? ORDER BY id",[primeira.id]);
      assert.equal(atual.length,1);assert.equal(atual[0].legenda,"Cuba");
      const nova=await gravar(0);assert.equal(nova.legenda,"Capa");
      assert.equal((await obter(q,primeira.id)).entrada.fotos.length,2);
      const [auditoria]=await q("SELECT COUNT(*) n FROM of_evento WHERE os=? AND tipo='excluir-foto'",[primeira.id]);assert.equal(Number(auditoria.n),1);
      const chaveVideo=randomUUID(),mime="video/mp4",hashVideo="a".repeat(64);
      const video=await q("INSERT INTO of_video_recebimento(os,chave,nome,mime,arquivo,hash,autor) VALUES(?,?,?,?,?,?,?)",[primeira.id,chaveVideo,"teste.mp4",mime,Buffer.from("teste"),hashVideo,u.id]);
      await assert.rejects(mut(segunda,"excluir-video",(db,os)=>excluirEvidenciaVideo(db,os,video.insertId)),/não encontrado/);
      await mut(primeira,"excluir-video",(db,os)=>excluirEvidenciaVideo(db,os,video.insertId));
      assert.equal((await q("SELECT id FROM of_video_recebimento WHERE id=?",[video.insertId])).length,0);
      assert.equal((await q("SELECT id FROM of_foto WHERE os=?",[primeira.id])).length,2);
    });
  },
);

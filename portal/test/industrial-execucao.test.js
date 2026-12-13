import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  configurarRoteiro, executarEtapa, normalizarEtapas, projetarExecucao,
  tempoEtapa, validarExecucaoConcluida, registrarRetrabalho, registrarCancelamento,
} from "../src/industrial/execucao.js";
import { operar } from "../src/industrial/producao.js";
import { executar } from "../src/industrial/router.js";

const usuario = { id: 7, nome: "Operador" };
const em = (hora) => `2026-12-13T${hora}:00.000Z`;
const equipe = [{ id: 7, nome: "Operador", foto_url: null }, { id: 8, nome: "Técnico", foto_url: null }];
const db = async (sql, ids) => {
  assert.match(sql, /SELECT id,nome,foto_url FROM usuarios WHERE ativo=1 AND id IN/);
  return equipe.filter((p) => ids.includes(p.id));
};
const semAnexo = async () => null;
function ordem() {
  return { id: 66, produto: 1, quantidade: 2, prontas: 0, status: "Liberada", linhas: [],
    etapas: [{ nome: "Montagem", status: "Pendente" }], criterios: ["Medida"], taxa: 0, indireto: 0 };
}
function roteiro(o) {
  return normalizarEtapas(o).map((e) => ({
    id: e.id, nome: e.nome, descricao: e.descricao, previstoMinutos: e.previstoMinutos,
    checklist: e.checklist.map((p) => ({ id: p.id, nome: p.nome, obrigatorio: p.obrigatorio })),
    fotoObrigatoria: e.fotoObrigatoria, responsaveis: e.responsaveis.map((p) => p.id),
  }));
}
async function agir(o, comando, hora, outros = {}, foto = semAnexo) {
  return executarEtapa(db, o, { etapa: 1, comando, ...outros }, usuario, foto, em(hora));
}

test("relógio soma somente intervalos ativos e projeções não são persistidas", async () => {
  const o = ordem();
  await agir(o, "Iniciar", "10:00");
  await agir(o, "Pausar", "10:02", { obs: "Aguardando gabarito" });
  assert.equal(tempoEtapa(o.etapas[0], em("10:09")).segundos, 120);
  await agir(o, "Retomar", "10:10");
  await agir(o, "Salvar", "10:11", { obs: "Em ajuste", segundos: 999999, status: "Concluída" });
  const antes = JSON.stringify(o);
  assert.equal(projetarExecucao(o, em("10:12")).etapas[0].segundos, 240);
  assert.equal(projetarExecucao(o, em("10:12")).execucao.segundosDecorridos, 720);
  assert.equal(JSON.stringify(o), antes);
  const recarregada = JSON.parse(antes);
  await agir(recarregada, "Concluir", "10:13");
  assert.equal(projetarExecucao(recarregada, em("10:20")).etapas[0].segundos, 300);
  assert.equal(recarregada.etapas[0].segundos, undefined);
  assert.equal(recarregada.status, "Em teste");
  assert.equal(recarregada.prontas, 0);
  await assert.rejects(agir(recarregada, "Concluir", "10:21"), /Transição/);
});

test("roteiro sequencial exige checklist, foto real e execução das etapas anteriores", async () => {
  const o = ordem();
  await configurarRoteiro(db, o, { sequencial: true, etapas: [
    { ...roteiro(o)[0], previstoMinutos: 15, fotoObrigatoria: true,
      checklist: [{ nome: "Conferir medida", obrigatorio: true }, { nome: "Observação opcional", obrigatorio: false }], responsaveis: [7] },
    { nome: "Acabamento", checklist: [], previstoMinutos: 5, responsaveis: [8] },
  ] }, usuario, em("09:00"));
  const id = o.etapas[0].id;
  await assert.rejects(agir(o, "Iniciar", "09:01", { etapa: 2 }), /etapas anteriores/);
  await assert.rejects(agir(o, "Iniciar", "09:01", { etapaId: "stale-id" }), /roteiro mudou/);
  await agir(o, "Iniciar", "09:02", { etapaId: id });
  await assert.rejects(agir(o, "Concluir", "09:03"), /checklist obrigatório/);
  await agir(o, "Salvar", "09:04", { feitos: [true, false] });
  assert.equal(o.etapas[0].checklist[0].autor.id, 7);
  await assert.rejects(agir(o, "Concluir", "09:05"), /foto obrigatória/);
  await agir(o, "Concluir", "09:06", {}, async (tipo) => { assert.equal(tipo, "execucao_foto"); return 101; });
  assert.equal(o.status, "Em execução");
  assert.throws(() => validarExecucaoConcluida(o), /Conclua todas/);
  await agir(o, "Iniciar", "09:07", { etapa: 2 });
  await agir(o, "Concluir", "09:10", { etapa: 2 });
  validarExecucaoConcluida(o);
  assert.equal(o.status, "Em teste");
  assert.equal(projetarExecucao(o, em("09:11")).execucao.progresso, 100);
  assert.equal(o.prontas, 0);
});

test("OP antiga mantém materiais, identidade e histórico ao ganhar novos processos", async () => {
  const o = ordem();
  o.linhas = [{ item: 4, etapa: "Montagem", total: 10, usado: 10, falta: 0, reserva: 0 }];
  o.etapas[0].status = "Em execução";
  o.etapas[0].historico = [{ comando: "Iniciar", em: em("08:00"), autor: "Legado", obs: "teste", foto: 90 }];
  const id = normalizarEtapas(o)[0].id;
  assert.equal(id, "op-66-etapa-1");
  assert.equal(projetarExecucao(o, em("08:10")).etapas[0].segundos, 600);
  const modelo = roteiro(o);
  modelo[0].nome = "Montagem inicial";
  modelo[0].checklist = [{ nome: "Fixar parafusos", obrigatorio: true }];
  modelo.push({ nome: "Acabamento", checklist: [] });
  await configurarRoteiro(db, o, { sequencial: true, etapas: modelo }, usuario, em("08:10"));
  assert.equal(o.etapas[0].id, id);
  assert.equal(o.etapas[0].historico[0].foto, 90);
  assert.equal(o.linhas[0].etapa, "Montagem inicial");
  assert.equal(o.linhas[0].usado, 10);
  assert.equal(projetarExecucao(o, em("08:10")).etapas[0].segundos, 600);
  await assert.rejects(configurarRoteiro(db, o, { sequencial: true, etapas: roteiro(o).slice(1) }, usuario), /Não remova/);
  await assert.rejects(configurarRoteiro(db, o, { sequencial: true, etapas: roteiro(o).reverse() }, usuario), /já iniciadas/);
});

test("não é possível fabricar produto adulterando só o status da OP", async () => {
  const o = ordem();
  o.status = "Em teste";
  const s = { ordens: { 66: o }, itens: {}, compras: {}, series: {}, seq: 100 };
  await assert.rejects(operar(db, s, usuario, { acao: "qualidade", id: 66 }, semAnexo), /Conclua todas/);
  assert.equal(o.prontas, 0);
  assert.equal(Object.keys(s.series).length, 0);
  assert.throws(() => validarExecucaoConcluida({ ...o, etapas: [] }), /Conclua todas/);
});

test("checklists e etapas executados não podem ser apagados nem adulterados", async () => {
  const o = ordem();
  const config = roteiro(o);
  config[0].checklist = [{ nome: "Fixação", obrigatorio: true }];
  await configurarRoteiro(db, o, { sequencial: false, etapas: config }, usuario);
  await agir(o, "Iniciar", "10:00");
  await agir(o, "Salvar", "10:01", { feitos: [true] });
  const apagar = roteiro(o); apagar[0].checklist = [];
  await assert.rejects(configurarRoteiro(db, o, { sequencial: false, etapas: apagar }, usuario), /Não remova itens/);
  await agir(o, "Concluir", "10:02");
  const alterar = roteiro(o); alterar[0].descricao = "Outra atividade";
  await assert.rejects(configurarRoteiro(db, o, { sequencial: false, etapas: alterar }, usuario), /concluídas não podem/);
  const repetido = roteiro(o); repetido.push({ nome: "MONTAGEM", checklist: [] });
  await assert.rejects(configurarRoteiro(db, o, { sequencial: false, etapas: repetido }, usuario), /nomes diferentes/);
});

test("responsáveis são validados no cadastro e checklist exige booleanos válidos", async () => {
  const o = ordem();
  await assert.rejects(agir(o, "Salvar", "10:00", { responsaveis: [999] }), /responsável está indisponível/);
  await agir(o, "Salvar", "10:00", { responsaveis: [7, 8, 7] });
  assert.deepEqual(o.etapas[0].responsaveis.map((p) => p.nome), ["Operador", "Técnico"]);
  await assert.rejects(agir(o, "Salvar", "10:01", { feitos: ["true"] }), /checklist/);
  await agir(o, "Iniciar", "10:01");
  await assert.rejects(agir(o, "Pausar", "10:02"), /obrigatórios/);
});

test("retrabalho reabre a última etapa, zera marcações e exige foto do novo ciclo", async () => {
  const o = ordem();
  await configurarRoteiro(db, o, { sequencial: true, etapas: [{ ...roteiro(o)[0], fotoObrigatoria: true, checklist: [{ nome: "Conferir", obrigatorio: true }] }] }, usuario);
  await agir(o, "Iniciar", "10:00");
  await agir(o, "Concluir", "10:03", { feitos: [true] }, async () => 1);
  registrarRetrabalho(o, usuario, em("10:04")); o.status = "Retrabalho";
  assert.equal(o.etapas[0].checklist[0].feito, false);
  await agir(o, "Iniciar", "10:05");
  await assert.rejects(agir(o, "Concluir", "10:06", { feitos: [true] }), /foto obrigatória deste ciclo/);
  await agir(o, "Concluir", "10:07", { feitos: [true] }, async () => 2);
  assert.equal(projetarExecucao(o, em("10:08")).etapas[0].segundos, 300);
  validarExecucaoConcluida(o);
});

test("cancelamento encerra relógio e conserva o tempo ativo até a interrupção", async () => {
  const o = ordem();
  await agir(o, "Iniciar", "10:00");
  registrarCancelamento(o, usuario, em("10:10")); o.status = "Cancelada";
  const p = projetarExecucao(o, em("11:00"));
  assert.equal(p.etapas[0].segundos, 600);
  assert.equal(p.etapas[0].rodandoDesde, null);
  assert.equal(p.execucao.segundosDecorridos, 600);
  await assert.rejects(agir(o, "Retomar", "11:01"), /indisponível/);
});

test("roteiro não muda depois de haver uma unidade pronta e mantém a inspeção parcial", async () => {
  const o = ordem();
  await agir(o, "Iniciar", "10:00");
  await agir(o, "Concluir", "10:02");
  const s = { ordens: { 66: o }, itens: { 1: { id: 1, nome: "Produto", inteiro: true, fabricar: true, fisico: 0, custo: 0, media: 0, externo: 0, bloqueio: 0, barras: [], fator: 10000 } }, compras: {}, series: {}, seq: 100 };
  const b = { acao: "qualidade", id: 66, serie: "TESTE-001", aprovado: true, respostas: [{ criterio: "Medida", conforme: true }], horas: 0, local: "Almoxarifado" };
  await operar(db, s, usuario, b, semAnexo);
  assert.equal(o.prontas, 1); assert.equal(o.status, "Parcial"); assert.equal(s.itens[1].fisico, 10000);
  await assert.rejects(configurarRoteiro(db, o, { sequencial: false, etapas: roteiro(o) }, usuario), /unidades prontas/);
  await operar(db, s, usuario, { ...b, serie: "TESTE-002" }, semAnexo);
  assert.equal(o.prontas, 2); assert.equal(o.status, "Concluída"); assert.equal(s.itens[1].fisico, 20000);
  await assert.rejects(operar(db, s, usuario, { ...b, serie: "TESTE-003" }, semAnexo));
  assert.equal(s.itens[1].fisico, 20000);
});

test("API conserva idempotência, versão e permissão para impedir intervalos duplicados", async () => {
  let versao = 0;
  const registros = new Map([["ordens:66", { grupo: "ordens", id: 66, dados: JSON.stringify(ordem()) }]]);
  const eventos = new Map();
  const banco = async (sql, params = []) => {
    if (sql.startsWith("SELECT * FROM ind_controle")) return [{ id: 1, versao, seq: 66 }];
    if (sql.startsWith("SELECT grupo,id,dados FROM ind_registro")) return [...registros.values()].map((r) => ({ ...r }));
    if (sql.startsWith("SELECT usuario,acao FROM ind_evento")) return eventos.has(params[0]) ? [eventos.get(params[0])] : [];
    if (sql.startsWith("INSERT INTO ind_registro")) {
      const [grupo, id, dados] = params;
      registros.set(`${grupo}:${id}`, { grupo, id: Number(id), dados }); return { affectedRows: 1 };
    }
    if (sql.startsWith("UPDATE ind_controle")) { versao++; return { affectedRows: 1 }; }
    if (sql.startsWith("INSERT INTO ind_evento")) {
      const [chave, usuario, , acao] = params; eventos.set(chave, { usuario, acao }); return { insertId: eventos.size };
    }
    assert.fail(`Consulta não esperada: ${sql}`);
  };
  const b = { acao: "etapa", id: 66, etapa: 1, comando: "Iniciar", chave: randomUUID(), versao: 0 };
  await executar(banco, usuario, { etapa: true }, b);
  const gravado = registros.get("ordens:66").dados;
  assert.deepEqual(await executar(banco, usuario, { etapa: true }, b), { repetido: true });
  assert.equal(versao, 1);
  assert.equal(registros.get("ordens:66").dados, gravado);
  await assert.rejects(executar(banco, usuario, { etapa: true }, { ...b, chave: randomUUID(), comando: "Pausar", obs: "Pausa", versao: 0 }), /Outro lançamento/);
  await assert.rejects(executar(banco, usuario, { etapa: false }, { ...b, versao: 1 }), /Sem permissão/);
  await assert.rejects(executar(banco, usuario, { etapa: true }, { ...b, acao: "roteiro", chave: randomUUID(), versao: 1 }), /Sem permissão/);
  assert.equal(JSON.parse(registros.get("ordens:66").dados).etapas[0].historico.length, 1);
});

test("devolução com reposição pendente não libera a inspeção de produto pronto", async () => {
  const o = ordem();
  o.linhas = [{ etapa: "Montagem", total: 10, usado: 10, falta: 0 }];
  await agir(o, "Iniciar", "10:00"); await agir(o, "Concluir", "10:01");
  o.linhas[0].usado = 9;
  assert.throws(() => validarExecucaoConcluida(o), /retiradas dos materiais/);
  assert.equal(projetarExecucao(o, em("10:02")).execucao.prontaParaQualidade, false);
});

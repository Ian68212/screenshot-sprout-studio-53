import { randomUUID } from "node:crypto";
import { natural, numero, texto } from "../oficina/base.js";
import { aberto, nome, ok } from "./plano.js";

const encerrada = (e) => e.status === "Concluída";
const iniciada = (e) => (e.historico || []).some((h) => ["Iniciar", "Retomar"].includes(h.comando));
const data = (v) => typeof v === "string" && Number.isFinite(Date.parse(v)) ? Date.parse(v) : null;
const iguais = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// IDs determinísticos mantêm vínculos de ordens antigas sem uma migração destrutiva.
function etapaBase(e, indice, ordem) {
  const id = e.id || `op-${ordem}-etapa-${indice + 1}`;
  return {
    ...e,
    id,
    descricao: e.descricao ?? e.nome,
    previstoMinutos: e.previstoMinutos ?? 0,
    fotoObrigatoria: e.fotoObrigatoria === true,
    checklist: (e.checklist || []).map((p, i) => ({
      ...p,
      id: p.id || `${id}-check-${i + 1}`,
      obrigatorio: p.obrigatorio !== false,
      feito: p.feito === true,
    })),
    responsaveis: e.responsaveis || [],
    historico: e.historico || [],
  };
}

export function normalizarEtapas(o) {
  return (o.etapas || []).map((e, i) => etapaBase(e, i, o.id));
}

// O histórico é a fonte do relógio. Uma leitura nunca grava um tempo projetado.
export function tempoEtapa(e, agora = new Date().toISOString(), ordemAberta = true) {
  const limite = data(agora) ?? Date.now();
  let ativo = null, primeiro = null, fim = null, totalMs = 0;
  for (const h of e.historico || []) {
    const t = data(h.em);
    if (t === null || t > limite) continue;
    if (["Iniciar", "Retomar"].includes(h.comando)) {
      primeiro ??= t;
      if (ativo === null) ativo = t;
      fim = null;
    } else if (["Pausar", "Concluir", "Cancelar", "Retrabalho"].includes(h.comando)) {
      if (ativo !== null) totalMs += Math.max(0, t - ativo);
      ativo = null;
      if (h.comando === "Concluir") fim = t;
      else if (h.comando === "Retrabalho") fim = null;
    }
  }
  const rodando = e.status === "Em execução" && ordemAberta && ativo !== null;
  if (rodando) totalMs += Math.max(0, limite - ativo);
  return {
    segundos: Math.floor(totalMs / 1000),
    iniciadaEm: primeiro === null ? null : new Date(primeiro).toISOString(),
    concluidaEm: encerrada(e) && fim !== null ? new Date(fim).toISOString() : null,
    rodandoDesde: rodando ? new Date(ativo).toISOString() : null,
    tempoIncompleto: e.status !== "Pendente" && primeiro === null || e.status === "Em execução" && ativo === null,
  };
}

export function requisitosConcluidos(e) {
  return !(e.checklist || []).some((p) => p.obrigatorio !== false && p.feito !== true) &&
    (!e.fotoObrigatoria || temFotoExecucao(e));
}

export function temFotoExecucao(e) {
  const historico = e.historico || [];
  const reinicio = historico.findLastIndex((h) => h.comando === "Retrabalho");
  // Fotos de um ciclo reprovado não comprovam a correção. PDFs antigos continuam
  // acessíveis no histórico, mas não satisfazem uma nova exigência de fotografia.
  return historico.slice(reinicio + 1).some((h) => h.foto && h.fotoTipo === "imagem");
}

export function validarExecucaoConcluida(o) {
  const etapas = normalizarEtapas(o);
  ok(etapas.length > 0 && etapas.every((e) => encerrada(e) && requisitosConcluidos(e)),
    "Conclua todas as etapas e os requisitos da execução antes de finalizar o produto.");
  ok((o.linhas || []).every((l) => l.usado === l.total && !l.falta),
    "Confira as retiradas dos materiais antes de finalizar o produto.");
}

export function projetarExecucao(o, agora = new Date().toISOString()) {
  const etapas = normalizarEtapas(o).map((e) => ({
    ...e, ...tempoEtapa(e, agora, aberto(o)), fotoExecucaoValida: temFotoExecucao(e),
  }));
  const concluidas = etapas.filter(encerrada).length;
  const inicio = etapas.map((e) => e.iniciadaEm).filter(Boolean).sort()[0] || null;
  const fim = etapas.length && concluidas === etapas.length
    ? etapas.map((e) => e.concluidaEm).filter(Boolean).sort().at(-1) || null : null;
  return {
    ...o,
    etapas,
    execucao: {
      ...o.execucao,
      sequencial: o.execucao?.sequencial === true,
      concluidas,
      total: etapas.length,
      progresso: etapas.length ? Math.round(concluidas * 100 / etapas.length) : 0,
      segundos: etapas.reduce((s, e) => s + e.segundos, 0),
      previstoMinutos: etapas.reduce((s, e) => s + Number(e.previstoMinutos || 0), 0),
      iniciadaEm: inicio,
      concluidaEm: fim,
      segundosDecorridos: inicio ? Math.max(0, Math.floor(((data(fim || o.canceladaEm || agora) ?? Date.now()) - data(inicio)) / 1000)) : 0,
      prontaParaQualidade: etapas.length > 0 && etapas.every((e) => encerrada(e) && requisitosConcluidos(e)) &&
        (o.linhas || []).every((l) => l.usado === l.total && !l.falta),
    },
  };
}

async function responsaveis(db, ids, anteriores = []) {
  ok(Array.isArray(ids) && ids.length <= 100, "Selecione até 100 responsáveis válidos.");
  const selecionados = [...new Set(ids.map(natural))];
  const pessoas = new Map(anteriores.map((p) => [Number(p.id), p]));
  const ativos = selecionados.length ? await db(
    "SELECT id,nome,foto_url FROM usuarios WHERE ativo=1 AND id IN (" + selecionados.map(() => "?").join(",") + ")",
    selecionados,
  ) : [];
  for (const p of ativos) pessoas.set(Number(p.id), { id: Number(p.id), nome: p.nome, foto_url: p.foto_url || null });
  ok(selecionados.every((id) => pessoas.has(id)), "Um responsável está indisponível. Atualize a equipe.");
  return selecionados.map((id) => pessoas.get(id));
}

function configurarChecklist(novos, anteriores) {
  ok(Array.isArray(novos) && novos.length <= 80, "Informe até 80 itens no checklist da etapa.");
  const porId = new Map(anteriores.map((p) => [p.id, p]));
  const usados = new Set(), nomes = new Set();
  const checklist = novos.map((p) => {
    ok(p && typeof p === "object", "Confira o checklist.");
    const titulo = nome(p.nome, 250);
    const anterior = p.id ? porId.get(texto(p.id, 100)) : anteriores.find((x) => x.nome === titulo);
    ok(!p.id || anterior, "O checklist mudou. Atualize a ordem.");
    const id = anterior?.id || randomUUID();
    ok(!usados.has(id) && !nomes.has(titulo.toLocaleLowerCase("pt-BR")), "Remova itens repetidos do checklist.");
    ok(p.obrigatorio === undefined || typeof p.obrigatorio === "boolean", "Confira a obrigatoriedade do checklist.");
    const obrigatorio = p.obrigatorio ?? anterior?.obrigatorio ?? true;
    ok(!anterior?.feito || (titulo === anterior.nome && obrigatorio === anterior.obrigatorio),
      "Preserve os itens do checklist já executados.");
    usados.add(id); nomes.add(titulo.toLocaleLowerCase("pt-BR"));
    return { ...(anterior || {}), id, nome: titulo, obrigatorio, feito: anterior?.feito === true };
  });
  ok(anteriores.every((p) => !p.feito || usados.has(p.id)), "Não remova itens do checklist já executados.");
  return checklist;
}

const configuracao = (e) => ({
  nome: e.nome, descricao: e.descricao, previstoMinutos: e.previstoMinutos,
  fotoObrigatoria: e.fotoObrigatoria,
  checklist: e.checklist.map((p) => ({ id: p.id, nome: p.nome, obrigatorio: p.obrigatorio })),
  responsaveis: e.responsaveis.map((p) => Number(p.id)),
});

export async function configurarRoteiro(db, o, b, u, agora = new Date().toISOString()) {
  ok(o && o.produto && !o.os && aberto(o) && !o.provisoria, "Esta ordem não permite configurar a execução.");
  ok(!o.prontas, "Há unidades prontas. Preserve o roteiro usado na fabricação.");
  ok(Array.isArray(b.etapas) && b.etapas.length > 0 && b.etapas.length <= 80, "Defina de 1 a 80 etapas de execução.");
  ok(typeof b.sequencial === "boolean", "Informe se a execução segue a sequência das etapas.");
  const anteriores = normalizarEtapas(o), porId = new Map(anteriores.map((e) => [e.id, e]));
  const ids = new Set(), nomes = new Set(), renomeadas = new Map(), etapas = [];
  for (const proposta of b.etapas) {
    ok(proposta && typeof proposta === "object", "Confira as etapas.");
    const anterior = proposta.id ? porId.get(texto(proposta.id, 100)) : null;
    ok(!proposta.id || anterior, "O roteiro mudou. Atualize a ordem.");
    const id = anterior?.id || randomUUID(), titulo = nome(proposta.nome);
    ok(!ids.has(id) && !nomes.has(titulo.toLocaleLowerCase("pt-BR")), "Use etapas com identificadores e nomes diferentes.");
    const minutos = numero(proposta.previstoMinutos ?? anterior?.previstoMinutos ?? 0) / 100;
    ok(minutos <= 525600, "Informe até 525.600 minutos por etapa.");
    ok(proposta.fotoObrigatoria === undefined || typeof proposta.fotoObrigatoria === "boolean", "Confira a exigência de foto.");
    const e = {
      ...(anterior || { status: "Pendente", historico: [] }), id, nome: titulo,
      descricao: texto(proposta.descricao ?? anterior?.descricao ?? titulo, 3000),
      previstoMinutos: minutos,
      fotoObrigatoria: proposta.fotoObrigatoria ?? anterior?.fotoObrigatoria ?? false,
      checklist: configurarChecklist(proposta.checklist ?? anterior?.checklist ?? [], anterior?.checklist || []),
      responsaveis: proposta.responsaveis === undefined ? anterior?.responsaveis || []
        : await responsaveis(db, proposta.responsaveis, anterior?.responsaveis),
    };
    ok(!anterior || !encerrada(anterior) || iguais(configuracao(e), configuracao(anterior)),
      "Etapas concluídas não podem ser alteradas.");
    if (anterior && anterior.nome !== e.nome) renomeadas.set(anterior.nome, e.nome);
    ids.add(id); nomes.add(titulo.toLocaleLowerCase("pt-BR")); etapas.push(e);
  }
  for (const e of anteriores) {
    if (ids.has(e.id)) continue;
    ok(!e.historico.length && !encerrada(e) && !(o.linhas || []).some((l) => l.etapa === e.nome),
      "Não remova etapas com materiais, execução ou evidências registradas.");
  }
  // Não deslocar processos já realizados: o roteiro futuro pode ser reorganizado.
  for (const [i, e] of anteriores.entries())
    if (iniciada(e) || encerrada(e))
      ok(etapas[i]?.id === e.id, "Preserve a ordem das etapas já iniciadas.");
  if (b.sequencial) {
    ok(etapas.filter((e) => e.status === "Em execução").length <= 1, "Pause as etapas paralelas antes de usar uma sequência.");
    for (const [i, e] of etapas.entries())
      if (["Em execução", "Pausada", "Retrabalho"].includes(e.status))
        ok(etapas.slice(0, i).every(encerrada), "Etapas já iniciadas devem ficar após etapas concluídas na sequência.");
  }
  for (const l of o.linhas || []) if (renomeadas.has(l.etapa)) l.etapa = renomeadas.get(l.etapa);
  o.etapas = etapas;
  const historico = o.execucao?.historico || [];
  o.execucao = { sequencial: b.sequencial, historico: [...historico, {
    autor: u.nome, usuario: u.id, em: agora, comando: "Configurar roteiro",
    etapas: etapas.map(configuracao),
  }] };
  // Um novo processo tira a OP da fila de inspeção, sem fabricar unidades por este caminho.
  atualizarStatusExecucao(o);
}

export function atualizarStatusExecucao(o) {
  const etapas = o.etapas || [];
  if (etapas.length && etapas.every(encerrada)) o.status = o.os ? "Concluída" : o.prontas ? "Parcial" : "Em teste";
  else if (etapas.some((e) => e.status === "Em execução")) o.status = "Em execução";
  else if (etapas.some((e) => e.status === "Retrabalho")) o.status = "Retrabalho";
  else if (etapas.some((e) => e.status === "Pausada")) o.status = "Pausada";
  else if (["Em teste", "Parcial"].includes(o.status) || etapas.some(iniciada)) o.status = "Em execução";
}

export async function executarEtapa(db, o, b, u, anexo, agora = new Date().toISOString()) {
  ok(o && aberto(o) && !o.provisoria, "Ordem indisponível para execução.");
  const etapas = normalizarEtapas(o), indice = natural(b.etapa) - 1;
  const e = ok(etapas[indice], "Etapa não localizada.");
  ok(!b.etapaId || b.etapaId === e.id, "O roteiro mudou. Atualize a etapa.");
  const opcoes = {
    Pendente: ["Iniciar", "Salvar"], "Em execução": ["Pausar", "Concluir", "Salvar"],
    Pausada: ["Retomar", "Salvar"], Retrabalho: ["Iniciar", "Salvar"],
  };
  ok(opcoes[e.status]?.includes(b.comando), "Transição de etapa inválida.");
  if (["Iniciar", "Retomar", "Concluir"].includes(b.comando) && o.execucao?.sequencial === true)
    ok(etapas.slice(0, indice).every(encerrada), "Conclua as etapas anteriores antes de avançar na sequência.");
  const linhas = (o.linhas || []).filter((l) => l.etapa === e.nome);
  if (["Iniciar", "Retomar", "Concluir"].includes(b.comando))
    ok(linhas.every((l) => !l.falta), "Faltam materiais para esta etapa.");
  if (b.comando === "Concluir")
    ok(linhas.every((l) => l.usado === l.total), "Confirme primeiro a retirada dos materiais.");
  if (b.descricao !== undefined) e.descricao = texto(b.descricao, 3000);
  if (b.responsaveis !== undefined) e.responsaveis = await responsaveis(db, b.responsaveis, e.responsaveis);
  if (b.feitos !== undefined) {
    ok(Array.isArray(b.feitos) && b.feitos.length === e.checklist.length && b.feitos.every((v) => typeof v === "boolean"),
      "Confira todos os itens do checklist.");
    e.checklist = e.checklist.map((p, i) => p.feito === b.feitos[i] ? p : {
      ...p, feito: b.feitos[i], autor: { id: u.id, nome: u.nome }, em: agora,
    });
  }
  const obs = b.comando === "Pausar" ? nome(b.obs, 3000) : texto(b.obs, 3000);
  const foto = await anexo(o.os ? "foto" : "execucao_foto", o.id);
  const h = { autor: u.nome, usuario: u.id, em: agora, acao: "etapa", comando: b.comando, obs, foto,
    ...(foto && !o.os ? { fotoTipo: "imagem" } : {}),
    checklist: e.checklist.map((p) => ({ id: p.id, feito: p.feito })),
    responsaveis: e.responsaveis.map((p) => p.id),
  };
  e.historico = [...e.historico, h];
  if (b.comando === "Concluir") {
    ok(!e.checklist.some((p) => p.obrigatorio && !p.feito), "Complete o checklist obrigatório antes de concluir a etapa.");
    ok(!e.fotoObrigatoria || temFotoExecucao(e), "Anexe a foto obrigatória deste ciclo antes de concluir a etapa.");
  }
  if (b.comando !== "Salvar") e.status = { Iniciar: "Em execução", Retomar: "Em execução", Pausar: "Pausada", Concluir: "Concluída" }[b.comando];
  e.obs = obs;
  // Nunca aceitar tempo, status, autor ou evidências enviados fora dos campos definidos.
  o.etapas = etapas.map((x, i) => i === indice ? e : x);
  atualizarStatusExecucao(o);
}

export function registrarRetrabalho(o, u, agora = new Date().toISOString()) {
  const e = o.etapas.at(-1);
  ok(e, "A ordem não tem uma etapa para retrabalho.");
  e.status = "Retrabalho";
  (e.historico ??= []).push({ autor: u.nome, usuario: u.id, em: agora, acao: "qualidade", comando: "Retrabalho", obs: "Inspeção de qualidade reprovada." });
  // Um checklist já marcado não comprova uma nova execução após a reprovação.
  e.checklist = (e.checklist || []).map((p) => ({ ...p, feito: false }));
}

export function registrarCancelamento(o, u, agora = new Date().toISOString()) {
  o.canceladaEm = agora;
  for (const e of o.etapas || []) {
    if (e.status !== "Em execução") continue;
    (e.historico ??= []).push({ autor: u.nome, usuario: u.id, em: agora, acao: "cancelar", comando: "Cancelar", obs: "Ordem de produção cancelada." });
    e.status = "Pausada";
  }
}

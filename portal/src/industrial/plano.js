import { falhar, natural, numero, texto, dia } from "../oficina/base.js";
export const Q = 10000;
export function ok(v, m = "Operação inválida.") {
  if (!v) falhar(409, m);
  return v;
}
export function nome(v, n = 140) {
  return ok(texto(v, n), "Preencha os campos obrigatórios.");
}
export const qtd = (v) => ok(numero(v, 4), "Informe quantidade positiva.");
export function escala(v) {
  return ok(Number.isSafeInteger(v) && v >= 0 && v < 1e13, "Quantidade fora do limite.") && v;
}
export function validar(m, n) {
  escala(n);
  ok(!m.inteiro || n % Q === 0, "Use unidades inteiras de " + m.nome);
  return n;
}
export const aberto = (o) => !["Concluída", "Cancelada"].includes(o.status);
export const saldo = (m) => m.fisico - m.externo - m.bloqueio;
export const custo = (m, n) =>
  m.custo == null ? null : Math.round(((m.media ?? m.custo) * n) / Q);
export const soma = (valores) =>
  valores.includes(null) ? null : valores.reduce((a, b) => a + b, 0);
export const ativo = (c) => !["Recebida", "Cancelada"].includes(c.status);
export const entrega = (c) => c.ofertas?.[c.escolha];
export function ficha(itens, id, b) {
  const m = ok(itens[id], "Cadastre o produto.");
  ok(Array.isArray(b.linhas) && b.linhas.length && b.linhas.length <= 100, "Inclua os materiais.");
  const linhas = b.linhas.map((l) => {
    const item = natural(l.item),
      mat = ok(itens[item], "Material não configurado.");
    const uso = validar(mat, qtd(l.uso)),
      perda = numero(l.perda || 0, 4);
    ok(!mat.barra || uso + perda <= mat.fator, "Segmento maior que a barra.");
    validar(mat, uso + perda);
    return { item, uso, perda, etapa: nome(l.etapa) };
  });
  const caminho = new Set();
  function visitar(k) {
    ok(!caminho.has(k) && caminho.size < 15, "Composição circular ou com mais de 15 níveis.");
    caminho.add(k);
    for (const l of k === id ? linhas : itens[k]?.ficha?.linhas || []) visitar(l.item);
    caminho.delete(k);
  }
  visitar(id);
  const lista = b.criterios ?? [b.teste];
  ok(
    Array.isArray(lista) && lista.length > 0 && lista.length <= 40,
    "Informe de 1 a 40 critérios de aprovação.",
  );
  const criterios = lista.map((x) => nome(x, 450));
  ok(
    new Set(criterios.map((t) => t.toLowerCase())).size === criterios.length,
    "Remova critérios repetidos.",
  );
  return {
    linhas,
    rev: (m.ficha?.rev || 0) + 1,
    horas: numero(b.horas || 0, 2),
    taxa: numero(b.taxa || 0),
    indireto: numero(b.indireto || 0),
    teste: criterios[0],
    criterios,
  };
}
// Melhor encaixe: consumir primeiro o menor retalho que comporte o segmento.
export function cortar(barras, tamanho, n, novo, registrar) {
  let falta = 0;
  ok(n <= 10000, "Limite de 10 mil cortes por operação.");
  for (let i = 0; i < n; i++) {
    let j = -1;
    barras.forEach((v, k) => {
      if (v >= tamanho && (j < 0 || v < barras[j])) j = k;
    });
    if (j < 0) {
      falta++;
      if (!novo) continue;
      j = barras.push(novo) - 1;
    }
    registrar?.(j, tamanho);
    barras[j] -= tamanho;
    if (!barras[j]) barras.splice(j, 1);
  }
  return falta;
}
export function disponivel(s) {
  const pool = {},
    ordens = Object.values(s.ordens).filter(aberto);
  for (const m of Object.values(s.itens))
    pool[m.id] = { livre: saldo(m), barras: [...m.barras], prometido: 0 };
  for (const o of ordens)
    for (const l of o.linhas) {
      const p = pool[l.item];
      p.livre -= l.reserva;
      if (l.corte && l.reserva)
        ok(
          !cortar(p.barras, l.corte, l.reserva / l.corte),
          "As reservas de corte precisam ser revistas.",
        );
    }
  for (const u of Object.values(s.series)) if (u.reservada && !u.saiu) pool[u.item].livre -= Q;
  for (const c of Object.values(s.compras))
    if (ativo(c) && c.status !== "Recusada") pool[c.item].prometido += c.quantidade - c.recebido;
  return pool;
}
export function nova(s, produto, quantidade, dados = {}, pai = null) {
  const id = ++s.seq,
    m = s.itens[produto],
    f = m?.ficha;
  if (produto) ok(f, "Falta ficha técnica de " + m?.nome);
  const linhas = (f?.linhas || dados.linhas).map((l) => {
    const mat = ok(s.itens[l.item], "Configure todos os materiais.");
    const unit = l.uso + (l.perda || 0);
    ok(!mat.barra || unit <= mat.fator, "Corte maior que a barra.");
    const total = validar(mat, unit * quantidade);
    return { ...l, total, corte: mat.barra ? unit : 0, reserva: 0, usado: 0, gasto: 0 };
  });
  return (s.ordens[id] = {
    id,
    produto,
    quantidade,
    pai,
    rev: f?.rev,
    teste: f?.teste,
    criterios: f?.criterios ?? (f?.teste ? [f.teste] : undefined),
    horas: f?.horas || 0,
    taxa: f?.taxa || 0,
    indireto: f?.indireto || 0,
    status: "Planejada",
    prontas: 0,
    linhas,
    prazo: dados.prazo || "",
    cliente: dados.cliente || "",
    pedido: dados.pedido || "",
    ...(dados.finalidade ? { finalidade: dados.finalidade } : {}),
    responsavel: dados.responsavel || "",
    ...(dados.responsavelId ? {responsavelId:dados.responsavelId} : {}),
    os: dados.os || null,
    etapas: [...new Set(linhas.map((l) => l.etapa))].map((nome) => ({ nome, status: "Pendente" })),
  });
}
function solicitar(s, m, n, ordem, embalagens = 0) {
  const pacotes = !n
    ? 0
    : Math.max(
        m.minimoCompra,
        Math.ceil((embalagens || Math.ceil(n / m.fator)) / m.multiplo) * m.multiplo,
      );
  ok(!m.barra || pacotes <= 10000, "Divida a compra em até 10 mil barras.");
  const id = ++s.seq;
  s.compras[id] = {
    id,
    item: m.id,
    ordem,
    necessidade: n,
    quantidade: escala(pacotes * m.fator),
    fator: m.fator,
    unidade: m.embalagem,
    recebido: 0,
    status: "Cotação",
    ofertas: [],
    rev: 1,
    historico: [],
  };
  return s.compras[id];
}
export function solicitarManual(s, m, b, u) {
  ok(!m.fabricar, "Este item é de fabricação interna; utilize a produção.");
  const quantidade = validar(m, qtd(b.quantidade));
  const motivo = nome(b.motivo, 500);
  const prioridade = nome(b.prioridade);
  ok(["Normal", "Alta", "Urgente"].includes(prioridade), "Prioridade inválida.");
  const prazo = dia(b.prazo);
  ok(prazo >= new Date().toLocaleDateString("sv-SE", {timeZone:"America/Sao_Paulo"}), "Informe um prazo válido.");
  const existente = Object.values(s.compras).find(c => c.item === m.id && ativo(c) && c.status !== "Recusada");
  ok(!existente, existente ? "Já existe a solicitação SC-" + existente.id + " para este material. Consulte Compras." : "");
  const c = solicitar(s, m, quantidade, null);
  c.solicitante = u.nome; c.motivo = motivo; c.prioridade = prioridade; c.prazo = prazo;
  c.historico.push({acao:"Solicitação manual",autor:u.nome,em:new Date().toISOString(),motivo,prioridade,prazo});
  planejar(s);
  return c;
}
export function planejar(s, { repor = [], simular = false } = {}) {
  const pool = disponivel(s);
  let count = 0;
  // Cobertura já destinada a uma ordem tem prioridade sobre novas solicitações.
  const fila = Object.values(s.ordens)
    .filter(aberto)
    .sort((a, b) => a.id - b.id);
  for (const o of fila)
    for (const l of o.linhas) {
      const m = s.itens[l.item],
        p = pool[l.item];
      const pendente = l.total - l.usado - l.reserva;
      if (pendente <= 0) continue;
      let n = Math.min(pendente, Math.max(0, p.livre));
      if (l.corte) {
        n = Math.floor(n / l.corte);
        n = (n - cortar(p.barras, l.corte, n)) * l.corte;
      }
      l.reserva += n;
      p.livre -= n;
    }
  const futuros = {};
  for (const c of Object.values(s.compras))
    if (ativo(c) && c.status !== "Recusada") {
      const m = s.itens[c.item],
        n = c.quantidade - c.recebido;
      if (m.barra) ok(Number.isInteger(n / m.fator) && n / m.fator <= 10000);
      if (m.barra) (futuros[m.id] ??= []).push(...Array(n / m.fator).fill(m.fator));
    }
  function processar(o, filha = false) {
    ok(++count < 3000, "Revise o volume de ordens em aberto.");
    let falta = false;
    for (const [idx, l] of o.linhas.entries()) {
      const m = s.itens[l.item],
        p = pool[l.item];
      const faltam = Math.max(0, l.total - l.usado - l.reserva);
      falta ||= faltam > 0;
      l.falta = faltam;
      l.coberto = 0;
      if (!faltam || o.provisoria) continue;
      if (m.fabricar) {
        const outras = Object.values(s.ordens).filter(
          (x) => x.pai === o.id && x.indice === idx && aberto(x),
        );
        l.coberto = outras.reduce((a, x) => a + (x.quantidade - x.prontas) * Q, 0);
        if (faltam > l.coberto) {
          const n = natural((faltam - l.coberto) / Q);
          const sub = nova(s, l.item, n, { prazo: o.prazo, responsavel: o.responsavel, responsavelId:o.responsavelId }, o.id);
          sub.indice = idx;
          for (const r of sub.linhas) {
            const pp = pool[r.item];
            let v = Math.max(0, Math.min(r.total, pp.livre));
            if (r.corte) {
              const nn = Math.floor(v / r.corte);
              v = (nn - cortar(pp.barras, r.corte, nn)) * r.corte;
            }
            r.reserva = v;
            pp.livre -= v;
          }
          processar(sub, true);
          l.coberto += n * Q;
        }
      } else {
        const recusa = Object.values(s.compras).some(
          (c) => c.item === m.id && c.ordem === o.id && c.status === "Recusada",
        );
        const barras = (futuros[m.id] ??= []);
        let comprar = 0;
        if (l.corte) {
          comprar = cortar(barras, l.corte, faltam / l.corte, m.fator);
          l.coberto = Math.max(0, faltam - comprar * m.fator);
        } else l.coberto = Math.min(faltam, p.prometido);
        if (!recusa && (comprar || (!l.corte && faltam > l.coberto))) {
          const c = solicitar(
            s,
            m,
            l.corte ? comprar * m.fator : faltam - l.coberto,
            o.id,
            comprar,
          );
          p.prometido += c.quantidade;
          if (l.corte && c.quantidade > comprar * m.fator)
            barras.push(...Array(c.quantidade / m.fator - comprar).fill(m.fator));
        }
        p.prometido = Math.max(0, p.prometido - faltam);
      }
    }
    if (["Planejada", "Aguardando material", "Liberada"].includes(o.status))
      o.status = falta ? "Aguardando material" : "Liberada";
  }
  for (const o of fila) processar(o);
  if (!simular)
    for (const id of new Set(repor)) {
      const m = s.itens[id],
        p = pool[id],
        atual = m.gatilhoLivre ? p.livre : m.fisico;
      if (
        m.fabricar ||
        atual > m.minimo ||
        Object.values(s.compras).some((c) => c.item === id && !c.ordem && ativo(c))
      )
        continue;
      const n = Math.max(0, m.alvo - atual - p.prometido);
      if (n || (!m.alvo && !p.prometido)) solicitar(s, m, n, null);
    }
  return pool;
}
export function prever(s, b) {
  const copia = structuredClone(s),
    antes = s.seq;
  const id = natural(b.item),
    n = natural(b.quantidade);
  ok(n <= 1000 && s.itens[id]?.inteiro, "Informe até 1.000 unidades de um produto inteiro.");
  const pedido = texto(b.pedido), cliente = texto(b.cliente);
  const finalidade = b.finalidade == null ? (pedido || cliente ? "encomenda" : "estoque") : b.finalidade;
  ok(["estoque", "interna", "encomenda"].includes(finalidade), "Selecione a finalidade da produção.");
  if (finalidade === "encomenda") {
    if (b.finalidade != null) ok(pedido, "Informe o número do pedido comercial.");
    if (pedido || b.finalidade != null) ok(cliente, "Informe o cliente da encomenda.");
  }
  const op = nova(copia, id, n, {
    prazo: dia(b.prazo),
    responsavel: nome(b.responsavel),
    ...(b.responsavelId ? {responsavelId:natural(b.responsavelId)} : {}),
    finalidade,
    cliente: finalidade === "encomenda" ? cliente : "",
    pedido: finalidade === "encomenda" ? pedido : "",
  });
  planejar(copia, { simular: true });
  const ordens = Object.values(copia.ordens).filter((x) => x.id > antes);
  const compras = Object.values(copia.compras).filter((x) => x.id > antes);
  const inicial = disponivel(s);
  for (const ordem of ordens)
    for (const l of ordem.linhas) {
      l.fisicoInicial = s.itens[l.item].fisico;
      l.livreInicial = inicial[l.item].livre;
    }
  function estimar(o) {
    const total = soma(
      o.linhas.map((l, i) => {
        const filhas = ordens.filter((x) => x.pai === o.id && x.indice === i);
        return filhas.length
          ? soma([l.reserva ? custo(copia.itens[l.item], l.reserva) : 0, ...filhas.map(estimar)])
          : custo(copia.itens[l.item], l.total);
      }),
    );
    o.previsto =
      total == null
        ? null
        : total + Math.round(((o.horas * o.taxa) / 100 + o.indireto) * o.quantidade);
    return o.previsto;
  }
  estimar(op);
  return { ordens, compras, op, copia };
}

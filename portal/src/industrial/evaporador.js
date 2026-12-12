import { Q, ficha, ok, prever, disponivel, nome } from "./plano.js";
import { operar } from "./producao.js";
import { comprar } from "./compras.js";
import { numero, natural, chave, dia } from "../oficina/base.js";
import { createHash } from "node:crypto";
const adicionais = [
  // descrição, unidade, uso, saldo, conteúdo da embalagem, preço por unidade base, etapa
  ["Espuma de vedação", "m", 0.8, 10, 10, 5, "Cuba"],
  ["Arame de solda inox", "g", 35, 500, 1000, 0.12, "Cilindro"],
  ["Silicone neutro", "g", 45, 280, 280, 0.1, "Cuba"],
  ["Solda de prata", "g", 8, 50, 50, 5, "Cilindro"],
  ["Fluxo para solda de prata", "g", 4, 100, 100, 0.25, "Cilindro"],
  ["Chapa inox para cuba", "m²", 0.75, 4, 2, 230, "Cuba"],
  ["Parafuso inox M6", "UN", 10, 100, 100, 0.35],
  ["Porca inox M6", "UN", 10, 100, 100, 0.25],
  ["Arruela lisa inox", "UN", 10, 100, 100, 0.12],
  ["Anel de vedação", "UN", 2, 10, 10, 3.5, "Cilindro"],
  ["Fita de alumínio", "m", 1.2, 20, 20, 1.5],
  ["Isolante térmico", "m²", 0.4, 3, 3, 38, "Cuba"],
  ["Conexão de cobre", "UN", 2, 10, 10, 9, "Cilindro"],
  ["Abraçadeira inox", "UN", 2, 10, 10, 4],
  ["Disco de corte", "UN", 1, 5, 5, 6, "Cuba"],
  ["Lixa para inox", "UN", 1, 10, 10, 3, "Cuba"],
  ["Desengraxante", "mL", 50, 1000, 1000, 0.03, "Cuba"],
  ["Pano de limpeza", "UN", 2, 20, 20, 1.2],
  ["Etiqueta de identificação", "UN", 1, 50, 50, 0.4],
  ["Filme de proteção", "m", 1.5, 20, 20, 1.8],
];
export function iniciar() {
  const s = {
    versao: 1,
    seq: 0,
    itens: {},
    ordens: {},
    compras: {},
    series: {},
    titulos: {},
    previsoes: {},
    eventos: [],
    gas: { vazao: 12, minutos: 20 },
  };
  const linhas = [[], [], [], []];
  function material(
    id,
    nome,
    unidade,
    uso,
    saldo,
    fator,
    preco,
    grupo,
    embalagem = "Pacote",
    barra = false,
  ) {
    const fabricar = id <= 3;
    s.itens[id] = {
      id,
      nome,
      codigo: "EV-" + String(id).padStart(3, "0"),
      unidade,
      deposito: "Piloto",
      fisico: saldo * Q,
      custo: Math.round(preco * 100),
      fator: fator * Q,
      embalagem,
      barra,
      barras: barra && saldo ? [saldo * Q] : [],
      inteiro: unidade === "UN" || unidade === "lata",
      fabricar,
      externo: 0,
      bloqueio: 0,
      minimo: 0,
      alvo: 0,
      multiplo: 1,
      minimoCompra: 1,
    };
    if (uso)
      linhas[grupo === "Cuba" ? 2 : grupo === "Cilindro" ? 3 : 1].push({
        item: id,
        uso,
        etapa: grupo || "Montagem",
      });
  }
  material(1, "Evaporador completo", "UN", 0, 0, 1, 0, null, "Unidade");
  material(2, "Cuba", "UN", 1, 0, 1, 0, null, "Unidade");
  material(3, "Cilindro", "UN", 1, 0, 1, 0, null, "Conjunto");
  material(4, "Espuma expansiva", "lata", 2, 2, 1, 32, "Cuba", "Lata");
  material(5, "Tubo de cobre", "m", 3, 6, 6, 24, "Cilindro", "Rolo");
  material(6, "Tubo de cilindro", "m", 1, 0, 6, 85, "Cilindro", "Barra", true);
  linhas[3].push({ item: 6, uso: 1, etapa: "Cilindro" });
  material(7, "Arame de cobre • panqueca", "m", 1, 6, 6, 12, "Cilindro", "Panqueca");
  material(8, "Argônio para solda", "L", 240, 500, 6000, 0.06, "Cilindro", "Recarga");
  adicionais.forEach((r, i) => material(9 + i, ...r));
  for (const id of [2, 3, 1]) {
    const m = s.itens[id];
    m.ficha = ficha(s.itens, id, {
      linhas: linhas[id],
      teste: "Registrar inspeção de treinamento • " + m.nome,
    });
    m.custo = m.ficha.linhas.reduce(
      (a, l) => a + Math.round((s.itens[l.item].custo * l.uso) / Q),
      0,
    );
  }
  return s;
}
export function painel(s) {
  const pool = disponivel(s);
  for (const m of Object.values(s.itens)) m.livre = pool[m.id].livre;
  return s;
}
const assinar = ({ ordens, compras }) =>
  createHash("sha256")
    .update(JSON.stringify([ordens, compras]))
    .digest("hex");
export async function simular(s, u, b, anexo) {
  chave(b.chave);
  if (s.eventos.some((e) => e.chave === b.chave)) return { repetido: true };
  ok(s.versao === b.versao, "Atualize o piloto antes de continuar.");
  const id = Number(b.id),
    c = s.compras[id],
    hoje = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  const semBanco = () => {
    throw Error("Operação indisponível no piloto");
  };
  if (b.acao === "prever") {
    const r = prever(s, b);
    return { ordens: r.ordens, compras: r.compras, assinatura: assinar(r) };
  }
  if (b.acao === "gas") {
    const vazao = numero(b.vazao) / 100,
      minutos = numero(b.minutos) / 100;
    const uso = Math.round(vazao * minutos * Q);
    ok(uso > 0 && uso <= 100000 * Q, "Revise a vazão e o tempo.");
    const m = s.itens[3],
      f = m.ficha;
    ok(
      f.linhas.filter((l) => l.item === 8).length === 1,
      "Mantenha uma linha de argônio na ficha de Cilindro.",
    );
    (m.anteriores ??= []).push(f);
    m.ficha = {
      ...f,
      rev: f.rev + 1,
      linhas: f.linhas.map((l) => (l.item === 8 ? { ...l, uso } : l)),
    };
    s.gas = { vazao, minutos };
  } else if (b.acao === "exemplos") {
    ok(
      c?.quantidade && ["Cotação", "Revisão"].includes(c.status) && !c.ofertas.some(Boolean),
      "Use uma solicitação sem propostas.",
    );
    const m = s.itens[c.item];
    for (let slot = 1; slot <= 3; slot++) {
      const preco = (
        Math.max(1, Math.round(((m.custo * c.fator) / Q) * (1 + (slot - 1) * 0.05))) / 100
      ).toFixed(2);
      const fornecedor = "Fornecedor piloto " + slot,
        caixas = c.quantidade / c.fator;
      const data = (d) => new Date(Date.now() + 86400000 * d).toISOString().slice(0, 10);
      await comprar(
        semBanco,
        s,
        u,
        {
          acao: "proposta",
          id,
          slot,
          fornecedor,
          cnpj: "0000000000000" + slot,
          numero: "SIM-" + id + "-" + slot,
          caixas,
          fator: c.fator / Q,
          preco,
          forma: "Simulada",
          prevista: data(8 - slot * 2),
          validade: data(30),
        },
        () =>
          anexo(
            "exemplo",
            id,
            [
              "TREINAMENTO • SEM VALOR COMERCIAL",
              fornecedor,
              m.nome,
              caixas + " × " + m.embalagem + " de " + c.fator / Q + " " + m.unidade,
              "Preço por embalagem R$ " + preco,
              "Total R$ " + (caixas * Number(preco)).toFixed(2),
              "Entrega " + data(8 - slot * 2),
              "Validade " + data(30),
            ].join("\n"),
          ),
      );
    }
  } else if (b.acao === "baixa") {
    const t = ok(s.titulos[natural(id)]),
      v = numero(b.valor);
    ok(t.versao === b.rev && v > 0 && v <= t.total - t.pago, "Confira saldo e versão.");
    (t.baixas ??= []).push({
      data: dia(b.data),
      conta: nome(b.conta),
      valor: v,
      arquivo: await anexo("comprovante", id),
    });
    t.pago += v;
    t.versao++;
    t.situacao = t.pago === t.total ? "Liquidado" : "Parcial";
  } else {
    ok(
      [
        "entrada",
        "ficha",
        "previsao",
        "confirmar",
        "cancelar",
        "retirar",
        "devolver",
        "etapa",
        "qualidade",
        "expedir",
        "definir",
        "proposta",
        "enviar",
        "decidir",
        "revisar",
        "pedido",
        "receber",
        "pagar",
        "faturar",
      ].includes(b.acao),
      "Ação indisponível no piloto.",
    );
    if (!(await operar(semBanco, s, u, b, anexo))) await comprar(semBanco, s, u, b, anexo, true);
    if (b.acao === "ficha" && id === 3) s.gas = null;
  }
  s.versao++;
  s.eventos.unshift({
    chave: b.chave,
    nome: u.nome,
    acao: b.acao,
    criado: new Date().toISOString(),
    referencia: id || s.seq,
  });
  return { ok: true };
}

import { createHash } from "node:crypto";
import { alterar, chave, falhar, natural, texto } from "./base.js";

export const situacoesOrcamento = ["Em orçamento", "Em análise", "Aprovado", "Recusado"];

function chaveDaOrdem(operacao, id) {
  const h = createHash("sha256").update(operacao + ":" + id).digest("hex");
  return h.slice(0,8) + "-" + h.slice(8,12) + "-4" + h.slice(13,16) + "-a" + h.slice(17,20) + "-" + h.slice(20,32);
}

function servicoParaEdicao(s) {
  const centavos = Number(s.preco);
  if (!Number.isSafeInteger(centavos) || centavos < 0) falhar(409, "Preço do orçamento inválido. Revise a OS individualmente.");
  return {
    nome: s.nome, modelo: s.modelo || null, preco: (centavos / 100).toFixed(2),
    materiais: (s.materiais || []).map(m => ({
      estoque: m.estoque, quantidade: String(m.quantidade).replace(",", "."),
      ...(m.custo == null ? {} : { custo: m.custo }),
    })),
  };
}

export async function situacaoOrcamentoEmLote(db, body, usuario, permissoes, salvar) {
  const operacao = chave(body.chave);
  const situacao = texto(body.situacao, 50);
  if (!situacoesOrcamento.includes(situacao)) falhar(422, "Situação de orçamento inválida.");
  if (!(situacao === "Aprovado" ? permissoes.aprovar : permissoes.orcamento))
    falhar(403, "Sem permissão para esta situação de orçamento.");
  const motivo = texto(body.motivo, 1000);
  if (!motivo) falhar(422, "Informe o motivo da alteração em lote.");
  if (!Array.isArray(body.ordens) || !body.ordens.length || body.ordens.length > 100)
    falhar(422, "Selecione de 1 a 100 ordens de serviço.");
  const ordens = body.ordens.map(o => ({ id: natural(o?.id), versao: natural(o?.versao) })).sort((a,b) => a.id-b.id);
  if (new Set(ordens.map(o => o.id)).size !== ordens.length) falhar(422, "A seleção contém ordens repetidas.");
  const resultados = [];
  for (const selecionada of ordens) {
    const key = chaveDaOrdem(operacao, selecionada.id);
    try {
      const [osAtual] = await db("SELECT id,versao,excluida_em FROM of_os WHERE id=? FOR UPDATE", [selecionada.id]);
      if (!osAtual || osAtual.excluida_em) falhar(409, "OS indisponível.");
      const [v] = await db("SELECT o.*,v.modo,DATE_FORMAT(v.validade,'%Y-%m-%d') validade,DATE_FORMAT(v.prazo,'%Y-%m-%d') prazo,s.dados servicos FROM of_orcamento o LEFT JOIN of_orcamento_versao v ON v.orcamento=o.id LEFT JOIN of_orcamento_servicos s ON s.orcamento=o.id WHERE o.os=? ORDER BY o.id DESC LIMIT 1", [selecionada.id]);
      if (!v) falhar(409, "A OS não possui orçamento registrado.");
      if (v.situacao === situacao) { resultados.push({ os: selecionada.id, semAlteracao: true }); continue; }
      if (Number(osAtual.versao) !== selecionada.versao) falhar(409, "A OS mudou. Atualize a lista.");
      const resultado = await alterar(db, selecionada.id, { chave: key }, usuario, "orcamento", async os => {
        const servicos = v.servicos ? JSON.parse(v.servicos) : [{ ...v, materiais: JSON.parse(v.materiais) }];
        if (!Array.isArray(servicos) || !servicos.length) falhar(409, "Orçamento sem serviços válidos.");
        return salvar(db, os, {
          chave: key, orcamentoAnterior: v.id, servicos: servicos.map(servicoParaEdicao),
          situacao, motivo, modo: v.modo || "aprovar", validade: v.validade || null, prazo: v.prazo || undefined,
        }, usuario, { of: permissoes });
      });
      resultados.push({ os: selecionada.id, ...resultado });
    } catch (e) {
      if (e.oficina) e.message = "OS RX-" + String(selecionada.id).padStart(6,"0") + " · " + e.message;
      throw e;
    }
  }
  return { ordens: resultados, total: resultados.length, alteradas: resultados.filter(r => !r.semAlteracao).length };
}

import { q } from "../db.js";
import { filtros } from "./repositorio.js";
import { json } from "./modelo.js";
import { padraoSla, prazosChamado } from "./sla.js";

const abertos = "c.status NOT IN ('Concluído','Cancelado') AND NOT EXISTS(SELECT 1 FROM at_lixeira l WHERE l.chamado_id=c.id)";
const agoraSP = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/Sao_Paulo",
  dateStyle: "short",
  timeStyle: "short",
});

// O filtro, os cartões e o indicador consultam os mesmos prazos e marcos.
export async function chamadosAtrasados() {
  const [config] = await q("SELECT dados FROM at_config WHERE chave='sla'");
  const cfg = config ? json(config.dados) : padraoSla;
  if (!cfg.regras.length) {
    const rows = await q(
      "SELECT c.id FROM at_chamados c WHERE " + abertos + " AND c.prazo<CURRENT_DATE",
    );
    return rows.map((row) => row.id);
  }
  const rows =
    await q(`SELECT c.id,c.criado_em,c.prioridade,c.status,c.dados,c.prazo<CURRENT_DATE vencido,
     MAX(CASE WHEN JSON_UNQUOTE(JSON_EXTRACT(r.dados,'$.transicao.status'))=c.status THEN r.criado_em END) entrada_etapa,
     MAX(CASE WHEN r.tipo NOT IN ('abertura','anexo','edicao','resposta') THEN 1 ELSE 0 END) respondido,
     MAX(CASE WHEN r.tipo='diagnostico' THEN 1 ELSE 0 END) diagnosticado
     FROM at_chamados c LEFT JOIN at_registros r ON r.chamado_id=c.id
     WHERE ${abertos} GROUP BY c.id,c.criado_em,c.prioridade,c.status,c.dados,c.prazo`);
  const agora = agoraSP.format(new Date()).replace(",", "");
  return rows
    .filter((c) => {
      if (c.vencido) return true;
      const limites = prazosChamado(
        { ...c, dados: json(c.dados), entrada_etapa: c.entrada_etapa || c.criado_em },
        cfg,
      );
      return Object.entries(limites).some(
        ([alvo, limite]) =>
          !(
            (alvo === "Diagnóstico" && c.diagnosticado) ||
            (alvo === "Primeira resposta" && c.respondido)
          ) && limite < agora,
      );
    })
    .map((c) => c.id);
}
export async function filtrosPainel(query, atrasados) {
  const { where, params } = filtros({ ...query, atraso: "" });
  if (query.atraso !== "1") return { where, params };
  const ids = atrasados || (await chamadosAtrasados());
  return {
    where:
      where +
      (where ? " AND " : " WHERE ") +
      (ids.length ? "c.id IN (" + ids.map(() => "?").join(",") + ")" : "1=0"),
    params: [...params, ...ids],
  };
}

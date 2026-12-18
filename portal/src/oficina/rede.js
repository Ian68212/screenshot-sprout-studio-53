import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { falhar, hash, natural, prepararOficina, rotuloMaquina, texto } from "./base.js";
import { situacoesRecebimento } from "./financeiro.js";

export const canais = ["rede", "franquia", "direto"];

export const usaRestaurante = (canal) => canal === "rede" || canal === "franquia";

const assinatura = (acesso, finalidade) =>
  createHmac("sha256", acesso.assinatura)
    .update("oficina/rede/" + acesso.id + "/" + finalidade)
    .digest("hex");
const indisponivel = () => falhar(404, "Acesso indisponível.");
function conferir(acesso, finalidade, chave) {
  if (
    !acesso ||
    !/^[a-f0-9]{64}$/.test(chave || "") ||
    !timingSafeEqual(Buffer.from(assinatura(acesso, finalidade), "hex"), Buffer.from(chave, "hex"))
  )
    indisponivel();
}
function caminhoPainel(acesso) {
  return "/colaborador/oficina/rede.html#" + acesso.id + "." + assinatura(acesso, "painel");
}
export async function listarAcessos(db) {
  const rows = await db(`SELECT a.id,a.nome,a.assinatura,u.sigla,u.unidade FROM of_rede_acesso a
    LEFT JOIN of_unidade u ON u.id=a.unidade WHERE a.revogado_em IS NULL ORDER BY a.id DESC`);
  return rows.map(({ assinatura: chave, ...a }) => ({
    ...a,
    caminho: caminhoPainel({ id: a.id, assinatura: chave }),
  }));
}
export function caminhoDocumento(acesso, os) {
  if (!acesso.id || !acesso.assinatura) return null;
  return (
    "/colaborador/api/acompanhamento-os/rede/documentos/" +
    acesso.id +
    "/" +
    os +
    "/" +
    assinatura(acesso, "documento/" + os)
  );
}
const ordensAtivas = ["o.excluida_em IS NULL"];
const ordemRede = "JSON_UNQUOTE(JSON_EXTRACT(o.dados,'$.canal'))='rede'";
const ordensRecebidas = [...ordensAtivas, "o.entrada IS NOT NULL", "o.fase<>'Rascunho'"];
const ordensDaRedeConfirmadas = [
  ordemRede,
  "o.unidade_id IS NOT NULL",
  "JSON_UNQUOTE(JSON_EXTRACT(o.dados,'$.conferido'))='true'",
];
export function destinoPedidoDaRede(dados={},pedidoVinculado="",unidadeAcesso=null){
  const destino=dados.destino||dados.destinoPreparado||{};
  const mostrar=!unidadeAcesso || (destino?.unidadeId != null && String(unidadeAcesso)===String(destino.unidadeId));
  return {
    destino,
    mostrar,
    pedido: mostrar ? (destino?.pedido?.numero || pedidoVinculado || destino?.numero || dados.pedidoNumero || "") : "",
    rotulo: mostrar ? [destino?.sigla,destino?.unidade].filter(Boolean).join(" · ") : "",
  };
}
export async function ordemDoAcesso(db, acessoId, osId, chave) {
  const os = natural(osId);
  await prepararOficina();
  // O acesso geral já lista os cadastros de toda a rede, inclusive antes da confirmação.
  // As unidades continuam restritas às próprias ordens com recebimento e identidade confirmados.
  const [row] = await db(
    `SELECT a.id AS acesso,a.assinatura,o.id,o.maquina,o.dados,o.entrada,o.fase,o.atualizado_em
    FROM of_rede_acesso a JOIN of_os o ON (a.unidade IS NULL OR a.unidade=o.unidade_id)
    WHERE a.id=? AND a.revogado_em IS NULL AND o.id=? AND ${[...ordensAtivas, ordemRede].join(" AND ")}
    AND (a.unidade IS NULL OR (${[...ordensRecebidas, ...ordensDaRedeConfirmadas].join(" AND ")}))`,
    [natural(acessoId), os],
  );
  conferir(row && { id: row.acesso, assinatura: row.assinatura }, "documento/" + os, chave);
  return {
    id: os,
    dados: JSON.parse(row.dados),
    entrada: row.entrada ? JSON.parse(row.entrada) : null,
    fase: row.fase,
    atualizado_em: row.atualizado_em,
    plaqueta: rotuloMaquina(row.maquina),
  };
}
export async function novoAcesso(db, b, usuario) {
  const nome = texto(b.nome, 100);
  if (!nome || !["rede", "unidade"].includes(b.escopo))
    falhar(422, "Identifique o acesso e sua abrangência.");
  const unidade = b.escopo === "unidade" ? natural(b.unidade) : null;
  if (unidade && !(await db("SELECT id FROM of_unidade WHERE id=?", [unidade])).length)
    falhar(422, "Unidade inválida.");
  const segredo = randomBytes(32).toString("hex");
  const r = await db("INSERT INTO of_rede_acesso(nome,unidade,assinatura,autor) VALUES(?,?,?,?)", [
    nome,
    unidade,
    hash(segredo),
    usuario.id,
  ]);
  return { id: r.insertId, caminho: caminhoPainel({ id: r.insertId, assinatura: hash(segredo) }) };
}

export async function acessoExterno(db, segredo) {
  const formato = /^(?:([1-9]\d{0,15})\.)?([a-f0-9]{64})$/.exec(segredo || "");
  if (!formato) indisponivel();
  await prepararOficina();
  const [, id, chave] = formato;
  const [acesso] = await db(
    "SELECT id,unidade,assinatura FROM of_rede_acesso WHERE revogado_em IS NULL AND " +
      (id ? "id=?" : "assinatura=?"),
    [id ? natural(id) : hash(chave)],
  );
  if (id) conferir(acesso, "painel", chave);
  else if (!acesso) indisponivel();
  return acesso;
}

// Dados mínimos para o acompanhamento; nunca exportar XML, chave fiscal, valores ou protocolos.
export function notasDoAcompanhamento(rows, restrito = false) {
  const tipos = [["remessa","Remessa","Aguardando o cliente enviar a nota de remessa"],["retorno","Retorno","Ainda não gerada"],["servico","NFS-e","Ainda não gerada"]];
  return Object.fromEntries(tipos.map(([campo,tipo,vazio])=>{
    if(restrito && campo!=="remessa") return [campo,[{status:"Indisponível neste acesso",tom:"neutro"}]];
    const docs=rows.filter(r=>r.tipo===tipo);
    if(!docs.length)return [campo,[{status:vazio,tom:"pendente"}]];
    return [campo,docs.map(r=>{
      const n=String(r.numero??"").trim();
      const numero=/^[A-Za-z0-9./-]{1,50}$/.test(n)?n:"";
      const resultado=(status,tom,mostrar=false)=>({status,tom,...(mostrar&&numero?{numero}:{})});
      if(r.estado==="Cancelado")return resultado("Cancelada","cancelada",true);
      if(tipo==="Remessa"){
        if(Number(r.anexada)===1)return resultado("Anexada","ok",true);
        return resultado("Registrada · arquivo não anexado","pendente",true);
      }
      if(tipo==="Retorno"&&r.estado==="Registrado"&&Number(r.anexada)===1)return resultado("Nota de retorno anexada","ok",true);
      if(r.estado==="Autorizado"&&Number(r.confirmada)===1)return resultado("Nota fiscal gerada","ok",true);
      if(r.estado==="Autorizado")return resultado("Aguardando confirmação","pendente");
      if(r.estado==="Rascunho")return resultado("Em preparação","pendente");
      if(["Rejeitado","Recusado"].includes(r.estado))return resultado("Não autorizada","cancelada");
      if(r.estado==="Em processamento")return resultado("Em processamento","pendente");
      return resultado("Aguardando autorização","pendente");
    })];
  }));
}

export async function painelRecebimentos(db, filtros, acesso = null) {
  const pagina = natural(filtros.pagina || 1);
  if (pagina > 100000) falhar(422, "Página inválida.");
  const canal = acesso ? "rede" : texto(filtros.canal, 20);
  const sigla = texto(filtros.sigla, 80);
  const interno = !acesso;
  const condicoes = interno
    ? [...ordensAtivas]
    : acesso.unidade
      ? [...ordensRecebidas, ...ordensDaRedeConfirmadas]
      : [...ordensAtivas, ordemRede];
  const valores = [];
  if (canal && !acesso) {
    if (!canais.includes(canal)) falhar(422, "Tipo de atendimento inválido.");
    condicoes.push("JSON_UNQUOTE(JSON_EXTRACT(o.dados,'$.canal'))=?");
    valores.push(canal);
  }
  if (acesso?.unidade) {
    condicoes.push("o.unidade_id=?");
    valores.push(acesso.unidade);
  }
  if (sigla) {
    condicoes.push("o.sigla=?");
    valores.push(sigla);
  }
  const chegada = "JSON_UNQUOTE(JSON_EXTRACT(o.entrada,'$.horario'))";
  const hoje = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(
    new Date(),
  );
  const inicio = new Date(hoje + "T00:00:00-03:00");
  const fim = new Date(inicio.getTime() + 86400000);
  const intervalos = {
    hoje: chegada + ">=? AND " + chegada + "<?",
    andamento: "o.fase NOT IN ('Concluída','Entregue')",
    coleta: "o.fase='Concluída'",
    entregues: "o.fase='Entregue'",
    todos: "1=1",
  };
  const visao = filtros.visao || "hoje";
  if (!Object.hasOwn(intervalos, visao)) falhar(422, "Selecione uma visão válida.");
  const periodo = [inicio.toISOString(), fim.toISOString()];
  const de = " FROM of_os o WHERE " + condicoes.join(" AND ");
  const [resumo] = await db(
    "SELECT " +
      Object.entries(intervalos)
        .map(([k, sql]) => "COUNT(DISTINCT CASE WHEN " + sql + " THEN o.id END) AS " + k)
        .join(",") +
      de,
    [...periodo, ...valores],
  );
  const rows = await db(
    `SELECT o.id,o.maquina,o.sigla,o.fase,o.pedido,o.dados,o.criado_em AS criado,(SELECT p.numero FROM cp_pedidos p WHERE p.id=o.pedido) AS pedido_numero,${chegada} AS recebido` +
      de +
      " AND " +
      intervalos[visao] +
      " ORDER BY recebido DESC,o.id DESC LIMIT 51 OFFSET " +
      (pagina - 1) * 50,
    visao === "hoje" ? [...valores, ...periodo] : valores,
  );
  const paginaRows=rows.slice(0,50);
  const fiscais=new Map();
  let pagamentos=new Map();
  if(acesso && paginaRows.length){
    const ids=paginaRows.map(r=>r.id);
    const [docs,financeiro]=await Promise.all([
      db("SELECT d.os,d.tipo,d.estado,JSON_UNQUOTE(JSON_EXTRACT(d.dados,'$.numero')) AS numero, (d.protocolo IS NOT NULL AND d.protocolo<>'') AS confirmada, EXISTS(SELECT 1 FROM of_documento_arquivo a WHERE a.doc=d.id) AS anexada FROM of_documento d WHERE d.os IN ("+ids.map(()=>"?").join(",")+") AND d.tipo IN ('Remessa','Retorno','NFS-e') ORDER BY d.id DESC",ids),
      situacoesRecebimento(db,ids),
    ]);
    pagamentos=financeiro;
    for(const d of docs){const key=String(d.os);if(!fiscais.has(key))fiscais.set(key,[]);fiscais.get(key).push(d);}
  }
  return {
    hoje,
    resumo,
    proxima: rows.length > 50,
    ordens: paginaRows.map((row) => {
      const d = JSON.parse(row.dados);
      const infoDestino=destinoPedidoDaRede(d,row.pedido_numero,acesso?.unidade);
      const destino=infoDestino.destino,mostrarDestino=infoDestino.mostrar;
      return {
        id: row.id,
        documento: acesso
          ? caminhoDocumento(acesso, row.id)
          : "/colaborador/api/oficina/ordens/" + row.id + "/impressao?visualizar=1",
        plaqueta: rotuloMaquina(row.maquina),
        sigla: row.sigla,
        unidade: d.unidade || "",
        tipo: d.tipo || "",
        modelo: d.modelo || "",
        canal: d.canal || "",
        recebido: row.recebido,
        cadastro: row.criado,
        recebimentoConfirmado: !!row.recebido,
        origemIdentificada: !!(row.sigla || d.unidade),
        fase: row.fase === "Concluída" ? "Concluída · aguardando coleta" : row.fase,
        previsao: d.prazo || "",
        entregue: d.entrega?.data || "",
        pedido: infoDestino.pedido,
        destino: infoDestino.rotulo,
        ...(acesso?{
          notas: notasDoAcompanhamento(fiscais.get(String(row.id))||[],
            Boolean(acesso.unidade && ((destino && !mostrarDestino) ||
              (d.destinatarioFiscal?.documento && String(d.destinatarioFiscal.documento).replace(/\D/g,"")!==String(d.cnpj||"").replace(/\D/g,""))))),
          pagamento: pagamentos.get(Number(row.id)) || {status:"Sem lançamento no contas a receber",tom:"neutro"},
        }:{}),
      };
    }),
  };
}

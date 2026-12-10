import { randomBytes } from "node:crypto";
import { falhar, hash, natural, prepararOficina, rotuloMaquina, texto } from "./base.js";
import { clienteArcos } from "../central-pedidos-config.js";

export const canais = ["rede", "franquia", "direto"];

export async function pedidosDaUnidade(db, unidadeId, pedidoId = null) {
  if (!unidadeId) return [];
  const id = natural(unidadeId);
  // O mesmo CNPJ pode atender mais de uma loja. Nesse caso também exigimos o
  // nome cadastrado ou a sigla como palavra inteira no restaurante do pedido.
  const porSigla = `LOCATE(CONCAT(' ',UPPER(u.sigla),' '),
    CONCAT(' ',UPPER(REGEXP_REPLACE(v.restaurante,'[^[:alnum:]]+',' ')),' '))>0`;
  const sql = `SELECT p.id,p.numero FROM of_unidade u
    JOIN cp_pedidos p ON p.cliente=?
    JOIN cp_versoes v ON v.id=p.versao_id
    WHERE u.id=? AND p.arquivado=0 AND p.status NOT IN ('cancelado','concluido')
    AND ((p.cnpj=u.cnpj AND (TRIM(v.restaurante)=u.unidade OR ${porSigla} OR
      NOT EXISTS(SELECT 1 FROM of_unidade outra WHERE outra.cnpj=u.cnpj AND outra.id<>u.id))) OR
      (${porSigla} AND NOT EXISTS(SELECT 1 FROM of_unidade outra
        WHERE outra.id<>u.id AND (outra.sigla=u.sigla OR outra.cnpj=p.cnpj))))`;
  return db(
    sql + (pedidoId ? " AND p.id=?" : "") + " ORDER BY p.recebido_em DESC,p.id DESC LIMIT 10",
    pedidoId ? [clienteArcos, id, natural(pedidoId)] : [clienteArcos, id],
  );
}

export async function prepararReferencia(db, os, d, unidade, b) {
  if (b.canal != null) {
    if (b.canal !== "" && !canais.includes(b.canal))
      falhar(422, "Selecione o tipo de atendimento.");
    d.canal = b.canal;
  }
  if (d.canal !== "rede" || !unidade) {
    delete d.pedidoRomaneio;
    delete d.pedidosSugeridos;
    return;
  }
  if (unidade != os.unidade_id) delete d.pedidoRomaneio;
  if (os.pedido) {
    const [v] = await db("SELECT cliente,cnpj FROM cp_pedidos WHERE id=?", [os.pedido]);
    if (!v || v.cliente !== clienteArcos || v.cnpj !== d.cnpj)
      falhar(422, "A unidade selecionada não corresponde ao pedido de origem da Central.");
  }
  if (Object.hasOwn(b, "pedidoRomaneio")) {
    if (!b.pedidoRomaneio) delete d.pedidoRomaneio;
    else if (!os.pedido && d.pedidoRomaneio?.id != b.pedidoRomaneio) {
      const [p] = await pedidosDaUnidade(db, unidade, b.pedidoRomaneio);
      if (!p) falhar(422, "O pedido não corresponde à unidade do romaneio.");
      d.pedidoRomaneio = { id: p.id, numero: p.numero };
    }
  }
  d.pedidosSugeridos =
    os.pedido || d.pedidoRomaneio ? [] : (await pedidosDaUnidade(db, unidade)).map((p) => p.numero);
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
  return { id: r.insertId, caminho: "/colaborador/oficina/rede.html#" + segredo };
}

export async function acessoExterno(db, segredo) {
  if (!/^[a-f0-9]{64}$/.test(segredo || "")) falhar(404, "Acesso indisponível.");
  await prepararOficina();
  const [acesso] = await db(
    "SELECT unidade FROM of_rede_acesso WHERE assinatura=? AND revogado_em IS NULL",
    [hash(segredo)],
  );
  if (!acesso) falhar(404, "Acesso indisponível.");
  return acesso;
}

export async function painelRecebimentos(db, filtros, acesso = null) {
  const pagina = natural(filtros.pagina || 1);
  if (pagina > 100000) falhar(422, "Página inválida.");
  const canal = acesso ? "rede" : texto(filtros.canal, 20);
  const sigla = texto(filtros.sigla, 80);
  const condicoes = ["o.excluida_em IS NULL", "o.entrada IS NOT NULL", "o.fase<>'Rascunho'"];
  const valores = [];
  if (canal) {
    if (!canais.includes(canal)) falhar(422, "Tipo de atendimento inválido.");
    condicoes.push("JSON_UNQUOTE(JSON_EXTRACT(o.dados,'$.canal'))=?");
    valores.push(canal);
  }
  if (acesso)
    condicoes.push(
      "o.unidade_id IS NOT NULL",
      "JSON_UNQUOTE(JSON_EXTRACT(o.dados,'$.conferido'))='true'",
    );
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
        .map(([k, sql]) => "COUNT(DISTINCT CASE WHEN " + sql + " THEN o.maquina END) AS " + k)
        .join(",") +
      de,
    [...periodo, ...valores],
  );
  const rows = await db(
    `SELECT o.id,o.maquina,o.sigla,o.fase,o.pedido,o.dados,${chegada} AS recebido,
    EXISTS(SELECT 1 FROM of_orcamento b WHERE b.os=o.id AND b.situacao='Aprovado') AS aprovado` +
      de +
      " AND " +
      intervalos[visao] +
      " ORDER BY recebido DESC,o.id DESC LIMIT 51 OFFSET " +
      (pagina - 1) * 50,
    visao === "hoje" ? [...valores, ...periodo] : valores,
  );
  return {
    hoje,
    resumo,
    proxima: rows.length > 50,
    ordens: rows.slice(0, 50).map((row) => {
      const d = JSON.parse(row.dados);
      return {
        id: row.id,
        plaqueta: rotuloMaquina(row.maquina),
        sigla: row.sigla,
        unidade: d.unidade || "",
        tipo: d.tipo || "",
        modelo: d.modelo || "",
        canal: d.canal || "",
        recebido: row.recebido,
        fase: row.fase === "Concluída" ? "Concluída · aguardando coleta" : row.fase,
        previsao: row.aprovado ? d.prazo || "" : "",
        entregue: d.entrega?.data || "",
        pedido: row.pedido ? d.pedidoNumero || "" : d.pedidoRomaneio?.numero || "",
        sugestoes: d.pedidosSugeridos || [],
      };
    }),
  };
}

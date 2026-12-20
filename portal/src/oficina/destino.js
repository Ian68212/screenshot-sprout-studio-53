import { createHash } from "node:crypto";
import { clienteArcos } from "../central-pedidos-config.js";
import { evento as eventoPedido } from "../central-pedidos-import.js";
import { normalizeCnpj, normalizeCpf } from "../bling-catalog.js";
import { natural, texto, dia, falhar } from "./base.js";
import { obterCliente } from "./clientes.js";
import { usaRestaurante } from "./rede.js";

function tipoDestino(os, b) {
  const salvo = os.dados.destinoPreparado || os.dados.destino;
  const tipo = b.tipoDestino ?? salvo?.tipoDestino ?? (salvo?.unidadeId ? "rede" : os.dados.canal);
  if (b.tipoDestino != null && !["rede","franquia","outros"].includes(tipo))
    falhar(422, "Selecione um tipo de destinatário válido.");
  return usaRestaurante(tipo) ? tipo : "outros";
}

function numeroPedido(valor) {
  const numero = texto(valor, 30);
  if (!/^\d{1,30}$/.test(numero)) falhar(422, "Informe o número do pedido do McDonald’s.");
  return numero;
}

async function restaurante(db, id) {
  const [u] = await db("SELECT id,sigla,unidade,cliente,cnpj FROM of_unidade WHERE id=?", [
    natural(id),
  ]);
  if (!u) falhar(422, "Selecione o restaurante de destino.");
  return u;
}

function correspondeRestaurante(unidade, outras, pedido) {
  const palavras = (v) =>
    " " +
    String(v || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, " ")
      .trim() +
    " ";
  const indicado = palavras(pedido.restaurante);
  const corresponde = (u) =>
    palavras(u.unidade) === indicado || indicado.includes(palavras(u.sigla));
  return corresponde(unidade) || !outras.some(corresponde);
}

async function pedidosDoRestaurante(db, unidade, numero, bloquear = false) {
  const exato = numero != null;
  const rows = await db(
    `SELECT p.id,p.numero,p.status,p.arquivado,p.excluido_em,v.restaurante FROM cp_pedidos p
     LEFT JOIN cp_versoes v ON v.id=p.versao_id WHERE p.cliente=? AND p.cnpj=?` +
      (exato
        ? " AND p.numero=?"
        : " AND p.arquivado=0 AND p.excluido_em IS NULL AND p.status NOT IN ('cancelado','concluido') ORDER BY p.id DESC LIMIT 80") +
      (bloquear ? " FOR UPDATE" : ""),
    exato ? [clienteArcos, unidade.cnpj, numero] : [clienteArcos, unidade.cnpj],
  );
  if (!rows.length) return rows;
  const outras = await db("SELECT sigla,unidade FROM of_unidade WHERE cnpj=? AND id<>?", [
    unidade.cnpj,
    unidade.id,
  ]);
  const pedidos = rows.filter((p) => correspondeRestaurante(unidade, outras, p));
  if (exato && !pedidos.length)
    falhar(
      409,
      "O número está cadastrado para outro restaurante deste CNPJ. Confira a sigla e o pedido.",
    );
  return pedidos;
}

export async function consultarPedidoDestino(db, os, b) {
  if (!usaRestaurante(tipoDestino(os, b)))
    falhar(409, "Selecione Rede Arcos Dourados ou Franquia como tipo de destinatário.");
  const unidade = await restaurante(db, b.unidadeId);
  if (b.numero == null) return { pedidos: await pedidosDoRestaurante(db, unidade) };
  const [pedido] = await pedidosDoRestaurante(db, unidade, numeroPedido(b.numero));
  return { pedido: pedido || null };
}

async function confirmarPedido(db, os, u, b, usuario, direitos) {
  const numero = numeroPedido(b.numero);
  let [p] = await pedidosDoRestaurante(db, u, numero, true);
  if (p) {
    if (String(p.id) !== String(b.pedidoId))
      falhar(409, "O pedido já existe. Consulte o número e confira o restaurante na Central.");
    const mesmoPedidoConfirmado =
      String(os.dados.destino?.pedido?.id ?? "") === String(p.id);
    const mesmoPedidoPreparado =
      String(os.dados.destinoPreparado?.pedido?.id ?? "") === String(p.id);
    if (
      p.arquivado || p.excluido_em ||
      (p.status === "concluido" && !mesmoPedidoConfirmado && !mesmoPedidoPreparado)
    )
      falhar(409, "O pedido está arquivado, excluído ou já baixado em outra destinação.");
    if(p.status==="cancelado"){
      if(b.reativar!==true)falhar(409,"Este pedido havia sido cancelado. Confirme a reativação e o vínculo com esta OS.");
      if(!direitos.baixar)falhar(403,"Você precisa de permissão para reativar pedidos na Central.");
    }else if(b.reativar===true)falhar(409,"O status mudou. Consulte novamente o pedido antes de confirmar.");
  } else {
    if (b.cadastrar !== true || b.pedidoId)
      falhar(409, "Consulte o pedido e confirme o cadastro do número informado.");
    if (!direitos.criar)
      falhar(403, "Você precisa de permissão para cadastrar pedidos na Central.");
    const emissao = dia(b.emissao);
    const { insertId: id } = await db(
      "INSERT INTO cp_pedidos(cliente,cnpj,numero,recebido_em) VALUES(?,?,?,UTC_TIMESTAMP(3))",
      [clienteArcos, u.cnpj, numero],
    );
    const digest = createHash("sha256")
      .update("coleta:" + id)
      .digest();
    const { insertId: versao } = await db(
      `INSERT INTO cp_versoes
      (pedido_id,hash,restaurante,cnpj_formatado,emissao,recebido_em) VALUES(?,?,?,?,?,UTC_TIMESTAMP(3))`,
      [id, digest, u.unidade.slice(0, 100), u.cnpj, emissao],
    );
    await db("UPDATE cp_pedidos SET versao_id=? WHERE id=?", [versao, id]);
    await eventoPedido(db, id, usuario.id, "pedido_cadastrado_na_coleta", {
      os: os.id,
      sigla: u.sigla,
    });
    p = { id, numero, status: "novo" };
  }
  const [outra] = await db(
    "SELECT id FROM of_os WHERE id<>? AND excluida_em IS NULL AND (pedido=? OR JSON_UNQUOTE(JSON_EXTRACT(dados,'$.destino.pedido.id'))=?) LIMIT 1",
    [os.id, p.id, String(p.id)],
  );
  if (outra) falhar(409, "O pedido selecionado já está vinculado a outra OS.");
  let baixado =
    (String(os.dados.destino?.pedido?.id ?? "") === String(p.id) &&
      os.dados.destino?.pedido?.baixado === true) ||
    (p.status === "concluido" &&
      String(os.dados.destinoPreparado?.pedido?.id ?? "") === String(p.id));
  if(p.status==="cancelado"){
    // Não reativar a OS anterior; permitir somente um novo vínculo de destino.
    const [legado]=await db("SELECT t.bling_id,t.bling_numero,c.os_id cancelada FROM cp_ordens_servico t LEFT JOIN of_historico_cancelamento c ON c.os_id=t.bling_id AND c.pedido=t.pedido_id WHERE t.pedido_id=?",[p.id]);
    if(legado && (!legado.bling_id || !legado.cancelada))falhar(409,"Existe um encaminhamento anterior ainda não cancelado. Confira o histórico antes de reutilizar o pedido.");
    if(legado?.bling_id){
      const [ativa]=await db("SELECT id FROM of_os WHERE origem_id=? AND excluida_em IS NULL LIMIT 1",[legado.bling_id]);
      if(ativa)falhar(409,"A OS anterior ainda está ativa. Cancele-a antes de reutilizar o pedido.");
    }
    const [previsao]=await db("SELECT pedido FROM of_previsao WHERE pedido=? AND convertida_em IS NULL",[p.id]);
    if(previsao)falhar(409,"Existe uma previsão de OS pendente para este pedido. Confira-a antes de reativar.");
    await db("UPDATE cp_pedidos SET status='concluido' WHERE id=?",[p.id]);
    await eventoPedido(db,p.id,usuario.id,"pedido_reativado_na_coleta",{os:os.id,sigla:u.sigla,status:{de:"cancelado",para:"concluido"},osHistorica:legado?.bling_numero||null});
    return {id:p.id,numero:p.numero,baixado:true,reativado:true};
  }
  if (b.baixar === true && p.status !== "concluido") {
    if (!direitos.baixar)
      falhar(403, "Você precisa de permissão para dar baixa no pedido da Central.");
    const [emTransferencia] = await db(
      "SELECT pedido_id FROM cp_ordens_servico WHERE pedido_id=? AND bling_id IS NULL",
      [p.id],
    );
    if ((p.status === "enviado_os" && p.id !== os.pedido) || emTransferencia)
      falhar(409, "Este pedido já tem um encaminhamento. Vincule sem dar baixa.");
    await db("UPDATE cp_pedidos SET status='concluido' WHERE id=?", [p.id]);
    await eventoPedido(db, p.id, usuario.id, "pedido_baixado_na_coleta", {
      status: { de: p.status, para: "concluido" },
      os: os.id,
    });
    baixado = true;
  }
  return {
    id: p.id,
    numero: p.numero,
    baixado,
    ...(
      (String(os.dados.destino?.pedido?.id ?? "") === String(p.id) &&
        os.dados.destino?.pedido?.reativado) ||
      (String(os.dados.destinoPreparado?.pedido?.id ?? "") === String(p.id) &&
        os.dados.destinoPreparado?.pedido?.reativado)
        ? { reativado: true }
        : {}
    ),
  };
}

function destinatarioFiscal(os, destinoNovo = null) {
  const fiscal = os.dados.destinatarioFiscal;
  const destino = destinoNovo || os.dados.destino;
  const valido = (v) =>
    v &&
    String(v.cliente || "").trim() &&
    (normalizeCnpj(v.documento) || normalizeCpf(v.documento));
  const escolhido = valido(fiscal) ? fiscal : valido(destino) ? destino : null;
  return escolhido
    ? { cliente: escolhido.cliente, documento: escolhido.documento }
    : { cliente: os.dados.cliente, documento: os.dados.cnpj };
}

function conferirEdicao(os, b) {
  const anterior = os.dados.destino;
  const preparado = os.dados.destinoPreparado;
  const confirmaPreparadoEntregue =
    os.fase === "Entregue" &&
    preparado &&
    String(b.tipoDestino ?? preparado.tipoDestino ?? "") === String(preparado.tipoDestino ?? "") &&
    String(b.unidadeId ?? "") === String(preparado.unidadeId ?? "") &&
    String(b.clienteId ?? "") === String(preparado.clienteId ?? "") &&
    String(b.numero ?? "").trim() === String(preparado.numero ?? preparado.pedido?.numero ?? "").trim();
  if (
    os.fase !== "Concluída" &&
    !(os.fase === "Entregue" && !anterior) &&
    !confirmaPreparadoEntregue
  )
    falhar(409, "Defina o destino na etapa Aguardando coleta.");
  if (Number(b.versao) !== os.versao)
    falhar(409, "A OS foi atualizada. Reabra antes de confirmar o destino.");
}

async function desvincularPedido(db, os, b, usuario, direitos) {
  const pedido = os.dados.destino.pedido;
  const id = pedido.id;
  const [atual] = await db("SELECT id,status FROM cp_pedidos WHERE id=? FOR UPDATE", [id]);
  if (!atual) falhar(409, "O pedido anterior não foi encontrado na Central.");
  const cancelar = b.cancelarAnterior === true;
  if (cancelar || (pedido.baixado && atual.status === "concluido")) {
    if (!direitos.baixar)
      falhar(403, "Você precisa de permissão para alterar o status do pedido na Central.");
    const [outra] = await db(
      "SELECT id FROM of_os WHERE excluida_em IS NULL AND (pedido=? OR JSON_UNQUOTE(JSON_EXTRACT(dados,'$.destino.pedido.id'))=?) AND id<>? LIMIT 1",
      [id, String(id), os.id],
    );
    if (outra) falhar(409, "O pedido anterior tem vínculo com outra OS. Confira na Central.");
    let status;
    if (cancelar) {
      const [cadastro] = await db(
        "SELECT id FROM cp_eventos WHERE pedido_id=? AND acao='pedido_cadastrado_na_coleta' AND JSON_UNQUOTE(JSON_EXTRACT(detalhe,'$.os'))=? LIMIT 1",
        [id, String(os.id)],
      );
      const [encaminhamento] = await db(
        "SELECT pedido_id FROM cp_ordens_servico WHERE pedido_id=? UNION SELECT pedido_id FROM cp_vinculos WHERE pedido_id=? LIMIT 1",
        [id, id],
      );
      if (!cadastro || encaminhamento || id === os.pedido)
        falhar(
          409,
          "Só é possível cancelar aqui um pedido cadastrado nesta coleta e sem outro encaminhamento.",
        );
      status = "cancelado";
    } else {
      const [baixa] = await db(
        "SELECT acao,detalhe FROM cp_eventos WHERE pedido_id=? AND (JSON_CONTAINS_PATH(detalhe,'one','$.status','$.statusAnterior') OR acao IN ('ordem_servico_enviada','ordem_servico_local')) ORDER BY id DESC LIMIT 1",
        [id],
      );
      const detalhe =
        typeof baixa?.detalhe === "string" ? JSON.parse(baixa.detalhe) : baixa?.detalhe;
      if (
        !["pedido_baixado_na_coleta","pedido_reativado_na_coleta"].includes(baixa?.acao) ||
        detalhe?.os !== os.id ||
        !detalhe.status?.de
      )
        falhar(409, "A baixa anterior foi alterada na Central. Confira o andamento do pedido.");
      status = detalhe.status.de;
    }
    if (status !== atual.status) {
      await db("UPDATE cp_pedidos SET status=? WHERE id=?", [status, id]);
      await eventoPedido(
        db,
        id,
        usuario.id,
        cancelar ? "pedido_cancelado_na_coleta" : "baixa_coleta_desfeita",
        {
          os: os.id,
          status: { de: atual.status, para: status },
        },
      );
    }
  }
  await eventoPedido(db, id, usuario.id, "destino_os_desvinculado", { os: os.id });
}

export async function retirarPedidoDestino(db, os, b, usuario, direitos) {
  conferirEdicao(os, b);
  const anterior = os.dados.destino;
  if (!anterior?.pedido) falhar(409, "Esta OS não tem um pedido vinculado ao destino.");
  await desvincularPedido(db, os, b, usuario, direitos);
  const destino = { ...anterior, pedido: null };
  await db("UPDATE of_os SET dados=? WHERE id=?", [
    JSON.stringify({ ...os.dados, destinatarioFiscal: destinatarioFiscal(os), destino }),
    os.id,
  ]);
  return { anterior: anterior.pedido, destino, cancelado: b.cancelarAnterior === true };
}

export async function confirmarDestino(db, os, b, usuario, direitos = {}) {
  if (b.preparar === true) {
    if (os.fase === "Entregue" || Number(b.versao) !== os.versao)
      falhar(409, "Reabra a OS atualizada antes de salvar a preparação.");
    const tipo = tipoDestino(os, b);
    const rede = usaRestaurante(tipo);
    const u = rede && b.unidadeId ? await restaurante(db, b.unidadeId) : null;
    const c = b.clienteId ? await obterCliente(db, natural(b.clienteId), true) : null;
    const numero = rede && b.numero ? numeroPedido(b.numero) : "";
    let pedido = null;
    if (u && numero) {
      const [p] = await pedidosDoRestaurante(db, u, numero);
      if (p && Number(b.pedidoId) === p.id && !p.arquivado && !p.excluido_em && p.status !== "cancelado")
        pedido = {id:p.id, numero:p.numero, baixado:false};
    }
    const destinoPreparado = {
      tipoDestino:tipo,
      unidadeId:u?.id || null, sigla:u?.sigla || "", unidade:u?.unidade || "",
      clienteId:c?.id || null, cliente:c?.nome || u?.cliente || u?.unidade || os.dados.cliente || "",
      documento:c?.documento || u?.cnpj || os.dados.cnpj || "",
      codigo:String(u?.sigla || c?.codigo || "").trim().toUpperCase(), pedido,
      numero, emissao:b.emissao ? dia(b.emissao) : null, preparadoEm:new Date().toISOString()
    };
    await db("UPDATE of_os SET dados=? WHERE id=?", [
      JSON.stringify({...os.dados,destinoPreparado}),os.id
    ]);
    return {destinoPreparado};
  }
  conferirEdicao(os, b);
  const anterior = os.dados.destino;
  const tipo = tipoDestino(os, b);
    const rede = usaRestaurante(tipo);
  const u = rede ? await restaurante(db, b.unidadeId) : null;
  const c = b.clienteId ? await obterCliente(db, natural(b.clienteId), true) : null;
  const nome = c?.nome || u?.cliente || u?.unidade || os.dados.cliente;
  const documento = c?.documento || u?.cnpj || os.dados.cnpj;
  if (!nome || (!normalizeCnpj(documento) && !normalizeCpf(documento)))
    falhar(422, "Selecione a unidade ou pessoa destinatária com CPF ou CNPJ válido.");
  if (rede && anterior?.pedido && b.pedidoId)
    await db("SELECT id FROM cp_pedidos WHERE id IN (?,?) ORDER BY id FOR UPDATE", [
      anterior.pedido.id,
      natural(b.pedidoId),
    ]);
  const pedido = rede && (b.numero || b.pedidoId || b.cadastrar) ? await confirmarPedido(db, os, u, b, usuario, direitos) : null;
  if (b.cancelarAnterior === true && (!anterior?.pedido || anterior.pedido.id === pedido?.id))
    falhar(422, "Selecione outro pedido antes de cancelar o anterior.");
  if (anterior?.pedido && anterior.pedido.id !== pedido?.id)
    await desvincularPedido(db, os, b, usuario, direitos);
  const destino = {
    tipoDestino:tipo,
    unidadeId: u?.id || null,
    sigla: u?.sigla || "",
    unidade: u?.unidade || "",
    clienteId: c?.id || null,
    cliente: nome,
    documento,
    codigo: String(u?.sigla || c?.codigo || "").trim().toUpperCase(),
    pedido,
    confirmadoEm: new Date().toISOString(),
    responsavel: usuario.nome,
  };
  await db("UPDATE of_os SET dados=? WHERE id=?", [
    JSON.stringify({ ...os.dados, destinoPreparado: null, destinatarioFiscal: destinatarioFiscal(os, destino), destino }),
    os.id,
  ]);
  if (pedido)
    await eventoPedido(db, pedido.id, usuario.id, "destino_os_confirmado", {
      os: os.id,
      sigla: u.sigla,
      plaqueta: os.plaqueta,
    });
  return { destino, pedidoAnterior: anterior?.pedido || null };
}


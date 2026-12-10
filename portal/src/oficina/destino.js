import { createHash } from "node:crypto";
import { clienteArcos } from "../central-pedidos-config.js";
import { evento as eventoPedido } from "../central-pedidos-import.js";
import { normalizeCnpj, normalizeCpf } from "../bling-catalog.js";
import { natural, texto, dia, falhar } from "./base.js";
import { obterCliente } from "./clientes.js";
import { usaRestaurante } from "./rede.js";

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

async function localizar(db, unidade, numero, bloquear = false) {
  const [p] = await db(
    `SELECT p.id,p.numero,p.status,p.arquivado,v.restaurante FROM cp_pedidos p
     LEFT JOIN cp_versoes v ON v.id=p.versao_id WHERE p.cliente=? AND p.cnpj=? AND p.numero=?` +
      (bloquear ? " FOR UPDATE" : ""),
    [clienteArcos, unidade.cnpj, numero],
  );
  if (!p) return null;
  const outras = await db("SELECT sigla,unidade FROM of_unidade WHERE cnpj=? AND id<>?", [
    unidade.cnpj,
    unidade.id,
  ]);
  const palavras = (v) =>
    " " +
    String(v || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, " ")
      .trim() +
    " ";
  const indicado = palavras(p.restaurante);
  const corresponde = (u) =>
    palavras(u.unidade) === indicado || indicado.includes(palavras(u.sigla));
  if (!corresponde(unidade) && outras.some(corresponde))
    falhar(
      409,
      "O número está cadastrado para outro restaurante deste CNPJ. Confira a sigla e o pedido.",
    );
  return p;
}

export async function consultarPedidoDestino(db, os, b) {
  if (!usaRestaurante(os.dados.canal) || !["Concluída", "Entregue"].includes(os.fase))
    falhar(409, "A consulta do pedido está disponível na etapa de coleta.");
  return {
    pedido: await localizar(db, await restaurante(db, b.unidadeId), numeroPedido(b.numero)),
  };
}

async function confirmarPedido(db, os, u, b, usuario, direitos) {
  const numero = numeroPedido(b.numero);
  let p = await localizar(db, u, numero, true);
  if (p) {
    if (p.id !== Number(b.pedidoId))
      falhar(409, "O pedido já existe. Consulte o número e confira o restaurante na Central.");
    if (
      p.arquivado ||
      p.status === "cancelado" ||
      (p.status === "concluido" && os.dados.destino?.pedido?.id !== p.id)
    )
      falhar(409, "O pedido está arquivado, cancelado ou já baixado.");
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
  let baixado = os.dados.destino?.pedido?.id === p.id && os.dados.destino.pedido.baixado === true;
  if (b.baixar === true && p.status !== "concluido") {
    if (!direitos.baixar)
      falhar(403, "Você precisa de permissão para dar baixa no pedido da Central.");
    const [emTransferencia] = await db(
      "SELECT pedido_id FROM cp_ordens_servico WHERE pedido_id=? AND bling_id IS NULL",
      [p.id],
    );
    if (p.status === "enviado_os" || emTransferencia)
      falhar(409, "Este pedido já tem um encaminhamento. Vincule sem dar baixa.");
    await db("UPDATE cp_pedidos SET status='concluido' WHERE id=?", [p.id]);
    await eventoPedido(db, p.id, usuario.id, "pedido_baixado_na_coleta", {
      status: { de: p.status, para: "concluido" },
      os: os.id,
    });
    baixado = true;
  }
  return { id: p.id, numero: p.numero, baixado };
}

export async function confirmarDestino(db, os, b, usuario, direitos = {}) {
  const anterior = os.dados.destino;
  if (os.fase !== "Concluída" && !(os.fase === "Entregue" && !anterior))
    falhar(409, "Defina o destino na etapa Aguardando coleta.");
  if (Number(b.versao) !== os.versao)
    falhar(409, "A OS foi atualizada. Reabra antes de confirmar o destino.");
  const [doc] = await db(
    "SELECT id FROM of_documento WHERE os=? AND tipo IN ('NF-e','NFS-e') AND estado<>'Cancelado' LIMIT 1",
    [os.id],
  );
  if (doc && anterior)
    falhar(
      409,
      "Já há um documento de faturamento vinculado a esta OS. Confira o documento antes de alterar o destino.",
    );
  const rede = usaRestaurante(os.dados.canal);
  const u = rede ? await restaurante(db, b.unidadeId) : null;
  const c = b.clienteId ? await obterCliente(db, natural(b.clienteId), true) : null;
  const nome = c?.nome || u?.cliente || u?.unidade || os.dados.cliente;
  const documento = c?.documento || u?.cnpj || os.dados.cnpj;
  if (!nome || (!normalizeCnpj(documento) && !normalizeCpf(documento)))
    falhar(422, "Selecione a empresa ou pessoa adquirente com CPF ou CNPJ válido.");
  const pedido = rede ? await confirmarPedido(db, os, u, b, usuario, direitos) : null;
  if (anterior?.pedido?.baixado && pedido?.id !== anterior.pedido.id)
    falhar(409, "O pedido anterior já foi baixado. Confira a baixa na Central.");
  const destino = {
    unidadeId: u?.id || null,
    sigla: u?.sigla || "",
    unidade: u?.unidade || "",
    clienteId: c?.id || null,
    cliente: nome,
    documento,
    pedido,
    confirmadoEm: new Date().toISOString(),
    responsavel: usuario.nome,
  };
  await db("UPDATE of_os SET dados=? WHERE id=?", [
    JSON.stringify({ ...os.dados, destino }),
    os.id,
  ]);
  if (anterior?.pedido && anterior.pedido.id !== pedido?.id)
    await eventoPedido(db, anterior.pedido.id, usuario.id, "destino_os_desvinculado", {
      os: os.id,
    });
  if (pedido)
    await eventoPedido(db, pedido.id, usuario.id, "destino_os_confirmado", {
      os: os.id,
      sigla: u.sigla,
      plaqueta: os.plaqueta,
    });
  return { destino };
}

import { createHash } from "node:crypto";
import { q, pool, transaction } from "./db.js";
import { abrirImapCompartilhado } from "./email-corporativo.js";
import { simpleParser } from "mailparser";
import { interpretarMcd } from "./pedidos-mcd.js";
import { ensurePedidosSchema } from "../migrations/20261201-central-pedidos.js";
import { pedidoMode, pedidoPermissions, usuariosComAcesso } from "./central-pedidos-access.js";
import { enviarPush } from "./push-notificacoes.js";

import { clienteArcos } from "./central-pedidos-config.js";

const ORIGEM = "contato@rodrinoxpro.com.br";

function caixaDePedidos() {
  const teste = pedidoMode() === "homologacao" ? process.env.CENTRAL_PEDIDOS_IMAP_MAILBOX : "";
  return teste?.trim().toLowerCase() || ORIGEM;
}
const fontes = new Map([
  ["central.pedidos@centraldepedidosmcd.com", { cliente: clienteArcos, interpretar: interpretarMcd }],
]);
const maxAnexo = 2 * 1024 * 1024;
const hash = data => createHash("sha256").update(data).digest();
const dataSql = date => date.toISOString().slice(0, 23).replace("T", " ");

export function nomeArquivo(nome) {
  return String(nome || "arquivo").normalize("NFC").replace(/[\x00-\x1f\x7f/\\]/g, "_").slice(0, 255);
}

export async function guardarArquivo(execute, conteudo) {
  const result = await execute(`INSERT INTO cp_arquivos (hash,conteudo) VALUES (?,?)
    ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)`, [hash(conteudo), conteudo]);
  return result.insertId;
}

export async function evento(execute, id, usuarioId, acao, detalhe) {
  await execute(`INSERT INTO cp_eventos (pedido_id,usuario_id,acao,detalhe,criado_em)
    VALUES (?,?,?,?,UTC_TIMESTAMP(3))`, [id, usuarioId, acao, JSON.stringify(detalhe)]);
}

export async function importarAnexo(file, origem, destinatarios = []) {
  const fonte = fontes.get(origem.remetente);
  if (!fonte) throw new Error("Remetente desconhecido");
  const recebido = origem.recebido ? dataSql(origem.recebido) : null;
  const contentKey = Buffer.isBuffer(file.content) && file.content.length <= maxAnexo ? hash(file.content).toString("hex") : "";
  const caixa = origem.caixa || caixaDePedidos();
  const messageKey = hash(JSON.stringify([caixa, origem.remetente, origem.mensagemId || origem.identificador, contentKey]));
  const [jaRecebido] = await q("SELECT id FROM cp_importacoes WHERE mensagem_chave=? AND indice=?", [messageKey, origem.indice]);
  if (jaRecebido) return { duplicados: 1 };
  let pedidos, erro;
  const tamanhoValido = Buffer.isBuffer(file.content) && file.content.length <= maxAnexo;
  try {
    if (origem.erro) throw new Error(origem.erro);
    if (!recebido) throw new Error("Data original de recebimento indisponível.");
    if (!tamanhoValido) throw new Error("Anexo excede o tamanho permitido.");
    pedidos = fonte.interpretar(file.content);
  } catch (exception) {
    erro = exception.message.slice(0, 300);
  }
  return transaction(async execute => {
    // Serialize retries through the order's unique identity and roll back incomplete attachments.
    const arquivoId = await guardarArquivo(execute, tamanhoValido ? file.content : Buffer.alloc(0));
    const importacao = await execute(`INSERT INTO cp_importacoes
      (arquivo_id,mensagem_chave,mensagem_id,origem,pasta,remetente,assunto,recebido_em,nome,cliente,indice,erro)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE id=id`,
    [arquivoId, messageKey, origem.mensagemId?.slice(0, 512) || null, caixa, origem.pasta,
      origem.remetente, origem.assunto?.slice(0, 512) || null, recebido, nomeArquivo(file.filename),
      fonte.cliente, origem.indice, erro || null]);
    if (!importacao.insertId) return { duplicados: 1 };
    if (erro) return { erros: 1 };
    const result = { importados: 0, duplicados: 0, atualizados: 0 };
    for (const order of pedidos) {
      const cnpj = order.cnpj.replace(/\D/g, "");
      await execute(`INSERT INTO cp_pedidos (cliente,cnpj,numero,recebido_em) VALUES (?,?,?,?)
        ON DUPLICATE KEY UPDATE recebido_em=LEAST(recebido_em,VALUES(recebido_em))`,
      [fonte.cliente, cnpj, order.numero, recebido]);
      const [pedido] = await execute(`SELECT id,versao_id FROM cp_pedidos
        WHERE cliente=? AND cnpj=? AND numero=? FOR UPDATE`, [fonte.cliente, cnpj, order.numero]);
      const fingerprint = hash(JSON.stringify(order));
      const [anterior] = await execute("SELECT id FROM cp_versoes WHERE pedido_id=? AND hash=?", [pedido.id, fingerprint]);
      if (anterior) {
        await execute("INSERT INTO cp_versao_origens VALUES (?,?)", [anterior.id, importacao.insertId]);
        result.duplicados++;
        continue;
      }
      const { insertId: versao } = await execute(`INSERT INTO cp_versoes
        (pedido_id,hash,restaurante,cnpj_formatado,emissao,recebido_em) VALUES (?,?,?,?,?,?)`,
      [pedido.id, fingerprint, order.restaurante, order.cnpj, order.emissao, recebido]);
      await execute("INSERT INTO cp_versao_origens VALUES (?,?)", [versao, importacao.insertId]);
      for (const [index, item] of order.itens.entries()) {
        await execute(`INSERT INTO cp_itens (versao_id,ordem,codigo,quantidade,descricao,reais,dolares,responsavel,observacao,oc)
          VALUES (?,?,?,?,?,?,?,?,?,?)`, [versao, index + 1, ...Object.values(item)]);
      }
      await execute(`UPDATE cp_pedidos p LEFT JOIN cp_versoes v ON v.id=p.versao_id SET p.versao_id=?
        WHERE p.id=? AND (v.id IS NULL OR v.recebido_em<=? OR NOT EXISTS (SELECT 1 FROM cp_versao_origens o WHERE o.versao_id=v.id))`, [versao, pedido.id, recebido]);
      await evento(execute, pedido.id, null, pedido.versao_id ? "versao_importada" : "pedido_recebido", { versao });
      if (pedido.versao_id) {
        result.atualizados++;
      } else {
        result.importados++;
        for (const usuarioId of destinatarios) {
          await execute("INSERT INTO cp_notificacoes (pedido_id,usuario_id) VALUES (?,?)", [pedido.id, usuarioId]);
        }
      }
    }
    return result;
  });
}

async function entregarPush() {
  // A reserva persistente evita reenviar uma notificação caso haja reinício após a chamada do Firebase.
  const rows = await q(`SELECT n.pedido_id,n.usuario_id,u.perfil,u.ativo,p.cliente,p.numero,v.restaurante,i.descricao
    FROM cp_notificacoes n JOIN usuarios u ON u.id=n.usuario_id JOIN cp_pedidos p ON p.id=n.pedido_id
    JOIN cp_versoes v ON v.id=p.versao_id JOIN cp_itens i ON i.versao_id=v.id AND i.ordem=1
    LEFT JOIN cp_visualizacoes x ON x.pedido_id=p.id AND x.usuario_id=u.id
    WHERE n.push_tentado_em IS NULL AND x.pedido_id IS NULL AND p.arquivado=0
    ORDER BY n.pedido_id LIMIT 50`);
  for (const row of rows) {
    const permissions = await pedidoPermissions({ ...row, id: row.usuario_id });
    const reserved = await q(`UPDATE cp_notificacoes SET push_tentado_em=UTC_TIMESTAMP(3)
      WHERE pedido_id=? AND usuario_id=? AND push_tentado_em IS NULL`, [row.pedido_id, row.usuario_id]);
    if (!reserved.affectedRows || !permissions.notificacoes) continue;
    try {
      const { sent } = await enviarPush(row.usuario_id, {
        type: "central_pedidos", pedidoId: row.pedido_id,
        title: `${row.cliente} · ${row.restaurante} · #${row.numero}`, body: row.descricao || "Novo pedido recebido",
      });
      await q("UPDATE cp_notificacoes SET push_enviado=? WHERE pedido_id=? AND usuario_id=?", [sent, row.pedido_id, row.usuario_id]);
    } catch {
      console.warn("[central-pedidos] Falha ao entregar uma notificação push");
    }
  }
}

async function lerPasta(client, caixa, pasta, totais, historico, desde, destinatarios) {
  const box = await client.mailboxOpen(pasta, { readOnly: true });
  if (box?.exists === 0) return;
  if (!box?.uidValidity || !Number.isSafeInteger(box.uidNext) || box.uidNext < 1) {
    throw Object.assign(new Error("Identificadores de mensagens indisponíveis na pasta IMAP"), { code: "IMAP_UID_INDISPONIVEL" });
  }
  const validity = String(box.uidValidity);
  const folderHash = hash(JSON.stringify([caixa, pasta]));
  const [cursor] = await q("SELECT validade,ultimo_uid FROM cp_pastas WHERE pasta_hash=?", [folderHash]);
  const high = box.uidNext - 1;
  const last = cursor?.validade === validity ? Number(cursor.ultimo_uid) : 0;
  for (let low = last + 1; low <= high; low += 1000) {
    const end = Math.min(high, low + 999);
    const uids = await client.search({ uid: `${low}:${end}` }, { uid: true });
    if (!Array.isArray(uids)) throw new Error("Busca de mensagens incompleta");
    for (const uid of uids.sort((a, b) => a - b)) {
      const meta = await client.fetchOne(uid, { envelope: true, internalDate: true, size: true }, { uid: true });
      if (!meta) continue;
      totais.mensagens++;
      const remetente = meta.envelope?.from?.[0]?.address?.toLowerCase();
      if (!fontes.has(remetente) || meta.envelope.from.length !== 1) continue;
      const origem = {
        caixa, pasta, remetente, assunto: meta.envelope.subject,
        recebido: meta.internalDate instanceof Date && Number.isFinite(+meta.internalDate) ? meta.internalDate : null,
        mensagemId: meta.envelope.messageId, identificador: `${pasta}:${validity}:${uid}`,
      };
      async function registrarErro(erro) {
        const changes = await importarAnexo({ filename: "Mensagem IMAP" }, { ...origem, indice: 0, erro });
        for (const [key, value] of Object.entries(changes)) totais[key] += value;
      }
      if (!origem.recebido || meta.size > 12 * 1024 * 1024) {
        await registrarErro(origem.recebido ? "Mensagem acima do limite de 12 MB." : "Data original de recebimento indisponível.");
        continue;
      }
      const message = await client.fetchOne(uid, { source: true }, { uid: true });
      if (!message?.source) continue;
      let parsed;
      try {
        parsed = await simpleParser(message.source);
      } catch {
        await registrarErro("Não foi possível interpretar a mensagem.");
        continue;
      }
      if (parsed.from?.value?.length !== 1 || parsed.from.value[0].address?.toLowerCase() !== remetente) continue;
      const txts = parsed.attachments.filter(item => /\.txt$/i.test(item.filename || ""));
      if (!txts.length) {
        await registrarErro("Mensagem sem anexo TXT.");
        continue;
      }
      const avisar = !historico && dataSql(meta.internalDate) >= desde && process.env.CENTRAL_PEDIDOS_MODE === "oficial";
      for (const [indice, file] of txts.entries()) {
        const changes = await importarAnexo(file, {
          ...origem, mensagemId: parsed.messageId || origem.mensagemId, assunto: parsed.subject, indice,
        }, avisar ? destinatarios : []);
        for (const [key, value] of Object.entries(changes)) totais[key] += value;
      }
    }
    await q(`INSERT INTO cp_pastas VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE
      validade=VALUES(validade),ultimo_uid=VALUES(ultimo_uid)`, [folderHash, pasta, validity, end]);
  }
}

let working;
export function sincronizarPedidos(conectar = abrirImapCompartilhado) {
  if (working) return { iniciada: false, conclusao: working };
  working = executarSincronizacao(conectar).finally(() => { working = null; });
  return { iniciada: true, conclusao: working };
}

async function executarSincronizacao(conectar) {
  await ensurePedidosSchema();
  const connection = await pool.getConnection();
  let locked = false, client, run;
  let etapa = "BANCO";
  const totais = { mensagens: 0, importados: 0, duplicados: 0, atualizados: 0, erros: 0 };
  try {
    const [[{ acquired }]] = await connection.query("SELECT GET_LOCK(CONCAT(LEFT(SHA2(DATABASE(),256),48),':pedidos'),0) AS acquired");
    locked = acquired === 1;
    if (!locked) return null;
    await q("UPDATE cp_sincronizacoes SET status='interrompida',fim=UTC_TIMESTAMP(3) WHERE status='executando'");
    const [ultima] = await q(`SELECT DATE_FORMAT(inicio,'%Y-%m-%d %H:%i:%s.%f') inicio FROM cp_sincronizacoes
      WHERE status='concluida' ORDER BY id DESC LIMIT 1`);
    const historico = !ultima;
    run = await q("INSERT INTO cp_sincronizacoes (inicio,historico,status) VALUES (UTC_TIMESTAMP(3),?,'executando')", [historico]);
    const caixa = caixaDePedidos();
    etapa = "IMAP_CREDENCIAL";
    client = await conectar(caixa);
    etapa = "IMAP_CONEXAO";
    await client.connect();
    etapa = "IMAP_LISTAGEM";
    const folders = await client.list();
    const paths = folders.filter(folder => !folder.flags.has("\\Noselect")
      && !["\\Junk", "\\Trash", "\\Drafts", "\\Sent"].includes(folder.specialUse)).map(folder => folder.path);
    etapa = "IMPORTACAO";
    const destinatarios = historico ? [] : (await usuariosComAcesso()).filter(user => user.permissions.notificacoes).map(user => user.id);
    for (const pasta of new Set(["INBOX", ...paths])) {
      await lerPasta(client, caixa, pasta, totais, historico, ultima?.inicio.slice(0,23), destinatarios);
    }
    etapa = "FINALIZACAO";
    if (pedidoMode() === "oficial") await entregarPush();
    await q("UPDATE cp_sincronizacoes SET fim=UTC_TIMESTAMP(3),status='concluida',totais=? WHERE id=?", [JSON.stringify(totais), run.insertId]);
    return totais;
  } catch (error) {
    let code = `${etapa}_INTERROMPIDA`;
    if (error.authenticationFailed && (error.responseStatus === "NO" || error.serverResponseCode === "AUTHENTICATIONFAILED")) {
      code = "IMAP_AUTENTICACAO_RECUSADA";
    } else if (/^[\w-]{1,80}$/.test(error.code || "")) {
      code = error.code;
    }
    if (run) await q("UPDATE cp_sincronizacoes SET fim=UTC_TIMESTAMP(3),status='falha',totais=?,erro=? WHERE id=?", [JSON.stringify(totais), code, run.insertId]);
    throw Object.assign(new Error("Falha na sincronização de pedidos"), { code });
  } finally {
    client?.close();
    try {
      if (locked) await connection.query("SELECT RELEASE_LOCK(CONCAT(LEFT(SHA2(DATABASE(),256),48),':pedidos'))");
    } finally {
      connection.release();
    }
  }
}

let started = false;
export function iniciarPedidosWorker() {
  if (started || !pedidoMode() || process.env.CENTRAL_PEDIDOS_IMAP !== "1") return;
  started = true;
  const sync = () => sincronizarPedidos().conclusao.catch(error => {
    console.error("[central-pedidos] Sincronização indisponível", error.code || "ERRO");
  });
  const first = setTimeout(sync, 1000);
  first.unref();
  setInterval(sync, 120000).unref();
}

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";
import { falhar, hash, natural, prepararOficina, rotuloMaquina, texto } from "./base.js";
import { situacoesRecebimento } from "./financeiro.js";
import { arquivoDaNota, importarRemessa, lerNfeProtocolada } from "./notas-anexadas.js";
import { emitenteProducao } from "../emitente-producao.js";

export const canais = ["rede", "franquia", "direto"];

export const usaRestaurante = (canal) => canal === "rede" || canal === "franquia";

let acessoExternoSchema;
async function garantirAcessoExternoSchema(db) {
  if (!acessoExternoSchema) acessoExternoSchema = (async () => {
    await db(`CREATE TABLE IF NOT EXISTS of_rede_credencial (
      acesso BIGINT UNSIGNED NOT NULL PRIMARY KEY,
      tipo VARCHAR(24) NOT NULL DEFAULT 'cliente',
      usuario VARCHAR(64) CHARACTER SET ascii COLLATE ascii_general_ci NOT NULL,
      senha_hash VARCHAR(100) NOT NULL,
      tentativas_falhas TINYINT UNSIGNED NOT NULL DEFAULT 0,
      bloqueado_ate DATETIME NULL,
      ultimo_acesso DATETIME NULL,
      criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uk_of_rede_credencial_usuario (usuario)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    await db(`CREATE TABLE IF NOT EXISTS of_rede_sessao (
      token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_general_ci NOT NULL PRIMARY KEY,
      acesso BIGINT UNSIGNED NOT NULL,
      expira_em DATETIME NOT NULL,
      criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY ix_of_rede_sessao_acesso (acesso),
      KEY ix_of_rede_sessao_expira (expira_em)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  })().catch(e => { acessoExternoSchema = null; throw e; });
  return acessoExternoSchema;
}
const tiposAcessoExterno = new Set(["cliente","fornecedor","parceiro","prestador","gestor_rede","unidade_rede"]);
const usuarioAcessoValido = v => /^[a-z0-9][a-z0-9._-]{2,63}$/.test(String(v||""));
const senhaAcessoValida = v => typeof v === "string" && /^\d{6}$/.test(v);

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
  await garantirAcessoExternoSchema(db);
  const rows = await db(`SELECT a.id,a.nome,a.assinatura,u.sigla,u.unidade,c.usuario,c.tipo,c.ultimo_acesso
    FROM of_rede_acesso a
    LEFT JOIN of_unidade u ON u.id=a.unidade
    LEFT JOIN of_rede_credencial c ON c.acesso=a.id
    WHERE a.revogado_em IS NULL ORDER BY a.id DESC`);
  return rows.map(({ assinatura: chave, ...a }) => ({
    ...a,
    autenticado: !!a.usuario,
    caminho: a.usuario ? "/colaborador/oficina/acesso-externo.html" : caminhoPainel({ id: a.id, assinatura: chave }),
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
export function caminhoNotaFiscal(acesso, os, doc) {
  if (!acesso.id || !acesso.assinatura) return null;
  return "/colaborador/api/acompanhamento-os/rede/notas/" + acesso.id + "/" + os + "/" + doc + "/" +
    assinatura(acesso, "nota/" + os + "/" + doc);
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
export async function ordemDoAcesso(db, acessoId, osId, chave, docId = null) {
  const os = natural(osId);
  await prepararOficina();
  // O acesso geral já lista os cadastros de toda a rede, inclusive antes da confirmação.
  // As unidades continuam restritas às próprias ordens com recebimento e identidade confirmados.
  const [row] = await db(
    `SELECT a.id AS acesso,a.assinatura,a.unidade AS unidade_acesso,o.id,o.maquina,o.dados,o.entrada,o.fase,o.atualizado_em
    FROM of_rede_acesso a JOIN of_os o ON (a.unidade IS NULL OR a.unidade=o.unidade_id)
    WHERE a.id=? AND a.revogado_em IS NULL AND o.id=? AND ${[...ordensAtivas, ordemRede].join(" AND ")}
    AND (a.unidade IS NULL OR (${[...ordensRecebidas, ...ordensDaRedeConfirmadas].join(" AND ")}))`,
    [natural(acessoId), os],
  );
  conferir(row && { id: row.acesso, assinatura: row.assinatura }, docId == null ? "documento/" + os : "nota/" + os + "/" + natural(docId), chave);
  return {
    id: os,
    unidadeAcesso: row.unidade_acesso,
    dados: JSON.parse(row.dados),
    entrada: row.entrada ? JSON.parse(row.entrada) : null,
    fase: row.fase,
    atualizado_em: row.atualizado_em,
    plaqueta: rotuloMaquina(row.maquina),
  };
}
export async function novoAcesso(db, b, usuario) {
  await garantirAcessoExternoSchema(db);
  const nome = texto(b.nome, 100);
  if (!nome || !["rede", "unidade"].includes(b.escopo))
    falhar(422, "Identifique o acesso e sua abrangência.");
  const unidade = b.escopo === "unidade" ? natural(b.unidade) : null;
  if (unidade && !(await db("SELECT id FROM of_unidade WHERE id=?", [unidade])).length)
    falhar(422, "Unidade inválida.");
  const login = String(b.usuario || "").trim().toLowerCase();
  const senha = String(b.senha || "");
  const tipo = tiposAcessoExterno.has(b.tipo) ? b.tipo : (b.escopo === "rede" ? "gestor_rede" : "unidade_rede");
  if (!usuarioAcessoValido(login)) falhar(422, "Use um usuário com 3 a 64 caracteres: letras minúsculas, números, ponto, hífen ou sublinhado.");
  if (!senhaAcessoValida(senha)) falhar(422, "Use uma senha com exatamente 6 dígitos numéricos.");
  const senhaHash = await bcrypt.hash(senha, 12);
  const segredo = randomBytes(32).toString("hex");
  const r = await db("INSERT INTO of_rede_acesso(nome,unidade,assinatura,autor) VALUES(?,?,?,?)", [
    nome, unidade, hash(segredo), usuario.id,
  ]);
  try {
    await db("INSERT INTO of_rede_credencial(acesso,tipo,usuario,senha_hash) VALUES(?,?,?,?)", [r.insertId,tipo,login,senhaHash]);
  } catch (e) {
    await db("DELETE FROM of_rede_acesso WHERE id=?", [r.insertId]);
    if (e?.code === "ER_DUP_ENTRY") falhar(409, "Este usuário externo já está em uso.");
    throw e;
  }
  return { id: r.insertId, caminho: "/colaborador/oficina/acesso-externo.html", usuario: login, tipo };
}

export async function acessoExterno(db, segredo) {
  await prepararOficina();
  await garantirAcessoExternoSchema(db);
  const valor = String(segredo || "");
  const legado = /^([1-9]\d{0,15})\.([a-f0-9]{64})$/.exec(valor);
  if (legado) {
    const [, id, chave] = legado;
    const [acesso] = await db("SELECT id,unidade,assinatura FROM of_rede_acesso WHERE id=? AND revogado_em IS NULL", [natural(id)]);
    conferir(acesso, "painel", chave);
    return acesso;
  }
  if (!/^[a-f0-9]{64}$/.test(valor)) indisponivel();
  const [sessao] = await db(`SELECT a.id,a.unidade,a.assinatura
    FROM of_rede_sessao s JOIN of_rede_acesso a ON a.id=s.acesso
    WHERE s.token_hash=? AND s.expira_em>NOW() AND a.revogado_em IS NULL`, [hash(valor)]);
  if (sessao) return sessao;
  const [antigo] = await db("SELECT id,unidade,assinatura FROM of_rede_acesso WHERE assinatura=? AND revogado_em IS NULL", [hash(valor)]);
  if (!antigo) indisponivel();
  return antigo;
}

export async function loginAcessoExterno(db, usuario, senha) {
  await garantirAcessoExternoSchema(db);
  const login = String(usuario || "").trim().toLowerCase();
  if (!usuarioAcessoValido(login) || !senhaAcessoValida(senha)) return null;
  const [c] = await db(`SELECT c.*,a.revogado_em FROM of_rede_credencial c
    JOIN of_rede_acesso a ON a.id=c.acesso WHERE c.usuario=?`, [login]);
  if (!c || c.revogado_em || (c.bloqueado_ate && new Date(c.bloqueado_ate) > new Date())) {
    await bcrypt.compare(senha, "$2a$12$C6UzMDM.H6dfI/f/IKcEe.3dS1MGwu3tUy.CjG3qS7xY9l7N5A0bG");
    return null;
  }
  const ok = await bcrypt.compare(senha, c.senha_hash);
  if (!ok) {
    const falhas = Number(c.tentativas_falhas || 0) + 1;
    await db("UPDATE of_rede_credencial SET tentativas_falhas=?,bloqueado_ate=? WHERE acesso=?",
      [falhas >= 5 ? 0 : falhas, falhas >= 5 ? new Date(Date.now()+15*60000) : null, c.acesso]);
    return null;
  }
  const token = randomBytes(32).toString("hex");
  await db("DELETE FROM of_rede_sessao WHERE expira_em<=NOW() OR acesso=?", [c.acesso]);
  await db("INSERT INTO of_rede_sessao(token_hash,acesso,expira_em) VALUES(?,?,DATE_ADD(NOW(),INTERVAL 12 HOUR))",
    [hash(token),c.acesso]);
  await db("UPDATE of_rede_credencial SET tentativas_falhas=0,bloqueado_ate=NULL,ultimo_acesso=NOW() WHERE acesso=?", [c.acesso]);
  return { token, expiraEm: new Date(Date.now()+12*60*60*1000).toISOString(), tipo:c.tipo };
}

export async function alterarCredenciaisAcesso(db, acessoId, b) {
  await garantirAcessoExternoSchema(db);
  const id = natural(acessoId);
  const [a] = await db("SELECT id FROM of_rede_acesso WHERE id=? AND revogado_em IS NULL", [id]);
  if (!a) falhar(404, "Acesso não encontrado.");
  const login = String(b.usuario || "").trim().toLowerCase();
  const tipo = tiposAcessoExterno.has(b.tipo) ? b.tipo : null;
  if (!usuarioAcessoValido(login) || !tipo) falhar(422, "Confira o usuário e o tipo de acesso.");
  const senha = String(b.senha || "");
  const senhaHash = senha ? await bcrypt.hash(senha,12) : null;
  if (senha && !senhaAcessoValida(senha)) falhar(422, "Use uma senha com exatamente 6 dígitos numéricos.");
  try {
    if (senhaHash) await db("UPDATE of_rede_credencial SET usuario=?,tipo=?,senha_hash=?,tentativas_falhas=0,bloqueado_ate=NULL WHERE acesso=?",[login,tipo,senhaHash,id]);
    else await db("UPDATE of_rede_credencial SET usuario=?,tipo=? WHERE acesso=?",[login,tipo,id]);
  } catch(e) {
    if (e?.code === "ER_DUP_ENTRY") falhar(409, "Este usuário externo já está em uso.");
    throw e;
  }
  await db("DELETE FROM of_rede_sessao WHERE acesso=?", [id]);
  return {id,usuario:login,tipo};
}

// A lista só expõe estado, número e links assinados de anexos autorizados.
export function notasRestritas(dados, unidadeAcesso) {
  const { destino, mostrar } = destinoPedidoDaRede(dados, "", unidadeAcesso);
  return Boolean(unidadeAcesso && ((destino && !mostrar) ||
    (dados.destinatarioFiscal?.documento && String(dados.destinatarioFiscal.documento).replace(/\D/g,"") !== String(dados.cnpj||"").replace(/\D/g,""))));
}
const mimeFiscal = (mime) => ["application/pdf", "application/xml"].includes(mime);
const notaAnexada = (r) => Number(r.anexada) === 1 && r.estado !== "Cancelado" && mimeFiscal(r.mime);
export function notasDoAcompanhamento(rows, restrito = false, linkArquivo = null) {
  const tipos = [["remessa","Remessa","Aguardando o cliente enviar a nota de remessa"],["retorno","Retorno","Ainda não gerada"],["servico","NFS-e","Ainda não gerada"]];
  return Object.fromEntries(tipos.map(([campo,tipo,vazio])=>{
    if(restrito && campo!=="remessa") return [campo,[{status:"Indisponível neste acesso",tom:"neutro"}]];
    const docs=rows.filter(r=>r.tipo===tipo);
    if(!docs.length)return [campo,[{status:vazio,tom:"pendente"}]];
    return [campo,docs.map(r=>{
      const n=String(r.numero??"").trim();
      const numero=/^[A-Za-z0-9./-]{1,50}$/.test(n)?n:"";
      const resultado=(status,tom,mostrar=false)=>({
        status,tom,...(mostrar&&numero?{numero}:{}),
        ...(tom==="ok" && linkArquivo && notaAnexada(r) && r.id ? {arquivo:linkArquivo(r.id), formato:r.mime==="application/pdf"?"PDF":"XML"} : {}),
      });
      if(r.estado==="Cancelado")return resultado("Cancelada","cancelada",true);
      if(tipo==="Remessa"){
        if(Number(r.anexada)===1)return resultado("Anexada","ok",true);
        return resultado("Registrada · arquivo não anexado","pendente",true);
      }
      if(tipo==="Retorno"&&r.estado==="Registrado"&&Number(r.anexada)===1)return resultado("Nota de retorno anexada","ok",true);
      if(tipo==="NFS-e"&&r.estado==="Registrado"&&Number(r.anexada)===1)return resultado("Nota de serviço anexada","ok",true);
      if(r.estado==="Autorizado"&&Number(r.confirmada)===1)return resultado("Nota fiscal gerada","ok",true);
      if(r.estado==="Autorizado")return resultado("Aguardando confirmação","pendente");
      if(r.estado==="Rascunho")return resultado("Em preparação","pendente");
      if(["Rejeitado","Recusado"].includes(r.estado))return resultado("Não autorizada","cancelada");
      if(r.estado==="Em processamento")return resultado("Em processamento","pendente");
      return resultado("Aguardando autorização","pendente");
    })];
  }));
}

export async function arquivoFiscalDaOrdem(db, ordem, docId) {
  const doc = natural(docId);
  const [r] = await db(
    "SELECT d.id,d.tipo,d.estado,(d.protocolo IS NOT NULL AND d.protocolo<>'') AS confirmada,1 AS anexada,a.mime,a.conteudo AS arquivo FROM of_documento d JOIN of_documento_arquivo a ON a.doc=d.id AND a.os=d.os WHERE d.id=? AND d.os=? AND d.tipo IN ('Remessa','Retorno','NFS-e') ORDER BY (a.mime='application/pdf') DESC LIMIT 1",
    [doc, ordem.id],
  );
  if (!r || !notaAnexada(r)) indisponivel();
  const notas = notasDoAcompanhamento([r], notasRestritas(ordem.dados, ordem.unidadeAcesso), () => "permitido");
  if (!Object.values(notas).flat().some(n => n.arquivo)) indisponivel();
  return { mime:r.mime, arquivo:r.arquivo, nome:"nota-" + doc + (r.mime==="application/pdf"?".pdf":".xml") };
}
export async function notaDoAcesso(db, acessoId, osId, docId, chave) {
  const ordem = await ordemDoAcesso(db, acessoId, osId, chave, docId);
  return arquivoFiscalDaOrdem(db, ordem, docId);
}

// One external submission per OS, across all access links/users. Existing active
// remittance attachments (including staff uploads) cannot be overwritten externally.
export function podeAnexarRemessaCliente(docs) {
  return !docs.some(d => d.tipo === "Remessa" &&
    (Number(d.enviada_cliente) === 1 || (d.estado !== "Cancelado" && Number(d.anexada) === 1)));
}
export async function anexarRemessaCliente(db, acesso, osId, pdf, xml = null) {
  const os = natural(osId);
  if (!acesso?.id) indisponivel();
  if (!pdf?.length || pdf.length > 5 * 1024 * 1024 || pdf.subarray(0, 5).toString() !== "%PDF-")
    falhar(422, "Selecione o PDF válido da nota fiscal de remessa.");
  if (xml?.length > 5 * 1024 * 1024) falhar(422, "O XML ultrapassa o limite permitido.");

  const [row] = await db(
    `SELECT o.id,o.dados,o.fase
     FROM of_rede_acesso a
     JOIN of_os o ON (a.unidade IS NULL OR a.unidade=o.unidade_id)
     WHERE a.id=? AND a.revogado_em IS NULL AND o.id=? AND ${[...ordensAtivas, ordemRede].join(" AND ")}
       AND (a.unidade IS NULL OR (${[...ordensRecebidas, ...ordensDaRedeConfirmadas].join(" AND ")})) FOR UPDATE`,
    [natural(acesso.id), os],
  );
  if (!row) indisponivel();
  const ordem = { id: row.id, dados: JSON.parse(row.dados), fase: row.fase };

  // The OS lock above serializes simultaneous requests for the same order.
  const remessas = await db(
    "SELECT d.tipo,d.estado,(JSON_UNQUOTE(JSON_EXTRACT(d.dados,'$.origemPortalCliente'))='true') AS enviada_cliente,EXISTS(SELECT 1 FROM of_documento_arquivo a WHERE a.doc=d.id AND a.os=d.os) AS anexada FROM of_documento d WHERE d.os=? AND d.tipo='Remessa' FOR UPDATE",
    [os],
  );
  if (!podeAnexarRemessaCliente(remessas))
    falhar(409, "Esta OS já possui nota de remessa anexada. Solicite qualquer correção à Rodrinox.");

  const [duplicado] = await db(
    "SELECT d.id,d.os FROM of_documento d JOIN of_documento_arquivo a ON a.doc=d.id AND a.os=d.os WHERE d.tipo='Remessa' AND d.estado<>'Cancelado' AND a.sha=? LIMIT 1 FOR UPDATE",
    [hash(pdf)],
  );
  if (duplicado) {
    if (String(duplicado.os) !== String(os)) falhar(409, "Este PDF de remessa já está vinculado a outra OS.");
    return { id: duplicado.id, jaAnexado: true };
  }

  let doc;
  if (xml?.length) {
    const nota = lerNfeProtocolada(xml);
    const cnpj = await emitenteProducao();
    doc = await importarRemessa(db, ordem, nota, xml, cnpj);
    const [pdfExistente] = await db(
      "SELECT 1 AS ok FROM of_documento_arquivo WHERE doc=? AND os=? AND mime='application/pdf' LIMIT 1 FOR UPDATE",
      [doc.id, os],
    );
    if (!pdfExistente) await arquivoDaNota(db, os, doc.id, "pdf", pdf);
    await db(
      "UPDATE of_documento SET dados=JSON_SET(dados,'$.origemPortalCliente',true,'$.pdfObrigatorioRecebido',true,'$.xmlComplementar',true) WHERE id=? AND os=?",
      [doc.id, os],
    );
  } else {
    const dados = {
      numero: "",
      forma: "",
      pessoa: texto(ordem.dados.unidade || ordem.dados.cliente || "Cliente da rede", 200),
      data: "",
      total: 0,
      parcelas: [],
      itens: [],
      origem: null,
      chaveEntrada: "",
      remessaPdfCliente: true,
      origemPortalCliente: true,
      pdfObrigatorioRecebido: true,
    };
    const r = await db(
      "INSERT INTO of_documento(os,tipo,estado,dados,chave_oficial) VALUES(?,'Remessa','Registrado',?,NULL)",
      [os, JSON.stringify(dados)],
    );
    doc = { id: r.insertId };
    await arquivoDaNota(db, os, doc.id, "pdf", pdf);
  }
  return { id: doc.id, pdf: true, xml: Boolean(xml?.length) };
}

export async function painelRecebimentos(db, filtros, acesso = null) {
  const pagina = natural(filtros.pagina || 1);
  if (pagina > 100000) falhar(422, "Página inválida.");
  const canal = acesso ? "rede" : texto(filtros.canal, 20);
  const sigla = texto(filtros.sigla, 80);
  const busca = texto(filtros.busca, 120).trim();
  const campo = texto(filtros.campo, 40) || "todos";
  const ordem = filtros.ordem === "chegada_asc" ? "chegada_asc" : "chegada_desc";
  const dataInicial = /^\d{4}-\d{2}-\d{2}$/.test(filtros.dataInicial || "") ? filtros.dataInicial : "";
  const dataFinal = /^\d{4}-\d{2}-\d{2}$/.test(filtros.dataFinal || "") ? filtros.dataFinal : "";
  if (dataInicial && dataFinal && dataInicial > dataFinal) falhar(422, "A data inicial não pode ser posterior à data final.");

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
  const entregaData = "JSON_UNQUOTE(JSON_EXTRACT(o.dados,'$.entrega.data'))";
  const envioData = "(SELECT MAX(e.criado_em) FROM of_evento e WHERE e.os=o.id AND e.tipo IN ('entrega','entrega_administrativa'))";
  const hoje = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
  const inicio = new Date(hoje + "T00:00:00-03:00").toISOString();
  const fim = new Date(new Date(hoje + "T00:00:00-03:00").getTime() + 86400000).toISOString();
  const entreHoje = expr => expr + ">='" + inicio + "' AND " + expr + "<'" + fim + "'";
  const entregaHoje = "((" + entregaData + "='" + hoje + "') OR (" + envioData + ">='" + inicio + "' AND " + envioData + "<'" + fim + "'))";
  const intervalos = {
    hoje: entreHoje(chegada),
    enviados_hoje: envioData + ">='" + inicio + "' AND " + envioData + "<'" + fim + "'",
    entregues_hoje: entregaHoje,
    andamento: "o.fase NOT IN ('Concluída','Entregue')",
    coleta: "o.fase='Concluída'",
    entregues: "o.fase='Entregue'",
    todos: "1=1",
  };
  const visao = filtros.visao || "hoje";
  if (!Object.hasOwn(intervalos, visao)) falhar(422, "Selecione uma visão válida.");

  if (dataInicial) {
    condicoes.push(chegada + ">=?");
    valores.push(new Date(dataInicial + "T00:00:00-03:00").toISOString());
  }
  if (dataFinal) {
    condicoes.push(chegada + "<?");
    valores.push(new Date(new Date(dataFinal + "T00:00:00-03:00").getTime() + 86400000).toISOString());
  }

  const expressoes = {
    chegada,
    origem: "CONCAT_WS(' ',o.sigla,JSON_UNQUOTE(JSON_EXTRACT(o.dados,'$.unidade')))",
    equipamento: "CONCAT_WS(' ',JSON_UNQUOTE(JSON_EXTRACT(o.dados,'$.tipo')),JSON_UNQUOTE(JSON_EXTRACT(o.dados,'$.modelo')),o.maquina)",
    os: "CONCAT('OS RX-',LPAD(o.id,6,'0'),' ',o.id)",
    destino: "CONCAT_WS(' ',JSON_UNQUOTE(JSON_EXTRACT(o.dados,'$.destino.sigla')),JSON_UNQUOTE(JSON_EXTRACT(o.dados,'$.destino.unidade')),JSON_UNQUOTE(JSON_EXTRACT(o.dados,'$.destinoPreparado.sigla')),JSON_UNQUOTE(JSON_EXTRACT(o.dados,'$.destinoPreparado.unidade')))",
    pedido: "CONCAT_WS(' ',JSON_UNQUOTE(JSON_EXTRACT(o.dados,'$.destino.pedido.numero')),JSON_UNQUOTE(JSON_EXTRACT(o.dados,'$.pedidoNumero')),(SELECT p.numero FROM cp_pedidos p WHERE p.id=o.pedido))",
    situacao: "o.fase",
    previsao: "JSON_UNQUOTE(JSON_EXTRACT(o.dados,'$.prazo'))",
    entrega: "CONCAT_WS(' '," + entregaData + "," + envioData + ")",
    remessa: "CASE WHEN EXISTS(SELECT 1 FROM of_documento d WHERE d.os=o.id AND d.tipo='Remessa' AND d.estado<>'Cancelado') THEN 'remessa anexada emitida registrada' ELSE 'aguardando nota remessa' END",
    retorno: "CASE WHEN EXISTS(SELECT 1 FROM of_documento d WHERE d.os=o.id AND d.tipo='Retorno' AND d.estado<>'Cancelado') THEN 'retorno anexado emitido registrado' ELSE 'ainda nao gerada retorno' END",
    servico: "CASE WHEN EXISTS(SELECT 1 FROM of_documento d WHERE d.os=o.id AND d.tipo='NFS-e' AND d.estado<>'Cancelado') THEN 'servico nfse anexada emitida registrada' ELSE 'ainda nao gerada servico' END",
    pagamento: "CASE WHEN EXISTS(SELECT 1 FROM of_titulo t WHERE t.os=o.id AND t.tipo='contas_receber') THEN 'com lancamento contas a receber pagamento' ELSE 'sem lancamento contas a receber aguardando pagamento cliente' END",
  };
  expressoes.todos = "CONCAT_WS(' '," + Object.values(expressoes).join(",") + ")";
  if (!Object.hasOwn(expressoes, campo)) falhar(422, "Selecione uma categoria de pesquisa válida.");
  if (busca) {
    condicoes.push("LOWER(" + expressoes[campo] + ") LIKE ?");
    valores.push("%" + busca.toLocaleLowerCase("pt-BR") + "%");
  }

  const de = " FROM of_os o WHERE " + condicoes.join(" AND ");
  const [resumo] = await db(
    "SELECT " +
      Object.entries(intervalos)
        .map(([k, sql]) => "COUNT(DISTINCT CASE WHEN " + sql + " THEN o.id END) AS " + k)
        .join(",") +
      de,
    valores,
  );
  const rows = await db(
    `SELECT o.id,o.maquina,o.sigla,o.fase,o.pedido,o.dados,o.criado_em AS criado,(SELECT p.numero FROM cp_pedidos p WHERE p.id=o.pedido) AS pedido_numero,${chegada} AS recebido,${envioData} AS enviado` +
      de +
      " AND " +
      intervalos[visao] +
      " ORDER BY recebido " + (ordem === "chegada_asc" ? "ASC" : "DESC") + ",o.id " + (ordem === "chegada_asc" ? "ASC" : "DESC") +
      " LIMIT 51 OFFSET " +
      (pagina - 1) * 50,
    valores,
  );
  const paginaRows=rows.slice(0,50);
  const fiscais=new Map();
  let pagamentos=new Map();
  if(acesso && paginaRows.length){
    const ids=paginaRows.map(r=>r.id);
    const [docs,financeiro]=await Promise.all([
      db("SELECT d.id,d.os,d.tipo,d.estado,(JSON_UNQUOTE(JSON_EXTRACT(d.dados,'$.origemPortalCliente'))='true') AS enviada_cliente,JSON_UNQUOTE(JSON_EXTRACT(d.dados,'$.numero')) AS numero, (d.protocolo IS NOT NULL AND d.protocolo<>'') AS confirmada, EXISTS(SELECT 1 FROM of_documento_arquivo a WHERE a.doc=d.id AND a.os=d.os) AS anexada, (SELECT a.mime FROM of_documento_arquivo a WHERE a.doc=d.id AND a.os=d.os ORDER BY (a.mime='application/pdf') DESC LIMIT 1) AS mime FROM of_documento d WHERE d.os IN ("+ids.map(()=>"?").join(",")+") AND d.tipo IN ('Remessa','Retorno','NFS-e') ORDER BY d.id DESC",ids),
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
        enviado: row.enviado || "",
        cadastro: row.criado,
        recebimentoConfirmado: !!row.recebido,
        origemIdentificada: !!(row.sigla || d.unidade),
        fase: row.fase === "Concluída" ? "Concluída · aguardando coleta" : row.fase,
        previsao: d.prazo || "",
        entregue: d.entrega?.data || (row.fase === "Entregue" ? row.enviado : "") || "",
        pedido: infoDestino.pedido,
        destino: infoDestino.rotulo,
        ...(acesso?{
          podeAnexarRemessa: podeAnexarRemessaCliente(fiscais.get(String(row.id))||[]),
          notas: notasDoAcompanhamento(fiscais.get(String(row.id))||[],
            notasRestritas(d, acesso.unidade), doc => caminhoNotaFiscal(acesso, row.id, doc)),
          pagamento: pagamentos.get(Number(row.id)) || {status:"Sem lançamento no contas a receber",tom:"neutro"},
        }:{}),
      };
    }),
  };
}

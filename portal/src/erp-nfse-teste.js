import { randomInt } from "node:crypto";
import { pool, q } from "./db.js";
import { assinarLote, consultaXml, resultadoMunicipal } from "./nfse-rps-teste.js";
import { vinculosSoap } from "./nfse-giss-homologacao.js";
import { chamarGiss } from "./nfse-giss-soap.js";
import { ErroHomologacao } from "./nfe-a1.js";

const tabela = "rp_nfse_homologacao";
let pronta;
async function preparar() {
  return (pronta ??= q(
    "CREATE TABLE IF NOT EXISTS " +
      tabela +
      " (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, cnpj CHAR(14) NOT NULL, im VARCHAR(15) NOT NULL, numero VARCHAR(15) NOT NULL, dia CHAR(10) NOT NULL, autor BIGINT UNSIGNED NOT NULL, estado VARCHAR(30) NOT NULL, assinado MEDIUMTEXT NOT NULL, protocolo VARCHAR(50), nota VARCHAR(15), verificacao VARCHAR(30), mensagem VARCHAR(700), xml MEDIUMTEXT, atualizado TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, UNIQUE KEY por_numero(cnpj,numero), INDEX recente(cnpj,id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
  ).catch((e) => {
    pronta = undefined;
    throw e;
  }));
}
const campos = "im,numero,dia,estado,protocolo,nota,verificacao,mensagem";
export async function situacaoRps(cnpj) {
  await preparar();
  const [r] = await q("SELECT " + campos + " FROM " + tabela + " WHERE cnpj=? ORDER BY id DESC LIMIT 1", [
    cnpj,
  ]);
  return r || null;
}
export async function xmlRps(cnpj) {
  await preparar();
  const [r] = await q(
    "SELECT xml FROM " + tabela + " WHERE cnpj=? AND estado='Autorizado' ORDER BY id DESC LIMIT 1",
    [cnpj],
  );
  return r?.xml;
}

// A primeira tentativa fica gravada antes do POST. Qualquer repetição usa somente consultas.
export async function operarRps({ cnpj, im, op, anterior, autor, identidade }, deps = {}) {
  if (!/^\d{14}$/.test(cnpj || ""))
    throw new ErroHomologacao("EMITENTE", "Confira o cadastro fiscal do emitente no portal.", 409);
  await preparar();
  const conn = await pool.getConnection();
  const lock = "rp_giss_hml_" + cnpj;
  let preso = false,
    liberar = true;
  const db = async (sql, args) => (await conn.execute(sql, args))[0];
  try {
    const [resultado] = await db("SELECT GET_LOCK(?,0) AS ok", [lock]);
    preso = Number(resultado.ok) === 1;
    if (!preso) throw new ErroHomologacao("RPS_OCUPADO", "Uma consulta deste lote está em andamento.", 409);
    let [r] = await db("SELECT * FROM " + tabela + " WHERE cnpj=? ORDER BY id DESC LIMIT 1", [cnpj]);
    if (r?.estado === "Recusado" && op === "nfse-enviar" && anterior === r.numero) r = null;
    if (r && ["Recusado", "Autorizado"].includes(r.estado))
      return (
        await db("SELECT " + campos + " FROM " + tabela + " WHERE cnpj=? ORDER BY id DESC LIMIT 1", [cnpj])
      )[0];
    if (!r && op !== "nfse-enviar")
      throw new ErroHomologacao("RPS_AUSENTE", "Envie o primeiro RPS de teste antes da consulta.", 409);
    if (!r && !/^\d{1,15}$/.test(im || ""))
      throw new ErroHomologacao("RPS_IM", "Informe a inscrição municipal do prestador.");
    const acoes = await (deps.vinculos || vinculosSoap)(identidade);
    let metodo, xml;
    if (!r) {
      r = {
        cnpj,
        im,
        numero: String(randomInt(100000000, 999999999)),
        dia: new Intl.DateTimeFormat("en-CA", {
          timeZone: "America/Sao_Paulo",
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).format(new Date()),
        estado: "Aguardando confirmação",
      };
      xml = assinarLote(r, identidade);
      await db("INSERT INTO " + tabela + "(cnpj,im,numero,dia,autor,estado,assinado) VALUES(?,?,?,?,?,?,?)", [
        cnpj,
        im,
        r.numero,
        r.dia,
        autor,
        r.estado,
        xml,
      ]);
      metodo = "RecepcionarLoteRps";
    } else {
      const porLote = r.protocolo && r.estado !== "Aguardando confirmação";
      metodo = porLote ? "ConsultarLoteRps" : "ConsultarNfsePorRps";
      xml = consultaXml({ ...r, protocolo: porLote ? r.protocolo : null });
    }
    let v;
    try {
      const raw = await (deps.chamar || chamarGiss)(metodo, xml, identidade, acoes);
      v = resultadoMunicipal(metodo, raw, r);
    } catch (e) {
      const msg =
        e instanceof ErroHomologacao
          ? e.message
          : "Não foi possível confirmar a resposta municipal. Consulte novamente este lote.";
      await db("UPDATE " + tabela + " SET mensagem=? WHERE cnpj=? AND numero=?", [msg, cnpj, r.numero]);
      throw new ErroHomologacao("RPS_PENDENTE", msg, 502);
    }
    await db(
      "UPDATE " +
        tabela +
        " SET estado=?,mensagem=?,protocolo=COALESCE(?,protocolo),nota=?,verificacao=?,xml=? WHERE cnpj=? AND numero=?",
      [
        v.estado,
        v.mensagem,
        v.protocolo || null,
        v.nota || null,
        v.verificacao || null,
        v.xml || null,
        cnpj,
        r.numero,
      ],
    );
    return (
      await db("SELECT " + campos + " FROM " + tabela + " WHERE cnpj=? ORDER BY id DESC LIMIT 1", [cnpj])
    )[0];
  } finally {
    if (preso) {
      try {
        await db("SELECT RELEASE_LOCK(?)", [lock]);
      } catch {
        liberar = false;
        conn.destroy();
      }
    }
    if (liberar) conn.release();
  }
}

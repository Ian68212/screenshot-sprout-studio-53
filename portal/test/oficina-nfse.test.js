import test from "node:test";
import assert from "node:assert/strict";
import { testarGiss } from "../src/nfse-giss-homologacao.js";

const ns = "http://schemas.xmlsoap.org/wsdl/";
const definicoes = (xml) => '<definitions xmlns="' + ns + '">' + xml + "</definitions>";
const contrato = definicoes(
  '<portType name="Nfse"><operation name="RecepcionarLoteRps"/><operation name="ConsultarLoteRps"/><operation name="ConsultarNfsePorRps"/></portType>',
);

test("consulta municipal confere operações do WSDL inclusive com importação local", async () => {
  const chamadas = [];
  const r = await testarGiss({}, async (url) => {
    chamadas.push(url.search);
    return chamadas.length === 1 ? definicoes('<import location="?wsdl=1"/>') : contrato;
  });
  assert.deepEqual(chamadas, ["?wsdl", "?wsdl=1"]);
  assert.equal(r.operacoes.length, 3);
});

test("contrato incompleto, resposta HTML e importação externa não confirmam o teste", async () => {
  for (const doc of ["<html/>", definicoes(""), definicoes('<import location="https://example.org/x"/>')]) {
    let chamadas = 0;
    await assert.rejects(
      testarGiss({}, async () => {
        chamadas++;
        return doc;
      }),
      { codigo: "GISS_WSDL" },
    );
    assert.equal(chamadas, 1);
  }
});

import { vinculosSoap } from "../src/nfse-giss-homologacao.js";
import { criarLote, descricao, operacoes, resultadoMunicipal, xmlTexto } from "../src/nfse-rps-teste.js";
import { parseXml } from "../src/nfe-homologacao.js";
import { extrairResposta } from "../src/nfse-giss-soap.js";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

const tipos = "http://www.giss.com.br/tipos-v2_04.xsd";
const registro = { cnpj: "00000000000001", im: "12", numero: "90001", dia: "2026-04-01", estado: "Recebido" };
function resposta(op, conteudo) {
  const [raiz, nome] = operacoes[op];
  return (
    "<p:" +
    raiz +
    ' xmlns:p="http://www.giss.com.br/' +
    nome +
    '-v2_04.xsd" xmlns:t="' +
    tipos +
    '">' +
    conteudo +
    "</p:" +
    raiz +
    ">"
  );
}
function comprovante(r) {
  const inf = criarLote(r).match(
    /<t:InfDeclaracaoPrestacaoServico [\s\S]+?<\/t:InfDeclaracaoPrestacaoServico>/,
  )[0];
  return (
    "<t:CompNfse><t:Nfse><t:InfNfse><t:Numero>71</t:Numero><t:CodigoVerificacao>TESTE</t:CodigoVerificacao>" +
    "<t:DeclaracaoPrestacaoServico>" +
    inf +
    "</t:DeclaracaoPrestacaoServico></t:InfNfse></t:Nfse></t:CompNfse>"
  );
}
const recebimento = (r) =>
  resposta(
    "RecepcionarLoteRps",
    "<p:NumeroLote>" + r.numero + "</p:NumeroLote><p:Protocolo>AB12</p:Protocolo>",
  );
const autorizada = (r) =>
  resposta("ConsultarLoteRps", "<p:Situacao>4</p:Situacao><p:ListaNfse>" + comprovante(r) + "</p:ListaNfse>");
const mensagem = (texto) =>
  "<t:ListaMensagemRetorno><t:MensagemRetorno><t:Codigo>EX</t:Codigo><t:Mensagem>" +
  texto +
  "</t:Mensagem></t:MensagemRetorno></t:ListaMensagemRetorno>";

test("inclui o país da prestação no RPS de homologação de Jundiaí", () => {
  const xml = parseXml(criarLote(registro));
  const campos = xml.getElementsByTagNameNS(tipos, "CodigoPais");
  assert.equal(campos.length, 1);
  const pais = campos.item(0);
  assert.equal(pais.parentNode.localName, "Servico");
  assert.equal(pais.parentNode.namespaceURI, tipos);
  assert.equal(pais.textContent, "0076");
});

test("vínculo SOAP 1.1 usa as ações declaradas pelo serviço", async () => {
  const metodos = Object.keys(operacoes);
  const ws = definicoes(
    '<binding xmlns:s="http://schemas.xmlsoap.org/wsdl/soap/"><s:binding/>' +
      metodos
        .map((op) => '<operation name="' + op + '"><s:operation soapAction="acao/' + op + '"/></operation>')
        .join("") +
      "</binding>",
  );
  const m = await vinculosSoap({}, async () => ws);
  for (const op of metodos) assert.equal(m.get(op), "acao/" + op);
  await assert.rejects(
    vinculosSoap({}, async () => contrato),
    { codigo: "GISS_WSDL" },
  );
});
test("diferencia recebimento, processamento, duplicidade, recusa e nota vinculada ao RPS", () => {
  const op = "RecepcionarLoteRps";
  assert.equal(resultadoMunicipal(op, recebimento(registro), registro).estado, "Recebido");
  assert.throws(() => resultadoMunicipal(op, recebimento({ ...registro, numero: "90002" }), registro), {
    codigo: "RPS_RETORNO",
  });
  assert.equal(
    resultadoMunicipal(op, resposta(op, mensagem("Lote já recebido anteriormente")), registro).estado,
    "Aguardando confirmação",
  );
  assert.equal(
    resultadoMunicipal(op, resposta(op, mensagem("Inscrição inválida")), registro).estado,
    "Recusado",
  );
  const consultar = "ConsultarLoteRps";
  assert.equal(
    resultadoMunicipal(consultar, resposta(consultar, "<p:Situacao>2</p:Situacao>"), registro).estado,
    "Recebido",
  );
  assert.equal(
    resultadoMunicipal(
      consultar,
      resposta(consultar, "<p:Situacao>3</p:Situacao>" + mensagem("Serviço inválido")),
      registro,
    ).estado,
    "Recusado",
  );
  const xml = autorizada(registro);
  for (const adulterado of [
    xml.replace(descricao, "outra operação"),
    xml.replace(registro.cnpj, "00000000000002"),
    xml.replace("1.00</t:ValorServicos>", "2.00</t:ValorServicos>"),
    xml.replace("HML", "PRD"),
  ])
    assert.throws(() => resultadoMunicipal(consultar, adulterado, registro), { codigo: "RPS_RETORNO" });
  const dado = resultadoMunicipal(consultar, xml, registro);
  assert.equal(dado.nota, "71");
  assert.equal(dado.estado, "Autorizado");
  assert.match(dado.xml, /CompNfse/);
  const env =
    '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><n:ConsultarLoteRpsResponse xmlns:n="http://nfse.abrasf.org.br"><outputXML>' +
    xmlTexto(xml) +
    "</outputXML></n:ConsultarLoteRpsResponse></s:Body></s:Envelope>";
  assert.equal(extrairResposta(consultar, env), xml);
  assert.throws(() => extrairResposta(op, env), { codigo: "GISS_SOAP" });
});

test(
  "grava primeiro, impede dois envios e recupera uma resposta perdida por RPS no MariaDB",
  {
    skip: process.env.OFICINA_TESTE !== "1" || process.env.DB_NAME !== "rodrinox_oficina_test",
  },
  async (t) => {
    const { operarRps, situacaoRps, xmlRps } = await import("../src/erp-nfse-teste.js");
    const { q, pool } = await import("../src/db.js");
    const dir = await mkdtemp(join(tmpdir(), "giss-simulacao-"));
    t.after(async () => {
      await rm(dir, { recursive: true, force: true });
      await pool.end();
    });
    execFileSync(
      "openssl",
      [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-days",
        "1",
        "-subj",
        "/CN=Simulador",
        "-keyout",
        "chave",
        "-out",
        "folha",
      ],
      { cwd: dir, stdio: "ignore" },
    );
    const cnpj = registro.cnpj;
    const parametros = {
      cnpj,
      im: registro.im,
      autor: 1,
      op: "nfse-enviar",
      identidade: {
        key: await readFile(join(dir, "chave")),
        leaf: await readFile(join(dir, "folha"), "utf8"),
      },
    };
    await situacaoRps(cnpj);
    await q("DELETE FROM rp_nfse_homologacao WHERE cnpj=?", [cnpj]);
    let chamadas = [],
      liberar,
      emCurso;
    const espera = new Promise((resolve) => {
      liberar = resolve;
    });
    const iniciou = new Promise((resolve) => {
      emCurso = resolve;
    });
    const deps = {
      vinculos: async () => new Map(),
      chamar: async (op, xml) => {
        chamadas.push(op);
        const r = await situacaoRps(cnpj);
        if (op === "RecepcionarLoteRps") {
          assert.equal(r.estado, "Aguardando confirmação");
          assert.match(xml, /SignatureValue/);
          emCurso();
          await espera;
          throw Error("resposta perdida");
        }
        assert.match(xml, new RegExp(">" + r.numero + "<"));
        return resposta("ConsultarNfsePorRps", comprovante({ ...r, cnpj }));
      },
    };
    const pendente = operarRps(parametros, deps);
    await iniciou;
    try {
      await assert.rejects(operarRps(parametros, deps), { codigo: "RPS_OCUPADO" });
    } finally {
      liberar();
    }
    await assert.rejects(pendente, { codigo: "RPS_PENDENTE" });
    assert.equal(await xmlRps(cnpj), undefined);
    assert.equal((await operarRps(parametros, deps)).estado, "Autorizado");
    assert.equal((await operarRps(parametros, deps)).nota, "71");
    assert.deepEqual(chamadas, ["RecepcionarLoteRps", "ConsultarNfsePorRps"]);
    assert.match(await xmlRps(cnpj), /TESTE/);

    await t.test("envia novo XML após E383 e preserva o RPS recusado", async () => {
      const empresaTeste = "00000000000002",
        anterior = "901";
      await q("DELETE FROM rp_nfse_homologacao WHERE cnpj=?", [empresaTeste]);
      await q(
        "INSERT INTO rp_nfse_homologacao(cnpj,im,numero,dia,autor,estado,assinado,mensagem) VALUES(?,?,?,?,1,'Recusado',?,?)",
        [empresaTeste, registro.im, anterior, registro.dia, "<teste/>", "E383"],
      );
      const destino = {
        vinculos: async () => new Map(),
        chamar: async (op, xml) => {
          assert.equal(op, "RecepcionarLoteRps");
          const doc = parseXml(xml);
          assert.equal(doc.getElementsByTagNameNS(tipos, "CodigoPais").item(0).textContent, "0076");
          return recebimento({ numero: doc.getElementsByTagNameNS(tipos, "NumeroLote").item(0).textContent });
        },
      };
      const novo = await operarRps({ ...parametros, cnpj: empresaTeste, anterior }, destino);
      assert.equal(novo.estado, "Recebido");
      assert.notEqual(novo.numero, anterior);
      const [antigo] = await q("SELECT estado,mensagem FROM rp_nfse_homologacao WHERE cnpj=? AND numero=?", [
        empresaTeste,
        anterior,
      ]);
      assert.equal(antigo.estado, "Recusado");
      assert.equal(antigo.mensagem, "E383");
    });
  },
);

import { consultarServicoGiss } from "../src/oficina/servico-giss.js";
const erroAssinatura = mensagem("E174").replace(">EX<",">V999<");
test("V999 · E174 sem situação consulta só o mesmo RPS, sem reenvio",async()=>{
  const r={...registro,numero:"2",protocolo:"ABC"};
  const ops=[];
  const retorno=await consultarServicoGiss(r,async(op,xml)=>{
    ops.push(op);
    if(op==="ConsultarLoteRps"){
      assert.match(xml,/<p:Protocolo>ABC</);
      return resposta(op,erroAssinatura);
    }
    assert.match(xml,/<t:Numero>2<\/t:Numero>/);
    assert.doesNotMatch(xml,/Protocolo/);
    return resposta(op,comprovante(r));
  });
  assert.deepEqual(ops,["ConsultarLoteRps","ConsultarNfsePorRps"]);
  assert.equal(retorno.estado,"Autorizado");
  assert.equal(r.protocolo,"ABC");
});
test("E174 na consulta não libera emissão, nem aceita uma NFS-e de outro RPS",async()=>{
  const r={...registro,protocolo:"ABC"};
  const retorno=await consultarServicoGiss(r,async op=>resposta(op,erroAssinatura));
  assert.equal(retorno.estado,"Em processamento");
  assert.match(retorno.mensagem,/V999 · E174 .*RPS não assinado.*\/ RPS: V999/);
  await assert.rejects(consultarServicoGiss(r,async op=>resposta(op,
    op==="ConsultarLoteRps"?erroAssinatura:comprovante({...registro,numero:"32"}))),{codigo:"RPS_RETORNO"});
});
test("situação 3 mantém rejeição e detalhe do lote sem consultar novamente",async()=>{
  const retorno=await consultarServicoGiss({...registro,protocolo:"ABC"},async op=>{
    assert.equal(op,"ConsultarLoteRps");
    return resposta(op,"<p:Situacao>3</p:Situacao>"+erroAssinatura.replaceAll("MensagemRetorno","MensagemRetornoLote"));
  });
  assert.equal(retorno.estado,"Recusado");
  assert.match(retorno.mensagem,/E174 .*RPS não assinado/);
});

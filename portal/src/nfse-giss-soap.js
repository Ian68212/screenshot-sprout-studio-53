import https from "node:https";
import { XMLSerializer } from "@xmldom/xmldom";
import { ErroHomologacao } from "./nfe-a1.js";
import { parseXml } from "./nfe-homologacao.js";
import { xmlTexto, operacoes } from "./nfse-rps-teste.js";

const destino = "https://v2-ws-homologacao.giss.com.br/service-ws/nf/nfse-ws";
const soap = "http://schemas.xmlsoap.org/soap/envelope/";
const cabecalho =
  '<cabecalho xmlns="http://www.giss.com.br/cabecalho-v2_04.xsd" versao="2.04"><versaoDados>2.04</versaoDados></cabecalho>';
const inesperado = () =>
  new ErroHomologacao(
    "GISS_SOAP",
    "O GissOnline não confirmou a operação. Consulte o lote antes de tentar um novo envio.",
    502,
  );
export function extrairResposta(op, raw) {
  const envelope = parseXml(raw).documentElement;
  if (envelope.localName !== "Envelope" || envelope.namespaceURI !== soap) throw inesperado();
  const corpo = Array.from(envelope.childNodes).find(
    (n) => n.localName === "Body" && n.namespaceURI === soap,
  );
  const respostas = Array.from(corpo?.childNodes || []).filter((n) => n.nodeType === 1);
  const resposta = respostas[0];
  if (respostas.length !== 1 || resposta.localName !== op + "Response") throw inesperado();
  const elementos = Array.from(resposta.childNodes).filter((n) => n.nodeType === 1);
  if (elementos.length !== 1) throw inesperado();
  if (elementos[0].localName === operacoes[op][0]) return new XMLSerializer().serializeToString(elementos[0]);
  return elementos[0].textContent.trim();
}
export async function chamarGiss(op, xml, identidade, acoes, url = destino) {
  if (!Object.hasOwn(operacoes, op) || !acoes.has(op)) throw inesperado();
  const corpo =
    '<s:Envelope xmlns:s="' +
    soap +
    '" xmlns:n="http://nfse.abrasf.org.br"><s:Body><n:' +
    op +
    "Request>" +
    "<nfseCabecMsg>" +
    xmlTexto(cabecalho) +
    "</nfseCabecMsg><nfseDadosMsg>" +
    xmlTexto(xml) +
    "</nfseDadosMsg></n:" +
    op +
    "Request></s:Body></s:Envelope>";
  const raw = await new Promise((resolve, reject) => {
    const req = https.request(
      url,
      {
        method: "POST",
        agent: false,
        rejectUnauthorized: true,
        minVersion: "TLSv1.2",
        key: identidade.key,
        cert: identidade.cert,
        signal: AbortSignal.timeout(18000),
        headers: { "Content-Type": "text/xml; charset=utf-8", SOAPAction: JSON.stringify(acoes.get(op)) },
      },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          reject(
            new ErroHomologacao(
              "GISS_HTTP",
              "O GissOnline respondeu HTTP " + res.statusCode + ". Consulte o mesmo RPS.",
              502,
            ),
          );
          return;
        }
        const partes = [];
        let tam = 0;
        res.on("data", (chunk) => {
          tam += chunk.length;
          if (tam > 900000) res.destroy(inesperado());
          else partes.push(chunk);
        });
        res.on("error", reject);
        res.on("end", () => resolve(Buffer.concat(partes).toString("utf8")));
      },
    );
    req.on("error", reject);
    req.end(corpo);
  });
  return extrairResposta(op, raw);
}

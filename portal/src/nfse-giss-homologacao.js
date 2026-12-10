import https from "node:https";
import { ErroHomologacao } from "./nfe-a1.js";
import { parseXml } from "./nfe-homologacao.js";

const endpoint = new URL("https://v2-ws-homologacao.giss.com.br/service-ws/nf/nfse-ws?wsdl");
const wsdl = "http://schemas.xmlsoap.org/wsdl/";
const metodos = ["RecepcionarLoteRps", "ConsultarLoteRps", "ConsultarNfsePorRps"];
const contratoInvalido = () => new ErroHomologacao("GISS_WSDL", "O emissor municipal não retornou o contrato esperado dos serviços de RPS.", 502);

async function lerContrato(url, identidade) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, {
      key: identidade.key, cert: identidade.cert, rejectUnauthorized: true,
      minVersion: "TLSv1.2", agent: false, signal: AbortSignal.timeout(12000),
    }, res => {
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new ErroHomologacao("GISS_HTTP", "O ambiente de testes municipal respondeu HTTP " + res.statusCode + ".", 502));
      }
      const partes = [];
      let tamanho = 0;
      res.on("data", parte => {
        tamanho += parte.length;
        if (tamanho > 512000) res.destroy(contratoInvalido());
        else partes.push(parte);
      });
      res.on("error", reject);
      res.on("end", () => resolve(Buffer.concat(partes).toString("utf8")));
    });
    req.on("error", reject);
  });
}

async function* documentosContrato(identidade, ler, servico = endpoint) {
  const fila = [servico], visitados = new Set();
  while (fila.length && visitados.size < 4) {
    const url = fila.shift();
    if (visitados.has(url.href)) continue;
    visitados.add(url.href);
    let xml;
    try { xml = await ler(url, identidade); }
    catch (e) {
      if (e instanceof ErroHomologacao) throw e;
      throw new ErroHomologacao("GISS_CONEXAO", "A conexão segura com o serviço municipal falhou. Confira o A1 e a disponibilidade do serviço.", 502);
    }
    let doc;
    try { doc = parseXml(xml); } catch { throw contratoInvalido(); }
    if (doc.documentElement.localName !== "definitions" || doc.documentElement.namespaceURI !== wsdl) throw contratoInvalido();
    yield doc;
    for (const imp of Array.from(doc.getElementsByTagNameNS(wsdl, "import"))) {
      const loc = imp.getAttribute("location");
      if (!loc) continue;
      let destino;
      try { destino = new URL(loc, url); } catch { continue; }
      if (destino.origin === servico.origin && destino.pathname === servico.pathname &&
          !destino.username && !destino.password && !destino.hash && !visitados.has(destino.href))
        fila.push(destino);
    }
  }
}
export async function testarGiss(identidade, ler = lerContrato) {
  const operacoes = new Set();
  for await (const doc of documentosContrato(identidade,ler)) {
    for (const op of Array.from(doc.getElementsByTagNameNS(wsdl, "operation"))) {
      if (op.parentNode?.namespaceURI === wsdl && ["portType", "binding"].includes(op.parentNode.localName))
        operacoes.add((op.getAttribute("name") || "").toLowerCase());
    }
    if (metodos.every(n => operacoes.has(n.toLowerCase())))
      return { ambiente: "Homologação GissOnline", operacoes: metodos };
  }
  throw contratoInvalido();
}

export async function vinculosSoap(identidade, ler = lerContrato, servico = endpoint) {
  const soap11 = "http://schemas.xmlsoap.org/wsdl/soap/";
  for await (const doc of documentosContrato(identidade, ler, servico)) {
    for (const binding of Array.from(doc.getElementsByTagNameNS(wsdl,"binding"))) {
      const metodosSoap = new Map();
      if (!binding.getElementsByTagNameNS(soap11,"binding").length) continue;
      for (const op of Array.from(binding.getElementsByTagNameNS(wsdl,"operation"))) {
        const soapOp = op.getElementsByTagNameNS(soap11,"operation")[0];
        if (soapOp) metodosSoap.set(op.getAttribute("name"),soapOp.getAttribute("soapAction") || "");
      }
      if (metodos.every(m => metodosSoap.has(m))) return metodosSoap;
    }
  }
  throw contratoInvalido();
}

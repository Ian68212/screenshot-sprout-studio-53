import { XMLSerializer } from "@xmldom/xmldom";
import { X509Certificate } from "node:crypto";
import { SignedXml } from "xml-crypto";
import { parseXml } from "./nfe-homologacao.js";
import { chaveArquivada, digitoChave } from "./nfe-producao.js";
import { ErroHomologacao } from "./nfe-a1.js";

const ns = "http://www.portalfiscal.inf.br/nfe";
const ds = "http://www.w3.org/2000/09/xmldsig#";
const child = (node, name, namespace = ns) => {
  const found = Array.from(node?.childNodes || []).filter(n => n.nodeType === 1 && n.namespaceURI === namespace && n.localName === name);
  return found.length === 1 ? found[0] : null;
};
const text = (node, name) => child(node, name)?.textContent || "";

// Recupera exclusivamente o cadastro do próprio emitente. Destinatário, itens e
// tributação da transação anterior nunca são utilizados na nova operação.
export function extrairEmitenteAutorizado(source, cnpj, origem, agora = Date.now()) {
  try {
    const ref = chaveArquivada(source, cnpj);
    if (!ref) return null;
    const doc = parseXml(source), root = doc.documentElement;
    const nota = child(root, "NFe"), info = child(nota, "infNFe"), ide = child(info, "ide");
    const protocol = child(child(root, "protNFe"), "infProt");
    const emit = child(info, "emit"), address = child(emit, "enderEmit");
    const date = text(ide, "dhEmi");
    const instante = Date.parse(date);
    const assinatura = child(nota, "Signature", ds);
    const signedInfo = child(assinatura, "SignedInfo", ds);
    const reference = child(signedInfo, "Reference", ds);
    const digest = child(reference, "DigestValue", ds)?.textContent;
    const certificate = child(child(child(assinatura, "KeyInfo", ds), "X509Data", ds), "X509Certificate", ds);
    const ids = Array.from(doc.getElementsByTagName("*")).filter(e => e.getAttribute("Id") === "NFe" + ref.chave);
    if (!["100", "150"].includes(text(protocol, "cStat")) ||
        !/^\d{15}(?:\d{2})?$/.test(text(protocol, "nProt")) ||
        info?.getAttribute("versao") !== "4.00" ||
        doc.getElementsByTagNameNS(ns, "NFe").length !== 1 ||
        doc.getElementsByTagNameNS(ns, "infNFe").length !== 1 ||
        doc.getElementsByTagNameNS(ds, "Signature").length !== 1 ||
        ids.length !== 1 || ids[0] !== info || !certificate ||
        reference?.getAttribute("URI") !== "#NFe" + ref.chave ||
        !digest || text(protocol, "digVal") !== digest ||
        text(ide, "mod") !== "55" || text(ide, "cUF") !== "35" ||
        !/^\d{1,3}$/.test(text(ide, "serie")) || !/^[1-9]\d{0,8}$/.test(text(ide, "nNF")) ||
        ref.chave.slice(2, 6) !== date.slice(2, 4) + date.slice(5, 7) ||
        ref.chave.slice(22, 25) !== text(ide, "serie").padStart(3, "0") ||
        ref.chave.slice(25, 34) !== text(ide, "nNF").padStart(9, "0") ||
        ref.chave.slice(34, 35) !== text(ide, "tpEmis") ||
        ref.chave.slice(35, 43) !== text(ide, "cNF") ||
        ref.chave.slice(43) !== text(ide, "cDV") || digitoChave(ref.chave.slice(0, 43)) !== ref.chave.slice(43) ||
        text(emit, "CNPJ") !== cnpj || text(address, "UF") !== "SP" ||
        !text(emit, "xNome") || !text(emit, "IE") ||
        !["1", "2", "3", "4"].includes(text(emit, "CRT")) ||
        !/^\d{4}-\d{2}-\d{2}T/.test(date) || !Number.isFinite(instante) || instante > Number(agora) + 300000 ||
        !["xLgr", "nro", "xBairro", "cMun", "xMun", "UF"].every(k => text(address, k))) return null;
    const serializer = new XMLSerializer();
    const verifier = new SignedXml({
      publicCert: new X509Certificate(Buffer.from(certificate.textContent, "base64")).toString(),
      getCertFromKeyInfo: () => null,
    });
    verifier.loadSignature(assinatura);
    if (!verifier.checkSignature(serializer.serializeToString(nota))) return null;
    // Certificados de notas históricas podem estar vencidos hoje. Verificamos a
    // integridade assinada e o vínculo do protocolo; isto não é consulta atual à
    // SEFAZ nem atestado da cadeia ICP-Brasil do certificado anexado no XML.
    return {
      xml: serializer.serializeToString(emit),
      data: date,
      resumo: {
        cnpj, nome: text(emit, "xNome"), ie: text(emit, "IE"), crt: text(emit, "CRT"),
        endereco: [text(address, "xLgr"), text(address, "nro"), text(address, "xCpl"),
          text(address, "xBairro"), text(address, "xMun") + " / " + text(address, "UF"), text(address, "CEP")].filter(Boolean).join(", "),
        origem, numeroOrigem: ref.numero, serieOrigem: ref.serie,
      },
    };
  } catch { return null; }
}

export async function carregarEmitenteFiscal(run, cnpj) {
  const candidates = [];
  const own = await run("SELECT chave,autorizada FROM rp_nfe_producao WHERE cnpj=? AND autorizada IS NOT NULL AND protocolo IS NOT NULL ORDER BY criado_em DESC LIMIT 20", [cnpj]);
  for (const row of own) {
    const result = extrairEmitenteAutorizado(String(row.autorizada || ""), cnpj, "NF-e autorizada no portal");
    if (result) candidates.push(result);
  }
  // A ordem de importação não é necessariamente a ordem de emissão. Percorre
  // as referências e compara dhEmi, evitando recuperar um cadastro mais antigo.
  let cursor = 0;
  while (true) {
    const rows = await run("SELECT id,arquivo FROM rp_hist_documento WHERE modulo='nfe' AND id>? AND LOWER(nome) LIKE '%.xml' ORDER BY id LIMIT 100", [cursor]);
    for (const row of rows) {
      cursor = Number(row.id);
      const result = extrairEmitenteAutorizado(row.arquivo.toString("utf8"), cnpj, "NF-e autorizada do histórico importado");
      if (result) candidates.push(result);
    }
    if (rows.length < 100) break;
  }
  candidates.sort((a, b) => Date.parse(b.data) - Date.parse(a.data));
  if (candidates.length) return candidates[0];
  const error = new ErroHomologacao("EMITENTE_INCOMPLETO", "O cadastro fiscal completo do emitente não foi localizado. Importe uma NF-e própria autorizada com o cadastro atual da empresa para conferir razão social, endereço, IE e regime tributário.", 422);
  error.pendencias = [{ campo: "emitente", mensagem: error.message }];
  throw error;
}

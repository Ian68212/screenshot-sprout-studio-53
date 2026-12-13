import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";
import { pacoteNfeXsd } from "./nfe-xsd-pacote.js";

const require = createRequire(import.meta.url);
const LIMITE_XML_BYTES = 900000;
const TEMPO_MAXIMO_MS = 8000;
const MAX_CONCORRENTES = 2;
let emValidacao = 0;

function erro(codigo, mensagem, status = 422, detalhes = []) {
  return Object.assign(new Error(mensagem), { codigo, status, detalhes });
}

// O worker é autocontido para funcionar tanto no portal Express como no bundle
// Nitro. Somente o pacote WASM é resolvido como dependência externa. Nenhum XML,
// certificado ou chave é escrito em disco, em log ou enviado a outro serviço.
const workerSource = String.raw`
const { parentPort, workerData } = require("node:worker_threads");
const { gunzipSync } = require("node:zlib");
const { createHash } = require("node:crypto");
(async () => {
  let schema, validator, document, lib, fase = "preparacao";
  const deny = { match: () => true, open: () => undefined, read: () => 0, close: () => true };
  try {
    lib = await import(workerData.moduleUrl);
    const buffers = Object.create(null);
    for (const file of workerData.pacote.arquivos) {
      const bytes = gunzipSync(Buffer.from(file.gzip, "base64"), { maxOutputLength: file.bytes });
      if (bytes.length !== file.bytes || createHash("sha256").update(bytes).digest("hex") !== file.sha256) {
        throw new Error("Integridade do schema");
      }
      buffers["/schemas/" + file.nome] = bytes;
    }
    // Remove inclusive provedores padrão. O deny cobre todo nome fora dos cinco
    // schemas fixados. Não se registra o provedor Node/fs oferecido pela lib.
    lib.xmlCleanupInputProvider();
    if (!lib.xmlRegisterInputProvider(deny) ||
        !lib.xmlRegisterInputProvider(new lib.XmlBufferInputProvider(buffers))) {
      throw new Error("Provedor indisponivel");
    }
    const option = lib.ParseOption.XML_PARSE_NONET | lib.ParseOption.XML_PARSE_NO_XXE |
      lib.ParseOption.XML_PARSE_NO_SYS_CATALOG;
    schema = lib.XmlDocument.fromBuffer(buffers["/schemas/nfe_v4.00.xsd"], {
      url: "/schemas/nfe_v4.00.xsd", option,
    });
    validator = lib.XsdValidator.fromDoc(schema);
    // Depois de compilar o schema, a entrada do usuário não pode abrir nem
    // mesmo um dos schemas conhecidos. Todos os acessos externos são negados.
    lib.xmlCleanupInputProvider();
    if (!lib.xmlRegisterInputProvider(deny)) throw new Error("Provedor indisponivel");
    fase = "documento";
    document = lib.XmlDocument.fromString(workerData.xml, { option });
    validator.validate(document);
    parentPort.postMessage({ valido: true });
  } catch (cause) {
    if (fase !== "documento") {
      parentPort.postMessage({ valido: false, indisponivel: true });
    } else {
      // Mensagens nativas podem conter valores pessoais da nota. Expor somente
      // nomes de campos, linha e categoria; jamais o XML ou a mensagem bruta.
      const detalhes = (Array.isArray(cause?.details) ? cause.details : []).slice(0, 8).map(d => {
        const raw = String(d.message || "");
        const element = raw.match(/Element '(?:\{[^}]*\})?([A-Za-z_][A-Za-z0-9_.:-]*)'/)?.[1];
        const attribute = raw.match(/attribute '(?:\{[^}]*\})?([A-Za-z_][A-Za-z0-9_.:-]*)'/)?.[1];
        const campo = ([element, attribute && "@" + attribute].filter(Boolean).join("/") || "XML").slice(0, 96);
        let mensagem = "Estrutura XML inválida.";
        if (/Missing child element|is required but missing|required attribute/i.test(raw)) mensagem = "Campo obrigatório ausente.";
        else if (/not expected|not allowed/i.test(raw)) mensagem = "Campo não permitido ou fora da sequência do leiaute.";
        else if (/valid value|facet|pattern|length|enumeration/i.test(raw)) mensagem = "Formato ou valor fora do padrão do leiaute.";
        return { campo, linha: Number.isSafeInteger(d.line) && d.line > 0 ? d.line : null, mensagem };
      });
      parentPort.postMessage({ valido: false, detalhes });
    }
  } finally {
    document?.dispose();
    validator?.dispose();
    schema?.dispose();
    lib?.xmlCleanupInputProvider();
  }
})().catch(() => parentPort.postMessage({ valido: false, indisponivel: true }));
`;

/**
 * Valida a NF-e assinada contra o XSD oficial fixado, sem normalizar seus bytes.
 * Deve ser chamada depois da assinatura/verificação criptográfica e antes de
 * qualquer consulta/transmissão. XSD não substitui as regras de negócio da SEFAZ.
 */
export async function validarNfeXsd(xmlAssinado) {
  if (typeof xmlAssinado !== "string" || !xmlAssinado.trim() ||
      Buffer.byteLength(xmlAssinado, "utf8") > LIMITE_XML_BYTES ||
      /<!\s*(?:DOCTYPE|ENTITY)\b/i.test(xmlAssinado) || xmlAssinado.includes("\0")) {
    throw erro("NFEXSD_INVALIDO", "XML inválido: revise o arquivo e o limite de 900 KB.");
  }
  if (emValidacao >= MAX_CONCORRENTES) {
    throw erro("NFEXSD_LIMITE", "Há outras notas em validação. Aguarde alguns segundos e tente novamente.", 503);
  }
  let moduleUrl;
  try {
    // JSON via require mantém compatibilidade com o bundle Nitro, que pode
    // remover atributos de imports ESM. Não carregar o motor no bootstrap.
    const enginePackage = require("libxml2-wasm/package.json");
    if (enginePackage.version !== "0.7.2") throw new Error("Versão do motor fiscal divergente");
    moduleUrl = pathToFileURL(require.resolve("libxml2-wasm")).href;
  } catch {
    throw erro("NFEXSD_INDISPONIVEL", "O validador fiscal está indisponível. A nota não foi transmitida.", 503);
  }
  emValidacao++;
  let worker, timer;
  try {
    return await new Promise((resolve, reject) => {
      let finalizado = false;
      const finish = (error, result) => {
        if (finalizado) return;
        finalizado = true;
        clearTimeout(timer);
        error ? reject(error) : resolve(result);
      };
      worker = new Worker(workerSource, {
        eval: true,
        workerData: { moduleUrl, xml: xmlAssinado, pacote: pacoteNfeXsd },
        resourceLimits: { maxOldGenerationSizeMb: 64, maxYoungGenerationSizeMb: 16, stackSizeMb: 4 },
      });
      timer = setTimeout(() => finish(erro("NFEXSD_TEMPO", "A validação fiscal excedeu o tempo limite. A nota não foi transmitida.", 503)), TEMPO_MAXIMO_MS);
      worker.once("message", result => {
        if (result?.valido === true) {
          finish(null, {
            valido: true,
            schema: pacoteNfeXsd.id,
            entrada: "nfe_v4.00.xsd",
            publicacao: pacoteNfeXsd.publicacao,
          });
        } else if (result?.indisponivel) {
          finish(erro("NFEXSD_INDISPONIVEL", "O validador fiscal está indisponível. A nota não foi transmitida.", 503));
        } else {
          const detalhes = Array.isArray(result?.detalhes) ? result.detalhes : [];
          const resumo = detalhes.slice(0, 3).map(d => d.campo + ": " + d.mensagem).join(" ");
          finish(erro("NFEXSD_INVALIDO", "A nota não atende ao leiaute XML da NF-e." + (resumo ? " " + resumo : " Revise seus campos."), 422, detalhes));
        }
      });
      worker.once("error", () => finish(erro("NFEXSD_INDISPONIVEL", "O validador fiscal está indisponível. A nota não foi transmitida.", 503)));
      worker.once("exit", () => finish(erro("NFEXSD_INDISPONIVEL", "O validador fiscal foi interrompido. A nota não foi transmitida.", 503)));
    });
  } catch (cause) {
    if (typeof cause?.codigo === "string" && cause.codigo.startsWith("NFEXSD_")) throw cause;
    throw erro("NFEXSD_INDISPONIVEL", "O validador fiscal está indisponível. A nota não foi transmitida.", 503);
  } finally {
    clearTimeout(timer);
    // Mantém o slot ocupado até a thread terminar: o timeout também interrompe
    // efetivamente o processamento WASM e não deixa validações órfãs em execução.
    try { await worker?.terminate(); } finally { emValidacao--; }
  }
}

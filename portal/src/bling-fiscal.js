import { promisify } from "node:util";
import { gunzip } from "node:zlib";

const decompress = promisify(gunzip);
const MAX_DOCUMENT_BYTES = 12 * 1024 * 1024;
const MAX_RESPONSE_BYTES = 18 * 1024 * 1024;

export async function readBlingFiscalDocument(response, format) {
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > MAX_RESPONSE_BYTES) throw new Error("document_too_large");
    chunks.push(chunk);
  }
  const { data } = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if (!Array.isArray(data) || data.length !== 1 || typeof data[0]?.conteudo !== "string") {
    throw new Error("invalid_document_envelope");
  }
  const contents = await decompress(Buffer.from(data[0].conteudo, "base64"), { maxOutputLength: MAX_DOCUMENT_BYTES });
  if (format === "pdf" && contents.toString("ascii", 0, 5) === "%PDF-") return contents;
  if (format === "xml" && /^\s*<(?:\?xml\s|(?:[\w.-]+:)?(?:nfeProc|NFe)(?:\s|>))/.test(contents.toString("utf8", 0, 256))) return contents;
  throw new Error("invalid_document_format");
}

import assert from "node:assert/strict";
import { X509Certificate } from "node:crypto";
import { once } from "node:events";
import test from "node:test";
import tls from "node:tls";
import { hostHomologacaoSP, tlsHomologacaoSP } from "../src/nfe-sefaz-sp-tls.js";

test("homologação de SP acrescenta somente a raiz SSL v10 oficial à verificação TLS", () => {
  const caPadrao = tls.getCACertificates?.("default") ?? tls.rootCertificates;
  assert.deepEqual(tlsHomologacaoSP.ca.slice(0, -1), caPadrao);
  const raiz = new X509Certificate(tlsHomologacaoSP.ca.at(-1));
  assert.equal(raiz.fingerprint256, "6E:0B:FF:06:9A:26:99:4C:15:DE:2C:48:88:CC:54:AF:84:88:2E:54:95:B7:FB:F6:6B:E9:CC:FF:EC:74:89:F6");
  assert.ok(raiz.ca && raiz.verify(raiz.publicKey));
  assert.equal(tlsHomologacaoSP.rejectUnauthorized, true);
});

test("o servidor de homologação apresenta certificado válido para seu endereço", {
  skip: process.env.TESTAR_TLS_SEFAZ_SP !== "1",
}, async () => {
  const socket = tls.connect({
    ...tlsHomologacaoSP, host: hostHomologacaoSP, servername: hostHomologacaoSP, port: 443,
  });
  try {
    await once(socket, "secureConnect", { signal: AbortSignal.timeout(20000) });
    assert.equal(socket.authorized, true);
    assert.ok(socket.getPeerX509Certificate().checkHost(hostHomologacaoSP));
  } finally {
    socket.destroy();
  }
});

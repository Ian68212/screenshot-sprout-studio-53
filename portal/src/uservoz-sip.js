import { createHash } from "node:crypto";

export const DOMINIO_SIP = "suite.uservoz.com.br";
export const SERVIDOR_SIP = "wss://webrtc.dazsoft.com:8080";
const REALM = "discador";
const md5 = value => createHash("md5").update(value).digest("hex");

export function respostaDigestSip(pedido, login, senha) {
  if (!pedido || !/^[a-z0-9_.-]{1,64}$/i.test(login) || !senha) return null;
  const { metodo, uri, realm, nonce, algoritmo, qop, cnonce, nc } = pedido;
  if (realm !== REALM || algoritmo !== "MD5" || typeof nonce !== "string" ||
      !/^[a-zA-Z0-9._+/=-]{1,192}$/.test(nonce)) return null;

  // O servidor assina somente o registro ou a discagem destinados ao PABX da empresa.
  const uriDiscagem = typeof uri === "string" &&
    /^sip:(?:\+|%2B)?(?:[0-9*]|%23){1,32}@suite\.uservoz\.com\.br$/.test(uri);
  if (!(metodo === "REGISTER" && uri === `sip:${DOMINIO_SIP}`) &&
      !(metodo === "INVITE" && uriDiscagem)) return null;
  if (qop !== undefined && (qop !== "auth" || typeof nc !== "string" ||
      !/^[a-f0-9]{8}$/i.test(nc) || typeof cnonce !== "string" ||
      !/^[a-zA-Z0-9._-]{1,64}$/.test(cnonce))) return null;

  const ha1 = md5(`${login}:${realm}:${senha}`);
  const ha2 = md5(`${metodo}:${uri}`);
  return md5(qop ? `${ha1}:${nonce}:${nc}:${cnonce}:${qop}:${ha2}` : `${ha1}:${nonce}:${ha2}`);
}

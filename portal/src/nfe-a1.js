import { X509Certificate, createPrivateKey, createPublicKey } from "node:crypto";
import forge from "node-forge";

export class ErroHomologacao extends Error {
  constructor(codigo, mensagem, status = 422) {
    super(mensagem);
    this.codigo = codigo;
    this.status = status;
  }
}

export function abrirA1(pfx, senha) {
  let p12;
  try {
    const asn = forge.asn1.fromDer(pfx.toString("binary"));
    p12 = forge.pkcs12.pkcs12FromAsn1(asn, false, senha);
  } catch (err) {
    if (/invalid password|could not decrypt|mac could not be verified/i.test(err.message)) {
      throw new ErroHomologacao("A1_SENHA", "O PFX não abriu com a senha informada. Confira a senha do certificado selecionado.");
    }
    throw new ErroHomologacao("A1_FORMATO", "Não foi possível ler o certificado. Selecione o arquivo A1 original em formato PFX ou P12.");
  }
  const bags = type => p12.getBags({ bagType: type })[type] || [];
  const keys = [...bags(forge.pki.oids.pkcs8ShroudedKeyBag), ...bags(forge.pki.oids.keyBag)].filter(b => b.key);
  if (keys.length !== 1 || !keys[0].key.n) {
    throw new ErroHomologacao("A1_CHAVE", "O PFX precisa conter uma chave privada RSA para assinatura de NF-e.");
  }
  // Export only inside this request. The TLS stack receives PEM, so it never has to open a legacy PFX.
  const key = Buffer.from(forge.pki.privateKeyToPem(keys[0].key));
  try {
    const publicKey = createPublicKey(createPrivateKey(key));
    const certificates = bags(forge.pki.oids.certBag).filter(b => b.cert)
      .map(b => new X509Certificate(forge.pki.certificateToPem(b.cert)));
    const folha = certificates.find(c => c.publicKey.equals(publicKey));
    if (!folha) throw new ErroHomologacao("A1_PAR", "O certificado correspondente à chave privada não foi encontrado no PFX.");
    if (Date.now() < Date.parse(folha.validFrom)) throw new ErroHomologacao("A1_INICIO", "A validade deste certificado ainda não começou.");
    if (Date.now() > Date.parse(folha.validTo)) throw new ErroHomologacao("A1_VENCIDO", "O certificado selecionado está vencido. Selecione o A1 vigente.");
    const chain = [folha];
    let current = folha;
    while (!current.checkIssued(current)) {
      const parent = certificates.find(c => c.ca && !chain.includes(c) && current.checkIssued(c) && current.verify(c.publicKey));
      if (!parent || parent.checkIssued(parent)) break;
      chain.push(parent);
      current = parent;
    }
    return { key, leaf: folha.toString(), cert: chain.map(c => c.toString()).join("\n") };
  } catch (error) {
    key.fill(0);
    throw error;
  }
}

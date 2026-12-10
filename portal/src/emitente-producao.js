import { q } from "./db.js";
import { ErroHomologacao } from "./nfe-a1.js";

export async function emitenteProducao() {
  if (/^\d{14}$/.test(process.env.SEFAZ_CNPJ || "")) return process.env.SEFAZ_CNPJ;
  let rows = [];
  try {
    rows = await q(
      "SELECT DISTINCT SUBSTRING(chave,7,14) cnpj FROM rp_nfe_teste WHERE protocolo IS NOT NULL LIMIT 2",
    );
  } catch (error) {
    if (error.code !== "ER_NO_SUCH_TABLE") throw error;
  }
  if (rows.length === 1) return rows[0].cnpj;
  throw new ErroHomologacao(
    "EMITENTE",
    "Configure o CNPJ do emitente no servidor para a emissão em produção.",
    409,
  );
}

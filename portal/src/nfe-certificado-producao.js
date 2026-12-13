import { ErroHomologacao } from "./nfe-a1.js";
import {certificadoA1Ler,certificadoA1Existe} from "./fiscal-certificado-vault.js";

export function certificadoProducaoConfigurado(env = process.env) {
  return !!(env.SEFAZ_PFX_BASE64 && env.SEFAZ_PFX_PASSWORD);
}

// Sempre devolve uma cópia descartável; não mantém a chave privada nem a senha
// do usuário em banco, sessão, log ou resposta HTTP.
export function credencialProducao(file, body = {}, env = process.env) {
  if (file || body.senha) {
    if (!file || typeof body.senha !== "string" || !body.senha)
      throw new ErroHomologacao("A1", "Selecione o certificado A1 e informe a senha correspondente.");
    return { pfx: file, senha: body.senha };
  }
  if (!certificadoProducaoConfigurado(env))
    throw new ErroHomologacao("A1", "Selecione o certificado A1 e informe a senha para assinar a nota.");
  const encoded = String(env.SEFAZ_PFX_BASE64).replace(/\s/g, "");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded) || encoded.length > 1200000)
    throw new ErroHomologacao("A1_CONFIGURADO", "O certificado A1 configurado não pôde ser lido. Revise a configuração fiscal.", 422);
  const pfx = Buffer.from(encoded, "base64");
  if (!pfx.length || pfx.length > 900000) {
    pfx.fill(0);
    throw new ErroHomologacao("A1_CONFIGURADO", "O certificado A1 configurado não pôde ser lido. Revise a configuração fiscal.", 422);
  }
  return { pfx, senha: String(env.SEFAZ_PFX_PASSWORD) };
}

export async function certificadoProducaoDisponivel(){return await certificadoA1Existe() || certificadoProducaoConfigurado();}
export async function credencialProducaoPersistida(file,body={},env=process.env){
 if(file||body.senha)return credencialProducao(file,body,env);
 const stored=await certificadoA1Ler();return stored||credencialProducao(file,body,env);
}

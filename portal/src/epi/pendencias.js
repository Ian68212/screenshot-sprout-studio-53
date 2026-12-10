import {q} from "../db.js";

async function contar(sql,usuario){
  try{const [row]=await q(sql,[usuario]);return Number(row.total);}
  catch(e){if(e.code==="ER_NO_SUCH_TABLE")return 0;throw e;}
}

export async function contarPendenciasSst(usuario){
  const [epis,documentos]=await Promise.all([
    contar("SELECT COUNT(*) total FROM sst_epi_registros WHERE usuario_id=? AND estado='pendente'",usuario),
    contar("SELECT COUNT(*) total FROM sst_assinaturas a JOIN sst_documentos d ON d.id=a.documento_id WHERE a.usuario_id=? AND a.assinado_em IS NULL AND d.arquivado_em IS NULL",usuario)
  ]);
  return epis+documentos;
}

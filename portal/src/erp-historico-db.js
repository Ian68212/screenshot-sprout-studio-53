import { q, transaction, auditar } from "./db.js";
import { orderAttachmentsDDL } from "./service-order-documents.js";

let ready;
export function ensureHistory() {
  return ready ??= (async () => {
    for (const sql of [
      `CREATE TABLE IF NOT EXISTS rp_hist_lote (
        hash CHAR(64) CHARACTER SET ascii PRIMARY KEY, nome VARCHAR(180) NOT NULL,
        resumo LONGTEXT NOT NULL, criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS rp_hist_linha (
        lote CHAR(64) CHARACTER SET ascii NOT NULL, modulo VARCHAR(32) NOT NULL, linha INT UNSIGNED NOT NULL, dados LONGTEXT NOT NULL,
        PRIMARY KEY (lote,modulo,linha), FOREIGN KEY (lote) REFERENCES rp_hist_lote(hash)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS rp_hist_documento (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, lote CHAR(64) CHARACTER SET ascii NOT NULL,
        modulo VARCHAR(32) NOT NULL, nome VARCHAR(240) NOT NULL, hash CHAR(64) CHARACTER SET ascii NOT NULL,
        arquivo LONGBLOB NOT NULL, KEY (lote,modulo,id), FOREIGN KEY (lote) REFERENCES rp_hist_lote(hash)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS rp_hist_os (
        id VARCHAR(18) PRIMARY KEY, numero BIGINT UNSIGNED NOT NULL, lista LONGTEXT NOT NULL, ficha LONGTEXT NULL,
        KEY (numero)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS rp_hist_os_carga (
        id TINYINT PRIMARY KEY, pagina INT UNSIGNED NOT NULL, enumerada BOOLEAN NOT NULL
      ) ENGINE=InnoDB`,
      orderAttachmentsDDL,
    ]) await q(sql);
  })().catch(error=>{ready=undefined;throw error;});
}
export async function saveBackup(backup,name,user,ip) {
  const {tables,documents,digest}=backup;
  const resumo = Object.fromEntries(tables.map(t=>[t.module,{colunas:t.columns,quantidade:t.rows.length}]));
  for (const doc of documents) {
    resumo[doc.module] ??= {documentos:true,quantidade:0};
    resumo[doc.module].quantidade++;
  }
  return transaction(async run=>{
    // The parent row serializes identical submissions. Its children commit in the same transaction.
    try {
      await run("INSERT INTO rp_hist_lote (hash,nome,resumo) VALUES (?,?,?)",[digest,name,JSON.stringify(resumo)]);
    } catch(error) {
      if (error.code!=="ER_DUP_ENTRY") throw error;
      return {hash:digest,repetido:true};
    }
    for (const t of tables) {
      for(let i=0;i<t.rows.length;i+=50) {
        const batch=t.rows.slice(i,i+50);
        const values=batch.flatMap((cells,j)=>[digest,t.module,i+j+1,JSON.stringify(cells)]);
        await run("INSERT INTO rp_hist_linha (lote,modulo,linha,dados) VALUES "+batch.map(()=>"(?,?,?,?)").join(","),values);
      }
    }
    for (const doc of documents) await run("INSERT INTO rp_hist_documento (lote,modulo,nome,hash,arquivo) VALUES (?,?,?,?,?)",
      [digest,doc.module,doc.name,doc.digest,doc.bytes]);
    const [counts]=await run("SELECT (SELECT COUNT(*) FROM rp_hist_linha WHERE lote=?) AS linhas,(SELECT COUNT(*) FROM rp_hist_documento WHERE lote=?) AS docs",[digest,digest]);
    if (+counts.linhas!==tables.reduce((n,t)=>n+t.rows.length,0)||+counts.docs!==documents.length) throw Error("Falha na conferência da importação.");
    await auditar(user,"erp_historico_importar",digest,ip,run);
    return {hash:digest,repetido:false};
  });
}
export async function archivedOrder(id) {
  await ensureHistory();
  const [order]=await q("SELECT ficha FROM rp_hist_os WHERE id=?",[id]);
  return order?.ficha ? JSON.parse(order.ficha) : null;
}
export async function attachRecoveredPhotos() {
  try {
    await q(`INSERT INTO rp_os_anexos (ordem_id,nome,mime,arquivo,hash,autor_id,criado_em)
      SELECT f.ordem_id,CONCAT('OS-',o.numero,'-',LEFT(f.hash,16),IF(f.mime='image/png','.png','.jpg')),
        f.mime,f.arquivo,UNHEX(f.hash),f.autor_id,f.criado_em FROM rp_os_fotos_fila f
      JOIN rp_hist_os o ON o.id=f.ordem_id AND o.numero=f.numero
      LEFT JOIN rp_os_anexos a ON a.ordem_id=f.ordem_id AND a.hash=UNHEX(f.hash)
      WHERE a.id IS NULL AND f.mime IN ('image/png','image/jpeg') AND f.arquivo IS NOT NULL AND SHA2(f.arquivo,256)=f.hash
      ON DUPLICATE KEY UPDATE id=rp_os_anexos.id`);
  } catch(error) { if (error.code!=="ER_NO_SUCH_TABLE") throw error; }
}
export async function orderProgress() {
  const [counts]=await q("SELECT COUNT(*) listadas,COUNT(ficha) completas FROM rp_hist_os");
  const [state]=await q("SELECT pagina,enumerada FROM rp_hist_os_carga WHERE id=1");
  const [files]=await q("SELECT COUNT(*) anexos FROM rp_os_anexos a JOIN rp_hist_os o ON o.id=a.ordem_id");
  let missing=0;
  try {
    const [row]=await q(`SELECT COUNT(*) n FROM rp_os_fotos_fila f JOIN rp_hist_os o ON o.id=f.ordem_id
      LEFT JOIN rp_os_anexos a ON a.ordem_id=f.ordem_id AND a.hash=UNHEX(f.hash) WHERE a.id IS NULL`);
    missing=Number(row.n);
  } catch(error) { if (error.code!=="ER_NO_SUCH_TABLE") throw error; }
  return {...counts,...files,semArquivo:missing,pagina:state?.pagina||1,enumerada:!!state?.enumerada};
}


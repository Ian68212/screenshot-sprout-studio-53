import path from "node:path";
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { transaction } from "../db.js";
import { diretoriosDeHistorico } from "../erp-backup.js";
import { hash, prepararOficina } from "./base.js";
import { lerPlanilha, mapear, importar } from "./unidades.js";
import { importarClientes } from "./clientes.js";
import { lerClientesXlsx } from "./planilha-clientes.js";

// O conteúdo da planilha fica somente na pasta privada da hospedagem.
const arquivo = "Cadastro-McDonalds.xlsx";
const esperado = "63c2d93672ec39ddfc3b6e9b5d4106fc6469f5a0b611e28f1a823b4ff1d02fb8";
export async function importarBasePrivada() {
  await prepararOficina();
  for (const dir of diretoriosDeHistorico()) {
    let fd;
    try {
      fd = await open(path.join(dir, arquivo), constants.O_RDONLY | constants.O_NOFOLLOW);
    } catch (err) {
      if (err.code === "ENOENT") continue;
      throw err;
    }
    let bytes;
    try {
      const st = await fd.stat();
      if (!st.isFile() || st.size > 8 * 1024 * 1024) throw Error("Arquivo inicial inválido");
      bytes = await fd.readFile();
    } finally {
      await fd.close();
    }
    if (hash(bytes) !== esperado) throw Error("O arquivo inicial foi alterado");
    const unidades = await transaction(async (db) => {
      const novo = await db("INSERT IGNORE INTO of_importacao(origem,hash) VALUES(?,?)", [
        arquivo,
        esperado,
      ]);
      if (!novo.affectedRows) {
        const [r] = await db("SELECT resumo FROM of_importacao WHERE origem=?", [arquivo]);
        return { ...JSON.parse(r.resumo), jaImportado: true };
      }
      const { registros, pendencias, ambiguas } = mapear(lerPlanilha(bytes));
      const total = await importar(db, registros);
      const resumo = {
        unidades: registros.length,
        ...total,
        pendencias: pendencias.length,
        ambiguas: ambiguas.length,
      };
      await db("UPDATE of_importacao SET resumo=? WHERE origem=?", [
        JSON.stringify(resumo),
        arquivo,
      ]);
      return resumo;
    });
    const clientes = await importarClientes(lerClientesXlsx(bytes), {
      origem: "clientes:" + arquivo,
      digest: esperado,
    });
    return {
      ...unidades,
      clientes: {
        ...clientes,
        pendencias: Array.isArray(clientes.pendencias)
          ? clientes.pendencias.length
          : clientes.pendencias,
      },
    };
  }
  return null;
}

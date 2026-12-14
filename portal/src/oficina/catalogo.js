import { baseLocal } from "../erp-local.js";
import { chaveTipo, falhar, natural, texto } from "./base.js";

export function tiposEquipamento(db, busca) {
  return db(
    "SELECT id,nome FROM of_tipo_equipamento WHERE LOCATE(?,nome)>0 ORDER BY nome LIMIT 60",
    [texto(busca, 1200)],
  );
}

function campoJson(colunas, nome) {
  const pos = colunas.indexOf(nome);
  if (pos < 0) falhar(409, "Confira as colunas do cadastro de produtos e estoque.");
  return "JSON_UNQUOTE(JSON_EXTRACT(dados,'$[" + pos + "]'))";
}

export async function produtosEquipamento(db, tipo, busca) {
  const base = await baseLocal();
  if (!base) return [];
  const colunas = base.resumo.produtos.colunas;
  const nome = campoJson(colunas, "Descrição"),
    codigo = campoJson(colunas, "Código");
  const termo = texto(busca, 160);
  return db(
    `SELECT p.id,${nome} AS nome,${codigo} AS codigo,v.produto IS NOT NULL AS vinculado
    FROM rp_erp_registro p LEFT JOIN of_tipo_equipamento t ON t.chave=?
    LEFT JOIN of_tipo_produto v ON v.tipo=t.id AND v.produto=p.id
    WHERE p.modulo='produtos' AND ((?<>'' AND (LOCATE(?,${nome})>0 OR LOCATE(?,${codigo})>0)) OR (?='' AND v.produto IS NOT NULL))
    ORDER BY vinculado DESC,nome,p.id LIMIT 50`,
    [chaveTipo(texto(tipo, 1200)), termo, termo, termo, termo],
  );
}

export async function produtoEquipamento(db, id, consultarSaldo = false) {
  const base = await baseLocal();
  if (!base) falhar(409, "Cadastro de produtos indisponível.");
  const pc = base.resumo.produtos.colunas;
  const [produto] = await db(
    `SELECT id,${campoJson(pc, "Descrição")} AS nome,${campoJson(pc, "Código")} AS codigo,
    ${campoJson(pc, "ID")} AS origem FROM rp_erp_registro WHERE id=? AND modulo='produtos'`,
    [natural(id)],
  );
  if (!produto) falhar(422, "Produto não localizado no cadastro.");
  const { origem, ...resultado } = produto;
  if (!consultarSaldo) return resultado;
  const sc = base.resumo.saldos_estoque.colunas;
  resultado.depositos = origem
    ? await db(
        `SELECT ${campoJson(sc, "Depósito*")} AS nome,${campoJson(sc, "Movimentação de Estoque*")} AS saldo
    FROM rp_erp_registro WHERE modulo='saldos_estoque' AND ${campoJson(sc, "ID Produto")}=?
    AND (?='' OR COALESCE(${campoJson(sc, "Código SKU*")},'') IN ('',?)) ORDER BY nome,id`,
        [origem, produto.codigo, produto.codigo],
      )
    : [];
  return resultado;
}

export async function registrarTipo(db, dados, b) {
  if (!Object.hasOwn(b, "tipo") && !Object.hasOwn(b, "produtoId")) return;
  const nome = texto(dados.tipo, 1200);
  if (!nome) {
    if (b.produtoId) falhar(422, "Informe o tipo de equipamento antes de vincular o produto.");
    delete dados.tipoId;
    delete dados.produto;
    return;
  }
  const chave = chaveTipo(nome);
  await db(
    "INSERT INTO of_tipo_equipamento(chave,nome) VALUES(?,?) ON DUPLICATE KEY UPDATE chave=VALUES(chave)",
    [chave, nome],
  );
  const [tipo] = await db("SELECT id,nome FROM of_tipo_equipamento WHERE chave=? FOR UPDATE", [
    chave,
  ]);
  if (dados.tipoId !== tipo.id) delete dados.produto;
  dados.tipoId = tipo.id;
  dados.tipo = tipo.nome;
  if (!Object.hasOwn(b, "produtoId")) return;
  if (!b.produtoId) {
    delete dados.produto;
    return;
  }
  const produto = await produtoEquipamento(db, b.produtoId);
  await db(
    "INSERT INTO of_tipo_produto(tipo,produto) VALUES(?,?) ON DUPLICATE KEY UPDATE produto=VALUES(produto)",
    [tipo.id, produto.id],
  );
  dados.produto = produto;
}

export async function equipamentosAcabados(db, busca = "") {
  const base = await baseLocal();
  if (!base) return [];
  const pc = base.resumo.produtos.colunas, sc = base.resumo.saldos_estoque.colunas;
  const col = (a, cols, k) => a+"."+campoJson(cols,k).replace("JSON_UNQUOTE(JSON_EXTRACT(dados,", "JSON_UNQUOTE(JSON_EXTRACT(dados,"); 
  const json = (a, cols, k) => campoJson(cols,k).replace("EXTRACT(dados,", "EXTRACT("+a+".dados,");
  const nome=json("p",pc,"Descrição"), codigo=json("p",pc,"Código"), origem=json("p",pc,"ID"), saldoOrigem=json("s",sc,"ID Produto");
  const termo=texto(busca,160);
  return db(`SELECT DISTINCT p.id,${nome} AS nome,${codigo} AS codigo
    FROM ind_registro i JOIN rp_erp_registro s ON s.id=i.id AND s.modulo='saldos_estoque'
    JOIN rp_erp_registro p ON p.modulo='produtos' AND ${origem}=${saldoOrigem}
    WHERE i.grupo='itens' AND (JSON_UNQUOTE(JSON_EXTRACT(i.dados,'$.classe'))='Produto acabado'
      OR JSON_UNQUOTE(JSON_EXTRACT(i.dados,'$.categoria'))='1')
    AND (?='' OR LOCATE(?,${nome})>0 OR LOCATE(?,${codigo})>0)
    ORDER BY nome,p.id LIMIT 100`,[termo,termo,termo]);
}

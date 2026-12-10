import { baseLocal } from "../erp-local.js";
import { auditar } from "../db.js";
import { normalizeCpf, normalizeCnpj } from "../bling-catalog.js";
import { chave, falhar, natural, texto } from "./base.js";

// Os valores continuam nas posições do CSV importado, inclusive os campos que a oficina não edita.
const campos = {
  nome: "Nome",
  fantasia: "Fantasia",
  documento: "CNPJ / CPF",
  pessoa: "Tipo pessoa",
  email: "E-mail",
  telefone: "Fone",
  celular: "Celular",
  endereco: "Endereço",
  numero: "Número",
  complemento: "Complemento",
  bairro: "Bairro",
  cep: "CEP",
  cidade: "Cidade",
  uf: "UF",
  codigo: "Código",
  papel: "Tipo contato",
  situacao: "Situação",
};
const editaveis = Object.keys(campos).filter((k) => !["papel", "situacao", "codigo"].includes(k));
export const codigoDocumento = (v) =>
  String(v ?? "")
    .replace(/[.\s/-]/g, "")
    .toUpperCase();
const papeis = (s) =>
  (s || "")
    .split(/[,;/|]+/)
    .map((v) => v.trim())
    .filter(Boolean);
const cliente = (papel) => papeis(papel).some((p) => p.toLowerCase() === "cliente");
async function esquema() {
  const base = await baseLocal();
  const cols = base?.resumo.contatos?.colunas;
  if (!cols || !["nome", "documento", "papel", "situacao"].every((k) => cols.includes(campos[k])))
    falhar(409, "O cadastro de contatos do histórico ainda não está disponível.");
  const pos = Object.fromEntries(Object.entries(campos).map(([k, n]) => [k, cols.indexOf(n)]));
  return { pos, tamanho: cols.length };
}
const ler = (cells, pos) =>
  Object.fromEntries(Object.entries(pos).map(([k, i]) => [k, String(cells[i] ?? "").trim()]));
const valorSql = (i) =>
  i < 0 ? "''" : "COALESCE(JSON_UNQUOTE(JSON_EXTRACT(dados,'$[" + i + "]')),'')";
const docSql = (pos) =>
  "UPPER(REPLACE(REPLACE(REPLACE(REPLACE(" +
  valorSql(pos.documento) +
  ",'.',''),'/',''),'-',''),' ',''))";
const ativo = (c) => !["excluído", "excluido", "inativo"].includes(c.situacao.toLowerCase());
const compacto = (c) => ({
  id: c.id,
  nome: c.nome,
  fantasia: c.fantasia,
  documento: c.documento,
  codigo: c.codigo,
});
export async function listarClientes(db, filtros, revisao = false) {
  const { pos } = await esquema(),
    pagina = natural(filtros.pagina || 1);
  if (pagina > 100000) falhar(422, "Página inválida.");
  const termo = texto(filtros.busca, 160),
    papel = valorSql(pos.papel);
  const condicoes = [
    "modulo='contatos'",
    valorSql(pos.situacao) + " COLLATE utf8mb4_unicode_ci NOT IN ('Excluído','Inativo')",
    revisao
      ? "TRIM(" + papel + ")=''"
      : papel +
        " COLLATE utf8mb4_unicode_ci REGEXP '(^|[,;/|])[[:space:]]*cliente[[:space:]]*($|[,;/|])'",
  ];
  const args = [];
  if (termo) {
    const padrao = "%" + termo.replace(/[!_%]/g, (c) => "!" + c) + "%";
    const op = ["nome", "fantasia", "codigo"].map(
      (k) => valorSql(pos[k]) + " COLLATE utf8mb4_unicode_ci LIKE ? ESCAPE '!'",
    );
    args.push(padrao, padrao, padrao);
    const doc = codigoDocumento(termo);
    if (doc && /\d/.test(doc)) {
      op.push("LOCATE(?," + docSql(pos) + ")>0");
      args.push(doc);
    }
    condicoes.push("(" + op.join(" OR ") + ")");
  }
  const rows = await db(
    "SELECT id,dados FROM rp_erp_registro WHERE " +
      condicoes.join(" AND ") +
      " ORDER BY " +
      valorSql(pos.nome) +
      " COLLATE utf8mb4_unicode_ci,id LIMIT 26 OFFSET " +
      (pagina - 1) * 25,
    args,
  );
  return {
    mais: rows.length > 25,
    registros: rows
      .slice(0, 25)
      .map((r) => compacto({ id: r.id, ...ler(JSON.parse(r.dados), pos) })),
  };
}
async function registro(db, id, pos, bloquear = false) {
  const [r] = await db(
    "SELECT id,dados,versao FROM rp_erp_registro WHERE modulo='contatos' AND id=?" +
      (bloquear ? " FOR UPDATE" : ""),
    [natural(id)],
  );
  if (!r) falhar(404, "Cliente não encontrado.");
  const cells = JSON.parse(r.dados),
    c = ler(cells, pos);
  if (!ativo(c) || (c.papel && !cliente(c.papel))) falhar(404, "Cliente indisponível.");
  return { id: r.id, versao: r.versao, cells, c };
}
export async function obterCliente(db, id, paraOs = false) {
  const { pos } = await esquema(),
    { c, versao } = await registro(db, id, pos);
  if (paraOs && !cliente(c.papel))
    falhar(422, "Classifique este contato como cliente no cadastro.");
  return paraOs ? compacto({ id: natural(id), ...c }) : { id: natural(id), versao, ...c };
}
export async function gravarCliente(db, id, b, usuario, ip, excluir = false) {
  const { pos, tamanho } = await esquema();
  await db("SELECT id FROM rp_erp_base WHERE id=1 FOR UPDATE");
  const antigo = id ? await registro(db, id, pos, true) : null;
  if (antigo && antigo.versao !== b.versao)
    falhar(409, "Este cadastro mudou. Reabra antes de salvar.");
  const cells = antigo ? antigo.cells : Array(tamanho).fill("");
  if (excluir) {
    const outros = papeis(antigo.c.papel).filter((p) => p.toLowerCase() !== "cliente");
    if (outros.length) cells[pos.papel] = outros.join(", ");
    else cells[pos.situacao] = "Excluído";
  } else {
    for (const k of editaveis)
      if (pos[k] >= 0 && Object.hasOwn(b, k))
        cells[pos[k]] = texto(b[k], k === "nome" || k === "endereco" ? 350 : 220);
    const c = ler(cells, pos);
    if (!c.nome || !["Pessoa Física", "Pessoa Jurídica"].includes(c.pessoa))
      falhar(422, "Informe o nome e o tipo de pessoa.");
    if (
      c.documento &&
      !(c.pessoa === "Pessoa Física" ? normalizeCpf(c.documento) : normalizeCnpj(c.documento)) &&
      !(antigo && c.documento === antigo.c.documento && c.pessoa === antigo.c.pessoa)
    )
      falhar(422, "Confira o CPF ou CNPJ e o tipo de pessoa.");
    if (!cliente(c.papel)) cells[pos.papel] = "Cliente";
    if (!antigo) cells[pos.situacao] = "Ativo";
    if (!id) {
      const op = chave(b.operacao);
      const [repetido] = await db("SELECT id,modulo,dados FROM rp_erp_registro WHERE operacao=?", [
        op,
      ]);
      if (repetido) {
        if (repetido.modulo !== "contatos" || repetido.dados !== JSON.stringify(cells))
          falhar(409, "Atualize o cadastro antes de tentar novamente.");
        return { id: repetido.id };
      }
    }
    if (
      c.documento &&
      (!antigo || codigoDocumento(c.documento) !== codigoDocumento(antigo.c.documento))
    ) {
      const [outro] = await db(
        "SELECT id FROM rp_erp_registro WHERE modulo='contatos' AND id<>? AND " +
          valorSql(pos.situacao) +
          " COLLATE utf8mb4_unicode_ci NOT IN ('Excluído') AND " +
          docSql(pos) +
          "=? LIMIT 1",
        [id || 0, codigoDocumento(c.documento)],
      );
      if (outro) falhar(409, "Já existe um contato com esse documento na base local.");
    }
  }
  if (antigo)
    await db("UPDATE rp_erp_registro SET dados=?,versao=versao+1 WHERE id=?", [
      JSON.stringify(cells),
      antigo.id,
    ]);
  else
    id = (
      await db("INSERT INTO rp_erp_registro(modulo,dados,operacao) VALUES('contatos',?,?)", [
        JSON.stringify(cells),
        b.operacao,
      ])
    ).insertId;
  await auditar(
    usuario.id,
    "cadastro_cliente_" + (excluir ? "excluir" : antigo ? "editar" : "criar"),
    String(id),
    ip,
    db,
  );
  return { id };
}

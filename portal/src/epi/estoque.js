import { createHash } from "node:crypto";
import { q, transaction } from "../db.js";
import { baseLocal } from "../erp-local.js";
import { decimal, falhar } from "../oficina/base.js";
import { saldoMaterial, reservaMaterial, gravarSaldoMaterial } from "../oficina/materiais.js";

export const catalogoSQL = `SELECT c.id,c.nome,c.ca,COALESCE(p.fabricante,'') fabricante,COALESCE(p.modelo,'') modelo,
  COALESCE(p.categoria,'') categoria,COALESCE(p.unidade,'un.') unidade,COALESCE(p.ativo,1) ativo
  FROM sst_epi_catalogo c LEFT JOIN sst_epi_produto p ON p.produto_id=c.id`;

export async function transacaoEstoque(fn) {
  for (let tentativa = 1; ; tentativa++) {
    try {
      return await transaction(fn);
    } catch (e) {
      if (!["ER_LOCK_DEADLOCK", "ER_CHECKREAD"].includes(e.code)) throw e;
      if (tentativa >= 3) falhar(409, "O estoque está sendo atualizado. Tente novamente.");
    }
  }
}
export async function operacaoEstoque(run, autor, chave, conteudo, executar) {
  if (typeof chave !== "string" || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(chave))
    falhar(400, "Identificador da operação inválido. Atualize a tela.");
  const hash = createHash("sha256").update(JSON.stringify(conteudo)).digest("hex");
  await run(
    "INSERT INTO sst_epi_estoque_operacoes(autor,chave,pedido) VALUES(?,?,?) ON DUPLICATE KEY UPDATE autor=VALUES(autor)",
    [autor, chave, hash],
  );
  const [r] = await run(
    "SELECT pedido,resultado FROM sst_epi_estoque_operacoes WHERE autor=? AND chave=? FOR UPDATE",
    [autor, chave],
  );
  if (r.pedido !== hash) falhar(409, "Esta operação já foi registrada com outros dados.");
  if (r.resultado) return JSON.parse(r.resultado);
  const resultado = await executar();
  await run("UPDATE sst_epi_estoque_operacoes SET resultado=? WHERE autor=? AND chave=?", [
    JSON.stringify(resultado),
    autor,
    chave,
  ]);
  return resultado;
}
export async function catalogoComSaldo() {
  const catalogo = await q(catalogoSQL + " ORDER BY c.nome,c.ca");
  if (!(await q("SELECT 1 FROM sst_epi_estoque_vinculos LIMIT 1")).length)
    return catalogo.map((p) => ({ ...p, saldo: null }));
  const base = await baseLocal();
  if (!base) falhar(409, "A base operacional de estoque está indisponível.");
  const cols = base.resumo.saldos_estoque.colunas;
  const saldos = await q(
    "SELECT v.produto,v.estoque,r.dados FROM sst_epi_estoque_vinculos v JOIN rp_erp_registro r ON r.id=v.estoque AND r.modulo='saldos_estoque'",
  );
  const indice = new Map(
    saldos.map((r) => {
      const linha = JSON.parse(r.dados);
      return [
        String(r.produto),
        {
          estoque: r.estoque,
          saldo: linha[cols.indexOf("Movimentação de Estoque*")],
          deposito: linha[cols.indexOf("Depósito*")],
          codigo: linha[cols.indexOf("Código SKU*")],
        },
      ];
    }),
  );
  return catalogo.map((p) => ({ ...p, saldo: null, ...indice.get(String(p.id)) }));
}
const unidadeCanonica = (v) =>
  String(v || "")
    .trim()
    .toLocaleLowerCase("pt-BR")
    .replace(/\.$/, "")
    .replace(/^(und|unid|unidade|unidades)$/, "un");
async function criarSaldo(run, produto) {
  const base = await baseLocal();
  if (!base) falhar(409, "A base operacional do Estoque ainda está indisponível.");
  const pc = base.resumo.produtos.colunas,
    sc = base.resumo.saldos_estoque.colunas;
  if (
    !["Código", "ID", "Unidade", "Descrição"].every((k) => pc.includes(k)) ||
    ![
      "ID Produto",
      "Depósito*",
      "Código SKU*",
      "Nome do Produto",
      "Movimentação de Estoque*",
    ].every((k) => sc.includes(k))
  )
    falhar(409, "Confira as colunas do cadastro de produtos e saldos.");
  const codigo = "SST-EPI-" + produto.id,
    descricao = produto.nome + (produto.ca ? " · CA " + produto.ca : "");
  const existe = await run(
    "SELECT id FROM rp_erp_registro WHERE modulo='produtos' AND (JSON_UNQUOTE(JSON_EXTRACT(dados,?))=? OR JSON_UNQUOTE(JSON_EXTRACT(dados,?))=?) LIMIT 1",
    ["$[" + pc.indexOf("ID") + "]", codigo, "$[" + pc.indexOf("Código") + "]", codigo],
  );
  if (existe.length)
    falhar(409, "O código deste EPI já está no Estoque. Selecione o saldo existente.");
  const dados = {
    ID: codigo,
    Código: codigo,
    Descrição: descricao,
    Unidade: produto.unidade,
    Situação: "Ativo",
  };
  const saldo = {
    "ID Produto": codigo,
    "Código SKU*": codigo,
    "Nome do Produto": descricao,
    "Depósito*": "EPIs",
    "Movimentação de Estoque*": "0,0000",
  };
  const [p, s] = [pc.map((k) => dados[k] ?? ""), sc.map((k) => saldo[k] ?? "")];
  const pr = await run("INSERT INTO rp_erp_registro(modulo,dados) VALUES('produtos',?)", [
    JSON.stringify(p),
  ]);
  const sr = await run("INSERT INTO rp_erp_registro(modulo,dados) VALUES('saldos_estoque',?)", [
    JSON.stringify(s),
  ]);
  return { estoque: sr.insertId, cadastro: pr.insertId };
}
export async function atualizarVinculo(run, produto) {
  const [v] = await run(
    "SELECT estoque,cadastro FROM sst_epi_estoque_vinculos WHERE produto=? FOR UPDATE",
    [produto.id],
  );
  if (!v) return;
  const s = await saldoMaterial(run, v.estoque, true);
  if (unidadeCanonica(s.unidade) !== unidadeCanonica(produto.unidade))
    falhar(409, "A unidade do EPI deve corresponder à unidade do produto em estoque.");
  if (!v.cadastro) return;
  const base = await baseLocal(),
    pc = base.resumo.produtos.colunas,
    sc = base.resumo.saldos_estoque.colunas;
  const nome = produto.nome + (produto.ca ? " · CA " + produto.ca : "");
  const [r] = await run("SELECT dados FROM rp_erp_registro WHERE id=? FOR UPDATE", [v.cadastro]);
  const linha = JSON.parse(r.dados);
  linha[pc.indexOf("Descrição")] = nome;
  s.linha[sc.indexOf("Nome do Produto")] = nome;
  await run("UPDATE rp_erp_registro SET dados=?,versao=versao+1 WHERE id=?", [
    JSON.stringify(linha),
    v.cadastro,
  ]);
  await run("UPDATE rp_erp_registro SET dados=?,versao=versao+1 WHERE id=?", [
    JSON.stringify(s.linha),
    s.id,
  ]);
}
async function movimento(run, p, s, delta, tipo, registro, autor, observacao) {
  if (s.saldo === null) falhar(409, "Confira o saldo do produto no Estoque.");
  if (delta < 0 && s.saldo - (await reservaMaterial(run, s.id)) < -delta * 10000)
    falhar(
      409,
      "Saldo disponível insuficiente para " + p.nome + " no depósito " + s.deposito + ".",
    );
  const novo = s.saldo + delta * 10000;
  if (novo > 9999999999999) falhar(422, "Quantidade acima do limite do estoque.");
  if (delta) await gravarSaldoMaterial(run, s, novo);
  await run(
    "INSERT INTO sst_epi_estoque_movimentos(produto,estoque,registro,tipo,quantidade,saldo_apos,autor,autor_nome,observacao) VALUES(?,?,?,?,?,?,?,?,?)",
    [p.id, s.id, registro, tipo, delta, novo / 10000, autor.id, autor.nome, observacao],
  );
  return { id: p.id, estoque: s.id, saldo: decimal(novo, 4) };
}
export async function entradaEstoque(run, produtoId, entrada, autor) {
  const qtd = entrada?.quantidade,
    escolha = entrada?.estoque;
  if (
    !Number.isSafeInteger(qtd) ||
    qtd < 0 ||
    qtd > 999999999 ||
    (escolha != null && (!Number.isSafeInteger(escolha) || escolha <= 0))
  )
    falhar(422, "Informe uma quantidade inteira e um saldo válido.");
  const obs = entrada.observacao ?? "";
  if (typeof obs !== "string" || obs.length > 300)
    falhar(422, "A observação pode ter até 300 caracteres.");
  const [p] = await run(catalogoSQL + " WHERE c.id=? FOR UPDATE", [produtoId]);
  if (!p || !Number(p.ativo)) falhar(409, "Selecione um EPI ativo.");
  const [v] = await run("SELECT estoque FROM sst_epi_estoque_vinculos WHERE produto=? FOR UPDATE", [
    p.id,
  ]);
  if (v && escolha != null && String(v.estoque) !== String(escolha))
    falhar(409, "Este EPI já está vinculado a outro saldo.");
  if (entrada.modo != null && !["inicializar", "receber"].includes(entrada.modo))
    falhar(422, "Modo de entrada inválido.");
  if (entrada.modo === "inicializar" && (qtd !== 0 || escolha != null))
    falhar(422, "Inicialize apenas o cadastro sem movimentar quantidade.");
  if (entrada.modo === "inicializar" && v) {
    const s = await saldoMaterial(run, v.estoque, true);
    return { id:p.id, estoque:s.id, saldo:s.saldo===null?null:decimal(s.saldo,4), existente:true };
  }
  if (entrada.modo === "receber" && (!v || !qtd))
    falhar(409, "Inicialize ou vincule o estoque antes de registrar uma entrada positiva.");
  if (entrada.modo === "inicializar") {
    const base = await baseLocal();
    if (!base) falhar(409, "Base operacional do estoque indisponível.");
    const pc = base.resumo.produtos.colunas;
    if (!pc.includes("Descrição")) falhar(409, "Confira as colunas de identificação do cadastro.");
    const nomes = [p.nome, p.nome + (p.ca ? " · CA " + p.ca : ""), p.nome + (p.ca ? " - CA " + p.ca : "")];
    const candidatos = await run(
      "SELECT id FROM rp_erp_registro WHERE modulo='produtos' AND LOWER(TRIM(JSON_UNQUOTE(JSON_EXTRACT(dados,?)))) IN (?,?,?) LIMIT 1",
      ["$[" + pc.indexOf("Descrição") + "]", ...nomes.map(n=>n.trim().toLowerCase())]
    );
    if(candidatos.length) falhar(409,"Já existe um cadastro com esta descrição no estoque. Confira e utilize Vincular saldo para evitar duplicidade.");
  }
  if (v && !qtd) falhar(422, "Informe a quantidade recebida.");
  const vinculo = v || (escolha ? { estoque: escolha, cadastro: null } : await criarSaldo(run, p));
  const s = await saldoMaterial(run, vinculo.estoque, true);
  if (!s.unidade || unidadeCanonica(s.unidade) !== unidadeCanonica(p.unidade))
    falhar(409, "A unidade do estoque deve corresponder à unidade do EPI (" + p.unidade + ").");
  if (!v) {
    try {
      await run("INSERT INTO sst_epi_estoque_vinculos(produto,estoque,cadastro) VALUES(?,?,?)", [
        p.id,
        s.id,
        vinculo.cadastro,
      ]);
    } catch (e) {
      if (e.code === "ER_DUP_ENTRY") falhar(409, "O saldo selecionado já está vinculado a um EPI.");
      throw e;
    }
  }
  if (entrada.modo === "receber") {
    // O mesmo saldo pode ser usado por outros módulos, mas não deve receber
    // uma entrada que deixe rastreabilidade industrial de lotes inconsistente.
    let configuracao;
    try {
      [configuracao] = await run("SELECT dados FROM ind_registro WHERE grupo='itens' AND id=?",[s.id]);
    } catch(e) { if(e.code!=="ER_NO_SUCH_TABLE") throw e; }
    if(configuracao){
      const m=JSON.parse(configuracao.dados);
      if(m.barra||m.fabricar||m.fontes)
        falhar(409,"Este saldo tem controle industrial de fabricação ou rastreabilidade de origem. Confira a configuração antes da entrada de EPI.");
    }
  }
  return movimento(run, p, s, qtd, qtd ? "Entrada" : "Vínculo", null, autor, obs.trim());
}
export async function baixarEntrega(run, registro, item, autor) {
  if (item.motivo === "Correção de registro") {
    const [anterior] = await run(
      "SELECT produto,estoque,quantidade FROM sst_epi_estoque_movimentos WHERE registro=? AND tipo='Entrega' FOR UPDATE",
      [registro.anterior],
    );
    // Uma correção documental de entrega anterior à implantação não representa uma retirada física.
    if (!anterior) return;
    const s = await saldoMaterial(run, anterior.estoque, true);
    await movimento(
      run,
      { id: anterior.produto },
      s,
      -Number(anterior.quantidade),
      "Estorno de correção",
      registro.id,
      autor,
      "Correção do registro #" + registro.anterior,
    );
  }
  const [v] = await run("SELECT estoque FROM sst_epi_estoque_vinculos WHERE produto=? FOR UPDATE", [
    item.id,
  ]);
  if (!v)
    falhar(
      409,
      "Registre o saldo de " + item.nome + " em Estoque → Catálogo de EPIs antes da entrega.",
    );
  const s = await saldoMaterial(run, v.estoque, true);
  if (unidadeCanonica(s.unidade) !== unidadeCanonica(item.unidade))
    falhar(409, "Confira a unidade do EPI e do estoque antes da entrega.");
  await movimento(run, item, s, -item.quantidade, "Entrega", registro.id, autor, "");
}

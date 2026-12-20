import { falhar, natural, numero, decimal, texto } from "./base.js";
import { atualizarPrazo } from "./prazo.js";
import { baseLocal } from "../erp-local.js";
const campos = (cols, linha) => Object.fromEntries(cols.map((c, i) => [c, linha[i]]));
const localNum = (v, casas) =>
  v == null || v === "" ? null : numero(String(v).replace(/\.(?=\d{3}(?:\.|,|$))/g, ""), casas);
export async function saldoMaterial(db, id, bloquear = false) {
  const base = await baseLocal();
  if (!base) falhar(409, "Base de estoque ainda indisponível.");
  const [row] = await db(
    "SELECT id,dados FROM rp_erp_registro WHERE id=? AND modulo='saldos_estoque'" +
      (bloquear ? " FOR UPDATE" : ""),
    [natural(id)],
  );
  if (!row) falhar(404, "Selecione um saldo de estoque por produto e depósito.");
  const sc = base.resumo.saldos_estoque.colunas,
    pc = base.resumo.produtos.colunas,
    linha = JSON.parse(row.dados),
    s = campos(sc, linha);
  const ix = pc.indexOf("ID"),
    sku = pc.indexOf("Código");
  const ps = await db(
    "SELECT dados FROM rp_erp_registro WHERE modulo='produtos' AND JSON_UNQUOTE(JSON_EXTRACT(dados,?))=? LIMIT 2",
    ["$[" + ix + "]", s["ID Produto"]],
  );
  const p = ps.length === 1 ? campos(pc, JSON.parse(ps[0].dados)) : {};
  if (p.ID && s["Código SKU*"] && p[pc[sku]] !== s["Código SKU*"])
    falhar(409, "Confira a identificação do produto no estoque.");
  return {
    id: row.id,
    codigo: s["Código SKU*"],
    nome: s["Nome do Produto"],
    deposito: s["Depósito*"],
    unidade: p.Unidade || "",
    saldo: localNum(s["Movimentação de Estoque*"], 4),
    custo: localNum(s["Preço de Custo"] || p["Preço de custo"], 2),
    linha,
    indice: sc.indexOf("Movimentação de Estoque*"),
  };
}
export async function reservaMaterial(db, id) {
  const legado = await reservaOficina(db, id);
  try {
    const [op] = await db("SELECT quantidade FROM ind_reserva WHERE estoque=? FOR UPDATE", [id]);
    return legado + Number(op?.quantidade || 0);
  } catch (e) {
    if (e.code === "ER_NO_SUCH_TABLE") return legado;
    throw e;
  }
}
export async function reservaOficina(db, id, lock=true) {
  try {
    const [reserva] = await db(
      "SELECT COALESCE(SUM(IF(m.tipo='Reserva',m.qtd,IF(p.tipo='Reserva',-m.qtd,0))),0) n FROM of_movimento m LEFT JOIN of_movimento p ON p.id=m.origem WHERE m.estoque=?" + (lock ? " FOR UPDATE" : ""),
      [id],
    );
    try {
      const [v]=await db("SELECT COALESCE(SUM(quantidade),0) n FROM rp_venda_reserva WHERE estoque=?"+(lock?" FOR UPDATE":""),[id]);
      return Number(reserva.n)+Number(v?.n||0);
    }catch(e){if(e.code!=="ER_NO_SUCH_TABLE")throw e;return Number(reserva.n)}
  } catch (e) {
    if (e.code === "ER_NO_SUCH_TABLE") return 0;
    throw e;
  }
}
export async function gravarSaldoMaterial(db, s, novo) {
  s.linha[s.indice] = decimal(novo, 4);
  await db("UPDATE rp_erp_registro SET dados=?,versao=versao+1 WHERE id=?", [
    JSON.stringify(s.linha),
    s.id,
  ]);
}
export async function buscarMaterial(db, termo, pagina = null) {
  const paginado = pagina !== null;
  const cursor = paginado ? Number(pagina) : 0;
  if (!Number.isSafeInteger(cursor) || cursor < 0) falhar(422, "Cursor de estoque inválido.");
  const rows = await db(
    "SELECT id,dados FROM rp_erp_registro WHERE modulo='saldos_estoque' AND (?='' OR INSTR(LOWER(dados),LOWER(?))>0)" +
    (paginado ? " AND id>? ORDER BY id LIMIT 400" : " ORDER BY id LIMIT 60"),
    paginado ? [texto(termo, 100),texto(termo, 100),cursor] : [texto(termo, 100),texto(termo, 100)],
  );
  const base = await baseLocal();
  const reservas=new Map();
  if(rows.length){
    const ids=rows.map(r=>r.id), marks=ids.map(()=>"?").join(",");
    for(const sql of [
      "SELECT estoque,SUM(quantidade) n FROM rp_venda_reserva WHERE estoque IN ("+marks+") GROUP BY estoque",
      "SELECT estoque,quantidade n FROM ind_reserva WHERE estoque IN ("+marks+")",
      "SELECT m.estoque,SUM(IF(m.tipo='Reserva',m.qtd,IF(p.tipo='Reserva',-m.qtd,0))) n FROM of_movimento m LEFT JOIN of_movimento p ON p.id=m.origem WHERE m.estoque IN ("+marks+") GROUP BY m.estoque"
    ]){
      try{ for(const r of await db(sql,ids))reservas.set(r.estoque,(reservas.get(r.estoque)||0)+Number(r.n)); }
      catch(e){if(e.code!=="ER_NO_SUCH_TABLE")throw e;}
    }
  }
  return rows.map((r) => {
    const d = campos(base.resumo.saldos_estoque.colunas, JSON.parse(r.dados));
    return {
      id: r.id,
      codigo: d["Código SKU*"],
      nome: d["Nome do Produto"],
      deposito: d["Depósito*"],
      saldo: d["Movimentação de Estoque*"],
      livre: (()=>{try {const v=localNum(d["Movimentação de Estoque*"],4);return v===null?null:(v-(reservas.get(r.id)||0))/10000;}catch{return null;}})(),
    };
  });
}
export async function composicao(db, lista) {
  if (!Array.isArray(lista) || lista.length > 100) falhar(422, "Confira os itens do orçamento.");
  const materiais = [];
  let previsto = 0;
  for (const l of lista) {
    const s = await saldoMaterial(db, l.estoque),
      qtd = numero(l.quantidade, 4);
    if (!qtd) falhar(422, "A quantidade deve ser positiva.");
    const custo = l.custo == null || l.custo === "" ? s.custo : numero(l.custo);
    const subtotal = custo === null ? null : Math.round((qtd * custo) / 10000);
    if (subtotal !== null && !Number.isSafeInteger(subtotal))
      falhar(422, "Valor do item muito alto.");
    materiais.push({
      estoque: s.id,
      codigo: s.codigo,
      nome: s.nome,
      unidade: s.unidade,
      deposito: s.deposito,
      quantidade: decimal(qtd, 4),
      custo: custo == null ? null : decimal(custo),
      subtotal,
    });
    if (previsto !== null) previsto = subtotal === null ? null : previsto + subtotal;
  }
  return { materiais, previsto };
}
export async function orcar(db, os, b) {
  const nome = texto(b.nome, 180);
  if (!nome) falhar(422, "Identifique o serviço.");
  const { materiais, previsto } = await composicao(db, b.materiais);
  const preco = numero(b.preco),
    situacao = texto(b.situacao || "Em orçamento", 50);
  if (!["Em orçamento", "Em análise", "Aprovado", "Recusado"].includes(situacao))
    falhar(422, "Situação inválida.");
  const r = await db(
    "INSERT INTO of_orcamento(os,modelo,nome,materiais,previsto,preco,situacao) VALUES(?,?,?,?,?,?,?)",
    [os.id, b.modelo || null, nome, JSON.stringify(materiais), previsto, preco, situacao],
  );
  if (situacao === "Aprovado" && (b.prazo || b.prazoDias != null)) {
    const dados = { ...os.dados };
    atualizarPrazo(dados, b, os.entrada?.horario);
    await db("UPDATE of_os SET dados=? WHERE id=?", [JSON.stringify(dados), os.id]);
  }
  return { id: r.insertId, previsto, preco, situacao };
}
export async function movimentar(db, os, b, u) {
  const tipo = b.tipo,
    origem = b.origem ? natural(b.origem) : null;
  if (
    !["Reserva", "Entrega", "Consumo", "Devolução", "Instalação", "Liberar reserva"].includes(tipo)
  )
    falhar(422, "Tipo de movimentação inválido.");
  const [pai] = origem
    ? await db("SELECT * FROM of_movimento WHERE id=? AND os=? FOR UPDATE", [origem, os.id])
    : [];
  if (origem && !pai) falhar(422, "Movimentação de origem inválida.");
  if (["Devolução", "Instalação", "Liberar reserva"].includes(tipo) && !pai)
    falhar(422, "Indique o movimento original.");
  if (
    pai &&
    !(
      (pai.tipo === "Reserva" && ["Entrega", "Liberar reserva"].includes(tipo)) ||
      (["Entrega", "Consumo"].includes(pai.tipo) && ["Devolução", "Instalação"].includes(tipo))
    )
  )
    falhar(409, "Origem incompatível.");
  const s = await saldoMaterial(db, pai?.estoque || b.estoque, true),
    qtd = numero(b.quantidade, 4);
  if (!qtd || !s.unidade || s.saldo === null)
    falhar(422, "Confira saldo, unidade e quantidade do item.");
  const custo = pai ? Number(pai.custo) : s.custo;
  if (custo === null) falhar(409, "Cadastre o custo antes de movimentar.");
  const retirada = texto(b.retirada || pai?.retirada, 180),
    executor = texto(b.executor, 180),
    finalidade = texto(b.finalidade || pai?.finalidade, 160);
  if (!retirada || !finalidade || (tipo === "Instalação" && !executor))
    falhar(422, "Confira retirada, finalidade e executor da instalação.");
  if (b.item) {
    const [i] = await db("SELECT id FROM of_item WHERE os=? AND id=?", [os.id, natural(b.item)]);
    if (!i) falhar(422, "Item de outra OS.");
  }
  if (pai) {
    const [usos] = await db("SELECT COALESCE(SUM(qtd),0) n FROM of_movimento WHERE origem=?", [
      pai.id,
    ]);
    if (qtd > Number(pai.qtd) - Number(usos.n))
      falhar(409, "Quantidade acima da disponível no movimento original.");
  }
  const reservado = await reservaMaterial(db, s.id);
  if (
    ["Reserva", "Entrega", "Consumo"].includes(tipo) &&
    qtd > s.saldo - reservado + (pai?.tipo === "Reserva" ? qtd : 0)
  )
    falhar(409, "Saldo disponível insuficiente no depósito.");
  const delta = tipo === "Devolução" ? qtd : ["Entrega", "Consumo"].includes(tipo) ? -qtd : 0;
  if (delta) await gravarSaldoMaterial(db, s, s.saldo + delta);
  const r = await db(
    "INSERT INTO of_movimento(os,estoque,item,origem,tipo,qtd,custo,unidade,finalidade,entrega,retirada,executor,autor) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
    [
      os.id,
      s.id,
      b.item || null,
      origem,
      tipo,
      qtd,
      custo,
      s.unidade,
      finalidade,
      u.nome,
      retirada,
      executor,
      u.id,
    ],
  );
  return {
    id: r.insertId,
    tipo,
    estoque: s.id,
    codigo: s.codigo,
    quantidade: decimal(qtd, 4),
    saldo: decimal(s.saldo + delta, 4),
    executor,
  };
}
export async function ferramenta(db, os, b, u) {
  const codigo = texto(b.codigo, 70).toUpperCase();
  if (!codigo) falhar(422, "Indique a identificação individual.");
  const [f] = await db("SELECT * FROM of_ferramenta WHERE codigo=? FOR UPDATE", [codigo]);
  if (!f) falhar(404, "Cadastre a ferramenta individual no almoxarifado.");
  const pessoa = texto(b.pessoa, 180);
  if (!pessoa) falhar(422, "Informe o colaborador.");
  if (b.tipo === "Emprestar") {
    if (f.situacao !== "Disponível") falhar(409, "Ferramenta indisponível.");
    await db("INSERT INTO of_emprestimo(ferramenta,os,entrega,retirada) VALUES(?,?,?,?)", [
      f.id,
      os.id,
      u.nome,
      pessoa,
    ]);
    await db("UPDATE of_ferramenta SET situacao='Em uso' WHERE id=?", [f.id]);
  } else if (b.tipo === "Devolver") {
    const condicao = texto(b.condicao, 120);
    if (!["Disponível", "Em manutenção"].includes(condicao))
      falhar(422, "Confira a condição da ferramenta.");
    const r = await db(
      "UPDATE of_emprestimo SET devolveu=?,recebeu=?,condicao=?,fim=NOW() WHERE ferramenta=? AND os=? AND fim IS NULL",
      [pessoa, u.nome, condicao, f.id, os.id],
    );
    if (r.affectedRows !== 1) falhar(409, "Empréstimo em aberto não encontrado nesta OS.");
    await db("UPDATE of_ferramenta SET situacao=? WHERE id=?", [condicao, f.id]);
  } else falhar(422, "Operação inválida.");
  return { codigo, pessoa, tipo: b.tipo, condicao: b.condicao || "" };
}


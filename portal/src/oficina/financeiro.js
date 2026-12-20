import { falhar, natural, numero, texto, dia, decimal } from "./base.js";
import { baseLocal } from "../erp-local.js";
import { centavos, prepararBaixa } from "../erp-baixas.js";
import { parseXml } from "../nfe-homologacao.js";
import { emitenteProducao } from "../emitente-producao.js";


import { produtoEquipamento } from "./catalogo.js";
import { clienteDoFinanceiro, codigoDocumento } from "./clientes.js";

function destinoFiscalDaOs(os) {
  const fiscal = os.dados.destinatarioFiscal;
  const destino = os.dados.destino;
  const fiscalValido =
    fiscal &&
    String(fiscal.cliente || "").trim() &&
    codigoDocumento(fiscal.documento);
  return fiscalValido
    ? fiscal
    : destino || fiscal || {
        cliente: os.dados.cliente,
        documento: os.dados.cnpj,
        clienteId: os.dados.clienteId,
      };
}

export function parcelar(total, lista) {
  if (!Array.isArray(lista) || !lista.length || lista.length > 120)
    falhar(422, "Informe os vencimentos das parcelas.");
  const parte = Math.floor(total / lista.length);
  const valores = lista.map((p, i) => ({
    data: dia(p.data),
    valor:
      p.valor == null || p.valor === ""
        ? parte + (i === lista.length - 1 ? total % lista.length : 0)
        : numero(p.valor),
  }));
  if (valores.some((p) => p.valor <= 0) || valores.reduce((a, p) => a + p.valor, 0) !== total)
    falhar(422, "A soma das parcelas precisa fechar com o valor do documento.");
  return valores;
}
const brData = (s) => s.split("-").reverse().join("/");
async function criarTitulo(db, os, doc, tipo, parte, n, info) {
  const base = await baseLocal();
  if (!base) falhar(409, "Financeiro local indisponível.");
  const cols = base.resumo[tipo].colunas,
    pagar = tipo === "contas_pagar";
  const d = {
    [pagar ? "Fornecedor" : "Cliente"]: info.pessoa,
    "Data emissão": brData(info.data),
    "Data vencimento": brData(parte.data),
    "Valor documento": decimal(parte.valor),
    [pagar ? "Valor pago" : "Valor recebido"]: "0,00",
    Situação: "aberto",
    "Número documento": info.numero + "/" + n,
    Histórico: "OS RX-" + os.id + " · " + info.numero,
    "Forma pagamento": info.forma,
    ...(pagar?{}:{"CPF/CNPJ":info.contato?.documento||"", "CNPJ/CPF":info.contato?.documento||"", "Fantasia":info.contato?.fantasia||"", "Nome fantasia":info.contato?.fantasia||"", "E-mail":info.contato?.email||"", "Email":info.contato?.email||"", "Telefone":info.contato?.telefone||"", "Fone":info.contato?.telefone||""}),
  };
  const r = await db("INSERT INTO rp_erp_registro(modulo,dados) VALUES(?,?)", [
    tipo,
    JSON.stringify(cols.map((k) => d[k] || "")),
  ]);
  await db(
    "INSERT INTO of_titulo(os,doc,registro,parcela,tipo,compra,rateio) VALUES(?,?,?,?,?,?,?)",
    [os.id, doc, r.insertId, n, tipo, info.compra || null, parte.valor],
  );
  return r.insertId;
}
// The existing ERP title is the only financial source of truth.
async function agendaDaNota(db,os,info){
  const cols=(await baseLocal())?.resumo?.contas_receber?.colunas;
  if(!cols)return null;
  const ix=Object.fromEntries(["Data vencimento","Valor documento","Valor recebido","Situação"].map(k=>[k,cols.indexOf(k)]));
  if(Object.values(ix).some(i=>i<0))return null;
  const registros=await db("SELECT t.registro,t.doc,r.versao,r.dados,r.modulo,(SELECT COUNT(*) FROM of_titulo x WHERE x.registro=t.registro) AS vinculos FROM of_titulo t JOIN rp_erp_registro r ON r.id=t.registro WHERE t.os=? AND t.tipo='contas_receber' ORDER BY t.id FOR UPDATE",[os.id]);
  const ativos=registros.map(r=>{const d=JSON.parse(r.dados);return {...r,valor:centavos(d[ix["Valor documento"]]),recebido:centavos(d[ix["Valor recebido"]]||"0"),situacao:d[ix["Situação"]],vencimento:d[ix["Data vencimento"]]};}).filter(r=>!String(r.situacao).startsWith("cancelado"));
  if(!ativos.length)return null;
  if(ativos.some(r=>r.modulo!=="contas_receber"||Number(r.vinculos)!==1||r.doc||r.recebido!==0||r.situacao!=="aberto")||ativos.length!==info.parcelas.length||ativos.reduce((s,r)=>s+r.valor,0)!==info.total)return {estado:"Conferir no financeiro"};
  const ordenados=ativos.sort((a,b)=>String(a.vencimento).split("/").reverse().join("-").localeCompare(String(b.vencimento).split("/").reverse().join("-"))||Number(a.registro)-Number(b.registro));
  const parcelas=[...info.parcelas].sort((a,b)=>a.data.localeCompare(b.data));
  if(ordenados.some((t,i)=>t.valor!==parcelas[i].valor))return {estado:"Conferir no financeiro"};
  return {estado:"Aguardando autorização",titulos:ordenados.map((t,i)=>({id:t.registro,versao:t.versao,anterior:t.vencimento,novo:parcelas[i].data,valor:t.valor}))};
}
async function aplicarAgendaDaNota(db,os,r,dados){
  const agenda=dados.previsaoFinanceira;
  if(agenda?.estado!=="Aguardando autorização"||!agenda.titulos?.length)return;
  const atual=await agendaDaNota(db,os,dados);
  const [outra]=await db("SELECT id FROM of_documento WHERE os=? AND id<>? AND tipo IN ('NF-e','NFS-e') AND estado='Autorizado' LIMIT 1",[os.id,r.id]);
  if(outra||atual?.estado!=="Aguardando autorização"||JSON.stringify(atual.titulos)!==JSON.stringify(agenda.titulos)){agenda.estado="Conferir no financeiro";return;}
  const cols=(await baseLocal()).resumo.contas_receber.colunas,ix=cols.indexOf("Data vencimento");
  for(const t of agenda.titulos){
    if(t.anterior===brData(t.novo))continue;
    const [row]=await db("SELECT dados FROM rp_erp_registro WHERE id=? AND modulo='contas_receber' FOR UPDATE",[t.id]);
    const d=JSON.parse(row.dados);d[ix]=brData(t.novo);
    await db("UPDATE rp_erp_registro SET dados=?,versao=versao+1 WHERE id=? AND modulo='contas_receber'",[JSON.stringify(d),t.id]);
  }
  agenda.estado="Sincronizado";agenda.data=new Date().toISOString();
}
export async function documento(db, os, b, externa = false) {
  const tipo = b.tipo;
  if (!["Remessa", "Retorno", "NF-e", "NFS-e", "Compra"].includes(tipo))
    falhar(422, "Documento inválido.");
  const faturar = ["NF-e", "NFS-e"].includes(tipo);
  const destino = faturar ? destinoFiscalDaOs(os) : null;
  if (faturar && !["Concluída", "Entregue"].includes(os.fase))
    falhar(409, "Prepare o faturamento quando a OS estiver em Aguardando coleta.");
  const data = dia(b.data),
    numeroDoc = texto(b.numero, 100),
    forma = texto(b.forma, 100),
    pessoa = destino?.cliente || texto(b.pessoa || os.dados.cliente, 200);
  let total = 0,
    parcelas = [],
    itens = [],
    origem = null;
  if (["Remessa", "Retorno"].includes(tipo)) {
    if (tipo === "Retorno") {
      origem = natural(b.origem);
      const [rem] = await db(
        "SELECT dados FROM of_documento WHERE id=? AND os=? AND tipo='Remessa' AND estado='Registrado' FOR UPDATE",
        [origem, os.id],
      );
      if (!rem) falhar(409, "Remessa não localizada nesta OS.");
      const disponivel = new Map(JSON.parse(rem.dados).itens.map((i) => [i.codigo, i.qtd]));
      for (const r of await db(
        "SELECT dados FROM of_documento WHERE os=? AND tipo='Retorno' AND estado<>'Cancelado'",
        [os.id],
      )) {
        let d = JSON.parse(r.dados);
        if (d.origem === origem)
          for (const i of d.itens)
            disponivel.set(i.codigo, (disponivel.get(i.codigo) || 0) - i.qtd);
      }
      for (const i of b.itens || []) {
        const codigo = texto(i.codigo, 80),
          qtd = numero(i.quantidade, 4);
        if (!qtd || qtd > (disponivel.get(codigo) || 0))
          falhar(409, "Quantidade de retorno acima da remessa.");
        disponivel.set(codigo, disponivel.get(codigo) - qtd);
        itens.push({ codigo, qtd });
      }
    } else {
      itens = (b.itens || []).map((i) => ({
        codigo: texto(i.codigo, 80),
        qtd: numero(i.quantidade, 4),
      }));
      if (
        new Set(itens.map((i) => i.codigo)).size !== itens.length ||
        itens.some((i) => !i.codigo || !i.qtd) ||
        !numeroDoc
      )
        falhar(422, "Confira o número e os itens da remessa.");
    }
    if (!itens.length || itens.length > 200) falhar(422, "Informe os itens da movimentação.");
  } else {
    total = numero(b.valor);
    if (!total || !forma || !pessoa)
      falhar(422, "Informe o cliente ou fornecedor, o valor e a forma de pagamento.");
    parcelas = parcelar(total, b.parcelas);
  }
  const info = {
    numero: numeroDoc,
    forma,
    pessoa,
    data,
    total,
    parcelas,
    itens,
    origem,
    ...(destino
      ? { destinatario: destino.documento, pedidoDestino: os.dados.destino?.pedido?.numero || "" }
      : {}),
    chaveEntrada: texto(b.chaveEntrada, 50),
  };
  if (tipo === "Compra" && !numeroDoc) falhar(422, "Informe o número do documento de compra.");
  if (tipo === "NFS-e") {
    const alvo = b.documentoExterno == null ? null : natural(b.documentoExterno);
    const vinculado = b.documentoVinculado == null ? null : natural(b.documentoVinculado);
    const escolhido = alvo || vinculado;
    const pendentes = escolhido
      ? await db("SELECT id,estado,dados FROM of_documento WHERE os=? AND id=? AND tipo='NFS-e' AND chave_oficial IS NULL AND protocolo IS NULL FOR UPDATE",[os.id,escolhido])
      : await db("SELECT id,estado,dados FROM of_documento WHERE os=? AND tipo='NFS-e' AND estado<>'Cancelado' AND JSON_UNQUOTE(JSON_EXTRACT(dados,'$.solicitacao.origem'))='contas-receber' FOR UPDATE",[os.id]);
    if (alvo && (!externa || pendentes.length !== 1)) falhar(409,"O rascunho selecionado não está mais disponível para importação.");
    if (vinculado && (externa || pendentes.length !== 1)) falhar(409,"O rascunho NFS-e vinculado à OS não está mais disponível.");
    if (pendentes.length) {
      const p = pendentes[0], anterior = JSON.parse(p.dados);
      const reaproveitarInterno = !!vinculado && !externa;
      const reenvioRejeitado = reaproveitarInterno && p.estado === "Rejeitado" && !!anterior.giss;
      if (
        (!reaproveitarInterno && !externa) ||
        pendentes.length !== 1 ||
        !["Rascunho","Rejeitado"].includes(p.estado) ||
        (p.estado === "Rascunho" && anterior.giss) ||
        (p.estado === "Rejeitado" && !reenvioRejeitado)
      )
        falhar(409,"Já existe uma solicitação de NFS-e. Consulte o documento na central fiscal.");
      if (anterior.total !== total || codigoDocumento(anterior.destinatario) !== codigoDocumento(info.destinatario))
        falhar(409,"Valor ou destinatário diferente da solicitação fiscal vinculada. Confira antes de emitir.");
      if(anterior.parcelas.length!==info.parcelas.length)falhar(409,"A quantidade de parcelas deve coincidir com a solicitação. Ajuste o título no financeiro.");
      const atual={...anterior,numero:info.numero,data:info.data,forma:info.forma,parcelas:anterior.parcelas.map((p,i)=>({...p,data:info.parcelas[i].data}))};
      if(externa)atual.previsaoFinanceira=await agendaDaNota(db,os,atual);
      await db("UPDATE of_documento SET dados=? WHERE id=?",[JSON.stringify(atual),p.id]);
      return {id:p.id,tipo,total,parcelas:atual.parcelas.length};
    }
  }
  if(faturar&&externa)info.previsaoFinanceira=await agendaDaNota(db,os,info);
  const r = await db(
    "INSERT INTO of_documento(os,tipo,estado,dados,chave_oficial) VALUES(?,?,?,?,?)",
    [
      os.id,
      tipo,
      ["Remessa", "Compra"].includes(tipo) ? "Registrado" : "Rascunho",
      JSON.stringify(info),
      tipo === "Compra" ? "COMPRA:" + hashCompra(pessoa, numeroDoc) : null,
    ],
  );
  if (tipo === "Compra") {
    const rateio = b.rateio?.length
      ? b.rateio.map((l) => ({ os: natural(l.os), valor: numero(l.valor) }))
      : [{ os: os.id, valor: total }];
    if (
      rateio.length > 100 ||
      !rateio.some((l) => l.os === os.id) ||
      rateio.some((l) => !l.valor) ||
      new Set(rateio.map((l) => l.os)).size !== rateio.length ||
      rateio.reduce((a, l) => a + l.valor, 0) !== total
    )
      falhar(422, "Confira as ordens e distribua o valor total da compra, incluindo a OS atual.");
    for (const parte of rateio.sort((a, b) => a.os - b.os)) {
      const [dest] = await db(
        "SELECT id FROM of_os WHERE id=? AND excluida_em IS NULL FOR UPDATE",
        [parte.os],
      );
      if (!dest) falhar(404, "Uma das ordens do rateio não foi encontrada.");
      await db("INSERT INTO of_compra_os(doc,os,valor) VALUES(?,?,?)", [
        r.insertId,
        parte.os,
        parte.valor,
      ]);
    }
  }
  if (tipo === "Compra")
    for (const [j, p] of parcelas.entries())
      await criarTitulo(db, os, r.insertId, "contas_pagar", p, j + 1, {
        ...info,
        compra: numeroDoc,
      });
  return { id: r.insertId, tipo, total, parcelas: parcelas.length };
}
import { hash } from "./base.js";
const hashCompra = (s, n) => hash(s.trim().toUpperCase() + "|" + n);
async function conferirXml(db, os, r, dados, source, key, protocolado) {
  const xml = parseXml(source),
    ns = "http://www.portalfiscal.inf.br/nfe";
  const no = (el, k) => el?.getElementsByTagNameNS(ns, k)[0],
    val = (el, k) => no(el, k)?.textContent;
  const dest = no(xml, "dest"),
    ide = no(xml, "ide"),
    prot = no(xml, "infProt"),
    total = no(xml, "ICMSTot");
  const [remessa] =
    r.tipo === "Retorno"
      ? await db("SELECT dados FROM of_documento WHERE id=? AND os=? AND tipo='Remessa' AND estado<>'Cancelado'", [
          dados.origem,
          os.id,
        ])
      : [];
  const entrada = remessa ? JSON.parse(remessa.dados) : null;
  const destinatario = r.tipo === "Retorno" ? entrada?.remetente || (/^\d{44}$/.test(entrada?.chaveEntrada || "") ? entrada.chaveEntrada.slice(6,20) : "") : dados.destinatario;
  if (
    (!destinatario && !os.dados.conferido) ||
    !(val(dest, "CNPJ") || val(dest, "CPF")) ||
    codigoDocumento(val(dest, "CNPJ") || val(dest, "CPF")) !==
      codigoDocumento(destinatario || os.dados.cnpj) ||
    (protocolado
      ? val(prot, "chNFe") !== key
      : no(xml, "infNFe")?.getAttribute("Id") !== "NFe" + key) ||
    val(ide, "tpAmb") !== "1"
  )
    falhar(409, "Confira cliente, ambiente e chave da nota.");
  if (dados.produtos?.length) {
    const codigos = new Set(
      Array.from(xml.getElementsByTagNameNS(ns, "prod"), (el) => val(el, "cProd")),
    );
    if (dados.produtos.some((produto) => !produto.codigo || !codigos.has(produto.codigo)))
      falhar(409, "Confira os códigos dos produtos selecionados no XML da NF-e.");
  }
  if (r.tipo === "Retorno") {
    const ref = entrada?.chaveEntrada;
    const referencias = Array.from(xml.getElementsByTagNameNS(ns, "refNFe"));
    const emitente = await emitenteProducao();
    if (val(no(xml,"emit"),"CNPJ") !== emitente || key.slice(6,20) !== emitente || val(ide,"tpNF") !== "1")
      falhar(409, "A NF-e de retorno deve ser uma saída emitida pelo CNPJ da Rodrinoxpro.");
    if (!/^\d{44}$/.test(ref || "") || referencias.length !== 1 || referencias[0].textContent !== ref)
      falhar(409, "A NF-e deve referenciar exclusivamente a remessa original desta OS.");
    const qtds = new Map();
    for (const el of xml.getElementsByTagNameNS(ns, "prod")) {
      const cod = val(el, "cProd");
      qtds.set(cod, (qtds.get(cod) || 0) + numero(val(el, "qCom"), 4));
    }
    if (qtds.size !== dados.itens.length || dados.itens.some((i) => qtds.get(i.codigo) !== i.qtd))
      falhar(409, "Itens ou quantidades diferentes do retorno preparado.");
  } else {
    if (
      numero(val(no(xml, "total"), "vNFTot") || val(total, "vNF")) !== dados.total ||
      val(ide, "tpNF") !== "1"
    )
      falhar(409, "Valor ou direção incompatível com o faturamento.");
  }
}
export async function saldoRemessas(db, os) {
  const rows = await db(
    "SELECT id,tipo,dados FROM of_documento WHERE os=? AND (tipo='Remessa' AND estado<>'Cancelado' OR tipo='Retorno' AND estado='Autorizado')",
    [os],
  );
  if (rows.some(r=>r.tipo==="Remessa"&&JSON.parse(r.dados).remessaPendente))
    falhar(409,"Complete a leitura da remessa anexada antes de emitir a nota principal.");
  const remessas = new Map();
  for (const r of rows.filter((v) => v.tipo === "Remessa"))
    remessas.set(r.id, new Map(JSON.parse(r.dados).itens.map(({ codigo, qtd }) => [codigo, qtd])));
  for (const r of rows.filter((v) => v.tipo === "Retorno")) {
    const d = JSON.parse(r.dados);
    const remessa = remessas.get(d.origem);
    if (!remessa) continue;
    for (const i of d.itens) remessa.set(i.codigo, (remessa.get(i.codigo) || 0) - i.qtd);
  }
  if ([...remessas.values()].some((saldo) => [...saldo.values()].some((qtd) => qtd > 0)))
    falhar(409, "Autorize o retorno das remessas registradas antes de emitir a nota principal.");
}

export async function prepararNfeDaOficina(db, os, nota, pedido) {
  if (!["Concluída", "Entregue"].includes(os.fase)) falhar(409, "A OS precisa estar em Aguardando coleta.");
  const retorno = pedido.retorno == null ? null : natural(pedido.retorno);
  if (!retorno) await saldoRemessas(db, os.id);
  const [vinculo] = await db(
    "SELECT id,os,tipo,estado,dados FROM of_documento WHERE chave_oficial=? FOR UPDATE",
    [nota.chave],
  );
  if (vinculo) {
    if (
      vinculo.os !== os.id ||
      (retorno ? vinculo.tipo !== "Retorno" || vinculo.id !== retorno : vinculo.tipo !== "NF-e")
    )
      falhar(409, "A chave já está vinculada a outro documento.");
    await conferirXml(db, os, vinculo, JSON.parse(vinculo.dados), nota.xml, nota.chave, false);
    return vinculo.id;
  }
  if (retorno) {
    const [r] = await db(
      "SELECT id,tipo,estado,dados,chave_oficial FROM of_documento WHERE id=? AND os=? FOR UPDATE",
      [retorno, os.id],
    );
    if (!r || r.tipo !== "Retorno" || r.estado !== "Rascunho" || r.chave_oficial)
      falhar(409, "Selecione um rascunho de retorno da OS sem outra chave vinculada.");
    const dados = { ...JSON.parse(r.dados), numero: String(nota.numero), data: nota.data };
    await conferirXml(db, os, r, dados, nota.xml, nota.chave, false);
    await db("UPDATE of_documento SET chave_oficial=?,dados=? WHERE id=?", [
      nota.chave,
      JSON.stringify(dados),
      r.id,
    ]);
    return r.id;
  }
  const ids = pedido.produtos ?? [];
  if (!Array.isArray(ids) || ids.length > 60 || new Set(ids).size !== ids.length)
    falhar(422, "Confira os produtos selecionados para a NF-e.");
  const produtos = [];
  for (const id of ids) produtos.push(await produtoEquipamento(db, id));
  const doc = await documento(db, os, {
    tipo: "NF-e",
    numero: String(nota.numero),
    pessoa: nota.destinatario,
    data: nota.data,
    valor: nota.valor,
    forma: pedido.forma,
    parcelas: pedido.parcelas,
  }, true);
  const [registro] = await db("SELECT dados FROM of_documento WHERE id=?", [doc.id]);
  const dados = { ...JSON.parse(registro.dados), produtos };
  await conferirXml(db, os, { tipo: "NF-e" }, dados, nota.xml, nota.chave, false);
  await db("UPDATE of_documento SET chave_oficial=?,dados=? WHERE id=?", [
    nota.chave,
    JSON.stringify(dados),
    doc.id,
  ]);
  return doc.id;
}

export async function revisarDocumento(db, os, b) {
  const [r] = await db("SELECT id,tipo,dados,chave_oficial FROM of_documento WHERE id=? AND os=?", [
    natural(b.doc),
    os.id,
  ]);
  const key = texto(b.chaveFiscal, 44);
  if (
    !r ||
    !["NF-e", "Retorno"].includes(r.tipo) ||
    !/^\d{44}$/.test(key) ||
    (r.chave_oficial && r.chave_oficial !== key)
  )
    falhar(422, "Documento ou chave incompatível com a OS.");
  if (r.tipo === "NF-e" && !["Concluída", "Entregue"].includes(os.fase))
    falhar(409, "A OS precisa estar em Aguardando coleta para emitir a nota.");
  const [f] = await db("SELECT xml FROM rp_nfe_producao WHERE chave=?", [key]);
  if (!f) falhar(404, "Rascunho fiscal não localizado.");
  await conferirXml(db, os, r, JSON.parse(r.dados), f.xml, key, false);
  return { id: r.id, tipo: r.tipo };
}
export async function conciliar(db, os, b) {
  const id = natural(b.doc);
  const [r] = await db("SELECT * FROM of_documento WHERE os=? AND id=? FOR UPDATE", [os.id, id]);
  if (!r || !["NF-e", "Retorno", "NFS-e"].includes(r.tipo))
    falhar(422, "Documento não conciliável.");
  if (r.estado === "Cancelado") return { id, estado: r.estado };
  if (r.tipo === "NF-e" && !["Concluída", "Entregue"].includes(os.fase))
    falhar(409, "A OS precisa estar em Aguardando coleta para conciliar a nota.");
  if (r.tipo === "NFS-e")
    falhar(409, "Aguardando configuração e validação do emissor de serviços.");
  const key = texto(r.chave_oficial || b.chaveFiscal, 44);
  if (!/^\d{44}$/.test(key)) falhar(422, "Informe a chave da NF-e desta operação.");
  const [f] = await db(
    "SELECT chave,estado,valor,autorizada,protocolo,codigo FROM rp_nfe_producao WHERE chave=?",
    [key],
  );
  if (!f) falhar(409, "Documento ausente do emissor local.");
  if (f.estado === "cancelada") {
    if (r.chave_oficial !== key)
      falhar(409, "A nota cancelada não está vinculada a este documento.");
    const [ev] = await db("SELECT protocolo FROM rp_nfe_cancelamento WHERE chave=?", [key]);
    if (!ev) falhar(409, "Aguardando o evento oficial de cancelamento.");
    const cols = (await baseLocal()).resumo.contas_receber.colunas;
    for (const t of await db(
      "SELECT r.id,r.dados FROM of_titulo t JOIN rp_erp_registro r ON r.id=t.registro WHERE t.doc=? AND t.tipo='contas_receber' FOR UPDATE",
      [id],
    )) {
      const d = JSON.parse(t.dados);
      const pago = centavos(d[cols.indexOf("Valor recebido")] || "0") || 0;
      d[cols.indexOf("Situação")] = pago ? "cancelado com recebimento a tratar" : "cancelado";
      await db("UPDATE rp_erp_registro SET dados=?,versao=versao+1 WHERE id=?", [
        JSON.stringify(d),
        t.id,
      ]);
    }
    await db("UPDATE of_documento SET estado='Cancelado' WHERE id=?", [id]);
    return { id, estado: "Cancelado", protocolo: ev.protocolo };
  }
  if (r.estado === "Autorizado") return { id, estado: r.estado };
  const dados = JSON.parse(r.dados);
  if (!f.protocolo || !f.autorizada || !["100", "150"].includes(f.codigo)) {
    const estado =
      { rejeitada: "Rejeitado", rascunho: "Rascunho", em_consulta: "Em processamento" }[f.estado] ||
      "Aguardando autorização";
    await db("UPDATE of_documento SET estado=? WHERE id=?", [estado, id]);
    return { id, estado, codigo: f.codigo };
  }
  await conferirXml(db, os, r, dados, f.autorizada, key, true);
  await autorizarDocumento(db, os, r, dados, key, f.protocolo);
  return { id, estado: "Autorizado", protocolo: f.protocolo };
}

function destinoParaCobranca(os) {
  return destinoFiscalDaOs(os);
}

export async function enviarContasReceber(db, os, b) {
  if (!["Concluída", "Entregue"].includes(os.fase))
    falhar(409, "Conclua o serviço antes de enviar ao financeiro.");
  if (os.dados.destinoPreparado)
    falhar(409, "Confirme o destino preparado antes de enviar ao financeiro.");
  const [orc] = await db("SELECT o.preco,o.situacao,v.orcamento AS versionado FROM of_orcamento o LEFT JOIN of_orcamento_versao v ON v.orcamento=o.id WHERE o.os=? ORDER BY o.id DESC LIMIT 1", [os.id]);
  const total = orc?.versionado ? (orc.situacao==="Recusado" ? 0 : Number(orc.preco)) : Number(os.dados.precoFinal) > 0 ? Number(os.dados.precoFinal) : ["Recusado","Reprovado"].includes(orc?.situacao) ? 0 : Number(orc?.preco ?? 0);
  if (!Number.isSafeInteger(total) || total <= 0) falhar(422, "Informe um orçamento válido ou valor final positivo.");
  const existentes = await titulos(db, os.id, "contas_receber");
  const registrado = existentes.filter(t => !String(t.situacao).startsWith("cancelado")).reduce((s,t)=>s+t.total,0);
  if (registrado >= total) return { total, registrado, enviado: true };
  const destino = destinoParaCobranca(os);
  const pessoa = texto(destino.cliente || os.dados.cliente, 200);
  const forma = texto(b.forma, 100);
  if (!pessoa || !forma) falhar(422, "Informe cliente e forma de pagamento.");
  const data = new Intl.DateTimeFormat("sv-SE", {timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  const parcela = {data:dia(b.vencimento),valor:total-registrado};
  const base=await baseLocal();
  const doc=codigoDocumento(destino.documento);
  const contato=base?.resumo?.contatos?.colunas?await clienteDoFinanceiro(db,destino,destino.clienteId||(doc&&doc===codigoDocumento(os.dados.cnpj)?os.dados.clienteId:null)):null;
  const id = await criarTitulo(db, os, null, "contas_receber", parcela, 1, {pessoa, forma, data, numero:"OS RX-"+os.id,contato:contato||{documento:destino.documento}});
  return {id,total,registrado:total,enviado:true};
}
export async function autorizarDocumento(db, os, r, dados, chave, protocolo) {
  if (r.tipo !== "Retorno") {
    await aplicarAgendaDaNota(db,os,r,dados);
    // A autorização fiscal é independente do lançamento financeiro explícito da OS.
    const dadosOs = { ...os.dados, faturamento: "Autorizado" };
    if (os.fase === "Entregue") {
      dadosOs.finalizacao = "com-nota";
      delete dadosOs.motivoSemNota;
    }
    await db("UPDATE of_os SET dados=? WHERE id=?", [JSON.stringify(dadosOs), os.id]);
  }
  await db(
    "UPDATE of_documento SET estado='Autorizado',chave_oficial=?,protocolo=?,dados=? WHERE id=?",
    [chave, protocolo, JSON.stringify(dados), r.id],
  );
}
function dataFinanceiraISO(valor) {
  const v = String(valor || "").trim();
  let m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v);
  if (m) return m[3] + "-" + m[2] + "-" + m[1];
  m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
  return m ? m[1] + "-" + m[2] + "-" + m[3] : "";
}

export function statusRecebimento(titulos, hoje = new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date())) {
  if (!Array.isArray(titulos) || !titulos.length)
    return {status:"Sem lançamento no contas a receber",tom:"neutro"};
  const total = titulos.reduce((s,t)=>s+Number(t.total||0),0);
  const recebido = titulos.reduce((s,t)=>s+Number(t.recebido||0),0);
  const saldo = titulos.reduce((s,t)=>s+Number(t.saldo||0),0);
  const vencido = titulos.some(t=>Number(t.saldo||0)>0 && t.vencimento && t.vencimento<hoje);
  if (saldo<=0 && total>0 && recebido>0) return {status:"Recebido",tom:"ok"};
  if (recebido>0 && saldo>0)
    return {status:vencido?"Parcialmente recebido · vencido":"Parcialmente recebido",tom:vencido?"cancelada":"parcial"};
  if (saldo>0 && vencido) return {status:"Pagamento em aberto · vencido",tom:"cancelada"};
  return {status:"Pagamento em aberto",tom:"pendente"};
}

export async function situacoesRecebimento(db, osIds) {
  const ids = [...new Set((osIds || []).map(Number).filter(Number.isSafeInteger).filter(id => id > 0))];
  const resultado = new Map();
  if (!ids.length) return resultado;
  const base = await baseLocal();
  const colunas = base?.resumo?.contas_receber?.colunas;
  if (!Array.isArray(colunas)) return resultado;
  const indices = Object.fromEntries(["Valor documento","Valor recebido","Situação","Data vencimento"].map(k => [k,colunas.indexOf(k)]));
  if (Object.values(indices).some(i => i < 0)) return resultado;
  const rows = await db(
    "SELECT t.os,r.dados FROM of_titulo t JOIN rp_erp_registro r ON r.id=t.registro WHERE t.tipo='contas_receber' AND t.os IN (" +
      ids.map(() => "?").join(",") + ") ORDER BY t.os,t.id",
    ids,
  );
  const hoje = new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date());
  const grupos = new Map();
  for (const row of rows) {
    let d;
    try { d = JSON.parse(row.dados); } catch { continue; }
    const situacao = String(d[indices["Situação"]] || "").toLowerCase();
    if (situacao.startsWith("cancelado")) continue;
    const total = centavos(d[indices["Valor documento"]]) || 0;
    const recebido = centavos(d[indices["Valor recebido"]] || "0") || 0;
    const saldo = Math.max(0,total-recebido);
    const vencimento = dataFinanceiraISO(d[indices["Data vencimento"]]);
    const key = Number(row.os);
    if (!grupos.has(key)) grupos.set(key,[]);
    grupos.get(key).push({total,recebido,saldo,vencimento});
  }
  for (const id of ids) resultado.set(id,statusRecebimento(grupos.get(id) || [],hoje));
  return resultado;
}


export async function listarEnviosContasReceber(db) {
  const ordens = await db(
    "SELECT id,fase,versao,dados,criado_em,atualizado_em FROM of_os WHERE excluida_em IS NULL ORDER BY id DESC LIMIT 1000",
  );
  if (!ordens.length) return { ordens: [], limite: 1000 };

  const ids = ordens.map((o) => Number(o.id));
  const ph = ids.map(() => "?").join(",");
  const [orcamentos, documentos, titulosRows] = await Promise.all([
    db(
      "SELECT o.os,o.preco,o.situacao,EXISTS(SELECT 1 FROM of_orcamento_versao v WHERE v.orcamento=o.id) AS versionado " +
        "FROM of_orcamento o JOIN (SELECT os,MAX(id) id FROM of_orcamento WHERE os IN (" +
        ph +
        ") GROUP BY os) x ON x.id=o.id",
      ids,
    ),
    db(
      "SELECT os," +
        "SUM(CASE WHEN tipo IN ('NFS-e','NF-e') AND estado='Autorizado' AND protocolo IS NOT NULL THEN 1 ELSE 0 END) AS emitidas," +
        "SUM(CASE WHEN tipo IN ('NFS-e','NF-e') AND estado='Cancelado' THEN 1 ELSE 0 END) AS canceladas " +
        "FROM of_documento WHERE os IN (" +
        ph +
        ") GROUP BY os",
      ids,
    ),
    db(
      "SELECT t.os,t.id AS vinculo,t.registro,r.dados FROM of_titulo t JOIN rp_erp_registro r ON r.id=t.registro " +
        "WHERE t.tipo='contas_receber' AND t.os IN (" +
        ph +
        ") ORDER BY t.os,t.id",
      ids,
    ),
  ]);

  const orcamentoPorOs = new Map(orcamentos.map((o) => [Number(o.os), o]));
  const fiscalPorOs = new Map(documentos.map((d) => [Number(d.os), d]));
  const base = await baseLocal();
  const cols = base?.resumo?.contas_receber?.colunas || [];
  const ix = Object.fromEntries(
    ["Valor documento", "Valor recebido", "Situação", "Data vencimento", "Forma pagamento"].map((k) => [
      k,
      cols.indexOf(k),
    ]),
  );
  const titulosPorOs = new Map();
  if (Object.values(ix).every((i) => i >= 0)) {
    for (const row of titulosRows) {
      let d;
      try {
        d = JSON.parse(row.dados);
      } catch {
        continue;
      }
      const total = centavos(d[ix["Valor documento"]]) || 0;
      const recebido = centavos(d[ix["Valor recebido"]] || "0") || 0;
      const situacao = String(d[ix["Situação"]] || "");
      const item = {
        total,
        recebido,
        saldo: Math.max(0, total - recebido),
        situacao,
        vencimento: dataFinanceiraISO(d[ix["Data vencimento"]]) || "",
        forma: String(d[ix["Forma pagamento"]] || ""),
      };
      const id = Number(row.os);
      if (!titulosPorOs.has(id)) titulosPorOs.set(id, []);
      titulosPorOs.get(id).push(item);
    }
  }

  const resultado = ordens.map((row) => {
    let dados = {};
    try {
      dados = JSON.parse(row.dados || "{}");
    } catch {}
    const destinoVisual = dados.destinoPreparado || dados.destino || {};
    const fiscalDestino = dados.destinatarioFiscal || null;
    const fiscalValido =
      fiscalDestino &&
      String(fiscalDestino.cliente || "").trim() &&
      codigoDocumento(fiscalDestino.documento);
    const destinoFinanceiro = fiscalValido
      ? fiscalDestino
      : dados.destino || fiscalDestino || {};
    const destinoPendente = !!dados.destinoPreparado;
    const orc = orcamentoPorOs.get(Number(row.id));
    const total = orc?.versionado
      ? orc.situacao === "Recusado"
        ? 0
        : Number(orc.preco)
      : Number(dados.precoFinal) > 0
        ? Number(dados.precoFinal)
        : ["Recusado", "Reprovado"].includes(orc?.situacao)
          ? 0
          : Number(orc?.preco ?? 0);
    const contas = titulosPorOs.get(Number(row.id)) || [];
    const ativas = contas.filter((t) => !String(t.situacao).toLowerCase().startsWith("cancelad"));
    const canceladas = contas.filter((t) => String(t.situacao).toLowerCase().startsWith("cancelad"));
    const registrado = ativas.reduce((n, t) => n + t.total, 0);
    const estado =
      ativas.length > 0
        ? registrado >= total && total > 0
          ? "enviada"
          : "parcial"
        : canceladas.length
          ? "cancelada"
          : "nao_enviada";
    const clienteVisual = String(
      destinoVisual.cliente || destinoFinanceiro.cliente || dados.cliente || "",
    ).trim();
    const clienteFinanceiro = String(
      destinoFinanceiro.cliente || dados.cliente || "",
    ).trim();
    const aptaFase = ["Concluída", "Entregue"].includes(row.fase);
    const elegivel =
      aptaFase &&
      !destinoPendente &&
      Number.isSafeInteger(total) &&
      total > registrado &&
      total > 0 &&
      !!clienteFinanceiro;
    const motivo = elegivel
      ? ""
      : !aptaFase
        ? "Conclua o serviço antes do envio."
        : destinoPendente
          ? "Confirme o destino preparado antes de enviar ao financeiro."
          : !Number.isSafeInteger(total) || total <= 0
            ? "Informe um orçamento ou valor final positivo."
            : !clienteFinanceiro
              ? "Identifique o cliente/destinatário fiscal."
              : registrado >= total
                ? "Valor já enviado integralmente."
                : "Confira os dados financeiros.";
    const fiscal = fiscalPorOs.get(Number(row.id)) || {};
    const ultimo = ativas.at(-1) || canceladas.at(-1) || null;
    return {
      id: Number(row.id),
      versao: Number(row.versao),
      fase: row.fase,
      cliente: clienteVisual,
      clienteFinanceiro,
      destino: String(destinoVisual.sigla || destinoVisual.codigo || "").trim(),
      destinoNome: String(destinoVisual.unidade || destinoVisual.cliente || "").trim(),
      destinoPreparado: destinoPendente,
      pedido: String(
        destinoVisual.pedido?.numero || destinoVisual.numero || dados.pedidoNumero || "",
      ).trim(),
      equipamento: String(dados.tipo || dados.modelo || "").trim(),
      numeroSerie: String(dados.numeroSerie || dados.serie || "").trim(),
      total: Number.isSafeInteger(total) ? total : 0,
      registrado,
      saldoEnviar: Number.isSafeInteger(total) ? Math.max(0, total - registrado) : 0,
      estado,
      elegivel,
      motivo,
      notaFiscal: Number(fiscal.emitidas || 0) > 0 ? "emitida" : Number(fiscal.canceladas || 0) > 0 ? "cancelada" : "nao_emitida",
      titulos: contas.length,
      vencimento: ultimo?.vencimento || "",
      forma: ultimo?.forma || "",
      atualizadoEm: row.atualizado_em,
    };
  });

  return { ordens: resultado, limite: 1000 };
}

export async function titulos(db, os, tipo) {
  const base = await baseLocal();
  if (!base) return [];
  const rows = await db(
    "SELECT t.*,r.versao,r.dados FROM of_titulo t JOIN rp_erp_registro r ON r.id=t.registro WHERE t.tipo=? AND (? IS NULL OR t.os=?) ORDER BY t.id DESC LIMIT 300",
    [tipo, os, os],
  );
  return rows.map((r) => {
    const d = Object.fromEntries(
      base.resumo[tipo].colunas.map((k, i) => [k, JSON.parse(r.dados)[i]]),
    );
    const total = centavos(d["Valor documento"]) || 0,
      pago = centavos(d[tipo === "contas_pagar" ? "Valor pago" : "Valor recebido"] || "0") || 0;
    return {
      id: r.id,
      os: r.os,
      nota: r.doc,
      numero: d["Número documento"],
      pessoa: d.Fornecedor || d.Cliente,
      parcela: r.parcela,
      data: d["Data vencimento"],
      forma: d["Forma pagamento"],
      ...(tipo==="contas_receber"?{email:d["E-mail"]||d.Email||"",telefone:d.Telefone||d.Fone||"",categoria:d.Categoria||"",vendedor:d.Vendedor||"",historico:d.Histórico||"",observacoes:d.Observações||"",contaFinanceira:d["Conta financeira"]||""}:{}),
      total,
      pago,
      saldo: String(d["Situação"]).startsWith("cancelado") ? 0 : total - pago,
      situacao: d["Situação"],
      versao: r.versao,
      rateio: r.rateio,
    };
  });
}
export async function baixar(db, os, b, u, tipo) {
  const [r] = await db(
    "SELECT r.id,r.versao,r.dados FROM of_titulo t JOIN rp_erp_registro r ON t.registro=r.id WHERE t.id=? AND t.os=? AND t.tipo=? FOR UPDATE",
    [natural(b.id), os.id, tipo],
  );
  if (!r || r.versao !== b.versao) falhar(409, "Atualize o saldo antes de registrar a baixa.");
  const { resumo } = await baseLocal();
  const baixa = prepararBaixa(
    tipo,
    resumo[tipo].colunas,
    JSON.parse(r.dados),
    b.valor,
    b.data,
    b.conta,
    resumo.caixa_bancos.colunas,
  );
  if (!baixa) falhar(422, "Confira o saldo, a data e a conta financeira.");
  await db("INSERT INTO rp_erp_registro(modulo,dados,operacao) VALUES('caixa_bancos',?,?)", [
    JSON.stringify(baixa.caixa),
    b.chave,
  ]);
  await db("UPDATE rp_erp_registro SET dados=?,versao=versao+1 WHERE id=?", [
    JSON.stringify(baixa.dados),
    r.id,
  ]);
  return { titulo: b.id, valor: b.valor, autor: u.nome };
}



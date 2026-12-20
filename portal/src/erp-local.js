import { randomUUID } from "node:crypto";
import { q, transaction, auditar } from "./db.js";
import { ensureHistory } from "./erp-historico-db.js";
import { sections } from "./erp-backup.js";
import { prepararBaixa } from "./erp-baixas.js";
import { parseXml } from "./nfe-homologacao.js";

const modulos = Object.keys(sections).filter(m => !["nfe", "guiasPagamento"].includes(m));
const tabelaBase = `CREATE TABLE IF NOT EXISTS rp_erp_base (
  id TINYINT PRIMARY KEY, lote CHAR(64) CHARACTER SET ascii NOT NULL, criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB`;
const tabelaDados = `CREATE TABLE IF NOT EXISTS rp_erp_registro (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, modulo VARCHAR(32) NOT NULL, linha_origem INT UNSIGNED,
  dados LONGTEXT NOT NULL, versao INT UNSIGNED NOT NULL DEFAULT 1, operacao CHAR(36) CHARACTER SET ascii,
  UNIQUE KEY origem(modulo,linha_origem), UNIQUE KEY operacao(operacao), KEY busca(modulo,id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;

const AJUSTE_CR_ZERO = "20261220-contas-receber-zero";
const tabelaAjustes = `CREATE TABLE IF NOT EXISTS rp_ajuste_dados (
  id VARCHAR(80) PRIMARY KEY, detalhes LONGTEXT NOT NULL, aplicado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;

async function ajusteOpcional(run, sql, args = []) {
  try { return await run(sql, args); }
  catch (error) {
    if (error.code === "ER_NO_SUCH_TABLE") return { affectedRows: 0, ausente: true };
    throw error;
  }
}

async function zerarContasReceberUmaVez(run) {
  const [feito] = await run("SELECT id FROM rp_ajuste_dados WHERE id=? FOR UPDATE", [AJUSTE_CR_ZERO]);
  if (feito) return { ativo: true, executado: false };

  const [antes] = await run("SELECT COUNT(*) total FROM rp_erp_registro WHERE modulo='contas_receber'");
  const detalhes = { titulosAntes: Number(antes?.total || 0) };

  const os = await ajusteOpcional(run, "DELETE FROM of_titulo WHERE tipo='contas_receber'");
  detalhes.vinculosOs = Number(os.affectedRows || 0);

  const industrial = await ajusteOpcional(
    run,
    "DELETE FROM ind_registro WHERE grupo='titulos' AND JSON_UNQUOTE(JSON_EXTRACT(dados,'$.tipo'))='contas_receber'",
  );
  detalhes.vinculosIndustriais = Number(industrial.affectedRows || 0);

  const arquivos = await ajusteOpcional(
    run,
    "DELETE a FROM rp_proposta_pagamento_arquivo a JOIN rp_proposta_oficial o ON o.proposta_id=a.proposta_id WHERE o.titulo_id IS NOT NULL",
  );
  detalhes.arquivosProposta = Number(arquivos.affectedRows || 0);

  const recebimentos = await ajusteOpcional(
    run,
    "DELETE r FROM rp_proposta_recebimento_financeiro r JOIN rp_proposta_oficial o ON o.proposta_id=r.proposta_id WHERE o.titulo_id IS NOT NULL",
  );
  detalhes.recebimentosProposta = Number(recebimentos.affectedRows || 0);

  const propostas = await ajusteOpcional(
    run,
    "UPDATE rp_proposta_oficial SET titulo_id=NULL,token=NULL,pix=NULL,pix_saldo=NULL,boleto_saldo=NULL,enviada_em=NULL,enviado_por=NULL WHERE titulo_id IS NOT NULL",
  );
  detalhes.propostasDesvinculadas = Number(propostas.affectedRows || 0);

  for (const tabela of ["rp_c6_historico", "rp_c6_gestao", "rp_c6_rascunho"]) {
    const r = await ajusteOpcional(run, "DELETE FROM " + tabela);
    detalhes[tabela] = Number(r.affectedRows || 0);
  }

  const removidos = await run("DELETE FROM rp_erp_registro WHERE modulo='contas_receber'");
  detalhes.titulosRemovidos = Number(removidos.affectedRows || 0);
  await run("INSERT INTO rp_ajuste_dados(id,detalhes) VALUES(?,?)", [AJUSTE_CR_ZERO, JSON.stringify(detalhes)]);
  return { ativo: true, executado: true, detalhes };
}

let preparando;
export async function baseLocal() {
  if (!preparando) preparando = iniciar().catch(error => { preparando = undefined; throw error; });
  const base = await preparando;
  if (!base) preparando = undefined;
  return base;
}
async function iniciar() {
  await ensureHistory();
  await q(tabelaBase);
  await q(tabelaDados);
  await q(tabelaAjustes);
  return transaction(async run => {
    const lotes = await run("SELECT hash,resumo FROM rp_hist_lote ORDER BY criado_em DESC,hash");
    const completo = lotes.find(l => modulos.every(m => Array.isArray(JSON.parse(l.resumo)[m]?.colunas)));
    if (!completo) return null;
    const novo = await run("INSERT IGNORE INTO rp_erp_base (id,lote) VALUES (1,?)", [completo.hash]);
    const [base] = await run("SELECT lote FROM rp_erp_base WHERE id=1 FOR UPDATE");
    const resumo = JSON.parse(lotes.find(l => l.hash === base.lote).resumo);
    if (novo.affectedRows) {
      const r = await run("INSERT INTO rp_erp_registro (modulo,linha_origem,dados) SELECT modulo,linha,dados FROM rp_hist_linha WHERE lote=?", [base.lote]);
      const esperado = modulos.reduce((n,m) => n + resumo[m].quantidade, 0);
      if (r.affectedRows !== esperado) throw Error("CONTAGEM_DIVERGENTE");
    }
    const ajuste = await zerarContasReceberUmaVez(run);
    if (ajuste.ativo && resumo.contas_receber) resumo.contas_receber = { ...resumo.contas_receber, quantidade: 0 };
    return { lote:base.lote, resumo, ajustes:{ contasReceberZerado:ajuste.ativo } };
  });
}
export async function testeBaseLocal() {
  const base = await baseLocal();
  if (!base) return null;
  const grupos = await q(`SELECT h.modulo,COUNT(*) origem,COUNT(r.id) vinculados,
    SUM(CASE WHEN r.versao=1 AND BINARY r.dados<>BINARY h.dados THEN 1 ELSE 0 END) divergentes
    FROM rp_hist_linha h LEFT JOIN rp_erp_registro r ON r.modulo=h.modulo AND r.linha_origem=h.linha
    WHERE h.lote=? GROUP BY h.modulo`, [base.lote]);
  const categorias = modulos.map(modulo => {
    const g = grupos.find(row => row.modulo === modulo);
    return { modulo, nome:sections[modulo], esperado:base.resumo[modulo].quantidade,
      origem:Number(g?.origem || 0), vinculados:Number(g?.vinculados || 0), divergentes:Number(g?.divergentes || 0) };
  });
  const [docs] = await q("SELECT COUNT(*) total, COUNT(CASE WHEN BINARY SHA2(arquivo,256)<>BINARY hash THEN 1 END) divergentes FROM rp_hist_documento WHERE lote=?", [base.lote]);
  const esperados = ["nfe","guiasPagamento"].reduce((n,m) => n + (base.resumo[m]?.quantidade || 0), 0);
  const sonda = randomUUID();
  const rollback = Error("TESTE_LOCAL");
  try {
    await transaction(async run => {
      await run("INSERT INTO rp_erp_registro (modulo,dados,operacao) VALUES ('__teste','[]',?)", [sonda]);
      const [linha] = await run("SELECT operacao FROM rp_erp_registro WHERE operacao=?", [sonda]);
      if (linha?.operacao !== sonda) throw Error("LEITURA_DIVERGENTE");
      throw rollback;
    });
  } catch (err) { if (err !== rollback) throw err; }
  const [pendente] = await q("SELECT id FROM rp_erp_registro WHERE operacao=?", [sonda]);
  const contasReceberZerado = base.ajustes?.contasReceberZerado === true;
  const ok = !pendente && Number(docs.total) === esperados && !Number(docs.divergentes) &&
    categorias.every(g => contasReceberZerado && g.modulo === "contas_receber"
      ? g.esperado === 0 && g.vinculados === 0 && !g.divergentes
      : g.esperado === g.origem && g.origem === g.vinculados && !g.divergentes);
  let homologacao = null;
  try {
    const [h] = await q("SELECT chave,protocolo,autorizada FROM rp_nfe_teste WHERE protocolo IS NOT NULL ORDER BY criado_em DESC LIMIT 1");
    if (h) {
      const ns = "http://www.portalfiscal.inf.br/nfe", doc = parseXml(h.autorizada);
      const info = doc.getElementsByTagNameNS(ns, "infProt")[0];
      const value = k => info?.getElementsByTagNameNS(ns,k)[0]?.textContent;
      const digest = doc.getElementsByTagNameNS("http://www.w3.org/2000/09/xmldsig#", "DigestValue")[0]?.textContent;
      if (value("tpAmb") === "2" && ["100","150"].includes(value("cStat")) && h.chave === value("chNFe") &&
          h.protocolo === value("nProt") && digest && digest === value("digVal")) homologacao = h.protocolo;
    }
  } catch (error) { if (error.code !== "ER_NO_SUCH_TABLE") throw error; }
  return {ok, categorias, documentos:Number(docs.total), arquivosDivergentes:Number(docs.divergentes),
    escritaRevertida:!pendente, homologacao};
}

// Alimentação possui baixa própria, que exige os documentos e atualiza o fornecedor na mesma transação.
async function tituloAlimentacao(run,id){
 try{const [v]=await run("SELECT fechamento_id FROM alimentacao_erp_vinculos WHERE registro_id=?",[id]);return !!v;}
 catch(e){if(e.code==="ER_NO_SUCH_TABLE")return false;throw e;}
}
export function mountLocal(router, wrap) {
  const raiz = "/local";
  router.get(raiz, wrap(async (_req,res) => {
    const base = await baseLocal();
    if (!base) return res.status(409).json({erro:"Importe um backup completo para iniciar a base operacional."});
    res.json({ categorias:modulos.map(m => ({id:m,nome:sections[m],colunas:base.resumo[m].colunas})) });
  }));
  router.post(raiz+"/conferir",wrap(async (_req,res) => {
    const teste=await testeBaseLocal();
    if (!teste) return res.status(409).json({erro:"Aguardando a importação do backup."});
    res.json(teste);
  }));
  router.get(raiz+"/registros/:modulo",wrap(async(req,res) => {
    const m=req.params.modulo, page=Number(req.query.pagina||1);
    if (!modulos.includes(m) || !Number.isSafeInteger(page) || page<1 || page>100000) return res.sendStatus(400);
    if (!await baseLocal()) return res.status(409).json({erro:"Base local ainda indisponível."});
    const busca=String(req.query.busca||"").trim().slice(0,180);
    const dados=await q("SELECT id,dados,versao FROM rp_erp_registro WHERE modulo=? AND LOCATE(?,dados)>0 ORDER BY id LIMIT 31 OFFSET "+((page-1)*30),[m,busca]);
    res.json({mais:dados.length>30, registros:dados.slice(0,30).map(r=>({...r,dados:JSON.parse(r.dados)}))});
  }));
  router.post(raiz+"/baixas/:modulo",wrap(async(req,res)=>{
    const m=req.params.modulo, {id,versao,operacao,valor,data,conta}=req.body || {};
    if(!["contas_pagar","contas_receber"].includes(m)||!Number.isSafeInteger(id)||!Number.isSafeInteger(versao)||!/^[0-9a-f-]{36}$/.test(operacao||""))return res.sendStatus(400);
    const base=await baseLocal();
    if(!base)return res.sendStatus(409);
    const result=await transaction(async run=>{
      const [r]=await run("SELECT dados,versao FROM rp_erp_registro WHERE id=? AND modulo=? FOR UPDATE",[id,m]);
      if(!r||r.versao!==versao)return false;
      if(m==="contas_pagar"&&await tituloAlimentacao(run,id))return false;
      const baixa=prepararBaixa(m,base.resumo[m].colunas,JSON.parse(r.dados),valor,data,conta,base.resumo.caixa_bancos.colunas);
      if(!baixa)return false;
      await run("INSERT INTO rp_erp_registro (modulo,dados,operacao) VALUES ('caixa_bancos',?,?)",[JSON.stringify(baixa.caixa),operacao]);
      await run("UPDATE rp_erp_registro SET dados=?,versao=versao+1 WHERE id=?",[JSON.stringify(baixa.dados),id]);
      await auditar(req.usuario.id,"erp_local_baixa",m+"/"+id,req.ip,run);
      return true;
    });
    if(!result)return res.status(409).json({erro:"Confira o saldo, o valor e a data. Se já tentou baixar, atualize o registro."});
    res.json({id});
  }));
  router.post(raiz+"/registros/:modulo",wrap(async(req,res) => {
    const m=req.params.modulo, base=await baseLocal(), {id,versao,dados,operacao}=req.body || {};
    if (!base || !modulos.includes(m)) return res.sendStatus(400);
    const cols=base.resumo[m].colunas;
    if (!Array.isArray(dados) || dados.length!==cols.length || dados.some(x=>typeof x!=="string" || x.length>32000) ||
        !dados.some(x=>x.trim()) || !/^[0-9a-f-]{36}$/.test(operacao||"") ||
        (id!=null && (!Number.isSafeInteger(id)||id<1||!Number.isSafeInteger(versao)||versao<1))) return res.status(422).json({erro:"Confira os campos do registro."});
    const json=JSON.stringify(dados);
    const saved=await transaction(async run=>{
      if (id!=null) {
        const [old]=await run("SELECT dados,operacao FROM rp_erp_registro WHERE modulo=? AND id=? AND versao=? FOR UPDATE",[m,id,versao]);
        if(!old)return null;
        if(m==="contas_pagar"&&await tituloAlimentacao(run,id))return null;
        const antes=JSON.parse(old.dados);
        if(m==="saldos_estoque"){
          try{
            const [vinculado]=await run("SELECT estoque FROM ind_reserva WHERE estoque=? FOR UPDATE",[id]);
            if(vinculado)return null;
          }catch(e){if(e.code!=="ER_NO_SUCH_TABLE")throw e;}
        }
        if(["contas_pagar","contas_receber"].includes(m)){
          const protegidas=["Valor pago","Valor recebido","Data liquidação","Situação"];
          if(antes[cols.indexOf("Situação")]!=="aberto")protegidas.push("Valor documento","Conta financeira","Cliente","Fornecedor");
          if(cols.some((col,i)=>protegidas.includes(col)&&dados[i]!==antes[i]))return null;
        }
        if(m==="caixa_bancos"&&old.operacao)return null;
        const result=await run("UPDATE rp_erp_registro SET dados=?,versao=versao+1 WHERE modulo=? AND id=? AND versao=?",[json,m,id,versao]);
        if (!result.affectedRows) return null;
        await auditar(req.usuario.id,"erp_local_editar",m+"/"+id,req.ip,run);
        return id;
      }
      if(["contas_pagar","contas_receber"].includes(m)){
        const liquidado=m==="contas_pagar"?"Valor pago":"Valor recebido";
        if(dados[cols.indexOf("Situação")]!=="aberto" || !["","0","0,00"].includes(dados[cols.indexOf(liquidado)]) || dados[cols.indexOf("Data liquidação")])return null;
      }
      const r=await run("INSERT INTO rp_erp_registro (modulo,dados,operacao) VALUES (?,?,?) ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)",[m,json,operacao]);
      const [item]=await run("SELECT modulo,dados FROM rp_erp_registro WHERE id=?",[r.insertId]);
      if(item.modulo!==m||item.dados!==json)return null;
      if(r.affectedRows===1)await auditar(req.usuario.id,"erp_local_criar",m+"/"+r.insertId,req.ip,run);
      return r.insertId;
    });
    if (!saved) return res.status(409).json({erro:"O registro mudou. Atualize a consulta antes de salvar."});
    res.json({id:saved});
  }));
}

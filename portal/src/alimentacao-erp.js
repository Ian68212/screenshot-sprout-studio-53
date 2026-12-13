import {q} from "./db.js";
import {ensureAlimentacaoSchema} from "./alimentacao-schema.js";
import {baseLocal} from "./erp-local.js";
import {centavos,prepararBaixa} from "./erp-baixas.js";
import {randomUUID} from "node:crypto";
const fail=(message,status=409)=>{throw Object.assign(new Error(message),{status});};
const today=()=>new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date());
const br=s=>s.split("-").reverse().join("/");
const date=s=>typeof s==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&!Number.isNaN(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const amount=v=>centavos(String(v).replace(".",","));
let ready;
export async function prepararErp(){
 await ensureAlimentacaoSchema();
 const base=await baseLocal();
 const cols=base?.resumo?.contas_pagar?.colunas, caixa=base?.resumo?.caixa_bancos?.colunas;
 if(!Array.isArray(cols)||!Array.isArray(caixa)||!["Fornecedor","Data emissão","Data vencimento","Valor documento","Valor pago","Situação","Número documento","Data liquidação","Conta financeira"].every(k=>cols.includes(k)))fail("Base de Contas a Pagar indisponível ou incompatível.");
 await (ready??=q("CREATE TABLE IF NOT EXISTS alimentacao_erp_vinculos (fechamento_id BIGINT PRIMARY KEY, registro_id BIGINT UNSIGNED NOT NULL UNIQUE, FOREIGN KEY(fechamento_id) REFERENCES alimentacao_fechamentos(id), FOREIGN KEY(registro_id) REFERENCES rp_erp_registro(id)) ENGINE=InnoDB").catch(e=>{ready=null;throw e;}));
 return {cols,caixa};
}
export function vencimentoAlimentacao(fim){
 const key=fim instanceof Date?new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(fim):String(fim).slice(0,10);
 if(!date(key))fail("Data final inválida.",400);
 const [y,m,d]=key.split("-").map(Number);
 return new Date(Date.UTC(y,m-1+(d>15?1:0),15)).toISOString().slice(0,10);
}
export async function criarTitulo(run,fechamento,vencimento,cols){
 if(!date(vencimento))fail("Informe a data de vencimento.",400);
 const [v]=await run("SELECT registro_id FROM alimentacao_erp_vinculos WHERE fechamento_id=?",[fechamento.id]);
 if(v)return v.registro_id;
 const [r]=await run("SELECT nome FROM alimentacao_restaurantes WHERE id=?",[fechamento.restaurante_id]);
 if(!r)fail("Restaurante não localizado.");
 const total=amount(fechamento.total);
 if(total===null||total<=0)fail("O fechamento precisa ter valor positivo.");
 const dados={"Fornecedor":r.nome,"Data emissão":br(today()),"Data vencimento":br(vencimento),"Valor documento":String(fechamento.total).replace(".",","),"Valor pago":"0,00","Situação":"aberto","Número documento":"ALIM-"+fechamento.id,"Histórico":"Gestão de Alimentação · Fechamento "+fechamento.id};
 const novo=await run("INSERT INTO rp_erp_registro(modulo,dados,operacao) VALUES('contas_pagar_pendente',?,?)",[JSON.stringify(cols.map(k=>dados[k]||"")),randomUUID()]);
 await run("INSERT INTO alimentacao_erp_vinculos(fechamento_id,registro_id) VALUES(?,?)",[fechamento.id,novo.insertId]);
 return novo.insertId;
}
export async function conciliarPagamento(run,f,base,info){
 const [r]=await run("SELECT r.id,r.dados FROM alimentacao_erp_vinculos v JOIN rp_erp_registro r ON r.id=v.registro_id WHERE v.fechamento_id=? AND r.modulo='contas_pagar' FOR UPDATE",[f.id]);
 if(!r)fail("Fechamento sem título financeiro vinculado.");
 const dados=JSON.parse(r.dados),get=k=>dados[base.cols.indexOf(k)];
 const total=centavos(get("Valor documento")),pago=centavos(get("Valor pago")||"0");
 if(total!==amount(f.total)||pago===null||pago>total)fail("Valores divergentes no financeiro.");
 if(pago===total&&get("Situação")==="pago")return r.id;
 if(!date(info?.data)||info.data>today()||typeof info?.conta!=="string"||!info.conta.trim())fail("Informe a data efetiva e a conta financeira do pagamento.",400);
 const restante=total-pago;
 if(restante<=0)fail("Situação financeira divergente.");
 if(centavos(info?.valor)!==restante)fail("O valor informado deve corresponder ao saldo pendente.",400);
 const valor=Math.floor(restante/100)+","+String(restante%100).padStart(2,"0");
 const baixa=prepararBaixa("contas_pagar",base.cols,dados,valor,info.data,info.conta,base.caixa);
 if(!baixa)fail("Não foi possível conciliar o saldo.");
 await run("INSERT INTO rp_erp_registro(modulo,dados,operacao) VALUES('caixa_bancos',?,?)",[JSON.stringify(baixa.caixa),randomUUID()]);
 await run("UPDATE rp_erp_registro SET dados=?,versao=versao+1 WHERE id=?",[JSON.stringify(baixa.dados),r.id]);
 return r.id;
}

// Archive the unpaid title in a non-operational module; retain ID, original amount and FK.
export async function estornarTitulo(run,f,base){
 const [r]=await run("SELECT r.id,r.modulo,r.dados FROM alimentacao_erp_vinculos v JOIN rp_erp_registro r ON r.id=v.registro_id WHERE v.fechamento_id=? FOR UPDATE",[f.id]);
 if(!r||!["contas_pagar","contas_pagar_pendente"].includes(r.modulo))fail("Título financeiro vinculado não localizado.");
 const dados=JSON.parse(r.dados),get=k=>dados[base.cols.indexOf(k)];
 if(get("Número documento")!=="ALIM-"+f.id||centavos(get("Valor documento"))!==amount(f.total))fail("Valores ou identificação divergentes no financeiro.");
 if(get("Situação")!=="aberto"||centavos(get("Valor pago")||"0")!==0||get("Data liquidação"))fail("Existe pagamento ou baixa financeira. Regularize antes de estornar.");
 dados[base.cols.indexOf("Situação")]="cancelado";
 await run("UPDATE rp_erp_registro SET modulo='contas_pagar_estornado',dados=?,versao=versao+1 WHERE id=? AND modulo IN ('contas_pagar','contas_pagar_pendente')",[JSON.stringify(dados),r.id]);
 return r.id;
}
export async function titulosAlimentacao(){
 const base=await prepararErp();
 const {garantirComprovantes}=await import("./alimentacao-financeiro.js");await garantirComprovantes();
 const rows=await q("SELECT f.id,f.status,r.id registro_id,r.dados,EXISTS(SELECT 1 FROM alimentacao_comprovantes a WHERE a.fechamento_id=f.id AND a.tipo='nf') tem_nf,EXISTS(SELECT 1 FROM alimentacao_comprovantes a WHERE a.fechamento_id=f.id AND a.tipo='boleto') tem_boleto,EXISTS(SELECT 1 FROM alimentacao_comprovantes a WHERE a.fechamento_id=f.id AND a.tipo='pagamento') tem_comprovante FROM alimentacao_erp_vinculos v JOIN alimentacao_fechamentos f ON f.id=v.fechamento_id JOIN rp_erp_registro r ON r.id=v.registro_id WHERE r.modulo='contas_pagar' AND (f.status='pago' OR (f.status='aguardando_pagamento' AND EXISTS(SELECT 1 FROM alimentacao_comprovantes a WHERE a.fechamento_id=f.id AND a.tipo='nf') AND EXISTS(SELECT 1 FROM alimentacao_comprovantes a WHERE a.fechamento_id=f.id AND a.tipo='boleto'))) ORDER BY f.id DESC LIMIT 300");
 return rows.map(r=>{const d=JSON.parse(r.dados),get=k=>d[base.cols.indexOf(k)],total=centavos(get("Valor documento")),pago=centavos(get("Valor pago")||"0");return {id:r.id,registro_id:r.registro_id,status:r.status,pessoa:get("Fornecedor"),numero:get("Número documento"),data:get("Data vencimento"),data_pagamento:get("Data liquidação"),total,pago,saldo:total-pago,tem_nf:!!Number(r.tem_nf),tem_boleto:!!Number(r.tem_boleto),tem_comprovante:!!Number(r.tem_comprovante)};});
}

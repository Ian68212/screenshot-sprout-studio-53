// Núcleo de conferência para o futuro adaptador de produção.
// NÃO é uma rota HTTP: nenhuma entrada fornecida pelo navegador comprova liquidação.
// O adaptador autenticado deverá confirmar tanto o boleto quanto o crédito efetivo,
// e persistir a identidade da emissão e a baixa idempotente na mesma transação do ERP.
import { prepararBaixa } from '../erp-baixas.js';
import { c6Error, localDay } from './c6-client.js';
const reject=message=>{throw c6Error(409,message)};
const validDate=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&new Date(d+'T12:00:00Z').toJSON()?.slice(0,10)===d;
const positive=n=>Number.isSafeInteger(n)&&n>0;
const token=s=>typeof s==='string'&&s.length>0&&s.length<=128&&!/[\x00-\x20]/.test(s);

export function reconciliationReadiness(draft,state){
 if(draft.cancelado||state==='cancelado_erp')return 'cancelado_local';
 if(state==='recebido_erp')return 'recebido_no_erp_sem_confirmacao_c6';
 if(state!=='preparado')return 'conferir_titulo';
 return 'aguardando_registro_bancario';
}

// Formato interno normalizado, não é o contrato do C6. Usar exclusivamente após
// homologação do adaptador que obtém dados pela API autenticada, nunca pelo webhook.
export function prepareConfirmedSettlement({registered,credit,title,account,cols,row,cashCols,now=localDay()}){
 if(registered?.environment!=='production'||credit?.environment!=='production'||registered.status!=='PAID'||credit.status!=='CREDITED')reject('Aguardando confirmação de liquidação e crédito em produção.');
 if(!token(registered.bankId)||!token(registered.reference)||!token(credit.transactionId)||credit.bankId!==registered.bankId||credit.reference!==registered.reference)reject('Identidade do crédito bancário divergente.');
 if(!account?.active||String(account.id)!==String(registered.accountId)||String(account.id)!==String(credit.accountId)||typeof account.label!=='string')reject('Conta bancária divergente.');
 if(!title?.aberta||title.revisar||!['manual','os'].includes(title.origem)||String(title.id)!==String(registered.titleId)||title.versao!==registered.titleVersion)reject('Título alterado, já recebido ou fora do fluxo de baixa automática.');
 if(!positive(registered.amount)||registered.amount!==credit.amount||registered.amount!==title.saldo)reject('Valor divergente: juros, descontos, pagamentos parciais e diferenças exigem conferência.');
 if(!validDate(credit.date)||credit.date>now||!validDate(account.openDate)||credit.date<account.openDate)reject('Data de crédito inválida.');
 const decimal=Math.floor(credit.amount/100)+','+String(credit.amount%100).padStart(2,'0');
 const result=prepararBaixa('contas_receber',cols,row,decimal,credit.date,account.label,cashCols);
 if(!result)reject('A base do ERP não admite esta baixa.');
 return {...result,bankTransactionId:credit.transactionId,bankReference:registered.reference,titleId:String(title.id),titleVersion:title.versao};
}

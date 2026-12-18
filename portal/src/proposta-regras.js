export const diaLocal=()=>new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date());
export const dataValida=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&new Date(v+"T12:00:00Z").toJSON()?.slice(0,10)===v;
export const numeroOficial=(id,dia=diaLocal())=>dia.slice(0,4)+"/PC-"+String(id).padStart(6,"0");
export function falha(status,message){throw Object.assign(new Error(message),{status,oficina:true});}
export function idValido(v){if(!/^[1-9]\d{0,15}$/.test(String(v??""))||!Number.isSafeInteger(Number(v)))falha(422,"Identificador inválido.");return Number(v);}
export function totalServicos(itens){
 if(!Array.isArray(itens)||!itens.length||itens.length>60)falha(422,"Adicione de 1 a 60 serviços.");
 let total=0;
 for(const i of itens){
  if(!i?.descricao?.trim()||!Number.isFinite(i.quantidade)||i.quantidade<=0||i.quantidade>1000000||!Number.isFinite(i.valor)||i.valor<0||i.valor>1e9||Math.abs(i.valor*100-Math.round(i.valor*100))>0.0001)falha(422,"Confira a descrição, quantidade e valor unitário dos serviços.");
  const subtotal=Math.round(Math.round(i.valor*100)*i.quantidade);
  if(!Number.isSafeInteger(subtotal)||subtotal<0)falha(422,"Valor do serviço inválido.");
  total+=subtotal;
 }
 if(!Number.isSafeInteger(total)||total<1||total>999999999999)falha(422,"Informe um valor total positivo dentro do limite do ERP.");
 return total;
}
export const lerJson=v=>typeof v==="string"?JSON.parse(v):v;
export const descricaoFiscal=itens=>itens.map(i=>i.descricao+" — quantidade: "+i.quantidade).join("\n");

// A ciência do financeiro é independente de qualquer liquidação do título.
// O chamador deve executar a operação dentro de uma transação, com permissão financeira.
export async function confirmarRecebimentoProposta(run,tituloId,usuarioId,ip,auditar){
 const id=idValido(tituloId);
 const [titulo]=await run("SELECT id FROM rp_erp_registro WHERE modulo='contas_receber' AND id=? FOR UPDATE",[id]);
 if(!titulo)falha(404,"Título financeiro não localizado.");
 const [proposta]=await run("SELECT o.proposta_id,o.numero FROM rp_proposta_oficial o JOIN propostas_comerciais p ON p.id=o.proposta_id WHERE o.titulo_id=? FOR UPDATE",[id]);
 if(!proposta)falha(404,"Título não vinculado a uma proposta comercial.");
 const args=[proposta.proposta_id,id];
 const [anterior]=await run("SELECT recebido_em FROM rp_proposta_recebimento_financeiro WHERE proposta_id=? AND titulo_id=? FOR UPDATE",args);
 if(anterior)return {recebidoFinanceiro:true,recebidoFinanceiroEm:anterior.recebido_em,existente:true};
 await run("INSERT INTO rp_proposta_recebimento_financeiro(proposta_id,titulo_id,recebido_por) VALUES(?,?,?)",[...args,usuarioId]);
 await auditar(usuarioId,"proposta_recebida_financeiro",proposta.numero+" · título "+id,ip,run);
 const [novo]=await run("SELECT recebido_em FROM rp_proposta_recebimento_financeiro WHERE proposta_id=? AND titulo_id=?",args);
 return {recebidoFinanceiro:true,recebidoFinanceiroEm:novo.recebido_em,existente:false};
}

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

export const channels = ["mercado-livre", "shopee"];
export function draftData(body) {
  const {channel,sku,title,quantity,cost,price,fee,shipping}=body||{};
  const number=(v,max,integer=false)=>typeof v==="number"&&Number.isFinite(v)&&v>=0&&v<=max&&(!integer||Number.isInteger(v));
  if(!channels.includes(channel)||typeof sku!=="string"||!sku.trim()||sku.trim().length>80||typeof title!=="string"||!title.trim()||title.trim().length>160||!number(quantity,1000000,true)||!number(cost,99999999)||!number(price,99999999)||price<=0||!number(fee,100)||!number(shipping,99999999))return null;
  return [channel,sku.trim(),title.trim(),quantity,cost,price,fee,shipping];
}

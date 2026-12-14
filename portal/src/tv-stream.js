import crypto from "node:crypto";
// Short-lived capability bound to the device's stored secret, content and version.
// The long-lived pairing credential never appears in the media URL.
export function mediaTicket(device,now=Date.now()){
 const exp=Math.floor(now/1000)+3600;
 const data=[device.id,device.conteudo,device.versao,exp].join(".");
 return data+"."+crypto.createHmac("sha256",device.segredo).update(data).digest("hex");
}
export function validTicket(device,ticket,now=Date.now()){
 if(typeof ticket!=="string"||!device?.nome||device.estado!=="play")return false;
 const parts=ticket.split(".");
 if(parts.length!==5||parts[0]!==device.id||parts[1]!==device.conteudo||parts[2]!==String(device.versao)||!/^\d{10}$/.test(parts[3])||!/^[a-f0-9]{64}$/.test(parts[4]))return false;
 const expiry=Number(parts[3]),current=Math.floor(now/1000);
 if(expiry<=current||expiry>current+3600)return false;
 const expected=crypto.createHmac("sha256",device.segredo).update(parts.slice(0,4).join(".")).digest();
 return crypto.timingSafeEqual(expected,Buffer.from(parts[4],"hex"));
}
export function byteRange(header,size){
 if(!Number.isSafeInteger(size)||size<1)return null;
 if(!header)return {start:0,end:size-1,partial:false};
 const m=/^bytes=(\d*)-(\d*)$/.exec(header);
 if(!m||(!m[1]&&!m[2]))return null;
 let start,end;
 if(!m[1]){const suffix=Number(m[2]);if(!Number.isSafeInteger(suffix)||suffix<1)return null;start=Math.max(0,size-suffix);end=size-1;}
 else{start=Number(m[1]);end=m[2]?Number(m[2]):size-1;if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>=size||end<start)return null;end=Math.min(end,size-1);}
 return {start,end,partial:true};
}
export async function sendVideo(req,res,size,getBlock){
 const range=byteRange(req.get("Range"),size);
 res.set("Accept-Ranges","bytes");res.set("Cache-Control","private, no-store");res.set("Content-Encoding","identity");res.set("Referrer-Policy","no-referrer");
 if(!range){res.set("Content-Range","bytes */"+size);return res.status(416).end();}
 const {start,end,partial}=range;res.status(partial?206:200);res.type("video/mp4");res.set("Content-Length",String(end-start+1));if(partial)res.set("Content-Range","bytes "+start+"-"+end+"/"+size);
 if(req.method==="HEAD")return res.end();
 const blockSize=1048576;
 for(let i=Math.floor(start/blockSize);i<=Math.floor(end/blockSize);i++){
  if(res.destroyed)return;
  const block=await getBlock(i);const from=Math.max(0,start-i*blockSize),to=Math.min(blockSize,end-i*blockSize+1);
  if(!Buffer.isBuffer(block)||block.length<to)throw Error("Bloco de vídeo incompleto.");
  if(res.destroyed)return;
  if(!res.write(block.subarray(from,to)))await new Promise(resolve=>{function done(){res.removeListener("drain",done);res.removeListener("close",done);resolve();}res.once("drain",done);res.once("close",done);if(res.destroyed)done();});
 }
 if(!res.destroyed)res.end();
}

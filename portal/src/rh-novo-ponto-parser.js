import { createHash } from "node:crypto";
import { TextDecoder } from "node:util";
export const sha256 = data => createHash("sha256").update(data).digest("hex");
export function parseEvo(buffer, serial) {
  if (!Buffer.isBuffer(buffer) || buffer.length > 5*1024*1024) throw Error("Arquivo inválido ou maior que 5 MB.");
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(serial)) throw Error("Informe o número de série válido do terminal.");
  let text;
  try { text = new TextDecoder("utf-8",{fatal:true}).decode(buffer); } catch { throw Error("Utilize o CSV original EVO em UTF-8."); }
  const lines=text.split(/\r?\n/); while(lines.at(-1)==="") lines.pop();
  if(lines.shift()!=="No\tTMNo\tEnNo\tName\tEvent\tMode\tDateTime") throw Error("Cabeçalho EVO incompatível: esperado arquivo original separado por tabulação.");
  if(!lines.length || lines.length>10000) throw Error("Selecione um período com 1 a 10.000 registros.");
  const occurrences=new Map();
  return lines.map((line,i)=>{
    const [no,terminal,employee,name,event,mode,datetime,...rest]=line.split("\t");
    const fail=()=>{throw Error("Registro inválido na linha "+(i+2)+". Nenhum dado foi importado.");};
    if(rest.length || [no,terminal,employee,name,event,mode,datetime].some(x=>x===undefined) ||
       !/^\d{1,12}$/.test(no)||!/^\d{1,12}$/.test(terminal)||!employee||employee.length>64||name.length>200||event.length>64||mode.length>32||
       !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(datetime)) fail();
    const date=new Date(datetime.replace(" ","T")+"Z");
    if(!Number.isFinite(+date)||date.toISOString().slice(0,19).replace("T"," ")!==datetime||datetime.slice(0,4)<"1900") fail();
    const identity=JSON.stringify([serial,terminal,employee,event,mode,datetime]);
    const occurrence=(occurrences.get(identity)||0)+1;occurrences.set(identity,occurrence);
    return {no,terminal,employee,name,event,mode,datetime,key:sha256(JSON.stringify([identity,occurrence]))};
  });
}

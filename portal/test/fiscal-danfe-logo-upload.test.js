import test from "node:test";
import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import sharp from "sharp";
import {processarLogoDanfe} from "../src/fiscal-danfe-empresa.js";
import {readFile} from "node:fs/promises";

test("foto PNG maior que 400 KB é aceita e otimizada para salvar no DANFE",async()=>{
 const width=1000,height=750,raw=randomBytes(width*height*3);
 const source=await sharp(raw,{raw:{width,height,channels:3}}).png().toBuffer();
 assert(source.length>400000&&source.length<5*1024*1024);
 const output=await processarLogoDanfe(source.toString("base64"));
 assert.equal(output.mime,"image/jpeg");
 const metadata=await sharp(output.data).metadata();
 assert(metadata.width<=1400&&metadata.height<=900);
 assert(output.data.length<source.length);
});
test("logo PNG transparente conserva transparência após otimização",async()=>{
 const image=await sharp({create:{width:1600,height:600,channels:4,background:{r:0,g:0,b:0,alpha:0}}}).png().toBuffer();
 const result=await processarLogoDanfe(image.toString("base64"));
 assert.equal(result.mime,"image/png");
 const meta=await sharp(result.data).metadata();
 assert.equal(meta.hasAlpha,true);
 assert(meta.width<=1400);
});
test("rejeita arquivo inválido sem salvar no cadastro fiscal",async()=>{
 await assert.rejects(processarLogoDanfe(Buffer.alloc(1000,7).toString("base64")),/não pôde ser lida/);
 await assert.rejects(processarLogoDanfe(Buffer.alloc(5*1024*1024+1).toString("base64")),/até 5 MB/);
});
test("formulário e servidor permitem até 5 MB e limitam JSON à rota da logo",async()=>{
 const ui=await readFile(new URL("../public/emissao-notas-empresa.js",import.meta.url),"utf8");
 const server=await readFile(new URL("../src/server.js",import.meta.url),"utf8");
 assert.match(ui,/file\.size>5\*1024\*1024/);
 assert.match(ui,/image\/webp/);
 assert.match(server,/informacoes-empresa"\],express\.json\(\{limit:"8mb"\}\)/);
});

import { lerNfeProtocolada } from "../src/oficina/notas-anexadas.js";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { abrirA1, ErroHomologacao } from "../src/nfe-a1.js";
import { sendTest, transportError, signInvoice, parseXml } from "../src/nfe-homologacao.js";

test("PKCS#12 moderno e legado permitem autenticação mútua e assinatura com o mesmo A1",async t=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),"rp-test-a1-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const run=(...args)=>execFileSync("openssl",args,{cwd:dir,stdio:"ignore"});
  run("req","-x509","-newkey","rsa:2048","-nodes","-days","1","-subj","/CN=localhost",
    "-addext","subjectAltName=IP:127.0.0.1","-keyout","key","-out","cert");
  const cert=await readFile(path.join(dir,"cert"));
  const server=https.createServer({cert,key:await readFile(path.join(dir,"key")),ca:cert,requestCert:true,rejectUnauthorized:true},
    (req,res)=>res.end(req.socket.authorized?"ok":"denied"));
  server.listen(0,"127.0.0.1");await once(server,"listening");
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  for(const legacy of [false,true]){
    run("pkcs12","-export",...(legacy?["-legacy"]:[]),"-inkey","key","-in","cert","-out","teste.pfx","-passout","pass:apenas-teste");
    const data=await readFile(path.join(dir,"teste.pfx"));
    assert.throws(()=>abrirA1(data,"outra"),{codigo:"A1_SENHA"});
    const id=abrirA1(data,"apenas-teste");
    try{
      const signed=signInvoice({xml:'<NFe xmlns="http://www.portalfiscal.inf.br/nfe"><infNFe Id="NFe123"><ide/></infNFe></NFe>'},id);
      assert.equal(parseXml(signed).getElementsByTagName("Signature").length,1);
      const ns="http://www.portalfiscal.inf.br/nfe", cnpj="12345678000195";
      const chave="352612"+cnpj+"550010000000101234567890";
      assert.equal(chave.length,44);
      const xml='<NFe xmlns="'+ns+'"><infNFe Id="NFe'+chave+'" versao="4.00"><ide><mod>55</mod><tpNF>1</tpNF><tpAmb>1</tpAmb><nNF>10</nNF><dhEmi>2026-12-10T09:00:00-03:00</dhEmi></ide><emit><CNPJ>'+cnpj+'</CNPJ><xNome>Oficina de teste</xNome></emit><dest><CNPJ>00000000000191</CNPJ></dest><det><prod><cProd>AN</cProd><qCom>1.0000</qCom></prod></det><total><ICMSTot><vNF>10.00</vNF></ICMSTot></total></infNFe></NFe>';
      const nfeAssinada=signInvoice({xml},id);
      const digest=parseXml(nfeAssinada).getElementsByTagNameNS("http://www.w3.org/2000/09/xmldsig#","DigestValue")[0].textContent;
      const protocolada='<nfeProc xmlns="'+ns+'" versao="4.00">'+nfeAssinada+'<protNFe><infProt Id="ID135000000000000"><tpAmb>1</tpAmb><chNFe>'+chave+'</chNFe><nProt>135000000000000</nProt><digVal>'+digest+'</digVal><cStat>100</cStat></infProt></protNFe></nfeProc>';
      assert.equal(lerNfeProtocolada(Buffer.from(protocolada)).chave,chave);
      assert.throws(()=>lerNfeProtocolada(Buffer.from(protocolada.replace("10.00","11.00"))),/assinatura/);

      const result=await new Promise((resolve,reject)=>{
        const req=https.get({hostname:"127.0.0.1",port:server.address().port,ca:cert,cert:id.cert,key:id.key,agent:false},
          res=>{let text="";res.on("data",c=>text+=c);res.on("end",()=>resolve(text));});
        req.on("error",reject);
      });
      assert.equal(result,"ok");
    }finally{id.key.fill(0);data.fill(0);}
  }
});

test("uma falha na consulta prévia mantém a chave sem reenvio e oculta dados internos",async()=>{
  const operations=[];
  const cause=Object.assign(Error("detalhe interno não destinado à tela"),{code:"ECONNRESET"});
  await assert.rejects(sendTest("<NFe/>","chave",null,async op=>{
    operations.push(op);throw transportError(cause);
  }),{codigo:"ECONNRESET"});
  assert.deepEqual(operations,["consulta"]);
  assert.doesNotMatch(transportError(cause).message,/detalhe interno/);
  assert.equal(transportError(new ErroHomologacao("HTTP_403","HTTP 403",502)).codigo,"HTTP_403");
  assert.equal(transportError({code:"UNABLE_TO_VERIFY_LEAF_SIGNATURE"}).codigo,"UNABLE_TO_VERIFY_LEAF_SIGNATURE");
});

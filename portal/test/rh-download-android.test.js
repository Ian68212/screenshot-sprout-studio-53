import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";
const ui=await readFile(new URL("../public/homologacao/sst.js",import.meta.url),"utf8");
const a=ui.indexOf("function sstDownloadHref("),b=ui.indexOf("window.abrirDocumentoSst",a);
assert.ok(a>=0&&b>a);
const href=runInNewContext(ui.slice(a,b)+";sstDownloadHref",{URL});
const origin="https://rodrinoxpro.com.br",mobile="Mozilla/5.0 RodrinoxAndroid/1.0",blob="blob:https://rodrinoxpro.com.br/123";
test("app uses real authenticated same-origin PDF endpoints, not blob URLs",()=>{
 const uri="/colaborador/api/rh/holerites/4/via.pdf";
 assert.equal(href(uri,blob,mobile,origin),origin+uri);
 const folha="/colaborador/api/rh/ponto/assinaturas/4/folha-v2.pdf?visualizacao=1";
 assert.equal(href(folha,blob,mobile,origin),origin+folha);
 assert.equal(href(uri,blob,"Mozilla desktop",origin),blob);
 for(const url of ["https://example.com/colaborador/api/rh/holerites/4/via.pdf","http://rodrinoxpro.com.br/colaborador/api/rh/holerites/4/via.pdf",blob,"/colaborador/menu"])assert.equal(href(url,blob,mobile,origin),null);
});
test("server serves PDF attachment and holerite authorization remains unchanged",async()=>{
 const rh=await readFile(new URL("../src/rh.js",import.meta.url),"utf8"),hol=await readFile(new URL("../src/rh-holerites.js",import.meta.url),"utf8");
 assert.match(rh,/\.attachment\("folha-de-ponto-"/);
 assert.match(hol,/req.query.original==="1"&&!req.acessoRh\?\.equipe/);
 assert.match(hol,/\.attachment\("holerite-rodrinox-"/);
});
test("android routes downloads to the authenticated DownloadManager, not external intent",async()=>{
 const java=await readFile(new URL("../../android-app/app/src/main/java/br/com/rodrinoxpro/portal/MainActivity.java",import.meta.url),"utf8");
 assert.match(java,/setDownloadListener\(\(url, userAgent, contentDisposition, mimeType, contentLength\) ->\s*startPortalDownload/);
 assert.match(java,/CookieManager.getInstance\(\).getCookie\(url\)/);
 assert.match(java,/manager.enqueue\(request\)/);
 assert.doesNotMatch(java,/Não há aplicativo disponível para abrir este arquivo/);
});

import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
test("TV player has opaque sandbox and bearer authentication",()=>{
 assert.match(read("public/tv-player.html"),/sandbox="allow-scripts"/);
 assert.doesNotMatch(read("public/tv-player.html"),/allow-same-origin/);
 assert.match(read("public/tv-player.js"),/credentials:"omit"/);
 assert.match(read("public/tv-player.js"),/connect-src 'none'/);
 assert.match(read("src/tv-publicacoes.js"),/segredo=\?/);
 assert.match(read("src/tv-publicacoes.js"),/expira>NOW\(\)/);
 assert.match(read("src/tv-publicacoes.js"),/requireAction\("marketing","editar"\)/);
});
test("TV entry and Marketing links are registered",()=>{
 assert.match(read("public/marketing.html"),/marketing-tv\.html/);
 assert.match(read("src/server.js"),/api\/marketing-tv/);
 assert.match(read("../nitro.config.ts"),/"\/tv":/);
});

test("presentation HTML is prepared without calling createElement on a template",async()=>{
 const {JSDOM}=await import("jsdom");
 const dom=new JSDOM('<!doctype html><div></div>');
 try{
  const source=read("public/tv-player.js");
  const start=source.indexOf("function isolated("),end=source.indexOf("async function tick(",start);
  assert.ok(start>=0&&end>start);
  const isolated=new Function("document",source.slice(start,end)+";return isolated;")(dom.window.document);
  const result=isolated('<html><head><style>body{color:red}</style></head><body><h1>Evento</h1><script>document.body.dataset.ready="1"</script><iframe src="/private"></iframe></body></html>');
  assert.match(result,/Content-Security-Policy/i);
  assert.match(result,/<h1>Evento<\/h1>/);
  assert.match(result,/<script>/);
  assert.doesNotMatch(result,/<iframe/);
  assert.doesNotMatch(read("public/marketing-tv.js"),/doc\.createElement\("meta"\)/);
 }finally{dom.window.close();}
});

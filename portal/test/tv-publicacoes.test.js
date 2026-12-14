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
  const start=source.indexOf("function isolated("),end=source.indexOf("async function loadVideo(",start);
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

test("remote reload is individual, persistent and confirmed only after reload",async()=>{
 const {JSDOM}=await import("jsdom");
 const source=read("public/tv-player.js");
 const f=source.slice(source.indexOf("function needsReload("),source.indexOf("async function acknowledge("));
 let target;
 const loc={href:"https://rodrinoxpro.com.br/tv",replace:u=>{target=u;}};
 const needsReload=new Function("location","URL",f+";return needsReload;")(loc,URL);
 const d={nome:"Palco",atualizacao:"a".repeat(32),atualizacao_confirmada:null};
 assert.equal(needsReload(d),true);
 assert.equal(new URL(target).searchParams.get("atualizacao"),d.atualizacao);
 loc.href=target;assert.equal(needsReload(d),false);
 assert.equal(needsReload({...d,atualizacao_confirmada:d.atualizacao}),false);
 assert.equal(needsReload({...d,atualizacao:"b".repeat(32)}),true);
 assert.match(read("src/tv-publicacoes.js"),/WHERE dispositivo=\? AND pedido=\?/);
 assert.match(read("public/marketing-tv.js"),/act\("\/atualizar",\{id:t.id\}\)/);
});

test("TV modes inject bounded animation scheduling and preserve isolated media",()=>{
 const player=read("public/tv-player.js"),server=read("src/tv-publicacoes.js");
 assert.match(player,/requestAnimationFrame=fn/);assert.match(player,/fps=mode==="leve"\?30/);
 assert.match(player,/requestFullscreen/);assert.match(player,/loadVideo\(d.midia,config\)/);
 assert.match(server,/tv_video_blocos/);assert.match(server,/requireAction\("marketing","editar"\).*wrap/);
 assert.match(read("public/tv-player.html"),/<video id="videoScreen"/);
});

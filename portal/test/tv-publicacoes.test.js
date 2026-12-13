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

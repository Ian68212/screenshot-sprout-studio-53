import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {JSDOM} from "jsdom";
import {renderTvApp} from "../src/tvapp-entry.js";
test("TV landing only advertises direct download when APK is present",()=>{assert.match(renderTvApp(true),/href="\/colaborador\/tv-downloads\/Rodrinox-Pro-TV-1\.0\.0-TESTE\.apk"/);assert.doesNotMatch(renderTvApp(false),/href="\/colaborador\/tv-downloads\//);assert.match(renderTvApp(true),/Pacote WGT assinado ainda indisponível/);});
test("TV landing interactive demo and installation instructions",()=>{const dom=new JSDOM(renderTvApp(true),{runScripts:"outside-only",url:"https://rodrinoxpro.com.br/tvapp"});try{const w=dom.window;w.eval(readFileSync(new URL("../public/tvapp-landing.js",import.meta.url),"utf8"));w.document.querySelector('[data-demo="campanha"]').click();assert.equal(w.document.getElementById("scene").dataset.scene,"campanha");assert.match(w.document.getElementById("sceneTitle").textContent,/Inovação/);w.document.querySelector('[data-open="samsung"]').click();assert.match(w.document.getElementById("guideBody").textContent,/certificado Samsung/);}finally{dom.window.close();}});

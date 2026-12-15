import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { destinoPedidoDaRede } from "../src/oficina/rede.js";

const source = await readFile(new URL("../src/assistencia/recebimento-referencia.js", import.meta.url), "utf8");

test("relatório da rede exibe somente os campos públicos definidos para o equipamento", () => {
  const start = source.indexOf('if (ordem && d.identificacao)');
  const end = source.indexOf('} else for (const [nome, valor', start);
  assert.ok(start >= 0 && end > start);
  const bloco = source.slice(start, end);

  assert.doesNotMatch(bloco, /Nº do romaneio|romaneio/);
  const campos = [
    "Nº de série",
    "Tipo de equipamento",
    "Número pedido Rede Arcos Dourados",
    "Plaqueta",
    "Restaurante de destino",
  ];
  for (const campo of campos) assert.match(bloco, new RegExp(campo));

  const posicoes = campos.map(campo => bloco.indexOf(campo));
  assert.deepEqual([...posicoes].sort((a,b)=>a-b), posicoes);
});


test("painel da rede usa destino preparado e pedido vinculado",()=>{
  const dados={
    canal:"rede",
    destinoPreparado:{sigla:"PIL",unidade:"PRINCESA IZABEL LEME",pedido:{}}
  };
  const r=destinoPedidoDaRede(dados,"6482972");
  assert.equal(r.rotulo,"PIL · PRINCESA IZABEL LEME");
  assert.equal(r.pedido,"6482972");
  assert.equal(r.mostrar,true);
});

test("acesso de unidade continua sem expor destino de outra unidade",()=>{
  const dados={destinoPreparado:{sigla:"PIL",unidade:"PRINCESA IZABEL LEME",unidadeId:20,pedido:{numero:"6482972"}}};
  const r=destinoPedidoDaRede(dados,"6482972",10);
  assert.equal(r.rotulo,"");
  assert.equal(r.pedido,"");
  assert.equal(r.mostrar,false);
});

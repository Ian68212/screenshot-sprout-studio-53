import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fiscalDefaults, validarConfiguracaoFiscal } from "../src/fiscal-configuracoes.js";

const contas=fs.readFileSync(new URL("../public/oficina/contas-receber.js",import.meta.url),"utf8");
const emissor=fs.readFileSync(new URL("../public/emissao-notas.js",import.meta.url),"utf8");
const api=fs.readFileSync(new URL("../src/oficina/contas-receber.js",import.meta.url),"utf8");
const lote=fs.readFileSync(new URL("../src/oficina/nfse-lote.js",import.meta.url),"utf8");
const rps=fs.readFileSync(new URL("../src/oficina/rps-servico.js",import.meta.url),"utf8");
const historico=fs.readFileSync(new URL("../src/erp-historico.js",import.meta.url),"utf8");

test("Contas a Receber prepara fila NFS-e de até 100 títulos de OS",()=>{
  assert.match(contas,/solicitar-nfse-lote/);
  assert.match(contas,/rows\.length>100/);
  assert.match(api,/router\.post\(root\+"\/solicitar-nfse-lote"/);
  assert.match(api,/lote=randomUUID\(\)/);
  assert.match(api,/solicitacao=.*lote/s);
});

test("Emissor seleciona o lote e só transmite após confirmação explícita",()=>{
  assert.match(emissor,/nfseLote/);
  assert.match(emissor,/nfse-lote\/contexto/);
  assert.match(emissor,/data-form="nfseBatchEmit"/);
  assert.match(emissor,/autorizo a emissão real/);
  assert.match(emissor,/nfse-lote\/emitir/);
  assert.match(emissor,/data-nfse-row/);
  assert.match(emissor,/selectedOs\.length>=1/);
});

test("motor Giss usa A1 do servidor, sequência exclusiva e retorno individual",()=>{
  assert.match(lote,/rp_nfse_rps_seq/);
  assert.match(lote,/certificadoA1Existe/);
  assert.match(lote,/testarConfiguracaoLoteNfse/);
  assert.match(lote,/vinculosSoap/);
  assert.match(lote,/operarServicoGiss/);
  assert.match(lote,/resultados\.push/);
  assert.match(rps,/QuantidadeRps/);
  assert.match(rps,/CodigoTributacaoMunicipio/);
  assert.match(historico,/nfse-lote/);
  assert.match(historico,/contexto\|testar\|consultar\|emitir/);
});

test("configuração NFS-e aceita Giss com limite 100 e rejeita combinação inválida",()=>{
  const d=fiscalDefaults();
  d.nfse={...d.nfse,provedor:"giss",regime:"normal",inscricaoMunicipal:"168294",serieRps:"PRD",proximoRps:"500",loteMaximo:100};
  const ok=validarConfiguracaoFiscal(d);
  assert.equal(ok.nfse.provedor,"giss");
  assert.equal(ok.nfse.loteMaximo,100);
  assert.equal(validarConfiguracaoFiscal({...d,nfse:{...d.nfse,loteMaximo:101}}),null);
});

import test from "node:test";
import assert from "node:assert/strict";
import { projectProduct } from "../src/fiscal-catalogo.js";
const cols=["ID","Código","Descrição","Unidade","Preço","NCM"];
test("catálogo usa preço de venda e recupera ficha fiscal complementar",()=>{
 const p=projectProduct({id:3,dados:JSON.stringify(["A","RD-3","Cilindro","UN","379,23","94038900"]),ficha:JSON.stringify({precoVenda:"999",cest:"2806100",origem:"0"})},cols,[{deposito:"Almoxarifado",saldo:"4"}]);
 assert.equal(p.codigo,"RD-3");assert.equal(p.preco,"379,23");assert.equal(p.cest,"2806100");assert.equal(p.origem,"0");assert.equal(p.depositos.length,1);
});
test("produto sem saldo, SKU ou preço não recebe dados fictícios",()=>{
 const p=projectProduct({id:4,dados:JSON.stringify(["B","","Cuba","UN","",""]),ficha:null},cols);
 assert.equal(p.nome,"Cuba");assert.equal(p.codigo,"");assert.equal(p.preco,"");assert.equal(p.ncm,"");assert.deepEqual(p.depositos,[]);
});

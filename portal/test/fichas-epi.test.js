import test from "node:test";
import assert from "node:assert/strict";
import {fileURLToPath} from "node:url";
import sharp from "sharp";
import {PDFDocument,PDFRawStream,PDFName} from "pdf-lib";
import {termo,validarTraco} from "../src/epi/modelo.js";
import {comprovantePDF,fichaCompleta} from "../src/epi/pdf.js";

const publico=fileURLToPath(new URL("../public/",import.meta.url));
const pessoa={id:17,nome:"Pessoa de teste",funcao:"Operação",setor:"Produção",ativo:1};
const item={nome:"Óculos de proteção",quantidade:1,ca:"1234",unidade:"un.",motivo:"Primeira entrega"};
const entrega="2026-12-03T12:00:00.000Z";
const tracos=[[[100,800],[350,400],[800,500]]];
const prova={usuario:pessoa.id,nome:pessoa.nome,metodo:"Senha do portal",instante:entrega,versao:"a".repeat(64),evidencia:"b".repeat(64),tracos};

test("exige traço visível em coordenadas limitadas, com suporte a vários traços",()=>{
  assert.equal(validarTraco(tracos),true);
  for(const invalido of [[],null,[[[30,40]]],[[[10,10],[10,10]]],[[[-5,12],[16,17]]],[[[0,0],[Infinity,12]]],[Array(4501).fill([10,12])]])assert.equal(validarTraco(invalido),false);
});

test("comprovante inclui o traço e o termo completo em página A4",async()=>{
  const ficha={pessoa,item,termo,responsavel:{nome:"Responsável de teste"},entrega};
  const bytes=await comprovantePDF(ficha,25,prova,publico);
  const pdf=await PDFDocument.load(bytes);
  assert.match(pdf.getTitle(),/25/);
  assert.equal(pdf.getPageCount(),1);
  assert.equal(Math.round(pdf.getPage(0).getHeight()),842);
});

test("o PDF conserva o JPEG arquivado na assinatura daquele item",async()=>{
  const imagem=await sharp({create:{width:160,height:120,channels:3,background:"#577c90"}}).jpeg().toBuffer();
  const ficha={pessoa,item,termo,responsavel:{nome:"Responsável de teste"},entrega};
  const bytes=await comprovantePDF(ficha,25,prova,publico,imagem);
  const pdf=await PDFDocument.load(bytes);
  const fotos=pdf.context.enumerateIndirectObjects().map(([,obj])=>obj)
    .filter(obj=>obj instanceof PDFRawStream && obj.dict.get(PDFName.of("Filter"))===PDFName.of("DCTDecode"));
  assert.equal(fotos.length,1);
  assert.deepEqual(Buffer.from(fotos[0].getContents()),imagem);
});

test("ficha acumulada acomoda várias páginas, origens e baixas",async()=>{
  const registros=Array.from({length:80},(_,i)=>({id:i+1,item,entrega,baixa:i%2?entrega:null,estado:"assinado",pdf_hash:"hash",detalhes:{entrega,responsavel:{nome:"Almoxarifado"},observacoes:"Entrega para teste"}}));
  const dados={pessoa,registros,documentos:[],termo,situacoes:{assinado:"Assinado"}};
  const bytes=await fichaCompleta(dados,new Map(registros.map(r=>[String(r.id),prova])),publico);
  const pdf=await PDFDocument.load(bytes);
  assert.ok(pdf.getPageCount()>5);
});

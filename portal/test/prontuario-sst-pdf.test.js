import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { PDFDocument } from "pdf-lib";
import { relatorioSstCompacto } from "../src/prontuario-sst-pdf.js";

test("relatório SST compacto gera PDF paginado com evidências e fontes indisponíveis",async()=>{
  const pessoa={id:42,nome:"Colaborador de teste",setor:"Produção",funcao:"Operador"};
  const epis=Array.from({length:35},(_,i)=>({
    id:i+1,estado:"assinado",entrega:"2026-12-17T15:00:00.000Z",pdf_hash:"registrado",
    ficha:{item:{nome:"Luva de segurança",quantidade:1,ca:"12345",motivo:"Reposição"},responsavel:{nome:"Responsável"},termo:"Termo de ciência"},
    prova:{nome:pessoa.nome,instante:"2026-12-17T15:00:00.000Z",tracos:[[[0,0],[500,600],[1000,1000]]]}
  }));
  const bytes=await relatorioSstCompacto({pessoa,epis,documentos:[],treinamentos:[],cursos:null,inicio:"2026-01-01",fim:"2026-12-31"},fileURLToPath(new URL("../public",import.meta.url)));
  const pdf=await PDFDocument.load(bytes);
  assert.ok(pdf.getPageCount()>1);
  assert.ok(bytes.length>1000);
});

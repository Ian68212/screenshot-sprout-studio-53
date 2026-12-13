import test from "node:test";
import assert from "node:assert/strict";
import {PDFDocument} from "pdf-lib";
import {consolidarAtendimento,fotosConsolidadas} from "../src/assistencia/relatorio-consolidado.js";
import {gerarLaudoUnico} from "../src/assistencia/laudo-unico-pdf.js";
const chamado={id:1,protocolo:"AT-2026-000001",empresa:"Cliente de teste",modelo:"Cilindro",serie:"SER-1",status:"Em diagnóstico",criado_em:"2026-12-12T12:00:00Z",atualizado_em:"2026-12-13T06:00:00Z",dados:{origem:"E-mail",solicitante:"Pessoa",problema:"Não funciona"}};
const eventos=[
 {id:11,tipo:"final",criado_em:"2026-12-13T06:00:00Z",dados:{parecer:"Equipamento conforme",servicos:"Substituição",fotos:[3,4,5]}},
 {id:10,tipo:"diagnostico",criado_em:"2026-12-13T05:00:00Z",dados:{defeito:"Falha de vedação",testes:"Ensaio realizado",solucao:"Recondicionamento"}},
 {id:9,tipo:"recebimento",criado_em:"2026-12-13T04:00:00Z",dados:{embalagem:"Sem danos",estado:"Usado",fotos:[1,2,3],checklist:[{item:"Embalagem",resultado:"Conforme"}]}},
 {id:8,tipo:"recebimento",criado_em:"2026-12-12T17:00:00Z",dados:{embalagem:"Revisão antiga",fotos:[9]}},
 {id:7,tipo:"orcamento",numero:"OR-123",dados:{total:"150,00",servicos:"Manutenção"}},
 {id:6,tipo:"nota",dados:{texto:"Anotação estritamente interna"}}
];
test("relatório único usa as informações mais recentes sem duplicar laudos",()=>{
 const out=consolidarAtendimento(chamado,eventos,[{id:57,fase:"Concluída"}]);
 assert.equal(out.protocolo,chamado.protocolo);
 assert.deepEqual(out.fotos,[1,2,3,4,5]);
 assert.equal(out.secoes.filter(s=>s.titulo==="Recebimento do equipamento").length,1);
 const txt=JSON.stringify(out);
 assert.match(txt,/Sem danos/);assert.doesNotMatch(txt,/Revisão antiga/);
 assert.match(txt,/Falha de vedação/);assert.match(txt,/RX-000057/);
 assert.doesNotMatch(txt,/Anotação estritamente interna/);
 assert.doesNotMatch(txt,/150,00/);
});
test("orçamento permanece oculto até sua autorização",()=>{
 const out=consolidarAtendimento(chamado,eventos,[],{orcamento:true});
 assert.match(JSON.stringify(out),/150,00/);
 assert.equal(fotosConsolidadas(eventos).length,5);
});
test("gera o mesmo laudo em PDF com descrição e sem exigir registro final",async()=>{
 const report=consolidarAtendimento(chamado,eventos,[],{orcamento:false});
 const pdf=await gerarLaudoUnico(report,async()=>null);
 assert.match(pdf.toString("utf8",0,8),/^%PDF-/);
 assert.ok((await PDFDocument.load(pdf)).getPageCount()>=1);
 const aberto=consolidarAtendimento(chamado,eventos.filter(x=>x.tipo!=="final"));
 const bytes=await gerarLaudoUnico(aberto,async()=>null);
 assert.match(bytes.toString("utf8",0,8),/^%PDF-/);
});

test("avaliação com fotos e vídeo opcional é exposta apenas no relatório consolidado atual",async()=>{
 const registro={id:30,tipo:"diagnostico",criado_em:"2026-12-13T11:00:00Z",dados:{
  defeito:"Vazamento",testes:"Pressurização",fotos:[21,22,23,24],video:71
 }};
 const antigo={id:20,tipo:"diagnostico",criado_em:"2026-12-12T11:00:00Z",dados:{
  defeito:"Teste antigo",fotos:[11,12,13,14],video:72
 }};
 const report=consolidarAtendimento(chamado,[registro,antigo]);
 assert.deepEqual(report.fotos,[21,22,23,24]);
 assert.deepEqual(report.videos,[{id:71,titulo:"Vídeo da avaliação técnica"}]);
 assert.doesNotMatch(JSON.stringify(report),/Teste antigo/);
 const pdf=await gerarLaudoUnico(report,async()=>null);
 assert.ok((await PDFDocument.load(pdf)).getPageCount()>=1);
 const noVideo=consolidarAtendimento(chamado,[{...registro,dados:{...registro.dados,video:null}}]);
 assert.deepEqual(noVideo.videos,[]);
});

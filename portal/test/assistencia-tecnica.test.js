import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {readFile} from "node:fs/promises";
import {normalizeOrder,resolverAtendimentoDoPortal} from "../src/menu-permissoes.js";
import {camposRegistro,validarFluxo} from "../src/assistencia/modelo.js";
import {abrir,buscar,editar,registrar,historico,anexar,arquivo,preparar,filtros} from "../src/assistencia/repositorio.js";
import {enviarNotificacoes} from "../src/assistencia/notificacoes.js";
import {sincronizar} from "../src/assistencia/digisac.js";
import {validarSla,limiteUtil,padraoSla} from "../src/assistencia/sla.js";
import {documento} from "../src/assistencia/pdf.js";
import {PDFDocument} from "pdf-lib";
import {q,pool} from "../src/db.js";

test("a fila e a assistência acompanham a autorização efetiva da conta do portal",()=>{
 const user={id:42,ativo:true,perfil:"colaborador",setor_id:3};
 const setor={botao:"atendimento",escopo:"setor",alvo:"3",permitido:1};
 const fila={...setor,botao:"atendimento.fila"};
 const regraTecnica={...setor,botao:"assistencia-tecnica",escopo:"usuario",alvo:"42",permitido:0};
 const nivel=(modulo,nivel)=>({modulo,nivel});
 const resolver=(regras,niveis,u=user)=>resolverAtendimentoDoPortal(u,regras,niveis);
 assert.equal(resolver([setor],[])["assistencia-tecnica"],true);
 assert.equal(resolver([],[])["assistencia-tecnica"],false);
 assert.equal(resolver([setor,fila],[nivel("atendimento","none")]).atendimento,false);
 assert.equal(resolver([setor,fila],[nivel("atendimento","none")])["assistencia-tecnica"],false);
 assert.equal(resolver([fila],[nivel("atendimento","colaborador")])["atendimento.fila"],true);
 assert.equal(resolver([setor,fila],[nivel("atendimento.fila","none")])["atendimento.fila"],false);
 assert.equal(resolver([setor,regraTecnica],[])["assistencia-tecnica"],false);
 assert.equal(resolver([setor],[nivel("assistencia-tecnica","none")])["assistencia-tecnica"],false);
 assert.equal(resolver([],[nivel("assistencia-tecnica","colaborador")]).atendimento,false);
 assert.equal(resolver([setor],[],{...user,ativo:false})["assistencia-tecnica"],false);
});

test("menu personalizado anterior recebe assistência abaixo de pedidos; configurações posteriores prevalecem",()=>{
 const old={ordem:["contratos","central-pedidos","pcp"],ocultos:["pcp"],nomes:{contratos:"Minutas"}};
 assert.deepEqual(normalizeOrder(old),{...old,ordem:["contratos","central-pedidos","assistencia-tecnica","pcp"]});
 assert.deepEqual(normalizeOrder(["assistencia-tecnica","pcp","central-pedidos"]).ordem,["assistencia-tecnica","pcp","central-pedidos"]);
});
test("ordem de serviço exige orçamento aprovado quando aplicável",()=>{
 const os={tipo:"os",numero:"OS-1",dados:{autorizacao:"Exige orçamento aprovado"}};
 const dados={os:"OS-1",estado:"Iniciar"};
 assert.throws(()=>validarFluxo("atividade",dados,[os]),/aprovação/);
 const events=[{tipo:"aprovacao",dados:{orcamento:"OR-1",resultado:"Aprovado"}},{tipo:"orcamento",numero:"OR-1",dados:{os:"OS-1"}},os];
 assert.doesNotThrow(()=>validarFluxo("atividade",dados,events));
 assert.throws(()=>camposRegistro("garantia",{resultado:"Recusada",justificativa:" "}),/obrigatórios/);
});
test("SLA acumula horas úteis no fuso da empresa e ignora feriado cadastrado",()=>{
 const cfg=validarSla({...padraoSla,feriados:["2026-12-14"]});
 assert.equal(limiteUtil("2026-12-11T20:00:00Z",2,cfg),"2026-12-15 09:00");
});
// Disposable database only. This suite never uses production environment defaults.
test("MariaDB: concorrência, anexos, laudos, revisão imutável, OS, qualidade, encerramento e reabertura",{skip:process.env.AT_TEST_DB!=="assistencia_test"},async t=>{
 t.after(()=>pool.end());
 assert.equal(process.env.DB_NAME,"assistencia_test");assert.equal(process.env.DB_HOST,"127.0.0.1");
 await q("CREATE TABLE IF NOT EXISTS auditoria (id INT AUTO_INCREMENT PRIMARY KEY,usuario_id INT,acao VARCHAR(80),detalhe VARCHAR(500),ip VARCHAR(64))");
 await preparar();const autor={id:1,nome:"Operador de teste"},input={empresa:"Empresa de teste controlado",solicitante:"Solicitante de teste",documento:"12345678000102",problema:"Teste de bancada",modelo:"Modelo teste",serie:randomUUID(),origem:"Portal",motivo:"Defeito técnico",prioridade:"Normal",chave:randomUUID()};
 const [a,b]=await Promise.all([abrir(input,autor,"127.0.0.1"),abrir(input,autor,"127.0.0.1")]);assert.equal(a.id,b.id);
 const link={ticket:randomUUID(),contato:randomUUID()};
 await q("INSERT INTO at_config(chave,dados) VALUES('notificacoes',?) ON DUPLICATE KEY UPDATE dados=VALUES(dados)",[JSON.stringify({abertura:{ativo:true,mensagem:"Atendimento [protocolo] para [nome]."}})]);
 const cases=await Promise.all([1,2].map(n=>abrir({...input,chave:randomUUID()},{...autor,id:n},null,link)));
 assert.equal(cases[0].id,cases[1].id);
 let envios=0;
 const fakeEnviar=async(path,method,body)=>{
  if(method!=="POST")return [{id:link.ticket,isOpen:true,contactId:link.contato}];
  assert.equal(body.contactId,link.contato);assert.ok(body.text.includes(cases[0].protocolo));envios++;return {id:"envio-teste"};
 };
 const identidade={valida:true,corporativa:true,id:"operador-teste"};
 await Promise.all([enviarNotificacoes(fakeEnviar,identidade),enviarNotificacoes(fakeEnviar,identidade)]);
 await enviarNotificacoes(fakeEnviar,identidade);assert.equal(envios,1);
 await q("DELETE FROM at_config WHERE chave='notificacoes'");
 const external=[{id:randomUUID(),ticketId:link.ticket,contactId:link.contato,origin:"whatsapp",text:"Mensagem de teste",createdAt:"2026-12-01T12:00:00Z"},
  {id:randomUUID(),ticketId:link.ticket,contactId:link.contato,origin:"email",email:{subject:"Assunto",body:"Mensagem de e-mail",threadId:"thread-teste"}},
  {id:randomUUID(),ticketId:randomUUID(),contactId:link.contato,text:"Outro atendimento"}];
 const fakeApi=async path=>{assert.deepEqual(JSON.parse(new URL(path,"https://example.invalid").searchParams.get("query")).where,{contactId:link.contato,ticketId:link.ticket});return external;};
 assert.equal(await sincronizar(link,fakeApi),2);assert.equal(await sincronizar(link,fakeApi),0);
 const imported=await q("SELECT externo,dados FROM at_mensagens WHERE ticket=?",[link.ticket]);assert.equal(imported.length,2);assert.ok(imported.every(m=>m.externo!==external[2].id));
 const email=imported.find(m=>m.externo===external[1].id);assert.equal((typeof email.dados==="string"?JSON.parse(email.dados):email.dados).assunto,"Assunto");
 const outras=await Promise.all(Array.from({length:5},()=>abrir({...input,chave:randomUUID()},autor,"127.0.0.1")));assert.equal(new Set(outras.map(c=>c.protocolo)).size,5);
 const c=await buscar(a.id);assert.equal(c.versao,1);assert.equal(c.dados.serie,input.serie.toUpperCase());
 const reg=async(tipo,dados,fotos=[])=>registrar(a.id,{chave:randomUUID(),versao:(await buscar(a.id)).versao,tipo,dados,fotos},autor,"127.0.0.1");
 const file=await readFile(new URL("../public/assistencia/guia-1.jpg",import.meta.url));
 const img={buffer:file,size:file.length,originalname:"teste.jpg"},props={categoria:"Vista frontal",legenda:"Foto de teste controlado"};
 const f=await anexar(a.id,img,props,autor);assert.equal((await anexar(a.id,img,props,autor)).id,f.id);
 assert.deepEqual((await arquivo(a.id,f.id)).buffer,file);
 await assert.rejects(arquivo(outras[0].id,f.id),/não encontrado/);
 const fotos=[f.id];for(let n=2;n<=4;n++){const buf=await readFile(new URL("../public/assistencia/guia-"+n+".jpg",import.meta.url));fotos.push((await anexar(a.id,{buffer:buf,size:buf.length,originalname:n+".jpg"},props,autor)).id);}
 const receb=await reg("recebimento",{embalagem:"Íntegra",estado:"Recebido para análise",check:"Conforme"},fotos);
 await editar(a.id,{...input,empresa:"Empresa atualizada",versao:(await buscar(a.id)).versao},autor,"127.0.0.1");
 const snapshot=(await historico(a.id)).find(e=>e.id===receb.id);assert.equal(snapshot.dados.cabecalho.empresa,input.empresa);
 const dir=new URL("../public/",import.meta.url).pathname;
 assert.equal((await PDFDocument.load(await documento(a.id,snapshot,dir))).getPageCount(),1);
 assert.deepEqual(snapshot.dados.fotoCategorias,Object.fromEntries(fotos.map(id=>[id,props.categoria])));
 const extenso={...snapshot,dados:{...snapshot.dados,observacoes:"Informação complementar ".repeat(62)}};
 const comComplemento=await PDFDocument.load(await documento(a.id,extenso,dir));
 assert.ok(comComplemento.getPageCount()>1);

 await reg("diagnostico",{defeito:"Perda de vedação",testes:"Inspeção",causa:"Desgaste",parecer:"Reparar",solucao:"Trocar vedação"});
 const os=await reg("os",{tecnico:"Controle",manutencao:"Corretiva",servicos:"Reparo",autorizacao:"Exige orçamento aprovado"});
 const or=await reg("orcamento",{os:os.numero,servicos:"Troca de vedação",total:"50,00",validade:"2027-01-05",condicoes:"À vista"});
 await assert.rejects(reg("atividade",{os:os.numero,estado:"Iniciar",descricao:"Início"}),/aprovação/);
 await reg("aprovacao",{orcamento:or.numero,resultado:"Aprovado",evidencia:"Aprovação controlada"});
 for(const estado of ["Iniciar","Pausar","Retomar","Finalizar"])await reg("atividade",{os:os.numero,estado,descricao:"Registro de teste"});
 await reg("qualidade",{os:os.numero,inspecao:"Inspeção",testes:"Teste funcional",resultado:"Aprovado"});
 const final=await reg("final",{os:os.numero,diagnostico:"Desgaste",servicos:"Troca",testes:"Aprovado",parecer:"Liberado"},fotos);
 assert.equal((await PDFDocument.load(await documento(a.id,(await historico(a.id)).find(e=>e.id===final.id),dir))).getPageCount(),1);
 await reg("expedicao",{transportadora:"Retirada",destinatario:"Cliente",endereco:"Unidade"});
 await reg("etapa",{status:"Concluído",justificativa:"Liberado"});await reg("etapa",{status:"Reaberto",justificativa:"Revisão solicitada"});
 await assert.rejects(editar(a.id,{...input,versao:1},autor,null),/mudou/);
 const {where,params}=filtros({q:os.numero});assert.equal((await q("SELECT id FROM at_chamados c"+where,params))[0].id,a.id);

});

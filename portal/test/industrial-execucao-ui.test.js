import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createExecution } from '../public/industrial/execucao.js';

function fixture() {
  return { id:66,produto:1,quantidade:2,prontas:0,status:'Em execução',linhas:[],execucao:{sequencial:true},etapas:[
    {id:'montagem',nome:'Montagem',descricao:'Montar conjunto',status:'Em execução',previstoMinutos:30,segundos:120,
      checklist:[{id:'check-1',nome:'Conferir fixação',obrigatorio:true,feito:false},{id:'check-2',nome:'Registrar comentário',obrigatorio:false,feito:false}],
      responsaveis:[{id:1,nome:'Equipe de teste'}],historico:[{comando:'Iniciar',autor:'Equipe de teste',em:'2026-12-13T10:00:00Z'}]},
    {id:'acabamento',nome:'Acabamento',status:'Pendente',descricao:'Finalizar acabamento',previstoMinutos:10,segundos:0,checklist:[],responsaveis:[],historico:[]},
  ]};
}

function environment(t, order=fixture(), permissions={etapa:true,roteiro:true,qualidade:true}) {
  const dom=new JSDOM('<main id="execution"></main><dialog><div id="fields"></div><p id="error"></p></dialog>');
  const previous=globalThis.document;
  globalThis.document=dom.window.document;
  dom.window.HTMLElement.prototype.scrollIntoView=function(){};
  const calls=[],pending=[],errors=[];
  let modalSave;
  const ctx={
    api:async path=>{assert.equal(path,'/equipe');return [{id:1,nome:'Equipe de teste'},{id:2,nome:'Operador de teste'}];},
    execute:async (...args)=>{calls.push(args);},
    guard:fn=>{const promise=Promise.resolve().then(fn).catch(e=>errors.push(e));pending.push(promise);return promise;},
    modal:(_title,html,save)=>{document.querySelector('#fields').innerHTML=html;modalSave=save;},
    inspecionar:()=>calls.push(['qualidade']),
  };
  const view=createExecution(ctx);
  view.mount(document.querySelector('#execution'),order,permissions,'2026-12-13T10:02:00Z');
  t.after(()=>{view.dispose();dom.window.close();globalThis.document=previous;});
  return {dom,view,calls,errors,order,async settle(){await Promise.all(pending);},save:()=>modalSave(),
    click:selector=>document.querySelector(selector).click(),
    change(selector,value){const input=document.querySelector(selector);if(input.type==='checkbox')input.checked=value;else input.value=value;input.dispatchEvent(new dom.window.Event('change',{bubbles:true}));},
  };
}

test('OP: checklist obrigatório controla conclusão e payload preserva itens opcionais e responsáveis',async t=>{
  const env=environment(t);
  assert.equal(document.querySelector('[data-op-command="Concluir"]').disabled,true);
  env.change('[data-op-check="0"]',true);
  assert.equal(document.querySelector('[data-op-command="Concluir"]').disabled,false);
  env.click('[data-op-command="Concluir"]');await env.settle();
  assert.deepEqual(env.errors,[]);
  assert.equal(env.calls[0][0],'etapa');
  const payload=env.calls[0][1];
  assert.equal(payload.id,66);assert.equal(payload.etapaId,'montagem');
  assert.equal(payload.comando,'Concluir');assert.deepEqual(payload.feitos,[true,false]);
  assert.deepEqual(payload.responsaveis,[1]);assert.equal(payload.segundos,undefined);
});

test('OP: trocar de etapa conserva observações pendentes e respeita sequência',async t=>{
  const env=environment(t);
  env.change('[name="obs"]','Conferir alinhamento antes do próximo processo');
  env.click('.op-step-list [data-op-select="1"]');
  assert.equal(document.querySelector('[data-op-command="Iniciar"]').disabled,true);
  env.click('.op-step-list [data-op-select="0"]');
  assert.equal(document.querySelector('[name="obs"]').value,'Conferir alinhamento antes do próximo processo');
  env.click('[data-op-command="Pausar"]');await env.settle();
  assert.equal(env.calls[0][1].obs,'Conferir alinhamento antes do próximo processo');
  assert.equal(env.calls[0][1].comando,'Pausar');
});

test('OP: configurar roteiro envia novas etapas, checklist, previsão e sequência para API',async t=>{
  const env=environment(t);
  env.click('[data-op-config]');await env.settle();
  env.click('#op-add-stage');
  const card=document.querySelector('[data-config-index="2"]');
  card.querySelector('[data-cfg="name"]').value='Embalagem';
  card.querySelector('[data-cfg="minutes"]').value='15';
  card.querySelector('[data-add-check]').click();
  document.querySelector('[data-config-index="2"] [data-cfg="checkname"]').value='Conferir proteção do produto';
  document.querySelector('#op-sequential').checked=true;
  await env.save();
  assert.equal(env.calls[0][0],'roteiro');
  const body=env.calls[0][1];assert.equal(body.sequencial,true);assert.equal(body.etapas.length,3);
  assert.equal(body.etapas[2].nome,'Embalagem');assert.equal(body.etapas[2].previstoMinutos,15);
  assert.equal(body.etapas[2].checklist[0].nome,'Conferir proteção do produto');
  assert.equal(body.etapas[2].checklist[0].obrigatorio,true);
});

test('OP: permissões de consulta não exibem comandos de alteração ou configuração',t=>{
  environment(t,fixture(),{etapa:false,roteiro:false,qualidade:false});
  assert.equal(document.querySelector('[data-op-config]'),null);
  assert.equal(document.querySelector('[data-op-command]'),null);
  assert.equal(document.querySelector('[data-op-check="0"]').disabled,true);
  assert.equal(document.querySelector('[name="descricao"]').readOnly,true);
});

test('OP: todas etapas concluídas liberam qualidade sem anunciar unidades prontas indevidamente',async t=>{
  const op=fixture();op.status='Em teste';op.etapas.forEach(e=>e.status='Concluída');
  const env=environment(t,op);
  assert.equal(document.querySelector('[role="progressbar"]').getAttribute('aria-valuenow'),'100');
  assert.match(document.querySelector('.op-complete-banner').textContent,/liberado para inspeção/);
  env.click('[data-op-quality]');await env.settle();
  assert.deepEqual(env.calls,[['qualidade']]);assert.equal(op.prontas,0);
});

test('OP: voltar ao mesmo snapshot conserva relógio ativo e não inventa tempo de histórico incompleto',t=>{
  const previous=globalThis.performance;let milliseconds=1000;
  Object.defineProperty(globalThis,'performance',{configurable:true,value:{now:()=>milliseconds}});
  t.after(()=>Object.defineProperty(globalThis,'performance',{configurable:true,value:previous}));
  const op=fixture();op.etapas[0].rodandoDesde='2026-12-13T10:00:00Z';
  const env=environment(t,op);
  milliseconds=11000;env.view.dispose();
  env.view.mount(document.querySelector('#execution'),op,{etapa:true,roteiro:true},'2026-12-13T10:02:00Z');
  assert.equal(document.querySelector('[data-op-total]').textContent,'00:02:10');
  const incomplete=structuredClone(op);incomplete.etapas[0].rodandoDesde=null;incomplete.etapas[0].tempoIncompleto=true;
  env.view.mount(document.querySelector('#execution'),incomplete,{etapa:true,roteiro:true},'2026-12-13T10:02:10Z');
  milliseconds=21000;env.view.dispose();
  env.view.mount(document.querySelector('#execution'),incomplete,{etapa:true,roteiro:true},'2026-12-13T10:02:10Z');
  assert.equal(document.querySelector('[data-op-total]').textContent,'00:02:00');
});

test('OP: evidência do ciclo reprovado não habilita concluir retrabalho sem nova foto',t=>{
  const op=fixture(),step=op.etapas[0];
  step.fotoObrigatoria=true;step.fotoExecucaoValida=false;step.checklist[0].feito=true;
  step.historico.push({comando:'Concluir',em:'2026-12-13T10:10:00Z',foto:101,fotoTipo:'imagem'},
    {comando:'Retrabalho',em:'2026-12-13T10:20:00Z'},
    {comando:'Iniciar',em:'2026-12-13T10:25:00Z'});
  environment(t,op);
  assert.equal(document.querySelector('.op-photo-gallery img').getAttribute('src').includes('101'),true);
  assert.equal(document.querySelector('[data-op-command="Concluir"]').disabled,true);
  assert.match(document.querySelector('.op-validation').textContent,/foto obrigatória/);
});

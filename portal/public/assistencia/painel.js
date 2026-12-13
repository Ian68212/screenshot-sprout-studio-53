import {miniaturaPdf,liberarMiniaturas} from "./documentos.js";
import {conectarCadastros,historicoEquipamento,registrarNaOs} from "./cadastros.js";
import {abrirGaleria} from "./fotos.js";
import {painelFluxo} from "./fluxo.js?v=testes-na-avaliacao-3";
import {linhaTempoSuperior} from "./linha-tempo.js?v=testes-na-avaliacao-7";
const $=id=>document.getElementById(id),base="/colaborador/api/assistencia-tecnica";
const views=["novo","chamados","caixa","garantias","laudos","quadro","agenda","base","integracoes","relatorios"];
const entrada=new URLSearchParams(location.search);
let cat,view,detalhe,editing=null,pagina=1,filtro={},operacao=crypto.randomUUID(),ticket=entrada.get("ticket"),geracao=0;
function el(tag,value,cls){const e=document.createElement(tag);if(value!=null)e.textContent=value;if(cls)e.className=cls;return e;}
function aviso(message){$("aviso").textContent=message||"";}
function handle(fn){return async e=>{e?.preventDefault();try{await fn(e);}catch(error){if($("modal").open)$("modalAviso").textContent=error.message;else aviso(error.message);}};}
async function http(url,method="GET",body){
 const multi=body instanceof FormData;
 const resp=await fetch(url,{method,credentials:"same-origin",cache:"no-store",headers:{Accept:"application/json","X-Portal":"1",...(!multi&&body?{"Content-Type":"application/json"}:{})},body:body?(multi?body:JSON.stringify(body)):undefined});
 const data=await resp.json().catch(()=>({}));if(!resp.ok)throw Error(data.erro||"Falha ao consultar o portal ("+resp.status+").");return data;
}
const api=(path,method,body)=>http(base+path,method,body);
function btn(label,fn,cls){const b=el("button",label,cls);b.type="button";b.onclick=handle(fn);return b;}
function link(label,url){const a=el("a",label,"link");a.href=url;a.target="_blank";a.rel="noopener";return a;}
function options(s,items){s.replaceChildren(...items.map(x=>Array.isArray(x)?new Option(x[1],x[0]):new Option(x,x)));}
function field(parent,key,title,{items,val="",type="text",wide=false,required=false,max}={}){
 const label=el("label",title+(required?" *":""));const input=el(items?"select":type==="area"?"textarea":"input");
 if(items)options(input,items);else if(type!=="area")input.type=type;
 input.name=key;if(val!==null&&val!=="")input.value=val;input.required=required;if(max)input.maxLength=max;
 if(wide)label.className="wide";label.append(input);parent.append(label);return input;
}
function empty(parent,msg){parent.append(el("p",msg,"empty"));}
function date(s){return s?new Date(s).toLocaleString("pt-BR",{dateStyle:"short",timeStyle:"short"}):"—";}
function status(s){const badge=el("span",s,"pill");badge.dataset.stage=s;return badge;}
function situacao(c){const group=el("span",null,"stage-group");group.append(status(c.status));if(c.atrasado)group.append(status("Em atraso"));return group;}
let abaDetalhe="Resumo",pedidoDetalhe=0,selecionado=null,fechado=false;
function marcarSelecao(){for(const item of $("lista").children){if(item.dataset.id){const row=item.querySelector(".lista-item")||item;row.setAttribute("aria-pressed",String(row.classList.toggle("selected",item.dataset.id===String(selecionado))));};}}
function modal(title){$("modalTitulo").textContent=title;$("modalCorpo").replaceChildren();$("modalAviso").textContent="";if(!$("modal").open)$("modal").showModal();return $("modalCorpo");}
function formSubmit(form,label,fn){
 const b=el("button",label,"primary");b.type="submit";form.append(b);
 form.onsubmit=handle(async()=>{b.disabled=true;try{await fn(Object.fromEntries(new FormData(form)));}finally{b.disabled=false;}});
}
async function show(k){
 view=k;for(const v of views)$(v).hidden=v!==k;
 for(const b of $("abas").querySelectorAll("[data-view],[data-tab]"))b.setAttribute("aria-current",String(b.dataset.view===k));
 aviso("");if(k==="novo"){await recentes();}if(k==="chamados")await listar();
 if(["caixa","garantias","laudos"].includes(k))await indice(k);
 if(k==="chamados"&&detalhe)detalhar();if(k==="relatorios")await relatorios();if(k==="quadro")await quadro();if(k==="agenda")await agenda();if(k==="base")await artigos();if(k==="integracoes")await integracoes();
}
async function indice(grupo,pagina=1,termo=""){
 const area=$(grupo+"Resultados"),caixa=grupo==="caixa";
 const args=new URLSearchParams({grupo,pagina,q:termo});
 const r=await api((caixa?"/caixa?":"/documentos?")+args);
 if(view!==grupo)return;
 area.replaceChildren();
 if(grupo==="laudos"){
  const modelos=el("div",null,"documento-cliente");modelos.append(el("strong","Modelos de laudo"),link("Ver prévia de recebimento",base+"/modelos-laudo/recebimento"),link("Ver laudo técnico final",base+"/modelos-laudo/final"));area.append(modelos);
 }
 if(!caixa){
  const f=el("form",null,"buttons"),q=field(f,"q","Pesquisar por empresa, série ou protocolo",{val:termo});
  f.append(el("button","Pesquisar"));f.onsubmit=handle(()=>indice(grupo,1,q.value.trim()));area.append(f);
 }
 if(!r.lista.length)empty(area,caixa?"Nenhuma conversa vinculada. Abra o atendimento na Central e selecione “Protocolar na Assistência Técnica”.":"Nenhum documento encontrado.");
 for(const row of r.lista){
  const item=el("div",null,"record");
  item.append(btn(row.protocolo,()=>abrir(row.id),"entry"),el("strong"," · "+row.empresa));
  if(caixa)item.append(el("p",row.status+" · "+row.mensagens+" mensagens"),el("small","Última mensagem · "+date(row.ultima)));
  else item.append(el("p",[cat.operacoes[row.tipo].nome,row.numero,row.resultado,row.serie].filter(Boolean).join(" · ")),link("Visualizar PDF",base+"/chamados/"+row.id+"/documentos/"+row.registro),link("Baixar PDF",base+"/chamados/"+row.id+"/documentos/"+row.registro+"?baixar=1"));
  area.append(item);
 }
 if(pagina>1)area.append(btn("Página anterior",()=>indice(grupo,pagina-1,termo)));
 if(r.mais)area.append(btn("Próxima página",()=>indice(grupo,pagina+1,termo)));
}
function exibirNovoChamado() {
 const podeAbrir = ticket ? cat.acoes.protocolarConversa : cat.acoes.criar;
 $("abas").querySelector('[data-view="novo"]').hidden = !podeAbrir;
 return podeAbrir;
}
function renderCadastro(c={}){
 exibirNovoChamado();
 const form=$("formChamado");form.replaceChildren();$("formTitle").textContent=editing?"Editar "+editing.protocolo:"Abrir chamado de assistência técnica";
 const groups=[["Origem e prioridade",["origem","motivo","prioridade"]],["Solicitante e empresa",["empresa","documento","solicitante","telefone","email","cargo","fantasia","local","bling"]],["Equipamento",["serie","modelo","fabricante","produto","nota","pedido","compra","instalacao"]],["Ocorrência",["problema","codigo","sintomas","risco","departamento","responsavel","prazo"]]];
 for(const [title,keys] of groups){const fs=el("fieldset"),grid=el("div",null,"fields");fs.append(el("legend",title),grid);form.append(fs);
  for(const key of keys){
   const [label,max,required]=cat.camposChamado[key]||[{origem:"Canal de origem",motivo:"Tipo de solicitação",prioridade:"Prioridade"}[key]];
   field(grid,key,label,{items:({origem:cat.canais,motivo:cat.motivos,prioridade:cat.prioridades})[key],val:c[key]??(key==="prioridade"?"Normal":""),max,required,wide:max>500,type:max>500?"area":["compra","instalacao","prazo"].includes(key)?"date":key==="email"?"email":"text"});
  }
 }
 const aguardarCadastro=conectarCadastros(form,{api,cadastro:c});
 const upload=el("fieldset");upload.append(el("legend","Arquivos do atendimento"));
 const novo=!editing;
 let resposta=null;
 if(novo){
  resposta=field(upload,"clienteEnviouMidia","O cliente enviou foto ou vídeo?",{items:[["","Selecione Sim ou Não"],["sim","Sim"],["nao","Não"]],val:c.clienteEnviouMidia||"",required:true});
 }
 const files=field(upload,"arquivos",novo?"Anexe as fotos ou vídeos enviados pelo cliente (até 15 MB por arquivo)":"Fotos, vídeos, áudios ou PDF (até 15 MB por arquivo)",{type:"file"});
 files.multiple=true;files.accept="image/jpeg,image/png,image/webp,video/mp4,video/webm"+(novo?"":",audio/*,application/pdf");
 const previews=el("div");previews.style.cssText="display:grid;grid-template-columns:repeat(auto-fill,minmax(145px,1fr));gap:10px;margin-top:10px";
 upload.append(previews);let urls=[];
 const liberar=()=>{for(const url of urls)URL.revokeObjectURL(url);urls=[];};
 const observer=new MutationObserver(()=>{if(!upload.isConnected){liberar();observer.disconnect();}});
 function atualizarMidias(){
  liberar();previews.replaceChildren();
  for(const [i,f] of [...files.files].entries()){
   const card=el("div");card.style.cssText="border:1px solid #c5d5e3;border-radius:8px;padding:7px;min-width:0;background:white";
   let visual;
   const imagem=f.type.startsWith("image/"),video=f.type.startsWith("video/");
   if(imagem||video){
    visual=el("canvas");visual.width=320;visual.height=220;visual.setAttribute("role","img");visual.setAttribute("aria-label",f.name);
    const ctx=visual.getContext("2d");
    const mensagem=txt=>{ctx.fillStyle="#e8f0f6";ctx.fillRect(0,0,320,220);ctx.fillStyle="#254b65";ctx.font="15px sans-serif";ctx.textAlign="center";ctx.fillText(txt,160,112);};
    const desenhar=(src,w,h)=>{if(!w||!h)return;const escala=Math.min(320/w,220/h);ctx.fillStyle="#e8f0f6";ctx.fillRect(0,0,320,220);ctx.drawImage(src,(320-w*escala)/2,(220-h*escala)/2,w*escala,h*escala);};
    mensagem("Carregando prévia…");
    if(imagem){
     (async()=>{try{const bitmap=await createImageBitmap(f);try{desenhar(bitmap,bitmap.width,bitmap.height);}finally{bitmap.close();}}catch{
      const reader=new FileReader();reader.onload=()=>{const img=new Image();img.onload=()=>desenhar(img,img.naturalWidth,img.naturalHeight);img.onerror=()=>mensagem("Prévia indisponível");img.src=String(reader.result);};reader.onerror=()=>mensagem("Prévia indisponível");reader.readAsDataURL(f);
     }})();
    }else{
     const player=document.createElement("video");player.preload="auto";player.muted=true;player.playsInline=true;
     const url=URL.createObjectURL(f);urls.push(url);
     player.onloadeddata=()=>{if(player.duration>0&&Number.isFinite(player.duration))player.currentTime=Math.min(.2,player.duration/2);else desenhar(player,player.videoWidth,player.videoHeight);};
     player.onseeked=()=>{desenhar(player,player.videoWidth,player.videoHeight);player.removeAttribute("src");player.load();};
     player.onerror=()=>mensagem("Vídeo anexado");player.src=url;
    }
   }else visual=el("span","Arquivo");
   visual.style.cssText="display:block;width:100%;height:105px;object-fit:contain;background:#e8f0f6;border-radius:5px";
   const nome=el("small",f.name);nome.style.cssText="display:block;overflow-wrap:anywhere;margin:5px 0";
   const remover=btn("Remover",()=>{const dt=new DataTransfer();[...files.files].forEach((x,j)=>{if(j!==i)dt.items.add(x);});files.files=dt.files;atualizarMidias();});
   card.append(visual,el("small",f.type.startsWith("video/")?"Vídeo":f.type.startsWith("image/")?"Foto":"Arquivo"),nome,remover);previews.append(card);
  }
 }
 function alternarMidias(){const mostrar=!novo||resposta.value==="sim";files.parentElement.hidden=!mostrar;files.parentElement.style.display=mostrar?"":"none";previews.hidden=!mostrar;previews.style.display=mostrar?"grid":"none";files.disabled=!mostrar;files.required=novo&&mostrar;if(!mostrar){files.value="";atualizarMidias();}}
 files.onchange=atualizarMidias;if(resposta)resposta.onchange=alternarMidias;
 if(novo||cat.acoes.editar){form.append(upload);observer.observe(form,{childList:true,subtree:true});alternarMidias();}
 const save=el("button",editing?"Salvar alterações":"Abrir chamado e gerar protocolo","primary");save.type="submit";
 const rodape=el("div",null,"formend");rodape.append(save);
 if(!editing&&cat.acoes.criar){
  rodape.append(btn("Salvar rascunho",async()=>{const d=Object.fromEntries(new FormData(form));delete d.arquivos;await api("/rascunho","PUT",d);aviso("Rascunho salvo na sua conta. Arquivos serão anexados ao gerar o protocolo.");}));
  rodape.append(btn("Recuperar rascunho",async()=>{const d=await api("/rascunho");if(!d)throw Error("Nenhum rascunho salvo.");renderCadastro(d);aviso("Rascunho recuperado.");}));
 }if(editing)rodape.append(btn("Cancelar edição",async()=>{editing=null;renderCadastro();await show("chamados");}));form.append(rodape);
 form.onsubmit=handle(async()=>{
  save.disabled=true;try{
   await aguardarCadastro();
   const values=Object.fromEntries(new FormData(form));delete values.arquivos;
   if([...files.files].some(f=>f.size>15*1024*1024))throw Error("O limite por arquivo é 15 MB.");
   let saved;
   if(editing){await api("/chamados/"+editing.id,"PUT",{...values,versao:editing.versao});saved=editing;}
   else {
    if(!["sim","nao"].includes(values.clienteEnviouMidia))throw Error("Informe se o cliente enviou foto ou vídeo.");
    if(values.clienteEnviouMidia==="sim"&&!files.files.length)throw Error("Anexe pelo menos uma foto ou vídeo do cliente.");
    if(files.files.length>8)throw Error("Selecione até 8 fotos ou vídeos por chamado.");
    if([...files.files].some(f=>! /^(image|video)\//.test(f.type)))throw Error("Anexe apenas fotos ou vídeos.");
    const body=new FormData();for(const [k,v] of Object.entries({...values,chave:operacao,ticket:ticket||""}))body.append(k,v??"");
    for(const f of files.files)body.append("midias",f);
    saved=await api("/chamados","POST",body);
   }
   let pendente="";
   try{
    if(editing)for(const f of files.files)await uploadFile(saved.id,f,"Documento","");
    if(ticket)await api("/chamados/"+saved.id+(editing?"/conversas":"/sincronizar"),"POST",{ticket});
   }catch(e){pendente=" Protocolo salvo. Confira anexos e conversa antes de reenviar. "+e.message;}
   editing=null;operacao=crypto.randomUUID();ticket=null;renderCadastro();await abrir(saved.id);await indicadores();aviso(saved.protocolo+" salvo."+pendente);
  }finally{save.disabled=false;}
 });
}
async function uploadFile(id,file,categoria,legenda){const body=new FormData();body.append("arquivo",file);body.append("categoria",categoria);body.append("legenda",legenda);return api("/chamados/"+id+"/anexos","POST",body);}
async function recentes(){const {lista}=await api("/chamados");const area=$("recentes");area.replaceChildren();if(!lista.length)empty(area,"Nenhum chamado registrado.");for(const c of lista.slice(0,5)){const row=el("div",null,"record");row.append(btn(c.protocolo,()=>abrir(c.id),"entry"),el("span"," · "+c.empresa+" · "+c.status));area.append(row);}}
async function indicadores(){
 const m=await api("/indicadores"),area=$("metricas");area.replaceChildren();
 const etapas=Object.fromEntries(m.etapas.map(x=>[x.status,x.total]));
 for(const [nome,total,param] of [["Em aberto",m.abertos,{abertos:"1"}],["Recebidos hoje",m.hoje,{hoje:"1"}],["Em análise",etapas["Em análise técnica"]||0,{status:"Em análise técnica"}],["Em manutenção",etapas["Em manutenção"]||0,{status:"Em manutenção"}],["Em atraso",m.atraso,{atraso:"1"}],["Concluídos",etapas.Concluído||0,{status:"Concluído"}]]){
  const b=btn("",()=>filtrar(param),"kpi");const ix=area.childElementCount,txt=el("span");txt.append(el("strong",total),el("small",nome));const icon=el("i",["▣","✓","∿","⚙","◷","✓"][ix]);icon.setAttribute("aria-hidden","true");b.append(icon,txt);area.append(b);
 }
}
async function filtrar(v){chamadosMarcados.clear();filtro=v;pagina=1;selecionado=null;fechado=false;pedidoDetalhe++;detalhe=null;$("detalhes").hidden=true;$("chamados").classList.remove("com-detalhe");$("filtros").elements.status.value=v.status||"";$("filtros").elements.prioridade.value=v.prioridade||"";$("pesquisa").elements.q.value=v.q||"";await show("chamados");}
const chamadosMarcados=new Set();
function controlesLixeira(rows){
 document.getElementById("at-lixeira-controles")?.remove();
 if(!cat.acoes.excluir)return;
 const bar=el("div",null,"buttons");bar.id="at-lixeira-controles";bar.style.cssText="display:flex;flex-wrap:wrap;gap:5px;padding:8px;align-items:center";
 const todos=el("input");todos.type="checkbox";todos.setAttribute("aria-label","Selecionar chamados desta página");
 const label=el("label");label.style.cssText="display:flex;align-items:center;gap:5px";label.append(todos,el("span","Selecionar página"));
 const excluir=btn("Excluir selecionados",async()=>{
  const ids=[...chamadosMarcados];if(!ids.length)return;
  const area=modal("Mover chamados para a lixeira");area.append(el("p",ids.length+" chamado(s) selecionado(s). Os dados serão preservados."));
  const f=el("form");area.append(f);field(f,"motivo","Motivo da exclusão",{type:"area",required:true,max:1500});
  formSubmit(f,"Confirmar exclusão",async d=>{
   await api("/lixeira/excluir","POST",{ids,motivo:d.motivo});chamadosMarcados.clear();selecionado=null;detalhe=null;pedidoDetalhe++;pagina=1;$("detalhes").hidden=true;$("modal").close();await Promise.all([listar(),indicadores()]);aviso("Chamados movidos para a lixeira.");
  });
 });
 const count=el("small");
 function sync(){count.textContent=chamadosMarcados.size+" selecionado(s)";excluir.disabled=!chamadosMarcados.size;todos.checked=rows.length>0&&rows.every(c=>chamadosMarcados.has(String(c.id)));todos.indeterminate=!todos.checked&&rows.some(c=>chamadosMarcados.has(String(c.id)));for(const cb of $("lista").querySelectorAll("[data-at-check]"))cb.checked=chamadosMarcados.has(cb.dataset.atCheck);}
 todos.onchange=()=>{for(const c of rows){if(todos.checked)chamadosMarcados.add(String(c.id));else chamadosMarcados.delete(String(c.id));}sync();};
 bar.append(label,count,excluir,btn("Histórico",()=>abrirLixeira(true)),btn("Lixeira",()=>abrirLixeira(false)));$("lista").before(bar);sync();return sync;
}
async function abrirLixeira(hist=false,n=1){
 const area=modal(hist?"Histórico de exclusões e restaurações":"Lixeira de chamados");
 const dados=await api("/lixeira"+(hist?"/historico":"")+"?pagina="+n);
 if(!dados.lista.length)empty(area,hist?"Nenhuma movimentação registrada.":"A lixeira está vazia.");
 const ids=new Set();
 for(const c of dados.lista){
  const row=el("div",null,"record");row.append(el("strong",c.protocolo+" · "+c.empresa),el("p",(hist?c.acao:c.status)+" · "+date(hist?c.criado_em:c.excluido_em)+" · "+c.autor),el("small",c.motivo));
  if(!hist){const label=el("label","Selecionar para restaurar ");const cb=el("input");cb.type="checkbox";cb.onchange=()=>cb.checked?ids.add(c.id):ids.delete(c.id);label.append(cb);row.append(label);}
  area.append(row);
 }
 if(!hist&&dados.lista.length)area.append(btn("Restaurar selecionados",async()=>{
  if(!ids.size)throw Error("Selecione os chamados para restaurar.");
  const f=el("form");area.replaceChildren(f);field(f,"motivo","Motivo da restauração",{required:true,max:1500});
  formSubmit(f,"Confirmar restauração",async d=>{await api("/lixeira/restaurar","POST",{ids:[...ids],motivo:d.motivo});$("modal").close();await Promise.all([listar(),indicadores()]);aviso("Chamados restaurados.");});
 }));
 if(n>1)area.append(btn("Anterior",()=>abrirLixeira(hist,n-1)));if(dados.mais)area.append(btn("Próxima",()=>abrirLixeira(hist,n+1)));
}
async function listar(){
 const seq=++geracao,resp=await api("/chamados?"+new URLSearchParams({...filtro,pagina}));if(seq!==geracao||view!=="chamados")return;
 const area=$("lista");const rolagem=area.scrollTop;area.replaceChildren();$("paginas").replaceChildren();
 $("listTitle").textContent="Chamados ("+resp.total+")";
 const sync=controlesLixeira(resp.lista);
 const tamanho=resp.tamanhoPagina||5;
 if(!resp.lista.length){empty(area,"Nenhum chamado encontrado.");if(!selecionado)$("detalhes").hidden=true;return;}
 for(const c of resp.lista){
  const row=btn("",()=>abrir(c.id,true),"lista-item");row.dataset.id=c.id;
  if(c.capa){const img=el("img");img.src=base+"/chamados/"+c.id+"/anexos/"+c.capa+"?miniatura=1";img.alt="";img.loading="lazy";row.append(img);}
  else row.append(el("span","Sem foto","sem-foto"));
  const info=el("span"),lado=el("span",null,"right");
  info.append(el("strong",c.protocolo),el("small",c.empresa),el("small",[c.modelo,c.serie].filter(Boolean).join(" · ")),el("small",date(c.criado_em)));
  lado.append(situacao(c),el("small",c.prioridade));if(c.responsavel)lado.append(el("small",c.responsavel));if(c.prazo)lado.append(el("small","Prazo "+String(c.prazo).slice(0,10).split("-").reverse().join("/")));
  row.append(info,lado);if(cat.acoes.excluir){const wrap=el("div");wrap.style.cssText="display:grid;grid-template-columns:24px minmax(0,1fr);align-items:center;gap:4px;width:100%;min-width:0;padding-left:6px;box-sizing:border-box";const cb=el("input");cb.type="checkbox";cb.style.cssText="width:15px;height:15px;min-width:15px;max-width:15px;margin:0;justify-self:center;flex:none;padding:0";cb.dataset.atCheck=String(c.id);cb.setAttribute("aria-label","Selecionar "+c.protocolo);cb.checked=chamadosMarcados.has(String(c.id));cb.onchange=()=>{if(cb.checked)chamadosMarcados.add(String(c.id));else chamadosMarcados.delete(String(c.id));sync();};row.style.width="100%";row.style.minWidth="0";row.style.maxWidth="100%";row.style.boxSizing="border-box";wrap.dataset.id=c.id;wrap.append(cb,row);area.append(wrap);}else area.append(row);
 }
 function mudar(n){pagina=n;selecionado=null;detalhe=null;fechado=false;pedidoDetalhe++;return listar();}
 if(pagina>1)$("paginas").append(btn("Anterior",()=>mudar(pagina-1)));
 $("paginas").append(el("small","Página "+pagina+" de "+Math.ceil(resp.total/tamanho)));
 if(pagina*tamanho<resp.total)$("paginas").append(btn("Próxima",()=>mudar(pagina+1)));
 area.scrollTop=rolagem;marcarSelecao();if(!selecionado&&!fechado)await abrir(resp.lista[0].id);
}
async function abrir(id,focar=false){
 if(view!=="chamados"){selecionado=id;await show("chamados");}
 const nova=String(selecionado)!==String(id);selecionado=id;fechado=false;
 if(nova)abaDetalhe="Resumo";marcarSelecao();
 const seq=++pedidoDetalhe;
 const res=await api("/chamados/"+id);
 if(seq!==pedidoDetalhe||view!=="chamados")return;
 detalhe=res;detalhar();if(focar&&matchMedia("(max-width:950px)").matches)$("detalhes").scrollIntoView({block:"start"});
}
function operacoesExistentes(c,area){
 const acts=el("div",null,"actions");area.append(acts);acts.append(link("Ordem de Serviço da oficina","/colaborador/oficina/index.html?chamado="+encodeURIComponent(c.id)));
 if(cat.acoes.editar)acts.append(btn("Editar cadastro",async()=>{editing=c;renderCadastro(c.dados);await show("novo");}),btn("Alterar etapa",()=>registro("etapa",c)),btn("Anexar arquivos",()=>anexarModal(c)));
 if(cat.acoes.integrar)acts.append(btn("Criar tarefa",async()=>{const a=modal("Criar tarefa vinculada");const projetos=await api("/projetos");if(!projetos.length){empty(a,"Nenhum projeto disponível.");return;}const f=el("form");a.append(f);field(f,"projeto","Projeto",{items:projetos.map(p=>[p.id,p.nome])});field(f,"titulo","Título",{val:c.protocolo+" · "+c.modelo,required:true,max:160});formSubmit(f,"Criar tarefa",async d=>{await api("/chamados/"+c.id+"/tarefa","POST",d);$("modal").close();await abrir(c.id);});}));
 if(c.serie){
  const hist=el("section",null,"historico-serie");area.append(hist);
  historicoEquipamento(hist,c.serie,{api,abrir:id=>handle(()=>abrir(id))(),atual:c.id,anotar:cat.acoes.integrar?os=>{
   const corpo=modal("Adicionar informação à OS "+os.numero+" do Bling"),f=el("form");corpo.append(f);
   f.append(el("p","O texto será acrescentado às observações internas da OS com o protocolo "+c.protocolo+"."));
   field(f,"nota","Informação para o Bling",{required:true,max:1400,val:"Atendimento vinculado ao protocolo de assistência.",type:"text"});
   formSubmit(f,"Registrar no Bling",async d=>{const msg=await registrarNaOs(http,os,c,d.nota);$("modal").close();aviso(msg);});
  }:null});
  acts.append(link("QR do equipamento",base+"/chamados/"+c.id+"/etiqueta.png"));
 }
 if(cat.acoes.integrar)acts.append(btn("Acesso do cliente",()=>acessoCliente(c)));
 if(c.dados.pedido)acts.append(btn("Consultar pedido original",()=>pedido(c)));
 if(ticket&&cat.acoes.atenderConversa)acts.append(btn("Vincular conversa selecionada",async()=>{await api("/chamados/"+c.id+"/conversas","POST",{ticket});ticket=null;exibirNovoChamado();await abrir(c.id);}));
 const disponiveis=Object.entries(cat.operacoes).filter(([k,def])=>cat.acoes[def.acao||"editar"]&&k!=="satisfacao");
 if(disponiveis.length){const select=el("select");select.setAttribute("aria-label","Operação técnica");options(select,disponiveis.map(([k,d])=>[k,d.nome]));acts.append(select,btn("Registrar",()=>registro(select.value,c),"primary"));}
 if(c.conversas.length){area.append(el("h3","Comunicações"),btn("Consultar conversa e mensagens",()=>mensagens(c)));if(cat.acoes.atenderConversa)area.append(btn("Sincronizar agora",async()=>{await api("/chamados/"+c.id+"/sincronizar","POST",{});await mensagens(c);}));}
}
function historicoDetalhado(c,area){
 for(const r of c.registros){const d=el("details",null,"record"),nome=cat.operacoes[r.tipo]?.nome||({abertura:"Chamado aberto",etapa:"Mudança de etapa",anexo:"Anexo incluído",edicao:"Cadastro atualizado",resposta:"Resposta do cliente"})[r.tipo]||r.tipo;
  d.append(el("summary",[r.numero,nome,date(r.criado_em)].filter(Boolean).join(" · ")),el("small",r.autor));
  const fields=cat.operacoes[r.tipo]?.campos||{};for(const [k,v] of Object.entries(r.dados)){if(typeof v==="string"&&v)d.append(el("p",(fields[k]||k).replace(/\*$/,"")+" · "+v));}
  if(r.dados.cabecalho)d.append(link("Abrir PDF",base+"/chamados/"+c.id+"/documentos/"+r.id));area.append(d);
 }
}
async function registro(tipo,c,novoStatus,modo="consulta"){
 const orcamentoAtual=tipo==="aprovacao"?c.registros.find(r=>r.tipo==="orcamento"):null;
 const anterior=tipo==="aprovacao"?c.registros.find(r=>r.tipo==="aprovacao"&&r.dados.orcamento===orcamentoAtual?.numero):["recebimento","diagnostico"].includes(tipo)?c.registros.find(r=>r.tipo===tipo):null;
 const dadosAnteriores=anterior?.dados||{};
 const somenteLeitura=tipo==="recebimento"&&!!anterior&&modo!=="revisao";
 const opcoesRecebimento=tipo==="recebimento"?await api("/configuracao/recebimento"):null;
 const def=cat.operacoes[tipo],area=modal(tipo==="aprovacao"?"Aprovação do orçamento":tipo==="diagnostico"?"Avaliação técnica":anterior?"Laudo de recebimento · "+anterior.numero:def?.nome||"Alterar etapa"),f=el("form");area.append(f);const chave=crypto.randomUUID();
 if(["recebimento","final"].includes(tipo)){
  const header=el("div",null,"box");header.append(el("strong",c.protocolo+" · "+c.empresa),el("p",[c.modelo,c.serie,c.responsavel,date(c.registros.find(r=>r.tipo==="recebimento")?.criado_em||new Date())].filter(Boolean).join(" · ")));
  if(tipo==="recebimento")header.append(el("p",anterior?"Laudo emitido · "+date(anterior.criado_em)+" · Revisão "+(dadosAnteriores.revisao||1):"Equipamento recebido para análise técnica."));f.append(header);
 }
 if(tipo==="recebimento"){
  f.classList.add("at-recebimento-form");
  if(cat.acoes.configurar&&!somenteLeitura){
   const config=btn("⚙ Configuração",async()=>{
    const atual=await api("/configuracao/recebimento");
    const d=el("dialog");d.style.cssText="width:min(650px,94vw);max-height:85vh;overflow:auto;padding:20px;border:1px solid #a8becf;border-radius:12px";
    const form=el("form");d.append(el("h2","Configuração do laudo de recebimento"),el("p","Uma opção por linha. Outros, descreva está disponível automaticamente."),form);
    for(const [k,label] of [["embalagem","Condição da embalagem"],["estado","Estado físico na chegada"],["avarias","Avarias e sinais de intervenção"],["acessorios","Acessórios, cabos e conexões"],["check","Conferência"]])field(form,k,label,{type:"area",val:atual[k].join("\n"),required:true});
    const msg=el("p");form.append(msg,btn("Cancelar",()=>d.close()));
    formSubmit(form,"Salvar configuração",async dados=>{
     try{const payload=Object.fromEntries(Object.entries(dados).map(([k,v])=>[k,v.split(/\r?\n/).map(x=>x.trim()).filter(Boolean)]));await api("/configuracao/recebimento","PUT",payload);d.close();$("modalAviso").textContent="Configuração salva. As listas foram atualizadas.";for(const k of Object.keys(payload)){const sel=f.elements[k];const v=sel.value;options(sel,[["","Selecione"],...payload[k],...(k==="check"?[]:[["__outros","Outros, descreva"]])]);sel.value=Array.from(sel.options).some(o=>o.value===v)?v:"";sel.dispatchEvent(new Event("change"));}}
     catch(e){msg.textContent=e.message;}
    });
    document.body.append(d);d.addEventListener("close",()=>d.remove(),{once:true});d.showModal();
   });
   config.className="at-recebimento-config";f.append(config);
  }
 }
 if(tipo==="etapa"){field(f,"status","Nova etapa",{items:cat.etapas.filter(x=>x!==c.status),val:novoStatus});field(f,"justificativa","Motivo",{required:true,type:"area",max:1500});}
 else for(const [k,s] of Object.entries(def.campos)){
  const ref=k==="os"?"os":k==="orcamento"?"orcamento":null;
  const nums=ref?[["","Selecione"],...c.registros.filter(x=>x.tipo===ref).map(x=>x.numero)]:null;
  if(opcoesRecebimento?.[k]){
   const original=String(dadosAnteriores[k]||"");const outros=k!=="check"&&original.startsWith("Outros: ");const escolhas=[...opcoesRecebimento[k]];if(original&&!outros&&!escolhas.includes(original))escolhas.push(original);const select=field(f,k,s.replace(/\*$/,""),{items:[["","Selecione"],...escolhas,...(k==="check"?[]:[["__outros","Outros, descreva"]])],val:outros?"__outros":original,required:s.endsWith("*")});
   if(k!=="check"){
    const desc=field(f,k+"Descricao","Descreva — "+s.replace(/\*$/,""),{type:"area",max:1350,val:outros?original.slice(8):""});
    const sync=()=>{const show=select.value==="__outros";desc.parentElement.hidden=!show;desc.parentElement.style.display=show?"":"none";desc.disabled=!show;desc.required=show;};select.onchange=sync;sync();
   }
   continue;
  }
  if(tipo==="aprovacao"&&k==="orcamento"){const select=field(f,k,"Número do orçamento",{items:orcamentoAtual?[[orcamentoAtual.numero,orcamentoAtual.numero]]:[["","Nenhum orçamento registrado"]],val:orcamentoAtual?.numero||"",required:true});continue;}
  field(f,k,s.replace(/\*$/,""),{items:def.opcoes?.[k]||nums,val:dadosAnteriores[k]||"",required:s.endsWith("*"),max:1500,type:["data","validade"].includes(k)?"date":k==="hora"?"time":/servicos|parecer|texto|solucao|observacoes|testes|diagnostico|justificativa|evidencia/.test(k)?"area":"text"});
 }
 let checklist;
 if(tipo==="recebimento"){
  const group=el("details",null,"record");group.append(el("summary","Checklist de inspeção por item"));f.append(group);const rows=[];
  for(const item of cat.itensRecebimento){const salvo=(dadosAnteriores.checklist||[]).find(x=>x.item===item)||{};const row=el("fieldset");row.append(el("legend",item));const result=field(row,"resultadoItem","Condição",{items:["Não verificado","Conforme","Não conforme","Não aplicável"],val:salvo.resultado||"Não verificado"}),obs=field(row,"obsItem","Observação",{max:400,val:salvo.obs||""}),foto=field(row,"fotoItem","Evidência",{items:[["","Sem foto"],...c.anexos.filter(a=>a.mime.startsWith("image/")).map(a=>[a.id,a.legenda||a.nome])],val:salvo.foto||""});group.append(row);rows.push(()=>({item,resultado:result.value,obs:obs.value,foto:foto.value}));}
  checklist=()=>rows.map(fn=>fn());
 }
 // Na avaliação, fotos obrigatórias e vídeo opcional podem ser anexados sem sair do formulário.
 let anexosAvaliacao=null;
 if(tipo==="diagnostico"){
  const box=el("fieldset",null,"at-avaliacao-evidencias");
  box.append(el("legend","Evidências da avaliação técnica"));
  box.append(el("p","Selecione exatamente quatro fotos. Você pode usar fotos já armazenadas ou enviar novas imagens. Vídeo opcional (MP4 ou WebM, até 15 MB)."));
  const photos=el("div",null,"at-avaliacao-fotos");
  box.append(photos);
  const chosen=new Set((dadosAnteriores.fotos||[]).map(Number)),newFotos=[],imagens=c.anexos.filter(a=>["image/jpeg","image/png"].includes(a.mime));
  function addPhoto(a){
   const label=el("label",null,"check"),check=el("input");check.type="checkbox";check.checked=chosen.has(Number(a.id));check.onchange=()=>{
    if(check.checked){if(chosen.size>=4){check.checked=false;aviso("Selecione no máximo quatro fotos.");return;}chosen.add(Number(a.id));}
    else chosen.delete(Number(a.id));updateCount();
   };
   check.value=a.id;const img=el("img");img.src=base+"/chamados/"+c.id+"/anexos/"+a.id+"?miniatura=1";img.alt="";img.loading="lazy";
   label.append(check,img,el("span",a.legenda||a.nome));photos.append(label);
  }
  const count=el("p",null,"at-avaliacao-count");
  function updateCount(){count.textContent="Fotos selecionadas: "+chosen.size+" de 4 obrigatórias";count.dataset.ok=String(chosen.size===4);}
  imagens.forEach(addPhoto);box.append(count);updateCount();
  const novas=field(box,"fotosNovas","Enviar novas fotos (JPG ou PNG)",{type:"file"});
  novas.multiple=true;novas.accept="image/jpeg,image/png";
  const listaVideos=c.anexos.filter(a=>["video/mp4","video/webm"].includes(a.mime));
  const videoSelect=field(box,"videoExistente","Vídeo já armazenado (opcional)",{items:[["","Nenhum vídeo"],...listaVideos.map(a=>[a.id,a.legenda||a.nome])],val:dadosAnteriores.video||""});
  const videoNovo=field(box,"videoNovo","Enviar vídeo opcional (MP4 ou WebM, até 15 MB)",{type:"file"});
  videoNovo.accept="video/mp4,video/webm";
  anexosAvaliacao={chosen,novas,videoSelect,videoNovo,updateCount};
  f.append(box);
 }
 let precos;
 if(tipo==="orcamento"){
  const grid=el("fieldset"),rows=el("div");grid.append(el("legend","Composição do orçamento"),rows);f.append(grid);
  const moeda=k=>Math.round(100*Number(String(k||"0").replace(",",".")));
  function calcular(){
   const itens=[...rows.children].map(row=>({nome:row.querySelector('[name="itemNome"]').value,quantidade:Number(row.querySelector('[name="itemQtd"]').value),unitario:moeda(row.querySelector('[name="itemPreco"]').value)}));
   const valores=Object.fromEntries(["deslocamento","desconto","tributos"].map(k=>[k,moeda(f.elements[k]?.value)]));
   const total=itens.reduce((v,x)=>v+x.quantidade*x.unitario,0)+valores.deslocamento+valores.tributos-valores.desconto;
   f.elements.total.value=(total/100).toFixed(2).replace(".",",");return {itens,...valores};
  }
  function add(){const row=el("div",null,"record fields");field(row,"itemNome","Serviço ou peça",{required:true,max:180});field(row,"itemQtd","Quantidade",{val:1,type:"number",required:true}).min=1;const unit=field(row,"itemPreco","Preço unitário (R$)",{val:"0,00",required:true});unit.pattern="[0-9]+([,.][0-9]{1,2})?";row.append(btn("Remover item",()=>{row.remove();calcular();}));rows.append(row);}
  add();grid.append(btn("Adicionar item",add));for(const [k,n] of [["deslocamento","Deslocamento"],["desconto","Desconto"],["tributos","Tributos informados"]])field(grid,k,n+" (R$)",{val:"0,00"}).pattern="[0-9]+([,.][0-9]{1,2})?";
  f.elements.total.readOnly=true;grid.oninput=calcular;precos=calcular;calcular();
 }
 let fotosRecebimento=null;
 if(tipo==="recebimento"){
  const group=el("fieldset",null,"at-recebimento-fotos");group.append(el("legend","ETR — 4 fotos obrigatórias"),el("p","Fotografias feitas pela equipe Rodrinox na chegada do equipamento. JPG ou PNG, até 15 MB cada."));
  const grid=el("div",null,"at-recebimento-grid");group.append(grid);const slots=[];
  function criarCard(label,i,video=false,opcional=false,salvoId=null){
   const card=el("div",null,"at-recebimento-card");card.append(el("strong",label));
   const canvas=el("canvas");canvas.width=360;canvas.height=240;canvas.setAttribute("aria-label",label);card.append(canvas);const ctx=canvas.getContext("2d");
   const input=field(card,"etr"+i,video?"Selecionar vídeo":"Escolher foto",{type:"file"});input.accept=video?"video/mp4,video/webm":"image/jpeg,image/png";
   const status=el("small",(video||opcional)?"Opcional":"Obrigatória");card.append(status);
   const slot={input,label,id:salvoId?Number(salvoId):null,video};let generation=0,videoUrl=null,player=null;
   function liberar(){if(player){player.removeAttribute("src");player.load();player=null;}if(videoUrl){URL.revokeObjectURL(videoUrl);videoUrl=null;}}
   function vazio(txt=video?"＋ Vídeo":"＋ Foto"){ctx.fillStyle="#e6eef5";ctx.fillRect(0,0,360,240);ctx.fillStyle="#315c79";ctx.font="22px sans-serif";ctx.textAlign="center";ctx.fillText(txt,180,124);}
   function draw(src,w,h){if(!w||!h)return;const scale=Math.min(360/w,240/h);ctx.fillStyle="#e6eef5";ctx.fillRect(0,0,360,240);ctx.drawImage(src,(360-w*scale)/2,(240-h*scale)/2,w*scale,h*scale);}
   vazio();canvas.style.cursor="pointer";canvas.onclick=()=>input.click();
   const abrir=btn("Visualizar vídeo",()=>{const file=input.files[0];if(!file&&!slot.id)return;const d=el("dialog");d.style.cssText="width:min(650px,94vw);padding:12px;border:1px solid #a8becf;border-radius:10px";const v=el("video");v.controls=true;v.playsInline=true;v.style.width="100%";const url=file?URL.createObjectURL(file):base+"/chamados/"+c.id+"/anexos/"+slot.id;v.src=url;d.append(el("h3","Vídeo do recebimento"),v,btn("Fechar",()=>d.close()));document.body.append(d);d.addEventListener("close",()=>{v.pause();v.removeAttribute("src");v.load();if(file)URL.revokeObjectURL(url);d.remove();},{once:true});d.showModal();});abrir.hidden=true;
   input.onchange=async()=>{const seq=++generation;liberar();slot.id=null;vazio();const file=input.files[0];abrir.hidden=!video||!file;if(!file){status.textContent=(video||opcional)?"Opcional":"Obrigatória";return;}status.textContent=file.name;
    if(video){player=el("video");player.preload="auto";player.muted=true;player.playsInline=true;videoUrl=URL.createObjectURL(file);const v=player;v.onloadeddata=()=>{if(seq!==generation)return;draw(v,v.videoWidth,v.videoHeight);};v.onerror=()=>{if(seq===generation)vazio("Vídeo anexado");};v.src=videoUrl;}
    else try{const image=await createImageBitmap(file);try{if(seq===generation)draw(image,image.width,image.height);}finally{image.close();}}catch{if(seq===generation){vazio("Sem prévia");status.textContent="Confira a imagem selecionada.";}}
   };
   const remover=btn("Remover",()=>{generation++;liberar();input.value="";slot.id=null;abrir.hidden=true;vazio();status.textContent=(video||opcional)?"Opcional":"Obrigatória";});card.append(remover);if(video)card.append(abrir);
   const observer=new MutationObserver(()=>{if(!card.isConnected){generation++;liberar();observer.disconnect();}});observer.observe(f,{childList:true,subtree:true});observer.observe($("modalCorpo"),{childList:true});
   if(slot.id){status.textContent="Anexo registrado";if(video){vazio("▶ Vídeo salvo");abrir.hidden=false;}else{const img=new Image();const id=slot.id;img.onload=()=>{if(slot.id===id)draw(img,img.naturalWidth,img.naturalHeight);};img.onerror=()=>vazio("Foto registrada");img.src=base+"/chamados/"+c.id+"/anexos/"+id+"?miniatura=1";}}
   return {card,slot};
  }
  for(let i=0;i<4;i++){const x=criarCard("Foto "+(i+1),i,false,false,dadosAnteriores.fotos?.[i]);slots.push(x.slot);grid.append(x.card);}
  const extras=[],extraGrid=el("div",null,"at-recebimento-grid");let extraSeq=0;
  const extraBox=el("section");extraBox.style.cssText="margin:12px 0;display:grid;gap:6px";extraBox.append(el("strong","Fotografias complementares (opcional)"),el("small","Adicione fotos extras quando necessário. As quatro fotos principais continuam obrigatórias."));
  function adicionarExtra(id=null){if(extras.length>=20)throw Error("Limite de 20 fotos complementares por recebimento.");const x=criarCard("Foto complementar "+(++extraSeq),"Extra"+extraSeq,false,true,id);extras.push(x);x.card.append(btn("Excluir campo",()=>{extras.splice(extras.indexOf(x),1);x.card.remove();}));extraGrid.append(x.card);}
  for(const id of dadosAnteriores.fotosComplementares||[])adicionarExtra(id);
  const addExtra=btn("+ Adicionar mais fotos",()=>adicionarExtra());
  extraBox.append(addExtra,extraGrid);group.append(extraBox);
  const v=criarCard("Vídeo do recebimento (opcional)","Video",true,true,dadosAnteriores.video);v.card.classList.add("at-recebimento-video");group.append(v.card);
  fotosRecebimento=async()=>{
   if(slots.some(x=>!x.input.files.length&&!x.id))throw Error("Anexe as quatro fotografias feitas pela equipe Rodrinox.");
   const complementares=extras.map(x=>x.slot).filter(x=>x.input.files.length||x.id);
   for(const x of [...slots,...complementares]){const file=x.input.files[0];if(file&&(!["image/jpeg","image/png"].includes(file.type)||file.size>15*1024*1024))throw Error("Use fotografias JPG ou PNG de até 15 MB.");}
   const video=v.slot.input.files[0];if(video&&(!["video/mp4","video/webm"].includes(video.type)||video.size>15*1024*1024))throw Error("Use vídeo MP4 ou WebM de até 15 MB.");
   for(const x of [...slots,...complementares])if(!x.id){const result=await uploadFile(c.id,x.input.files[0],"Documento","ETR — "+x.label);x.id=Number(result.id);}
   const ids=slots.map(x=>x.id),fotosComplementares=complementares.map(x=>x.id);if(new Set([...ids,...fotosComplementares]).size!==ids.length+fotosComplementares.length)throw Error("Selecione fotografias diferentes, inclusive nas complementares.");
   if(video&&!v.slot.id){const result=await uploadFile(c.id,video,"Documento","Vídeo do recebimento — Rodrinox");v.slot.id=Number(result.id);}
   const current=await api("/chamados/"+c.id);return {fotos:ids,fotosComplementares,video:v.slot.id||null,versao:current.versao};
  };
  f.append(group);
 }
 if(!["diagnostico","recebimento"].includes(tipo)&&(def&&["LT","OS","OR"].includes(def.sigla)||tipo==="garantia")){
  const imagens=c.anexos.filter(a=>["image/jpeg","image/png"].includes(a.mime));
  if(imagens.length){const group=el("fieldset");group.append(el("legend","Fotografias no documento (até quatro)"));for(const a of imagens){const l=el("label",null,"check"),b=el("input");b.type="checkbox";b.name="foto";b.value=a.id;const im=el("img");im.src=base+"/chamados/"+c.id+"/anexos/"+a.id+"?miniatura=1";im.alt="";im.loading="lazy";l.append(b,im,el("span",a.legenda||a.nome));group.append(l);}f.append(group);}
 }
 function payload(dados){
  const fotos=[...f.querySelectorAll('[name="foto"]:checked')].map(x=>Number(x.value));delete dados.foto;
  if(tipo==="recebimento"){for(const k of ["embalagem","estado","avarias","acessorios"]){if(dados[k]==="__outros")dados[k]="Outros: "+String(dados[k+"Descricao"]||"").trim();delete dados[k+"Descricao"];}for(const k of Object.keys(dados))if(/^etr/.test(k))delete dados[k];}
  return {tipo,dados,fotos,chave,versao:c.versao,...(anterior?{revisaoDe:anterior.id}:{}),...(precos?precos():{}),...(checklist?{checklist:checklist()}:{})};
 }
 if(somenteLeitura){
  for(const input of f.querySelectorAll("input,select,textarea"))input.disabled=true;
  for(const b of f.querySelectorAll("button"))if(b.textContent!=="Visualizar vídeo")b.hidden=true;
  for(const canvas of f.querySelectorAll("canvas")){canvas.onclick=null;canvas.style.cursor="default";}
  const a=link("Visualizar laudo emitido",base+"/chamados/"+c.id+"/documentos/"+anterior.id);f.append(a);
  if(cat.acoes.laudos&& !["Concluído","Cancelado"].includes(c.status))f.append(btn("Revisão",()=>registro(tipo,c,null,"revisao"),"primary"));
  return;
 }
 if(["recebimento","final"].includes(tipo))f.append(btn("Visualizar antes de emitir",async()=>{
  if(!f.reportValidity())return;
  const preview=window.open("about:blank","_blank");
  if(!preview)throw Error("Permita abrir a prévia em outra aba.");preview.opener=null;
  try{
   const body=payload(Object.fromEntries(new FormData(f)));if(fotosRecebimento)Object.assign(body,await fotosRecebimento());
   const resp=await fetch(base+"/chamados/"+c.id+"/previa",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json","X-Portal":"1"},body:JSON.stringify(body)});
   if(!resp.ok)throw Error((await resp.json()).erro||"Falha na prévia.");
   const url=URL.createObjectURL(await resp.blob());preview.location.replace(url);setTimeout(()=>URL.revokeObjectURL(url),120000);
  }catch(e){preview.close();throw e;}
 }));
 formSubmit(f,tipo==="aprovacao"?(anterior?"Salvar alterações":"Salvar aprovação"):tipo==="diagnostico"?(anterior?"Salvar alterações":"Salvar avaliação"):anterior?"Salvar revisão":["recebimento","final"].includes(tipo)?"Emitir laudo":"Confirmar registro",async dados=>{
  const body=payload(dados);
  if(fotosRecebimento)Object.assign(body,await fotosRecebimento());
  if(tipo==="diagnostico"){
   const a=anexosAvaliacao;
   if(a.chosen.size+a.novas.files.length!==4)throw Error("A avaliação exige exatamente quatro fotos.");
   if(a.videoNovo.files.length&&a.videoNovo.files[0].size>15*1024*1024)throw Error("O vídeo deve ter até 15 MB.");
   for(const f of a.novas.files)if(!["image/jpeg","image/png"].includes(f.type)||f.size>15*1024*1024)throw Error("Use fotos JPG ou PNG de até 15 MB cada.");
   const previews=[...a.novas.files];
   for(const file of previews){
    const result=await uploadFile(c.id,file,"Local do defeito","Avaliação técnica");
    a.chosen.add(Number(result.id));
   }
   let video=a.videoSelect.value||null;
   if(a.videoNovo.files.length){
    const file=a.videoNovo.files[0];
    if(!["video/mp4","video/webm"].includes(file.type))throw Error("Use vídeo MP4 ou WebM.");
    const result=await uploadFile(c.id,file,"Documento","Vídeo da avaliação técnica");
    video=Number(result.id);
   }
   if(a.chosen.size!==4)throw Error("Selecione quatro fotos diferentes.");
   body.fotos=[...a.chosen];body.video=video;
   // Anexar arquivo incrementa a versão do chamado. Consulte a versão atual antes do registro.
   const current=await api("/chamados/"+c.id);
   body.versao=current.versao;
  }
  await api("/chamados/"+c.id+"/registros","POST",body);$("modal").close();await abrir(c.id);await Promise.all([indicadores(),listar()]);
 });
}
function anexarModal(c){
 const f=el("form");modal("Anexar ao protocolo "+c.protocolo).append(f);
 field(f,"categoria","Categoria",{items:cat.categoriasFoto});field(f,"legenda","Legenda",{max:400});
 const files=field(f,"arquivos","Selecionar arquivos",{type:"file"});files.multiple=true;
 const camera=field(f,"camera","Fotografar com o celular",{type:"file"});camera.accept="image/*";camera.setAttribute("capture","environment");
 formSubmit(f,"Salvar arquivos",async d=>{const list=[...files.files,...camera.files];if(!list.length)throw Error("Selecione pelo menos um arquivo.");for(const x of list)await uploadFile(c.id,x,d.categoria,d.legenda);$("modal").close();await abrir(c.id);});
}
async function acessoCliente(c){
 const body=modal("Acesso único do cliente · "+c.protocolo);
 const info=await api("/chamados/"+c.id+"/acesso-cliente");
 body.append(el("p","Um único endereço abre o painel do cliente e o laudo consolidado, atualizado automaticamente. O link não muda a cada revisão; revogue-o apenas quando desejar encerrar o acesso."));
 const box=el("section",null,"record"),url="/chamados/"+c.id+"/acesso-cliente";
 box.append(el("h3",info.ativo?"Link único ativo":"Link ainda não criado"));
 const docs=c.registros.filter(r=>["orcamento","garantia"].includes(r.tipo));
 const choices=[];
 if(docs.length){
  const options=el("details");options.append(el("summary","Permissões de documentos comerciais"));
  for(const doc of docs){
   const line=el("label",null,"check"),input=el("input");input.type="checkbox";input.value=doc.id;
   input.checked=(info.documentos||[]).includes(doc.id);
   line.append(input,el("span",(doc.numero||"Documento")+" · "+cat.operacoes[doc.tipo].nome));
   options.append(line);choices.push(input);
  }box.append(options);
 }
 const selected=()=>choices.filter(i=>i.checked).map(i=>Number(i.value));
 async function atualizarLink(){
  const r=await api(url,"POST",{documentos:selected()});
  await acessoCliente(c);
  aviso(r.ativo?"Acesso único disponível. Copie o link e envie ao cliente.":"");
 }
 if(info.ativo){
  const input=field(box,"url","Link permanente do dashboard do cliente",{val:new URL(info.url,location.origin).href});input.readOnly=true;input.onclick=()=>input.select();
  box.append(btn("Copiar link",async()=>{try{await navigator.clipboard.writeText(input.value);$("modalAviso").textContent="Link copiado.";}catch{input.select();$("modalAviso").textContent="Selecione e copie o endereço.";}}));
  box.append(link("Visualizar dashboard do cliente",input.value));
  if(choices.length)box.append(btn("Salvar permissões",atualizarLink));
  box.append(btn("Revogar acesso",async()=>{
   if(!confirm("Revogar o único link deste atendimento? O cliente deixará de acessar o painel."))return;
   await api(url,"DELETE");await acessoCliente(c);aviso("Acesso revogado.");
  }));
 }else box.append(btn("Ativar link único do atendimento",atualizarLink,"primary"));
 body.append(box);
}
async function pedido(c){const body=modal("Pedido "+c.dados.pedido);const result=await http("/colaborador/api/central-pedidos/oficial/pedidos?numero="+encodeURIComponent(c.dados.pedido));const rows=result.itens||result.pedidos||result.rows||[];const match=rows.filter(x=>String(x.numero)===c.dados.pedido);if(!match.length)empty(body,"Pedido não localizado na Central de Pedidos.");for(const x of match)body.append(el("p",[x.numero,x.restaurante,x.status].filter(Boolean).join(" · ")));}
async function mensagens(c){
 const body=modal("Comunicações · "+c.protocolo),rows=await api("/chamados/"+c.id+"/mensagens");
 if(!rows.length)empty(body,"Nenhuma mensagem importada deste atendimento.");
 for(const m of rows){const d=el("div",null,"record");d.append(el("small",[date(m.ocorrido),m.dados.autor].filter(Boolean).join(" · ")),el("p",[m.dados.assunto,m.dados.texto].filter(Boolean).join("\n")));if(m.dados.arquivo)d.append(link(m.dados.nomeArquivo||"Arquivo da conversa","/colaborador/api/atendimento/arquivo/"+encodeURIComponent(m.dados.arquivo)));body.append(d);}
 if(cat.acoes.atenderConversa){const f=el("form");body.append(f);field(f,"contato","Responder na conversa",{items:c.conversas.map(v=>[v.contato,v.ticket])});field(f,"mensagem","Mensagem ao cliente",{required:true,max:2000,type:"area"});
 formSubmit(f,"Enviar ao cliente",async d=>{if(!confirm("Enviar esta mensagem ao cliente pelo DigiSAC?"))return;const autor=await api("/integracoes/atendente");await http("/colaborador/api/atendimento/enviar","POST",{contactId:d.contato,text:d.mensagem,userId:autor.id});f.reset();$("modalAviso").textContent="Envio confirmado pelo DigiSAC.";});}
}
async function quadro(){
 const area=$("kanban");area.replaceChildren();
 let page=1,rows=[],total;do{const batch=await api("/chamados?pagina="+page++);rows.push(...batch.lista);total=batch.total;}while(rows.length<total&&page<=Math.ceil(total/5));
 for(const etapa of cat.etapas){const col=el("div",null,"column");const items=rows.filter(c=>c.status===etapa);col.append(el("h3",etapa+" · "+items.length));
  for(const c of items){const b=btn("",()=>abrir(c.id),"ticket");b.append(el("strong",c.protocolo),el("span",c.empresa),el("small",[c.modelo,c.serie,c.prioridade,c.responsavel].filter(Boolean).join(" · ")),el("span",c.problema));b.draggable=!!cat.acoes.editar;b.ondragstart=e=>e.dataTransfer.setData("text/plain",String(c.id));col.append(b);}
  if(cat.acoes.editar){col.ondragover=e=>e.preventDefault();col.ondrop=handle(async e=>{const id=e.dataTransfer.getData("text/plain");if(!rows.some(c=>String(c.id)===id&&c.status!==etapa))return;const c=await api("/chamados/"+id);registro("etapa",c,etapa);});}area.append(col);
 }
}
async function agenda(){const rows=await api("/agenda?mes="+$("mes").value),area=$("visitas");area.replaceChildren();if(!rows.length)empty(area,"Nenhuma visita agendada neste mês.");for(const r of rows){const d=el("div",null,"record");d.append(btn(r.protocolo,()=>abrir(r.chamado_id),"entry"),el("b"," · "+r.dados.data+" "+r.dados.hora),el("p",[r.empresa,r.dados.tecnico,r.dados.endereco].filter(Boolean).join(" · ")),el("p",r.dados.objetivo));area.append(d);}}
async function artigos(){const rows=await api("/artigos?q="+encodeURIComponent($("procArtigo").elements.q.value)),area=$("artigos");area.replaceChildren();if(!rows.length)empty(area,"Nenhum artigo encontrado.");for(const r of rows){const d=el("details",null,"record");d.append(el("summary",r.titulo),el("small",r.modelo+" · "+r.autor),el("p",r.texto));area.append(d);}}
async function configurarAvisos(){
 const {regras,fila}=await api("/notificacoes"),a=modal("Mensagens automáticas ao cliente"),f=el("form");a.append(f);
 const selecao=field(f,"modelo","Evento",{items:Object.entries(regras).map(([k,r])=>[k,r.nome])});
 const mensagem=field(f,"mensagem","Mensagem",{type:"area",max:1200,required:true});
 const estado=field(f,"estado","Envio automático",{items:[["0","Desativado"],["1","Ativo"]]});
 const pre=el("p",null,"record");f.append(el("small","Campos disponíveis · [nome], [protocolo], [modelo], [serie]"),el("h3","Prévia com dados de exemplo"),pre);
 function preview(){const campos={nome:"Cliente de exemplo",protocolo:"AT-EXEMPLO",modelo:"Modelo de exemplo",serie:"SÉRIE-EXEMPLO"};pre.textContent=mensagem.value.replace(/\[(nome|protocolo|modelo|serie)\]/g,(_,k)=>campos[k]);}
 function carregar(){const regra=regras[selecao.value];mensagem.value=regra.mensagem;estado.value=regra.ativo?"1":"0";preview();}
 carregar();selecao.onchange=carregar;mensagem.oninput=preview;
 formSubmit(f,"Salvar modelo",async()=>{const ativo=estado.value==="1";if(ativo&&!confirm("Ativar o envio deste modelo aos clientes nos próximos eventos?"))return;
  await api("/notificacoes/"+selecao.value,"PUT",{ativo,mensagem:mensagem.value});regras[selecao.value]={...regras[selecao.value],ativo,mensagem:mensagem.value};$("modalAviso").textContent="Modelo salvo.";});
 a.append(el("h3","Últimas notificações"));if(!fila.length)empty(a,"Nenhuma notificação gerada.");for(const x of fila)a.append(el("p",[x.protocolo,regras[x.modelo]?.nome,x.estado,date(x.criado_em)].filter(Boolean).join(" · ")));
}
async function integracoes(){const data=await api("/integracoes"),area=$("conexoes");area.replaceChildren(el("h3","DigiSAC"),el("p","Credenciais no servidor · "+(data.digisac?"Configuradas":"Pendentes")),el("p","Conversas vinculadas · "+data.vinculos.total),el("p","Última sincronização concluída · "+date(data.vinculos.ultima)),el("p","Na Central de Atendimento, abra a conversa e selecione “Protocolar na Assistência Técnica”."));
 if(cat.acoes.configurar){
  area.append(btn("Configurar prazos internos",configurarSla),btn("Modelos de mensagens",configurarAvisos));
  const cfg=await api("/integracoes/digisac");area.append(el("p","Abertura por departamento · "+(cfg.automatico?"Ativa":"Desativada")),el("p","Arquivos aguardando importação · "+cfg.pendentes));
  area.append(btn("Configurar departamento técnico",async()=>{const deps=await api("/integracoes/departamentos"),f=el("form");modal("Abertura automática pelo DigiSAC").append(f);field(f,"departamento","Departamento exclusivo da assistência",{items:[["","Desativada"],...deps.map(d=>[d.id,d.nome])],val:cfg.departamento});formSubmit(f,"Salvar regra",async d=>{await api("/integracoes/digisac","PUT",{departamento:d.departamento,automatico:!!d.departamento});$("modal").close();await integracoes();});}));
 }
 area.append(btn("Indicadores gerenciais",async()=>{const m=await api("/gestao"),a=modal("Indicadores gerenciais");for(const [k,n] of [["porModelo","Por modelo"],["porTecnico","Por técnico"],["porCanal","Por canal"],["decisoes","Decisões de garantia"]]){a.append(el("h3",n));for(const x of m[k])a.append(el("p",(x.nome||"Sem identificação")+" · "+x.total));}a.append(el("p","Tempo médio de resolução · "+(m.tempoResolucaoMinutos==null?"Sem dados":Math.round(m.tempoResolucaoMinutos)+" min")));}));
}
async function inicio(){
 cat=await api("/catalogo");
 options($("filtros").elements.status,[["","Todas as etapas"],...cat.etapas]);options($("filtros").elements.prioridade,[["","Todas as prioridades"],...cat.prioridades]);$("mes").value=new Date().toLocaleDateString("sv-SE").slice(0,7);
 $("exportar").hidden=!cat.acoes.exportar;$("novoArtigo").hidden=!cat.acoes.configurar;
 for(const b of $("abas").querySelectorAll("[data-view],[data-tab]"))b.onclick=handle(async()=>{
  $("abas").querySelector("details").open=false;
  if(b.dataset.tab){if(view!=="chamados")await show("chamados");abaDetalhe=b.dataset.tab;if(!detalhe&&$("lista").querySelector("[data-id]"))await abrir($("lista").firstChild.dataset.id);if(detalhe)detalhar();return;}
  if(b.dataset.view==="novo"){editing=null;renderCadastro();}if(b.dataset.view==="chamados"){abaDetalhe="Resumo";if(detalhe)detalhar();}
  await show(b.dataset.view);
 });
 renderCadastro({solicitante:entrada.get("solicitante")||""});
 $("fechar").onclick=()=>$("modal").close();
 $("pesquisa").onsubmit=handle(()=>filtrar({q:$("pesquisa").elements.q.value.trim()}));
 $("filtros").onsubmit=handle(()=>filtrar({q:$("pesquisa").elements.q.value,...Object.fromEntries(new FormData($("filtros")))}));
 $("limpar").onclick=handle(()=>filtrar({}));$("atualizar").onclick=handle(async()=>{await Promise.all([listar(),indicadores()]);if(detalhe)await abrir(detalhe.id);});
 $("exportar").onclick=()=>{const a=modal("Exportar chamados filtrados");for(const [ext,label] of [["csv","CSV"],["xlsx","Excel"],["pdf","PDF"]])a.append(link(label,base+"/exportar?"+new URLSearchParams({...filtro,formato:ext})));};
 $("mes").onchange=handle(agenda);$("procArtigo").onsubmit=handle(artigos);
 $("novoArtigo").onclick=()=>{const f=el("form");modal("Publicar artigo técnico").append(f);field(f,"titulo","Título",{required:true,max:180});field(f,"modelo","Modelo",{max:160});field(f,"texto","Conteúdo",{required:true,max:12000,type:"area"});formSubmit(f,"Publicar",async d=>{await api("/artigos","POST",d);$("modal").close();await artigos();});};
 await indicadores();await show(ticket&&exibirNovoChamado()?"novo":"chamados");
 if(entrada.get("serie"))await filtrar({serie:entrada.get("serie")});
 if(entrada.get("chamado"))await abrir(entrada.get("chamado"));
 if(ticket){const found=await api("/digisac/"+encodeURIComponent(ticket));if(found){ticket=null;exibirNovoChamado();await abrir(found.id);}else aviso("Conversa selecionada. Abra um chamado ou consulte um protocolo existente para vincular.");}
 setInterval(()=>{if(!document.hidden&&!$("modal").open){indicadores().catch(()=>{});if(view==="chamados")listar().catch(()=>{});}},60000);
}
inicio().catch(e=>aviso(e.message));

async function configurarSla(){
 const cfg=await api("/configuracoes/sla"),area=modal("Prazos internos em horas úteis"),f=el("form");area.append(f);
 field(f,"inicio","Início do expediente",{type:"time",val:cfg.inicio,required:true});field(f,"fim","Fim do expediente",{type:"time",val:cfg.fim,required:true});
 const dias=el("fieldset");dias.append(el("legend","Dias úteis"));for(const [i,n] of ["Domingo","Segunda","Terça","Quarta","Quinta","Sexta","Sábado"].entries()){const l=el("label",null,"check"),b=el("input");b.type="checkbox";b.name="dia";b.value=i;b.checked=cfg.dias.includes(i);l.append(b,el("span",n));dias.append(l);}f.append(dias);
 field(f,"feriados","Feriados (AAAA-MM-DD, separados por vírgula)",{val:cfg.feriados.join(", ")});
 const regras=el("div");f.append(regras);
 function adicionar(r={}){const fs=el("fieldset");fs.dataset.regra="1";fs.append(el("legend","Regra de prazo"));field(fs,"alvo","Prazo",{items:["Primeira resposta","Diagnóstico","Resolução"],val:r.alvo});field(fs,"horas","Horas úteis",{type:"number",val:r.horas||8,required:true});for(const [k,label,list] of [["prioridade","Prioridade",cat.prioridades],["motivo","Tipo de solicitação",cat.motivos],["etapa","Etapa",cat.etapas]])field(fs,k,label,{items:[["","Todas"],...list],val:r[k]});field(fs,"departamento","Departamento",{val:r.departamento||""});fs.append(btn("Remover regra",()=>fs.remove()));regras.append(fs);}
 cfg.regras.forEach(adicionar);f.append(btn("Adicionar regra",()=>adicionar()));
 formSubmit(f,"Salvar calendário e regras",async d=>{const values=[...regras.children].map(fs=>{const r=Object.fromEntries([...fs.querySelectorAll("input,select")].map(x=>[x.name,x.value]));r.horas=Number(r.horas);return r;});await api("/configuracoes/sla","PUT",{inicio:d.inicio,fim:d.fim,dias:[...dias.querySelectorAll("input:checked")].map(x=>Number(x.value)),feriados:d.feriados.split(",").map(x=>x.trim()).filter(Boolean),regras:values});$("modal").close();aviso("Prazos internos atualizados.");});
}

function relatorioTecnico(r){return r.tipo==="recebimento"||r.tipo==="final";}
function nomeRegistro(r){return cat.operacoes[r.tipo]?.nome||({abertura:"Solicitação",etapa:"Alteração de etapa",anexo:"Anexo incluído",edicao:"Cadastro atualizado",envio_laudo:"Envio de laudo",foto_retirada:"Fotografia retirada"})[r.tipo]||r.tipo;}
function secao(area,titulo){
 const node=el("section",null,"box");node.append(el("h3",titulo));area.append(node);return node;
}
function selecionarAba(aba){abaDetalhe=aba;detalhar();}
function detalhar(){
 const c=detalhe,area=$("detalhes");area.hidden=false;liberarMiniaturas(area);area.replaceChildren();$("chamados").classList.add("com-detalhe");
 const bar=el("div",null,"bar"),ops=el("div",null,"buttons");bar.append(el("h2",c.protocolo),situacao(c),ops);
 if(cat.acoes.editar)ops.append(btn("Editar cadastro",async()=>{editing=c;renderCadastro(c.dados);await show("novo");}),btn("Alterar etapa",()=>registro("etapa",c)));
 ops.append(btn("Imprimir",()=>window.print()),btn("Fechar",()=>{pedidoDetalhe++;selecionado=null;fechado=true;detalhe=null;area.hidden=true;$("chamados").classList.remove("com-detalhe");marcarSelecao();}));
 const corpo=el("div",null,"body"),meta=el("div",null,"meta"),tabs=el("div",null,"tabs");area.append(bar,corpo);corpo.append(el("h2",c.empresa),meta,tabs);
 const receb=c.registros.findLast(r=>r.tipo==="recebimento");
 for(const [nome,v] of [["CNPJ / CPF",c.documento],["Unidade",c.dados.local],["Equipamento",c.modelo],["Nº de série",c.serie],["Responsável",c.responsavel],["Fabricante",c.dados.fabricante],["Recebimento",receb&&date(receb.criado_em)],["Prioridade",c.prioridade],["Solicitante",c.dados.solicitante],["Origem",c.dados.origem]]){
  const box=el("div");box.append(el("small",nome),el("strong",v||"—"));meta.append(box);
 }
 for(const botao of $("abas").querySelectorAll("[data-view],[data-tab]")){
  const topico=botao.dataset.tab,atalho=["Equipamentos","Documentos","Fotos e anexos"].includes(abaDetalhe);
  botao.setAttribute("aria-current",String(topico?topico===abaDetalhe:botao.dataset.view==="chamados"&&!atalho));
 }
 const abas=["Resumo","Fluxo de atendimento","Fotos e anexos","Documentos","Histórico","Laudos"];if(cat.acoes.integrar)abas.push("Acesso do cliente");
 for(const aba of abas){const b=btn(aba,()=>selecionarAba(aba));b.setAttribute("aria-pressed",String(aba===abaDetalhe));tabs.append(b);}
 // A linha do tempo aparece imediatamente abaixo do cabeçalho, em todas as guias.
 const abrirTestes=()=>{const a=modal("Avaliação · Testes e checklist");painelFluxo(c,a,{api,btn,modal,refresh:async()=>{$("modal").close();await abrir(c.id);},registrar:tipo=>registro(tipo,c),editar:!!cat.acoes.editar&&!["Concluído","Cancelado"].includes(c.status),somenteTestes:true});};
 const timeline=linhaTempoSuperior(c,corpo,{abrirTestes,
   btn,link,registrar:tipo=>registro(tipo,c),
   abrirOS:()=>{location.href="/colaborador/oficina/index.html?chamado="+encodeURIComponent(c.id);},
   selecionarAba,
   editar:!!cat.acoes.editar,laudos:!!cat.acoes.laudos,orcamentos:!!cat.acoes.orcamentos
 });
 corpo.prepend(corpo.lastElementChild);
 const fotos=c.anexos.filter(a=>a.mime.startsWith("image/")),regs=c.registros.filter(r=>r.dados.cabecalho);
 const arquivos=c.anexos.filter(a=>!a.mime.startsWith("image/"));
 const opcoesGaleria={api,base,modal,el,btn,field,opcoes:cat.categoriasFoto,editar:cat.acoes.editar,excluir:cat.acoes.excluir,drive:cat.acoes.integrar?f=>copiarDrive(c,f):null,refresh:()=>abrir(c.id)};
 function mostrarFotos(box,limite){
  const grid=el("div",null,"gallery");box.append(grid);
  if(!fotos.length)empty(box,"Nenhuma fotografia neste chamado.");
  for(const foto of fotos.slice(0,limite)){
   const im=el("img");im.src=base+"/chamados/"+c.id+"/anexos/"+foto.id+"?miniatura=1";im.alt=foto.legenda||foto.nome;im.loading="lazy";
   const b=btn("",()=>abrirGaleria(c,{...opcoesGaleria,inicial:foto.id}));b.append(im);grid.append(b);
  }
 }
 function mostrarDocs(box,limite,soLaudos=false){
  const items=regs.filter(r=>!soLaudos||relatorioTecnico(r)).map(r=>({nome:nomeRegistro(r)+" · "+(r.numero||""),data:r.criado_em,url:base+"/chamados/"+c.id+"/documentos/"+r.id,pdf:true,r}));
  if(!soLaudos)for(const a of arquivos)items.push({nome:a.nome,data:a.criado_em,url:base+"/chamados/"+c.id+"/anexos/"+a.id,pdf:a.mime==="application/pdf",tipo:a.mime,a});
  items.sort((a,b)=>new Date(b.data)-new Date(a.data));const cards=el("div",null,"docs");box.append(cards);
  if(!items.length)empty(box,"Nenhum documento disponível.");
  for(const d of items.slice(0,limite)){
   const card=el("div",null,"doc"),visual=d.url+(d.a?"?visual=1":"");
   if(d.pdf){const preview=link("Visualizar "+d.nome,visual);preview.className="paper";preview.title=d.nome;
    if(d.r&&relatorioTecnico(d.r)){const img=el("img");img.loading="lazy";img.src=d.url+"/capa.webp";img.alt="Primeira página · "+d.nome;img.onerror=()=>miniaturaPdf(preview,visual);preview.replaceChildren(img);}
    else miniaturaPdf(preview,visual);card.append(preview);}
   card.append(el("strong",d.nome),el("small",(d.pdf?"PDF":d.tipo)+" · "+date(d.data)),link("Visualizar",visual),link("Baixar",d.url+"?baixar=1"));
   if(d.r&&relatorioTecnico(d.r))card.append(link("Abrir HTML",d.url+"?html=1"));
   if(d.a&&cat.acoes.integrar)card.append(btn("Copiar ao Drive",()=>copiarDrive(c,d.a)));
   cards.append(card);
  }
 }
 function emitir(box){
  if(cat.acoes.laudos&&!["Cancelado","Concluído"].includes(c.status))box.append(btn("Emitir prévia de recebimento",()=>registro("recebimento",c),"orange"),btn("Emitir laudo técnico final",()=>registro("final",c)));
 }
 function equipamento(parent){
  const box=secao(parent,"⚙ Informações do equipamento");
  for(const [k,v] of [["Protocolo",c.protocolo],["Cliente",c.empresa],["Equipamento",c.modelo],["Nº de série",c.serie],["Prazo",c.dados.prazo],...Object.entries(c.prazos||{})])if(v){const p=el("p");p.append(el("strong",k+" "),document.createTextNode(v));box.append(p);}
  box.append(situacao(c));return box;
 }
 if(abaDetalhe==="Fluxo de atendimento"){
  painelFluxo(c,corpo,{api,btn,modal,refresh:()=>abrir(c.id),registrar:tipo=>registro(tipo,c),navegarEtapa:indice=>timeline.open(indice),editar:!!cat.acoes.editar});
 }else if(abaDetalhe==="Resumo"){
  const resumo=el("div",null,"summary"),left=el("div"),right=el("div");corpo.append(resumo);resumo.append(left,right);equipamento(left);
  const ocorrencia=secao(left,"▣ Ocorrência relatada pelo cliente");
  const relato=el("p",c.dados?.problema||"Nenhum relato registrado.","at-ocorrencia-relato");
  ocorrencia.append(relato);
  const ult=c.registros[0],atual=secao(left,"▣ Última atualização");atual.append(el("p",ult?[nomeRegistro(ult),date(ult.criado_em),ult.autor].filter(Boolean).join(" · "):date(c.atualizado_em)));
  const gal=secao(right,"▧ Galeria de fotos ("+fotos.length+")");gal.prepend(btn("Ver todas",()=>selecionarAba("Fotos e anexos"),"document-link"));mostrarFotos(gal,4);
  const docs=secao(right,"▤ Documentos ("+(regs.length+arquivos.length)+")");docs.prepend(btn("Ver todos",()=>selecionarAba("Documentos"),"document-link"));mostrarDocs(docs,3);
  if(cat.acoes.integrar)corpo.append(btn("Gerenciar link único do cliente",()=>acessoCliente(c),"orange"));
  const actions=el("div",null,"actions");emitir(actions);if(cat.acoes.integrar)actions.append(btn("Acesso do cliente",()=>selecionarAba("Acesso do cliente")));actions.append(link("Ordem de Serviço", "/colaborador/oficina/index.html?chamado="+c.id));corpo.append(actions);
  corpo.append(btn("Acompanhar fluxo completo e testes",()=>selecionarAba("Fluxo de atendimento"),"orange"));
  const mais=el("details",null,"box");mais.append(el("summary","Mais ações do atendimento"));mais.ontoggle=()=>{if(mais.open&&mais.childElementCount===1)operacoesExistentes(c,mais);};corpo.append(mais);
 }else if(abaDetalhe==="Fotos e anexos"){
  const box=secao(corpo,"Galeria de fotografias"),acoes=el("div",null,"actions");box.append(acoes);
  if(cat.acoes.editar)acoes.append(btn("Anexar fotografias ou documentos",()=>anexarModal(c),"orange"));
  if(fotos.length)acoes.append(btn("Galeria e comparação",()=>abrirGaleria(c,opcoesGaleria)));
  mostrarFotos(box,fotos.length);
 }else if(abaDetalhe==="Documentos"||abaDetalhe==="Laudos"){
  const box=secao(corpo,abaDetalhe==="Laudos"?"Laudos do equipamento":"Documentos do chamado"),actions=el("div",null,"actions");box.append(actions);emitir(actions);
  if(cat.acoes.editar&&abaDetalhe==="Documentos")actions.append(btn("Anexar arquivos",()=>anexarModal(c)));
  mostrarDocs(box,Infinity,abaDetalhe==="Laudos");
  if(cat.acoes.integrar)corpo.append(btn("Gerenciar acesso único do cliente",()=>acessoCliente(c)));
 }else if(abaDetalhe==="Histórico"){
  const box=secao(corpo,"Histórico do atendimento");if(cat.acoes.editar)box.append(btn("Registrar observação",()=>registro("nota",c)));historicoDetalhado(c,box);
 }else if(abaDetalhe==="Equipamentos"){
  equipamento(corpo);operacoesExistentes(c,corpo);
 }else if(abaDetalhe==="Acesso do cliente"&&cat.acoes.integrar){
  const box=secao(corpo,"Atendimento do cliente");box.append(el("p","Mensagens, fotos, documentos e novos chamados desta empresa."),btn("Gerenciar acesso de atendimento",()=>acessoCliente(c)));for(const r of regs.filter(relatorioTecnico))compartilharLaudo(c,r,corpo);
 }
}
async function copiarDrive(c,f){
 await api("/chamados/"+c.id+"/anexos/"+f.id+"/drive","POST",{});aviso("Cópia salva no Google Drive.");
}
function linhaDoTempo(c,parent){
 const box=secao(parent,"Linha do tempo"),linha=el("div",null,"timeline");box.append(linha);
 const marcos=[
  ["Solicitação",["abertura"],["Chamado recebido","Triagem","Identificação pendente","Reaberto"]],
  ["Recebimento",["recebimento"],["Equipamento recebido"]],["Avaliação",["diagnostico","qualidade","fluxo_at"],["Em análise técnica","Em diagnóstico","Em análise de garantia","Em teste de qualidade"]],
  ["Orçamento",["orcamento"],["Aguardando orçamento"]],["Aprovação",["aprovacao"],["Aguardando aprovação"]],
  ["Manutenção",["atividade"],["Manutenção programada","Em manutenção"]],
  ["Conclusão",["final"],["Concluído"]],["Entrega",["expedicao"],["Equipamento expedido"]]
 ];
 for(const [nome,tipos,etapas] of marcos){
  const r=c.registros.find(r=>tipos.includes(r.tipo)||etapas.includes(r.dados.transicao?.status));
  const atual=etapas.includes(c.status);const node=el("div",null,"step "+(atual?"now":r?"done":""));
  node.append(el("i",atual?"●":r?"✓":"·"),el("span",nome));if(r)node.append(el("small",date(r.criado_em)),el("small",r.autor));
  node.setAttribute("aria-label",[nome,atual?"Atual":r?"Registrada":"Pendente"].join(" · "));linha.append(node);
 }
}
function compartilharLaudo(c,r,area){
 const box=el("div",null,"sharebox"),actions=el("div",null,"actions"),gerir=el("details");area.append(box);
 box.append(el("strong","Link do cliente · "+r.numero));
 const caminho="/chamados/"+c.id+"/documentos/"+r.id+"/link";
 if(r.linkLaudo){
  const input=field(box,"linkPublico","Link privativo do laudo",{val:r.linkLaudo});input.readOnly=true;input.onclick=()=>input.select();
  actions.append(btn("Copiar link",async()=>{try{await navigator.clipboard.writeText(input.value);aviso("Link copiado.");}catch{input.select();aviso("Use a opção Copiar do seu navegador.");}}));
  if(cat.acoes.enviarLaudo)actions.append(btn("Enviar por e-mail",()=>emailLaudo(c,r),"orange"));
  actions.append(link("Visualizar como cliente",r.linkLaudo));
 }else box.append(el("p","Este laudo está sem link vigente."));
 box.append(actions,gerir);gerir.append(el("summary","Gerenciar acesso"));
 gerir.append(btn("Gerar novo link",async()=>{
  if(r.linkLaudo&&!confirm("Substituir o link deste laudo?"))return;
  await api(caminho,"POST",{});await abrir(c.id);
 }));
 if(r.linkLaudo)gerir.append(btn("Revogar acesso",async()=>{if(confirm("Revogar o link exclusivo deste laudo?")){await api(caminho,"DELETE");await abrir(c.id);aviso("Link exclusivo revogado.");}}));
}
async function emailLaudo(c,r){
 const area=modal("Enviar laudo por e-mail"),f=el("form"),chave=crypto.randomUUID();
 const {caixas}=await http("/colaborador/api/email-corporativo/minhas");
 if(!area.parentElement.open)return;
 const contas=caixas.filter(x=>x.conectado&&x.pode_enviar);
 if(!contas.length){empty(area,"Conecte uma caixa com permissão de envio no E-mail Corporativo.");return;}
 area.append(f);field(f,"caixa","Remetente",{items:contas.map(x=>[x.id,x.endereco])});
 field(f,"para","Destinatário",{type:"email",required:true,val:c.dados.email||""});
 const assunto=field(f,"assunto","Assunto",{val:"Rodrinoxpro · "+nomeRegistro(r)+" "+r.numero,required:true,max:200});
 const msg=field(f,"mensagem","Mensagem",{type:"area",required:true,max:6000,val:"Prezado cliente,\n\n"+(r.tipo==="recebimento"?"Seu equipamento foi recebido pela Rodrinoxpro e aguarda análise técnica. O laudo de recebimento reúne a identificação do equipamento e os registros feitos na chegada.":"Segue o laudo técnico final do seu equipamento.")+"\n\nAtenciosamente,\nEquipe de Assistência Técnica Rodrinoxpro"});
 field(f,"url","Link privativo",{val:r.linkLaudo}).readOnly=true;
 const check=field(f,"pdf","Anexar PDF oficial",{type:"checkbox"});check.checked=true;
 const preview=secao(f,"Prévia da mensagem"),card=el("div",null,"mail-preview"),logo=el("img");logo.src="/colaborador/assistencia/logo-oficial-laudos.png";logo.alt="Rodrinoxpro";
 const tit=el("strong"),texto=el("p");card.append(logo,el("br"),tit,texto,el("p",c.protocolo+" · "+r.numero),link("Visualizar "+nomeRegistro(r).toLowerCase(),r.linkLaudo));preview.append(card);
 const atualizar=()=>{tit.textContent=assunto.value;texto.textContent=msg.value;};f.oninput=atualizar;atualizar();
 formSubmit(f,"Enviar e-mail",async dados=>{await api("/chamados/"+c.id+"/documentos/"+r.id+"/email","POST",{...dados,pdf:check.checked,chave});$("modal").close();await abrir(c.id);aviso("Envio aceito pelo servidor de e-mail.");});
}
async function relatorios(){
 const r=await api("/indicadores"),area=$("dadosRelatorios");area.replaceChildren(el("p",r.total+" chamados registrados"));
 for(const row of r.etapas)area.append(btn(row.status+" · "+row.total,()=>filtrar({status:row.status})));
 if(cat.acoes.exportar)area.append(btn("Exportar chamados",()=>$("exportar").click()));
}

import {conectarCadastros,historicoEquipamento,registrarNaOs} from "./cadastros.js";
import {abrirGaleria} from "./fotos.js";
const $=id=>document.getElementById(id),base="/colaborador/api/assistencia-tecnica";
const views=["novo","chamados","caixa","garantias","laudos","quadro","agenda","base","integracoes"];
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
function status(s){return el("span",s,"badge "+(s==="Concluído"?"done":s==="Cancelado"?"closed":s.startsWith("Aguardando")?"wait":""));}
function modal(title){$("modalTitulo").textContent=title;$("modalCorpo").replaceChildren();$("modalAviso").textContent="";if(!$("modal").open)$("modal").showModal();return $("modalCorpo");}
function formSubmit(form,label,fn){
 const b=el("button",label,"primary");b.type="submit";form.append(b);
 form.onsubmit=handle(async()=>{b.disabled=true;try{await fn(Object.fromEntries(new FormData(form)));}finally{b.disabled=false;}});
}
async function show(k){
 view=k;for(const v of views)$(v).hidden=v!==k;
 for(const b of $("abas").children)b.setAttribute("aria-current",String(b.dataset.view===k));
 aviso("");if(k==="novo"){await recentes();}if(k==="chamados")await listar();
 if(["caixa","garantias","laudos"].includes(k))await indice(k);
 if(k==="quadro")await quadro();if(k==="agenda")await agenda();if(k==="base")await artigos();if(k==="integracoes")await integracoes();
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
 const files=field(upload,"arquivos","Fotos, vídeos, áudios ou PDF (até 15 MB por arquivo)",{type:"file"});files.multiple=true;files.accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,audio/*,application/pdf";
 if(cat.acoes.editar)form.append(upload);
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
   else saved=await api("/chamados","POST",{...values,chave:operacao,ticket});
   let pendente="";
   try{
    for(const f of files.files)await uploadFile(saved.id,f,"Documento","");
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
  const b=btn("",()=>filtrar(param),"stat");b.append(el("strong",total),el("span",nome));area.append(b);
 }
}
async function filtrar(v){filtro=v;pagina=1;detalhe=null;$("detalhes").hidden=true;$("chamados").classList.remove("com-detalhe");$("filtros").elements.status.value=v.status||"";$("filtros").elements.prioridade.value=v.prioridade||"";$("pesquisa").elements.q.value=v.q||"";await show("chamados");}
async function listar(){
 const seq=++geracao,resp=await api("/chamados?"+new URLSearchParams({...filtro,pagina}));if(seq!==geracao)return;
 const area=$("lista");area.replaceChildren();$("paginas").replaceChildren();
 $("listTitle").textContent="Chamados · "+resp.total;
 if(!resp.lista.length){empty(area,"Nenhum chamado encontrado.");return;}
 const box=el("div",null,"scroll"),table=el("table"),head=table.createTHead().insertRow();
 for(const n of ["Protocolo","Cliente / equipamento","Situação"])head.append(el("th",n));
 const tbody=table.createTBody();
 for(const c of resp.lista){const row=tbody.insertRow();row.insertCell().append(btn(c.protocolo,()=>abrir(c.id),"entry"));const info=row.insertCell();info.append(el("strong",c.empresa),el("br"),el("small",[c.modelo,c.serie].filter(Boolean).join(" · ")));row.insertCell().append(status(c.status));}
 box.append(table);area.append(box);
 if(pagina>1)$("paginas").append(btn("Anterior",async()=>{pagina--;await listar();}));
 $("paginas").append(el("small","Página "+pagina+" de "+Math.ceil(resp.total/50)));
 if(pagina*50<resp.total)$("paginas").append(btn("Próxima",async()=>{pagina++;await listar();}));
}
async function abrir(id){
 if(view!=="chamados")await show("chamados");
 const res=await api("/chamados/"+id);detalhe=res;detalhar();$("detalhes").scrollIntoView({block:"nearest"});
}
function detalhar(){
 const c=detalhe,area=$("detalhes");area.hidden=false;$("chamados").classList.add("com-detalhe");area.replaceChildren();
 const bar=el("div",null,"bar");bar.append(el("h2",c.protocolo),status(c.status),btn("Fechar",()=>{detalhe=null;area.hidden=true;$("chamados").classList.remove("com-detalhe");}));area.append(bar,el("h3",c.empresa));
 const info=el("div",null,"info");for(const [name,v] of [["Solicitante",c.dados.solicitante],["CNPJ / CPF",c.documento],["Equipamento",c.modelo],["Número de série",c.serie||"Pendente"],["Prioridade",c.prioridade],["Responsável",c.responsavel],["Prazo",c.dados.prazo],["Origem",c.dados.origem]]){if(v){const d=el("div");d.append(el("span",name),el("b",v));info.append(d);}}area.append(info,el("p",c.dados.problema));for(const [k,v] of Object.entries(c.prazos||{}))area.append(el("p",k+" · "+v+" (horário de Brasília)"));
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
 const laudos=el("section",null,"laudos-chamado");area.append(laudos);laudos.append(el("h3","Laudos do equipamento"));
 if(cat.acoes.laudos && !["Cancelado","Concluído"].includes(c.status)){
  const comandos=el("div",null,"actions");laudos.append(comandos);
  comandos.append(btn("Emitir prévia de recebimento",()=>registro("recebimento",c)),btn("Emitir laudo técnico final",()=>registro("final",c)));
 }
 const emitidos=c.registros.filter(r=>["recebimento","final"].includes(r.tipo));
 for(const r of emitidos){
  const linha=el("div",null,"documento-cliente"),url=base+"/chamados/"+c.id+"/documentos/"+r.id;
  linha.append(el("strong",[cat.operacoes[r.tipo].nome,r.numero].filter(Boolean).join(" · ")),link("Visualizar PDF",url),link("Baixar PDF",url+"?baixar=1"));laudos.append(linha);
 }
 if(emitidos.length && cat.acoes.integrar)laudos.append(btn("Gerar link dos laudos para o cliente",()=>acessoCliente(c,["recebimento","final"].map(t=>emitidos.find(r=>r.tipo===t)?.id).filter(Boolean))));
 if(!emitidos.length)laudos.append(el("small","Os laudos emitidos ficam disponíveis aqui para visualizar, baixar e liberar ao cliente."));
 const disponiveis=Object.entries(cat.operacoes).filter(([k,def])=>cat.acoes[def.acao||"editar"]&&k!=="satisfacao");
 if(disponiveis.length){const select=el("select");select.setAttribute("aria-label","Operação técnica");options(select,disponiveis.map(([k,d])=>[k,d.nome]));acts.append(select,btn("Registrar",()=>registro(select.value,c),"primary"));}
 if(c.anexos.length){area.append(el("h3","Arquivos e fotografias"));if(c.anexos.some(a=>a.mime.startsWith("image/")))area.append(btn("Galeria e comparação",()=>abrirGaleria(c,{api,base,modal,el,btn,field,opcoes:cat.categoriasFoto,editar:cat.acoes.editar,refresh:()=>abrir(c.id)})));const photos=el("div",null,"photos");for(const f of c.anexos){const fig=el("figure"),url=base+"/chamados/"+c.id+"/anexos/"+f.id;const a=link(f.nome,url);if(f.mime.startsWith("image/")){a.className="";const im=el("img");im.src=url;im.alt=f.legenda||f.nome;a.replaceChildren(im);}fig.append(a,el("figcaption",f.legenda||f.categoria));if(cat.acoes.integrar)fig.append(btn("Copiar ao Drive",async()=>{await api("/chamados/"+c.id+"/anexos/"+f.id+"/drive","POST",{});aviso("Cópia salva no Google Drive.");}));photos.append(fig);}area.append(photos);}
 if(c.conversas.length){area.append(el("h3","Comunicações"),btn("Consultar conversa e mensagens",()=>mensagens(c)));if(cat.acoes.atenderConversa)area.append(btn("Sincronizar agora",async()=>{await api("/chamados/"+c.id+"/sincronizar","POST",{});await mensagens(c);}));}
 area.append(el("h3","Histórico e documentos"));
 for(const r of c.registros){const d=el("details",null,"record"),nome=cat.operacoes[r.tipo]?.nome||({abertura:"Chamado aberto",etapa:"Mudança de etapa",anexo:"Anexo incluído",edicao:"Cadastro atualizado",resposta:"Resposta do cliente"})[r.tipo]||r.tipo;
  d.append(el("summary",[r.numero,nome,date(r.criado_em)].filter(Boolean).join(" · ")),el("small",r.autor));
  const fields=cat.operacoes[r.tipo]?.campos||{};for(const [k,v] of Object.entries(r.dados)){if(typeof v==="string"&&v)d.append(el("p",(fields[k]||k).replace(/\*$/,"")+" · "+v));}
  if(r.dados.cabecalho)d.append(link("Abrir PDF",base+"/chamados/"+c.id+"/documentos/"+r.id));area.append(d);
 }
}
function registro(tipo,c,novoStatus){
 const def=cat.operacoes[tipo],area=modal(def?.nome||"Alterar etapa"),f=el("form");area.append(f);const chave=crypto.randomUUID();
 if(tipo==="etapa"){field(f,"status","Nova etapa",{items:cat.etapas.filter(x=>x!==c.status),val:novoStatus});field(f,"justificativa","Motivo",{required:true,type:"area",max:1500});}
 else for(const [k,s] of Object.entries(def.campos)){
  const ref=k==="os"?"os":k==="orcamento"?"orcamento":null;
  const nums=ref?[["","Selecione"],...c.registros.filter(x=>x.tipo===ref).map(x=>x.numero)]:null;
  field(f,k,s.replace(/\*$/,""),{items:def.opcoes?.[k]||nums,required:s.endsWith("*"),max:1500,type:["data","validade"].includes(k)?"date":k==="hora"?"time":/servicos|parecer|texto|solucao|observacoes|testes|diagnostico|justificativa|evidencia/.test(k)?"area":"text"});
 }
 let checklist;
 if(tipo==="recebimento"){
  const group=el("details",null,"record");group.append(el("summary","Checklist de inspeção por item"));f.append(group);const rows=[];
  for(const item of cat.itensRecebimento){const row=el("fieldset");row.append(el("legend",item));const result=field(row,"resultadoItem","Condição",{items:["Não verificado","Conforme","Não conforme","Não aplicável"]}),obs=field(row,"obsItem","Observação",{max:400}),foto=field(row,"fotoItem","Evidência",{items:[["","Sem foto"],...c.anexos.filter(a=>a.mime.startsWith("image/")).map(a=>[a.id,a.legenda||a.nome])]});group.append(row);rows.push(()=>({item,resultado:result.value,obs:obs.value,foto:foto.value}));}
  checklist=()=>rows.map(fn=>fn());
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
 if(def&&["LT","OS","OR"].includes(def.sigla)||tipo==="garantia"){
  const imagens=c.anexos.filter(a=>["image/jpeg","image/png"].includes(a.mime));
  if(imagens.length){const group=el("fieldset");group.append(el("legend","Fotografias no documento (até quatro)"));for(const a of imagens){const l=el("label",null,"check"),b=el("input");b.type="checkbox";b.name="foto";b.value=a.id;l.append(b,el("span",a.legenda||a.nome));group.append(l);}f.append(group);}
 }
 formSubmit(f,"Confirmar registro",async dados=>{
  const fotos=[...f.querySelectorAll('[name="foto"]:checked')].map(x=>Number(x.value));delete dados.foto;
  await api("/chamados/"+c.id+"/registros","POST",{tipo,dados,fotos,chave,versao:c.versao,...(precos?precos():{}),...(checklist?{checklist:checklist()}:{})});$("modal").close();await abrir(c.id);await Promise.all([indicadores(),listar()]);
 });
}
function anexarModal(c){
 const f=el("form");modal("Anexar ao protocolo "+c.protocolo).append(f);
 field(f,"categoria","Categoria",{items:cat.categoriasFoto});field(f,"legenda","Legenda",{max:400});
 const files=field(f,"arquivos","Selecionar arquivos",{type:"file"});files.multiple=true;
 const camera=field(f,"camera","Fotografar com o celular",{type:"file"});camera.accept="image/*";camera.setAttribute("capture","environment");
 formSubmit(f,"Salvar arquivos",async d=>{const list=[...files.files,...camera.files];if(!list.length)throw Error("Selecione pelo menos um arquivo.");for(const x of list)await uploadFile(c.id,x,d.categoria,d.legenda);$("modal").close();await abrir(c.id);});
}
function acessoCliente(c,selecionados=[]){
 const body=modal("Acesso privativo do cliente");
 function gerador(titulo,descricao,acao,obter){
  const box=el("section"),saida=el("div");
  box.append(el("h3",titulo),el("p",descricao));
  const botao=btn(acao,async()=>{
   botao.disabled=true;
   try{
    const result=await obter();
    saida.replaceChildren();
    const input=field(saida,"url","Link para enviar ao cliente",{val:new URL(result.url,location.origin).href});
    input.readOnly=true;input.select();
    saida.append(btn("Copiar link",async()=>{await navigator.clipboard.writeText(input.value);$("modalAviso").textContent="Link copiado.";}));
   }finally{botao.disabled=false;}
  });
  box.append(botao,saida);body.append(box);return {box,botao,saida};
 }
 const docs=()=>[...servico.box.querySelectorAll("input:checked")].map(x=>Number(x.value));
 const servico=gerador("Atendimento do cliente","Mensagens, fotos, documentos e abertura de outro chamado para esta empresa. Validade de sete dias.","Gerar link de atendimento",()=>api("/chamados/"+c.id+"/acesso-cliente","POST",{documentos:docs()}));
 for(const doc of c.registros.filter(r=>["orcamento","garantia"].includes(r.tipo))){
  const label=el("label",null,"check"),check=el("input");check.type="checkbox";check.value=doc.id;
  label.append(check,el("span","Incluir "+doc.numero+" · "+cat.operacoes[doc.tipo].nome));servico.box.insertBefore(label,servico.botao);
 }
 const laudos=c.registros.filter(r=>["recebimento","final"].includes(r.tipo));
 if(!laudos.length)return;
 const relatorio=gerador("Laudo para consulta","O cliente pode ampliar as fotos e baixar o PDF completo. Gerar outro link substitui apenas o deste laudo. Validade de sete dias.","Gerar link do laudo",()=>api("/chamados/"+c.id+"/documentos/"+select.value+"/link","POST",{}));
 const label=el("label","Selecione o laudo"),select=el("select");
 options(select,laudos.map(r=>[r.id,r.numero+" · "+cat.operacoes[r.tipo].nome]));
 if(selecionados.length)select.value=selecionados[0];
 select.onchange=()=>relatorio.saida.replaceChildren();
 label.append(select);relatorio.box.insertBefore(label,relatorio.botao);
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
 let page=1,rows=[],total;do{const batch=await api("/chamados?pagina="+page++);rows.push(...batch.lista);total=batch.total;}while(rows.length<total&&page<=Math.ceil(total/50));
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
 for(const b of $("abas").children){b.onclick=handle(()=>show(b.dataset.view));}
 renderCadastro({solicitante:entrada.get("solicitante")||""});
 $("fechar").onclick=()=>$("modal").close();
 $("pesquisa").onsubmit=handle(()=>filtrar({q:$("pesquisa").elements.q.value.trim()}));
 $("filtros").onsubmit=handle(()=>filtrar({q:$("pesquisa").elements.q.value,...Object.fromEntries(new FormData($("filtros")))}));
 $("limpar").onclick=handle(()=>filtrar({}));$("atualizar").onclick=handle(async()=>{await Promise.all([listar(),indicadores()]);if(detalhe)await abrir(detalhe.id);});
 $("exportar").onclick=()=>{const a=modal("Exportar chamados filtrados");for(const [ext,label] of [["csv","CSV"],["xlsx","Excel"],["pdf","PDF"]])a.append(link(label,base+"/exportar?"+new URLSearchParams({...filtro,formato:ext})));};
 $("mes").onchange=handle(agenda);$("procArtigo").onsubmit=handle(artigos);
 $("novoArtigo").onclick=()=>{const f=el("form");modal("Publicar artigo técnico").append(f);field(f,"titulo","Título",{required:true,max:180});field(f,"modelo","Modelo",{max:160});field(f,"texto","Conteúdo",{required:true,max:12000,type:"area"});formSubmit(f,"Publicar",async d=>{await api("/artigos","POST",d);$("modal").close();await artigos();});};
 await indicadores();await show(exibirNovoChamado()?"novo":"chamados");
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

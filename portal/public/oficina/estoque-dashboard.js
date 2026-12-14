
const icons={box:'<path d="M12 2 22 7.5v9L12 22 2 16.5v-9L12 2Z M2 7.5 12 13l10-5.5M12 13v9"/>',boxes:'<path d="m12 2 5 3v6l-5 3-5-3V5zM7 11l-5 3v6l5 3 5-3v-6m5-3 5 3v6l-5 3-5-3M7 5l5 3 5-3M12 8v6M2 14l5 3 5-3m0 0 5 3 5-3M7 17v6m10-6v6"/>',gear:'<circle cx="12" cy="12" r="4"/><path d="m10 2 4 0 .7 3 2 .9 2.7-1.5 2.2 3.8-2.2 2v2.7l2.2 2-2.2 3.8-2.7-1.5-2 .9-.7 3h-4l-.7-3-2-.9-2.7 1.5-2.2-3.8 2.2-2v-2.7l-2.2-2 2.2-3.8 2.7 1.5 2-.9z"/>',metal:'<path d="M8 3h8l3 6H5zM4 11h7l3 7H1zM16 11h5l2 7h-9zM1 21h22"/>',drop:'<path d="M12 2c-2 4-8 9-8 13a8 8 0 0 0 16 0c0-4-6-9-8-13Z"/>',helmet:'<path d="M3 16v-3a9 9 0 0 1 18 0v3M9 5v8m6-8v8M2 16h20v4H2z"/>',tools:'<path d="m3 3 5 2 1 4 12 12-2 2L7 11l-4-1zM14 8l5-5 3 3-5 5M9 15l-6 6 2 2 6-6"/>',broom:'<path d="M10 2h4v10H10zM7 12h10l3 8H4zM8 16l-1 4m6-4v4m4-4 1 4"/>',package:'<path d="M12 2 22 7v10l-10 5-10-5V7zM2 7l10 5 10-5M12 12v10M7 4.5l10 5v4"/>',download:'<path d="M12 2v14m-5-5 5 5 5-5M3 16v5h18v-5"/>',arrows:'<path d="M3 7h17l-5-5m5 5-5 5M21 17H4l5-5m-5 5 5 5"/>',plus:'<path d="M12 3v18M3 12h18"/>',refresh:'<path d="M20 8A8 8 0 1 0 20 17M20 3v5h-5"/>',cart:'<path d="M2 3h3l3 12h11l3-9H6"/><circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/>',database:'<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14c0 4 18 4 18 0V5M3 12c0 4 18 4 18 0"/>',history:'<path d="M3 12a9 9 0 1 1 3 7M3 5v7h7m2-6v6l4 2"/>',wrench:'<path d="M21 3a6 6 0 0 1-7 8L5 21a2 2 0 0 1-3-3l10-9a6 6 0 0 1 8-7l-4 4 2 2z"/>',warning:'<path d="M12 2 23 21H1zM12 9v5m0 3v1"/>',x:'<circle cx="12" cy="12" r="10"/><path d="m8 8 8 8m0-8-8 8"/>',bell:'<path d="M5 9a7 7 0 0 1 14 0c0 7 3 7 3 9H2c0-2 3-2 3-9m5 12h4"/>',search:'<circle cx="10" cy="10" r="6.5"/><path d="m15 15 6 6"/>',eye:'<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',more:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',check:'<circle cx="12" cy="12" r="10"/><path d="m7 12 3 3 7-7"/>',chart:'<path d="M3 21h19M5 18V9h4v9M11 18V5h4v13M17 18V2h4v16"/>',building:'<path d="M3 22V8l9-5 9 5v14M1 22h22M7 11h3m4 0h3M7 15h3m4 0h3M10 22v-4h4v4"/>',barcode:'<path d="M3 4v16m3-16v16m4-16v16m4-16v16m2-16v16m5-16v16"/>',user:'<circle cx="12" cy="7" r="4"/><path d="M4 22v-3a8 8 0 0 1 16 0v3z"/>',edit:'<path d="m3 17 14-14 4 4L7 21H3zM14 6l4 4"/>'};const I=n=>`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${icons[n]||icons.box}</svg>`;
const categories=[['Produtos acabados','Equipamentos e produtos destinados à comercialização.','boxes','Máquinas de sorvete, evaporadores completos e kits de segurança.'],['Componentes e peças','Itens usados na montagem ou manutenção.','gear','Cilindros, cubas, motores, compressores e válvulas.'],['Matérias-primas','Materiais transformados na fabricação.','metal','Chapas de inox, barras, tubos e perfis metálicos.'],['Consumíveis industriais','Materiais consumidos no processo produtivo.','drop','Argônio, oxigênio, silicone, óleos, solda, desengraxantes e discos de corte.'],['Equipamentos de proteção – EPI','Proteção individual dos colaboradores.','helmet','Luvas, máscaras, capacetes e protetores auriculares.'],['Ferramentas e acessórios','Itens reutilizáveis das atividades industriais.','tools','Brocas, alicates, chaves e instrumentos de medição.'],['Uso e consumo geral','Materiais de apoio da empresa.','broom','Produtos de limpeza, materiais administrativos e higiene.'],['Embalagens e expedição','Materiais de proteção e transporte.','package','Caixas, pallets, plástico-bolha e filme de proteção.']];
const deps=[];const stages=[];const fmt=n=>n==null?'—':Number(n).toLocaleString('pt-BR',{maximumFractionDigits:2});const money=n=>n==null?'—':Number(n).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));const $=id=>document.getElementById(id);const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,7);const date=()=>new Date().toISOString();const datefmt=s=>new Date(s).toLocaleDateString('pt-BR');const dtfmt=s=>new Date(s).toLocaleString('pt-BR');


let state={items:[],works:[],moves:[],old:[],siglas:[],purchases:[],settings:{days:30,auto:false}};let page=1,pageSize=5,activeKpi='',toastTimer;function save(){throw Error('Operação disponível somente pelo sistema oficial.')}function toast(s){$('toast').textContent=s;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,3500)}function status(m){return m.epiUnlinked?'Sem vínculo':m.stock==null?'Não informado':m.stock<=0?'Sem saldo':m.reserved!=null&&m.reserved===m.stock?'Reservado':m.min!=null&&m.reserved!=null&&m.stock-m.reserved<=m.min?'Estoque baixo':m.min==null?'Saldo positivo':'Normal'}function statusChip(s){let c=s==='Normal'||s==='Recebida'?'green':s==='Sem saldo'?'red':s==='Estoque baixo'||s==='Rascunho'||s==='Aguardando coleta'?'amber':s==='Em execução'?'purple':'blue';return `<span class="chip ${c}">${['Normal','Sem saldo','Estoque baixo'].includes(s)?I(s==='Normal'?'check':s==='Sem saldo'?'x':'warning'):''}${esc(s)}</span>`}function opts(values,first='Todos'){return `<option value="">${first}</option>`+values.map(v=>`<option value="${esc(v[0])}">${esc(v[1])}</option>`).join('')}function setOpts(id,values,first){let el=$(id),v=el.value;el.innerHTML=opts(values,first);if([...el.options].some(o=>o.value===v))el.value=v}
function fillFilters(){setOpts('catFilter',categories.map((x,i)=>[i,x[0]]),'Todas');setOpts('depFilter',deps.map((x,i)=>[i,x]),'Todos');setOpts('supplierFilter',[...new Set(state.items.map(m=>m.supplier).filter(Boolean))].map(x=>[x,x]),'Todos');}
function filtered(){let q=$('query').value.trim().toLowerCase();return state.items.filter(m=>(!q||[m.code,m.name,m.note].join(' ').toLowerCase().includes(q))&&($('catFilter').value===''||String(m.cat)===$('catFilter').value)&&($('depFilter').value===''||String(m.dep)===$('depFilter').value)&&(!$('statusFilter').value||($('statusFilter').value==='Reservado'?m.reserved>0:status(m)===$('statusFilter').value))&&(!$('supplierFilter').value||m.supplier===$('supplierFilter').value))}
function renderRows(){let a=filtered(),total=Math.max(1,Math.ceil(a.length/pageSize));page=Math.min(page,total);let start=(page-1)*pageSize;let rows=a.slice(start,start+pageSize);$('rows').innerHTML=rows.length?rows.map(m=>`<tr><td>${esc(m.code||'–')}</td><td><button class="stock-name" data-act="view" data-id="${m.id}">${esc(m.name)}</button></td><td><span class="chip blue">${esc(categories[m.cat][0])}</span></td><td>${esc(deps[m.dep])}</td><td class="num">${fmt(m.stock)}</td><td class="num">${fmt(m.reserved)}</td><td class="num">${fmt(m.free)}</td><td class="num">${money(m.cost)}</td><td>${statusChip(status(m))}</td><td><div class="rowactions"><button class="iconbtn" data-act="view" data-id="${m.id}" title="Visualizar">${I('eye')}</button><button class="iconbtn" data-act="itemMenu" data-id="${m.id}" title="Mais ações">${I('more')}</button></div></td></tr>`).join(''):'<tr><td colspan="10" class="empty">Nenhum material encontrado.</td></tr>';$('rowCount').textContent=`Mostrando ${rows.length?start+1:0}–${start+rows.length} de ${fmt(a.length)} resultados da consulta`;$('pages').innerHTML=`<button data-act="page" data-id="${page-1}" ${page===1?'disabled':''}>‹</button>`+Array.from({length:total},(_,i)=>i+1).filter(i=>total<=7||i===1||i===total||Math.abs(i-page)<2).map(i=>`<button data-act="page" data-id="${i}" class="${i===page?'active':''}">${i}</button>`).join('')+`<button data-act="page" data-id="${page+1}" ${page===total?'disabled':''}>›</button>`;$('cats').innerHTML=categories.slice(0,8).map((c,i)=>`<button class="cat ${$('catFilter').value===String(i)?'active':''}" data-act="category" data-id="${i}" title="${esc(c[3])}">${I(c[2])}<div><b>${esc(c[0])}</b><small>${esc(c[1])}</small></div><span class="chev">›</span></button>`).join('')}
function alertsData(){let low=state.items.filter(m=>status(m)==='Estoque baixo'),zero=state.items.filter(m=>status(m)==='Sem saldo'),expiry=state.items.filter(m=>m.expiry&&new Date(m.expiry)<=new Date(Date.now()+state.settings.days*86400000)),late=state.works.filter(w=>w.due&&new Date(w.due)<new Date()&&w.stage!=='Entregue');return {low,zero,expiry,late}}
function renderKpis(){let {low,zero,expiry,late}=alertsData(),today=state.moves.filter(m=>m.type==='Entrada'&&datefmt(m.when)===datefmt(date())).length;let data=[['Itens cadastrados',state.items.filter(m=>!m.epiUnlinked).length,'box','#35a9ff','#10466b','#245d84','all'],['Estoque baixo',low.length,'warning','#ff9d31','#493b2b','#6f5639','low'],['Sem saldo',zero.length,'x','#ff526a','#542a37','#754452','zero'],['Entradas hoje',today,'download','#3de193','#0d4645','#28645b','entries'],['Movimentações',state.moves.length,'arrows','#47b5ff','#103b5d','#315a7a','history'],['Alertas',zero.length+low.length+expiry.length+late.length,'bell','#ff9a27','#473c30','#6b543a','alerts']];$('kpis').innerHTML=data.map((r,i)=>`<button class="kpi ${activeKpi===r[6]?'selected':''}" style="--accent:${r[3]};--tint:${r[4]};--edge:${r[5]}" data-act="kpi" data-id="${r[6]}"><div class="kpi-top">${I(r[2])}<div><strong>${fmt(r[1])}</strong><small>${r[0]}</small></div></div><div class="spark"><svg viewBox="0 0 90 24" preserveAspectRatio="none"><path d="M0 20 L10 17 L22 19 L34 10 L45 17 L55 13 L68 15 L80 7 L90 12 V24 H0Z" fill="${r[3]}" opacity=".14"/><path d="M0 20 L10 17 L22 19 L34 10 L45 17 L55 13 L68 15 L80 7 L90 12" stroke="${r[3]}" fill="none" stroke-width="1.6"/></svg><span>↗ Ver detalhes</span></div></button>`).join('')}
function renderWorks(){let q=$('workQuery').value.toLowerCase(),a=state.works.filter(w=>(!q||[w.code,w.plate,w.origin].join(' ').toLowerCase().includes(q))&&(!$('workStage').value||w.stage===$('workStage').value)&&(!$('workOwner').value||w.owner===$('workOwner').value));$('workcards').innerHTML=a.length?a.map(w=>`<button class="workcard" data-act="workview" data-id="${w.id}"><div class="worktop"><span class="oscode">OS ${esc(w.code)}</span>${statusChip(w.stage)}</div><p>${I('building')}Origem: ${esc(w.origin)}</p><p>${I('barcode')}${esc(w.plate)}</p><p>${I('gear')}Etapa: ${esc(w.stage)}</p><p>${I('user')}Responsável: ${esc(w.owner)}</p></button>`).join(''):'<div class="empty">Nenhuma ordem encontrada.</div>';$('oldOrders').textContent=state.old.length?`${state.old.length} ordem(ns) importada(s).`:'Consultar o histórico oficial pelo botão abaixo.'}
function renderSide(){let {low,zero,expiry,late}=alertsData();$('alertCount').textContent=zero.length+low.length+expiry.length+late.length;$('alerts').innerHTML=[[zero.length,'itens sem saldo','#ff5b63','zero'],[low.length,'itens com estoque baixo','#ff8c20','low'],[expiry.length,'itens com validade próxima','#ffc92e','expiry']].map(r=>`<button class="alertline" data-act="alert" data-id="${r[3]}"><span class="dot" style="--dot:${r[2]}"></span><span><b>${r[0]}</b> ${r[1]}</span><span class="spacer"></span>›</button>`).join('');let cutoff=Date.now()-Number($('period').value)*86400000,counts={};state.moves.filter(h=>new Date(h.when)>=cutoff).forEach(h=>{counts[h.item]=(counts[h.item]||0)+Math.abs(h.qty)});let ranked=Object.entries(counts).sort((a,b)=>b[1]-a[1]).slice(0,5);$('ranking').innerHTML=ranked.length?ranked.map(([id,n],i)=>`<div class="rankline" data-act="view" data-id="${id}" style="cursor:pointer"><span class="rank">${i+1}</span><span class="name" title="${esc(state.items.find(m=>m.id===id)?.name||'Item')}">${esc(state.items.find(m=>m.id===id)?.name||'Item')}</span><div class="barbg"><div class="bar" style="width:${100*n/ranked[0][1]}%"></div></div><b>${fmt(n)}</b></div>`).join(''):'<div class="empty">Sem movimentações no período.</div>';$('entries').innerHTML=state.moves.filter(h=>h.type==='Entrada').slice(0,5).map(h=>`<div class="entryline"><time>${datefmt(h.when)}</time><span class="name">${esc(h.name)}</span><span class="chip green">+${fmt(h.qty)} ${esc(h.unit)}</span></div>`).join('')||'<div class="empty">Nenhuma entrada.</div>';let vals=deps.map((d,i)=>state.items.filter(m=>!m.epiUnlinked&&m.dep===i).length),total=state.items.filter(m=>!m.epiUnlinked).length,colors=['#087bc9','#36b7e9','#f88d13','#9aabb9'],pos=0;let grad=vals.map((v,i)=>{let start=pos;pos+=total?100*v/total:0;return `${colors[i%colors.length]} ${start}% ${pos}%`});$('donut').style.background=total?`conic-gradient(${grad.join(',')})`:'#d5e1e9';$('donutTotal').textContent=fmt(total);$('legend').innerHTML=deps.map((d,i)=>vals[i]?`<button data-act="dep" data-id="${i}"><span class="dot" style="--dot:${colors[i%colors.length]}"></span>${esc(d)}<b>${fmt(vals[i])} (${total?fmt(100*vals[i]/total):0}%)</b></button>`:'').join('')}
function render(){fillFilters();renderRows();renderKpis();renderSide()}function clearFilters(){['query','catFilter','depFilter','statusFilter','supplierFilter'].forEach(id=>$(id).value='');page=1;activeKpi=''}function apply(){page=1;renderRows();renderKpis()}function openModal(title,body){$('modalTitle').textContent=title;$('modalBody').innerHTML=body;if(!$('modal').open)$('modal').showModal()}function close(){if($('modal').open)$('modal').close()}const field=(label,name,value='',type='text',extra='')=>`<label class="field"><span>${label}</span><input name="${name}" type="${type}" value="${esc(value)}" ${extra}></label>`;const sel=(label,name,values,value='')=>`<label class="field"><span>${label}</span><select name="${name}" required>${values.map(([v,t])=>`<option value="${esc(v)}" ${String(v)===String(value)?'selected':''}>${esc(t)}</option>`).join('')}</select></label>`;const area=(label,name,value='')=>`<label class="field wide"><span>${label}</span><textarea name="${name}" rows="3">${esc(value)}</textarea></label>`;function form(kind,content,label='Salvar',id=''){return `<form data-kind="${kind}" data-id="${esc(id)}"><div class="formgrid">${content}</div><div class="formactions"><button type="button" data-act="close">Cancelar</button><button class="primary" type="submit">${label}</button></div></form>`}function itemForm(id){let m=state.items.find(x=>x.id===id)||{code:'',name:'',cat:0,dep:0,stock:0,reserved:0,min:0,cost:0,unit:'UN',supplier:'',expiry:'',note:''};openModal(id?'Editar material':'Cadastrar material',form('item',field('Código','code',m.code)+field('Produto / descrição','name',m.name,'text','required')+sel('Categoria','cat',categories.map((c,i)=>[i,c[0]]),m.cat)+sel('Depósito','dep',deps.map((d,i)=>[i,d]),m.dep)+field('Estoque atual','stock',m.stock,'number','required min="0" step="any"')+field('Reservado','reserved',m.reserved,'number','required min="0" step="any"')+field('Saldo mínimo','min',m.min,'number','required min="0" step="any"')+field('Custo médio (R$)','cost',m.cost,'number','required min="0" step=".01"')+field('Unidade','unit',m.unit,'text','required')+field('Fornecedor','supplier',m.supplier)+field('Validade (opcional)','expiry',m.expiry,'date')+area('Observações','note',m.note),'Salvar material',id||''))}
function listAlert(k){let data=alertsData(),a=data[k];if(k==='low'||k==='zero'){clearFilters();$('statusFilter').value=k==='low'?'Estoque baixo':'Sem saldo';apply();close();$('balances').scrollIntoView({behavior:'smooth',block:'nearest'});return}openModal(k==='expiry'?'Validades próximas':'Ordens atrasadas',`<div class="modal-list">${a.map(x=>`<div><span>${esc(x.name||x.code)} • ${esc(x.expiry||x.due)}</span><button data-act="${k==='expiry'?'view':'workview'}" data-id="${x.id}">Visualizar</button></div>`).join('')||'<div>Nenhum alerta nessa categoria.</div>'}</div>`)}function allAlerts(){let a=alertsData();openModal('Alertas críticos',`<div class="modal-list">${[['zero','Itens sem saldo'],['low','Estoque baixo'],['expiry','Validade próxima'],['late','Ordens atrasadas']].map(([k,t])=>`<div><b>${t} (${a[k].length})</b><button data-act="alert" data-id="${k}">Ver detalhes</button></div>`).join('')}</div>`)}
function csv(rows,name){let s='\ufeff'+rows.map(r=>r.map(v=>'"'+String(v??'').replace(/"/g,'""')+'"').join(';')).join('\r\n');let url=URL.createObjectURL(new Blob([s],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('Arquivo exportado.')}function onAct(act,id){switch(act){case 'category':{const selected=$('catFilter').value===id?'':id;clearFilters();$('catFilter').value=selected;apply();break;}case 'dep':$('depFilter').value=$('depFilter').value===id?'':id;apply();break;case 'page':page=Number(id);renderRows();break;case 'workshop':$('workshop').scrollIntoView({behavior:'smooth',block:'center'});break;case 'close':close();break;}}
categories.push(['Não classificado','Cadastro sem categoria vinculada.','box','']);
const ROOT='/colaborador/api/oficina';
let access=null,industrial=null,loading=false;
const note=s=>$('officialStatus').textContent=s;
const numberBR=v=>{if(v==null||v==='')return null;const n=typeof v==='number'?v:Number(String(v).trim().replace(/\.(?=\d{3}(?:\.|,|$))/g,'').replace(',','.'));return Number.isFinite(n)?n:null};
async function request(path){const r=await fetch(ROOT+path,{credentials:'same-origin',cache:'no-store',headers:{'Accept':'application/json','X-Portal':'1'}});if(!r.ok)throw Error(r.status===401?'Sessão expirada. Entre novamente no portal.':'Consulta indisponível ('+r.status+').');return r.json()}
function legacy(action='',id=''){const u=new URL('/colaborador/oficina/index.html',location.origin);u.searchParams.set('modulo','estoque-local');u.searchParams.set('classic','1');if(action)u.searchParams.set('painelAcao',action);if(id)u.searchParams.set('os',id);openModal('Operação no sistema oficial','<p class="note">Este formulário utiliza os registros e permissões já existentes no portal.</p>');const frame=document.createElement('iframe');frame.className='official-frame';frame.title='Operação oficial';frame.src=u.href;$('modalBody').append(frame)}
function industrialPage(){
 const panel=$('industrialInside'), frame=$('industrialFrame');
 $('stockOverview').hidden=true;panel.hidden=false;
 for(const button of document.querySelectorAll('.nav button'))button.classList.toggle('active',button.dataset.act==='industrial');
 if(!frame.getAttribute('src'))frame.src='/colaborador/industrial/index.html?contexto=estoque#Materiais';
}
function voltarEstoque(){
 $('industrialInside').hidden=true;$('stockOverview').hidden=false;
 const frame=$('industrialFrame');frame.removeAttribute('src');
 for(const button of document.querySelectorAll('.nav button'))button.classList.toggle('active',button.dataset.act==='industrial'?false:button.dataset.act==='epi');
 refresh();
}
function addDep(v){v=String(v||'Não informado');let i=deps.indexOf(v);if(i<0)i=deps.push(v)-1;return i}
const standardName=s=>String(s||'').normalize('NFKC').replace(/[—–]/g,'-').toLocaleLowerCase('pt-BR').trim();
const fromScaled=v=>v==null?null:Number(v)/10000;
function actualItem(x,m,epis=[]){
 const cat=industrial?.categorias?.[m?.categoria]?.nome;
 let ci=categories.findIndex(c=>standardName(c[0])===standardName(cat));
 if(epis.length)ci=4;
 const stock=m?fromScaled(m.fisico):numberBR(x.saldo),free=m?fromScaled(m.livre):numberBR(x.livre);
 return {id:String(x.id),code:m?.codigo||x.codigo||'',name:m?.nome||x.nome||'Sem descrição',cat:ci<0?8:ci,dep:addDep(m?.deposito||x.deposito),stock,reserved:stock!=null&&free!=null?Math.max(0,stock-free):null,free,min:fromScaled(m?.minimo),cost:m?.custo==null?null:Number(m.custo)/100,unit:m?.unidade||epis[0]?.unidade||'',supplier:'',expiry:'',note:epis.map(e=>[e.nome,e.ca?'CA '+e.ca:'',e.situacao].filter(Boolean).join(' · ')).join(' | ')};
}
function mergeStock(raw,projection){
 industrial=projection;
 const materials=new Map((projection?.itens||[]).map(m=>[String(m.id),m]));
 const groups=new Map(),unlinked=[];
 for(const epi of projection?.epis||[]){
  if(!epi.estoque){unlinked.push(epi);continue}
  const id=String(epi.estoque);
  if(!groups.has(id))groups.set(id,[]);
  groups.get(id).push(epi);
 }
 const saldos=new Map(raw.map(x=>[String(x.id),x]));
 for(const [id,m] of materials)if(!saldos.has(id))saldos.set(id,{id,codigo:m.codigo,nome:m.nome,deposito:m.deposito});
 for(const [id,es] of groups)if(!saldos.has(id)){
  const e=es[0];saldos.set(id,{id,codigo:e.codigo,nome:e.nome,deposito:e.deposito,saldo:fromScaled(e.fisico),livre:fromScaled(e.livre)});
 }
 const items=[...saldos].map(([id,x])=>{
   const es=groups.get(id)||[],m=materials.get(id), item=actualItem(x,m,es);
   if(es.length&&!m){const e=es.find(e=>e.fisico!=null)||es[0];item.cost=e.custo==null?null:Number(e.custo)/100;if(e.fisico!=null){item.stock=fromScaled(e.fisico);item.free=fromScaled(e.livre);item.reserved=item.free==null?null:Math.max(0,item.stock-item.free);}}
   if(es.length&&es.every(e=>e.fisico==null))item.note+=' · Conferir vínculo/unidade no catálogo SST';
   return item;
 });
 for(const e of unlinked)items.push({id:'epi-'+Number(e.epiId),code:'',name:e.nome||'EPI',cat:4,dep:addDep('Sem vínculo de estoque'),stock:null,reserved:null,free:null,min:null,cost:null,unit:e.unidade||'',supplier:'',expiry:'',note:[e.ca?'CA '+e.ca:'',e.situacao||'Sem vínculo de estoque',e.ativo?'':'Inativo'].filter(Boolean).join(' · '),epiUnlinked:true});
 return items.sort((a,b)=>a.name.localeCompare(b.name,'pt-BR',{sensitivity:'base'})||a.id.localeCompare(b.id));
}
async function readAll(){
 let cursor=0,raw=[];
 for(;;){
  const p=await request('/estoque-saldos?cursor='+cursor);
  if(!Array.isArray(p.itens))throw Error('Resposta de estoque inválida.');
  raw.push(...p.itens);
  if(p.proximo==null)return raw;
  if(!Number.isSafeInteger(p.proximo)||p.proximo<=cursor)throw Error('Paginação de estoque inválida.');
  cursor=p.proximo;
 }
}
function loadMaterials(){page=1;apply();}
const baseKpis=renderKpis,baseSide=renderSide;
renderKpis=function(){baseKpis();const cards=$('kpis').querySelectorAll('.kpi');[3,4].forEach(i=>{cards[i]?.querySelector('strong')&&(cards[i].querySelector('strong').textContent='—')});if(cards[0])cards[0].querySelector('small').textContent='Saldos cadastrados';if(cards[1]){cards[1].querySelector('small').textContent='Baixo (com mínimo)';if(!state.items.some(m=>m.min!=null))cards[1].querySelector('strong').textContent='—';}if(cards[5])cards[5].querySelector('small').textContent='Alertas na consulta';};
renderSide=function(){baseSide();$('ranking').innerHTML='<div class="empty">Histórico de movimentações não integrado a este painel. Consulte o estoque industrial.</div>';$('entries').innerHTML='<div class="empty">Consulte as entradas no estoque industrial oficial.</div>';const alerts=$('alerts').querySelectorAll('b');if(alerts[1]&&!state.items.some(m=>m.min!=null))alerts[1].textContent='—';if(alerts[2])alerts[2].textContent='—';};

const canMove=()=>industrial?.movimentar===true;
let formSerial=0;const initialStockForms=new WeakMap();
const canEditItem=m=>canMove()&&!m?.epiUnlinked;
const stockTabs=[
 ['Identificação',[['formato','Formato'],['tipo','Tipo'],['situacao','Situação'],['precoVenda','Preço de venda (R$)'],['condicao','Condição']]],
 ['Características',[['marca','Marca'],['producao','Produção'],['validade','Data de validade'],['freteGratis','Frete grátis'],['pesoLiquido','Peso líquido'],['pesoBruto','Peso bruto'],['largura','Largura'],['altura','Altura'],['profundidade','Profundidade'],['volumes','Volumes'],['itensCaixa','Itens por caixa'],['unidadeMedida','Unidade de medida'],['gtin','GTIN/EAN'],['gtinTrib','GTIN/EAN tributário'],['dun','Código DUN e quantidade (um por linha)','area'],['listasPreco','Listas de preço: nome, tipo, preço e regra (uma por linha)','area'],['descricaoCurta','Descrição curta','area'],['descricaoComplementar','Descrição complementar','area'],['link','Link externo'],['video','Vídeo'],['observacoes','Observações','area'],['tags','Tags']]],
 ['Imagens',[['imagens','Links ou referências de imagens (um por linha)','area']]],
 ['Estoque',[['maximo','Estoque máximo'],['crossdocking','Crossdocking'],['controleLote','Controle de lote']]],
 ['Fornecedores',[['fornecedores','Fornecedores: nome, código, custo e observações (um por linha)','area']]],
 ['Tributação',[['origem','Origem fiscal (0 a 8)'],['ncm','NCM'],['cest','CEST'],['atividadeSimples','Atividade do Simples Nacional'],['tipoItem','Tipo do item'],['tributos','% Tributos'],['grupo','Grupo de produtos'],['icmsBase','Valor base ICMS ST – retenção'],['icmsRetencao','Valor ICMS ST para retenção'],['icmsProprio','Valor ICMS próprio do substituto'],['tipi','Código exceção da TIPI'],['pis','Valor PIS fixo'],['cofins','Valor COFINS fixo'],['infoFiscal','Informações adicionais da nota fiscal','area']]]
];
function stockField(label,name,value='',type='text',extra=''){
 return type==='area'?area(label,name,value):field(label,name,value,type,extra);
}
function tabsMarkup(sections){return '<div class="stock-tabs" role="tablist">'+sections.map((t,i)=>'<button type="button" data-act="stockTab" data-id="'+i+'" class="'+(i===0?'active':'')+'" role="tab" aria-selected="'+(i===0)+'">'+esc(t[0])+'</button>').join('')+'</div>'+sections.map((t,i)=>'<section class="stock-tab" data-section="'+i+'" '+(i?'hidden':'')+'>'+t[1]+'</section>').join('');}
function selectStockTab(i){$('modalBody').querySelectorAll('[data-section]').forEach(x=>x.hidden=x.dataset.section!==i);$('modalBody').querySelectorAll('[data-act="stockTab"]').forEach(x=>{x.classList.toggle('active',x.dataset.id===i);x.setAttribute('aria-selected',String(x.dataset.id===i));});}
async function stockData(id){
 if(!canMove())throw Error('Seu perfil não possui permissão para movimentar ou editar estoque.');
 return request('/industrial/estoque-ficha/'+encodeURIComponent(id));
}
function showStockError(e){const box=$('modalBody').querySelector('.stock-error');if(box)box.textContent=e.message;else toast(e.message);}
async function productForm(id){
 if(!canMove()){toast('Sem permissão para cadastrar ou editar estoque.');return;}
 const m=state.items.find(x=>x.id===id);if(m?.epiUnlinked){legacy('epi');return;}
 const token=++formSerial;
 openModal(id?'Editar produto ou material':'Novo produto ou material','<p>Consultando cadastro oficial…</p>');
 try{
 const d=id?await stockData(id):{versao:industrial.versao,ficha:{},categorias:industrial.categorias,material:null};
 if(token!==formSerial||!$('modal').open)return;
 const f=d.ficha||{},mat=d.material||{},cats=Object.values(d.categorias||{}).filter(x=>x.ativo||x.id===mat.categoria);
 const category=mat.categoria??(m?.cat===4?5:0);
 const catOptions=[['0','Sem categoria'],...cats.map(x=>[x.id,x.nome])];
 const subOptions=[['0','Sem subcategoria'],...(cats.find(x=>x.id===Number(category))?.subs||[]).filter(x=>x.ativo||x.id===mat.subcategoria).map(x=>[x.id,x.nome])];
 const locked=id?'readonly':'required';
 const identity=stockField('Nome / descrição *','nome',d.nome||'','text','required maxlength="140"')+stockField('Código (SKU) *','codigo',d.codigo||'','text',locked)+stockField('Unidade base *','unidade',d.unidade||'','text',locked)+stockField('Depósito *','deposito',d.deposito||'Almoxarifado','text',locked)+(!id?stockField('Custo por unidade (R$)','custo','0','text','required'):stockField('Custo atual (R$)','custo',d.custo==null?'':d.custo/100,'text','readonly'));
 let sections=stockTabs.map(([title,fields],i)=>{
  let body=fields.map(([key,label,type])=>stockField(label,'f_'+key,f[key]??'',type||'text')).join('');
  if(i===0)body=identity+body;
  if(i===2)body+='<label class="field wide"><span>Adicionar foto (JPG, PNG ou WebP, até 5 MB)</span><input type="file" name="foto" accept="image/jpeg,image/png,image/webp"></label><div class="wide stock-photos">'+(Array.isArray(f.fotos)?f.fotos.filter(Number.isSafeInteger).map((x,j)=>'<a href="/colaborador/api/oficina/industrial/arquivos/'+x+'" target="_blank" rel="noopener">Imagem '+(j+1)+' · baixar</a>').join(' '):'')+'</div>';
  if(i===3)body=sel('Categoria','categoria',catOptions,category)+sel('Subcategoria','subcategoria',subOptions,mat.subcategoria||0)+stockField('Mínimo','minimo',mat.minimo==null?'0':mat.minimo/10000)+stockField('Saldo-alvo para reposição','alvo',mat.alvo==null?'0':mat.alvo/10000)+stockField('Localização','local',mat.local||'')+(!d.material?stockField('Embalagem','embalagem',d.unidade||'Unidade')+stockField('Quantidade por embalagem','fator','1')+'<label class="field"><span>Fabricação própria</span><select name="fabricar"><option value="0">Não</option><option value="1">Sim</option></select></label>':'<p class="wide note">Unidade, lotes, séries, embalagens e reservas existentes são preservados. O saldo só muda por movimentação.</p>')+body;
  if(i===5)body='<p class="wide stock-info">Dados para preparação fiscal. Confira a classificação com a contabilidade antes de emitir NF-e. Nenhum código é presumido.</p>'+body;
  return [title,'<div class="formgrid stock-fields">'+body+'</div>'];
 });
 openModal(id?'Editar · '+d.nome:'Cadastrar produto ou material','<form data-stock-form="cadastro" data-id="'+esc(id||'')+'" data-version="'+d.versao+'" data-product-version="'+(d.versaoProduto||0)+'">'+tabsMarkup(sections)+'<p class="stock-error" role="alert"></p><div class="formactions"><button type="button" data-act="close">Cancelar</button><button class="primary" type="submit">Salvar cadastro</button></div></form>');
 const form=$('modalBody').querySelector('form');initialStockForms.set(form,{...f});form.elements.categoria.addEventListener('change',()=>{const selected=cats.find(x=>x.id===Number(form.elements.categoria.value));form.elements.subcategoria.innerHTML=opts([['0','Sem subcategoria'],...(selected?.subs||[]).filter(x=>x.ativo).map(x=>[x.id,x.nome])],'Selecione');form.elements.subcategoria.value='0';});
 }catch(e){if(token===formSerial)openModal('Cadastro indisponível','<p class="stock-error">'+esc(e.message)+'</p><button data-act="close">Fechar</button>');}
}
async function movementForm(id,type='Entrada'){
 if(!canMove()){toast('Sem permissão para movimentar estoque.');return;}
 if(!id){const opts=state.items.filter(m=>!m.epiUnlinked).map(m=>[m.id,(m.code?m.code+' · ':'')+m.name+' · '+deps[m.dep]]);openModal('Selecionar material','<form data-stock-form="select">'+sel('Tipo de operação','tipo',[['Entrada','Entrada'],['Baixa','Baixa'],['Ajuste','Ajuste de saldo']],type)+sel('Material / depósito','item',opts)+'<div class="formactions"><button class="primary" type="submit">Continuar</button></div></form>');return;}
 const m=state.items.find(x=>x.id===id);if(m?.epiUnlinked){legacy('epi');return;}
 const token=++formSerial;openModal('Movimentação','<p>Consultando saldo oficial…</p>');
 try{const d=await stockData(id);if(token!==formSerial||!$('modal').open)return;const mat=d.material||{};
 const body=sel('Operação','tipo',[['Entrada','Entrada'],['Baixa','Baixa'],['Ajuste','Ajuste de saldo']],type)+stockField('Quantidade (no ajuste: novo saldo físico)','quantidade','','text','required')+stockField('Valor total da entrada ou ajuste positivo (R$)','valor','','text')+stockField('Referência / motivo obrigatório','referencia','','text','required maxlength="140"')+stockField('Lote (opcional)','lote')+(mat.barra?stockField('Comprimento de cada corte (baixa)','corte'):'')+(d.temSeries?sel('Série para baixa unitária','serie',[['0','Selecione a série'],...d.series.map(x=>[x.id,x.serie])],'0'):'');
 openModal('Movimentar · '+d.nome,'<p class="stock-info">Depósito: '+esc(d.deposito)+' · Físico: '+fmt(d.fisico==null?null:d.fisico/10000)+' '+esc(d.unidade)+' · As reservas e bloqueios serão preservados. Para EPIs, a movimentação não altera o custo e a entrega ao colaborador continua no SST.</p><form data-stock-form="movimento" data-id="'+esc(id)+'" data-version="'+d.versao+'"><div class="formgrid">'+body+'</div><p class="stock-error" role="alert"></p><div class="formactions"><button type="button" data-act="close">Cancelar</button><button class="primary" type="submit">Confirmar lançamento</button></div></form>');
 }catch(e){if(token===formSerial)openModal('Movimentação indisponível','<p class="stock-error">'+esc(e.message)+'</p>');}
}
async function postStock(body,file){
 const headers={'X-Portal':'1','Accept':'application/json'};let data;
 if(file){data=new FormData();data.append('dados',JSON.stringify(body));data.append('arquivo',file);}
 else{headers['Content-Type']='application/json';data=JSON.stringify(body);}
 const res=await fetch(ROOT+'/industrial/',{method:'POST',credentials:'same-origin',headers,body:data});
 const json=await res.json().catch(()=>({}));if(!res.ok){const err=Error(json.erro||'Falha ao gravar ('+res.status+').');err.confirmedFailure=res.status>=400&&res.status<500;throw err;}return json;
}
document.addEventListener('submit',async e=>{
 const form=e.target.closest('form[data-stock-form]');if(!form)return;e.preventDefault();
 if(!canMove())return toast('Sem permissão para esta operação.');
 const kind=form.dataset.stockForm,values=Object.fromEntries(new FormData(form)),button=form.querySelector('[type="submit"]');
 if(kind==='select'){movementForm(values.item,values.tipo);return;}
 if(button.disabled)return;button.disabled=true;
 try{
 const body={chave:form.dataset.chave||(form.dataset.chave=crypto.randomUUID()),versao:Number(form.dataset.version)};
 let file;
 if(kind==='cadastro'){
 Object.assign(body,{acao:'estoqueCadastro',id:form.dataset.id?Number(form.dataset.id):null,versaoProduto:Number(form.dataset.productVersion),nome:values.nome,codigo:values.codigo,unidade:values.unidade,deposito:values.deposito,custo:values.custo,local:values.local,categoria:Number(values.categoria),subcategoria:Number(values.subcategoria),minimo:values.minimo,alvo:values.alvo,embalagem:values.embalagem,fator:values.fator,fabricar:values.fabricar==='1',configurar:true,ficha:Object.fromEntries(Object.entries(values).filter(([k,v])=>k.startsWith('f_')&&(!form.dataset.id||String(initialStockForms.get(form)?.[k.slice(2)]??'')!==v)).map(([k,v])=>[k.slice(2),v]))});
 file=values.foto?.size?values.foto:null;if(file){if(file.size>5*1024*1024)throw Error('Imagem maior que 5 MB.');body.foto=true;}
 }else Object.assign(body,{acao:'estoqueMovimento',id:Number(form.dataset.id),tipo:values.tipo,quantidade:values.quantidade,valor:values.valor,referencia:values.referencia,lote:values.lote,corte:values.corte,serie:Number(values.serie||0)});
 const signature=JSON.stringify({...body,chave:undefined})+'|'+(file?file.name+':'+file.size+':'+file.lastModified:'');
 if(form.dataset.pendingSignature&&form.dataset.pendingSignature!==signature)throw Error('O resultado do lançamento anterior ainda não foi confirmado. Confira o saldo ou repita os mesmos dados.');
 form.dataset.pendingSignature=signature;
 await postStock(body,file);close();toast(kind==='cadastro'?'Cadastro salvo na base oficial.':'Lançamento registrado na base oficial.');refresh();
 }catch(err){if(err.confirmedFailure){delete form.dataset.pendingSignature;delete form.dataset.chave;}showStockError(err);button.disabled=false;}
});
async function historyStock(id){
 if(!canMove()){toast('Sem permissão para consultar movimentos.');return;}
 const token=++formSerial;openModal('Histórico de lançamentos','<p>Consultando histórico oficial…</p>');
 try{const rows=await request('/industrial/estoque-historico'+(id?'?id='+encodeURIComponent(id):''));if(token!==formSerial||!$('modal').open)return;
 openModal('Histórico de lançamentos','<p class="note">Entradas industriais e lançamentos diretos do estoque, até 100 registros. Entregas SST e movimentos de outras origens permanecem nos respectivos históricos.</p><div class="modal-list">'+(rows.map(x=>'<div><span><b>'+esc(x.tipo)+'</b> · '+esc(x.referencia)+'<br>'+esc(x.nome)+' · '+esc(dtfmt(x.criado))+'</span><span>'+esc(x.delta==null?(x.quantidade??'—'):fmt(x.delta/10000))+'</span></div>').join('')||'<p>Nenhum lançamento registrado.</p>')+'</div>');
 }catch(e){showStockError(e);}
}

function officialDetail(id){const m=state.items.find(x=>x.id===id);if(!m)return;openModal(m.name,'<div class="modal-list">'+[['Código',m.code||'—'],['Categoria',categories[m.cat][0]],['Depósito',deps[m.dep]],['Saldo',fmt(m.stock)],['Reservado',fmt(m.reserved)],['Livre',fmt(m.free)],['Mínimo',fmt(m.min)],['Custo',money(m.cost)],['Informações',m.note||'—']].map(x=>'<div><b>'+esc(x[0])+'</b><span>'+esc(x[1])+'</span></div>').join('')+'</div><div class="formactions">'+(m.epiUnlinked&&canMove()?'<button data-act="epi">Vincular estoque do EPI</button>':canEditItem(m)?'<button data-act="editItem" data-id="'+m.id+'">Editar cadastro</button><button data-act="itemEntry" data-id="'+m.id+'">Entrada</button><button data-act="itemOut" data-id="'+m.id+'">Baixa</button><button data-act="itemAdjust" data-id="'+m.id+'">Ajuste</button><button data-act="itemHistory" data-id="'+m.id+'">Histórico</button>':'')+'</div>')}
function permitted(key,fn){if(!access?.[key]){toast('Seu perfil não possui permissão para esta operação.');return}fn()}
function officialAction(act,id){switch(act){case 'requisicoes':abrirRequisicoes();break;case 'home':try{const b=parent.document.querySelector('nav button[data-tab="inicio"]');if(parent!==window&&b){b.click();return}}catch{}location.href='/colaborador/oficial/';break;case 'refresh':refresh();break;case 'search':loadMaterials();break;case 'epi':legacy('epi');break;case 'industrial':industrialPage();break;case 'stockOverview':voltarEstoque();break;case 'move':case 'entry':movementForm(null,'Entrada');break;case 'newItem':productForm(null);break;case 'editItem':productForm(id);break;case 'itemEntry':movementForm(id,'Entrada');break;case 'itemOut':movementForm(id,'Baixa');break;case 'itemAdjust':movementForm(id,'Ajuste');break;case 'itemHistory':historyStock(id);break;case 'stockTab':selectStockTab(id);break;case 'receive':permitted('receber',()=>legacy('receive'));break;case 'plate':permitted('receber',()=>legacy('plate'));break;case 'import':permitted('configurar',()=>legacy('import'));break;case 'settings':permitted('configurar',()=>legacy('settings'));break;case 'importOrders':permitted('ordem-servico',()=>legacy('history'));break;case 'workview':legacy('',id);break;case 'view':case 'itemMenu':officialDetail(id);break;case 'history':case 'entries':historyStock();break;case 'alert':if(id==='expiry'||id==='late'){toast('Indicador não integrado à fonte oficial.');break}listAlert(id);break;case 'kpi':if(id==='all'){clearFilters();loadMaterials()}else if(id==='alerts'){openModal('Alertas da consulta','<p>Use os filtros Sem saldo e Estoque baixo para os materiais retornados. Validade não está integrada.</p>')}else if(id==='low'||id==='zero')listAlert(id);else officialAction(id);break;case 'export':csv([['Código','Produto','Categoria','Depósito','Estoque','Reservado','Livre','Custo médio','Unidade'],...filtered().map(m=>[m.code,m.name,categories[m.cat][0],deps[m.dep],m.stock,m.reserved,m.free,m.cost,m.unit])],'saldos_consultados.csv');break;case 'category':case 'dep':case 'page':case 'workshop':case 'close':onAct(act,id);break;case 'classic':legacy();break;default:toast('Use o módulo oficial para esta operação.');}}
async function refresh(){
 if(loading)return;loading=true;note('Consultando a base oficial…');
 try{
  const a=await request('/acesso');access=a.acoes;
  if(!access?.['estoque-local']){access=null;throw Error('Acesso a este módulo não autorizado.')}
  document.querySelectorAll('[data-act="receive"],[data-act="plate"]').forEach(b=>b.disabled=!access.receber);
  document.querySelectorAll('[data-act="import"]').forEach(b=>b.disabled=!access.configurar);
  const [raw,proj]=await Promise.allSettled([readAll(),request('/industrial/estoque-resumo')]);
  if(raw.status==='rejected'&&proj.status==='rejected')throw raw.reason;
  const projection=proj.status==='fulfilled'?proj.value:null;
  state.items=mergeStock(raw.status==='fulfilled'?raw.value:[],projection);page=1;render();
  document.querySelectorAll('[data-act="move"],[data-act="entry"],[data-act="newItem"]').forEach(b=>b.disabled=!canMove());
  const ep=projection?.epis;
  note((raw.status==='fulfilled'?'Base oficial de saldos consultada.':'Consulta parcial: saldos gerais indisponíveis.')+' '+state.items.length+' registros exibidos, incluindo EPIs sem vínculo. '+(projection?'Materiais industriais sincronizados.':'Classificação industrial indisponível.')+' '+(Array.isArray(ep)?'Catálogo SST sincronizado.':'Catálogo SST indisponível.'));
 }catch(e){state.items=[];render();note(e.message);}finally{loading=false}
}
document.addEventListener('click',e=>{const b=e.target.closest('[data-act]');if(b&&!b.disabled){if(!access&&!['home','refresh','close','classic'].includes(b.dataset.act)){toast('Valide o acesso antes de consultar.');return}officialAction(b.dataset.act,b.dataset.id)}});
let timer; $('query').addEventListener('input',()=>{clearTimeout(timer);timer=setTimeout(loadMaterials,300)});['catFilter','depFilter','statusFilter','supplierFilter'].forEach(id=>$(id).addEventListener('change',apply));$('period').addEventListener('change',renderSide);
document.querySelectorAll('[data-icon]').forEach(el=>{el.innerHTML=I(el.dataset.icon);el.style.display='inline-flex'});document.querySelectorAll('[data-iconbtn]').forEach(el=>el.insertAdjacentHTML('afterbegin',I(el.dataset.iconbtn)));

$('supplierFilter').disabled=true; $('supplierFilter').title='Fornecedor não disponível na consulta oficial de saldos';document.querySelector('#statusFilter').add(new Option('Saldo positivo','Saldo positivo'));document.querySelector('#statusFilter').add(new Option('Sem vínculo','Sem vínculo'));
render();refresh();
window.addEventListener('focus',()=>{if(!$('modal').open)refresh()});$('modal').addEventListener('close',()=>{formSerial++;refresh()});setInterval(()=>{if(!document.hidden&&!$('modal').open)refresh()},60000);

async function abrirRequisicoes(){
 if(!access?.estoque){toast('Sem permissão de movimentação de estoque.');return}
 openModal('Solicitações de materiais','<p>Consultando solicitações…</p>');
 try{
 const rows=await request('/requisicoes-materiais');
 const painel=$('modalBody');painel.replaceChildren();
 const top=document.createElement('p');top.textContent='Solicitações da produção · '+rows.filter(x=>!['Entregue','Cancelada'].includes(x.estado)).length+' em aberto';painel.append(top);
 const lista=document.createElement('div');lista.className='modal-list';painel.append(lista);
 for(const r of rows){
  const linha=document.createElement('div'), info=document.createElement('span');
  info.textContent='RMP '+r.id+' · OS RX-'+String(r.os).padStart(6,'0')+' · '+(r.etapa||'Etapa')+' | '+r.material+' · '+fmt(r.quantidade/10000)+' '+r.unidade+' · '+r.tipo+' · '+r.nome_solicitante+' · '+r.deposito+' · '+r.estado+(r.motivo?' · '+r.motivo:'');
  linha.append(info);
  const comando={'Aguardando':['separar','Iniciar separação'],'Em separação':['liberar','Liberar retirada'],'Pronto para retirada':['entregar','Confirmar entrega e baixa']}[r.estado];
  const botao=(cmd,label)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=async()=>{if(cmd==='entregar'&&!confirm('Confirma a entrega física ao colaborador '+r.nome_solicitante+'?'))return;b.disabled=true;try{const res=await fetch(ROOT+'/ordens/'+r.os+'/atender-material',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-Portal':'1'},body:JSON.stringify({chave:crypto.randomUUID(),id:r.id,comando:cmd})});const d=await res.json();if(!res.ok)throw Error(d.erro||'Falha na operação');await abrirRequisicoes();atualizarContadorRMP();}catch(e){toast(e.message);b.disabled=false}};return b};
  if(comando)linha.append(botao(...comando),botao('cancelar','Cancelar'));
  lista.append(linha);
 }
 if(!rows.length)lista.textContent='Nenhuma solicitação registrada.';
 }catch(e){$('modalBody').textContent=e.message}
}
async function atualizarContadorRMP(){
 const b=document.querySelector('[data-act="requisicoes"]');if(!b)return;
 b.hidden=!access?.estoque;if(b.hidden)return;
 try{const rows=await request('/requisicoes-materiais');const n=rows.filter(r=>r.estado==='Aguardando').length;b.textContent='Solicitações ('+n+')';b.style.color=n?'#ffc16b':'';}catch{b.textContent='Solicitações';}
}
setInterval(atualizarContadorRMP,15000);
setTimeout(atualizarContadorRMP,2000);
if(new URL(location.href).searchParams.get("solicitacoes")==="1"){
 const abrirQuandoPronto=setInterval(()=>{if(access){clearInterval(abrirQuandoPronto);abrirRequisicoes();}},300);
 setTimeout(()=>clearInterval(abrirQuandoPronto),15000);
}

window.addEventListener('message',e=>{const frame=$('industrialFrame');if(e.origin!==location.origin||e.source!==frame?.contentWindow||e.data?.tipo!=='rp-estoque-atualizado')return;refresh();});

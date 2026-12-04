export function mountContacts(view,{request,can,create,open}){
 const node=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text??""});
 const button=(label,fn)=>{const b=node("button",label);b.type="button";b.onclick=fn;return b};
 const norm=v=>String(v??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
 const address=r=>r.endereco?.geral??r.endereco??{};
 view.className="contact-office";
 view.innerHTML=`<style>
 .contact-office{flex:1;min-height:0;overflow:auto;background:#f8fafb;color:#324651;font:14px/1.45 Arial,sans-serif;padding:12px}
 .contact-office *{box-sizing:border-box}.contact-office header,.contact-office nav,.contact-office .ct-search{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.contact-office header{justify-content:space-between;margin-bottom:14px}.contact-office h2,.contact-office h3{margin:0}.contact-office h3{font-size:16px}
 .contact-office main{display:grid;grid-template-columns:minmax(155px,16%) minmax(0,1fr) minmax(165px,17%);gap:14px;align-items:start}.contact-office aside,.contact-office form.ct-filters{background:white;border:1px solid #e1e7e4;border-radius:9px;padding:14px;display:grid;gap:10px}
 .contact-office label{display:grid;gap:4px}.contact-office :is(button,input,select){font:inherit}.contact-office :is(input:not([type=checkbox]),select){min-width:0;width:100%;border:1px solid #ced9d3;border-radius:7px;background:white;padding:8px}.contact-office button{cursor:pointer;color:#277749;background:white;border:1px solid #d5e1da;border-radius:6px;padding:7px 10px}.contact-office button:disabled{opacity:.45;cursor:default}.contact-office header button{background:#23884f;color:white}.contact-office .ct-search input{flex:1;min-width:100px}.contact-office .ct-table{overflow:auto}.contact-office table{width:100%;border-collapse:collapse;background:white}.contact-office td,.contact-office th{padding:9px 6px;text-align:left;border-bottom:1px solid #e2e8e5;overflow-wrap:anywhere}.contact-office summary{cursor:pointer}.contact-office aside button{width:100%;text-align:left}.contact-office output{display:block;color:#27834f;font-weight:bold}.contact-office nav{margin-top:10px}.contact-office [role=status]{min-height:1.4em}
 @media(max-width:1050px){.contact-office main{grid-template-columns:minmax(145px,22%) minmax(0,1fr)}.contact-office aside{grid-column:1/-1}}@media(max-width:650px){.contact-office main{grid-template-columns:minmax(0,1fr)}}
 </style><header><h2>Clientes e Fornecedores</h2></header><main><form class="ct-filters"><h3>Filtrar</h3></form><section><form class="ct-search"><input type="search" aria-label="Pesquisar contatos" placeholder="Pesquisar por nome, fantasia, e-mail, CPF ou CNPJ"><button aria-label="Pesquisar">⌕</button></form><div role="status"></div><div class="ct-table"><table><thead><tr></tr></thead><tbody></tbody></table></div><nav></nav></section><aside><h3>Ações</h3></aside></main>`;
 const get=q=>view.querySelector(q),filters=get(".ct-filters"),search=get(".ct-search"),aside=get("aside"),status=get("[role=status]"),nav=get("nav");
 if(can("cadastros.criar"))get("header").append(button("+ Incluir cadastro",create));
 const group=node("select");group.setAttribute("aria-label","Grupo de contatos");group.style.width="auto";group.append(new Option("Todos",""),new Option("Fornecedores","fornecedor"));get("header h2").after(group);group.onchange=()=>load();
 const fields={};
 for(const [key,label,options] of [["state","Situação",[["","Todos"],["A","Ativo"],["I","Inativo"]]],["person","Tipo de pessoa",[["","Todos"],["F","Física"],["J","Jurídica"],["E","Estrangeira"]]],["seller","Vendedor",[["","Todos"]]],["phone","Telefone / Celular"],["email","E-mail"],["uf","Estado"],["city","Município"],["price","Lista de preço",[["","Todas"]]]]){
   const wrap=node("label",label),field=node(options?"select":"input");if(options)for(const [v,t] of options)field.append(new Option(t,v));fields[key]=field;wrap.append(field);filters.append(wrap);
 }
 fields.price.disabled=true;fields.price.title="O cadastro de contato da API não informa a lista de preço.";
 let sellers;
 async function loadSellers(){
   if(!sellers)sellers=(async()=>{const items=[];let p=1,result;do{result=await request("consulta/vendedores?"+new URLSearchParams({pagina:p++,limite:100}));items.push(...result.data)}while(result.hasMore);return items})();
   try{return await sellers}catch(e){sellers=null;throw e}
 }
 fields.seller.onfocus=async()=>{try{if(fields.seller.options.length===1){for(const r of await loadSellers())fields.seller.append(new Option(r.contato?.nome||r.nome||String(r.id),r.id))}}catch(e){status.textContent=e.message}};
 const apply=node("button","Filtrar");filters.append(apply,button("Limpar filtros",()=>{filters.reset();search.reset();group.value="";load()}));
 let records=[],selected=new Set(),details=new Map(),page=0,version=0,busy=false;
 const pageSize=25,headers=["Código","Nome","CPF/CNPJ","Cidade","Telefone"];
 const values=r=>[r.codigo,r.nome,r.numeroDocumento,address(r).municipio,r.telefone||r.celular];
 const head=get("thead tr"),all=node("input");all.type="checkbox";all.setAttribute("aria-label","Selecionar página");head.append(node("th"));head.firstChild.append(all);for(const h of [...headers,""])head.append(node("th",h));
 async function detail(r){const k=String(r.id);if(!details.has(k)){const promise=request("consulta/contatos/"+k).then(v=>({...r,...v.data})).catch(e=>{details.delete(k);throw e});details.set(k,promise)}return details.get(k)}
 const count=node("output"),selection=node("small"),selectionButtons=[];
 function update(){count.textContent=String(records.length);selection.textContent=selected.size?selected.size+" selecionados":"";for(const b of selectionButtons)b.disabled=busy||!selected.size;const visible=records.slice(page*pageSize,(page+1)*pageSize);all.checked=!!visible.length&&visible.every(r=>selected.has(String(r.id)));all.indeterminate=!all.checked&&visible.some(r=>selected.has(String(r.id)))}
 function draw(){
   const body=get("tbody");body.replaceChildren();for(const row of records.slice(page*pageSize,(page+1)*pageSize)){
     const tr=body.insertRow(),cb=node("input");cb.type="checkbox";cb.checked=selected.has(String(row.id));cb.setAttribute("aria-label","Selecionar "+row.nome);cb.onchange=()=>{if(cb.checked)selected.add(String(row.id));else selected.delete(String(row.id));update()};tr.insertCell().append(cb);
     for(const [index,v] of values(row).entries()){const td=tr.insertCell();if(index===1){const link=button(v||"Abrir cadastro",()=>open(row.id));link.style.cssText="border:0;background:transparent;padding:0;text-align:left;color:inherit";td.append(link)}else td.textContent=v||"—";}const more=button("⋮",()=>open(row.id));more.title="Detalhes de "+row.nome;tr.insertCell().append(more);
   }nav.replaceChildren();const prev=button("Anterior",()=>show(page-1)),next=button("Próxima",()=>show(page+1));prev.disabled=!page;next.disabled=(page+1)*pageSize>=records.length;nav.append(prev,node("span","Página "+(page+1)+" de "+Math.max(1,Math.ceil(records.length/pageSize))),next);update();
 }
 async function show(i){page=i;draw();const token=version;try{for(const row of records.slice(i*pageSize,(i+1)*pageSize)){if(token!==version||page!==i)return;Object.assign(row,await detail(row));if(token!==version||page!==i)return;}draw()}catch(e){if(token===version)status.textContent=e.message}}
 all.onchange=()=>{for(const r of records.slice(page*pageSize,(page+1)*pageSize)){if(all.checked)selected.add(String(r.id));else selected.delete(String(r.id))}draw()};
 async function load(){
   const token=++version,term=search.querySelector("input").value.trim(), f=Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,norm(v.value)]));
   selected.clear();records=[];page=0;draw();status.textContent="Consultando contatos…";
   try{
     const found=new Map();let p=1,more;
     do{const result=await request("consulta/"+(group.value==="fornecedor"?"fornecedores":"contatos")+"?"+new URLSearchParams({pagina:p++,limite:100,pesquisa:term}));if(token!==version)return;
       for(let row of result.data){
         if(f.state&&norm(row.situacao)!==f.state)continue;
         if(f.phone&&![row.telefone,row.celular].some(v=>String(v||"").replace(/\D/g,"").includes(f.phone.replace(/\D/g,""))))continue;
         if(f.person||f.email||f.city||f.uf||f.seller||f.price){row=await detail(row);if(token!==version)return;
           const match=(v,t)=>!t||norm(v).includes(t);
           if(!match(row.tipo,f.person)||!match(row.email,f.email)||!match(address(row).municipio,f.city)||!match(address(row).uf,f.uf)||(f.seller && String(row.vendedor?.id)!==f.seller)||!match(row.listaPreco?.descricao??row.listaPreco?.id,f.price))continue;}
         found.set(String(row.id),row);
       }more=result.hasMore;
     }while(more);
     records=[...found.values()].sort((a,b)=>String(a.nome).localeCompare(String(b.nome),"pt-BR"));status.textContent=records.length?"":"Nenhum cadastro encontrado.";await show(0);
   }catch(e){if(token===version)status.textContent=e.message}
 }
 search.onsubmit=filters.onsubmit=e=>{e.preventDefault();load()};
 async function action(fn){if(busy)return;busy=true;update();try{await fn()}catch(e){status.textContent=e.message}finally{busy=false;update()}}
 const target=()=>records.filter(r=>!selected.size||selected.has(String(r.id)));
 function actionButton(container,text,fn,needs=false){const b=button(text,()=>action(fn));container.append(b);if(needs)selectionButtons.push(b);return b}
 async function reporting(kind){
   const source=target();if(!source.length)return;
   const win=kind==="csv"?null:window.open("","_blank");if(kind!=="csv"&&!win)throw Error("Permita a abertura da janela de impressão.");if(win){win.opener=null;win.document.title=kind;win.document.body.textContent="Preparando impressão…";}
   try{const rows=[];for(const r of source)rows.push(await detail(r));
     if(kind==="csv"){const csv=[headers,...rows.map(values)].map(line=>line.map(v=>'"'+String(v??"").replace(/^([=+@-])/,"'$1").replaceAll('"','""')+'"').join(";")).join("\r\n");const url=URL.createObjectURL(new Blob(["\uFEFF",csv],{type:"text/csv;charset=utf-8"}));const a=node("a");a.download="clientes-fornecedores.csv";a.href=url;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);return}
     const doc=win.document;doc.body.replaceChildren(node("h1",kind));let group="";
     for(const r of rows){const addr=address(r);if(kind==="Aniversariantes"&&!r.dadosAdicionais?.dataNascimento)continue;
       if(kind==="Contatos agrupados"){const letter=r.nome?.[0]?.toUpperCase()||"—";if(letter!==group){group=letter;doc.body.append(node("h2",letter))}}
       const line=node("p");line.append(node("strong",r.nome),node("br"),doc.createTextNode((kind==="Imprimir etiquetas"?[addr.endereco,addr.numero,addr.complemento,addr.bairro,addr.municipio,addr.uf,addr.cep]:kind==="Aniversariantes"?[r.dadosAdicionais.dataNascimento]:values(r).slice(2)).filter(Boolean).join(" · ")));doc.body.append(line)}
     win.print();
   }catch(e){win?.close();throw e}
 }
 actionButton(aside,"Exportar para planilha",()=>reporting("csv"));actionButton(aside,"Imprimir etiquetas",()=>reporting("Imprimir etiquetas"),true);
 async function change(kind){const ids=[...selected];let seller;
   if(kind==="vendedor"){const options=await loadSellers();if(!options.length)throw Error("Nenhum vendedor cadastrado.");
     const modal=node("dialog"),field=node("select");for(const v of options)field.append(new Option(v.contato?.nome||v.nome||String(v.id),v.id));
     modal.append(node("h3","Vincular a vendedor"),field,button("Cancelar",()=>modal.close()),button("Continuar",()=>modal.close(field.value)));view.append(modal);
     seller=await new Promise(resolve=>{modal.onclose=()=>{resolve(modal.returnValue);modal.remove()};modal.showModal()});if(!seller)return}
   if(!confirm((seller?"Vincular o vendedor "+seller+" a ":"Excluir ")+ids.length+" contato(s) selecionado(s)?"))return;
   let done=0;try{for(const id of ids){await request("cadastro/contatos/"+id+"/"+kind,{method:"POST",body:seller?{idVendedor:seller}:{}});selected.delete(id);details.delete(id);done++}}
   finally{await load();status.textContent=done+" de "+ids.length+" alterações confirmadas."}
 }
 if(can("cadastros.editar"))actionButton(aside,"Vincular a vendedor",()=>change("vendedor"),true);
 const more=node("details");more.append(node("summary","Mais ações"));aside.append(more);for(const kind of ["Imprimir contatos","Contatos agrupados","Aniversariantes"])actionButton(more,kind,()=>reporting(kind));
 aside.append(node("h3","Informações"),node("span","Quantidade de contatos"),count,selection);
 function icon(label,path,fn,needs){const b=actionButton(search,"",fn,needs);b.title=label;b.setAttribute("aria-label",label);b.innerHTML='<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="'+path+'"/></svg>'}
 icon("Imprimir contatos","M6 9V3h12v6 M6 17H3V9h18v8h-3 M6 14h12v7H6z",()=>reporting("Imprimir contatos"));
 if(can("cadastros.excluir"))icon("Excluir selecionados","M3 6h18 M9 6V3h6v3 M6 6l1 15h10l1-15 M10 9v9 M14 9v9",()=>change("excluir"),true);
 load();return {refresh:()=>{details.clear();return load()},showList:load,dispose:()=>{version++}};
}

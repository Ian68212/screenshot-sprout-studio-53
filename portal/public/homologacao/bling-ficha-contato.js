export async function contactForm({request,record,closeDetails,refresh,host,recordId,readOnly=false}){
 const el=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text??""});
 const btn=(text,click)=>{const b=el("button",text);b.type="button";b.onclick=click;return b};
 const dialog=el(host?"section":"dialog"),form=el("form");dialog.className="ct-record";
 dialog.innerHTML=`<style>
 dialog.ct-record{box-sizing:border-box;width:min(1580px,97vw);height:94dvh;max-height:96dvh;padding:0;border:0;border-radius:10px;color:#344853;font:15px/1.4 Arial,sans-serif;overflow:auto}dialog.ct-record::backdrop{background:#17304275}.ct-record *{box-sizing:border-box}.ct-record form{padding:0 clamp(16px,2vw,32px) 32px}.ct-record header{display:flex;align-items:center;gap:12px;position:sticky;top:0;background:white;z-index:2;padding:16px 0;border-bottom:1px solid #e1e7e4}.ct-record h2{margin:0 auto 0 0}.ct-record h3,.ct-record summary{font-size:20px;margin:22px 0 12px;font-weight:600}.ct-record button{border:1px solid #36a367;color:#24814f;background:white;border-radius:8px;padding:8px 14px;cursor:pointer}.ct-record header button{min-width:clamp(75px,12vw,230px);font-weight:bold}.ct-record header button[type=submit]{background:#289757;color:white}.ct-record .grid{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:14px 18px}.ct-record label{display:flex;flex-direction:column;gap:4px;grid-column:span 2;min-width:0}.ct-record :is(input,select,textarea){font:inherit;width:100%;min-width:0;padding:9px;border:1px solid #cdd7d2;border-radius:8px;color:inherit;background:white}.ct-record input:focus,.ct-record select:focus{outline:2px solid #55ad76}.ct-record textarea{min-height:100px}.ct-record nav{display:flex;gap:8px;margin-bottom:15px}.ct-record nav button[aria-pressed=true]{border-bottom:3px solid #299353}.ct-record .full{grid-column:1/-1}.ct-record [hidden]{display:none!important}.ct-record .people>div{display:flex;gap:8px;margin-bottom:5px}.ct-record small{color:#50645b}.ct-record [role=status]{color:#77530b}.ct-record .flag{display:inline-flex;flex-direction:row;align-items:center}.ct-record .flag input{width:auto;accent-color:#289757}.ct-record img{max-height:84px;max-width:100%}@media(max-width:900px){.ct-record .grid{grid-template-columns:repeat(4,minmax(0,1fr))}}@media(max-width:580px){.ct-record .grid{grid-template-columns:1fr}.ct-record label{grid-column:1}.ct-record h2{font-size:18px}.ct-record header{flex-wrap:wrap}}

 .contact-office:has(> .ct-record)>:not(.ct-record){display:none!important}
 .contact-office:has(> .ct-record){padding:0;background:white}
 .contact-office .ct-record{display:block;background:white;width:100%;min-height:100%;color:#465662;font:16px/1.4 Arial,sans-serif;container-type:inline-size}
 .contact-office .ct-record form{padding:0 18px 36px}
 .contact-office .ct-record header{display:flex;flex-wrap:nowrap;margin:0;padding:20px 0 10px;justify-content:flex-start;border:0}
 .contact-office .ct-record h2{font-size:clamp(22px,2vw,34px)}
 .contact-office .ct-record header button{width:16%;height:44px;min-width:80px;background:white;color:#27945a;border:1px solid #32a467}
 .contact-office .ct-record header button[type=submit]{background:#32a467;color:white}
 .ct-record form>small{display:block;text-align:right}.ct-record [role=status]:empty{display:none}
 .contact-office .ct-record h3{margin:30px 0 12px;font-size:21px}
 .contact-office .ct-record :is(input:not([type=checkbox]),select){min-height:44px}
 .contact-office .ct-record nav{border-bottom:1px solid #d6dcda;gap:10px;margin:0 0 10px}
 .contact-office .ct-record nav button{border:0;border-radius:0;color:#43555e}
 .contact-office .ct-record nav button[aria-pressed=true]{border-bottom:4px solid #36a467}
 .ct-record label:has(input[name$=".cep"]){position:relative}
 .ct-record label:has(input[name$=".cep"]) input{padding-right:40px}
 .ct-record label:has(input[name$=".cep"]) button{position:absolute;right:4px;bottom:3px;border:0;background:transparent;color:#239952}
 @container(min-width:900px){
 .ct-record .grid{grid-template-columns:repeat(12,minmax(0,1fr))}
 .ct-record label{grid-column:span 4}
 .ct-record label:has([name="portal.clienteDesde"],[name="indicadorIe"],[name$=".cep"],[name$=".uf"],[name$=".numero"]){grid-column:span 2}
 .ct-record label:has([name$=".endereco"],[name$=".complemento"]){grid-column:span 5}
 .ct-record label.full{grid-column:1/-1}
 }
 @container(max-width:899px){.ct-record .grid{grid-template-columns:repeat(2,minmax(0,1fr))}.ct-record label{grid-column:span 1}}
 @container(max-width:520px){.ct-record .grid{grid-template-columns:1fr}.contact-office .ct-record header{flex-wrap:wrap}.ct-record h2{width:100%}}

 .contact-office .ct-record{font:12px/1.35 Arial,sans-serif;color:#495769}
 .contact-office .ct-record form{padding:0 16px 24px}
 .contact-office .ct-record header{display:grid;grid-template-columns:8fr 2fr 2fr;gap:16px;padding:8px 0;background:white}
 .contact-office .ct-record header h2{font:700 24px/28px Arial,sans-serif;margin:0}
 .contact-office .ct-record header button{width:100%;height:32px;padding:0 12px;font:700 12px Arial,sans-serif;border-radius:8px;border-color:#34ad61;color:#34ad61}
 .contact-office .ct-record header button[type=submit]{background:#34ad61;color:white}
 .contact-office .ct-record h3,.contact-office .ct-record summary{font:700 16px/18px Arial,sans-serif;margin:24px 0 10px}
 .ct-record .grid{gap:8px 16px}.contact-office .ct-record label{gap:4px;font:12px/14px Arial,sans-serif}
 .contact-office .ct-record :is(input:not([type=checkbox]),select,textarea){font:12px Arial,sans-serif;color:#111829;border:1px solid #d1d5d5;border-radius:8px;background-color:white}
 .contact-office .ct-record :is(input:not([type=checkbox]),select:not([multiple])){height:32px;min-height:32px;padding:4px 12px}
 .ct-record .people>button{width:100%;height:32px;text-align:right;font-size:19px;padding:0 10px}
 .ct-record .ct-photo{position:relative;align-self:start}.ct-record .ct-photo input{position:absolute;opacity:0;inset:18px 0 0;cursor:pointer}
 .ct-record .ct-photo::after{content:"+";display:grid;place-items:center;width:72px;height:72px;border:1px dashed #34ad61;border-radius:8px;color:#688171;font-size:26px;pointer-events:none}
 .ct-record .ct-photo:focus-within::after{outline:2px solid #34ad61}
 .ct-record .ct-credit{display:flex;gap:14px;flex-wrap:wrap;align-items:center}.ct-credit>span{width:100%}
 .contact-office .ct-record .flag{display:inline-flex;flex-direction:row;align-items:center}
 .ct-record .flag input{appearance:none;width:30px;height:17px;border:0;padding:0;border-radius:20px;background:radial-gradient(circle at 8px center,#fff 6px,transparent 7px),#a1acb7}
 .ct-record .flag input:checked{background:radial-gradient(circle at 22px center,#fff 6px,transparent 7px),#34ad61}
 @container(min-width:900px){
 .ct-record .ct-contact-info,.ct-record .people.full{grid-column:1/span 6}
 .ct-record label:has([name="telefone"]){grid-column:1/span 2}
 .ct-record label:has([name="celular"],[name="portal.operadora"],[name="portal.fax"],[name="portal.proximaVisita"]){grid-column:span 2}
 .ct-record label:has([name="portal.website"],[name="portal.skype"]){grid-column:span 3}
 .ct-record .ct-additional{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:16px}
 .ct-record .ct-additional>.grid{grid-column:span 10}
 .ct-record .ct-additional>.ct-photo{grid-column:span 2}
 .ct-record .ct-additional label:has([name="portal.estadoCivil"],[name="dadosAdicionais.sexo"],[name="dadosAdicionais.dataNascimento"],[name="portal.cpfPai"],[name="portal.cpfMae"],[name="situacao"]){grid-column:span 2}
 .ct-record .ct-additional label:has([name="portal.profissao"],[name="dadosAdicionais.naturalidade"]){grid-column:span 3}
 .ct-record .ct-additional label:has([name="tiposContato"],[name="vendedor.id"]){grid-column:span 5}
 }
 @container(max-width:520px){.contact-office .ct-record header{grid-template-columns:1fr 1fr;gap:8px}.contact-office .ct-record header h2{grid-column:1/-1}}
 .ct-record button.sefaz-link{position:static;float:right;border:0;background:transparent;color:#278c51;padding:0;font:600 13px Arial;cursor:pointer}.sefaz-import{box-sizing:border-box;width:min(690px,94vw);height:min(605px,86dvh);border:0;border-radius:18px;padding:24px;color:#485560;font:16px Arial,sans-serif}.sefaz-import::backdrop{background:#0004}.sefaz-import h2{margin:0 0 42px;font-size:26px}.sefaz-import form{display:flex;align-items:end;gap:6px;flex-wrap:wrap}.sefaz-import label{display:grid;gap:5px}.sefaz-import :is(input,select,button){font:inherit;border:1px solid #cfd6d3;border-radius:8px;background:white;padding:10px;min-height:42px}.sefaz-import button{color:#268d52;cursor:pointer}.sefaz-import>button:first-child{float:right;font-size:24px;border:0;padding:0 5px}.sefaz-import [aria-live]{margin-top:20px}</style>`;
 dialog.append(form);
 const originalFocus=document.activeElement, scroll=host?.scrollTop||0;
 const leave=()=>{if(host){dialog.dispatchEvent(new Event("close"));dialog.remove();host.scrollTop=scroll;if(originalFocus?.isConnected)originalFocus.focus({preventScroll:true})}else dialog.close()};
 if(host){if(host.querySelector(":scope > .ct-record"))return;host.append(dialog);host.scrollTop=0}else{document.body.append(dialog);dialog.onclose=()=>dialog.remove();dialog.showModal()}
 const header=el("header"),save=el("button","Salvar"),notice=el("p");notice.setAttribute("role","status");
 const cancel=btn(readOnly?"Voltar":"Cancelar",leave);save.type="submit";save.disabled=true;
 header.append(el("h2","Cliente ou Fornecedor"),cancel,save);form.append(header,notice,el("small","(*) Campos obrigatórios"));
 let supplemental={dados:{},arquivos:[]};
 if(record||recordId){try{const id=recordId||record.id;[record,supplemental]=await Promise.all([record?Promise.resolve(record):request("consulta/contatos/"+id).then(r=>r.data),request("contatos/"+id+"/ficha")])}catch(e){notice.textContent=e.message;return}}
 if(!dialog.isConnected)return;
 const data=record||{},extra=supplemental.dados,inputs=new Map();
 const section=(title,fold=false)=>{const part=el(fold?"details":"section");if(fold)part.open=title==="Dados adicionais";part.append(el(fold?"summary":"h3",title));const grid=el("div");grid.className="grid";part.append(grid);form.append(part);return grid};
 function field(parent,key,label,type="text",options=[],initial){
   const w=el("label"),caption=el("span",label),c=el(type==="select"?"select":type==="textarea"?"textarea":"input");
   if(c.tagName==="INPUT")c.type=type;
   if(c.tagName==="SELECT")for(const [v,t] of options)c.append(new Option(t,v));
   let value=initial??key.split(".").reduce((x,k)=>x?.[k],{...data,portal:extra});
   if(value!=null)c.value=String(value);
   c.name=key;if(hints[key]){const info=el("small"," ⓘ");info.title=hints[key];info.tabIndex=0;info.setAttribute("aria-label",hints[key]);caption.append(info)}w.append(caption,c);parent.append(w);inputs.set(key,c);return c;
 }
 const hints={nome:"Nome completo ou razão social do cadastro.",fantasia:"Nome utilizado comercialmente.",codigo:"Código de referência do contato.",emailNotaFiscal:"Endereço para envio da nota fiscal eletrônica.",indicadorIe:"Escolha a condição de contribuinte deste cadastro."};
 const general=section("Dados cadastrais"),name=field(general,"nome","Nome *");name.required=true;name.maxLength=250;
 field(general,"fantasia","Fantasia");field(general,"codigo","Código");
 const kind=field(general,"tipo","Tipo da Pessoa","select",[["F","Pessoa Física"],["J","Pessoa Jurídica"],["E","Estrangeira"]]);
 const doc=field(general,"numeroDocumento","CPF");field(general,"portal.clienteDesde","Cliente desde","date",[],extra.clienteDesde??(!record?new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date()):""));
 field(general,"indicadorIe","Contribuinte","select",[["9","9 - Não contribuinte"],["1","1 - Contribuinte ICMS"],["2","2 - Contribuinte isento"]]);
 field(general,"ie","Inscrição Estadual");field(general,"rg","RG");field(general,"orgaoEmissor","Órgão Emissor");const im=field(general,"inscricaoMunicipal","Inscrição Municipal");
 kind.onchange=()=>{doc.previousSibling.textContent=kind.value==="F"?"CPF":kind.value==="J"?"CNPJ":"Documento";im.parentElement.hidden=kind.value!=="J"};kind.onchange();
 const addresses=section("Endereço"),tabs=el("nav");tabs.className="full";addresses.append(tabs);const panes=[];
 for(const [key,title] of [["geral","Geral"],["cobranca","Cobrança"]]){
   const pane=el("div");pane.className="grid full";addresses.append(pane);pane.hidden=key==="cobranca";
   const tab=btn(title,()=>{for(const [p,b] of panes){p.hidden=p!==pane;b.setAttribute("aria-pressed",String(p===pane))}});tabs.append(tab);tab.setAttribute("aria-pressed",String(!pane.hidden));panes.push([pane,tab]);
   const prefix="endereco."+key+".",cep=field(pane,prefix+"cep","CEP");
   const find=btn("Consultar CEP",async()=>{try{const result=await request("contatos/referencias/cep/"+cep.value.replace(/\D/g,""));for(const [k,v] of Object.entries(result.data))if(inputs.has(prefix+k))inputs.get(prefix+k).value=v;notice.textContent=""}catch(e){notice.textContent=e.message}});find.title="Consultar CEP";find.setAttribute("aria-label","Consultar CEP");find.innerHTML='<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/></svg>';cep.parentElement.append(find);
   field(pane,prefix+"uf","UF","select",[["","Selecione"],..."AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" ").map(v=>[v,v])]);
   for(const [k,t] of [["municipio","Cidade"],["bairro","Bairro"],["endereco","Endereço"],["numero","Número"],["complemento","Complemento"]])field(pane,prefix+k,t);
   if(!readOnly){
     const open=btn("⤓ Importar endereço da SEFAZ",()=>{
       const modal=el("dialog"), heading=el("h2","Importar endereço da SEFAZ");
       modal.className="sefaz-import";modal.setAttribute("aria-label",heading.textContent);
       const close=btn("×",()=>modal.close());close.setAttribute("aria-label","Fechar");
       const controls=el("form"),cnpj=el("input"),uf=inputs.get(prefix+"uf").cloneNode(true),result=el("div");
       uf.removeAttribute("name");uf.value=inputs.get(prefix+"uf").value;uf.required=true;
       cnpj.value=doc.value;cnpj.required=true;cnpj.maxLength=22;
       for(const [label,input] of [["CNPJ",cnpj],["UF",uf]]){const group=el("label",label);group.append(input);controls.append(group)}
       const search=el("button");search.innerHTML=find.innerHTML;search.setAttribute("aria-label","Pesquisar endereço");search.type="submit";
       controls.append(search);result.setAttribute("aria-live","polite");modal.append(close,heading,controls,result);
       document.body.append(modal);modal.onclose=()=>modal.remove();modal.showModal();cnpj.focus();
       controls.onsubmit=async event=>{
         event.preventDefault();if(search.disabled)return;
         const state=uf.value,number=cnpj.value.toUpperCase().replace(/[.\/\s-]/g,"");
         search.disabled=uf.disabled=cnpj.disabled=true;result.textContent="Consultando a SEFAZ…";
         try{
           const response=await request("contatos/referencias/sefaz?"+new URLSearchParams({uf:state,cnpj:number}));
           const xml=new DOMParser().parseFromString(response.data.xml,"application/xml");
           const nodes=(parent,tag)=>Array.from(parent.getElementsByTagNameNS("*",tag));
           const value=(parent,tag)=>nodes(parent,tag)[0]?.textContent.trim()||"";
           const info=nodes(xml,"infCons")[0];if(!info)throw Error("Resposta inválida da SEFAZ.");
           if(!["111","112"].includes(value(info,"cStat")))throw Error(value(info,"xMotivo")||"Cadastro não localizado.");
           result.replaceChildren();
           for(const item of nodes(info,"infCad")){
             const address=nodes(item,"ender")[0];
             if(!address||value(item,"UF")!==state||value(item,"CNPJ")!==number)continue;
             const fields={uf:state};for(const [key,tag] of Object.entries({cep:"CEP",municipio:"xMun",bairro:"xBairro",endereco:"xLgr",numero:"nro",complemento:"xCpl"}))fields[key]=value(address,tag);
             if(!fields.endereco&&!fields.cep)continue;
             const preview=el("p",[fields.endereco,fields.numero,fields.complemento,fields.bairro,fields.municipio,state,fields.cep].filter(Boolean).join(", "));
             result.append(preview,btn("Usar este endereço",()=>{for(const [key,v] of Object.entries(fields))inputs.get(prefix+key).value=v;modal.close()}));
           }
           if(!result.childElementCount)result.textContent="Nenhum endereço retornado para este CNPJ nesta UF.";
         }catch(error){result.textContent=error.message}finally{search.disabled=uf.disabled=cnpj.disabled=false}
       };
     });
     open.className="sefaz-link";const caption=inputs.get(prefix+"endereco").previousSibling;caption.append(open);
     const visibility=()=>{open.hidden=kind.value!=="J"};kind.addEventListener("change",visibility);visibility();
   }
 }
 const contact=section("Contato");field(contact,"portal.informacoesContato","Informações do contato").parentElement.className="ct-contact-info";const people=el("div");people.className="people full";const persons=[];
 function person(p={}){const line=el("div"),input=el("input");input.value=p.descricao||"";input.maxLength=250;input.setAttribute("aria-label","Pessoa de contato");line.append(input,btn("Remover",()=>line.remove()));people.append(line);persons.push({line,input,id:p.id})}
 people.append(el("span","Pessoas de contato"),btn("+",()=>person()));people.querySelector("button").setAttribute("aria-label","Adicionar pessoa de contato");contact.append(people);for(const p of data.pessoasContato||[])person(p);
 for(const [k,t,type] of [["telefone","Fone","tel"],["portal.fax","Fax","tel"],["celular","Celular","tel"],["portal.operadora","Operadora"],["email","E-mail","email"],["emailNotaFiscal","E-mail para envio da NF-e","email"],["portal.website","Website"],["portal.skype","Skype"],["portal.proximaVisita","Próxima visita","date"]])field(contact,k,t,type);
 const add=section("Dados adicionais",true),choices=arr=>[["","Selecione"],...arr.map(v=>[v,v])];
 field(add,"portal.estadoCivil","Estado civil","select",choices(["Solteiro(a)","Casado(a)","União estável","Divorciado(a)","Viúvo(a)","Separado(a)"]));field(add,"portal.profissao","Profissão");field(add,"dadosAdicionais.sexo","Sexo","select",[["","Selecione"],["M","Masculino"],["F","Feminino"]]);field(add,"dadosAdicionais.dataNascimento","Data de nascimento","date");field(add,"dadosAdicionais.naturalidade","Naturalidade");
 const addLayout=el("div");addLayout.className="ct-additional";add.before(addLayout);addLayout.append(add);const photo=field(addLayout,"foto","Foto","file");photo.parentElement.className="ct-photo";photo.accept="image/jpeg,image/png,image/webp";const img=el("img");img.hidden=true;photo.parentElement.append(img);let preview;
 photo.onchange=()=>{if(preview)URL.revokeObjectURL(preview);img.hidden=!photo.files.length;if(!img.hidden){preview=URL.createObjectURL(photo.files[0]);img.src=preview}};dialog.addEventListener("close",()=>{if(preview)URL.revokeObjectURL(preview)});
 for(const [k,t] of [["nomePai","Nome do pai"],["cpfPai","CPF do pai"],["nomeMae","Nome da mãe"],["cpfMae","CPF da mãe"]])field(add,"portal."+k,t);
 const types=field(add,"tiposContato","Tipo de contato","select",[]);types.multiple=true;
 const includeType=btn("+ Incluir tipo de contato",()=>{const chooser=el("select");for(const o of types.options)if(!o.selected)chooser.append(new Option(o.text,o.value));if(!chooser.options.length){notice.textContent="Todos os tipos disponíveis já estão selecionados.";return}const row=el("div");row.append(chooser,btn("Adicionar",()=>{for(const o of types.options)if(o.value===chooser.value)o.selected=true;row.remove()}),btn("Cancelar",()=>row.remove()));types.parentElement.append(row)});types.parentElement.append(includeType);
 const selectedTypes=new Set((data.tiposContato||[]).map(t=>String(t.id)));
 const situ=field(add,"situacao","Situação","select",[["A","Ativo"],["I","Inativo"],["S","Sem movimento"]]);
 const seller=field(add,"vendedor.id","Vendedor","select",[["","Selecione"]]);
 field(add,"portal.naturezaOperacao","Natureza de operação padrão");field(add,"portal.usoConsumo","Indicador de uso e consumo (NFS-e)","select",[["0","0 - Não (operação B2B)"],["1","1 - Sim (uso e consumo)"]]);
 const fin=section("Financeiro"),limit=field(fin,"financeiro.limiteCredito","Limite de crédito","number");limit.min=0;limit.step="0.01";
 const toggles=el("div");fin.prepend(toggles);toggles.className="ct-credit full";toggles.append(el("span","Limite de crédito"));
 const toggle=text=>{const l=el("label");l.className="flag";const c=el("input");c.type="checkbox";c.setAttribute("role","switch");l.append(c,el("span",text));toggles.append(l);return c};
 const unlimited=toggle("Ilimitado"),zero=toggle("Limite zero");unlimited.checked=(extra.modoCredito??(data.financeiro?.limiteCredito==null?"ilimitado":"valor"))==="ilimitado";zero.checked=extra.modoCredito==="zero";
 function credit(changed){if(changed?.checked)(changed===zero?unlimited:zero).checked=false;limit.disabled=zero.checked||unlimited.checked;limit.required=!limit.disabled;limit.parentElement.hidden=limit.disabled}unlimited.onchange=()=>credit(unlimited);zero.onchange=()=>credit(zero);credit();
 field(fin,"financeiro.condicaoPagamento","Condição de pagamento");const category=field(fin,"financeiro.categoria.id","Categoria","select",[["","Sem categoria"]]);
 const obs=section("Observações");field(obs,"portal.observacoes","Observações","textarea").parentElement.className="full";
 const files=section("Anexos",true),attachments=field(files,"anexos","Adicionar anexos","file");attachments.multiple=true;
 for(const f of supplemental.arquivos){const a=el("a",f.nome);a.href="/colaborador/api/bling/contatos/"+record.id+"/ficha/"+f.id;(f.tipo==="foto"?photo.parentElement:files).append(a)}
 async function options(select,path,current){if(current)select.append(new Option("Cadastro "+current,current,true,true));try{let page=1,result;do{result=await request(path+(path.includes("?")?"&":"?")+"pagina="+page++ +"&limite=100");for(const item of result.data){const id=String(item.id);let o=Array.from(select.options).find(v=>v.value===id);if(!o){o=new Option("",id);select.append(o)}o.textContent=item.descricao||item.nome||item.contato?.nome||id;if(current&&id===String(current)||select===types&&selectedTypes.has(id))o.selected=true}}while(result.hasMore&&dialog.isConnected)}catch(e){notice.textContent=e.message}}
 for(const id of selectedTypes)types.append(new Option("Tipo "+id,id,true,true));
 options(types,"contatos/referencias/tipos");options(seller,"consulta/vendedores",data.vendedor?.id);options(category,"consulta/categorias",data.financeiro?.categoria?.id);
 if(readOnly){
   save.hidden=true;
   for(const control of form.querySelectorAll("input,select,textarea,button"))if(control!==cancel&&!control.closest("nav"))control.disabled=true;
   cancel.focus();
 }else{save.disabled=false;name.focus({preventScroll:true})}
 form.onsubmit=async e=>{
   e.preventDefault();if(readOnly||save.disabled)return;
   const payload={},portal={},body=new FormData();
   for(const [key,c] of inputs){if(c.type==="file"||key==="tiposContato"||c.disabled)continue;const v=c.value.trim();
     if(key.startsWith("portal.")){portal[key.slice(7)]=v;continue}
     if(!v)continue;const parts=key.split(".");let obj=payload;while(parts.length>1){const part=parts.shift();obj=obj[part]??={}}const last=parts[0];obj[last]=last==="id"||last==="indicadorIe"||c.type==="number"?Number(v):v;
   }
   portal.modoCredito=unlimited.checked?"ilimitado":zero.checked?"zero":"valor";if(zero.checked)(payload.financeiro??={}).limiteCredito=0;
   payload.tiposContato=Array.from(types.selectedOptions,o=>({id:Number(o.value)}));payload.pessoasContato=persons.filter(p=>p.line.isConnected&&p.input.value.trim()).map(p=>({...p.id&&{id:p.id},descricao:p.input.value.trim()}));
   body.set("cadastro",JSON.stringify(payload));body.set("portal",JSON.stringify(portal));
   if(photo.files[0])body.set("foto",photo.files[0]);for(const f of attachments.files)body.append("anexos",f);
   save.disabled=cancel.disabled=true;dialog.oncancel=ev=>ev.preventDefault();notice.textContent="Salvando cadastro…";
   try{const result=await request(record?"contatos/"+record.id+"/ficha":"contatos",{method:record?"PUT":"POST",body});closeDetails?.();refresh();if(result.warning){notice.textContent=result.warning;cancel.textContent="Fechar";cancel.disabled=false;dialog.oncancel=null}else leave()}
   catch(err){notice.textContent=err.message;save.disabled=cancel.disabled=false;dialog.oncancel=null}
 };
}

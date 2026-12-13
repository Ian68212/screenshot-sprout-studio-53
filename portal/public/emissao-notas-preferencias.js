/* Preferências fiscais da Rodrinox. A configuração não emite documentos. */
(function(scope){
"use strict";
const path="/fiscal/central/configuracoes";
const pages={
 nfe:[["emissao","Configurações de emissão"],["gerais","Configurações gerais"],["preenchimento","Configurações de preenchimento"],["numeracao","Configurações de controle de numeração"],["impressao","Configurações de impressão"],["email","Configurações de e-mail"]],
 nfce:[["emissao","Configurações de emissão"],["csc","Código de segurança do contribuinte (CSC)"],["numeracao","Configurações de controle de numeração"],["preenchimento","Configurações de preenchimento"]]
};
const ambs=[["producao","1 - Produção"],["homologacao","2 - Homologação (teste)"]];
const ufs="AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PE PI RJ RN RO RR RS SC SE SP TO".split(" ");
const mailDefault={assunto:"NF-e [NUMERO_NF]",cc:"",mensagem:"Olá, [NOME_DESTINATARIO]!\n\nSegue o XML da NF-e nº [NUMERO_NF], série [SERIE].\n\nAtenciosamente,\n[NOME_EMPRESA]"};
const $=id=>document.getElementById(id),esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const dlg=()=>$("fiscalPrefsDialog"),body=()=>$("fiscalPrefsBody");
let model="nfe",section="emissao",settings,api,onSaved,dirty=false,busy=false,seq=0,extra={};
const modelName=()=>model==="nfe"?"NF-e":"NFC-e";
function emailText(template,row){
 const values={NOME_DESTINATARIO:row.name||"",NUMERO_NF:String(row.numero||""),SERIE:String(row.serie||""),NOME_EMPRESA:"Rodrinox Pro",VALOR_NF:row.amount==null||!Number.isFinite(Number(row.amount))?"—":Number(row.amount).toLocaleString("pt-BR",{style:"currency",currency:"BRL"}),CHAVE_NFE:row.key||""};
 return String(template||"").replace(/\[([A-Z_]+)\]/g,(all,k)=>Object.hasOwn(values,k)?values[k]:all);
}
function field(name,label,value="",options=null,attrs=""){
 return '<label class="fcp-field"><span>'+esc(label)+'</span>'+(options?'<select name="'+esc(name)+'" '+attrs+'>'+options.map(([v,t])=>'<option value="'+esc(v)+'" '+(String(value)===String(v)?"selected":"")+'>'+esc(t)+'</option>').join("")+'</select>':'<input name="'+esc(name)+'" value="'+esc(value)+'" '+attrs+'>')+'</label>';
}
function toggle(name,label,checked=false,disabled=false,note=""){
 return '<label class="fcp-toggle"><span><b>'+esc(label)+'</b>'+(note?'<small>'+esc(note)+'</small>':"")+(disabled?'<small class="fcp-pending">Integração pendente</small>':"")+'</span><span class="fcp-switch"><input type="checkbox" name="'+esc(name)+'" '+(checked?"checked ":"")+(disabled?"disabled":"")+'><i></i><small class="fcp-off">Desativado</small><small class="fcp-on">Ativado</small></span></label>';
}
const pending=(label,note="")=>toggle("",label,false,true,note);
const info=(title,msg,warning=false)=>'<div class="fcp-info '+(warning?"warning":"")+'"><i aria-hidden="true">'+(warning?"!":"i")+'</i><div><b>'+esc(title)+'</b><p>'+esc(msg)+'</p></div></div>';
const group=(title,content)=>'<section class="fcp-group"><h3>'+esc(title)+'</h3>'+content+'</section>';
const hint=msg=>'<p class="fcp-hint">'+esc(msg)+'</p>';
const grid=content=>'<div class="fcp-fields">'+content+'</div>';
function contactRow(c={}){return '<div class="fcp-contact"><input name="contatoNome" aria-label="Contato" maxlength="120" placeholder="Nome do contato" value="'+esc(c.nome||"")+'"><input name="contatoDoc" aria-label="CPF/CNPJ" inputmode="numeric" maxlength="24" placeholder="CPF/CNPJ" value="'+esc(c.documento||"")+'"><button type="button" data-pref-remove-contact aria-label="Remover contato">×</button></div>'}
function contacts(items){return '<div class="fcp-contact-label"><span>Contato</span><span>CPF/CNPJ</span></div><div id="fcpContacts">'+(items.length?items:[{}]).map(contactRow).join("")+'</div><button type="button" data-pref-add-contact>＋ Adicionar outro contato</button>'+hint("Até 10 contatos. Confira o CPF/CNPJ antes de salvar; estes dados não concedem acesso a arquivos do portal.")}
function readContacts(form){const f=new FormData(form),docs=f.getAll("contatoDoc");return f.getAll("contatoNome").map((name,i)=>({nome:String(name).trim(),documento:String(docs[i]||"").trim()})).filter(x=>x.nome||x.documento)}
function content(){
 const d=settings.dados,n=d[model],isNfe=model==="nfe";
 switch(section){
 case "emissao":
  return info("Escolha o ambiente para a emissão da nota fiscal","Produção: com valor fiscal. Homologação: teste, sem valor fiscal.")
  +(isNfe?"":info("NFC-e · modelo 65","Preferências de implantação. Ainda não há emissor NFC-e integrado; não será realizada transmissão.",true))
  +grid(field("layout","Versão do layout","4.00",[["4.00","4.00"]],"disabled")+field("ambiente","Tipo de ambiente da "+modelName(),n.ambiente,ambs))
  +'<div class="fcp-connection"><b>Disponibilidade dos ambientes da SEFAZ SP</b><button class="primary" type="button" data-pref-test '+(isNfe?"":"disabled title=\"NFC-e não integrada\"")+'>Testar comunicação</button><small>'+(isNfe?"Consulta de status sem emitir nota.":"Integração NFC-e pendente.")+'</small></div>'
  +hint(isNfe?"O ambiente padrão será utilizado na próxima abertura da Central Fiscal. O usuário ainda poderá selecionar o ambiente antes de operar.":"O ambiente salvo não é utilizado em operações fiscais até integrar o modelo 65.");
 case "gerais":
  return group("Consulta e exibição",pending("Ativar busca automática de NF-es recebidas na SEFAZ","Rotina de distribuição de DF-e ainda não integrada.")+field("","Estabelecimentos para busca","Matriz",null,"disabled")+toggle("exibirTotais","Exibir totais em listas de Notas Fiscais",n.exibirTotais,false,"Controla os totais da consulta e da seleção."))
  +group("Financeiro, estoque e envio",[
    ["Lançar estoque ao emitir ou cancelar nota","Os fluxos atuais de estoque e OS permanecem inalterados."],
    ["Lançar contas ao emitir ou cancelar nota","A conciliação existente de OS não é alterada."],
    ["Marcar envio de e-mail ao emitir nota manualmente","Envio manual permanece disponível."],
    ["Lançar GNRE e DARE-SP ao emitir nota",""],
    ["Armazenar guias DARE-SP emitidas",""],
    ["Considerar a data da venda nas parcelas da nota fiscal",""],
    ["Considerar a data da ordem de serviço nas parcelas da nota fiscal",""]
  ].map(([l,t])=>pending(l,t)).join("")+field("","Emitir NF-e automaticamente após geração em lote (somente A1)","manual",[["manual","Não emitir automaticamente"]],"disabled")+pending("Consultar automaticamente notas em situação de consulta recibo/protocolo"))
  +group("Controles adicionais",[
   ["Bloquear edição da nota quando o estoque tiver sido lançado pela venda","Proteções atuais preservadas."],
   ["Bloquear edição da nota quando a conta tiver sido lançada pela venda","Proteções atuais preservadas."],
   ["Automação lançamento de contas a pagar ao criar nova Nota Fiscal de Entrada",""],
   ["Lançar estoque ao finalizar Check-in na Nota Fiscal de Entrada",""],
   ["Desabilitar Reforma Tributária","Não permite dispensar validações fiscais da operação."]
  ].map(([l,t])=>pending(l,t)).join(""));
 case "preenchimento":
  if(!isNfe)return info("Preferências de implantação da NFC-e","Os valores desta página são gravados separadamente para o modelo 65 e ainda não são consumidos por um emissor NFC-e.",true)
   +group("Grupos de informações",[["combustiveis","combustíveis"],["armamentos","armamento"],["veiculos","veículos"],["bebidas","bebidas"]].map(([k,l])=>toggle(k,"Exibir grupo de informações referentes a "+l+" na nota",n.grupos[k])).join(""))
   +group("Pessoas autorizadas a acessar o XML da nota",toggle("transportadora","Incluir transportadora como pessoa autorizada",n.grupos.transportadora)+contacts(n.autorizados));
  return group("Padrões da nota fiscal",grid(
    field("frete",'Padrão do campo "frete por conta"',d.frete,[["","Manter padrão atual"],["0","0 - Remetente (CIF)"],["1","1 - Destinatário (FOB)"],["2","2 - Terceiros"],["3","3 - Próprio remetente"],["4","4 - Próprio destinatário"],["9","9 - Sem transporte"]])
   +field("presenca","Indicador de presença",d.presenca,[["","Manter padrão atual"],["0","0 - Não se aplica"],["1","1 - Presencial"],["2","2 - Internet"],["3","3 - Teleatendimento"],["4","4 - Entrega a domicílio"],["5","5 - Presencial fora do estabelecimento"],["9","9 - Não presencial, outros"]])
   +field("especie","Informação padrão para o campo Espécie",n.especie,null,'maxlength="60" placeholder="Ex.: CAIXA"')
   +field("","Markup para formação do preço de venda","",null,'disabled placeholder="Integração pendente"'))
   +hint("Frete, presença e espécie são aplicados às novas fichas de NF-e. Vendas e propostas não são alteradas automaticamente.")
   +["Cobrar IPI na primeira parcela das notas fiscais de saída e vendas","Cobrar ICMS ST na primeira parcela das notas fiscais de saída e vendas","Considerar total da nota como base de comissão (IPI, ICMS ST, desconto e frete)","Mostrar código de rastreio nas informações complementares","Somar peso dos produtos nas notas fiscais","Calcular volume dos produtos nas notas fiscais","Informar desconto individualmente nos itens","Adicionar número da ordem de compra/pedido loja virtual nas informações complementares","Adicionar dados do endereço da etiqueta nas informações complementares"].map(l=>pending(l,l==="Informar desconto individualmente nos itens"?"O editor atual já permite ajustes por item; o controle global de exibição ainda não foi integrado.":"")).join(""))
   +group("Grupos de informações",["combustíveis","armamento","veículos","bebidas"].map(l=>pending("Exibir grupo de informações referentes a "+l+" na nota")).join("")+toggle("abrirRetencoes","Expandir grupo de retenção de impostos ao incluir NF-e",n.abrirRetencoes,false,"O grupo permanece disponível mesmo com a expansão desativada.")+pending("Preencher manualmente campo de Destino da Operação")+pending("Habilitar identificação do local de entrega e retirada na NF-e")+field("","Campos com validação opcional","",null,'disabled placeholder="Validações fiscais preservadas"'))
   +group("Pessoas autorizadas a acessar o XML da nota",pending("Incluir transportadora como pessoa autorizada")+contacts(n.autorizados)+info("Conferência obrigatória","Os documentos configurados serão preenchidos nas novas fichas. Confira antes de gerar o XML."))
   +group("Automatização de atualização de dados",info("Atenção","A atualização automática pode alterar cadastros e causar divergências fiscais. O editor atual conserva a revisão explícita do produto.",true)+["NCM","GTIN","CEST","Descrição do fornecedor"].map(l=>pending(l)).join(""));
 case "numeracao":
  return info("Controle de numeração",isNfe?"Consulta à base fiscal do portal, considerando o histórico e as reservas locais. A alteração manual da sequência não está habilitada.":"A numeração independente do modelo 65 aparecerá após integrar o emissor NFC-e. Nenhuma sequência NF-e será reaproveitada.")
  +'<div class="fcp-table"><table><thead><tr><th>CNPJ</th><th>Série</th><th>Próximo número na base</th></tr></thead><tbody>'+(isNfe?(extra.error?'<tr><td colspan="3">'+esc(extra.error)+'</td></tr>':(extra.series||[]).map(r=>'<tr><td>'+esc(extra.cnpj||"—")+'</td><td>'+esc(String(r.serie).padStart(3,"0"))+'</td><td>'+esc(r.proximo??"Não disponível")+'</td></tr>').join("")||'<tr><td colspan="3">Nenhuma série retornada.</td></tr>'):'<tr><td colspan="3">Sem numeração de NFC-e registrada.</td></tr>')+'</tbody></table></div>'
  +hint("Esta consulta não reserva, altera ou inutiliza números.");
 case "impressao":
  return info("Impressão","Parâmetros do PDF de conferência produzido pelo portal. O documento original arquivado não é modificado. O leiaute do DANFE próprio ainda não está validado.")
   +grid(field("primeira","Nº máximo de itens na primeira página",n.impressao.primeira,null,'type="number" min="0" max="100" required')+field("demais","Nº máximo de itens nas demais páginas",n.impressao.demais,null,'type="number" min="0" max="100" required'))
   +hint("0 = automático. A quebra respeita também o espaço disponível no documento.")
   +toggle("canhoto","Imprimir canhoto no modelo de conferência",n.impressao.canhoto)+pending("Listar produtos no DANFE Simplificado")+pending("Exibir valor total da nota no DANFE Simplificado")
   +info("Informação","DANFE Simplificado e dimensões combinadas com etiquetas de transporte dependem de validação do leiaute.");
 case "email":
  return pending("Enviar e-mail de cópia para a transportadora")+pending("Enviar junto com a DANFE o boleto das contas lançadas")
  +grid(field("assunto","Assunto padrão para envio da NF-e/DANFE",n.email.assunto,null,'maxlength="160" required')+field("cc","E-mail padrão como cópia para envio das notas",n.email.cc,null,'type="email" maxlength="254"')+field("","Nome padrão do remetente para envio da DANFE","",null,'disabled placeholder="Remetente da caixa corporativa"')+field("","E-mail padrão de resposta para envio da DANFE","",null,'disabled placeholder="Integração pendente"'))
  +'<label class="fcp-field"><span>Modelo de mensagem</span><textarea name="mensagem" rows="9" maxlength="5000" required>'+esc(n.email.mensagem)+'</textarea></label><div class="fcp-email-tools"><button type="button" data-pref-email="restore">Restaurar configurações</button><button type="button" data-pref-email="preview">Visualizar layout</button><button type="button" data-pref-email="variables">Ver variáveis de configurações</button></div><pre id="fcpPreview" hidden></pre>'
  +hint("Modelo em texto simples com variáveis, utilizado no envio manual de NF-e autorizada. Confira destinatário, cópia e anexos. Nenhum e-mail será enviado ao salvar.");
 case "csc":{
  const available=extra.configurado===true,disabled=available?"":"disabled";
  return info("Código de segurança do contribuinte (CSC)","Cadastro separado por UF, ambiente e ID. O CSC é armazenado criptografado e nunca retornado pela API. Ainda não há transmissão NFC-e.")
  +(!available?info("Armazenamento protegido indisponível","Configure FISCAL_CSC_KEY no servidor (32 bytes em hexadecimal) antes de cadastrar o CSC. Não informe o código fora do formulário protegido.",true):"")
  +grid(field("uf","UF","SP",ufs.map(x=>[x,x]),disabled)+field("ambiente","Ambiente",n.ambiente,ambs,disabled)+field("identificador","ID do CSC","",null,'inputmode="numeric" maxlength="6" required '+disabled)+field("csc","Código de segurança do contribuinte","",null,'type="password" autocomplete="new-password" maxlength="120" required '+disabled))
  +group("CSCs da matriz e filiais cadastrados",'<div class="fcp-table"><table><thead><tr><th>UF</th><th>Ambiente</th><th>ID</th><th>CSC</th><th>Ações</th></tr></thead><tbody>'+((extra.registros||[]).map(r=>'<tr><td>'+esc(r.uf)+'</td><td>'+esc(r.ambiente)+'</td><td>'+esc(r.identificador)+'</td><td>Protegido</td><td><button type="button" data-pref-csc-remove data-uf="'+esc(r.uf)+'" data-ambiente="'+esc(r.ambiente)+'" data-id="'+esc(r.identificador)+'">Remover</button></td></tr>').join("")||'<tr><td colspan="5">Nenhum CSC cadastrado.</td></tr>')+'</tbody></table></div>'+hint("Para substituir um código, informe a mesma UF, ambiente e ID. Não é possível visualizar o segredo armazenado."))
  +pending("Lançar contas ao emitir ou cancelar NFC-e")+pending("Lançar estoque ao emitir ou cancelar NFC-e");
 }
 default:return "";
 }
}
function render(message=""){
 const list=pages[model],index=list.findIndex(x=>x[0]===section),name=modelName(),label=list[index][1],editable=section!=="numeracao"&&(section!=="csc"||extra.configurado===true);
 const nav=(k,l)=>'<button type="button" data-pref-page="'+k+'">'+esc(l)+'</button>';
 body().innerHTML='<div class="fcp-crumb">Central Fiscal / Configurações de '+name+' / '+esc(label)+'</div><div class="fcp-layout"><nav aria-label="Seções de configuração">'+list.map(([k,l])=>'<button type="button" data-pref-page="'+k+'" '+(k===section?'class="active" aria-current="page"':"")+'><span aria-hidden="true">›</span>'+esc(l)+'</button>').join("")+'<div class="fcp-nav-note">Modelo '+(model==="nfe"?"55 · NF-e":"65 · NFC-e")+'<small>'+(model==="nfe"?"Parâmetros compartilhados do emissor próprio.":"Preferências de implantação. Emissão ainda não integrada.")+'</small></div></nav><form id="fcpForm"><div class="fcp-content"><h2>'+esc(label)+'</h2>'+content()+'</div><div class="fcp-steps">'+(index>0?nav(list[index-1][0],"← "+list[index-1][1]):"<span></span>")+(index+1<list.length?nav(list[index+1][0],list[index+1][1]+" →"):"")+'</div><footer><div id="fcpFeedback" role="status">'+esc(message)+'</div><div class="fcp-buttons">'+(section!=="numeracao"?'<button type="submit" class="primary" '+(editable?"":"disabled")+'>'+(section==="csc"?"Salvar CSC":"Salvar")+'</button>':nav("numeracao","Atualizar numeração"))+'<button type="button" data-pref-close>Voltar</button></div></footer></form></div>';
 dirty=false;
}
function status(msg,error=false){const el=$("fcpFeedback");if(el){el.textContent=msg;el.classList.toggle("error",error);}else{const p=document.createElement("p");p.className="fcp-load";p.textContent=msg;body().append(p);}}
function canLeave(){return !busy&&(!dirty||confirm("Existem alterações não salvas. Deseja sair sem salvar?"));}
function close(){if(!canLeave())return;seq++;dirty=false;dlg().close();}
async function load(key,message=""){
 if(!pages[model].some(x=>x[0]===key))return;
 section=key;const token=++seq;dirty=false;body().innerHTML='<p class="fcp-load" role="status">Consultando parâmetros da empresa…</p>';
 try{
  const value=await api(path);if(token!==seq||!dlg().open)return;
  if(!value?.dados?.nfe||!value?.dados?.nfce)throw Error("O servidor ainda não disponibiliza a nova versão das preferências.");
  settings=value;let detail={};
  if(key==="numeracao"&&model==="nfe"){try{detail=await api("/fiscal/producao");}catch(e){detail={error:e.message};}}
  if(key==="csc")detail=await api(path+"/csc");
  if(token!==seq||!dlg().open)return;
  extra=detail;render(message);
 }catch(e){if(token!==seq||!dlg().open)return;body().innerHTML='<p class="fcp-load fcp-error">'+esc(e.message||"Não foi possível consultar.")+'</p><div class="fcp-load"><button type="button" data-pref-page="'+key+'">Tentar novamente</button><button type="button" data-pref-close>Voltar</button></div>';}
}
async function open(which,options){
 if(!pages[which])return;if(dlg().open)return;
 model=which;api=options.api;onSaved=options.onSaved;busy=false;dirty=false;settings=null;
 $("fiscalPrefsTitle").textContent="Configurações de "+modelName();
 dlg().showModal();await load("emissao");
}
function readValues(form){
 const values=Object.fromEntries(new FormData(form)),next=structuredClone(settings.dados),n=next[model],flag=k=>form.elements[k]?.checked===true;
 if(section==="emissao")n.ambiente=values.ambiente;
 else if(section==="gerais"&&model==="nfe")n.exibirTotais=flag("exibirTotais");
 else if(section==="preenchimento"&&model==="nfe"){next.frete=values.frete;next.presenca=values.presenca;n.especie=String(values.especie||"").trim();n.abrirRetencoes=flag("abrirRetencoes");n.autorizados=readContacts(form);}
 else if(section==="preenchimento"&&model==="nfce"){for(const k of Object.keys(n.grupos))n.grupos[k]=flag(k);n.autorizados=readContacts(form);}
 else if(section==="impressao"&&model==="nfe")n.impressao={primeira:Number(values.primeira),demais:Number(values.demais),canhoto:flag("canhoto")};
 else if(section==="email"&&model==="nfe")n.email={assunto:String(values.assunto||"").trim(),cc:String(values.cc||"").trim(),mensagem:String(values.mensagem||"").trim()};
 else throw Error("Seção indisponível para gravação.");
 return next;
}
function testForm(amb){
 dirty=false;section="emissao";body().innerHTML='<div class="fcp-test"><h2>Testar comunicação · NF-e</h2>'+info("SEFAZ-SP · "+amb,"Consulta de status sem emitir NF-e, reservar numeração ou movimentar estoque e financeiro.")+'<form id="fcpTest" data-amb="'+esc(amb)+'">'+grid('<label class="fcp-field"><span>Certificado A1 (.pfx / .p12)</span><input type="file" name="certificado" accept=".pfx,.p12"></label><label class="fcp-field"><span>Senha do A1</span><input type="password" name="senha" autocomplete="off"></label>')+'<p class="fcp-hint">'+(amb==="producao"?"Produção exige certificado e senha.":"Em homologação, o certificado do servidor pode ser utilizado quando configurado.")+'</p><div class="fcp-buttons"><button type="submit" class="primary">Consultar disponibilidade</button><button type="button" data-pref-page="emissao">Voltar</button></div><p id="fcpFeedback" role="status"></p></form></div>';
}
function lock(form){busy=true;const buttons=[...dlg().querySelectorAll("button")],previous=buttons.map(b=>b.disabled);buttons.forEach(b=>b.disabled=true);form?.setAttribute("aria-busy","true");return ()=>{busy=false;buttons.forEach((b,i)=>b.disabled=previous[i]);form?.removeAttribute("aria-busy");};}
function bind(){
 const dialog=dlg();if(!dialog)return;
 dialog.addEventListener("cancel",e=>{e.preventDefault();close();});
 dialog.addEventListener("input",e=>{if(e.target.closest("#fcpForm"))dirty=true;});
 dialog.addEventListener("change",e=>{if(e.target.closest("#fcpForm"))dirty=true;});
 dialog.addEventListener("submit",async e=>{
  e.preventDefault();if(busy)return;const form=e.target;if(!["fcpForm","fcpTest"].includes(form.id))return;const release=lock(form);
  status("Processando…");
  try{
   if(form.id==="fcpTest"){
    const amb=form.dataset.amb,cert=form.elements.certificado.files[0],senha=form.elements.senha.value;
    if((amb==="producao"||cert)&&(!cert||!senha))throw Error("Selecione o A1 e informe a senha.");
    const f=new FormData();if(cert){f.append("certificado",cert);f.append("senha",senha);}
    const result=await api(amb==="producao"?"/fiscal/producao/operar/status":"/fiscal/testar/status",f);
    status("SEFAZ-SP · "+amb+" · "+(result.codigo||"—")+" · "+(result.mensagem||result.motivo||"Resposta recebida")+". Nenhuma nota foi transmitida.");return;
   }
   if(section==="csc"){
    const v=Object.fromEntries(new FormData(form));
    try{await api(path+"/csc",{uf:v.uf,ambiente:v.ambiente,identificador:v.identificador,csc:v.csc});}finally{form.elements.csc.value="";}
    dirty=false;await load("csc","CSC salvo com proteção criptográfica.");return;
   }
   const next=readValues(form);settings=await api(path,{dados:next,versao:settings.versao});dirty=false;
   if(typeof onSaved==="function")onSaved(settings);
   render("Configurações salvas na base da empresa.");
  }catch(err){status(err.message||"Não foi possível salvar.",true);}
  finally{if(form.id==="fcpTest")form.elements.senha.value="";release();}
 });
 dialog.addEventListener("click",async e=>{
  const b=e.target.closest("button");if(!b||b.disabled||busy)return;
  const form=$("fcpForm");
  if(b.hasAttribute("data-pref-close")){close();return;}
  if(b.dataset.prefPage){if(canLeave())await load(b.dataset.prefPage);return;}
  if(b.hasAttribute("data-pref-test")){const amb=form.elements.ambiente.value;if(canLeave())testForm(amb);return;}
  if(b.hasAttribute("data-pref-add-contact")){const el=$("fcpContacts");if(el.children.length>=10){status("Limite de 10 contatos.",true);return;}el.insertAdjacentHTML("beforeend",contactRow());dirty=true;el.lastElementChild.querySelector("input").focus();return;}
  if(b.hasAttribute("data-pref-remove-contact")){b.closest(".fcp-contact").remove();dirty=true;return;}
  if(b.dataset.prefEmail){
   if(b.dataset.prefEmail==="restore"){if(confirm("Restaurar o assunto, a cópia e a mensagem? Salve para aplicar.")){for(const k of Object.keys(mailDefault))form.elements[k].value=mailDefault[k];dirty=true;}return;}
   const preview=$("fcpPreview");preview.hidden=false;
   if(b.dataset.prefEmail==="variables"){preview.textContent="[NOME_DESTINATARIO] · [NUMERO_NF] · [SERIE] · [NOME_EMPRESA] · [VALOR_NF] · [CHAVE_NFE]";return;}
   const row={name:"Cliente de exemplo",numero:"000001",serie:"1",amount:"100.00",key:"CHAVE DE EXEMPLO"};
   preview.textContent="Prévia demonstrativa\nAssunto: "+emailText(form.elements.assunto.value,row)+"\n\n"+emailText(form.elements.mensagem.value,row);return;
  }
  if(b.hasAttribute("data-pref-csc-remove")){
   if(!canLeave()||!confirm("Remover este cadastro protegido de CSC?"))return;
   const release=lock(form);
   try{await api(path+"/csc/remover",{uf:b.dataset.uf,ambiente:b.dataset.ambiente,identificador:b.dataset.id});dirty=false;await load("csc","Cadastro removido.");}catch(err){status(err.message,true);}finally{release();}
  }
 });
}
scope.RodrinoxPrefs=Object.freeze({open,emailText});
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",bind,{once:true});else bind();
})(globalThis);

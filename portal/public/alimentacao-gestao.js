"use strict";
const el=id=>document.getElementById(id);
const api=new URL("api/alimentacao/gestao",location.href);
const brl=v=>Number(v).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
const status={registrado:"Registrado",visualizado:"Visualizado",producao:"Em produção",pronto:"Pronto",transporte:"Em transporte",entregue:"Entregue",cancelado:"Cancelado",revisao:"Em revisão",aguardando_nf:"Aguardando nota fiscal",aguardando_pagamento:"Aguardando pagamento",pago:"Pago"};
const next={registrado:"visualizado",visualizado:"producao",producao:"pronto",pronto:"transporte",transporte:"entregue"};
let busy=false;
async function request(path="",body){
 const u=new URL(api.href+(path?"/"+path:""));if(body===undefined)u.searchParams.set("dia",el("dia").value);
 const r=await fetch(u,{credentials:"same-origin",...(body===undefined?{}:{method:"POST",headers:{"Content-Type":"application/json","X-Portal":"1"},body:JSON.stringify(body)})});
 let data;try{data=await r.json()}catch{}if(!r.ok)throw Error(data?.erro||"Acesso administrativo necessário ou serviço indisponível.");return data;
}
function node(tag,value){const n=document.createElement(tag);n.textContent=value;return n;}
function card(title,...lines){const n=node("article","");n.append(node("h3",title),...lines.map(x=>node("p",x)));return n;}
function render(id,items,fn){const n=el(id);n.replaceChildren(...items.map(fn));if(!items.length)n.append(node("p","Nenhum registro."));}
function options(name,items){for(const s of document.querySelectorAll("select[name='"+name+"']")){const old=s.value;s.replaceChildren(new Option("Selecione",""),...items.map(x=>new Option(x.nome,String(x.id))));s.value=old;}}
async function operate(fn){if(busy)return;busy=true;try{await fn();await load();el("mensagem").textContent="Operação concluída."}catch(e){el("mensagem").textContent=e.message}finally{busy=false}}
async function load(){
 const d=await request();options("restauranteId",d.restaurantes.filter(x=>Number(x.ativo)));options("refeicaoId",d.refeicoes.filter(x=>Number(x.ativo)));
 const valid=d.pedidos.filter(p=>p.status!=="cancelado");const metrics=[["Pedidos",valid.length],["Em produção",valid.filter(p=>p.status==="producao").length],["Entregues",valid.filter(p=>p.status==="entregue").length],["Custo previsto",brl(valid.reduce((a,p)=>a+Number(p.preco),0))]];
 render("indicadores",metrics,x=>card(x[0],String(x[1])));
 render("pedidos",d.pedidos,p=>{const c=card(p.refeicao,p.colaborador||"Colaborador #"+p.usuario_id,status[p.status]||p.status,brl(p.preco));if(next[p.status]){const b=node("button","Marcar: "+status[next[p.status]]);b.onclick=()=>operate(()=>request("pedidos/"+p.id+"/status",{status:next[p.status]}));c.append(b);}return c;});
 render("lista-restaurantes",d.restaurantes,x=>card(x.nome,x.cnpj||"",x.contato_id?"Fornecedor central #"+x.contato_id:"Cadastro anterior · selecione o fornecedor para vincular"));
 render("lista-acessos",d.restaurantes,x=>acessoRestaurante(x));
 render("lista-refeicoes",d.refeicoes,x=>cartaoRefeicao(x));
 render("lista-cardapios",d.cardapios,x=>card(d.refeicoes.find(r=>String(r.id)===String(x.refeicao_id))?.nome||"Refeição",brl(x.preco),String(x.limite)));
 render("lista-mimos",d.mimos,x=>card(x.nome,"Aceitos: "+x.aceitos+" de "+x.quantidade));
 render("lista-fechamentos",d.fechamentos,x=>financeiro(card("Fechamento #"+x.id,d.restaurantes.find(r=>String(r.id)===String(x.restaurante_id))?.nome||"Restaurante",brl(x.total),status[x.status]||x.status),x));
}
el("dia").value=new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date());
for(const input of document.querySelectorAll("form input[type=date]"))input.value=el("dia").value;
for(const f of document.querySelectorAll("form:not(#busca-fornecedor)"))f.addEventListener("submit",e=>{e.preventDefault();const b=Object.fromEntries(new FormData(f));if(f.id==="mimos")b.quantidade=Number(b.quantidade);if(f.id==="refeicoes"){operate(async()=>{await enviarImagem("refeicoes",new FormData(f));f.reset();el("previa-foto").hidden=true;el("previa-foto").removeAttribute("src");if(urlPrevia)URL.revokeObjectURL(urlPrevia);urlPrevia="";});}else operate(()=>request(f.id,b));});
el("atualizar").onclick=()=>operate(async()=>{});
load().catch(e=>el("mensagem").textContent=e.message);

function documento(c,f,tipo,upload){const b=node("button",upload?(tipo==="nf"?"Anexar nota fiscal":"Anexar comprovante de pagamento"):(tipo==="nf"?"Baixar nota fiscal":"Baixar comprovante"));b.onclick=()=>{if(upload){const input=document.createElement("input");input.type="file";input.accept="application/pdf";input.onchange=()=>{const file=input.files[0];if(!file)return;if(file.size>5*1024*1024){el("mensagem").textContent="Limite de 5 MB.";return;}if(tipo==="pagamento"&&!confirm("Confirma que o pagamento foi efetivamente realizado?"))return;operate(async()=>{const form=new FormData();form.append("arquivo",file);if(tipo==="pagamento"){const data=prompt("Data efetiva do pagamento (AAAA-MM-DD). Se já baixado no financeiro, deixe em branco.","");if(data===null)throw Error("Operação cancelada.");const conta=prompt("Conta financeira utilizada. Se já baixado, deixe em branco.","");if(conta===null)throw Error("Operação cancelada.");const valor=prompt("Valor efetivamente pago nesta baixa, em reais (ex.: 150,00). Se já baixado integralmente, deixe em branco.","");if(valor===null)throw Error("Operação cancelada.");form.append("data",data);form.append("conta",conta);form.append("valor",valor);}const r=await fetch(api.href+"/fechamentos/"+f.id+"/"+tipo,{method:"POST",headers:{"X-Portal":"1"},credentials:"same-origin",body:form});if(!r.ok)throw Error("Não foi possível anexar o documento.");});};input.click();}else{operate(async()=>{const r=await fetch(api.href+"/fechamentos/"+f.id+"/"+tipo,{headers:{"X-Portal":"1"},credentials:"same-origin"});if(!r.ok)throw Error("Documento indisponível.");const url=URL.createObjectURL(await r.blob());const a=document.createElement("a");a.href=url;a.download=tipo+"-"+f.id+".pdf";a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);});}};c.append(b);}
function financeiro(c,f){if(f.status==="revisao"){const b=node("button","Aprovar fechamento");b.onclick=()=>{const vencimento=prompt("Data de vencimento (AAAA-MM-DD) do lançamento em Contas a Pagar.",el("dia").value);if(vencimento&&confirm("Aprovar e gerar título financeiro?"))operate(()=>request("fechamentos/"+f.id+"/aprovar",{vencimento}));};c.append(b);}if(f.status==="aguardando_nf")documento(c,f,"nf",true);if(["aguardando_pagamento","pago"].includes(f.status))documento(c,f,"nf",false);if(f.status==="aguardando_pagamento")documento(c,f,"pagamento",true);if(f.status==="pago"){c.classList.add("pago");documento(c,f,"pagamento",false);}return c;}

let paginaFornecedores=1;
async function pesquisarFornecedores(){
 const busca=el("busca-fornecedor").elements.busca.value;
 const url=new URL(api.href+"/fornecedores");url.searchParams.set("busca",busca);url.searchParams.set("pagina",paginaFornecedores);
 const r=await fetch(url,{credentials:"same-origin",cache:"no-store"});const d=await r.json();if(!r.ok)throw Error(d.erro||"Não foi possível consultar fornecedores.");
 const select=el("restaurantes").elements.contatoId;
 select.replaceChildren(new Option("Selecione um fornecedor",""),...d.registros.map(f=>new Option(f.nome+" · "+f.documento,String(f.id))));
 if(!d.registros.length)el("mensagem").textContent="Nenhum fornecedor encontrado. Cadastre-o na central.";
 else el("mensagem").textContent=d.mais?"Primeiros 50 fornecedores. Refine a pesquisa.":"Fornecedores localizados: "+d.registros.length;
}
el("busca-fornecedor").onsubmit=e=>{e.preventDefault();paginaFornecedores=1;pesquisarFornecedores().catch(e=>el("mensagem").textContent=e.message);};
function acessoRestaurante(x){
 const c=card(x.nome,x.acesso_ativo?"Acesso ativo até "+new Date(x.expira_em).toLocaleString("pt-BR"):"Acesso não concedido ou expirado");
 const link=document.createElement("input");link.readOnly=true;link.hidden=true;link.setAttribute("aria-label","Link privado do restaurante");
 const copy=node("button","Copiar link");copy.hidden=true;copy.onclick=async()=>{try{await navigator.clipboard.writeText(link.value);el("mensagem").textContent="Link copiado."}catch{link.select();el("mensagem").textContent="Selecione e copie o link manualmente."}};

 const credencial=document.createElement("input");credencial.readOnly=true;credencial.hidden=true;credencial.setAttribute("aria-label","Credencial de acesso do restaurante");
 const copiaCred=node("button","Copiar credencial");copiaCred.hidden=true;copiaCred.onclick=async()=>{try{await navigator.clipboard.writeText(credencial.value);el("mensagem").textContent="Credencial copiada."}catch{credencial.select();el("mensagem").textContent="Copie a credencial selecionada manualmente."}};
 const acessoApi=new URL("api/alimentacao-fornecedor/credencial/"+x.id,location.href);
 function exibirAcesso(token){const url=new URL("alimentacao-restaurante.html",location.href);url.hash="acesso="+encodeURIComponent(token);link.value=url.href;link.hidden=false;copy.hidden=false;credencial.value=token;credencial.hidden=false;copiaCred.hidden=false;}
 const verLink=node("button","Visualizar link e credencial");verLink.disabled=!Number(x.acesso_ativo);
 const recuperarLink=node("button","Registrar link anterior");recuperarLink.hidden=true;
 recuperarLink.onclick=async()=>{const raw=prompt("Cole o link privado original ou a credencial já enviada ao restaurante. O acesso atual não será substituído.");if(!raw)return;let token=raw.trim();try{const u=new URL(token);if(u.origin!==location.origin||!u.pathname.endsWith("/alimentacao-restaurante.html"))throw Error("Link inválido.");token=new URLSearchParams(u.hash.slice(1)).get("acesso")||"";}catch{if(!/^[a-f0-9]{64}$/.test(token)){el("mensagem").textContent="Informe o link completo original ou a credencial de 64 caracteres.";return;}}
 recuperarLink.disabled=true;try{const r=await fetch(acessoApi.href+"/recuperar",{method:"POST",credentials:"same-origin",headers:{"X-Portal":"1","Content-Type":"application/json"},body:JSON.stringify({token})});const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.erro||"Não foi possível registrar o acesso.");exibirAcesso(token);recuperarLink.hidden=true;el("mensagem").textContent="Link anterior registrado. A validade e o acesso permanecem iguais.";}catch(e){el("mensagem").textContent=e.message}finally{recuperarLink.disabled=false}};
 verLink.onclick=async()=>{verLink.disabled=true;try{const r=await fetch(acessoApi,{credentials:"same-origin",cache:"no-store"});const d=await r.json().catch(()=>({}));if(!r.ok){recuperarLink.hidden=d.codigo!=="LINK_ANTIGO";throw Error(d.erro||"Não foi possível consultar o acesso.");}exibirAcesso(d.token);recuperarLink.hidden=true;el("mensagem").textContent="Link e credencial atuais consultados, sem renovação.";}catch(e){el("mensagem").textContent=e.message}finally{verLink.disabled=!Number(x.acesso_ativo)}};
 const gerar=node("button","Gerar novo link de acesso");
 gerar.onclick=async()=>{if(x.acesso_ativo&&!confirm("Gerar um novo link invalida o anterior. Continuar?"))return;gerar.disabled=true;try{const r=await fetch(new URL("api/alimentacao-fornecedor/credencial/"+x.id,location.href),{method:"POST",credentials:"same-origin",headers:{"X-Portal":"1","Content-Type":"application/json"},body:"{}"});const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.erro||"Não foi possível gerar o acesso.");exibirAcesso(d.token);recuperarLink.hidden=true;link.select();x.acesso_ativo=1;verLink.disabled=false;c.querySelector("p").textContent="Acesso ativo · validade de 30 dias";el("mensagem").textContent="Link privado gerado. Compartilhe apenas com o restaurante.";}catch(e){el("mensagem").textContent=e.message}finally{gerar.disabled=false}};
 const revogar=node("button","Revogar acesso");revogar.onclick=async()=>{if(!confirm("Revogar o acesso deste restaurante?"))return;revogar.disabled=true;try{const r=await fetch(new URL("api/alimentacao-fornecedor/revogar/"+x.id,location.href),{method:"POST",credentials:"same-origin",headers:{"X-Portal":"1","Content-Type":"application/json"},body:"{}"});if(!r.ok)throw Error("Não foi possível revogar.");link.value="";link.hidden=true;copy.hidden=true;credencial.value="";credencial.hidden=true;copiaCred.hidden=true;recuperarLink.hidden=true;verLink.disabled=true;x.acesso_ativo=0;c.querySelector("p").textContent="Acesso revogado";el("mensagem").textContent="Acesso revogado.";}catch(e){el("mensagem").textContent=e.message}finally{revogar.disabled=false}};
 const resumo=node("div","");resumo.className="permissoes-salvas";resumo.append(node("strong","Permissões atualmente salvas"));for(const [label,allowed] of [["Pedidos e produção",x.pode_pedidos],["Financeiro e documentos",x.pode_financeiro],["Gerar fechamento",Number(x.pode_financeiro)&&Number(x.pode_fechar)]]){const line=node("p",(Number(allowed)?"Liberado — ":"Bloqueado — ")+label);line.className=Number(allowed)?"perm-sim":"perm-nao";resumo.append(line);}c.append(resumo,node("strong","Editar permissões"));const perms={};for(const [key,title,value] of [["pedidos","Ver pedidos e atualizar produção",x.pode_pedidos],["financeiro","Ver financeiro, notas e comprovantes",x.pode_financeiro],["fechar","Gerar fechamento",x.pode_fechar]]){const l=node("label","");l.className="permissao-linha";const b=document.createElement("input");b.type="checkbox";b.checked=Boolean(Number(value));l.append(b,node("span",title));perms[key]=b;c.append(l);}
 perms.financeiro.onchange=()=>{if(!perms.financeiro.checked)perms.fechar.checked=false;perms.fechar.disabled=!perms.financeiro.checked;};perms.financeiro.onchange();
 const save=node("button","Salvar permissões");save.onclick=()=>operate(()=>request("restaurantes/"+x.id+"/visibilidade",Object.fromEntries(Object.entries(perms).map(([k,b])=>[k,b.checked]))));
 const contato=node("button","Consultar contato / comunicação");contato.onclick=async()=>{contato.disabled=true;try{const d=await request("restaurantes/"+x.id+"/contato");const area=node("div","");const phone=(d.celular||d.telefone||"").replace(/\D/g,"");if(phone.length===10||phone.length===11||((phone.length===12||phone.length===13)&&phone.startsWith("55"))){const a=node("a","Abrir WhatsApp");a.href="https://wa.me/"+(phone.length<=11?"55":"")+phone;a.target="_blank";a.rel="noopener noreferrer";area.append(a);}if(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)){const a=node("a","Enviar e-mail");a.href="mailto:"+encodeURIComponent(d.email);area.append(a);}area.append(node("p",[d.telefone,d.celular,d.email].filter(Boolean).join(" · ")||"Nenhum contato disponível no cadastro central."));c.append(area);}catch(e){el("mensagem").textContent=e.message;contato.disabled=false;}};
 const ver=node("button","Visualizar como restaurante");ver.onclick=()=>verPrevia(x.id);const acoes=node("div","");acoes.className="acesso-acoes";acoes.append(save,ver,verLink,copy,copiaCred,recuperarLink,gerar,revogar,contato);c.append(acoes,link,credencial);return c;
}

let urlPrevia="";
el("refeicoes").elements.foto.onchange=e=>{
 if(urlPrevia)URL.revokeObjectURL(urlPrevia);urlPrevia="";
 const f=e.target.files[0],img=el("previa-foto");
 img.hidden=true;img.removeAttribute("src");
 if(!f)return;
 if(f.size>5*1024*1024){e.target.value="";el("mensagem").textContent="Foto acima de 5 MB.";return;}
 const reader=new FileReader();reader.onload=()=>{if(e.target.files[0]!==f)return;img.src=String(reader.result);img.hidden=false;};reader.readAsDataURL(f);
};
async function enviarImagem(path,form){
 const r=await fetch(api.href+"/"+path,{method:"POST",credentials:"same-origin",headers:{"X-Portal":"1"},body:form});
 const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.erro||"Não foi possível salvar a refeição ou foto.");return d;
}
function cartaoRefeicao(x){
 const c=card(x.nome,x.descricao||"",brl(x.preco));
 if(Number(x.tem_foto)){const img=document.createElement("img");img.src=api.href+"/refeicoes/"+x.id+"/foto?at="+Date.now();img.alt="Foto de "+x.nome;img.loading="lazy";img.className="foto-refeicao";c.prepend(img);}
 const b=node("button",Number(x.tem_foto)?"Trocar foto":"Anexar foto");
 b.onclick=()=>{const input=document.createElement("input");input.type="file";input.accept="image/jpeg,image/png,image/webp";input.onchange=()=>{const f=input.files[0];if(!f)return;if(f.size>5*1024*1024){el("mensagem").textContent="Foto acima de 5 MB.";return;}operate(()=>{const form=new FormData();form.append("foto",f);return enviarImagem("refeicoes/"+x.id+"/foto",form);});};input.click();};c.append(b);return c;
}
async function verPrevia(id){
 const modal=el("previa-restaurante"),body=el("previa-conteudo");
 body.textContent="Consultando permissões salvas…";el("previa-titulo").textContent="Prévia do portal";if(!modal.open)modal.showModal();
 try{
  const d=await request("restaurantes/"+id+"/previa");el("previa-titulo").textContent=d.restaurante;
  body.replaceChildren(node("p","Modo de consulta · nenhum pedido ou pagamento pode ser alterado."),node("p",d.acessoAtivo?"Link ativo · "+new Date(d.expiraEm).toLocaleString("pt-BR"):"Link inativo — esta é uma prévia das permissões configuradas."));
  function sec(title){const s=node("section","");s.append(node("h3",title));body.append(s);return s;}
  const p=sec("Permissões salvas");for(const [label,value] of [["Pedidos e produção",d.podePedidos],["Financeiro e documentos",d.podeFinanceiro],["Gerar fechamento",d.podeFechar]]){const line=node("p",(value?"Liberado: ":"Bloqueado: ")+label);line.className=value?"perm-sim":"perm-nao";p.append(line);}
  if(d.podePedidos){const s=sec("Pedidos do dia · "+d.dia);s.append(node("p",d.pedidos.length+" pedidos"));for(const x of d.pedidos)s.append(card(x.colaborador,x.refeicao,status[x.status]||x.status));}
  if(d.podeFinanceiro){const s=sec("Fechamentos financeiros");if(d.podeFechar)s.append(node("p","O restaurante pode gerar fechamentos."));if(!d.fechamentos.length)s.append(node("p","Nenhum fechamento."));for(const f of d.fechamentos)s.append(card("Fechamento #"+f.id,brl(f.total),status[f.status]||f.status));}
 }catch(e){body.textContent=e.message;}
}
el("fechar-previa").onclick=()=>el("previa-restaurante").close();

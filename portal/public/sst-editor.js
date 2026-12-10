(() => {
  const tituloEpi="Declaração de ciência e treinamento — Procedimento de gestão de EPI";
  const padrao=[
    ["titulo","1. Declaração"],
    ["texto","Referência PR-SST-004 · Procedimento de Gestão de Equipamentos de Proteção Individual (EPI) · NR-6 e NR-1"],
    ["texto","Local e data do treinamento: [preencher antes de enviar]"],
    ["texto","Empregado: {{nome}}\nCPF: {{cpf}}\nFunção: {{funcao}}\nSetor: {{setor}}"],
    ["texto","Declaro que recebi orientação e treinamento referente ao Procedimento de Gestão de Equipamentos de Proteção Individual (PR-SST-004) adotado pela RodrinoxPro. Fui orientado(a) sobre a importância dos EPIs, sua utilização correta e os cuidados necessários para conservação, higienização, guarda e substituição."],
    ["texto","Conteúdo abordado: importância dos EPIs na prevenção de acidentes e doenças ocupacionais; responsabilidades do empregador e do trabalhador; identificação e adequação dos equipamentos aos riscos; Certificado de Aprovação (CA), quando aplicável; utilização, ajuste e retirada; conservação, higienização e armazenamento; comunicação de danos, perdas ou irregularidades; substituição e reposição; registro e controle individual dos EPIs."],
    ["texto","Declaro que tive oportunidade de esclarecer dúvidas, compreendi as orientações recebidas e estou ciente de minhas responsabilidades. Comprometo-me a utilizar corretamente os EPIs fornecidos, cumprir as orientações de segurança e comunicar à liderança qualquer dano, irregularidade ou necessidade de substituição."],
    ["titulo","Ciência do empregado"],
    ["texto","Confirmo que recebi as orientações e instruções descritas nesta declaração."]
  ].map(([estilo,texto])=>({estilo,texto,alinhar:"esquerda"}));
  window.abrirEditorSst=async ({documentos,request,assinar,atualizar})=>{
    const dialog=document.createElement("dialog");
    dialog.className="sst-editor";
    dialog.innerHTML=`<section><header><h2>Criar documento digital</h2><button data-close aria-label="Fechar">×</button></header>
      <label>Modelo<select data-modelo><option value="">Documento em branco</option><option value="epi">Declaração de ciência e treinamento de EPI</option></select></label>
      <label>Título<input maxlength="200" data-titulo></label>
      <div class="sst-paper" data-blocos></div>
      <div class="sst-bar"><button data-add>Adicionar parágrafo</button><select aria-label="Campo do colaborador" data-campo><option value="">Inserir campo…</option></select></div>
      <label><span><input type="checkbox" data-instrutor> Solicitar assinatura do autor como instrutor antes do envio</span></label>
      <div class="sst-bar"><button data-preview>Visualizar documento</button><button data-download>Baixar prévia</button><button data-save>Salvar modelo</button><button data-sign>Assinar como instrutor</button></div>
      <label>Destinatário<select data-pessoa><option value="">Selecione quem deve assinar</option><option value="todos">Todos os colaboradores ativos</option></select></label>
      <button data-send>Enviar para assinatura</button><p role="status" aria-live="polite"></p></section>`;
    document.body.append(dialog);
    const el=k=>dialog.querySelector("[data-"+k+"]"),status=dialog.querySelector("[role=status]");
    const modelos=new Map();
    function incluir(d){
      let m;try{m=JSON.parse(d.corpo);}catch{return;}
      if(m?.tipo!=="sst-modelo-v1")return;
      modelos.set(String(d.id),{...d,m});el("modelo").add(new Option(d.titulo+" · #"+d.id,d.id));
    }
    documentos.forEach(incluir);
    let foco,id,busy=false;
    function controles(){
      el("save").disabled=busy||Boolean(id);
      el("send").disabled=busy||!id||!el("pessoa").value;
      el("sign").disabled=busy||!id||!el("instrutor").checked;
    }
    function mudou(){id=null;controles();}
    function bloco(b={}){
      const row=document.createElement("div");row.className="sst-paragrafo";
      row.innerHTML='<div class="sst-bar"><select aria-label="Estilo"><option value="texto">Parágrafo</option><option value="titulo">Título</option><option value="negrito">Negrito</option><option value="lista">Marcador</option></select><select aria-label="Alinhamento"><option value="esquerda">Esquerda</option><option value="centro">Centro</option><option value="direita">Direita</option></select><button aria-label="Remover parágrafo">Remover</button></div><textarea aria-label="Texto do parágrafo" rows="3"></textarea>';
      const [estilo,alinhar]=row.querySelectorAll("select"),area=row.querySelector("textarea");
      estilo.value=b.estilo||"texto";alinhar.value=b.alinhar||"esquerda";area.value=b.texto||"";
      const desenhar=()=>{area.style.fontWeight=["titulo","negrito"].includes(estilo.value)?"700":"400";area.style.fontSize=estilo.value==="titulo"?"1.18rem":"1rem";area.style.textAlign={centro:"center",direita:"right",esquerda:"left"}[alinhar.value];};
      area.onfocus=()=>{foco=area;};row.oninput=()=>{desenhar();mudou();};
      row.querySelector("button").onclick=()=>{row.remove();mudou();};desenhar();el("blocos").append(row);return area;
    }
    function carregar(){
      const k=el("modelo").value,d=modelos.get(k);
      el("titulo").value=d?.titulo||(k==="epi"?tituloEpi:"");el("instrutor").checked=d?.m.instrutor??(k==="epi");
      el("blocos").replaceChildren();(d?.m.blocos||(k==="epi"?padrao:[{}])).forEach(bloco);
      id=d?.id;foco=null;status.textContent="";controles();
    }
    async function agir(fn){
      if(busy)return;busy=true;dialog.querySelector("section").inert=true;controles();
      try{await fn();}catch(e){status.textContent=e.message;}finally{busy=false;dialog.querySelector("section").inert=false;controles();}
    }
    el("modelo").onchange=carregar;el("titulo").oninput=el("instrutor").onchange=mudou;
    el("pessoa").onchange=controles;el("add").onclick=()=>{bloco().focus();mudou();};
    for(const k of ["nome","cpf","matricula","funcao","setor"])el("campo").add(new Option(k,k));
    el("campo").onchange=()=>{const area=foco?.isConnected?foco:el("blocos").querySelector("textarea")||bloco();const k=el("campo").value;if(k){area.setRangeText("{{"+k+"}}",area.selectionStart,area.selectionEnd,"end");area.focus();mudou();el("campo").value="";}};
    function conteudo(){
      const titulo=el("titulo").value.trim(),blocos=Array.from(el("blocos").children,row=>({texto:row.querySelector("textarea").value.trim(),estilo:row.querySelectorAll("select")[0].value,alinhar:row.querySelectorAll("select")[1].value})).filter(b=>b.texto);
      if(!titulo||!blocos.length)throw Error("Preencha o título e o texto.");
      return {titulo,blocos,corpo:JSON.stringify({tipo:"sst-modelo-v1",blocos,instrutor:el("instrutor").checked})};
    }
    async function previa(baixar){
      const {titulo,corpo}=conteudo();
      const usuario=Number(el("pessoa").value)||null;
      const r=await fetch("/colaborador/api/sst/previa.pdf",{method:"POST",headers:{"Content-Type":"application/json","X-Portal":"1"},cache:"no-store",body:JSON.stringify({titulo,corpo,usuario,documento:Number(id)||null})});
      if(!r.ok)throw Error((await r.json().catch(()=>({}))).erro||"Não foi possível abrir a prévia.");
      const url=URL.createObjectURL(await r.blob());
      const link=document.createElement("a");link.href=url;link.download=titulo+" - prévia.pdf";link.textContent="Baixar PDF";
      if(baixar){link.click();setTimeout(()=>URL.revokeObjectURL(url),60000);return;}
      const visor=document.createElement("dialog");
      visor.innerHTML='<section style="width:min(840px,84vw)"><header><strong>Prévia do documento</strong> <button type="button">Fechar</button></header><iframe title="Prévia do documento em PDF" style="width:100%;height:68vh;border:0"></iframe></section>';
      visor.querySelector("header").append(link);visor.querySelector("iframe").src=url;
      visor.querySelector("button").onclick=()=>visor.close();
      visor.onclose=()=>{visor.remove();URL.revokeObjectURL(url);};
      document.body.append(visor);visor.showModal();
    }
    el("preview").onclick=()=>agir(()=>previa(false));
    el("download").onclick=()=>agir(()=>previa(true));
    el("save").onclick=()=>agir(async()=>{
      const {titulo,corpo,blocos}=conteudo();
      if(blocos.some(b=>b.texto.includes("[preencher antes de enviar]")))throw Error("Informe o local e a data do treinamento.");
      const r=await request("/",{titulo,categoria:"Documentos para colaboradores",corpo});
      incluir({id:r.id,titulo,corpo});el("modelo").value=String(r.id);id=r.id;status.textContent="Modelo salvo. Escolha quem deve assinar.";
    });
    el("sign").onclick=()=>{const d=modelos.get(String(id));assinar({...d,corpo:d.m.blocos.map(b=>b.texto).join("\n\n")},()=>{status.textContent="Assinatura do instrutor registrada.";});};
    el("send").onclick=()=>agir(async()=>{
      const alvo=el("pessoa").value;
      if(alvo==="todos"&&!confirm("Enviar uma via individual para todos os colaboradores ativos?"))return;
      const r=await request("/distribuicao/documentos/"+id+"/enviar",{tipo:alvo==="todos"?"todos":"pessoa",alvo:Number(alvo)});
      status.textContent=r.enviados+" via(s) enviada(s). "+r.existentes+" já enviada(s).";
    });
    el("close").onclick=()=>dialog.close();dialog.onclose=()=>{dialog.remove();atualizar();};carregar();dialog.showModal();
    try{const pub=await request("/distribuicao/publicos");for(const p of pub.pessoas)el("pessoa").add(new Option(p.nome,p.id));}catch(e){status.textContent=e.message;}
  };
})();

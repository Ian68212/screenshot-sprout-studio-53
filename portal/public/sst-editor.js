(() => {
  if(!document.querySelector('link[href*="/sst-visor.css"]')){
    const css=document.createElement("link");css.rel="stylesheet";css.href="/colaborador/sst-visor.css?v=editor-3";document.head.append(css);
  }
  window.visualizarSst = async function(titulo, resposta, nomeSugerido) {
    const d = document.createElement("dialog");
    d.className = "sst-visor";
    d.setAttribute("aria-label", "Visualização de documento");
    d.innerHTML = '<header><div><small>Segurança do Trabalho</small><h2></h2></div><nav><a data-open target="_blank" rel="noopener" hidden>Abrir em nova aba</a><a data-download hidden>Baixar</a><button data-close>Fechar</button></nav></header><main><p role="status">Carregando documento…</p><div data-page></div></main><footer hidden><button data-prev>Anterior</button><span aria-live="polite"></span><button data-next>Próxima</button></footer>';
    const el = selector => d.querySelector(selector);
    const area = el("[data-page]"), status = el("[role=status]"), rodape = el("footer");
    const baixar = el("[data-download]"), abrir = el("[data-open]");
    let url, task, pagina = 1, ocupado = false;
    el("h2").textContent = titulo;
    el("[data-close]").onclick = () => d.close();
    d.onclose = () => { d.remove(); if(task) task.destroy().catch(()=>{}); if(url) URL.revokeObjectURL(url); };
    document.body.append(d); d.showModal();
    try {
      const r = await resposta;
      if(!r.ok) {
        const detalhe = await r.json().catch(()=>null);
        throw Error(detalhe?.erro || "O documento está indisponível (" + r.status + ").");
      }
      const arquivo = await r.blob();
      if(!d.open) return;
      if(!arquivo.size || arquivo.type.includes("text/html")) throw Error("O portal não retornou o arquivo. Reabra sua sessão e tente novamente.");
      url = URL.createObjectURL(arquivo);
      const disposicao = r.headers.get("Content-Disposition") || "";
      const salvo = disposicao.match(/filename="([^"]+)"/i)?.[1];
      baixar.href = url; baixar.download = salvo || nomeSugerido || titulo; baixar.hidden = false;
      if(arquivo.type.startsWith("image/")){
        const img = document.createElement("img"); img.src=url; img.alt=titulo; area.append(img); status.hidden=true; return;
      }
      if(arquivo.type !== "application/pdf"){ status.textContent="Baixe o arquivo para abrir no aplicativo correspondente."; return; }
      abrir.href = url; abrir.hidden = false;
      const pdfjs = await import("/colaborador/assistencia/leitor/pdf.min.js");
      if(!d.open)return;
      pdfjs.GlobalWorkerOptions.workerSrc = "/colaborador/assistencia/leitor/pdf.worker.min.js";
      const data = new Uint8Array(await arquivo.arrayBuffer());
      if(!d.open)return;
      task = pdfjs.getDocument({data, isEvalSupported:false, useSystemFonts:true, useWasm:false});
      const pdf = await task.promise;
      async function mostrar(numero) {
        if(ocupado || !d.open)return;
        ocupado=true; el("[data-prev]").disabled=el("[data-next]").disabled=true;
        try{
          const page = await pdf.getPage(numero);
          if(!d.open)return;
          const base = page.getViewport({scale:1});
          const w = Math.min(area.clientWidth || 800,1000);
          const viewport = page.getViewport({scale:Math.min(w/base.width*Math.min(devicePixelRatio || 1,2), 2500/base.height, 2000/base.width)});
          const canvas=document.createElement("canvas");
          canvas.setAttribute("aria-label","Página "+numero+" de "+pdf.numPages);
          canvas.width=Math.ceil(viewport.width); canvas.height=Math.ceil(viewport.height);
          await page.render({canvas,viewport}).promise;
          if(!d.open)return;
          area.replaceChildren(canvas); pagina=numero; status.hidden=true;
          el("footer span").textContent="Página "+pagina+" de "+pdf.numPages;
          rodape.hidden=false; el("main").scrollTop=0;
        }catch{status.hidden=false;status.textContent="Não foi possível exibir esta página. Use Abrir em nova aba ou Baixar.";}
        finally{ocupado=false;el("[data-prev]").disabled=pagina<=1;el("[data-next]").disabled=pagina>=pdf.numPages;}
      }
      el("[data-prev]").onclick=()=>mostrar(pagina-1);
      el("[data-next]").onclick=()=>mostrar(pagina+1);
      await mostrar(1);
    }catch(e){ if(d.open)status.textContent=url?"Use Abrir em nova aba ou Baixar para consultar o arquivo.":e.message; }
  };
})();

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
  window.configurarIdentificacaoSst=async function(request,opts={}){
    const d=document.createElement("dialog");d.className="sst-editor";d.style.width="min(560px,92vw)";
    d.innerHTML='<section><header><h2>Identificação do colaborador</h2><button data-close>×</button></header><p>Selecione e ordene os campos automáticos.</p><div data-fields></div><b>Prévia</b><div data-preview style="background:#edf3f8;padding:12px"></div><p role="status"></p><div class="sst-bar"><button data-reset>Restaurar padrão</button><button data-save disabled>Salvar configuração</button></div></section>';
    document.body.append(d);d.onclose=()=>d.remove();d.querySelector("[data-close]").onclick=()=>d.close();d.showModal();
    const status=d.querySelector("[role=status]"),save=d.querySelector("[data-save]");
    try{
      const config=await request("/identificacao");if(!opts.apply&&!config.podeConfigurar)throw Error("Sem permissão para alterar a configuração global.");
      let keys=[...(opts.campos??config.campos)];
      const labels={nome:"Nome completo",cpf:"CPF",matricula:"Matrícula",funcao:"Função",setor:"Setor",admissao:"Data de admissão",rg:"RG"},examples={nome:"João da Silva",cpf:"000.000.000-00",matricula:"00125",funcao:"Operador",setor:"Produção",admissao:"01/03/2024",rg:"00.000.000-0"};
      function render(){const area=d.querySelector("[data-fields]");area.replaceChildren();
        for(const k of [...keys,...Object.keys(labels).filter(k=>!keys.includes(k))]){
          const row=document.createElement("div");row.style.cssText="display:flex;align-items:center;gap:8px;padding:6px 0";
          const label=document.createElement("label");label.style.flex="1";const check=document.createElement("input");check.type="checkbox";check.checked=keys.includes(k);label.append(check,document.createTextNode(" "+labels[k]));row.append(label);
          check.onchange=()=>{keys=check.checked?[...keys,k]:keys.filter(x=>x!==k);render();};
          for(const [dir,t] of [[-1,"↑"],[1,"↓"]]){const b=document.createElement("button");b.textContent=t;b.setAttribute("aria-label",t+" "+labels[k]);const i=keys.indexOf(k);b.disabled=i<0||i+dir<0||i+dir>=keys.length;b.onclick=()=>{[keys[i],keys[i+dir]]=[keys[i+dir],keys[i]];render();};row.append(b);}area.append(row);
        }d.querySelector("[data-preview]").textContent=keys.map(k=>labels[k]+": "+examples[k]).join(" | ")||"Sem identificação";
      }
      d.querySelector("[data-reset]").onclick=()=>{keys=["nome","cpf","matricula"];render();};
      if(opts.apply){const b=document.createElement("button");b.textContent="Usar padrão global";d.querySelector(".sst-bar").prepend(b);b.onclick=()=>{opts.apply(null);d.close();};}
      save.disabled=false;save.onclick=async()=>{save.disabled=true;try{if(opts.apply)opts.apply([...keys]);else await request("/identificacao",{campos:keys,revisao:config.revisao});d.close();}catch(e){status.textContent=e.message;save.disabled=false;}};render();
    }catch(e){status.textContent=e.message;}
  };
  window.abrirEditorSst=async ({documentos,request,assinar,atualizar})=>{
    const dialog=document.createElement("dialog");
    dialog.className="sst-editor";
    dialog.innerHTML=`<section><header><h2>Criar documento digital</h2><button data-close aria-label="Fechar">×</button></header>
      <label>Modelo<select data-modelo><option value="">Documento em branco</option></select></label>
      <div class="sst-bar"><button type="button" data-excluir-modelo hidden>Excluir modelo</button></div>
      <label>Título<input maxlength="200" data-titulo></label><div class="sst-bar"><button data-identificacao>Identificação deste modelo</button><button data-global hidden>Configuração global</button></div>
      <div class="sst-paper" data-blocos></div>
      <div class="sst-bar"><button data-add>Adicionar parágrafo</button></div>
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
      modelos.set(String(d.id),{...d,m});el("modelo").add(new Option(d.titulo,d.id));
    }
    let podeExcluir=false;
    let foco,id,busy=false,identificacao=null;
    function controles(){
      el("excluir-modelo").hidden=!podeExcluir || !el("modelo").value;
      el("excluir-modelo").disabled=busy;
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
      id=d?.id;identificacao=d?.m.identificacao??null;el("identificacao").textContent=identificacao===null?"Identificação: padrão global":"Identificação personalizada";foco=null;status.textContent="";controles();
    }
    async function agir(fn){
      if(busy)return;busy=true;dialog.querySelector("section").inert=true;controles();
      try{await fn();}catch(e){status.textContent=e.message;}finally{busy=false;dialog.querySelector("section").inert=false;controles();}
    }
    el("identificacao").onclick=()=>window.configurarIdentificacaoSst(request,{campos:identificacao,apply:v=>{identificacao=v;el("identificacao").textContent=v===null?"Identificação: padrão global":"Identificação personalizada";mudou();status.textContent="Identificação alterada. Salve o modelo.";}});
    el("global").onclick=()=>window.configurarIdentificacaoSst(request);
    request("/identificacao").then(v=>{el("global").hidden=!v.podeConfigurar;}).catch(()=>{});
    el("excluir-modelo").onclick=()=>agir(async()=>{
      const select=el("modelo"), opcao=select.selectedOptions[0];
      if(!podeExcluir || !opcao?.value)return;
      if(!confirm('Excluir o modelo “'+opcao.text+'” da lista para todos os usuários? Os documentos já criados e as assinaturas serão preservados.'))return;
      await request("/modelos/"+encodeURIComponent(opcao.value)+"/excluir",{});
      modelos.delete(opcao.value);opcao.remove();select.value="";carregar();status.textContent="Modelo excluído da lista.";
    });
    el("modelo").onchange=carregar;el("titulo").oninput=el("instrutor").onchange=mudou;
    el("pessoa").onchange=controles;el("add").onclick=()=>{bloco().focus();mudou();};

    function conteudo(){
      const titulo=el("titulo").value.trim(),blocos=Array.from(el("blocos").children,row=>({texto:row.querySelector("textarea").value.trim(),estilo:row.querySelectorAll("select")[0].value,alinhar:row.querySelectorAll("select")[1].value})).filter(b=>b.texto);
      if(!titulo||!blocos.length)throw Error("Preencha o título e o texto.");
      return {titulo,blocos,corpo:JSON.stringify({tipo:"sst-modelo-v1",blocos,instrutor:el("instrutor").checked,identificacao})};
    }
    async function previa(baixar){
      const {titulo,corpo}=conteudo();
      const usuario=Number(el("pessoa").value)||null;
      const resposta=fetch("/colaborador/api/sst/previa.pdf",{method:"POST",headers:{"Content-Type":"application/json","X-Portal":"1"},cache:"no-store",body:JSON.stringify({titulo,corpo,usuario,documento:Number(id)||null})});
      if(!baixar) return window.visualizarSst(titulo,resposta,titulo+" - prévia.pdf");
      const r=await resposta;
      if(!r.ok)throw Error((await r.json().catch(()=>({}))).erro||"Não foi possível baixar a prévia.");
      const url=URL.createObjectURL(await r.blob());
      const link=document.createElement("a");link.href=url;link.download=titulo+" - prévia.pdf";
      link.click();setTimeout(()=>URL.revokeObjectURL(url),60000);
    }
    el("preview").onclick=()=>agir(()=>previa(false));
    el("download").onclick=()=>agir(()=>previa(true));
    el("save").onclick=()=>agir(async()=>{
      const {titulo,corpo,blocos}=conteudo();
      if(blocos.some(b=>b.texto.includes("[preencher antes de enviar]")))throw Error("Informe o local e a data do treinamento.");
      const chave=el("modelo").value,existente=modelos.get(chave);
      const atualizarModelo=Boolean(existente)||chave==="epi";
      const r=atualizarModelo?await request("/modelos/"+encodeURIComponent(chave)+"/atualizar",{titulo,corpo,anterior:existente?.corpo||"",tituloAnterior:existente?.titulo}):await request("/",{titulo,categoria:"Documentos para colaboradores",corpo});
      if(atualizarModelo){modelos.delete(chave);Array.from(el("modelo").options).find(o=>o.value===chave)?.remove();}
      incluir({id:r.id,titulo,corpo:r.corpo||corpo});el("modelo").value=String(r.id);id=r.id;status.textContent=atualizarModelo?"Modelo atualizado. Escolha quem deve assinar.":"Modelo salvo. Escolha quem deve assinar.";
    });
    el("sign").onclick=()=>{const d=modelos.get(String(id));assinar({...d,corpo:d.m.blocos.map(b=>b.texto).join("\n\n")},()=>{status.textContent="Assinatura do instrutor registrada.";});};
    el("send").onclick=()=>agir(async()=>{
      const alvo=el("pessoa").value;
      if(alvo==="todos"&&!confirm("Enviar uma via individual para todos os colaboradores ativos?"))return;
      const r=await request("/distribuicao/documentos/"+id+"/enviar",{tipo:alvo==="todos"?"todos":"pessoa",alvo:Number(alvo)});
      status.textContent=r.enviados+" via(s) enviada(s). "+r.existentes+" já enviada(s).";
    });
    el("close").onclick=()=>dialog.close();dialog.onclose=()=>{dialog.remove();atualizar();};carregar();dialog.showModal();
    await agir(async()=>{
      const config=await request("/modelos/excluidos");
      const ocultos=new Set(config.excluidos);podeExcluir=config.podeExcluir;
      if(!ocultos.has("epi"))el("modelo").add(new Option("Declaração de ciência e treinamento de EPI","epi"));
      documentos.filter(d=>!ocultos.has(String(d.id))).forEach(incluir);
    });
    try{const pub=await request("/distribuicao/publicos");for(const p of pub.pessoas)el("pessoa").add(new Option(p.nome,p.id));}catch(e){status.textContent=e.message;}
  };
})();

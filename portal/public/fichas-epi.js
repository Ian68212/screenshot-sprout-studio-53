(()=>{
  "use strict";
  const self="/colaborador/api/meu-sst", staff="/colaborador/api/sst/fichas-epi";
  const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const local=v=>v?new Date(v).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"}):"—";
  const human=v=>String(v??"").trim()||"—";
  const nowInput=()=>new Date(Date.now()-3*3600000).toISOString().slice(0,16);
  const toISO=v=>new Date(v+"-03:00").toISOString();
  const btn=(key,title,primary=false)=>`<button type="button" data-epi="${esc(key)}" class="${primary?"primary":""}">${esc(title)}</button>`;
  const link=(url,title)=>`<a class="epi-link" target="_blank" rel="noopener" href="${esc(url)}">${esc(title)}</a>`;
  const visualizarEpi=url=>`<button type="button" class="epi-link epi-preview" data-epi-preview="${esc(url+"?visualizar=1")}" title="Visualizar documento" aria-label="Visualizar documento assinado" style="display:inline-flex;align-items:center;justify-content:center;vertical-align:middle;padding:7px 8px"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg></button>`;

  const select=(choices,value="")=>choices.map(([v,k])=>`<option value="${esc(v)}" ${String(v)===String(value)?"selected":""}>${esc(k)}</option>`).join("");
  const note=(el,err)=>{el.textContent=err.message||String(err);el.classList.add("epi-error");};
  async function api(path,body){
    const multipart=body instanceof FormData;
    const headers=multipart?{"X-Portal":"1"}:{"Content-Type":"application/json","X-Portal":"1"};
    const r=await fetch(path,{cache:"no-store",credentials:"same-origin",...(body?{method:"POST",headers,body:multipart?body:JSON.stringify(body)}:{})});
    if(!r.ok){const d=await r.json().catch(()=>({}));throw Error(d.erro||(r.status===403?"Seu perfil não tem acesso a esta ação.":"Não foi possível concluir a operação ("+r.status+")."));}
    return r.json();
  }
  function dialog(title){
    const d=document.createElement("dialog");d.className="epi-dialog epi-app";d.setAttribute("aria-label",title);
    d.innerHTML=`<header class="epi-head"><h2>${esc(title)}</h2>${btn("fechar","Fechar")}</header><div class="epi-body"></div>`;
    d.querySelector("button").onclick=()=>d.close();document.body.append(d);d.onclose=()=>d.remove();d.showModal();return {d,area:d.querySelector(".epi-body")};
  }
  document.addEventListener("click",ev=>{
    const control=ev.target.closest?.("[data-epi-preview]");
    if(!control)return;
    ev.preventDefault();
    const {d,area}=dialog("Visualizar comprovante de EPI");
    Object.assign(d.style,{width:"min(55vw, 850px)",minWidth:"min(480px, 94vw)",maxWidth:"94vw",height:"88vh",maxHeight:"88vh",padding:"0",overflow:"hidden"});
    if(window.innerWidth<700){d.style.width="94vw";d.style.minWidth="0";}
    Object.assign(area.style,{padding:"0",margin:"0",height:"calc(100% - 58px)",overflow:"hidden",display:"flex",flexDirection:"column"});
    const frame=document.createElement("iframe");
    frame.title="Comprovante de EPI em PDF";frame.src=control.dataset.epiPreview+"#view=FitH";
    Object.assign(frame.style,{width:"100%",flex:"1",minHeight:"0",border:"0",background:"#f1f5f9"});
    area.append(frame);
    d.addEventListener("close",()=>{frame.src="about:blank";if(control.isConnected)control.focus();},{once:true});
  });
  function details(p){
    const vals=[["Nome do colaborador",p.nome],["CPF",p.cpf],["Área / setor",p.setor],["Função",p.funcao],["Data de início",p.admissao],["Matrícula",p.matricula],["Identificador",p.id],["Vínculo",Number(p.ativo)?"Ativo":"Desligado"]];
    return '<dl>'+vals.map(([k,v])=>'<div><dt>'+k+'</dt><dd>'+esc(human(v))+'</dd></div>').join("")+'</dl>';
  }
  const termoBox=t=>`<details class="epi-box epi-term" open><summary><strong>Termo de recebimento, ciência e responsabilidade</strong></summary><p>${esc(t)}</p></details>`;
  const eventNames={criacao:"Registro criado",envio:"Enviado ao Meu RH",reenvio:"Reenviado ao Meu RH",assinatura:"Assinado pelo colaborador",contestacao:"Contestado pelo colaborador",substituicao:"Substituído",cancelar:"Cancelado",baixa:"Devolução do EPI registrada",exclusao_assinatura:"Assinatura excluída"};
  function rowTable(rows,states,base,people=false,podeExcluir=false,selecionar=false){
    if(!rows.length)return "<p>Nenhum registro para esta seleção.</p>";
    return `<div class="epi-scroll"><table><thead><tr>${selecionar?'<th><input type="checkbox" data-todos aria-label="Selecionar todos os registros visíveis"></th>':""}${people?"<th>Colaborador</th>":""}<th>Data</th><th>Qtd.</th><th>EPI / descrição</th><th>C.A.</th><th>Assinatura do colaborador</th><th>Data da baixa do recebimento</th><th>Devolução do EPI</th></tr></thead><tbody>${rows.map(r=>`<tr>${selecionar?`<td><input type="checkbox" data-marcar="${esc(r.id)}" aria-label="Selecionar registro ${esc(r.id)}"></td>`:""}${people?`<td>${esc(r.nome)}</td>`:""}<td>${esc(local(r.entrega))}</td><td>${esc(r.item.quantidade)} ${esc(r.item.unidade)}</td><td>${esc(r.item.nome)}<small>${esc(r.item.motivo)} · #${esc(r.id)}</small></td><td>${esc(human(r.item.ca))}</td><td>${btn("registro-"+r.id,states[r.estado]||r.estado)} ${r.pdf_hash?link(base+"/registros/"+r.id+"/pdf","PDF assinado")+" "+visualizarEpi(base+"/registros/"+r.id+"/pdf"):""} ${podeExcluir&&r.pdf_hash?btn("excluir-"+r.id,"Excluir assinatura"):""}</td><td>${esc(local(r.assinado_em))}</td><td>${esc(local(r.baixa))}</td></tr>`).join("")}</tbody></table></div>`;
  }
  function excluirAssinatura(r,atualizar){
    if(!r?.pdf_hash)return;
    const {d,area}=dialog("Excluir assinatura de EPI");
    const reabre=r.estado==="assinado"&&!r.baixa;
    area.innerHTML=`<form class="epi-box"><h3>${esc(r.item.nome)} · Registro #${esc(r.id)}</h3><p>${esc(r.nome)} assinou em ${esc(local(r.assinado_em))}.</p><p>O comprovante original ficará identificado como excluído no histórico. ${reabre?"O colaborador receberá uma nova pendência no Meu RH.":"A entrega continuará encerrada."}</p><label>Motivo da exclusão<textarea name="motivo" required maxlength="1500"></textarea></label><div class="epi-tools"><button type="button" data-voltar>Voltar</button><button class="epi-excluir" type="submit">Confirmar exclusão</button></div><p role="status"></p></form>`;
    area.querySelector("[data-voltar]").onclick=()=>d.close();
    area.querySelector("form").onsubmit=async ev=>{
      ev.preventDefault();const f=ev.currentTarget,b=ev.submitter;b.disabled=true;
      try{await api(staff+"/registros/"+r.id+"/excluir-assinatura",{motivo:f.elements.motivo.value,pdf_hash:r.pdf_hash});
        d.close();await atualizar();
      }catch(err){note(f.querySelector("[role=status]"),err);}finally{b.disabled=false;}
    };
  }
  function traco(canvas){
    const ctx=canvas.getContext("2d");let strokes=[],corrente=null,total=0;
    const coord=(e)=>{const r=canvas.getBoundingClientRect();return [Math.round(1000*Math.max(0,Math.min(1,(e.clientX-r.left)/r.width))),Math.round(1000*Math.max(0,Math.min(1,(e.clientY-r.top)/r.height)))];};
    canvas.onpointerdown=e=>{if(corrente||strokes.length>=100||total>=4499)return;canvas.setPointerCapture(e.pointerId);const p=coord(e);corrente={id:e.pointerId,linha:[p]};strokes.push(corrente.linha);total++;ctx.beginPath();ctx.moveTo(p[0],p[1]*.32);ctx.lineWidth=3;ctx.lineCap="round";ctx.strokeStyle="#102f49";};
    canvas.onpointermove=e=>{if(corrente?.id!==e.pointerId||total>=4500)return;const p=coord(e),last=corrente.linha.at(-1);if(p[0]===last[0]&&p[1]===last[1])return;corrente.linha.push(p);total++;ctx.lineTo(p[0],p[1]*.32);ctx.stroke();};
    canvas.onpointerup=canvas.onpointercancel=()=>{corrente=null;};
    return {get:()=>strokes,limpar:()=>{strokes=[];total=0;corrente=null;ctx.clearRect(0,0,canvas.width,canvas.height);}};
  }
  function cameraSelfie(form){
    const video=form.querySelector("[data-camera-preview]"),foto=form.querySelector("[data-selfie-preview]");
    const ligar=form.querySelector("[data-camera-ligar]"),capturar=form.querySelector("[data-camera-capturar]");
    const aviso=form.querySelector("[data-camera-aviso]"),confirmar=form.querySelector("[type=submit]");
    const etapa=form.querySelector("[data-etapa-presencial]");
    let stream,imagem,geracao=0;
    function parar(){
      geracao++;
      stream?.getTracks().forEach(track=>track.stop());
      stream=null;video.srcObject=null;video.hidden=true;capturar.hidden=true;ligar.disabled=false;
    }
    function sairDaTela(){if(document.hidden && !imagem){parar();aviso.textContent="Toque em Ativar câmera para continuar.";}}
    document.addEventListener("visibilitychange",sairDaTela);
    window.addEventListener("pagehide",parar);
    ligar.onclick=async()=>{
      parar();const atual=geracao;
      if(etapa)etapa.hidden=true;
      imagem=null;confirmar.disabled=true;foto.hidden=true;ligar.disabled=true;
      aviso.textContent="Aguardando a câmera…";
      try{
        if(!navigator.mediaDevices?.getUserMedia)throw Error("indisponivel");
        const novo=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:"user"},width:{ideal:800},height:{ideal:600}}});
        if(atual!==geracao){novo.getTracks().forEach(track=>track.stop());return;}
        stream=novo;video.srcObject=novo;video.hidden=false;await video.play();
        if(atual!==geracao)return;
        capturar.hidden=false;aviso.textContent="Enquadre seu rosto e toque em Tirar selfie.";
        novo.getVideoTracks()[0]?.addEventListener("ended",()=>{
          if(atual!==geracao)return;parar();aviso.textContent="A câmera foi interrompida. Ative-a para tentar novamente.";
        },{once:true});
      }catch(err){
        if(atual!==geracao)return;
        parar();ligar.textContent="Ativar câmera";
        aviso.textContent=err.name==="NotAllowedError"?"Permita o uso da câmera nas configurações deste site. Se estiver no aplicativo, abra o Meu RH pelo navegador.":"Câmera indisponível. Confira a câmera ou acesse o Meu RH em outro navegador ou aparelho com câmera.";
      }
    };
    capturar.onclick=async()=>{
      if(!stream||!video.videoWidth||!video.videoHeight){aviso.textContent="Aguarde a imagem da câmera.";return;}
      const escala=Math.min(1,800/Math.max(video.videoWidth,video.videoHeight));
      foto.width=Math.round(video.videoWidth*escala);foto.height=Math.round(video.videoHeight*escala);
      foto.getContext("2d").drawImage(video,0,0,foto.width,foto.height);
      parar();const atual=geracao;
      const blob=await new Promise(resolve=>foto.toBlob(resolve,"image/jpeg",.85));
      if(atual!==geracao)return;
      if(!blob){aviso.textContent="A captura falhou. Ative a câmera e tente novamente.";return;}
      if(etapa)etapa.hidden=false;
      imagem=blob;foto.hidden=false;ligar.textContent="Refazer selfie";confirmar.disabled=false;
      aviso.textContent="Confira a selfie que será registrada com esta assinatura.";
    };
    return {foto:()=>imagem,fechar(){parar();imagem=null;document.removeEventListener("visibilitychange",sairDaTela);window.removeEventListener("pagehide",parar);}};
  }
  async function registro(id,base,refresh,opts={}){
    const {d,area}=dialog(opts.presencial?"Assinatura presencial"+(opts.ordem?" · EPI "+opts.ordem:""):"Registro de EPI #"+id);
    try{
      const r=await api(base+"/registros/"+id),f=r.ficha,i=f.item;
      const pessoal=base!==staff;
      const presencial=!pessoal && opts.lancar;
      const actions=(presencial&&r.estado==="pendente"?btn("presencial","Coletar assinatura agora",true):"")+(pessoal&&r.estado==="pendente"?btn("assinar","Assinar este EPI",true)+btn("contestar","Contestar entrega"):
        !pessoal&&opts.alterar? (r.estado==="rascunho"?btn("enviar","Enviar para assinatura",true):"")+(r.estado==="pendente"?btn("reenviar","Reenviar ao Meu RH"):"")+
        (["rascunho","pendente","contestado"].includes(r.estado)?btn("cancelar","Cancelar registro"):"")+(r.pdf_hash&&!r.baixa?btn("baixa","Registrar devolução do EPI"):""):"");
      area.innerHTML=`<section class="epi-box"><h3>${esc(i.nome)}</h3>${details(f.pessoa)}<p><b>${esc(i.quantidade)} ${esc(i.unidade)}</b> · CA ${esc(human(i.ca))} · ${esc(i.motivo)} · ${esc(local(f.entrega))}</p><p>${esc([i.fabricante,i.modelo,i.categoria].filter(Boolean).join(" · "))}</p><p>Responsável pela entrega · ${esc(f.responsavel.nome)}</p>${f.local?"<p>Local · "+esc(f.local)+"</p>":""}${f.observacoes?"<p>Observações · "+esc(f.observacoes)+"</p>":""}${i.anterior?"<p>Registro de origem #"+esc(i.anterior)+"</p>":""}</section>
        ${termoBox(f.termo)}<section class="epi-box"><h3>Assinatura e movimentações</h3>${r.prova?`<p>Assinado por <strong>${esc(r.prova.nome)}</strong> em ${esc(local(r.prova.instante))}.${r.prova.coletor?" Coleta presencial por "+esc(r.prova.coletor.nome)+".":""}</p>`:""}${r.prova?.selfie?`<details><summary>Selfie da assinatura</summary><img class="epi-selfie-arquivada" src="${esc(base)}/registros/${esc(id)}/selfie" loading="lazy" alt="Selfie registrada na assinatura deste EPI"></details>`:""}<ol class="epi-log">${r.eventos.map(v=>`<li><strong>${esc(eventNames[v.evento]||v.evento)}</strong> · ${esc(local(v.instante))} · ${esc(v.autor_nome)} ${v.detalhe?"<br>"+esc(v.detalhe):""}</li>`).join("")}</ol></section><div class="epi-tools">${actions} ${r.pdf_hash?link(base+"/registros/"+id+"/pdf","Baixar comprovante assinado")+" "+visualizarEpi(base+"/registros/"+id+"/pdf"):""}</div><div data-form></div><p role="status"></p>`;
      const host=area.querySelector("[data-form]"),msg=area.querySelector("[role=status]");
      let camera;
      d.addEventListener("close",()=>camera?.fechar(),{once:true});
      area.onclick=async e=>{
        const action=e.target.closest("[data-epi]")?.dataset.epi;if(!action)return;
        msg.textContent="";
        if(["assinar","presencial","contestar"].includes(action)){camera?.fechar();camera=null;}
        if(action==="assinar"||action==="presencial"){
          const agora=action==="presencial";
          host.innerHTML=`<form class="epi-box"><h3>Confirmar recebimento de ${esc(i.nome)}</h3><section class="epi-selfie"><h4>Selfie de ${esc(f.pessoa.nome)}</h4>
            <video data-camera-preview autoplay playsinline muted hidden aria-label="Prévia da câmera"></video>
            <canvas data-selfie-preview hidden role="img" aria-label="Selfie capturada para esta assinatura"></canvas>
            <div class="epi-tools"><button type="button" data-camera-ligar>Ativar câmera</button><button type="button" data-camera-capturar class="primary" hidden>Tirar selfie</button></div>
            <small data-camera-aviso role="status">Tire uma selfie para anexar à assinatura deste EPI.</small></section><div class="epi-passos"${agora?" data-etapa-presencial hidden":""}><label>Assine com o dedo, caneta ou mouse<canvas data-traco width="1000" height="320" aria-label="Área de assinatura"></canvas></label>${btn("limpar","Limpar assinatura")}<label class="epi-check"><input type="checkbox" required> Li o termo e confirmo o recebimento da quantidade e do EPI descritos acima, com minha selfie e assinatura neste registro.</label><label>${agora?"Senha de "+esc(f.pessoa.nome)+" no portal":"Senha da sua conta no portal"}<input name="senha" type="password" required maxlength="512" autocomplete="${agora?"off":"current-password"}"></label><button type="submit" class="primary" disabled>Confirmar assinatura deste EPI</button></div></form>`;
          const form=host.firstElementChild,ink=traco(form.querySelector("[data-traco]"));camera=cameraSelfie(form);
          if(agora){form.scrollIntoView({block:"start"});form.querySelector("[data-camera-ligar]").click();}
          form.querySelector("[data-epi=limpar]").onclick=()=>ink.limpar();
          form.onsubmit=async ev=>{ev.preventDefault();
            const selfie=camera.foto();
            if(!selfie){msg.textContent="Tire sua selfie antes de assinar.";return;}
            const dados=new FormData();
            dados.append("assinatura",JSON.stringify({senha:form.elements.senha.value,tracos:ink.get(),versao:r.versao,rodada:r.rodada,aceito:true}));
            dados.append("selfie",selfie,"selfie.jpg");form.elements.senha.value="";
            await salvar(action,dados,ev.submitter||form.querySelector("[type=submit]"));};
        }else if(["contestar","cancelar","baixa"].includes(action)){
          host.innerHTML=`<form class="epi-box">${action==="baixa"?`<label>Data da devolução (Brasília)<input type="datetime-local" name="data" value="${nowInput()}" required></label>`:""}<label>${action==="contestar"?"Qual foi a divergência?":"Justificativa"}<textarea name="motivo" maxlength="1500" required></textarea></label><button class="primary">${({contestar:"Enviar contestação",cancelar:"Confirmar cancelamento",baixa:"Confirmar devolução"})[action]}</button></form>`;
          host.firstChild.onsubmit=async ev=>{ev.preventDefault();const form=ev.currentTarget;await salvar(action,{justificativa:form.elements.motivo.value,versao:r.versao,...(action==="baixa"?{data:toISO(form.elements.data.value)}:{})},ev.submitter);};
        }else if(action==="enviar"||action==="reenviar"){await salvar(action,{},e.target);}
      };
      if(opts.presencial&&d.open)area.querySelector('[data-epi="presencial"]')?.click();
      async function salvar(action,body,b){
        b.disabled=true;try{await api(base+"/registros/"+id+"/"+(action==="presencial"?"assinatura-presencial/confirmar":action),body);d.close();await refresh();}catch(err){note(msg,err);}finally{b.disabled=false;}
      }
    }catch(err){note(area,err);}
  }
  function documentos(rows,personal,uid,refresh,docBase){
    const base=docBase||self+"/documentos";
    const box=document.createElement("section");box.className="epi-box";box.innerHTML="<h3>Documentos e solicitações de Segurança do Trabalho</h3>";
    if(!rows.length){box.insertAdjacentHTML("beforeend","<p>Nenhum documento enviado.</p>");return box;}
    for(const doc of rows){
      const detail=document.createElement("details");let anexo,via;try{const t=JSON.parse(doc.corpo).tipo;anexo=t==="sst-anexo-v1";via=t==="sst-modelo-v1";}catch{}
      detail.innerHTML=`<summary>${esc(doc.titulo)} · ${doc.assinado_em?"Assinado":"Aguardando assinatura"}</summary><div class="epi-box">${via?link(base+"/"+doc.id+"/via.pdf"+(personal?"":"?usuario="+encodeURIComponent(uid)),doc.assinado_em?"Abrir PDF assinado":"Conferir minha via em PDF"):anexo?(personal?link(base+"/"+doc.id+"/arquivo","Abrir documento original"):"Documento anexado à biblioteca SST."):"<pre>"+esc(doc.corpo)+"</pre>"}${doc.assinado_em?"<p>Assinatura registrada em "+esc(local(doc.assinado_em))+" · "+esc(human(doc.evidencia))+"</p>":""}${personal&&!doc.assinado_em?btn("legado","Conferir e assinar"): ""}</div>`;
      if(personal){detail.classList.add("sst-personal-doc");const tools=document.createElement("div");tools.className="epi-tools";const open=(title,url)=>{const b=document.createElement("button");b.type="button";b.textContent=title;b.onclick=()=>window.abrirDocumentoSst(url,doc.titulo);tools.append(b);return b;};const individual=base+"/"+doc.id+"/documento-colaborador";if(doc.assinado_em){const signed=open("Visualizar assinado",individual);signed.className="primary";detail.querySelector("summary").onclick=ev=>{ev.preventDefault();signed.click();};tools.append(Object.assign(document.createElement("a"),{className:"epi-link",href:individual+"?baixar=1",textContent:"Baixar via assinada"}));}if(anexo)open("Visualizar original",base+"/"+doc.id+"/arquivo?visualizar=1");else if(!doc.assinado_em&&via)open("Visualizar documento",base+"/"+doc.id+"/via.pdf");detail.querySelector(".epi-box").prepend(tools);if(doc.assinado_em)detail.open=true;}const button=detail.querySelector("[data-epi=legado]");if(button)button.onclick=()=>window.assinarDocumentoMeuSst(doc,refresh,base);box.append(detail);
    }
    return box;
  }
  function painelSstRh(area,data,pendentes,prev,base,docBase,refresh,opts){
    const paths={"file":"<path d=\"M5 3h9l5 5v13H5zM14 3v6h5M8 13h8M8 17h6\"/>","check":"<path d=\"M5 3h9l5 5v13H5zM14 3v6h5M8 15l3 3 5-6\"/>","clock":"<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 7v5l3 2\"/>","helmet":"<path d=\"M3 17a9 9 0 0 1 6-9m6 0a9 9 0 0 1 6 9M9 14V5h6v9M2 17h20v4H2z\"/>","shield":"<path d=\"M12 2 3 6v6q0 7 9 10 9-3 9-10V6zM7 12l3 3 7-7\"/>","user":"<circle cx=\"12\" cy=\"8\" r=\"3\"/><path d=\"M5 21v-2a7 7 0 0 1 14 0v2\"/>","chat":"<path d=\"M21 11a9 9 0 0 1-9 9H4l2-4a9 9 0 1 1 15-5zM8 11h8\"/>","history":"<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 7v5l4 2M3 3v5h5\"/>","info":"<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 11v6M12 7h.01\"/>","calendar":"<rect x=\"3\" y=\"5\" width=\"18\" height=\"16\" rx=\"2\"/><path d=\"M7 2v6M17 2v6M3 11h18\"/>","bell":"<path d=\"M5 17h14l-2-4V9a5 5 0 0 0-10 0v4zM10 20h4\"/>","chevron":"<path d=\"m9 6 6 6-6 6\"/>"};
    const glyph=k=>'<svg class="sst-rh-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+paths[k]+'</svg>';
    const docs=data.documentos, p=data.pessoa, signed=docs.filter(d=>d.assinado_em), total=pendentes.length+prev.length;
    const date=new Date(), dateLabel=date.toLocaleDateString("pt-BR",{weekday:"short",day:"2-digit",month:"short",year:"numeric",timeZone:"America/Sao_Paulo"}), timeLabel=date.toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit",timeZone:"America/Sao_Paulo"});
    const stat=(key,n,label,icon)=>`<button type="button" class="stat" data-sst-action="${key}"><span class="stat-icon" aria-hidden="true">${glyph(icon)}</span><span><strong>${n}</strong><span class="stat-label">${label}</span></span><span class="arrow" aria-hidden="true">${glyph("chevron")}</span></button>`;
    const rows=docs.slice(0,3).map(d=>`<button type="button" class="doc" data-sst-action="document" data-id="${esc(d.id)}"><span class="pdf">PDF</span><span class="docinfo"><b>${esc(d.titulo)}</b><small>${d.assinado_em?"Assinado em "+esc(local(d.assinado_em)):"Aguardando sua assinatura"}</small></span><span class="status ${d.assinado_em?"":"pending"}">${d.assinado_em?"Assinado":"Pendente"}</span><span class="doc-arrow" aria-hidden="true">${glyph("chevron")}</span></button>`).join("");
    const field=(label,value)=>`<div class="field"><small>${label}</small><b>${esc(human(value))}</b></div>`;
    const quick=(key,icon,label)=>`<button type="button" class="quick" data-sst-action="${key}"><span aria-hidden="true">${glyph(icon)}</span><small>${label}</small></button>`;
    area.classList.add("epi-app");area.innerHTML=`<div class="sst-rh-demo">
      <header class="top"><div class="top-inner"><div class="hello"><h2>Olá, <span>${esc(String(p.nome||"Colaborador").split(" ")[0])}!</span></h2><p>Bem-vindo à Segurança do Trabalho · Meu RH</p></div><div class="meta"><span>${glyph("calendar")} ${esc(dateLabel)}</span><span>${glyph("clock")} ${esc(timeLabel)}</span><button type="button" data-sst-action="pending" aria-label="${total} pendências">${glyph("bell")} <strong>${total}</strong></button></div></div></header>
      <section class="stats">${stat("pending",total,"Aguardando assinatura","clock")}${stat("signed",signed.length,"Documentos assinados","check")}${stat("history",data.registros.length,"Registros de EPI","helmet")}</section>
      <section class="main-grid"><article class="panel"><div class="panel-head"><h3>Meus Documentos</h3><button type="button" class="link" data-sst-action="all">Ver todos →</button></div><div class="docs">${rows||"<p>Nenhum documento disponibilizado.</p>"}</div></article>
      <article class="safety"><div class="safety-content"><span class="shield" aria-hidden="true">${glyph("shield")}</span><h3>Segurança do<br>Trabalho</h3><p>Cuidando de você, sempre!</p><button type="button" class="outline-btn" data-sst-action="pending">Acessar agora →</button></div></article></section>
      <section class="bottom-grid"><article class="panel"><div class="panel-head"><h3>Minha Ficha de EPI</h3><button type="button" class="link" data-sst-action="profile">Ver detalhes →</button></div><div class="epi-content"><div class="profile"><div class="helmet" aria-hidden="true">${glyph("helmet")}</div><div class="fields">${field("Nome do colaborador",p.nome)}${field("Matrícula",p.matricula)}${field("Departamento",p.setor)}${field("Data de início",p.admissao)}</div></div><div class="epi-actions"><button type="button" data-sst-action="pdf"><span>${glyph("file")}</span>Abrir PDF</button><button type="button" data-sst-action="profile"><span>${glyph("user")}</span>Minha área</button><button type="button" data-rh-do="nova" data-rh-subject="atendimento"><span>${glyph("helmet")}</span>Solicitar EPI ao RH</button><button type="button" data-sst-action="history"><span>${glyph("history")}</span>Histórico</button></div></div></article>
      <article class="panel"><div class="panel-head"><h3>Atalhos Rápidos</h3></div><div class="quick-wrap"><div class="quick-grid">${quick("all","file","Meus documentos")}${quick("pending","clock","Pendências")}${quick("history","helmet","Histórico EPI")}<button type="button" class="quick" data-rh-do="nova" data-rh-subject="atendimento"><span>${glyph("chat")}</span><small>Fale com RH</small></button><button type="button" class="quick" data-rh-do="cadastro"><span>${glyph("user")}</span><small>Meu cadastro</small></button>${quick("terms","info","Orientações EPI")}</div></div></article>
      <article class="panel news"><div class="panel-head"><h3>Informações Importantes</h3><button type="button" class="link" data-sst-action="all">Ver todas →</button></div><div class="news-list"><button type="button" class="news-item" data-sst-action="pending"><span class="news-dot orange"></span><span><b>Assinaturas pendentes</b><small>${total} solicitações aguardando você</small></span><span>${glyph("chevron")}</span></button><button type="button" class="news-item" data-sst-action="signed"><span class="news-dot green"></span><span><b>Documentos assinados</b><small>${signed.length} documentos disponíveis</small></span><span>${glyph("chevron")}</span></button><button type="button" class="news-item" data-sst-action="history"><span class="news-dot blue"></span><span><b>Equipamentos de proteção</b><small>${data.registros.length} registros na ficha</small></span><span>${glyph("chevron")}</span></button></div></article></section>
      <footer class="footer"><span><b>Rodrinox Pro</b> · Soluções, Inovação e Resultado</span><span class="secure">${glyph("shield")} Portal do colaborador</span></footer></div>`;
    function bindRecords(host){host.addEventListener("click",ev=>{const key=ev.target.closest("[data-epi]")?.dataset.epi||"";if(key.startsWith("registro-"))registro(key.slice(9),base,refresh,opts);if(key.startsWith("doc-")){const doc=docs.find(x=>String(x.id)===key.slice(4));if(doc)window.assinarDocumentoMeuSst(doc,refresh,docBase);}});}
    function openList(key){
      const titles={pending:"Aguardando assinatura",signed:"Documentos assinados",all:"Meus documentos",history:"Histórico de EPI",profile:"Minha ficha de EPI",terms:"Orientações de EPI"};
      const {area:host}=dialog(titles[key]);bindRecords(host);
      if(key==="pending"){host.innerHTML=`<section class="epi-box"><h3>Solicitações de EPI</h3>${pendentes.map(r=>`<div class="epi-row"><strong>${esc(r.item.nome)}</strong>${btn("registro-"+r.id,"Conferir e assinar",true)}</div>`).join("")||"<p>Nenhuma entrega pendente.</p>"}</section>`;host.append(documentos(prev,true,p.id,refresh,docBase));}
      else if(key==="all"||key==="signed")host.append(documentos(key==="signed"?signed:docs,true,p.id,refresh,docBase));
      else if(key==="history")host.innerHTML=`<section class="epi-box">${rowTable(data.registros,data.situacoes,base)}</section>`;
      else if(key==="profile")host.innerHTML=`<section class="epi-box">${details(p)}${link(base+"/ficha.pdf","Baixar ficha completa")}</section>`;
      else if(key==="terms")host.innerHTML=termoBox(data.termo);
    }
    area.onclick=ev=>{const control=ev.target.closest("[data-sst-action]");if(!control)return;const key=control.dataset.sstAction;
      if(key==="document"){const doc=docs.find(d=>String(d.id)===control.dataset.id);if(!doc)return;const {area:host}=dialog(doc.titulo);host.append(documentos([doc],true,p.id,refresh,docBase));}
      else if(key==="pdf")window.abrirDocumentoSst(base+"/ficha.pdf","Minha ficha de EPI");
      else openList(key);
    };
  }
  async function ficha(area,uid,opts={}){
    const personal=!uid,base=personal?(opts.base||self):staff;
    const refresh=async()=>{await ficha(area,uid,opts);if(personal)area.dispatchEvent(new Event("epi-pendencias",{bubbles:true}));};
    const data=await api(personal?base:base+"/pessoas/"+uid);
    const pendentes=data.registros.filter(r=>r.estado==="pendente").sort((a,b)=>String(b.solicitado_em).localeCompare(String(a.solicitado_em))),docs=data.documentos;
    const prev=personal?docs.filter(x=>!x.assinado_em):[];
    if(personal&&opts.layoutMeuRh)return painelSstRh(area,data,pendentes,prev,base,opts.docBase||self+"/documentos",refresh,opts);
    area.classList.add("epi-app");area.innerHTML=`<div class="epi-body"><section class="epi-box"><h3>${personal?"Minha ficha de EPI":"Ficha individual de EPI"}</h3>${details(data.pessoa)}<div class="epi-tools">${link((personal?base:base+"/pessoas/"+uid)+"/ficha.pdf","Baixar ficha completa")}</div></section>
    ${personal?`<section class="epi-box"><h3>Caixa de solicitações (${pendentes.length+prev.length})</h3>${pendentes.map(r=>`<div class="epi-row"><span><strong>${esc(r.item.nome)}</strong> · ${esc(r.item.quantidade)} ${esc(r.item.unidade)} · CA ${esc(human(r.item.ca))}</span>${btn("registro-"+r.id,"Conferir e assinar",true)}</div>`).join("")}${prev.map(v=>`<div class="epi-row"><strong>${esc(v.titulo)}</strong>${btn("doc-"+v.id,"Conferir documento")}</div>`).join("")}${pendentes.length+prev.length?"":"<p>Nenhuma solicitação aguardando sua assinatura.</p>"}</section>`:""}
    ${termoBox(data.termo)}<section class="epi-box"><h3>Registro de entrega, substituição, reposição e devolução</h3>${rowTable(data.registros,data.situacoes,base,false,!personal&&opts.excluirAssinatura)}</section></div>`;
    if(personal){area.firstChild.prepend(area.firstChild.children[1]);const hero=document.createElement("section");hero.className="sst-personal-hero";hero.innerHTML="<h2>Minha Segurança do Trabalho</h2><p>Consulte seus documentos, assinaturas e equipamentos de proteção.</p><div class=\"sst-personal-kpis\"></div>";const kpis=hero.querySelector(".sst-personal-kpis");for(const [label,count,index] of [["Aguardando assinatura",pendentes.length+prev.length,0],["Documentos assinados",docs.filter(x=>x.assinado_em).length,-1],["Registros de EPI",data.registros.length,3]]){const b=document.createElement("button");b.type="button";b.innerHTML="<strong>"+count+"</strong><span>"+label+"</span>";b.onclick=()=>{const children=area.firstChild.children;const target=index===-1?children[children.length-1]:children[index+1];target?.scrollIntoView({behavior:"smooth",block:"start"});};kpis.append(b);}area.firstChild.prepend(hero);}
    const docBase=opts.docBase||self+"/documentos";
    area.firstChild.append(documentos(docs,personal,data.pessoa.id,refresh,docBase));
    area.onclick=e=>{const k=e.target.closest("[data-epi]")?.dataset.epi||"";
      if(!personal&&opts.excluirAssinatura&&k.startsWith("excluir-"))excluirAssinatura(data.registros.find(r=>String(r.id)===k.slice(8)),refresh);
      if(k.startsWith("registro-")){const r=data.registros.find(v=>String(v.id)===k.slice(9));if(personal&&r?.pdf_hash&&window.abrirDocumentoSst)window.abrirDocumentoSst(base+"/registros/"+r.id+"/pdf","Comprovante de EPI");else registro(k.slice(9),base,refresh,opts);}
      if(k.startsWith("doc-")){const doc=docs.find(v=>String(v.id)===k.slice(4));if(doc)window.assinarDocumentoMeuSst(doc,refresh,docBase);}
    };
  }
  async function pessoal(area,opts={}){try{await ficha(area,null,opts);}catch(err){note(area,err);}}
  const estoqueApi="/colaborador/api/estoque-local/epis";
  function quantidade(valor){
    const texto=String(valor??0);
    const numero=Number(texto.includes(",")?texto.replaceAll(".","").replace(",","."):texto);
    return Number.isFinite(numero)?numero.toLocaleString("pt-BR",{maximumFractionDigits:4}):"—";
  }
  const saldoTexto=p=>p.estoque?quantidade(p.saldo)+" "+p.unidade:"Sem entrada de estoque";
  function camposEntrada(p,opcional){
    const modo=p?.estoque?"":`<label>Origem do saldo<select name="modo"><option value="novo">Novo saldo no depósito EPIs</option><option value="existente">Vincular a um saldo já cadastrado</option>${opcional?'<option value="depois">Cadastrar sem saldo inicial</option>':""}</select></label>`;
    return `<fieldset class="epi-box" data-estoque><legend>Entrada em estoque</legend>${modo}<div data-vincular hidden><label>Buscar produto por nome ou código<input data-busca></label><button type="button" data-pesquisar>Buscar no estoque</button><label>Produto e depósito<select name="estoque"><option value="">Selecione o saldo</option></select></label></div><div class="epi-grid" data-quantia><label>Quantidade recebida<input type="number" name="quantidade" min="${p?.estoque?1:0}" max="999999999" step="1" value="${p?.estoque?"":0}"></label><label>Observação da entrada<input name="observacao" maxlength="300" placeholder="Ex.: número da nota fiscal"></label></div><small data-ajuda></small></fieldset>`;
  }
  function configurarEntrada(f,base){
    const box=f.querySelector("[data-estoque]");if(!box)return ()=>null;
    const {modo,estoque,quantidade,observacao}=f.elements;
    const ajuda=box.querySelector("[data-ajuda]"),pesquisar=box.querySelector("[data-pesquisar]");
    const atualizar=()=>{
      const existente=modo?.value==="existente",depois=modo?.value==="depois";
      box.querySelector("[data-vincular]").hidden=!existente;estoque.required=existente;estoque.disabled=!existente;
      box.querySelector("[data-quantia]").hidden=depois;quantidade.required=!depois;quantidade.disabled=depois;
      ajuda.textContent=existente?"O saldo atual será preservado. Informe zero para apenas vincular o produto.":depois?"A primeira entrada poderá ser registrada pelo Estoque.":"Informe a quantidade que está entrando no depósito.";
    };
    pesquisar.onclick=async()=>{
      pesquisar.disabled=true;
      try{const rows=await api(base+"/materiais?busca="+encodeURIComponent(box.querySelector("[data-busca]").value));
        estoque.innerHTML=select([["",rows.length?"Selecione o saldo":"Nenhum saldo encontrado"],...rows.map(r=>[r.id,r.codigo+" · "+r.nome+" · "+r.deposito+" · "+r.saldo])]);
      }catch(err){note(ajuda,err);}finally{pesquisar.disabled=false;}
    };
    if(modo)modo.onchange=atualizar;atualizar();
    return ()=>modo?.value==="depois"?null:{quantidade:Number(quantidade.value),observacao:observacao.value.trim(),...(modo?.value==="existente"?{estoque:Number(estoque.value)}:{})};
  }
  function receberEstoque(p,base,refresh){
    const {d,area}=dialog("Registrar entrada de EPI"),chave=crypto.randomUUID();
    area.innerHTML=`<form class="epi-box"><h3>${esc(p.nome)} · CA ${esc(human(p.ca))}</h3><p>Saldo atual · ${esc(saldoTexto(p))}${p.deposito?" · "+esc(p.deposito):""}</p>${camposEntrada(p,false)}<p role="status"></p><button class="primary">Confirmar entrada</button></form>`;
    const f=area.querySelector("form"),dados=configurarEntrada(f,base);
    f.onsubmit=async ev=>{ev.preventDefault();const b=ev.submitter;b.disabled=true;
      try{const r=await api(base+"/catalogo/"+p.id+"/entrada",{chave,...dados()});d.close();await refresh("Saldo atualizado para "+quantidade(r.saldo)+" "+p.unidade);}
      catch(err){note(f.querySelector("[role=status]"),err);}finally{b.disabled=false;}
    };
  }
  async function historicoEstoque(p,base){
    const {area}=dialog("Movimentações do EPI");
    try{
      const rows=await api(base+"/catalogo/"+p.id+"/movimentos");
      area.innerHTML=`<h3>${esc(p.nome)} · CA ${esc(human(p.ca))}</h3>${!rows.length?"<p>Nenhuma movimentação de EPI registrada.</p>":'<p>Últimas movimentações do EPI no depósito.</p><div class="epi-scroll"><table><thead><tr><th>Data</th><th>Movimento</th><th>Quantidade</th><th>Saldo após</th><th>Responsável</th><th>Referência</th></tr></thead><tbody>'+rows.map(r=>"<tr><td>"+esc(local(r.criado_em))+"</td><td>"+esc(r.tipo)+"</td><td>"+(r.quantidade>0?"+":"")+esc(quantidade(r.quantidade))+"</td><td>"+esc(quantidade(r.saldo_apos))+"</td><td>"+esc(r.autor_nome)+"</td><td>"+esc([r.registro?"Ficha #"+r.registro:"",r.observacao].filter(Boolean).join(" · ")||"—")+"</td></tr>").join("")+'</tbody></table></div>'}`;
    }catch(err){note(area,err);}
  }
  function catalogoEpi(content,data,base,refresh){
    const {alterar,movimentar}=data.permissoes;
    content.innerHTML=`<section class="epi-box"><h3>Catálogo de EPIs e CAs</h3>${alterar?btn("novo","Cadastrar equipamento",true):""}<label>Pesquisar EPI, CA ou código de estoque<input type="search"></label><div data-list></div></section>`;
    const list=content.querySelector("[data-list]"),search=content.querySelector("input");
    function draw(){const rows=data.catalogo.filter(p=>[p.nome,p.ca,p.codigo].join(" ").toLocaleLowerCase("pt-BR").includes(search.value.toLocaleLowerCase("pt-BR")));
      list.innerHTML=rows.map(p=>`<div class="epi-row"><div><strong>${esc(p.nome)}</strong> · CA ${esc(human(p.ca))}<small> · ${Number(p.ativo)?"Ativo":"Inativo"}</small><div>Saldo · <b>${esc(saldoTexto(p))}</b>${esc([p.deposito,p.codigo].filter(Boolean).map(v=>" · "+v).join(""))}</div><small>${esc([p.fabricante,p.modelo,p.categoria].filter(Boolean).join(" · "))}</small></div><div class="epi-tools">${movimentar&&Number(p.ativo)?btn("entrada-"+p.id,"Registrar entrada",true):""}${btn("mov-"+p.id,"Movimentações")}${alterar?btn("edit-"+p.id,"Editar"):""}</div></div>`).join("")||"<p>Nenhum equipamento encontrado.</p>";
    }
    search.oninput=draw;draw();
    content.onclick=ev=>{const k=ev.target.closest("[data-epi]")?.dataset.epi;if(!k)return;
      if(k==="novo"){formCatalogo(null,refresh,base,movimentar);return;}
      const [acao,id]=k.split("-"),p=data.catalogo.find(x=>String(x.id)===id);if(!p)return;
      if(acao==="entrada")receberEstoque(p,base,refresh);
      if(acao==="mov")historicoEstoque(p,base);
      if(acao==="edit")formCatalogo(p,refresh,base,movimentar);
    };
  }
  async function abrirEstoque(aoFechar){
    const {area,d}=dialog("Estoque · Catálogo de EPIs");
    if(aoFechar)d.addEventListener("close",aoFechar,{once:true});
    async function carregar(msg=""){try{const data=await api(estoqueApi);if(!d.open)return;
      area.innerHTML='<p role="status">'+esc(msg)+'</p><div data-catalogo></div>';catalogoEpi(area.querySelector("[data-catalogo]"),data,estoqueApi,carregar);
    }catch(err){note(area,err);}}
    await carregar();
  }
  function formCatalogo(p,refresh,base,movimentar){
    const chave=crypto.randomUUID();
    const {d,area}=dialog(p?"Editar EPI":"Cadastrar EPI");
    const fields=[["nome","Descrição",160],["ca","Certificado de Aprovação (CA)",40],["fabricante","Fabricante",120],["modelo","Modelo",120],["categoria","Tipo de proteção",100],["unidade","Unidade de fornecimento",30]];
    area.innerHTML=`<form class="epi-box"><div class="epi-grid">${fields.map(([k,v,max])=>`<label>${v}<input name="${k}" maxlength="${max}" value="${esc(p?.[k]??(k==="unidade"?"un.":""))}" ${k==="nome"||k==="unidade"?"required":""}></label>`).join("")}</div><label class="epi-check"><input type="checkbox" name="ativo" ${!p||Number(p.ativo)?"checked":""}> Equipamento ativo</label>${!p&&movimentar?camposEntrada(null,true):""}<p role="status"></p><button class="primary">Salvar equipamento</button></form>`;
    const f=area.querySelector("form"),entrada=configurarEntrada(f,base);
    f.onsubmit=async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;try{await api(base+"/catalogo",{...Object.fromEntries(fields.map(([k])=>[k,f.elements[k].value])),id:p?.id,chave,entrada:entrada(),ativo:f.elements.ativo.checked});d.close();await refresh("Equipamento salvo.");}catch(err){note(f.querySelector("[role=status]"),err);}finally{b.disabled=false;}};
  }
  function entrega(data,area,refresh){
    const valid=data.catalogo.filter(p=>Number(p.ativo));
    area.innerHTML=`<form class="epi-box"><h3>Nova entrega de EPI</h3><div class="epi-grid"><label>Colaborador<select name="usuario" required>${select([["","Selecione"],...data.pessoas.filter(p=>Number(p.ativo)).map(p=>[p.id,p.nome])])}</select></label><label>Data e hora da entrega (Brasília)<input name="entrega" required type="datetime-local" value="${nowInput()}"></label><label>Local<input name="local" maxlength="200"></label></div><div data-itens class="epi-box"></div><div class="epi-tools">${btn("adicionar","Adicionar EPI")}</div><label>Observações<textarea maxlength="1500" name="observacoes"></textarea></label><p class="epi-note">Registrar a entrega dá baixa no estoque. Salvar um rascunho mantém o saldo atual.</p><div class="epi-tools"><button type="submit" value="envio" class="primary">Registrar e enviar ao Meu RH</button><button type="submit" value="presencial">Registrar e assinar agora</button><button type="submit" value="rascunho">Salvar rascunho</button></div><p role="status"></p></form>`;
    const f=area.querySelector("form"),items=f.querySelector("[data-itens]"),chave=crypto.randomUUID();
    const origens=()=>data.registros.filter(r=>String(r.usuario_id)===f.elements.usuario.value&&["pendente","assinado","contestado"].includes(r.estado)).map(r=>[r.id,"#"+r.id+" · "+r.item.nome+" · "+local(r.entrega)]);
    function add(){
      const div=document.createElement("div");div.className="epi-grid";
      div.innerHTML=`<label>EPI e CA<select data-prod required>${select([["","Selecione"],...valid.map(p=>[p.id,p.nome+" · CA "+human(p.ca)+" · "+saldoTexto(p)])])}</select></label><label>Quantidade<input type="number" data-qty required min="1" max="10000" value="1"></label><label>Motivo<select data-mot>${select(data.motivos.map(m=>[m,m]))}</select></label><label>Registro de origem<select data-orig>${select([["","Quando aplicável"],...origens()])}</select></label>${btn("remover","Remover item")}`;
      div.querySelector("button").onclick=()=>div.remove();items.append(div);
    }
    f.elements.usuario.onchange=()=>items.querySelectorAll("[data-orig]").forEach(s=>s.innerHTML=select([["","Quando aplicável"],...origens()]));
    f.querySelector("[data-epi=adicionar]").onclick=add;add();
    f.onsubmit=async e=>{e.preventDefault();const b=e.submitter,msg=f.querySelector("[role=status]");
      const itens=[...items.children].map(row=>({produto:Number(row.querySelector("[data-prod]").value),quantidade:Number(row.querySelector("[data-qty]").value),motivo:row.querySelector("[data-mot]").value,anterior:row.querySelector("[data-orig]").value||null}));
      if(!itens.length){msg.textContent="Adicione pelo menos um equipamento.";return;}
      const buttons=[...f.querySelectorAll("[type=submit]")];buttons.forEach(v=>v.disabled=true);
      try{const draft=b.value==="rascunho";const r=await api(staff+"/entregas",{...Object.fromEntries(new FormData(f)),entrega:toISO(f.elements.entrega.value),chave,itens,rascunho:draft});await refresh("fichas",draft?"Rascunho salvo.":r.ids.length+" registro(s) enviado(s) ao Meu RH.");
        if(b.value==="presencial"){
          const coletar=pos=>registro(r.ids[pos],staff,async()=>{
            await refresh("fichas","Assinatura registrada para o EPI "+(pos+1)+" de "+r.ids.length+".");
            if(pos+1<r.ids.length)await coletar(pos+1);
          },{lancar:true,presencial:true,ordem:(pos+1)+" de "+r.ids.length});
          await coletar(0);
        }}catch(err){note(msg,err);}finally{buttons.forEach(v=>v.disabled=false);}
    };
  }
  async function gestao(tab){
    const {d,area}=dialog("Segurança do Trabalho · Fichas de EPI");
    d.addEventListener("close",()=>{if(document.querySelector("#items .sst"))window.renderSST();},{once:true});
    let revisao=0;
    async function render(view,success=""){
      const atual=++revisao;
      try{
        const data=await api(staff);
        if(atual!==revisao||!d.open)return;
        area.innerHTML=`<nav class="epi-tools">${[["fichas","Fichas individuais"],["entrega","Registrar entrega"],["catalogo","Catálogo de EPIs e CAs"]].filter(([k])=>k!=="entrega"||data.permissoes.lancar).map(([k,v])=>btn(k,v,k===view)).join("")}</nav><p role="status">${esc(success)}</p><div data-content></div>`;
        area.querySelector("nav").onclick=e=>{const k=e.target.closest("button")?.dataset.epi;if(k)render(k);};
        const content=area.querySelector("[data-content]");
        if(view==="entrega"&&data.permissoes.lancar){entrega(data,content,render);return;}
        if(view==="catalogo"){catalogoEpi(content,data,staff,msg=>render(view,msg));return;}
        content.innerHTML=`<section class="epi-box"><label>Abrir ficha de um colaborador<select data-user>${select([["","Selecione o colaborador"],...data.pessoas.map(p=>[p.id,p.nome+(Number(p.ativo)?"":" · Desligado")])])}</select></label><h3>Solicitações e histórico de entregas</h3><div class="epi-grid">
        <label>Colaborador, setor, função ou EPI<input type="search" data-find></label><label>Situação<select data-status>${select([["","Todas"],...Object.entries(data.situacoes)])}</select></label><label>Motivo<select data-reason>${select([["","Todos"],...data.motivos.map(m=>[m,m])])}</select></label><label>De<input type="date" data-from></label><label>Até<input type="date" data-to></label></div><div class="epi-stats"></div>${data.permissoes.excluir?'<div class="epi-tools"><button type="button" data-excluir disabled>Excluir selecionados</button><span data-total aria-live="polite"></span></div>':""}<div data-list></div></section>`;
        const get=k=>content.querySelector("[data-"+k+"]");const filters=()=>{const find=get("find").value.toLocaleLowerCase("pt-BR");return data.registros.filter(r=>{
          const date=new Date(r.entrega).toLocaleDateString("sv-SE",{timeZone:"America/Sao_Paulo"});
          return (!get("from").value||date>=get("from").value)&&(!get("to").value||date<=get("to").value)&&(!get("status").value||get("status").value===r.estado)&&(!get("reason").value||get("reason").value===r.item.motivo)&&[r.nome,r.setor,r.funcao,r.item.nome,r.item.ca].join(" ").toLocaleLowerCase("pt-BR").includes(find);
        });};
        function draw(){const rows=filters(),emitidos=rows.filter(r=>r.solicitado_em),signed=emitidos.filter(r=>r.pdf_hash).length;
          const counts=[["Emitidas",emitidos.length],["Assinadas",signed+" ("+(emitidos.length?Math.round(100*signed/emitidos.length):0)+"%)"],...["pendente","contestado","cancelado","substituido"].map(k=>[data.situacoes[k],rows.filter(r=>r.estado===k).length])];
          content.querySelector(".epi-stats").innerHTML=counts.map(([k,v])=>`<span>${esc(k)} <b>${esc(v)}</b></span>`).join("");get("list").innerHTML=rowTable(rows,data.situacoes,staff,true,data.permissoes.excluirAssinatura,data.permissoes.excluir);atualizarSelecao();}
        function marcados(){return [...content.querySelectorAll("[data-marcar]:checked")];}
        function atualizarSelecao(){
          if(!data.permissoes.excluir)return;
          const n=marcados().length,todos=get("todos");
          get("excluir").disabled=n===0;
          get("total").textContent=n===1?"1 registro selecionado":n+" registros selecionados";
          if(todos){todos.checked=n===content.querySelectorAll("[data-marcar]").length;todos.indeterminate=n>0&&!todos.checked;}
        }
        content.oninput=e=>{
          if(e.target.matches("[data-todos]"))content.querySelectorAll("[data-marcar]").forEach(c=>c.checked=e.target.checked);
          if(e.target.matches("[data-todos],[data-marcar]"))atualizarSelecao();else draw();
        };
        if(data.permissoes.excluir)get("excluir").onclick=async()=>{
          const escolhidos=new Set(marcados().map(c=>c.dataset.marcar));
          const registros=data.registros.filter(r=>escolhidos.has(String(r.id))).map(({id,estado})=>({id,estado}));
          if(!registros.length||!confirm("Excluir "+registros.length+" registro(s) do histórico de entregas?"))return;
          content.inert=true;
          try{await api(staff+"/registros/excluir",{registros});await render(view,registros.length+" registro(s) excluído(s).");}
          catch(err){area.querySelector("[role=status]").textContent=err.message;}
          finally{content.inert=false;}
        };
        draw();
        get("user").onchange=async e=>{if(!e.target.value)return;const id=e.target.value;const person=dialog("Ficha individual de EPI");try{await ficha(person.area,id,data.permissoes);}catch(err){note(person.area,err);}person.d.addEventListener("close",()=>render(view),{once:true});get("user").value="";};
        get("list").onclick=e=>{const k=e.target.closest("button")?.dataset.epi;if(data.permissoes.excluirAssinatura&&k?.startsWith("excluir-"))excluirAssinatura(data.registros.find(r=>String(r.id)===k.slice(8)),()=>render(view,"Assinatura excluída. O comprovante está no histórico."));
          if(k?.startsWith("registro-"))registro(k.slice(9),staff,()=>render(view),data.permissoes);};
      }catch(err){if(atual===revisao)note(area,err);}
    }
    await render(tab);
  }
  window.fichasEpi={gestao,pessoal,abrirEstoque,abrirRegistro(id,epi,atualizar){return registro(id,epi.gestao?staff:"/colaborador/api/sst/minha-ficha",atualizar,{lancar:epi.lancar});},abrirPessoal(){const {area}=dialog("Minha ficha de EPI");pessoal(area,{base:"/colaborador/api/sst/minha-ficha",docBase:"/colaborador/api/sst/meus-documentos"});}};
})();

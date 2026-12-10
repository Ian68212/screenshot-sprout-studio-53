(()=>{
  "use strict";
  const api="/colaborador/api/sst", nomePasta="Documentos para colaboradores";
  const esc=x=>String(x??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const normal=x=>String(x??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
  const op=(id,nome)=>'<option value="'+esc(id)+'">'+esc(nome)+'</option>';
  async function request(path,body){
    const multipart=body instanceof FormData,headers={"X-Portal":"1"};
    if(body&&!multipart)headers["Content-Type"]="application/json";
    const r=await fetch(api+path,{cache:"no-store",credentials:"same-origin",headers,...(body?{method:"POST",body:multipart?body:JSON.stringify(body)}:{})});
    if(!r.ok)throw Error((await r.json().catch(()=>({}))).erro||"Não foi possível concluir a operação ("+r.status+").");
    return r.json();
  }
  function modal(nome){
    const d=document.createElement("dialog");d.className="epi-dialog epi-app";d.setAttribute("aria-label",nome);
    d.innerHTML='<header class="epi-head"><h2>'+esc(nome)+'</h2><button type="button" data-close>Fechar</button></header><div class="epi-body"><p role="status">Carregando…</p></div>';
    document.body.append(d);d.querySelector("[data-close]").onclick=()=>d.close();d.addEventListener("close",()=>d.remove(),{once:true});d.showModal();return d;
  }
  async function pendentes({epi,atualizar}){
    const d=modal("Assinaturas pendentes"),body=d.querySelector(".epi-body");
    body.innerHTML='<div class="epi-grid"><label>Pesquisar colaborador, função ou item<input type="search"></label><label>Tipo<select><option value="">Todos</option><option value="documento">Documento</option><option value="epi">EPI</option></select></label></div><p role="status">Carregando…</p><div class="epi-scroll"></div>';
    const status=body.querySelector("[role=status]"),lista=body.querySelector(".epi-scroll"),busca=body.querySelector("input"),tipo=body.querySelector("select");
    let rows=[],podeExcluir=false;
    function mostrar(){
      const filtradas=rows.filter(r=>(!tipo.value||tipo.value===r.tipo)&&normal([r.colaborador,r.titulo,r.funcao].join(" ")).includes(normal(busca.value)));
      status.textContent=filtradas.length+" de "+rows.length+" assinatura(s) pendente(s).";
      lista.innerHTML=filtradas.length?'<table><thead><tr><th>Colaborador</th><th>Função</th><th>Tipo</th><th>Assinatura solicitada</th><th>Data da solicitação</th></tr></thead><tbody>'+filtradas.map(r=>'<tr><td>'+esc(r.colaborador)+'</td><td>'+esc(r.funcao||"—")+'</td><td>'+(r.tipo==="epi"?"EPI":"Documento")+'</td><td>'+(r.tipo==="epi"?'<button data-registro="'+esc(r.id)+'">'+esc(r.titulo)+'</button>':esc(r.titulo))+'</td><td>'+esc(r.solicitado_em?new Date(r.solicitado_em).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"}):"—")+'</td>'+(podeExcluir?'<td><button data-excluir="'+esc(r.id)+'" data-tipo="'+esc(r.tipo)+'" data-usuario="'+esc(r.usuario_id)+'">Excluir</button></td>':'')+'</tr>').join("")+'</tbody></table>':'<p>'+(rows.length?"Nenhuma pendência corresponde à pesquisa.":"Todas as solicitações estão em dia.")+'</p>';
    }
    async function carregar(){
      try{const dados=await request("/distribuicao/pendentes");rows=dados.items;podeExcluir=dados.podeExcluir===true;atualizar(rows.length);mostrar();}catch(e){status.textContent=e.message;}
    }
    lista.onclick=async ev=>{
      const x=ev.target.closest("[data-excluir]");
      if(x){const r=rows.find(v=>String(v.id)===x.dataset.excluir&&v.tipo===x.dataset.tipo);if(!r||!confirm("Cancelar e excluir a solicitação de "+r.colaborador+" para "+r.titulo+"? A ação ficará registrada."))return;x.disabled=true;
        try{await request(r.tipo==="epi"?"/sst/fichas-epi/registros/"+r.id+"/excluir-pendente":"/distribuicao/solicitacoes/"+r.id+"/"+r.usuario_id+"/excluir",{justificativa:"Solicitação excluída pela Segurança do Trabalho"});await carregar();}
        catch(e){status.textContent=e.message;x.disabled=false;}return;}
      const b=ev.target.closest("[data-registro]");if(b)window.fichasEpi.abrirRegistro(b.dataset.registro,epi,carregar);
    };
    busca.oninput=tipo.onchange=mostrar;await carregar();
  }
  function editarCategoria(dados,grupo,concluido){
    const d=modal(grupo?"Editar categoria":"Criar categoria por função"),area=d.querySelector(".epi-body");
    area.innerHTML='<form class="epi-box"><label>Nome da categoria<input name="nome" required maxlength="100"></label><fieldset><legend>Funções incluídas</legend><div class="epi-grid">'+dados.cargos.map(c=>'<label class="epi-check"><input type="checkbox" name="cargo" value="'+esc(c.id)+'" '+(grupo?.cargos.includes(c.id)?"checked":"")+'>'+esc(c.nome)+'</label>').join("")+'</div></fieldset><p role="status"></p><button class="primary">Salvar categoria</button></form>';
    const f=area.querySelector("form");f.elements.nome.value=grupo?.nome||"";
    f.onsubmit=async ev=>{ev.preventDefault();const b=ev.submitter,msg=f.querySelector("[role=status]");b.disabled=true;
      try{const cargos=new FormData(f).getAll("cargo").map(Number);if(!cargos.length)throw Error("Selecione pelo menos uma função.");
        const {id}=await request("/distribuicao/publicos"+(grupo?"/"+grupo.id:""),{nome:f.elements.nome.value,cargos});await concluido(id);d.close();
      }catch(e){msg.textContent=e.message;}finally{b.disabled=false;}
    };
  }
  async function pasta({geral=false,presencial,atualizar}={}){
    const d=modal(geral?"Solicitar assinatura":nomePasta),area=d.querySelector(".epi-body");let alterado=false;
    d.addEventListener("close",()=>{if(alterado)atualizar?.();},{once:true});
    try{
      let [dados,{documentos}]=await Promise.all([request("/distribuicao/publicos"),request("")]);
      const docs=documentos.filter(v=>geral||!["Entrega de EPI","Retirada de EPI","Fichas de EPI"].includes(v.categoria));
      const inventario='<section class="epi-box" data-inventario><h3>Arquivos da pasta</h3><label>Pesquisar documento<input type="search"></label><div data-arquivos></div></section>';
      area.innerHTML=(geral?"":inventario)+(geral?"":'<form class="epi-box" data-upload><h3>Anexar documento</h3><label>Arquivo (até 25 MB)<input name="arquivo" type="file" required accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg,.webp,.txt,.csv"></label><label>Nome do documento<input name="titulo" maxlength="200" required></label><button class="primary">Salvar na pasta</button><p role="status"></p></form>')+
        '<form class="epi-box" data-envio><h3>Enviar ao Meu RH</h3><label>Documento<select name="doc" required></select></label><div data-original></div><div class="epi-grid"><label>Enviar para<select name="tipo"><option value="pessoa">Um colaborador</option><option value="todos">Todos os colaboradores</option><option value="categoria">Categoria de colaboradores</option></select></label><label data-destino><span></span><select name="alvo"></select></label></div><details data-publico><summary></summary><ul></ul></details><div class="epi-tools"><button type="button" data-nova>Criar categoria por função</button><button type="button" data-editar>Editar categoria</button></div><button class="primary" type="submit">Solicitar assinatura no Meu RH</button><p role="status" aria-live="polite"></p></form>'+
        (geral&&presencial?'<div class="epi-tools"><button data-presencial>Assinatura presencial de documento</button></div>':'');
      const f=area.querySelector("[data-envio]"),{doc,tipo,alvo}=f.elements,envio=f.querySelector("[type=submit]"),msg=f.querySelector("[role=status]"),u=area.querySelector("[data-upload]");
      const invent=area.querySelector("[data-inventario]");
      function arquivos(){
        if(!invent)return;
        const termo=normal(invent.querySelector("input").value);
        const visiveis=docs.filter(v=>normal(v.titulo).includes(termo));
        invent.querySelector("[data-arquivos]").innerHTML=visiveis.map(v=>'<div class="epi-row"><span><strong>'+esc(v.titulo)+'</strong><small> · Pendentes '+Number(v.pendentes||0)+' · Assinadas '+Number(v.assinados||0)+'</small></span><button type="button" data-escolher="'+esc(v.id)+'">Usar este documento</button></div>').join("")||"<p>"+(docs.length?"Nenhum documento corresponde à pesquisa.":"A pasta ainda está vazia.")+"</p>";
      }
      if(invent){invent.querySelector("input").oninput=arquivos;invent.onclick=ev=>{
        const b=ev.target.closest("[data-escolher]");if(b){doc.value=b.dataset.escolher;doc.onchange();tipo.focus();}
      };}
      const lista=()=>{arquivos();doc.innerHTML=op("",docs.length?"Selecione um documento":"Nenhum documento na pasta")+docs.map(v=>op(v.id,v.titulo)).join("");};
      function original(){
        const host=f.querySelector("[data-original]"),v=docs.find(x=>String(x.id)===doc.value);host.replaceChildren();if(!v)return;
        let anexo;try{anexo=JSON.parse(v.corpo).tipo==="sst-anexo-v1";}catch{}
        if(anexo){const a=document.createElement("a");a.className="epi-link";a.href=api+"/"+v.id+"/arquivo";a.target="_blank";a.rel="noopener";a.textContent="Abrir arquivo";host.append(a);}
        else{const det=document.createElement("details");det.innerHTML="<summary>Ler documento</summary><pre></pre>";det.lastChild.textContent=v.corpo;host.append(det);}
      }
      function previa(){
        const grupo=dados.grupos.find(g=>String(g.id)===alvo.value);
        const pessoas=dados.pessoas.filter(p=>tipo.value==="todos"||(tipo.value==="pessoa"?String(p.id)===alvo.value:grupo?.cargos.includes(p.cargo_id)));
        f.querySelector("[data-publico] summary").textContent=pessoas.length+" colaborador(es) ativo(s) selecionado(s)";
        f.querySelector("ul").innerHTML=pessoas.map(p=>"<li>"+esc(p.nome)+"</li>").join("");
        f.querySelector("[data-editar]").hidden=tipo.value!=="categoria"||!grupo||!dados.editar;
        envio.disabled=!doc.value||!pessoas.length||!dados.criar;
      }
      function destinos(selecionado){
        const cat=tipo.value==="categoria",dest=f.querySelector("[data-destino]");
        dest.hidden=tipo.value==="todos";dest.querySelector("span").textContent=cat?"Categoria":"Colaborador";
        alvo.innerHTML=op("","Selecione")+(cat?dados.grupos:dados.pessoas).map(p=>op(p.id,p.nome)).join("");
        if(selecionado)alvo.value=String(selecionado);previa();
      }
      lista();destinos();f.querySelector("[data-nova]").hidden=!dados.criar;
      doc.onchange=()=>{original();previa();msg.textContent="";};tipo.onchange=()=>{destinos();msg.textContent="";};alvo.onchange=()=>{previa();msg.textContent="";};
      const salvo=async id=>{dados=await request("/distribuicao/publicos");tipo.value="categoria";destinos(id);msg.textContent="Categoria salva.";};
      f.querySelector("[data-nova]").onclick=()=>editarCategoria(dados,null,salvo);
      f.querySelector("[data-editar]").onclick=()=>editarCategoria(dados,dados.grupos.find(g=>String(g.id)===alvo.value),salvo);
      f.onsubmit=async ev=>{ev.preventDefault();envio.disabled=true;const selecao={tipo:tipo.value,alvo:Number(alvo.value)};const titulo=doc.selectedOptions[0].textContent,selecionado=doc.value;
        try{const r=await request("/distribuicao/documentos/"+doc.value+"/enviar",selecao);alterado=true;
          const registro=docs.find(v=>String(v.id)===String(selecionado));if(registro)registro.pendentes=Number(registro.pendentes||0)+r.enviados;arquivos();
          msg.textContent=titulo+" · "+r.enviados+" solicitação(ões) enviada(s) ao Meu RH. "+r.existentes+" já vinculada(s).";
        }catch(e){msg.textContent=e.message;}finally{previa();}
      };
      if(u){
        u.hidden=!dados.criar;
        const cats=await request("/pastas");const catLabel=document.createElement("label");catLabel.textContent="Categoria do documento";const cat=document.createElement("select");cat.name="categoria";cat.required=true;cat.innerHTML=op(nomePasta,nomePasta)+cats.filter(x=>x.nome!==nomePasta).map(x=>op(x.nome,x.nome)).join("");catLabel.append(cat);u.insertBefore(catLabel,u.querySelector("button[type=submit]"));
        u.elements.arquivo.onchange=()=>{if(!u.elements.titulo.value.trim())u.elements.titulo.value=(u.elements.arquivo.files[0]?.name||"").replace(/\.[^.]+$/,"").slice(0,200);};
        u.onsubmit=async ev=>{ev.preventDefault();const b=ev.submitter,m=u.querySelector("[role=status]"),body=new FormData(u);body.set("categoria",u.elements.categoria.value);b.disabled=true;
          try{if(body.get("arquivo").size>25*1024*1024)throw Error("Selecione um arquivo de até 25 MB.");
            const {id}=await request("/upload",body);alterado=true;
            docs.unshift({id,titulo:body.get("titulo"),categoria:body.get("categoria"),corpo:JSON.stringify({tipo:"sst-anexo-v1"})});lista();doc.value=String(id);original();previa();u.reset();m.textContent="Documento anexado. Selecione quem deve assinar.";tipo.focus();
          }catch(e){m.textContent=e.message;}finally{b.disabled=false;}
        };
      }
      const btn=area.querySelector("[data-presencial]");if(btn)btn.onclick=()=>{d.close();presencial();};
    }catch(e){area.textContent=e.message;}
  }
  async function historico({epi,comprovante}){
    const d=modal("Histórico de assinaturas"),body=d.querySelector(".epi-body");
    d.classList.add("sst-historico");
    body.innerHTML='<div class="sst-hist-filtros"><label>Buscar por colaborador ou documento<input type="search" placeholder="Nome, documento ou EPI"></label><label>Tipo<select data-tipo><option value="">Todos</option><option value="documento">Documentos</option><option value="epi">EPIs</option></select></label><label>Situação<select data-estado><option value="">Todas</option><option>Assinado</option><option>Arquivado</option><option>Excluída</option></select></label></div><p role="status">Carregando assinaturas…</p><div class="sst-hist-lista"></div>';
    const lista=body.querySelector(".sst-hist-lista"),msg=body.querySelector("[role=status]"),busca=body.querySelector("input");
    const tipo=body.querySelector("[data-tipo]"),estado=body.querySelector("[data-estado]");
    const formato=new Intl.DateTimeFormat("pt-BR",{dateStyle:"short",timeStyle:"short",timeZone:"America/Sao_Paulo"});
    const situacao=r=>r.excluida_em?"Excluída":r.arquivado_em?"Arquivado":"Assinado";
    const inicial=nome=>String(nome||"").trim().split(/\s+/).filter(Boolean).filter((v,i,a)=>i===0||i===a.length-1).map(v=>v[0]).join("").toUpperCase();
    let registros=[],visiveis=[];
    function desenhar(){
      visiveis=registros.filter(r=>(!tipo.value||tipo.value===r.tipo)&&(!estado.value||estado.value===situacao(r))&&normal([r.nome,r.titulo,r.categoria].join(" ")).includes(normal(busca.value)));
      msg.textContent=visiveis.length===1?"1 assinatura":visiveis.length+" assinaturas";
      lista.innerHTML=visiveis.map((r,i)=>{
        const foto=String(r.foto_url||""),imagem=foto.startsWith("/colaborador/")?'<img src="'+esc(foto)+'" loading="lazy" alt="">':"";
        const estado=situacao(r),base=epi.gestao?"/colaborador/api/sst/fichas-epi":"/colaborador/api/sst/minha-ficha";
        const acao=r.arquivo?'<a class="epi-link" href="'+base+'/registros/'+encodeURIComponent(r.id)+'/excluidas/'+encodeURIComponent(r.arquivo)+'/pdf" target="_blank" rel="noopener">PDF arquivado</a>':'<button data-recibo="'+i+'">Ver comprovante</button>';
        return '<article class="sst-hist-item"><div class="sst-hist-avatar" aria-hidden="true"><span>'+esc(inicial(r.nome))+'</span>'+imagem+'</div><div class="sst-hist-info"><strong>'+esc(r.nome)+'</strong><span>'+esc(r.titulo)+'</span><small>'+(r.tipo==="epi"?"EPI · #"+esc(r.id):esc(r.categoria||"Documento"))+' · '+esc(formato.format(new Date(r.assinado_em)))+'</small>'+(r.arquivo?'<small>Excluída em '+esc(formato.format(new Date(r.excluida_em)))+' por '+esc(r.autor_nome)+' · '+esc(r.motivo)+'</small>':'')+'</div><span class="sst-hist-estado" data-situacao="'+estado+'">'+estado+'</span>'+acao+'</article>';
      }).join("")||'<p class="sst-hist-vazio">'+(registros.length?"Nenhuma assinatura corresponde aos filtros.":"O histórico ainda está vazio.")+'</p>';
    }
    lista.addEventListener("error",e=>{if(e.target.tagName==="IMG")e.target.remove();},true);
    async function carregar(){try{registros=await request("/assinaturas/historico");desenhar();}catch(e){msg.textContent=e.message;}}
    lista.onclick=ev=>{
      const b=ev.target.closest("[data-recibo]");if(!b)return;
      const r=visiveis[Number(b.dataset.recibo)];
      if(r.tipo==="epi")window.fichasEpi.abrirRegistro(r.id,epi,carregar);
      else comprovante(r.id,r.usuario_id).catch(e=>{msg.textContent=e.message;});
    };
    busca.oninput=tipo.onchange=estado.onchange=desenhar;await carregar();
  }
  window.sstDistribuicao={nomePasta,pendentes,pasta,historico};
})();

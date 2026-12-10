(() => {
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

const criar = (tag, texto, classe) => {
  const e = document.createElement(tag);
  if (texto != null) e.textContent = texto;
  if (classe) e.className = classe;
  return e;
};
const botao = (texto, acao) => {
  const b = criar("button", texto);
  b.type = "button";
  b.onclick = acao;
  return b;
};
const serieIgual = (a,b) => String(a ?? "").trim().toUpperCase() === String(b ?? "").trim().toUpperCase();
const dataCurta = s => s ? s.split("-").reverse().join("/") : "";
const camposCliente = ["empresa","fantasia","documento","telefone","email","local","bling","solicitante"];
const camposEquipamento = ["modelo","produto","nota","pedido","compra","instalacao","fabricante"];

export async function registrarNaOs(http, ordem, chamado, nota) {
  const url = "/colaborador/api/bling/ordens-servico/" + ordem.id;
  const {data,versao} = await http(url+"/edicao");
  if (!chamado.serie || !serieIgual(chamado.serie,data.numeroSerieEquipamento)) throw Error("A série desta OS mudou. Atualize o histórico.");
  const linha = "[" + chamado.protocolo + "] " + nota.trim();
  const antes = String(data.observacoesInternas || "");
  if (antes.split(/\r?\n/).includes(linha)) return "Esta informação já consta na OS.";
  const texto = [antes,linha].filter(Boolean).join("\n");
  if (texto.length > 16000) throw Error("A observação ultrapassa o tamanho permitido pelo Bling.");
  await http(url,"PATCH",{versao,dados:{observacoesInternas:texto}});
  return "Informação registrada na OS " + ordem.numero + " do Bling.";
}

export function historicoEquipamento(area, serie, {api, abrir, carregar, contato, anotar, atual}) {
  const titulo = criar("h3","Histórico do equipamento");
  const msg = criar("p","Consultando o portal e o Bling…","muted");
  const lista = criar("div");
  area.replaceChildren(titulo,msg,lista);
  const visto = new Set();
  const vigente = () => msg.isConnected;
  async function pagina(n) {
    if (!vigente()) return;
    const b = lista.querySelector(".mais-historico");
    if (b) b.disabled = true;
    try {
      const r = await api("/historico-equipamento?"+new URLSearchParams({serie,pagina:n}));
      if (!vigente()) return;
      b?.remove();
      for (const local of r.locais) {
        if (visto.has("at"+local.id)) continue;
        visto.add("at"+local.id);
        const linha = criar("div",null,"record");
        linha.append(criar("strong","Portal · "+local.protocolo), criar("p",[local.empresa,local.modelo,local.status].filter(Boolean).join(" · ")));
        if (local.fabricante) linha.append(criar("p","Fabricante registrado · "+local.fabricante));
        if (abrir && String(local.id)!==String(atual)) linha.append(botao("Abrir protocolo",()=>abrir(local.id)));
        lista.append(linha);
      }
      for (const os of r.ordens) {
        if (visto.has("os"+os.id)) continue;
        visto.add("os"+os.id);
        const card = criar("details",null,"record");
        card.append(criar("summary","Bling · OS "+os.numero+ (os.conclusao ? " · Concluída em "+dataCurta(os.conclusao) : os.abertura ? " · Aberta em "+dataCurta(os.abertura) : "")));
        if (os.verificadoEm) card.append(criar("small","Última consulta confirmada · "+new Date(os.verificadoEm).toLocaleString("pt-BR")));
        for (const [titulo,valor] of [["Equipamento",os.modelo],["Situação",os.situacao],["Relato",os.relato],["Registro de serviço",os.servico],["Fabricação",os.fabricacao.join(" · ")]]) {
          if (valor) card.append(criar("p",titulo+" · "+valor));
        }
        const link=criar("a","Abrir OS completa no Bling","link");
        link.href="https://www.bling.com.br/ordem.servicos.php#edit/"+encodeURIComponent(os.id);
        link.target="_blank";link.rel="noopener noreferrer";card.append(link);
        if (contato && os.contatoId && r.lerContato) card.append(botao("Usar cliente desta OS",()=>contato(os.contatoId)));
        if (anotar && r.editar && !os.verificadoEm) card.append(botao("Adicionar informação à OS",()=>anotar(os)));
        lista.append(card);
      }
      if (n===1) carregar?.(r);
      const infos = [];
      if (r.aviso) infos.push(r.aviso);
      if (!visto.size && !r.aviso) infos.push("Nenhum chamado ou OS encontrado para esta série.");
      if (n===1 && visto.size && !r.locais.some(x=>x.fabricante) && !r.ordens.some(x=>x.fabricacao.length)) infos.push("Fabricação não informada nos registros exibidos.");
      msg.textContent = infos.join(" ");
      if (r.maisLocais || r.maisBling) {
        const mais = botao("Ver mais registros",()=>pagina(n+1));
        mais.className="mais-historico";
        lista.append(mais);
      }
      if (r.aviso) msg.append(" ",botao("Consultar novamente",()=>historicoEquipamento(area,serie,{api,abrir,carregar,contato,anotar,atual})));
    } catch (e) {
      if (vigente()) {
        msg.textContent=e.message+" ";
        if (b) b.disabled=false;
        else msg.append(botao("Tentar novamente",()=>pagina(n)));
      }
    }
  }
  return pagina(1);
}

export function conectarCadastros(form, {api, cadastro}) {
  const f = form.elements, nome = f.empresa, serie = f.serie;
  const original = cadastro || {};
  const copiados = {cliente:new Map(),equipamento:new Map()};
  for (const [tipo,chaves,temOrigem] of [["cliente",camposCliente,original.bling],["equipamento",camposEquipamento,original.serie]]) {
    if (temOrigem) for (const k of chaves) if (f[k].value) copiados[tipo].set(k,f[k].value);
  }
  function limpar(tipo, manter) {
    for (const [k,v] of copiados[tipo]) if (k!==manter && f[k].value===v) f[k].value="";
    copiados[tipo].clear();
  }
  function aplicar(tipo,k,v,substituir=false) {
    if (!v || (!substituir && f[k].value)) return;
    f[k].value=String(v).slice(0,f[k].maxLength>0 ? f[k].maxLength : undefined);
    copiados[tipo].set(k,f[k].value);
  }
  const caixa = criar("div",null,"sugestoes-cliente"), lista = criar("div"), aviso = criar("small");
  const inputLabel=nome.parentElement;
  const grupoNome = criar("div",null,"busca-cliente");
  inputLabel.replaceWith(grupoNome); grupoNome.append(inputLabel,caixa);
  caixa.append(lista,aviso);
  lista.id="clientesBlingSugestoes"; lista.setAttribute("role","listbox"); lista.hidden=true;
  aviso.setAttribute("role","status");
  nome.autocomplete="off";nome.placeholder="Digite a razão social para buscar no Bling";
  nome.setAttribute("role","combobox");nome.setAttribute("aria-controls",lista.id);nome.setAttribute("aria-autocomplete","list");
  let clienteDaSerie=false;
  let versao=0, timer, ativo=-1, itens=[], pendente=null, selecionando=false, associado=!!original.bling;
  function fechar(){lista.replaceChildren();lista.hidden=true;nome.setAttribute("aria-expanded","false");nome.removeAttribute("aria-activedescendant");ativo=-1;itens=[];}
  fechar();
  function selecionar(id, daSerie=false) {
    clienteDaSerie=daSerie;
    clearTimeout(timer);const seq=++versao;
    fechar();aviso.textContent="Carregando o cadastro do Bling…";selecionando=true;
    pendente=(async()=>{
      try {
        const c=await api("/clientes-bling/"+id);
        if (seq!==versao || !nome.isConnected) return;
        limpar("cliente"); nome.value="";
        // A empresa, o documento e o código devem pertencer ao mesmo contato.
        for (const k of ["documento","bling","fantasia","email","telefone","local"]) f[k].value="";
        for (const k of camposCliente) aplicar("cliente",k,c[k],k==="empresa");
        associado=true;
        aviso.textContent="Cadastro carregado do Bling."+ (c.local ? " Confira se o endereço corresponde ao local de instalação." : "");
      } catch(e) {if(seq===versao && nome.isConnected) aviso.textContent=e.message;}
      finally {if(seq===versao){selecionando=false;pendente=null;}}
    })();
    return pendente;
  }
  async function buscar(doc=false) {
    const seq=++versao, termo=(doc?f.documento:nome).value.trim();
    const atual=()=>seq===versao && nome.isConnected;
    fechar();aviso.textContent="";
    if (!doc && termo.length<2) return;
    aviso.textContent="Buscando clientes no Bling…";
    try {
      const rows=await api("/clientes-bling?"+new URLSearchParams(doc?{documento:termo}:{nome:termo}));
      if (!atual()) return;
      if (!rows.length) {aviso.textContent="Nenhum cadastro encontrado no Bling.";return;}
      if (rows.length===1 && (doc || rows[0].empresa.localeCompare(termo,"pt-BR",{sensitivity:"base"})===0)) return selecionar(rows[0].id);
      itens=rows;
      lista.replaceChildren(...rows.map((c,i)=>{
        const opt=criar("div",[c.empresa,c.documento,"Cód. "+c.bling].filter(Boolean).join(" · "));
        opt.id="clienteBling"+i;opt.setAttribute("role","option");opt.setAttribute("aria-selected","false");
        opt.onmousedown=e=>e.preventDefault();opt.onclick=()=>selecionar(c.id);
        return opt;
      }));
      lista.hidden=false;nome.setAttribute("aria-expanded","true");
      aviso.textContent="Selecione o cadastro do Bling.";
    } catch(e) {if(atual()) aviso.textContent=e.message;}
  }
  nome.oninput=()=>{
    ++versao;clearTimeout(timer);pendente=null;selecionando=false;fechar();aviso.textContent="";
    clienteDaSerie=false;limpar("cliente","empresa");associado=false;
    timer=setTimeout(()=>buscar(),400);
  };
  nome.onkeydown=e=>{
    if(e.key==="Escape"){++versao;clearTimeout(timer);fechar();aviso.textContent="";selecionando=false;pendente=null;return;}
    if(!itens.length)return;
    if(["ArrowDown","ArrowUp"].includes(e.key)){
      e.preventDefault();ativo=(ativo+(e.key==="ArrowDown"?1:itens.length-1)+itens.length)%itens.length;
      [...lista.children].forEach((o,i)=>o.setAttribute("aria-selected",String(i===ativo)));
      nome.setAttribute("aria-activedescendant",lista.children[ativo].id);lista.children[ativo].scrollIntoView({block:"nearest"});
    }
    if(e.key==="Enter"){e.preventDefault();selecionar(itens[Math.max(0,ativo)].id);}
  };
  f.documento.addEventListener("input",()=>{
    if (associado){limpar("cliente","documento");associado=false;}
    clearTimeout(timer);++versao;pendente=null;selecionando=false;fechar();aviso.textContent="";
  });
  const docBtn=botao("Consultar pelo CPF ou CNPJ",()=>buscar(true));
  docBtn.className="consulta-doc";f.bling.parentElement.after(docBtn);
  const hist=criar("section",null,"historico-serie wide");serie.closest(".fields").append(hist);
  serie.placeholder="Informe a série para consultar o histórico";
  let tempoSerie,ultimaSerie="",buscaSerie;
  function consultarSerie() {
    const s=serie.value.trim();clearTimeout(tempoSerie);
    if(!s || serieIgual(s,ultimaSerie))return;
    ultimaSerie=s;hist.hidden=false;
    buscaSerie=historicoEquipamento(hist,s,{api,contato:selecionar,carregar:r=>{
      if (!serie.isConnected || !serieIgual(s,serie.value)) return;
      for (const k of camposEquipamento) {
        const porOs=k==="modelo" ? r.ordens.map(o=>o.modelo) : k==="fabricante" ? r.ordens.flatMap(o=>o.fabricacao.filter(l=>/^fabricante\s*:/i.test(l)).map(l=>l.slice(l.indexOf(":")+1).trim())) : [];
        const fontes=r.locais.map(x=>x[k]).concat(porOs).filter(Boolean);
        if (fontes.length && new Set(fontes.map(v=>String(v).trim().toUpperCase())).size===1) aplicar("equipamento",k,fontes[0]);
      }
      if (!nome.value && !f.documento.value && !selecionando && !r.maisLocais && !r.ordens.length && r.locais.length &&
          r.locais.every(x=>x.empresa===r.locais[0].empresa && x.cliente.documento===r.locais[0].cliente.documento)) {
        const cliente=r.locais[0].cliente;
        for(const k of Object.keys(cliente)) aplicar("cliente",k,cliente[k]);
        clienteDaSerie=true;associado=!!cliente.bling;aviso.textContent="Cliente recuperado do protocolo "+r.locais[0].protocolo+".";
      }
      // O operador pode escolher o cliente da OS mesmo quando houve troca de proprietário.
      const donos=[...new Set(r.ordens.map(o=>o.contatoId).filter(Boolean))];
      if(!nome.value && !f.documento.value && !selecionando && !r.aviso && !r.maisBling && !r.maisLocais && !r.locais.length && donos.length===1 && r.ordens.every(o=>o.contatoId===donos[0]) && r.lerContato) {
        selecionar(donos[0],true);
      }
    }});
  }
  serie.oninput=()=>{
    clearTimeout(tempoSerie);
    if (ultimaSerie && serieIgual(ultimaSerie,serie.value)) return;
    if(clienteDaSerie){++versao;selecionando=false;pendente=null;limpar("cliente");clienteDaSerie=false;associado=false;aviso.textContent="";}
    limpar("equipamento");ultimaSerie="";hist.replaceChildren();hist.hidden=true;
    tempoSerie=setTimeout(consultarSerie,650);
  };
  serie.onblur=consultarSerie;
  if(serie.value) consultarSerie();else hist.hidden=true;
  return async()=>{consultarSerie();await buscaSerie;if(pendente)await pendente;};
}

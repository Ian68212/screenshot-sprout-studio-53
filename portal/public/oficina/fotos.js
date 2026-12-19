import { ETR, ETPM, COMPLEMENTAR_ETR, fotoComplementarETR, VISTAS_ETR, slotsETR } from "./evidencias.js?v=complementares-20261219";
import { raiz, btn, el, campo, sel, modal, acao, aviso } from "./ui.js";
import { prepareImage } from "../homologacao/ordem-servico-fotos.js";
const pendentes = new Map();

// Visualizador local: zoom por pinça, arraste, duplo toque e controles acessíveis.
export function fotoAmpliavel(container, src, alt="Foto"){
  const area=el("div",null,"foto-zoom-area"),img=el("img");
  img.src=src;img.alt=alt;img.draggable=false;
  area.append(img);
  const controles=el("div",null,"foto-zoom-controles"),nivel=el("span","100%");
  const pontos=new Map();let escala=1,x=0,y=0,anterior=null,ultimoToque=0,moveu=false;
  function aplicar(){
    const w=img.offsetWidth,h=img.offsetHeight;
    const mx=Math.max(0,(w*escala-area.clientWidth)/2),my=Math.max(0,(h*escala-area.clientHeight)/2);
    x=Math.max(-mx,Math.min(mx,x));y=Math.max(-my,Math.min(my,y));
    img.style.transform="translate("+x+"px,"+y+"px) scale("+escala+")";
    nivel.textContent=Math.round(escala*100)+"%";
  }
  function zoom(valor,cx=area.clientWidth/2,cy=area.clientHeight/2){
    const proxima=Math.max(1,Math.min(5,valor)),r=proxima/escala;
    x=(x-(cx-area.clientWidth/2))*r+(cx-area.clientWidth/2);
    y=(y-(cy-area.clientHeight/2))*r+(cy-area.clientHeight/2);
    escala=proxima;if(escala===1)x=y=0;aplicar();
  }
  function medir(){
    const a=[...pontos.values()];if(!a.length)return null;
    if(a.length===1)return {x:a[0].x,y:a[0].y,d:0};
    return {x:(a[0].x+a[1].x)/2,y:(a[0].y+a[1].y)/2,d:Math.hypot(a[0].x-a[1].x,a[0].y-a[1].y)};
  }
  function ponto(e){const r=area.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top};}
  area.addEventListener("pointerdown",e=>{if(!pontos.size)moveu=false;pontos.set(e.pointerId,ponto(e));area.setPointerCapture(e.pointerId);if(pontos.size>1)moveu=true;anterior=medir();});
  area.addEventListener("pointermove",e=>{
    if(!pontos.has(e.pointerId))return;
    pontos.set(e.pointerId,ponto(e));const atual=medir();
    if(anterior){
      if(Math.abs(atual.x-anterior.x)+Math.abs(atual.y-anterior.y)>2)moveu=true;
      if(atual.d&&anterior.d){x+=atual.x-anterior.x;y+=atual.y-anterior.y;zoom(escala*atual.d/anterior.d,atual.x,atual.y);}
      else if(escala>1){x+=atual.x-anterior.x;y+=atual.y-anterior.y;aplicar();}
    }anterior=atual;
  });
  function terminar(e){
    if(!pontos.has(e.pointerId))return;
    pontos.delete(e.pointerId);anterior=medir();
    if(!pontos.size&&e.type==="pointerup"&&!moveu){const agora=Date.now();if(agora-ultimoToque<320){const p=ponto(e);zoom(escala===1?2:1,p.x,p.y);ultimoToque=0;}else ultimoToque=agora;}
  }
  for(const ev of ["pointerup","pointercancel","lostpointercapture"])area.addEventListener(ev,terminar);
  area.addEventListener("wheel",e=>{e.preventDefault();const p=ponto(e);zoom(escala*(e.deltaY<0?1.15:0.87),p.x,p.y);},{passive:false});
  controles.append(btn("−",()=>zoom(escala/1.3)),nivel,btn("+",()=>zoom(escala*1.3)),btn("Restaurar",()=>zoom(1)));
  controles.firstChild.setAttribute("aria-label","Diminuir zoom");controles.children[2].setAttribute("aria-label","Aumentar zoom");
  img.onload=aplicar;container.append(area,controles,el("small","Use dois dedos para ampliar e arraste para explorar a foto."));
  return area;
}

export function botaoExclusao(parent,rotulo,fn){
  const box=el("div",null,"exclusao-evidencia"),status=el("small","");
  const inicial=btn(rotulo,()=>{inicial.hidden=true;confirmar.hidden=cancelar.hidden=false;status.textContent="Confirma a exclusão deste arquivo?";});
  inicial.classList.add("excluir-evidencia");
  const confirmar=btn("Confirmar exclusão",async()=>{cancelar.disabled=true;try{await fn();}catch(e){status.textContent=e.message;throw e;}finally{cancelar.disabled=false;}});
  confirmar.classList.add("excluir-evidencia");confirmar.hidden=true;
  const cancelar=btn("Cancelar exclusão",()=>{inicial.hidden=false;confirmar.hidden=cancelar.hidden=true;status.textContent="";});cancelar.hidden=true;
  box.append(inicial,confirmar,cancelar,status);parent.append(box);return box;
}
export async function excluirFotoOS(os,f){
  await acao(os.id,"fotos/"+f.id+"/excluir",{});
  os.fotos=os.fotos.filter(x=>Number(x.id)!==Number(f.id));
  os.versao=Number(os.versao||0)+1;
}

export function galeria(parent, os, pode, { etapa, compacta = false, rapido = false, pos = false, recebimento = false } = {}) {
  const raizFoto = raiz + "/ordens/" + os.id + "/fotos",
    box = el("div", null, "fotos"),
    fila = el("div"),
    acoes = el("div", null, "acoes");
  parent.append(acoes, fila, box);
  const entrada = recebimento || os.fase === "Rascunho" && !etapa && !pos;
  const extraPanel=entrada?el("div",null,"fotos-complementares"):null;
  const extraBox=extraPanel?el("div",null,"fotos fotos-complementares-grid"):null;
  const extraCount=extraPanel?el("small",""):null;
  const extraActions=extraPanel?el("div",null,"acoes fotos-complementares-acoes"):null;
  if(extraPanel){extraPanel.append(el("h3","Fotos complementares"),el("p","Opcional · adicione quantas fotos precisar, além das quatro oficiais."),extraActions,extraBox,extraCount);parent.append(extraPanel);}
  if (compacta) parent.classList.add("galeria-compacta");
  function mostrar(f) {
    const fig = el("figure"),
      img = el("img");
    img.src = raizFoto + "/" + f.id;
    img.alt = f.legenda || f.categoria;
    img.loading = "lazy";
    fig.append(img, el("figcaption", f.legenda || f.categoria));
    (extraBox&&fotoComplementarETR(f)?extraBox:box).append(fig);
    img.tabIndex = 0;
    img.onkeydown = (e) => {
      if (e.key === "Enter") img.click();
    };
    img.onclick = () => {
      const p = modal("Foto da OS RX-" + os.id);
      fotoAmpliavel(p,img.src,img.alt);
      if(pode && (f.categoria!==ETPM||os.fase===ETPM))botaoExclusao(p,"Excluir foto",async()=>{
        if(Array.from(pendentes.values()).some(p=>p.os===os.id))throw Error("Aguarde o envio das fotos antes de excluir.");
        await excluirFotoOS(os,f);fig.remove();contar();document.querySelector("#modal").close();
        aviso("Foto excluída. Você pode registrar uma nova imagem.");
      });
      if (pode && os.fase === "Rascunho" && !(f.categoria===ETR&&!f.item)) {
        const desc = campo(p, "Legenda", "text", f.legenda);
        p.append(
          btn("Salvar legenda", async () => {
            await acao(os.id, "legenda", { foto: f.id, legenda: desc.value });
            f.legenda = desc.value;
            fig.querySelector("figcaption").textContent = f.legenda;
            document.querySelector("#modal").close();
          }),
          btn("Substituir pela galeria", () => escolher(false, f.id, null, fotoComplementarETR(f))),
        );
      }
    };
    fig.dataset.foto = f.id;
    if(rapido && f.categoria===ETR&&!f.item)fig.hidden=true;
  }
  for (const f of os.fotos) if (pos ? f.categoria === ETPM : (!etapa || f.item == etapa) && f.categoria !== ETPM) mostrar(f);
  const desmontagem = etapa && etapa == os.desmontagemId;
  const contador = el("p");
  let botoesVistas=[];
  function contar() {
    if(extraCount){const n=os.fotos.filter(fotoComplementarETR).length;extraCount.textContent=n?n+" foto(s) complementar(es) registrada(s).":"Nenhuma foto complementar anexada."; }
    if (pos) contador.textContent = os.fotos.filter(f=>f.categoria===ETPM).length + " de 2 fotos da máquina finalizada";
    else if (entrada) contador.textContent = slotsETR(os.fotos).filter(Boolean).length + " de 4 fotos obrigatórias do recebimento";
    if(entrada)for(const [i,botao] of botoesVistas.entries()){
      const foto=slotsETR(os.fotos)[i];
      if(!rapido){botao.disabled=!!foto;continue;}
      const preview=botao.querySelector(".vista-preview");
      if(preview){
        preview.replaceChildren();
        if(foto){const img=el("img");img.src=raizFoto+"/"+foto.id;img.alt=VISTAS_ETR[i];preview.append(img);}
        else preview.append(el("span","📷","vista-camera-icone"));
      }
      botao.querySelector(".vista-status").textContent=foto?"Foto registrada":"Toque para fotografar";
      botao.classList.toggle("vista-registrada",!!foto);
      botao.setAttribute("aria-label",foto?"Visualizar "+VISTAS_ETR[i]:"Fotografar "+VISTAS_ETR[i]);
    }
    if (desmontagem) contador.textContent = os.fotos.filter(f => f.item == etapa && f.categoria === ETR).length + " de 2 fotos obrigatórias da desmontagem · ETR";
  }
  if ((!compacta && entrada) || pos || desmontagem) { parent.insertBefore(contador, acoes); contar(); }
  if (extraCount) contar();
  if (!pode) return;
  const categoria = sel(parent, "Vista da foto", [
    ...(pos ? [ETPM] : entrada ? [ETR] : []),
    "Avaria",
    "Equipamento inteiro",
    "Plaqueta",
    "Execução",
    "Saída",
    "Outra",
  ]);
  if (etapa) categoria.value = "Execução";
  if (pos || etapa || compacta || rapido) categoria.parentElement.hidden = true;
  const item =
    !entrada && !pos && !etapa && !compacta && !rapido && os.itens.length
      ? sel(parent, "Associar a item da execução", [
          ["", "Sem item"],
          ...os.itens.map((i) => [i.id, i.descricao]),
        ])
      : null;
  async function escolher(camera, substituir, vistaETR=null, complementar=false) {
    if (vistaETR!==null && pendentes.size && Array.from(pendentes.values()).some(p=>p.os===os.id&&p.vistaETR===vistaETR)){aviso("Já existe uma foto sendo enviada para esta vista.");return;}
    if (entrada && camera && navigator.mediaDevices?.getUserMedia && (rapido || /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent))) {
      // Android WebView ignores capture in its native generic file chooser. Open the live rear camera directly.
      try {
        const { fotografar } = await import("./camera-recebimento.js");
        const foto = await fotografar();
        if (foto) await processar([foto], substituir, vistaETR, complementar);
      } catch(e){aviso(e.message);}
      return;
    }
    const i = el("input");
    i.type = "file";
    i.accept = "image/*";
    i.multiple = !camera && !substituir && vistaETR===null;
    if (camera) i.setAttribute("capture", "environment");
    i.onchange = () => processar(i.files, substituir, vistaETR, complementar);
    i.click();
  }
  async function processar(arquivos, substituir, vistaETR=null, complementar=false) {
      const vista = substituir
        ? os.fotos.find((f) => f.id == substituir)?.categoria
        : categoria.value;
      const extra=entrada&&(complementar||vista===COMPLEMENTAR_ETR);
      if (pos && arquivos.length + os.fotos.filter(f=>f.categoria===ETPM).length > 2) {
        aviso("Selecione somente as fotos que faltam para completar as duas evidências pós-manutenção."); return;
      }
      if (substituir) document.querySelector("#modal").close();
      else if (arquivos.length && !etapa) categoria.value = entrada ? ETR : pos ? ETPM : "Avaria";
      for (const f of arquivos) {
        const indice=entrada&&!extra?(vistaETR??slotsETR(os.fotos).indexOf(null)):null;
        if(entrada&&!extra&&indice<0){aviso("As quatro vistas já estão completas.");break;}
        const k = crypto.randomUUID(),
          p = {
            file: f,
            chave: k,
            categoria: extra ? COMPLEMENTAR_ETR : entrada ? ETR : vista || categoria.value,
            ...(entrada&&!extra?{vistaETR:indice}:{}),
            item: etapa || item?.value || "",
            os: os.id,
            substituir,
          };
        pendentes.set(k, p);
        await enviar(p);
        if(pendentes.has(k)&&!extra)break;
      }
  }
  async function enviar(p) {
    if (p.busy) return;
    p.busy = true;
    const row = el("div", null, "linha"),
      label = el("span", "Preparando foto…"),
      progress = el("progress");
    progress.max = 100;
    row.append(label, progress);
    fila.append(row);
    try {
      p.preparada ??= await prepareImage(p.file);
      const form = new FormData();
      form.append("arquivo", p.preparada);
      for (const k of ["chave", "categoria", "item", "substituir","vistaETR"]) if (p[k]!=null&&p[k]!=="") form.append(k, p[k]);
      const f = await new Promise((ok, fail) => {
        const x = new XMLHttpRequest();
        x.open("POST", raizFoto);
        x.setRequestHeader("X-Portal", "1");
        x.timeout = 90000;
        label.textContent = "Enviando foto";
        x.upload.onprogress = (e) => {
          if (e.lengthComputable&&e.total>0){const pct=Math.min(100,Math.floor(100*e.loaded/e.total));progress.setAttribute("value",String(pct));label.textContent="Enviando foto · "+pct+"%";}
        };
        x.upload.onload=()=>{progress.setAttribute("value","100");label.textContent="100% enviado · Salvando no servidor…";};
        x.onload = () => {
          let d;
          try {
            d = JSON.parse(x.responseText);
          } catch {}
          if (x.status >= 200 && x.status < 300 && d?.id) ok(d);
          else fail(Error(d?.erro || "Envio pendente"));
        };
        x.onerror = x.ontimeout = () => fail(Error("Conexão interrompida"));
        x.send(form);
      });
      if (p.substituir) parent.querySelector('[data-foto="' + Number(p.substituir) + '"]')?.remove();
      const nova = { ...f, categoria: f.categoria || p.categoria, item: p.item || null };
      if (p.substituir) os.fotos = os.fotos.filter((v) => v.id != p.substituir);
      if (!os.fotos.some((v) => v.id == f.id)) os.fotos.push(nova);
      if (!parent.querySelector('[data-foto="' + Number(f.id) + '"]')) mostrar(nova);
      contar();
      pendentes.delete(p.chave);
      row.replaceChildren(el("p", "100% · Foto salva na OS."));
      cameraBtn.textContent = "Tirar próxima";
    } catch (e) {
      row.replaceChildren(
        el("span", e.message + " · Foto pendente"),
        btn("Tentar novamente", async () => {
          row.remove();
          await enviar(p);
        }),
      );
    } finally {
      p.busy = false;
    }
  }
  const cameraBtn = btn(compacta ? "Anexar foto" : "Tirar foto", () => escolher(true), true);
  acoes.append(
    cameraBtn,
    btn("Selecionar da galeria", () => escolher(false)),
  );
  if(entrada){
    parent.escolherVistaETR=(i,camera=true)=>escolher(camera,null,i);
    extraActions?.append(btn("Adicionar foto",()=>escolher(true,null,null,true),true),btn("Selecionar fotos da galeria",()=>escolher(false,null,null,true)));
    const vistas=el("div",null,rapido?"vistas-rapidas":"acoes");
    botoesVistas=VISTAS_ETR.map((nome,i)=>{
      const b=btn(nome,()=>{
        const foto=slotsETR(os.fotos)[i];
        if(rapido&&foto){box.querySelector('[data-foto="'+Number(foto.id)+'"] img')?.click();return;}
        return escolher(true,null,i);
      });
      if(rapido){b.className="vista-rapida";b.replaceChildren(el("span",null,"vista-preview"),el("strong",nome),el("small",null,"vista-status"));}
      vistas.append(b);return b;
    });
    if(rapido)parent.insertBefore(vistas,fila);else parent.append(vistas);
    contar();
  }
  for (const p of pendentes.values())
    if (p.os === os.id && (!etapa || p.item == etapa) && !p.busy)
      fila.append(btn("Retomar envio pendente", () => enviar(p)));
  return () => Array.from(pendentes.values()).some(p => p.os === os.id);
}

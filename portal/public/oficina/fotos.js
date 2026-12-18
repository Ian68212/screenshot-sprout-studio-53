import { ETR, ETPM, VISTAS_ETR, slotsETR } from "./evidencias.js";
import { raiz, btn, el, campo, sel, modal, acao, aviso } from "./ui.js";
import { prepareImage } from "../homologacao/ordem-servico-fotos.js";
const pendentes = new Map();
export function galeria(parent, os, pode, { etapa, compacta = false, rapido = false, pos = false, recebimento = false } = {}) {
  const raizFoto = raiz + "/ordens/" + os.id + "/fotos",
    box = el("div", null, "fotos"),
    fila = el("div"),
    acoes = el("div", null, "acoes");
  parent.append(acoes, fila, box);
  if (compacta) parent.classList.add("galeria-compacta");
  function mostrar(f) {
    const fig = el("figure"),
      img = el("img");
    img.src = raizFoto + "/" + f.id;
    img.alt = f.legenda || f.categoria;
    img.loading = "lazy";
    fig.append(img, el("figcaption", f.legenda || f.categoria));
    box.append(fig);
    img.tabIndex = 0;
    img.onkeydown = (e) => {
      if (e.key === "Enter") img.click();
    };
    img.onclick = () => {
      const p = modal("Foto da OS RX-" + os.id),
        grande = el("img", null, "grande");
      grande.src = img.src;
      grande.alt = img.alt;
      p.append(grande);
      if (pode && os.fase === "Rascunho" && !(f.categoria===ETR&&!f.item)) {
        const desc = campo(p, "Legenda", "text", f.legenda);
        p.append(
          btn("Salvar legenda", async () => {
            await acao(os.id, "legenda", { foto: f.id, legenda: desc.value });
            f.legenda = desc.value;
            fig.querySelector("figcaption").textContent = f.legenda;
            document.querySelector("#modal").close();
          }),
          btn("Substituir pela galeria", () => escolher(false, f.id)),
        );
      }
    };
    fig.dataset.foto = f.id;
    if(rapido && f.categoria===ETR&&!f.item)fig.hidden=true;
  }
  for (const f of os.fotos) if (pos ? f.categoria === ETPM : (!etapa || f.item == etapa) && f.categoria !== ETPM) mostrar(f);
  const entrada = recebimento || os.fase === "Rascunho" && !etapa && !pos;
  const desmontagem = etapa && etapa == os.desmontagemId;
  const contador = el("p");
  let botoesVistas=[];
  function contar() {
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
  async function escolher(camera, substituir, vistaETR=null) {
    if (vistaETR!==null && pendentes.size && Array.from(pendentes.values()).some(p=>p.os===os.id&&p.vistaETR===vistaETR)){aviso("Já existe uma foto sendo enviada para esta vista.");return;}
    if (rapido && camera && navigator.mediaDevices?.getUserMedia) {
      const { fotografar } = await import("./camera-recebimento.js");
      const foto = await fotografar();
      if (foto) await processar([foto], substituir, vistaETR);
      return;
    }
    const i = el("input");
    i.type = "file";
    i.accept = "image/*";
    i.multiple = !camera && !substituir && vistaETR===null;
    if (camera) i.setAttribute("capture", "environment");
    i.onchange = () => processar(i.files, substituir, vistaETR);
    i.click();
  }
  async function processar(arquivos, substituir, vistaETR=null) {
      const vista = substituir
        ? os.fotos.find((f) => f.id == substituir)?.categoria
        : categoria.value;
      if (pos && arquivos.length + os.fotos.filter(f=>f.categoria===ETPM).length > 2) {
        aviso("Selecione somente as fotos que faltam para completar as duas evidências pós-manutenção."); return;
      }
      if (substituir) document.querySelector("#modal").close();
      else if (arquivos.length && !etapa) categoria.value = entrada ? ETR : pos ? ETPM : "Avaria";
      for (const f of arquivos) {
        const indice=entrada?(vistaETR??slotsETR(os.fotos).indexOf(null)):null;
        if(entrada&&indice<0){aviso("As quatro vistas já estão completas.");break;}
        const k = crypto.randomUUID(),
          p = {
            file: f,
            chave: k,
            categoria: entrada ? ETR : vista || categoria.value,
            ...(entrada?{vistaETR:indice}:{}),
            item: etapa || item?.value || "",
            os: os.id,
            substituir,
          };
        pendentes.set(k, p);
        await enviar(p);
        if(pendentes.has(k))break;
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
          if (e.lengthComputable) progress.value = (100 * e.loaded) / e.total;
        };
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
      if (p.substituir) box.querySelector('[data-foto="' + Number(p.substituir) + '"]')?.remove();
      const nova = { ...f, categoria: f.categoria || p.categoria, item: p.item || null };
      if (p.substituir) os.fotos = os.fotos.filter((v) => v.id != p.substituir);
      if (!os.fotos.some((v) => v.id == f.id)) os.fotos.push(nova);
      if (!box.querySelector('[data-foto="' + Number(f.id) + '"]')) mostrar(nova);
      contar();
      pendentes.delete(p.chave);
      row.replaceChildren(el("p", "Foto salva na OS."));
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
    const vistas=el("div",null,rapido?"vistas-rapidas":"acoes");
    botoesVistas=VISTAS_ETR.map((nome,i)=>{
      const b=btn(nome,()=>{
        const foto=slotsETR(os.fotos)[i];
        if(rapido&&foto){box.querySelector('[data-foto="'+Number(foto.id)+'"] img')?.click();return;}
        return escolher(rapido,null,i);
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

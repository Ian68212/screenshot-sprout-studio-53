import { createDashboard } from "./dashboard.js?v=gestao-compras-2";
import { createExecution } from "./execucao.js?v=1";
const $ = (s) => document.querySelector(s),
  app = $("#app"),
  dlg = $("dialog"),
  root = "/colaborador/api/oficina/industrial",
  all = Object.values;
const contextoCompras=new URLSearchParams(location.search).get("contexto")==="compras";
const contextoEstoque=contextoCompras||new URLSearchParams(location.search).get("contexto")==="estoque";
if(contextoEstoque)document.body.classList.add("contexto-estoque");
let s,
  g,
  loading = false,
  page = contextoCompras ? "Compras" : contextoEstoque ? "Materiais" : location.hash === "#Previs%C3%B5es" ? "Previsões" : location.hash.slice(1) || "Ordens",
  filter = contextoCompras ? (new URLSearchParams(location.search).get("pendencia") || "") : "",
  detail,
  actions = [],
  save;
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
const n = (v) => (v / 10000).toLocaleString("pt-BR", { maximumFractionDigits: 4 }),
  cash = (v) =>
    v == null || !Number.isFinite(v)
      ? "A avaliar"
      : (v / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }),
  today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
const date = (v) => (v ? v.split("-").reverse().join("/") : "—");
const tag = (v) => "<strong>" + esc(v) + "</strong>",
  hint = (v) => "<small>" + esc(v) + "</small>";
const item = (id) =>
  esc(s.itens[id]?.nome) + " " + hint([s.itens[id]?.codigo, s.itens[id]?.deposito].join(" • "));
const ord = (o) => (o.os ? "OS RX-" + o.os : "OP-" + o.id);
const title = (v, buttons = "") => '<div class="top"><h1>' + esc(v) + "</h1>" + buttons + "</div>";
function button(label, fn, css = "") {
  return (
    '<button type="button" class="' +
    css +
    '" data-fn="' +
    (actions.push(fn) - 1) +
    '">' +
    label +
    "</button>"
  );
}
function table(head, rows) {
  return rows.length
    ? '<div class="scroll"><table><thead><tr>' +
        head
          .split("|")
          .map((x) => "<th>" + esc(x) + "</th>")
          .join("") +
        "</tr></thead><tbody>" +
        rows
          .map((r) => "<tr>" + r.map((x) => "<td>" + (x ?? "—") + "</td>").join("") + "</tr>")
          .join("") +
        "</tbody></table></div>"
    : "<section>Nenhum registro nesta seleção.</section>";
}
function fields(list) {
  return (
    '<div class="grid">' +
    list
      .map(
        ([key, label, type = "text", value = "", optional = false]) =>
          "<label>" +
          esc(label) +
          (Array.isArray(type)
            ? '<select name="' +
              key +
              '" ' +
              (optional ? "" : "required") +
              ">" +
              type
                .map(
                  ([v, t]) =>
                    '<option value="' +
                    esc(v) +
                    '" ' +
                    (v == value ? "selected" : "") +
                    ">" +
                    esc(t) +
                    "</option>",
                )
                .join("") +
              "</select>"
            : '<input type="' +
              type +
              '" name="' +
              key +
              '" ' +
              (type === "checkbox"
                ? value
                  ? "checked"
                  : ""
                : 'value="' + esc(value) + '" ' + (optional ? "" : "required")) +
              ">") +
          "</label>",
      )
      .join("") +
    "</div>"
  );
}
const pick = (test = () => true) => [
  ["", "Selecione…"],
  ...all(s.itens)
    .filter(test)
    .map((m) => [m.id, m.codigo + " • " + m.nome + " • " + m.deposito + " (" + m.unidade + ")"]),
];
function modal(label, html, fn, submit = "Confirmar") {
  // Recupera controles de versões antigas do modal antes de substituir #fields.
  const form=dlg.querySelector("form");
  for(const id of ["error","send"]){
    const control=dlg.querySelector("#"+id);
    if(control && control.parentElement!==form)form.appendChild(control);
  }
  fecharSeletorResponsavel?.();
  dlg.classList.remove("cotacao-visual-rodrinox");
  dlg.scrollTop = 0;
  $("#title").textContent = label;
  $("#fields").innerHTML = html;
  $("#error").textContent = "";
  $("#send").textContent = submit;
  $("#send").hidden = !fn;
  save = fn;
  if (!dlg.open) dlg.showModal();
}
async function api(path = "", b, file) {
  const options = { cache: "no-store" };
  if (b) {
    options.method = "POST";
    const arquivos = Array.isArray(file) ? file : file?.size ? [file] : [];
    if (arquivos.length) {
      options.body = new FormData();
      options.body.set("dados", JSON.stringify(b));
      for (const f of arquivos) options.body.append("arquivo", f);
    } else {
      options.headers = { "Content-Type": "application/json" };
      options.body = JSON.stringify(b);
    }
  }
  const r = await fetch(root + path, options),
    j = await r.json().catch(() => null);
  if (!r.ok || !j) throw Error(j?.erro || "Não foi possível abrir o módulo. Confira seu acesso.");
  return j;
}
async function load() {
  s = await api();
  g = s.g;
  render();
}
async function execute(acao, data, file) {
  const result = await api(
    "",
    { ...data, acao, chave: crypto.randomUUID(), versao: s.versao },
    file,
  );
  if (acao === "prever") return result;
  dlg.close();
  await load();
  if(contextoEstoque&&window.parent!==window)window.parent.postMessage({tipo:"rp-estoque-atualizado"},location.origin);
  if (acao === "confirmar" && result.op) go("Ordens", result.op);
  if (acao === "previsao") go("Previsões");
  if (acao === "solicitarCompra" && result.solicitacao) go("Compras", result.solicitacao);
}
function action(acao, label, id, list = [], extra = {}, html = "") {
  if (!g[acao] && acao !== "baixa") return "";
  return button(label, () => {
    modal(label, html + fields(list), (b, f) => execute(acao, { id, ...extra, ...b }, f));
    if (acao === "proposta") { iniciarBuscaFornecedorCotacao(); iniciarCondicoesPagamentoCotacao(); iniciarPreviaAnexoCotacao(); diagramarCotacaoOficial(); preencherPropostaExistente(id,extra.slot); }
  });
}
function preencherPropostaExistente(id,slot){
  const p=s.compras[id]?.ofertas?.[Number(slot)-1];
  if(!p)return;
  const form=dlg.querySelector("form");
  const fileInput=form.querySelector('input[name="arquivo"]');
  if(fileInput)fileInput.required=false;
  const valores={fornecedor:p.fornecedor,cnpj:p.cnpj,numero:p.numero,caixas:p.caixas,fator:p.fator/10000,preco:(p.preco/100).toFixed(2).replace(".",","),frete:(p.frete/100).toFixed(2).replace(".",","),extras:(p.extras/100).toFixed(2).replace(".",","),desconto:(p.desconto/100).toFixed(2).replace(".",","),prevista:p.prevista,validade:p.validade};
  for(const [key,value] of Object.entries(valores)){const el=form.elements.namedItem(key);if(el)el.value=value??"";}
  const forma=form.elements.namedItem("forma");
  if(forma){forma.value=p.forma||"";forma.setCustomValidity("");}
  const painel=dlg.querySelector(".rx-payment-panel");
  if(painel){
    painel.querySelectorAll("select,input:not([type=hidden])").forEach(el=>el.disabled=true);
    const aviso=document.createElement("div");
    aviso.style.cssText="padding:8px;border:1px solid #b7d6ee;border-radius:8px;background:#eaf5ff;font-size:12px";
    aviso.textContent="Condição salva: "+(p.forma||"Não informada")+". Para alterar, selecione uma nova configuração.";
    painel.appendChild(aviso);
    painel.querySelectorAll("select,input:not([type=hidden])").forEach(el=>el.addEventListener("click",()=>{painel.querySelectorAll("select,input:not([type=hidden])").forEach(x=>x.disabled=false);},{once:true}));
    const editar=document.createElement("button");editar.type="button";editar.textContent="Alterar condições";
    editar.onclick=()=>{painel.querySelectorAll("select,input:not([type=hidden])").forEach(el=>el.disabled=false);aviso.remove();editar.remove();};
    painel.appendChild(editar);
  }
  const info=document.createElement("small");info.textContent="Versão "+(p.versao||1)+" • Ao confirmar, a versão anterior ficará no histórico. O anexo atual será mantido se nenhum novo arquivo for selecionado.";
  dlg.querySelector(".rx-cotacao-attachments")?.appendChild(info);
}
// Aplica o layout compacto da referência sem substituir a API nem o formulário original.
function diagramarCotacaoOficial(){
  const fieldsRoot=dlg.querySelector("#fields > .grid");
  if(!fieldsRoot)return;
  dlg.classList.add("cotacao-visual-rodrinox");
  const labels=[...fieldsRoot.children].filter(el=>el.tagName==="LABEL");
  const byName=name=>labels.find(el=>el.querySelector('[name="'+name+'"]'));
  const pay=byName("forma"),attach=byName("arquivo");
  if(!pay||!attach)return;
  const form=dlg.querySelector("form");
  const layout=document.createElement("div");layout.className="rx-cotacao-layout";
  const left=document.createElement("div");left.className="rx-cotacao-left";
  const main=document.createElement("div");main.className="rx-cotacao-fields";
  const aside=document.createElement("aside");aside.className="rx-cotacao-payment";
  const upload=document.createElement("section");upload.className="rx-cotacao-attachments";
  const heading=document.createElement("h3");heading.textContent="Anexos (PDF ou imagem)";
  upload.appendChild(heading);
  fieldsRoot.parentNode.insertBefore(layout,fieldsRoot);
  layout.append(left,aside);left.append(main,upload);
  for(const label of labels){
    if(label===pay){aside.appendChild(label);label.classList.add("rx-payment-label");continue;}
    if(label===attach){upload.appendChild(label);label.classList.add("rx-upload-label");continue;}
    main.appendChild(label);
    const name=label.querySelector("[name]")?.name;
    if(name)label.classList.add("rx-field-"+name);
  }
  fieldsRoot.remove();
  const title=dlg.querySelector("#title");
  if(title)title.textContent=title.textContent+"  ·  Proposta de compra • Materiais e Insumos";
  const panel=aside.querySelector(".rx-payment-label > div");
  if(panel){panel.classList.add("rx-payment-panel");panel.style.cssText="";}
  const card=upload.querySelector(".rx-upload-label > div");
  if(card)card.classList.add("rx-file-card");
  const input=upload.querySelector('input[type="file"]');
  if(input){
    const drop=document.createElement("div");drop.className="rx-drop";
    drop.innerHTML='<span class="rx-drop-icon">⇧</span><strong>Arraste e solte o arquivo aqui</strong><span>ou clique para selecionar</span>';
    drop.tabIndex=0;drop.setAttribute("role","button");
    drop.onclick=()=>input.click();
    drop.onkeydown=e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();input.click();}};
    drop.ondragover=e=>{e.preventDefault();drop.classList.add("dragging");};
    drop.ondragleave=()=>drop.classList.remove("dragging");
    drop.ondrop=e=>{e.preventDefault();drop.classList.remove("dragging");if(e.dataTransfer?.files?.length){const dt=new DataTransfer();dt.items.add(e.dataTransfer.files[0]);input.files=dt.files;input.dispatchEvent(new Event("change",{bubbles:true}));}};
    upload.insertBefore(drop,upload.querySelector(".rx-upload-label"));
  }
  // Controles persistentes ficam fora de #fields, que é recriado a cada modal.
  const send=dlg.querySelector("#send");
  if(send)send.textContent="✓ Confirmar";
  const icons={
    fornecedor:'<rect x="4" y="3" width="16" height="18" rx="1"/><path d="M8 7h2m4 0h2M8 11h2m4 0h2M9 21v-5h6v5"/>',
    cnpj:'<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2"/><path d="M6 16c1-2 5-2 6 0m3-6h3m-3 4h3"/>',
    numero:'<path d="M6 2h9l5 5v15H6zM15 2v5h5M9 12h8m-8 4h8"/>',
    caixas:'<path d="m12 2 9 5-9 5-9-5 9-5Zm-9 5v10l9 5 9-5V7M12 12v10"/>',
    fator:'<path d="m3 8 9-5 9 5-9 5-9-5Zm0 5 9 5 9-5M3 18l9 5 9-5"/>',
    preco:'<circle cx="12" cy="12" r="9"/><path d="M15 8h-4a2 2 0 0 0 0 4h2a2 2 0 0 1 0 4H9m3-10v12"/>',
    frete:'<path d="M3 6h12v11H3zM15 10h4l3 4v3h-7"/><circle cx="7" cy="18" r="2"/><circle cx="18" cy="18" r="2"/>',
    extras:'<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M8 6h8M8 10h2m4 0h2m-8 4h2m4 0h2m-8 4h2m4 0h2"/>',
    desconto:'<path d="M3 12V5a2 2 0 0 1 2-2h7l9 9-9 9z"/><circle cx="8" cy="8" r="1"/>',
    prevista:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 2v6m10-6v6M3 10h18"/>',
    validade:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 2v6m10-6v6M3 10h18m-13 6 2 2 4-4"/>'
  };
  for(const [key,path] of Object.entries(icons)){
    const el=main.querySelector(".rx-field-"+key);
    const text=el&&[...el.childNodes].find(n=>n.nodeType===Node.TEXT_NODE);
    if(!text)continue;
    const caption=document.createElement("span");caption.className="rx-field-caption";
    const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
    svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("width","15");svg.setAttribute("height","15");
    svg.setAttribute("fill","none");svg.setAttribute("stroke","currentColor");svg.setAttribute("stroke-width","1.8");
    svg.innerHTML=path;
    const name=document.createElement("span");name.textContent=text.textContent.trim();
    caption.append(svg,name);text.replaceWith(caption);
  }
}
// Configurador de condições comerciais das três propostas de compra.
function iniciarCondicoesPagamentoCotacao() {
  const campo=dlg.querySelector('[name="forma"]');
  if(!campo)return;
  const label=campo.closest("label");
  if(!label)return;
  campo.type="hidden";
  const panel=document.createElement("div");
  panel.style.cssText="display:grid;gap:10px;padding:12px;border:1px solid #d0dfeb;border-radius:10px;background:#f7fbff";
  label.appendChild(panel);
  const make=(tag,attrs={},parent=panel)=>{
    const el=document.createElement(tag);
    for(const [k,v] of Object.entries(attrs))k==="text"?el.textContent=v:el.setAttribute(k,v);
    parent.appendChild(el);return el;
  };
  const title=make("strong",{text:"Configurar pagamento"});
  const metodo=make("select",{});
  for(const [v,t] of [["boleto","Boleto bancário"],["pix","Pix"],["cartao","Cartão de crédito"],["transferencia","Transferência bancária"],["outro","Outro"]])make("option",{value:v,text:t},metodo);
  const modalidade=make("select");
  for(const [v,t] of [["vista","À vista"],["prazo","A prazo / Parcelado"]])make("option",{value:v,text:t},modalidade);
  const prazo=make("div");prazo.style.cssText="display:grid;gap:7px";
  const presets=make("div",{},prazo);presets.style.cssText="display:flex;gap:5px;flex-wrap:wrap";
  const dias=make("input",{type:"number",min:"1",max:"36500",step:"1",placeholder:"Prazo em dias"},prazo);
  dias.value="30";
  for(const d of [10,15,28,30,45,60,90]){
    const b=make("button",{type:"button",text:d+" dias"},presets);
    b.style.cssText="padding:5px 8px;border:1px solid #a8bfd5;border-radius:6px;background:white;color:#173b5a;cursor:pointer";
    b.onclick=()=>{dias.value=String(d);refresh();};
  }
  const parcelaBox=make("div");parcelaBox.style.cssText="display:grid;gap:5px";
  make("span",{text:"Número de parcelas"},parcelaBox);
  const parcelas=make("input",{type:"number",min:"1",max:"120",step:"1",value:"3"},parcelaBox);
  const intervalo=make("input",{type:"number",min:"1",max:"36500",step:"1",value:"30",placeholder:"Intervalo entre parcelas (dias)"},parcelaBox);
  const entradaBox=make("label");entradaBox.style.cssText="display:flex;align-items:center;gap:8px";
  const entrada=make("input",{type:"checkbox"},entradaBox);
  make("span",{text:"Pagamento de entrada"},entradaBox);
  const percentual=make("input",{type:"number",min:"1",max:"99",step:"1",value:"50",placeholder:"Entrada (%)"});
  const outro=make("input",{type:"text",maxlength:"120",placeholder:"Descreva a forma de pagamento"});
  const observacao=make("input",{type:"text",maxlength:"200",placeholder:"Observações adicionais (opcional)"});
  const resumo=make("small",{text:""});
  resumo.style.cssText="color:#244c6e;font-weight:600;overflow-wrap:anywhere";
  function refresh(){
    const aPrazo=modalidade.value==="prazo",cartao=metodo.value==="cartao";
    prazo.hidden=!aPrazo||cartao;parcelaBox.hidden=!aPrazo;
    intervalo.hidden=cartao;
    percentual.hidden=!entrada.checked;
    outro.hidden=metodo.value!=="outro";
    let valid=true;
    let texto=metodo.options[metodo.selectedIndex].text;
    if(metodo.value==="outro"){texto=outro.value.trim();valid=!!texto;}
    if(aPrazo){
      const n=Number(parcelas.value);
      valid=valid&&Number.isInteger(n)&&n>=1&&n<=120;
      if(cartao)texto+=" • "+n+"x";
      else {
        const d=Number(dias.value),inter=Number(intervalo.value);
        valid=valid&&Number.isInteger(d)&&d>=1&&d<=36500;
        if(n>1)valid=valid&&Number.isInteger(inter)&&inter>=1&&inter<=36500;
        texto+=" • "+(n>1?n+" parcelas, primeira em "+d+" dias, intervalo "+inter+" dias":d+" dias");
      }
    }else texto+=" • À vista";
    if(entrada.checked){
      const pct=Number(percentual.value);
      valid=valid&&Number.isInteger(pct)&&pct>=1&&pct<=99;
      texto+=" • Entrada "+pct+"%";
    }
    if(observacao.value.trim())texto+=" • "+observacao.value.trim();
    campo.value=valid?texto:"";
    resumo.textContent=valid?texto:"Confira os dados de pagamento antes de confirmar.";
    campo.setCustomValidity(valid?"":"Condição de pagamento inválida.");
  }
  for(const el of [metodo,modalidade,dias,parcelas,intervalo,entrada,percentual,outro,observacao])el.addEventListener("input",refresh);
  refresh();
}
// Prévia de orçamento antes do envio e leitura dos anexos já armazenados.
let previewCotacaoDialog;
function abrirPreviewCotacao(url, titulo, tipo="") {
  if(!previewCotacaoDialog){
    previewCotacaoDialog=document.createElement("dialog");
    previewCotacaoDialog.setAttribute("aria-label","Visualização do anexo");
    previewCotacaoDialog.style.cssText="width:min(1050px,95vw);height:min(88vh,850px);max-width:95vw;max-height:90vh;padding:0;border:0;border-radius:13px;box-shadow:0 24px 80px #001c3880;overflow:hidden";
    previewCotacaoDialog.innerHTML='<header style="background:#103b60;color:white;display:flex;align-items:center;gap:12px;padding:14px 18px"><strong class="titulo-preview" style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"></strong><a class="baixar-preview" style="color:white" download>Baixar</a><button type="button" class="fechar-preview" style="background:white;color:#103b60;border:0;border-radius:7px;padding:9px 14px">Fechar ✕</button></header><div class="conteudo-preview" style="height:calc(100% - 65px);background:#e9eef3;display:flex;justify-content:center;align-items:center;overflow:auto"></div>';
    document.body.appendChild(previewCotacaoDialog);
    previewCotacaoDialog.querySelector(".fechar-preview").onclick=()=>previewCotacaoDialog.close();
    previewCotacaoDialog.addEventListener("click",e=>{if(e.target===previewCotacaoDialog)previewCotacaoDialog.close();});
  }
  const box=previewCotacaoDialog.querySelector(".conteudo-preview");
  box.replaceChildren();
  previewCotacaoDialog.querySelector(".titulo-preview").textContent=titulo||"Documento anexado";
  const download=previewCotacaoDialog.querySelector(".baixar-preview");
  download.href=url;download.download=titulo||"anexo";
  const pdf=tipo==="application/pdf"||/\.pdf(?:$|[?#])/i.test(titulo||"");
  const image=tipo.startsWith("image/")||/\.(png|jpe?g|webp)(?:$|[?#])/i.test(titulo||"");
  const node=document.createElement(pdf?"iframe":image?"img":"iframe");
  node.src=url;
  node.title="Visualização do documento";
  node.style.cssText=pdf||!image?"width:100%;height:100%;border:0;background:white":"max-width:100%;max-height:100%;object-fit:contain";
  box.appendChild(node);
  if(!previewCotacaoDialog.open)previewCotacaoDialog.showModal();
}
function iniciarPreviaAnexoCotacao(){
  const input=dlg.querySelector('input[type="file"][name="arquivo"]');
  if(!input)return;
  input.accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp";
  const card=document.createElement("div");
  card.style.cssText="display:none;margin-top:9px;padding:12px;border:1px solid #c9d8e6;border-radius:10px;background:#f6faff;align-items:center;gap:12px";
  input.parentElement.appendChild(card);
  let url="";
  const clean=()=>{if(url)URL.revokeObjectURL(url);url="";};
  const close=()=>{clean();card.replaceChildren();card.style.display="none";};
  dlg.addEventListener("close",close,{once:true});
  input.addEventListener("change",()=>{
    clean();card.replaceChildren();
    const f=input.files?.[0];
    if(!f){card.style.display="none";return;}
    if(!["application/pdf","image/jpeg","image/png","image/webp"].includes(f.type)||f.size>20*1024*1024){
      input.value="";card.style.display="none";
      $("#error").textContent="Escolha PDF, JPG, PNG ou WebP de até 20 MB.";return;
    }
    $("#error").textContent="";
    url=URL.createObjectURL(f);
    card.style.display="flex";
    const thumb=document.createElement("div");
    thumb.style.cssText="width:52px;height:60px;flex-shrink:0;border-radius:6px;background:#e2ecf7;display:grid;place-items:center;color:#174a73;font-weight:700";
    if(f.type.startsWith("image/")){const img=document.createElement("img");img.src=url;img.alt="Miniatura do anexo";img.style.cssText="width:100%;height:100%;object-fit:cover;border-radius:6px";thumb.appendChild(img);}
    else thumb.textContent="PDF";
    card.appendChild(thumb);
    const info=document.createElement("div");info.style.cssText="flex:1;min-width:0";
    const name=document.createElement("strong");name.textContent=f.name;name.style.cssText="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap";
    const size=document.createElement("small");size.textContent=(f.size/1024/1024).toFixed(2)+" MB";
    info.append(name,size);card.appendChild(info);
    const eye=document.createElement("button");eye.type="button";eye.textContent="◉ Visualizar";eye.title="Abrir visualização";
    eye.onclick=()=>abrirPreviewCotacao(url,f.name,f.type);card.appendChild(eye);
    const remove=document.createElement("button");remove.type="button";remove.textContent="✕";remove.title="Remover anexo";
    remove.onclick=()=>{input.value="";close();};card.appendChild(remove);
  });
}
// Autocomplete de fornecedores usando o cadastro ERP, sem criar registros paralelos.
function iniciarBuscaFornecedorCotacao() {
  const form = dlg.querySelector("form") || document.querySelector("form");
  const nome = form?.querySelector('[name="fornecedor"]');
  const cnpj = form?.querySelector('[name="cnpj"]');
  if (!nome || !cnpj) return;
  let seq = 0, timer;
  for (const input of [nome, cnpj]) {
    input.autocomplete = "off";
    const holder = document.createElement("div");
    holder.style.cssText = "position:relative;min-width:0";
    input.parentNode.insertBefore(holder,input);
    holder.appendChild(input);
    const toggle = document.createElement("button");
    toggle.type="button";toggle.textContent=input===nome?"⌕  ▾":"▾";
    toggle.title="Pesquisar e listar fornecedores cadastrados";
    toggle.style.cssText="position:absolute;right:4px;top:50%;transform:translateY(-50%);border:0;background:#eaf2fb;color:#123d66;border-radius:6px;padding:5px 8px;cursor:pointer";
    input.style.paddingRight="54px";
    holder.appendChild(toggle);
    const list=document.createElement("div");
    list.style.cssText="display:none;position:absolute;top:100%;left:0;right:0;z-index:10000;max-height:230px;overflow:auto;background:white;border:1px solid #b8cce0;border-radius:8px;box-shadow:0 8px 22px #102c4830";
    holder.appendChild(list);
    async function search(all=false) {
      const token=++seq;
      list.style.display="block";
      list.textContent="Buscando fornecedores...";
      try {
        const term=all?"":input.value.trim();
        const response=await fetch(root+"/fornecedores-cotacao?busca="+encodeURIComponent(term),{credentials:"same-origin",cache:"no-store"});
        const data=await response.json();
        if(!response.ok)throw Error(data.erro||"Não foi possível consultar fornecedores.");
        if(token!==seq||!dlg.open)return;
        list.replaceChildren();
        if(!data.registros?.length){list.textContent="Nenhum fornecedor encontrado.";return;}
        for(const f of data.registros){
          const option=document.createElement("button");
          option.type="button";
          option.style.cssText="display:block;width:100%;text-align:left;padding:10px;border:0;border-bottom:1px solid #e4ebf2;background:white;color:#173b5a;cursor:pointer";
          option.textContent=(f.nome||f.fantasia||"Fornecedor")+" • "+(f.documento||"Sem documento");
          option.onclick=()=>{nome.value=f.nome||f.fantasia||"";cnpj.value=f.documento||"";seq++;list.style.display="none";};
          list.appendChild(option);
        }
        if(data.mais){const more=document.createElement("small");more.textContent="Digite para refinar a pesquisa.";more.style.padding="8px";list.appendChild(more);}
      } catch(e){if(token===seq)list.textContent=e.message;}
    }
    toggle.onclick=()=>list.style.display==="block"?(list.style.display="none",seq++):search(true);
    input.addEventListener("input",()=>{clearTimeout(timer);timer=setTimeout(()=>search(),250);});
    input.addEventListener("focus",()=>{if(input.value.trim())search();});
    document.addEventListener("pointerdown",e=>{if(!holder.contains(e.target)){list.style.display="none";seq++;}},{signal:(()=>{const c=new AbortController();dlg.addEventListener("close",()=>c.abort(),{once:true});return c.signal;})()});
  }
}
const file = (label = "Anexo • PDF ou imagem", optional = false) => [
  "arquivo",
  label,
  "file",
  "",
  optional,
];
const link = (i, t = "Abrir anexo") =>
  i
    ? '<a href="' + root + "/arquivos/" + i + '" target="_blank" rel="noopener">' + esc(t) + "</a>"
    : "";
async function guard(fn) {
  if (loading) return;
  loading = true;
  $("#notice").textContent = $("#error").textContent = "";
  $("#send").disabled = true;
  try {
    await fn();
  } catch (e) {
    $(dlg.open ? "#error" : "#notice").textContent = e.message;
  } finally {
    loading = false;
    $("#send").disabled = false;
  }
}
document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-fn]");
  if (el) guard(actions[el.dataset.fn]);
});
$("form").onsubmit = (e) => {
  e.preventDefault();
  const b = Object.fromEntries(new FormData(e.target)),
    f = b.arquivo;
  delete b.arquivo;
  guard(() => save(b, f));
};
$("#close").onclick = () => dlg.close();
$("#reload").onclick = () => guard(load);
function go(p, id, f = "") {
  if(contextoEstoque&&!["Materiais","Compras","Histórico"].includes(p))return;
  page = p;
  detail = id;
  filter = f;
  render();
  scrollTo(0, 0);
}
let filtroCategoria="todos", filtroSubcategoria="0", buscaMateriais="";
const categorias = () => all(s.categorias || {});
const catDo = m => s.categorias?.[m.categoria];
const subDo = m => catDo(m)?.subs.find(x=>x.id===Number(m.subcategoria));
const catNome = m => catDo(m)?.nome || "Sem categoria";
const catOpcoes = (atual) => [["0","Sem categoria"], ...categorias().filter(c=>c.ativo||c.id===Number(atual)).map(c=>[String(c.id),c.nome+(c.ativo?"":" (inativa)")])];
const subOpcoes = (cat,atual) => [["0","Sem subcategoria"], ...(s.categorias?.[cat]?.subs||[]).filter(x=>x.ativo||x.id===Number(atual)).map(x=>[String(x.id),x.nome+(x.ativo?"":" (inativa)")])];
function camposClassificacao(m={}){
  return [
    ["categoria","Categoria",catOpcoes(m.categoria),String(m.categoria||0)],
    ["subcategoria","Subcategoria",subOpcoes(m.categoria,m.subcategoria),String(m.subcategoria||0)],
    ["estadoFisico","Estado físico",[["","Não informado"],...["Sólido","Líquido","Gasoso","Pastoso","Não se aplica"].map(x=>[x,x])],m.estadoFisico||"",true],
    ["finalidade","Finalidade",[["","Não informada"],...["Fabricação","Manutenção","Fabricação e manutenção","Venda","Venda e uso interno","Proteção individual","Uso interno","Expedição"].map(x=>[x,x])],m.finalidade||"",true],
  ];
}
function vincularCamposCategoria(){
  const cat=dlg.querySelector('[name="categoria"]'),sub=dlg.querySelector('[name="subcategoria"]');
  if(!cat||!sub)return;
  cat.onchange=()=>{sub.replaceChildren(...subOpcoes(cat.value,0).map(([v,t])=>new Option(t,v)));sub.value="0";};
}
function classificar(m){
  modal("Classificar • "+m.nome,fields(camposClassificacao(m))+hint("A classificação não altera estoque, custo, unidade ou reservas."),(b)=>execute("classificar",{...b,id:m.id}),"Salvar classificação");
  vincularCamposCategoria();
}
function gestaoCategoria(){
  const cats=categorias();
  modal("Gerenciar categorias e subcategorias",
    button("+ Nova categoria",()=>editarCategoria(),"primary")+
    cats.map(c=>'<section class="cat-gestao"><div class="top"><b>'+esc(c.nome)+(c.ativo?"":" • Inativa")+'</b><div>'+
      button("Renomear",()=>editarCategoria(c))+
      button(c.ativo?"Desativar":"Reativar",()=>alternarCategoria(c))+
      (c.ativo?button("+ Subcategoria",()=>editarCategoria(c,{})):"")+
      '</div></div>'+table("Subcategoria|Situação|Ações",c.subs.map(x=>[esc(x.nome),x.ativo?"Ativa":"Inativa", (c.ativo?button("Renomear",()=>editarCategoria(c,x)):"")+button(x.ativo?"Desativar":"Reativar",()=>alternarCategoria(c,x))]))+'</section>').join("")+
    hint("Desativar preserva as classificações já vinculadas. Categorias inativas não aparecem como novas opções."));
}
function editarCategoria(c={},sub=null){
  modal(sub?"Subcategoria • "+c.nome:c.id?"Renomear categoria":"Nova categoria",
    fields([["nome","Nome","text",sub?sub.nome||"":c.nome||""]]),
    (b)=>execute("categoriaMaterial",{operacao:sub?"subcategoria":"categoria",id:c.id||0,subId:sub?.id||0,...b}),
    "Salvar");
}
function alternarCategoria(c,sub){
  const x=sub||c;
  modal((x.ativo?"Desativar":"Reativar")+" • "+x.nome,hint("Os materiais existentes manterão seus vínculos e o histórico será preservado."),()=>execute("categoriaMaterial",{operacao:"ativar",id:c.id,subId:sub?.id||0,ativo:!x.ativo}),"Confirmar");
}
function categoriaFiltro(v,sub="0"){
  filtroCategoria=String(v);filtroSubcategoria=String(sub);render();
}
function materiaisUnificados(){
  const eps=Array.isArray(s.epis)?s.epis:[];
  const vinculados=new Set(eps.filter(e=>e.estoque).map(e=>String(e.estoque)));
  return [...all(s.itens).filter(m=>!vinculados.has(String(m.id))),...eps];
}
function consultarEpi(m){
  const status=m.ativo?m.situacao:"Inativo • "+m.situacao;
  modal("EPI • "+m.nome,
    table("Informação|Registro",[
      ["Certificado de aprovação (CA)",esc(m.ca||"Não informado")],
      ["Origem do cadastro","Segurança do Trabalho (SST)"],
      ["Código no estoque",esc(m.codigo||"Não vinculado")],
      ["Depósito",esc(m.deposito||"Não vinculado")],
      ["Unidade",esc(m.unidade)],
      ["Saldo físico",m.fisico==null?"Não informado":n(m.fisico)+" "+esc(m.unidade)],
      ["Saldo livre",m.livre==null?"Não informado":n(m.livre)+" "+esc(m.unidade)],
      ["Situação",esc(status)]
    ])+hint("O cadastro de EPI e a entrega são gerenciados pelo SST. Entradas e vínculos utilizam o estoque central; nenhuma quantidade é copiada para o PCP."));
}
function vincularEpi(m){
  if(!g.material||m.estoque||!m.ativo)return;
  modal("Vincular estoque • "+m.nome,
    hint("Selecione somente o saldo já existente que corresponde ao mesmo EPI e CA. O vínculo não registra entrada nem altera a quantidade física.")+
    fields([["busca","Código ou descrição do material","text",m.nome]])+'<div id="results"></div>',
    async b=>{
      const rows=await api("/buscar?busca="+encodeURIComponent(b.busca));
      const usados=new Set((s.epis||[]).filter(x=>x.estoque).map(x=>String(x.estoque)));
      const disponiveis=rows.filter(x=>!usados.has(String(x.id))&&!s.itens[x.id]?.fabricar&&!s.itens[x.id]?.barra&&!s.itens[x.id]?.fontes);
      $("#results").innerHTML=table("Material|Depósito|Saldo atual|Ação",disponiveis.map(x=>[
        esc(x.nome)+hint(x.codigo),esc(x.deposito),esc(x.saldo),
        button("Selecionar",()=>confirmarVinculoEpi(m,x))
      ]))+hint("Se não encontrar o saldo correto, confira o Catálogo de EPIs em SST/Estoque. Não crie um segundo cadastro para um item já existente.");
    },"Pesquisar");
}
function confirmarVinculoEpi(m,x){
  modal("Confirmar vínculo de EPI",
    table("Origem SST|Saldo existente",[[esc(m.nome)+" • CA "+esc(m.ca),esc(x.nome)+" • "+esc(x.codigo)+hint(x.deposito)]])+
    hint("Confirme que ambos são o mesmo equipamento e que a unidade de controle é compatível. Nenhuma quantidade será acrescentada."),
    async ()=>{
      const r=await fetch("/colaborador/api/estoque-local/epis/catalogo/"+encodeURIComponent(m.epiId)+"/entrada",{
        method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({chave:crypto.randomUUID(),quantidade:0,estoque:Number(x.id),observacao:"Vínculo de saldo existente pelo painel industrial"})
      });
      const j=await r.json().catch(()=>null);
      if(!r.ok||!j)throw Error(j?.erro||"Não foi possível vincular o EPI. Confira as permissões e o estoque.");
      dlg.close();await load();
    },"Vincular sem movimentar");
}
function enviarEpi(m){
  let ultimaCarga="", chave="";
  return async dados=>{
    const carga=JSON.stringify(dados);
    if(carga!==ultimaCarga){ultimaCarga=carga;chave=crypto.randomUUID();}
    const r=await fetch("/colaborador/api/estoque-local/epis/catalogo/"+encodeURIComponent(m.epiId)+"/entrada",{
      method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({chave,...dados})
    });
    const j=await r.json().catch(()=>null);
    if(!r.ok||!j)throw Error(j?.erro||"Não foi possível registrar a operação. Confira as permissões e o estoque.");
    dlg.close();await load();
  };
}
function inicializarEpi(m){
  if(!g.material||!m.ativo||m.estoque)return;
  const enviar=enviarEpi(m);
  modal("Inicializar estoque • "+m.nome,
    table("Equipamento|CA|Unidade|Depósito",[[esc(m.nome),esc(m.ca||"—"),esc(m.unidade),"EPIs"]])+
    hint("Cria apenas o registro de estoque com saldo zero. Se o equipamento já existir no estoque, utilize Vincular saldo. Não representa uma entrada física.")+
    fields([["confirmacao","Conferi que não existe saldo correspondente","checkbox",false]]),
    b=>{
      if(!b.confirmacao)throw Error("Confirme que verificou o cadastro existente.");
      return enviar({modo:"inicializar",quantidade:0,observacao:"Inicialização de estoque sem movimentação física pelo painel industrial"});
    },"Inicializar com saldo zero");
}
function entradaEpi(m){
  if(!g.material||!m.ativo||!m.estoque||m.fisico==null||m.livre<0)return;
  const enviar=enviarEpi(m);
  modal("Registrar entrada • "+m.nome,
    table("CA|Depósito|Saldo físico atual|Saldo livre",[[esc(m.ca||"—"),esc(m.deposito),n(m.fisico)+" "+esc(m.unidade),n(m.livre)+" "+esc(m.unidade)]])+
    fields([["quantidade","Quantidade efetivamente recebida ("+m.unidade+")","number",""],["documento","NF, recibo ou referência da entrada"],["observacao","Observação / lote (opcional)","text","",true]])+
    hint("A quantidade será registrada no mesmo estoque utilizado pelo SST. Não gera conta a pagar nem altera o custo cadastrado. Para uma entrega já recebida por outro módulo, não registre novamente."),
    b=>{
      const quantidade=Number(b.quantidade),doc=String(b.documento||"").trim(),obs=String(b.observacao||"").trim();
      if(!Number.isSafeInteger(quantidade)||quantidade<=0||quantidade>999999999)throw Error("Informe uma quantidade inteira positiva.");
      if(!doc||doc.length>120||obs.length>160)throw Error("Informe uma referência de até 120 caracteres e observação de até 160.");
      return enviar({modo:"receber",estoque:Number(m.estoque),quantidade,observacao:"Ref.: "+doc+(obs?" | "+obs:"")});
    },"Confirmar entrada");
  const quantidade=dlg.querySelector('[name="quantidade"]');
  if(quantidade){quantidade.min="1";quantidade.step="1";quantidade.max="999999999";}
}
async function historicoEpi(m){
  const r=await fetch("/colaborador/api/estoque-local/epis/catalogo/"+encodeURIComponent(m.epiId)+"/movimentos",{cache:"no-store"});
  const rows=await r.json().catch(()=>null);
  if(!r.ok||!Array.isArray(rows))throw Error(rows?.erro||"Não foi possível consultar o histórico de EPI.");
  modal("Movimentações • "+m.nome,table("Data|Operação|Quantidade|Saldo após|Responsável|Referência",rows.map(x=>[
    esc(new Date(x.criado_em).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"})),esc(x.tipo),esc(x.quantidade),esc(x.saldo_apos),esc(x.autor_nome),esc(x.observacao)
  ])));
}

function linhaEpi(m){
  const saldo=v=>v==null?"—":n(v)+" "+esc(m.unidade);
  return [
    esc(m.nome)+hint("CA "+(m.ca||"não informado")+" • Catálogo SST")+(m.codigo?hint(m.codigo+" • "+m.deposito):hint("Sem saldo vinculado")),
    '<span class="cat-label">'+esc(catNome(m))+'</span>'+(subDo(m)?hint(subDo(m).nome):""),
    saldo(m.fisico)+(m.custo==null?"":hint(cash(m.custo))),
    tag(saldo(m.livre))+(m.bloqueio==null?"":hint("Bloqueado "+n(m.bloqueio))),
    esc(m.unidade),
    '<span class="epi-situacao">'+esc((m.ativo?"":"Inativo • ")+m.situacao)+'</span>',
    '<div class="epi-acoes">'+button("Consultar",()=>consultarEpi(m))+(g.material?button("Histórico",()=>historicoEpi(m)):"")+(g.material&&m.ativo?(!m.estoque?button("Vincular saldo",()=>vincularEpi(m))+button("Inicializar estoque",()=>inicializarEpi(m),"primary"):m.fisico!=null&&m.livre>=0?button("Registrar entrada",()=>entradaEpi(m),"primary"):""):"")+'</div>'
  ];
}

function materiaisFiltrados(){
  return materiaisUnificados().filter(m=>(filtroCategoria==="todos"||String(m.categoria||0)===filtroCategoria)&&(filtroSubcategoria==="0"||String(m.subcategoria||0)===filtroSubcategoria));
}
function painelCategorias(){
  const itens=materiaisUnificados(), cats=categorias().filter(c=>c.ativo||itens.some(m=>Number(m.categoria)===c.id));
  const cards=[["todos","Todos os materiais",itens.length],...cats.map(c=>[String(c.id),c.nome,itens.filter(m=>Number(m.categoria)===c.id).length]),["0","Sem categoria",itens.filter(m=>!m.categoria).length]];
  const opts=(arr,v)=>arr.map(([id,t])=>'<option value="'+esc(id)+'" '+(String(id)===v?'selected':'')+'>'+esc(t)+'</option>').join("");
  const subs=(s.categorias?.[filtroCategoria]?.subs||[]).filter(x=>x.ativo||itens.some(m=>Number(m.categoria)===Number(filtroCategoria)&&Number(m.subcategoria)===x.id));
  return '<div class="material-categorias">'+cards.map(([id,t,num])=>button('<span>'+esc(t)+'</span><b>'+(s.epiErro&&(id==="5"||id==="todos")?"—":num)+'</b>',()=>categoriaFiltro(id),'cat-card'+(filtroCategoria===id?' cat-active':''))).join("")+'</div>'+
    '<div class="material-filtros"><input id="search" placeholder="Buscar material, código ou depósito…" aria-label="Buscar material" value="'+esc(buscaMateriais)+'"><label>Categoria<select id="filtroCategoria">'+opts([["todos","Todas as categorias"],...cats.map(c=>[c.id,c.nome]),["0","Sem categoria"]],filtroCategoria)+'</select></label><label>Subcategoria<select id="filtroSubcategoria" '+(!subs.length?"disabled":"")+'>'+opts([["0","Todas as subcategorias"],...subs.map(x=>[x.id,x.nome])],filtroSubcategoria)+'</select></label></div>';
}

function material(m = {}) {
  modal(
    m.id ? "Configuração do saldo" : "Cadastrar material",
    fields([
      ...(!m.id
        ? [
            ["codigo", "Código"],
            ["nome", "Descrição e especificação"],
            ["unidade", "Unidade base", "text", "UN"],
            ["deposito", "Depósito"],
          ]
        : []),
      ...camposClassificacao(m),
      ["local", "Localização", "text", m.local, true],
      [
        "custo",
        "Custo por unidade base (R$)",
        "text",
        m.custo == null ? "" : m.custo / 100,
        !!m.id,
      ],
      ["embalagem", "Unidade de compra", "text", m.embalagem || "Caixa"],
      ["fator", "Conteúdo por embalagem", "text", m.fator / 10000 || 1],
      ["minimoCompra", "Compra mínima em embalagens", "text", m.minimoCompra || 1],
      ["multiplo", "Múltiplo de compra", "text", m.multiplo || 1],
      ...["minimo", "alvo", "bloqueio"].map((k, i) => [
        k,
        ["Mínimo", "Saldo-alvo", "Bloqueado"][i],
        "text",
        m[k] / 10000 || 0,
      ]),
      ...["fabricar", "inteiro", "barra", "gatilhoLivre"].map((k, i) => [
        k,
        [
          "Fabricar internamente",
          "Apenas unidades inteiras",
          "Controlar barras e retalhos",
          "Repor pelo saldo livre",
        ][i],
        "checkbox",
        m[k],
      ]),
      ["medidas", "Barras existentes • ex. 6;6;2", "text", "", true],
    ]) +
      hint(
        "Para fabricação própria, marque unidades inteiras. Para tubos, informe o comprimento na unidade base. Cadastre o saldo inicial em Entrada.",
      ),
    (b) => execute("material", { ...b, item: m.id }),
  );
  vincularCamposCategoria();
}
function buscar() {
  modal(
    "Vincular saldo do estoque",
    fields([["busca", "Código ou descrição"]]) + '<div id="results"></div>',
    async (b) => {
      const rows = await api("/buscar?busca=" + encodeURIComponent(b.busca));
      $("#results").innerHTML = table(
        "Produto|Depósito|Físico|Ação",
        rows.map((r) => [
          esc(r.nome),
          esc(r.deposito),
          esc(r.saldo),
          button("Configurar", () => material(s.itens[r.id] || r)),
        ]),
      );
    },
    "Pesquisar",
  );
}
function novaSolicitacaoCompra() {
  if (!g.solicitarCompra) return;
  const materiais=all(s.itens).filter(m=>!m.fabricar);
  modal("Nova solicitação de compra",
    '<label>Buscar material por nome ou código<input id="scBusca" type="search" placeholder="Ex.: abraçadeira inox" autocomplete="off"></label>' +
    fields([["material","Material cadastrado",pick(m=>!m.fabricar)],["quantidade","Quantidade","text","1"],["motivo","Justificativa"],["prioridade","Prioridade",[["Normal","Normal"],["Alta","Alta"],["Urgente","Urgente"]],"Normal"],["prazo","Necessário até","date",today()]]) +
    '<p id="scSaldo" role="status"></p>',
    b=>{
      const m=s.itens[b.material];
      if(!m || m.fabricar) throw Error("Selecione um material disponível para compra.");
      const {material,...dados}=b;
      return execute("solicitarCompra",{id:m.id,...dados});
    },"Enviar solicitação");
  const busca=$("#scBusca"),select=dlg.querySelector('[name="material"]'),saldo=$("#scSaldo");
  function atualizarSaldo(){
    const m=s.itens[select.value];
    saldo.textContent=m?"Depósito: "+m.deposito+" • Saldo físico: "+n(m.fisico)+" "+m.unidade+" • Saldo livre: "+n(m.livre)+" "+m.unidade:"Selecione um material para consultar o saldo e a unidade.";
  }
  busca.addEventListener("input",()=>{
    const q=busca.value.trim().toLocaleLowerCase("pt-BR"),previous=select.value;
    const filtrados=materiais.filter(m=>[m.nome,m.codigo,m.deposito].join(" ").toLocaleLowerCase("pt-BR").includes(q));
    select.replaceChildren(new Option(filtrados.length?"Selecione…":"Nenhum material encontrado",""),...filtrados.map(m=>new Option(m.codigo+" • "+m.nome+" • "+m.deposito+" ("+m.unidade+")",m.id)));
    if(filtrados.some(m=>String(m.id)===previous))select.value=previous;
    else if(filtrados.length===1)select.value=String(filtrados[0].id);
    atualizarSaldo();
  });
  select.addEventListener("change",atualizarSaldo);
  atualizarSaldo();busca.focus();
}
function solicitarCompra(m) {
  if (!g.solicitarCompra || !m || m.fabricar) return;
  modal("Solicitação de compra • " + m.nome, hint("Depósito: " + m.deposito + " • Saldo livre: " + n(m.livre) + " " + m.unidade) + fields([["quantidade","Quantidade em " + m.unidade,"text","1"],["motivo","Justificativa"],["prioridade","Prioridade",[["Normal","Normal"],["Alta","Alta"],["Urgente","Urgente"]],"Normal"],["prazo","Necessário até","date",today()]]), b => execute("solicitarCompra", {id:m.id,...b}), "Enviar solicitação");
}
function estoque() {
  return (
    title(
      "Materiais e depósitos",
      (g.categoriaMaterial ? button("Gerenciar categorias", gestaoCategoria) : "") + (g.material
        ? button("Vincular saldo existente", buscar) +
            button("Novo material", () => material(), "primary")
        : ""),
    ) +
    painelCategorias() +
    (s.epiErro ? '<p class="aviso">' + esc(s.epiErro) + "</p>" : "") +
    (filtroCategoria==="5" ? hint("Catálogo integrado ao SST. O saldo é consultado diretamente no estoque compartilhado. Sem vínculo de estoque não significa saldo zero. Inicialize ou vincule o saldo e registre entradas por aqui. As entregas aos colaboradores continuam no SST.") : "") +
    table(
      "Material|Categoria|Físico|Livre|Embalagem / unidade|Reposição / situação|Ações",
      materiaisFiltrados().map((m) => m.epiId ? linhaEpi(m) : [
        item(m.id) + hint(m.fabricar ? "Fabricação interna" : "Compra"),
        '<span class="cat-label">' + esc(catNome(m)) + "</span>" + (subDo(m)?hint(subDo(m).nome):"") + (m.estadoFisico?hint(m.estadoFisico):""),
        n(m.fisico) + " " + esc(m.unidade) + hint(cash(m.custo)),
        tag(n(m.livre)) + hint("Bloqueado " + n(m.bloqueio)),
        esc(m.embalagem) +
          " × " +
          n(m.fator) +
          (m.barra ? hint("Barras • " + m.barras.map(n).join(" + ")) : ""),
        n(m.minimo) + " → " + n(m.alvo),
        (g.material ? button("Editar", () => material(m)) : "") +
          (g.classificar ? button("Classificar",()=>classificar(m)) : "") +
          (g.solicitarCompra && !m.fabricar ? button("Solicitar compra",()=>solicitarCompra(m),"primary") : "") +
          action(
            "entrada",
            "Entrada",
            m.id,
            [
              ["documento", "Referência única da entrada"],
              ["caixas", "Embalagens", "text", "1"],
              ["avulsas", "Unidades avulsas", "text", "0"],
              ["valor", "Valor total (R$)"],
              ["lote", "Lote", "text", "", true],
            ],
            {},
            hint(
              "Entrada de saldo inicial ou avulsa. Para pedidos de compra, use Receber em Compras.",
            ),
          ),
      ]),
    )
  );
}
const criteriosDe = (f) => f?.criterios ?? (f?.teste ? [f.teste] : []);
function incluirCriterio(texto = "") {
  const lista = $("#criterios");
  if (lista.children.length >= 40) throw Error("Limite de 40 critérios.");
  const linha = document.createElement("div");
  linha.className = "criterio";
  linha.innerHTML =
    '<input type="text" aria-label="Critério de aprovação" placeholder="Descreva o que conferir e o resultado esperado" maxlength="450" required>' +
    button("Remover", () => {
      if (lista.children.length === 1) {
        linha.querySelector("input").value = "";
        linha.querySelector("input").focus();
      } else linha.remove();
    });
  linha.querySelector("input").value = texto;
  lista.append(linha);
}
function inspecionar(o) {
  const criterios = criteriosDe(o);
  const anexar = (rotulo) =>
    "<label>" +
    rotulo +
    '<input type="file" accept="image/jpeg,image/png,image/webp,application/pdf"></label>';
  modal(
    "Inspeção de qualidade • " + ord(o),
    item(o.produto) +
      hint(
        "Revisão " +
          o.rev +
          " • O sistema registra seu usuário, a data e a hora. Até 5 anexos de 5 MB cada, em JPG, PNG, WebP ou PDF.",
      ) +
      fields([["serie", "Série ou plaqueta"]]) +
      '<div id="check">' +
      criterios
        .map(
          (c, i) =>
            '<section class="verificacao"><b>' +
            (i + 1) +
            ". " +
            esc(c) +
            '</b><div class="respostas">' +
            ["Conforme", "Não conforme"]
              .map(
                (v, j) =>
                  '<label><input required type="radio" name="q' +
                  i +
                  '" value="' +
                  j +
                  '"><span>' +
                  v +
                  "</span></label>",
              )
              .join("") +
            '</div><div class="grid"><label>Observação<input maxlength="500" placeholder="Opcional"></label>' +
            anexar("Foto ou laudo opcional") +
            "</div></section>",
        )
        .join("") +
      "</div>" +
      '<div class="grid"><label>Observações gerais<textarea name="obs" maxlength="500" rows="2"></textarea></label><div id="laudo">' +
      anexar("Anexo geral opcional") +
      "</div></div>" +
      '<div id="entradaQ" hidden>' +
      fields([
        ["horas", "Horas desta unidade", "text", o.horas / 100],
        ["local", "Localização no estoque"],
      ]) +
      '</div><p id="progressoQ" aria-live="polite"></p>',
    async (b) => {
      const arquivos = [];
      const respostas = linhas.map((linha, i) => {
        const f = linha.querySelector("input[type=file]").files[0];
        if (f) arquivos.push(f);
        return {
          criterio: criterios[i],
          conforme: b["q" + i] === "0",
          obs: linha.querySelector("input:not([type])").value,
          anexo: !!f,
        };
      });
      const laudo = $("#laudo input").files[0];
      if (laudo) arquivos.push(laudo);
      if (arquivos.length > 5 || arquivos.some((f) => !f.size || f.size > 5242880))
        throw Error("Envie até 5 arquivos válidos de no máximo 5 MB cada.");
      await execute(
        "qualidade",
        {
          id: o.id,
          serie: b.serie,
          respostas,
          aprovado: respostas.every((x) => x.conforme),
          obs: b.obs,
          local: b.local,
          horas: b.horas,
          laudo: !!laudo,
        },
        arquivos,
      );
    },
    "Concluir inspeção",
  );
  const linhas = [...document.querySelectorAll("#check section")];
  function atualizar() {
    const marcados = [...document.querySelectorAll("#check input:checked")];
    const falhas = marcados.filter((x) => x.value === "1").length;
    const completo = marcados.length === linhas.length;
    const entrada = completo && !falhas;
    $("#entradaQ").hidden = !entrada;
    $("#entradaQ")
      .querySelectorAll("input")
      .forEach((x) => (x.disabled = !entrada));
    $("#progressoQ").textContent =
      marcados.length +
      " de " +
      linhas.length +
      " avaliados" +
      (falhas
        ? " • " +
          falhas +
          " não conforme(s). A unidade volta para retrabalho sem entrada no estoque."
        : entrada
          ? " • Todos conformes. Confira os dados de entrada."
          : "");
    $("#send").textContent = falhas
      ? "Enviar para retrabalho"
      : entrada
        ? "Aprovar e dar entrada"
        : "Concluir inspeção";
  }
  $("#check").onchange = atualizar;
  atualizar();
}
function historicoInspecoes(o) {
  return [...(o.testes || [])]
    .reverse()
    .map(
      (t) =>
        '<details class="inspecao"><summary>' +
        esc(t.serie) +
        " • " +
        (t.aprovado ? "Aprovada" : "Retrabalho") +
        " • " +
        esc(t.autor || "Responsável não registrado") +
        " • " +
        esc(new Date(t.em).toLocaleString("pt-BR")) +
        "</summary>" +
        (t.resultados
          ? table(
              "Critério|Resultado|Observação|Evidência",
              t.resultados.map((r) => [
                esc(r.criterio),
                r.conforme ? tag("Conforme") : "<mark>Não conforme</mark>",
                esc(r.obs),
                link(r.arquivo),
              ]),
            )
          : "") +
        (t.obs ? "<p>" + esc(t.obs) + "</p>" : "") +
        link(t.foto, "Abrir anexo geral") +
        "</details>",
    )
    .join("");
}

function editar(m) {
  const add = (l = {}) => {
    const box = document.createElement("div");
    box.className = "mat";
    box.innerHTML =
      fields([
        ["item", "Material", pick((x) => x.id !== m.id), l.item],
        ["uso", "Uso por unidade", "text", l.uso / 10000 || 1],
        ["perda", "Perda por unidade", "text", l.perda / 10000 || 0],
        ["etapa", "Etapa", "text", l.etapa || "Montagem"],
      ]) + button("Remover", () => box.remove());
    $("#linhas").append(box);
  };
  const f = m.ficha;
  modal(
    "Ficha técnica • " + m.nome,
    '<div class="top"><h2>Checklist de qualidade</h2>' +
      button("+ Adicionar critério", () => {
        incluirCriterio();
        $("#criterios").lastElementChild.querySelector("input").focus();
      }) +
      "</div>" +
      hint(
        "Inclua uma verificação por linha. A aprovação exige que todos os itens estejam conformes. As alterações valem para novas ordens.",
      ) +
      '<div id="criterios"></div><h2>Tempo e custos</h2>' +
      fields([
        ["horas", "Horas previstas por unidade", "text", f?.horas / 100 || 0],
        ["taxa", "Valor da hora (R$)", "text", f?.taxa / 100 || 0],
        ["indireto", "Indiretos por unidade (R$)", "text", f?.indireto / 100 || 0],
      ]) +
      '<div id="linhas"></div>' +
      button("+ Material", () => add()) +
      '<details><summary>Importar linhas de planilha</summary><p>Cole colunas separadas por tabulação ou ponto e vírgula, sem cabeçalho. Use código, consumo, perda, etapa e depósito opcional.</p><textarea id="planilha" rows="5" style="width:100%"></textarea>' +
      button("Substituir linhas na prévia", () => {
        const dados = $("#planilha").value.trim().split(/\r?\n/);
        if (dados.length > 100) throw Error("Limite de 100 linhas por revisão.");
        const linhas = dados.map((r, i) => {
          const [sku, uso, perda, etapa, deposito] = r.split(/[;\t]/).map((x) => x.trim());
          const itens = all(s.itens).filter(
            (x) =>
              x.id !== m.id && String(x.codigo) === sku && (!deposito || deposito === x.deposito),
          );
          const valor = (v) => Number((v || "0").replace(",", "."));
          if (itens.length !== 1 || !(valor(uso) > 0) || !(valor(perda) >= 0) || !etapa)
            throw Error("Confira código, depósito e quantidades na linha " + (i + 1));
          return { item: itens[0].id, uso: valor(uso) * 10000, perda: valor(perda) * 10000, etapa };
        });
        $("#linhas").replaceChildren();
        linhas.forEach(add);
      }) +
      "</details>",
    (b) =>
      execute("ficha", {
        id: m.id,
        criterios: [...document.querySelectorAll("#criterios input")].map((x) => x.value.trim()),
        horas: b.horas,
        taxa: b.taxa,
        indireto: b.indireto,
        linhas: [...document.querySelectorAll(".mat")].map((e) =>
          Object.fromEntries([...e.querySelectorAll("input,select")].map((x) => [x.name, x.value])),
        ),
      }),
    "Salvar revisão",
  );
  const criterios = criteriosDe(f);
  (criterios.length ? criterios : [""]).forEach(incluirCriterio);
  (f?.linhas || [{}]).forEach(add);
}
function fichas() {
  return (
    title("Fichas técnicas") +
    hint(
      "Cadastre primeiro os insumos e marque os componentes produzidos internamente em Materiais.",
    ) +
    table(
      "Produto|Revisão|Composição por unidade|Ação",
      all(s.itens)
        .filter((m) => m.fabricar)
        .map((m) => [
          item(m.id),
          m.ficha ? m.ficha.rev + hint(criteriosDe(m.ficha).length + " critério(s)") : "Pendente",
          m.ficha?.linhas
            .map(
              (l) =>
                esc(s.itens[l.item].nome) +
                " × " +
                n(l.uso) +
                " " +
                esc(s.itens[l.item].unidade) +
                " • " +
                esc(l.etapa),
            )
            .join("<br>"),
          (g.ficha ? button("Editar ficha", () => editar(m)) : "") + botaoConsumoGas(m),
        ]),
    )
  );
}
function resumo(r) {
  const totais = new Map();
  for (const l of r.ordens.flatMap((o) => o.linhas)) {
    const v = totais.get(l.item) || { uso: 0, reserva: 0, falta: 0 };
    v.uso += l.total;
    v.reserva += l.reserva;
    v.falta += l.falta;
    totais.set(l.item, v);
  }
  return (
    (r.ordens.length
      ? "<section><b>Custo previsto • " +
        cash(r.ordens[0].previsto) +
        "</b><p>Compra estimada pelas embalagens • " +
        cash(
          r.compras.reduce(
            (a, c) =>
              a + Math.round(((c.custoBase ?? s.itens[c.item].custo) * c.quantidade) / 10000),
            0,
          ),
        ) +
        "</p>" +
        hint(
          "A compra considera o saldo livre e arredonda para embalagens inteiras. Consulte as solicitações no final.",
        ) +
        "</section>"
      : "") +
    "<h3>Necessidade total por material</h3>" +
    table(
      "Material|Necessário|Reserva prevista|Falta",
      Array.from(totais, ([k, v]) => [
        item(k),
        n(v.uso) + " " + esc(s.itens[k].unidade),
        n(v.reserva),
        n(v.falta),
      ]),
    ) +
    r.ordens
      .map(
        (o) =>
          "<h3>" +
          (o.pai ? "Componente" : "Produto previsto") +
          " • " +
          esc(s.itens[o.produto].nome) +
          " × " +
          o.quantidade +
          " • " +
          cash(o.previsto) +
          "</h3>" +
          table(
            "Item|Uso|Físico|Livre antes|Reservar|Falta|Origem",
            o.linhas.map((l) => [
              item(l.item),
              n(l.total),
              n(l.fisicoInicial),
              n(l.livreInicial),
              n(l.reserva),
              n(l.falta),
              s.itens[l.item].fabricar ? "Fabricar" : "Comprar",
            ]),
          ),
      )
      .join("") +
    "<h3>Novas solicitações</h3>" +
    table(
      "Material|Necessidade|Embalagens|Excedente" + "|Compra estimada",
      r.compras.map((c) => [
        item(c.item),
        n(c.necessidade) + " " + esc(s.itens[c.item].unidade),
        c.quantidade / c.fator +
          " × " +
          esc(c.unidade) +
          " de " +
          n(c.fator) +
          " " +
          esc(s.itens[c.item].unidade),
        n(c.quantidade - c.necessidade),
        cash(((c.custoBase ?? s.itens[c.item].custo) * c.quantidade) / 10000),
      ]),
    )
  );
}
let fecharSeletorResponsavel;
function instalarResponsavelPrevisao(original){
  fecharSeletorResponsavel?.();
  const input=dlg.querySelector('input[name="responsavel"]');if(!input)return;
  const oldLabel=input.parentElement,field=document.createElement("div");field.className="pcp-resp-field";
  const label=document.createElement("label");label.textContent="Responsável";label.htmlFor="pcp-resp-trigger";
  const trigger=document.createElement("button");trigger.type="button";trigger.id="pcp-resp-trigger";trigger.className="pcp-resp-trigger";trigger.setAttribute("aria-haspopup","dialog");trigger.setAttribute("aria-expanded","false");trigger.setAttribute("aria-controls","pcp-resp-popup");
  input.type="hidden";input.required=false;input.autocomplete="off";
  const id=document.createElement("input");id.type="hidden";id.name="responsavelId";id.value=original?.responsavelId||"";
  oldLabel.replaceWith(field);field.append(label,trigger,input,id);
  const popup=document.createElement("div");popup.className="pcp-resp-popup";popup.id="pcp-resp-popup";popup.hidden=true;popup.setAttribute("role","dialog");popup.setAttribute("aria-label","Selecionar responsável");
  const head=document.createElement("div");head.className="pcp-resp-head";head.textContent="Selecionar colaborador";
  const close=document.createElement("button");close.type="button";close.className="pcp-resp-close";close.textContent="×";close.setAttribute("aria-label","Fechar seleção");head.append(close);
  const search=document.createElement("input");search.type="search";search.className="pcp-resp-search";search.placeholder="Pesquisar por nome…";search.autocomplete="off";search.setAttribute("aria-label","Pesquisar colaborador");
  const status=document.createElement("div");status.className="pcp-resp-status";status.setAttribute("role","status");
  const list=document.createElement("div");list.className="pcp-resp-list";
  popup.append(head,search,status,list);field.append(popup);
  let pessoas=null,selecionado=null,pedido=0,leaveTimer;
  const controller=new AbortController(),signal=controller.signal;
  const normalizar=v=>String(v||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
  function nomeCurto(nome){const partes=String(nome||"").trim().split(/\s+/).filter(Boolean);return partes.length>1?partes[0]+" "+partes.at(-1):partes[0]||"";}
  function avatar(p){
    const box=document.createElement("span");box.className="pcp-resp-avatar";
    const iniciais=nomeCurto(p.nome).split(" ").filter(Boolean).map(n=>n[0]).join("").toUpperCase().slice(0,2)||"?";
    box.textContent=iniciais;
    if(p.foto_url){const img=document.createElement("img");img.alt="";img.loading="lazy";img.onerror=()=>{box.textContent=iniciais;};box.replaceChildren(img);img.src=p.foto_url;}
    return box;
  }
  function mostrar(){
    const nome=document.createElement("span");nome.className="pcp-resp-name";nome.textContent=input.value?nomeCurto(input.value):"Selecione um colaborador";
    const seta=document.createElement("span");seta.className="pcp-resp-caret";seta.textContent="⌄";
    trigger.replaceChildren(avatar(selecionado||{nome:input.value}),nome,seta);trigger.title=input.value||"Selecionar colaborador";
  }
  mostrar();
  function posicionar(){
    const r=trigger.getBoundingClientRect(),largura=Math.min(Math.max(r.width,250),window.innerWidth-20);
    const acima=r.top-8,abaixo=window.innerHeight-r.bottom-8,up=abaixo<260&&acima>abaixo;
    Object.assign(popup.style,{left:Math.max(10,Math.min(r.left,window.innerWidth-largura-10))+"px",width:largura+"px",maxHeight:Math.max(135,Math.min(320,up?acima:abaixo))+"px",top:up?"auto":r.bottom+"px",bottom:up?(window.innerHeight-r.top)+"px":"auto"});
  }
  function fechar(focus=false){
    pedido++;clearTimeout(leaveTimer);popup.hidden=true;trigger.setAttribute("aria-expanded","false");if(focus&&trigger.isConnected)trigger.focus({preventScroll:true});
  }
  function limpar(){fechar();controller.abort();if(fecharSeletorResponsavel===limpar)fecharSeletorResponsavel=null;}
  fecharSeletorResponsavel=limpar;
  function selecionar(p){
    selecionado=p;id.value=String(p.id);input.value=p.nome;mostrar();
  }
  function render(){
    if(!pessoas)return;
    const termo=normalizar(search.value),rows=pessoas.filter(p=>normalizar(p.nome).includes(termo)||normalizar(nomeCurto(p.nome)).includes(termo));
    const repetidos=new Map();for(const p of pessoas){const n=normalizar(nomeCurto(p.nome));repetidos.set(n,(repetidos.get(n)||0)+1);}
    status.textContent=rows.length?rows.length+(rows.length===1?" colaborador":" colaboradores"):"Nenhum colaborador encontrado.";
    list.replaceChildren();
    for(const p of rows){
      const b=document.createElement("button");b.type="button";b.title=p.nome;
      const nome=document.createElement("span");nome.className="pcp-resp-name";nome.textContent=nomeCurto(p.nome);
      if(repetidos.get(normalizar(nomeCurto(p.nome)))>1){const full=document.createElement("small");full.textContent=p.nome;nome.append(full);}
      b.append(avatar(p),nome);
      if(String(p.id)===id.value){b.classList.add("selected");const tick=document.createElement("span");tick.className="pcp-resp-tick";tick.textContent="✓";b.append(tick);}
      b.onclick=()=>{selecionar(p);fechar(true);};
      list.append(b);
    }
    list.scrollTop=0;
  }
  async function carregar(){
    if(pessoas)return pessoas;
    const rows=await api("/equipe");
    if(signal.aborted||!field.isConnected)return [];
    pessoas=rows;
    if(!selecionado){
      const porId=rows.find(p=>String(p.id)===id.value);
      const porNome=!id.value?rows.filter(p=>normalizar(p.nome)===normalizar(input.value)):[];
      const p=porId||(porNome.length===1?porNome[0]:null);
      if(p)selecionar(p);else if(input.value){id.value="";trigger.title=input.value+" (selecione um colaborador ativo)";}
    }
    return pessoas;
  }
  async function abrir(){
    if(!popup.hidden)return;
    const n=++pedido;popup.hidden=false;trigger.setAttribute("aria-expanded","true");search.value="";status.textContent="Carregando colaboradores…";list.replaceChildren();posicionar();search.focus({preventScroll:true});
    try{await carregar();if(n===pedido&&!popup.hidden&&!signal.aborted)render();}
    catch(e){if(n===pedido&&!popup.hidden)status.textContent=e.message;}
  }
  trigger.onclick=()=>popup.hidden?abrir():fechar(true);close.onclick=()=>fechar(true);
  trigger.addEventListener("keydown",e=>{if(e.key==="ArrowDown"){e.preventDefault();abrir();}},{signal});
  search.addEventListener("input",render,{signal});
  popup.addEventListener("keydown",e=>{
    if(e.key==="Escape"){e.preventDefault();e.stopPropagation();fechar(true);return;}
    if(e.key==="Enter"&&e.target===search){e.preventDefault();return;}
    if(!["ArrowDown","ArrowUp"].includes(e.key))return;
    const buttons=[...list.querySelectorAll("button")];if(!buttons.length)return;e.preventDefault();const i=buttons.indexOf(document.activeElement);
    if(e.key==="ArrowUp"&&i===0){search.focus();return;}
    buttons[Math.max(0,Math.min(buttons.length-1,i+(e.key==="ArrowDown"?1:-1)))].focus();
  },{signal});
  field.addEventListener("pointerenter",()=>clearTimeout(leaveTimer),{signal});
  field.addEventListener("pointerleave",e=>{if(e.pointerType==="mouse"&&!popup.hidden){clearTimeout(leaveTimer);leaveTimer=setTimeout(()=>fechar(),180);}},{signal});
  field.addEventListener("focusout",e=>{if(e.relatedTarget&&!field.contains(e.relatedTarget))fechar();},{signal});
  document.addEventListener("pointerdown",e=>{if(!popup.hidden&&!field.contains(e.target))fechar();},{signal});
  window.addEventListener("resize",()=>{if(!popup.hidden)posicionar();},{signal});
  dlg.addEventListener("scroll",()=>{if(!popup.hidden)posicionar();},{signal});
  dlg.addEventListener("close",limpar,{once:true,signal});
  if(original?.responsavel)carregar().catch(()=>{});
}
const finalidadesProducao = [
  ["estoque", "Reposição de estoque"],
  ["interna", "Consumo interno / fabricação de componentes"],
  ["encomenda", "Produção sob encomenda"],
];
const finalidadeOrdem = o => o.finalidade || (o.pai ? "interna" : o.pedido || o.cliente ? "encomenda" : "estoque");
const nomeFinalidade = o => finalidadesProducao.find(([id]) => id === finalidadeOrdem(o))?.[1] || "Produção";
function instalarFinalidadePrevisao() {
  const finalidade = dlg.querySelector('[name="finalidade"]');
  const update = () => {
    const encomenda = finalidade.value === "encomenda";
    for (const campo of ["pedido", "cliente"]) {
      const input = dlg.querySelector('[name="' + campo + '"]');
      input.closest("label").style.display = encomenda ? "" : "none";
      input.disabled = !encomenda;
      input.required = encomenda;
    }
  };
  finalidade.addEventListener("change", update);
  update();
}
function previsao(qtd = 3, produto = "", salva = null, fabricar = false) {
  const original = salva?.ordens[0];
  const pedido = new URLSearchParams(location.search).get("pedido") || "";
  const finalidade = original ? finalidadeOrdem(original) : pedido ? "encomenda" : "estoque";
  modal(
    salva
      ? "Usar previsão " + salva.id
      : fabricar
        ? "Fabricar • " + s.itens[produto].nome
        : "Previsão de fabricação",
    fields([
      [
        "item",
        "Produto",
        pick((m) => m.ficha && (!(salva || fabricar) || m.id === produto)),
        produto,
      ],
      ["quantidade", "Unidades", "text", qtd],
      [
        "prazo",
        "Prazo",
        "date",
        original?.prazo ||
          (produto ? new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10) : ""),
      ],
      ["responsavel", "Responsável", "text", original?.responsavel || ""],
      ["finalidade", "Finalidade da produção", finalidadesProducao, finalidade],
      ["pedido", "Nº do pedido comercial", "text", original?.pedido ?? pedido, true],
      ["cliente", "Cliente da encomenda", "text", original?.cliente || "", true],
    ]),
    async (b) => {
      if(!b.responsavelId){dlg.querySelector("#pcp-resp-trigger")?.focus();throw Error("Selecione um responsável cadastrado.");}
      if (salva) b.previsao = salva.id;
      const r = await execute("prever", b);
      modal(
        salva ? "Conferir previsão atualizada" : "Conferir necessidades",
        hint(
          "Simulação sem movimentação. Ao confirmar, as reservas e ordens vinculadas serão criadas.",
        ) +
          (salva
            ? hint(
                "Recalculada com ficha e estoque atuais. Custo original " +
                  cash(original.previsto) +
                  " • Novo custo " +
                  cash(r.ordens[0].previsto),
              )
            : "") +
          hint("Finalidade: " + nomeFinalidade(r.ordens[0]) + (r.ordens[0].pedido ? " • Pedido " + r.ordens[0].pedido + " • " + r.ordens[0].cliente : "")) +
          resumo(r) +
          (salva || fabricar ? "" : button("Salvar só a previsão", () => execute("previsao", b))),
        () => execute("confirmar", { ...b, assinatura: r.assinatura }),
        "Confirmar e gerar OP",
      );
    },
    "Calcular materiais",
  );
  instalarResponsavelPrevisao(original);
  instalarFinalidadePrevisao();
}
const aberta = (o) => !["Concluída", "Cancelada"].includes(o.status);
const atrasada = (o) => aberta(o) && o.prazo && o.prazo < today();
const search = () =>
  '<input id="search" placeholder="Filtrar registros…" aria-label="Filtrar registros">';
const ordemLink = (o) => !o ? "—" : contextoEstoque ? esc(ord(o)) : button(ord(o), () => go("Ordens", o.id));
function ordens() {
  if (detail && s.ordens[detail]) return detalhe(s.ordens[detail]);
  const rows = all(s.ordens).reverse();
  const filtros = {
    Todas: () => true,
    "Falta material": (o) => aberta(o) && o.linhas.some((l) => l.falta),
    "Em execução": (o) => o.status === "Em execução",
    Vinculadas: (o) => o.pai && aberta(o),
    "Em teste": (o) => ["Em teste", "Parcial"].includes(o.status),
    Concluídas: (o) => o.status === "Concluída",
    Atrasadas: atrasada,
  };
  return (
    title("Ordens de produção", g.prever ? button("Fazer previsão", previsao, "primary") : "") +
    '<div class="cards">' +
    Object.entries(filtros)
      .map(([k, f]) =>
        button(
          k + "<b>" + rows.filter(f).length + "</b>",
          () => go("Ordens", null, k),
          k === "Atrasadas" ? "warn" : k === "Concluídas" ? "green" : "",
        ),
      )
      .join("") +
    button(
      "Aprovações<b>" + all(s.compras).filter((c) => c.status === "Em análise").length + "</b>",
      () => go("Compras", null, "Em análise"),
      "warn",
    ) +
    "</div>" +
    search() +
    hint(filter || "Todas as ordens e reservas de manutenção") +
    table(
      "Ordem|Produto e origem|Responsável|Prazo|Situação|Prontas",
      rows
        .filter(filtros[filter] || filtros.Todas)
        .map((o) => [
          ordemLink(o),
          o.os
            ? "Orçamento #" + o.orcamento
            : item(o.produto) +
              hint(o.pai ? "Vinculada a " + ord(s.ordens[o.pai]) : [nomeFinalidade(o), o.pedido, o.cliente].filter(Boolean).join(" • ")),
          esc(o.responsavel),
          date(o.prazo),
          atrasada(o) ? "Atrasada • " + esc(o.status) : esc(o.status),
          o.os ? "—" : o.prontas + " de " + o.quantidade,
        ]),
    ) +
    (!rows.length ? hint("Comece por Materiais → Fichas técnicas → Fazer previsão.") : "")
  );
}
function detalhe(o) {
  const id = o.id,
    ab = aberta(o) && !o.provisoria;
  let html =
    button("← Todas as ordens", () => go("Ordens")) +
    title(ord(o) + " • " + (o.os ? "Manutenção" : s.itens[o.produto].nome)) +
    tag(o.status) +
    (o.previsao ? hint("Origem • Previsão " + o.previsao) : "") +
    (o.provisoria ? " • Reserva antecipada até " + date(o.validade) : "") +
    " • " +
    esc(o.responsavel) +
    " • " +
    date(o.prazo) +
    hint(
      o.os
        ? "Orçamento " + o.orcamento
        : "Revisão " +
            o.rev +
            " • " +
            o.prontas +
            " de " +
            o.quantidade +
            " prontas • " +
            (nomeFinalidade(o) + (o.cliente ? " • " + o.cliente : "") + (o.pedido ? " • Pedido " + o.pedido : "")),
    ) +
    (!o.os ? '<div id="op-execution-root"></div>' : "") +
    "<section><h2>Vínculos</h2>" +
    (o.pai ? ordemLink(s.ordens[o.pai]) : "") +
    all(s.ordens)
      .filter((x) => x.pai === id)
      .map(ordemLink)
      .join("") +
    all(s.compras)
      .filter((c) => c.ordem === id)
      .map((c) => button("SC-" + c.id + " • " + esc(c.status), () => go("Compras", c.id)))
      .join("") +
    "</section>";
  html +=
    "<h2>Materiais</h2>" +
    table(
      "Material|Etapa|Previsto|Reserva|Usado|Falta|Custo",
      o.linhas.map((l) => [
        item(l.item),
        esc(l.etapa),
        n(l.total),
        n(l.reserva),
        n(l.usado),
        l.falta ? "<mark>" + n(l.falta) + "</mark>" : "—",
        cash(l.gasto),
      ]),
    );
  if (ab && g.retirar && o.linhas.some((l) => l.reserva))
    html += button(
      "Confirmar retirada e baixar materiais",
      () =>
        modal(
          "Retirada • " + ord(o),
          hint(
            "Use zero para deixar uma linha pendente. Confira quem recebeu e a quantidade entregue.",
          ) +
            fields([
              ["retirada", "Retirado por"],
              ...o.linhas.map((l, i) => [
                "q" + i,
                s.itens[l.item].nome + " • " + s.itens[l.item].unidade,
                "text",
                l.reserva / 10000,
              ]),
            ]),
          (b) =>
            execute("retirar", {
              id,
              retirada: b.retirada,
              linhas: o.linhas
                .map((_, i) => ({ linha: i + 1, quantidade: b["q" + i] }))
                .filter((l) => !/^0([.,]0+)?$/.test(l.quantidade)),
            }),
        ),
      "primary",
    );
  const saidas = o.linhas.flatMap((l, i) =>
    (l.saidas || []).map((v, j) => [
      item(l.item),
      esc(v.retirada),
      (v.origens || [])
        .map(
          (f) =>
            esc([f.origem, f.lote, f.serie].filter(Boolean).join(" • ")) +
            " × " +
            n(f.n - (f.devolvido || 0)),
        )
        .join("<br>"),
      n(v.n),
      n(v.devolvido),
      ab && !l.corte && v.n > v.devolvido
        ? action(
            "devolver",
            "Devolver sobra",
            id,
            [
              ["quantidade", "Quantidade"],
              ["motivo", "Motivo"],
              ["repor", "Reservar novamente", "checkbox"],
            ],
            { linha: i + 1, saida: j + 1 },
          )
        : "—",
    ]),
  );
  if (saidas.length)
    html += table("Saída|Retirado por|Origem e lote|Quantidade|Devolvido|Ação", saidas);
  if (o.os) html +=
    "<h2>Execução</h2>" +
    table(
      "Etapa|Status|Último apontamento|Ações",
      o.etapas.map((e, i) => {
        const h = e.historico?.at(-1);
        return [
          esc(e.nome),
          esc(e.status),
          h ? esc(h.autor + " • " + h.obs) + link(h.foto) : "—",
          ab
            ? (
                {
                  Pendente: ["Iniciar"],
                  "Em execução": ["Pausar", "Concluir"],
                  Pausada: ["Retomar"],
                  Retrabalho: ["Iniciar"],
                }[e.status] || []
              )
                .map((comando) =>
                  action(
                    "etapa",
                    comando,
                    id,
                    [
                      ["obs", "Observações", "text", "", comando !== "Pausar"],
                      file("Evidência", true),
                    ],
                    { etapa: i + 1, comando },
                  ),
                )
                .join("")
            : "",
        ];
      }),
    );
  if (o.produto) {
    html +=
      '<section id="op-quality"><h2>Qualidade e custo</h2>' +
      "<ol>" +
      criteriosDe(o)
        .map((c) => "<li>" + esc(c) + "</li>")
        .join("") +
      "</ol>" +
      hint(
        "Previsão " +
          cash(o.previsto) +
          " • Materiais utilizados " +
          cash(o.linhas.reduce((a, l) => a + l.gasto, 0)) +
          " • Produção concluída " +
          cash(
            all(s.series)
              .filter((x) => x.op === id)
              .reduce((a, x) => a + x.valor, 0),
          ),
      );
    if (g.qualidade && ["Em teste", "Parcial"].includes(o.status))
      html += button("Inspecionar unidade", () => inspecionar(o), "primary");
    html += historicoInspecoes(o) + "</section>";
    if (!o.pai && o.status === "Concluída" && !o.documento) html += documento("faturar", id);
  }
  if (aberta(o) && !o.os && !o.pai)
    html += action("cancelar", "Cancelar planejamento", id, [["motivo", "Justificativa"]]);
  return html;
}
function documento(k, id) {
  return action(
    k,
    k === "pagar" ? "Vincular nota e gerar contas a pagar" : "Vincular venda faturada",
    id,
    [
      ...(k === "pagar"
        ? []
        : [
            ["cliente", "Cliente", "text", s.ordens[id].cliente],
            ["valor", "Valor total (R$)"],
          ]),
      ["numero", "Número do documento", "text", ""],
      ["forma", "Pagamento", "text", ""],
      ["data", "Emissão", "date", today()],
      ["vencimentos", "Vencimentos AAAA-MM-DD separados por ;", "text", ""],
      file("Documento confirmado"),
    ],
    {},
    hint("Informe o documento já emitido. Parcelas iguais com ajuste de centavos na última."),
  );
}
function imprimirCompra(c,m) {
  const p=c.ofertas?.[c.escolha]; if(!p || !c.pedido) return;
  const w=window.open("","_blank"); if(!w) throw Error("Permita a abertura da janela para imprimir.");
  w.opener=null;
  const rows=[["Ordem de compra","OC-"+c.pedido],["Solicitação","SC-"+c.id],["Fornecedor",p.fornecedor],["CNPJ",p.cnpj],["Material",m.nome],["Código",m.codigo],["Depósito",m.deposito],["Quantidade",n(c.quantidade)+" "+m.unidade],["Embalagens",p.caixas],["Preço por embalagem",cash(p.preco)],["Frete",cash(p.frete)],["Despesas",cash(p.extras)],["Desconto",cash(p.desconto)],["Total",cash(p.total)],["Entrega prevista",date(p.prevista)],["Pagamento",p.forma],["Origem",c.ordem && s.ordens[c.ordem]?ord(s.ordens[c.ordem]):"Reposição de estoque"]];
  w.document.write('<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>OC-'+c.pedido+'</title><style>body{font:14px Arial;color:#153451;margin:40px}h1{border-bottom:3px solid #2162a0;padding-bottom:14px}table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid #dce4ec;text-align:left;padding:9px}th{width:35%;background:#f3f7fa}footer{margin-top:30px} @media print{button{display:none}}</style><h1>RODRINOX PRO | Ordem de Compra</h1><table>'+rows.map(([k,v])=>'<tr><th>'+esc(k)+'</th><td>'+esc(v)+'</td></tr>').join('')+'</table><footer>Documento emitido pelo portal Rodrinox Pro. Confirme as condições com o fornecedor.</footer><button onclick="window.print()">Imprimir / Salvar PDF</button></html>');
  w.document.close();
}
function menuSolicitacaoCompra(x) {
  if(!g.excluirSolicitacaoCompra || !["Cotação","Revisão"].includes(x.status) || x.pedido || x.documento || x.recebido)return "";
  return '<details class="rx-menu-sc"><summary title="Opções da solicitação" aria-label="Opções da solicitação SC-'+esc(x.id)+'">⋯</summary><div class="rx-menu-sc-options">'+
    button("Excluir solicitação",()=>{
      modal("Excluir solicitação SC-"+x.id,
        "<p>Esta solicitação será cancelada e retirada da lista. O registro permanecerá no histórico para auditoria.</p>"+
        fields([["motivo","Motivo da exclusão","text","",true]]),
        b=>execute("excluirSolicitacaoCompra",{id:x.id,...b}),"Confirmar exclusão");
    },"danger")+"</div></details>";
}
function compras() {
  const c = s.compras[detail];
  if (!c)
    return (
      title("Gestão de Compras", (g.solicitarCompra ? button("+ Solicitar material",novaSolicitacaoCompra,"primary") : "") + button("Solicitações corporativas",()=>{location.href="/colaborador/corporativas.html"},"primary")) +
      '<div class="cards">' + [["Solicitações","Cotação"],["Em revisão","Revisão"],["Aguardando aprovação","Em análise"],["Aprovadas","Aprovada"],["Aguardando entrega","A receber"],["Recebimento parcial","Parcial"],["Recebidas","Recebida"]].map(([label,estado])=>button(label+"<b>"+all(s.compras).filter(c=>c.status===estado).length+"</b>",()=>go("Compras",null,estado))).join("") + "</div>" +
      search() +
      button("Todas", () => go("Compras")) +
      button("Aguardando aprovação", () => go("Compras", null, "Em análise")) +
      table(
        "Solicitação / OC|Material|Origem|Quantidade|Propostas|Situação|Ações",
        all(s.compras)
          .reverse()
          .filter((x) => x.status!=="Cancelada" && (!filter || (filter==="cotacao"?["Cotação","Revisão"].includes(x.status):filter==="aprovacao"?x.status==="Em análise":filter==="emissao"?x.status==="Aprovada":filter==="recebimento"?["A receber","Parcial"].includes(x.status):filter==="financeiro"?x.status==="Recebida"&&!x.documento:x.status===filter)))
          .map((x) => [
            button("SC-" + x.id, () => go("Compras", x.id)) + (x.pedido ? hint("OC-"+x.pedido) : ""),
            item(x.item),
            x.ordem ? ordemLink(s.ordens[x.ordem]) : "Reposição",
            x.quantidade ? n(x.quantidade) + " " + esc(s.itens[x.item].unidade) : "A definir",
            x.ofertas ? x.ofertas.filter(Boolean).length + " de 3" : "—",
            esc(x.status) + (x.prioridade ? hint(x.prioridade + " • " + date(x.prazo)) : ""),
            menuSolicitacaoCompra(x),
          ]),
      )
    );
  const id = c.id,
    m = s.itens[c.item],
    edit = ["Cotação", "Revisão"].includes(c.status);
  let h =
    button("← Compras", () => go("Compras")) +
    title("SC-" + id + " • " + m.nome) +
    tag(c.status) +
    " • " +
    (c.ordem ? ordemLink(s.ordens[c.ordem]) : "Reposição") +
    hint(
      "Necessidade " +
        n(c.necessidade) +
        " • Comprar " +
        n(c.quantidade) +
        " " +
        m.unidade +
        " • " +
        c.quantidade / c.fator +
        " embalagens de " +
        n(c.fator) +
        " • Recebido " +
        n(c.recebido),
    );
  if (c.solicitante) h += hint("Solicitante: " + c.solicitante + " • " + c.prioridade + " • Necessário até " + date(c.prazo)) + hint(c.motivo);
  if (c.rever) h += "<mark>Revisar destinação da compra</mark>";
  if (!c.quantidade)
    return h + action("definir", "Definir quantidade", id, [["caixas", "Embalagens"]]);

  if (c.ofertas) {
    const menor = Math.min(...(c.ofertas||[]).filter(Boolean).map((p) => p.total));
    h += table(
      "Proposta|Fornecedor|Total|Por unidade|Entrega|Condições|Arquivo",
      [1, 2, 3].map((slot) => {
        const p = c.ofertas?.[slot - 1] || null;
        return [
          edit
            ? action(
                "proposta",
                "Cotação " + slot,
                id,
                [
                  ["fornecedor", "Fornecedor"],
                  ["cnpj", "CNPJ"],
                  ["numero", "Orçamento"],
                  ["caixas", "Nº de embalagens", "text", c.quantidade / c.fator],
                  ["fator", "Unidades por embalagem", "text", c.fator / 10000],
                  ["preco", "Preço por embalagem (R$)"],
                  ["frete", "Frete", "text", 0],
                  ["extras", "Despesas", "text", 0],
                  ["desconto", "Desconto", "text", 0],
                  ["prevista", "Entrega", "date"],
                  ["validade", "Validade", "date"],
                  ["forma", "Condições"],
                  file(),
                ],
                { slot },
              )
            : "Nº " + slot,
          esc(p?.fornecedor) + (slot === c.escolha + 1 ? " ✓" : ""),
          p
            ? (p.total === menor ? tag(cash(p.total)) : cash(p.total)) +
              hint(
                p.caixas +
                  " × " +
                  cash(p.preco) +
                  " + frete " +
                  cash(p.frete) +
                  " + " +
                  cash(p.extras) +
                  " − " +
                  cash(p.desconto),
              )
            : "—",
          p ? cash((p.total * 10000) / p.quantidade) : "—",
          date(p?.prevista),
          esc(p?.forma) + hint("Validade " + date(p?.validade)),
          (p?.arquivo?link(p.arquivo):"")+(edit&&p&&g.excluirProposta?'<details class="rx-menu-sc"><summary title="Opções da cotação">⋯</summary><div class="rx-menu-sc-options">'+button("Excluir cotação",()=>modal("Excluir cotação "+slot,fields([["motivo","Motivo","text","",true]]),b=>execute("excluirProposta",{id,slot,...b}),"Confirmar exclusão"),"danger")+'</div></details>':""),
        ];
      }),
    );
    if (edit)
      h += action(
        "enviar",
        "Enviar para aprovação",
        id,
        [["quantidadePropostas","Quantidade de propostas para enviar",[[1,"1 proposta"],[2,"2 propostas"],[3,"3 propostas"]],String(Math.max(1,Math.min(3,(c.ofertas||[]).filter(p=>p?.arquivo).length)))]],
        {},
        hint("Escolha 1, 2 ou 3 propostas válidas com anexos. Apenas propostas cadastradas serão encaminhadas."),
      );
    if (c.status === "Em análise")
      for (const decisao of ["Aprovada", "Revisão", "Recusada"])
        h += action(
          "decidir",
          {
            Aprovada: "Aprovar proposta",
            Revisão: "Solicitar revisão",
            Recusada: "Reprovar compra",
          }[decisao],
          id,
          [
            ...(decisao === "Aprovada"
              ? [
                  [
                    "escolha",
                    "Escolha a proposta",
                    (c.ofertas||[]).map((p, i) => p && (c.propostasEnviadas||[0,1,2]).includes(i) ? [i + 1, p.fornecedor + " • " + cash(p.total)] : null).filter(Boolean),
                  ],
                ]
              : []),
            ["motivo", "Justificativa"],
          ],
          { decisao, rev: c.rev },
        );
    if (["Aprovada", "Recusada"].includes(c.status))
      h += action("revisar", "Reabrir para revisão", id, [["motivo", "Motivo da revisão"]]);
    if (c.status === "Aprovada")
      h += action("pedido", "Registrar pedido de compra", id, [
        ["obs", "Referência de envio ao fornecedor", "text", ""],
      ]);
  }
  if (c.pedido) { h += "<h2>OC-" + c.pedido + "</h2>"; if(c.ofertas?.[c.escolha]) h += button("Imprimir / salvar OC em PDF",()=>imprimirCompra(c,m),"primary"); }
  if (["A receber", "Parcial"].includes(c.status))
    h += action("receber", "Receber materiais", id, [
      ["caixas", "Embalagens aceitas", "text", (c.quantidade - c.recebido) / c.fator],
      ["conferencia", "Identificador único da entrega", "text", ""],
      ["documento", "Documento", "text", ""],
      ["lote", "Lote", "text", "", true],
      ["obs", "Divergências", "text", "", true],
      file("Evidência", true),
    ]);
  if (c.status === "Recebida" && !c.documento) h += documento("pagar", id);
  if (c.historico)
    h +=
      "<h2>Histórico</h2>" +
      table(
        "Data|Responsável|Ação|Registro",
        c.historico.filter(Boolean).map((x) => [
          esc(new Date(x.em).toLocaleString("pt-BR")),
          esc(x.autor),
          esc(x.decisao || x.acao),
          esc([x.slot ? "Cotação "+x.slot : "", x.versao ? "Versão "+x.versao : "", x.anterior?.fornecedor, x.anterior?.forma, x.motivo, x.documento, x.obs, x.lote].filter(Boolean).join(" • ")) +
            (x.anterior?.arquivo?link(x.anterior.arquivo,"Anexo da versão anterior"):"") +
            link(x.arquivo) +
            (Array.isArray(x?.ofertas) ? x.ofertas : []).map((p) => p?.arquivo ? button("◉ Visualizar " + esc(p.fornecedor), () => abrirPreviewCotacao(root + "/arquivos/" + encodeURIComponent(p.arquivo), "Orçamento • " + p.fornecedor)) : "").join(""),
        ]),
      );
  return h;
}
function classeProduto(m) {
  return (
    m.classe ||
    (all(s.itens).some((x) => x.ficha?.linhas.some((l) => l.item === m.id))
      ? "Componente"
      : "Produto acabado")
  );
}
function cadastrarProduto(m = {}) {
  const classe = classeProduto(m);
  modal(
    m.id ? "Editar cadastro" : "Novo produto",
    fields([
      ...(m.id
        ? []
        : [
            ["codigo", "Código do produto"],
            ["deposito", "Depósito", "text", "Almoxarifado"],
          ]),
      ["nome", "Nome do produto", "text", m.nome],
      ["classe", "Classificação", ["Produto acabado", "Componente"].map((x) => [x, x]), classe],
      ...camposClassificacao(m.id?m:{categoria:classe==="Componente"?2:1}),
      ["local", "Localização", "text", m.local, true],
      ...(m.fisico
        ? []
        : [["custo", "Custo unitário inicial (R$)", "text", (m.custo || 0) / 100, true]]),
    ]) +
      hint(
        m.id
          ? "Código e depósito preservados. O nome será atualizado no estoque compartilhado."
          : "O produto será cadastrado por unidade, com saldo zero. Depois, configure a ficha técnica.",
      ),
    (b) => execute("produto", { ...b, id: m.id }),
    "Salvar produto",
  );
  vincularCamposCategoria();
}
function historicoProduto(m) {
  const ordens = all(s.ordens)
    .filter((o) => o.produto === m.id)
    .reverse();
  modal(
    "Histórico • " + m.nome,
    table(
      "Ordem|Responsável|Prazo|Situação|Prontas",
      ordens.map((o) => [
        button(ord(o), () => {
          dlg.close();
          go("Ordens", o.id);
        }),
        esc(o.responsavel),
        date(o.prazo),
        esc(o.status),
        o.prontas + " de " + o.quantidade,
      ]),
    ) +
      "<h3>Unidades aprovadas</h3>" +
      table(
        "Série|OP|Aprovação|Custo",
        all(s.series)
          .filter((x) => x.item === m.id)
          .map((x) => [
            esc(x.serie),
            x.op,
            esc(new Date(x.em).toLocaleString("pt-BR")),
            cash(x.valor),
          ]),
      ),
  );
}
function consultarSaldo(m) {
  modal(
    "Estoque • " + m.nome,
    table("Depósito|Localização|Físico|Reservado|Bloqueado|Livre", [
      [
        esc(m.deposito),
        esc(m.local),
        n(m.fisico),
        n(m.fisico - m.livre - m.bloqueio),
        n(m.bloqueio),
        n(m.livre),
      ],
    ]) + hint("Unidade de controle • " + m.unidade),
  );
}
async function custoProduto(m) {
  const r = await execute("prever", {
    item: m.id,
    quantidade: 1,
    prazo: today(),
    responsavel: "Consulta de custo",
    consultaCusto: true,
  });
  modal(
    "Custo estimado • " + m.nome,
    hint(
      "Uma unidade com os saldos atuais, incluindo horas e custos indiretos da ficha. Nenhuma reserva foi criada.",
    ) + resumo(r),
  );
}
function produtos() {
  const catalogo = all(s.itens).filter((m) => m.fabricar);
  const pendente = (m) =>
    all(s.ordens)
      .filter((o) => o.produto === m.id && aberta(o))
      .reduce((a, o) => a + o.quantidade - o.prontas, 0);
  return (
    title(
      "Produtos e componentes",
      g.produto ? button("+ Novo produto", () => cadastrarProduto(), "primary") : "",
    ) +
    search() +
    table(
      "Produto|Classificação|Estoque|A fabricar|Ações",
      catalogo.map((m) => [
        item(m.id),
        esc(classeProduto(m)) + hint(m.ficha ? "Ficha • revisão " + m.ficha.rev : "Ficha pendente"),
        tag(n(m.fisico) + " " + m.unidade) + hint(n(m.livre) + " livres"),
        tag(pendente(m)),
        (g.prever && m.ficha
          ? button("Fabricar", () => previsao(1, m.id, null, true), "primary") +
            button("Fazer previsão", () => previsao(1, m.id))
          : "") +
          (g.ficha
            ? button("Ficha técnica", () => editar(m))
            : button("Ficha técnica", () => go("Fichas"))) +
          '<details class="mais"><summary>Mais ações</summary>' +
          (g.produto ? button("Editar cadastro", () => cadastrarProduto(m)) : "") +
          (g.prever && m.ficha ? button("Calcular custo", () => custoProduto(m)) : "") +
          button("Consultar estoque", () => consultarSaldo(m)) +
          button("Histórico de fabricação", () => historicoProduto(m)) +
          action(
            "excluirProduto",
            "Excluir",
            m.id,
            [["motivo", "Motivo"]],
            {},
            hint(
              "Retira " +
                m.nome +
                " do catálogo de fabricação se estiver sem vínculos. O registro de material e o histórico são preservados.",
            ),
          ) +
          "</details>",
      ]),
    ) +
    (!catalogo.length
      ? hint("Cadastre um produto ou marque Fabricar internamente em Materiais.")
      : "") +
    "<h2>Unidades fabricadas e expedição</h2>" +
    (all(s.series).length
      ? seriesFabricadas()
      : hint("As séries aparecem aqui após a aprovação da qualidade."))
  );
}
function previsoesSalvas() {
  const lista = all(s.previsoes).reverse();
  return (
    title(
      "Previsões salvas",
      g.prever ? button("Fazer previsão", () => previsao(), "primary") : "",
    ) +
    (lista.length
      ? lista
          .map((p) => {
            const o = p.ordens[0],
              op = s.ordens[p.op];
            return (
              '<section class="salva" data-previsao="' + esc(p.id) + '"><div class="top"><div><b>Previsão ' +
              p.id +
              " • " +
              esc(s.itens[o.produto].nome) +
              " × " +
              o.quantidade +
              "</b>" +
              hint(
                p.autor +
                  " • " +
                  new Date(p.em).toLocaleString("pt-BR") +
                  " • Prazo " +
                  date(o.prazo) + " • " + nomeFinalidade(o),
              ) +
              "</div>" +
              (p.op
                ? (op ? tag("Convertida • " + op.status) + ordemLink(op) : tag("Convertida • OP-" + p.op))
                : g.confirmar
                  ? button(
                      "Usar previsão",
                      async () => {
                        await load();
                        const salva = s.previsoes[p.id];
                        if (!salva) throw Error("Previsão excluída. Atualize o painel.");
                        if (salva.op) return go("Ordens", salva.op);
                        previsao(o.quantidade, o.produto, salva);
                      },
                      "primary",
                    )
                  : "") +
              (g.excluirPrevisao && !p.op ? button("Excluir previsão", () =>
                modal("Excluir previsão " + p.id,
                  "<p>Confirma a exclusão desta previsão salva? Nenhuma ordem ou saldo de estoque será alterado. O histórico será preservado.</p>" +
                  fields([["motivo", "Justificativa da exclusão"]]),
                  b => execute("excluirPrevisao", { id: p.id, ...b }), "Confirmar exclusão"),
                "danger") : "") +
              "</div><details><summary>Ver previsão original</summary>" +
              resumo(p) +
              "</details></section>"
            );
          })
          .join("")
      : hint("Nenhuma previsão salva."))
  );
}
function seriesFabricadas() {
  return table(
    "Série|Produto|Origem|Localização|Custo|Situação|Expedição",
    all(s.series)
      .reverse()
      .map((x) => [
        esc(x.serie),
        item(x.item),
        ordemLink(s.ordens[x.op]),
        esc(x.local),
        cash(x.valor),
        x.componente
          ? "Componente vinculado"
          : x.saiu
            ? "Entregue"
            : x.reservada
              ? "Reservada • " + esc(x.pedido)
              : "Disponível",
        x.saiu
          ? link(x.saiu.comprovante)
          : x.componente
            ? ""
            : action("expedir", "Expedir", x.id, [
                ["retirada", "Retirado por"],
                ["destino", "Destino", "text", x.cliente],
                file("Comprovante assinado"),
              ]),
      ]),
  );
}
function financeiro() {
  return (
    title("Financeiro industrial") +
    search() +
    table(
      "Tipo|Documento|Pessoa|Vencimento|Total|Saldo|Ação",
      all(s.titulos)
        .reverse()
        .map((t) => [
          t.tipo === "contas_pagar" ? "Pagar" : "Receber",
          link(t.arquivo, t.numero),
          esc(t.pessoa),
          date(t.data),
          cash(t.total),
          cash(t.total - t.pago),
          g[t.tipo] && t.total > t.pago
            ? action(
                "baixa",
                "Baixar",
                t.id,
                [
                  ["valor", "Valor (R$)", "text", (t.total - t.pago) / 100],
                  ["data", "Data", "date", today()],
                  ["conta", "Conta financeira"],
                  file("Comprovante", true),
                ],
                { rev: t.versao },
              )
            : esc(t.situacao),
        ]),
    )
  );
}
function botaoConsumoGas(cilindro) {
  if (!g.prever || cilindro.origemEvaporador !== 3 || !cilindro.ficha) return "";
  const m = all(s.itens).find((item) => item.origemEvaporador === 8);
  if (!m || !cilindro.ficha.linhas.some((l) => l.item === m.id)) return "";
  const gas = cilindro.ficha.gas;
  const ajustar = () =>
    modal(
      "Argônio por cilindro",
      hint(
        "Use a vazão medida e o tempo efetivo com o gás aberto. A alteração vale para novas ordens.",
      ) +
        fields([
          ["vazao", "Vazão (L/min)", "text", gas?.vazao ?? 12],
          ["minutos", "Tempo com fluxo (min)", "text", gas?.minutos ?? 20],
        ]) +
        '<p id="resultadoGas"></p>',
      (b) => execute("gas", { ...b, id: cilindro.id }),
      "Atualizar ficha",
    );
  const gasModal = () => {
    ajustar();
    const a = $("[name=vazao]"),
      b = $("[name=minutos]");
    a.oninput = b.oninput = () => {
      const litros = Number(a.value.replace(",", ".")) * Number(b.value.replace(",", "."));
      $("#resultadoGas").textContent = Number.isFinite(litros)
        ? litros.toLocaleString("pt-BR") + " L por cilindro • " + cash(litros * m.custo)
        : "Confira os valores";
    };
    a.oninput();
  };
  return button("Ajustar consumo", gasModal);
}

function entradaRapida() {
  if (!g.entrada) return;
  modal("Entrada rápida", fields([["item", "Material", pick()]]), (b) => {
    const m = s.itens[b.item];
    if (!m) throw Error("Selecione um material.");
    modal("Entrada • " + m.nome,
      hint("Entrada de saldo inicial ou avulsa. Para pedidos de compra, use Receber em Compras.") +
      fields([
        ["documento", "Referência única da entrada"],
        ["caixas", "Embalagens", "text", "1"],
        ["avulsas", "Unidades avulsas", "text", "0"],
        ["valor", "Valor total (R$)"],
        ["lote", "Lote", "text", "", true],
      ]),
      (data) => execute("entrada", {id:m.id, ...data})
    );
  }, "Continuar");
}
function cancelarDashboard(o) {
  if (!g.cancelar || o.os || o.pai || !aberta(o)) return;
  modal("Cancelar planejamento • " + ord(o),
    fields([["motivo", "Justificativa"]]),
    (b) => execute("cancelar", {id:o.id,...b})
  );
}
function excluirOrdemDashboard(o) {
  if (!g.excluirOrdem || o.os || o.pai) return;
  if (o.status === "Concluída") {
    modal("Excluir ordem concluída • " + ord(o),
      "<p>Esta ordem possui " + esc(o.prontas) + " unidade(s) concluída(s). A exclusão é somente da listagem: os produtos, materiais consumidos, custos e registros históricos permanecem intactos.</p>" +
      fields([["motivo", "Justificativa da exclusão"]]),
      b => execute("excluirOrdem", {id:o.id, motivo:b.motivo, tratamento:"arquivar"}), "Confirmar exclusão");
    return;
  }
  const grupo = [], ids = new Set();
  function visitar(x) {
    if (ids.has(x.id)) return;
    ids.add(x.id); grupo.push(x);
    all(s.ordens).filter(y => y.pai === x.id).forEach(visitar);
  }
  visitar(o);
  const rows = grupo.flatMap(x => (x.linhas || []).filter(l => l.usado > 0).map(l => [
    esc(ord(x)), item(l.item), esc(n(l.usado) + " " + (s.itens[l.item]?.unidade || "")), cash(l.gasto)
  ]));
  const total = grupo.reduce((a,x) => a + (x.linhas || []).reduce((b,l) => b + (l.gasto || 0),0),0);
  modal("Excluir ordem de produção • " + ord(o),
    "<p>Os registros serão preservados para auditoria. As reservas serão liberadas e as solicitações de compra ainda não comprometidas serão canceladas.</p>" +
    "<h3>Materiais utilizados</h3>" + (rows.length ? table("Ordem|Material|Quantidade|Valor",rows) + "<p><strong>Total: " + cash(total) + "</strong></p>" : "<p>Nenhum material consumido.</p>") +
    (grupo.length > 1 ? "<h3>Ordens vinculadas</h3><p>" + grupo.slice(1).map(x => esc(ord(x) + " — " + x.status)).join("<br>") + "</p>" : "") +
    fields([
      ["tratamento", "Tratamento dos materiais", [["","Selecione"],["estornar","Estornar materiais ao estoque"],["manter","Manter materiais consumidos"]]],
      ...(grupo.length > 1 ? [["vinculadas","Excluir também as ordens vinculadas", [["","Selecione"],["sim","Sim, excluir todo o conjunto"]]]] : []),
      ["motivo", "Justificativa da exclusão"]
    ]) +
    "<p>Escolha estornar somente se TODOS os materiais pendentes foram fisicamente devolvidos. Para devolução parcial ou cortes, use a devolução específica antes de excluir mantendo o consumo restante. Ordens com produtos prontos ou compromissos financeiros permanecem protegidas.</p>",
    (b) => execute("excluirOrdem", {id:o.id,...b}), "Confirmar exclusão");
}
const dashboard = createDashboard({esc,n,date,today,ord,go,load,guard,modal,previsao,entradaRapida,consultarSaldo,cancelar:cancelarDashboard,excluirOrdem:excluirOrdemDashboard,isDetail:()=>!!detail,contextoEstoque,contextoCompras});

const execution = createExecution({ api, execute, guard, modal, inspecionar });

function render() {
  execution.dispose();
  actions = [];
  const tabs = {
    Ordens: ordens,
    Materiais: estoque,
    Fichas: fichas,
    Previsões: previsoesSalvas,
    Compras: compras,
    Produtos: produtos,
    Financeiro: financeiro,
  };
  if (g.admin)
    tabs.Histórico = () =>
      title("Últimos lançamentos") +
      table(
        "Data|Usuário|Operação|Referência",
        s.eventos.map((x) => [
          esc(new Date(x.criado).toLocaleString("pt-BR")),
          esc(x.nome),
          esc(x.acao),
          esc(x.referencia),
        ]),
      );
  if(contextoEstoque)for(const key of Object.keys(tabs))if(!["Materiais","Compras","Histórico"].includes(key))delete tabs[key];
  if (!Object.hasOwn(tabs, page)) page = contextoEstoque?"Materiais":"Ordens";
  dashboard.render(s,g,page,detail,filter,()=>{ app.innerHTML = tabs[page](); });
  if (page === "Ordens" && detail && s.ordens[detail] && !s.ordens[detail].os) {
    execution.mount($("#op-execution-root"), s.ordens[detail], g, s.agora);
  }
  if ($("#search")) {
    const aplicar = (v) => app.querySelectorAll("tbody tr").forEach(r=>r.hidden=!r.textContent.toLocaleLowerCase("pt-BR").includes(v.toLocaleLowerCase("pt-BR")));
    $("#search").oninput = e => { if(page==="Materiais") buscaMateriais=e.target.value; aplicar(e.target.value); };
    if(page==="Materiais") aplicar(buscaMateriais);
  }
  if(page==="Materiais"){
    $("#filtroCategoria").onchange=e=>categoriaFiltro(e.target.value);
    $("#filtroSubcategoria").onchange=e=>categoriaFiltro(filtroCategoria,e.target.value);
  }
}
guard(async () => {
  await load();
  const p = new URLSearchParams(location.search);
  if(contextoEstoque)return;
  if (p.get("os")) {
    const o = all(s.ordens)
      .reverse()
      .find((o) => o.os == p.get("os"));
    if (o) go("Ordens", o.id);
    else $("#notice").textContent = "Nenhum orçamento com reserva para esta OS.";
  }
  if (p.get("pedido") && g.prever) previsao();
});

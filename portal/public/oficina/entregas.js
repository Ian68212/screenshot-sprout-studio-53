import { api, btn, campo, el, fecha, link, modal, raiz } from "./ui.js";

import { declaracao, descricao } from "./termo-retirada.js";
export function comprovantes(parent, o) {
  for (const c of o.comprovantes || []) {
    const a = link("Ver comprovante de retirada · " + c.coletor, raiz + "/ordens/" + o.id + "/entregas/" + c.protocolo);
    a.target = "_blank"; a.rel = "noopener";
    parent.append(a);
  }
}
export async function retirar(o, atualizar, motivoInicial) {
  const rows = await api("/entregas/pendentes");
  if (!rows.some(r => r.id == o.id)) throw Error("Esta OS já saiu da fila de coleta.");
  const m = modal("Registrar retirada de equipamentos");
  const coletor = campo(m, "Nome do motorista ou responsável pela retirada");
  coletor.maxLength = 180;
  const cpf = campo(m,"CPF de quem retira");
  cpf.inputMode = "numeric"; cpf.maxLength = 14;
  m.append(el("h3","Máquinas aguardando coleta"));
  const escolhas = rows.map(r => {
    const box = campo(m, descricao(r), "checkbox");
    box.checked = r.id == o.id;
    return { box, r };
  });
  const motivo = campo(m,"Motivo para as ordens entregues sem nota fiscal","area",motivoInicial);
  motivo.maxLength = 500;
  const protocolo = crypto.randomUUID();
  m.append(el("h3","Termo de retirada"));
  const texto = el("p"), lista = el("ul"), tela = el("canvas");
  tela.width = 640; tela.height = 180;
  tela.setAttribute("aria-label","Assinatura de quem retira");
  tela.style.cssText = "display:block;width:100%;height:auto;background:white;border:1px solid #91a9b5;border-radius:5px;touch-action:none;cursor:crosshair";
  const ctx = tela.getContext("2d");
  ctx.lineWidth = 2.5; ctx.lineCap = "round"; ctx.strokeStyle = "#152d44";
  let tracos = [], ponteiro = null;
  function limpar() {
    ponteiro = null; tracos = []; ctx.clearRect(0,0,tela.width,tela.height);
  }
  const selecionados = () => escolhas.filter(v=>v.box.checked).map(v=>v.r);
  function atualizarTermo() {
    limpar();
    texto.textContent = declaracao(coletor.value.trim() || "________________",cpf.value || "______________");
    lista.replaceChildren(...selecionados().map(item=>el("li",descricao(item))));
  }
  for (const e of [cpf,coletor,...escolhas.map(v=>v.box)]) e.addEventListener("input",atualizarTermo);
  atualizarTermo();
  function ponto(e) {
    const r=tela.getBoundingClientRect();
    return [Math.max(0,Math.min(640,Math.round((e.clientX-r.left)*640/r.width))),
      Math.max(0,Math.min(180,Math.round((e.clientY-r.top)*180/r.height)))];
  }
  tela.onpointerdown = e => {
    if (ponteiro !== null || e.button !== 0) return;
    tela.setPointerCapture(e.pointerId); ponteiro = e.pointerId; tracos.push([ponto(e)]);
  };
  tela.onpointermove = e => {
    if (ponteiro !== e.pointerId) return;
    const linha=tracos.at(-1), anterior=linha.at(-1), atual=ponto(e);
    if (atual[0]===anterior[0] && atual[1]===anterior[1]) return;
    linha.push(atual); ctx.beginPath(); ctx.moveTo(...anterior); ctx.lineTo(...atual); ctx.stroke();
  };
  tela.onlostpointercapture = () => { ponteiro = null; };
  m.append(texto,lista,el("p","Assine abaixo com o dedo, a caneta ou o mouse."),tela,btn("Limpar assinatura",limpar));
  const motorista = campo(m,"Foto de quem retira (opcional)","file");
  motorista.accept = "image/jpeg,image/png,image/webp";
  m.append(btn("Confirmar entrega",async () => {
    const itens = selecionados().map(({id,versao})=>({id,versao}));
    const assinatura = tracos.filter(l=>l.length>1);
    if (!coletor.value.trim() || cpf.value.replace(/\D/g,"").length!==11 || !itens.length || !assinatura.length)
      throw Error("Informe nome e CPF, selecione os equipamentos e assine o termo.");
    const form = new FormData();
    for (const [k,v] of Object.entries({ chave:protocolo, coletor:coletor.value.trim(), cpf:cpf.value,
      assinatura:JSON.stringify(assinatura), motivo:motivo.value, itens:JSON.stringify(itens) })) form.append(k,v);
    if (motorista.files[0]) form.append("motorista",motorista.files[0]);
    await api("/entregas",form);
    fecha(); await atualizar(itens.some(v=>v.id == o.id) ? o.id : itens[0].id);
  },true));
}

import { api, btn, campo, el, fecha, link, modal, raiz } from "./ui.js";

const numero = id => "OS RX-" + String(id).padStart(6,"0");
function termo(doc, coletor, maquinas, protocolo) {
  doc.title = "Termo de retirada de equipamentos";
  const node = (tag, text) => { const e = doc.createElement(tag); e.textContent = text; return e; };
  const style = node("style", "@page{size:A4;margin:16mm}body{font:14px Arial,sans-serif;color:#162d40}h1{border-bottom:3px solid #ee8123;padding-bottom:12px}table{border-collapse:collapse;width:100%;margin:20px 0}th,td{border:1px solid #b8c7ce;padding:7px;text-align:left;overflow-wrap:anywhere}tr{break-inside:avoid}section{break-inside:avoid;margin-top:42px}small{color:#465769}");
  doc.head.append(style);
  doc.body.append(node("b","RODRINOX PRO"), node("h1","Termo de retirada de equipamentos"),
    node("small","Protocolo " + protocolo), node("p","Eu, " + coletor + ", confirmo que retiro da Rodrinox Pro os equipamentos relacionados abaixo."));
  const table = doc.createElement("table"), head = table.createTHead().insertRow(), body = table.createTBody();
  for (const col of ["Ordem de serviço","Equipamento","Plaqueta","Nº de série","Cliente"]) head.append(node("th",col));
  for (const m of maquinas) {
    const row = body.insertRow();
    for (const v of [numero(m.id),m.tipo,m.plaqueta,m.serie,m.cliente]) row.insertCell().textContent = v || "—";
  }
  const sec = node("section","");
  sec.append(node("p","Data e hora da retirada: ____/____/________  às  ____:____"),
    node("p","Assinatura: __________________________________________"),node("p",coletor));
  doc.body.append(table,sec);
}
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
  m.append(el("h3","Máquinas aguardando coleta"));
  const escolhas = rows.map(r => {
    const box = campo(m, [numero(r.id),r.tipo,r.plaqueta,r.cliente].filter(Boolean).join(" · "), "checkbox");
    box.checked = r.id == o.id;
    return { box, r };
  });
  const motivo = campo(m,"Motivo para as ordens entregues sem nota fiscal","area",motivoInicial);
  motivo.maxLength = 500;
  const protocolo = crypto.randomUUID();
  m.append(btn("Imprimir termo para assinatura", () => {
    const selecionadas = escolhas.filter(v=>v.box.checked).map(v=>v.r);
    if (!selecionadas.length || !coletor.value.trim()) throw Error("Informe quem está retirando e selecione as máquinas.");
    const w = window.open("", "_blank");
    if (!w) throw Error("Permita abrir o termo em outra janela para imprimir.");
    w.opener = null;
    termo(w.document, coletor.value.trim(), selecionadas, protocolo);
    w.focus(); w.print();
  }));
  const assinado = campo(m,"Fotos do termo assinado, em ordem (até 6 páginas)","file");
  assinado.multiple = true;
  const motorista = campo(m,"Foto do motorista ou responsável pela retirada","file");
  for (const f of [assinado,motorista]) f.accept = "image/jpeg,image/png,image/webp";
  motorista.setAttribute("capture","environment");
  function limparTermo() { assinado.value = ""; }
  coletor.addEventListener("input",limparTermo);
  for (const {box} of escolhas) box.addEventListener("change",limparTermo);
  m.append(btn("Confirmar entrega das máquinas selecionadas", async () => {
    const itens = escolhas.filter(v=>v.box.checked).map(({r})=>({ id:r.id, versao:r.versao }));
    if (!itens.length || !coletor.value.trim() || !assinado.files.length || !motorista.files.length)
      throw Error("Selecione as máquinas, informe o nome e anexe o termo assinado e a foto de quem retirou.");
    const form = new FormData();
    for (const [k,v] of Object.entries({ chave:protocolo, coletor:coletor.value.trim(), motivo:motivo.value, itens:JSON.stringify(itens) })) form.append(k,v);
    for (const f of assinado.files) form.append("assinado",f);
    form.append("motorista",motorista.files[0]);
    await api("/entregas",form);
    fecha(); await atualizar(itens.some(v=>v.id == o.id) ? o.id : itens[0].id);
  },true));
}

export const raiz = "/colaborador/api/oficina",
  el = (t, s, c) => {
    const e = document.createElement(t);
    if (s != null) e.textContent = s;
    if (c) e.className = c;
    return e;
  };
export const moeda = (n) =>
  n == null
    ? "Custo a avaliar"
    : (Number(n) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const aviso = (s) => {
  document.querySelector("#aviso").textContent = s;
};
export function btn(s, fn, principal = false) {
  const b = el("button", s, principal ? "principal" : "");
  b.type = "button";
  b.onclick = async () => {
    b.disabled = true;
    try {
      aviso("");
      await fn();
    } catch (e) {
      aviso(e.message);
      const m = document.querySelector("dialog[open] .erro");
      if (m) m.textContent = e.message;
    } finally {
      b.disabled = false;
    }
  };
  return b;
}
export function link(s, url) {
  const a = el("a", s);
  a.href = url;
  return a;
}
export async function api(path, body) {
  const form = body instanceof FormData;
  const r = await fetch(raiz + path, {
    method: body == null ? "GET" : "POST",
    credentials: "same-origin",
    cache: "no-store",
    headers: {
      "X-Portal": "1",
      ...(body != null && !form ? { "Content-Type": "application/json" } : {}),
    },
    body: body == null ? undefined : form ? body : JSON.stringify(body),
  });
  if (!r.ok) {
    const d = await r.json().catch(() => ({}));
    throw Error(
      d.erro ||
        (r.status === 401
          ? "Entre no portal para continuar."
          : "Falha na operação (" + r.status + ")."),
    );
  }
  return r.json();
}
export function campo(p, s, t = "text", v = "") {
  const l = el("label", s),
    e = el(t === "area" ? "textarea" : t === "selecao" ? "select" : "input");
  if (e.tagName === "INPUT") e.type = t;
  e.value = v ?? "";
  l.append(e);
  p.append(l);
  return e;
}
export function sel(p, s, opts, v = "") {
  const e = campo(p, s, "selecao");
  for (const opt of opts) {
    const [k, val] = Array.isArray(opt) ? opt : [opt, opt];
    e.add(new Option(val, k));
  }
  if (v !== "" && v != null) e.value = v;
  return e;
}
export function bloco(p, t, aberto = false) {
  const d = el("details"),
    s = el("summary", t);
  d.open = aberto;
  d.append(s);
  p.append(d);
  return d;
}
export function sec(p, t) {
  const s = el("section");
  s.append(el("h2", t));
  p.append(s);
  return s;
}
export function modal(t) {
  const d = document.querySelector("#modal"),
    c = document.querySelector("#conteudo");
  c.replaceChildren(el("h2", t), el("p", "", "erro"));
  if (!d.open) d.showModal();
  return c;
}
export function tabela(p, cols, rows) {
  const div = el("div", null, "tabela"),
    t = el("table"),
    h = t.createTHead().insertRow();
  for (const c of cols) h.append(el("th", c));
  const body = t.createTBody();
  for (const row of rows) {
    const tr = body.insertRow();
    for (const x of row) {
      const td = tr.insertCell();
      if (x instanceof Node) td.append(x);
      else td.textContent = x ?? "—";
    }
  }
  div.append(t);
  p.append(div);
  return t;
}
export const fecha = () => document.querySelector("#modal").close();
export const acao = (id, k, b) =>
  api("/ordens/" + id + "/" + k, { chave: crypto.randomUUID(), ...b });

const base = "https://developers.hostinger.com/api/mail/v1/";
const indisponivel = "Não foi possível comunicar com o serviço de e-mail neste momento.";

export class ErroCaixa extends Error {
  constructor(message = indisponivel, status = 503) {
    super(message);
    this.status = status;
  }
}

export const senhaCorporativaValida = s => typeof s === "string" && [...s].length >= 12 &&
  [...s].length <= 50 && /[A-Z]/.test(s) && /[a-z]/.test(s) && /[0-9]/.test(s) && /[^\p{L}\p{N}\s]/u.test(s);

export function apiCaixas(token = process.env.HOSTINGER_API_TOKEN, enviar = fetch) {
  async function request(path, senha) {
    if (!token) throw new ErroCaixa();
    const mudar = senha !== undefined;
    const incerto = "O serviço de e-mail não confirmou o resultado. Verifique o acesso com a nova senha antes de tentar outra alteração.";
    let response;
    try {
      response = await enviar(base + path, {
        method: mudar ? "PATCH" : "GET", redirect: "error", signal: AbortSignal.timeout(8000),
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: mudar ? JSON.stringify({ password: senha }) : undefined
      });
      if (response.status === 200) {
        const data = await response.json();
        if (mudar && typeof data?.message !== "string") throw Error();
        return data;
      }
    } catch { throw new ErroCaixa(mudar ? incerto : indisponivel); }
    if (mudar && response.status === 422) throw new ErroCaixa("O serviço de e-mail recusou a nova senha. Escolha outra senha.", 400);
    throw new ErroCaixa(mudar && response.status >= 500 ? incerto : indisponivel);
  }

  async function listar(path, filtros) {
    const itens = [];
    for (let page = 1; page <= 100; page++) {
      const query = new URLSearchParams({ ...filtros, page: String(page) });
      const {data, meta} = await request(path + "?" + query);
      if (!Array.isArray(data) || meta?.current_page !== page || !Number.isSafeInteger(meta.total) ||
          !Number.isSafeInteger(meta.per_page) || meta.per_page < 1 || meta.total < 0) throw new ErroCaixa();
      itens.push(...data);
      if (page * meta.per_page >= meta.total) return itens;
    }
    throw new ErroCaixa();
  }
  return {
    async localizar(email) {
      const domain = email.split("@")[1];
      const orders = await listar("orders", { domain });
      const ids = [];
      for (const order of orders) {
        if (order.domain?.name?.toLowerCase() !== domain || order.status !== "active") continue;
        if (!order.id || typeof order.id !== "string") throw new ErroCaixa();
        const boxes = await listar("orders/" + encodeURIComponent(order.id) + "/mailboxes", { search: email });
        for (const box of boxes) if (box.address?.toLowerCase() === email && box.status === "active") ids.push(box.id);
      }
      if (ids.length !== 1 || typeof ids[0] !== "string" || !ids[0]) throw new ErroCaixa("Não foi possível identificar sua caixa corporativa. Procure o administrador.", 409);
      return ids[0];
    },
    alterar(id, senha) { return request("mailboxes/" + encodeURIComponent(id) + "/password", senha); }
  };
}

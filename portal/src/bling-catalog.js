export function normalizeCpf(value) {
  if (typeof value !== "string" || !/^[0-9.\- ]{11,20}$/.test(value)) return null;
  const digits = value.replace(/\D/g, "");
  if (digits.length !== 11 || /^(\d)\1{10}$/.test(digits)) return null;
  for (let length = 9; length <= 10; length++) {
    let sum = 0;
    for (let i = 0; i < length; i++) sum += Number(digits[i]) * (length + 1 - i);
    if (((sum * 10) % 11) % 10 !== Number(digits[length])) return null;
  }
  return digits;
}

export function normalizeCnpj(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9.\/\- ]{14,22}$/.test(value)) return null;
  const code = value.toUpperCase().replace(/[.\/\- ]/g, "");
  if (!/^[A-Z0-9]{12}\d{2}$/.test(code) || /^(\d)\1{13}$/.test(code)) return null;
  for (let length = 12; length <= 13; length++) {
    let sum = 0;
    for (let i = 0; i < length; i++) sum += (code.charCodeAt(i) - 48) * (2 + (length - 1 - i) % 8);
    const remainder = sum % 11;
    if ((remainder < 2 ? 0 : 11 - remainder) !== Number(code[length])) return null;
  }
  return code;
}

const contactAfterCreation = ["nome", "fantasia", "email", "telefone", "celular", "situacao"];

export function contactPayload(body, create = false) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const fields = create ? [...contactAfterCreation, "tipo", "numeroDocumento"] : contactAfterCreation;
  if (!Object.keys(body).length || Object.keys(body).some(key => !fields.includes(key))) return null;
  const payload = {};
  for (const [key, value] of Object.entries(body)) {
    if (typeof value !== "string" || value.length > 250) return null;
    payload[key] = value.trim();
  }
  if (("nome" in payload && !payload.nome) || (payload.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email)) ||
      ("situacao" in payload && !["A", "I"].includes(payload.situacao))) return null;
  if (!create) return payload;
  const document = payload.tipo === "F" ? normalizeCpf(payload.numeroDocumento) :
    payload.tipo === "J" ? normalizeCnpj(payload.numeroDocumento) : null;
  if (!payload.nome || !document) return null;
  return { ...payload, numeroDocumento: document, situacao: payload.situacao ?? "A" };
}

export function productPayload(body, create = false) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const fields = {
    nome: 120, unidade: 12, descricaoCurta: 500, preco: null, situacao: 1,
    ...(!create ? { categoria: null } : {}),
    ...(create ? { codigo: 60, tipo: 1 } : {}),
  };
  const payload = {};
  const entries = Object.entries(body);
  if (!entries.length) return null;
  for (const [key, value] of entries) {
    if (!Object.hasOwn(fields, key)) return null;
    if (key === "categoria") {
      if (!value || !Number.isSafeInteger(value.id) || value.id <= 0 || Object.keys(value).length !== 1) return null;
      payload.categoria = { id: value.id };
    } else if (key === "preco") {
      if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 999999999) return null;
      payload[key] = value;
    } else {
      if (typeof value !== "string" || value.trim().length > fields[key]) return null;
      payload[key] = value.trim();
    }
  }
  if (("nome" in payload && !payload.nome) || ("situacao" in payload && !["A", "I"].includes(payload.situacao))) return null;
  if (!create) return payload;
  if (!payload.nome || !/^[0-9A-Za-z_.\/-]+$/.test(payload.codigo ?? "") || !["P", "S"].includes(payload.tipo)) return null;
  return { ...payload, formato: "S", situacao: payload.situacao ?? "A" };
}

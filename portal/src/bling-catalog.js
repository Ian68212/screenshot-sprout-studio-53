import { isBlingDate } from "./bling-finance.js";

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

export const brazilianStates = "AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SE SP TO".split(" ");
const contactAfterCreation = ["nome", "fantasia", "email", "telefone", "celular", "situacao"];
const extraContactTexts = { codigo: 60, ie: 40, rg: 40, emailNotaFiscal: 250, informacoesContato: 250, observacoes: 3000 };
const contactValues = ["tipo", "numeroDocumento", "indicadorIe", "endereco", "dadosAdicionais", "tiposContato"];
const plain = value => value && typeof value === "object" && !Array.isArray(value);
const emailFormat = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const addressLengths = { cep: 9, uf: 2, municipio: 100, bairro: 100, endereco: 160, numero: 30, complemento: 160 };

function contactAddress(value) {
  if (!plain(value) || Object.keys(value).length !== 1 || !plain(value.geral)) return null;
  const geral = {};
  for (const [field, text] of Object.entries(value.geral)) {
    if (!Object.hasOwn(addressLengths, field) || typeof text !== "string" || text.trim().length > addressLengths[field]) return null;
    if (text.trim()) geral[field] = text.trim();
  }
  if (geral.cep && !/^\d{5}-?\d{3}$/.test(geral.cep)) return null;
  if (geral.uf && !brazilianStates.includes(geral.uf)) return null;
  if (geral.cep) geral.cep = geral.cep.replace("-", "");
  return { geral };
}

export function contactPayload(body, create = false) {
  if (!plain(body)) return null;
  const fields = create ? [...contactAfterCreation, ...Object.keys(extraContactTexts), ...contactValues] : contactAfterCreation;
  if (!Object.keys(body).length || Object.keys(body).some(key => !fields.includes(key))) return null;
  const payload = {};
  for (const [key, value] of Object.entries(body)) {
    if (key === "indicadorIe") {
      if (![1, 2, 9].includes(value)) return null;
      payload[key] = value;
    } else if (key === "endereco") {
      const address = contactAddress(value);
      if (!address) return null;
      if (Object.keys(address.geral).length) payload[key] = address;
    } else if (key === "dadosAdicionais") {
      if (!plain(value) || Object.keys(value).length !== 1 || !isBlingDate(value.dataNascimento)) return null;
      payload[key] = { dataNascimento: value.dataNascimento };
    } else if (key === "tiposContato") {
      if (!Array.isArray(value) || value.length > 25 || value.some(row => !plain(row) || Object.keys(row).length !== 1 ||
          !Number.isSafeInteger(row.id) || row.id <= 0)) return null;
      payload[key] = [...new Set(value.map(row => row.id))].map(id => ({ id }));
    } else {
      if (typeof value !== "string" || value.length > (extraContactTexts[key] ?? 250)) return null;
      payload[key] = value.trim();
    }
  }
  const situations = create ? ["A", "I", "S"] : ["A", "I"];
  if (("nome" in payload && !payload.nome) || [payload.email, payload.emailNotaFiscal].some(mail => mail && !emailFormat.test(mail)) ||
      ("situacao" in payload && !situations.includes(payload.situacao)) || (payload.indicadorIe === 1 && !payload.ie)) return null;
  if (!create) return payload;
  const document = payload.tipo === "F" ? normalizeCpf(payload.numeroDocumento) :
    payload.tipo === "J" ? normalizeCnpj(payload.numeroDocumento) : null;
  if (!payload.nome || !document || (payload.dadosAdicionais && payload.tipo !== "F")) return null;
  if (payload.observacoes) {
    payload.informacoesContato = [payload.informacoesContato, "Observações\n" + payload.observacoes].filter(Boolean).join("\n\n");
  }
  delete payload.observacoes;
  return { ...payload, numeroDocumento: document, situacao: payload.situacao ?? "A" };
}

export async function cepAddress(cep, request = fetch) {
  if (!/^\d{8}$/.test(cep)) throw new RangeError("CEP inválido");
  const response = await request("https://viacep.com.br/ws/" + cep + "/json/", {
    headers: { Accept: "application/json" }, signal: AbortSignal.timeout(5000), redirect: "error",
  });
  if (!response.ok) throw Error("Consulta de CEP indisponível");
  const row = await response.json();
  if (row?.erro === true || row?.erro === "true") return null;
  if (!brazilianStates.includes(row?.uf) || typeof row.localidade !== "string" || !row.localidade) throw Error("Endereço incompleto");
  return {
    uf: row.uf, municipio: row.localidade.slice(0, addressLengths.municipio),
    bairro: typeof row.bairro === "string" ? row.bairro.slice(0, addressLengths.bairro) : "",
    endereco: typeof row.logradouro === "string" ? row.logradouro.slice(0, addressLengths.endereco) : "",
  };
}

const productTexts = {
  nome: 120, codigo: 60, unidade: 12, descricaoCurta: 500, situacao: 1, tipo: 1,
  marca: 120, tipoProducao: 1, dataValidade: 10, gtin: 14, gtinEmbalagem: 14,
  descricaoComplementar: 5000, observacoes: 5000,
};
const productNumbers = new Set(["preco", "pesoLiquido", "pesoBruto", "volumes", "itensPorCaixa"]);

const stockFields = {minimo:"number", maximo:"number", crossDocking:"integer", localizacao:"text"};
const taxFields = {
  origem:"origin", ncm:"text", cest:"text", spedTipoItem:"text", nFCI:"text", codigoListaServicos:"text",
  codigoItem:"text", percentualTributos:"number", valorBaseStRetencao:"number", valorStRetencao:"number",
  valorICMSSubstituto:"number", codigoExcecaoTipi:"text", classeEnquadramentoIpi:"text", valorIpiFixo:"number",
  codigoSeloIpi:"text", valorPisFixo:"number", valorCofinsFixo:"number", codigoANP:"text", descricaoANP:"text",
  percentualGLP:"number", percentualGasNacional:"number", percentualGasImportado:"number", valorPartida:"number",
  dadosAdicionais:"text", grupoProduto:"reference"
};
function validGroup(value, schema) {
  if (!value || typeof value !== "object" || Array.isArray(value) || !Object.keys(value).length) return false;
  return Object.entries(value).every(([key,v]) => {
    if (!Object.hasOwn(schema,key)) return false;
    switch (schema[key]) {
      case "reference": return v && Number.isSafeInteger(v.id) && v.id > 0 && Object.keys(v).length === 1;
      case "text": return typeof v === "string" && v.length <= (key === "dadosAdicionais" ? 5000 : 255);
      case "origin": return Number.isInteger(v) && v >= 0 && v <= 8;
      case "integer": return Number.isSafeInteger(v) && v >= 0 && v <= 999999999;
      default: return Number.isFinite(v) && v >= 0 && v <= 999999999;
    }
  });
}
export function productPayload(body, create = false) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const payload = {};
  const entries = Object.entries(body);
  if (!entries.length) return null;
  for (const [key, value] of entries) {
    if (key === "estoque" || key === "tributacao") {
      if (!validGroup(value, key === "estoque" ? stockFields : taxFields)) return null;
      payload[key] = value;
    } else if (key === "dimensoes") {
      if (!value || typeof value !== "object" || Array.isArray(value) || !Object.keys(value).length) return null;
      for (const [name, size] of Object.entries(value)) {
        if (name === "unidadeMedida" ? ![0, 1, 2].includes(size) :
            !["largura", "altura", "profundidade"].includes(name) || !Number.isFinite(size) || size < 0 || size > 999999999) return null;
      }
      payload.dimensoes = { ...value };
    } else if (key === "categoria") {
      if (create || !value || !Number.isSafeInteger(value.id) || value.id <= 0 || Object.keys(value).length !== 1) return null;
      payload.categoria = { id: value.id };
    } else if (productNumbers.has(key)) {
      if (!Number.isFinite(value) || value < 0 || value > 999999999 || (key === "volumes" && !Number.isInteger(value))) return null;
      payload[key] = value;
    } else if (key === "condicao" || key === "freteGratis") {
      if (key === "condicao" ? ![0, 1, 2].includes(value) : typeof value !== "boolean") return null;
      payload[key] = value;
    } else {
      if (!Object.hasOwn(productTexts, key) || (!create && ["codigo", "tipo"].includes(key)) ||
          typeof value !== "string" || value.trim().length > productTexts[key]) return null;
      payload[key] = value.trim();
    }
  }
  if (("nome" in payload && !payload.nome) || ("situacao" in payload && !["A", "I"].includes(payload.situacao))) return null;
  if (("tipoProducao" in payload && !["P", "T"].includes(payload.tipoProducao)) ||
      ("dataValidade" in payload && payload.dataValidade !== "" && !isBlingDate(payload.dataValidade)) ||
      (payload.gtin && !/^(?:\d{8}|\d{12,14})$/.test(payload.gtin)) ||
      (payload.gtinEmbalagem && !/^(?:\d{8}|\d{12,13})$/.test(payload.gtinEmbalagem))) return null;
  if (!create) return payload;
  if (!payload.nome || !/^[0-9A-Za-z_.\/-]+$/.test(payload.codigo ?? "") || !["P", "S"].includes(payload.tipo)) return null;
  return { ...payload, formato: "S", situacao: payload.situacao ?? "A" };
}



export function fullContactPayload(body) {
  if (!plain(body)) return null;
  const {endereco={},dadosAdicionais={},financeiro={},vendedor,pessoasContato=[],orgaoEmissor,inscricaoMunicipal,...base}=body;
  if (!["F","J","E"].includes(base.tipo)) return null;
  let result;
  if(base.numeroDocumento && base.tipo!=="E")result=contactPayload(base,true);
  else {
    const {tipo,numeroDocumento,indicadorIe,codigo,ie,rg,emailNotaFiscal,tiposContato,...common}=base;
    result=contactPayload(common);
    if(!result?.nome || ![1,2,9].includes(indicadorIe) || (indicadorIe===1&&!ie) || (emailNotaFiscal&&!emailFormat.test(emailNotaFiscal)))return null;
    if(![codigo,ie,rg,emailNotaFiscal,numeroDocumento].every(v=>v==null||typeof v==="string"&&v.length<=250))return null;
    if(tiposContato && (!Array.isArray(tiposContato)||tiposContato.some(v=>!Number.isSafeInteger(v?.id)||v.id<1)))return null;
    Object.assign(result,{tipo,numeroDocumento,indicadorIe,codigo,ie,rg,emailNotaFiscal,tiposContato});
  }
  if(!result||!plain(endereco)||!plain(dadosAdicionais)||!plain(financeiro))return null;
  for(const [key,addr] of Object.entries(endereco)){
    if(!["geral","cobranca"].includes(key))return null;
    const parsed=contactAddress({geral:addr});if(!parsed)return null;
    (result.endereco??={})[key]=parsed.geral;
  }
  for(const [key,value] of Object.entries(dadosAdicionais)){
    if(!(key==="dataNascimento"&&isBlingDate(value)||key==="sexo"&&["M","F"].includes(value)||key==="naturalidade"&&typeof value==="string"&&value.length<=120))return null;
    (result.dadosAdicionais??={})[key]=value;
  }
  const ref=v=>plain(v)&&Number.isSafeInteger(v.id)&&v.id>0;
  if(vendedor){if(!ref(vendedor))return null;result.vendedor={id:vendedor.id}}
  for(const [key,value] of Object.entries(financeiro)){
    if(!(key==="limiteCredito"&&Number.isFinite(value)&&value>=0||key==="condicaoPagamento"&&typeof value==="string"&&value.length<=250||key==="categoria"&&ref(value)))return null;
    (result.financeiro??={})[key]=key==="categoria"?{id:value.id}:value;
  }
  for(const [key,value] of Object.entries({orgaoEmissor,inscricaoMunicipal})){
    if(value!==undefined){if(typeof value!=="string"||value.length>80)return null;result[key]=value}
  }
  if(!Array.isArray(pessoasContato)||pessoasContato.length>100||pessoasContato.some(p=>typeof p?.descricao!=="string"||!p.descricao.trim()||p.descricao.length>250||p.id!=null&&!ref(p)))return null;
  result.pessoasContato=pessoasContato.map(p=>({...p.id&&{id:p.id},descricao:p.descricao.trim()}));
  return result;
}

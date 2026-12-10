import { normalizeCnpj } from "../bling-catalog.js";
import { limite } from "../../public/oficina/campos-cliente.js";
import { falhar, texto } from "./base.js";
import { lerPlanilha } from "./unidades.js";

const cabecalho = (valor) =>
  valor.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase().replace(/\s+/g, " ").trim();

const mapa = {
  documento: ["CNPJ"],
  siglaRestaurante: ["SIGLA"],
  nome: ["NOME DO RESTAURANTE", "UNIDADE"],
  endereco: ["ENDERECO"],
  numero: ["NUMERO"],
  complemento: ["COMPLEMENTO"],
  bairro: ["BAIRRO"],
  cidade: ["CIDADE"],
  uf: ["ESTADO", "UF"],
  cep: ["CEP"],
  aberturaCia: ["DT ABERTURA CIA OP"],
  aberturaLoja: ["DT ABERTURA LOJA"],
  ie: ["INSCRICAO ESTADUAL", "IE"],
  tipoRestaurante: ["TIPO RESTAURANTE"],
  areaVenda: ["AREA DE VENDA"],
};
const documento = (valor) => {
  const limpo = String(valor || "").replace(/[.\/\s-]/g, "");
  return normalizeCnpj(/^\d{1,14}$/.test(limpo) ? limpo.padStart(14, "0") : limpo);
};
const data = (valor) =>
  /^\d{5}(?:\.\d+)?$/.test(valor)
    ? new Date(Date.UTC(1899, 11, 30) + Math.trunc(Number(valor)) * 86400000).toLocaleDateString(
        "pt-BR",
        {
          timeZone: "UTC",
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
        },
      )
    : valor;

export function lerClientesXlsx(bytes) {
  let planilha;
  try {
    planilha = lerPlanilha(bytes);
  } catch (err) {
    if (err.oficina) throw err;
    falhar(422, "Abra o arquivo no Excel e salve como uma planilha XLSX válida.");
  }
  const { colunas, rows, linhas } = planilha;
  const titulos = colunas.map(cabecalho);
  const pos = Object.fromEntries(
    Object.entries(mapa).map(([k, nomes]) => [
      k,
      titulos.findIndex((titulo) => nomes.includes(titulo)),
    ]),
  );
  if (["documento", "siglaRestaurante", "nome"].some((k) => pos[k] < 0))
    falhar(422, "A primeira aba precisa ter as colunas CNPJ, Sigla e Nome do restaurante.");
  const cnpjs = titulos.flatMap((titulo, i) => (titulo === "CNPJ" ? [i] : []));
  const registros = [],
    pendencias = [],
    vistos = new Map();
  for (const [i, cells] of rows.entries()) {
    const linha = linhas[i];
    try {
      const dados = Object.fromEntries(
        Object.entries(pos).map(([k, j]) => [k, texto(cells[j], limite(k))]),
      );
      const documentos = cnpjs
        .map((j) => cells[j])
        .filter(Boolean)
        .map(documento);
      const cnpj = documentos[0];
      dados.siglaRestaurante = dados.siglaRestaurante.toUpperCase();
      if (!cnpj || !dados.nome || !dados.siglaRestaurante)
        falhar(422, "Confira o CNPJ, a sigla e o nome do restaurante.");
      if (documentos.some((d) => d !== cnpj)) falhar(422, "As colunas de CNPJ da linha divergem.");
      dados.documento = cnpj;
      const cep = dados.cep.replace(/[-\s]/g, "");
      if (/^\d{1,8}$/.test(cep)) dados.cep = cep.padStart(8, "0");
      dados.aberturaCia = data(dados.aberturaCia);
      dados.aberturaLoja = data(dados.aberturaLoja);
      const endereco = /^(.*),\s*(\d+[A-Z]?(?:[-/]\d+)?|S\/?N)$/i.exec(dados.endereco);
      if (endereco && !dados.numero) [, dados.endereco, dados.numero] = endereco;
      const anteriores = vistos.get(cnpj) || [];
      anteriores.push({ linha, dados });
      vistos.set(cnpj, anteriores);
    } catch (err) {
      if (!err.oficina) throw err;
      pendencias.push({ linha, motivo: err.message });
    }
  }
  for (const ocorrencias of vistos.values()) {
    const [primeira, ...restantes] = ocorrencias;
    if (restantes.some(({ dados }) => JSON.stringify(dados) !== JSON.stringify(primeira.dados))) {
      for (const { linha } of ocorrencias)
        pendencias.push({
          linha,
          motivo: "Dados diferentes para o mesmo CNPJ.",
        });
      continue;
    }
    registros.push(primeira);
    for (const { linha } of restantes) pendencias.push({ linha, motivo: "Linha repetida." });
  }
  return { registros, pendencias };
}

import { ETPM } from "../../public/oficina/evidencias.js";
import { createHash } from "node:crypto";
import { q } from "../db.js";

export const fases = [
  "Rascunho",
  "Recebida",
  "Em diagnóstico",
  "Em orçamento",
  "Em execução",
  "Em teste",
  ETPM,
  "Concluída",
  "Entregue",
];
export const espera = ["", "Aguardando peça", "Aguardando aprovação"];
export const camposEntrada = [
  "sigla",
  "cliente",
  "cnpj",
  "unidade",
  "tipo",
  "modelo",
  "serieFabricante",
  "acessorios",
  "estado",
  "avarias",
  "observacoes",
];
export const falhar = (status, message) => {
  throw Object.assign(new Error(message), { status, oficina: true });
};
export function texto(v, lim = 200) {
  if (v == null) return "";
  if (typeof v !== "string" || v.length > lim) falhar(422, "Texto inválido ou longo demais.");
  return v.trim();
}
export function natural(v) {
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n < 1) falhar(422, "Identificador inválido.");
  return n;
}
export function numero(v, casas = 2) {
  const valor = String(v ?? "").replace(",", ".");
  if (!new RegExp("^\\d{1,9}(?:\\.\\d{1," + casas + "})?$").test(valor))
    falhar(422, "Confira a quantidade ou o valor informado.");
  const [i, d = ""] = valor.split(".");
  return Number(i) * 10 ** casas + Number(d.padEnd(casas, "0"));
}
export const decimal = (n, casas = 2) => (n / 10 ** casas).toFixed(casas).replace(".", ",");
export const hash = (v) => createHash("sha256").update(v).digest("hex");
export const chaveTipo = (nome) =>
  hash(
    nome
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLocaleLowerCase("pt-BR")
      .replace(/\s+/g, " ")
      .trim(),
  );

export function chave(v) {
  if (typeof v !== "string" || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v))
    falhar(422, "Identificador da operação inválido.");
  return v;
}
export function dia(v) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || new Date(v + "T12:00:00Z").toJSON()?.slice(0, 10) !== v)
    falhar(422, "Data inválida.");
  return v;
}
export const schema = {
  importacao:
    "origem VARCHAR(100) PRIMARY KEY, hash CHAR(64) NOT NULL, resumo TEXT, criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP",
  unidade:
    "id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, sigla VARCHAR(80) NOT NULL, identidade VARCHAR(120) NOT NULL, unidade VARCHAR(180) NOT NULL, cliente VARCHAR(200) NOT NULL, cnpj VARCHAR(14) NOT NULL, UNIQUE KEY unidade_origem(sigla,identidade)",
  tipo_equipamento:
    "id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, chave CHAR(64) NOT NULL UNIQUE, nome VARCHAR(1200) NOT NULL",
  tipo_produto:
    "tipo BIGINT UNSIGNED NOT NULL, produto BIGINT UNSIGNED NOT NULL, PRIMARY KEY(tipo,produto), KEY(produto), FOREIGN KEY(tipo) REFERENCES of_tipo_equipamento(id)",
  maquina:
    "id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP",
  os: "id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, operacao CHAR(36) NOT NULL UNIQUE, maquina BIGINT UNSIGNED NOT NULL, unidade_id BIGINT UNSIGNED, sigla VARCHAR(80) NOT NULL DEFAULT '', fase VARCHAR(65) NOT NULL, espera VARCHAR(90) NOT NULL DEFAULT '', dados LONGTEXT NOT NULL, entrada LONGTEXT, pedido BIGINT UNSIGNED UNIQUE, chamado BIGINT UNSIGNED UNIQUE, origem_id VARCHAR(18) UNIQUE, responsavel VARCHAR(180) NOT NULL, autor BIGINT UNSIGNED NOT NULL, versao INT NOT NULL DEFAULT 1, excluida_em DATETIME NULL, criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP, atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, KEY busca(maquina,sigla), FOREIGN KEY(maquina) REFERENCES of_maquina(id)",
  abertura_arquivo: "id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, os BIGINT UNSIGNED NOT NULL, dados LONGTEXT NOT NULL, autor BIGINT UNSIGNED NOT NULL, criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP, KEY ordem(os), FOREIGN KEY(os) REFERENCES of_os(id)",
  abertura_foto_arquivo: "arquivo_id BIGINT UNSIGNED NOT NULL, foto_id BIGINT UNSIGNED NOT NULL, dados MEDIUMTEXT NOT NULL, conteudo MEDIUMBLOB NOT NULL, PRIMARY KEY(arquivo_id,foto_id), FOREIGN KEY(arquivo_id) REFERENCES of_abertura_arquivo(id)",
  evento:
    "id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, os BIGINT UNSIGNED NOT NULL, chave CHAR(36) NOT NULL, tipo VARCHAR(60) NOT NULL, dados LONGTEXT NOT NULL, autor BIGINT UNSIGNED NOT NULL, nome VARCHAR(180) NOT NULL, criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP, UNIQUE KEY operacao(os,chave), FOREIGN KEY(os) REFERENCES of_os(id)",
  foto: "id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, os BIGINT UNSIGNED NOT NULL, chave CHAR(36) NOT NULL, mime VARCHAR(30) NOT NULL, arquivo MEDIUMBLOB NOT NULL, legenda VARCHAR(250) NOT NULL, categoria VARCHAR(80) NOT NULL, item BIGINT UNSIGNED, hash CHAR(64) NOT NULL, autor BIGINT UNSIGNED NOT NULL, criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP, UNIQUE KEY captura(os,chave), KEY fotos(os), FOREIGN KEY(os) REFERENCES of_os(id)",
  video_recebimento: "id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, os BIGINT UNSIGNED NOT NULL, chave CHAR(36) NOT NULL, nome VARCHAR(180) NOT NULL, mime VARCHAR(80) NOT NULL, arquivo LONGBLOB NOT NULL, miniatura MEDIUMBLOB NULL, miniatura_mime VARCHAR(40) NULL, hash CHAR(64) NOT NULL, autor BIGINT UNSIGNED NOT NULL, criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP, UNIQUE KEY captura(os,chave), KEY videos_os(os,id), FOREIGN KEY(os) REFERENCES of_os(id) ON DELETE CASCADE",
  historico_cancelamento: "os_id VARCHAR(18) PRIMARY KEY, pedido BIGINT UNSIGNED NOT NULL UNIQUE, autor BIGINT UNSIGNED NOT NULL, motivo VARCHAR(1000) NOT NULL, criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP",
  previsao: "pedido BIGINT UNSIGNED PRIMARY KEY, dados MEDIUMTEXT NOT NULL, autor BIGINT UNSIGNED NOT NULL, os BIGINT UNSIGNED NULL, convertida_em DATETIME NULL, criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP, atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP",
  modelo:
    "id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, nome VARCHAR(180) UNIQUE NOT NULL, materiais TEXT NOT NULL",
  custo_etapa: "item BIGINT UNSIGNED PRIMARY KEY, dados MEDIUMTEXT NOT NULL",
  servico_categoria: "nome VARCHAR(100) PRIMARY KEY",
  custo_cargo: "cargo BIGINT UNSIGNED PRIMARY KEY, custo_hora BIGINT UNSIGNED NOT NULL, autor BIGINT UNSIGNED NOT NULL, atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP",
  servico_config: "modelo BIGINT UNSIGNED PRIMARY KEY, dados MEDIUMTEXT NOT NULL, atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, FOREIGN KEY(modelo) REFERENCES of_modelo(id)",
  orcamento_versao: "orcamento BIGINT UNSIGNED PRIMARY KEY, autor BIGINT UNSIGNED NOT NULL, nome_autor VARCHAR(180) NOT NULL, motivo VARCHAR(1000) NOT NULL, modo VARCHAR(30) NOT NULL, validade DATE NULL, prazo DATE NULL, criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP",
  orcamento_servicos: "orcamento BIGINT UNSIGNED PRIMARY KEY, dados MEDIUMTEXT NOT NULL",
  orcamento_config: "orcamento BIGINT UNSIGNED PRIMARY KEY, dados MEDIUMTEXT NOT NULL",
  servico_historico: "id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, modelo BIGINT UNSIGNED NOT NULL, autor BIGINT UNSIGNED NOT NULL, nome_autor VARCHAR(180) NOT NULL, dados MEDIUMTEXT NOT NULL, criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP, KEY modelo_data(modelo,id)",
  item: "id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, os BIGINT UNSIGNED NOT NULL, etapa VARCHAR(90) NOT NULL, descricao VARCHAR(350) NOT NULL, situacao VARCHAR(70) NOT NULL, executor VARCHAR(180) NOT NULL, obs TEXT NOT NULL, inicio DATETIME, fim DATETIME, KEY ordem(os), FOREIGN KEY(os) REFERENCES of_os(id)",
  modelo_execucao: "id TINYINT PRIMARY KEY, revisao INT NOT NULL, etapas MEDIUMTEXT NOT NULL",
  item_processo: "item BIGINT UNSIGNED PRIMARY KEY, dados MEDIUMTEXT NOT NULL, FOREIGN KEY(item) REFERENCES of_item(id) ON DELETE CASCADE",
  tempo_item:
    "item BIGINT UNSIGNED PRIMARY KEY, segundos BIGINT UNSIGNED NOT NULL, retomado DATETIME, FOREIGN KEY(item) REFERENCES of_item(id)",
  orcamento:
    "id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, os BIGINT UNSIGNED NOT NULL, modelo BIGINT UNSIGNED, nome VARCHAR(180) NOT NULL, materiais TEXT NOT NULL, previsto BIGINT, preco BIGINT NOT NULL, situacao VARCHAR(50) NOT NULL, criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP, KEY ordem(os), FOREIGN KEY(os) REFERENCES of_os(id)",
  requisicao_material: "id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, os BIGINT UNSIGNED NOT NULL, item BIGINT UNSIGNED NOT NULL, estoque BIGINT UNSIGNED NOT NULL, material VARCHAR(255) NOT NULL, deposito VARCHAR(180) NOT NULL, unidade VARCHAR(30) NOT NULL, quantidade BIGINT UNSIGNED NOT NULL, tipo VARCHAR(20) NOT NULL, motivo VARCHAR(1000) NOT NULL, solicitante BIGINT UNSIGNED NOT NULL, nome_solicitante VARCHAR(180) NOT NULL, estado VARCHAR(30) NOT NULL, reserva BIGINT UNSIGNED NULL, plano BIGINT UNSIGNED NULL, entrega BIGINT UNSIGNED NULL, atendente VARCHAR(180) NULL, criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP, atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, KEY fila(estado,id), KEY ordem(os,id), FOREIGN KEY(os) REFERENCES of_os(id)",
  movimento:
    "id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, os BIGINT UNSIGNED NOT NULL, estoque BIGINT UNSIGNED NOT NULL, item BIGINT UNSIGNED, origem BIGINT UNSIGNED, tipo VARCHAR(32) NOT NULL, qtd BIGINT NOT NULL, custo BIGINT NOT NULL, unidade VARCHAR(30) NOT NULL, finalidade VARCHAR(160) NOT NULL, entrega VARCHAR(180) NOT NULL, retirada VARCHAR(180) NOT NULL, executor VARCHAR(180) NOT NULL, autor BIGINT UNSIGNED NOT NULL, criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP, KEY ordem(os), KEY vinculo(origem), KEY saldo(estoque), FOREIGN KEY(os) REFERENCES of_os(id)",
  ferramenta:
    "id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, codigo VARCHAR(70) UNIQUE NOT NULL, nome VARCHAR(180) NOT NULL, situacao VARCHAR(40) NOT NULL",
  emprestimo:
    "id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, ferramenta BIGINT UNSIGNED NOT NULL, os BIGINT UNSIGNED NOT NULL, entrega VARCHAR(180) NOT NULL, retirada VARCHAR(180) NOT NULL, inicio TIMESTAMP DEFAULT CURRENT_TIMESTAMP, fim DATETIME, devolveu VARCHAR(180), recebeu VARCHAR(180), condicao VARCHAR(120), KEY ordem(os), FOREIGN KEY(os) REFERENCES of_os(id), FOREIGN KEY(ferramenta) REFERENCES of_ferramenta(id)",
  publicacao:
    "os BIGINT UNSIGNED PRIMARY KEY, token CHAR(64) UNIQUE, dados MEDIUMTEXT NOT NULL, atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, FOREIGN KEY(os) REFERENCES of_os(id)",
  documento:
    "id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, os BIGINT UNSIGNED NOT NULL, tipo VARCHAR(30) NOT NULL, estado VARCHAR(40) NOT NULL, dados MEDIUMTEXT NOT NULL, chave_oficial VARCHAR(100) UNIQUE, protocolo VARCHAR(100), criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP, KEY ordem(os), FOREIGN KEY(os) REFERENCES of_os(id)",
  compra_os:
    "doc BIGINT UNSIGNED NOT NULL, os BIGINT UNSIGNED NOT NULL, valor BIGINT UNSIGNED NOT NULL, PRIMARY KEY(doc,os), KEY(os), FOREIGN KEY(doc) REFERENCES of_documento(id), FOREIGN KEY(os) REFERENCES of_os(id)",
  documento_desvinculado: "id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, os BIGINT UNSIGNED NOT NULL, doc_original BIGINT UNSIGNED NOT NULL UNIQUE, dados LONGTEXT NOT NULL, nome VARCHAR(160), mime VARCHAR(60), conteudo MEDIUMBLOB, sha CHAR(64), autor BIGINT UNSIGNED NOT NULL, criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP, KEY ordem(os), FOREIGN KEY(os) REFERENCES of_os(id)",
  nota_externa: "doc BIGINT UNSIGNED PRIMARY KEY, os BIGINT UNSIGNED NOT NULL, xml MEDIUMBLOB NOT NULL, pdf MEDIUMBLOB NOT NULL, autor BIGINT UNSIGNED NOT NULL",
  documento_arquivo:
    "doc BIGINT UNSIGNED PRIMARY KEY, os BIGINT UNSIGNED NOT NULL, nome VARCHAR(160) NOT NULL, mime VARCHAR(60) NOT NULL, conteudo MEDIUMBLOB NOT NULL, sha CHAR(64) NOT NULL, FOREIGN KEY(doc) REFERENCES of_documento(id), FOREIGN KEY(os) REFERENCES of_os(id)",
  transporte_documento:
    "os BIGINT UNSIGNED PRIMARY KEY, nome VARCHAR(160) NOT NULL, mime VARCHAR(40) NOT NULL, conteudo MEDIUMBLOB NOT NULL, sha CHAR(64) NOT NULL, autor BIGINT UNSIGNED NOT NULL, criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP, atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, FOREIGN KEY(os) REFERENCES of_os(id) ON DELETE CASCADE",
  titulo:
    "id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, os BIGINT UNSIGNED NOT NULL, doc BIGINT UNSIGNED, registro BIGINT UNSIGNED NOT NULL, parcela INT NOT NULL, tipo VARCHAR(30) NOT NULL, compra VARCHAR(150), rateio BIGINT, UNIQUE KEY parcela_doc(doc,parcela), UNIQUE KEY vinculo_compra(os,registro), KEY registro(registro), FOREIGN KEY(os) REFERENCES of_os(id)",
  rede_acesso:
    "id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, nome VARCHAR(100) NOT NULL, unidade BIGINT UNSIGNED, assinatura CHAR(64) NOT NULL UNIQUE, autor BIGINT UNSIGNED NOT NULL, criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP, revogado_em DATETIME NULL, FOREIGN KEY(unidade) REFERENCES of_unidade(id)",
  entrega: "protocolo CHAR(36) PRIMARY KEY, autor BIGINT UNSIGNED NOT NULL, coletor VARCHAR(180) NOT NULL, itens LONGTEXT NOT NULL, assinado MEDIUMBLOB NOT NULL, foto MEDIUMBLOB NOT NULL",
  config: "id TINYINT PRIMARY KEY, fases TEXT NOT NULL",
};
let preparando;
export function prepararOficina() {
  return (preparando ??= (async () => {
    for (const [nome, sql] of Object.entries(schema))
      await q(
        "CREATE TABLE IF NOT EXISTS of_" +
          nome +
          " (" +
          sql +
          ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
      );
    await q(
      "INSERT INTO of_tipo_equipamento(chave,nome) VALUES(?,?) ON DUPLICATE KEY UPDATE chave=VALUES(chave)",
      [chaveTipo("Máquina de sorvete"), "Máquina de sorvete"],
    );
    const colunas = await q(
      "SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='of_os' AND column_name='excluida_em'",
    );
    if (!colunas.length) {
      try {
        await q("ALTER TABLE of_os ADD COLUMN excluida_em DATETIME NULL");
      } catch (e) {
        if (e.code !== "ER_DUP_FIELDNAME") throw e;
      }
    }
  })().catch((e) => {
    preparando = null;
    throw e;
  }));
}
export function rotuloMaquina(id) {
  return "RX-" + String(id).padStart(7, "0");
}
export async function obter(db, id, bloquear = false) {
  const [os] = await db(
    "SELECT * FROM of_os WHERE id=? AND excluida_em IS NULL" + (bloquear ? " FOR UPDATE" : ""),
    [natural(id)],
  );
  if (!os) falhar(404, "OS não encontrada.");
  return {
    ...os,
    dados: JSON.parse(os.dados),
    entrada: os.entrada && JSON.parse(os.entrada),
    plaqueta: rotuloMaquina(os.maquina),
  };
}
export async function evento(db, os, tipo, key, dados, u) {
  await db("INSERT INTO of_evento(os,chave,tipo,dados,autor,nome) VALUES(?,?,?,?,?,?)", [
    os,
    key,
    tipo,
    JSON.stringify(dados),
    u.id,
    u.nome,
  ]);
}
export async function alterar(db, id, b, u, tipo, fn) {
  const os = await obter(db, id, true),
    key = chave(b.chave);
  const [antes] = await db("SELECT tipo,dados,autor FROM of_evento WHERE os=? AND chave=?", [
    os.id,
    key,
  ]);
  if (antes) {
    if (antes.tipo !== tipo || antes.autor != u.id) falhar(409, "Identificador já utilizado.");
    return JSON.parse(antes.dados);
  }
  const result = await fn(os);
  await evento(db, os.id, tipo, key, result, u);
  await db("UPDATE of_os SET versao=versao+1 WHERE id=?", [os.id]);
  return result;
}



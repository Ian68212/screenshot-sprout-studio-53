import { q, transaction } from "../src/db.js";

const definitions = [
  `cp_migracoes (nome VARCHAR(100) PRIMARY KEY, aplicada_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP)`,
  `cp_pedidos (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    cliente VARCHAR(64) NOT NULL, cnpj CHAR(14) NOT NULL, numero VARCHAR(30) NOT NULL,
    recebido_em DATETIME(3) NOT NULL, versao_id BIGINT UNSIGNED NULL,
    status VARCHAR(40) NOT NULL DEFAULT 'novo', tipo VARCHAR(32) NULL,
    responsavel_id BIGINT UNSIGNED NULL, prazo DATE NULL, arquivado TINYINT NOT NULL DEFAULT 0,
    excluido_em DATETIME(3) NULL, excluido_por BIGINT UNSIGNED NULL, excluido_arquivado_anterior TINYINT NOT NULL DEFAULT 0,
    UNIQUE KEY pedido_identidade (cliente,cnpj,numero), KEY pedido_recebimento (arquivado,recebido_em,id),
    KEY pedido_status (arquivado,status,prazo)
  )`,
  `cp_arquivos (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, hash BINARY(32) NOT NULL UNIQUE,
    conteudo MEDIUMBLOB NOT NULL
  )`,
  `cp_importacoes (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, arquivo_id BIGINT UNSIGNED NOT NULL,
    mensagem_chave BINARY(32) NOT NULL, mensagem_id VARCHAR(512) NULL, origem VARCHAR(254) NOT NULL,
    pasta VARCHAR(512) NOT NULL, remetente VARCHAR(254) NOT NULL, assunto VARCHAR(512) NULL,
    recebido_em DATETIME(3) NULL, nome VARCHAR(255) NOT NULL, cliente VARCHAR(64) NOT NULL,
    indice SMALLINT UNSIGNED NOT NULL, erro VARCHAR(300) NULL,
    UNIQUE KEY importacao_idempotente (mensagem_chave,indice),
    FOREIGN KEY (arquivo_id) REFERENCES cp_arquivos(id)
  )`,
  `cp_versoes (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, pedido_id BIGINT UNSIGNED NOT NULL,
    hash BINARY(32) NOT NULL, restaurante VARCHAR(100) NOT NULL, cnpj_formatado VARCHAR(30) NOT NULL,
    emissao DATE NOT NULL, recebido_em DATETIME(3) NOT NULL,
    UNIQUE KEY pedido_versao (pedido_id,hash), FOREIGN KEY (pedido_id) REFERENCES cp_pedidos(id)
  )`,
  `cp_versao_origens (
    versao_id BIGINT UNSIGNED NOT NULL, importacao_id BIGINT UNSIGNED NOT NULL,
    PRIMARY KEY (versao_id,importacao_id),
    FOREIGN KEY (versao_id) REFERENCES cp_versoes(id), FOREIGN KEY (importacao_id) REFERENCES cp_importacoes(id)
  )`,
  `cp_itens (
    versao_id BIGINT UNSIGNED NOT NULL, ordem INT UNSIGNED NOT NULL,
    codigo VARCHAR(30) NOT NULL, quantidade DECIMAL(18,6) NULL, descricao TEXT NULL,
    reais DECIMAL(18,6) NULL, dolares DECIMAL(18,6) NULL, responsavel VARCHAR(100) NULL,
    observacao TEXT NULL, oc VARCHAR(12) NULL, PRIMARY KEY (versao_id,ordem),
    FOREIGN KEY (versao_id) REFERENCES cp_versoes(id)
  )`,
  `cp_visualizacoes (
    pedido_id BIGINT UNSIGNED NOT NULL, usuario_id BIGINT UNSIGNED NOT NULL,
    nome VARCHAR(180) NOT NULL, foto_url VARCHAR(1024) NULL,
    primeira DATETIME(3) NOT NULL, ultima DATETIME(3) NOT NULL,
    PRIMARY KEY (pedido_id,usuario_id), KEY vistas_usuario (usuario_id,pedido_id),
    FOREIGN KEY (pedido_id) REFERENCES cp_pedidos(id)
  )`,
  `cp_eventos (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, pedido_id BIGINT UNSIGNED NOT NULL,
    usuario_id BIGINT UNSIGNED NULL, acao VARCHAR(40) NOT NULL, detalhe JSON NOT NULL,
    criado_em DATETIME(3) NOT NULL, KEY eventos_pedido (pedido_id,id),
    FOREIGN KEY (pedido_id) REFERENCES cp_pedidos(id)
  )`,
  `cp_anexos (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, pedido_id BIGINT UNSIGNED NOT NULL,
    arquivo_id BIGINT UNSIGNED NOT NULL, nome VARCHAR(255) NOT NULL,
    UNIQUE KEY anexo_unico (pedido_id,arquivo_id,nome(120)),
    FOREIGN KEY (pedido_id) REFERENCES cp_pedidos(id), FOREIGN KEY (arquivo_id) REFERENCES cp_arquivos(id)
  )`,
  `cp_notificacoes (
    pedido_id BIGINT UNSIGNED NOT NULL, usuario_id BIGINT UNSIGNED NOT NULL,
    push_tentado_em DATETIME(3) NULL, push_enviado INT NULL,
    PRIMARY KEY (pedido_id,usuario_id), KEY notifica_usuario (usuario_id,pedido_id),
    KEY push_pendente (push_tentado_em,pedido_id),
    FOREIGN KEY (pedido_id) REFERENCES cp_pedidos(id)
  )`,
  `cp_pastas (
    pasta_hash BINARY(32) PRIMARY KEY, pasta VARCHAR(512) NOT NULL,
    validade VARCHAR(32) NOT NULL, ultimo_uid BIGINT UNSIGNED NOT NULL
  )`,
  `cp_sincronizacoes (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, inicio DATETIME(3) NOT NULL,
    fim DATETIME(3) NULL, historico TINYINT NOT NULL, status VARCHAR(32) NOT NULL,
    totais JSON NULL, erro VARCHAR(200) NULL, KEY sincronizacoes_status (status,id)
  )`,
  `cp_vinculos (
    pedido_id BIGINT UNSIGNED NOT NULL, tipo VARCHAR(24) NOT NULL,
    referencia BIGINT UNSIGNED NOT NULL, ator_id BIGINT UNSIGNED NOT NULL, criado_em DATETIME(3) NOT NULL,
    PRIMARY KEY (pedido_id,tipo), UNIQUE KEY vinculo_referencia (tipo,referencia),
    FOREIGN KEY (pedido_id) REFERENCES cp_pedidos(id)
  )`,
  `cp_ordens_servico (
    pedido_id BIGINT UNSIGNED PRIMARY KEY, versao_id BIGINT UNSIGNED NOT NULL,
    ator_id BIGINT UNSIGNED NOT NULL, marcador VARCHAR(64) NOT NULL UNIQUE,
    contato_id VARCHAR(18) NOT NULL, op_id VARCHAR(18) NULL, op_numero VARCHAR(18) NULL,
    data_os DATE NOT NULL, tipo VARCHAR(32) NOT NULL, prazo DATE NULL,
    bling_id VARCHAR(18) NULL UNIQUE, bling_numero VARCHAR(32) NULL,
    FOREIGN KEY (pedido_id) REFERENCES cp_pedidos(id)
  )`,
  `cp_contatos_bling_pendentes (
    cnpj CHAR(14) PRIMARY KEY
  )`,
];

let ready;
export function ensurePedidosSchema() {
  ready ??= (async () => {
    for (const definition of definitions) {
      await q(`CREATE TABLE IF NOT EXISTS ${definition} ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    }
    const cols = await q("SHOW COLUMNS FROM cp_pedidos");
    for (const [name,def] of [["excluido_em","DATETIME(3) NULL"],["excluido_por","BIGINT UNSIGNED NULL"],["excluido_arquivado_anterior","TINYINT NOT NULL DEFAULT 0"]]) {
      if (!cols.some(c=>c.Field===name)) {
        try { await q("ALTER TABLE cp_pedidos ADD COLUMN "+name+" "+def); }
        catch(error){ if(error.code!=="ER_DUP_FIELDNAME")throw error; }
      }
    }
    // Uma única vez: recuperar o autor real das previsões antigas sem substituir responsáveis existentes.
    const [previsoes] = await q("SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='of_previsao'");
    if (previsoes) await transaction(async db => {
      const marker = await db("INSERT IGNORE INTO cp_migracoes(nome) VALUES (?)", ["previsao_os_responsavel_v1"]);
      if (marker.affectedRows) await db("UPDATE cp_pedidos p JOIN of_previsao f ON f.pedido=p.id JOIN usuarios u ON u.id=f.autor SET p.responsavel_id=f.autor WHERE p.responsavel_id IS NULL AND p.status='previsao_os' AND p.arquivado=0 AND f.convertida_em IS NULL");
    });
    const productionColumns = await q("SHOW COLUMNS FROM cp_ordens_servico WHERE Field IN ('op_id','op_numero')");
    if (productionColumns.some(column => column.Null === "NO")) {
      await q("ALTER TABLE cp_ordens_servico MODIFY op_id VARCHAR(18) NULL, MODIFY op_numero VARCHAR(18) NULL");
    }
  })().catch(error => { ready = undefined; throw error; });
  return ready;
}


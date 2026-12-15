import { q } from "./db.js";

let ready;
export function ensureAlimentacaoSchema() {
  return ready ??= (async () => {
    const tables = [
      `CREATE TABLE IF NOT EXISTS alimentacao_restaurantes (
        id BIGINT AUTO_INCREMENT PRIMARY KEY, nome VARCHAR(180) NOT NULL,
        cnpj VARCHAR(18), contato VARCHAR(180), ativo BOOLEAN NOT NULL DEFAULT TRUE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
       `CREATE TABLE IF NOT EXISTS alimentacao_fornecedor_vinculo (
        restaurante_id BIGINT PRIMARY KEY, contato_id BIGINT UNSIGNED NOT NULL UNIQUE,
        FOREIGN KEY(restaurante_id) REFERENCES alimentacao_restaurantes(id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS alimentacao_visibilidade_fornecedor (
        restaurante_id BIGINT PRIMARY KEY, pedidos BOOLEAN NOT NULL DEFAULT TRUE, financeiro BOOLEAN NOT NULL DEFAULT TRUE,
        FOREIGN KEY(restaurante_id) REFERENCES alimentacao_restaurantes(id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS alimentacao_credenciais (
        restaurante_id BIGINT PRIMARY KEY, token_hash CHAR(64) NOT NULL UNIQUE, expira_em DATETIME NOT NULL,
        FOREIGN KEY(restaurante_id) REFERENCES alimentacao_restaurantes(id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
       `CREATE TABLE IF NOT EXISTS alimentacao_credenciais_recuperacao (
        restaurante_id BIGINT PRIMARY KEY, cifrado VARBINARY(128) NOT NULL, iv BINARY(12) NOT NULL, tag BINARY(16) NOT NULL,
        FOREIGN KEY(restaurante_id) REFERENCES alimentacao_credenciais(restaurante_id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS alimentacao_permissoes_fornecedor (
        restaurante_id BIGINT PRIMARY KEY, fechar BOOLEAN NOT NULL DEFAULT FALSE,
        FOREIGN KEY(restaurante_id) REFERENCES alimentacao_restaurantes(id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS alimentacao_refeicoes (
        id BIGINT AUTO_INCREMENT PRIMARY KEY, restaurante_id BIGINT NOT NULL,
        nome VARCHAR(180) NOT NULL, descricao TEXT, preco DECIMAL(12,2) NOT NULL,
        ativo BOOLEAN NOT NULL DEFAULT TRUE,
        FOREIGN KEY(restaurante_id) REFERENCES alimentacao_restaurantes(id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
       `CREATE TABLE IF NOT EXISTS alimentacao_refeicao_fotos (
        refeicao_id BIGINT PRIMARY KEY, imagem MEDIUMBLOB NOT NULL,
        atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY(refeicao_id) REFERENCES alimentacao_refeicoes(id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS alimentacao_cardapios (
        id BIGINT AUTO_INCREMENT PRIMARY KEY, refeicao_id BIGINT NOT NULL,
        dia DATE NOT NULL, limite DATETIME NOT NULL, publicado BOOLEAN DEFAULT FALSE,
        preco DECIMAL(12,2) NOT NULL,
        UNIQUE KEY (dia,refeicao_id),
        FOREIGN KEY(refeicao_id) REFERENCES alimentacao_refeicoes(id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS alimentacao_cardapio_semanal (
        refeicao_id BIGINT NOT NULL, semana TINYINT UNSIGNED NOT NULL, hora TIME NOT NULL,
        PRIMARY KEY(refeicao_id,semana), FOREIGN KEY(refeicao_id) REFERENCES alimentacao_refeicoes(id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS alimentacao_config_restaurante (
        restaurante_id BIGINT NOT NULL PRIMARY KEY,
        fechar_hora TIME NOT NULL DEFAULT '09:00:00',
        fechar_horario_ativo BOOLEAN NOT NULL DEFAULT TRUE,
        atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY(restaurante_id) REFERENCES alimentacao_restaurantes(id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS alimentacao_ausencias (
        usuario_id BIGINT NOT NULL,
        dia DATE NOT NULL,
        motivo VARCHAR(180) NOT NULL DEFAULT 'Não compareceu à empresa',
        registrado_por BIGINT NOT NULL,
        registrado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY(usuario_id,dia)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS alimentacao_escala (
        usuario_id BIGINT NOT NULL PRIMARY KEY,
        dias_mask TINYINT UNSIGNED NOT NULL DEFAULT 127,
        automatico BOOLEAN NOT NULL DEFAULT FALSE,
        atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS alimentacao_padrao_semana (
        semana TINYINT UNSIGNED NOT NULL PRIMARY KEY,
        refeicao_id BIGINT NOT NULL,
        atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY(refeicao_id) REFERENCES alimentacao_refeicoes(id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS alimentacao_indisponibilidades (
        refeicao_id BIGINT NOT NULL, dia DATE NOT NULL,
        PRIMARY KEY(refeicao_id,dia), FOREIGN KEY(refeicao_id) REFERENCES alimentacao_refeicoes(id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS alimentacao_contas_restaurante (
        restaurante_id BIGINT PRIMARY KEY, login VARCHAR(100) NOT NULL UNIQUE,
        salt CHAR(32) NOT NULL, senha_hash CHAR(128) NOT NULL,
        ativo BOOLEAN NOT NULL DEFAULT TRUE, pode_cardapio BOOLEAN NOT NULL DEFAULT FALSE,
        FOREIGN KEY(restaurante_id) REFERENCES alimentacao_restaurantes(id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS alimentacao_sessoes_restaurante (
        token_hash CHAR(64) PRIMARY KEY, restaurante_id BIGINT NOT NULL, expira_em DATETIME NOT NULL,
        FOREIGN KEY(restaurante_id) REFERENCES alimentacao_contas_restaurante(restaurante_id) ON DELETE CASCADE,
        KEY sessao_restaurante(restaurante_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS alimentacao_fechamentos (
        id BIGINT AUTO_INCREMENT PRIMARY KEY, restaurante_id BIGINT NOT NULL,
        inicio DATE NOT NULL, fim DATE NOT NULL, total DECIMAL(14,2) NOT NULL,
        status ENUM('revisao','aguardando_nf','aguardando_pagamento','pago','estornado') NOT NULL DEFAULT 'revisao',
        criado_por BIGINT NULL, criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(restaurante_id) REFERENCES alimentacao_restaurantes(id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS alimentacao_fechamentos_estornos (
        fechamento_id BIGINT PRIMARY KEY, usuario_id BIGINT NOT NULL, motivo VARCHAR(500) NOT NULL,
        status_anterior VARCHAR(30) NOT NULL, titulo_id BIGINT UNSIGNED NULL,
        pedidos JSON NOT NULL, criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(fechamento_id) REFERENCES alimentacao_fechamentos(id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS alimentacao_fechamentos_excluidos (
        fechamento_id BIGINT PRIMARY KEY, excluido_por BIGINT NOT NULL, motivo VARCHAR(500) NOT NULL,
        excluido_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(fechamento_id) REFERENCES alimentacao_fechamentos(id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS alimentacao_pedidos (
        id BIGINT AUTO_INCREMENT PRIMARY KEY, usuario_id BIGINT NULL,
        avulso BOOLEAN NOT NULL DEFAULT FALSE,
        cardapio_id BIGINT NOT NULL, dia DATE NOT NULL, preco DECIMAL(12,2) NOT NULL,
        status ENUM('registrado','visualizado','producao','pronto','transporte','entregue','cancelado') NOT NULL DEFAULT 'registrado',
        fechamento_id BIGINT NULL, criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY pedido_diario(usuario_id,dia),
        FOREIGN KEY(cardapio_id) REFERENCES alimentacao_cardapios(id),
        FOREIGN KEY(fechamento_id) REFERENCES alimentacao_fechamentos(id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS alimentacao_pedidos_excluidos (
        pedido_id BIGINT PRIMARY KEY, usuario_id BIGINT NULL,
        excluido_por BIGINT NOT NULL, motivo VARCHAR(500) NOT NULL,
        registro JSON NOT NULL, eventos JSON NOT NULL,
        excluido_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS alimentacao_recebimentos (
        id BIGINT AUTO_INCREMENT PRIMARY KEY, restaurante_id BIGINT NOT NULL, usuario_id BIGINT NOT NULL,
        entregador VARCHAR(180) NOT NULL, pedidos JSON NOT NULL, quantidade INT NOT NULL,
        recebido_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS alimentacao_mimos (
        id BIGINT AUTO_INCREMENT PRIMARY KEY, dia DATE NOT NULL, nome VARCHAR(180) NOT NULL,
        descricao TEXT, quantidade INT NOT NULL, ativo BOOLEAN DEFAULT TRUE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS alimentacao_mimo_respostas (
        mimo_id BIGINT NOT NULL, usuario_id BIGINT NOT NULL, aceitou BOOLEAN NOT NULL,
        atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY(mimo_id,usuario_id), FOREIGN KEY(mimo_id) REFERENCES alimentacao_mimos(id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS alimentacao_eventos (
        id BIGINT AUTO_INCREMENT PRIMARY KEY, pedido_id BIGINT NOT NULL,
        autor VARCHAR(100) NOT NULL, status VARCHAR(30) NOT NULL,
        criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(pedido_id) REFERENCES alimentacao_pedidos(id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
    ];
    for (const sql of tables) await q(sql);
    const [semanal]=await q("SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=\'alimentacao_cardapios\' AND COLUMN_NAME=\'semanal\'");
    if(!semanal)await q("ALTER TABLE alimentacao_cardapios ADD COLUMN semanal BOOLEAN NOT NULL DEFAULT FALSE");
    const [restricaoHorario]=await q("SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='alimentacao_config_restaurante' AND COLUMN_NAME='fechar_horario_ativo'");
    if(!restricaoHorario)await q("ALTER TABLE alimentacao_config_restaurante ADD COLUMN fechar_horario_ativo BOOLEAN NOT NULL DEFAULT TRUE AFTER fechar_hora");
    const [pedidoUser]=await q("SELECT IS_NULLABLE nullable FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='alimentacao_pedidos' AND COLUMN_NAME='usuario_id'");
    if(pedidoUser?.nullable==="NO")await q("ALTER TABLE alimentacao_pedidos MODIFY usuario_id BIGINT NULL");
    const [avulso]=await q("SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='alimentacao_pedidos' AND COLUMN_NAME='avulso'");
    if(!avulso)await q("ALTER TABLE alimentacao_pedidos ADD COLUMN avulso BOOLEAN NOT NULL DEFAULT FALSE AFTER usuario_id");
    const [archiveUser]=await q("SELECT IS_NULLABLE nullable FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='alimentacao_pedidos_excluidos' AND COLUMN_NAME='usuario_id'");
    if(archiveUser?.nullable==="NO")await q("ALTER TABLE alimentacao_pedidos_excluidos MODIFY usuario_id BIGINT NULL");
    // Existing installations need the additional status; avoid repeated DDL on every restart.
    const [status]=await q("SELECT COLUMN_TYPE tipo FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='alimentacao_fechamentos' AND COLUMN_NAME='status'");
    if(status && !status.tipo.includes("'estornado'"))await q("ALTER TABLE alimentacao_fechamentos MODIFY status ENUM('revisao','aguardando_nf','aguardando_pagamento','pago','estornado') NOT NULL DEFAULT 'revisao'");
  })().catch(e => { ready = null; throw e; });
}

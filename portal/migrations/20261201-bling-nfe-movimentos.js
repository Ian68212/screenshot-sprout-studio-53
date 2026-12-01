export const createNfeMovementsTable = `
  CREATE TABLE IF NOT EXISTS rp_bling_nfe_movimentos (
    nfe_id VARCHAR(18) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    grupo ENUM('contas','estoque') NOT NULL,
    acao ENUM('lancar','estornar') NOT NULL,
    estado ENUM('pendente','confirmado','incerto') NOT NULL,
    deposito VARCHAR(18) CHARACTER SET ascii COLLATE ascii_bin NULL,
    usuario_id INT NOT NULL,
    atualizado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (nfe_id,grupo)
  ) ENGINE=InnoDB
`;

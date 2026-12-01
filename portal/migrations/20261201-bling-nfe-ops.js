export const createNfeOpsTable = `
  CREATE TABLE IF NOT EXISTS rp_bling_nfe_ops (
    operation ENUM('gerar','enviar','excluir') NOT NULL,
    record_id VARCHAR(18) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    state ENUM('pending','confirmed','uncertain') NOT NULL DEFAULT 'pending',
    nfe_id VARCHAR(18) CHARACTER SET ascii COLLATE ascii_bin NULL,
    user_id INT NOT NULL,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (operation, record_id),
    KEY idx_bling_nfe_record (record_id)
  ) ENGINE=InnoDB
`;

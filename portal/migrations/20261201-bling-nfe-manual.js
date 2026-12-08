export const createNfeManualTable = `
  CREATE TABLE IF NOT EXISTS rp_bling_nfe_manual (
    numero VARCHAR(9) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
    payload_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    state ENUM('pending','confirmed','uncertain') NOT NULL DEFAULT 'pending',
    nfe_id VARCHAR(18) CHARACTER SET ascii COLLATE ascii_bin NULL,
    user_id INT NOT NULL,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  ) ENGINE=InnoDB
`;

export const createAutomaticNfeTable = `
  CREATE TABLE IF NOT EXISTS rp_bling_nfe_auto (
    tentativa CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    user_id INT NOT NULL,
    payload_hash CHAR(64) CHARACTER SET ascii NOT NULL,
    nfe_id VARCHAR(18) CHARACTER SET ascii NULL,
    numero VARCHAR(9) CHARACTER SET ascii NULL,
    serie VARCHAR(3) CHARACTER SET ascii NULL,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  ) ENGINE=InnoDB
`;

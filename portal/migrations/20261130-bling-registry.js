export const createBlingRegistryTable = `
CREATE TABLE IF NOT EXISTS rp_bling_contact_links (
  usuario_id INT NOT NULL,
  bling_contato_id VARCHAR(18) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  vinculado_por INT NOT NULL,
  vinculado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (usuario_id),
  UNIQUE KEY uk_rp_bling_contact_links_bling (bling_contato_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
`;

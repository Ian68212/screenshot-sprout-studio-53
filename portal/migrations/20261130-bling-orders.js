export const createOrderRequestsTable = `
  CREATE TABLE IF NOT EXISTS rp_bling_order_requests (
    resource ENUM('vendas','compras') NOT NULL,
    request_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    user_id INT NOT NULL,
    fingerprint CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    state ENUM('pending','confirmed','uncertain') NOT NULL DEFAULT 'pending',
    bling_id VARCHAR(18) CHARACTER SET ascii COLLATE ascii_bin NULL,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (resource, request_id)
  ) ENGINE=InnoDB
`;

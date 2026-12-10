import {q} from "../db.js";
let schema;
export function iniciarEpi() {
  return schema ??= (async()=>{
    // O catálogo preexistente contém os pares de nome e CA usados no portal.
    await q("CREATE TABLE IF NOT EXISTS sst_epi_catalogo (id BIGINT AUTO_INCREMENT PRIMARY KEY, nome VARCHAR(160) NOT NULL, ca VARCHAR(40) NOT NULL DEFAULT '', UNIQUE KEY produto(nome,ca))");
    await q(`CREATE TABLE IF NOT EXISTS sst_epi_produto (produto_id BIGINT PRIMARY KEY, fabricante VARCHAR(120) NOT NULL, modelo VARCHAR(120) NOT NULL,
      categoria VARCHAR(100) NOT NULL, unidade VARCHAR(30) NOT NULL, ativo BOOLEAN NOT NULL DEFAULT TRUE) ENGINE=InnoDB`);
    await q(`CREATE TABLE IF NOT EXISTS sst_epi_estoque_vinculos (produto BIGINT PRIMARY KEY,estoque BIGINT UNSIGNED NOT NULL UNIQUE,cadastro BIGINT UNSIGNED NULL) ENGINE=InnoDB`);
    await q(`CREATE TABLE IF NOT EXISTS sst_epi_estoque_movimentos (id BIGINT AUTO_INCREMENT PRIMARY KEY,produto BIGINT NOT NULL,estoque BIGINT UNSIGNED NOT NULL,
      registro BIGINT NULL,tipo VARCHAR(32) NOT NULL,quantidade INT NOT NULL,saldo_apos DECIMAL(16,4) NOT NULL,
      autor BIGINT NOT NULL,autor_nome VARCHAR(160) NOT NULL,observacao VARCHAR(300) NOT NULL,criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY registro_tipo(registro,tipo),KEY produto_data(produto,id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    await q(`CREATE TABLE IF NOT EXISTS sst_epi_estoque_operacoes (autor BIGINT NOT NULL,chave CHAR(36) NOT NULL,pedido CHAR(64) NOT NULL,
      resultado TEXT NULL,PRIMARY KEY(autor,chave)) ENGINE=InnoDB`);
    await q(`CREATE TABLE IF NOT EXISTS sst_epi_lotes (id BIGINT AUTO_INCREMENT PRIMARY KEY, autor_id BIGINT NOT NULL, chave CHAR(36) NOT NULL,
      pedido_hash CHAR(64) NOT NULL, UNIQUE KEY envio(autor_id,chave)) ENGINE=InnoDB`);
    await q(`CREATE TABLE IF NOT EXISTS sst_epi_registros (id BIGINT AUTO_INCREMENT PRIMARY KEY, lote_id BIGINT NOT NULL, usuario_id BIGINT NOT NULL,
      estado VARCHAR(20) NOT NULL, ficha MEDIUMTEXT NOT NULL, versao CHAR(64) NOT NULL, anterior BIGINT NULL,
      entrega CHAR(24) NOT NULL, baixa CHAR(24) NULL, prova MEDIUMTEXT NULL, pdf MEDIUMBLOB NULL, pdf_hash CHAR(64) NULL,
      INDEX pessoa(usuario_id,id), INDEX status_entrega(estado,entrega), INDEX lote(lote_id), INDEX origem(anterior)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    await q(`CREATE TABLE IF NOT EXISTS sst_epi_selfies (registro_id BIGINT PRIMARY KEY, imagem MEDIUMBLOB NOT NULL,
      FOREIGN KEY (registro_id) REFERENCES sst_epi_registros(id)) ENGINE=InnoDB`);
    await q(`CREATE TABLE IF NOT EXISTS sst_epi_assinaturas_excluidas (
      id BIGINT AUTO_INCREMENT PRIMARY KEY, registro_id BIGINT NOT NULL, prova MEDIUMTEXT NOT NULL,
      pdf MEDIUMBLOB NOT NULL, pdf_hash CHAR(64) NOT NULL, selfie MEDIUMBLOB NULL,
      excluida_em CHAR(24) NOT NULL, autor_id BIGINT NOT NULL, autor_nome VARCHAR(160) NOT NULL, motivo VARCHAR(1500) NOT NULL,
      UNIQUE KEY comprovante(registro_id,pdf_hash), FOREIGN KEY (registro_id) REFERENCES sst_epi_registros(id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    await q(`CREATE TABLE IF NOT EXISTS sst_epi_eventos (id BIGINT AUTO_INCREMENT PRIMARY KEY, registro_id BIGINT NOT NULL, evento VARCHAR(32) NOT NULL,
      autor_id BIGINT NOT NULL, autor_nome VARCHAR(160) NOT NULL, instante CHAR(24) NOT NULL, detalhe VARCHAR(1500) NOT NULL,
      INDEX historico(registro_id,id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  })().catch(e=>{schema=null;throw e;});
}

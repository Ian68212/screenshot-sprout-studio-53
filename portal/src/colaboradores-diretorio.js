import { q } from "./db.js";
import { ensureProfilePhotoSchema } from "./profile-photo.js";

export async function colaboradoresAtivos() {
  await ensureProfilePhotoSchema();
  return q(`SELECT u.id,u.nome,u.email,u.foto_url,c.nome AS cargo,s.nome AS departamento
    FROM usuarios u LEFT JOIN setores s ON s.id=u.setor_id LEFT JOIN cargos c ON c.id=u.cargo_id
    WHERE u.ativo=1 ORDER BY s.nome,u.nome,u.id`);
}

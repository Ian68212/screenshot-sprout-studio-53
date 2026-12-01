import { ensureModuleAccess, moduleLevel } from "./module-access.js";
import { q } from "./db.js";

import { pedidoActions } from "./central-pedidos-config.js";

export function pedidoMode() {
  const mode = process.env.CENTRAL_PEDIDOS_MODE;
  return ["homologacao", "oficial"].includes(mode) ? mode : null;
}

export async function pedidoPermissions(usuario) {
  const level = await moduleLevel(usuario, "central-pedidos");
  if (level === "none") return {};
  const admin = level === "admin";
  if (usuario.perfil === "admin") return Object.fromEntries(Object.keys(pedidoActions).map(action => [action, true]));
  const rows = await q("SELECT modulo,nivel FROM usuario_acesso_modulo WHERE usuario_id=? AND modulo LIKE 'pedidos.%'", [usuario.id]);
  const overrides = new Map(rows.map(row => [row.modulo, row.nivel]));
  const permissions = Object.fromEntries(Object.keys(pedidoActions).map(action => {
    const override = overrides.get("pedidos." + action);
    const allowed = override === undefined ? admin || action === "visualizar" : override !== "none";
    return [action, allowed && (action !== "integracao" || admin)];
  }));
  return permissions.visualizar ? permissions : {};
}

export async function usuariosComAcesso() {
  await ensureModuleAccess();
  const users = await q(`SELECT u.id,u.nome,u.email,u.ativo,u.perfil FROM usuarios u
    LEFT JOIN usuario_acesso_modulo m ON m.usuario_id=u.id AND m.modulo='central-pedidos'
    WHERE u.ativo=1 AND (u.perfil='admin' OR m.nivel IN ('admin','colaborador')) ORDER BY u.nome`);
  const eligible = await Promise.all(users.map(async user => ({ ...user, permissions: await pedidoPermissions(user) })));
  return eligible.filter(user => user.permissions.visualizar);
}

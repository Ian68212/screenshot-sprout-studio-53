// Identidade única autorizada a administrar ou contornar o modo de manutenção.
// Não é uma credencial; a identidade vem exclusivamente da conta autenticada.
export const MAINTENANCE_OWNER_EMAIL = "arraian@rodrinoxpro.com.br";
export function isMaintenanceOwner(user) {
  return (user?.ativo === true || user?.ativo === 1) &&
    user.perfil === "admin" &&
    !user.senha_provisoria &&
    typeof user.email === "string" &&
    user.email.trim().toLowerCase() === MAINTENANCE_OWNER_EMAIL;
}

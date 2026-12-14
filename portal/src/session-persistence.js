// Persistência por inatividade: mantém o token opaco e o registro MySQL existente.
export function sessionPolicy(env = process.env) {
  const raw = Number(env.SESSION_IDLE_HOURS || 720);
  const hours = Number.isFinite(raw) && raw >= 1 ? Math.min(720, raw) : 720;
  const seconds = Math.floor(hours * 3600);
  return { seconds, renewAfter: Math.min(3600, Math.floor(seconds / 4)) };
}

export function cookieOptions(maxAge, env = process.env) {
  return { httpOnly: true, secure: env.NODE_ENV === "production", sameSite: "lax",
    path: env.BASE_PATH || "/colaborador", maxAge };
}

export function shouldRenew(remaining, policy) {
  return Number.isFinite(remaining) && remaining > 0 &&
    remaining <= policy.seconds - policy.renewAfter;
}

// Nunca recria um token vencido ou revogado; a operação é condicional e idempotente.
export async function renewSession(execute, tokenHash, policy) {
  return execute(
    `UPDATE sessoes x JOIN usuarios u ON u.id=x.usuario_id
        SET x.expira_em=DATE_ADD(NOW(), INTERVAL ? SECOND)
      WHERE x.token_hash=? AND x.expira_em>NOW()
        AND x.expira_em<=DATE_ADD(NOW(), INTERVAL ? SECOND)
        AND u.ativo=1 AND (u.bloqueado_ate IS NULL OR u.bloqueado_ate<=NOW())`,
    [policy.seconds, tokenHash, policy.seconds - policy.renewAfter],
  );
}

import { createBlingRegistryTable } from "../migrations/20261130-bling-registry.js";
import { isBlingId } from "./bling-finance.js";

import { normalizeCpf } from "./bling-catalog.js";

export function mountBlingRegistry(router, { guard, request, q, transaction, auditar }) {
  let migration;
  function ensureRegistry() {
    return migration ||= q(createBlingRegistryTable).catch(error => { migration = null; throw error; });
  }

  router.get("/cadastros-oficiais/colaboradores", guard(async (req, res) => {
    const term = typeof req.query.pesquisa === "string" ? req.query.pesquisa.trim() : "";
    if (term.length > 160) return res.sendStatus(400);
    await ensureRegistry();
    const pattern = "%" + term.replace(/[!%_]/g, "!$&") + "%";
    const rows = await q(`SELECT u.id, u.nome, u.email, u.ativo, s.nome AS setor, c.nome AS cargo,
      v.bling_contato_id AS blingId, v.vinculado_em AS linkedAt
      FROM usuarios u LEFT JOIN setores s ON s.id=u.setor_id LEFT JOIN cargos c ON c.id=u.cargo_id
      LEFT JOIN rp_bling_contact_links v ON v.usuario_id=u.id
      WHERE u.nome LIKE ? ESCAPE '!' OR u.email LIKE ? ESCAPE '!'
      ORDER BY u.nome, u.id LIMIT 51`, [pattern, pattern]);
    res.json({ data: rows.slice(0, 50), more: rows.length > 50 });
  }));

  router.post("/cadastros-oficiais/colaboradores/:id/vinculo", guard(async (req, res) => {
    if (!req.is("application/json") || req.get("origin") !== "https://rodrinoxpro.com.br") return res.sendStatus(403);
    const userId = Number(req.params.id);
    const { blingId, cpf, confirmar } = req.body ?? {};
    const document = normalizeCpf(cpf);
    if (!Number.isSafeInteger(userId) || userId <= 0 || userId > 2147483647 ||
        !/^\d+$/.test(req.params.id) || typeof blingId !== "string" || !isBlingId(blingId) ||
        !document || confirmar !== true) {
      return res.status(400).json({ erro: "Selecione o colaborador e o contato e confirme um CPF válido." });
    }

    await ensureRegistry();
    const response = await request("contatos/" + blingId);
    if (!response.ok) {
      await response.body?.cancel();
      return res.status([403, 404, 429].includes(response.status) ? response.status : 502)
        .json({ erro: "Não foi possível confirmar o contato no Bling." });
    }
    const contact = (await response.json())?.data;
    if (!contact || String(contact.id) !== blingId || contact.tipo !== "F" ||
        contact.situacao === "E" || normalizeCpf(contact.numeroDocumento) !== document) {
      return res.status(409).json({ erro: "O CPF informado não confere com um contato de pessoa física disponível no Bling." });
    }

    try {
      const outcome = await transaction(async execute => {
        const [user] = await execute("SELECT id FROM usuarios WHERE id=? FOR UPDATE", [userId]);
        if (!user) return "missing";
        const [current] = await execute("SELECT bling_contato_id FROM rp_bling_contact_links WHERE usuario_id=?", [userId]);
        if (current) return current.bling_contato_id === blingId ? "existing" : "conflict";
        await execute("INSERT INTO rp_bling_contact_links (usuario_id,bling_contato_id,vinculado_por) VALUES (?,?,?)",
          [userId, blingId, req.usuario.id]);
        await auditar(req.usuario.id, "bling.cadastro.vincular", "Colaborador " + userId + " · Contato Bling " + blingId, req.ip, execute);
        return "linked";
      });
      if (outcome === "missing") return res.status(404).json({ erro: "Colaborador não encontrado." });
      if (outcome === "conflict") return res.status(409).json({ erro: "Este colaborador já está vinculado a outro contato." });
      res.status(outcome === "linked" ? 201 : 200).json({ ok: true, usuarioId: userId, blingId });
    } catch (error) {
      if (error.code === "ER_DUP_ENTRY") return res.status(409).json({ erro: "Este contato já está vinculado a outro colaborador." });
      throw error;
    }
  }));
}

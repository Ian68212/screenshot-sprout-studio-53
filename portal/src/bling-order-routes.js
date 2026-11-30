import { createOrderRequestsTable } from "../migrations/20261130-bling-orders.js";
import { isBlingId } from "./bling-finance.js";
import {
  ORDER_PERMISSIONS, isOrderRequestId, orderFingerprint, orderPayload,
  salesOrderChanges, salesOrderEditableFields,
} from "./bling-orders.js";

const officialOrigin = req => req.is("application/json") && req.get("origin") === "https://rodrinoxpro.com.br";
const refused = new Set([400, 401, 403, 404, 405, 422, 429]);
const safeFailure = new Map([[400, 422], [401, 503], [403, 403], [404, 404], [429, 429]]);

function sendReceipt(res, row, status = 200) {
  if (row.state !== "confirmed") return res.status(status).json({ state: row.state });
  return res.status(status).json({ state: "confirmed", id: row.bling_id });
}

function remoteError(res, status, message) {
  return res.status(safeFailure.get(status) ?? 502).json({ erro: message, statusBling: status });
}

export function mountBlingOrders(router, { guard, request, q, lock, audit, configured, supplierType }) {
  let creation;
  function ensureRequests() {
    return creation ||= q(createOrderRequestsTable).catch(error => { creation = null; throw error; });
  }
  async function requestRow(resource, id) {
    const [row] = await q("SELECT user_id, fingerprint, state, bling_id FROM rp_bling_order_requests WHERE resource=? AND request_id=?", [resource, id]);
    return row;
  }

  for (const [resource, permission] of Object.entries(ORDER_PERMISSIONS)) {
    const base = "/pedidos/" + resource;
    const upstream = "pedidos/" + resource;
    router.get(base + "/envios/:id", guard(permission, async (req, res) => {
      const { id } = req.params;
      if (!isOrderRequestId(id)) return res.sendStatus(400);
      await ensureRequests();
      const row = await requestRow(resource, id);
      if (!row || Number(row.user_id) !== Number(req.usuario.id)) return res.sendStatus(404);
      sendReceipt(res, row);
    }));

    router.get(base + "/referencias/:type", guard(permission, async (req, res) => {
      const { type } = req.params;
      const term = typeof req.query.q === "string" ? req.query.q.trim() : "";
      if (!["produtos", "participantes"].includes(type) || term.length < 2 || term.length > 100) return res.sendStatus(400);
      if (!configured()) return res.sendStatus(503);
      const products = type === "produtos";
      const params = new URLSearchParams({ pagina: "1", limite: "25", [products ? "nome" : "pesquisa"]: term });
      if (!products && resource === "compras") {
        const typeId = await supplierType(res);
        if (!typeId) return;
        params.set("idTipoContato", String(typeId));
      }
      const response = await request((products ? "produtos" : "contatos") + "?" + params);
      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        return remoteError(res, response.status, "Não foi possível consultar os cadastros no Bling.");
      }
      const rows = (await response.json())?.data;
      if (!Array.isArray(rows)) return res.sendStatus(502);
      res.json({ data: rows.filter(row => isBlingId(row?.id) && typeof row.nome === "string" &&
        !["I", "E"].includes(row.situacao)).map(row => ({
        id: String(row.id), nome: row.nome,
        ...(products ? { codigo: row.codigo, unidade: row.unidade, ...(resource === "vendas" ? { preco: row.preco } : {}) } : {}),
      })) });
    }));

    router.post(base, guard(permission, async (req, res) => {
      if (!officialOrigin(req)) return res.sendStatus(403);
      const { requestId, pedido } = req.body ?? {};
      const payload = orderPayload(resource, pedido);
      if (!isOrderRequestId(requestId) || !payload) {
        return res.status(400).json({ state: "rejected", erro: "Confira as datas, o contato, os itens, as quantidades e os valores." });
      }
      if (!configured()) return res.status(503).json({ state: "rejected", erro: "A integração Bling ainda não está configurada." });
      await ensureRequests();
      const userId = req.usuario.id;
      const fingerprint = orderFingerprint(payload);
      return lock("pedido/" + resource + "/" + requestId, async () => {
        const saved = await requestRow(resource, requestId);
        if (saved) {
          if (Number(saved.user_id) !== Number(userId)) return res.sendStatus(404);
          if (saved.fingerprint !== fingerprint) {
            return res.status(409).json({ state: saved.state, erro: "Este envio já foi registrado com outros dados. Confira seu resultado antes de prosseguir." });
          }
          return sendReceipt(res, saved, saved.state === "confirmed" ? 200 : 409);
        }
        await q("INSERT INTO rp_bling_order_requests (resource,request_id,user_id,fingerprint) VALUES (?,?,?,?)",
          [resource, requestId, userId, fingerprint]);

        let response;
        let externalId;
        try {
          response = await request(upstream, { method: "POST", body: payload });
          if (response.ok) externalId = (await response.json())?.data?.id;
          else await response.body?.cancel().catch(() => {});
        } catch {
          // A falha pode ter ocorrido após o Bling aceitar o pedido.
        }
        if (response && refused.has(response.status)) {
          await q("DELETE FROM rp_bling_order_requests WHERE resource=? AND request_id=?", [resource, requestId]);
          await audit(userId, resource, "indisponivel", "PEDIDO_REJEITADO", ["status:" + response.status]).catch(() => {});
          return res.status(safeFailure.get(response.status) ?? 422).json({
            state: "rejected", statusBling: response.status,
            erro: response.status === 429 ? "O Bling atingiu o limite de consultas. Aguarde antes de enviar." : "O Bling recusou o pedido. Confira o cadastro, os dados e as permissões da integração.",
          });
        }
        const confirmed = isBlingId(externalId);
        const state = confirmed ? "confirmed" : "uncertain";
        const blingId = confirmed ? String(externalId) : null;
        await q("UPDATE rp_bling_order_requests SET state=?, bling_id=? WHERE resource=? AND request_id=?",
          [state, blingId, resource, requestId]);
        const audited = await audit(userId, resource, blingId ?? "indisponivel",
          confirmed ? "PEDIDO_CRIADO" : "PEDIDO_INCERTO", Object.keys(payload)).then(() => true, () => false);
        res.status(confirmed ? 201 : 502).json({
          state, ...(confirmed ? { id: blingId, ...(!audited ? { aviso: "Pedido confirmado. A auditoria ainda está pendente." } : {}) } : {}),
        });
      }, res);
    }));
  }

  const version = row => orderFingerprint({
    fields: salesOrderEditableFields(row), situation: row.situacao?.valor, date: row.data,
  });

  async function openSalesOrder(req, res) {
    if (!isBlingId(req.params.id)) { res.sendStatus(400); return null; }
    if (!configured()) { res.sendStatus(503); return null; }
    const upstream = await request("pedidos/vendas/" + req.params.id);
    if (!upstream.ok) {
      await upstream.body?.cancel().catch(() => {});
      remoteError(res, upstream.status, "Não foi possível abrir o pedido atual no Bling.");
      return null;
    }
    const row = (await upstream.json())?.data;
    if (String(row?.id) !== req.params.id || row.situacao?.valor !== 0) {
      res.status(409).json({ erro: "A edição é permitida para pedidos de venda em aberto." });
      return null;
    }
    return row;
  }

  router.get("/pedidos/vendas/:id/edicao", guard("bling.vendas.editar", async (req, res) => {
    const row = await openSalesOrder(req, res);
    if (row) res.json({ data: salesOrderEditableFields(row), versao: version(row) });
  }));

  router.patch("/pedidos/vendas/:id", guard("bling.vendas.editar", async (req, res) => {
    if (!officialOrigin(req)) return res.sendStatus(403);
    if (!isBlingId(req.params.id) || typeof req.body?.versao !== "string" || !/^[a-f0-9]{64}$/.test(req.body.versao)) return res.sendStatus(400);
    return lock("pedido/vendas/" + req.params.id, async () => {
      const row = await openSalesOrder(req, res);
      if (!row) return;
      if (req.body.versao !== version(row)) {
        return res.status(409).json({ erro: "O pedido mudou no Bling. Reabra a ficha para consultar a versão atual." });
      }
      const body = salesOrderChanges(req.body.dados, row);
      if (!body) return res.status(400).json({ erro: "Revise a previsão e as observações." });
      let response;
      try {
        response = await request("pedidos/vendas/" + req.params.id, { method: "PATCH", body });
      } catch {
        // Não reenviar uma gravação cujo resultado pode ter sido confirmado.
      }
      await response?.body?.cancel().catch(() => {});
      if (!response?.ok) {
        const status = response?.status;
        const declined = refused.has(status);
        await audit(req.usuario.id, "vendas", req.params.id, declined ? "EDICAO_RECUSADA" : "EDICAO_INCERTA", Object.keys(body)).catch(() => {});
        return remoteError(res, status, declined ? "O Bling recusou a edição." : "O resultado da edição não foi confirmado. Consulte o pedido no Bling.");
      }
      const audited = await audit(req.usuario.id, "vendas", req.params.id, "PEDIDO_EDITADO", Object.keys(body)).then(() => true, () => false);
      res.json({ ok: true, ...(!audited ? { aviso: "Alteração confirmada. A auditoria ainda está pendente." } : {}) });
    }, res);
  }));
}

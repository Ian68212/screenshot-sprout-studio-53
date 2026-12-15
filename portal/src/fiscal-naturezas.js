import { createHash } from "node:crypto";
import { q, transaction, auditar } from "./db.js";
import { emitenteProducao } from "./emitente-producao.js";
import { naturezaPadrao, regraNaturezaPadrao, validarNaturezaFiscal, validarPadroesNatureza, validarIdNatureza, validarVersaoNatureza, validarChaveNatureza, exigirNatureza, TIPOS_NATUREZA, PERFIS_PADRAO_NATUREZA, GRUPOS_NATUREZA, UFS_NATUREZA, COMPOSICOES_BASE, VARIAVEIS_NATUREZA } from "./fiscal-naturezas-model.js";
import { aplicarNatureza } from "./fiscal-naturezas-aplicacao.js";

let ready;
export async function prepararNaturezasFiscais() {
  return ready ??= (async () => {
    await q("CREATE TABLE IF NOT EXISTS rp_fiscal_natureza (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, cnpj CHAR(14) CHARACTER SET ascii NOT NULL, chave CHAR(36) CHARACTER SET ascii NOT NULL, descricao VARCHAR(60) NOT NULL, ativa TINYINT NOT NULL DEFAULT 1, dados MEDIUMTEXT NOT NULL, versao INT UNSIGNED NOT NULL DEFAULT 1, autor BIGINT UNSIGNED NOT NULL, atualizado_por BIGINT UNSIGNED NOT NULL, criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, atualizado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, UNIQUE KEY origem(cnpj,chave), KEY consulta(cnpj,ativa,id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
    await q("CREATE TABLE IF NOT EXISTS rp_fiscal_natureza_revisao (natureza BIGINT UNSIGNED NOT NULL, versao INT UNSIGNED NOT NULL, cnpj CHAR(14) CHARACTER SET ascii NOT NULL, dados MEDIUMTEXT NOT NULL, autor BIGINT UNSIGNED NOT NULL, criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(natureza,versao), KEY empresa(cnpj,natureza)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
    await q("CREATE TABLE IF NOT EXISTS rp_fiscal_natureza_padroes (cnpj CHAR(14) CHARACTER SET ascii PRIMARY KEY, dados TEXT NOT NULL, versao INT UNSIGNED NOT NULL DEFAULT 1, atualizado_por BIGINT UNSIGNED NULL, atualizado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
    await q("CREATE TABLE IF NOT EXISTS rp_fiscal_natureza_operacao (cnpj CHAR(14) CHARACTER SET ascii NOT NULL, chave CHAR(36) CHARACTER SET ascii NOT NULL, hash CHAR(64) CHARACTER SET ascii NOT NULL, autor BIGINT UNSIGNED NOT NULL, resposta MEDIUMTEXT NULL, criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(cnpj,chave)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
  })().catch(error => { ready = null; throw error; });
}
const defaultMap = () => Object.fromEntries(TIPOS_NATUREZA.map(k => [k, null]));
function companyId(raw) { exigirNatureza(typeof raw === "string" && /^\d{14}$/.test(raw), "emitente", "Configure o CNPJ do emitente antes de cadastrar naturezas.", 409); return raw; }
function decode(row) {
  exigirNatureza(row, "natureza", "Natureza não encontrada para este emitente.", 404);
  let data; try { data = JSON.parse(row.dados); } catch { exigirNatureza(false, "natureza", "O cadastro da natureza precisa ser revisado.", 409); }
  return { id: Number(row.id ?? row.natureza), versao: Number(row.versao), dados: validarNaturezaFiscal(data), ...(row.atualizado_em ? { atualizado_em: row.atualizado_em } : {}), ...(row.criado_em ? { criado_em: row.criado_em } : {}) };
}
async function read(run, cnpj, id, locked = false) {
  const [row] = await run("SELECT id,versao,dados,criado_em,atualizado_em FROM rp_fiscal_natureza WHERE cnpj=? AND id=?" + (locked ? " FOR UPDATE" : ""), [cnpj, validarIdNatureza(id)]);
  return decode(row);
}
export async function carregarVersaoNatureza(run, id, versao, cnpj) {
  companyId(cnpj); validarIdNatureza(id); validarVersaoNatureza(versao);
  const [row] = await run("SELECT natureza,versao,dados,criado_em FROM rp_fiscal_natureza_revisao WHERE cnpj=? AND natureza=? AND versao=?", [cnpj, Number(id), versao]);
  return decode(row);
}

// O servidor reconstrói a aplicação a partir da revisão imutável. Snapshot de
// navegador nunca é autoridade. Legados sem vínculo conservam seus dados.
export async function aplicarNaturezaNaFicha(run, tipo, dados, options = {}) {
  exigirNatureza(dados && typeof dados === "object" && !Array.isArray(dados), "dados", "Confira os dados da ficha.");
  if (!dados.naturezaId && !dados.naturezaVersao) {
    exigirNatureza(!dados.naturezaSnapshot, "naturezaSnapshot", "A ficha possui uma revisão de natureza sem vínculo. Reabra e aplique uma natureza válida.");
    return dados;
  }
  if (run === q) await prepararNaturezasFiscais();
  const id = validarIdNatureza(dados.naturezaId), versao = validarVersaoNatureza(Number(dados.naturezaVersao));
  const cnpj = companyId(options.cnpj ?? await emitenteProducao());
  if (options.exigirAtual) {
    const current = await read(run, cnpj, id, true);
    exigirNatureza(current.versao === versao && current.dados.ativa, "naturezaVersao", "A natureza foi alterada ou desativada. Reabra o cadastro e aplique a versão atual.", 409);
  }
  const nature = await carregarVersaoNatureza(run, id, versao, cnpj);
  return aplicarNatureza({ natureza: nature, tipo, dados }).dados;
}
export async function naturezaPadraoParaTipo(run, tipo, cnpj) {
  exigirNatureza(TIPOS_NATUREZA.includes(tipo), "tipo", "Tipo de nota inválido."); companyId(cnpj);
  const [row] = await run("SELECT dados FROM rp_fiscal_natureza_padroes WHERE cnpj=?", [cnpj]);
  if (!row) return null;
  let map; try { map = validarPadroesNatureza(JSON.parse(row.dados)); } catch { exigirNatureza(false, "padroes", "As naturezas padrão precisam ser revisadas.", 409); }
  if (!map[tipo]) return null; const nature = await read(run, cnpj, map[tipo]);
  exigirNatureza(nature.dados.ativa, "padroes", "A natureza padrão está inativa. Revise as configurações globais.", 409); return nature;
}
async function defaults(run, cnpj, locked = false) {
  await run("INSERT IGNORE INTO rp_fiscal_natureza_padroes(cnpj,dados) VALUES(?,?)", [cnpj, JSON.stringify(defaultMap())]);
  const [row] = await run("SELECT dados,versao FROM rp_fiscal_natureza_padroes WHERE cnpj=?" + (locked ? " FOR UPDATE" : ""), [cnpj]);
  return { versao: Number(row.versao), padroes: validarPadroesNatureza(JSON.parse(row.dados)) };
}
export function servicoNaturezasFiscais(deps = {}) {
  const query = deps.q ?? q, transact = deps.transaction ?? transaction, audit = deps.auditar ?? auditar, prepare = deps.preparar ?? prepararNaturezasFiscais, issuer = deps.emitente ?? emitenteProducao;
  const foundation = async () => { await prepare(); return companyId(await issuer()); };
  async function operation(run, cnpj, key, actor, payload, execute) {
    const hash = createHash("sha256").update(JSON.stringify(payload)).digest("hex");
    await run("INSERT INTO rp_fiscal_natureza_operacao(cnpj,chave,hash,autor) VALUES(?,?,?,?) ON DUPLICATE KEY UPDATE chave=chave", [cnpj, key, hash, actor.id]);
    const [op] = await run("SELECT hash,autor,resposta FROM rp_fiscal_natureza_operacao WHERE cnpj=? AND chave=? FOR UPDATE", [cnpj, key]);
    exigirNatureza(op?.hash === hash && String(op.autor) === String(actor.id), "chave", "Esta operação já foi utilizada com outros dados. Reabra o formulário.", 409);
    if (op.resposta) return JSON.parse(op.resposta);
    const result = await execute();
    await run("UPDATE rp_fiscal_natureza_operacao SET resposta=? WHERE cnpj=? AND chave=?", [JSON.stringify(result), cnpj, key]); return result;
  }
  async function revision(run, cnpj, saved, actor) {
    await run("INSERT INTO rp_fiscal_natureza_revisao(natureza,versao,cnpj,dados,autor) VALUES(?,?,?,?,?)", [saved.id, saved.versao, cnpj, JSON.stringify(saved.dados), actor.id]);
  }
  return {
    async listar(filters = {}) {
      const cnpj = await foundation(), busca = String(filters.busca || "").trim(), situacao = filters.situacao || "ativas", pagina = Number(filters.pagina || 1), limite = Number(filters.limite || 50);
      exigirNatureza(busca.length <= 120 && !/[\u0000-\u001f]/.test(busca) && ["ativas", "inativas", "todas"].includes(situacao) && Number.isSafeInteger(pagina) && pagina > 0 && pagina <= 100000 && Number.isSafeInteger(limite) && limite > 0 && limite <= 50, "filtros", "Confira os filtros da consulta de naturezas.");
      const where = "cnpj=?" + (situacao === "todas" ? "" : " AND ativa=?") + (busca ? " AND LOCATE(LOWER(?),LOWER(descricao))>0" : "");
      const args = [cnpj, ...(situacao === "todas" ? [] : [situacao === "ativas" ? 1 : 0]), ...(busca ? [busca] : [])];
      const rows = await query("SELECT id,versao,dados,criado_em,atualizado_em FROM rp_fiscal_natureza WHERE " + where + " ORDER BY descricao,id LIMIT " + limite + " OFFSET " + ((pagina - 1) * limite), args);
      const [count] = await query("SELECT COUNT(*) total FROM rp_fiscal_natureza WHERE " + where, args);
      return { registros: rows.map(decode), total: Number(count.total), pagina, limite };
    },
    async obter(id) { const cnpj = await foundation(); return read(query, cnpj, id); },
    async salvar(body, actor) {
      const key = validarChaveNatureza(body?.chave), data = validarNaturezaFiscal(body?.dados), id = body.id == null ? null : validarIdNatureza(body.id), versao = id ? validarVersaoNatureza(body.versao) : null;
      const cnpj = await foundation();
      return transact(run => operation(run, cnpj, key, actor, { acao: "salvar", id, versao, dados: data }, async () => {
        let saved;
        if (id) {
          const old = await read(run, cnpj, id, true); exigirNatureza(old.versao === versao, "versao", "A natureza foi alterada em outra sessão. Reabra o cadastro para conferir.", 409);
          const map = await defaults(run, cnpj, true), linked = TIPOS_NATUREZA.filter(type => map.padroes[type] === id);
          exigirNatureza(data.ativa || !linked.length, "ativa", "Troque a natureza padrão nas configurações globais antes de desativá-la.", 409);
          for (const type of linked) exigirNatureza(data.tipo === (type === "Entrada" ? "entrada" : "saida") && data.devolucao === (type === "Devolução"), "tipo", "Troque a natureza padrão de " + type + " antes de mudar o tipo ou a indicação de devolução.", 409);
          for(const [key,meta] of Object.entries(PERFIS_PADRAO_NATUREZA)) if(map.padroes[key]===id) exigirNatureza(data.tipo===meta.tipo&&data.devolucao===meta.devolucao,"tipo","Troque "+meta.label+" antes de mudar o tipo ou a devolução.",409);
          await run("UPDATE rp_fiscal_natureza SET descricao=?,ativa=?,dados=?,versao=versao+1,atualizado_por=? WHERE cnpj=? AND id=?", [data.descricao, data.ativa ? 1 : 0, JSON.stringify(data), actor.id, cnpj, id]); saved = { id, versao: versao + 1, dados: data };
        } else {
          const row = await run("INSERT INTO rp_fiscal_natureza(cnpj,chave,descricao,ativa,dados,autor,atualizado_por) VALUES(?,?,?,?,?,?,?)", [cnpj, key, data.descricao, data.ativa ? 1 : 0, JSON.stringify(data), actor.id, actor.id]); saved = { id: Number(row.insertId), versao: 1, dados: data };
        }
        await revision(run, cnpj, saved, actor); await audit(actor.id, id ? "fiscal_natureza_alterada" : "fiscal_natureza_criada", saved.id + "/v" + saved.versao, actor.ip, run); return saved;
      }));
    },
    async estado(idRaw, body, actor) {
      const id = validarIdNatureza(idRaw), versao = validarVersaoNatureza(body?.versao), key = validarChaveNatureza(body?.chave); exigirNatureza(typeof body.ativa === "boolean", "ativa", "Confira a situação da natureza.");
      const cnpj = await foundation();
      return transact(run => operation(run, cnpj, key, actor, { acao: "estado", id, versao, ativa: body.ativa }, async () => {
        const old = await read(run, cnpj, id, true); exigirNatureza(old.versao === versao, "versao", "A natureza foi alterada. Atualize a consulta.", 409);
        if (!body.ativa) { const map = await defaults(run, cnpj, true); exigirNatureza(!Object.values(map.padroes).includes(id), "ativa", "Troque a natureza padrão nas configurações globais antes de desativá-la.", 409); }
        const saved = { id, versao: versao + 1, dados: { ...old.dados, ativa: body.ativa } };
        await run("UPDATE rp_fiscal_natureza SET ativa=?,dados=?,versao=versao+1,atualizado_por=? WHERE cnpj=? AND id=?", [body.ativa ? 1 : 0, JSON.stringify(saved.dados), actor.id, cnpj, id]);
        await revision(run, cnpj, saved, actor); await audit(actor.id, body.ativa ? "fiscal_natureza_ativada" : "fiscal_natureza_desativada", id + "/v" + saved.versao, actor.ip, run); return saved;
      }));
    },
    async padroes() { const cnpj = await foundation(); return defaults(query, cnpj); },
    async salvarPadroes(body, actor) {
      const map = validarPadroesNatureza(body?.padroes), versao = validarVersaoNatureza(body?.versao), key = validarChaveNatureza(body?.chave), cnpj = await foundation();
      return transact(run => operation(run, cnpj, key, actor, { acao: "padroes", padroes: map, versao }, async () => {
        const current = await defaults(run, cnpj, true); exigirNatureza(current.versao === versao, "versao", "Os padrões foram alterados. Reabra as configurações globais.", 409);
        for (const id of [...new Set(Object.values(map).filter(Boolean))].sort((a, b) => a - b)) {
          const nature = await read(run, cnpj, id, true); exigirNatureza(nature.dados.ativa, "padroes", "Selecione somente naturezas ativas como padrão.");
          for (const type of TIPOS_NATUREZA.filter(t => map[t] === id)) exigirNatureza(nature.dados.tipo === (type === "Entrada" ? "entrada" : "saida") && nature.dados.devolucao === (type === "Devolução"), "padroes." + type, "A natureza selecionada não corresponde ao tipo " + type + ".");
          for (const [key,meta] of Object.entries(PERFIS_PADRAO_NATUREZA)) if(map[key] === id) exigirNatureza(nature.dados.tipo===meta.tipo&&nature.dados.devolucao===meta.devolucao,"padroes."+key,"A natureza não corresponde ao tipo exigido por "+meta.label+".");
        }
        await run("UPDATE rp_fiscal_natureza_padroes SET dados=?,versao=versao+1,atualizado_por=? WHERE cnpj=?", [JSON.stringify(map), actor.id, cnpj]);
        await audit(actor.id, "fiscal_naturezas_padroes", "v" + (versao + 1), actor.ip, run); return { versao: versao + 1, padroes: map };
      }));
    },
    async aplicar(body) {
      const id = validarIdNatureza(body?.id), versao = validarVersaoNatureza(body?.versao), cnpj = await foundation();
      exigirNatureza(TIPOS_NATUREZA.includes(body.tipo), "tipo", "Selecione um tipo de NF-e válido.");
      const current = await read(query, cnpj, id); exigirNatureza(current.versao === versao && current.dados.ativa, "versao", "A natureza foi alterada ou desativada. Reabra a seleção e confira a versão atual.", 409);
      return aplicarNatureza({ natureza: current, tipo: body.tipo, dados: body.dados });
    }
  };
}

export function mountNaturezasFiscais(router, wrap, service = servicoNaturezasFiscais()) {
  const root = "/fiscal/central/naturezas";
  const guarded = fn => wrap(async (req, res) => {
    if (!req.usuario) return res.sendStatus(401);
    if (!req.usuario.ativo || req.usuario.senha_provisoria || (req.usuario.perfil !== "admin" && !(req.fiscalAccess?.acesso && (req.method === "GET" || req.method === "HEAD" || (req.fiscalAccess.emitir && req.method === "POST" && req.path === root+"/aplicar"))))) return res.sendStatus(403);
    if (req.method === "POST" && (!req.is("application/json") || req.get("origin") !== "https://rodrinoxpro.com.br")) return res.sendStatus(403);
    res.set("Cache-Control", "private, no-store");
    try { return await fn(req, res); } catch (error) {
      if (["ER_LOCK_DEADLOCK", "ER_LOCK_WAIT_TIMEOUT", "ER_DUP_ENTRY"].includes(error.code)) return res.status(409).json({ erro: "O cadastro está sendo alterado em outra operação. Reabra a natureza e confira a versão atual." });
      if (error.status >= 400 && error.status < 500) return res.status(error.status).json({ erro: error.message, codigo: error.codigo, pendencias: error.pendencias });
      throw error;
    }
  });
  const actor = req => ({ id: req.usuario.id, ip: req.ip });
  router.get(root + "/modelo", guarded(async (_req, res) => res.json({ dados: naturezaPadrao(), regra: regraNaturezaPadrao(), grupos: GRUPOS_NATUREZA, tipos: TIPOS_NATUREZA, ufs: UFS_NATUREZA, composicoes: COMPOSICOES_BASE, variaveis: VARIAVEIS_NATUREZA })));
  router.get(root + "/padroes", guarded(async (_req, res) => res.json(await service.padroes())));
  router.post(root + "/padroes", guarded(async (req, res) => res.json(await service.salvarPadroes(req.body, actor(req)))));
  router.post(root + "/aplicar", guarded(async (req, res) => res.json(await service.aplicar(req.body))));
  router.get(root, guarded(async (req, res) => res.json(await service.listar(req.query))));
  router.post(root, guarded(async (req, res) => res.json(await service.salvar(req.body, actor(req)))));
  router.post(root + "/:id/estado", guarded(async (req, res) => res.json(await service.estado(req.params.id, req.body, actor(req)))));
  router.get(root + "/:id", guarded(async (req, res) => res.json(await service.obter(req.params.id))));
}

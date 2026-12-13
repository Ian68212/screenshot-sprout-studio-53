import { createHash, randomUUID } from "node:crypto";
import { ErroHomologacao } from "./nfe-a1.js";
import { gerarXmlPreparacao, ErroFiscalPreparacao } from "./nfe-preparacao-xml.js";
import { carregarEmitenteFiscal } from "./nfe-emitente-fiscal.js";
import { certificadoProducaoDisponivel } from "./nfe-certificado-producao.js";
import { aplicarNaturezaNaFicha } from "./fiscal-naturezas.js";
import { ErroNaturezaFiscal } from "./fiscal-naturezas-model.js";

const base = "/fiscal/producao";
const hash = value => createHash("sha256").update(value).digest("hex");
const reject = (codigo, message, status = 409) => { throw new ErroHomologacao(codigo, message, status); };
const publicNote = note => ({ chave: note.chave, hash: note.hash, numero: Number(note.numero), serie: Number(note.serie),
  destinatario: note.destinatario, documento: note.documento, valor: note.valor });
const rejectionCodes = new Set(["215", "225", "590", "591", "610", "629", "630", "696", "778", "806"]);

export function fichaFiscalEditavel(note) {
  return !!note.preparacao && !note.protocolo && (
    note.estado === "rascunho" && !note.assinada ||
    note.estado === "rejeitada" && rejectionCodes.has(String(note.codigo))
  );
}

export function codigoNumericoPreparacao(cnpj, chave) {
  return (BigInt("0x" + hash(cnpj + "/" + chave).slice(0, 16)) % 100000000n).toString().padStart(8, "0");
}

// Dependências injetadas tornam os testes transacionais independentes de banco
// real, certificado e SEFAZ. O mesmo serviço atende validação e geração.
export function servicoEnvioPreparacoes(deps) {
  const { q, transaction, auditar, preparar, emitente, historico, bloquearSequencia, proximoManual, ultimoExterno } = deps;
  const profile = deps.perfil || carregarEmitenteFiscal;
  const generate = deps.gerar || gerarXmlPreparacao;
  async function foundation() {
    await preparar();
    const cnpj = await emitente(), hist = await historico(cnpj);
    return { cnpj, hist };
  }
  function validRequest(id, body, confirmation = false) {
    if (!/^[1-9]\d{0,15}$/.test(String(id)) || !Number.isSafeInteger(Number(id)) ||
        !Number.isSafeInteger(body?.versao) || body.versao < 1)
      reject("REQUISICAO_INVALIDA", "Atualize a lista e reabra a nota para conferir sua versão.", 400);
    if (confirmation && body.confirmar !== true)
      reject("CONFIRMACAO", "Confirme a operação na nota selecionada.", 400);
  }
  async function read(run, id, versao, cnpj, locked = false) {
    const [row] = await run("SELECT id,chave,tipo,ambiente,dados,versao,criado_em,atualizado_em FROM rp_fiscal_preparacao WHERE id=?" + (locked ? " FOR UPDATE" : ""), [Number(id)]);
    if (!row) reject("PREPARACAO_AUSENTE", "A ficha da nota não foi encontrada. Atualize a lista.", 404);
    if (Number(row.versao) !== versao) reject("VERSAO_ALTERADA", "A nota foi alterada. Reabra a ficha e confira a versão atual.");
    let dados;
    try { dados = JSON.parse(row.dados); } catch { reject("PREPARACAO_INVALIDA", "A ficha da nota precisa ser revisada.", 422); }
    if (row.ambiente !== "producao" || ["Entrada", "Serviço"].includes(row.tipo) ||
        String(dados.serie) !== "1" || !["", "Emissão própria", "NF-e", "Exportação"].includes(dados.tipoSaida || ""))
      reject("PERFIL_EMISSAO", "Este envio atende NF-e própria de saída em produção, série 1. Confira o tipo, o ambiente e a série da nota.", 422);
    const [reservation] = await run("SELECT cnpj,numero,chave_fiscal FROM rp_nfe_reserva_manual WHERE preparacao=?" + (locked ? " FOR UPDATE" : ""), [Number(id)]);
    if (!reservation || reservation.cnpj !== cnpj || Number(reservation.numero) !== Number(dados.numero))
      reject("RESERVA_MANUAL", "Salve a nota com uma reserva de numeração válida para o emitente antes de enviar.");
    return { ...row, dados, reservation };
  }
  function available(pre, hist) {
    if (Number(pre.reservation.numero) <= ultimoExterno)
      reject("NUMERACAO_EXTERNA", "A numeração " + pre.reservation.numero + " já foi utilizada externamente. A última emissão externa informada é " + ultimoExterno + ". Reserve o próximo número disponível para esta ficha.");
    if (hist.usadas.has("1/" + pre.reservation.numero))
      reject("NUMERO_OCUPADO", "Esta numeração já consta no histórico fiscal. Reserve o próximo número disponível para esta ficha.");
  }
  async function candidate(run, pre, cnpj) {
    // Resolve immutable rules again before XML generation; browser snapshots
    // are an audit reference, never a source of tax authority.
    if(pre.dados.naturezaId||pre.dados.naturezaVersao||pre.dados.naturezaSnapshot){
      const apply=deps.aplicarNatureza||aplicarNaturezaNaFicha;
      pre={...pre,dados:await apply(run,pre.tipo,pre.dados,{cnpj})};
      if(String(pre.dados.serie)!=="1"||Number(pre.dados.numero)!==Number(pre.reservation.numero))
        reject("NATUREZA_RESERVA", "A série ou o número resultante da natureza diverge da reserva desta nota. Revise a natureza antes de emitir.", 422);
    }
    const issuer = await profile(run, cnpj);
    const note = generate({ preparacao: pre, emitenteXml: issuer.xml, cnpj, ambiente: "1",
      codigoNumerico: codigoNumericoPreparacao(cnpj, pre.chave), agora: pre.atualizado_em || pre.criado_em });
    const revisao = hash(JSON.stringify({ id: String(pre.id), versao: Number(pre.versao), hash: note.hash, emitente: hash(issuer.xml) }));
    return { note, revisao, issuer };
  }
  return {
    async contexto() {
      const { cnpj, hist } = await foundation();
      const issuer = await profile(q, cnpj);
      return { certificadoConfigurado: await certificadoProducaoDisponivel(), emitente: issuer.resumo,
        ultimoExterno, proximoNumero: await proximoManual(q, cnpj, hist) };
    },
    async validar(id, body) {
      validRequest(id, body);
      const { cnpj, hist } = await foundation();
      const pre = await read(q, id, body.versao, cnpj);
      if (pre.reservation.chave_fiscal) reject("NOTA_JA_PREPARADA", "O XML desta nota já está preparado. Atualize a lista e abra a nota fiscal para consultar ou enviar.");
      available(pre, hist);
      const { note, revisao, issuer } = await candidate(q, pre, cnpj);
      return { valida: true, versao: Number(pre.versao), revisao,
        resumo: { numero: note.numero, serie: note.serie, destinatario: note.destinatario,
          documento: note.documento, valor: note.valor, itens: note.itens, emitente: issuer.resumo } };
    },
    async gerar(id, body, actor) {
      validRequest(id, body, true);
      if (!/^[a-f0-9]{64}$/.test(body.revisao || "")) reject("REVISAO", "Confira a nota antes de enviar.", 400);
      const { cnpj, hist } = await foundation();
      return transaction(async run => {
        await bloquearSequencia(run, cnpj);
        const pre = await read(run, id, body.versao, cnpj, true);
        const [existing] = await run("SELECT chave,hash,numero,serie,destinatario,valor FROM rp_nfe_producao WHERE cnpj=? AND serie=1 AND numero=? FOR UPDATE", [cnpj, Number(pre.reservation.numero)]);
        if (existing || pre.reservation.chave_fiscal) {
          const [link] = await run("SELECT versao,revisao,chave,xml_hash FROM rp_nfe_preparacao_envio WHERE preparacao=?", [Number(id)]);
          if (existing && existing.chave === pre.reservation.chave_fiscal && existing.chave === link?.chave && existing.hash === link.xml_hash && Number(link.versao) === body.versao && link.revisao === body.revisao)
            return publicNote({ ...existing, documento: String(pre.dados.documento || "").replace(/\D/g, "") });
          reject("NOTA_JA_PREPARADA", "Esta reserva já possui um XML diferente. Atualize a lista e consulte a nota existente.");
        }
        available(pre, hist);
        const { note, revisao } = await candidate(run, pre, cnpj);
        if (revisao !== body.revisao) reject("REVISAO_ALTERADA", "O cadastro fiscal ou os dados da nota mudaram após a conferência. Confira a nota novamente.");
        await run("INSERT INTO rp_nfe_producao(chave,cnpj,serie,numero,hash,xml,destinatario,valor,autor,estado) VALUES(?,?,?,?,?,?,?,?,?,'rascunho')",
          [note.chave, cnpj, note.serie, note.numero, note.hash, note.xml, note.destinatario, note.valor, actor.id]);
        await run("UPDATE rp_nfe_reserva_manual SET chave_fiscal=? WHERE preparacao=? AND chave_fiscal IS NULL", [note.chave, Number(id)]);
        await run("INSERT INTO rp_nfe_preparacao_envio(preparacao,versao,revisao,chave,xml_hash) VALUES(?,?,?,?,?)", [Number(id), body.versao, revisao, note.chave, note.hash]);
        await auditar(actor.id, "nfe_xml_gerado_da_ficha", JSON.stringify({ preparacao: Number(id), versao: pre.versao, chave: note.chave, hash: note.hash }), actor.ip, run);
        return publicNote(note);
      });
    },
    async renumerar(id, body, actor) {
      validRequest(id, body, true);
      const { cnpj, hist } = await foundation();
      return transaction(async run => {
        await bloquearSequencia(run, cnpj);
        const pre = await read(run, id, body.versao, cnpj, true);
        if (pre.reservation.chave_fiscal) reject("NOTA_JA_PREPARADA", "A nota já possui XML fiscal. Consulte a situação da mesma chave antes de qualquer alteração.");
        const old = Number(pre.reservation.numero);
        const [existing] = await run("SELECT chave FROM rp_nfe_producao WHERE cnpj=? AND serie=1 AND numero=? FOR UPDATE", [cnpj, old]);
        if (existing) reject("NOTA_JA_PREPARADA", "Já existe um XML fiscal para esta reserva. Consulte a mesma chave; a numeração não foi alterada.");
        if (old > ultimoExterno && !hist.usadas.has("1/" + old))
          reject("NUMERO_DISPONIVEL", "A reserva atual está disponível e pode ser utilizada. Nenhum novo número foi reservado.");
        const next = await proximoManual(run, cnpj, hist);
        if (!Number.isSafeInteger(next) || next < 1 || next > 999999999)
          reject("SERIE_ESGOTADA", "A numeração da série precisa ser revisada antes de continuar.");
        pre.dados.numero = String(next);
        await run("UPDATE rp_nfe_reserva_manual SET numero=? WHERE preparacao=? AND chave_fiscal IS NULL", [next, Number(id)]);
        await run("UPDATE rp_fiscal_preparacao SET dados=?,versao=versao+1 WHERE id=? AND versao=?", [JSON.stringify(pre.dados), Number(id), body.versao]);
        await auditar(actor.id, "nfe_reserva_renumerada", JSON.stringify({ preparacao: Number(id), serie: 1, anterior: old, numero: next, motivo: "Número ocupado externamente" }), actor.ip, run);
        return { id: Number(id), numeroAnterior: old, numero: next, serie: 1, versao: body.versao + 1 };
      });
    },
    async revisar(chave, body, actor) {
      if (!/^\d{44}$/.test(chave || "") || !/^[a-f0-9]{64}$/.test(body?.hash || "") || body.confirmar !== true)
        reject("REVISAO", "Selecione a nota e confirme a revisão de sua ficha.", 400);
      const { cnpj } = await foundation();
      return transaction(async run => {
        await bloquearSequencia(run, cnpj);
        const [note] = await run("SELECT chave,hash,numero,serie,estado,assinada,protocolo,codigo FROM rp_nfe_producao WHERE cnpj=? AND chave=? FOR UPDATE", [cnpj, chave]);
        const [link] = await run("SELECT preparacao,versao FROM rp_nfe_preparacao_envio WHERE chave=?", [chave]);
        if (!note || note.hash !== body.hash || !link || !fichaFiscalEditavel({ ...note, preparacao: link.preparacao }))
          reject("REVISAO_BLOQUEADA", "A nota pode estar em processamento ou já ter sido autorizada. Consulte a mesma chave antes de revisar; nenhum dado foi alterado.");
        const pre = await read(run, link.preparacao, Number(link.versao), cnpj, true);
        if (pre.reservation.chave_fiscal !== chave) reject("RESERVA_MANUAL", "A ficha e a chave fiscal não correspondem. Atualize a lista.");
        if (note.assinada) await run("INSERT INTO rp_nfe_producao_revisao(chave,assinada,codigo,motivo,autor) SELECT chave,assinada,codigo,motivo,autor FROM rp_nfe_producao WHERE chave=?", [chave]);
        await run("DELETE FROM rp_nfe_preparacao_envio WHERE preparacao=?", [Number(pre.id)]);
        await run("UPDATE rp_nfe_reserva_manual SET chave_fiscal=NULL WHERE preparacao=? AND chave_fiscal=?", [Number(pre.id), chave]);
        await run("DELETE FROM rp_nfe_producao WHERE cnpj=? AND chave=? AND hash=?", [cnpj, chave, body.hash]);
        await run("UPDATE rp_fiscal_preparacao SET versao=versao+1 WHERE id=? AND versao=?", [Number(pre.id), Number(pre.versao)]);
        await auditar(actor.id, "nfe_revisar_ficha", JSON.stringify({ preparacao: Number(pre.id), chave, hash: body.hash, codigo: note.codigo || null }), actor.ip, run);
        return { id: Number(pre.id), tipo: pre.tipo, ambiente: pre.ambiente, dados: pre.dados,
          versao: Number(pre.versao) + 1, reservado: Number(pre.reservation.numero) };
      });
    },
  };
}

export function mountEnvioPreparacoes(router, wrap, deps) {
  const service = servicoEnvioPreparacoes(deps);
  const handle = handler => wrap(async (req, res) => {
    try { return res.json(await handler(req)); }
    catch (error) {
      if (error instanceof ErroHomologacao || (error instanceof ErroFiscalPreparacao || error instanceof ErroNaturezaFiscal))
        return res.status(error.status || 422).json({ erro: error.message, codigo: error.codigo, ...(error.pendencias ? { pendencias: error.pendencias } : {}) });
      if (error.code === "ER_DUP_ENTRY") return res.status(409).json({ codigo: "NUMERO_OCUPADO", erro: "A numeração já pertence a outra nota. Atualize a lista para consultar a reserva." });
      const ref = randomUUID().slice(0, 8);
      console.warn("[nfe-ficha]", { ref, codigo: error.code || error.name });
      return res.status(500).json({ codigo: "RETORNO_INDEFINIDO", erro: "Não foi possível confirmar a operação. Atualize a lista e consulte a mesma nota antes de repetir. Referência " + ref + "." });
    }
  });
  router.get(base + "/envio/contexto", handle(() => service.contexto()));
  router.post(base + "/preparacoes/:id/validar", handle(req => service.validar(req.params.id, req.body)));
  router.post(base + "/preparacoes/:id/gerar", handle(req => service.gerar(req.params.id, req.body, { id: req.usuario.id, ip: req.ip })));
  router.post(base + "/preparacoes/:id/renumerar", handle(req => service.renumerar(req.params.id, req.body, { id: req.usuario.id, ip: req.ip })));
  router.post(base + "/notas/:chave/revisar-ficha", handle(req => service.revisar(req.params.chave, req.body, { id: req.usuario.id, ip: req.ip })));
}

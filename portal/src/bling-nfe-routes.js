import {execFile} from "node:child_process";
import {fileURLToPath} from "node:url";
import {createHash} from "node:crypto";
import { zipSync } from "fflate";
import { PDFDocument } from "pdf-lib";
import { createNfeMovementsTable } from "../migrations/20261201-bling-nfe-movimentos.js";
import { createNfeOpsTable } from "../migrations/20261201-bling-nfe-ops.js";
import { isBlingId } from "./bling-finance.js";
import { serviceFiscalNumberExists, serviceOperationExists } from "./service-order-operations.js";
import { mountManualNfe } from "./bling-nfe-manual.js";
import { readBlingFiscalDocument } from "./bling-fiscal.js";
import { filterOutgoing, fiscalKey, nfeListPath, nfeOutFilters, nfeOutRow, nfeSelection, statusNfe } from "./bling-nfe-saidas.js";

const prefix = "/fiscal/saidas";
const pageSize = 20;
const maxBlingPages = 6;
const writeActions = {
  gerar: { permission: "incluir", method: "POST", path: id => "pedidos/vendas/" + id + "/gerar-nfe" },
  enviar: { permission: "enviar", method: "POST", path: id => "nfe/" + id + "/enviar?enviarEmail=false" },
  excluir: { permission: "excluir", method: "DELETE", path: id => "nfe?" + new URLSearchParams({ "idsNotas[]": id }) },
};
const refusedStatuses = new Set([400, 401, 403, 404, 422, 429]);
const officialOrigin = req => req.is("application/json") && req.get("origin") === "https://rodrinoxpro.com.br";

class BlingFailure extends Error {
  constructor(status) { super("Bling request failed"); this.status = status; }
}

function requestFailed(res, error, message) {
  return res.status([403, 404, 429].includes(error.status) ? error.status : 502)
    .json({ erro: message, statusBling: error.status ?? null });
}

export function mountBlingOutgoingNfe(router, { guard, request, cachedDetail, readStored, saveStored, q, lock, audit, configured }) {
  const activeLists = new Map();
  let operationSchema;
  let movementsSchema;

  async function getJson(path) {
    const response = await request(path);
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw new BlingFailure(response.status);
    }
    return (await response.json())?.data;
  }

  async function fiscalWorker(op,key,xml,text="") {
    return new Promise((resolve,reject)=>{
      const child=execFile("php",[fileURLToPath(new URL("../fiscal/operacao.php",import.meta.url))],{timeout:45000,maxBuffer:12*1024*1024,encoding:"buffer"},(error,output)=>error?reject(new Error("Processador fiscal indisponível ou retorno não confirmado.")):resolve(output));
      child.stdin.on("error",()=>{});
      child.stdin.end(JSON.stringify({op,key,xml:Buffer.from(xml).toString("base64"),texto:text}));
    });
  }
  for(const [op,permission] of [["cancelar","cancelar"],["correcao","corrigir"],["simplificado","exportar"]]){
    router.post(prefix+"/processar/"+op+"/:id",guard("bling.fiscal."+permission,async(req,res)=>{
      if(!officialOrigin(req)||!isBlingId(req.params.id))return res.sendStatus(403);
      const id=req.params.id,text=String(req.body?.texto||"").trim();
      if(op!=="simplificado" && (req.body?.confirmar!==true||text.length<15||text.length>(op==="cancelar"?255:1000)))return res.status(400).json({erro:"Confira o texto do evento e confirme a operação."});
      if(op!=="simplificado" && (!process.env.SEFAZ_PFX_BASE64||!process.env.SEFAZ_CNPJ||!["1","2"].includes(process.env.SEFAZ_TPAMB)))return res.status(503).json({erro:"Certificado, CNPJ e ambiente da SEFAZ precisam estar configurados no servidor."});
      try{
        const note=await getJson("nfe/"+id),key=note?.chaveAcesso;
        if(String(note?.id)!==id||Number(note.tipo)!==1||!fiscalKey(key))return res.status(422).json({erro:"A nota selecionada precisa de uma chave de saída válida."});
        const source=await request("nfe/documento/"+key+"?formato=xml");
        if(!source.ok){await source.body?.cancel();return res.status(502).json({erro:"XML autorizado indisponível."})}
        const xml=await readBlingFiscalDocument(source,"xml");
        if(op==="simplificado"){
          const pdf=await fiscalWorker(op,key,xml);
          if(pdf.subarray(0,5).toString()!=="%PDF-")throw Error();
          return res.type("application/pdf").send(pdf);
        }
        return await lock("nfe/nota/"+id,async()=>{
          await q("CREATE TABLE IF NOT EXISTS rp_eventos_sefaz (chave CHAR(44), operacao VARCHAR(12), hash CHAR(64), usuario BIGINT, protocolo VARCHAR(20), resposta MEDIUMTEXT, PRIMARY KEY(chave,operacao,hash))");
          const hash=createHash("sha256").update(op==="cancelar"?op:text).digest("hex");
          const [existing]=await q("SELECT protocolo FROM rp_eventos_sefaz WHERE chave=? AND operacao=? AND hash=?",[key,op,hash]);
          if(existing?.protocolo)return res.json({protocolo:existing.protocolo});
          if(existing)return res.status(409).json({erro:"Evento com resultado pendente. Confira o protocolo antes de repetir."});
          try{await fiscalWorker("preflight",key,Buffer.alloc(0))}catch{return res.status(503).json({erro:"Processador fiscal ou certificado indisponível. Nenhum evento transmitido."})}
          await q("INSERT INTO rp_eventos_sefaz(chave,operacao,hash,usuario) VALUES(?,?,?,?)",[key,op,hash,req.usuario.id]);
          const result=JSON.parse((await fiscalWorker(op,key,xml,text)).toString());
          if(!/^\d{15}$/.test(result.protocolo))throw Error();
          await q("UPDATE rp_eventos_sefaz SET protocolo=?,resposta=? WHERE chave=? AND operacao=? AND hash=?",[result.protocolo,result.xml,key,op,hash]);
          return res.json({protocolo:result.protocolo});
        },res);
      }catch{return res.status(503).json({erro:op==="simplificado"?"Falha ao gerar o DANFE. Confira o XML e a instalação do processador fiscal.":"Resultado fiscal não confirmado. Confira o protocolo na SEFAZ."})}
    }));
  }

  mountManualNfe(router, { guard, request, getJson, q, lock, audit, configured, officialOrigin,
    checkOsNumber: number => serviceFiscalNumberExists(q, "nfe", number),
  });

  async function loadList(filters) {
    const situations = filters.situacao ? [filters.situacao] : ["", "2"];
    const groups = await Promise.all(situations.map(async situation => {
      const notes = [];
      for (let page = 1; page <= maxBlingPages; page++) {
        const rows = await getJson(nfeListPath(filters, page, situation));
        if (!Array.isArray(rows)) throw new Error("Invalid Bling list");
        notes.push(...rows.map(nfeOutRow).filter(Boolean).filter(row => !situation || row.situacao === Number(situation)));
        if (rows.length < 100) return { notes, complete: true };
      }
      return { notes, complete: false };
    }));
    const notes = new Map();
    for (const group of groups) for (const row of group.notes) notes.set(row.id, row);
    return { notes: [...notes.values()], complete: groups.every(group => group.complete), updated: new Date().toISOString() };
  }

  async function getList(filters, refresh) {
    const key = "nfe:saidas:v1:" + [filters.de, filters.ate, filters.situacao].join(":");
    if (activeLists.has(key)) return activeLists.get(key);
    if (!refresh) {
      const stored = await readStored(key);
      if (stored) return stored;
    }
    if (activeLists.has(key)) return activeLists.get(key);
    if (activeLists.size >= 4) throw new BlingFailure(429);
    const job = loadList(filters).then(async result => {
      await saveStored(key, result, 55).catch(() => {});
      return result;
    }).finally(() => activeLists.delete(key));
    activeLists.set(key, job);
    return job;
  }

  router.get(prefix, guard("bling.fiscal.ver", async (req, res) => {
    const filters = nfeOutFilters(req.query);
    if (!filters) return res.status(400).json({ erro: "Confira as datas e os filtros. Use um período de até um ano." });
    if (!configured()) return res.sendStatus(503);
    let result;
    try { result = await getList(filters, req.query.atualizar === "1"); }
    catch (error) { return requestFailed(res, error, "Não foi possível consultar as notas fiscais no Bling."); }
    const rows = filterOutgoing(result.notes, filters);
    const pages = Math.max(1, Math.ceil(rows.length / pageSize));
    const page = Math.min(pages, filters.pagina);
    res.json({
      data: rows.slice((page - 1) * pageSize, page * pageSize), pagina: page, paginas: pages,
      quantidade: rows.length, completo: result.complete, atualizadoEm: result.updated,
      valores: Object.fromEntries(rows.map(row => [row.id, row.valorCentavos])),
    });
  }));

  router.get(prefix + "/canais", guard("bling.fiscal.ver", async (_req, res) => {
    if (!configured()) return res.sendStatus(503);
    try {
      const key = "nfe:canais:v1";
      let channels = await readStored(key);
      if (!channels) {
        const rows = await getJson("canais-venda?pagina=1&limite=100");
        if (!Array.isArray(rows)) throw new Error("Invalid channel list");
        channels = rows.filter(row => isBlingId(row?.id) && typeof row.descricao === "string")
          .map(row => ({ id: String(row.id), descricao: row.descricao }));
        await saveStored(key, channels, 600).catch(() => {});
      }
      res.json({ data: channels });
    } catch (error) {
      requestFailed(res, error, "Não foi possível consultar os canais de venda.");
    }
  }));

  router.get(prefix + "/valores", guard("bling.fiscal.ver", async (req, res) => {
    const ids = nfeSelection(typeof req.query.ids === "string" ? req.query.ids.split(",") : null, 12);
    if (!ids) return res.sendStatus(400);
    if (!configured()) return res.sendStatus(503);
    const results = await Promise.all(ids.map(async id => {
      try {
        const { data } = await cachedDetail("notas", id);
        const row = nfeOutRow(data);
        return [id, row?.id === id ? row.valorCentavos : null];
      } catch { return [id, null]; }
    }));
    res.json({ data: Object.fromEntries(results) });
  }));

  router.post(prefix + "/documentos", guard("bling.fiscal.exportar", async (req, res) => {
    if (!officialOrigin(req)) return res.sendStatus(403);
    const { formato } = req.body ?? {};
    const ids = nfeSelection(req.body?.ids, 15);
    if (!ids || !["pdf", "xml", "paisagem", "espelho", "etiqueta"].includes(formato)) return res.sendStatus(400);
    if (!configured()) return res.sendStatus(503);
    const files = [];
    let size = 0;
    try {
      for (const id of ids) {
        const note = await getJson("nfe/" + id);
        if (String(note?.id) !== id || Number(note.tipo) !== 1 || !fiscalKey(note.chaveAcesso)) throw new BlingFailure(404);
        const key = note.chaveAcesso;
        if (["espelho","etiqueta"].includes(formato)) {
          const pdf = await PDFDocument.create();
          const label = formato === "etiqueta";
          const size = label ? [284,142] : [595,842];
          let page = pdf.addPage(size), y = size[1]-22;
          const line = (value, fontSize=10) => {
            const safe = String(value ?? "").replace(/[^\x20-\x7e\xa0-\xff]/g," ");
            const width = Math.floor((size[0]-32)/(fontSize*0.65));
            for(let i=0;i<safe.length;i+=width){
              if(y<22){page=pdf.addPage(size);y=size[1]-22;}
              page.drawText(safe.slice(i,i+width),{x:16,y,size:fontSize});y-=fontSize+4;
            }
          };
          const contact=note.contato??{}, addr=contact.endereco??{};
          line((label?"Destinatário":"Espelho da NF-e")+" "+note.numero,14);
          line(contact.nome);line([addr.endereco,addr.numero,addr.complemento].filter(Boolean).join(", "));
          line([addr.bairro,addr.municipio,addr.uf,addr.cep].filter(Boolean).join(" - "));
          if(!label){line("Chave: "+key);line("Emissão: "+(note.dataEmissao??""));line("Valor: "+Number(note.valorNota??note.valorTotal??0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"}));for(const item of note.itens??[])line([item.codigo,item.descricao,item.quantidade,item.unidade,item.valor].filter(v=>v!=null).join(" | "));line(note.observacoes);}
          files.push([key,await pdf.save()]);continue;
        }
        const document = await request("nfe/documento/" + key + "?formato=" + (formato === "paisagem" ? "pdf" : formato));
        if (!document.ok) {
          await document.body?.cancel().catch(() => {});
          throw new BlingFailure(document.status);
        }
        const bytes = await readBlingFiscalDocument(document, formato === "paisagem" ? "pdf" : formato);
        size += bytes.byteLength;
        if (size > 24 * 1024 * 1024) return res.status(413).json({ erro: "Selecione menos notas. Os arquivos ultrapassam 24 MB." });
        files.push([key, bytes]);
      }
      let output;
      if (formato === "xml") {
        output = zipSync(Object.fromEntries(files.map(([key, bytes]) => ["nfe-" + key + ".xml", bytes])));
      } else if(formato === "paisagem"){
        const pdf=await PDFDocument.create();
        for(const [,bytes] of files){const input=await PDFDocument.load(bytes);for(const original of input.getPages()){
          const page=pdf.addPage([842,595]),embedded=await pdf.embedPage(original);
          const scale=Math.min(822/embedded.width,575/embedded.height);
          page.drawPage(embedded,{x:(842-embedded.width*scale)/2,y:(595-embedded.height*scale)/2,xScale:scale,yScale:scale});
        }}output=await pdf.save();
      } else if (files.length === 1) output = files[0][1];
      else {
        const merged = await PDFDocument.create();
        for (const [, bytes] of files) {
          const part = await PDFDocument.load(bytes, { updateMetadata: false });
          if (merged.getPageCount() + part.getPageCount() > 250) {
            return res.status(413).json({ erro: "Selecione menos notas. Os DANFEs ultrapassam 250 páginas." });
          }
          const pages = await merged.copyPages(part, part.getPageIndices());
          for (const page of pages) merged.addPage(page);
        }
        output = await merged.save();
      }
      await audit(req.usuario.id, "notas", "lote", "NFE_EXPORTADA", [formato, "quantidade:" + ids.length]).catch(() => {});
      res.attachment(formato === "xml" ? "nfe-saida-xml.zip" : formato+"-saida.pdf").send(Buffer.from(output));
    } catch (error) {
      requestFailed(res, error, "Há nota selecionada sem documento disponível. Confira a situação ou baixe a nota separadamente.");
    }
  }));

  async function previewOrder(id) {
    const order = await getJson("pedidos/vendas/" + id);
    if (String(order?.id) !== id) throw new BlingFailure(404);
    return {
      numero: String(order.numero ?? ""),
      cliente: typeof order.contato?.nome === "string" ? order.contato.nome : "",
      notaId: isBlingId(order.notaFiscal?.id) ? String(order.notaFiscal.id) : null,
    };
  }

  router.get(prefix + "/pedidos", guard("bling.fiscal.incluir", async (req, res) => {
    if (!configured()) return res.sendStatus(503);
    if (typeof req.query.numero !== "string" || !/^\d{1,12}$/.test(req.query.numero)) return res.sendStatus(400);
    const number = Number(req.query.numero);
    try {
      const rows = await getJson("pedidos/vendas?" + new URLSearchParams({ numero: String(number), pagina: "1", limite: "30" }));
      if (!Array.isArray(rows)) throw new Error("Invalid sale list");
      res.json({ data: rows.filter(row => isBlingId(row?.id) && Number(row.numero) === number)
        .map(row => ({ id: String(row.id), numero: String(row.numero), cliente: row.contato?.nome ?? "" })) });
    } catch (error) { requestFailed(res, error, "Não foi possível localizar o número do pedido no Bling."); }
  }));

  router.get(prefix + "/pedido/:id", guard("bling.fiscal.incluir", async (req, res) => {
    if (!configured()) return res.sendStatus(503);
    if (!isBlingId(req.params.id)) return res.sendStatus(400);
    try { res.json(await previewOrder(req.params.id)); }
    catch (error) { requestFailed(res, error, "Pedido de venda não localizado no Bling."); }
  }));

  router.get(prefix + "/depositos", guard("bling.fiscal.estoque", async (_req, res) => {
    if (!configured()) return res.sendStatus(503);
    try {
      const rows = await getJson("depositos?pagina=1&limite=100&situacao=1");
      if (!Array.isArray(rows)) throw new Error("Invalid warehouse list");
      res.json({ data: rows.filter(row => isBlingId(row?.id) && typeof row.descricao === "string")
        .map(row => ({ id: String(row.id), descricao: row.descricao })) });
    } catch (error) { requestFailed(res, error, "Não foi possível consultar os depósitos no Bling."); }
  }));

  for (const group of ["contas", "estoque"]) {
    router.post(prefix + "/movimentos/" + group + "/:id", guard("bling.fiscal." + group, async (req, res) => {
      if (!officialOrigin(req)) return res.sendStatus(403);
      if (!configured()) return res.sendStatus(503);
      const { id } = req.params;
      const { acao, deposito, confirmar } = req.body ?? {};
      if (!isBlingId(id) || confirmar !== true || !["lancar", "estornar"].includes(acao) ||
        (deposito != null && (group !== "estoque" || acao !== "lancar" || !isBlingId(deposito)))) return res.sendStatus(400);
      const warehouse = deposito == null ? null : String(deposito);
      movementsSchema ||= q(createNfeMovementsTable).catch(error => { movementsSchema = null; throw error; });
      await movementsSchema;
      return lock("nfe/nota/" + id, async () => {
        try {
          const note = await getJson("nfe/" + id);
          if (String(note?.id) !== id || Number(note.tipo) !== 1) return res.sendStatus(404);
          if (await serviceOperationExists(q, id, true)) {
            return res.status(409).json({ erro: "Esta nota foi gerada por ordens de serviço. Controle os lançamentos na OS de origem." });
          }
          const allowed = acao === "lancar" ? [1, 4, 5, 6] : [1, 2, 4, 5, 6, 9];
          if (!allowed.includes(statusNfe(note))) return res.status(409).json({ erro: "A situação fiscal atual impede esta operação." });
          if (warehouse) {
            const stored = await getJson("depositos/" + warehouse);
            if (String(stored?.id) !== warehouse || Number(stored.situacao) !== 1) {
              return res.status(400).json({ erro: "Selecione um depósito ativo." });
            }
          }
        } catch (error) { return requestFailed(res, error, "Não foi possível confirmar a nota ou o depósito no Bling."); }
        const [previous] = await q("SELECT acao,estado,deposito,usuario_id FROM rp_bling_nfe_movimentos WHERE nfe_id=? AND grupo=?", [id, group]);
        if (previous && previous.estado !== "confirmado") {
          return res.status(409).json({ erro: "Há um resultado pendente de conferência no Bling para esta nota." });
        }
        if (previous?.acao === acao) {
          if (previous.deposito === warehouse) return res.json({ estado: "confirmado", repetido: true });
          return res.status(409).json({ erro: "Já existe um lançamento para esta nota. Confira o depósito antes de estornar." });
        }
        await q(`INSERT INTO rp_bling_nfe_movimentos (nfe_id,grupo,acao,estado,deposito,usuario_id) VALUES (?,?,?,'pendente',?,?)
          ON DUPLICATE KEY UPDATE acao=VALUES(acao),estado=VALUES(estado),deposito=VALUES(deposito),usuario_id=VALUES(usuario_id)`,
        [id, group, acao, warehouse, req.usuario.id]);
        let response;
        try {
          response = await request("nfe/" + id + "/" + acao + "-" + group + (warehouse ? "/" + warehouse : ""), { method: "POST" });
          await response.body?.cancel().catch(() => {});
        } catch {
          // A alteração pode ter sido concluída no Bling antes da perda de conexão.
        }
        if (response && refusedStatuses.has(response.status)) {
          if (previous) {
            await q("UPDATE rp_bling_nfe_movimentos SET acao=?,estado=?,deposito=?,usuario_id=? WHERE nfe_id=? AND grupo=?",
              [previous.acao, previous.estado, previous.deposito, previous.usuario_id, id, group]);
          } else await q("DELETE FROM rp_bling_nfe_movimentos WHERE nfe_id=? AND grupo=?", [id, group]);
          await audit(req.usuario.id, "notas", id, "NFE_RECUSADA", [acao, group, "status:" + response.status]).catch(() => {});
          return res.status([403, 429].includes(response.status) ? response.status : 422)
            .json({ erro: "O Bling recusou a operação. Confira os lançamentos e a permissão do aplicativo.", statusBling: response.status });
        }
        const confirmed = response?.status === 204;
        await q("UPDATE rp_bling_nfe_movimentos SET estado=? WHERE nfe_id=? AND grupo=?",
          [confirmed ? "confirmado" : "incerto", id, group]);
        await audit(req.usuario.id, "notas", id, confirmed ? "NFE_CONFIRMADA" : "NFE_INCERTA", [acao, group]).catch(() => {});
        if (!confirmed) return res.status(502).json({ erro: "O resultado não foi confirmado. Confira o lançamento no Bling." });
        return res.json({ estado: "confirmado" });
      }, res);
    }));
  }

  for (const [operation, action] of Object.entries(writeActions)) {
    router.post(prefix + "/" + operation + "/:id", guard("bling.fiscal." + action.permission, async (req, res) => {
      if (!officialOrigin(req)) return res.sendStatus(403);
      if (!configured()) return res.sendStatus(503);
      const id = req.params.id;
      if (!isBlingId(id) || req.body?.confirmar !== true) return res.sendStatus(400);
      operationSchema ||= q(createNfeOpsTable).catch(error => { operationSchema = null; throw error; });
      await operationSchema;
      return lock("nfe/" + (operation === "gerar" ? "pedido/" : "nota/") + id, async () => {
        const [previous] = await q("SELECT operation, state, nfe_id FROM rp_bling_nfe_ops WHERE record_id=? AND " +
          (operation === "gerar" ? "operation='gerar'" : "operation IN ('enviar','excluir')") +
          " ORDER BY operation=? DESC LIMIT 1", [id, operation]);
        if (previous?.operation === operation && previous.state === "confirmed") {
          return res.json({ estado: "confirmado", id: previous.nfe_id, repetido: true });
        }
        if (previous) return res.status(409).json({ erro: "Já existe operação registrada. Confira o documento diretamente no Bling." });
        try {
          if (operation === "gerar") {
            const order = await previewOrder(id);
            if (order.notaId) return res.status(409).json({ erro: "Este pedido já tem uma nota vinculada.", id: order.notaId });
          } else {
            const note = await getJson("nfe/" + id);
            if (String(note?.id) !== id || Number(note.tipo) !== 1) return res.sendStatus(404);
            if (operation === "excluir" && await serviceOperationExists(q, id, true)) {
              return res.status(409).json({ erro: "Esta nota tem vínculo com ordens de serviço. O vínculo precisa ser revisado antes da exclusão." });
            }
            if (statusNfe(note) !== 1) return res.status(409).json({ erro: "A operação exige uma NF-e de saída pendente." });
          }
        } catch (error) {
          return requestFailed(res, error, "Não foi possível confirmar a situação atual no Bling.");
        }
        await q("INSERT INTO rp_bling_nfe_ops (operation,record_id,user_id) VALUES (?,?,?)", [operation, id, req.usuario.id]);
        let response;
        let confirmed = false;
        let noteId = operation === "gerar" ? null : id;
        try {
          response = await request(action.path(id), { method: action.method });
          if (response.ok && operation !== "enviar") {
            const payload = await response.json();
            if (operation === "gerar") {
              const generated = payload.idNotaFiscal ?? payload.data?.idNotaFiscal;
              if (isBlingId(generated)) { noteId = String(generated); confirmed = true; }
            } else confirmed = payload.data?.idsExcluidos?.some(value => String(value) === id) === true;
          } else {
            confirmed = response.ok;
            await response.body?.cancel().catch(() => {});
          }
        } catch {
          // Uma falha de conexão pode ter chegado depois da operação no Bling.
        }
        if (response && refusedStatuses.has(response.status)) {
          await q("DELETE FROM rp_bling_nfe_ops WHERE operation=? AND record_id=?", [operation, id]);
          await audit(req.usuario.id, "notas", id, "NFE_RECUSADA", [operation, "status:" + response.status]).catch(() => {});
          return res.status([403, 404, 429].includes(response.status) ? response.status : 422)
            .json({ erro: "O Bling recusou esta operação. Revise a nota ou a permissão do aplicativo.", statusBling: response.status });
        }
        await q("UPDATE rp_bling_nfe_ops SET state=?, nfe_id=? WHERE operation=? AND record_id=?",
          [confirmed ? "confirmed" : "uncertain", noteId, operation, id]);
        await audit(req.usuario.id, "notas", noteId ?? id, confirmed ? "NFE_CONFIRMADA" : "NFE_INCERTA", [operation]).catch(() => {});
        if (!confirmed) return res.status(502).json({ erro: "O resultado não foi confirmado. Consulte o Bling antes de tomar outra ação." });
        res.json({ estado: "confirmado", id: noteId });
      }, res);
    }));
  }
}

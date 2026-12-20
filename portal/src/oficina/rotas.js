import { situacaoOrcamentoEmLote } from "./orcamento-lote.js";
import { randomUUID } from "node:crypto";
import { retornarPrevisaoArcos } from "./retornar-previsao-arcos.js";
import { desvincularRemessaArcos } from "./desvincular-remessa-arcos.js";
import { limparAberturaArcos } from "./limpar-abertura-arcos.js";
import { padronizarEquipamentoArcos } from "./equipamento-arcos.js";
import { reconciliarArcos } from "./reconciliacao-arcos.js";
import { importarArcos, validarLoteArcos } from "./lote-arcos.js";
import { prepararServicosOrcamento } from "./orcamento-itens.js";
import { catalogoPrevisoes, listarPrevisoes, salvarPrevisao } from "./previsoes.js";
import { gestaoArcos } from "./gestao-arcos-dourados.js";
import { chaveDanfeRemessa, extrairDadosRemessaPdf } from "./leitura-remessa-pdf.js";
import { analisarRemessasArcos, textoPdfRemessa } from "./remessas-arcos-pdf.js";
import { analisarRetornosArcos } from "./retornos-arcos-pdf.js";
import { gerarControleExcel } from "./controle-arcos-xlsx.js";
import { lerInformacoesDanfe } from "../fiscal-danfe-empresa.js";
import { custosCargosCHP, prepararCHP, equipeCHP } from "../rh-chp.js";
import { registrarCustoEtapa, apurarCustoEquipe } from "./custo-equipe.js";
import {preparar as prepararIndustrial} from "../industrial/base.js";
import {vincularOS,avulso} from "../industrial/producao.js";
import {titulosAlimentacao} from "../alimentacao-erp.js";
import {anexar as anexarAlimentacao,baixar as baixarAlimentacao,receberPdf as receberPdfAlimentacao} from "../alimentacao-financeiro.js";
import { modeloExecucao, salvarModelo, prepararProcesso, gravarProcesso, validarModelo } from "./processos.js";
import { ETR, ETPM, COMPLEMENTAR_ETR, roteiroComEvidencias } from "../../public/oficina/evidencias.js";
import { rotasEntrega } from "./entregas.js";
import { montarAnexos } from "./contas-pagar-anexos.js";
import { mountContasPagar } from "./contas-pagar.js";
import { mountContasReceber } from "./contas-receber.js";
import { operarServicoGiss } from "./servico-giss.js";
import { ErroHomologacao } from "../nfe-a1.js";
import { emitenteProducao } from "../emitente-producao.js";
import {
  anexarFaturamento,
  anexarRetorno,
  conferirServico,
  importarRemessa,
  importarRemessaPdf,
  importarRetornoPdf,
  guardarRemessaPendente,
  completarRemessaPendente,
  reprocessarRemessaPendente,
  lerNfeProtocolada,
  validarNfeAnexada,
  excluirDocumentoFiscalAnexado,
} from "./notas-anexadas.js";
import { parseXml } from "../nfe-homologacao.js";
import { Router } from "express";
import multer from "multer";
import { q, transaction, auditar } from "../db.js";
import { podeAcessarMenu } from "../menu-permissoes.js";
import { moduleLevel } from "../module-access.js";
import { moduleActions } from "../module-actions.js";
import { pedidoPermissions } from "../central-pedidos-access.js";
import {
  prepararOficina,
  alterar,
  fases,
  falhar,
  natural,
  texto,
  obter,
  evento,
  chave,
  hash,
  dia,
} from "./base.js";
import {
  abrir,
  ficha,
  alterarNumeroSerie,
  transicao,
  reabrirEtapa,
  item,
  foto,
  excluirEvidenciaFoto,
  excluirEvidenciaVideo,
  listarOrdens,
  monitoramentoFotos,
  relatorioOrdens,
  moverLixeira,
  excluirEmLote,
  dispensarProdutoEmLote,
  disponibilizarColetaEmLote,
  marcarRecebidaEmLote,
  importarAssistencia,
} from "./ordens.js";
import { buscarMaterial, composicao, orcar, movimentar, ferramenta, saldoMaterial } from "./materiais.js";
import { calcularServico, entradaServico } from "./servicos.js";
import { numero } from "./base.js";
import { solicitarMaterial, atenderMaterial, listarRequisicoes } from "./requisicoes.js";
import { documento, conciliar, revisarDocumento, titulos, baixar, enviarContasReceber, listarEnviosContasReceber } from "./financeiro.js";
import {
  publicar,
  publicado,
  consultarLaudo,
  prepararRelatorio,
  fotosParaImpressao,
  identificacaoDaOrdem,
  relatorioParaImpressao,
  urlPublicada,
  fotoPublica,
  pdfOS,
} from "./relatorio.js";
import { lerPlanilha, mapear, importar, unidades } from "./unidades.js";
import {
  listarClientes,
  obterCliente,
  gravarCliente,
  arquivoCliente,
  importarClientes,
} from "./clientes.js";
import { lerClientesXlsx } from "./planilha-clientes.js";
import {
  acessoExterno,
  novoAcesso,
  painelRecebimentos,
  listarAcessos,
  ordemDoAcesso,
  notaDoAcesso,
  anexarRemessaCliente,
  loginAcessoExterno,
  alterarCredenciaisAcesso,
} from "./rede.js";
import { confirmarDestino, consultarPedidoDestino, retirarPedidoDestino } from "./destino.js";
import { tiposEquipamento, produtosEquipamento, produtoEquipamento, equipamentosAcabados } from "./catalogo.js";
const wrap = (fn) => (req, res, next) =>
  Promise.resolve()
    .then(() => fn(req, res, next))
    .catch(next);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 1, fields: 12, fieldSize: 8192 },
}).single("arquivo");
const uploadVideo = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 120 * 1024 * 1024, files: 2, fields: 4, fieldSize: 8192 },
}).fields([{ name: "arquivo", maxCount: 1 }, { name: "miniatura", maxCount: 1 }]);
const uploadFiscal = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 3, fields: 20, fieldSize: 4096 },
}).fields([
  { name: "arquivo", maxCount: 1 },
  { name: "certificado", maxCount: 1 },
  { name: "pdf", maxCount: 1 },
]);
const uploadRemessasArcos = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 100, fields: 4, fieldSize: 4096 },
}).array("arquivos",100);
const gates = {
  criarCliente: ["cadastro-clientes", "criar"],
  editarCliente: ["cadastro-clientes", "editar"],
  excluirCliente: ["cadastro-clientes", "excluir"],
  receber: ["ordem-servico", "receber"],
  excluir: ["ordem-servico", "excluir"],
  executar: ["ordem-servico", "executar"],
  orcamento: ["ordem-servico", "orcamento"],
  aprovar: ["ordem-servico", "aprovar"],
  publicar: ["ordem-servico", "publicar"],
  configurar: ["ordem-servico", "configurar"],
  configurarExecucao: ["ordem-servico", "configurarexecucao"],
  estoque: ["estoque-local", "movimentar"],
  ferramenta: ["almoxarifado", "emprestar"],
  emitir: ["emissao-notas", "emitir"],
  enviarReceber: ["contas-receber", "criar"],
  receberValor: ["contas-receber", "baixar"],
  pagar: ["contas-pagar", "baixar"],
  comprar: ["contas-pagar", "criar"],
};
const modulos = [...new Set(Object.values(gates).map((a) => a[0]))];
function exigir(...nomes) {
  return (req, res, next) =>
    nomes.some((k) => req.of[k])
      ? next()
      : res.status(403).json({ erro: "Ação não autorizada neste módulo." });
}
function erro(err, _req, res, next) {
  if (err.oficina || err instanceof ErroHomologacao)
    return res.status(err.status).json({ erro: err.message });
  if (err instanceof multer.MulterError)
    return res.status(422).json({ erro: "Arquivo grande demais ou formulário inválido." });
  if (err.code === "ER_DUP_ENTRY")
    return res.status(409).json({ erro: "Registro já existente. Atualize a consulta." });
  next(err);
}
const readFile = (res, f) =>
  res
    .set({ "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" })
    .type(f.mime)
    .send(f.arquivo);
const readVideo = (req, res, f) => {
  const bytes = f.arquivo;
  const total = bytes.length;
  const range = req.get("Range");
  res.set({ "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Accept-Ranges": "bytes" }).type(f.mime);
  if (!range || req.query.baixar === "1") return res.set("Content-Length", String(total)).send(bytes);
  const m = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (!m) return res.status(416).set("Content-Range", "bytes */" + total).end();
  let inicio = m[1] ? Number(m[1]) : 0, fim = m[2] ? Number(m[2]) : total - 1;
  if (!m[1] && m[2]) { const n = Number(m[2]); inicio = Math.max(0, total - n); fim = total - 1; }
  if (!Number.isSafeInteger(inicio) || !Number.isSafeInteger(fim) || inicio < 0 || inicio >= total || fim < inicio)
    return res.status(416).set("Content-Range", "bytes */" + total).end();
  fim = Math.min(fim, total - 1);
  const parte = bytes.subarray(inicio, fim + 1);
  return res.status(206).set({ "Content-Range": "bytes " + inicio + "-" + fim + "/" + total, "Content-Length": String(parte.length) }).send(parte);
};
async function enviarLaudo(req, res, p, dir, baixar = req.query.baixar === "1") {
  if (req.query.foto != null) return readFile(res, await fotoPublica(q, p, req.query.foto));
  const inline = req.query.visualizar === "1";
  const bytes = await pdfOS(q, p, dir, !baixar && !inline);
  res.set({ "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex" });
  if (baixar) return res.attachment("OS-RX-" + String(p.os).padStart(6, "0") + ".pdf").send(bytes);
  if (inline)
    return res
      .set("Content-Disposition", `inline; filename="OS-RX-${String(p.os).padStart(6, "0")}.pdf"`)
      .type("pdf")
      .send(bytes);
  return res.type("html").send(bytes);
}
export function rotasPublicas(dir) {
  const r = Router();
  r.use((_req, res, next) => {
    res.set({
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex",
    });
    next();
  });
  r.post(
    "/rede/login",
    wrap(async (req, res) => {
      const resultado = await loginAcessoExterno(q, req.body?.usuario, req.body?.senha);
      if (!resultado) return res.status(401).json({ erro: "Usuário ou senha inválidos." });
      res.set("Cache-Control","no-store").json(resultado);
    }),
  );
  r.get(
    "/rede/painel",
    wrap(async (req, res) => {
      const segredo = /^Bearer ((?:[1-9]\d{0,15}\.)?[a-f0-9]{64})$/.exec(
        req.get("Authorization") || "",
      );
      const acesso = await acessoExterno(q, segredo?.[1]);
      res.json(await painelRecebimentos(q, req.query, acesso));
    }),
  );
  r.post(
    "/rede/remessas/:os",
    uploadFiscal,
    wrap(async (req, res) => {
      const segredo = /^Bearer ((?:[1-9]\d{0,15}\.)?[a-f0-9]{64})$/.exec(
        req.get("Authorization") || "",
      );
      const acesso = await acessoExterno(q, segredo?.[1]);
      const pdf = req.files?.pdf?.[0]?.buffer;
      const xml = req.files?.arquivo?.[0]?.buffer || null;
      res.json(
        await transaction((db) => anexarRemessaCliente(db, acesso, req.params.os, pdf, xml)),
      );
    }),
  );
  r.get(
    "/rede/notas/:acesso/:os/:doc/:chave",
    wrap(async (req, res) => {
      const { acesso, os, doc, chave } = req.params;
      const f = await notaDoAcesso(q, acesso, os, doc, chave);
      if (req.query.baixar === "1") {
        res.attachment(f.nome);
        return readFile(res, f);
      }
      // XML não é executado como documento ativo no navegador.
      return res.set("Content-Disposition", 'inline; filename="' + f.nome + '"')
        .set("X-Content-Type-Options", "nosniff")
        .type(f.mime === "application/pdf" ? "application/pdf" : "text/plain; charset=utf-8")
        .send(f.arquivo);
    }),
  );
  r.get(
    "/rede/documentos/:acesso/:os/:chave",
    wrap(async (req, res) => {
      const { acesso, os, chave } = req.params;
      const ordem = await ordemDoAcesso(q, acesso, os, chave);
      const p = await relatorioParaImpressao(q, ordem, true);
      p.url =
        "https://rodrinoxpro.com.br/colaborador/api/acompanhamento-os/rede/documentos/" +
        acesso +
        "/" +
        os +
        "/" +
        chave;
      if (req.query.foto != null) return readFile(res, await fotoPublica(q, p, req.query.foto));
      const pdf = await pdfOS(q, p, dir);
      return res
        .set(
          "Content-Disposition",
          `inline; filename="OS-RX-${String(ordem.id).padStart(6, "0")}.pdf"`,
        )
        .type("pdf")
        .send(pdf);
    }),
  );
  r.get(
    "/laudos/:id/:assinatura",
    wrap(async (req, res) => {
      const p = await consultarLaudo(q, req.params.id, req.params.assinatura);
      return enviarLaudo(req, res, p, dir);
    }),
  );
  r.get(
    "/laudos/:id/:assinatura/videos/:video",
    wrap(async(req,res)=>{
      const p=await consultarLaudo(q,req.params.id,req.params.assinatura);
      const id=natural(req.params.video);
      if(!(p.videos||[]).some(v=>Number(v.id)===id))falhar(404,"Vídeo não disponível neste documento.");
      const [v]=await q("SELECT nome,mime,arquivo FROM of_video_recebimento WHERE id=? AND os=?",[id,p.os]);
      if(!v)falhar(404,"Vídeo não encontrado.");
      const nome=String(v.nome||"evidencia-video").replace(/[\r\n"]/g,"_");
      res.set("Content-Disposition",(req.query.baixar==="1"?"attachment":"inline")+'; filename="'+nome+'"');
      readVideo(req,res,v);
    })
  );

  r.get(
    "/:token",
    wrap(async (req, res) => res.json(await publicado(q, req.params.token))),
  );
  r.get(
    "/:token/fotos/:id",
    wrap(async (req, res) =>
      readFile(res, await fotoPublica(q, await publicado(q, req.params.token), req.params.id)),
    ),
  );
  r.get(
    "/:token/pdf",
    wrap(async (req, res) => {
      const p = await publicado(q, req.params.token);
      return enviarLaudo(req, res, p, dir, true);
    }),
  );
  r.use(erro);
  return r;
}
export function rotasOficina(dir) {
  const r = Router();
  r.use(
    wrap(async (req, res, next) => {
      res.set("Cache-Control", "private, no-store");
      const u = req.usuario;
      if (!u?.ativo) return res.sendStatus(401);
      const vis = Object.fromEntries(
        await Promise.all(
          modulos.map(async (m) => [
            m,
            (await podeAcessarMenu(u, m)) &&
              (m !== "almoxarifado" || (await moduleLevel(u, m)) !== "none"),
          ]),
        ),
      );
      if (!Object.values(vis).some(Boolean)) return res.sendStatus(403);
      const direitos = {};
      await Promise.all(
        modulos
          .filter((m) => vis[m])
          .map(async (m) => {
            direitos[m] = await moduleActions(u, m);
          }),
      );
      req.of = {
        emissorAdministrativo: !!(vis["emissao-notas"] && direitos["emissao-notas"]?.emitir),
        ...vis,
        ...Object.fromEntries(Object.entries(gates).map(([k, [m, a]]) => [k, !!direitos[m]?.[a]])),
      };
      await prepararOficina();
      await prepararCHP();
      if(req.method==="POST" && /\/(orcamento|orcamento-situacao-lote|movimento|atender-material)$/.test(req.path))await prepararIndustrial();
      next();
    }),
  );
  const get = (url, g, fn) =>
    r.get(
      url,
      exigir(...g),
      wrap(async (req, res) => res.json(await fn(req))),
    );
  const post = (url, g, fn) =>
    r.post(
      url,
      exigir(...g),
      wrap(async (req, res) => res.json(await fn(req))),
    );
  rotasEntrega(r, exigir, wrap, dir);
  montarAnexos(r, exigir, wrap);
  mountContasPagar(r);
  mountContasReceber(r);
  r.get("/gestao-arcos-dourados", exigir("ordem-servico"), wrap(async (req,res)=>{
    res.set("Cache-Control","private, no-store");
    if(!req.usuario?.ativo || req.usuario.senha_provisoria || !await podeAcessarMenu(req.usuario,"gestao-arcos-dourados"))
      falhar(403,"Acesso à Gestão Arcos Dourados não autorizado.");
    const financeiroPermitido=!!req.of["contas-receber"];
    const data=await transaction(db=>gestaoArcos(db,req.query,{financeiroPermitido}));
    const faturar=financeiroPermitido&&req.usuario.perfil==="admin"&&!!req.of.enviarReceber;
    res.json({...data,faturamentoLote:{financeiro:faturar, nfse:faturar&&!!req.of.emitir&&!!req.of.emissorAdministrativo&&!!req.of["emissao-notas"]}});
  }));
  r.post("/gestao-arcos-dourados/remessas/analisar",
    exigir("ordem-servico"),exigir("emitir"),uploadRemessasArcos,
    wrap(async(req,res)=>{
      if(!req.usuario?.ativo||req.usuario.senha_provisoria||!await podeAcessarMenu(req.usuario,"gestao-arcos-dourados"))
        falhar(403,"Acesso à importação de remessas não autorizado.");
      const files=req.files||[];
      if(!files.length)falhar(422,"Selecione pelo menos um PDF.");
      res.json({resultados:await analisarRemessasArcos(q,files)});
    })
  );
  r.post("/gestao-arcos-dourados/xml/importar",
    exigir("ordem-servico"),exigir("emitir"),uploadRemessasArcos,
    wrap(async(req,res)=>{
      if(!req.usuario?.ativo||req.usuario.senha_provisoria||!await podeAcessarMenu(req.usuario,"gestao-arcos-dourados"))
        falhar(403,"Acesso à importação de XML não autorizado.");
      const files=req.files||[];
      if(!files.length)falhar(422,"Selecione pelo menos um XML.");
      const cnpj=await emitenteProducao();
      const resultados=[];
      for(const file of files){
        try{
          const nota=lerNfeProtocolada(file.buffer);
          const [alvo]=await q(
            "SELECT d.id,d.os,d.tipo,d.estado,d.dados documento,o.versao,o.dados os_dados FROM of_documento d JOIN of_os o ON o.id=d.os WHERE d.estado<>'Cancelado' AND (JSON_UNQUOTE(JSON_EXTRACT(d.dados,'$.chaveEntrada'))=? OR JSON_UNQUOTE(JSON_EXTRACT(d.dados,'$.chaveRetorno'))=? OR JSON_UNQUOTE(JSON_EXTRACT(d.dados,'$.chave'))=?) ORDER BY d.id DESC LIMIT 1",
            [nota.chave,nota.chave,nota.chave],
          );
          if(!alvo) throw Error("Nenhuma nota pendente com essa chave foi encontrada nas OS.");
          const dadosDocumento=JSON.parse(alvo.documento||"{}");
          const osDados=JSON.parse(alvo.os_dados||"{}");
          if(alvo.estado==="Registrado"||alvo.estado==="Autorizado")
            resultados.push({nome:file.originalname,ok:true,ja:true,os:alvo.os,tipo:alvo.tipo,numero:nota.numero,chave:nota.chave});
          else if(alvo.tipo==="Remessa" && dadosDocumento.remessaPendente){
            await transaction(db=>alterar(db,alvo.os,{versao:alvo.versao,tipo:"Remessa",automatico:"1",pendente:String(alvo.id),chave:randomUUID()},req.usuario,"anexar-nota",(os)=>completarRemessaPendente(db,os,alvo.id,nota,file.buffer,cnpj,req.usuario.id)));
            resultados.push({nome:file.originalname,ok:true,os:alvo.os,tipo:alvo.tipo,numero:nota.numero,chave:nota.chave});
          }else throw Error("A nota encontrada não está aguardando complemento por XML.");
        }catch(e){ resultados.push({nome:file.originalname,erro:e.message||"XML inválido."}); }
      }
      res.json({resultados});
    })
  );
  r.post("/gestao-arcos-dourados/retornos/analisar",
    exigir("ordem-servico"),exigir("emitir"),uploadRemessasArcos,
    wrap(async(req,res)=>{
      if(!req.usuario?.ativo||req.usuario.senha_provisoria||!await podeAcessarMenu(req.usuario,"gestao-arcos-dourados"))
        falhar(403,"Acesso à importação de retornos não autorizado.");
      const files=req.files||[];
      if(!files.length)falhar(422,"Selecione pelo menos um PDF.");
      res.json({resultados:await analisarRetornosArcos(q,files)});
    })
  );
  const acessoLoteArcos = wrap(async (req,res,next)=>{
    if (!req.usuario?.ativo || req.usuario.senha_provisoria || !req.of.receber || !req.of.aprovar ||
        !await podeAcessarMenu(req.usuario,"gestao-arcos-dourados"))
      falhar(403,"Acesso à importação não autorizado.");
    res.set("Cache-Control","private, no-store");
    next();
  });
  r.get("/gestao-arcos-dourados/lote", acessoLoteArcos, (_req,res)=>res.json({ok:true}));
  r.post("/gestao-arcos-dourados/lote", acessoLoteArcos, wrap(async (req,res)=>{
    const linhas=validarLoteArcos(req.body?.linhas);
    const reconciliar=req.body?.reconciliarHistorico===true;
    if(reconciliar&&!req.of.excluir)falhar(403,"Permissão de restauração de OS necessária.");
    const resultados=[];
    for (const linha of linhas) {
      try { resultados.push(await transaction(db=>reconciliar?reconciliarArcos(db,linha,req.usuario):importarArcos(db,linha,req.usuario))); }
      catch (e) { resultados.push({...linha,situacao:"Pendente",erro:e.oficina?e.message:"Falha ao gravar. Consulte o administrador."}); }
    }
    res.json({resultados});
  }));
  r.post("/gestao-arcos-dourados/equipamento-lote", acessoLoteArcos, exigir("receber"), wrap(async (req,res)=>{
    const linhas=validarLoteArcos(req.body?.linhas);
    const resultados=[];
    for(const linha of linhas){
      try{resultados.push(await transaction(db=>padronizarEquipamentoArcos(db,linha,req.usuario)));}
      catch(e){resultados.push({...linha,situacao:"Pendente",erro:e.oficina?e.message:"Falha ao gravar. Consulte o administrador."});}
    }
    res.json({resultados});
  }));
  r.post("/gestao-arcos-dourados/limpar-abertura", acessoLoteArcos, exigir("excluir"), exigir("executar"), wrap(async (req,res)=>{
    if(req.body?.confirmar!==true)falhar(422,"Confirme a limpeza da abertura.");
    const linhas=validarLoteArcos(req.body?.linhas),resultados=[];
    for(const linha of linhas){
      try{resultados.push(await transaction(db=>limparAberturaArcos(db,linha,req.usuario)));}
      catch(e){resultados.push({...linha,situacao:"Pendente",erro:e.oficina?e.message:"Falha ao limpar. Consulte o administrador."});}
    }
    res.json({resultados});
  }));
  r.post("/gestao-arcos-dourados/retornar-previsao", acessoLoteArcos, exigir("enviarReceber"), exigir("excluir"), wrap(async(req,res)=>{
    if(req.usuario?.perfil!=="admin" || req.body?.confirmar!==true)falhar(403,"Confirmação administrativa necessária.");
    const linhas=validarLoteArcos(req.body?.linhas);
    if(linhas.length!==1)falhar(422,"Informe um pedido por vez.");
    const resultado=await transaction(db=>retornarPrevisaoArcos(db,linhas[0],req.usuario));
    res.json({resultados:[resultado]});
  }));
  r.post("/gestao-arcos-dourados/desvincular-remessa", acessoLoteArcos, exigir("emitir"), exigir("excluir"), wrap(async(req,res)=>{
    if(req.body?.confirmar!==true)falhar(422,"Confirme a retirada do vínculo local.");
    const linhas=validarLoteArcos(req.body?.linhas);
    if(linhas.length!==1)falhar(422,"Informe um pedido por vez.");
    const resultado=await transaction(db=>desvincularRemessaArcos(db,linhas[0],req.usuario));
    res.json({resultados:[resultado]});
  }));
  r.get("/gestao-arcos-dourados/controle-notas.xlsx", exigir("ordem-servico"), wrap(async (req,res)=>{
    res.set("Cache-Control","private, no-store");
    if(!req.usuario?.ativo || req.usuario.senha_provisoria || !req.of["contas-receber"] || !await podeAcessarMenu(req.usuario,"gestao-arcos-dourados"))
      falhar(403,"Acesso à Gestão Arcos Dourados não autorizado.");
    const [cnpj,perfil]=await Promise.all([emitenteProducao(),lerInformacoesDanfe(false)]);
    const resultado=await transaction(db=>gestaoArcos(db,{...req.query,export:"1"},{controleNotas:true}));
    res.attachment("controle-de-notas-fiscais-arcos-dourados.xlsx")
      .type("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
      .send(gerarControleExcel(resultado.ordens,{nome:perfil.nomeExibicao||"Rodrinoxpro",cnpj}));
  }));
  get("/acesso", modulos, async (req) => ({
    usuario: req.usuario.nome,
    administrador: req.usuario.perfil === "admin",
    acoes: req.of,
    fases: await roteiro(),
  }));
  async function roteiro() {
    const [r] = await q("SELECT fases FROM of_config WHERE id=1");
    return r ? roteiroComEvidencias(JSON.parse(r.fases)) : fases;
  }
  post("/roteiro", ["configurar"], async (req) => {
    const v = Array.isArray(req.body.fases) ? roteiroComEvidencias(req.body.fases) : req.body.fases;
    if (
      !Array.isArray(v) ||
      v.length > 24 ||
      v[0] !== "Rascunho" ||
      v[1] !== "Recebida" ||
      v.at(-2) !== "Concluída" ||
      v.at(-1) !== "Entregue" ||
      new Set(v).size !== v.length ||
      v.some((f) => !texto(f, 60))
    )
      falhar(422, "Preserve as etapas de abertura, recebimento, conclusão e entrega.");
    const atuais = await q("SELECT DISTINCT fase FROM of_os");
    if (atuais.some((a) => !v.includes(a.fase))) falhar(409, "Existe uma OS numa etapa removida.");
    await q("INSERT INTO of_config VALUES(1,?) ON DUPLICATE KEY UPDATE fases=VALUES(fases)", [
      JSON.stringify(v),
    ]);
    return { fases: v };
  });
  get("/unidades", ["ordem-servico"], (req) =>
    unidades(q, req.query.busca || "", req.query.exata === "1"),
  );
  r.post(
    "/unidades/importar",
    exigir("configurar"),
    upload,
    wrap(async (req, res) => {
      let p, m;
      try {
        p = lerPlanilha(req.file?.buffer);
        m = mapear(p, JSON.parse(req.body.mapa || "{}"));
      } catch (e) {
        if (e.oficina) throw e;
        falhar(422, "Arquivo XLSX ou mapeamento inválido.");
      }
      const digest = hash(req.file.buffer);
      const result = {
        hash: digest,
        colunas: p.colunas,
        mapa: m.cols,
        validas: m.registros.length,
        amostra: m.registros.slice(0, 12),
        pendencias: m.pendencias,
        ambiguas: m.ambiguas,
      };
      if (req.body.confirmar) {
        if (req.body.confirmar !== digest) falhar(409, "Arquivo diferente da prévia.");
        result.resultado = await transaction(async (db) => {
          const s = await importar(db, m.registros);
          await auditar(req.usuario.id, "oficina_importar_siglas", JSON.stringify(s), req.ip, db);
          return s;
        });
      }
      res.json(result);
    }),
  );
  get("/busca-clientes", ["receber", "executar"], (req) => listarClientes(q, req.query));
  get("/clientes", ["cadastro-clientes","emitir"], (req) =>
    listarClientes(q, req.query, req.query.grupo === "revisao", true),
  );
  r.post(
    "/clientes/importar",
    exigir("criarCliente"),
    exigir("editarCliente"),
    upload,
    wrap(async (req, res) => {
      const planilha = lerClientesXlsx(req.file?.buffer);
      const digest = hash(req.file.buffer);
      if (req.body.confirmar) {
        if (req.body.confirmar !== digest) falhar(409, "O arquivo mudou. Gere uma nova prévia.");
        return res.json(
          await importarClientes(planilha, {
            usuario: req.usuario,
            ip: req.ip,
          }),
        );
      }
      res.json({
        hash: digest,
        validas: planilha.registros.length,
        amostra: planilha.registros.slice(0, 8).map(({ dados }) => ({
          sigla: dados.siglaRestaurante,
          nome: dados.nome,
          cidade: dados.cidade,
          uf: dados.uf,
        })),
        pendencias: planilha.pendencias,
      });
    }),
  );
  get("/clientes/:id", ["cadastro-clientes","emitir"], (req) => obterCliente(q, req.params.id));
  r.get(
    "/clientes/:id/arquivos/:arquivo",
    exigir("cadastro-clientes"),
    wrap(async (req, res) => {
      const f = await arquivoCliente(q, req.params.id, req.params.arquivo);
      if (f.tipo !== "foto") res.attachment(f.nome.replace(/[\r\n]/g, " "));
      res
        .set({ "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" })
        .type(f.mime)
        .send(f.conteudo);
    }),
  );
  const imagemCliente = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 1, fieldSize: 256 * 1024 },
  }).single("foto");
  for (const editar of [false, true]) {
    r.post(
      editar ? "/clientes/:id" : "/clientes",
      exigir(editar ? "editarCliente" : "criarCliente"),
      imagemCliente,
      wrap(async (req, res) => {
        let dados = req.body;
        if (req.is("multipart/form-data")) {
          try {
            dados = JSON.parse(req.body.cadastro);
          } catch {
            falhar(422, "Ficha de cliente inválida.");
          }
        }
        if (!dados || typeof dados !== "object" || Array.isArray(dados))
          falhar(422, "Ficha de cliente inválida.");
        const id = editar ? natural(req.params.id) : null;
        res.json(
          await transaction((db) =>
            gravarCliente(db, id, dados, req.usuario, req.ip, false, req.file),
          ),
        );
      }),
    );
  }
  post("/clientes/:id/excluir", ["excluirCliente"], (req) =>
    transaction((db) =>
      gravarCliente(db, natural(req.params.id), req.body, req.usuario, req.ip, true),
    ),
  );
  get("/recebimentos", ["ordem-servico"], (req) => painelRecebimentos(q, req.query));
  get("/ordens/:id/pedido-destino", ["receber", "executar"], async (req) => {
    if (req.query.numero == null && !(await pedidoPermissions(req.usuario)).visualizar)
      falhar(403, "A consulta da lista exige acesso à Central de Pedidos.");
    return consultarPedidoDestino(q, await obter(q, req.params.id), req.query);
  });
  get("/rede/acessos", ["configurar"], () => listarAcessos(q));
  get("/equipamentos/acabados", ["receber", "estoque-local"], async (req) => {
    await prepararIndustrial();
    return equipamentosAcabados(q, req.query.busca || "");
  });
  get("/equipamentos/tipos", ["receber", "estoque-local"], (req) =>
    tiposEquipamento(q, req.query.busca || ""),
  );
  get("/equipamentos/produtos", ["receber", "estoque-local", "emitir"], (req) =>
    produtosEquipamento(q, req.query.tipo || "", req.query.busca || ""),
  );
  get("/equipamentos/produtos/:id", ["receber", "estoque-local"], (req) =>
    produtoEquipamento(q, req.params.id, true),
  );
  post("/rede/acessos", ["configurar"], (req) =>
    transaction((db) => novoAcesso(db, req.body, req.usuario)),
  );
  post("/rede/acessos/:id/credenciais", ["configurar"], (req) =>
    transaction((db) => alterarCredenciaisAcesso(db, req.params.id, req.body || {})),
  );
  post("/rede/acessos/:id/revogar", ["configurar"], (req) =>
    transaction(async (db) => {
      const id = natural(req.params.id);
      await db("UPDATE of_rede_acesso SET revogado_em=COALESCE(revogado_em,NOW()) WHERE id=?", [
        id,
      ]);
      await auditar(req.usuario.id, "oficina_revogar_acesso_rede", String(id), req.ip, db);
      return { id };
    }),
  );
  get("/historico", ["ordem-servico"], (req) => {
    const busca = texto(req.query.busca, 40);
    if (busca && !/^\d{1,18}$/.test(busca)) return [];
    return q(
      "SELECT o.id,o.numero,c.criado_em cancelada_em FROM rp_hist_os o LEFT JOIN of_historico_cancelamento c ON c.os_id=o.id" +
        (busca ? " WHERE o.numero=?" : "") +
        " ORDER BY o.numero DESC LIMIT 80",
      busca ? [busca] : [],
    );
  });
  get("/vinculo/:tipo/:id", ["ordem-servico"], async (req) => {
    const { tipo, id } = req.params;
    if (!["chamado", "pedido"].includes(tipo)) falhar(404, "Origem não localizada.");
    if (
      tipo === "chamado"
        ? !(await podeAcessarMenu(req.usuario, "assistencia-tecnica"))
        : !(await pedidoPermissions(req.usuario)).visualizar
    )
      falhar(403, "Origem não autorizada.");
    const [v] = await q("SELECT id FROM of_os WHERE excluida_em IS NULL AND " + tipo + "=?", [
      natural(id),
    ]);
    return v || {};
  });
  get("/historico/:id", ["ordem-servico"], async (req) => {
    const id = texto(req.params.id, 18),
      [old] = await q("SELECT o.numero,o.lista,o.ficha,c.criado_em cancelada_em,c.motivo FROM rp_hist_os o LEFT JOIN of_historico_cancelamento c ON c.os_id=o.id WHERE o.id=?", [id]);
    if (!old) falhar(404, "OS anterior não localizada.");
    const d = JSON.parse(old.ficha || old.lista || "{}");
    return {
      numero: old.numero, cancelada_em:old.cancelada_em, cancelamento_motivo:old.motivo,
      equipamento: d.equipamento || "",
      serie: d.numeroSerie || "",
      cliente: d.contato?.nome || "",
      anexos: await q("SELECT id,nome FROM rp_os_anexos WHERE ordem_id=? ORDER BY id", [id]),
    };
  });
  r.get(
    "/historico/:id/anexos/:foto",
    exigir("ordem-servico"),
    wrap(async (req, res) => {
      const [f] = await q("SELECT arquivo,mime FROM rp_os_anexos WHERE ordem_id=? AND id=?", [
        texto(req.params.id, 18),
        natural(req.params.foto),
      ]);
      if (!f) falhar(404, "Anexo indisponível.");
      res.attachment("OS-anexo-" + req.params.foto);
      readFile(res, f);
    }),
  );
  r.get(
    "/ordens/:id/impressao",
    exigir("ordem-servico"),
    wrap(async (req, res) => {
      const os = await obter(q, req.params.id);
      if (req.query.foto != null) {
        const [f] = await q("SELECT arquivo,mime FROM of_foto WHERE os=? AND id=?", [
          os.id,
          natural(req.query.foto),
        ]);
        if (!f) falhar(404, "Foto indisponível.");
        return readFile(res, f);
      }
      const relatorio = await relatorioParaImpressao(q, os);
      return enviarLaudo(req, res, relatorio, dir);
    }),
  );
  r.post(
    "/ordens/:id/previa-laudo",
    exigir("publicar"),
    wrap(async (req, res) => {
      const os = await obter(q, req.params.id);
      const p = await prepararRelatorio(q, os, req.body);
      return enviarLaudo(req, res, { ...p, os: os.id }, dir);
    }),
  );
  r.get(
    "/ordens/:id/pdf",
    exigir("publicar"),
    wrap(async (req, res) => {
      const [v] = await q(
        "SELECT p.os,p.dados,p.token,o.entrada,o.dados AS dados_os FROM of_publicacao p JOIN of_os o ON o.id=p.os WHERE p.os=? AND o.excluida_em IS NULL",
        [natural(req.params.id)],
      );
      if (!v) falhar(404, "Publique a versão do relatório antes de baixar.");
      return enviarLaudo(
        req,
        res,
        { ...JSON.parse(v.dados), fotos: await fotosParaImpressao(q, {id:v.os, entrada:JSON.parse(v.entrada || "null")}, JSON.parse(v.dados).fotos), identificacao: await identificacaoDaOrdem(q, JSON.parse(v.dados_os)), os: v.os, url: v.token && urlPublicada(v.os, v.token) },
        dir,
        true,
      );
    }),
  );
  get("/lixeira", ["excluir"], async (req) => {
    const pagina = natural(req.query.pagina || 1);
    if (pagina > 100000) falhar(422, "Página inválida.");
    const rows = await q(
      "SELECT id,versao,excluida_em,JSON_UNQUOTE(JSON_EXTRACT(dados,'$.cliente')) AS cliente FROM of_os WHERE excluida_em IS NOT NULL AND fase<>'Cancelada' ORDER BY excluida_em DESC,id DESC LIMIT 21 OFFSET " +
        (pagina - 1) * 20,
    );
    return { ordens: rows.slice(0, 20), proxima: rows.length > 20 };
  });
  get("/canceladas", ["ordem-servico"], async (req) => {
    const pagina=natural(req.query.pagina||1);
    if(pagina>100000)falhar(422,"Página inválida.");
    const rows=await q("SELECT id,excluida_em,JSON_UNQUOTE(JSON_EXTRACT(dados,'$.cliente')) cliente,JSON_EXTRACT(dados,'$.cancelamento') cancelamento FROM of_os WHERE fase='Cancelada' ORDER BY excluida_em DESC,id DESC LIMIT 21 OFFSET "+((pagina-1)*20));
    return {ordens:rows.slice(0,20).map(r=>({...r,cancelamento:typeof r.cancelamento==="string"?JSON.parse(r.cancelamento):r.cancelamento})),proxima:rows.length>20};
  });
  post("/ordens/excluir-lote", ["excluir"], (req) =>
    transaction((db) => excluirEmLote(db, req.body, req.usuario)),
  );
  post("/ordens/dispensa-produto-lote", ["emitir"], (req) =>
    transaction((db) => dispensarProdutoEmLote(db, req.body, req.usuario)),
  );
  post("/ordens/recebida-lote", ["receber"], (req) =>
    transaction((db) => marcarRecebidaEmLote(db, req.body, req.usuario)),
  );
  post("/ordens/aguardando-coleta-lote", ["executar"], (req) =>
    transaction((db) => disponibilizarColetaEmLote(db, req.body, req.usuario)),
  );
  for (const tipo of ["excluir", "restaurar"]) {
    post("/ordens/:id/" + tipo, ["excluir"], (req) =>
      transaction((db) =>
        moverLixeira(db, req.params.id, req.body, req.usuario, tipo === "excluir"),
      ),
    );
  }
  get("/previsoes", ["ordem-servico"], async req=>{
    if(!(await pedidoPermissions(req.usuario)).visualizar)falhar(403,"Acesso à Central de Pedidos necessário.");
    return listarPrevisoes(q,req.of.orcamento||req.of.configurar||req.of.aprovar);
  });
  get("/previsoes/catalogo", ["receber"], ()=>catalogoPrevisoes(q));
  post("/previsoes/:id", ["receber"], async req=>{
    if(!(await pedidoPermissions(req.usuario)).status)falhar(403,"Planejamento do pedido não autorizado.");
    return transaction(async db=>{
      const [existe]=await db("SELECT pedido FROM of_previsao WHERE pedido=?",[natural(req.params.id)]);
      if(!existe)falhar(404,"Encaminhe o pedido pela Central de Pedidos primeiro.");
      await salvarPrevisao(db,req.params.id,req.body,req.usuario);
      return {ok:true};
    });
  });
  get("/monitoramento-os", ["ordem-servico"], async req=>{
    if(!await podeAcessarMenu(req.usuario,"monitoramento-os"))falhar(403,"Acesso ao monitoramento de OS necessário.");
    return monitoramentoFotos(q);
  });
  get("/painel", ["ordem-servico"], (req) => listarOrdens(q, req.query, true));
  get("/relatorios/ordens", ["ordem-servico"], (req) => relatorioOrdens(q, req.query));
  r.get("/ordens-contas-receber", exigir("ordem-servico"), wrap(async (req,res) => {
    if (!req.of["contas-receber"]) falhar(403, "Acesso a Contas a Receber necessário.");
    res.json(await listarEnviosContasReceber(q));
  }));
  r.post("/ordens/enviar-contas-receber-lote", exigir("enviarReceber"), wrap(async (req,res) => {
    if (req.usuario.perfil !== "admin") falhar(403, "Somente administradores podem criar títulos financeiros.");
    const itens = Array.isArray(req.body?.ordens) ? req.body.ordens : [];
    if (!itens.length || itens.length > 100) falhar(422, "Selecione de 1 a 100 ordens de serviço.");
    const ids = itens.map((x) => Number(x?.id));
    if (ids.some((id) => !Number.isSafeInteger(id) || id < 1) || new Set(ids).size !== ids.length)
      falhar(422, "Há ordens inválidas ou repetidas na seleção.");
    const vencimento = dia(req.body?.vencimento);
    const forma = texto(req.body?.forma, 100);
    if (!forma) falhar(422, "Informe a forma de pagamento.");

    const resultados = [];
    for (const id of ids) {
      try {
        const resultado = await transaction((db) =>
          alterar(
            db,
            id,
            { chave: randomUUID(), vencimento, forma },
            req.usuario,
            "enviar-contas-receber",
            (os) => enviarContasReceber(db, os, { vencimento, forma }),
          ),
        );
        resultados.push({ id, ok: true, ...resultado });
      } catch (e) {
        resultados.push({ id, ok: false, erro: e.oficina ? e.message : "Não foi possível enviar esta OS ao financeiro." });
      }
    }
    res.json({
      total: resultados.length,
      enviadas: resultados.filter((r) => r.ok).length,
      falhas: resultados.filter((r) => !r.ok).length,
      resultados,
    });
  }));
  get("/ordens", modulos, (req) => listarOrdens(q, req.query));
  post("/ordens", ["receber"], async (req) => {
    const b = req.body;
    if (b.chamado && !(await podeAcessarMenu(req.usuario, "assistencia-tecnica")))
      falhar(403, "Acesso ao chamado não autorizado.");
    if (b.pedido && !(await pedidoPermissions(req.usuario)).status)
      falhar(403, "Encaminhamento do pedido não autorizado.");
    if ([b.pedido, b.chamado, b.origem, b.duplicar].filter(Boolean).length > 1)
      falhar(422, "Selecione uma origem por abertura.");
    return transaction((db) => abrir(db, b, req.usuario));
  });
  get("/ordens/:id", modulos, async (req) => {
    let os = await obter(q, req.params.id);
    const of = req.of;
    if(os.chamado && os.fase==="Rascunho" && of.receber && await podeAcessarMenu(req.usuario,"assistencia-tecnica")){
      await transaction(async db=>{const atual=await obter(db,os.id,true);await importarAssistencia(db,atual,req.usuario);});
      os=await obter(q,os.id);
    }
    const oficina = of["ordem-servico"],
      financeiro = of["contas-receber"] || of["contas-pagar"] || of["emissao-notas"];
    const dados = { modelo: os.dados.modelo, cliente: os.dados.cliente, unidade: os.dados.unidade };
    if (financeiro) Object.assign(dados, {
      canal: os.dados.canal, destino: os.dados.destino, precoFinal: os.dados.precoFinal,
      destinatarioFiscal: os.dados.destinatarioFiscal || os.dados.destino || {cliente: os.dados.cliente, documento: os.dados.cnpj},
    });
    if (oficina) Object.assign(dados, os.dados);
    if(dados.previsaoOS && !(of.orcamento||of.configurar||of.aprovar)){
      const {custo,preco,materiais,...rest}=dados.previsaoOS;
      dados.previsaoOS={...rest,materiais:(materiais||[]).map(({custo,subtotal,...m})=>m)};
    }
    const base = {
      entrada: !!os.entrada,
      ...(oficina ? { recebidoEm: os.entrada?.horario || null, desmontagemId: os.entrada?.desmontagemId || null } : {}),
      id: os.id,
      maquina: os.maquina,
      plaqueta: os.plaqueta,
      fase: os.fase,
      espera: os.espera,
      sigla: os.sigla,
      responsavel: os.responsavel,
      versao: os.versao,
      criado_em: os.criado_em,
      atualizado_em: os.atualizado_em,
      unidade_id: os.unidade_id,
      pedido: os.pedido,
      chamado: os.chamado,
      origem_id: os.origem_id,
      dados,
    };
    const run = (sql) => q(sql, [os.id]);
    if (oficina) base.comprovantes = await run("SELECT c.protocolo,c.coletor FROM of_evento e JOIN of_entrega c ON c.protocolo=e.chave WHERE e.os=? AND e.tipo='entrega' ORDER BY e.id DESC");
    if (oficina) base.videos = await run("SELECT id,nome,mime,criado_em FROM of_video_recebimento WHERE os=? ORDER BY id");
    const [situacaoFiscal] = await run(
      "SELECT COUNT(CASE WHEN tipo IN ('NF-e','NFS-e') AND estado='Autorizado' AND protocolo IS NOT NULL THEN 1 END) AS emitidas, COUNT(CASE WHEN tipo IN ('NF-e','NFS-e') AND estado NOT IN ('Autorizado','Cancelado') THEN 1 END) AS pendentes, COUNT(CASE WHEN (tipo='Remessa' AND estado='Registrado') OR (tipo='Retorno' AND estado='Autorizado' AND protocolo IS NOT NULL) THEN 1 END) AS remessas, COUNT(CASE WHEN JSON_EXTRACT(dados,'$.externa')=1 AND protocolo IS NOT NULL THEN 1 END) AS externas, COUNT(CASE WHEN tipo='Remessa' AND estado='Registrado' THEN 1 END) AS remessa_recebida, COUNT(CASE WHEN tipo='Retorno' AND ((estado='Autorizado' AND protocolo IS NOT NULL) OR estado='Registrado') THEN 1 END) AS retorno_emitido, COUNT(CASE WHEN tipo='NFS-e' AND estado='Autorizado' AND protocolo IS NOT NULL THEN 1 END) AS nfse_emitida, COUNT(CASE WHEN tipo='NF-e' AND estado='Autorizado' AND protocolo IS NOT NULL THEN 1 END) AS nfe_emitida FROM of_documento WHERE os=? AND estado<>'Cancelado'",
    );
    const [dispensa] = await run("SELECT dados FROM of_evento WHERE os=? AND tipo='ignorar-etapa-fiscal' ORDER BY id DESC LIMIT 1");
    const dispensasEventos = await run(
      "SELECT dados FROM of_evento WHERE os=? AND tipo='dispensa-fiscal-item' ORDER BY id",
    );
    const dispensas = {};
    for (const evento of dispensasEventos) {
      try {
        const dadosDispensa = JSON.parse(evento.dados);
        if (["remessa", "retorno", "nfse", "nfe"].includes(dadosDispensa.item))
          dispensas[dadosDispensa.item] = {
            dispensado: dadosDispensa.dispensado === true,
            justificativa: dadosDispensa.justificativa || "",
          };
      } catch {}
    }
    const dispensaGlobal = dispensa ? JSON.parse(dispensa.dados) : null;
    const definicoesFiscal = [
      ["remessa", "Nota fiscal de remessa", Number(situacaoFiscal.remessa_recebida) > 0],
      ["retorno", "Nota fiscal de retorno", Number(situacaoFiscal.retorno_emitido) > 0],
      ["nfse", "Nota fiscal de serviço", Number(situacaoFiscal.nfse_emitida) > 0],
      ["nfe", "Nota fiscal de produto", Number(situacaoFiscal.nfe_emitida) > 0],
    ];
    const itensFiscal = Object.fromEntries(
      definicoesFiscal.map(([chave, nome, concluido]) => {
        const registro = dispensas[chave] || {};
        const possuiDispensaExplicita = Object.prototype.hasOwnProperty.call(dispensas, chave);
        const padraoProdutoNaoNecessario =
          chave === "nfe" &&
          dados.notaProdutoNaoNecessaria === true &&
          !possuiDispensaExplicita &&
          !dispensaGlobal;
        const dispensado =
          !!dispensaGlobal || !!registro.dispensado || padraoProdutoNaoNecessario;
        return [
          chave,
          {
            nome,
            concluido: !!concluido,
            dispensado,
            resolvido: !!concluido || dispensado,
            justificativa: dispensaGlobal?.justificativa || registro.justificativa || "",
          },
        ];
      }),
    );
    const listaFiscal = Object.values(itensFiscal);
    const pendenciasFiscal = listaFiscal.filter((item) => !item.resolvido);
    base.situacaoFiscal = {
      justificativa: dispensaGlobal?.justificativa || "",
      emitidas: Number(situacaoFiscal.emitidas),
      externas: Number(situacaoFiscal.externas),
      remessas: Number(situacaoFiscal.remessas),
      pendentes: Number(situacaoFiscal.pendentes),
      itens: itensFiscal,
      percentual: Math.round(
        (listaFiscal.filter((item) => item.resolvido).length / listaFiscal.length) * 100,
      ),
      pendenciasTotal: pendenciasFiscal.length,
      pendenciasNomes: pendenciasFiscal.map((item) => item.nome),
    };
    const [
      fotos,
      itens,
      orcamentos,
      materiais,
      ferramentas,
      documentos,
      receber,
      pagar,
      historico,
      visitas,
    ] = await Promise.all([
      oficina
        ? run("SELECT id,categoria,legenda,item,criado_em FROM of_foto WHERE os=? ORDER BY id")
        : [],
      oficina || of["estoque-local"] || of.almoxarifado
        ? run(
            "SELECT i.*,p.dados AS processo,IF(t.item IS NULL,COALESCE(GREATEST(0,TIMESTAMPDIFF(SECOND,i.inicio,COALESCE(i.fim,IF(i.situacao='Em execução',NOW(),i.inicio)))),0),t.segundos+COALESCE(GREATEST(0,TIMESTAMPDIFF(SECOND,t.retomado,NOW())),0)) AS segundos FROM of_item i LEFT JOIN of_item_processo p ON p.item=i.id LEFT JOIN of_tempo_item t ON t.item=i.id WHERE i.os=? ORDER BY i.id",
          )
        : [],
      oficina || financeiro ? run("SELECT o.*,v.nome_autor,v.motivo,v.modo,DATE_FORMAT(v.validade,'%Y-%m-%d') AS validade,DATE_FORMAT(v.prazo,'%Y-%m-%d') AS prazo,(SELECT e.nome FROM of_evento e WHERE e.os=o.os AND e.tipo='orcamento' AND JSON_UNQUOTE(JSON_EXTRACT(e.dados,'$.id'))=CAST(o.id AS CHAR) ORDER BY e.id DESC LIMIT 1) AS autor_legado FROM of_orcamento o LEFT JOIN of_orcamento_versao v ON v.orcamento=o.id WHERE o.os=? ORDER BY o.id DESC") : [],
      run("SELECT * FROM of_movimento WHERE os=? ORDER BY id DESC"),
      run(
        "SELECT e.*,f.codigo FROM of_emprestimo e JOIN of_ferramenta f ON f.id=e.ferramenta WHERE e.os=? ORDER BY e.id DESC",
      ),
      financeiro
        ? q(
            "SELECT id,tipo,estado,dados,protocolo,chave_oficial,(SELECT nome FROM of_documento_arquivo a WHERE a.doc=of_documento.id) arquivo FROM of_documento WHERE os=? AND ((tipo='Compra' AND ?=1) OR (tipo<>'Compra' AND ?=1)) ORDER BY id DESC",
            [
              os.id,
              of["contas-pagar"] ? 1 : 0,
              of["emissao-notas"] || of["contas-receber"] ? 1 : 0,
            ],
          )
        : [],
      of["contas-receber"] ? titulos(q, os.id, "contas_receber") : [],
      of["contas-pagar"] ? titulos(q, os.id, "contas_pagar") : [],
      oficina
        ? run(
            "SELECT id,tipo,nome,criado_em,IF(tipo='reabrir-etapa',dados,NULL) AS retorno FROM of_evento WHERE os=? ORDER BY id DESC LIMIT 200",
          )
        : [],
      oficina
        ? q(
            "SELECT id,fase,criado_em FROM of_os WHERE maquina=? AND excluida_em IS NULL ORDER BY id DESC",
            [os.maquina],
          )
        : [],
    ]);
    const [pub] = of.publicar
      ? await run("SELECT dados,token FROM of_publicacao WHERE os=? AND token IS NOT NULL")
      : [];
    const [transporteDocumento] = oficina
      ? await run("SELECT nome,mime,atualizado_em FROM of_transporte_documento WHERE os=?")
      : [];
    return {
      ...base,
      comprasVinculadas: of["contas-pagar"]
        ? await run(
            "SELECT c.doc,c.valor,d.os AS principal,d.dados FROM of_compra_os c JOIN of_documento d ON c.doc=d.id WHERE c.os=? ORDER BY c.doc DESC",
          ).then((rows) =>
            rows.map((r) => ({
              doc: r.doc,
              valor: r.valor,
              principal: r.principal,
              numero: JSON.parse(r.dados).numero,
            })),
          )
        : [],
      publicacao: pub ? { ...JSON.parse(pub.dados), url: urlPublicada(os.id, pub.token) } : null,
      transporteDocumento: transporteDocumento || null,
      fotos,
      itens: itens.map(i=>({...i,processo:i.processo ? JSON.parse(i.processo) : {passos:[],responsaveis:[]}})),
      ...((of.configurar||of.orcamento||of.aprovar||of["contas-receber"])&&oficina?{custoEquipe:apurarCustoEquipe(itens,await run("SELECT c.item,c.dados FROM of_custo_etapa c JOIN of_item i ON i.id=c.item WHERE i.os=?"))}:{}),
      orcamentos: await Promise.all(orcamentos.map(async (r) => {const [c]=of.configurar||of.orcamento||of.aprovar||of["contas-receber"]?await q("SELECT dados FROM of_orcamento_config WHERE orcamento=?",[r.id]):[];const [ss]=await q("SELECT dados FROM of_orcamento_servicos WHERE orcamento=?",[r.id]);const servicos=ss?JSON.parse(ss.dados).map(({config,...item})=>({...item,...(of.configurar||of.orcamento||of.aprovar||of["contas-receber"]?{config}:{})})):undefined;return {...r,materiais:JSON.parse(r.materiais),...(servicos?{servicos}:{}),...(c?{config:JSON.parse(c.dados)}:{})};})),
      materiais,
      ferramentas,
      documentos: documentos.map((r) => ({ ...r, dados: JSON.parse(r.dados) })),
      receber,
      pagar,
      historico,
      visitas,
    };
  });
  function mut(url, g, fn) {
    post("/ordens/:id/" + url, g, (req) =>
      transaction((db) =>
        alterar(db, req.params.id, req.body, req.usuario, url, (os) =>
          fn(db, os, req.body, req.usuario, req),
        ),
      ),
    );
  }
  mut("ignorar-etapa-fiscal", ["emitir"], async (db, os, b) => {
    const justificativa = texto(b.justificativa, 1000);
    if (!justificativa) falhar(422, "Informe a justificativa para ignorar a etapa.");
    const [registrada] = await db("SELECT id FROM of_evento WHERE os=? AND tipo='ignorar-etapa-fiscal' LIMIT 1", [os.id]);
    if (registrada) falhar(409, "A etapa já foi ignorada nesta OS. Atualize a tela.");
    return { justificativa };
  });
  mut("dispensa-fiscal-item", ["emitir"], async (_db, _os, b) => {
    const item = texto(b.item, 20);
    if (!["remessa", "retorno", "nfse", "nfe"].includes(item))
      falhar(422, "Obrigação fiscal inválida.");
    const dispensado =
      b.dispensado === true ||
      b.dispensado === 1 ||
      b.dispensado === "1" ||
      b.dispensado === "true";
    const justificativa = dispensado ? texto(b.justificativa, 500) : "";
    if (dispensado && !justificativa)
      falhar(422, "Informe o motivo para marcar esta obrigação como não necessária.");
    return { item, dispensado, justificativa };
  });
  get("/responsaveis", ["receber"], () => q("SELECT id,nome,foto_url FROM usuarios WHERE ativo=1 ORDER BY nome,id"));
  mut("ficha", ["receber"], ficha);
  mut("numero-serie", ["receber"], alterarNumeroSerie);
  const direitosDestino = async (u) => {
    const permissoes = await pedidoPermissions(u);
    const acoes = await moduleActions(u, "central-pedidos");
    return {
      criar: permissoes.visualizar && acoes.criar,
      baixar: permissoes.status && acoes.editar,
    };
  };
  mut("destino", ["receber", "executar"], async (db, o, b, u) =>
    confirmarDestino(db, o, b, u, await direitosDestino(u)),
  );
  mut("retirar-pedido-destino", ["receber", "executar"], async (db, o, b, u) =>
    retirarPedidoDestino(db, o, b, u, await direitosDestino(u)),
  );
  mut("reabrir-etapa", ["executar"], reabrirEtapa);
  mut("recebimento", ["receber"], async (db, o, b, u) => {
    if (o.fase !== "Rascunho") falhar(409, "Esta OS já foi recebida.");
    await ficha(db, o, b);
    return transicao(db, await obter(db, o.id), { fase: "Recebida" }, u);
  });
  mut("etapa", ["executar", "receber"], (db, o, b, u, req) => {
    if (o.fase !== "Rascunho" && !req.of.executar) falhar(403, "Permissão de execução necessária.");
    if (b.fase === "Entregue" && o.fase !== "Entregue") falhar(409, "Confirme a entrega pelo termo de retirada assinado.");
    return transicao(db, o, b, u);
  });
  get("/processos/modelo",["configurarExecucao","executar"],()=>modeloExecucao(q));
  post("/processos/modelo",["configurarExecucao"],req=>transaction(db=>salvarModelo(db,req.body)));
  get("/processos/lotes", ["executar"], () => q(
    "SELECT e.chave,MAX(e.criado_em) criado,COUNT(*) maquinas,MAX(JSON_UNQUOTE(JSON_EXTRACT(e.dados,'$.etapa'))) etapa FROM of_evento e JOIN of_os o ON o.id=e.os WHERE e.tipo='iniciar-processo' AND o.excluida_em IS NULL GROUP BY e.chave ORDER BY criado DESC LIMIT 100"
  ));
  get("/processos/lotes/:chave", ["executar"], req => q(
    "SELECT e.os id,o.sigla,e.dados FROM of_evento e JOIN of_os o ON o.id=e.os WHERE e.tipo='iniciar-processo' AND e.chave=? AND o.excluida_em IS NULL ORDER BY e.os",
    [chave(req.params.chave)]
  ));
  mut("equipe-processo", ["executar"], async (db,os,b) => {
    if (os.fase !== "Em execução" || Number(b.versao) !== os.versao) falhar(409,"Atualize o painel e confira a situação da OS.");
    const [i] = await db("SELECT * FROM of_item WHERE id=? AND os=?", [natural(b.id),os.id]);
    if (!i || ["Concluído","Dispensado"].includes(i.situacao)) falhar(409,"Etapa indisponível para atribuição.");
    if (!Array.isArray(b.responsaveis) || !b.responsaveis.length) falhar(422,"Selecione a equipe.");
    const processo = await prepararProcesso(db,{id:i.id,responsaveis:b.responsaveis});
    await gravarProcesso(db,i.id,processo);
    await registrarCustoEtapa(db,i.id,processo,i.situacao==="Em execução");
    await db("UPDATE of_item SET executor=? WHERE id=?",[processo.responsaveis.map(p=>p.nome).join(", ").slice(0,180),i.id]);
    return {id:i.id,responsaveis:processo.responsaveis.map(p=>p.id)};
  });
  get("/processos/etapas",["executar"],async()=>{
    const modelo=await modeloExecucao(q);
    const linhas=await q("SELECT DISTINCT i.etapa FROM of_item i JOIN of_os o ON o.id=i.os WHERE o.fase='Em execução' AND o.excluida_em IS NULL ORDER BY i.etapa");
    return [...new Set([...modelo.etapas.map(e=>e.nome),...linhas.map(i=>i.etapa)])];
  });
  get("/processos/equipe",["executar"],()=>q("SELECT id,nome,foto_url FROM usuarios WHERE ativo=1 ORDER BY nome"));
  mut("configurar-checklist", ["configurarExecucao"], async (db, os, b) => {
    if (Number(b.versao) !== os.versao) falhar(409, "Atualize a OS antes de editar o checklist.");
    const [item] = await db("SELECT i.id,i.etapa,i.situacao,p.dados FROM of_item i LEFT JOIN of_item_processo p ON p.item=i.id WHERE i.os=? AND i.id=?", [os.id, natural(b.id)]);
    if (!item) falhar(404, "Etapa não encontrada.");
    if (["Concluída","Entregue"].includes(os.fase) || ["Concluído","Dispensado"].includes(item.situacao)) falhar(409, "Esta etapa já foi encerrada.");
    const processo = item.dados ? JSON.parse(item.dados) : {passos:[], responsaveis:[]};
    const feitos = new Map(processo.passos.map(p => [p.nome,p]));
    processo.passos = validarModelo([{nome:item.etapa, passos:b.passos}])[0].passos.map(nome => feitos.get(nome) || {nome, feito:false});
    await gravarProcesso(db, item.id, processo);
    return {id:item.id, passos:processo.passos};
  });
  mut("iniciar-processo",["executar"],async(db,os,b,u)=>{
    if (os.fase !== "Em execução") falhar(409,"A OS precisa estar em execução.");
    const nome=texto(b.etapa,90);
    const rows=await db("SELECT * FROM of_item WHERE os=? AND etapa=?",[os.id,nome]);
    if (rows.length>1) falhar(409,"Etapas com o mesmo nome. Selecione a etapa individualmente.");
    const i=rows[0];
    if (i && ["Concluído","Dispensado"].includes(i.situacao)) falhar(409,"Esta etapa já foi encerrada.");
    if (i?.situacao==="Em execução") return {id:i.id,etapa:i.etapa,estado:"Já em execução"};
    const padrao=(await modeloExecucao(db)).etapas.find(e=>e.nome===nome);
    if (!i && !padrao) falhar(409,"Etapa ausente do roteiro e desta OS.");
    return item(db,os,{id:i?.id,etapa:nome,descricao:i?.descricao || nome,obs:i?.obs,executor:i?.executor || u.nome,passos:i ? undefined : padrao.passos,situacao:"Em execução"});
  });
  mut("item", ["executar","configurarExecucao"], async (db, os, b, u, req) => {
    if (!b.id) {
      if (!req.of.configurarExecucao) falhar(403,"Permissão de configuração da execução necessária.");
      if (!req.of.executar && (b.situacao && b.situacao!=="Pendente" || b.feitos)) falhar(403,"Permissão de execução necessária.");
    } else {
      if (!req.of.executar) falhar(403,"Permissão de execução necessária.");
      const [atual] = await db("SELECT etapa FROM of_item WHERE os=? AND id=?", [os.id,natural(b.id)]);
      if (atual && b.etapa !== atual.etapa && !req.of.configurarExecucao) falhar(403,"Permissão de configuração da execução necessária.");
    }
    return item(db,os,b,u);
  });
  async function salvarOrcamento(db, o, b, u, req) {
    if (!(b.situacao === "Aprovado" ? req.of.aprovar : req.of.orcamento))
      falhar(403, "Permissão de orçamento necessária.");
    const [anterior]=await db("SELECT id FROM of_orcamento WHERE os=? ORDER BY id DESC LIMIT 1",[o.id]);
    if (Number(b.orcamentoAnterior||0)!==Number(anterior?.id||0)) falhar(409,"O orçamento mudou. Reabra a tela antes de salvar.");
    const motivo=texto(b.motivo,1000);
    if(anterior&&!motivo)falhar(422,"Informe o motivo da atualização.");
    const modo=b.modo || "aprovar";
    if(!["aprovar","antecipar","nenhum"].includes(modo))falhar(422,"Modo de reserva inválido.");
    if(o.fase==="Entregue")falhar(409,"OS entregue: orçamento disponível somente para consulta.");
    const [titulo]=await db("SELECT id FROM of_titulo WHERE os=? AND tipo='contas_receber' LIMIT 1",[o.id]);
    const [fiscal]=await db("SELECT id FROM of_documento WHERE os=? AND tipo IN ('NF-e','NFS-e') AND estado<>'Cancelado' LIMIT 1",[o.id]);
    if(titulo||fiscal)falhar(409,"Já existe documento fiscal ou título financeiro. Revise no financeiro antes de alterar o orçamento.");
    let composto=null;
    if(b.servicos!==undefined){
      composto=await prepararServicosOrcamento(db,b.servicos);
      Object.assign(b,{nome:composto.nome,modelo:composto.modelo,preco:composto.preco,materiais:composto.materiais});
    }else if(anterior){
      const [ss]=await db("SELECT dados FROM of_orcamento_servicos WHERE orcamento=?",[anterior.id]);
      if(ss&&JSON.parse(ss.dados).length>1)falhar(409,"Atualize a tela para editar um orçamento com vários serviços.");
    }
    if(!Array.isArray(b.materiais)||new Set(b.materiais.map(x=>String(x.estoque))).size!==b.materiais.length)falhar(422,"Confira os materiais; não repita o mesmo saldo.");
    b.planejar=b.materiais.length>0&&b.situacao!=="Recusado"&&(modo==="antecipar"||(modo==="aprovar"&&b.situacao==="Aprovado"));
    if(o.fase==="Concluída"&&b.planejar)falhar(409,"OS concluída: selecione não reservar estoque.");
    const validade=b.validade?dia(b.validade):null;
    const prazo=b.prazo?dia(b.prazo):null;
    if(b.planejar&&b.situacao!=="Aprovado"&&!validade)falhar(422,"Informe a validade da reserva antecipada.");
    if(!composto&&b.modelo){const [s]=await db("SELECT dados FROM of_servico_config WHERE modelo=?",[natural(b.modelo)]);if(s){const config=JSON.parse(s.dados);if(!config.ativo)falhar(422,"Serviço inativo.");if(!Array.isArray(b.materiais))falhar(422,"Confira os materiais.");b.materiais=b.materiais.map(x=>({estoque:x.estoque,quantidade:x.quantidade}));}}
    const r = await orcar(db, o, b);
    if(composto){await db("INSERT INTO of_orcamento_servicos(orcamento,dados) VALUES(?,?)",[r.id,JSON.stringify(composto.servicos)]);if(composto.config)await db("INSERT INTO of_orcamento_config(orcamento,dados) VALUES(?,?)",[r.id,JSON.stringify(composto.config)]);}
    else if(b.modelo){const [s]=await db("SELECT dados FROM of_servico_config WHERE modelo=?",[natural(b.modelo)]);if(s){const config=calcularServico(entradaServico(JSON.parse(s.dados)),r.previsto,r.preco);await db("INSERT INTO of_orcamento_config(orcamento,dados) VALUES(?,?)",[r.id,JSON.stringify(config)]);}}
    await vincularOS(db,o,b,u,r,req.of.aprovar);
    await db("INSERT INTO of_orcamento_versao(orcamento,autor,nome_autor,motivo,modo,validade,prazo) VALUES(?,?,?,?,?,?,?)",[r.id,u.id,u.nome,motivo||"Criação do orçamento",modo,validade,prazo]);
    return r;
  }
  mut("orcamento", ["orcamento", "aprovar"], salvarOrcamento);
  post("/ordens/orcamento-situacao-lote", ["orcamento", "aprovar"], req =>
    transaction(db => situacaoOrcamentoEmLote(db, req.body, req.usuario, req.of, salvarOrcamento))
  );
  get("/avisos-materiais", ["executar","estoque"], async req => {
    const [fila] = req.of.estoque ? await q("SELECT COUNT(*) n FROM of_requisicao_material r JOIN of_os o ON o.id=r.os WHERE o.excluida_em IS NULL AND o.fase NOT IN ('Concluída','Entregue','Rascunho') AND r.estado='Aguardando'") : [{n:0}];
    const prontos = req.of.executar ? await q("SELECT r.id,r.os,r.material,r.quantidade,r.unidade FROM of_requisicao_material r JOIN of_os o ON o.id=r.os WHERE o.excluida_em IS NULL AND o.fase NOT IN ('Concluída','Entregue','Rascunho') AND r.solicitante=? AND r.estado='Pronto para retirada' ORDER BY r.id DESC LIMIT 100",[req.usuario.id]) : [];
    const [total] = req.of.executar ? await q("SELECT COUNT(*) n FROM of_requisicao_material r JOIN of_os o ON o.id=r.os WHERE o.excluida_em IS NULL AND o.fase NOT IN ('Concluída','Entregue','Rascunho') AND r.solicitante=? AND r.estado='Pronto para retirada'",[req.usuario.id]) : [{n:0}];
    return {estoque:!!req.of.estoque,producao:!!req.of.executar,aguardando:Number(fila.n),prontos:Number(total.n),materiais:prontos};
  });
  get("/requisicoes-materiais", ["estoque"], req => listarRequisicoes(q, null));
  get("/ordens/:id/requisicoes-materiais", ["executar","estoque"], async req => {
    const os = await obter(q, req.params.id);
    return listarRequisicoes(q, os.id);
  });
  mut("solicitar-material", ["executar"], solicitarMaterial);
  mut("atender-material", ["estoque"], atenderMaterial);
  mut("movimento", ["estoque"], (db,o,b,u)=>avulso(db,o,b,u,movimentar));
  mut("ferramenta", ["ferramenta"], ferramenta);
  mut("documento", ["emitir", "comprar"], (db, o, b, u, req) => {
    if (!(b.tipo === "Compra" ? req.of.comprar : req.of.emitir))
      falhar(403, "Documento não autorizado.");
    return documento(db, o, b);
  });
  post("/ordens/:id/revisar-fiscal", ["emitir"], async (req) =>
    revisarDocumento(q, await obter(q, req.params.id), req.body),
  );
  mut("conciliar", ["emitir"], conciliar);
  mut("enviar-contas-receber", ["enviarReceber"], async (db, os, b, u) => {
    if (u.perfil !== "admin") falhar(403, "Somente administradores podem criar títulos financeiros.");
    return enviarContasReceber(db, os, b);
  });
  mut("recebimento", ["receberValor"], (db, o, b, u) => baixar(db, o, b, u, "contas_receber"));
  mut("pagamento", ["pagar"], (db, o, b, u) => baixar(db, o, b, u, "contas_pagar"));
  get("/titulos/:tipo", ["contas-pagar", "contas-receber"], (req) => {
    const m = req.params.tipo;
    if (!["contas-pagar", "contas-receber"].includes(m) || !req.of[m])
      falhar(403, "Financeiro não autorizado.");
    return titulos(q, null, m.replace("-", "_"));
  });
  get("/titulos-alimentacao", ["contas-pagar"], (req) => {
    if(!req.of["contas-pagar"]) falhar(403,"Financeiro não autorizado.");
    return titulosAlimentacao();
  });
  r.get("/titulos-alimentacao/:id/:tipo",exigir("contas-pagar"),wrap(async(req,res)=>{
    try{await baixarAlimentacao({id:req.params.id,tipo:req.params.tipo,inline:true},res);}catch(e){if(e.status>=400&&e.status<500)return res.status(e.status).json({erro:e.message});throw e;}
  }));
  r.post("/titulos-alimentacao/:id/pagar",exigir("pagar"),receberPdfAlimentacao,wrap(async(req,res)=>{
    try{res.json(await anexarAlimentacao({id:req.params.id,tipo:"pagamento",file:req.file,usuario:req.usuario.id,ip:req.ip,info:req.body}));}catch(e){if(e.status>=400&&e.status<500)return res.status(e.status).json({erro:e.message});throw e;}
  }));
  get("/materiais", ["estoque-local", "almoxarifado", "orcamento", "aprovar", "executar"], (req) =>
    buscarMaterial(q, req.query.busca || ""),
  );
  get("/estoque-saldos", ["estoque-local"], async (req) => {
    const itens = await buscarMaterial(q, req.query.busca || "", req.query.cursor ?? 0);
    return { itens, proximo: itens.length === 400 ? Number(itens.at(-1).id) : null };
  });
  get("/modelos", ["ordem-servico"], async (req) =>
    (await q("SELECT m.*,s.dados AS config FROM of_modelo m LEFT JOIN of_servico_config s ON s.modelo=m.id ORDER BY m.nome")).map(({config,...v})=>({...v,materiais:JSON.parse(v.materiais),config:config&&(req.of.configurar||req.of.orcamento||req.of.aprovar)?JSON.parse(config):null})),
  );
  get("/servicos/:id/historico", ["configurar"], async req=> (await q("SELECT id,nome_autor,criado_em,dados FROM of_servico_historico WHERE modelo=? ORDER BY id DESC LIMIT 100",[natural(req.params.id)])).map(({dados,...v})=>({...v,...JSON.parse(dados)})));
  get("/servicos/categorias", ["configurar"], ()=>q("SELECT nome FROM of_servico_categoria ORDER BY nome"));
  post("/servicos/categorias", ["configurar"], async req=>{const nome=texto(req.body.nome,100);if(!nome)falhar(422,"Informe a categoria.");await q("INSERT IGNORE INTO of_servico_categoria(nome) VALUES(?)",[nome]);return {nome};});
  get("/servicos/custos-cargos", ["configurar"], async ()=> (await custosCargosCHP()).map(({versoes,...cargo})=>cargo));
  get("/servicos/profissionais-chp", ["configurar"], async ()=> (await equipeCHP()).map(u=>({id:u.id,nome:u.nome,cargo:u.cargo,departamento:u.departamento,chp_centavos:u.chp_centavos,estado:u.estado,versao:u.versao,vigencia:u.vigencia})));
  post("/servicos/custos-cargos", ["configurar"], req=>transaction(async db=>{
    const id=natural(req.body.cargo), custo=numero(req.body.custo);
    const [cargo]=await db("SELECT id FROM cargos WHERE id=?",[id]);
    if(!cargo)falhar(404,"Cargo não encontrado.");
    await db("INSERT INTO of_custo_cargo(cargo,custo_hora,autor) VALUES(?,?,?) ON DUPLICATE KEY UPDATE custo_hora=VALUES(custo_hora),autor=VALUES(autor)",[id,custo,req.usuario.id]);
    return {id,custo_hora:custo};
  }));
  get("/servicos/material/:id", ["configurar","configurarExecucao","orcamento","aprovar"], async req=>{
    const s=await saldoMaterial(q,req.params.id);
    return {id:s.id,codigo:s.codigo,nome:s.nome,unidade:s.unidade,deposito:s.deposito,custo:s.custo,saldo:s.saldo===null?null:Number(s.saldo)/10000};
  });
  get("/servicos/materiais", ["configurar","configurarExecucao","orcamento","aprovar"], async req=>{if(req.query.cursor===undefined)return buscarMaterial(q,req.query.busca||"");const itens=await buscarMaterial(q,req.query.busca||"",req.query.cursor);return {itens,proximo:itens.length===400?Number(itens.at(-1).id):null};});
  post("/servicos/importar", ["configurar"], req=>transaction(async db=>{
    const b=req.body;
    if(b.formato!=="rodrinox-servicos-v1"||!Array.isArray(b.servicos)||!b.servicos.length||b.servicos.length>100)falhar(422,"Escolha um arquivo de serviços válido com até 100 registros.");
    const existentes=new Set((await db("SELECT nome FROM of_modelo")).map(x=>x.nome.trim().toLocaleLowerCase("pt-BR")));
    const vistos=new Set(), novos=[], ignorados=[];
    for(const s of b.servicos){
      if(!s||typeof s!=="object"||!Array.isArray(s.materiais)||s.materiais.length>100)falhar(422,"Composição de serviço inválida.");
      const nome=texto(s.nome,180);if(!nome)falhar(422,"Serviço sem nome.");
      const k=nome.toLocaleLowerCase("pt-BR");
      if(vistos.has(k))falhar(422,"Nome repetido no arquivo: "+nome);vistos.add(k);
      if(existentes.has(k)){ignorados.push(nome);continue;}
      if(!s.config||typeof s.config!=="object")falhar(422,"Serviço sem configuração gerencial: "+nome+". Cadastre-o individualmente.");
      const materiaisEntrada=[];
      for(const x of s.materiais){
        if(!x||typeof x!=="object")falhar(422,"Material inválido: "+nome);
        const atual=await saldoMaterial(db,natural(x.estoque));
        if(!x.codigo||String(atual.codigo)!==String(x.codigo)||!x.unidade||String(atual.unidade)!==String(x.unidade))falhar(422,"Material incompatível com o estoque atual no serviço "+nome+": "+(x.codigo||x.estoque));
        materiaisEntrada.push({estoque:atual.id,quantidade:x.quantidade});
      }
      const {materiais,previsto}=await composicao(db,materiaisEntrada);
      const preco=Number(s.config.preco);
      if(!Number.isSafeInteger(preco)||preco<0)falhar(422,"Preço inválido: "+nome);
      const config=calcularServico(entradaServico(s.config),previsto,preco);
      if(typeof s.config.foto==="string"&&s.config.foto.length<=150000&&/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(s.config.foto))config.foto=s.config.foto;
      if(Array.isArray(s.config.extras)&&s.config.extras.length<=100&&s.config.extras.every(x=>x&&typeof x.nome==="string"&&["operacional","terceiro"].includes(x.tipo)&&Number.isSafeInteger(x.custo)&&x.custo>=0)&&s.config.extras.filter(x=>x.tipo==="operacional").reduce((n,x)=>n+x.custo,0)===config.operacional&&s.config.extras.filter(x=>x.tipo==="terceiro").reduce((n,x)=>n+x.custo,0)===config.terceiros)config.extras=s.config.extras.map(x=>({nome:texto(x.nome,180),tipo:x.tipo,custo:x.custo}));
      novos.push({nome,materiais,config});
    }
    if(b.confirmar!==true)return {previa:true,novos:novos.map(x=>({nome:x.nome,preco:x.config.preco,custo:x.config.custo})),ignorados};
    for(const s of novos){
      const v=await db("INSERT INTO of_modelo(nome,materiais) VALUES(?,?)",[s.nome,JSON.stringify(s.materiais)]);
      const id=v.insertId;
      await db("INSERT INTO of_servico_config(modelo,dados) VALUES(?,?)",[id,JSON.stringify(s.config)]);
      await db("INSERT INTO of_servico_historico(modelo,autor,nome_autor,dados) VALUES(?,?,?,?)",[id,req.usuario.id,req.usuario.nome,JSON.stringify(s)]);
    }
    return {importados:novos.length,ignorados};
  }));
  post("/modelos", ["configurar"], req=>transaction(async db=>{
    const b=req.body,nome=texto(b.nome,180);
    if(!Array.isArray(b.materiais)||b.materiais.length>100)falhar(422,"Confira os materiais.");
    if(!nome)falhar(422,"Informe o serviço.");
    const {materiais,previsto}=await composicao(db,b.materiais.map(x=>({estoque:x.estoque,quantidade:x.quantidade})));
    if(Array.isArray(b.maoObra))for(const a of b.maoObra){delete a.tarifaEquipe;delete a.referenciaCHP;if(Array.isArray(a.profissionais)&&a.profissionais.length){
      if(a.profissionais.length>100||a.cargo)falhar(422,"Selecione profissionais ou cargo, não ambos.");
      const ids=[...new Set(a.profissionais.map(natural))];if(ids.length!==a.profissionais.length)falhar(422,"Profissionais repetidos.");
      const equipe=(await equipeCHP(db)).filter(u=>ids.includes(Number(u.id)));
      if(equipe.length!==ids.length||equipe.some(u=>u.estado!=="configurado"||u.chp_centavos==null))falhar(422,"Todos os profissionais devem ter CHP válido no RH.");
      a.pessoas=equipe.length;a.funcao="Equipe selecionada";a.hora=(equipe.reduce((n,u)=>n+Number(u.chp_centavos),0)/100).toFixed(2);a.tarifaEquipe=true;
      a.referenciaCHP={origem:"rh_individual",versoes:equipe.map(u=>({usuario_id:u.id,versao:u.versao,chp_centavos:Number(u.chp_centavos),vigencia:u.vigencia}))};
    }else if(a.cargo){const cargo=(await custosCargosCHP(db)).find(c=>String(c.id)===String(natural(a.cargo)));if(!cargo||cargo.custo_hora==null)falhar(422,"Configure o custo por hora do cargo.");a.funcao=cargo.nome;a.hora=(Number(cargo.custo_hora)/100).toFixed(2);a.referenciaCHP={origem:cargo.origem,apurados:cargo.apurados,total_ativos:cargo.total_ativos,versoes:cargo.versoes};}}
    const config=calcularServico(b,previsto,numero(b.preco??0));
    for(let i=0;i<config.atividades.length;i++)if(b.maoObra[i].referenciaCHP?.origem==="rh_individual"){config.atividades[i].profissionais=b.maoObra[i].profissionais.map(natural);config.atividades[i].referenciaCHP=b.maoObra[i].referenciaCHP;config.atividades[i].tarifaEquipe=true;}
    for(let i=0;i<config.atividades.length;i++)if(b.maoObra[i].cargo){config.atividades[i].cargo=natural(b.maoObra[i].cargo);config.atividades[i].referenciaCHP=b.maoObra[i].referenciaCHP;}
    if(b.foto!==undefined){if(typeof b.foto!=="string"||b.foto.length>150000||(b.foto&&!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(b.foto)))falhar(422,"Fotografia inválida.");config.foto=b.foto;}
    if(b.extras!==undefined){if(!Array.isArray(b.extras)||b.extras.length>100)falhar(422,"Confira os custos adicionais.");config.extras=b.extras.map(x=>{const nome=texto(x.nome,180);if(!nome||!["operacional","terceiro"].includes(x.tipo))falhar(422,"Custo adicional inválido.");return {nome,tipo:x.tipo,custo:numero(x.custo)};});if(config.extras.filter(x=>x.tipo==="operacional").reduce((n,x)=>n+x.custo,0)!==config.operacional||config.extras.filter(x=>x.tipo==="terceiro").reduce((n,x)=>n+x.custo,0)!==config.terceiros)falhar(422,"Confira totais de custos adicionais.");}
    let id;
    if(b.id){id=natural(b.id);const [atual]=await db("SELECT id FROM of_modelo WHERE id=? FOR UPDATE",[id]);if(!atual)falhar(404,"Serviço não localizado.");await db("UPDATE of_modelo SET nome=?,materiais=? WHERE id=?",[nome,JSON.stringify(materiais),id]);}
    else {try{const v=await db("INSERT INTO of_modelo(nome,materiais) VALUES(?,?)",[nome,JSON.stringify(materiais)]);id=v.insertId;}catch(e){if(e.code==="ER_DUP_ENTRY")falhar(409,"Já existe um serviço com este nome. Selecione-o para editar ou use outro nome.");throw e;}}
    await db("INSERT INTO of_servico_config(modelo,dados) VALUES(?,?) ON DUPLICATE KEY UPDATE dados=VALUES(dados)",[id,JSON.stringify(config)]);
    await db("INSERT INTO of_servico_historico(modelo,autor,nome_autor,dados) VALUES(?,?,?,?)",[id,req.usuario.id,req.usuario.nome,JSON.stringify({nome,materiais,config})]);
    return {id,nome,materiais,config};
  }));
  get("/ferramentas", ["almoxarifado", "ferramenta"], () =>
    q("SELECT * FROM of_ferramenta ORDER BY codigo"),
  );
  post("/ferramentas", ["ferramenta"], async (req) => {
    const codigo = texto(req.body.codigo, 70).toUpperCase(),
      nome = texto(req.body.nome, 180);
    if (!nome || !codigo) falhar(422, "Identifique a ferramenta.");
    await q("INSERT INTO of_ferramenta(codigo,nome,situacao) VALUES(?,?,'Disponível')", [
      codigo,
      nome,
    ]);
    return { codigo };
  });
  r.post(
    "/ordens/:id/transporte-documento",
    exigir("receber"),
    upload,
    wrap(async (req, res) => {
      const osId = natural(req.params.id), f = req.file;
      if (!f || !f.size) falhar(422, "Selecione uma foto, JPG, PNG ou PDF.");
      const bytes = f.buffer;
      const pdf = bytes.subarray(0,5).toString() === "%PDF-";
      const jpg = bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
      const png = bytes.length >= 8 && bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
      if (!pdf && !jpg && !png) falhar(422, "Use somente JPG, PNG ou PDF de até 8 MB.");
      const mime = pdf ? "application/pdf" : png ? "image/png" : "image/jpeg";
      const ext = pdf ? ".pdf" : png ? ".png" : ".jpg";
      const original = String(f.originalname || "").replace(/[\r\n]/g," ").replace(/[^A-Za-z0-9À-ÿ._ ()-]+/g,"_").trim().slice(0,150);
      const nome = original || ("documento-transporte-"+osId+ext);
      const digest = hash(bytes), chaveEvento = chave(req.body.chave);
      await transaction(async db => {
        const os = await obter(db, osId, true);
        await db(
          "INSERT INTO of_transporte_documento(os,nome,mime,conteudo,sha,autor) VALUES(?,?,?,?,?,?) ON DUPLICATE KEY UPDATE nome=VALUES(nome),mime=VALUES(mime),conteudo=VALUES(conteudo),sha=VALUES(sha),autor=VALUES(autor),atualizado_em=CURRENT_TIMESTAMP",
          [os.id,nome,mime,bytes,digest,req.usuario.id],
        );
        await evento(db, os.id, "documento-transporte", chaveEvento, { nome, mime }, req.usuario);
        await db("UPDATE of_os SET versao=versao+1 WHERE id=?", [os.id]);
      });
      res.json({ nome, mime });
    }),
  );
  r.post(
    "/ordens/:id/transporte-documento/excluir",
    exigir("receber"),
    wrap(async (req,res) => {
      const osId = natural(req.params.id), chaveEvento = chave(req.body.chave);
      await transaction(async db => {
        const os = await obter(db, osId, true);
        const [doc] = await db("SELECT nome,mime FROM of_transporte_documento WHERE os=? FOR UPDATE",[os.id]);
        if (!doc) falhar(404,"Documento do transporte não encontrado.");
        await db("DELETE FROM of_transporte_documento WHERE os=?",[os.id]);
        await evento(db, os.id, "excluir-documento-transporte", chaveEvento, { nome: doc.nome, mime: doc.mime }, req.usuario);
        await db("UPDATE of_os SET versao=versao+1 WHERE id=?", [os.id]);
      });
      res.json({ ok:true });
    }),
  );
  r.get(
    "/ordens/:id/transporte-documento",
    exigir("ordem-servico"),
    wrap(async (req,res) => {
      const [f] = await q(
        "SELECT t.nome,t.mime,t.conteudo AS arquivo FROM of_transporte_documento t JOIN of_os o ON o.id=t.os WHERE t.os=? AND o.excluida_em IS NULL",
        [natural(req.params.id)],
      );
      if (!f) falhar(404,"Documento do transporte não encontrado.");
      const seguro = String(f.nome || "documento-transporte").replace(/[\r\n"]/g,"_");
      res.set("Content-Disposition", (req.query.baixar === "1" ? "attachment" : "inline") + '; filename="' + seguro + '"');
      readFile(res,f);
    }),
  );

  r.post(
    "/ordens/:id/videos",
    exigir("receber"),
    uploadVideo,
    wrap(async (req,res)=>{
      const osId=natural(req.params.id), arquivo=req.files?.arquivo?.[0], mini=req.files?.miniatura?.[0];
      if(!arquivo?.buffer?.length || !String(arquivo.mimetype||"").startsWith("video/")) falhar(422,"Selecione um arquivo de vídeo válido.");
      if(arquivo.size>120*1024*1024) falhar(422,"O vídeo deve ter no máximo 120 MB.");
      if(mini && !["image/jpeg","image/png","image/webp"].includes(mini.mimetype)) falhar(422,"Miniatura inválida.");
      const key=chave(req.body.chave), nome=String(arquivo.originalname||"evidencia-video").replace(/[\r\n"]/g,"_").slice(0,180);
      const result=await transaction(async db=>{
        const os=await obter(db,osId,true);
        const [ja]=await db("SELECT id,nome,mime,criado_em FROM of_video_recebimento WHERE os=? AND chave=?",[os.id,key]);
        if(ja)return ja;
        const ins=await db("INSERT INTO of_video_recebimento(os,chave,nome,mime,arquivo,miniatura,miniatura_mime,hash,autor) VALUES(?,?,?,?,?,?,?,?,?)",
          [os.id,key,nome,arquivo.mimetype,arquivo.buffer,mini?.buffer||null,mini?.mimetype||null,hash(arquivo.buffer),req.usuario.id]);
        await evento(db,os.id,"video-recebimento",key,{id:ins.insertId,nome,mime:arquivo.mimetype},req.usuario);
        await db("UPDATE of_os SET versao=versao+1 WHERE id=?",[os.id]);
        return {id:ins.insertId,nome,mime:arquivo.mimetype,criado_em:new Date().toISOString()};
      });
      res.json(result);
    })
  );
  r.post("/ordens/:id/videos/:video/excluir", exigir("receber"), wrap(async(req,res)=>{
    res.json(await transaction(db=>alterar(db,req.params.id,req.body,req.usuario,"excluir-video",os=>excluirEvidenciaVideo(db,os,req.params.video))));
  }));
  r.get(
    "/ordens/:id/videos/:video",
    exigir("ordem-servico"),
    wrap(async(req,res)=>{
      const [v]=await q("SELECT v.nome,v.mime,v.arquivo FROM of_video_recebimento v JOIN of_os o ON o.id=v.os WHERE v.id=? AND v.os=? AND o.excluida_em IS NULL",[natural(req.params.video),natural(req.params.id)]);
      if(!v)falhar(404,"Vídeo não encontrado.");
      const nome=String(v.nome||"evidencia-video").replace(/[\r\n"]/g,"_");
      res.set("Content-Disposition",(req.query.baixar==="1"?"attachment":"inline")+'; filename="'+nome+'"');
      readVideo(req,res,v);
    })
  );
  r.get(
    "/ordens/:id/videos/:video/miniatura",
    exigir("ordem-servico"),
    wrap(async(req,res)=>{
      const [v]=await q("SELECT miniatura AS arquivo,miniatura_mime AS mime FROM of_video_recebimento WHERE id=? AND os=?",[natural(req.params.video),natural(req.params.id)]);
      if(!v?.arquivo)falhar(404,"Miniatura não disponível.");
      readFile(res,v);
    })
  );

  r.post(
    "/ordens/:id/fotos",
    exigir("receber", "executar"),
    upload,
    wrap(async (req, res) => {
      const b = req.body;
      const result = await transaction(async (db) => {
        const os = await obter(db, req.params.id, true);
        if ((b.categoria === ETPM || (b.item && Number(b.item) === Number(os.entrada?.desmontagemId))) && !req.of.executar) falhar(403,"Permissão de execução necessária.");
        if(((b.vistaETR!=null&&b.vistaETR!=="")||(b.categoria===COMPLEMENTAR_ETR&&!b.item))&&!req.of.receber)falhar(403,"Permissão de recebimento necessária.");
        const f = await foto(db, os, b, req.usuario, req.file);
        const [ev] = await db("SELECT id FROM of_evento WHERE os=? AND chave=?", [
          os.id,
          chave(b.chave),
        ]);
        if (!ev) await evento(db, os.id, "foto", b.chave, f, req.usuario);
        return f;
      });
      res.json(result);
    }),
  );
  mut("legenda", ["receber", "executar"], async (db, o, b) => {
    if (o.fase !== "Rascunho") falhar(409, "O recebimento original está confirmado.");
    const [original]=await db("SELECT categoria,item FROM of_foto WHERE id=? AND os=?",[natural(b.foto),o.id]);
    if(original?.categoria===ETR&&!original.item)falhar(422,"A identificação da vista do recebimento é fixa.");
    const r = await db("UPDATE of_foto SET legenda=? WHERE id=? AND os=?", [
      texto(b.legenda, 250),
      natural(b.foto),
      o.id,
    ]);
    if (!r.affectedRows) falhar(404, "Foto indisponível.");
    return { foto: b.foto, legenda: b.legenda };
  });
  r.post("/ordens/:id/fotos/:foto/excluir", exigir("receber","executar"), wrap(async(req,res)=>{
    res.json(await transaction(db=>alterar(db,req.params.id,req.body,req.usuario,"excluir-foto",os=>excluirEvidenciaFoto(db,os,req.params.foto,req.of))));
  }));
  r.get(
    "/ordens/:id/fotos/:foto",
    exigir("ordem-servico"),
    wrap(async (req, res) => {
      const [f] = await q(
        "SELECT f.arquivo,f.mime FROM of_foto f JOIN of_os o ON o.id=f.os WHERE f.id=? AND f.os=? AND o.excluida_em IS NULL",
        [natural(req.params.foto), natural(req.params.id)],
      );
      if (!f) falhar(404, "Foto não encontrada.");
      readFile(res, f);
    }),
  );
  r.post("/ordens/:id/giss", exigir("emitir"), exigir("emissorAdministrativo"), uploadFiscal,
    wrap(async (req, res) => res.json(await operarServicoGiss(req))));
  r.post("/ordens/:id/remessas/:doc/reprocessar", exigir("emitir"),
    wrap(async (req,res)=>{
      const b=req.body;
      chave(b.chave);
      const cnpj=await emitenteProducao();
      res.json(await transaction(db=>alterar(db,req.params.id,b,req.usuario,"reprocessar-remessa",os=>
        reprocessarRemessaPendente(db,os,natural(req.params.doc),async (pdf,emitente)=>extrairDadosRemessaPdf(await textoPdfRemessa(pdf),emitente,await textoPdfRemessa(pdf,true)),cnpj))));
    }));
  r.post("/ordens/:id/documentos/:doc/excluir-anexo", exigir("emitir"), wrap(async(req,res)=>{
    const b=req.body||{};chave(b.chave);
    res.json(await transaction(db=>alterar(db,req.params.id,b,req.usuario,"excluir-anexo-fiscal",os=>
      excluirDocumentoFiscalAnexado(db,os,natural(req.params.doc)))));
  }));
  r.post(
    "/ordens/:id/anexar-nota",
    exigir("emitir"),
    uploadFiscal,
    wrap(async (req, res) => {
      const b = req.body, bytes = req.files?.arquivo?.[0]?.buffer;
      const externa = b.externa === "1", pdf = req.files?.pdf?.[0]?.buffer;
      const enviado = req.files?.certificado?.[0]?.buffer;
      const consulta = ["NF-e","Retorno"].includes(b.tipo);
      const pfx = enviado || (externa && consulta ? Buffer.from(process.env.SEFAZ_PFX_BASE64 || "", "base64") : null);
      try {
        if (b.tipo === "Remessa" && b.automatico === "1") {
          if ((!bytes?.length && !pdf?.length) || (pdf && pdf.subarray(0,5).toString()!=="%PDF-") || b.documentoExterno || (b.pendente && (!bytes?.length || pdf)))
            falhar(422,"Selecione o PDF ou o XML da nota de remessa.");
          chave(b.chave);
          await obter(q,req.params.id);
          const cnpj=await emitenteProducao();
          let leitura="",extraido,motivo="Não foi possível ler o PDF. Anexe o XML para completar.";
          if(pdf) {
            try {leitura=await textoPdfRemessa(pdf);extraido=extrairDadosRemessaPdf(leitura,cnpj,await textoPdfRemessa(pdf,true));}
            catch (erro) { motivo = leitura ? "PDF salvo. "+String(erro.message || "Dados incompletos.")+" Confira manualmente ou complemente com XML." : "PDF salvo, mas o leitor não conseguiu extrair texto. Confira manualmente ou complemente com XML."; }
          }
          const chavePdf=chaveDanfeRemessa(leitura);
          const nota=bytes?lerNfeProtocolada(bytes):null;
          if(nota&&chavePdf&&chavePdf!==nota.chave)falhar(422,"O PDF e o XML não correspondem à mesma nota.");
          if((nota&&pdf)||b.pendente)await q("CREATE TABLE IF NOT EXISTS of_nota_externa (doc BIGINT UNSIGNED PRIMARY KEY, os BIGINT UNSIGNED NOT NULL, xml MEDIUMBLOB NOT NULL, pdf MEDIUMBLOB NOT NULL, autor BIGINT UNSIGNED NOT NULL) ENGINE=InnoDB");
          res.json(await transaction(db=>alterar(db,req.params.id,b,req.usuario,"anexar-nota",async os=>{
            if(b.pendente)return completarRemessaPendente(db,os,natural(b.pendente),nota,bytes,cnpj,req.usuario.id);
            if(nota){
              const doc=await importarRemessa(db,os,nota,bytes,cnpj);
              if(pdf){
                const [ja]=await db("SELECT SHA2(xml,256) x,SHA2(pdf,256) p FROM of_nota_externa WHERE doc=? FOR UPDATE",[doc.id]);
                if(ja&&(ja.x!==hash(bytes)||ja.p!==hash(pdf)))falhar(409,"Esta nota já possui outro conjunto de anexos.");
                if(!ja)await db("INSERT INTO of_nota_externa(doc,os,xml,pdf,autor) VALUES(?,?,?,?,?)",[doc.id,os.id,bytes,pdf,req.usuario.id]);
                await db("UPDATE of_documento SET dados=JSON_SET(dados,'$.externa',1) WHERE os=? AND id=?",[os.id,doc.id]);
              }
              return doc;
            }
            if(extraido)return importarRemessaPdf(db,os,{...extraido,leituraAutomatica:true},pdf,cnpj);
            return guardarRemessaPendente(db,os,pdf,motivo,chavePdf);
          })));
          return;
        }
        if (b.tipo === "Retorno" && b.automatico === "1") {
          if(Boolean(bytes?.length)===Boolean(pdf?.length))falhar(422,"Selecione um PDF ou um XML.");
          chave(b.chave);
          const cnpj=String(await emitenteProducao()).replace(/\D/g,"");
          await obter(q,req.params.id);
          if(bytes?.length){
            const nota=lerNfeProtocolada(bytes);
            if(nota.emitente!==cnpj)falhar(422,"O XML não foi emitido pela Rodrinoxpro.");
            // A consulta de autorização usa exclusivamente o certificado configurado no servidor.
            const cert=Buffer.from(process.env.SEFAZ_PFX_BASE64||"","base64");
            try{
              const validada=await validarNfeAnexada(bytes,cert,process.env.SEFAZ_PFX_PASSWORD);
              res.json(await transaction(db=>alterar(db,req.params.id,b,req.usuario,"anexar-nota",os=>anexarRetorno(db,os,validada,bytes))));
            }finally{cert.fill(0);}
            return;
          }
          if(pdf.subarray(0,5).toString()!=="%PDF-")falhar(422,"Selecione um PDF válido.");
          const bruto=(await textoPdfRemessa(pdf)).replace(/\s+/g," ");
          const key=chaveDanfeRemessa(bruto);
          if(!key||key.slice(6,20)!==cnpj||!/RETORNO\s+DE\s+MERCADORIA|RETORNO\s+(?:DE|PARA)\s+CONSERTO/i.test(bruto)||! /\b[56]\.?916\b/.test(bruto))falhar(422,"Não foi possível confirmar os dados do DANFE de retorno.");
          const dest=bruto.match(/DESTINAT[ÁA]RIO\s*\/\s*REMETENTE(.*?)(?:TOTAL DOS PRODUTOS|C[ÁA]LCULO DO IMPOSTO|TRANSPORTADOR)/i)?.[1]||"";
          const data=dest.match(/\b(\d{2})\/(\d{2})\/(\d{4})\b/);
          if(!data||key.slice(2,6)!==data[3].slice(2)+data[2])falhar(422,"Data de emissão não identificada.");
          const pos=(await textoPdfRemessa(pdf,true)).replace(/\s+/g," ");
          const secaoPos=pos.match(/DESTINAT[ÁA]RIO\s*\/\s*REMETENTE(.*?)(?:TOTAL DOS PRODUTOS|C[ÁA]LCULO DO IMPOSTO|TRANSPORTADOR)/i)?.[1]||"";
          const docs=[...new Set(([dest,secaoPos].join(" ").match(/\b\d{2}[.\s]?\d{3}[.\s]?\d{3}[\/\s]?\d{4}[-\s]?\d{2}\b/g)||[]).map(x=>x.replace(/\D/g,"")).filter(x=>x!==cnpj))];
          res.json(await transaction(db=>alterar(db,req.params.id,b,req.usuario,"anexar-nota",async os=>{
            const normalizar=x=>String(x||"").replace(/\D/g,"");
            const destino=normalizar(os.dados.destino?.documento||os.dados.destinoPreparado?.documento);
            const fiscal=normalizar(os.dados.destinatarioFiscal?.documento);
            const remessas=await db("SELECT dados FROM of_documento WHERE os=? AND tipo='Remessa' AND estado='Registrado' FOR UPDATE",[os.id]);
            const origens=[...new Set(remessas.map(r=>{const d=JSON.parse(r.dados);return normalizar(d.remetente||String(d.chaveEntrada||"").slice(6,20));}).filter(x=>x.length===14&&x!==cnpj))];
            const esperado=origens.length===1?origens[0]:destino||fiscal||normalizar(os.dados.cnpj);
            if(origens.length>1||!esperado||!docs.includes(esperado)||(destino&&destino!==esperado))falhar(422,"Confira o destinatário: PDF "+(docs.join(", ")||"não identificado")+"; destino OS "+(destino||"não cadastrado")+"; fiscal "+(fiscal||"não cadastrado")+"; remessa "+(origens.join(", ")||"não identificada")+".");
            return importarRetornoPdf(db,os,{confirmada:"1",numero:String(Number(key.slice(25,34))),data:data[3]+"-"+data[2]+"-"+data[1],chaveRetorno:key},pdf);
          })));
          return;
        }
        if (b.tipo === "Retorno" && externa && !bytes?.length) {
          if (b.confirmada !== "1" || pdf?.subarray(0,5).toString() !== "%PDF-")
            falhar(422,"Selecione o PDF do retorno e confirme a conferência dos dados.");
          chave(b.chave);
          res.json(await transaction(db => alterar(db,req.params.id,b,req.usuario,"anexar-nota",os =>
            importarRetornoPdf(db,os,b,pdf))));
          return;
        }
        if (b.tipo === "Remessa" && externa && !bytes?.length) {
          if (b.documentoExterno || b.confirmada !== "1" || pdf?.subarray(0,5).toString() !== "%PDF-")
            falhar(422,"Selecione o PDF da remessa e confirme a conferência dos dados.");
          chave(b.chave);
          const cnpj = await emitenteProducao();
          res.json(await transaction(db => alterar(db,req.params.id,b,req.usuario,"anexar-nota",os =>
            importarRemessaPdf(db,os,b,pdf,cnpj))));
          return;
        }
        if (!bytes?.length || !["Remessa","NF-e","NFS-e",...(externa ? ["Retorno"] : [])].includes(b.tipo))
          falhar(422,"Escolha o arquivo e o tipo de nota.");
        if (externa && (b.confirmada !== "1" || pdf?.subarray(0,5).toString() !== "%PDF-" || bytes.subarray(0,5).toString() === "%PDF-"))
          falhar(422,"Selecione o XML e o PDF da mesma nota e confirme a emissão externa.");
        if (b.documentoExterno && (!externa || b.tipo !== "NFS-e")) falhar(422,"Vínculo de importação inválido.");
        chave(b.chave);
        await obter(q, req.params.id);
        const cnpj = await emitenteProducao();
        const nota = b.tipo === "Remessa" ? lerNfeProtocolada(bytes) : consulta
          ? await validarNfeAnexada(bytes,pfx,enviado ? b.senha : process.env.SEFAZ_PFX_PASSWORD)
          : conferirServico(bytes,b);
        if (externa) await q("CREATE TABLE IF NOT EXISTS of_nota_externa (doc BIGINT UNSIGNED PRIMARY KEY, os BIGINT UNSIGNED NOT NULL, xml MEDIUMBLOB NOT NULL, pdf MEDIUMBLOB NOT NULL, autor BIGINT UNSIGNED NOT NULL) ENGINE=InnoDB");
        res.json(await transaction(db => alterar(db,req.params.id,b,req.usuario,"anexar-nota",async os => {
          const doc = b.tipo === "Remessa" ? await importarRemessa(db,os,nota,bytes,cnpj) :
            b.tipo === "Retorno" ? await anexarRetorno(db,os,nota,bytes) :
            await anexarFaturamento(db,os,b,nota,bytes,req.usuario,cnpj);
          if (externa) {
            if (b.documentoExterno) {
              const [alvo] = await db("SELECT id,dados FROM of_documento WHERE os=? AND id=? FOR UPDATE",[os.id,doc.id]);
              if (!alvo || String(doc.id)!==String(b.documentoExterno) || JSON.parse(alvo.dados).externa!==1)
                falhar(409,"A nota não corresponde ao rascunho externo selecionado.");
            }
            const [ja] = await db("SELECT SHA2(xml,256) x, SHA2(pdf,256) p FROM of_nota_externa WHERE doc=? FOR UPDATE",[doc.id]);
            if (ja && (ja.x !== hash(bytes) || ja.p !== hash(pdf))) falhar(409,"Esta nota já possui outro conjunto de anexos.");
            if (!ja) await db("INSERT INTO of_nota_externa(doc,os,xml,pdf,autor) VALUES(?,?,?,?,?)",[doc.id,os.id,bytes,pdf,req.usuario.id]);
            await db("UPDATE of_documento SET dados=JSON_SET(dados,'$.externa',1) WHERE os=? AND id=?",[os.id,doc.id]);
          }
          return doc;
        })));
      } finally {
        pfx?.fill(0);
        delete b.senha;
      }
    }),
  );
  r.post(
    "/ordens/:id/remessas/:doc/arquivo",
    exigir("emitir"),
    upload,
    wrap(async (req, res) => {
      const doc = natural(req.params.doc),
        os = natural(req.params.id),
        f = req.file;
      if (!f || !f.size || f.size > 5 * 1024 * 1024)
        falhar(422, "Escolha um XML ou PDF de até 5 MB.");
      const pdf = f.buffer.subarray(0, 5).toString() === "%PDF-";
      if (!pdf) {
        try {
          const xml = parseXml(f.buffer.toString("utf8"));
          if (!["nfeProc", "NFe"].includes(xml.documentElement.localName)) throw Error();
        } catch {
          falhar(422, "Escolha o XML da NF-e de entrada ou um PDF.");
        }
      }
      await transaction(async (db) => {
        await obter(db, os, true);
        const [r] = await db(
          "SELECT id FROM of_documento WHERE id=? AND os=? AND tipo='Remessa' FOR UPDATE",
          [doc, os],
        );
        if (!r) falhar(404, "Remessa não encontrada nesta OS.");
        const [existente] = await db("SELECT sha FROM of_documento_arquivo WHERE doc=?", [doc]);
        const digest = hash(f.buffer);
        if (existente) {
          if (existente.sha !== digest) falhar(409, "Esta remessa já tem outro arquivo vinculado.");
          return;
        }
        const nome = "remessa-" + doc + (pdf ? ".pdf" : ".xml");
        await db(
          "INSERT INTO of_documento_arquivo(doc,os,nome,mime,conteudo,sha) VALUES(?,?,?,?,?,?)",
          [doc, os, nome, pdf ? "application/pdf" : "application/xml", f.buffer, digest],
        );
        await evento(db, os, "arquivo_remessa", chave(req.body.chave), { doc, nome }, req.usuario);
      });
      res.json({ doc });
    }),
  );
  r.get("/ordens/:id/notas/:doc/externa/:formato", exigir("emissao-notas"), wrap(async(req,res)=>{
    const formato=req.params.formato;
    if (!["pdf","xml"].includes(formato)) falhar(404,"Formato inválido.");
    const [f]=await q("SELECT a."+formato+" AS arquivo FROM of_nota_externa a JOIN of_os o ON o.id=a.os WHERE a.os=? AND a.doc=? AND o.excluida_em IS NULL",[natural(req.params.id),natural(req.params.doc)]);
    if (!f) falhar(404,"Arquivo não encontrado.");
    if (formato==="pdf") res.set("X-DANFE-Origem","arquivo-original");
    res.attachment("nota-"+req.params.doc+"."+formato);
    readFile(res,{...f,mime:formato==="pdf"?"application/pdf":"application/xml"});
  }));
  r.get(
    ["/ordens/:id/remessas/:doc/arquivo", "/ordens/:id/notas/:doc/arquivo"],
    exigir("emissao-notas"),
    wrap(async (req, res) => {
      const [f] = await q(
        "SELECT a.nome,a.mime,a.conteudo AS arquivo FROM of_documento_arquivo a JOIN of_os o ON o.id=a.os WHERE a.doc=? AND a.os=? AND o.excluida_em IS NULL",
        [natural(req.params.doc), natural(req.params.id)],
      );
      if (!f) falhar(404, "Arquivo não encontrado.");
      res.attachment(f.nome);
      readFile(res, f);
    }),
  );
  post("/ordens/:id/publicacao", ["publicar"], (req) =>
    transaction(async (db) => {
      const os = await obter(db, req.params.id, true),
        p = await publicar(db, os, req.body);
      await evento(
        db,
        os.id,
        p.revogado ? "revogar" : "publicar",
        chave(req.body.chave),
        { fotos: p.dados?.fotos.map((f) => f.id) || [] },
        req.usuario,
      );
      return p;
    }),
  );
  get("/ordens/:id/previa", ["publicar"], async (req) => {
    const [p] = await q(
      "SELECT p.dados FROM of_publicacao p JOIN of_os o ON o.id=p.os WHERE p.os=? AND o.excluida_em IS NULL",
      [natural(req.params.id)],
    );
    return p ? JSON.parse(p.dados) : null;
  });
  r.use(erro);
  return r;
}




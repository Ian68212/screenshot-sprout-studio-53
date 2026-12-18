import { ETR, ETPM, slotsETR, VISTAS_ETR } from "../../public/oficina/evidencias.js";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { laudoIlustrado } from "../assistencia/laudo-ilustrado.js";
import sharp from "sharp";
import { hash, texto, falhar, natural } from "./base.js";
import { enderecoParaOrdem } from "./clientes.js";

async function videosDoRecebimento(db, os) {
  return db("SELECT id,nome,mime,criado_em FROM of_video_recebimento WHERE os=? ORDER BY id",[os]);
}

export async function identificacaoDaOrdem(db, dados) {
  const destino = dados.destino;
  return {
    endereco: await enderecoParaOrdem(db, dados),
    tipo: dados.tipo || "",
    romaneio: dados.romaneio || "",
    pedidoDestino: String(destino?.pedido?.numero ?? "").trim(),
    restauranteDestino: destino
      ? [...new Set([destino.unidade || destino.sigla, destino.cliente, destino.documento].filter(Boolean))].join(" · ")
      : "",
  };
}

export async function publicar(db, os, b) {
  if (b.revogar) {
    await db("UPDATE of_publicacao SET token=NULL WHERE os=?", [os.id]);
    return { revogado: true };
  }
  if (!os.dados.conferido || !os.entrada)
    falhar(409, "Confirme o recebimento e a identidade do cliente antes de publicar.");
  const pub = await prepararRelatorio(db, os, b);
  const [anterior] = await db("SELECT token FROM of_publicacao WHERE os=? FOR UPDATE", [os.id]);
  const token = !anterior?.token || b.substituir ? randomBytes(32).toString("hex") : null;
  await db(
    "INSERT INTO of_publicacao(os,token,dados) VALUES(?,?,?) ON DUPLICATE KEY UPDATE token=VALUES(token),dados=VALUES(dados)",
    [os.id, token ? hash(token) : anterior.token, JSON.stringify(pub)],
  );
  return {
    publicado: true,
    token,
    url: urlPublicada(os.id, token ? hash(token) : anterior.token),
    dados: pub,
  };
}
export async function prepararRelatorio(db, os, b) {
  const fotos = b.fotos ?? [];
  if (
    !Array.isArray(fotos) ||
    fotos.length > 40 ||
    new Set(fotos.map(natural)).size !== fotos.length
  )
    falhar(422, "Seleção de fotos inválida.");
  const evidencias = await evidenciasDoCliente(db, os.id, os.entrada);
  const selecao = [...evidencias];
  for (const id of fotos.map(natural)) {
    if (evidencias.some(f => Number(f.id) === id)) continue;
    const [f] = await db("SELECT id,legenda,categoria FROM of_foto WHERE id=? AND os=?", [id, os.id]);
    if (!f) falhar(422, "Foto indisponível nesta OS.");
    selecao.push(f.categoria === ETR && os.entrada ? {...f, categoria: "Complementar"} : f);
  }
  return {
    identificacao: await identificacaoDaOrdem(db, os.dados),
    numero: "RX-" + os.id,
    cliente: os.dados.cliente,
    unidade: os.dados.unidade || "",
    plaqueta: os.plaqueta,
    recebida: os.entrada?.horario || null,
    cnpj: os.dados.cnpj || "",
    serie: os.dados.serieFabricante || "",
    equipamento: texto(b.equipamento, 1200),
    chegada: texto(b.chegada, 2500),
    etapa: texto(b.etapa, 200),
    proximos: texto(b.proximos, 2500) || "Aguardando diagnóstico técnico",
    conclusao: texto(b.conclusao, 2500),
    fotos: selecao,
    videos: await videosDoRecebimento(db, os.id),
    atualizado: new Date().toISOString(),
  };
}

async function evidenciasDoCliente(db, os, entrada) {
  const ids = (entrada?.fotos || []).slice(0, 4).map(f => natural(f.id));
  const recebimento = ids.length
    ? await db(`SELECT id,legenda FROM of_foto WHERE os=? AND id IN (${ids.map(() => "?").join(",")})`, [os, ...ids])
    : [];
  const porId = new Map(recebimento.map(f => [Number(f.id), f]));
  const finais = await db("SELECT id,legenda,categoria FROM of_foto WHERE os=? AND categoria=? ORDER BY id LIMIT 2", [os, ETPM]);
  const chegada = ids.filter(id => porId.has(id)).map(id => ({...porId.get(id), categoria: ETR, origem: "Recebimento"}));
  const desmontagem = entrada?.desmontagemId
    ? await db("SELECT id,legenda,categoria FROM of_foto WHERE os=? AND item=? AND categoria=? ORDER BY id LIMIT 2", [os, entrada.desmontagemId, ETR])
    : [];
  return [...chegada, ...desmontagem.map(f => ({...f, origem: "Desmontagem"})), ...finais];
}

async function dadosDoCliente(db, registro) {
  const entrada = JSON.parse(registro.entrada || "null");
  return {...JSON.parse(registro.dados), identificacao: await identificacaoDaOrdem(db, JSON.parse(registro.dados_os)), fotos: await evidenciasDoCliente(db, registro.os, entrada), videos: await videosDoRecebimento(db, registro.os)};
}

// A assinatura deriva do acesso vigente. Substituir ou revogar o link invalida também o QR impresso.
const portal = "https://rodrinoxpro.com.br/colaborador";
function assinatura(os, digest) {
  return createHmac("sha256", digest)
    .update("laudo-oficina/" + os)
    .digest("hex");
}
export function urlPublicada(os, digest) {
  return portal + "/api/acompanhamento-os/laudos/" + os + "/" + assinatura(os, digest);
}
export async function consultarLaudo(db, id, chave) {
  if (!/^[a-f0-9]{64}$/.test(chave)) falhar(404, "Acompanhamento indisponível.");
  const [r] = await db(
    "SELECT p.os,p.dados,p.token,o.entrada,o.dados AS dados_os FROM of_publicacao p JOIN of_os o ON o.id=p.os WHERE p.os=? AND p.token IS NOT NULL",
    [natural(id)],
  );
  if (
    !r ||
    !timingSafeEqual(Buffer.from(assinatura(r.os, r.token), "hex"), Buffer.from(chave, "hex"))
  )
    falhar(404, "Acompanhamento indisponível.");
  return { ...await dadosDoCliente(db, r), os: r.os, url: urlPublicada(r.os, r.token) };
}
export async function publicado(db, token) {
  if (!/^[a-f0-9]{64}$/.test(token)) falhar(404, "Acompanhamento indisponível.");
  const [r] = await db("SELECT p.os,p.dados,o.entrada,o.dados AS dados_os FROM of_publicacao p JOIN of_os o ON o.id=p.os WHERE p.token=?", [hash(token)]);
  if (!r) falhar(404, "Acompanhamento indisponível.");
  return { ...await dadosDoCliente(db, r), os: r.os, url: urlPublicada(r.os, hash(token)) };
}
export async function fotoPublica(db, p, id) {
  if (!p.fotos.some((f) => f.id === natural(id))) falhar(404, "Foto indisponível.");
  const [foto] = await db("SELECT arquivo,mime FROM of_foto WHERE id=? AND os=?", [id, p.os]);
  if (!foto) falhar(404, "Foto indisponível.");
  return foto;
}
export async function fotosParaImpressao(db, os, fotos, paraRede = false) {
  const obrigatorias = await evidenciasDoCliente(db, os.id, os.entrada);
  if (paraRede) return obrigatorias;
  const ids = new Set(obrigatorias.map(f => Number(f.id)));
  return [...obrigatorias, ...fotos.filter(f => !ids.has(Number(f.id))).map(f => f.categoria === ETR && os.entrada ? {...f, categoria: "Complementar"} : f)];
}
export async function relatorioParaImpressao(db, os, paraRede = false) {
  const [p] = await db(
    "SELECT os,dados,token FROM of_publicacao WHERE os=? AND token IS NOT NULL",
    [os.id],
  );
  const identificacao = await identificacaoDaOrdem(db, os.dados);
  // Cadastros visíveis no painel geral têm uma prévia, não um comprovante de chegada.
  if (paraRede && (!os.entrada || os.fase === "Rascunho")) {
    return {
      identificacao, os: os.id, cliente: os.dados.cliente, unidade: os.dados.unidade,
      cnpj: os.dados.cnpj, equipamento: os.dados.modelo || os.dados.tipo,
      serie: os.dados.serieFabricante, plaqueta: os.plaqueta,
      recebida: null, atualizado: os.atualizado_em,
      chegada: "Recebimento físico ainda não confirmado.",
      etapa: "Recebimento pendente",
      proximos: "Aguardando confirmação do recebimento e atualização das fotos.",
      conclusao: "Documento de cadastro preliminar. Não comprova o recebimento do equipamento.",
      fotos: [], videos: [],
    };
  }
  if (p) {
    const dados = JSON.parse(p.dados);
    dados.fotos = await fotosParaImpressao(db, os, dados.fotos, paraRede);
    dados.videos = await videosDoRecebimento(db, os.id);
    return { ...dados, identificacao, os: os.id, url: urlPublicada(os.id, p.token) };
  }
  const fotos = paraRede
    ? await evidenciasDoCliente(db, os.id, os.entrada)
    : await db("SELECT id,categoria,legenda,item FROM of_foto WHERE os=? ORDER BY id", [os.id]);
  return {
    identificacao,
    os: os.id,
    cliente: os.dados.cliente,
    unidade: os.dados.unidade,
    cnpj: os.dados.cnpj,
    equipamento: os.dados.modelo || os.dados.tipo,
    serie: os.dados.serieFabricante,
    plaqueta: os.plaqueta,
    recebida: os.entrada?.horario,
    atualizado: os.atualizado_em,
    chegada: os.dados.estado,
    etapa: os.fase,
    conclusao: os.dados.condicao,
    fotos: paraRede ? fotos : await fotosParaImpressao(db, os, fotos),
    videos: await videosDoRecebimento(db, os.id),
  };
}
export async function pdfOS(db, p, dir, html = false) {
  const numero = "OS RX-" + String(p.os).padStart(6, "0");
  const destino = p.url || portal + "/api/oficina/ordens/" + p.os + "/impressao";
  const vistas = slotsETR(p.fotos.filter(f=>f.origem!=="Desmontagem"));
  const recebimento = vistas.filter(Boolean);
  const fotosOrdenadas = [...recebimento,...p.fotos.filter(f=>!recebimento.includes(f) && f.categoria!==ETPM),...p.fotos.filter(f=>f.categoria===ETPM)];
  const reg = {
    tipo: "ordem-servico",
    numero,
    criado_em: p.atualizado,
    dados: {
      identificacao: p.identificacao || {tipo: p.equipamento},
      cabecalho: {
        protocolo: numero,
        empresa: p.cliente,
        documento: p.cnpj,
        modelo: p.equipamento,
        serie: p.serie,
        local: p.unidade,
        problema: p.chegada,
        etapaEmissao: p.etapa,
      },
      plaqueta: p.plaqueta,
      recebida: p.recebida,
      proximos: p.proximos,
      conclusao: p.conclusao,
      compartilhado: !!p.url,
      fotos: fotosOrdenadas.map((f) => f.id),
      fotoVistasETR: vistas.map(f=>f?.id ?? null),
      fotoVistasLegadas: vistas.map((f,i)=>!!f && f.legenda!==VISTAS_ETR[i]),
      fotoLegendas: Object.fromEntries(p.fotos.map((f) => [f.id, [f.origem, f.legenda].filter(Boolean).join(" · ")])),
      fotoCategorias: Object.fromEntries(p.fotos.map((f) => [f.id, f.categoria])),
      videos: (p.videos||[]).map(v=>({
        id:v.id,nome:v.nome,criado_em:v.criado_em,
        url:(p.url ? p.url+"/videos/"+v.id : portal+"/api/oficina/ordens/"+p.os+"/videos/"+v.id)
      })),
    },
  };
  return laudoIlustrado(
    p.os,
    reg,
    dir,
    destino,
    async (_os, fid) => {
      const { arquivo } = await fotoPublica(db, p, fid);
      // A galeria abre o arquivo original. Na folha A4, limite o volume do PDF com muitas fotos.
      const buffer = await sharp(arquivo)
        .rotate()
        .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
        .flatten({ background: "#fff" })
        .jpeg({ quality: 90 })
        .toBuffer();
      return { buffer, mime: "image/jpeg" };
    },
    html,
    async (vid) => {
      const [v]=await db("SELECT miniatura AS buffer,miniatura_mime AS mime FROM of_video_recebimento WHERE id=? AND os=?",[natural(vid),p.os]);
      return v?.buffer ? v : null;
    },
  );
}

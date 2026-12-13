import { ETR, ETPM } from "../../public/oficina/evidencias.js";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { rotulosRecebimento } from "./rotulos-recebimento.js";
import {
  PDFString, rgb, pushGraphicsState, popGraphicsState, moveTo, lineTo, appendBezierCurve, closePath, clip, endPath
} from "pdf-lib";

export const email = "contato@rodrinoxpro.com.br";
export const whatsapp = "(11) 96598-8004";
export const linkWhatsApp = "https://wa.me/5511965988004";

export function linkPdf(documento, pagina, area, destino) {
  pagina.node.addAnnot(documento.context.register(documento.context.obj({
    Type: "Annot", Subtype: "Link", Rect: area, Border: [0, 0, 0],
    A: { Type: "Action", S: "URI", URI: PDFString.of(destino) }
  })));
}

const preto = rgb(.035, .055, .075);
const branco = rgb(1, 1, 1);
const cinzaFoto = rgb(.90, .92, .94);
const quadros = [[40, 276], [290, 527], [542, 773], [786, 1017]];

// As coordenadas seguem a arte original aprovada, de 1055 × 1491 pixels.
export async function desenharRecebimento({
  pdf, pagina, publicDir, reg, id, normal, negrito, limpar, bloco, complementos,
  emissao, recebida, compra, destino, logo, qr, carregarFoto
}) {
  const sx = pagina.getWidth() / 1055, sy = pagina.getHeight() / 1491;
  const x = v => v * sx, y = v => (1491 - v) * sy;
  const d = reg.dados, c = d.cabecalho;
  const fotos = (d.fotos || []).filter(fid => fid && (reg.tipo !== "ordem-servico" || d.fotoCategorias?.[fid] === ETR));
  const local = path.join(publicDir, "assistencia", "previa");
  const formulario = await pdf.embedPng(await readFile(path.join(local, "formulario.png")));
  pagina.drawImage(formulario, { x: 0, y: 0, width: pagina.getWidth(), height: pagina.getHeight() });

  const ordem = reg.tipo === "ordem-servico";
  const finais = ordem ? (d.fotos || []).filter(fid => d.fotoCategorias?.[fid] === ETPM).slice(0,2) : [];
  const etapa = limpar(c.etapaEmissao).replace(/\s+/g, " ") || "Não informada";
  const status = etapa.length > 25 ? etapa.slice(0, 24) + "…" : etapa;
  await rotulosRecebimento(pdf, pagina, normal, negrito, quadros, fotos, email, whatsapp,
    ordem && { comFinais: finais.length > 0, status, compartilhado: d.compartilhado, identificacao: d.identificacao });
  const marca = logo.scaleToFit(x(343), 119 * sy);
  pagina.drawImage(logo, { x: x(214) - marca.width / 2, y: y(60) - marca.height / 2, ...marca });

  function campo(nome, valor, esquerda, topo, largura, tamanho = 21, opcoes = {}) {
    const { fonte = normal, cor = preto, centro = false, linhas = 1 } = opcoes;
    const str = limpar(valor) || "—";
    const disponivel = x(largura), minimo = x(Math.min(tamanho, 14));
    let size = x(tamanho);
    const medida = fonte.widthOfTextAtSize(str.replace(/\n/g, " "), size);
    if (linhas === 1 && medida > disponivel) size = Math.max(minimo, size * disponivel / medida);
    const espaco = disponivel - fonte.widthOfTextAtSize(str.replace(/\n/g, " "), size);
    const recuo = centro && !str.includes("\n") ? Math.max(0, espaco / 2) : 0;
    bloco(nome, str, x(esquerda) + recuo, topo * sy, disponivel - recuo + .01, linhas, size, fonte, cor);
  }
  function vinculo(l, t, r, b, url) { linkPdf(pdf, pagina, [x(l), y(b), x(r), y(t)], url); }
  function linha(x1, y1, x2, y2, cor, grossura) {
    pagina.drawLine({ start: { x: x(x1), y: y(y1) }, end: { x: x(x2), y: y(y2) },
      color: cor, thickness: x(grossura) });
  }
  function indicador(nome, valor, topo) {
    const v = limpar(valor).toLocaleLowerCase("pt-BR");
    const avarias = nome === "Avarias";
    const bom = ["ok", "conforme", "íntegra", "íntegro"].includes(v) ||
      (avarias && v === "não") || (!avarias && v === "sim");
    const alerta = avarias && v === "sim";
    const ruim = v === "não conforme" || (!avarias && v === "não");
    if (alerta) {
      pagina.drawSvgPath("M 0 0 L 12 21 L -12 21 Z", { x: x(238), y: y(topo - 2), scale: sx, color: rgb(.98,.50,.035) });
      campo(nome, "!", 233, topo + 3, 10, 15, { fonte: negrito, cor: branco, centro: true });
    } else if (bom || ruim) {
      pagina.drawCircle({ x: x(238), y: y(topo + 9), size: x(11), color: bom ? rgb(.035,.57,.145) : rgb(.86,.055,.075) });
      if (bom) {
        linha(232, topo + 9, 236, topo + 13, branco, 2.5);
        linha(236, topo + 13, 245, topo + 5, branco, 2.5);
      } else {
        linha(233, topo + 4, 243, topo + 14, branco, 2.3);
        linha(233, topo + 14, 243, topo + 4, branco, 2.3);
      }
    }
  }

  campo("Protocolo", c.protocolo, 146, 288, 255, 30, { fonte: negrito, cor: branco });
  pagina.drawImage(qr, { x: x(446), y: y(334), width: x(83), height: 83 * sy });
  vinculo(439, 247, 694, 337, destino);
  if (ordem && d.identificacao) {
    const { endereco, tipo, romaneio, pedidoDestino, restauranteDestino } = d.identificacao;
    const grupos = [
      [29, 510, [["Empresa", c.empresa], ["CNPJ / CPF", c.documento], ["Endereço", endereco]]],
      [537, 1026, [["Nº de série", c.serie], ["Tipo de equipamento", tipo], ["Plaqueta", d.plaqueta], ["Nº do romaneio", romaneio], ...(pedidoDestino ? [["Número pedido Rede Arcos Dourados", pedidoDestino]] : []), ...(restauranteDestino ? [["Restaurante de destino", restauranteDestino]] : [])]],
    ];
    for (const [inicio, fim, campos] of grupos) {
      pagina.drawRectangle({ x: x(inicio), y: y(522), width: x(fim - inicio), height: 127 * sy, color: branco });
      for (const [i, [nome, valor]] of campos.entries()) {
        const passo = Math.min(30, Math.floor(110 / campos.length));
        const topo = 397 + i * passo;
        const ehPedido = nome === "Número pedido Rede Arcos Dourados";
        const larguraRotulo = ehPedido ? 268 : nome === "Restaurante de destino" ? 184 : nome === "Tipo de equipamento" ? 182 : 130;
        const coluna = inicio + larguraRotulo + 18;
        campo(nome, nome + ":", inicio + 12, topo + 3, larguraRotulo, ehPedido ? 14 : nome === "Restaurante de destino" ? 15 : 17, { fonte: negrito });
        campo(nome, valor, coluna, topo + 2, fim - coluna - 9, nome === "Endereço" || nome === "Restaurante de destino" ? 14 : 17,
          { linhas: nome === "Endereço" ? 3 : nome === "Restaurante de destino" ? 2 : 1 });
        if (i + 1 < campos.length) linha(inicio + 10, topo + passo, fim - 10, topo + passo, rgb(.79, .84, .87), 1);
      }
    }
  } else for (const [nome, valor, esquerda, topo, fim] of [
    ["Empresa", c.empresa, 176, 403, 493], ["CNPJ / CPF", c.documento, 177, 435, 493],
    ["Telefone / WhatsApp", c.telefone, 257, 466, 493], ["E-mail", c.email, 132, 496, 493],
    ["Nº de série", c.serie, 749, 404, 1009], ["Modelo", c.modelo, 749, 430, 1009],
    [(ordem ? "Plaqueta" : "Data da compra"), ordem ? d.plaqueta : compra, 749, 454, 1009], ["Garantia", c.garantia, 749, 478, 1009],
    ["Local de instalação", c.local, 749, 502, 1009]
  ]) {
    const w = fim - esquerda;
    if (nome === "Nº de série" && normal.widthOfTextAtSize(limpar(valor), 14) > w) {
      campo(nome, valor, esquerda, topo - 5, w, 12.5, { linhas: 2 });
    } else {
      campo(nome, valor, esquerda, topo, w, 18);
    }
  }
  const relato = limpar(c.problema);
  const longo = relato.includes("\n") || normal.widthOfTextAtSize(relato, 18) > 620;
  campo("Relato do cliente", relato, 56, longo ? 583 : 592, 620, longo ? 14 : 18, { linhas: longo ? 2 : 1 });
  campo("Chegada", ordem ? recebida : emissao, 868, 555, 152, 17.5);
  campo(ordem ? "Atualização" : "Envio", ordem ? emissao : d.transportadora, 868, 591, 152, 18);

  for (const [i, [l, r]] of quadros.entries()) {
    const numero = "Foto " + (ordem ? String(i + 1).padStart(2, "0") : String(i + 1));
    const fid = fotos[i];
    let titulo = numero, legenda = "";
    if (fid) {
      const anexo = await carregarFoto(id, fid);
      const foto = anexo.mime === "image/png" ? await pdf.embedPng(anexo.buffer) : await pdf.embedJpg(Uint8Array.from(anexo.buffer));
      pdf.marcarFoto?.(foto,fid,i,d);
      const categoria = limpar(d.fotoCategorias?.[fid] || anexo.categoria);
      const desc = limpar(d.fotoLegendas?.[fid] || anexo.legenda);
      if (ordem) {
        if (categoria && categoria.toLocaleLowerCase("pt-BR") !== "documento") titulo += " · " + (categoria === ETR ? "ETR" : categoria);
        if (desc && desc.toLocaleLowerCase("pt-BR") !== categoria.toLocaleLowerCase("pt-BR")) legenda = desc;
      }
      // Janela da foto na matriz. Conservar o enquadramento completo dos anexos recebidos.
      const t = 690, b = 842, raio = 9, k = raio * .552285;
      pagina.pushOperators(pushGraphicsState(), moveTo(x(l + raio), y(t)), lineTo(x(r - raio), y(t)),
        appendBezierCurve(x(r - raio + k), y(t), x(r), y(t + raio - k), x(r), y(t + raio)),
        lineTo(x(r), y(b)), lineTo(x(l), y(b)), lineTo(x(l), y(t + raio)),
        appendBezierCurve(x(l), y(t + raio - k), x(l + raio - k), y(t), x(l + raio), y(t)), closePath(), clip(), endPath());
      const w = x(r - l), h = (b - t) * sy;
      pagina.drawRectangle({ x: x(l), y: y(b), width: w, height: h, color: cinzaFoto });
      const tam = foto.scaleToFit(w, h);
      pagina.drawImage(foto, { x: x(l) + (w - tam.width) / 2, y: y(b) + (h - tam.height) / 2, ...tam });
      pagina.pushOperators(popGraphicsState());
    }
    const estilo = { cor: branco, centro: true };
    campo("Categoria da " + numero, titulo, l + 4, legenda ? 843 : 848, r - l - 8, legenda ? 12 : 17, estilo);
    if (legenda) campo("Legenda da " + numero, legenda, l + 4, 856.5, r - l - 8, 12, estilo);
  }

  if (finais.length) {
    const azul = rgb(.025,.20,.33), claro = rgb(.94,.96,.98);
    function caixa(l,t,w,h,color) {
      pagina.drawRectangle({ x:x(l), y:y(t+h), width:x(w), height:h*sy, color });
    }
    function secao(titulo,l,t,w,h,cor=azul) {
      caixa(l,t,w,h,claro);
      caixa(l,t,w,29,cor);
      campo(titulo,titulo,l+12,t+6,w-24,17,{fonte:negrito,cor:branco});
    }
    caixa(22,885,1012,422,branco);
    secao("5. REGISTRO FOTOGRÁFICO – EVIDÊNCIA TÉCNICA PÓS-MANUTENÇÃO (ETPM)",28,889,1000,194);
    for (const [n,fid] of finais.entries()) {
      const l = 38 + n*496, w=485, t=922, h=130;
      const anexo=await carregarFoto(id,fid);
      const img=anexo.mime==="image/png" ? await pdf.embedPng(anexo.buffer) : await pdf.embedJpg(Uint8Array.from(anexo.buffer));
      pdf.marcarFoto?.(img,fid,4+n,d);
      caixa(l,t,w,h,cinzaFoto);
      const dim=img.scaleToFit(x(w),h*sy);
      pagina.drawImage(img,{x:x(l)+(x(w)-dim.width)/2,y:y(t+h)+(h*sy-dim.height)/2,...dim});
      caixa(l,t+h,w,24,azul);
      const nome="Foto 0"+(5+n)+" · ETPM";
      campo(nome,[nome,d.fotoLegendas?.[fid]].filter(Boolean).join(" · "),l+6,t+h+4,w-12,15,{cor:branco,centro:true});
    }
    secao("6. ANDAMENTO DA ORDEM",28,1090,492,133);
    secao("7. PRÓXIMOS PASSOS",529,1090,499,133);
    for (const [n,[rotulo,valor]] of [["Etapa",etapa],["Plaqueta",d.plaqueta],["Unidade",c.local],["Recebimento",recebida],["Atualização",emissao]].entries()) {
      campo(rotulo,rotulo+":",40,1123+n*19,125,15,{fonte:negrito});
      campo(rotulo,valor,168,1123+n*19,342,15);
    }
    campo("Próximos passos",d.proximos||"A definir.",541,1124,470,16,{linhas:4});
    secao("CONCLUSÃO DA ORDEM DE SERVIÇO",28,1230,1000,76,rgb(.71,.28,.04));
    campo("Conclusão",d.conclusao||"A conclusão técnica ainda não foi registrada.",40,1264,970,16,{linhas:2});
  } else if (ordem) {
    for (const [i, [nome, valor]] of [["Etapa", etapa], ["Plaqueta", d.plaqueta], ["Unidade", c.local],
      ["Recebimento", recebida], ["Atualização", emissao]].entries()) {
      campo(nome, valor, 224, 940 + i * 26, 275, 17);
    }
    campo("Próximos passos", d.proximos || "A definir.", 563, 941, 450, 17, { linhas: 5 });
    // O desenho de referência contém três marcadores. A conclusão da OS é um texto corrido.
    for (const topo of [1194, 1248]) {
      pagina.drawRectangle({ x: x(194), y: y(topo + 16), width: x(16), height: 16 * sy, color: rgb(.923,.952,.974) });
    }
    campo("Conclusão", d.conclusao || "A conclusão técnica ainda não foi registrada.", 215, 1140, 446, 17, { linhas: 6 });
  } else for (const [nome, valor, topo] of [
    ["Estado geral", d.estado, 939], ["Embalagem", d.embalagem, 965],
    ["Avarias", d.avarias, 991], ["Acessórios", d.acessorios, 1017], ["Conferência", d.check, 1043]
  ]) {
    indicador(nome, valor, topo);
    campo(nome, valor, 274, topo + 1, 222, 18);
  }

  const observacoes = limpar(d.observacoes);
  const entrega = d.entregador ? "Entrega: " + d.entregador : "";
  const nota = [entrega, observacoes && observacoes !== relato ? observacoes : ""].filter(Boolean).join(" · ");
  if (nota) campo("Entrega e observações", nota, 590, 1327, 410, 15);
  const itens = (d.checklist || []).filter(item => item.resultado !== "Não verificado" || item.obs || item.foto);
  const checklist = itens.map(item => {
    const i = fotos.findIndex(fid => String(fid) === String(item.foto));
    const anexo = item.foto ? (i >= 0 ? "Foto " + (i + 1) : "Anexo #" + item.foto) : "";
    return [item.item, item.resultado, item.obs, anexo].filter(Boolean).join(" · ");
  }).join("\n");
  const n = checklist ? complementos.push(["Conferência de recebimento", limpar(checklist)]) : 0;
  campo("Revisão do laudo", ordem ? reg.numero : [c.protocolo, reg.numero, "Revisão " + (d.revisao || 1)].filter(Boolean).join("   |   "), 125, 1354, 445, 17.5);
  const ref = complementos.length ? (n || 1) : null;
  if (ref) campo("Complemento", "Ver complemento " + ref, 590, 1354, 410, 16);
  vinculo(39, 1317, 570, 1379, destino);
  vinculo(114, 1418, 459, 1464, "mailto:" + email);
  vinculo(563, 1418, 807, 1464, linkWhatsApp);
  return ref ? { indice: ref, area: [x(582), y(1379), x(1017), y(1348)] } : null;
}

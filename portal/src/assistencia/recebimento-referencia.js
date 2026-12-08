import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  PDFString, rgb, pushGraphicsState, popGraphicsState, moveTo, lineTo, closePath, clip, endPath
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
const quadros = [[27, 272], [285, 520], [534, 770], [783, 1025]];

// As coordenadas seguem a arte original aprovada, de 1054 × 1492 pixels.
export async function desenharRecebimento({
  pdf, pagina, publicDir, reg, id, normal, negrito, limpar, bloco, complementos,
  emissao, compra, destino, qr, carregarFoto
}) {
  const sx = pagina.getWidth() / 1054, sy = pagina.getHeight() / 1492;
  const x = v => v * sx, y = v => (1492 - v) * sy;
  const d = reg.dados, c = d.cabecalho;
  const fotos = (d.fotos || []).filter(Boolean);
  const local = path.join(publicDir, "assistencia", "previa");
  const formulario = await pdf.embedPng(await readFile(path.join(local, "formulario.png")));
  pagina.drawImage(formulario, { x: 0, y: 0, width: pagina.getWidth(), height: pagina.getHeight() });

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

  campo("Protocolo", c.protocolo, 681, 214, 246, 29, { fonte: negrito, centro: true });
  pagina.drawImage(qr, { x: x(940), y: y(256), width: x(89), height: 89 * sy });
  vinculo(932, 164, 1037, 261, destino);
  for (const [nome, valor, esquerda, topo, fim] of [
    ["Empresa", c.empresa, 191, 322, 468], ["CNPJ / CPF", c.documento, 215, 353, 468],
    ["Telefone / WhatsApp", c.telefone, 301, 385, 468], ["E-mail", c.email, 171, 419, 469],
    ["Nº de série", c.serie, 688, 320, 910], ["Modelo", c.modelo, 662, 346, 904],
    ["Data da compra", compra, 732, 372, 858], ["Garantia", c.garantia, 671, 397, 861],
    ["Local de instalação", c.local, 752, 423, 869]
  ]) {
    const w = fim - esquerda;
    if (nome === "Nº de série" && normal.widthOfTextAtSize(limpar(valor), 14) > w) {
      campo(nome, valor, esquerda, topo - 5, w, 12.5, { linhas: 2 });
    } else {
      campo(nome, valor, esquerda, topo, w, 19);
    }
  }
  campo("Relato do cliente", c.problema, 44, 518, 648, 19, { linhas: 2 });
  campo("Chegada", emissao, 873, 480, 151, 18);
  campo("Envio", d.transportadora, 858, 523, 162, 20);

  for (const [i, [l, r]] of quadros.entries()) {
    const fid = fotos[i];
    let categoria = "Documento";
    let legenda = "";
    if (fid) {
      const anexo = await carregarFoto(id, fid);
      const foto = anexo.mime === "image/png" ? await pdf.embedPng(anexo.buffer) : await pdf.embedJpg(Uint8Array.from(anexo.buffer));
      categoria = limpar(d.fotoCategorias?.[fid] || anexo.categoria) || "Fotografia";
      const desc = limpar(d.fotoLegendas?.[fid] || anexo.legenda);
      if (desc.toLocaleLowerCase("pt-BR") !== categoria.toLocaleLowerCase("pt-BR")) legenda = desc;
      // Recorta a janela, preservando a numeração impressa e a proporção da foto.
      const pontos = [[l + 56,629],[r - 8,629],[r - 2,632],[r,638],[r,815],[l,815],[l,668],[l + 30,668]];
      pagina.pushOperators(pushGraphicsState(), moveTo(x(pontos[0][0]), y(pontos[0][1])),
        ...pontos.slice(1).map(([px, py]) => lineTo(x(px), y(py))), closePath(), clip(), endPath());
      const w = x(r - l), h = 186 * sy;
      pagina.drawRectangle({ x: x(l), y: y(815), width: w, height: h, color: cinzaFoto });
      const tam = foto.scaleToFit(w, h);
      pagina.drawImage(foto, { x: x(l) + (w - tam.width) / 2, y: y(815) + (h - tam.height) / 2, ...tam });
      pagina.pushOperators(popGraphicsState());
    }
    const estilo = { cor: branco, centro: true };
    campo("Categoria da foto " + (i + 1), categoria, l + 4, legenda ? 820 : 824, r - l - 8, legenda ? 13 : 18, estilo);
    if (legenda) campo("Legenda da foto " + (i + 1), legenda, l + 4, 834, r - l - 8, 12, estilo);
  }

  for (const [nome, valor, topo] of [
    ["Estado geral", d.estado, 917], ["Embalagem", d.embalagem, 945],
    ["Avarias", d.avarias, 972], ["Acessórios", d.acessorios, 998], ["Conferência", d.check, 1025]
  ]) {
    indicador(nome, valor, topo);
    campo(nome, valor, 274, topo + 1, 226, 21);
  }
  campo("Responsável pela entrega", "Responsável pela entrega: " + (d.entregador || "—"), 707, 1189, 309, 17);
  campo("Observações", d.observacoes || c.problema, 707, 1217, 309, 17);
  const itens = (d.checklist || []).filter(item => item.resultado !== "Não verificado" || item.obs || item.foto);
  const checklist = itens.map(item => {
    const i = fotos.findIndex(fid => String(fid) === String(item.foto));
    const anexo = item.foto ? (i >= 0 ? "Foto " + (i + 1) : "Anexo #" + item.foto) : "";
    return [item.item, item.resultado, item.obs, anexo].filter(Boolean).join(" · ");
  }).join("\n");
  const n = checklist ? complementos.push(["Conferência de recebimento", limpar(checklist)]) : 0;
  campo("Revisão do laudo", [c.protocolo, reg.numero, "Revisão " + (d.revisao || 1)].filter(Boolean).join("   ·   "), 111, 1337, 708, 19);
  campo("Complemento", complementos.length ? "Ver complemento " + (n || 1) : "Revisão " + (d.revisao || 1), 707, 1249, 307, 17);
  vinculo(32, 1296, 690, 1367, destino);
  campo("WhatsApp", "WhatsApp  " + whatsapp, 630, 1456, 389, 22, { cor: branco });
  vinculo(565, 1404, 1000, 1448, "mailto:" + email);
  vinculo(625, 1450, 1010, 1485, linkWhatsApp);
  // Os títulos já fazem parte da arte. A camada textual permite busca e seleção no PDF.
  for (const [s, l, t] of [["Laudo de Recebimento – Prévia",32,181],["Assistência Técnica",606,31],
    ["Dados do cliente",86,282],["Dados do equipamento",575,282],["Registro fotográfico",95,581],
    ["Condição do equipamento no recebimento",90,883],["Próximos passos",623,883],
    ["Informativo – Prévia de recebimento",109,1080],["Em análise",767,1138],[email,630,1423]]) {
    pagina.drawText(s, {x:x(l),y:y(t+17),font:normal,size:x(17),opacity:0});
  }
  return complementos.length ? (n || 1) : null;
}

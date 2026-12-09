import { randomBytes } from "node:crypto";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { hash, texto, falhar, natural } from "./base.js";
export async function publicar(db, os, b) {
  if (b.revogar) {
    await db("UPDATE of_publicacao SET token=NULL WHERE os=?", [os.id]);
    return { revogado: true };
  }
  if (!os.dados.conferido || !os.entrada)
    falhar(409, "Confirme o recebimento e a identidade do cliente antes de publicar.");
  const fotos = b.fotos || [];
  if (!Array.isArray(fotos) || fotos.length > 40 || new Set(fotos).size !== fotos.length)
    falhar(422, "Seleção de fotos inválida.");
  const selecao = [];
  for (const fid of fotos) {
    const [f] = await db("SELECT id,legenda,categoria FROM of_foto WHERE id=? AND os=?", [
      natural(fid),
      os.id,
    ]);
    if (!f) falhar(422, "Foto indisponível nesta OS.");
    selecao.push(f);
  }
  const pub = {
    numero: "RX-" + os.id,
    cliente: os.dados.cliente,
    unidade: os.dados.unidade || "",
    plaqueta: os.plaqueta,
    recebida: os.entrada.horario,
    equipamento: texto(b.equipamento, 350),
    chegada: texto(b.chegada, 2500),
    etapa: texto(b.etapa, 200),
    proximos: texto(b.proximos, 2500) || "Aguardando diagnóstico técnico",
    conclusao: texto(b.conclusao, 2500),
    fotos: selecao,
    atualizado: new Date().toISOString(),
  };
  const [anterior] = await db("SELECT token FROM of_publicacao WHERE os=? FOR UPDATE", [os.id]);
  const token = !anterior?.token || b.substituir ? randomBytes(32).toString("hex") : null;
  await db(
    "INSERT INTO of_publicacao(os,token,dados) VALUES(?,?,?) ON DUPLICATE KEY UPDATE token=VALUES(token),dados=VALUES(dados)",
    [os.id, token ? hash(token) : anterior.token, JSON.stringify(pub)],
  );
  return { publicado: true, token, dados: pub };
}
export async function publicado(db, token) {
  if (!/^[a-f0-9]{64}$/.test(token)) falhar(404, "Acompanhamento indisponível.");
  const [r] = await db("SELECT os,dados FROM of_publicacao WHERE token=?", [hash(token)]);
  if (!r) falhar(404, "Acompanhamento indisponível.");
  return { ...JSON.parse(r.dados), os: r.os };
}
export async function fotoPublica(db, p, id) {
  if (!p.fotos.some((f) => f.id === natural(id))) falhar(404, "Foto indisponível.");
  const [foto] = await db("SELECT arquivo,mime FROM of_foto WHERE id=? AND os=?", [id, p.os]);
  if (!foto) falhar(404, "Foto indisponível.");
  return foto;
}
export async function pdfOS(db, p, dir) {
  const pdf = await PDFDocument.create(),
    normal = await pdf.embedFont(StandardFonts.Helvetica),
    bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const logo = await pdf.embedPng(
    await readFile(path.join(dir, "assistencia", "previa", "logo.png")),
  );
  const azul = rgb(0.05, 0.16, 0.24),
    letras = new Set(normal.getCharacterSet());
  const clean = (s) =>
    [...String(s ?? "")].map((x) => (letras.has(x.codePointAt(0)) ? x : " ")).join("");
  let page, y;
  function folha() {
    page = pdf.addPage([595, 842]);
    page.drawRectangle({ x: 0, y: 752, width: 595, height: 90, color: azul });
    page.drawImage(logo, { x: 34, y: 772, ...logo.scaleToFit(132, 48) });
    page.drawText("Ordem de Serviço " + p.numero, {
      x: 260,
      y: 795,
      size: 17,
      font: bold,
      color: rgb(1, 1, 1),
    });
    y = 730;
  }
  function linha(s, size, font = normal) {
    if (y < 55) folha();
    page.drawText(clean(s), { x: 34, y, size, font, color: azul });
    y -= size + 5;
  }
  function bloco(t, v) {
    if (!v) return;
    if (y < 86) folha();
    linha(t, 11, bold);
    let line = "";
    for (const ch of clean(v)) {
      if (normal.widthOfTextAtSize(line + ch, 10) > 522) {
        linha(line, 10);
        line = "";
      }
      line += ch;
    }
    if (line) linha(line, 10);
    y -= 4;
  }
  folha();
  bloco(
    "Identificação",
    [p.cliente, p.unidade, p.equipamento, p.plaqueta].filter(Boolean).join(" · "),
  );
  bloco(
    "Recebimento",
    new Date(p.recebida).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }),
  );
  bloco("Como chegou", p.chegada);
  bloco("Etapa atual", p.etapa);
  bloco("Próximos serviços", p.proximos);
  bloco("Conclusão", p.conclusao);
  for (let j = 0; j < p.fotos.length; j += 2) {
    if (y < 225) folha();
    for (const [i, f] of p.fotos.slice(j, j + 2).entries()) {
      const a = await fotoPublica(db, p, f.id),
        img =
          a.mime === "image/png" ? await pdf.embedPng(a.arquivo) : await pdf.embedJpg(a.arquivo);
      const sz = img.scaleToFit(245, 125),
        x = 34 + 267 * i;
      page.drawImage(img, {
        x: x + (245 - sz.width) / 2,
        y: y - 125 + (125 - sz.height) / 2,
        ...sz,
      });
      let cap = clean(f.legenda || f.categoria);
      let cy = y - 138;
      while (cap) {
        let n = 1;
        while (n < cap.length && normal.widthOfTextAtSize(cap.slice(0, n + 1), 8) < 245) n++;
        page.drawText(cap.slice(0, n), { x, y: cy, font: normal, size: 8, color: azul });
        cy -= 10;
        cap = cap.slice(n);
      }
    }
    y -= 183;
  }
  pdf
    .getPages()
    .forEach((pg, i) =>
      pg.drawText(
        "Atualizado em " +
          new Date(p.atualizado).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }) +
          "   |   " +
          (i + 1) +
          "/" +
          pdf.getPageCount(),
        { x: 34, y: 23, size: 9, font: normal, color: azul },
      ),
    );
  return Buffer.from(await pdf.save());
}

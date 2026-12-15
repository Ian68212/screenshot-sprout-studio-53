import { rotasEntregaAdministrativa } from "./entrega-administrativa.js";
import { gerarTermo, paginaTermoAntigo } from "./termo-pdf.js";
import { normalizeCpf } from "../bling-catalog.js";
import multer from "multer";
import sharp from "sharp";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { obter, texto, natural, chave, falhar, rotuloMaquina, evento } from "./base.js";
import { transicao } from "./ordens.js";
import { q, transaction } from "../db.js";

const upload = multer({ storage: multer.memoryStorage(), limits: {
  files: 1, fileSize: 10 * 1024 * 1024, fields: 6, fieldSize: 262144,
} }).fields([{ name: "motorista", maxCount: 1 }]);

async function imagem(arquivo) {
  if (!arquivo) falhar(422, "Anexe o termo assinado e a foto de quem retirou.");
  try {
    const img = sharp(arquivo.buffer, { limitInputPixels: 64000000 });
    const meta = await img.metadata();
    if (!["jpeg", "png", "webp"].includes(meta.format)) throw Error();
    return await img.rotate().resize({ width: 2600, height: 3000, fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#fff" }).jpeg({ quality: 90 }).toBuffer();
  } catch { falhar(422, "Selecione uma imagem JPG, PNG ou WebP válida."); }
}

function resumo(os) {
  return { id: os.id, versao: os.versao, plaqueta: rotuloMaquina(os.maquina),
    tipo: os.dados.tipo || "", serie: os.dados.serieFabricante || "", cliente: os.dados.cliente || "" };
}

function lerAssinatura(raw, previa=false) {
    let assinatura;
    try { assinatura = JSON.parse(raw); } catch { falhar(422,"Assine o termo na tela."); }
    if (!Array.isArray(assinatura) || (!previa && !assinatura.length) || assinatura.some(l =>
      !Array.isArray(l) || l.length < 2 || l.some(p => !Array.isArray(p) || p.length !== 2 ||
        !Number.isInteger(p[0]) || !Number.isInteger(p[1]) || p[0]<0 || p[0]>640 || p[1]<0 || p[1]>180)) ||
      (!previa && !assinatura.some(l=>l.some(([x,y])=>x!==l[0][0] || y!==l[0][1]))))
      falhar(422,"Assine o termo na tela.");
    return assinatura;
}

export function rotasEntrega(r, exigir, wrap, publicDir) {
  rotasEntregaAdministrativa(r, exigir, wrap);
  r.get("/entregas/pendentes", exigir("executar"), wrap(async (_req, res) => {
    const rows = await q("SELECT id,maquina,versao,dados FROM of_os WHERE fase='Concluída' AND excluida_em IS NULL ORDER BY id DESC");
    res.json(rows.map(o => resumo({ ...o, dados: JSON.parse(o.dados) })));
  }));
  r.post("/entregas/previa", exigir("executar"), upload, wrap(async (req,res) => {
    let ids;
    try { ids = JSON.parse(req.body.itens || "[]"); } catch { falhar(422,"Seleção inválida."); }
    if (!Array.isArray(ids) || ids.length > 100) falhar(422,"Seleção inválida.");
    const itens = [];
    for (const id of [...new Set(ids.map(natural))].sort((a,b)=>a-b)) itens.push(resumo(await obter(q,id)));
    const assinatura = lerAssinatura(req.body.assinatura, true);
    const foto = req.files?.motorista?.length ? await imagem(req.files.motorista[0]) : null;
    const bytes = await gerarTermo(texto(req.body.coletor,180),texto(req.body.cpf,14),itens,assinatura,chave(req.body.chave),req.usuario.nome,foto,true,publicDir);
    res.set("Cache-Control","private, no-store").type("application/pdf").send(bytes);
  }));
  r.post("/entregas", exigir("executar"), upload, wrap(async (req, res) => {
    const protocolo = chave(req.body.chave), coletor = texto(req.body.coletor, 180);
    let itens;
    try { itens = JSON.parse(req.body.itens); } catch { falhar(422, "Seleção de máquinas inválida."); }
    if (!coletor || !Array.isArray(itens) || !itens.length || itens.length > 100)
      falhar(422, "Informe o motorista e selecione de 1 a 100 máquinas.");
    itens = itens.map(i => ({ id: natural(i?.id), versao: Number(i.versao) })).sort((a,b) => a.id - b.id);
    if (new Set(itens.map(i => i.id)).size !== itens.length) falhar(422, "Máquina repetida na seleção.");
    const cpf = normalizeCpf(req.body.cpf);
    if (!cpf) falhar(422,"Informe um CPF válido.");
    const assinatura = lerAssinatura(req.body.assinatura);
    const foto = req.files?.motorista?.length ? await imagem(req.files.motorista[0]) : Buffer.alloc(0);
    await transaction(async db => {
      const ordens = [];
      for (const i of itens) ordens.push(await obter(db, i.id, true));
      const [antes] = await db("SELECT autor,coletor,itens FROM of_entrega WHERE protocolo=? FOR UPDATE", [protocolo]);
      if (antes) {
        if (antes.autor != req.usuario.id || antes.coletor !== coletor ||
            JSON.stringify(JSON.parse(antes.itens).map(i=>i.id)) !== JSON.stringify(ordens.map(o=>o.id)))
          falhar(409, "Protocolo já utilizado.");
        return;
      }
      for (const [i,o] of ordens.entries()) {
        if (o.fase !== "Concluída" || Number(o.versao) !== itens[i].versao)
          falhar(409, "A OS " + o.id + " mudou. Confira a seleção novamente.");
        const mov = await transicao(db, o, { fase: "Entregue" }, req.usuario);
        await evento(db, o.id, "entrega", protocolo, { ...mov, protocolo, coletor }, req.usuario);
        await db("UPDATE of_os SET versao=versao+1 WHERE id=?", [o.id]);
      }
      const assinado = await gerarTermo(coletor, cpf, ordens.map(resumo), assinatura, protocolo, req.usuario.nome, foto, false, publicDir);
      await db("INSERT INTO of_entrega(protocolo,autor,coletor,itens,assinado,foto) VALUES(?,?,?,?,?,?)",
        [protocolo, req.usuario.id, coletor, JSON.stringify(ordens.map(resumo)), assinado, foto]);
    });
    res.json({ protocolo });
  }));
  r.get("/ordens/:id/entregas/:protocolo", exigir("ordem-servico"), wrap(async (req, res) => {
    const [reg] = await q("SELECT c.*,e.criado_em,e.nome FROM of_evento e JOIN of_entrega c ON c.protocolo=e.chave WHERE e.os=? AND e.tipo='entrega' AND e.chave=?",
      [natural(req.params.id), chave(req.params.protocolo)]);
    if (!reg) falhar(404, "Comprovante não encontrado.");
    const pdf = await PDFDocument.load(reg.assinado);
    res.set("Cache-Control","private, no-store");
    const enviar=bytes=>res.type("application/pdf").set("Content-Disposition",(req.query.baixar==="1"?"attachment":"inline")+'; filename="Retirada-'+reg.protocolo+'.pdf"').send(bytes);
    if(req.query.original==="1")return enviar(reg.assinado);
    try {
      const antiga=paginaTermoAntigo(pdf);
      if(antiga){
        const bytes=await gerarTermo(reg.coletor,"",JSON.parse(reg.itens),[],reg.protocolo,reg.nome,reg.foto,false,publicDir,{pagina:antiga,original:reg.assinado,data:reg.criado_em});
        return enviar(bytes);
      }
    } catch (erro) {
      console.error("Falha na segunda via de retirada:",erro.name,erro.message);
      return enviar(reg.assinado);
    }
    if (pdf.getTitle() === "Termo de retirada de equipamentos") {
      return res.type("application/pdf").set("Content-Disposition", (req.query.baixar === "1" ? "attachment" : "inline")+'; filename="Retirada-'+reg.protocolo+'.pdf"').send(reg.assinado);
    }
    pdf.setTitle("Comprovante de retirada de equipamentos");
    const fonte = await pdf.embedFont(StandardFonts.Helvetica);
    const chars = new Set(fonte.getCharacterSet());
    let indice = 0, pagina = pdf.insertPage(indice++, [595,842]), y = 800;
    function escrever(valor, tamanho = 12) {
      let linha = "";
      const conteudo = [...String(valor)].map(c => chars.has(c.codePointAt(0)) ? c : " ").join("");
      function imprimir() {
        if (y < 45) { pagina = pdf.insertPage(indice++, [595,842]); y = 800; }
        pagina.drawText(linha, { x: 32, y, font: fonte, size: tamanho });
        y -= tamanho + 6;
      }
      for (const letra of conteudo) {
        if (fonte.widthOfTextAtSize(linha + letra,tamanho) > 525) { imprimir(); linha = ""; }
        linha += letra;
      }
      imprimir();
    }
    escrever("Rodrinox Pro | Comprovante de retirada", 21);
    escrever("Protocolo " + reg.protocolo);
    escrever("Retirado por: " + reg.coletor);
    escrever("Entrega registrada por: " + reg.nome);
    escrever("Registro: " + new Date(reg.criado_em).toLocaleString("pt-BR", {timeZone:"America/Sao_Paulo"}));
    y -= 12;
    for (const item of JSON.parse(reg.itens)) {
      escrever("OS RX-" + String(item.id).padStart(6,"0") + " | " + item.plaqueta + " | " + (item.tipo || "Equipamento"));
      escrever([item.cliente, item.serie && "Série " + item.serie].filter(Boolean).join(" · "), 10);
    }
    if (reg.foto?.length) {
      const titulo = "Foto de quem retirou", bytes = reg.foto;
      const p = pdf.addPage([595,842]), imagem = await pdf.embedJpg(Uint8Array.from(bytes)), dim = imagem.scaleToFit(535,725);
      p.drawText(titulo, { x: 30, y: 800, size: 18 });
      p.drawText("Rodrinox Pro | " + reg.protocolo, { x: 30, y: 775, size: 10 });
      p.drawImage(imagem, { ...dim, x: (595-dim.width)/2, y: 30+(725-dim.height)/2 });
    }
    res.type("application/pdf").set("Content-Disposition", 'inline; filename="Retirada-'+reg.protocolo+'.pdf"').send(Buffer.from(await pdf.save()));
  }));
}

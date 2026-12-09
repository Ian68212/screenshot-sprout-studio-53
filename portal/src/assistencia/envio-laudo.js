import { readFile } from "node:fs/promises";
import path from "node:path";
import { prepararEnvioCorporativo } from "../email-corporativo.js";
import { podeAcessarEmail } from "../menu-permissoes.js";
import { moduleActions } from "../module-actions.js";
import { q, transaction } from "../db.js";
import { buscar, evento } from "./repositorio.js";
import { erro, json, texto, uuid } from "./modelo.js";
import { documento } from "./pdf.js";

const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
export async function podeEnviarLaudo(usuario) {
  return (await podeAcessarEmail(usuario)) && (await moduleActions(usuario, "link.email")).criar;
}
export function rotaEnviarLaudo(urlDocumento) {
  return async (req, res) => {
    if (!(await podeEnviarLaudo(req.usuario))) throw erro(403, "Sem permissão para enviar e-mail.");
    const { id, reg } = req.params;
    const para = texto(req.body.para, 254, true),
      assunto = texto(req.body.assunto, 200, true),
      mensagem = texto(req.body.mensagem, 6000, true);
    if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(para) || /[\r\n]/.test(assunto))
      throw erro(400, "Confira o destinatário e o assunto.");
    const chave = uuid(req.body.chave),
      enviar = await prepararEnvioCorporativo(req, req.body.caixa);
    const c = await buscar(id);
    const [r] = await q(
      `SELECT r.id,r.tipo,r.numero,r.autor,r.dados,r.criado_em,l.token
      FROM at_registros r JOIN at_links_laudo l ON l.registro_id=r.id
      WHERE r.id=? AND r.chamado_id=? AND r.tipo IN ('recebimento','final') AND l.validade>NOW()`,
      [reg, c.id],
    );
    if (!r) throw erro(409, "Gere um link vigente para este laudo.");
    const url = "https://rodrinoxpro.com.br" + urlDocumento(r.token, r.id);
    if (req.body.url !== url) throw erro(409, "O link mudou. Reabra a janela de envio.");
    r.dados = json(r.dados);
    const publico = res.app.locals.portalPublicDir;
    const logo = await readFile(path.join(publico, "assistencia/logo-oficial-laudos.png"));
    const attachments = [
      {
        filename: "Rodrinoxpro.png",
        content: logo,
        cid: "logo-rodrinox",
        contentType: "image/png",
      },
    ];
    if (req.body.pdf === true)
      attachments.push({
        filename: r.numero + ".pdf",
        content: await documento(c.id, r, publico, url),
        contentType: "application/pdf",
      });
    const dados = {
      destinatario: para,
      laudo: r.numero,
      assunto,
      resultado: "Envio em conferência",
    };
    const event = await transaction(async (db) => {
      await buscar(id, db, true);
      const [prev] = await db(
        "SELECT id,dados FROM at_registros WHERE chamado_id=? AND tipo='envio_laudo' AND chave=? AND usuario_id=?",
        [c.id, chave, req.usuario.id],
      );
      if (prev) return { repetido: true, resultado: json(prev.dados).resultado };
      return evento(db, c.id, "envio_laudo", dados, req.usuario, chave);
    });
    if (event.repetido) {
      if (event.resultado === "Aceito pelo servidor de e-mail") return res.json({ ok: true });
      throw erro(409, event.resultado);
    }
    let resultado = "Aceito pelo servidor de e-mail";
    try {
      await enviar({
        to: para,
        subject: assunto,
        text: mensagem + "\n\n" + url,
        attachments,
        html:
          '<div style="font:15px Arial;color:#10243c;max-width:660px;border-top:5px solid #f56b00;padding:20px"><img src="cid:logo-rodrinox" alt="Rodrinoxpro" width="180"><p style="white-space:pre-line">' +
          esc(mensagem).replace(/\n/g, "<br>") +
          "</p><p>" +
          esc(c.protocolo) +
          " · " +
          esc(r.numero) +
          '</p><a style="display:inline-block;background:#07345f;color:white;padding:12px 18px" href="' +
          esc(url) +
          '">Visualizar ' +
          (r.tipo === "recebimento" ? "laudo de recebimento" : "laudo técnico final") +
          "</a></div>",
      });
    } catch {
      resultado = "Envio não confirmado pelo servidor de e-mail";
    }
    await q("UPDATE at_registros SET dados=? WHERE id=?", [
      JSON.stringify({ ...dados, resultado }),
      event.insertId,
    ]);
    if (resultado !== "Aceito pelo servidor de e-mail")
      throw erro(502, resultado + ". Confira a caixa antes de repetir.");
    res.json({ ok: true });
  };
}

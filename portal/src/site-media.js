import {requireAction} from "./module-actions.js";
import { Router } from "express";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile, readFile, unlink, access } from "node:fs/promises";
import path from "node:path";
import multer from "multer";
import { fileTypeFromBuffer } from "file-type";
import { q, auditar } from "./db.js";
import { exigir } from "./auth.js";
import { pode, podeVerFerramenta } from "./permissions.js";

// Todas as rotas do portal e do site usam a mesma pasta persistente.
import { SITE_MEDIA_DIR } from "./media-storage.js";
import { uploadDriveFile, readDriveFile, deleteDriveFile } from "./drive-storage.js";

export const mediaRouter = Router();

async function localizarArquivo(nome) {
  const arquivo = path.join(SITE_MEDIA_DIR, nome);
  try {
    await access(arquivo);
    return { dir: SITE_MEDIA_DIR, arquivo };
  } catch (e) {
    if (e?.code === "ENOENT" || e?.code === "ENOTDIR") return null;
    throw e;
  }
}
const tipos = new Map([["image/jpeg","jpg"],["image/png","png"],["image/webp","webp"]]);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });
const valido = (v) => Number.isSafeInteger(Number(v)) && Number(v) > 0 ? Number(v) : null;

mediaRouter.get("/", exigir("site.editar"), async (_req,res,next) => {
  try { res.json(await q("SELECT id,nome_original,mime,tamanho,descricao,criado_em FROM site_midias ORDER BY id DESC LIMIT 200")); }
  catch (e) { next(e); }
});

mediaRouter.post("/", exigir("site.editar"), upload.single("imagem"), async (req,res,next) => {
  let nome;
  try {
    if (!req.file) return res.status(400).json({ erro: "Selecione uma imagem" });
    const tipo = await fileTypeFromBuffer(req.file.buffer);
    if (!tipo || !tipos.has(tipo.mime)) return res.status(415).json({ erro: "Envie JPG, PNG ou WebP válido" });
    const descricao = String(req.body?.descricao || "").trim().slice(0,255);
    nome = randomUUID() + "." + tipos.get(tipo.mime);
    const driveId=await uploadDriveFile({category:"Midias do site",name:nome,mime:tipo.mime,buffer:req.file.buffer});
    nome="gdrive:"+driveId;
    const out = await q("INSERT INTO site_midias (caminho,nome_original,mime,tamanho,descricao,criado_por) VALUES (?,?,?,?,?,?)",
      [nome,String(req.file.originalname).slice(0,255),tipo.mime,req.file.size,descricao,req.usuario.id]);
    await auditar(req.usuario.id,"site_enviou_midia",String(out.insertId),req.ip);
    res.status(201).json({id:out.insertId,nome_original:req.file.originalname});
  } catch(e) {
    if(nome) {
      if(nome.startsWith("gdrive:"))await deleteDriveFile(nome.slice(7)).catch(()=>{});
    }
    const referencia = randomUUID().slice(0,8);
    console.error("[site-media] Falha no upload", {
      referencia, usuarioId: req.usuario?.id, code: e?.code || null,
      message: e?.message || String(e), sqlMessage: e?.sqlMessage || null,
    });
    if (e?.code === "EACCES" || e?.code === "EPERM") {
      return res.status(500).json({ erro: "O servidor não tem permissão para gravar a imagem.", referencia });
    }
    if (e?.code === "ENOSPC") {
      return res.status(507).json({ erro: "Não há espaço disponível para armazenar a imagem.", referencia });
    }
    if (e?.code === "ER_NO_SUCH_TABLE") {
      return res.status(500).json({ erro: "A tabela da biblioteca de imagens não existe no banco de dados.", referencia });
    }
    if (e?.code === "ER_BAD_FIELD_ERROR") {
      return res.status(500).json({ erro: "A estrutura da biblioteca de imagens está desatualizada no banco de dados.", referencia });
    }
    return res.status(500).json({ erro: "Falha ao gravar a imagem no servidor. Referência: " + referencia, referencia });
  }
});

mediaRouter.get("/:id/arquivo", exigir("painel"), async (req,res,next) => {
  try {
    const id = valido(req.params.id);
    if (!id) return res.status(400).json({ erro:"ID inválido" });
    // Editores podem visualizar a biblioteca; colaboradores somente imagens de ferramentas autorizadas.
    if (!pode(req.usuario, "site.editar")) {
      // Aceita URL interna absoluta, relativa ou com parâmetros, mas compara o caminho exato.
      const candidatos = await q(
        "SELECT id, imagem_url FROM ferramentas WHERE ativo=1 AND imagem_url LIKE ?",
        ["%/api/site/midias/" + id + "/arquivo%"]
      );
      const caminhoEsperado = "/colaborador/api/site/midias/" + id + "/arquivo";
      const recursos = candidatos.filter((recurso) => {
        try {
          const url = new URL(recurso.imagem_url, "https://rodrinoxpro.com.br");
          return url.pathname === caminhoEsperado && url.origin === "https://rodrinoxpro.com.br";
        } catch { return false; }
      });
      if (!recursos.length) return res.status(403).json({ erro: "Acesso negado", codigo: "MIDIA_SEM_RECURSO" });
      const regras = await q(
        "SELECT ferramenta_id,setor_id,cargo_id,perfil FROM ferramenta_acessos WHERE ferramenta_id IN (" +
          recursos.map(() => "?").join(",") + ")",
        recursos.map((recurso) => recurso.id)
      );
      const autorizado = recursos.some((recurso) =>
        podeVerFerramenta(req.usuario, regras.filter((regra) => regra.ferramenta_id === recurso.id))
      );
      if (!autorizado) return res.status(403).json({ erro: "Acesso negado", codigo: "MIDIA_SEM_PERMISSAO" });
    }
    const [m] = await q("SELECT caminho,mime,nome_original FROM site_midias WHERE id=?",[id]);
    if (!m || (!m.caminho.startsWith("gdrive:") && !/^[a-f0-9-]{36}\.(jpg|png|webp)$/.test(m.caminho)))
      return res.status(404).json({ erro:"Imagem não encontrada" });
    const arquivo = m.caminho.startsWith("gdrive:") ? {driveId:m.caminho.slice(7)} : await localizarArquivo(m.caminho);
    if (!arquivo) {
      console.error("[site-media] Arquivo de mídia ausente em todos os diretórios", {
        id, diretorio: SITE_MEDIA_DIR,
      });
      return res.status(404).json({
        erro: "Arquivo físico não encontrado nos diretórios de armazenamento verificados.",
        codigo: "ARQUIVO_AUSENTE",
      });
    }
    const buffer = arquivo.driveId ? await readDriveFile(arquivo.driveId) : await readFile(arquivo.arquivo);
    res.set("Content-Type",m.mime);
    res.set("Cache-Control","private, no-store");
    res.set("X-Content-Type-Options","nosniff");
    if (req.query.download === "1") {
      const nome = String(m.nome_original || ("imagem-" + id)).replace(/[\r\n"]/g, "_");
      res.set("Content-Disposition", "attachment; filename*=UTF-8''" + encodeURIComponent(nome));
    }
    res.send(buffer);
  } catch(e) {
    console.error("[site-media] Falha ao entregar imagem", {
      id: req.params.id,
      code: e?.code || "UNKNOWN",
      message: e?.message || String(e),
    });
    if (e?.code === "ENOENT") {
      return res.status(404).json({
        erro: "Arquivo físico não encontrado na pasta de armazenamento configurada.",
        codigo: "ARQUIVO_AUSENTE",
      });
    }
    if (e?.code === "EACCES" || e?.code === "EPERM") {
      return res.status(500).json({
        erro: "O servidor não tem permissão para ler o arquivo de imagem.",
        codigo: "PERMISSAO_ARQUIVO",
      });
    }
    next(e);
  }
});

mediaRouter.delete("/:id", exigir("site.editar"), async (req,res,next) => {
  try {
    const id = valido(req.params.id);

    if (!id) {
      return res.status(400).json({ erro:"ID inválido" });
    }

    const [m] = await q(
      "SELECT id,caminho FROM site_midias WHERE id=?",
      [id]
    );

    if (!m) {
      return res.status(404).json({ erro:"Imagem não encontrada" });
    }

    // Impede excluir imagens que já estão sendo utilizadas.
    const [uso] = await q(
      "SELECT id,titulo FROM site_itens WHERE imagem_id=? LIMIT 1",
      [id]
    );

    if (uso) {
      return res.status(409).json({
        erro:"Esta imagem está sendo utilizada em: " +
          uso.titulo +
          ". Substitua a imagem antes de excluí-la."
      });
    }

    // Protege também imagens selecionadas nos banners da página inicial.
    const [conteudoEmUso] = await q(
      "SELECT chave FROM site_conteudos WHERE corpo LIKE ? LIMIT 1",
      ['%imagem_id":' + id + '%']
    );
    if (conteudoEmUso) {
      return res.status(409).json({
        erro:"Esta imagem está vinculada ao conteúdo " + conteudoEmUso.chave +
          ". Substitua a imagem no editor antes de excluí-la."
      });
    }

    // Valida o nome do arquivo antes de acessar o armazenamento.
    if (!m.caminho.startsWith("gdrive:") && !/^[a-f0-9-]{36}\.(jpg|png|webp)$/.test(m.caminho)) {
      return res.status(400).json({
        erro:"Caminho de imagem inválido"
      });
    }

    // Remover o arquivo remoto antes do registro evita perder a referência
    // caso o Google Drive esteja indisponível.
    if(m.caminho.startsWith("gdrive:"))await deleteDriveFile(m.caminho.slice(7));
    else{
      const arquivo=await localizarArquivo(m.caminho);
      if(arquivo)await unlink(arquivo.arquivo).catch(e=>{if(e.code!=="ENOENT")throw e});
    }
    await q("DELETE FROM site_midias WHERE id=?", [id]);

    await auditar(
      req.usuario.id,
      "site_excluiu_midia",
      String(id),
      req.ip
    );

    res.json({
      ok:true,
      mensagem:"Imagem excluída com sucesso"
    });

  } catch(e) {
    next(e);
  }
});


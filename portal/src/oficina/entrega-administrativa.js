import { randomUUID } from "node:crypto";
import { obter, evento, falhar } from "./base.js";
import { q, transaction } from "../db.js";

// A confirmação administrativa não cria termo assinado nem simula etapas anteriores.
export function rotasEntregaAdministrativa(r, exigir, wrap) {
  const admin = wrap(async (req,res,next) => {
    if (!req.usuario?.ativo || req.usuario.senha_provisoria || req.usuario.perfil !== "admin")
      falhar(403,"Somente administradores podem registrar entrega sem assinatura.");
    res.set("Cache-Control","private, no-store");
    next();
  });
  const permissao = [exigir("executar"), exigir("configurar"), admin];
  r.get("/entregas/administrativas/candidatas", ...permissao, wrap(async (_req,res) => {
    const rows = await q("SELECT o.id,o.versao,o.fase,o.dados FROM of_os o WHERE o.excluida_em IS NULL AND o.fase IN ('Rascunho','Concluída') AND EXISTS (SELECT 1 FROM of_orcamento b WHERE b.os=o.id AND b.situacao='Aprovado') ORDER BY o.id DESC LIMIT 1000");
    res.json(rows.map(o => {
      const d = JSON.parse(o.dados);
      return {id:o.id, versao:o.versao, fase:o.fase, equipamento:d.tipo||"", pedido:d.pedidoNumero||d.destino?.numero||d.destinoPreparado?.numero||"", destino:d.destino?.sigla||d.destinoPreparado?.sigla||""};
    }));
  }));
  r.post("/entregas/administrativas", ...permissao, wrap(async (req,res) => {
    const itens=req.body?.itens, motivo=String(req.body?.motivo||"").trim();
    if(req.body?.confirmar!==true || motivo.length<10 || motivo.length>1000 ||
      !Array.isArray(itens) || !itens.length || itens.length>100 ||
      itens.some(i=>!Number.isSafeInteger(i?.id)||i.id<1||!Number.isSafeInteger(i.versao)) ||
      new Set(itens.map(i=>i.id)).size!==itens.length)
      falhar(422,"Confirme a entrega efetiva, selecione as OS e informe a justificativa.");
    const resultados=[];
    for (const item of itens) {
      try {
        const resultado=await transaction(async db=>{
          const os=await obter(db,item.id,true);
          if(os.fase==="Entregue")return {id:os.id,situacao:"Já entregue"};
          if(Number(os.versao)!==item.versao || !["Rascunho","Concluída"].includes(os.fase))
            falhar(409,"A OS mudou ou está em uma etapa não elegível.");
          const [orc]=await db("SELECT id,situacao FROM of_orcamento WHERE os=? ORDER BY id DESC LIMIT 1 FOR UPDATE",[os.id]);
          if(!orc||orc.situacao!=="Aprovado")falhar(409,"É necessário orçamento aprovado.");
          const dados={...os.dados,entregaAdministrativa:{tipo:"Confirmada pelo administrador sem assinatura",motivo,autor:req.usuario.nome,registradoEm:new Date().toISOString(),faseAnterior:os.fase}};
          await db("UPDATE of_os SET fase='Entregue',espera='',dados=?,versao=versao+1 WHERE id=?",[JSON.stringify(dados),os.id]);
          await evento(db,os.id,"entrega_administrativa",randomUUID(),dados.entregaAdministrativa,req.usuario);
          return {id:os.id,situacao:"Entregue"};
        });
        resultados.push(resultado);
      } catch(e) { resultados.push({id:item.id,situacao:"Pendente",erro:e.oficina?e.message:"Falha ao registrar. Confira o histórico."}); }
    }
    res.json({resultados});
  }));
}

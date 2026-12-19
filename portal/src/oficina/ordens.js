import { registrarCustoEtapa } from "./custo-equipe.js";
import {randomUUID} from "node:crypto";
import { aplicarModelo, prepararProcesso, gravarProcesso } from "./processos.js";
import { ETR, ETPM, COMPLEMENTAR_ETR, roteiroComEvidencias, VISTAS_ETR, slotsETR, pendenciasETR } from "../../public/oficina/evidencias.js";
import { atualizarPrazo } from "./prazo.js";
import { registrarTipo } from "./catalogo.js";
import {
  camposEntrada,
  chave,
  natural,
  texto,
  falhar,
  rotuloMaquina,
  obter,
  evento,
  fases,
  espera,
  numero,
  hash,
} from "./base.js";
import { evento as eventoPedido } from "../central-pedidos-import.js";
import { obterCliente, codigoDocumento } from "./clientes.js";
import { normalizeCpf, normalizeCnpj } from "../bling-catalog.js";
import { fileTypeFromBuffer } from "file-type";
import { canais, usaRestaurante } from "./rede.js";
import { clienteArcos } from "../central-pedidos-config.js";
const finais = "fase NOT IN ('Concluída','Entregue')";
const grupos = {
  abertas: finais,
  execucao: "fase='Em execução'",
  aprovacao:
    "(" +
    finais +
    " AND (espera='Aguardando aprovação' OR fase IN ('Orçamento','Em orçamento','Aguardando aprovação')))",
  testes: "fase IN ('Em teste','Em testes','Testes')",
  atraso:
    "(" +
    finais +
    " AND NULLIF(JSON_UNQUOTE(JSON_EXTRACT(dados,'$.prazo')),'') < DATE_FORMAT(UTC_TIMESTAMP() - INTERVAL 3 HOUR,'%Y-%m-%d'))",
  concluidas: "fase IN ('Concluída','Entregue')",
};
function consulta(filtros) {
  const busca = texto(filtros.busca, 100),
    fase = texto(filtros.fase, 70),
    responsavel = texto(filtros.responsavel, 120),
    pagina = natural(filtros.pagina || 1);
  if (pagina > 100000) falhar(422, "Página inválida.");
  const condicoes = ["excluida_em IS NULL"],
    valores = [];
  if (busca) {
    const ids = /^(?:OS\s*)?(?:RX-)?(\d{1,15})$/i.exec(busca);
    const achar = [
      "LOCATE(?, sigla COLLATE utf8mb4_unicode_ci)>0",
      "LOCATE(?, responsavel COLLATE utf8mb4_unicode_ci)>0",
      "LOCATE(?, dados COLLATE utf8mb4_unicode_ci)>0",
    ];
    valores.push(busca, busca, busca);
    if (ids) {
      achar.push("id=?", "maquina=?");
      valores.push(Number(ids[1]), Number(ids[1]));
    }
    condicoes.push("(" + achar.join(" OR ") + ")");
  }
  if (fase) {
    condicoes.push("fase=?");
    valores.push(fase);
  }
  if (responsavel) {
    condicoes.push("LOCATE(?, responsavel COLLATE utf8mb4_unicode_ci)>0");
    valores.push(responsavel);
  }
  if (filtros.grupo) {
    if (!Object.hasOwn(grupos, filtros.grupo)) falhar(422, "Indicador inválido.");
    condicoes.push(grupos[filtros.grupo]);
  }
  if (filtros.prioridade) {
    if (!["Normal", "Alta"].includes(filtros.prioridade)) falhar(422, "Prioridade inválida.");
    condicoes.push("COALESCE(JSON_UNQUOTE(JSON_EXTRACT(dados,'$.prioridade')),'Normal')=?");
    valores.push(filtros.prioridade);
  }
  return { filtro: " WHERE " + condicoes.join(" AND "), valores, pagina };
}
export async function listarOrdens(db, filtros = {}, painel = false) {
  const { filtro, valores, pagina } = consulta(filtros);
  const limite = painel ? 100 : 50;
  const foto = painel ? ",(SELECT MIN(f.id) FROM of_foto f WHERE f.os=of_os.id) AS foto" : "";
  const rows = await db(
    "SELECT id,fase,espera,sigla,maquina,chamado,responsavel,criado_em,dados" +
      (painel ? ",versao" : "") +
      foto +
      " FROM of_os" +
      filtro +
      " ORDER BY id DESC LIMIT " +
      limite +
      " OFFSET " +
      (pagina - 1) * limite,
    valores,
  );
  const fotosPorOs=new Map();
  if(painel&&rows.length){
    const fs=await db("SELECT os,id,legenda,categoria,item FROM of_foto WHERE categoria=? AND item IS NULL AND os IN ("+rows.map(()=>"?").join(",")+") ORDER BY id",[ETR,...rows.map(r=>r.id)]);
    for(const foto of fs){const k=String(foto.os);if(!fotosPorOs.has(k))fotosPorOs.set(k,[]);fotosPorOs.get(k).push(foto);}
  }
  const ordens = rows.map(({ dados, ...ordem }) => {
    const d = JSON.parse(dados);
    const destino=d.destino||d.destinoPreparado||{};
    const origemIdentificador=String(ordem.sigla||d.sigla||d.clienteCodigo||"").trim().toUpperCase();
    const destinoIdentificador=String(destino.sigla||destino.codigo||"").trim().toUpperCase();
    return {
      ...ordem,
      modelo: d.modelo || "",
      unidade: d.unidade || "",
      // Identificação de origem definida pelo vínculo real com o protocolo AT.
      origemAssistencia: ordem.chamado ? { chamado: Number(ordem.chamado), protocolo: d.chamadoProtocolo || "" } : null,
      ...(painel
        ? {
            fotosPendentes: pendenciasETR(fotosPorOs.get(String(ordem.id))||[]),
            canal: d.canal || "",
            tipo: d.tipo || "",
            cliente: d.cliente || "",
            prioridade: d.prioridade || "Normal",
            origemIdentificador,
            destinoIdentificador,
          }
        : {}),
    };
  });
  if (!painel) return ordens;
  const [total, indicadores] = await Promise.all([
    db("SELECT COUNT(*) AS n FROM of_os" + filtro, valores),
    db(
      "SELECT " +
        Object.entries(grupos)
          .map(([k, v]) => "COUNT(CASE WHEN " + v + " THEN 1 END) AS " + k)
          .join(",") +
        " FROM of_os WHERE excluida_em IS NULL",
    ),
  ]);
  return {
    ordens,
    total: Number(total[0].n),
    paginas: Math.ceil(total[0].n / limite),
    indicadores: indicadores[0],
  };
}
export async function monitoramentoFotos(db){
 const rows=await db("SELECT o.id,o.fase,o.sigla,o.dados,f.id AS foto_id,f.legenda,f.categoria,f.item FROM of_os o LEFT JOIN of_foto f ON f.os=o.id AND f.categoria=? AND f.item IS NULL WHERE o.excluida_em IS NULL AND o.fase<>'Cancelada' ORDER BY o.id DESC,f.id",[ETR]);
 const mapa=new Map();
 for(const r of rows){
   const k=String(r.id);
   if(!mapa.has(k)){
     const d=JSON.parse(r.dados||"{}"), destino=d.destino||d.destinoPreparado||{};
     mapa.set(k,{id:r.id,fase:r.fase,sigla:r.sigla||"",equipamento:d.tipo||d.modelo||"",dados:d,destino,fotos:[]});
   }
   if(r.foto_id)mapa.get(k).fotos.push({id:r.foto_id,legenda:r.legenda,categoria:r.categoria,item:r.item});
 }
 const ids=[...mapa.values()].map(o=>o.id);
 const fiscal=new Map();
 if(ids.length){
   const docs=await db(
     "SELECT os,"+
     "MAX(CASE WHEN tipo='Remessa' AND estado='Registrado' THEN 1 ELSE 0 END) remessa,"+
     "MAX(CASE WHEN tipo='Retorno' AND ((estado='Autorizado' AND protocolo IS NOT NULL) OR estado='Registrado') THEN 1 ELSE 0 END) retorno,"+
     "MAX(CASE WHEN tipo='NFS-e' AND estado='Autorizado' AND protocolo IS NOT NULL THEN 1 ELSE 0 END) servico,"+
     "MAX(CASE WHEN tipo='NF-e' AND estado='Autorizado' AND protocolo IS NOT NULL THEN 1 ELSE 0 END) produto "+
     "FROM of_documento WHERE estado<>'Cancelado' AND os IN ("+ids.map(()=>"?").join(",")+") GROUP BY os",ids);
   for(const d of docs)fiscal.set(String(d.os),d);
 }
 const ordens=[...mapa.values()].map(({fotos,dados,destino,...o})=>{
   const fotosPendentes=pendenciasETR(fotos);
   const destinoIdentificado=!!String(destino.sigla||destino.codigo||destino.unidade||destino.cliente||"").trim();
   const pedidoIdentificado=!!String(destino.pedido?.numero||destino.numero||dados.pedidoNumero||"").trim();
   const f=fiscal.get(String(o.id))||{};
   const faturamentoPendente=o.fase==="Concluída" && !(Number(f.servico)>0 || Number(f.produto)>0);
   const pendencias=[];
   if(fotosPendentes.length)pendencias.push("Fotos pendentes");
   if(!destinoIdentificado)pendencias.push("Identificar destino");
   if(destinoIdentificado&&!pedidoIdentificado)pendencias.push("Nº do pedido pendente");
   if(faturamentoPendente)pendencias.push("Faturamento pendente");
   if(o.fase==="Concluída")pendencias.push("Aguardando coleta");
   return {...o,pendentes:fotosPendentes,destinoIdentificado,pedidoIdentificado,faturamentoPendente,aguardandoColeta:o.fase==="Concluída",pendenciasOperacionais:pendencias};
 });
 const fotos=ordens.filter(o=>o.pendentes.length);
 const destino=ordens.filter(o=>!o.destinoIdentificado);
 const pedido=ordens.filter(o=>o.destinoIdentificado&&!o.pedidoIdentificado);
 const faturamento=ordens.filter(o=>o.faturamentoPendente);
 const coleta=ordens.filter(o=>o.aguardandoColeta);
 return {
   total:fotos.length,
   fotosPendentes:fotos.reduce((s,o)=>s+o.pendentes.length,0),
   ordens:fotos,
   grupos:{
     fotos:{total:fotos.length,detalhe:fotos.reduce((s,o)=>s+o.pendentes.length,0)+" foto(s) pendente(s)",ordens:fotos},
     destino:{total:destino.length,detalhe:"OS aguardando identificação do destino",ordens:destino},
     pedido:{total:pedido.length,detalhe:"OS com destino identificado e pedido pendente",ordens:pedido},
     faturamento:{total:faturamento.length,detalhe:"OS aguardando faturamento",ordens:faturamento},
     coleta:{total:coleta.length,detalhe:"Máquinas disponíveis para o motorista",ordens:coleta}
   }
 };
}
export async function relatorioOrdens(db, filtros = {}) {
  const { filtro, valores } = consulta(filtros);
  const rows = await db(
    "SELECT id,fase,espera,sigla,maquina,responsavel,criado_em,entrada,dados,origem_id FROM of_os" +
      filtro +
      " ORDER BY id DESC LIMIT 5001",
    valores,
  );
  if (rows.length > 5000) falhar(422, "O relatório excede 5.000 OS. Aplique filtros antes de exportar.");
  const ids=rows.map(r=>Number(r.id)).filter(Number.isFinite);
  const fiscalPorOs=new Map();
  if(ids.length){
    const docs=await db(
      "SELECT os,"+
      "MAX(CASE WHEN tipo='Remessa' AND estado='Registrado' THEN 1 ELSE 0 END) remessa,"+
      "MAX(CASE WHEN tipo='Retorno' AND ((estado='Autorizado' AND protocolo IS NOT NULL) OR estado='Registrado') THEN 1 ELSE 0 END) retorno,"+
      "MAX(CASE WHEN tipo='NFS-e' AND estado='Autorizado' AND protocolo IS NOT NULL THEN 1 ELSE 0 END) servico,"+
      "MAX(CASE WHEN tipo='NF-e' AND estado='Autorizado' AND protocolo IS NOT NULL THEN 1 ELSE 0 END) produto "+
      "FROM of_documento WHERE estado<>'Cancelado' AND os IN ("+ids.map(()=>"?").join(",")+") GROUP BY os",
      ids,
    );
    for(const d of docs)fiscalPorOs.set(String(d.os),{
      remessa:!!Number(d.remessa),retorno:!!Number(d.retorno),
      servico:!!Number(d.servico),produto:!!Number(d.produto),
    });
  }
  const ordens = rows.map((row) => {
    let d = {}, entrada = {};
    try { d = typeof row.dados === "string" ? JSON.parse(row.dados) : row.dados || {}; } catch {}
    try { entrada = typeof row.entrada === "string" ? JSON.parse(row.entrada) : row.entrada || {}; } catch {}
    const destino = d.destino || d.destinoPreparado || {};
    const origem = String(row.sigla || d.sigla || d.clienteCodigo || "").trim().toUpperCase();
    const destinoId = String(destino.sigla || destino.codigo || "").trim().toUpperCase();
    const osOrigem = d.numeroOrigem ? String(d.numeroOrigem) : row.origem_id ? "OS RX-" + String(row.origem_id).padStart(6, "0") : "";
    return {
      os: "OS RX-" + String(row.id).padStart(6, "0"),
      osOrigem, origem, destino: destinoId,
      numeroSerie: d.numeroSerie || String(row.maquina || ""),
      serieAdicional: d.serieFabricante || d.serie || "",
      tipo: d.tipo || d.modelo || "",
      clienteOrigem: d.cliente || d.unidade || "",
      clienteDestino: destino.cliente || destino.unidade || "",
      dataRecebimento: entrada.horario || "",
      recebidoPor: entrada.autor || row.responsavel || "",
      status: row.fase === "Concluída" ? "Aguardando coleta" : row.fase || "",
      plaqueta: row.maquina ? rotuloMaquina(row.maquina) : "",
      plaquetaInterna: row.maquina ? rotuloMaquina(row.maquina) : "",
      pedido: destino.pedido?.numero || destino.numero || d.pedidoNumero || "",
      romaneio: d.romaneio || "",
      dataEntrega: d.entrega?.data || "",
      responsavel: row.responsavel || "",
      notaRemessa: fiscalPorOs.get(String(row.id))?.remessa || false,
      notaProduto: fiscalPorOs.get(String(row.id))?.produto || false,
      notaServico: fiscalPorOs.get(String(row.id))?.servico || false,
      notaRetorno: fiscalPorOs.get(String(row.id))?.retorno || false,
    };
  });
  return { total: ordens.length, ordens };
}

function vinculada(os) {
  if (os.excluida_em) falhar(409, "A OS vinculada está na lixeira. Restaure-a em Histórico.");
  return { id: os.id };
}

export async function moverLixeira(db, id, b, u, excluir) {
  const key = chave(b.chave);
  if (!excluir) {
    const [vinculo] = await db("SELECT chamado FROM of_os WHERE id=?", [natural(id)]);
    if (vinculo?.chamado) {
      await db("SELECT id FROM at_chamados WHERE id=? FOR UPDATE", [vinculo.chamado]);
      const [tabela] = await db("SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='at_lixeira'");
      if (tabela) {
        const [lixeira] = await db("SELECT chamado_id FROM at_lixeira WHERE chamado_id=? FOR UPDATE", [vinculo.chamado]);
        if (lixeira) falhar(409, "Restaure primeiro o chamado de assistência técnica vinculado.");
      }
    }
  }
  const [os] = await db("SELECT id,versao,fase,excluida_em FROM of_os WHERE id=? FOR UPDATE", [
    natural(id),
  ]);
  if (!os) falhar(404, "OS não encontrada.");
  if(os.fase==="Cancelada")falhar(409,"Esta OS foi cancelada com o pedido e não pode ser restaurada pela lixeira.");
  const tipo = excluir ? "excluir" : "restaurar";
  const [anterior] = await db("SELECT tipo,autor,dados FROM of_evento WHERE os=? AND chave=?", [
    os.id,
    key,
  ]);
  if (anterior) {
    if (anterior.tipo !== tipo || anterior.autor != u.id)
      falhar(409, "Identificador já utilizado.");
    return JSON.parse(anterior.dados);
  }
  if (Number(b.versao) !== os.versao || Boolean(os.excluida_em) === excluir)
    falhar(409, "A ordem mudou. Atualize a lista e confira sua situação.");
  await db(
    "UPDATE of_os SET excluida_em=" +
      (excluir ? "CURRENT_TIMESTAMP" : "NULL") +
      ",versao=versao+1 WHERE id=?",
    [os.id],
  );
  if (excluir) await db("UPDATE of_publicacao SET token=NULL WHERE os=?", [os.id]);
  const resultado = { id: os.id, excluida: excluir };
  await evento(db, os.id, tipo, key, resultado, u);
  return resultado;
}

export async function excluirEmLote(db, b, u) {
  if (!Array.isArray(b.ordens) || !b.ordens.length) falhar(422, "Selecione pelo menos uma OS.");
  const operacao = chave(b.chave);
  const ordens = b.ordens.map((ordem) => ({
    id: natural(ordem?.id),
    versao: natural(ordem?.versao),
  }));
  if (new Set(ordens.map((ordem) => ordem.id)).size !== ordens.length)
    falhar(422, "A seleção contém ordens repetidas.");
  const movidas = [];
  for (const ordem of ordens.sort((a, b) => a.id - b.id))
    movidas.push(
      await moverLixeira(db, ordem.id, { chave: operacao, versao: ordem.versao }, u, true),
    );
  return { ordens: movidas };
}


export async function marcarRecebidaEmLote(db,b,u){
  if(!Array.isArray(b.ordens)||!b.ordens.length||b.ordens.length>100)
    falhar(422,"Selecione de 1 a 100 ordens de serviço.");
  const operacao=chave(b.chave);
  const ordens=b.ordens.map(x=>({id:natural(x?.id),versao:natural(x?.versao)}));
  if(new Set(ordens.map(x=>x.id)).size!==ordens.length)falhar(422,"A seleção contém ordens repetidas.");
  const atualizadas=[],ignoradas=[];
  for(const selecionada of ordens.sort((a,b)=>a.id-b.id)){
    const [os]=await db("SELECT id,versao,fase,excluida_em,dados,entrada,sigla,unidade_id,pedido FROM of_os WHERE id=? FOR UPDATE",[selecionada.id]);
    if(!os||os.excluida_em||os.fase==="Cancelada")falhar(409,"Uma das OS selecionadas não está disponível. Atualize a lista.");
    if(Number(os.versao)!==selecionada.versao)falhar(409,"Uma das OS mudou. Atualize a lista antes de aplicar a ação em lote.");
    if(os.fase!=="Rascunho"){ignoradas.push({id:os.id,motivo:"OS já recebida ou em etapa posterior"});continue;}
    const d=JSON.parse(os.dados||"{}");
    const fotos=await db("SELECT id,hash,legenda,categoria FROM of_foto WHERE os=? AND item IS NULL AND categoria=? ORDER BY id",[os.id,ETR]);
    const horario=new Date().toISOString();
    atualizarPrazo(d,{prazoDias:d.prazoDias},horario);
    const [etapa]=await db("SELECT id FROM of_item WHERE os=? AND LOWER(TRIM(etapa))='desmontagem' ORDER BY id LIMIT 1",[os.id]);
    const desmontagemId=etapa?.id||(await db("INSERT INTO of_item(os,etapa,descricao,executor,situacao,obs) VALUES(?,'Desmontagem','Desmontagem','','Pendente','')",[os.id])).insertId;
    if(os.pedido&&d.previsaoOS){
      const [p]=await db("SELECT status,arquivado FROM cp_pedidos WHERE id=? FOR UPDATE",[os.pedido]);
      if(!p||p.arquivado||p.status!=="previsao_os")falhar(409,"Confira o andamento do pedido na Central antes de marcar o recebimento.");
      await db("UPDATE of_previsao SET os=?,convertida_em=UTC_TIMESTAMP() WHERE pedido=? AND convertida_em IS NULL",[os.id,os.pedido]);
      await db("UPDATE cp_pedidos SET status='enviado_os' WHERE id=?",[os.pedido]);
      await eventoPedido(db,os.pedido,u.id,"previsao_os_convertida",{os:os.id});
    }
    const entrada={...d,sigla:os.sigla||"",fotos:slotsETR(fotos).filter(Boolean),desmontagemId,autor:u.nome,horario,recebimentoEmLote:true};
    const pendencias=[];
    if(!d.canal)pendencias.push("Tipo de atendimento");
    if(usaRestaurante(d.canal)&&(!os.unidade_id||!os.sigla||!d.conferido))pendencias.push("Identificação da origem");
    pendencias.push(...pendenciasETR(fotos));
    await db("UPDATE of_os SET fase='Recebida',espera='',entrada=?,dados=?,versao=versao+1 WHERE id=?",[JSON.stringify(entrada),JSON.stringify(d),os.id]);
    const registro={tipo:"Recebimento em lote",autor:u.nome,registradoEm:horario,pendencias};
    await evento(db,os.id,"recebimento-lote",operacao.slice(0,28)+"-"+String(os.id).slice(-7),registro,u);
    atualizadas.push({id:os.id,fase:"Recebida",pendencias});
  }
  return {total:ordens.length,alteradas:atualizadas.length,ignoradas:ignoradas.length,ordens:atualizadas,naoAlteradas:ignoradas};
}

export async function disponibilizarColetaEmLote(db,b,u){
  if(!Array.isArray(b.ordens)||!b.ordens.length||b.ordens.length>100)
    falhar(422,"Selecione de 1 a 100 ordens de serviço.");
  const operacao=chave(b.chave);
  const ordens=b.ordens.map(x=>({id:natural(x?.id),versao:natural(x?.versao)}));
  if(new Set(ordens.map(x=>x.id)).size!==ordens.length)falhar(422,"A seleção contém ordens repetidas.");
  const atualizadas=[], ignoradas=[];
  for(const selecionada of ordens.sort((a,b)=>a.id-b.id)){
    const [os]=await db("SELECT id,versao,fase,excluida_em,dados FROM of_os WHERE id=? FOR UPDATE",[selecionada.id]);
    if(!os||os.excluida_em||os.fase==="Cancelada")falhar(409,"Uma das OS selecionadas não está disponível. Atualize a lista.");
    if(Number(os.versao)!==selecionada.versao)falhar(409,"Uma das OS mudou. Atualize a lista antes de aplicar a ação em lote.");
    if(os.fase==="Entregue"){ignoradas.push({id:os.id,motivo:"Já entregue"});continue;}
    if(os.fase==="Concluída"){ignoradas.push({id:os.id,motivo:"Já aguardando coleta"});continue;}
    if(os.fase==="Rascunho")falhar(409,"Confirme o recebimento antes de disponibilizar a máquina para coleta.");
    const dados=JSON.parse(os.dados||"{}");
    const registro={tipo:"Disponível para coleta",autor:u.nome,registradoEm:new Date().toISOString(),faseAnterior:os.fase,
      destinoPendente:!String((dados.destino||dados.destinoPreparado||{}).sigla||(dados.destino||dados.destinoPreparado||{}).codigo||(dados.destino||dados.destinoPreparado||{}).unidade||"").trim()};
    await db("UPDATE of_os SET fase='Concluída',espera='',versao=versao+1 WHERE id=?",[os.id]);
    await evento(db,os.id,"disponivel-coleta-lote",operacao.slice(0,28)+"-"+String(os.id).slice(-7),registro,u);
    atualizadas.push({id:os.id,fase:"Concluída",status:"Aguardando coleta",destinoPendente:registro.destinoPendente});
  }
  return {total:ordens.length,alteradas:atualizadas.length,ignoradas:ignoradas.length,ordens:atualizadas,naoAlteradas:ignoradas};
}

export async function dispensarProdutoEmLote(db, b, u) {
  if (!Array.isArray(b.ordens) || !b.ordens.length || b.ordens.length > 100)
    falhar(422, "Selecione de 1 a 100 ordens de serviço.");
  const operacao = chave(b.chave);
  const dispensado = b.dispensado === true || b.dispensado === 1 || b.dispensado === "1" || b.dispensado === "true";
  const justificativa = dispensado ? texto(b.justificativa,500) : "";
  if (dispensado && !justificativa)
    falhar(422,"Informe o motivo para marcar a nota fiscal de produto como não necessária.");
  const ordens = b.ordens.map(x=>({id:natural(x?.id),versao:natural(x?.versao)}));
  if (new Set(ordens.map(x=>x.id)).size !== ordens.length) falhar(422,"A seleção contém ordens repetidas.");
  const atualizadas=[];
  for (const selecionada of ordens.sort((a,b)=>a.id-b.id)) {
    const [os]=await db("SELECT id,versao,fase,excluida_em FROM of_os WHERE id=? FOR UPDATE",[selecionada.id]);
    if(!os||os.excluida_em||os.fase==="Cancelada") falhar(409,"Uma das OS selecionadas não está disponível. Atualize a lista.");
    if(Number(os.versao)!==selecionada.versao) falhar(409,"Uma das OS mudou. Atualize a lista antes de aplicar a ação em lote.");
    const chaveEvento=operacao.slice(0,28)+"-"+String(os.id).slice(-7);
    await evento(db,os.id,"dispensa-fiscal-item",chaveEvento,{item:"nfe",dispensado,justificativa,lote:true},u);
    await db("UPDATE of_os SET versao=versao+1 WHERE id=?",[os.id]);
    atualizadas.push({id:os.id,dispensado});
  }
  return {ordens:atualizadas,total:atualizadas.length};
}

// Importação idempotente das evidências já registradas pela assistência.
export async function importarAssistencia(db, os, u) {
  if (!os.chamado || os.fase !== "Rascunho") return false;
  const [c] = await db("SELECT id,empresa,documento,serie,modelo,protocolo,dados FROM at_chamados WHERE id=?", [os.chamado]);
  if (!c) return false;
  const registros = await db("SELECT tipo,dados FROM at_registros WHERE chamado_id=? AND tipo IN ('recebimento','diagnostico') ORDER BY id DESC", [c.id]);
  const parse = v => typeof v === "string" ? JSON.parse(v) : v;
  const origem = parse(c.dados)||{}, rec = parse(registros.find(x=>x.tipo==="recebimento")?.dados)||{}, diag = parse(registros.find(x=>x.tipo==="diagnostico")?.dados)||{};
  const d = {...os.dados};
  let mudou=false;
  const preencher=(k,v)=>{if(!d[k]&&typeof v==="string"&&v.trim()){d[k]=v.slice(0,1200);mudou=true;}};
  for(const [k,v] of Object.entries({cliente:c.empresa,cnpj:c.documento,modelo:c.modelo,serieFabricante:/^RX-\d+$/i.test(c.serie||"")?"":c.serie,acessorios:rec.acessorios,estado:rec.estado,avarias:rec.avarias,observacoes:[origem.problema&&"Relato: "+origem.problema,rec.embalagem&&"Embalagem: "+rec.embalagem,rec.observacoes,diag.parecer&&"Avaliação: "+diag.parecer].filter(Boolean).join("\n"),chamadoProtocolo:c.protocolo}))preencher(k,v);
  if(!d.assistenciaOrigem){d.assistenciaOrigem={protocolo:c.protocolo,recebimento:rec,avaliacao:diag};mudou=true;}
  // Resolve the restaurant by exact document and customer code, never by name alone.
  const documento=String(c.documento||"").replace(/[^0-9A-Z]/gi,"").toUpperCase();
  const codigo=String(origem.bling||"").trim().toUpperCase();
  const rede=/ARCOS DOURADOS/i.test(c.empresa||"");
  let unidadeId=os.unidade_id||null,sigla=os.sigla||d.sigla||"";
  preencher("unidade",origem.fantasia||origem.local);
  preencher("prioridade",["Normal","Alta"].includes(origem.prioridade)?origem.prioridade:"");
  const cadastro={...origem,empresa:c.empresa,documento:c.documento};
  if(JSON.stringify(d.assistenciaOrigem?.cadastro)!==JSON.stringify(cadastro)){d.assistenciaOrigem={...d.assistenciaOrigem,cadastro};mudou=true;}
  if(!d.canal){
    if(rede){d.canal="rede";mudou=true;}else if(documento&&(normalizeCnpj(documento)||normalizeCpf(documento))){d.canal="direto";mudou=true;}
  }
  if(usaRestaurante(d.canal)&&!unidadeId&&documento){
    const unidades=await db("SELECT id,sigla,unidade,cliente,cnpj FROM of_unidade WHERE cnpj=? AND (?='' OR sigla=?)",[documento,codigo,codigo]);
    if(unidades.length===1&&(!sigla||sigla===unidades[0].sigla)){
      const un=unidades[0];unidadeId=un.id;sigla=un.sigla;d.sigla=sigla;
      d.unidade=un.unidade;mudou=true;
    }
  }
  const docOS=String(d.cnpj||"").replace(/[^0-9A-Z]/gi,"").toUpperCase();
  const identidadeValida=!!d.cliente&&docOS===documento&&!!(normalizeCnpj(documento)||normalizeCpf(documento));
  if(identidadeValida&&!d.conferido){
    if(usaRestaurante(d.canal)&&unidadeId&&sigla){
      const [un]=await db("SELECT id FROM of_unidade WHERE id=? AND sigla=? AND cnpj=?",[unidadeId,sigla,documento]);
      if(un){d.conferido=true;mudou=true;}
    }else if(d.canal==="direto"&&!rede){d.conferido=true;mudou=true;}
  }
  const fotos=await db("SELECT id,hash FROM of_foto WHERE os=? AND item IS NULL ORDER BY id",[os.id]);
  const hashes=new Set(fotos.map(x=>x.hash));let total=fotos.length;
  for(const fid of [...new Set([...(diag.fotos||[]),...(rec.fotos||[])])]){
    if(total>=2)break;
    const [f]=await db("SELECT id,mime,hash FROM at_anexos WHERE id=? AND chamado_id=? AND mime IN ('image/jpeg','image/png') AND NOT EXISTS(SELECT 1 FROM at_fotos_retiradas x WHERE x.anexo_id=at_anexos.id)",[fid,c.id]);
    if(!f||hashes.has(f.hash))continue;
    const blocos=await db("SELECT conteudo FROM at_anexo_blocos WHERE anexo_id=? ORDER BY posicao",[f.id]);
    const bytes=Buffer.concat(blocos.map(x=>x.conteudo));
    if(!bytes.length||hash(bytes)!==f.hash)continue;
    await db("INSERT INTO of_foto(os,chave,mime,arquivo,legenda,categoria,item,hash,autor) VALUES(?,?,?,?,?,?,NULL,?,?)",[os.id,randomUUID(),f.mime,bytes,"Foto "+(total+1)+" — Assistência Técnica "+c.protocolo,ETR,f.hash,u.id]);
    hashes.add(f.hash);total++;mudou=true;
  }
  if(mudou){await db("UPDATE of_os SET dados=?,sigla=?,unidade_id=?,versao=versao+1 WHERE id=?",[JSON.stringify(d),sigla,unidadeId,os.id]);await evento(db,os.id,"importacao-assistencia",randomUUID(),{chamado:c.id,fotos:total},u);}
  // Only confirm when the physical receipt already exists and the OS identity is consistent.
  if(registros.some(x=>x.tipo==="recebimento")&&identidadeValida&&d.conferido&&d.canal&&(!usaRestaurante(d.canal)||(unidadeId&&sigla))){
    const atual=await obter(db,os.id);
    if(atual.fase==="Rascunho"){
      const resultado=await transicao(db,atual,{fase:"Recebida"},u);
      await evento(db,os.id,"recebimento",randomUUID(),{...resultado,origem:"Assistência Técnica",protocolo:c.protocolo},u);
      await db("UPDATE of_os SET versao=versao+1 WHERE id=?",[os.id]);
      mudou=true;
    }
  }
  return mudou;
}
export async function abrir(db, b, u) {
  const op = chave(b.chave);
  // Serializa a primeira abertura e as repetições do mesmo colaborador.
  await db("SELECT id FROM usuarios WHERE id=? FOR UPDATE", [u.id]);
  const [repetida] = await db("SELECT id,autor,excluida_em FROM of_os WHERE operacao=?", [op]);
  if (repetida) {
    if (repetida.autor != u.id) falhar(409, "Identificador em uso.");
    return vinculada(repetida);
  }
  let dados = { canal: "" },
    pedido = null,
    chamado = null,
    origem = null;
  if (b.duplicar) {
    const original = await obter(db, b.duplicar);
    b = { ...b, plaqueta: original.plaqueta };
    for (const k of [
      "cliente",
      "cnpj",
      "unidade",
      "sigla",
      "tipo",
      "tipoId",
      "produto",
      "modelo",
      "serieFabricante",
      "acessorios",
      "prioridade",
    ])
      if (original.dados[k]) dados[k] = original.dados[k];
    dados.duplicadaDe = original.id;
  }
  if (b.pedido) {
    pedido = natural(b.pedido);
    const [p] = await db(
      "SELECT p.id,p.numero,p.cliente,p.versao_id,p.status,p.arquivado,v.restaurante,v.cnpj_formatado FROM cp_pedidos p JOIN cp_versoes v ON v.id=p.versao_id WHERE p.id=? FOR UPDATE",
      [pedido],
    );
    if (!p) falhar(404, "Pedido não localizado.");
    const [anterior] = await db("SELECT id,excluida_em FROM of_os WHERE pedido=?", [pedido]);
    if (anterior) return vinculada(anterior);
    if (p.arquivado || p.status === "cancelado") falhar(409, "Pedido cancelado ou arquivado.");
    const [externa] = await db("SELECT bling_id FROM cp_ordens_servico WHERE pedido_id=?", [
      pedido,
    ]);
    if (externa || p.status === "enviado_os")
      falhar(409, "Este pedido já tem um encaminhamento. Consulte o histórico do pedido.");
    if (p.status === "novo")
      falhar(409, "Receba o pedido na Central antes de encaminhar à oficina.");
    const [previsao]=await db("SELECT dados FROM of_previsao WHERE pedido=? AND convertida_em IS NULL",[pedido]);
    dados = {
      ...(previsao?{previsaoOS:JSON.parse(previsao.dados)}:{}),
      canal: p.cliente === clienteArcos ? "rede" : "",
      cliente: p.cliente,
      unidade: p.restaurante,
      cnpj: p.cnpj_formatado,
      pedidoNumero: p.numero,
      itensPedido: await db(
        "SELECT codigo,descricao,quantidade FROM cp_itens WHERE versao_id=? ORDER BY ordem",
        [p.versao_id],
      ),
    };
  }
  if (b.chamado) {
    chamado = natural(b.chamado);
    const [c] = await db(
      "SELECT id,empresa,documento,serie,modelo,protocolo FROM at_chamados WHERE id=? FOR UPDATE",
      [chamado],
    );
    if (!c) falhar(404, "Chamado não localizado.");
    const [tabela] = await db("SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='at_lixeira'");
    if (tabela) {
      const [lixeira] = await db("SELECT chamado_id FROM at_lixeira WHERE chamado_id=? FOR UPDATE", [chamado]);
      if (lixeira) falhar(409, "Restaure primeiro o chamado de assistência técnica vinculado.");
    }
    const [anterior] = await db("SELECT id,excluida_em FROM of_os WHERE chamado=?", [chamado]);
    if (anterior) return vinculada(anterior);
    // Um chamado pode trazer no campo de série a plaqueta aplicada na oficina.
    const codigo = /^RX-(\d{7,15})$/i.exec(texto(c.serie, 32));
    let retorno = null;
    if (codigo) {
      const [equipamento] = await db("SELECT id FROM of_maquina WHERE id=?", [codigo[1]]);
      if (equipamento && rotuloMaquina(equipamento.id) === codigo[0].toUpperCase()) {
        retorno = rotuloMaquina(equipamento.id);
        if (b.plaqueta && texto(b.plaqueta, 32).toUpperCase() !== retorno)
          falhar(422, "A plaqueta informada diverge da registrada no chamado.");
        b = { ...b, plaqueta: retorno };
      }
    }
    dados = {
      ...dados,
      cliente: c.empresa,
      cnpj: c.documento,
      ...(retorno ? {} : { serieFabricante: c.serie }),
      modelo: c.modelo,
      chamadoProtocolo: c.protocolo,
    };
  }
  if (b.origem) {
    origem = texto(b.origem, 18);
    const [o] = await db("SELECT id,numero,ficha FROM rp_hist_os WHERE id=? FOR UPDATE", [origem]);
    if (!o) falhar(404, "OS histórica não encontrada.");
    const [cancelada]=await db("SELECT os_id FROM of_historico_cancelamento WHERE os_id=?",[origem]);
    if(cancelada)falhar(409,"A OS histórica foi cancelada no portal.");
    const [existente] = await db("SELECT id,excluida_em FROM of_os WHERE origem_id=?", [origem]);
    if (existente) return vinculada(existente);
    const ficha = JSON.parse(o.ficha || "{}");
    dados = {
      ...dados,
      numeroOrigem: o.numero,
      cliente: ficha.contato?.nome || "",
      serieFabricante: ficha.numeroSerie || "",
      modelo: ficha.equipamento || "",
    };
  }
  if(b.recebimentoRapido===true)dados.recebimentoRapido=true;
  let maquina;
  if (b.plaqueta) {
    const m = /^RX-(\d+)$/i.exec(texto(b.plaqueta, 30));
    if (!m) falhar(422, "Use o código RX da plaqueta.");
    const [eq] = await db("SELECT id FROM of_maquina WHERE id=?", [natural(m[1])]);
    if (!eq) falhar(404, "Plaqueta não encontrada.");
    maquina = eq.id;
    const [ultima] = await db(
      "SELECT dados,sigla FROM of_os WHERE maquina=? AND excluida_em IS NULL ORDER BY id DESC LIMIT 1",
      [maquina],
    );
    if (ultima) {
      const a = JSON.parse(ultima.dados);
      dados = {
        tipo: a.tipo || "",
        ...(a.tipoId ? { tipoId: a.tipoId, produto: a.produto } : {}),
        modelo: a.modelo || "",
        serieFabricante: a.serieFabricante || "",
        ...dados,
      };
    }
  } else maquina = (await db("INSERT INTO of_maquina () VALUES ()")).insertId;
  // Toda OS nova começa sem obrigação de NF-e de produto.\n  // Se houver produto para faturar, o operador desmarca essa opção na etapa de faturamento.\n  dados.notaProdutoNaoNecessaria = true;\n  dados.responsavelId = Number(u.id);
  const r = await db(
    "INSERT INTO of_os(operacao,maquina,sigla,fase,dados,pedido,chamado,origem_id,responsavel,autor) VALUES(?,?,?,'Rascunho',?,?,?,?,?,?)",
    [op, maquina, dados.sigla || "", JSON.stringify(dados), pedido, chamado, origem, u.nome, u.id],
  );
  if (pedido) {
    if(!dados.previsaoOS)await db("UPDATE cp_pedidos SET status='enviado_os' WHERE id=?", [pedido]);
    await eventoPedido(db, pedido, u.id, "ordem_servico_local", { os: r.insertId });
  }
  await aplicarModelo(db,r.insertId);
  if(chamado)await importarAssistencia(db,{id:r.insertId,chamado,fase:"Rascunho",dados},u);
  await evento(db, r.insertId, "abertura", op, { pedido, chamado, origem }, u);
  return { id: r.insertId };
}
function normalizarNumeroSerie(valor) {
  const serie=String(valor || "").replace(/^RX[\s-]*/i, "").replace(/\s+/g, "").toUpperCase();
  return /^\d+$/.test(serie) ? serie.replace(/^0+(?=\d)/,"") : serie;
}
async function validarNumeroSerieUnico(db, os, numeroSerie) {
  const serieNormalizada = normalizarNumeroSerie(numeroSerie);
  if (!serieNormalizada) falhar(422, "Informe o número de série.");
  const existentes = await db("SELECT id,dados,maquina FROM of_os WHERE id<>? AND excluida_em IS NULL ORDER BY id FOR UPDATE", [os.id]);
  for (const existente of existentes) {
    let dadosExistente = {};
    try { dadosExistente = JSON.parse(existente.dados || "{}"); } catch {}
    const serieExistente = normalizarNumeroSerie(dadosExistente.numeroSerie || (dadosExistente.recebimentoRapido ? "" : existente.maquina));
    if (serieExistente && serieExistente === serieNormalizada)
      falhar(409, "Este número de série já está cadastrado na OS RX-" + String(existente.id).padStart(6, "0") + ".");
  }
}
export async function alterarNumeroSerie(db, os, b) {
  if (Number(b.versao) !== Number(os.versao))
    falhar(409, "A OS foi atualizada. Reabra antes de alterar o número de série.");
  let numeroSerie = texto(b.numeroSerie, 80).trim();
  numeroSerie = numeroSerie.replace(/^RX[\s-]*/i, "").trim();
  await validarNumeroSerieUnico(db, os, numeroSerie);
  const anterior = String(os.dados.numeroSerie || os.maquina || "").trim();
  const dados = { ...os.dados, numeroSerie };
  await db("UPDATE of_os SET dados=? WHERE id=?", [JSON.stringify(dados), os.id]);
  return { numeroSerie, anterior };
}

export async function ficha(db, os, b) {
  if (Number(b.versao) !== os.versao) falhar(409, "A OS foi atualizada. Reabra antes de salvar.");
  const d = { ...os.dados };
  if (b.recebimentoRapido===true && !normalizarNumeroSerie(b.plaqueta)) falhar(422,"Informe o número de série da plaqueta.");
  if (Object.hasOwn(b, "plaqueta") && String(b.plaqueta || "").trim()) {
    const numeroSerie = texto(b.plaqueta, 80).replace(/^RX[\s-]*/i, "").trim();
    await validarNumeroSerieUnico(db, os, numeroSerie);
    d.numeroSerie = numeroSerie;
  }
  for (const k of camposEntrada)
    if (Object.hasOwn(b, k)) d[k] = texto(b[k], k === "sigla" ? 80 : 1200);
  await registrarTipo(db, d, b);
  if (b.prioridade != null) {
    if (!["Normal", "Alta"].includes(b.prioridade)) falhar(422, "Prioridade inválida.");
    d.prioridade = b.prioridade;
  }
  atualizarPrazo(d, b, os.entrada?.horario);
  if (b.canal != null) {
    if (b.canal !== "" && !canais.includes(b.canal))
      falhar(422, "Selecione o tipo de atendimento.");
    d.canal = b.canal;
  }
  const restaurante = usaRestaurante(d.canal);
  const sigla = restaurante ? (d.sigla || "").toUpperCase() : "";
  d.sigla = sigla;
  let unidade = null;
  if (restaurante && b.unidadeId) {
    const [r] = await db("SELECT * FROM of_unidade WHERE id=? AND sigla=?", [
      natural(b.unidadeId),
      sigla,
    ]);
    if (!r) falhar(422, "Selecione a unidade correspondente à sigla.");
    unidade = r.id;
    Object.assign(d, { unidade: r.unidade, cnpj: r.cnpj, cliente: r.cliente || r.unidade });
  }
  if (b.clienteId != null && b.clienteId !== "") {
    const id = natural(b.clienteId);
    const c = await obterCliente(db, id, true);
    const nome = c.nome,
      documento = c.documento;
    if (unidade && (!documento || codigoDocumento(documento) !== codigoDocumento(d.cnpj)))
      falhar(
        422,
        "O cliente selecionado tem documento diferente da unidade. Confira a unidade do romaneio.",
      );
    Object.assign(d, {
      clienteId: id,
      cliente: nome,
      cnpj: codigoDocumento(documento),
      clienteCodigo: String(c.codigo || "").trim().toUpperCase(),
    });
  } else if (
    Object.hasOwn(b, "clienteId") ||
    os.dados.cliente !== d.cliente ||
    os.dados.cnpj !== d.cnpj
  )
    delete d.clienteId;
  if (
    os.entrada &&
    os.dados.canal &&
    (os.dados.canal !== d.canal ||
      (restaurante && os.unidade_id && (os.unidade_id != unidade || os.sigla !== sigla)))
  )
    falhar(409, "A origem já foi registrada no recebimento.");
  if (Object.hasOwn(b, "romaneio")) d.romaneio = texto(b.romaneio, 100);
  if (os.unidade_id !== unidade || os.dados.cliente !== d.cliente || os.dados.cnpj !== d.cnpj)
    await db("UPDATE of_publicacao SET token=NULL WHERE os=?", [os.id]);
  d.conferido =
    !!b.conferido && !!d.cliente && !!(normalizeCnpj(d.cnpj) || (!unidade && normalizeCpf(d.cnpj)));
  if (!d.conferido) await db("UPDATE of_publicacao SET token=NULL WHERE os=?", [os.id]);
  let responsavel = texto(b.responsavel || os.responsavel, 180);
  if (Object.hasOwn(b, "responsavelId")) {
    const [pessoa] = await db("SELECT id,nome FROM usuarios WHERE id=? AND ativo=1", [natural(b.responsavelId)]);
    if (!pessoa) falhar(422, "O responsável selecionado não está ativo no cadastro de colaboradores.");
    d.responsavelId = Number(pessoa.id);
    responsavel = texto(pessoa.nome, 180);
  } else if (responsavel !== os.responsavel) {
    // Clientes legados podem editar o nome; não manter um ID incompatível.
    delete d.responsavelId;
  }
  await db("UPDATE of_os SET sigla=?,unidade_id=?,dados=?,responsavel=? WHERE id=?", [
    sigla,
    unidade,
    JSON.stringify(d),
    responsavel,
    os.id,
  ]);
  return { campos: d, responsavel };
}
async function roteiroDaOficina(db) {
  const [c] = await db("SELECT fases FROM of_config WHERE id=1");
  return c ? roteiroComEvidencias(JSON.parse(c.fases)) : fases;
}
export async function reabrirEtapa(db, os, b) {
  if (Number(b.versao) !== os.versao)
    falhar(409, "A OS foi atualizada. Reabra antes de alterar a etapa.");
  const roteiro = await roteiroDaOficina(db);
  const destino = roteiro.indexOf(b.fase);
  if (destino < 1 || !os.entrada || destino >= roteiro.indexOf(os.fase))
    falhar(422, "Selecione uma etapa anterior após o recebimento.");
  const motivo = texto(b.motivo, 500);
  if (!motivo) falhar(422, "Informe o motivo do retorno de etapa.");
  const [nota] = await db(
    "SELECT id FROM of_documento WHERE os=? AND tipo IN ('NF-e','NFS-e','Retorno') AND estado<>'Cancelado' AND (chave_oficial IS NOT NULL OR protocolo IS NOT NULL OR estado='Autorizado') LIMIT 1",
    [os.id],
  );
  if (nota)
    falhar(409, "Há um documento fiscal vinculado. Confira o faturamento antes de reabrir a OS.");
  const dados = { ...os.dados };
  delete dados.entrega;
  delete dados.finalizacao;
  delete dados.motivoSemNota;
  if (b.fase === "Concluída") dados.faturamento = "Aguardando faturamento";
  else delete dados.faturamento;
  await db("UPDATE of_os SET fase=?,espera='',dados=? WHERE id=?", [
    b.fase,
    JSON.stringify(dados),
    os.id,
  ]);
  return {
    de: os.fase,
    para: b.fase,
    motivo,
    ...(os.dados.entrega ? { entregaAnterior: os.dados.entrega } : {}),
  };
}
export async function transicao(db, os, b, u) {
  const roteiro = await roteiroDaOficina(db);
  if (!roteiro.includes(b.fase) || !espera.includes(b.espera || "")) falhar(422, "Etapa inválida.");
  if (b.fase !== os.fase && roteiro.indexOf(b.fase) !== roteiro.indexOf(os.fase) + 1)
    falhar(409, "Conclua a etapa atual antes de avançar.");
  const d = { ...os.dados };
  let original = os.entrada;
  if (os.fase === "Rascunho" && b.fase === "Recebida") {
    if(d.recebimentoRapido && !normalizarNumeroSerie(d.numeroSerie)) falhar(422,"Informe o número de série da plaqueta.");
    if (Object.hasOwn(d, "canal") && !d.canal)
      falhar(422, "Selecione o tipo de atendimento no recebimento.");
    if (usaRestaurante(d.canal) && (!os.unidade_id || !os.sigla || !d.conferido))
      falhar(
        422,
        "Confira a sigla, selecione a unidade da rede e confirme o cliente antes de registrar a chegada.",
      );
    const fotos = await db("SELECT id,hash,legenda,categoria FROM of_foto WHERE os=? AND item IS NULL AND categoria=? ORDER BY id", [
      os.id, ETR,
    ]);
    // As vistas ausentes permanecem como pendências após o recebimento.
    const horario = new Date().toISOString();
    atualizarPrazo(d, { prazoDias: d.prazoDias }, horario);
    const [etapa] = await db("SELECT id FROM of_item WHERE os=? AND LOWER(TRIM(etapa))='desmontagem' ORDER BY id LIMIT 1", [os.id]);
    const desmontagemId = etapa?.id || (await db("INSERT INTO of_item(os,etapa,descricao,executor,situacao,obs) VALUES(?,'Desmontagem','Desmontagem','','Pendente','')", [os.id])).insertId;
    if(os.pedido && d.previsaoOS){
      const [p]=await db("SELECT status,arquivado FROM cp_pedidos WHERE id=? FOR UPDATE",[os.pedido]);
      if(!p||p.arquivado||p.status!=="previsao_os")falhar(409,"Confira o andamento do pedido na Central.");
      await db("UPDATE of_previsao SET os=?,convertida_em=UTC_TIMESTAMP() WHERE pedido=? AND convertida_em IS NULL",[os.id,os.pedido]);
      await db("UPDATE cp_pedidos SET status='enviado_os' WHERE id=?",[os.pedido]);
      await eventoPedido(db,os.pedido,u.id,"previsao_os_convertida",{os:os.id});
    }
    original = { ...d, sigla: os.sigla, fotos: slotsETR(fotos).filter(Boolean), desmontagemId, autor: u.nome, horario };
  }
  if (os.fase === ETPM && b.fase !== os.fase) {
    const [r] = await db("SELECT COUNT(*) n FROM of_foto WHERE os=? AND categoria=?", [os.id, ETPM]);
    if (Number(r.n) !== 2) falhar(422, "Anexe as duas fotos da máquina finalizada antes de avançar.");
    const [publicado] = await db("SELECT dados FROM of_publicacao WHERE os=? AND token IS NOT NULL FOR UPDATE",[os.id]);
    if (publicado) {
      const relatorio = JSON.parse(publicado.dados);
      const finais = await db("SELECT id,legenda,categoria FROM of_foto WHERE os=? AND categoria=? ORDER BY id",[os.id,ETPM]);
      relatorio.fotos = [...relatorio.fotos.filter(f=>f.categoria!==ETPM),...finais];
      await db("UPDATE of_publicacao SET dados=? WHERE os=?",[JSON.stringify(relatorio),os.id]);
    }
  }
  if (os.entrada?.desmontagemId && b.fase !== os.fase && ["Em teste", "Concluída"].includes(b.fase))
    await validarFotosDesmontagem(db, os);
  if (b.fase === "Concluída" && os.fase !== b.fase) {
    const [p] = await db(
      "SELECT COUNT(*) n FROM of_item WHERE os=? AND situacao NOT IN ('Concluído','Dispensado')",
      [os.id],
    );
    if (p.n) falhar(409, "Existem itens de execução pendentes.");
    d.resultado = texto(b.resultado, 1600);
    d.condicao = texto(b.condicao, 1600);
    if (!d.resultado || !d.condicao)
      falhar(422, "Informe o resultado do teste e a condição final.");
    if (b.precoFinal != null && String(b.precoFinal).trim() !== "")
      d.precoFinal = numero(b.precoFinal);
    d.faturamento = "Aguardando faturamento";
  }
  if (b.fase === "Entregue" && os.fase !== b.fase) {
    const destino = d.destino || d.destinoPreparado || null;
    if (usaRestaurante(d.canal) && !destino)
      d.destinoPendenteEntrega = {
        pendente: true,
        registradoEm: new Date().toISOString(),
        motivo: "Entrega confirmada antes da identificação do destino",
      };
    else delete d.destinoPendenteEntrega;
    d.entrega = { data: new Date().toISOString(), responsavel: u.nome };
  }
  const esperaAtual = ["Concluída", "Entregue"].includes(b.fase) ? "" : b.espera || "";
  await db("UPDATE of_os SET fase=?,espera=?,entrada=?,dados=? WHERE id=?", [
    b.fase,
    esperaAtual,
    original ? JSON.stringify(original) : null,
    JSON.stringify(d),
    os.id,
  ]);
  return {
    de: os.fase,
    para: b.fase,
    espera: esperaAtual,
    resultado: d.resultado || "",
  };
}
async function validarFotosDesmontagem(db, os) {
  const [r] = await db("SELECT COUNT(*) n FROM of_foto WHERE os=? AND item=? AND categoria=?", [os.id, os.entrada.desmontagemId, ETR]);
  if (Number(r.n) < 2) falhar(422, "Salve as duas fotos da desmontagem antes de finalizar a etapa.");
}
export async function item(db, os, b, usuario) {
  if (["Concluída", "Entregue"].includes(os.fase))
    falhar(409, "A execução desta ordem já foi encerrada.");
  const processo = await prepararProcesso(db,b,usuario);
  const etapa = texto(b.etapa, 90),
    descricao = texto(b.descricao, 350) || etapa,
    executor = texto(b.executor, 180),
    situacao = b.situacao || "Pendente",
    obs = texto(b.obs, 1800);
  if (
    !etapa ||
    !["Pendente", "Em execução", "Pausada", "Concluído", "Dispensado"].includes(situacao) ||
    (["Em execução", "Concluído"].includes(situacao) && !executor)
  )
    falhar(422, "Confira etapa, descrição, executor e situação.");
  const executando = situacao === "Em execução";
  const iniciar = executando || situacao === "Concluído";
  const finalizar = ["Concluído", "Dispensado"].includes(situacao);
  if (finalizar && b.id && Number(b.id) === Number(os.entrada?.desmontagemId)) await validarFotosDesmontagem(db, os);
  if (b.id) {
    const [i] = await db("SELECT id,situacao FROM of_item WHERE os=? AND id=?", [
      os.id,
      natural(b.id),
    ]);
    if (!i) falhar(404, "Item não encontrado.");
    if (b.versao != null && Number(b.versao) !== os.versao)
      falhar(409, "A OS foi atualizada. Reabra a etapa.");
    await db(
      "INSERT IGNORE INTO of_tempo_item(item,segundos,retomado) SELECT id,COALESCE(GREATEST(0,TIMESTAMPDIFF(SECOND,inicio,fim)),0),IF(situacao='Em execução',inicio,NULL) FROM of_item WHERE id=?",
      [i.id],
    );
    await db(
      "UPDATE of_tempo_item SET segundos=segundos+COALESCE(GREATEST(0,TIMESTAMPDIFF(SECOND,retomado,NOW())),0),retomado=IF(?,NOW(),NULL) WHERE item=?",
      [executando, i.id],
    );
  }
  const vals = [etapa, descricao, executor, situacao, obs];
  const r = b.id
    ? await db(
        "UPDATE of_item SET etapa=?,descricao=?,executor=?,situacao=?,obs=?,inicio=IF(?,COALESCE(inicio,NOW()),inicio),fim=IF(?,COALESCE(fim,NOW()),NULL) WHERE id=? AND os=?",
        [...vals, iniciar, finalizar, b.id, os.id],
      )
    : await db(
        "INSERT INTO of_item(etapa,descricao,executor,situacao,obs,os,inicio,fim) VALUES(?,?,?,?,?,?,IF(?,NOW(),NULL),IF(?,NOW(),NULL))",
        [...vals, os.id, iniciar, finalizar],
      );
  if (!b.id)
    await db("INSERT INTO of_tempo_item(item,segundos,retomado) VALUES(?,0,IF(?,NOW(),NULL))", [
      r.insertId,
      executando,
    ]);
  await gravarProcesso(db,b.id || r.insertId,processo);
  await registrarCustoEtapa(db,b.id || r.insertId,processo,executando);
  return { id: b.id || r.insertId, etapa, descricao, executor, situacao, obs };
}
// Remove somente a evidência selecionada; mantém o histórico da operação e os demais arquivos.
export async function excluirEvidenciaFoto(db, os, id, permissoes) {
  const [f]=await db("SELECT id,legenda,categoria,item,hash FROM of_foto WHERE os=? AND id=? FOR UPDATE",[os.id,natural(id)]);
  if(!f)falhar(404,"Foto não encontrada nesta OS.");
  const recepcao=[ETR,COMPLEMENTAR_ETR].includes(f.categoria)&&!f.item;
  const producao=Boolean(f.item)||f.categoria===ETPM;
  if(recepcao?!permissoes.receber:producao?!permissoes.executar:!(permissoes.receber||permissoes.executar))falhar(403,"Permissão para editar esta evidência necessária.");
  if(f.categoria===ETPM&&os.fase!==ETPM)falhar(409,"Reabra a etapa ETPM antes de excluir uma foto final.");
  if(f.item&&Number(f.item)===Number(os.entrada?.desmontagemId)&&f.categoria===ETR&&["Em teste",ETPM,"Concluída","Entregue"].includes(os.fase))falhar(409,"Reabra a etapa de execução antes de excluir esta evidência obrigatória.");
  await db("DELETE FROM of_foto WHERE os=? AND id=?",[os.id,f.id]);
  if(os.entrada?.fotos?.some(x=>Number(x.id??x)===Number(f.id))){
    const entrada={...os.entrada,fotos:os.entrada.fotos.filter(x=>Number(x.id??x)!==Number(f.id))};
    await db("UPDATE of_os SET entrada=? WHERE id=?",[JSON.stringify(entrada),os.id]);
  }
  const [pub]=await db("SELECT dados FROM of_publicacao WHERE os=? FOR UPDATE",[os.id]);
  if(pub?.dados){
    const dados=JSON.parse(pub.dados);
    if(Array.isArray(dados.fotos)&&dados.fotos.some(x=>Number(x.id??x)===Number(f.id))){
      dados.fotos=dados.fotos.filter(x=>Number(x.id??x)!==Number(f.id));
      await db("UPDATE of_publicacao SET dados=? WHERE os=?",[JSON.stringify(dados),os.id]);
    }
  }
  return {id:f.id,legenda:f.legenda,categoria:f.categoria,item:f.item,hash:f.hash};
}
export async function excluirEvidenciaVideo(db,os,id){
  const [v]=await db("SELECT id,nome,mime,hash FROM of_video_recebimento WHERE os=? AND id=? FOR UPDATE",[os.id,natural(id)]);
  if(!v)falhar(404,"Vídeo não encontrado nesta OS.");
  await db("DELETE FROM of_video_recebimento WHERE os=? AND id=?",[os.id,v.id]);
  return v;
}

export async function foto(db, os, b, u, file) {
  const mime = file && (await fileTypeFromBuffer(file.buffer).catch(() => null))?.mime;
  if (!["image/jpeg", "image/png"].includes(mime)) falhar(422, "Selecione uma imagem JPEG ou PNG.");
  const key = chave(b.chave),
    legendaInformada = texto(b.legenda, 250);
  let legenda=legendaInformada;
  let categoria = texto(b.categoria || (os.fase === "Rascunho" ? ETR : "Execução"), 80);
  if (b.substituir && os.fase !== "Rascunho")
    falhar(409, "A foto original do recebimento já foi confirmada.");
  if (b.item) {
    const [i] = await db("SELECT id FROM of_item WHERE id=? AND os=?", [natural(b.item), os.id]);
    if (!i) falhar(422, "Item de execução inválido.");
  }
  const digest = hash(file.buffer);
  const [old] = await db("SELECT id,hash,categoria,legenda FROM of_foto WHERE os=? AND chave=?", [os.id, key]);
  if (old) {
    if (old.hash !== digest) falhar(409, "Captura divergente.");
    return { id: old.id, categoria: old.categoria, legenda: old.legenda };
  }
  const vistaSolicitada=b.vistaETR==null||b.vistaETR===""?null:Number(b.vistaETR);
  if(vistaSolicitada!==null&&(!Number.isInteger(vistaSolicitada)||vistaSolicitada<0||vistaSolicitada>=4||b.item||categoria!==ETR))falhar(422,"Vista de recebimento inválida.");
  const complementar=!b.item&&categoria===COMPLEMENTAR_ETR;
  if(complementar){
    legenda=legendaInformada||"Foto complementar do recebimento";
    if(b.substituir){const [anterior]=await db("SELECT categoria,item FROM of_foto WHERE id=? AND os=?",[natural(b.substituir),os.id]);if(!anterior||anterior.categoria!==COMPLEMENTAR_ETR||anterior.item)falhar(422,"Selecione uma foto complementar para substituir.");}
  }
  const entradaETR=!complementar&&!b.item&&(vistaSolicitada!==null||(os.fase==="Rascunho"&&categoria!==ETPM));
  if(entradaETR){
    const fs=await db("SELECT id,legenda,categoria,item FROM of_foto WHERE os=? AND item IS NULL AND categoria=? ORDER BY id",[os.id,ETR]);
    const slots=slotsETR(fs),vista=vistaSolicitada??(b.substituir?slots.findIndex(f=>f&&Number(f.id)===Number(b.substituir)):slots.indexOf(null));
    if(vista>=0){if(slots[vista]&&Number(slots[vista].id)!==Number(b.substituir))falhar(409,"Esta vista já foi cadastrada. Atualize a OS.");if(b.substituir&&Number(slots[vista]?.id)!==Number(b.substituir))falhar(422,"Foto não corresponde à vista selecionada.");categoria=ETR;legenda=VISTAS_ETR[vista];}
    else categoria=COMPLEMENTAR_ETR;
  } else if (categoria === ETPM) {
    if (os.fase !== ETPM || b.item) falhar(422,"Use a etapa ETPM para registrar a máquina finalizada.");
    const [r] = await db("SELECT COUNT(*) n FROM of_foto WHERE os=? AND categoria=?", [os.id, ETPM]);
    if (Number(r.n) >= 2) falhar(409,"As duas fotos pós-manutenção já foram registradas.");
  } else if (b.item && Number(b.item) === Number(os.entrada?.desmontagemId)) {
    const [r] = await db("SELECT COUNT(*) n FROM of_foto WHERE os=? AND item=? AND categoria=?", [os.id, b.item, ETR]);
    categoria = Number(r.n) < 2 ? ETR : "Execução";
  } else if (categoria === ETR) falhar(422,"As evidências de recebimento são registradas na entrada.");
  if (b.substituir) {
    const r = await db("DELETE FROM of_foto WHERE os=? AND id=?", [os.id, natural(b.substituir)]);
    if (!r.affectedRows) falhar(409, "Foto substituída por outra sessão.");
  }
  const r = await db(
    "INSERT INTO of_foto(os,chave,mime,arquivo,legenda,categoria,item,hash,autor) VALUES(?,?,?,?,?,?,?,?,?)",
    [os.id, key, mime, file.buffer, legenda, categoria, os.fase === "Rascunho" ? null : b.item || null, digest, u.id],
  );
  if(entradaETR&&categoria===ETR&&os.entrada){
    const fs=await db("SELECT id,hash,legenda,categoria,item,criado_em FROM of_foto WHERE os=? AND item IS NULL AND categoria=? ORDER BY id",[os.id,ETR]);
    const antigos=new Map((os.entrada.fotos||[]).map(f=>[Number(f.id),f]));
    const fotos=slotsETR(fs).filter(Boolean).map(f=>antigos.get(Number(f.id))||{...f,registradaPosteriormente:true});
    await db("UPDATE of_os SET entrada=? WHERE id=?",[JSON.stringify({...os.entrada,fotos}),os.id]);
  }
  return { id: r.insertId, legenda, categoria };
}



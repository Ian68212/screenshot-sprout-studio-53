import { classificarMaterial } from "./categorias.js";
import { randomUUID, createHash } from "node:crypto";
import { numero, natural, decimal, texto, dia, obter, evento } from "../oficina/base.js";
import {
  Q,
  ok,
  nome,
  qtd,
  validar,
  ficha,
  prever,
  planejar,
  nova,
  cortar,
  disponivel,
  custo,
  aberto,
} from "./plano.js";
import { cadastrar, carregar, salvar, renomearProduto } from "./base.js";
import { materialMovimento, movimentoEpiDireto } from "./estoque-cadastro.js";
import { configurarRoteiro, executarEtapa, validarExecucaoConcluida, registrarRetrabalho, registrarCancelamento } from "./execucao.js";
function fontes(m) {
  if (!m.fontes)
    m.fontes = (m.barra ? m.barras : [m.fisico])
      .filter(Boolean)
      .map((n) => ({ n, origem: "Saldo anterior" }));
  return m.fontes;
}
export function consumir(m, n, corte, serie) {
  const lista = fontes(m),
    usos = [];
  function debitar(j, q) {
    const f = lista[j];
    ok(f && f.n >= q, "Confira os lotes de " + m.nome);
    usos.push({ ...f, n: q });
    f.n -= q;
    if (!f.n) lista.splice(j, 1);
  }
  if (corte)
    ok(!cortar(m.barras, corte, natural(n / corte), undefined, debitar), "Corte indisponível.");
  else if (serie)
    debitar(
      lista.findIndex((f) => f.serie === serie),
      n,
    );
  else
    while (n > 0) {
      const q = Math.min(n, ok(lista[0], "Saldo sem origem").n);
      debitar(0, q);
      n -= q;
    }
  return usos;
}
export function entrada(m, n, valor, origem = { origem: "Devolução" }) {
  const lista = fontes(m);
  if (!m.barra) lista.push({ ...origem, n });
  validar(m, n);
  ok(n > 0 && Number.isSafeInteger(valor) && valor >= 0, "Confira quantidade e custo.");
  if (m.barra) {
    const k = natural(n / m.fator);
    ok(k <= 10000);
    for (let i = 0; i < k; i++) {
      m.barras.push(m.fator);
      lista.push({ ...origem, n: m.fator });
    }
  }
  ok(!m.fisico || m.custo != null, "Informe o custo do saldo existente.");
  m.media = ((m.media ?? m.custo ?? 0) * m.fisico + valor * Q) / (m.fisico + n);
  m.custo = Math.round(m.media);
  m.fisico = validar(m, m.fisico + n);
}
function liberar(s, o, u, agora = new Date().toISOString()) {
  ok(
    !o.prontas && !o.linhas.some((l) => l.usado),
    "Há consumo ou produto concluído. Confira devoluções.",
  );
  for (const sub of Object.values(s.ordens)) if (sub.pai === o.id && aberto(sub)) liberar(s, sub, u, agora);
  for (const c of Object.values(s.compras))
    if (c.ordem === o.id) {
      if (["Cotação", "Em análise", "Revisão"].includes(c.status)) c.status = "Cancelada";
      else if (c.status !== "Recebida") c.rever = true;
    }
  registrarCancelamento(o, u, agora);
  o.status = "Cancelada";
  for (const l of o.linhas) l.reserva = 0;
}
export async function vincularOS(db, os, b, u, orc, aprovar = false) {
  const s = await carregar(db);
  const anterior = Object.values(s.ordens).find((x) => x.os === os.id && aberto(x));
  if (!anterior && !b.planejar) return;
  if (anterior) {
    ok(
      anterior.provisoria || aprovar,
      "A revisão de uma reserva aprovada requer permissão de aprovação.",
    );
    ok(
      ["Aprovado","Recusado"].includes(orc.situacao) || anterior.provisoria,
      "A OS já possui uma versão aprovada. Revise com a aprovação do responsável.",
    );
    liberar(s, anterior, u);
  }
  if (orc.situacao !== "Recusado" && b.planejar) {
    const linhas = [];
    for (const l of b.materiais) {
      const item = natural(l.estoque);
      const [uso] = await db(
        "SELECT id FROM of_movimento WHERE os=? AND estoque=? AND tipo IN ('Entrega','Consumo','Reserva') AND qtd>COALESCE((SELECT SUM(f.qtd) FROM of_movimento f WHERE f.origem=of_movimento.id AND f.tipo IN ('Devolução','Liberar reserva','Entrega','Consumo')),0) LIMIT 1 FOR UPDATE",
        [os.id, item],
      );
      ok(!uso, "Já há reserva ou consumo manual deste material na OS. Confira antes de planejar.");
      if (!s.itens[item]) {
        const { saldoMaterial } = await import("../oficina/materiais.js");
        const r = await saldoMaterial(db, item, true);
        await cadastrar(db, s, { item, embalagem: r.unidade, fator: 1 });
      }
      linhas.push({ item, uso: qtd(l.quantidade), perda: 0, etapa: "Manutenção" });
    }
    ok(linhas.length, "Adicione os materiais do serviço.");
    const o = nova(s, null, 1, { os: os.id, linhas, responsavel: u.nome });
    o.orcamento = orc.id;
    o.provisoria = orc.situacao !== "Aprovado";
    if (o.provisoria) o.validade = dia(b.validade);
  }
  planejar(s);
  await salvar(db, s, u, { chave: b.chave, acao: "Orçamento OS", os: os.id, orcamento: orc.id });
}
async function saidaOS(db, o, m, n, u, b, tipo, origem) {
  const os = await obter(db, o.os, true);
  ok(!["Concluída", "Entregue"].includes(os.fase), "OS encerrada.");
  const r = await db(
    "INSERT INTO of_movimento(os,estoque,item,origem,tipo,qtd,custo,unidade,finalidade,entrega,retirada,executor,autor) VALUES(?,?,NULL,?,?,?,?,?,?,?,?,?,?)",
    [
      o.os,
      m.id,
      origem || null,
      tipo,
      n,
      m.custo,
      m.unidade,
      "Orçamento " + o.orcamento,
      u.nome,
      nome(b.retirada || u.nome),
      u.nome,
      u.id,
    ],
  );
  await evento(
    db,
    o.os,
    "movimento",
    randomUUID(),
    { id: r.insertId, estoque: m.id, tipo, quantidade: decimal(n, 4) },
    u,
  );
  await db("UPDATE of_os SET versao=versao+1 WHERE id=?", [o.os]);
  return r.insertId;
}
export async function operar(db, s, u, b, anexo) {
  const id = Number(b.id),
    o = s.ordens[id],
    m = s.itens[id],
    repor = [];
  const hoje = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  const log = { autor: u.nome, em: new Date().toISOString(), acao: b.acao };
  if (o?.excluida && ["cancelar","excluirOrdem","retirar","devolver","roteiro","etapa","qualidade"].includes(b.acao)) ok(false, "Ordem excluída.");
  switch (b.acao) {
    case "produto": {
      const classe = nome(b.classe);
      ok(["Produto acabado", "Componente"].includes(classe));
      if (b.id != null) {
        ok(m?.fabricar, "Produto não localizado.");
        const descricao = nome(b.nome);
        if (descricao !== m.nome) await renomearProduto(db, m, descricao);
        m.local = texto(b.local, 120);
        if (b.custo !== undefined && b.custo !== "") {
          const valor = numero(b.custo);
          ok(!m.fisico || valor === m.custo, "Não altere o custo de um saldo em estoque.");
          if (m.custo !== valor) m.media = m.custo = valor;
        }
        m.classe = classe;
        classificarMaterial(s,m,b);
      } else {
        const k = await cadastrar(db, s, {
          codigo: b.codigo,
          nome: b.nome,
          local: b.local,
          deposito: b.deposito,
          unidade: "UN",
          fabricar: true,
          inteiro: true,
          fator: 1,
          embalagem: "Unidade",
          custo: b.custo || 0,
        });
        s.itens[k].classe = classe;
        classificarMaterial(s,s.itens[k],b);
      }
      return true;
    }
    case "excluirProduto": {
      ok(m?.fabricar, "Produto não localizado.");
      const usa = (o) => o.produto === id || o.linhas.some((l) => l.item === id);
      ok(
        !m.fisico &&
          !m.externo &&
          !m.bloqueio &&
          !m.lotes?.length &&
          !Object.values(s.ordens).some(usa) &&
          !Object.values(s.previsoes).some((p) => p.ordens.some(usa)) &&
          !Object.values(s.compras).some((c) => c.item === id) &&
          !Object.values(s.series).some((x) => x.item === id) &&
          !Object.values(s.itens).some((x) => x.ficha?.linhas.some((l) => l.item === id)),
        "Este produto possui saldo, ficha de outro produto, previsão ou movimentação vinculada.",
      );
      if (m.ficha) (m.anteriores ??= []).push(m.ficha);
      delete m.ficha;
      m.fabricar = false;
      m.exclusao = { ...log, motivo: nome(b.motivo) };
      return true;
    }
    case "material":
      await cadastrar(db, s, b);
      break;
    case "entrada": {
      const n = validar(
        m,
        (Number(b.caixas) ? natural(b.caixas) : 0) * m.fator + numero(b.avulsas || 0, 4),
      );
      entrada(m, n, numero(b.valor), { origem: nome(b.documento), lote: texto(b.lote) });
      m.lotes ??= [];
      ok(
        !m.lotes.some((x) => x.documento === nome(b.documento)),
        "Entrada já registrada para este material.",
      );
      m.lotes.push({
        ...log,
        n,
        documento: nome(b.documento),
        lote: texto(b.lote),
        fator: m.fator,
      });
      break;
    }
    case "estoqueMovimento": {
      if(await movimentoEpiDireto(db,s,b,u))break;
      const mat=await materialMovimento(db,s,natural(b.id));
      const tipo=b.tipo, ref=nome(b.referencia,140);
      ok(["Entrada","Baixa","Ajuste"].includes(tipo),"Movimento inválido.");
      const quantidade=validar(mat,numero(b.quantidade,4));
      const delta=tipo==="Ajuste"?quantidade-mat.fisico:tipo==="Entrada"?quantidade:-quantidade;
      ok(delta!==0,"Informe uma quantidade diferente do saldo atual.");
      if(delta>0){
        entrada(mat,delta,numero(b.valor),{origem:ref,lote:texto(b.lote)});
      }else{
        const n=-delta,p=disponivel(s)[mat.id];
        ok(p.livre>=n,"Saldo livre insuficiente. As reservas e bloqueios são preservados.");
        const series=Object.values(s.series).filter(x=>x.item===mat.id&&!x.saiu);
        let serie=null,corte=null;
        if(series.length){
          const un=ok(series.find(x=>x.id===Number(b.serie)),"Selecione a unidade de série para a baixa.");
          ok(n===Q&&!un.reservada,"Baixe uma unidade não reservada por vez.");
          serie=un.serie;un.saiu={...log,retirada:u.nome,destino:ref,motivo:"Baixa de estoque"};
        }
        if(mat.barra){
          corte=qtd(b.corte);
          ok(n%corte===0&&!cortar([...p.barras],corte,n/corte),"Comprimento indisponível no saldo livre.");
        }
        consumir(mat,n,corte,serie);
        mat.fisico-=n;
      }
      b.delta=delta;b.saldoApos=mat.fisico;b.referencia=ref;
      break;
    }
    case "gas": {
      ok(m?.origemEvaporador === 3 && m.ficha, "Confira a ficha do cilindro.");
      const f = m.ficha;
      const vazao = numero(b.vazao) / 100,
        minutos = numero(b.minutos) / 100;
      const uso = Math.round(vazao * minutos * Q);
      ok(uso > 0 && uso <= 100000 * Q, "Revise a vazão e o tempo.");
      const gas = f.linhas.filter((l) => s.itens[l.item]?.origemEvaporador === 8);
      ok(gas.length === 1, "Confira a linha de argônio na ficha.");
      (m.anteriores ??= []).push(f);
      m.ficha = {
        ...f,
        ...log,
        rev: f.rev + 1,
        gas: { vazao, minutos },
        linhas: f.linhas.map((l) => (l === gas[0] ? { ...l, uso } : l)),
      };
      break;
    }
    case "ficha": {
      ok(m.fabricar, "Marque o produto para fabricação.");
      const f = ficha(s.itens, id, b);
      if (m.ficha) (m.anteriores ??= []).push(m.ficha);
      m.ficha = { ...f, ...log };
      break;
    }
    case "excluirPrevisao": {
      const p = ok(s.previsoes[id], "Previsão não encontrada.");
      ok(!p.excluida, "Previsão já excluída.");
      ok(!p.op, "Esta previsão já gerou uma ordem de produção. Preserve o vínculo.");
      p.excluida = { ...log, usuario: u.id, motivo: nome(b.motivo) };
      return true;
    }
    case "previsao":
    case "confirmar": {
      const { ordens, compras, op, copia } = prever(s, b);
      if (b.acao === "previsao") {
        s.previsoes[++s.seq] = {
          ...log,
          id: s.seq,
          ordens,
          compras: compras.map((c) => ({ ...c, custoBase: s.itens[c.item].custo })),
        };
        return true;
      }
      ok(
        b.assinatura ===
          createHash("sha256")
            .update(JSON.stringify([ordens, compras]))
            .digest("hex"),
        "A previsão mudou. Recalcule antes de confirmar.",
      );
      if (b.previsao != null) {
        const p = ok(s.previsoes[natural(b.previsao)], "Previsão não encontrada.");
        ok(!p.excluida, "Esta previsão foi excluída. Atualize o painel.");
        ok(!p.op, "Esta previsão já gerou uma ordem. Atualize o painel.");
        ok(p.ordens[0].produto === op.produto, "O produto deve ser o da previsão original.");
        p.op = op.id;
        p.convertida = log;
        op.previsao = p.id;
      }
      s.opGerada = op.id;
      s.seq = copia.seq;
      s.ordens = copia.ordens;
      s.compras = copia.compras;
      break;
    }
    case "excluirOrdem": {
      ok(o && !o.excluida && !o.os && !o.pai, "Exclua pela ordem principal.");
      const motivo = nome(b.motivo);
      // Uma OP concluída pode sair da lista, sem cancelar ou estornar a produção.
      if (o.status === "Concluída") {
        ok(b.tratamento === "arquivar", "Ordens concluídas só podem ser arquivadas, sem estorno.");
        ok(!Object.values(s.ordens).some(x => x.pai === id && aberto(x)), "Há ordens filhas em aberto.");
        o.excluida = { ...log, usuario:u.id, motivo, tratamento:"arquivar", raiz:id };
        b.ordensExcluidas = [id];
        return true;
      }
      ok(["estornar", "manter"].includes(b.tratamento), "Selecione o tratamento dos materiais.");
      const grupo = [], visitados = new Set();
      function visitar(x) {
        ok(!visitados.has(x.id), "Vínculo circular entre ordens.");
        visitados.add(x.id);
        grupo.push(x);
        for (const sub of Object.values(s.ordens)) if (sub.pai === x.id && !sub.excluida) visitar(sub);
      }
      visitar(o);
      ok(grupo.length === 1 || b.vinculadas === "sim", "Confirme a exclusão das ordens vinculadas.");
      for (const x of grupo) {
        ok(!x.os && x.status !== "Concluída" && !x.prontas, "Há ordem vinculada com produto concluído ou OS. Preserve o registro.");
        ok(!Object.values(s.compras).some(c => c.ordem === x.id && !["Cotação", "Em análise", "Revisão", "Cancelada"].includes(c.status)),
          "Há compras vinculadas com compromissos. Confira antes de excluir.");
        ok(!Object.values(s.series).some(z => z.ordem === x.id || z.op === x.id) &&
          !Object.values(s.titulos).some(z => z.ordem === x.id || z.op === x.id) && !x.documento,
          "Há registros de produto acabado ou financeiros vinculados.");
        if (b.tratamento === "estornar") for (const l of x.linhas || []) {
          const pendentes = (l.saidas || []).reduce((a,m) => a + m.n - m.devolvido, 0);
          ok(pendentes === l.usado, "Consumo sem rastreabilidade. Utilize a devolução específica.");
          if (pendentes) ok(!l.corte && !s.itens[l.item]?.barra, "Cortes e barras exigem devolução por retalho.");
        }
      }
      for (const x of grupo) {
        if (b.tratamento === "estornar") for (const l of x.linhas || []) for (const mov of l.saidas || []) {
          const n = mov.n - mov.devolvido;
          if (n > 0) {
            const mat = ok(s.itens[l.item], "Material não encontrado.");
            const v = mov.valor - Math.round(mov.valor * mov.devolvido / mov.n);
            entrada(mat, n, v);
            mat.fontes.pop();
            let falta = n;
            for (const f of [...mov.origens].reverse()) {
              const q = Math.min(falta, f.n - (f.devolvido || 0));
              if (!q) continue;
              mat.fontes.push({ ...f, n:q, devolvido:0 });
              f.devolvido = (f.devolvido || 0) + q;
              falta -= q;
            }
            ok(!falta, "Confira a origem dos materiais.");
            mov.devolvido += n;
            l.usado -= n;
            l.gasto -= v;
            (l.devolucoes ??= []).push({ ...log, n, motivo, origem:"Exclusão OP" });
          }
        }
        for (const c of Object.values(s.compras)) if (c.ordem === x.id && ["Cotação", "Em análise", "Revisão"].includes(c.status)) c.status = "Cancelada";
        registrarCancelamento(x, u, log.em);
        x.status = "Cancelada";
        for (const l of x.linhas) { l.reserva = 0; l.falta = 0; l.coberto = 0; }
        x.excluida = { ...log, usuario:u.id, motivo, tratamento:b.tratamento, raiz:id };
      }
      b.ordensExcluidas = grupo.map(x => x.id);
      break;
    }
    case "cancelar":
      ok(o && !o.os && !o.pai && aberto(o), "Revise pela ordem de origem.");
      liberar(s, o, u, log.em);
      o.motivo = nome(b.motivo);
      break;
    case "retirar": {
      ok(o && aberto(o) && !o.provisoria && !o.prontas, "Ordem indisponível para retirada.");
      ok(Array.isArray(b.linhas) && b.linhas.length && b.linhas.length <= 100);
      for (const x of b.linhas) {
        const l = ok(o.linhas[natural(x.linha) - 1]),
          mat = s.itens[l.item],
          n = validar(mat, qtd(x.quantidade));
        ok(
          n <= l.reserva && mat.custo !== null,
          "Confira a quantidade reservada e o custo de " + mat.nome,
        );
        const origens = consumir(mat, n, l.corte);
        l.usado += n;
        l.reserva -= n;
        mat.fisico -= n;
        const valor = custo(mat, n);
        l.gasto += valor;
        const mov = {
          ...log,
          origens,
          n,
          valor,
          custo: mat.custo,
          retirada: nome(b.retirada),
          devolvido: 0,
        };
        if (o.os) mov.origem = await saidaOS(db, o, mat, n, u, b, "Entrega");
        (l.saidas ??= []).push(mov);
        repor.push(mat.id);
      }
      break;
    }
    case "devolver": {
      ok(o && aberto(o) && !o.prontas);
      const l = ok(o.linhas[natural(b.linha) - 1]),
        mat = s.itens[l.item],
        mov = ok(l.saidas[natural(b.saida) - 1]);
      const n = validar(mat, qtd(b.quantidade));
      ok(
        n <= mov.n - mov.devolvido && !l.corte,
        "Confira a sobra. Cortes são controlados por retalho.",
      );
      const motivo = nome(b.motivo);
      if (o.os) {
        const [row] = await db(
          "SELECT COALESCE(SUM(qtd),0) n FROM of_movimento WHERE origem=? FOR UPDATE",
          [mov.origem],
        );
        ok(Number(row.n) + n <= mov.n, "Movimento já aplicado ou devolvido.");
        await saidaOS(db, o, { ...mat, custo: mov.custo }, n, u, b, "Devolução", mov.origem);
      }
      const v =
        Math.round(mov.valor * ((mov.devolvido + n) / mov.n)) -
        Math.round(mov.valor * (mov.devolvido / mov.n));
      entrada(mat, n, v);
      mat.fontes.pop();
      let falta = n;
      for (const f of [...mov.origens].reverse()) {
        const q = Math.min(falta, f.n - (f.devolvido || 0));
        if (!q) continue;
        mat.fontes.push({ ...f, n: q, devolvido: 0 });
        f.devolvido = (f.devolvido || 0) + q;
        falta -= q;
      }
      ok(!falta);
      mov.devolvido += n;
      l.usado -= n;
      l.gasto -= v;
      if (!b.repor) l.total -= n;
      (l.devolucoes ??= []).push({ ...log, n, motivo });
      break;
    }
    case "roteiro":
      await configurarRoteiro(db, o, b, u, log.em);
      break;
    case "etapa":
      await executarEtapa(db, o, b, u, anexo, log.em);
      break;
    case "qualidade": {
      ok(o && o.produto && ["Em teste", "Parcial"].includes(o.status));
      validarExecucaoConcluida(o);
      ok(o.prontas < o.quantidade, "Todas as unidades desta ordem já foram concluídas.");
      const serie = nome(b.serie, 100).toUpperCase(),
        obs = texto(b.obs, 500);
      ok(!Object.values(s.series).some((x) => x.serie === serie), "Série já registrada.");
      const criterios = o.criterios ?? [o.teste];
      ok(
        criterios.length && Array.isArray(b.respostas) && b.respostas.length === criterios.length,
        "Responda todos os critérios da inspeção.",
      );
      const resultados = criterios.map((criterio, i) => {
        const r = b.respostas[i];
        ok(
          r && r.criterio === criterio && typeof r.conforme === "boolean",
          "Confira o resultado de cada critério.",
        );
        return { criterio, conforme: r.conforme, obs: texto(r.obs, 500) };
      });
      const aprovado = resultados.every((r) => r.conforme);
      ok(b.aprovado === aprovado, "O resultado não corresponde ao checklist.");
      let indice = 0;
      for (const [i, r] of resultados.entries())
        if (b.respostas[i].anexo === true)
          r.arquivo = ok(await anexo("foto", id, indice++), "Anexo não recebido.");
      (o.testes ??= []).push({
        ...log,
        usuario: u.id,
        rev: o.rev,
        serie,
        obs,
        aprovado,
        resultados,
        foto: b.laudo === true ? ok(await anexo("foto", id, indice), "Laudo não recebido.") : null,
      });
      if (!aprovado) {
        o.status = "Retrabalho";
        registrarRetrabalho(o, u, log.em);
        break;
      }
      const horas = numero(b.horas),
        valor =
          Math.round((o.linhas.reduce((a, l) => a + l.gasto, 0) * (o.prontas + 1)) / o.quantidade) -
          Math.round((o.linhas.reduce((a, l) => a + l.gasto, 0) * o.prontas) / o.quantidade) +
          Math.round((horas * o.taxa) / 100) +
          o.indireto;
      entrada(s.itens[o.produto], Q, valor, { origem: "OP-" + id, serie });
      if (o.pai) {
        const pai = s.ordens[o.pai],
          l = pai.linhas[o.indice];
        if (aberto(pai) && l.total - l.usado - l.reserva >= Q) l.reserva += Q;
      }
      const k = ++s.seq;
      s.series[k] = {
        id: k,
        ...log,
        item: o.produto,
        op: id,
        serie,
        valor,
        horas,
        local: nome(b.local),
        reservada: !!o.pedido,
        cliente: o.cliente,
        pedido: o.pedido,
        componente: !!o.pai,
      };
      o.prontas++;
      o.status = o.prontas === o.quantidade ? "Concluída" : "Parcial";
      break;
    }
    case "expedir": {
      const unidade = ok(s.series[id]);
      ok(!unidade.saiu && !unidade.componente, "Unidade indisponível.");
      const mat = s.itens[unidade.item];
      ok(unidade.reservada || disponivel(s)[mat.id].livre >= Q, "Estoque reservado.");
      unidade.saiu = {
        ...log,
        retirada: nome(b.retirada),
        destino: nome(b.destino),
        comprovante: ok(await anexo("comprovante", id), "Anexe o comprovante de retirada."),
      };
      consumir(mat, Q, null, unidade.serie);
      mat.fisico -= Q;
      break;
    }
    default:
      return false;
  }
  planejar(s, { repor });
  return true;
}
// Encerrar reservas sem cancelar compromissos emitidos nem apagar movimentos.
export async function revisarReservas(db, u) {
  const data = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  const candidatas = await db(
    `SELECT r.id FROM ind_registro r LEFT JOIN of_os o ON o.id=JSON_UNQUOTE(JSON_EXTRACT(r.dados,'$.os'))
 WHERE r.grupo='ordens' AND JSON_UNQUOTE(JSON_EXTRACT(r.dados,'$.status')) NOT IN ('Cancelada','Concluída')
 AND (o.excluida_em IS NOT NULL OR o.fase IN ('Concluída','Entregue') OR (JSON_UNQUOTE(JSON_EXTRACT(r.dados,'$.provisoria'))='true' AND JSON_UNQUOTE(JSON_EXTRACT(r.dados,'$.validade'))<?))`,
    [data],
  );
  if (!candidatas.length) return;
  const s = await carregar(db);
  for (const { id } of candidatas) {
    const o = s.ordens[id];
    if (!o || !o.os || !aberto(o)) continue;
    const [os] = await db("SELECT fase,excluida_em FROM of_os WHERE id=? FOR UPDATE", [o.os]);
    if (
      !os?.excluida_em &&
      !["Concluída", "Entregue"].includes(os?.fase) &&
      !(o.provisoria && o.validade < data)
    )
      continue;
    for (const l of o.linhas) l.reserva = 0;
    o.status = o.provisoria || os?.excluida_em ? "Cancelada" : "Concluída";
    for (const c of Object.values(s.compras)) if (c.ordem === o.id) c.rever = true;
  }
  planejar(s);
  await salvar(db, s, u, { chave: randomUUID(), acao: "Liberar reservas OS", ordens: candidatas });
}
export async function avulso(db, os, b, u, fn, { adicionalRmp = false } = {}) {
  const s = await carregar(db);
  const [pai] = b.origem
    ? await db("SELECT estoque,finalidade FROM of_movimento WHERE id=? AND os=?", [
        natural(b.origem),
        os.id,
      ])
    : [];
  const id = Number(pai?.estoque || b.estoque),
    m = s.itens[id];
  if (!m) return fn(db, os, b, u);
  if (b.tipo !== "Instalação" && b.tipo !== "Liberar reserva") {
    ok(!m.barra, "Use o planejamento para cortar barras.");
    validar(m, qtd(b.quantidade));
    ok(
      !(b.tipo === "Devolução" && pai?.finalidade.startsWith("Orçamento ")),
      "Devolva esta sobra na tela de materiais planejados.",
    );
    ok(
      (adicionalRmp && ["Reserva","Entrega"].includes(b.tipo)) || !Object.values(s.ordens).some(
        (o) => aberto(o) && o.os === os.id && o.linhas.some((l) => l.item === id),
      ),
      "Use a retirada do orçamento na tela de materiais planejados.",
    );
  }
  const r = await fn(db, os, b, u);
  const atualizado = await carregar(db);
  const delta = m.fisico - atualizado.itens[id].fisico;
  if (delta) {
    if (delta > 0) consumir(m, delta);
    else fontes(m).push({ origem: "Devolução OS " + os.id, n: -delta });
    atualizado.itens[id].fontes = m.fontes;
  }
  planejar(atualizado, { repor: ["Entrega", "Consumo"].includes(b.tipo) ? [id] : [] });
  await salvar(db, atualizado, u, { chave: b.chave, acao: "Movimento OS", os: os.id, id });
  return r;
}


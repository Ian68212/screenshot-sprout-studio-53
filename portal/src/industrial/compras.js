import { natural, numero, decimal, dia, texto } from "../oficina/base.js";
import { parcelar } from "../oficina/financeiro.js";
import { baseLocal } from "../erp-local.js";
import { prepararBaixa, centavos } from "../erp-baixas.js";
import { inserir } from "./base.js";
import { ok, nome, qtd, validar, escala, planejar, Q, entrega } from "./plano.js";
import { entrada } from "./producao.js";
const br = (d) => dia(d).split("-").reverse().join("/");
const hoje = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
export async function titulos(db, s, lock = false) {
  const base = ok(await baseLocal());
  for (const t of Object.values(s.titulos)) {
    const [r] = await db(
      "SELECT dados,versao FROM rp_erp_registro WHERE id=? AND modulo=?" +
        (lock ? " FOR UPDATE" : ""),
      [t.registro, t.tipo],
    );
    const cols = base.resumo[t.tipo].colunas,
      linha = JSON.parse(r.dados);
    t.pago = centavos(
      linha[cols.indexOf(t.tipo === "contas_pagar" ? "Valor pago" : "Valor recebido")] || "0",
    );
    t.situacao = linha[cols.indexOf("Situação")];
    t.versao = r.versao;
  }
}
export async function comprar(db, s, u, b, anexo, piloto = false) {
  const id = natural(b.id),
    c = s.compras[id],
    m = s.itens[c?.item],
    log = { em: new Date().toISOString(), autor: u.nome, acao: b.acao };
  switch (b.acao) {
    case "definir": {
      ok(c.status === "Cotação" && !c.quantidade);
      ok(!m.barra || natural(b.caixas) <= 10000);
      ok(
        natural(b.caixas) >= m.minimoCompra && natural(b.caixas) % m.multiplo === 0,
        "Confira mínimo e múltiplo de compra.",
      );
      c.quantidade = escala(natural(b.caixas) * c.fator);
      planejar(s);
      break;
    }
    case "proposta": {
      ok(c.quantidade && ["Cotação", "Revisão"].includes(c.status));
      const fornecedor = nome(b.fornecedor),
        cnpj = nome(b.cnpj, 24)
          .replace(/[.\s/-]/g, "")
          .toUpperCase();
      ok(/^[A-Z0-9]{12}\d{2}$/.test(cnpj), "Identificação do fornecedor inválida.");
      const fator = qtd(b.fator),
        preco = ok(numero(b.preco)),
        frete = numero(b.frete || 0),
        extras = numero(b.extras || 0),
        desconto = numero(b.desconto || 0);
      validar(m, fator);
      ok(!m.barra || fator === c.fator, "Compare barras da mesma medida.");
      const caixas = natural(b.caixas),
        quantidade = escala(caixas * fator);
      ok(
        quantidade >= c.quantidade && (!m.barra || caixas <= 10000),
        "A proposta não atende à quantidade solicitada.",
      );
      const total = preco * caixas + frete + extras - desconto;
      ok(Number.isSafeInteger(total) && total > 0);
      const validade = dia(b.validade),
        prevista = dia(b.prevista);
      ok(validade >= hoje() && prevista >= hoje(), "Confira a validade e o prazo de entrega.");
      const slot = natural(b.slot) - 1;
      ok(
        slot < 3 &&
          !c.ofertas.some(
            (p, i) =>
              i !== slot &&
              p &&
              (p.cnpj === cnpj || p.fornecedor.toLowerCase() === fornecedor.toLowerCase()),
          ),
        "Informe três fornecedores diferentes.",
      );
      const anterior=c.ofertas[slot];
      const novoArquivo=await anexo("proposta", id);
      const arquivo=ok(novoArquivo||anterior?.arquivo,"Anexe o orçamento.");
      if(anterior){
        c.historico.push({...log,acao:"proposta_atualizada",slot:slot+1,versao:(anterior.versao||1),anterior:structuredClone(anterior)});
      }
      c.ofertas[slot] = {
        ...log,
        versao:(anterior?.versao||0)+1,
        fornecedor,
        cnpj,
        numero: nome(b.numero),
        fator,
        caixas,
        preco,
        frete,
        extras,
        desconto,
        total,
        quantidade,
        validade,
        prevista,
        forma: nome(b.forma),
        arquivo,
      };
      c.rev++;
      break;
    }
    case "excluirProposta": {
      ok(["Cotação","Revisão"].includes(c.status),"A cotação já foi encaminhada para aprovação.");
      const slot=natural(b.slot)-1;
      ok(slot>=0&&slot<3&&c.ofertas[slot],"Cotação não encontrada.");
      const anterior=structuredClone(c.ofertas[slot]);
      c.historico.push({...log,acao:"proposta_excluida",slot:slot+1,anterior,motivo:String(b.motivo||"").slice(0,500)});
      c.ofertas[slot]=null;
      c.rev++;
      break;
    }
    case "excluirSolicitacaoCompra": {
      ok(c && ["Cotação","Revisão"].includes(c.status)&&!c.pedido&&!c.documento&&!c.recebido,
        "A solicitação já possui pedido, movimentação ou aprovação.");
      c.historico.push({...log,acao:"solicitacao_cancelada",ofertas:structuredClone(c.ofertas),motivo:String(b.motivo||"").slice(0,500)});
      c.status="Cancelada";
      c.rev++;
      break;
    }
    case "enviar": {
      ok(["Cotação", "Revisão"].includes(c.status), "Solicitação não está em cotação.");
      const quantidade=natural(b.quantidadePropostas);
      ok(quantidade>=1 && quantidade<=3,"Selecione de uma a três propostas.");
      const validas=c.ofertas.map((p,i)=>p?.arquivo && p.validade>=hoje()?i:null).filter(i=>i!==null);
      ok(validas.length>=quantidade,"Cadastre a quantidade selecionada de propostas válidas, com anexos e dentro do prazo.");
      const selecionadas=validas.slice(0,quantidade);
      ok(selecionadas.length===quantidade,"Quantidade de propostas incompatível.");
      c.status = "Em análise";
      c.propostasEnviadas=selecionadas;
      c.historico.push({ ...log, rev: c.rev, ofertas: structuredClone(c.ofertas), propostasEnviadas:[...selecionadas] });
      break;
    }
    case "decidir": {
      ok(c.status === "Em análise" && c.rev === b.rev);
      ok(["Aprovada", "Revisão", "Recusada"].includes(b.decisao));
      if (b.decisao === "Aprovada") {
        c.escolha = natural(b.escolha) - 1;
        ok((c.propostasEnviadas||[0,1,2]).includes(c.escolha),"Selecione uma proposta enviada para aprovação.");
        const p = ok(entrega(c));
        ok(p.validade >= hoje(), "Proposta vencida. Peça revisão.");
        c.quantidade = p.quantidade;
        c.fator = p.fator;
      }
      c.status = b.decisao;
      c.historico.push({
        ...log,
        rev: c.rev,
        decisao: c.status,
        escolha: c.escolha,
        motivo: nome(b.motivo, 500),
      });
      break;
    }
    case "revisar": {
      ok(["Aprovada", "Recusada"].includes(c.status));
      c.status = "Revisão";
      delete c.escolha;
      c.rev++;
      c.historico.push({ ...log, motivo: nome(b.motivo) });
      break;
    }
    case "pedido": {
      ok(
        c.status === "Aprovada" && entrega(c).validade >= hoje() && !c.rever,
        "Reveja a compra e sua validade.",
      );
      c.pedido = ++s.seq;
      c.status = "A receber";
      c.historico.push({ ...log, pedido: c.pedido, obs: nome(b.obs) });
      break;
    }
    case "receber": {
      ok(["A receber", "Parcial"].includes(c.status));
      const n = natural(b.caixas) * c.fator,
        documento = nome(b.documento),
        conferencia = nome(b.conferencia);
      ok(!c.historico.some((h) => h.conferencia === conferencia), "Conferência já registrada.");
      ok(n <= c.quantidade - c.recebido, "Quantidade maior que a pendente.");
      const valor = entrega(c).total;
      entrada(
        m,
        n,
        Math.round((valor * (c.recebido + n)) / c.quantidade) -
          Math.round((valor * c.recebido) / c.quantidade),
        { origem: "SC-" + id + " • PC-" + c.pedido + " • " + documento, lote: texto(b.lote) },
      );
      c.recebido += n;
      c.status = c.recebido === c.quantidade ? "Recebida" : "Parcial";
      c.historico.push({
        ...log,
        documento,
        conferencia,
        lote: texto(b.lote),
        obs: texto(b.obs, 500),
        quantidade: n,
        arquivo: await anexo("recebimento", id),
      });
      break;
    }
    case "pagar":
    case "faturar": {
      const pagar = b.acao === "pagar",
        tipo = pagar ? "contas_pagar" : "contas_receber",
        o = s.ordens[id];
      const referencia = pagar ? c : o;
      ok(
        pagar ? c?.status === "Recebida" : o?.produto && !o.pai && o.prontas === o.quantidade,
        "Aguarde a conclusão.",
      );
      ok(!referencia.documento, "Documento já lançado.");
      const pessoa = pagar ? entrega(c).fornecedor : nome(o.cliente || b.cliente),
        numeroDoc = nome(b.numero, 120),
        forma = nome(b.forma),
        data = dia(b.data),
        total = pagar ? entrega(c).total : ok(numero(b.valor));
      const lista = parcelar(
        total,
        nome(b.vencimentos, 1500)
          .split(";")
          .map((x) => ({ data: x.trim() })),
      );
      const arquivo = ok(await anexo("documento_" + tipo, id), "Anexe o documento conferido.");
      if (!piloto)
        await db("INSERT INTO ind_documento(tipo,pessoa,numero,origem) VALUES(?,?,?,?)", [
          tipo,
          pessoa,
          numeroDoc,
          id,
        ]);
      referencia.documento = { ...log, numero: numeroDoc, pessoa, forma, arquivo, total, data };
      for (const [i, parte] of lista.entries()) {
        const numeroParcela = numeroDoc + "/" + (i + 1);
        const dados = {
          [pagar ? "Fornecedor" : "Cliente"]: pessoa,
          "Data emissão": br(data),
          "Data vencimento": br(parte.data),
          "Valor documento": decimal(parte.valor),
          [pagar ? "Valor pago" : "Valor recebido"]: "0,00",
          Situação: "aberto",
          "Número documento": numeroParcela,
          Histórico: (pagar ? "PC " + c.pedido : "OP " + id) + " · " + numeroDoc,
          "Forma pagamento": forma,
        };
        const registro = piloto ? ++s.seq : await inserir(db, tipo, dados);
        s.titulos[registro] = {
          ...(piloto ? { pago: 0, versao: 1, situacao: "Aberto" } : {}),
          id: registro,
          registro,
          tipo,
          pessoa,
          origem: id,
          numero: numeroParcela,
          data: parte.data,
          total: parte.valor,
          arquivo,
        };
      }
      break;
    }
    case "baixa": {
      const t = ok(s.titulos[id]),
        tipo = t.tipo,
        base = await baseLocal();
      const [r] = await db(
        "SELECT dados,versao FROM rp_erp_registro WHERE id=? AND modulo=? FOR UPDATE",
        [id, tipo],
      );
      ok(r.versao === b.rev, "Saldo desatualizado.");
      const v = ok(
        prepararBaixa(
          tipo,
          base.resumo[tipo].colunas,
          JSON.parse(r.dados),
          decimal(numero(b.valor)),
          b.data,
          b.conta,
          base.resumo.caixa_bancos.colunas,
        ),
        "Confira conta, data e saldo.",
      );
      await db("INSERT INTO rp_erp_registro(modulo,dados,operacao) VALUES('caixa_bancos',?,?)", [
        JSON.stringify(v.caixa),
        b.chave,
      ]);
      await db("UPDATE rp_erp_registro SET dados=?,versao=versao+1 WHERE id=?", [
        JSON.stringify(v.dados),
        id,
      ]);
      (t.baixas ??= []).push({
        ...log,
        conta: b.conta,
        valor: b.valor,
        data: b.data,
        arquivo: await anexo("baixa_" + tipo, id),
      });
      break;
    }
    default:
      ok(false, "Ação desconhecida.");
  }
  planejar(s);
}

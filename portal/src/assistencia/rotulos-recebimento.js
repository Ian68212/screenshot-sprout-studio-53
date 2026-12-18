import { rgb, StandardFonts, pushGraphicsState, popGraphicsState, concatTransformationMatrix } from "pdf-lib";

const branco = rgb(1, 1, 1);
const azul = rgb(.035, .135, .22);
const tinta = rgb(.065, .105, .14);
const laranja = rgb(.765, .29, .01);
const laranjaMarca = rgb(.86, .32, .015);

// A matriz conserva a fotografia e os ícones industriais. Toda a tipografia é visível e vetorial.
export async function rotulosRecebimento(pdf, pagina, normal, negrito, quadros, fotos, email, whatsapp, ordem) {
  const sx = pagina.getWidth() / 1055, sy = pagina.getHeight() / 1491;
  const y = topo => pagina.getHeight() - topo * sy;
  const [italico, tituloItalico] = await Promise.all([
    pdf.embedFont(StandardFonts.HelveticaOblique), pdf.embedFont(StandardFonts.HelveticaBoldOblique)
  ]);

  // Os limites em pixels do modelo servem apenas como unidade de diagramação.
  // Cada palavra é desenhada a partir dos contornos da fonte, em pontos do PDF.
  function texto(valor, esquerda, base, tamanho, largura, fonte = normal, cor = tinta, centro = false) {
    const escala = Math.min(1, largura / fonte.widthOfTextAtSize(valor, tamanho));
    const horizontal = Math.max(.86, escala);
    const corpo = tamanho * escala / horizontal;
    const w = horizontal * fonte.widthOfTextAtSize(valor, corpo);
    const x = esquerda + (centro ? (largura - w) / 2 : 0);
    pagina.pushOperators(pushGraphicsState(), concatTransformationMatrix(horizontal, 0, 0, 1, x * sx, 0));
    pagina.drawText(valor, { x: 0, y: y(base), font: fonte, size: corpo * sx, color: cor });
    pagina.pushOperators(popGraphicsState());
    return w;
  }
  function faixa(esquerda, topo, w, h, r, cor) {
    const d = `M ${r} 0 H ${w-r} Q ${w} 0 ${w} ${r} V ${h-r} Q ${w} ${h} ${w-r} ${h} H ${r} Q 0 ${h} 0 ${h-r} V ${r} Q 0 0 ${r} 0 Z`;
    pagina.drawSvgPath(d, { x: esquerda * sx, y: y(topo), scale: sx, color: cor });
  }

  texto(ordem ? "Ordem de Serviço" : "Assistência Técnica", 535, 59, 35, 307, negrito, branco);
  texto(ordem ? "RELATÓRIO DO EQUIPAMENTO" : "LAUDO TÉCNICO DE RECEBIMENTO", 535, 87, 19.5, 311, normal, branco);
  const principal = ordem ? "Ordem de Serviço – " : "Laudo de Recebimento – ";
  const destaque = ordem ? "RELATÓRIO" : "PRÉVIA";
  const tamanhoTitulo = Math.min(44, 664 / tituloItalico.widthOfTextAtSize(principal + destaque, 1));
  const w = texto(principal, 79, 180, tamanhoTitulo, 666, tituloItalico, azul);
  texto(destaque, 79 + w, 180, tamanhoTitulo, 666 - w, tituloItalico, laranjaMarca);
  texto(ordem ? "Acompanhamento do equipamento e dos serviços da ordem." : "Registro preliminar de entrada do equipamento para análise técnica.", 79, 211, 22, 688, italico);

  texto("Nº DO PROTOCOLO", 145, 273, 18, 254, negrito, branco);
  texto(ordem && !ordem.compartilhado ? "Consulta interna" : "Acesse o QR Code", 549, 278, 16, 141, normal, branco);
  texto("para visualizar", 549, 297, 16, 141, normal, branco);
  texto("este laudo.", 549, 316, 16, 141, normal, branco);
  texto(ordem ? "ETAPA DA ORDEM" : "STATUS DO CHAMADO", 785, 273, 18, 222, negrito, branco, true);
  faixa(735, 283, 277, 45, 9, laranja);
  texto(ordem ? ordem.status : "EM ANÁLISE", 735, 316, 32, 277, negrito, branco, true);

  pagina.drawSvgPath("M 13 0 H 726 Q 742 0 737 13 L 728 35 H 0 V 14 Q 0 0 13 0 Z",
    { x: 27 * sx, y: y(1093), scale: sx, color: laranja });
  const secoes = [
    [ordem ? "1. ORIGEM DO EQUIPAMENTO" : "1. DADOS DO CLIENTE", 89, 382, 411],
    ["2. DADOS DO EQUIPAMENTO", 602, 382, 411],
    [ordem ? "4. REGISTRO FOTOGRÁFICO – EVIDÊNCIA TÉCNICA DE RECEBIMENTO (ETR)" : "4. REGISTRO FOTOGRÁFICO – CONDIÇÃO DE RECEBIMENTO", 103, 668, 805],
    [ordem ? "5. ANDAMENTO DA ORDEM" : "5. CONDIÇÃO DO EQUIPAMENTO NO RECEBIMENTO", 95, 922, 413],
    ["6. PRÓXIMOS PASSOS", 622, 922, 389],
    [ordem ? "CONCLUSÃO DA ORDEM DE SERVIÇO" : "INFORMATIVO – PRÉVIA DE RECEBIMENTO", 115, 1118, 616]
  ];
  for (const [s, l, b, limite] of secoes) if (!ordem?.comFinais || b<900) texto(s, l, b, 21, limite, negrito, branco);
  const inicio = texto(ordem ? "3. CONDIÇÃO NA CHEGADA" : "3. DESCRIÇÃO DO CHAMADO", 102, 569, 20.5, 320, negrito, branco);
  if (!ordem) texto("(Conforme relato do cliente)", 110 + inicio, 569, 16.2, 564 - inicio, normal, branco);
  for (const [s,l,b,limite] of [
    ...(!ordem?.identificacao ? [["Empresa:",57,418,112], ["CNPJ / CPF:",57,449,113], ["Telefone / WhatsApp:",57,480,193], ["E-mail:",57,510,69],
    ["Nº de série:",594,418,147], ["Modelo:",594,443,147], [ordem ? "Plaqueta:" : "Data da compra:",594,467,147],
    ["Garantia:",594,491,147], [ordem ? "Unidade:" : "Local de instalação:",594,517,148]] : []),
    ["Chegada:",781,569,82], [ordem ? "Atualizado:" : "Envio:",781,605,80],
    ...(ordem?.comFinais ? [] : ordem ? [["Etapa:",58,954,155], ["Plaqueta:",58,980,155], ["Unidade:",58,1006,155],
      ["Recebimento:",58,1032,155], ["Atualização:",58,1058,155]] :
      [["Estado geral:",58,954,155], ["Embalagem:",58,980,155], ["Avarias:",58,1006,155],
      ["Acessórios:",58,1032,155], ["Conferência:",58,1058,155]])
  ]) texto(s,l,b,18,limite,negrito);

  for (const [i,[l,r]] of quadros.entries()) {
    if (!fotos[i]) texto(ordem ? "Aguardando foto" : "Sem foto anexada", l + 7, 806, 18, r - l - 14, normal, azul, true);
  }

  const passos = [
    "Análise técnica completa (desmontagem e inspeção);",
    "Diagnóstico detalhado da causa da falha;",
    "Definição dos itens necessários (peças e serviços);",
    "Elaboração do laudo técnico final com orçamento (se aplicável);",
    "Envio da aprovação para execução do serviço."
  ];
  if (!ordem) passos.forEach((s, i) => {
    const topo = 936 + i * 25.5;
    faixa(562, topo, 44, 21.5, 10, laranja);
    texto(String(i+1), 562, topo + 16, 16, 44, negrito, branco, true);
    texto(s, 618, topo + 16, 15.5, 398);
  });

  const informativo = [
    [1151,"O equipamento foi recebido em nossa assistência técnica"],
    [1169,"na data e horário informados, conforme o registro fotográfico"],
    [1187,"e as condições descritas neste laudo."],
    [1206,"O equipamento passará por uma análise técnica mais precisa,"],
    [1224,"com desmontagem, inspeção dos componentes e diagnóstico"],
    [1242,"completo."],
    [1261,"O laudo técnico final, com a causa da falha, serviços necessários"],
    [1279,"e orçamento (quando aplicável), será enviado em breve."]
  ];
  if (!ordem) for (const [base, s] of informativo) texto(s,215,base,15.5,459);
  pagina.drawCircle({ x: 67*sx, y:y(1112), size:23*sx, color:laranja, borderColor:branco, borderWidth:1.7*sx });
  if (!ordem?.comFinais) texto("i",45,1124,34,44,negrito,branco,true);
  texto("Visualizar e baixar o laudo", 124, 1345, 21, 438, negrito);
  texto(email, 176, 1449, 22, 310, normal, branco);
  texto(whatsapp, 625, 1449, 22, 211, normal, branco);
}

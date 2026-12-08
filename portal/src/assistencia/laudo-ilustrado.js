import path from "node:path";
import { readFile } from "node:fs/promises";
import { PDFDocument, PDFName, PDFString, StandardFonts, rgb } from "pdf-lib";
import QRCode from "qrcode";
import { arquivo } from "./repositorio.js";

const A4 = [595.28, 841.89];
const margem = 32;
const direita = A4[0] - margem;
const largura = direita - margem;
const intervalo = 22;
const coluna = (largura - intervalo) / 2;
const segunda = margem + coluna + intervalo;
const topoRodape = 757;
const azul = rgb(0.045, 0.15, 0.245);
const texto = rgb(0.085, 0.13, 0.17);
const cinza = rgb(0.29, 0.35, 0.40);
const linha = rgb(0.80, 0.84, 0.86);
const fundo = rgb(0.95, 0.965, 0.972);
const branco = rgb(1, 1, 1);
const laranja = rgb(0.91, 0.36, 0.05);
const contato = "contato@rodrinoxpro.com.br";

function dataHora(valor) {
  if (!valor) return "";
  const data = new Date(valor);
  return Number.isNaN(data.getTime()) ? "" : data.toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short"
  });
}

function dataCompra(valor) {
  const partes = /^(\d{4})-(\d{2})-(\d{2})/.exec(valor || "");
  return partes ? [partes[3], partes[2], partes[1]].join("/") : valor;
}

function quebrarLinhas(valor, fonte, tamanho, limite) {
  const cabe = trecho => fonte.widthOfTextAtSize(trecho, tamanho) <= limite;
  const resultado = [];
  for (const paragrafo of valor.split("\n")) {
    let atual = "";
    for (const palavra of paragrafo.trim().split(/\s+/).filter(Boolean)) {
      const trecho = atual ? atual + " " + palavra : palavra;
      if (cabe(trecho)) {
        atual = trecho;
        continue;
      }
      if (atual) resultado.push(atual);
      atual = "";
      for (const letra of palavra) {
        if (atual && !cabe(atual + letra)) {
          resultado.push(atual);
          atual = "";
        }
        atual += letra;
      }
    }
    resultado.push(atual);
  }
  return resultado;
}

export async function laudoIlustrado(id, reg, publicDir, linkCliente, carregarFoto = arquivo) {
  const d = reg.dados;
  const c = d.cabecalho;
  const fotos = (d.fotos || []).filter(Boolean);
  const previa = reg.tipo === "recebimento";
  const titulo = previa ? "Laudo de recebimento" : "Laudo técnico final";
  const emissao = dataHora(reg.criado_em);
  const destino = linkCliente || "https://rodrinoxpro.com.br/colaborador/assistencia-tecnica" +
    (id ? "?chamado=" + encodeURIComponent(id) : "");
  const pdf = await PDFDocument.create();
  const normal = await pdf.embedFont(StandardFonts.Helvetica);
  const negrito = await pdf.embedFont(StandardFonts.HelveticaBold);
  const caracteres = new Set(normal.getCharacterSet());
  const limpar = v => Array.from(String(v ?? "").replace(/\r\n?/g, "\n").replace(/\t/g, " "))
    .map(ch => ch === "\n" || caracteres.has(ch.codePointAt(0)) ? ch : " ").join("").trim();
  const logo = await pdf.embedPng(await readFile(path.join(publicDir, "assistencia", "logo-oficial-laudos.png")));
  const qr = await pdf.embedPng(await QRCode.toBuffer(destino, { width: 360, margin: 4, errorCorrectionLevel: "M" }));
  pdf.setTitle((previa ? titulo + " – Prévia" : titulo) + " | " + c.protocolo);
  pdf.setAuthor("Rodrinox Pro");
  pdf.setCreationDate(new Date(reg.criado_em));
  pdf.setModificationDate(new Date(reg.criado_em));

  let pagina = pdf.addPage(A4);
  const complementos = [];
  function escrever(valor, x, topo, tamanho = 10, fonte = normal, cor = texto) {
    pagina.drawText(limpar(valor), { x, y: A4[1] - topo - tamanho * 0.79, size: tamanho, font: fonte, color: cor });
  }
  function alinharDireita(valor, fim, topo, tamanho, fonte, cor) {
    escrever(valor, fim - fonte.widthOfTextAtSize(limpar(valor), tamanho), topo, tamanho, fonte, cor);
  }
  function retangulo(x, topo, w, h, cor) {
    pagina.drawRectangle({ x, y: A4[1] - topo - h, width: w, height: h, color: cor });
  }
  function filete(x, fim, topo) { retangulo(x, topo, fim - x, 0.6, linha); }
  function imagem(img, x, topo, w, h) {
    const tamanho = img.scaleToFit(w, h);
    pagina.drawImage(img, { x: x + (w - tamanho.width) / 2,
      y: A4[1] - topo - (h + tamanho.height) / 2, ...tamanho });
  }

  // A prévia preserva a área das fotos. Conteúdos extensos seguem na íntegra no complemento identificado.
  function bloco(campo, valor, x, topo, w, maxLinhas, tamanho = 10, fonte = normal, cor = texto) {
    const conteudo = limpar(valor);
    if (!conteudo) return topo;
    let linhas = quebrarLinhas(conteudo, fonte, tamanho, w);
    if (linhas.length > maxLinhas) {
      const numero = complementos.push([campo, conteudo]);
      const marcador = "[" + numero + "]";
      linhas = linhas.slice(0, maxLinhas);
      const indice = maxLinhas - 1;
      let trecho = linhas[indice];
      while (trecho && fonte.widthOfTextAtSize(trecho + "… " + marcador, tamanho) > w) {
        trecho = trecho.slice(0, -1).trimEnd();
      }
      linhas[indice] = trecho + "… " + marcador;
    }
    const passo = tamanho * 1.30;
    linhas.forEach((l, i) => escrever(l, x, topo + i * passo, tamanho, fonte, cor));
    return topo + linhas.length * passo;
  }

  function campos(itens, x, topo, w) {
    const presentes = itens.filter(([, valor]) => limpar(valor));
    const separacao = Math.max(0, ...presentes.map(([nome]) => normal.widthOfTextAtSize(nome, 8.8))) + 11;
    for (const [nome, valor] of presentes) {
      escrever(nome, x, topo + 0.5, 8.8, normal, cinza);
      bloco(nome, valor, x + separacao, topo, w - separacao, 1, 9.4);
      topo += 16;
    }
    return topo;
  }

  function cabecalho() {
    retangulo(margem, 25, 133, 43, azul);
    imagem(logo, margem + 10, 29, 113, 35);
    alinharDireita("Assistência Técnica", direita, 29, 13, negrito, azul);
    alinharDireita("Protocolo  " + c.protocolo, direita, 50, 10, normal, cinza);
    filete(margem, direita, 80);
    retangulo(margem, 79.5, 31, 1.6, laranja);
  }

  function rodape(indice, total) {
    filete(margem, direita, topoRodape);
    retangulo(margem, 769, 86, 29, azul);
    imagem(logo, margem + 5, 771, 76, 25);
    escrever(contato, margem, 805, 9, normal, azul);

    const x = 228;
    escrever(reg.numero || c.protocolo, x, 776, 10, negrito, azul);
    escrever("Revisão " + (d.revisao || 1) + "   ·   Página " + indice + " de " + total, x, 793, 8.6, normal, cinza);
    if (indice === 1 && total > 1) escrever("Complementos na página 2.", x, 806, 8, normal, cinza);
    const legenda = linkCliente ? "Visualizar laudo" : "Consulta interna";
    alinharDireita(legenda, direita - 61, 787, 9, negrito, azul);
    imagem(qr, direita - 56, 762, 56, 56);
    const inicio = direita - 65 - negrito.widthOfTextAtSize(legenda, 9);
    pagina.node.set(PDFName.of("Annots"), pdf.context.obj([pdf.context.register(pdf.context.obj({
      Type: "Annot", Subtype: "Link", Rect: [inicio, A4[1] - 819, direita, A4[1] - 762],
      Border: [0, 0, 0], A: { Type: "Action", S: "URI", URI: PDFString.of(destino) }
    }))]));
  }

  cabecalho();
  escrever(titulo, margem, 98, 27, negrito, azul);
  escrever(previa ? "Prévia de entrada   ·   " + emissao : "Emitido em " + emissao,
    margem, 135, 10.5, normal, cinza);
  alinharDireita(previa ? "Situação no recebimento" : "Etapa na emissão", direita, 105, 8.8, normal, cinza);
  alinharDireita(previa ? "Recebido para análise" : c.etapaEmissao || "Laudo final emitido",
    direita, 121, 10.8, negrito, azul);

  escrever("Cliente", margem, 166, 13, negrito, azul);
  escrever("Equipamento", segunda, 166, 13, negrito, azul);
  const clienteFim = campos([["Empresa", c.empresa || "Não informada"], ["CNPJ / CPF", c.documento],
    ["Telefone", c.telefone], ["E-mail", c.email]], margem, 188, coluna);
  const equipamentoFim = campos([["Modelo", c.modelo || "Não informado"], ["Nº de série", c.serie || "Pendente"],
    ["Compra", dataCompra(c.compra)], ["Garantia", c.garantia], ["Instalação", c.local]], segunda, 188, coluna);
  let y = Math.max(clienteFim, equipamentoFim) + 6;
  filete(margem, direita, y);
  escrever("Relato do cliente", margem, y + 13, 13, negrito, azul);
  y = bloco("Relato do cliente", c.problema || "Sem relato registrado.", margem, y + 34, largura, 3) + 12;

  if (previa) {
    escrever("Condição na chegada", margem, y, 13, negrito, azul);
    const fimCondicao = campos([["Estado físico", d.estado], ["Embalagem", d.embalagem], ["Avarias", d.avarias],
      ["Acessórios", d.acessorios], ["Conferência", d.check], ["Transporte", d.transportadora],
      ["Entregue por", d.entregador]], margem, y + 23, coluna);
    retangulo(segunda, y, coluna, 101, fundo);
    retangulo(segunda, y, 2, 101, azul);
    escrever("Próxima etapa", segunda + 13, y + 12, 9, negrito, cinza);
    escrever("Diagnóstico técnico", segunda + 13, y + 31, 13, negrito, azul);
    bloco("Próxima etapa", "Esta prévia registra as condições de chegada. A equipe avaliará a causa da falha e, se necessário, enviará um orçamento para aprovação.",
      segunda + 13, y + 50, coluna - 26, 4, 9.2);
    y = Math.max(fimCondicao, y + 101) + 12;
    const itens = (d.checklist || []).filter(i => i.resultado !== "Não verificado" || i.obs || i.foto);
    const notas = [d.observacoes, ...itens.map(item => {
      const indiceFoto = fotos.findIndex(idFoto => String(idFoto) === String(item.foto));
      const referencia = indiceFoto >= 0 ? "Foto " + String(indiceFoto + 1).padStart(2, "0") : "Anexo #" + item.foto;
      return [item.item, item.resultado, item.obs, item.foto ? referencia : ""].filter(Boolean).join(" · ");
    })].filter(Boolean);
    if (notas.length) {
      escrever("Observações da conferência", margem, y, 10, negrito, azul);
      const inicioNotas = y + 16;
      // Reserva espaço para o título da galeria, as legendas e ao menos 92 pontos de imagem.
      const reservaGaleria = fotos.length ? 181 : 73;
      const linhasDisponiveis = Math.max(3, Math.floor((topoRodape - inicioNotas - reservaGaleria) / (9.5 * 1.30)));
      y = bloco("Observações da conferência", notas.join("\n"), margem, inicioNotas, largura, linhasDisponiveis, 9.5) + 11;
    }
  } else {
    escrever("Diagnóstico", margem, y, 13, negrito, azul);
    escrever("Intervenção e testes", segunda, y, 13, negrito, azul);
    const diagnosticoFim = bloco("Diagnóstico", d.diagnostico, margem, y + 22, coluna, 4);
    const acoes = [["OS", d.os], ["Serviços", d.servicos], ["Peças", d.pecas], ["Testes", d.testes]];
    const acoesFim = bloco("Intervenção e testes", acoes.filter(([, v]) => v).map(([k, v]) => k + " · " + v).join("\n"),
      segunda, y + 22, coluna, 5, 9.6);
    y = Math.max(diagnosticoFim, acoesFim) + 10;
    retangulo(margem, y, 2, 44, azul);
    escrever("Conclusão técnica", margem + 11, y, 12.5, negrito, azul);
    y = bloco("Conclusão técnica", d.parecer, margem + 11, y + 20, largura - 11, 3) + 7;
    if (d.orientacoes) {
      y = bloco("Orientações", "Orientações · " + d.orientacoes, margem + 11, y, largura - 11, 2, 9.5, normal, cinza) + 5;
    }
    const origem = [c.abertura ? "Abertura em " + dataHora(c.abertura) : "", c.origem ? "Origem · " + c.origem : ""].filter(Boolean);
    if (origem.length) y = bloco("Abertura do chamado", origem.join("     /     "), margem, y + 6, largura, 1, 9, normal, cinza) + 5;
  }

  filete(margem, direita, y);
  escrever("Registro fotográfico", margem, y + 13, 13, negrito, azul);
  if (fotos.length) {
    alinharDireita(fotos.length === 1 ? "1 fotografia" : fotos.length + " fotografias", direita, y + 16, 9, normal, cinza);
    const topo = y + 37;
    const livre = topoRodape - 9 - topo;
    const linhasFotos = fotos.length === 4 && livre >= 218 ? 2 : 1;
    const porLinha = Math.ceil(fotos.length / linhasFotos);
    const entreFotos = 10;
    const w = (largura - (porLinha - 1) * entreFotos) / porLinha;
    const alturaCelula = Math.min((livre - (linhasFotos - 1) * 9) / linhasFotos, 190);
    const h = alturaCelula - 32;
    for (const [i, fid] of fotos.entries()) {
      const anexo = await carregarFoto(id, fid);
      const foto = anexo.mime === "image/png" ? await pdf.embedPng(anexo.buffer) : await pdf.embedJpg(Uint8Array.from(anexo.buffer));
      const x = margem + (i % porLinha) * (w + entreFotos);
      const t = topo + Math.floor(i / porLinha) * (alturaCelula + 9);
      retangulo(x, t, w, h, fundo);
      imagem(foto, x, t, w, h);
      const categoria = limpar(d.fotoCategorias?.[fid] || anexo.categoria) || "Fotografia";
      const legenda = limpar(d.fotoLegendas?.[fid] || anexo.legenda);
      const numero = String(i + 1).padStart(2, "0");
      escrever(numero, x, t + h + 6, 8.5, negrito, cinza);
      bloco("Categoria da foto " + numero, categoria, x + 17, t + h + 5, w - 17, 1, 9, negrito, azul);
      if (legenda && legenda.toLocaleLowerCase("pt-BR") !== categoria.toLocaleLowerCase("pt-BR")) {
        bloco("Legenda da foto " + numero, legenda, x + 17, t + h + 18, w - 17, 1, 8.6, normal, cinza);
      }
    }
  } else {
    escrever("Nenhuma fotografia anexada a esta emissão.", margem, y + 37, 10, normal, cinza);
  }

  function novaPaginaComplementar() {
    pagina = pdf.addPage(A4);
    cabecalho();
    escrever("Informações complementares", margem, 100, 23, negrito, azul);
    escrever(titulo, margem, 133, 10, normal, cinza);
    return 166;
  }
  if (complementos.length) {
    let posicao = novaPaginaComplementar();
    for (const [i, [campo, conteudo]] of complementos.entries()) {
      if (posicao > topoRodape - 48) posicao = novaPaginaComplementar();
      escrever("[" + (i + 1) + "]  " + campo, margem, posicao, 11, negrito, azul);
      posicao += 19;
      for (const trecho of quebrarLinhas(conteudo, normal, 10, largura)) {
        if (posicao > topoRodape - 21) posicao = novaPaginaComplementar();
        escrever(trecho, margem, posicao, 10);
        posicao += 14;
      }
      posicao += 14;
    }
  }
  const paginas = pdf.getPages();
  paginas.forEach((p, i) => { pagina = p; rodape(i + 1, paginas.length); });
  return Buffer.from(await pdf.save());
}

export function modeloLaudo(tipo,publicDir){
 const previa=tipo==="recebimento",reg={tipo,numero:"LT-MODELO",autor:"Equipe técnica",criado_em:"2026-01-15T13:00:00Z",
  dados:{cabecalho:{protocolo:"MODELO",empresa:"Empresa de exemplo",solicitante:"Solicitante de exemplo",modelo:"Máquina de sorvete",serie:"SÉRIE-EXEMPLO",problema:"Equipamento apresenta ruído durante a operação.",origem:"Portal",abertura:"2026-01-15T12:00:00Z",etapaEmissao:previa?"Equipamento recebido":"Concluído"},
   embalagem:"Embalagem íntegra",estado:"Recebido para análise",avarias:"Marcas de uso",acessorios:"Kit de acessórios",check:"Conforme",transportadora:"Transporte do cliente",
   diagnostico:"A inspeção identificou desgaste no conjunto de vedação.",servicos:"Substituição da vedação e higienização do conjunto.",testes:"Teste de funcionamento concluído.",parecer:"Equipamento liberado após os testes.",orientacoes:"Seguir o plano de manutenção do fabricante.",
   revisao:1,fotos:[1,2,3,4],fotoCategorias:{1:"Visão geral",2:"Placa de identificação",3:"Detalhe do componente",4:"Painel do equipamento"},
   fotoLegendas:{1:"Equipamento completo",2:"Modelo e número de série",3:"Ponto de inspeção",4:"Registro do painel"}}};
 return laudoIlustrado(null,reg,publicDir,null,async(_id,f)=>({mime:"image/jpeg",buffer:await readFile(path.join(publicDir,"assistencia","guia-"+f+".jpg"))}));
}

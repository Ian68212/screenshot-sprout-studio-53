import { randomUUID } from "node:crypto";
import { fileTypeFromBuffer } from "file-type";
import { prepararComplementosContato } from "../bling-contact-extra.js";
import { camposCliente, controlados, limite } from "../../public/oficina/campos-cliente.js";
import { baseLocal } from "../erp-local.js";
import { auditar, transaction } from "../db.js";
import { normalizeCpf, normalizeCnpj } from "../bling-catalog.js";
import { chave, falhar, natural, texto } from "./base.js";

// Os valores continuam nas posições do CSV importado, inclusive os campos que a oficina não edita.
const campos = Object.fromEntries(camposCliente.map(([k, coluna]) => [k, coluna]));
const editaveis = Object.keys(campos).filter((k) => !controlados.includes(k));
const camposRestaurante = new Set(
  camposCliente.filter(([, , , grupo]) => grupo === "restaurante").map(([k]) => k),
);
export const codigoDocumento = (v) =>
  String(v ?? "")
    .replace(/[.\s/-]/g, "")
    .toUpperCase();
const papeis = (s) =>
  (s || "")
    .split(/[,;/|]+/)
    .map((v) => v.trim())
    .filter(Boolean);
const cliente = (papel) => papeis(papel).some((p) => p.toLowerCase() === "cliente");
async function esquema() {
  const base = await baseLocal();
  const cols = base?.resumo.contatos?.colunas;
  if (!cols || !["nome", "documento", "papel", "situacao"].every((k) => cols.includes(campos[k])))
    falhar(409, "O cadastro de contatos do histórico ainda não está disponível.");
  const pos = Object.fromEntries(Object.entries(campos).map(([k, n]) => [k, cols.indexOf(n)]));
  return { pos, tamanho: cols.length, cols };
}
const ler = (cells, pos) =>
  Object.fromEntries(Object.entries(pos).map(([k, i]) => [k, String(cells[i] ?? "").trim()]));
const valorSql = (i) =>
  i < 0 ? "''" : "COALESCE(JSON_UNQUOTE(JSON_EXTRACT(rp_erp_registro.dados,'$[" + i + "]')),'')";
const docSql = (pos) =>
  "UPPER(REPLACE(REPLACE(REPLACE(REPLACE(" +
  valorSql(pos.documento) +
  ",'.',''),'/',''),'-',''),' ',''))";
const ativo = (c) => !["excluído", "excluido", "inativo"].includes(c.situacao.toLowerCase());
const compacto = (c) => ({
  id: c.id,
  nome: c.nome,
  fantasia: c.fantasia,
  documento: c.documento,
  codigo: c.codigo,
});
export async function enderecoParaOrdem(db, dados) {
  const doc = codigoDocumento(dados.cnpj);
  if (!doc && !dados.clienteId) return "";
  const base = await baseLocal();
  if (!base?.resumo.contatos?.colunas?.includes(campos.documento)) return "";
  const { pos } = await esquema();
  const condicao = dados.clienteId ? "id=?" : docSql(pos) + "=?";
  const rows = await db(
    "SELECT dados FROM rp_erp_registro WHERE modulo='contatos' AND " + condicao + " LIMIT 2",
    [dados.clienteId || doc],
  );
  if (rows.length !== 1) return "";
  const c = ler(JSON.parse(rows[0].dados), pos);
  if (doc && codigoDocumento(c.documento) !== doc) return "";
  return [[c.endereco, c.numero].filter(Boolean).join(", "), c.complemento, c.bairro,
    [c.cidade, c.uf].filter(Boolean).join("/"), c.cep].filter(Boolean).join(" · ");
}
export async function listarClientes(db, filtros, revisao = false, fichaCompleta = false) {
  await prepararComplementosContato();
  const { pos } = await esquema(),
    pagina = natural(filtros.pagina || 1);
  if (pagina > 100000) falhar(422, "Página inválida.");
  const termo = texto(filtros.busca, 160),
    papel = valorSql(pos.papel);
  const condicoes = [
    "modulo='contatos'",
    valorSql(pos.situacao) + " COLLATE utf8mb4_unicode_ci NOT IN ('Excluído','Inativo')",
    revisao
      ? "TRIM(" + papel + ")=''"
      : papel +
        " COLLATE utf8mb4_unicode_ci REGEXP '(^|[,;/|])[[:space:]]*cliente[[:space:]]*($|[,;/|])'",
  ];
  const siglaSql = "COALESCE(JSON_UNQUOTE(JSON_EXTRACT(f.dados,'$.siglaRestaurante')),'')";
  const contatos =
    "rp_erp_registro LEFT JOIN rp_contato_ficha f ON f.contato=CONCAT('L',LOWER(CONV(rp_erp_registro.id,10,36)))";
  const args = [];
  if (termo) {
    const padrao = "%" + termo.replace(/[!_%]/g, (c) => "!" + c) + "%";
    const op = ["nome", "fantasia", "codigo"].map(
      (k) => valorSql(pos[k]) + " COLLATE utf8mb4_unicode_ci LIKE ? ESCAPE '!'",
    );
    op.push(siglaSql + " COLLATE utf8mb4_unicode_ci LIKE ? ESCAPE '!'");
    args.push(padrao, padrao, padrao, padrao);
    const doc = codigoDocumento(termo);
    if (doc && /\d/.test(doc)) {
      op.push("LOCATE(?," + docSql(pos) + ")>0");
      args.push(doc);
    }
    condicoes.push("(" + op.join(" OR ") + ")");
  }
  const rows = await db(
    "SELECT id,rp_erp_registro.dados," +
      siglaSql +
      " siglaRestaurante FROM " +
      contatos +
      " WHERE " +
      condicoes.join(" AND ") +
      " ORDER BY " +
      valorSql(pos.nome) +
      " COLLATE utf8mb4_unicode_ci,id LIMIT 26 OFFSET " +
      (pagina - 1) * 25,
    args,
  );
  const registros = rows.slice(0, 25).map((r) => {
    const c = ler(JSON.parse(r.dados), pos);
    return {
      ...compacto({ id: r.id, ...c }),
      siglaRestaurante: r.siglaRestaurante,
      ...(fichaCompleta
        ? {
            ie: c.ie,
            cidade: c.cidade,
            uf: c.uf,
            email: c.email,
            telefone: c.telefone || c.celular,
          }
        : {}),
    };
  });
  const total = fichaCompleta
    ? Number(
        (
          await db(
            "SELECT COUNT(*) total FROM " + contatos + " WHERE " + condicoes.join(" AND "),
            args,
          )
        )[0].total,
      )
    : undefined;
  return { mais: rows.length > 25, registros, total };
}
// Resolve somente por identidade fiscal ou vínculo persistido, nunca por semelhança de nome.
export async function clienteFiscalCompleto(db, destino, idConhecido=null) {
  const base=await baseLocal(),cols=base?.resumo?.contatos?.colunas;
  if(!cols||!["nome","documento","papel","situacao"].every(k=>cols.includes(campos[k])))return null;
  const {pos}=await esquema(),doc=codigoDocumento(destino?.documento);
  if(!doc&&!idConhecido)return null;
  const rows=await db("SELECT id,dados FROM rp_erp_registro WHERE modulo='contatos' AND "+(doc?docSql(pos)+"=?":"id=?")+" LIMIT 3",[doc||idConhecido]);
  const validos=rows.map(r=>({r,c:ler(JSON.parse(r.dados),pos)})).filter(({c})=>ativo(c)&&cliente(c.papel));
  if(validos.length!==1||(idConhecido&&String(validos[0].r.id)!==String(idConhecido)))return null;
  const {r,c}=validos[0];
  return {
    id:r.id,nome:c.nome,fantasia:c.fantasia,documento:c.documento,im:c.im||"",ie:c.ie||"",
    cep:c.cep||"",endereco:c.endereco||"",numero:c.numero||"",complemento:c.complemento||"",
    bairro:c.bairro||"",cidade:c.cidade||"",uf:(c.uf||"").toUpperCase(),email:c.emailNfe||c.email||"",
    telefone:c.telefone||c.celular||""
  };
}

export async function clienteDoFinanceiro(db, destino, idConhecido=null) {
  const base=await baseLocal(),cols=base?.resumo?.contatos?.colunas;
  if(!cols||!["nome","documento","papel","situacao"].every(k=>cols.includes(campos[k])))return null;
  const {pos}=await esquema();
  const doc=codigoDocumento(destino?.documento);
  if(!doc&&!idConhecido)return null;
  const rows=await db("SELECT id,dados FROM rp_erp_registro WHERE modulo='contatos' AND "+(doc?docSql(pos)+"=?":"id=?")+" LIMIT 3",[doc||idConhecido]);
  const validos=rows.filter(r=>{const c=ler(JSON.parse(r.dados),pos);return ativo(c)&&cliente(c.papel);});
  if(validos.length!==1||(idConhecido&&String(validos[0].id)!==String(idConhecido)))return null;
  // A consulta financeira usa os dados cadastrais da mesma transação.
  // Evita inicializar tabelas de anexos durante o lançamento financeiro.
  const c=ler(JSON.parse(validos[0].dados),pos);
  return {...compacto({id:validos[0].id,...c}),email:c.email||"",telefone:c.telefone||""};
}
async function registro(db, id, pos, bloquear = false) {
  const [r] = await db(
    "SELECT id,linha_origem,dados,versao FROM rp_erp_registro WHERE modulo='contatos' AND id=?" +
      (bloquear ? " FOR UPDATE" : ""),
    [natural(id)],
  );
  if (!r) falhar(404, "Cliente não encontrado.");
  const cells = JSON.parse(r.dados),
    c = ler(cells, pos);
  if (!ativo(c) || (c.papel && !cliente(c.papel))) falhar(404, "Cliente indisponível.");
  return { id: r.id, linha: r.linha_origem, versao: r.versao, cells, c };
}
const chaveLocal = (id) => "L" + BigInt(id).toString(36);
async function chaveOrigem(db, r, pos) {
  if (r.linha && pos.idOrigem >= 0) {
    const [origem] = await db(
      `SELECT JSON_UNQUOTE(JSON_EXTRACT(h.dados,'$[${pos.idOrigem}]')) AS contato
      FROM rp_hist_linha h JOIN rp_erp_base b ON b.id=1 AND b.lote=h.lote
      WHERE h.modulo='contatos' AND h.linha=?`,
      [r.linha],
    );
    if (/^\d{1,20}$/.test(origem?.contato || "")) return origem.contato;
  }
  return null;
}
async function lerExtra(db, contato) {
  const [r] = await db("SELECT dados FROM rp_contato_ficha WHERE contato=?", [contato]);
  return typeof r?.dados === "string" ? JSON.parse(r.dados) : r?.dados || {};
}
export async function obterCliente(db, id, paraOs = false) {
  const { pos, cols } = await esquema(),
    r = await registro(db, id, pos);
  if (paraOs) {
    if (!cliente(r.c.papel)) falhar(422, "Classifique este contato como cliente no cadastro.");
    return compacto({ id: r.id, ...r.c });
  }
  await prepararComplementosContato();
  const origem = await chaveOrigem(db, r, pos),
    local = chaveLocal(r.id);
  const extra = await lerExtra(db, local),
    anterior = origem ? await lerExtra(db, origem) : {};
  const arquivos = await db(
    `SELECT id,tipo,nome FROM rp_contato_arquivo
    WHERE contato=? OR (contato=? AND (tipo<>'foto' OR ?=0)) ORDER BY nome,id`,
    [local, origem, extra._fotoLocal ? 1 : 0],
  );
  const adicionais = cols.flatMap((nome, i) =>
    Object.values(pos).includes(i) ? [] : [{ nome, valor: String(r.cells[i] ?? "") }],
  );
  for (const [k, valor] of Object.entries(extra._dadosPlanilhaRestaurante || {})) {
    const campo = camposCliente.find(([chave]) => chave === k);
    if (campo && valor && valor !== (r.c[k] || extra[k]))
      adicionais.push({
        nome: campo[2] + " (planilha de restaurantes)",
        valor,
      });
  }
  const valores = { ...r.c };
  for (const [k, , nome] of camposCliente) {
    if (pos[k] < 0 && Object.hasOwn(extra, k)) valores[k] = extra[k];
    else if (!valores[k] && !extra._priorizarCsv?.includes(k)) valores[k] = anterior[k] || "";
    if (anterior[k] && valores[k] !== anterior[k])
      adicionais.push({ nome: nome + " (ficha complementar)", valor: anterior[k] });
  }
  return { id: r.id, versao: r.versao, ...valores, arquivos, adicionais };
}
const imagemPermitida = async (bytes) => {
  const mime = (await fileTypeFromBuffer(bytes).catch(() => null))?.mime;
  if (!["image/png", "image/jpeg", "image/webp"].includes(mime))
    falhar(422, "Escolha uma imagem PNG, JPEG ou WebP.");
  return mime;
};
export async function arquivoCliente(db, id, arquivo) {
  if (!/^[a-f0-9-]{36}$/i.test(arquivo)) falhar(404, "Arquivo não encontrado.");
  const { pos } = await esquema(),
    r = await registro(db, id, pos);
  await prepararComplementosContato();
  const local = chaveLocal(r.id),
    origem = await chaveOrigem(db, r, pos);
  const extra = await lerExtra(db, local);
  const [f] = await db(
    `SELECT tipo,nome,conteudo FROM rp_contato_arquivo WHERE id=? AND
    (contato=? OR (contato=? AND (tipo<>'foto' OR ?=0)))`,
    [arquivo, local, origem, extra._fotoLocal ? 1 : 0],
  );
  if (!f) falhar(404, "Arquivo não encontrado.");
  return {
    ...f,
    mime: f.tipo === "foto" ? await imagemPermitida(f.conteudo) : "application/octet-stream",
  };
}
export async function gravarCliente(db, id, b, usuario, ip, excluir = false, foto = null) {
  const { pos, tamanho } = await esquema();
  await prepararComplementosContato();
  if (foto) await imagemPermitida(foto.buffer);
  await db("SELECT id FROM rp_erp_base WHERE id=1 FOR UPDATE");
  const antigo = id ? await registro(db, id, pos, true) : null;
  if (antigo && antigo.versao !== b.versao)
    falhar(409, "Este cadastro mudou. Reabra antes de salvar.");
  const cells = antigo ? antigo.cells : Array(tamanho).fill("");
  const extra = antigo && !excluir ? await lerExtra(db, chaveLocal(antigo.id)) : {};
  let alterouExtra = false;
  if (excluir) {
    const outros = papeis(antigo.c.papel).filter((p) => p.toLowerCase() !== "cliente");
    if (outros.length) cells[pos.papel] = outros.join(", ");
    else cells[pos.situacao] = "Excluído";
  } else {
    for (const k of editaveis) {
      if (!Object.hasOwn(b, k)) continue;
      const atual =
        pos[k] >= 0 && extra._priorizarCsv?.includes(k)
          ? cells[pos[k]] || ""
          : (pos[k] >= 0 ? cells[pos[k]] : "") || extra[k] || "";
      if (b[k] === atual && (atual || !antigo)) continue;
      const entrada = texto(b[k], limite(k));
      const valor = k === "siglaRestaurante" ? entrada.toUpperCase() : entrada;
      if (pos[k] >= 0) cells[pos[k]] = valor;
      if (pos[k] < 0) {
        extra[k] = valor;
        alterouExtra = true;
      } else if (!valor && !extra._priorizarCsv?.includes(k)) {
        extra._priorizarCsv = [...(extra._priorizarCsv || []), k];
        alterouExtra = true;
      }
    }
    const c = ler(cells, pos);
    if (!c.nome || !["Pessoa Física", "Pessoa Jurídica"].includes(c.pessoa))
      falhar(422, "Informe o nome e o tipo de pessoa.");
    if (
      c.documento &&
      !(c.pessoa === "Pessoa Física" ? normalizeCpf(c.documento) : normalizeCnpj(c.documento)) &&
      !(antigo && c.documento === antigo.c.documento && c.pessoa === antigo.c.pessoa)
    )
      falhar(422, "Confira o CPF ou CNPJ e o tipo de pessoa.");
    // Only explicit classification changes replace the Cliente/Fornecedor roles.
    // Other roles, original contact ID, complementary data and files are preserved.
    if (Object.hasOwn(b,"classificacao")) {
      const options=["Cliente","Fornecedor","Cliente, Fornecedor"];
      if(!antigo||!options.includes(b.classificacao))falhar(422,"Selecione uma classificação válida para o contato existente.");
      const outros=papeis(antigo.c.papel).filter(p=>!["cliente","fornecedor"].includes(p.toLowerCase()));
      cells[pos.papel]=[...papeis(b.classificacao),...outros].join(", ");
      if(cells[pos.papel]!==antigo.c.papel)
        await auditar(usuario.id,"cadastro_contato_reclassificar",JSON.stringify({id:antigo.id,anterior:antigo.c.papel,novo:cells[pos.papel]}),ip,db);
    } else if (!cliente(c.papel)) {
      cells[pos.papel] = [...papeis(c.papel),"Cliente"].join(", ");
    }
    if (!antigo) cells[pos.situacao] = "Ativo";
    if (!id) {
      const op = chave(b.operacao);
      const [repetido] = await db("SELECT id,modulo,dados FROM rp_erp_registro WHERE operacao=?", [
        op,
      ]);
      if (repetido) {
        if (repetido.modulo !== "contatos" || repetido.dados !== JSON.stringify(cells))
          falhar(409, "Atualize o cadastro antes de tentar novamente.");
        const ref = chaveLocal(repetido.id);
        const anteriores = await lerExtra(db, ref);
        if (editaveis.some((k) => pos[k] < 0 && (extra[k] || "") !== (anteriores[k] || "")))
          falhar(409, "O cadastro foi salvo anteriormente com outros dados. Reabra a ficha.");
        if (foto) {
          const [f] = await db(
            "SELECT conteudo FROM rp_contato_arquivo WHERE contato=? AND tipo='foto' LIMIT 1",
            [ref],
          );
          if (!f || !f.conteudo.equals(foto.buffer))
            falhar(409, "O cadastro foi salvo anteriormente com outra foto. Reabra a ficha.");
        }
        return { id: repetido.id };
      }
    }
    if (
      c.documento &&
      (!antigo || codigoDocumento(c.documento) !== codigoDocumento(antigo.c.documento))
    ) {
      const [outro] = await db(
        "SELECT id FROM rp_erp_registro WHERE modulo='contatos' AND id<>? AND " +
          valorSql(pos.situacao) +
          " COLLATE utf8mb4_unicode_ci NOT IN ('Excluído') AND " +
          docSql(pos) +
          "=? LIMIT 1",
        [id || 0, codigoDocumento(c.documento)],
      );
      if (outro) falhar(409, "Já existe um contato com esse documento na base local.");
    }
  }
  if (antigo)
    await db("UPDATE rp_erp_registro SET dados=?,versao=versao+1 WHERE id=?", [
      JSON.stringify(cells),
      antigo.id,
    ]);
  else
    id = (
      await db("INSERT INTO rp_erp_registro(modulo,dados,operacao) VALUES('contatos',?,?)", [
        JSON.stringify(cells),
        b.operacao,
      ])
    ).insertId;
  if (!excluir) {
    const ref = chaveLocal(id);
    if (foto || b.removerFoto === true) {
      extra._fotoLocal = true;
      alterouExtra = true;
    }
    if (alterouExtra)
      await db(
        "INSERT INTO rp_contato_ficha(contato,dados) VALUES(?,?) ON DUPLICATE KEY UPDATE dados=VALUES(dados)",
        [ref, JSON.stringify(extra)],
      );
    if (foto || b.removerFoto === true) {
      await db("DELETE FROM rp_contato_arquivo WHERE contato=? AND tipo='foto'", [ref]);
      if (foto)
        await db(
          "INSERT INTO rp_contato_arquivo(id,contato,tipo,nome,conteudo) VALUES(?,?,'foto',?,?)",
          [randomUUID(), ref, (foto.originalname || "Foto").slice(0, 255), foto.buffer],
        );
    }
  }
  await auditar(
    usuario.id,
    "cadastro_cliente_" + (excluir ? "excluir" : antigo ? "editar" : "criar"),
    String(id),
    ip,
    db,
  );
  return { id };
}

export async function importarClientes(planilha, { usuario, ip, origem, digest }) {
  const { pos, tamanho } = await esquema();
  if (pos.pessoa < 0) falhar(409, "A base local precisa ter a coluna Tipo pessoa.");
  await prepararComplementosContato();
  return transaction(async (db) => {
    await db("SELECT id FROM rp_erp_base WHERE id=1 FOR UPDATE");
    if (origem) {
      const [anterior] = await db("SELECT resumo FROM of_importacao WHERE origem=?", [origem]);
      if (anterior) return { ...JSON.parse(anterior.resumo), jaImportado: true };
    }
    const { registros } = planilha;
    const resultado = {
      inseridos: 0,
      atualizados: 0,
      iguais: 0,
      pendencias: [...planilha.pendencias],
    };
    if (registros.length) {
      const documentos = registros.map(({ dados }) => dados.documento);
      const encontrados = await db(
        "SELECT id,dados FROM rp_erp_registro WHERE modulo='contatos' AND " +
          docSql(pos) +
          " IN (" +
          documentos.map(() => "?").join(",") +
          ") FOR UPDATE",
        documentos,
      );
      const porDocumento = new Map();
      for (const r of encontrados) {
        const cells = JSON.parse(r.dados);
        const c = ler(cells, pos),
          chaveDoc = codigoDocumento(c.documento);
        const contatos = porDocumento.get(chaveDoc) || [];
        contatos.push({ ...r, cells, c });
        porDocumento.set(chaveDoc, contatos);
      }
      for (const { linha, dados } of registros) {
        const correspondencias = porDocumento.get(dados.documento) || [];
        const ativos = correspondencias.filter(({ c }) => ativo(c));
        if (ativos.length > 1 || (!ativos.length && correspondencias.length)) {
          resultado.pendencias.push({
            linha,
            motivo: ativos.length
              ? "CNPJ associado a vários cadastros ativos."
              : "CNPJ inativo ou excluído no cadastro.",
          });
          continue;
        }
        const atual = ativos[0];
        const cells = atual?.cells || Array(tamanho).fill("");
        const extra = atual ? await lerExtra(db, chaveLocal(atual.id)) : {};
        const jsonExtraAnterior = JSON.stringify(extra);
        const papel = papeis(cells[pos.papel]);
        if (!cliente(cells[pos.papel])) cells[pos.papel] = [...papel, "Cliente"].join(", ");
        if (!atual) {
          cells[pos.pessoa] = "Pessoa Jurídica";
          cells[pos.situacao] = "Ativo";
        }
        const camposImportados = {
          ...dados,
          fantasia: dados.nome,
          codigo: dados.siglaRestaurante,
        };
        for (const [k, valor] of Object.entries(camposImportados)) {
          if (!valor) continue;
          if (pos[k] >= 0) {
            if (!String(cells[pos[k]] ?? "").trim()) cells[pos[k]] = valor;
          } else if (!extra[k] || camposRestaurante.has(k)) {
            extra[k] = valor;
          }
        }
        // Os dados da planilha permanecem consultáveis quando a ficha já tem outro valor.
        extra._dadosPlanilhaRestaurante = {
          ...extra._dadosPlanilhaRestaurante,
        };
        for (const [k, valor] of Object.entries(dados)) {
          if (valor && valor !== (pos[k] >= 0 ? cells[pos[k]] : extra[k]))
            extra._dadosPlanilhaRestaurante[k] = valor;
          else if (valor) delete extra._dadosPlanilhaRestaurante[k];
        }
        if (!Object.keys(extra._dadosPlanilhaRestaurante).length)
          delete extra._dadosPlanilhaRestaurante;
        const json = JSON.stringify(cells),
          jsonExtra = JSON.stringify(extra);
        let id = atual?.id;
        if (!atual) {
          id = (await db("INSERT INTO rp_erp_registro(modulo,dados) VALUES('contatos',?)", [json]))
            .insertId;
          resultado.inseridos++;
        } else if (json !== atual.dados || jsonExtra !== jsonExtraAnterior) {
          await db("UPDATE rp_erp_registro SET dados=?,versao=versao+1 WHERE id=?", [json, id]);
          resultado.atualizados++;
        } else {
          resultado.iguais++;
        }
        if (jsonExtra !== jsonExtraAnterior)
          await db(
            "INSERT INTO rp_contato_ficha(contato,dados) VALUES(?,?) ON DUPLICATE KEY UPDATE dados=VALUES(dados)",
            [chaveLocal(id), jsonExtra],
          );
      }
    }
    const resumo = { ...resultado, pendencias: resultado.pendencias.length };
    if (origem)
      await db("INSERT INTO of_importacao(origem,hash,resumo) VALUES(?,?,?)", [
        origem,
        digest,
        JSON.stringify(resumo),
      ]);
    if (usuario)
      await auditar(usuario.id, "cadastro_clientes_importar", JSON.stringify(resumo), ip, db);
    return resultado;
  });
}

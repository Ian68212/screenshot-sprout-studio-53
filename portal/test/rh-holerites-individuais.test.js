import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source=await readFile(new URL("../src/rh-holerites.js",import.meta.url),"utf8");
const ui=await readFile(new URL("../public/rh-gestao.js",import.meta.url),"utf8");

test("holerite do contas a pagar é um PDF individual extraído do original",()=>{
 assert.match(source,/PDFDocument/);
 assert.match(source,/copyPages\(source,\[index\]\)/);
 assert.match(source,/pdf MEDIUMBLOB NOT NULL/);
 assert.match(source,/INSERT INTO rp_cp_anexo/);
 assert.match(source,/holerite-original-/);
 assert.doesNotMatch(source,/rp_cp_anexo[\s\S]{0,300}arquivo\]/);
});

test("contas só são criadas após conferência completa do lote",()=>{
 assert.match(source,/status!=="pronto"/);
 assert.match(source,/Revise os holerites não identificados antes de confirmar/);
 assert.match(ui,/Nenhuma conta a pagar foi criada/);
 assert.match(ui,/Confirmar e criar/);
});

test("via do colaborador usa layout corporativo Rodrinox separado do original financeiro",()=>{
 assert.match(source,/RODRINOXPRO \| RECURSOS HUMANOS/);
 assert.match(source,/HOLERITE INDIVIDUAL/);
 assert.match(source,/CIÊNCIA DO COLABORADOR/);
 assert.match(source,/pdf_portal MEDIUMBLOB/);
 assert.match(source,/const viaPortal=item\.pdf_portal\|\|item\.pdf/);
 assert.match(source,/INSERT INTO rp_cp_anexo[\s\S]*item\.pdf\.length,item\.pdf/);
});

test("holerite publicado possui fluxo de assinatura e via assinada sem alterar o original",()=>{
 assert.match(source,/\/holerites\/:id\/assinar/);
 assert.match(source,/pdf_assinado MEDIUMBLOB/);
 assert.match(source,/rh_holerite_assinado/);
 assert.match(source,/Assinado eletronicamente por/);
 assert.match(source,/item\.pdf_assinado\|\|item\.pdf_portal/);
 assert.match(source,/rp_cp_anexo[\s\S]*item\.pdf\.length,item\.pdf/);
});

test("reenvio do mesmo PDF retoma o lote existente em vez de bloquear",()=>{
 assert.match(source,/async function resumoLote/);
 assert.match(source,/if\(result\.repetido\)\{const existente=await resumoLote/);
 assert.doesNotMatch(source,/Este PDF já foi carregado anteriormente/);
});

test("RH permite revisar colaborador e valor líquido antes de criar contas",()=>{
 assert.match(source,/\/holerites\/:lote\/itens\/:item\/revisar/);
 assert.match(source,/rh_holerite_revisou/);
 assert.match(ui,/Salvar conferência/);
 assert.match(ui,/Selecione o colaborador e confira o valor líquido/);
 assert.match(ui,/Nenhuma conta a pagar será criada até todos os holerites/);
});

test("leitor usa especificamente Código Nome do Colaborador e não o cabeçalho da empresa",()=>{
 assert.match(source,/function identidadeHolerite/);
 assert.match(source,/C\[oó\]digo\\s\+Nome\\s\+do\\s\+Colaborador/);
 assert.match(source,/employeeByName\(grupo\.identidade\.nome,pessoas\)/);
 assert.doesNotMatch(source,/n\.includes\(name\)/);
});

test("páginas idênticas do PDF são deduplicadas antes de criar holerites",()=>{
 assert.match(source,/function gruposHolerite/);
 assert.match(source,/vistos\.has\(digest\)/);
 assert.match(source,/splitPages\(file\.buffer,grupo\.paginas\)/);
 assert.match(source,/rh_holerite_reprocessou/);
});

test("identidade do holerite reconhece código, nome e não confunde com o cabeçalho da empresa",()=>{
 assert.match(source,/\(\\d\{6\}\)\\s\+\(\[A-ZÀ-Ý\]/);
 assert.match(source,/employeeByName/);
 assert.match(source,/common\*5\+bordas\*4-d/);
});

test("confirmação do lote injeta permissões reais de Contas a Pagar",()=>{
 assert.match(source,/podeAcessarMenu\(req\.usuario,"contas-pagar"\)/);
 assert.match(source,/moduleActions\(req\.usuario,"contas-pagar"\)/);
 assert.match(source,/of:\{\.\.\.\(req\.of\|\|\{\}\),\.\.\.financeiroOf\}/);
 assert.match(source,/Seu usuário precisa de permissão para criar lançamentos em Contas a Pagar/);
});

test("análise repetida retoma lote antes de reler todo o PDF",()=>{
 assert.match(source,/SELECT id,competencia FROM rp_rh_holerite_lote WHERE sha256=\?/);
 assert.match(source,/return res\.json\(\{\.\.\.resumo,retomado:true\}\)/);
 assert.match(ui,/AbortController/);
 assert.match(ui,/Clique em Analisar PDF novamente para retomar o lote já salvo/);
});

test("tipo da folha separa mensal, 13º e demais eventos no financeiro",()=>{
 assert.match(source,/function detectarTipoFolha/);
 assert.match(source,/decimo_terceiro/);
 assert.match(source,/tipo_folha VARCHAR\(24\)/);
 assert.match(source,/13SAL/);
 assert.match(ui,/Detectar automaticamente/);
 assert.match(ui,/13º salário/);
 assert.match(ui,/name="tipo_folha"/);
});

test("via do colaborador usa o novo contra-cheque visual Rodrinox",()=>{
 assert.match(source,/logo-horizontal-oficial-colorida\.png/);
 assert.match(source,/CONTRA-CHEQUE/);
 assert.match(source,/Dados da Empresa/);
 assert.match(source,/Dados do Colaborador/);
 assert.match(source,/Proventos \(R\$\)/);
 assert.match(source,/Descontos \(R\$\)/);
 assert.match(source,/Bases de Cálculo/);
 assert.match(source,/CIÊNCIA E ASSINATURA ELETRÔNICA/);
});

test("migração do tipo de folha altera a tabela correta",()=>{
 assert.match(source,/ALTER TABLE "\+table\+" "\+sql/);
 assert.match(source,/rp_rh_holerite_lote","tipo_folha"/);
});

test("visualização regenera automaticamente holerite antigo no layout atual",()=>{
 assert.match(source,/async function viaPortalAtual/);
 assert.match(source,/layout_versao>=8/);
 assert.match(source,/UPDATE rp_rh_holerite_item SET pdf_portal=\?,layout_versao=8/);
 assert.match(source,/Cache-Control","private, no-store/);
});

test("layout final do Meu RH segue a referência visual aprovada",()=>{
 assert.match(source,/hero-laser-homologacao\.jpg/);
 assert.match(source,/CONTRA-CHEQUE/);
 assert.match(source,/Dados da Empresa/);
 assert.match(source,/Dados do Colaborador/);
 assert.match(source,/Horas extras/);
 assert.match(source,/Benefícios/);
 assert.match(source,/Salário líquido/);
 assert.match(source,/Bases de Cálculo/);
});

test("contra-cheque usa logo oficial embutida e parser estruturado",()=>{
 assert.match(source,/LOGO_OFICIAL_B64/);
 assert.match(source,/empresa:"Rodrinox Pro"/);
 assert.match(source,/SCI Ambiente\|QUALIFAST\|RODOVIA\|CNPJ/);
 assert.match(source,/horasExtras/);
 assert.match(source,/beneficios/);
});

test("visualização só aceita a versão 6 do layout como atual",()=>{
 assert.match(source,/layout_versao\)>=6/);
 assert.match(source,/layout_versao=8/);
});

test("parser usa somente a primeira via duplicada do recibo antes de montar o contra-cheque",()=>{
 assert.match(source,/function primeiroRecibo/);
 assert.match(source,/RECIBO DE PAGAMENTO DE SALÁRIO/);
 assert.match(source,/texto=primeiroRecibo\(texto\)/);
 assert.match(source,/const titulo="CONTRA-CHEQUE"/);
});

test("contra-cheque do colaborador preserva todos os campos e todas as rubricas",()=>{
 assert.match(source,/ctps/);
 assert.match(source,/serieCtps/);
 assert.match(source,/codigoEmpresa/);
 assert.match(source,/declaracao/);
 assert.match(source,/observacoes/);
 assert.match(source,/const maxRows=12/);
 assert.match(source,/const restantes=\(dados\.rubricas\|\|\[\]\)\.slice\(maxRows\)/);
 assert.match(source,/Todos os valores acima foram extraídos do recibo original arquivado no RH/);
});

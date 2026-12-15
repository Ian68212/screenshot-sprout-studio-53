import { zipSync, strToU8 } from "fflate";
import { dataISO, formatarCnpj } from "./controle-arcos.js";
const x=v=>String(v??"").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[c]));
const declaration='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const headers=["Fornecedor","CNPJ do Fornecedor","CNPJ Restaurante","Sigla do Restaurante","Número do Pedido da rede Arcos Dourados","Nº Nota Fiscal","Data Emissão da nota fiscal","Vencimento para pagamento","Valor Total","STATUS DO PAGAMENTO"];
const cols="ABCDEFGHIJ";
const dateNumber=s=>Math.round((Date.parse(s+"T00:00:00Z")-Date.UTC(1899,11,30))/86400000);
const br=s=>s.split("-").reverse().join("/");
const str=(ref,v,style=0)=>'<c r="'+ref+'" t="inlineStr" s="'+style+'"><is><t xml:space="preserve">'+x(v)+'</t></is></c>';
const num=(ref,v,style=0)=>'<c r="'+ref+'" s="'+style+'"><v>'+v+'</v></c>';
const dates=(ref,arr)=>{const ds=(arr||[]).filter(dataISO);return ds.length===1?num(ref,dateNumber(ds[0]),2):str(ref,ds.map(br).join(", "));};
const styles=declaration+'<styleSheet xmlns="'+ns+'"><numFmts count="2"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="&quot;R$&quot; #,##0.00"/></numFmts><fonts count="5"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FF9C0006"/><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FF006100"/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF2176BA"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFC7CE"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFC6EFCE"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFD7E1ED"/></left><right style="thin"><color rgb="FFD7E1ED"/></right><top style="thin"><color rgb="FFD7E1ED"/></top><bottom style="thin"><color rgb="FFD7E1ED"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="8"><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf><xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyAlignment="1"><alignment horizontal="center" wrapText="1"/></xf><xf numFmtId="0" fontId="3" fillId="4" borderId="1" xfId="0" applyAlignment="1"><alignment horizontal="center" wrapText="1"/></xf><xf numFmtId="0" fontId="4" fillId="2" borderId="1" xfId="0"/><xf numFmtId="165" fontId="4" fillId="0" borderId="1" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
export function arquivosControleExcel(ordens,empresa){
  let total=0;
  const rows=['<row r="1" ht="45" customHeight="1">'+headers.map((v,i)=>str(cols[i]+"1",v,1)).join("")+'</row>'];
  ordens.forEach((o,i)=>{
    const d=o.controle,r=i+2,valor=Number.isSafeInteger(d.valor)?d.valor:0;
    total+=valor;
    const cells=[empresa.nome,formatarCnpj(empresa.cnpj),d.cnpjRestaurante,d.sigla,d.pedido,d.nota].map((v,j)=>str(cols[j]+r,v));
    cells.push(dates("G"+r,d.emissoes),dates("H"+r,d.vencimentos),num("I"+r,(valor/100).toFixed(2),3),str("J"+r,d.status,d.status.startsWith("VENCIDA")?4:d.status==="PAGA"?5:0));
    rows.push('<row r="'+r+'" ht="30" customHeight="1">'+cells.join("")+'</row>');
  });
  const last=ordens.length+1,end=last+1;
  rows.push('<row r="'+end+'" ht="24" customHeight="1">'+str("H"+end,"TOTAL",1)+'<c r="I'+end+'" s="7">'+(ordens.length?'<f>SUM(I2:I'+last+')</f>':'')+'<v>'+(total/100).toFixed(2)+'</v></c></row>');
  const sheet=declaration+'<worksheet xmlns="'+ns+'"><dimension ref="A1:J'+end+'"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>'+[30,23,23,22,26,29,20,24,19,25].map((w,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+w+'" customWidth="1"/>').join("")+'</cols><sheetData>'+rows.join("")+'</sheetData><autoFilter ref="A1:J'+last+'"/></worksheet>';
  return {
    "[Content_Types].xml":declaration+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
    "_rels/.rels":declaration+'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    "xl/workbook.xml":declaration+'<workbook xmlns="'+ns+'" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Controle de notas fiscais" sheetId="1" r:id="rId1"/></sheets><calcPr calcMode="auto"/></workbook>',
    "xl/_rels/workbook.xml.rels":declaration+'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
    "xl/styles.xml":styles,
    "xl/worksheets/sheet1.xml":sheet,
  };
}
export function gerarControleExcel(ordens,empresa){
  return Buffer.from(zipSync(Object.fromEntries(Object.entries(arquivosControleExcel(ordens,empresa)).map(([k,v])=>[k,strToU8(v)])),{level:6}));
}

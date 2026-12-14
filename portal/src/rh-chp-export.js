import {PDFDocument,StandardFonts,rgb} from "pdf-lib";
import {workbook} from "./planilha.js";
import {dashboardCHP} from "./rh-chp.js";
const money=x=>x==null?"Pendente":(Number(x)/100).toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2});
export async function exportarCHP(filtros,formato){
 const rows=(await dashboardCHP()).filter(x=>["departamento","cargo","estado"].every(k=>!filtros[k]||x[k]===filtros[k]));
 const valid=rows.filter(x=>x.estado==="configurado"&&x.custo_mensal_centavos!=null&&Number(x.minutos_produtivos)>0);
 const total=valid.reduce((n,x)=>n+Number(x.custo_mensal_centavos),0),min=valid.reduce((n,x)=>n+Number(x.minutos_produtivos),0);
 const data=[["Colaborador","Departamento","Cargo","Custo mensal (R$)","CHP (R$/h)","Situação"],...rows.map(x=>[x.nome,x.departamento||"",x.cargo||"",money(x.custo_mensal_centavos),money(x.chp_centavos),x.estado])];
 const summary=["Cobertura: "+valid.length+"/"+rows.length,"Custo mensal apurado: "+(valid.length?money(total):"Pendente"),"CHP ponderado: "+(min?money(Math.round(total*60/min)):"Pendente")];
 if(formato==="xlsx")return workbook([...summary.map(x=>[x]),[],...data],"Custos CHP");
 const pdf=await PDFDocument.create(),font=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
 const safe=v=>Array.from(String(v??"")).map(ch=>{try{font.encodeText(ch);return ch;}catch{return "?";}}).join("");
 let page,y;
 function draw(v,x,yy,size=9,f=font,max=180){let t=safe(v);while(t.length&&f.widthOfTextAtSize(t,size)>max)t=t.slice(0,-1);page.drawText(t,{x,y:yy,size,font:f,color:rgb(.12,.20,.30)});}
 const widths=[185,130,125,100,90,100];
 function line(values,heading=false){let x=32;values.forEach((v,i)=>{draw(v,x,y,9,heading?bold:font,widths[i]-8);x+=widths[i];});y-=19;}
 function newPage(){page=pdf.addPage([842,595]);y=558;draw("RODRINOX PRO | Gestão de Custo Empresarial",32,y,17,bold,770);y-=22;draw("Confidencial - RH | "+new Date().toLocaleDateString("pt-BR",{timeZone:"America/Sao_Paulo"}),32,y,10,font,770);y-=20;for(const s of summary){draw(s,32,y,10,font,770);y-=15;}y-=10;line(data[0],true);}
 newPage();for(const row of data.slice(1)){if(y<40)newPage();line(row);}
 if(!rows.length)draw("Nenhum colaborador no filtro.",32,y);
 return Buffer.from(await pdf.save());
}

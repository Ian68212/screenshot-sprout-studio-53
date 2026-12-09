export function abrirGaleria(c,{api,base,modal,el,btn,field,opcoes,editar,excluir,inicial,drive,refresh}){
 const fotos=c.anexos.filter(a=>a.mime.startsWith("image/")).map(x=>({...x}));const area=modal("Galeria · "+c.protocolo);
 const url=f=>base+"/chamados/"+c.id+"/anexos/"+f.id;
 const selects=fotos.map((x,i)=>[String(i),x.legenda||x.nome]);const tools=el("div",null,"fields");area.append(tools);
 const esquerdo=field(tools,"antes","Fotografia principal",{items:selects}),direito=field(tools,"depois","Comparar com",{items:[["","Sem comparação"],...selects]});
 const pictures=el("div",null,"comparar");area.append(pictures);const cab=el("p");area.append(cab);
 const controles=el("div",null,"actions"),zoom=field(tools,"zoom","Zoom",{type:"range"});zoom.min="1";zoom.max="3";zoom.step=".25";zoom.value="1";area.insertBefore(controles,pictures);
 esquerdo.value=String(Math.max(0,fotos.findIndex(f=>f.id===inicial)));
 const download=el("a","Baixar original","link");controles.append(btn("Anterior",()=>mover(-1)),btn("Próxima",()=>mover(1)),btn("Tela cheia",async()=>{
  if(document.fullscreenElement)await document.exitFullscreen();else if(pictures.requestFullscreen)await pictures.requestFullscreen();else window.open(url(fotos[Number(esquerdo.value)]),"_blank","noopener");
 }),download);
 function mover(delta){esquerdo.value=String((Number(esquerdo.value)+delta+fotos.length)%fotos.length);render();}
 function render(){
  pictures.replaceChildren();for(const sel of [esquerdo,direito]){if(sel.value==="")continue;const f=fotos[Number(sel.value)],a=el("a");a.href=url(f);a.target="_blank";a.rel="noopener";const i=el("img");i.src=url(f);i.alt=f.legenda||f.nome;i.style.width=(Number(zoom.value)*100)+"%";if(Number(zoom.value)>1)i.style.maxHeight="none";a.append(i);pictures.append(a);}
  const f=fotos[Number(esquerdo.value)];cab.textContent=[f.legenda||f.nome,f.categoria,f.autor,new Date(f.criado_em).toLocaleString("pt-BR"),f.original_id?"Derivada da foto #"+f.original_id:"Original"].filter(Boolean).join(" · ");
  download.href=url(f)+"?baixar=1";
 }
 if(excluir)controles.append(btn("Excluir da galeria",async()=>{
  const f=fotos[Number(esquerdo.value)];if(!confirm("Retirar "+f.nome+" da galeria deste chamado?"))return;
  await api("/chamados/"+c.id+"/anexos/"+f.id,"DELETE");document.getElementById("modal").close();await refresh();
 }));
 if(drive)controles.append(btn("Copiar ao Drive",()=>drive(fotos[Number(esquerdo.value)])));
 esquerdo.onchange=render;direito.onchange=render;zoom.oninput=render;render();if(!editar)return;
 controles.append(btn("Anotar uma cópia da foto",()=>anotar(fotos[Number(esquerdo.value)])));
 const list=el("div"),org=el("details");org.append(el("summary","Organizar fotografias e editar legendas"),list);area.append(org);
 function organize(){
  list.replaceChildren();for(const [i,photo] of fotos.entries()){
   const row=el("div",null,"record");row.append(el("strong",photo.nome));
   const cap=field(row,"legenda","Legenda",{val:photo.legenda,max:400}),cat=field(row,"categoria","Categoria",{items:opcoes,val:photo.categoria});
   cap.oninput=()=>photo.legenda=cap.value;cat.onchange=()=>photo.categoria=cat.value;
   if(i)row.append(btn("Mover para cima",()=>{[fotos[i-1],fotos[i]]=[photo,fotos[i-1]];organize();}));
   if(i<fotos.length-1)row.append(btn("Mover para baixo",()=>{[fotos[i+1],fotos[i]]=[photo,fotos[i+1]];organize();}));
   row.append(btn(photo.principal?"Foto de capa":"Usar como capa",()=>{for(const f of fotos)f.principal=f===photo;organize();}));list.append(row);
  }
  for(const sel of [esquerdo,direito]){const current=sel.value;sel.replaceChildren(...(sel===direito?[new Option("Sem comparação","")]:[]),...fotos.map((f,i)=>new Option(f.legenda||f.nome,String(i))));sel.value=current;}render();
 }
 organize();org.append(btn("Salvar organização",async()=>{await api("/chamados/"+c.id+"/galeria","PUT",{versao:c.versao,fotos});document.getElementById("modal").close();await refresh();},"primary"));
 async function anotar(f){
  const pic=new Image();pic.src=url(f);await pic.decode();const body=modal("Anotar fotografia");
  const modo=field(body,"marca","Marcação",{items:["Círculo","Seta","Destaque"]});body.append(el("p","Arraste sobre a área que deseja marcar."));const canvas=el("canvas"),scale=Math.min(1,1800/Math.max(pic.naturalWidth,pic.naturalHeight));
  canvas.width=Math.round(pic.naturalWidth*scale);canvas.height=Math.round(pic.naturalHeight*scale);canvas.style.cssText="width:100%;height:auto;touch-action:none";body.append(canvas);
  const ctx=canvas.getContext("2d"),formas=[];let inicio=null;
  function desenhar(temp){
   ctx.drawImage(pic,0,0,canvas.width,canvas.height);ctx.strokeStyle="#ff3b22";ctx.lineWidth=Math.max(3,canvas.width*.006);ctx.lineCap="round";
   for(const [tipo,x,y,u,v] of temp?[...formas,temp]:formas){ctx.beginPath();if(tipo==="Círculo"){ctx.ellipse((x+u)/2,(y+v)/2,Math.max(2,Math.abs(u-x)/2),Math.max(2,Math.abs(v-y)/2),0,0,2*Math.PI);}else if(tipo==="Destaque"){ctx.rect(x,y,u-x,v-y);}else{const ang=Math.atan2(v-y,u-x),len=ctx.lineWidth*4;ctx.moveTo(x,y);ctx.lineTo(u,v);ctx.lineTo(u-len*Math.cos(ang-.5),v-len*Math.sin(ang-.5));ctx.moveTo(u,v);ctx.lineTo(u-len*Math.cos(ang+.5),v-len*Math.sin(ang+.5));}ctx.stroke();}
  }
  function ponto(e){const r=canvas.getBoundingClientRect();return [(e.clientX-r.x)*canvas.width/r.width,(e.clientY-r.y)*canvas.height/r.height];}
  desenhar();canvas.onpointerdown=e=>{inicio=ponto(e);canvas.setPointerCapture(e.pointerId);};
  canvas.onpointermove=e=>{if(inicio)desenhar([modo.value,...inicio,...ponto(e)]);};
  canvas.onpointerup=e=>{if(inicio){formas.push([modo.value,...inicio,...ponto(e)]);inicio=null;desenhar();}};canvas.onpointercancel=()=>{inicio=null;desenhar();};
  body.append(btn("Desfazer marcação",()=>{formas.pop();desenhar();}),btn("Salvar cópia anotada",async()=>{if(!formas.length)throw Error("Inclua uma marcação.");const blob=await new Promise(ok=>canvas.toBlob(ok,"image/jpeg",.9));if(!blob)throw Error("Falha ao gerar a imagem.");const dados=new FormData();dados.append("arquivo",blob,"anotada-"+f.id+".jpg");dados.append("original",f.id);dados.append("categoria",f.categoria);dados.append("legenda",("Anotação · "+(f.legenda||f.nome)).slice(0,400));await api("/chamados/"+c.id+"/anexos","POST",dados);document.getElementById("modal").close();await refresh();},"primary"));
 }
}

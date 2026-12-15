export function abrirOrcamento(id,reabrir){
  const d=document.createElement("dialog"), f=document.createElement("iframe");
  d.setAttribute("aria-label","Orçamento da ordem de serviço");
  Object.assign(d.style,{padding:"0",border:"0",borderRadius:"12px",width:"min(1500px,96vw)",maxWidth:"96vw",height:"94dvh",maxHeight:"94dvh",overflow:"hidden"});
  Object.assign(f.style,{width:"100%",height:"100%",border:"0",display:"block"});
  f.title="Orçamento da OS "+id; f.src=new URL("./orcamento.html",import.meta.url).href+"?os="+encodeURIComponent(id);
  d.append(f); document.body.append(d);
  let salvo=false;
  const receber=e=>{if(e.origin!==location.origin||e.source!==f.contentWindow)return;if(e.data?.type==="rp-orcamento-close")d.close();if(e.data?.type==="rp-orcamento-saved")salvo=true;};
  window.addEventListener("message",receber);
  d.addEventListener("cancel",e=>{e.preventDefault();f.contentWindow.postMessage({type:"rp-orcamento-request-close"},location.origin);});
  d.addEventListener("close",()=>{window.removeEventListener("message",receber);d.remove();if(salvo)Promise.resolve(reabrir()).catch(console.error);},{once:true});
  d.showModal();
}

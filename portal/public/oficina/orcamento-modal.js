export function abrirOrcamento(id,reabrir){
  const d=document.createElement("dialog"), f=document.createElement("iframe");
  d.setAttribute("aria-label","Orçamento da ordem de serviço");
  Object.assign(d.style,{padding:"0",border:"0",borderRadius:"12px",width:"min(860px,calc(100vw - 24px))",maxWidth:"calc(100vw - 24px)",height:"min(520px,calc(100dvh - 24px))",maxHeight:"calc(100dvh - 24px)",margin:"auto",overflow:"hidden",boxShadow:"0 18px 60px #00163466"});
  Object.assign(f.style,{width:"100%",height:"100%",border:"0",display:"block"});
  f.title="Orçamento da OS "+id; f.src=new URL("./orcamento.html",import.meta.url).href+"?v=multiservicos-1&os="+encodeURIComponent(id);
  d.append(f); document.body.append(d);
  let salvo=false;
  const receber=e=>{if(e.origin!==location.origin||e.source!==f.contentWindow)return;if(e.data?.type==="rp-orcamento-close")d.close();if(e.data?.type==="rp-orcamento-saved")salvo=true;if(e.data?.type==="rp-orcamento-size"&&Number.isFinite(e.data.height)&&e.data.height>0){const h=Math.min(3000,Math.max(200,Math.ceil(e.data.height)));d.style.height="min("+h+"px,calc(100dvh - 24px))";}};
  window.addEventListener("message",receber);
  d.addEventListener("cancel",e=>{e.preventDefault();f.contentWindow.postMessage({type:"rp-orcamento-request-close"},location.origin);});
  d.addEventListener("close",()=>{window.removeEventListener("message",receber);d.remove();if(salvo)Promise.resolve(reabrir()).catch(console.error);},{once:true});
  d.showModal();
}

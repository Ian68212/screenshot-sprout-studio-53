const dialogo=document.querySelector("dialog"),foto=dialogo.querySelector("img");
document.addEventListener("click",evento=>{
 const link=evento.target.closest("a.foto");
 if(!link || evento.ctrlKey || evento.metaKey)return;
 evento.preventDefault();
 foto.src=link.getAttribute("href");
 foto.alt=link.getAttribute("aria-label");
 dialogo.showModal();
});
dialogo.addEventListener("close",()=>foto.removeAttribute("src"));

(async () => {
  if(window.top===window.self){location.replace("/colaborador/oficial/#permissoes");return;}
  try {
    const response=await fetch("/colaborador/api/menu/matriz/pessoas",{cache:"no-store"});
    if(!response.ok)throw Error("Não foi possível consultar a matriz de permissões.");
    window.iniciarMatriz({people:await response.json(),labels:{}});
  } catch(error) {document.getElementById("last").textContent=error.message;}
})();
(() => {
  const form=document.getElementById("formEditarUsuario");
  const input=document.getElementById("ppSenha"), msg=document.getElementById("ppStatus");
  document.getElementById("editarUsuario").addEventListener("close",()=>{input.value="";msg.textContent="";});
  for(const button of form.querySelectorAll("[data-pp]")) button.onclick=async()=>{
    const id=form.elements.id.value, revoke=button.dataset.pp==="revogar";
    if(revoke && !confirm("Revogar o acesso deste colaborador a Projetos e Patentes?"))return;
    button.disabled=true;
    try{
      const r=await fetch("/colaborador/api/projetos-patentes/acesso/"+encodeURIComponent(id),{method:"PUT",headers:{"Content-Type":"application/json","X-Portal":"1"},body:JSON.stringify({senha:revoke?null:input.value})});
      if(!r.ok)throw Error((await r.json()).erro||"Falha ao atualizar a autorização.");
      if(form.elements.id.value===id){input.value="";msg.textContent=revoke?"Acesso revogado.":"Senha de autorização salva.";}
    }catch(e){msg.textContent=e.message;}finally{button.disabled=false;}
  };
})();

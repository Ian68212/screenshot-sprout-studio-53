function sugerirUsuario(nome) {
  const partes = nome.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9 ]/g, "").trim().split(/\s+/);
  return (partes.length > 1 ? [partes[0], partes.at(-1)] : partes).join(".").slice(0, 64);
}
function atualizarAutenticacao(formulario) {
  const { email, senha, username } = formulario.elements;
  const corporativo = Boolean(email.value.trim());
  senha.disabled = corporativo;
  senha.required = !corporativo && (formulario.id === "fu" || formulario.dataset.tinhaEmail === "true");
  if (corporativo) senha.value = "";
  formulario.querySelector("[data-password]").hidden = corporativo;
  formulario.querySelector("[data-auth-hint]").textContent = corporativo
    ? "Acesso com a senha da caixa postal Hostinger."
    : "Acesso pelo nome de usuário. Defina uma senha provisória no cadastro ou na redefinição.";
  username.required = !corporativo;
}
function validarFotoColaborador(foto) {
  if (foto && (!["image/jpeg","image/png","image/webp"].includes(foto.type) || foto.size > 3 * 1024 * 1024))
    throw Error("Escolha JPG, PNG ou WebP de até 3 MB.");
}
async function salvarFotoColaborador(id, foto) {
  if (!foto) return;
  const dados = new FormData();
  dados.append("foto", foto);
  const response = await fetch(`/colaborador/api/perfil/foto/${encodeURIComponent(id)}`, {
    method: "PUT", credentials: "same-origin", headers: { "X-Portal": "1" }, body: dados,
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw Error(result.erro || "Não foi possível salvar a foto.");
}

const form = (f) => Object.fromEntries(new FormData(f));
let customAccessProfiles=[], customAccessAssignments=[];
async function loadCustomAccessProfiles(){
 const result=await api("access-profiles");
 customAccessProfiles=result.profiles||[];
 customAccessAssignments=result.assignments||[];
 const options='<option value="">Nenhum perfil personalizado</option>'+customAccessProfiles.filter(p=>p.active).map(p=>'<option value="'+Number(p.id)+'">'+esc(p.name)+'</option>').join("");
 document.querySelectorAll(".selPerfilPersonalizado").forEach(el=>el.innerHTML=options);
}
async function assignCustomAccessProfile(userId,profileId){
 await api("access-profiles/users/"+encodeURIComponent(userId),{method:"PUT",body:{profile_id:profileId?Number(profileId):null}});
}

const opts = (l, vazio) => `<option value="">${vazio}</option>` + l.map((x) => `<option value="${x.id}">${esc(x.nome)}</option>`).join("");

async function carregar() {
  const { setores, cargos } = await api("admin/estrutura");
  document.querySelectorAll(".selSetor").forEach((s) => (s.innerHTML = opts(setores, "Qualquer / nenhum")));
  document.querySelectorAll(".selCargo").forEach((s) => (s.innerHTML = opts(cargos, "Qualquer / nenhum")));
  lista.replaceChildren();
  for (const [tipo, titulo, itens] of [["setores", "Setores cadastrados", setores], ["cargos", "Cargos cadastrados", cargos]]) {
    const grupo = document.createElement("div");
    grupo.style.marginTop = "1rem";
    const cabecalho = document.createElement("strong");
    cabecalho.textContent = titulo;
    grupo.append(cabecalho);
    for (const item of itens) {
      const linha = document.createElement("div");
      linha.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:12px;padding:8px 0;border-bottom:1px solid #dce3eb";
      const nome = document.createElement("span");
      nome.textContent = item.nome;
      const botao = document.createElement("button");
      botao.type = "button";
      botao.className = "sec";
      botao.textContent = "✎ Editar";
      botao.setAttribute("aria-label", "Editar " + item.nome);
      botao.addEventListener("click", () => {
        const dialogo = document.createElement("dialog");
        dialogo.style.cssText = "width:min(420px,90vw);border:1px solid #dce3eb;border-radius:12px;padding:20px";
        dialogo.innerHTML = '<form><h3>Editar nome</h3><label>Novo nome<input name="nome" required maxlength="120"></label><p role="alert"></p><div style="display:flex;gap:8px;flex-wrap:wrap"><button type="submit">Salvar alteração</button><button type="button" class="sec">Cancelar</button></div></form>';
        const formulario = dialogo.querySelector("form");
        formulario.elements.nome.value = item.nome;
        const salvar = formulario.querySelector("[type=submit]");
        formulario.querySelector("[type=button]").onclick = () => dialogo.close();
        dialogo.addEventListener("close", () => dialogo.remove(), {once:true});
        formulario.addEventListener("submit", async e => {
          e.preventDefault();
          salvar.disabled = true;
          try {
            await api("admin/" + tipo + "/" + encodeURIComponent(item.id), {method:"PATCH",body:{nome:formulario.elements.nome.value.trim()}});
            dialogo.close();
            try { await carregar(); } catch (err) { alert("Nome salvo. Atualize a página: " + err.message); }
          } catch (err) {
            formulario.querySelector("[role=alert]").textContent = err.message;
            salvar.disabled = false;
          }
        });
        document.body.append(dialogo);
        dialogo.showModal();
        formulario.elements.nome.focus();
      });
      linha.append(nome, botao);
      grupo.append(linha);
    }
    lista.append(grupo);
  }
  const us = await api("admin/usuarios");
  tu.innerHTML = us.map((u) => `<tr data-autenticacao="${u.email ? "corporativo" : "interno"}"><td>${u.foto_url ? `<img src="${esc(u.foto_url)}?v=${Date.now()}" alt="" style="width:38px;height:38px;object-fit:cover;border-radius:50%">` : `<span style="display:inline-grid;place-items:center;width:38px;height:38px;border-radius:50%;background:#eaf2f8;color:#173b58;font-weight:700">${esc((u.nome||"R").split(/\s+/).slice(0,2).map(x=>x[0]||"").join("").toUpperCase())}</span>`}</td><td>${esc(u.nome)}</td><td>${esc(u.email || u.username)}<br><small>${u.email ? "Acesso corporativo" : "Acesso interno"}</small></td><td>${esc(u.perfil)}</td><td>${esc(u.setor || "—")}</td><td>${esc(u.cargo || "—")}</td>
    <td>${u.ativo ? "Ativo" : "Inativo"}</td><td class="acoes-usuario">
      <button class="sec" data-acao="editar" data-id="${u.id}">Editar</button>
      ${u.email ? `<button class="sec" data-acao="assinatura" data-id="${u.id}">Visualizar assinatura de e-mail</button>` : `<button class="sec" data-acao="redefinir" data-id="${u.id}">Redefinir senha</button>`}
      <button class="sec" data-acao="revogar-sessoes" data-id="${u.id}" data-nome="${esc(u.nome)}">Encerrar sessões</button>
      <button class="sec" data-acao="status" data-id="${u.id}" data-ativo="${u.ativo ? 0 : 1}">${u.ativo ? "Desativar" : "Ativar"}</button>
      <button class="perigo" data-acao="excluir" data-id="${u.id}" data-nome="${esc(u.nome)}">Excluir</button>
    </td></tr>`).join("");
  filtrarAutenticacao();
}
function filtrarAutenticacao() {
  const filtro = document.getElementById("filtroAutenticacao").value;
  for (const linha of tu.rows) linha.hidden = Boolean(filtro && linha.dataset.autenticacao !== filtro);
}
async function candidaturas() {
  const itens = await api("admin/candidaturas");
  const status = { recebido: "Recebido", em_analise: "Em análise", entrevista: "Entrevista", aprovado: "Aprovado", reprovado: "Reprovado" };
  tc.innerHTML = itens.map((x) => `<tr><td>${new Date(x.criado_em).toLocaleDateString("pt-BR")}</td><td>${esc(x.nome)}</td><td><a href="mailto:${encodeURIComponent(x.email)}">${esc(x.email)}</a><br>${esc(x.telefone)}</td><td>${esc(x.area)}</td><td>${esc(x.cargo_pretendido || "—")}</td><td><a href="api/admin/candidaturas/${x.id}/curriculo">Baixar currículo</a></td><td><select data-candidatura="${x.id}">${Object.entries(status).map(([v,t]) => `<option value="${v}" ${x.status === v ? "selected" : ""}>${t}</option>`).join("")}</select></td></tr>`).join("") || `<tr><td colspan="7">Nenhuma candidatura recebida.</td></tr>`;
}
async function auditoria() {
  const a = await api("admin/auditoria");
  ta.innerHTML = a.map((x) => `<tr><td>${new Date(x.criado_em).toLocaleString("pt-BR")}</td><td>${esc(x.email)}</td><td>${esc(x.acao)}</td><td>${esc(x.detalhe)}</td></tr>`).join("");
}
const enviar = (f, url, erroEl, montar = form) => f.addEventListener("submit", async (e) => {
  e.preventDefault(); if (erroEl) erroEl.textContent = "";
  try { await api(url, { method: "POST", body: montar(f) }); f.reset(); await carregar(); } catch (err) { if (erroEl) erroEl.textContent = err.message; else alert(err.message); }
});

(async () => {
  const eu = await api("eu");
  if (eu.perfil === "admin") {
    soAdmin.hidden = false;
    document.getElementById("filtroAutenticacao").addEventListener("change", filtrarAutenticacao);
    const formularioEdicao = document.getElementById("formEditarUsuario");
    for (const formulario of [fu, formularioEdicao]) {
      formulario.elements.email.addEventListener("input", () => atualizarAutenticacao(formulario));
      formulario.elements.username.addEventListener("input", () => { formulario.dataset.usernameEditado = "true"; });
      formulario.elements.nome.addEventListener("input", () => {
        if (formulario.dataset.usernameEditado !== "true")
          formulario.elements.username.value = sugerirUsuario(formulario.elements.nome.value);
      });
    }
    atualizarAutenticacao(fu);
    await carregar();
    await loadCustomAccessProfiles();
    await candidaturas();
    tc.addEventListener("change", async (e) => {
      const s = e.target.closest("select[data-candidatura]");
      if (!s) return;
      try {
        await api(`admin/candidaturas/${s.dataset.candidatura}`, { method: "PATCH", body: { status: s.value } });
        await auditoria();
      } catch (err) { alert(err.message); }
    });
    fu.addEventListener("submit",async(e)=>{
      e.preventDefault();const error=document.getElementById("eu");error.textContent="";
      const data = form(fu), profileId = data.access_profile_id;
      const foto = fu.elements.foto.files[0];
      delete data.access_profile_id;
      delete data.foto;
      if (!data.senha) delete data.senha;
      data.ativo = data.ativo === "1";
      try {
        validarFotoColaborador(foto);
        const { id } = await api("admin/usuarios", { method: "POST", body: data });
        fu.reset();
        fu.dataset.usernameEditado = "false";
        atualizarAutenticacao(fu);
        await carregar();
        if (profileId && data.perfil !== "admin") await assignCustomAccessProfile(id, profileId);
        await salvarFotoColaborador(id, foto);
        await carregar();
        await loadCustomAccessProfiles();
      }catch(err){error.textContent=err.message;}
    });
    enviar(fs, "admin/setores"); enviar(fc, "admin/cargos");
    const preview = document.getElementById("previewFerramenta");
    ff.elements.imagem.addEventListener("change", () => {
      const file = ff.elements.imagem.files[0];
      if (!file) { preview.hidden = true; preview.removeAttribute("src"); return; }
      if (!["image/jpeg","image/png","image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024) {
        ff.elements.imagem.value = ""; preview.hidden = true;
        alert("Selecione JPG, PNG ou WebP de até 5 MB."); return;
      }
      preview.src = URL.createObjectURL(file); preview.hidden = false;
    });
    let editandoFerramenta = null;
    async function carregarFerramentas() {
      const { ferramentas } = await api("admin/ferramentas");
      const tbody = document.getElementById("listaFerramentas");
      tbody.innerHTML = ferramentas.map((item) => `<tr>
        <td>${item.imagem_url ? `<img class="miniatura-ferramenta" src="${esc(item.imagem_url)}" alt="">` : "—"}</td>
        <td style="white-space:normal;overflow-wrap:anywhere"><strong>${esc(item.nome)}</strong><div>${esc(item.categoria)}</div><div>${esc(item.descricao || "")}</div><div style="display:flex;flex-wrap:wrap;gap:6px"><button type="button" class="sec" data-editar-ferramenta="${item.id}">✎ Editar</button><button type="button" class="perigo" data-excluir-ferramenta="${item.id}" data-nome="${esc(item.nome)}">Excluir</button></div></td>
      </tr>`).join("") || '<tr><td colspan="5">Nenhuma ferramenta ou documento cadastrado.</td></tr>';
    }
    ff.addEventListener("submit", async (e) => {
      e.preventDefault();
      const erro = document.getElementById("ef"); erro.textContent = "";
      const d = form(ff);
      try {
        let imagem_url = editandoFerramenta?.imagem_url || null;
        const arquivo = ff.elements.imagem.files[0];
        if (arquivo) {
          const dadosImagem = new FormData();
          dadosImagem.append("imagem", arquivo);
          dadosImagem.append("descricao", "Ferramenta/documento: " + d.nome);
          const resposta = await fetch("/colaborador/api/site/midias", {
            method: "POST", credentials: "same-origin", headers: { "X-Portal": "1" }, body: dadosImagem
          });
          const enviada = await resposta.json().catch(() => ({}));
          if (!resposta.ok) throw new Error("Falha ao enviar a foto: " + (enviada.erro || ("HTTP " + resposta.status)));
          if (!enviada.id) throw new Error("O servidor recebeu a foto, mas não retornou o identificador da imagem.");
          imagem_url = "/colaborador/api/site/midias/" + enviada.id + "/arquivo";
        }
        try {
          await api("admin/ferramentas" + (editandoFerramenta ? "/" + editandoFerramenta.id : ""), { method: editandoFerramenta ? "PATCH" : "POST", body: {
            nome: d.nome, url: d.url, descricao: d.descricao, categoria: d.categoria, imagem_url,
            regras: editandoFerramenta && (editandoFerramenta.preservar || ["setor_id","cargo_id","perfil"].every(k=>String(d[k]||"")===String(editandoFerramenta.regra[k]||""))) ? undefined : (d.setor_id || d.cargo_id || d.perfil ? [{ setor_id: d.setor_id, cargo_id: d.cargo_id, perfil: d.perfil }] : [{}])
          }});
        } catch (falhaCadastro) {
          throw new Error("A foto foi enviada, mas o cadastro não foi salvo: " + falhaCadastro.message);
        }
        cancelarEdicao();
        await carregarFerramentas();
        alert("Ferramenta ou documento cadastrado com sucesso.");
      } catch (err) { erro.textContent = err.message; }
    });
    const cancelar = document.createElement("button");
    cancelar.type="button"; cancelar.className="sec"; cancelar.textContent="Cancelar edição"; cancelar.hidden=true;
    ff.querySelector("[type=submit]").after(cancelar);
    function cancelarEdicao(){
      editandoFerramenta=null;ff.reset();preview.hidden=true;preview.removeAttribute("src");cancelar.hidden=true;
      ff.querySelector("[type=submit]").textContent="Salvar ferramenta";
      for(const k of ["setor_id","cargo_id","perfil"])ff.elements[k].disabled=false;
    }
    cancelar.onclick=cancelarEdicao;
    document.getElementById("listaFerramentas").addEventListener("click", async (e) => {
      const editar=e.target.closest("[data-editar-ferramenta]");
      if(editar){
        try{
          const {ferramentas,regras}=await api("admin/ferramentas");
          const item=ferramentas.find(x=>String(x.id)===editar.dataset.editarFerramenta);
          if(!item)throw Error("Cadastro não encontrado.");
          const rr=(regras||[]).filter(x=>String(x.ferramenta_id)===String(item.id));
          cancelarEdicao();editandoFerramenta={...item,regra:rr[0]||{},preservar:rr.length>1};
          for(const k of ["nome","url","descricao","categoria"])ff.elements[k].value=item[k]||"";
          for(const k of ["setor_id","cargo_id","perfil"]){
            ff.elements[k].value=editandoFerramenta.regra[k]||"";
            if(editandoFerramenta.regra[k]&&!ff.elements[k].value)editandoFerramenta.preservar=true;
          }
          if(editandoFerramenta.preservar){for(const k of ["setor_id","cargo_id","perfil"])ff.elements[k].disabled=true;alert("Permissões especiais serão preservadas.");}
          if(item.imagem_url){preview.src=item.imagem_url;preview.hidden=false;}
          ff.querySelector("[type=submit]").textContent="Salvar alterações";cancelar.hidden=false;
          ff.scrollIntoView({behavior:"smooth",block:"start"});ff.elements.nome.focus();
        }catch(err){alert(err.message);}
        return;
      }
      const b = e.target.closest("button[data-excluir-ferramenta]");
      if (!b) return;
      if (!confirm(`Deseja excluir definitivamente "${b.dataset.nome}"? A imagem continuará na biblioteca de mídias e poderá ser reutilizada.`)) return;
      try {
        await api("admin/ferramentas/" + b.dataset.excluirFerramenta, { method: "DELETE" });
        await carregarFerramentas();
      } catch (err) { alert(err.message); }
    });
    await carregarFerramentas();
    const dialog = document.getElementById("editarUsuario");
    const editarForm = document.getElementById("formEditarUsuario");
    tu.addEventListener("click", async (e) => {
      const b = e.target.closest("button[data-id]"); if (!b) return;
      const id = b.dataset.id;
      try {
        if (b.dataset.acao === "assinatura") {
          await abrirAssinaturaColaborador(id);
          return;
        }
        if (["editar", "redefinir"].includes(b.dataset.acao)) {
          const usuarios = await api("admin/usuarios");
          const u = usuarios.find((item) => String(item.id) === String(id));
          if (!u) throw new Error("Colaborador não encontrado.");
          editarForm.elements.id.value = u.id;
          editarForm.elements.nome.value = u.nome || "";
          if(editarForm.elements.foto)editarForm.elements.foto.value="";
          const fotoPreview=document.getElementById("previewFotoUsuario");
          if(fotoPreview){fotoPreview.hidden=!u.foto_url;if(u.foto_url)fotoPreview.src=u.foto_url+"?v="+Date.now();}
          editarForm.elements.email.value = u.email || "";
          editarForm.elements.username.value = u.username || "";
          editarForm.elements.senha.value = "";
          editarForm.dataset.tinhaEmail = String(Boolean(u.email));
          editarForm.dataset.usernameEditado = String(Boolean(u.username));
          atualizarAutenticacao(editarForm);
          editarForm.elements.perfil.value = u.perfil || "colaborador";
          await loadCustomAccessProfiles();
          editarForm.elements.access_profile_id.value=String(customAccessAssignments.find(a=>String(a.user_id)===String(u.id))?.profile_id||"");
          editarForm.elements.access_profile_id.disabled=u.perfil==="admin";
          editarForm.elements.setor_id.value = u.setor_id || "";
          editarForm.elements.cargo_id.value = u.cargo_id || "";
          dialog.showModal();
          if (b.dataset.acao === "redefinir") editarForm.elements.senha.focus();
          return;
        }
        if (b.dataset.acao === "revogar-sessoes") {
          if (!confirm("Encerrar todas as sessões de " + b.dataset.nome + "? O próximo acesso exigirá login. A senha e as permissões não serão alteradas.")) return;
          b.disabled = true;
          try {
            await api(`admin/usuarios/${id}/revogar-sessoes`, { method: "POST" });
            if (String(eu.id) === String(id)) location.replace("/colaborador/");
            else alert("Sessões encerradas com sucesso.");
          } finally { b.disabled = false; }
          return;
        }
        if (b.dataset.acao === "status") {
          await api(`admin/usuarios/${id}`, { method: "PATCH", body: { ativo: b.dataset.ativo === "1" } });
          await carregar();
          return;
        }
        if (b.dataset.acao === "excluir") {
          if (!confirm(`Tem certeza de que deseja excluir definitivamente o cadastro de ${b.dataset.nome}? Essa ação não poderá ser desfeita.`)) return;
          await api(`admin/usuarios/${id}`, { method: "DELETE" });
          await carregar();
        }
      } catch (err) { alert(err.message); }
    });
    editarForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const dados = Object.fromEntries(new FormData(editarForm));
      const foto = editarForm.elements.foto?.files?.[0] || null;
      delete dados.foto;
      if (!dados.senha) delete dados.senha;
      const id = dados.id;
      delete dados.id;
      const customProfileId=dados.access_profile_id;delete dados.access_profile_id;
      dados.setor_id = dados.setor_id || null;
      dados.cargo_id = dados.cargo_id || null;
      const erro = document.getElementById("erroEditarUsuario");
      erro.textContent = "";
      try {
        validarFotoColaborador(foto);
        await api(`admin/usuarios/${id}`, { method: "PATCH", body: dados });
        editarForm.elements.senha.value = "";
        await salvarFotoColaborador(id, foto);
        if(dados.perfil!=="admin")await assignCustomAccessProfile(id,customProfileId);
        dialog.close();
        await carregar();
      } catch (err) { erro.textContent = err.message; }
    });
  }
  document.getElementById("cancelarEdicao")?.addEventListener("click", () => document.getElementById("editarUsuario").close());
  await auditoria().catch(() => (location.href = "painel.html"));
})();


async function abrirAssinaturaColaborador(id) {
  const dialog = document.getElementById("assinaturaColaborador");
  const form = document.getElementById("formAssinaturaColaborador");
  const preview = document.getElementById("previaAssinaturaColaborador");
  const status = document.getElementById("erroAssinaturaColaborador");
  const submit = form.querySelector('button[type="submit"]');
  const endpoint = "email-corporativo/admin/assinaturas/" + encodeURIComponent(id);

  const salvarContatos = document.getElementById("salvarContatosOficiais");
  const telefone = document.getElementById("assinatura-oficial-telefone");
  const whatsapp = document.getElementById("assinatura-oficial-whatsapp");

  function atualizarPrevia(dados) {
    telefone.value = dados.contatosOficiais.telefone;
    whatsapp.value = dados.contatosOficiais.whatsapp;
    preview.innerHTML = dados.html;
    if (dados.imagem) {
      const image = new Image();
      image.src = dados.imagem;
      image.alt = "Assinatura atualmente usada";
      image.style.maxWidth = "100%";
      preview.replaceChildren(image);
    }
  }

  function preencher(dados) {
    atualizarPrevia(dados);
    for (const input of form.querySelectorAll("input[name]")) {
      input.value = dados.personalizados[input.name] || "";
      input.placeholder = dados.cadastro[input.name] || "";
    }
    for (const checkbox of form.querySelectorAll("[data-visibilidade]")) {
      checkbox.checked = Boolean(dados.visibilidade[checkbox.dataset.visibilidade]);
    }
    document.getElementById("orientacaoAssinatura").textContent = dados.imagem
      ? "Esta caixa usa uma imagem personalizada. Salvar o modelo ativa o carimbo com os dados abaixo."
      : "Marque os campos que devem aparecer na assinatura. Os dados dos campos desmarcados continuam salvos.";
  }

  preencher(await api(endpoint));
  status.textContent = "";
  document.getElementById("fecharAssinatura").onclick = () => dialog.close();
  salvarContatos.onclick = async () => {
    if (!confirm("Atualizar o telefone e o WhatsApp oficiais para todas as assinaturas geradas?")) return;
    salvarContatos.disabled = true;
    submit.disabled = true;
    status.textContent = "";
    try {
      await api("email-corporativo/admin/assinatura-contatos", {
        method: "PUT", body: { telefone: telefone.value, whatsapp: whatsapp.value },
      });
      atualizarPrevia(await api(endpoint));
      status.textContent = "Números oficiais atualizados.";
    } catch (error) {
      status.textContent = error.message;
    } finally {
      salvarContatos.disabled = false;
      submit.disabled = false;
    }
  };
  form.onsubmit = async event => {
    event.preventDefault();
    submit.disabled = true;
    salvarContatos.disabled = true;
    status.textContent = "";
    try {
      const body = Object.fromEntries(new FormData(form));
      body.visibilidade = Object.fromEntries(
        Array.from(form.querySelectorAll("[data-visibilidade]"), checkbox => [checkbox.dataset.visibilidade, checkbox.checked])
      );
      await api(endpoint, { method: "PUT", body });
      preencher(await api(endpoint));
      status.textContent = "Assinatura salva.";
    } catch (error) {
      status.textContent = error.message;
    } finally {
      submit.disabled = false;
      salvarContatos.disabled = false;
    }
  };
  dialog.showModal();
}

// Acompanhamento das etapas da OP. Todas as alterações são persistidas pela API industrial.
const paths = {
  flow: '<path d="M5 3v18M5 6h13M5 12h13M5 18h13"/><circle cx="5" cy="6" r="2"/><circle cx="5" cy="12" r="2"/><circle cx="5" cy="18" r="2"/>',
  settings: '<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="3"/><circle cx="15" cy="17" r="3"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  play: '<path d="m8 4 12 8-12 8Z"/>',
  pause: '<path d="M8 4v16M16 4v16"/>',
  camera: '<path d="M3 6h4l2-3h6l2 3h4v15H3Z"/><circle cx="12" cy="13" r="4"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8" cy="8" r="2"/><path d="m3 18 6-6 4 4 3-3 5 5"/>',
  user: '<circle cx="12" cy="7" r="4"/><path d="M4 22v-3a8 8 0 0 1 16 0v3"/>',
  save: '<path d="M3 3h14l4 4v14H3ZM7 3v7h10V3M7 21v-7h10v7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  up: '<path d="m6 14 6-6 6 6"/>',
  down: '<path d="m6 10 6 6 6-6"/>',
  trash: '<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/>',
};
const icon = (key) => `<svg class="op-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${paths[key] || paths.flow}</svg>`;
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const duration = (value) => {
  const seconds = Math.max(0, Math.floor(Number(value) || 0));
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(n => String(n).padStart(2, '0')).join(':');
};
const stamp = (value) => value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString('pt-BR', {timeZone:'America/Sao_Paulo', day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit'}) : '—';
const stateClass = (status) => ({'Em execução':'running','Concluída':'done','Pausada':'paused','Retrabalho':'rework'}[status] || 'pending');
const closed = (order) => ['Concluída','Cancelada'].includes(order.status);
const responsibleIds = (step) => (step.responsaveis || []).map(p => Number(typeof p === 'object' ? p.id : p));
const idOf = (order, step, index) => step.id || `op-${order.id}-etapa-${index + 1}`;
const stepChecks = (step) => step.checklist || [];
const personName = (person) => typeof person === 'string' ? person : person?.nome || '';
const fingerprint = (step) => JSON.stringify({status:step.status,nome:step.nome,descricao:step.descricao,obs:step.obs,checklist:step.checklist,responsaveis:step.responsaveis,historico:step.historico,fotoObrigatoria:step.fotoObrigatoria});

export function createExecution(ctx) {
  let timer, target, order, permissions, loadedAt, currentId, team, suppressCapture = false;
  const selection = new Map(), drafts = new Map(), snapshotAnchors = new WeakMap();
  const root = '/colaborador/api/oficina/industrial';
  const draftKey = (step, index) => `${order.id}:${idOf(order, step, index)}`;
  const stop = () => { clearInterval(timer); timer = undefined; };
  const canEdit = () => !!permissions?.etapa && !closed(order) && !order.provisoria;
  const canConfigure = () => !!permissions?.roteiro && !closed(order) && !order.provisoria && !order.prontas;
  const nowSeconds = (step) => Number(step.segundos || 0) + (step.status === 'Em execução' && step.rodandoDesde && !closed(order) ? Math.max(0, (performance.now() - loadedAt) / 1000) : 0);
  const stepPhotoIds = (step) => [...new Set([...(step.fotos || []).map(f => typeof f === 'object' ? f.id : f), ...(step.historico || []).map(h => h.foto)].filter(Boolean))];
  function updateClocks() {
    if (!target?.isConnected) return stop();
    const stages = order.etapas || [];
    target.querySelectorAll('[data-op-clock]').forEach(el => {
      const i = Number(el.dataset.opClock), step = stages[i];
      if (step) el.textContent = duration(nowSeconds(step));
    });
    const sum = target.querySelector('[data-op-total]');
    if (sum) sum.textContent = duration(stages.reduce((n, step) => n + nowSeconds(step), 0));
  }
  function capture(force = false) {
    if (!target?.isConnected) return;
    const form = target.querySelector('.op-step-editor');
    if (!form || !order || (!force && form.dataset.dirty !== 'true')) return;
    const index = Number(form.dataset.index), step = order.etapas[index];
    if (!step) return;
    const old = drafts.get(draftKey(step,index));
    drafts.set(draftKey(step,index), {
      descricao: form.querySelector('[name=descricao]').value,
      obs: form.querySelector('[name=obs]').value,
      feitos: [...form.querySelectorAll('[data-op-check]')].map(c => c.checked),
      checkIds: stepChecks(step).map((c,i) => c.id || 'index-' + i),
      baseline: form._baseline || old?.baseline || fingerprint(step),
      responsaveis: [...form.querySelectorAll('[data-op-person]:checked')].map(c => Number(c.value)),
      file: form._file || old?.file || null,
      dirty: form.dataset.dirty === 'true',
    });
  }
  function stageButton(step,index) {
    const id = idOf(order,step,index), done = step.status === 'Concluída';
    const checks = stepChecks(step), completed = checks.filter(c => c.feito).length;
    return `<button type="button" class="op-step-row ${stateClass(step.status)} ${id === currentId ? 'selected' : ''}" data-op-select="${index}" aria-pressed="${id === currentId}"><span class="op-step-number">${done ? icon('check') : index + 1}</span><span class="op-step-name"><b>${esc(step.nome)}</b><small>${checks.length ? `${completed}/${checks.length} itens · ` : ''}<span data-op-clock="${index}">${duration(nowSeconds(step))}</span></small></span><span class="op-state ${stateClass(step.status)}">${esc(step.status)}</span></button>`;
  }
  function renderFrame() {
    const stages = order.etapas || [], done = stages.filter(s => s.status === 'Concluída').length;
    const percent = stages.length ? Math.round(done * 100 / stages.length) : 0;
    const current = stages.find(s => s.status === 'Em execução') || stages.find(s => s.status !== 'Concluída');
    const planned = stages.reduce((n,s) => n + (Number(s.previstoMinutos) || 0), 0);
    const complete = stages.length > 0 && done === stages.length;
    const quality = complete && order.execucao?.prontaParaQualidade !== false && ['Em teste','Parcial'].includes(order.status);
    target.innerHTML = `<section class="op-execution" aria-label="Acompanhamento da execução"><div class="op-execution-heading"><div><h2>${icon('flow')} Etapas e execução</h2><p>Defina o trabalho, acompanhe cada processo e registre o tempo de fabricação.</p></div>${canConfigure() ? `<button type="button" data-op-config>${icon('settings')} Configurar execução</button>` : ''}</div><div class="op-execution-metrics"><div><span>Etapas concluídas</span><strong>${done}<small> de ${stages.length}</small></strong></div><div><span>Etapa atual</span><strong class="op-current-name">${esc(current?.nome || (complete ? 'Execução concluída' : 'Definir roteiro'))}</strong></div><div><span>${icon('clock')} Tempo efetivo das etapas</span><strong data-op-total>${duration(stages.reduce((n,s) => n + nowSeconds(s), 0))}</strong></div><div><span>Tempo previsto do roteiro</span><strong>${planned ? duration(planned * 60) : 'Não definido'}</strong></div></div><div class="op-progress-caption"><b>Progresso da execução</b><b>${percent}%</b></div><div class="op-progress" role="progressbar" aria-label="Etapas concluídas" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}"><i style="width:${percent}%"></i></div><div class="op-timeline" aria-label="Linha de execução">${stages.map((step,i) => `<button type="button" data-op-select="${i}" class="op-timepoint ${stateClass(step.status)} ${idOf(order,step,i) === currentId ? 'selected' : ''}" aria-label="Etapa ${i+1}: ${esc(step.nome)} — ${esc(step.status)}"><span>${step.status === 'Concluída' ? icon('check') : i + 1}</span><b>${esc(step.nome)}</b><small>${esc(step.status)}</small></button>`).join('')}</div>${quality ? `<div class="op-complete-banner">${icon('check')}<div><b>Processos concluídos. Produto liberado para inspeção.</b><small>A qualidade aprova cada unidade antes da entrada do produto pronto no estoque.</small></div>${permissions.qualidade ? '<button type="button" class="primary" data-op-quality>Inspecionar unidade</button>' : ''}</div>` : `<p class="op-execution-note">${order.execucao?.sequencial ? 'As etapas seguem a sequência do roteiro. ' : 'As etapas podem ser executadas em paralelo. '}O tempo efetivo soma os períodos trabalhados, sem as pausas. ${order.quantidade > 1 ? 'Este roteiro acompanha o lote de ' + esc(order.quantidade) + ' unidades. ' : ''}Unidades prontas: <b>${esc(order.prontas || 0)}/${esc(order.quantidade)}</b>.</p>`}${complete && order.execucao?.prontaParaQualidade === false && !closed(order) ? '<p class="op-blocked">Execução concluída. Confira os materiais retirados e os requisitos das etapas para liberar a inspeção.</p>' : ''}${stages.some(step=>step.tempoIncompleto) ? '<p class="op-blocked">Há registros antigos sem horário de início. O tempo exibido considera apenas os períodos identificados no histórico.</p>' : ''}<div class="op-execution-grid"><div class="op-step-list"><h3>Processos (${stages.length})</h3>${stages.map(stageButton).join('') || '<p class="op-empty">Configure as etapas para acompanhar a fabricação do início ao fim.</p>'}</div><div class="op-step-detail"></div></div></section>`;
    target.querySelectorAll('[data-op-select]').forEach(button => button.onclick = () => {
      capture();
      currentId = idOf(order,stages[Number(button.dataset.opSelect)],Number(button.dataset.opSelect));
      selection.set(order.id,currentId);
      renderFrame();
    });
    target.querySelector('[data-op-config]')?.addEventListener('click', () => ctx.guard(configure));
    target.querySelector('[data-op-quality]')?.addEventListener('click', () => ctx.guard(() => ctx.inspecionar(order)));
    renderDetail();
    updateClocks();
  }
  function renderDetail() {
    const panel = target.querySelector('.op-step-detail'), stages = order.etapas || [];
    const index = stages.findIndex((s,i) => idOf(order,s,i) === currentId), step = stages[index];
    if (!step) { panel.innerHTML = '<div class="op-empty">Selecione ou crie uma etapa de execução.</div>'; return; }
    const key = draftKey(step,index), draft = drafts.get(key), checks = stepChecks(step);
    const conflict = !!draft?.baseline && draft.baseline !== fingerprint(step);
    const draftMarks = new Map((draft?.checkIds || []).map((id,i) => [id,draft.feitos[i]]));
    const checkValue = (check,i) => draftMarks.get(check.id || 'index-' + i) ?? check.feito;
    const editable = canEdit() && step.status !== 'Concluída';
    const history = step.historico || [], photos = stepPhotoIds(step);
    const selectedPeople = new Set(draft?.responsaveis || responsibleIds(step));
    const people = new Map([...(team || []).map(p => [Number(p.id),p]), ...(step.responsaveis || []).filter(p => p && typeof p === 'object').map(p => [Number(p.id),p])]);
    const prior = stages.slice(0,index).filter(s => s.status !== 'Concluída');
    const sequenceBlocked = !!order.execucao?.sequencial && prior.length > 0;
    const commands = {'Pendente':['Iniciar'],'Retrabalho':['Iniciar'],'Pausada':['Retomar'],'Em execução':['Pausar','Concluir']}[step.status] || [];
    panel.innerHTML = `<div class="op-step-detail-heading"><div><small>Etapa ${index + 1} de ${stages.length}</small><h3>${esc(step.nome)}</h3></div><span class="op-state ${stateClass(step.status)}">${esc(step.status)}</span></div><div class="op-step-times"><span>${icon('clock')} Efetivo <b data-op-clock="${index}">${duration(nowSeconds(step))}</b></span><span>Previsto <b>${step.previstoMinutos ? duration(step.previstoMinutos * 60) : 'Não definido'}</b></span><span>Início <b>${stamp(step.iniciadaEm)}</b></span><span>Conclusão <b>${stamp(step.concluidaEm)}</b></span></div>${conflict ? `<div class="op-draft-conflict" role="alert"><b>A etapa foi atualizada enquanto havia alterações não salvas.</b><p>Seu rascunho foi preservado. Confira os dados atuais antes de reaplicar os campos abaixo.</p><details><summary>Ver dados atuais do servidor</summary><p><b>Descrição:</b> ${esc(step.descricao || '—')}</p><p><b>Observações:</b> ${esc(step.obs || history.at(-1)?.obs || '—')}</p><p><b>Checklist:</b> ${checks.map(c => `${c.feito ? '✓' : '○'} ${esc(c.nome)}`).join(' · ') || 'Sem itens'}</p></details><div><button type="button" data-op-discard-draft>Usar dados atuais</button>${editable ? '<button type="button" data-op-review-draft>Conferi os dados · revisar meu rascunho</button>' : '<small>Esta etapa está encerrada ou sem permissão de edição.</small>'}</div></div>` : ''}<div class="op-step-editor" data-index="${index}" data-dirty="${draft?.dirty ? 'true' : 'false'}"><label>Descrição da atividade<textarea name="descricao" rows="3" maxlength="3000" ${editable ? '' : 'readonly'} placeholder="O que precisa ser feito nesta etapa">${esc(draft?.descricao ?? step.descricao ?? '')}</textarea></label><div class="op-section-label">${icon('user')} Responsáveis</div><div class="op-person-summary">${[...selectedPeople].map(id => `<span class="op-person-chip">${esc(people.get(id)?.nome || 'Colaborador #' + id)}</span>`).join('') || '<small>Nenhum responsável selecionado.</small>'}</div><details class="op-team-picker" ${!editable ? 'hidden' : ''}><summary>Selecionar responsáveis</summary><div class="op-team-list">${people.size ? [...people.values()].map(p => `<label class="op-checkbox"><input type="checkbox" data-op-person value="${Number(p.id)}" ${selectedPeople.has(Number(p.id)) ? 'checked' : ''} ${editable ? '' : 'disabled'}><span>${esc(p.nome)}</span></label>`).join('') : '<small>Abra para consultar os colaboradores.</small>'}</div></details><div class="op-section-label">${icon('check')} Checklist da etapa <small>${checks.filter(c=>c.obrigatorio).length} obrigatório(s)</small></div><div class="op-checklist">${checks.map((check,i) => `<label class="op-check-item ${checkValue(check,i) ? 'checked' : ''}"><input type="checkbox" data-op-check="${i}" ${checkValue(check,i) ? 'checked' : ''} ${editable ? '' : 'disabled'}><span><b>${esc(check.nome)}</b><small>${check.obrigatorio ? 'Obrigatório' : 'Opcional'}${check.feito ? ' · ' + esc(personName(check.autor) || 'Marcado') + (check.em ? ' · ' + stamp(check.em) : '') : ''}</small></span></label>`).join('') || '<p class="op-muted">Nenhum item definido. Adicione o checklist em Configurar execução.</p>'}</div><div class="op-section-label">${icon('camera')} Registro de execução ${step.fotoObrigatoria ? '<span class="op-required">Foto obrigatória</span>' : '<small>Fotos opcionais</small>'}</div><div class="op-photo-gallery">${photos.map((id,i) => `<a href="${root}/arquivos/${Number(id)}?visualizar=1" target="_blank" rel="noopener" class="op-photo"><img src="${root}/arquivos/${Number(id)}?visualizar=1" alt="Evidência ${i+1} da etapa ${esc(step.nome)}" loading="lazy"><span>Ver evidência ${i+1}</span></a>`).join('')}</div>${editable ? `<div class="op-photo-actions"><button type="button" data-op-camera>${icon('camera')} Tirar foto</button><button type="button" data-op-gallery>${icon('image')} Selecionar da galeria</button><input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" data-op-camera-input hidden><input type="file" accept="image/jpeg,image/png,image/webp" data-op-gallery-input hidden></div><p class="op-photo-selection" aria-live="polite"></p>` : ''}<label>Observações <textarea name="obs" rows="3" maxlength="3000" ${editable ? '' : 'readonly'} placeholder="Anotações da execução; ao pausar, informe o motivo">${esc(draft?.obs ?? step.obs ?? history.at(-1)?.obs ?? '')}</textarea></label><p class="op-unsaved" ${draft?.dirty ? '' : 'hidden'}>Alterações ainda não salvas.</p>${sequenceBlocked && editable ? `<p class="op-blocked">Conclua primeiro: ${prior.map(s=>esc(s.nome)).join(', ')}.</p>` : ''}<p class="op-validation" aria-live="polite"></p>${editable ? `<div class="op-stage-actions">${commands.map(command => `<button type="button" class="${command === 'Concluir' ? 'op-green' : command === 'Pausar' ? '' : 'primary'}" data-op-command="${command}" ${(sequenceBlocked && command !== 'Pausar') ? 'disabled' : ''}>${icon(command === 'Pausar' ? 'pause' : command === 'Concluir' ? 'check' : 'play')}${command === 'Concluir' ? 'Concluir etapa' : command === 'Iniciar' ? 'Iniciar etapa' : command}</button>`).join('')}<button type="button" data-op-command="Salvar">${icon('save')} Salvar alterações</button></div>` : '<p class="op-muted">Registros preservados para consulta.</p>'}</div><details class="op-stage-history"><summary>Histórico da etapa (${history.length})</summary>${history.slice().reverse().map(h => `<div class="op-history-entry"><b>${esc(h.comando || h.acao || 'Registro')}</b><small>${esc(h.autor || '')} · ${stamp(h.em)}</small>${h.obs ? `<p>${esc(h.obs)}</p>` : ''}${h.foto ? `<a href="${root}/arquivos/${Number(h.foto)}" target="_blank" rel="noopener">Baixar evidência</a>` : ''}</div>`).join('') || '<p class="op-muted">A execução ainda não foi iniciada.</p>'}</details>`;
    const form = panel.querySelector('.op-step-editor');
    form._file = draft?.file || null;
    form._baseline = draft?.baseline || fingerprint(step);
    panel.querySelector('[data-op-discard-draft]')?.addEventListener('click',()=>{drafts.delete(key);renderDetail();});
    panel.querySelector('[data-op-review-draft]')?.addEventListener('click',()=>{
      capture(true);
      drafts.get(key).baseline=fingerprint(step);
      renderDetail();
    });
    function markDirty() {
      form.dataset.dirty = 'true'; form.querySelector('.op-unsaved').hidden = false;
    }
    function validateCompletion() {
      const missing = checks.filter((c,i) => c.obrigatorio && !form.querySelector(`[data-op-check="${i}"]`).checked).length;
      const lastRework = history.findLastIndex(h => h.comando === 'Retrabalho');
      const validPhoto = step.fotoExecucaoValida ?? history.slice(lastRework + 1).some(h => h.foto && h.fotoTipo === 'imagem');
      const needsPhoto = step.fotoObrigatoria && !validPhoto && !form._file;
      const finish = form.querySelector('[data-op-command="Concluir"]');
      if (finish) finish.disabled = !!(missing || needsPhoto || sequenceBlocked || conflict);
      if (conflict) form.querySelectorAll('[data-op-command]').forEach(button=>{button.disabled=true;});
      const selected = [...form.querySelectorAll('[data-op-person]:checked')].map(c => Number(c.value));
      form.querySelector('.op-person-summary').innerHTML = selected.map(id => `<span class="op-person-chip">${esc(people.get(id)?.nome || 'Colaborador #' + id)}</span>`).join('') || '<small>Nenhum responsável selecionado.</small>';
      const details = [];
      if (missing) details.push(`${missing} item(ns) obrigatório(s) pendente(s)`);
      if (needsPhoto) details.push('anexe a foto obrigatória');
      form.querySelector('.op-validation').textContent = details.length ? 'Para concluir: ' + details.join(' e ') + '.' : '';
      form.querySelectorAll('[data-op-check]').forEach(c => c.closest('label').classList.toggle('checked',c.checked));
      const photoLabel = form.querySelector('.op-photo-selection');
      if (photoLabel) photoLabel.textContent = form._file ? `${form._file.name} · será enviada ao salvar a etapa` : 'JPG, PNG ou WebP, até 5 MB por foto.';
    }
    form.addEventListener('input',markDirty);
    form.addEventListener('change',() => { markDirty(); validateCompletion(); });
    const picker = form.querySelector('.op-team-picker');
    picker?.addEventListener('toggle', () => {
      if (!picker.open || team) return;
      ctx.guard(async () => {
        capture();
        team = await ctx.api('/equipe');
        if (!Array.isArray(team)) team = [];
        if (!target?.isConnected || currentId !== idOf(order,step,index)) return;
        renderDetail();
        target.querySelector('.op-team-picker').open = true;
      });
    });
    function selectPhoto(input) {
      const file = input.files?.[0];
      if (!file) return;
      if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
        input.value = '';
        return ctx.guard(() => { throw Error('Selecione JPG, PNG ou WebP de até 5 MB.'); });
      }
      form._file = file; markDirty(); validateCompletion();
    }
    for (const kind of ['camera','gallery']) {
      const input = form.querySelector(`[data-op-${kind}-input]`);
      form.querySelector(`[data-op-${kind}]`)?.addEventListener('click', () => input.click());
      input?.addEventListener('change',() => selectPhoto(input));
    }
    panel.querySelectorAll('.op-photo img').forEach(img => img.addEventListener('error',() => { img.hidden = true; }));
    form.querySelectorAll('[data-op-command]').forEach(button => button.onclick = () => ctx.guard(async () => {
      const command = button.dataset.opCommand;
      if (conflict) throw Error('Confira a atualização da etapa antes de salvar o rascunho.');
      if (command === 'Pausar' && !form.querySelector('[name=obs]').value.trim()) throw Error('Informe o motivo da pausa em Observações.');
      capture(true);
      const payload = drafts.get(key);
      drafts.delete(key);
      suppressCapture = true;
      try {
        await ctx.execute('etapa', { id:order.id, etapa:index + 1, etapaId:idOf(order,step,index), comando:command, descricao:payload.descricao, obs:payload.obs, feitos:payload.feitos, responsaveis:payload.responsaveis }, payload.file);
      } catch (error) { drafts.set(key,payload); throw error; } finally { suppressCapture = false; }
    }));
    validateCompletion();
  }
  async function configure() {
    capture();
    const currentOrder = order;
    team ??= await ctx.api('/equipe');
    const models = (order.etapas || []).map((step,index) => ({
      id:idOf(order,step,index), nome:step.nome, descricao:step.descricao || '', previstoMinutos:Number(step.previstoMinutos || 0),
      checklist:stepChecks(step).map((c,i) => ({id:c.id, nome:c.nome, obrigatorio:c.obrigatorio !== false, _feito:!!c.feito})),
      responsaveis:responsibleIds(step), fotoObrigatoria:!!step.fotoObrigatoria,
      _status:step.status, _locked:step.status === 'Concluída', _started:!!step.historico?.length,
      _material:(order.linhas || []).some(l=>l.etapa === step.nome), _people:step.responsaveis || [],
    }));
    let sequential = order.execucao?.sequencial !== false;
    const people = new Map([...(team || []).map(p=>[Number(p.id),p]), ...models.flatMap(m=>m._people).filter(p=>typeof p === 'object').map(p=>[Number(p.id),p])]);
    const configHtml = `<div class="op-config"><p>Defina os processos desta OP na ordem de fabricação. Etapas com apontamentos ou materiais vinculados são preservadas.</p><label class="op-checkbox"><input type="checkbox" id="op-sequential" ${sequential ? 'checked' : ''}><span>Executar na sequência do roteiro</span></label><div id="op-config-list"></div><button type="button" id="op-add-stage">${icon('plus')} Adicionar etapa</button><p class="op-muted">Concluir todas as etapas libera a inspeção de qualidade. A entrada do produto pronto segue a aprovação de cada unidade.</p></div>`;
    ctx.modal('Configurar execução · OP-' + order.id, configHtml, async () => {
      readModels();
      if (!models.length) throw Error('Adicione pelo menos uma etapa de execução.');
      const names = models.map(m=>m.nome.trim().toLocaleLowerCase('pt-BR'));
      if (names.some(n=>!n)) throw Error('Informe o nome de todas as etapas.');
      if (new Set(names).size !== names.length) throw Error('Use nomes diferentes para cada etapa.');
      for (const m of models) {
        if (!Number.isFinite(m.previstoMinutos) || m.previstoMinutos < 0 || m.previstoMinutos > 525600) throw Error('Informe uma previsão válida em minutos.');
        if (m.checklist.some(c=>!c.nome.trim())) throw Error('Preencha os itens do checklist ou remova os itens vazios.');
      }
      const data = { id:currentOrder.id, sequencial:sequential, etapas:models.map(m=>({
        ...(m.id ? {id:m.id} : {}), nome:m.nome.trim(), descricao:m.descricao, previstoMinutos:m.previstoMinutos,
        responsaveis:m.responsaveis, fotoObrigatoria:m.fotoObrigatoria,
        checklist:m.checklist.map(c=>({...c,id:c.id || undefined,nome:c.nome.trim(),obrigatorio:!!c.obrigatorio,_feito:undefined})),
      })) };
      // A configuração não apaga observações/fotos ainda não enviadas. Ao recarregar,
      // o fingerprint pede uma revisão se o roteiro mudou a etapa desse rascunho.
      suppressCapture = true;
      try { await ctx.execute('roteiro',data); }
      finally { suppressCapture = false; }
    },'Salvar roteiro');
    function readModels() {
      sequential = document.getElementById('op-sequential').checked;
      document.querySelectorAll('#op-config-list .op-config-card').forEach((card,i) => {
        const m = models[i];
        m.nome = card.querySelector('[data-cfg=name]').value;
        m.descricao = card.querySelector('[data-cfg=description]').value;
        m.previstoMinutos = Number(card.querySelector('[data-cfg=minutes]').value);
        m.fotoObrigatoria = card.querySelector('[data-cfg=photo]').checked;
        m.responsaveis = [...card.querySelectorAll('[data-cfg-person]:checked')].map(c=>Number(c.value));
        card.querySelectorAll('.op-config-check').forEach((row,j) => {
          m.checklist[j].nome = row.querySelector('[data-cfg=checkname]').value;
          m.checklist[j].obrigatorio = row.querySelector('[data-cfg=required]').checked;
        });
      });
    }
    function drawModels(focusIndex) {
      document.getElementById('op-config-list').innerHTML = models.map((m,i) => `<div class="op-config-card" data-config-index="${i}"><div class="op-config-card-top"><strong>${i+1}. ${esc(m.nome || 'Nova etapa')}</strong><div><button type="button" data-move="-1" title="Mover etapa para cima" ${!i || m._started || m._locked || models[i-1]?._started || models[i-1]?._locked ? 'disabled' : ''}>${icon('up')}</button><button type="button" data-move="1" title="Mover etapa para baixo" ${i === models.length-1 || m._started || m._locked || models[i+1]?._started || models[i+1]?._locked ? 'disabled' : ''}>${icon('down')}</button><button type="button" data-remove-stage title="Remover etapa" ${m._material || m._started || m._locked || models.slice(i+1).some(next=>next._started || next._locked) ? 'disabled' : ''}>${icon('trash')}</button></div></div>${m._locked ? '<p class="op-config-lock">Etapa concluída: registros preservados.</p>' : m._material || m._started ? '<p class="op-config-lock">Etapa vinculada a materiais ou apontamentos. Seu nome e histórico são preservados.</p>' : ''}<div class="op-config-grid"><label>Nome da etapa<input data-cfg="name" maxlength="140" value="${esc(m.nome)}" required ${m._locked || m._material || m._started ? 'readonly' : ''}></label><label>Tempo previsto (minutos)<input data-cfg="minutes" type="number" min="0" max="525600" step="0.01" value="${m.previstoMinutos}" ${m._locked ? 'readonly' : ''}></label></div><label>Descrição da atividade<textarea data-cfg="description" rows="2" maxlength="3000" ${m._locked ? 'readonly' : ''}>${esc(m.descricao)}</textarea></label><label class="op-checkbox"><input type="checkbox" data-cfg="photo" ${m.fotoObrigatoria ? 'checked' : ''} ${m._locked ? 'disabled' : ''}><span>Exigir foto para concluir esta etapa</span></label><details class="op-config-people"><summary>Responsáveis (${m.responsaveis.length})</summary><div class="op-team-list">${[...people.values()].map(p=>`<label class="op-checkbox"><input type="checkbox" data-cfg-person value="${Number(p.id)}" ${m.responsaveis.includes(Number(p.id)) ? 'checked' : ''} ${m._locked ? 'disabled' : ''}><span>${esc(p.nome)}</span></label>`).join('')}</div></details><div class="op-section-label">Checklist</div><div class="op-config-checks">${m.checklist.map((c,j)=>`<div class="op-config-check"><input data-cfg="checkname" aria-label="Item ${j+1} do checklist da etapa ${i+1}" maxlength="250" value="${esc(c.nome)}" placeholder="O que deve ser conferido?" required ${m._locked || c._feito ? 'readonly' : ''}><label class="op-checkbox"><input type="checkbox" data-cfg="required" ${c.obrigatorio ? 'checked' : ''} ${m._locked || c._feito ? 'disabled' : ''}><span>Obrigatório</span></label><button type="button" data-remove-check="${j}" title="Remover item do checklist" ${m._locked || c._feito ? 'disabled' : ''}>${icon('trash')}</button></div>`).join('')}</div>${!m._locked ? `<button type="button" data-add-check>${icon('plus')} Adicionar item ao checklist</button>` : ''}</div>`).join('');
      document.querySelectorAll('#op-config-list .op-config-card').forEach((card,i)=>{
        card.querySelectorAll('[data-move]').forEach(b=>b.onclick=()=>{readModels();const to=i+Number(b.dataset.move);[models[to],models[i]]=[models[i],models[to]];drawModels(to);});
        card.querySelector('[data-remove-stage]').onclick=()=>{readModels();models.splice(i,1);drawModels();};
        card.querySelector('[data-add-check]')?.addEventListener('click',()=>{readModels();if(models[i].checklist.length >= 80){document.getElementById('error').textContent='Use no máximo 80 itens por checklist.';return;}models[i].checklist.push({nome:'',obrigatorio:true});drawModels(i);});
        card.querySelectorAll('[data-remove-check]').forEach(b=>b.onclick=()=>{readModels();models[i].checklist.splice(Number(b.dataset.removeCheck),1);drawModels(i);});
      });
      if (focusIndex !== undefined) document.querySelector(`[data-config-index="${focusIndex}"]`)?.scrollIntoView({block:'nearest'});
    }
    document.getElementById('op-add-stage').onclick=()=>{
      readModels();
      if (models.length >= 80) { document.getElementById('error').textContent='Use no máximo 80 etapas por roteiro.'; return; }
      models.push({nome:'',descricao:'',previstoMinutos:0,checklist:[],responsaveis:[],fotoObrigatoria:false,_people:[]});
      drawModels(models.length-1);
      document.querySelector(`[data-config-index="${models.length-1}"] [data-cfg=name]`).focus();
    };
    drawModels();
  }
  return {
    mount(element, op, g, serverNow) {
      stop(); target=element; order=op; permissions=g;
      if (order && (!snapshotAnchors.has(order) || snapshotAnchors.get(order).serverNow !== serverNow)) snapshotAnchors.set(order,{at:performance.now(),serverNow});
      loadedAt = order ? snapshotAnchors.get(order).at : performance.now();
      if (!target || !order) return;
      const stages = order.etapas || [];
      currentId = selection.get(order.id);
      if (!stages.some((step,i)=>idOf(order,step,i) === currentId)) {
        const index = Math.max(0,stages.findIndex(s=>s.status === 'Em execução') >= 0 ? stages.findIndex(s=>s.status === 'Em execução') : stages.findIndex(s=>s.status !== 'Concluída'));
        currentId = stages[index] ? idOf(order,stages[index],index) : null;
      }
      renderFrame();
      if (stages.some(s=>s.status === 'Em execução' && s.rodandoDesde) && !closed(order)) timer=setInterval(updateClocks,1000);
    },
    dispose() { stop(); if (!suppressCapture) capture(); },
  };
}

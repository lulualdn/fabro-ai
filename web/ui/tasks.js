// Fabro — éditeur de tâche automatique (dialogue). La planification tourne dans le cœur (tasks:save / tasks:run).
/* global fabro */
(() => {
  const DAYS = [['1', 'lun'], ['2', 'mar'], ['3', 'mer'], ['4', 'jeu'], ['5', 'ven'], ['6', 'sam'], ['0', 'dim']];
  function editor(C, task, done) {
    const t = { name: '', prompt: '', mode: 'basic', model: C.S.model, every: 'day', at: '08:00', days: ['1', '2', '3', '4', '5'], n: 60, notify: true, ...(task || {}) };
    const d = C.dialog(`<h3>${task ? 'Modifier la tâche' : 'Nouvelle tâche'}</h3>
      <label class="fl">Nom<input id="tk-name" value="${C.esc(t.name)}" placeholder="Revue de presse du matin"></label>
      <label class="fl">Demande<textarea id="tk-prompt" rows="4" placeholder="Fais-moi un résumé des actus sur l'IA locale, avec les sources.">${C.esc(t.prompt)}</textarea></label>
      <div class="fl2"><label class="fl">Mode<select id="tk-mode"><option value="chat">Chat</option><option value="basic">Agent Basic</option><option value="ultra">Agent Ultra</option></select></label>
      <label class="fl">Modèle<select id="tk-model">${C.S.presets.models.filter((m) => m.agent !== false).map((m) => `<option value="${m.key}">${C.esc(m.name)}</option>`).join('')}</select></label></div>
      <div class="fl2"><label class="fl">Quand<select id="tk-every"><option value="day">Chaque jour</option><option value="week">Certains jours</option><option value="min">Toutes les N minutes</option><option value="once">Une seule fois</option></select></label>
      <label class="fl" id="tk-at-l">Heure<input id="tk-at" type="time" value="${t.at}"></label><label class="fl" id="tk-n-l" hidden>Minutes<input id="tk-n" type="number" min="15" value="${t.n}"></label></div>
      <div class="days" id="tk-days" hidden>${DAYS.map(([v, l]) => `<label><input type="checkbox" value="${v}" ${t.days.includes(v) ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
      <label class="li sw"><span>Me prévenir quand c'est fini</span><span class="sp"></span><input type="checkbox" id="tk-notify" ${t.notify ? 'checked' : ''}><i class="tg"></i></label>
      <div class="row-b end"><button class="btn" data-r="0">Annuler</button><button class="btn pri" id="tk-save">Enregistrer</button></div>`, 'wide');
    const q = (s) => d.querySelector(s);
    q('#tk-mode').value = t.mode; q('#tk-model').value = t.model; q('#tk-every').value = t.every;
    const sync = () => { const e = q('#tk-every').value; q('#tk-days').hidden = e !== 'week'; q('#tk-n-l').hidden = e !== 'min'; q('#tk-at-l').hidden = e === 'min'; };
    q('#tk-every').onchange = sync; sync();
    q('#tk-save').onclick = async () => {
      const out = { ...t, name: q('#tk-name').value.trim() || 'Tâche', prompt: q('#tk-prompt').value.trim(), mode: q('#tk-mode').value, model: q('#tk-model').value,
        every: q('#tk-every').value, at: q('#tk-at').value, n: +q('#tk-n').value, days: [...d.querySelectorAll('#tk-days input:checked')].map((i) => i.value), notify: q('#tk-notify').checked };
      if (!out.prompt) { q('#tk-prompt').focus(); return; }
      try { await fabro.invoke('tasks:save', out); d.remove(); done && done(); } catch (err) { C.notice('Tâche : ' + err.message); }
    };
  }
  window.FabroTasks = { editor };
})();

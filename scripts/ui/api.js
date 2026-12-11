// Serveur API : sert un modèle LM Studio, appel OpenAI non-stream + stream, puis l'IA dans un artefact.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const shot = async (n) => { await wait(400); await fabro.tauri.core.invoke('ui_shot', { name: n }); await wait(900); };
  const pre = document.createElement('pre'); pre.style.cssText = 'position:fixed;right:10px;bottom:10px;z-index:99;background:#000;color:#0f0;font:11px monospace;padding:8px;max-width:640px;white-space:pre-wrap';
  document.body.appendChild(pre);
  const log = (...a) => { pre.textContent += a.join(' ') + '\n'; };
  try {
    await wait(1500);
    const ms = await fabro.invoke('api:models'); log('models', JSON.stringify(ms));
    const x = ms.length ? ms : [];
    const all = await fabro.invoke('models:others');
    const pick = all.find((m) => /qwen/i.test(m.name)) || all[0];
    await fabro.invoke('settings:set', { api: { models: { [pick.key]: true }, port: 11499 } });
    const st = await fabro.invoke('api:start'); const key = await fabro.invoke('api:key');
    const list = await fabro.invoke('api:models'); const id = list.find((m) => m.key === pick.key).id; log('id', id);
    const h = { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' };
    let r = await fetch(`http://127.0.0.1:${st.port}/v1/chat/completions`, { method: 'POST', headers: h, body: JSON.stringify({ model: id, messages: [{ role: 'user', content: 'Réponds juste : bonjour' }], max_tokens: 40, chat_template_kwargs: { enable_thinking: false } }) });
    const j = await r.json(); log('non-stream', r.status, JSON.stringify(j.choices && j.choices[0].message).slice(0, 200));
    r = await fetch(`http://127.0.0.1:${st.port}/v1/chat/completions`, { method: 'POST', headers: h, body: JSON.stringify({ model: id, stream: true, messages: [{ role: 'user', content: 'Compte de 1 à 5.' }], max_tokens: 40, chat_template_kwargs: { enable_thinking: false } }) });
    const txt = await r.text(); log('stream', r.status, (txt.match(/data:/g) || []).length, 'chunks');
    // Artefact qui utilise fabro.ai
    await fabro.invoke('settings:set', { artifactsAI: { model: pick.key, ask: false } });
    const a = await fabro.invoke('art:import', { name: 'quiz.html', text: '<html><head><title>Quiz IA</title></head><body style="font:16px sans-serif;padding:30px"><h2>Quiz IA</h2><p id=o>…</p><script>fabro.ai.chat("Dis juste: Paris").then(t=>o.textContent="IA : "+t).catch(e=>o.textContent="Erreur : "+e.message)<\/script></body></html>' });
    log('art', a.id); await shot('api');
    document.querySelector('[data-go="artifacts"], [data-v="artifacts"]')?.click(); await wait(800);
    await shot('art-list');
    document.querySelector(`[data-art="${a.id}"]`).click();
    await wait(1500); document.querySelector('.scrim [data-yes]')?.click();
    await wait(30000); await shot('art-ai');
    await fabro.invoke('api:stop');
  } catch (e) { log('ERR', e.message); await shot('error'); }
  await fabro.tauri.core.invoke('ui_shot', { name: 'end' });
})();

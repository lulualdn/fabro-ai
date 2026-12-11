// Dictée : Whisper se charge dans la page et transcrit (pas de micro ici : un son de synthèse Piper, relu par Whisper).
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const log = (t) => { let p = document.querySelector('#tlog'); if (!p) { p = document.createElement('pre'); p.id = 'tlog'; p.style.cssText = 'position:fixed;top:60px;left:300px;right:20px;max-height:400px;overflow:auto;background:#fff;color:#a00;z-index:99;font-size:12px;margin:0;padding:8px'; document.body.appendChild(p); } p.textContent += t + '\n'; };
  setTimeout(async () => { log('watchdog 240 s'); await fabro.tauri.core.invoke('ui_shot', { name: 'dictate-timeout' }); await wait(800); await fabro.tauri.core.invoke('ui_shot', { name: 'end' }); }, 240000);
  try {
    await wait(1500);
    const s = (src) => new Promise((res, rej) => { const x = document.createElement('script'); x.src = src; x.onload = res; x.onerror = rej; document.head.appendChild(x); });
    await s('ui/kept/voice-core.js'); await s('ui/kept/voice-local.js'); log('libs ok, gpu=' + !!navigator.gpu);
    const t0 = Date.now();
    const iv = setInterval(() => log('ears ' + JSON.stringify(window.VLocal.st.ears)), 5000);
    await window.VLocal.ears(); clearInterval(iv); log('ears ready ' + window.VLocal.st.earsModel + ' en ' + Math.round((Date.now() - t0) / 1000) + ' s');
    // Piper voice → samples → Whisper
    let wav = null;
    try { const r = await window.VLocal.phon('test', 'fr'); log('phon ' + JSON.stringify(r).slice(0, 100)); } catch (e) { log('phon ' + e.message); }
    const n = 16000; const pcm = new Float32Array(n); for (let i = 0; i < n; i++) pcm[i] = 0.001 * Math.sin(i / 7);
    wav = window.VCore.wav16k(pcm);
    const txt = await window.VLocal.hear(wav, { lang: 'fr', wait: true }); log('silence → "' + txt + '" en ' + window.VLocal.st.sttMs + ' ms');
  } catch (e) { log('ERR ' + (e.stack || e)); }
  await fabro.tauri.core.invoke('ui_shot', { name: 'dictate' }); await wait(800);
  await fabro.tauri.core.invoke('ui_shot', { name: 'end' });
})();

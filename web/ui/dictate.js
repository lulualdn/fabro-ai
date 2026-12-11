// Dictation: the microphone button of the chat bar. Whisper runs in the page (voice-local.js, WebGPU when there
// is one, else WebAssembly); nothing is sent anywhere. First use: the speech model (~80 Mo) is downloaded once.
(() => {
  const here = (() => { const s = document.currentScript && document.currentScript.src; return s ? s.slice(0, s.lastIndexOf('/') + 1) : 'ui/'; })();
  let loaded = null;
  const script = (src) => new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Voix : chargement impossible.')); document.head.appendChild(s); });
  const libs = () => loaded || (loaded = (async () => { await script(here + 'kept/voice-core.js'); await script(here + 'kept/voice-local.js'); })());

  let rec = null; // { stream, ctx, node, chunks, n, rate }

  async function start() {
    await libs();
    window.VLocal.ears().catch(() => {}); // starts the model download while the user talks
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const src = ctx.createMediaStreamSource(stream);
    const node = ctx.createScriptProcessor(4096, 1, 1);
    const r = { stream, ctx, node, src, chunks: [], n: 0, rate: ctx.sampleRate, level: 0 };
    node.onaudioprocess = (e) => { const x = e.inputBuffer.getChannelData(0); r.chunks.push(Float32Array.from(x)); r.n += x.length; let p = 0; for (let i = 0; i < x.length; i += 16) p = Math.max(p, Math.abs(x[i])); r.level = p; };
    src.connect(node); node.connect(ctx.destination);
    rec = r;
    return r;
  }

  // → text ('' when nothing was heard)
  async function stop(lang, onWait) {
    const r = rec; rec = null; if (!r) return '';
    try { r.node.disconnect(); r.src.disconnect(); } catch {}
    r.stream.getTracks().forEach((t) => t.stop());
    await r.ctx.close().catch(() => {});
    if (r.n < r.rate * 0.3) return '';
    const all = new Float32Array(r.n); let o = 0; for (const c of r.chunks) { all.set(c, o); o += c.length; }
    const pcm = window.VCore.resample16k(all, r.rate);
    const wav = window.VCore.wav16k(pcm);
    if (window.VLocal.st.ears !== 'ready' && onWait) onWait();
    const text = await window.VLocal.hear(wav, { lang, wait: true });
    return String(text || '').trim();
  }

  const level = () => (rec ? rec.level : 0);
  const progress = () => { const e = window.VLocal && window.VLocal.st.ears; return typeof e === 'number' ? e : null; };
  window.FabroDictate = { start, stop, level, progress, active: () => !!rec };
})();

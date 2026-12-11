// One call to the local llama-server (OpenAI-compatible). Streams when onTok is given.
async function complete(port, { messages, temperature = 0.6, reasoning, maxTokens, signal, onTok, onThink, json = false, sampling }) {
  const body = { messages, stream: !!onTok, temperature, stream_options: onTok ? { include_usage: true } : undefined };
  if (reasoning) body.reasoning_effort = reasoning; else body.chat_template_kwargs = { enable_thinking: false }; // Qwen3-style templates: no hidden thinking for short roles
  if (maxTokens) body.max_tokens = maxTokens;
  if (sampling) for (const [k, v] of Object.entries(sampling)) if (v !== null && v !== undefined && v !== '') body[k] = v;
  if (json) body.response_format = { type: 'json_object' };
  // port: a llama-server port, or { base, model } for an external engine (Ollama, Strata) through the relay
  const ep = typeof port === 'object' && port ? port : { base: `http://127.0.0.1:${port}/v1` };
  if (ep.model) { body.model = ep.model; delete body.chat_template_kwargs; }
  const t0 = performance.now();
  const r = await fetch(`${ep.base}/chat/completions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
  if (!r.ok) throw new Error(`Le moteur a répondu ${r.status} : ${(await r.text()).slice(0, 300)}`);
  if (!onTok) {
    const j = await r.json();
    const m = (j.choices && j.choices[0] && j.choices[0].message) || {};
    return { text: m.content || '', tokens: (j.usage && j.usage.completion_tokens) || 0, promptTokens: (j.usage && j.usage.prompt_tokens) || 0, secs: (performance.now() - t0) / 1000 };
  }
  const rd = r.body.getReader(); const dec = new TextDecoder();
  let buf = '', text = '', first = 0, n = 0, usage = null;
  for (;;) {
    const { done, value } = await rd.read(); if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line.startsWith('data:')) continue;
      const d = line.slice(5).trim(); if (d === '[DONE]') continue;
      let j; try { j = JSON.parse(d); } catch { continue; }
      if (j.usage) usage = j.usage;
      const delta = j.choices && j.choices[0] && j.choices[0].delta;
      if (!delta) continue;
      if (delta.reasoning_content && onThink) onThink(delta.reasoning_content);
      if (delta.content) { if (!first) first = performance.now(); n++; text += delta.content; onTok(delta.content); }
    }
  }
  const secs = first ? (performance.now() - first) / 1000 : 0;
  const tokens = (usage && usage.completion_tokens) || n;
  return { text, tokens, promptTokens: (usage && usage.prompt_tokens) || 0, secs, tokS: secs > 0.2 ? Math.round(tokens / secs) : null };
}

// Small models wrap JSON in prose or fences: take the first {...} block that parses.
function parseJson(s) {
  const t = String(s || '').replace(/```(?:json)?/gi, '');
  for (let i = t.indexOf('{'); i >= 0; i = t.indexOf('{', i + 1)) {
    for (let j = t.lastIndexOf('}'); j > i; j = t.lastIndexOf('}', j - 1)) {
      try { return JSON.parse(t.slice(i, j + 1)); } catch {}
    }
  }
  return null;
}

module.exports = { complete, parseJson };

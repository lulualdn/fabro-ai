// Pièces jointes : un PDF et un Word joints au message, lus par le modèle.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const shot = async (n) => { await wait(400); await fabro.tauri.core.invoke('ui_shot', { name: n }); await wait(900); };
  const $ = (s) => document.querySelector(s);
  const until = async (f, ms) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('timeout'); await wait(500); } };
  const log = (t) => { let p = $('#tlog'); if (!p) { p = document.createElement('pre'); p.id = 'tlog'; p.style.cssText = 'position:fixed;bottom:0;left:0;right:0;max-height:160px;overflow:auto;background:#fff;color:#a00;z-index:99;font-size:11px;margin:0'; document.body.appendChild(p); } p.textContent += t + '\n'; };
  try {
    await wait(1500); document.querySelectorAll('.fr, .dlg').forEach((x) => x.remove());
    const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
    const files = [new File([b64('JVBERi0xLjQKMSAwIG9iago8PCAvVHlwZSAvQ2F0YWxvZyAvUGFnZXMgMiAwIFIgPj4KZW5kb2JqCjIgMCBvYmoKPDwgL1R5cGUgL1BhZ2VzIC9LaWRzIFszIDAgUl0gL0NvdW50IDEgPj4KZW5kb2JqCjMgMCBvYmoKPDwgL1R5cGUgL1BhZ2UgL1BhcmVudCAyIDAgUiAvTWVkaWFCb3ggWzAgMCAzMDAgMjAwXSAvQ29udGVudHMgNCAwIFIgL1Jlc291cmNlcyA8PCAvRm9udCA8PCAvRjEgNSAwIFIgPj4gPj4gPj4KZW5kb2JqCjQgMCBvYmoKPDwgL0xlbmd0aCA1OCA+PgpzdHJlYW0KQlQgL0YxIDE0IFRmIDIwIDE1MCBUZCAoRmFjdHVyZSAyMDI2LTQyIDogOTgwIGV1cm9zKSBUaiBFVAplbmRzdHJlYW0KZW5kb2JqCjUgMCBvYmoKPDwgL1R5cGUgL0ZvbnQgL1N1YnR5cGUgL1R5cGUxIC9CYXNlRm9udCAvSGVsdmV0aWNhID4+CmVuZG9iagp4cmVmCjAgNgowMDAwMDAwMDAwIDY1NTM1IGYgCjAwMDAwMDAwMDkgMDAwMDAgbiAKMDAwMDAwMDA1OCAwMDAwMCBuIAowMDAwMDAwMTE1IDAwMDAwIG4gCjAwMDAwMDAyNDEgMDAwMDAgbiAKMDAwMDAwMDM0OSAwMDAwMCBuIAp0cmFpbGVyCjw8IC9TaXplIDYgL1Jvb3QgMSAwIFIgPj4Kc3RhcnR4cmVmCjQxOQolJUVPRgo=')], 'facture.pdf'), new File([b64('UEsDBBQAAAAIAM+Gi13HHBc8CgAAAAgAAAATAAAAW0NvbnRlbnRfVHlwZXNdLnhtbLMJqSxILda3AwBQSwMEFAAAAAgAz4aLXZnDULp5AAAAsgAAABEAAAB3b3JkL2RvY3VtZW50LnhtbLMpt0rJTy7NTc0rUajIzckrtiq3VapQsrMpt0rKT6kE0QUgoghElNgFJRYU5BeVKCTm5ZWm5tjog8RAZBGYLEBX7pOqkJyRmZZWlKqQopZYkF9snZiWlphZlFqskKiQm59XcnilQkqqgqGRgqoeFsP0YY7QR7jSDgBQSwECFAMUAAAACADPhotdxxwXPAoAAAAIAAAAEwAAAAAAAAAAAAAAgAEAAAAAW0NvbnRlbnRfVHlwZXNdLnhtbFBLAQIUAxQAAAAIAM+Gi12Zw1C6eQAAALIAAAARAAAAAAAAAAAAAACAATsAAAB3b3JkL2RvY3VtZW50LnhtbFBLBQYAAAAAAgACAIAAAADjAAAAAAA=')], 'rapport.docx')];
    const all = await fabro.invoke('models:others'); const pick = all.find((m) => /qwen3-1/i.test(m.name)) || all[0];
    $('[data-act="model-menu"]').click(); await wait(300); document.querySelector(`[data-pick="${pick.key}"]`).click(); await wait(300);
    await window.FabroAddFiles(files); await shot('attach-chips');
    $('#input').value = 'Quel est le montant de la facture, et de combien a monté le chiffre d\'affaires ? Réponds en une phrase.'; $('#input').dispatchEvent(new Event('input'));
    $('#send').click();
    await until(() => !document.querySelector('[data-act="stop"]') && document.querySelectorAll('#msgs .msg:not(.user) .md').length && $('#msgs .msg:not(.user) .md').textContent.trim(), 300000);
    await wait(1500); await shot('attach-answer');
  } catch (e) { log(String(e.stack || e)); await shot('error'); }
  await fabro.tauri.core.invoke('ui_shot', { name: 'end' });
})();

'use strict';
// Intelligent UI (../intelligent-ui*.js, shared with the previous interface) expects three globals: esc, t (the
// previous interface's strings, ../i18n.js) and icon. They are given here, on top of v1.
window.esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
window.t = (k, v = {}) => { const L = (window.V1 && V1.lang) || 'en'; const d = typeof I18N !== 'undefined' ? I18N : { en: {} }; return String((d[L] || d.en)[k] ?? d.en[k] ?? k).replace(/\{(\w+)\}/g, (_, x) => (v[x] ?? '')); };
window.icon = (n) => (window.V1 ? V1.ic(n) : '');

'use strict';
// Merged tools: one tool per job instead of one per gesture (brief §6). The model sees browser_navigate,
// browser_inspect, browser_act, computer, export_file, search_images and manage_files; each one hands the call to the
// precise tool it replaces, through agent.execute, so that tool's permission, guard and "untrusted content" rules
// still apply exactly as before. The replaced tools stay registered (old conversations, mods and habits keep
// working) but are no longer offered to the model (HIDDEN).
const agent = require('./index');

const ROUTES = {
  browser_navigate: {
    description: 'The built-in browser: go somewhere. action "open" (url, new_tab), "search" (query, category, time_range, page), "back", "forward", "tabs" (tab_action list/new/switch/close, index, url), "wait" (text or selector to appear, state, seconds). Then browser_inspect to read the page.',
    actions: { open: 'browser_open', search: 'browser_search', back: 'browser_back', forward: ['browser_back', { forward: true }], tabs: 'browser_tabs', wait: 'browser_wait' },
    rename: { tab_action: 'action' },
    props: { url: { type: 'string' }, new_tab: { type: 'boolean' }, query: { type: 'string' }, category: { type: 'string', enum: ['general', 'news', 'science', 'it', 'images', 'videos', 'map'] }, time_range: { type: 'string', enum: ['day', 'week', 'month', 'year'] }, page: { type: 'integer' }, tab_action: { type: 'string', enum: ['list', 'new', 'switch', 'close'] }, index: { type: 'integer' }, text: { type: 'string' }, selector: { type: 'string' }, state: { type: 'string', enum: ['visible', 'hidden'] }, seconds: { type: 'number' } },
  },
  browser_inspect: {
    description: 'The built-in browser: look at the open page. what "read" (the page as text with numbered elements), "extract" (part: next part of a long page), "find" (text), "screenshot" (selector), "zoom" (factor), "images" (download the page’s images: selector, min_size, max, folder).',
    key: 'what',
    actions: { read: 'browser_read', extract: 'browser_extract', find: 'browser_find', screenshot: 'browser_screenshot', zoom: 'browser_zoom', images: 'browser_download_images' },
    props: { part: { type: 'integer' }, text: { type: 'string' }, selector: { type: 'string' }, factor: { type: 'number' }, min_size: { type: 'number' }, max: { type: 'number' }, folder: { type: 'string' } },
  },
  browser_act: {
    description: 'The built-in browser: do something on the open page. action "click" (id from browser_inspect, or selector, or x/y), "type" (text, id or selector, append, submit), "select" (option), "key" (key), "scroll" (direction, amount), "script" (JavaScript to run in the page, asks first). Uploading a file into a form field: click the field, the browser asks which file.',
    actions: { click: 'browser_click', type: 'browser_type', select: 'browser_select', key: 'browser_key', scroll: 'browser_scroll', script: 'browser_script' },
    props: { id: { type: 'integer' }, selector: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, text: { type: 'string' }, append: { type: 'boolean' }, submit: { type: 'boolean' }, option: { type: 'string' }, key: { type: 'string' }, direction: { type: 'string', enum: ['down', 'up', 'top', 'bottom'] }, amount: { type: 'integer' }, script: { type: 'string' } },
  },
  computer: {
    description: 'Use the computer like a person (screen, mouse, keyboard). action "look" (screenshot with numbered elements: window, read_text, grid), "click" (element or x/y, button, clicks, modifiers), "drag" (from element or x/y to to_element or to_x/to_y), "type" (text, clear, enter), "key" (keys like "ctrl+s", repeat), "scroll" (direction, amount), "zoom" (element or x/y/width/height), "open_app" (name or path_or_url), "window" (window_action list/focus/maximize/minimize/restore/close, window), "batch" (actions: several steps in one call). The user can stop you at any time.',
    actions: { look: 'computer_look', click: 'computer_click', drag: 'computer_drag', type: 'computer_type', key: 'computer_key', scroll: 'computer_scroll', zoom: 'computer_zoom', open_app: 'computer_open_app', window: 'computer_window', batch: 'computer_actions' },
    rename: { window_action: 'action' },
    props: { element: { type: 'integer' }, x: { type: 'number' }, y: { type: 'number' }, to_element: { type: 'integer' }, to_x: { type: 'number' }, to_y: { type: 'number' }, width: { type: 'number' }, height: { type: 'number' }, button: { type: 'string', enum: ['left', 'right', 'middle'] }, clicks: { type: 'integer' }, modifiers: { type: 'array', items: { type: 'string' } }, text: { type: 'string' }, clear: { type: 'boolean' }, enter: { type: 'boolean' }, keys: { type: 'string' }, repeat: { type: 'integer' }, direction: { type: 'string', enum: ['up', 'down', 'left', 'right'] }, amount: { type: 'integer' }, name: { type: 'string' }, path_or_url: { type: 'string' }, window_action: { type: 'string', enum: ['list', 'focus', 'maximize', 'minimize', 'restore', 'close'] }, window: { type: 'string' }, display: { type: 'integer' }, read_text: { type: 'boolean' }, grid: { type: 'boolean' }, actions: { type: 'array', items: { type: 'object' } }, hold_ms: { type: 'integer' }, wait_ms: { type: 'integer' }, slow: { type: 'boolean' }, look: { type: 'boolean' } },
  },
  manage_files: {
    description: 'Files on this computer, besides reading and writing (list_dir lists a folder). action "delete" (path, asks first), "import" (ask the user to pick files: why, multiple).',
    actions: { delete: 'delete_file', import: 'import_files' },
    props: { path: { type: 'string' }, why: { type: 'string' }, multiple: { type: 'boolean' } },
  },
};

// Routes that pick their target from the arguments
const SPECIAL = {
  export_file: {
    description: 'Save a file the user can open elsewhere. An artifact in an office format: artifact (id) + format docx/odt/pptx/odp/xlsx/ods/csv. A PDF laid out from HTML: format "pdf" + html (+ css, page_size, landscape). Anything else (docx, pdf, slides, xlsx, csv, md, html) from text or rows: format + title + content or rows. folder: where to save (default: the Fabro folder in Documents).',
    props: { format: { type: 'string', enum: ['pdf', 'docx', 'odt', 'pptx', 'odp', 'xlsx', 'ods', 'csv', 'md', 'html', 'slides'] }, artifact: { type: 'string' }, title: { type: 'string' }, content: { type: 'string' }, rows: { type: 'array', items: { type: 'array', items: {} } }, html: { type: 'string' }, css: { type: 'string' }, page_size: { type: 'string', enum: ['A4', 'A3', 'A5', 'Letter', 'Legal', 'slides'] }, landscape: { type: 'boolean' }, margin_mm: { type: 'number' }, folder: { type: 'string' } },
    required: ['format'],
    pick(a) {
      if (a.artifact && /^(docx|odt|pptx|odp|xlsx|ods|csv)$/.test(a.format)) return ['export_artifact', { artifact: a.artifact, format: a.format, folder: a.folder }];
      if (a.format === 'pdf' && a.html) return ['create_pdf', { title: a.title || 'Document', html: a.html, css: a.css, page_size: a.page_size, landscape: a.landscape, margin_mm: a.margin_mm, folder: a.folder }];
      const fmt = a.format === 'pptx' ? 'slides' : a.format === 'odt' ? 'docx' : a.format === 'ods' ? 'xlsx' : a.format;
      return ['create_document', { format: fmt, title: a.title || 'Document', content: a.content, rows: a.rows, folder: a.folder }];
    },
    members: ['export_artifact', 'create_pdf', 'create_document'],
  },
  search_images: {
    description: 'Find pictures. For a page or document you make: free_licence true (real free photos with the credit to show). For a specific real thing (a product, a place, a person, a game): from the web (query, or url of a page to take its pictures, source all/web/youtube). count: how many.',
    props: { query: { type: 'string' }, free_licence: { type: 'boolean' }, url: { type: 'string' }, source: { type: 'string', enum: ['all', 'web', 'youtube'] }, count: { type: 'number' }, avoid: { type: 'string' } },
    required: [],
    pick(a) { return a.free_licence ? ['find_images', { query: a.query, count: a.count }] : ['web_images', { query: a.query, url: a.url, source: a.source, count: a.count, avoid: a.avoid }]; },
    members: ['find_images', 'web_images'],
  },
};

const HIDDEN = new Set();
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== ''));
function membersOf(name) { const r = ROUTES[name]; if (r) return [...new Set(Object.values(r.actions).map((x) => (Array.isArray(x) ? x[0] : x)))]; return SPECIAL[name].members; }
function defineMerged(name, spec) {
  const key = spec.key || 'action';
  const members = membersOf(name);
  for (const m of members) HIDDEN.add(m);
  const live = () => members.map((m) => agent.get(m)).filter(Boolean);
  const parameters = spec.actions
    ? { type: 'object', properties: { [key]: { type: 'string', enum: Object.keys(spec.actions) }, ...spec.props }, required: [key] }
    : { type: 'object', properties: spec.props, required: spec.required || [] };
  agent.register({
    name, description: spec.description, parameters, merged: true, risk: 'read',
    get category() { return (live()[0] || {}).category || 'tools'; },
    get core() { return live().some((t) => t.core); },
    get categoryCore() { return live().some((t) => t.categoryCore); },
    get keywords() { return [...new Set(live().flatMap((t) => t.keywords || []))]; },
    get codeOnly() { return false; },
    summarize: (a) => { let target; try { target = route(a); } catch { return ''; } const t = agent.get(target[0]); return t && t.summarize ? t.summarize(target[1]) : `${a[key] || ''}`; },
    async run(a, ctx) {
      const [target, args] = route(a);
      if (!agent.get(target)) throw new Error(`${name}: “${a[key]}” is not available on this computer.`);
      return agent.execute({ name: target, args }, ctx);
    },
  });
  function route(a) {
    if (spec.pick) return spec.pick(a);
    const act = a[key]; const to = spec.actions[act];
    if (!to) throw new Error(`${name}: ${key} must be one of ${Object.keys(spec.actions).join(', ')}.`);
    const [target, fixed] = Array.isArray(to) ? to : [to, {}];
    const tool = agent.get(target); const allowed = new Set(Object.keys(((tool || {}).parameters || {}).properties || {}));
    const args = {};
    for (const [k, v] of Object.entries(a)) { if (k === key) continue; const kk = (spec.rename || {})[k] || k; if (!allowed.size || allowed.has(kk)) args[kk] = v; }
    return [target, clean({ ...args, ...fixed })];
  }
}

let done = false;
function install() {
  if (done) return; done = true;
  for (const [n, s] of Object.entries(ROUTES)) defineMerged(n, s);
  for (const [n, s] of Object.entries(SPECIAL)) defineMerged(n, s);
}
const isHidden = (name) => HIDDEN.has(name);
module.exports = { install, isHidden, HIDDEN };

const { contextBridge, ipcRenderer, webUtils } = require('electron');

const i = (ch) => (...a) => ipcRenderer.invoke(ch, ...a);

contextBridge.exposeInMainWorld('api', {
  info: i('app:info'),
  settings: { get: i('settings:get'), set: i('settings:set') },
  system: { specs: i('system:specs') },
  conv: { list: i('conv:list'), get: i('conv:get'), save: i('conv:save'), delete: i('conv:delete'), patch: i('conv:patch'), search: i('conv:search') },
  notebook: { list: i('notebook:list'), add: i('notebook:add'), update: i('notebook:update'), delete: i('notebook:delete'), clear: i('notebook:clear') },
  guides: { list: i('guides:list'), get: i('guides:get'), save: i('guides:save'), delete: i('guides:delete') },
  wakeups: { list: i('wakeups:list'), cancel: i('wakeups:cancel') },
  devlab: { one: i('devlab:one'), judge: i('devlab:judge') },
  sysprompts: { list: i('sysprompts:list'), get: i('sysprompts:get'), save: i('sysprompts:save'), delete: i('sysprompts:delete'), starter: i('sysprompts:starter'), variables: i('sysprompts:variables'), preview: i('sysprompts:preview'), import: i('sysprompts:import'), importText: i('sysprompts:importText'), export: i('sysprompts:export'), explain: i('sysprompt:explain') },
  memory: { list: i('memory:list'), add: i('memory:add'), update: i('memory:update'), delete: i('memory:delete'), clear: i('memory:clear') },
  artifacts: { list: i('artifacts:list'), get: i('artifacts:get'), save: i('artifacts:save'), delete: i('artifacts:delete'), thumb: i('artifacts:thumb'), check: i('artifacts:check'), import: i('artifacts:import'), exportOffice: i('artifacts:exportOffice'), applyEdits: i('artifacts:applyEdits'), describe: i('artifacts:describe'), saveImage: i('artifacts:saveImage') },
  exporter: { save: i('export:save'), preview: i('art:preview') },
  brain: { title: i('brain:title'), memories: i('brain:memories'), style: i('brain:style') },
  models: {
    catalog: i('models:catalog'), installed: i('models:installed'), search: i('models:search'),
    files: i('models:files'), download: i('models:download'), cancel: i('models:cancel'), delete: i('models:delete'),
    pause: i('models:pause'), resume: i('models:resume'), rename: i('models:rename'), verify: i('models:verify'), move: i('models:move'),
    plans: i('models:plans'), libraries: i('models:libraries'), addLibrary: i('models:addLibrary'), removeLibrary: i('models:removeLibrary'),
    defaultLibrary: i('models:defaultLibrary'), scanImports: i('models:scanImports'), import: i('models:import'), profile: i('models:profile'),
  },
  monitor: { sample: i('monitor:sample') },
  usage: { summary: i('usage:summary'), conv: i('usage:conv'), clear: i('usage:clear') },
  localApi: { status: i('localapi:status'), apply: i('localapi:apply'), models: i('localapi:models') },
  engine: {
    status: i('engine:status'), update: i('engine:update'), reinstall: i('engine:reinstall'), stop: i('engine:stop'), diagnostics: i('engine:diagnostics'),
    load: i('engine:load'), rollback: i('engine:rollback'), logs: i('engine:logs'), energy: i('engine:energy'),
  },
  tasks: { list: i('tasks:list'), create: i('tasks:create'), update: i('tasks:update'), remove: i('tasks:remove'), run: i('tasks:run') },
  chat: { send: i('chat:send'), abort: i('chat:abort'), inject: i('chat:inject'), answer: i('chat:answer') },
  agent: { tools: i('agent:tools'), policy: i('agent:policy'), addFolder: i('agent:addFolder'), removeFolder: i('agent:removeFolder') },
  browser: { bounds: i('browser:bounds'), control: i('browser:control'), state: i('browser:state') },
  computer: { test: i('computer:test'), status: i('computer:status') },
  deps: { status: i('deps:status'), install: i('deps:install'), remove: i('deps:remove') },
  search: { test: i('search:test'), engines: i('search:engines') },
  runtime: { status: i('runtime:status') },
  crash: { list: i('crash:list'), folder: i('crash:folder'), report: i('crash:report') },
  images: { status: i('images:status'), install: i('images:install') },
  voice: { status: i('voice:status'), install: i('voice:install'), warm: i('voice:warm'), stt: i('voice:stt'), tts: i('voice:tts'), setVoice: i('voice:setVoice'), setWhisper: i('voice:setWhisper'), setVocab: i('voice:setVocab'), sys: i('voice:sys') },
  projects: {
    list: i('projects:list'), get: i('projects:get'), save: i('projects:save'), delete: i('projects:delete'), addFiles: i('projects:addFiles'), addText: i('projects:addText'),
    removeFile: i('projects:removeFile'), search: i('projects:search'), ragStatus: i('projects:ragStatus'), reindex: i('projects:reindex'),
    pathOf: (file) => { try { return webUtils.getPathForFile(file); } catch { return ''; } },
  },
  iui: { photo: i('iui:photo'), img: i('iui:img') }, // Intelligent UI pictures
  code: {
    open: i('code:open'), create: i('code:create'), info: i('code:info'), close: i('code:close'), recent: i('code:recent'), tree: i('code:tree'), status: i('code:status'),
    read: i('code:read'), write: i('code:write'), diff: i('code:diff'), changes: i('code:changes'), revert: i('code:revert'),
    git: i('code:git'), branches: i('code:branches'), log: i('code:log'), run: i('code:run'), kill: i('code:kill'), project: i('code:project'), preview: i('code:preview'),
  },
  mcp: { view: i('mcp:view'), add: i('mcp:add'), remove: i('mcp:remove'), toggle: i('mcp:toggle'), signIn: i('mcp:signin'), reconnect: i('mcp:reconnect'), claudeConfig: i('mcp:claudeConfig'), importClaude: i('mcp:importClaude') },
  skills: { list: i('skills:list'), toggle: i('skills:toggle'), create: i('skills:create'), openFolder: i('skills:openFolder') },
  skillimport: { preview: i('skillimport:preview'), install: i('skillimport:install'), found: i('skillimport:found'), remove: i('skillimport:remove'), discard: i('skillimport:discard'), pick: i('skillimport:pick'), export: i('skillimport:export'), openFile: i('skillimport:openFile') },
  mcpeasy: { mcpb: i('mcpeasy:mcpb'), parse: i('mcpeasy:parse'), catalog: i('mcpeasy:catalog'), prereq: i('mcpeasy:prereq'), test: i('mcpeasy:test'), add: i('mcpeasy:add'), found: i('mcpeasy:found'), import: i('mcpeasy:import'), setTool: i('mcpeasy:setTool') },
  providers: {
    view: i('providers:view'), detect: i('providers:detect'), add: i('providers:add'), update: i('providers:update'),
    remove: i('providers:remove'), refresh: i('providers:refresh'), enable: i('providers:enable'), models: i('providers:models'), free: i('providers:free'),
  },
  quick: {
    submit: i('quick:submit'), started: i('quick:started'), report: i('quick:report'), hide: i('quick:hide'),
    resize: i('quick:resize'), open: i('quick:open'), toggle: i('quick:toggle'),
  },
  hotkey: { apply: i('hotkey:apply'), status: i('hotkey:status') },
  login: { get: i('login:get'), set: i('login:set') },
  notify: i('app:notify'), quit: i('app:quit'),
  updater: { check: i('updater:check'), install: i('updater:install') },
  modes: { install: i('modes:install') },
  shell: { open: i('shell:open'), reveal: i('shell:reveal'), openPath: i('shell:openPath') },
  files: { ingest: i('files:ingest'), preview: i('files:preview'), pathOf: (file) => { try { return webUtils.getPathForFile(file); } catch { return ''; } } },
  ui: { switch: i('ui:switch') },
  cli: { install: i('cli:install'), status: i('cli:status') },
  knowledge: { list: i('knowledge:list'), get: i('knowledge:get'), save: i('knowledge:save'), delete: i('knowledge:delete') },
  maps: { places: i('maps:places'), save: i('maps:save'), remove: i('maps:remove'), search: i('maps:search'), reverse: i('maps:reverse'), locate: i('maps:locate') },
  arena: { run: i('arena:run'), result: i('arena:result'), cancel: i('arena:cancel') },
  engines: { status: i('engines:status'), install: i('engines:install'), setBin: i('engines:setBin'), toggle: i('engines:toggle'), compete: i('engines:compete'), cancel: i('engines:cancel'), forget: i('engines:forget'), strataStart: i('engines:strataStart') },
  workshop: { detect: i('workshop:detect'), state: i('workshop:state') },
  share: { create: i('share:create'), remove: i('share:remove'), list: i('share:list') },
  anywhere: { status: i('anywhere:status'), pairStart: i('anywhere:pairStart'), pairStop: i('anywhere:pairStop'), revoke: i('anywhere:revoke'), rename: i('anywhere:rename'), configure: i('anywhere:configure'), reply: i('anywhere:reply') },
  win: { theme: i('window:theme'), buttons: i('window:buttons'), devtools: i('window:devtools') },
  mods: {
    list: i('mods:list'), ready: i('mods:ready'), safeOff: i('mods:safeOff'), enable: i('mods:enable'), uninstall: i('mods:uninstall'), call: i('mods:call'),
    openFolder: i('mods:openFolder'), addFrom: i('mods:addFrom'), webBounds: i('mods:webBounds'), webHide: i('mods:webHide'), commands: i('mods:commands'),
    browsers: i('mods:browsers'), importCookies: i('mods:importCookies'),
  },
  link: { ready: i('link:ready') },
  accounts: {
    status: i('accounts:status'), list: i('accounts:list'), current: i('accounts:current'), create: i('accounts:create'),
    open: i('accounts:open'), unlock: i('accounts:unlock'), forget: i('accounts:forget'), quit: i('accounts:quit'),
    update: i('accounts:update'), pickPicture: i('accounts:pickPicture'), clearPicture: i('accounts:clearPicture'), setPassword: i('accounts:setPassword'),
    switch: i('accounts:switch'), lock: i('accounts:lock'), delete: i('accounts:delete'), counts: i('accounts:counts'),
    models: i('accounts:models'), linkModel: i('accounts:linkModel'), unlinkModel: i('accounts:unlinkModel'),
  },
  myfabro: { status: i('myfabro:status'), list: i('myfabro:list'), add: i('myfabro:add'), edit: i('myfabro:edit'), pin: i('myfabro:pin'), remove: i('myfabro:remove'), forgetAll: i('myfabro:forgetAll'), profile: i('myfabro:profile'), setProfile: i('myfabro:setProfile'), editLine: i('myfabro:editLine'), removeLine: i('myfabro:removeLine'), timeline: i('myfabro:timeline'), forgotten: i('myfabro:forgotten'), skills: i('myfabro:skills'), dismiss: i('myfabro:dismiss'), welcome: i('myfabro:welcome'), synced: i('myfabro:synced') },
  modelFinder: { find: i('modelfinder:find') },
  tiers: { list: i('tiers:list'), resolve: i('tiers:resolve'), setOverride: i('tiers:setOverride'), setPreferred: i('tiers:setPreferred') },
  resources: { overview: i('resources:overview'), disk: i('resources:disk'), clearCaches: i('resources:clearCaches'), subscribe: i('resources:subscribe'), unsubscribe: i('resources:unsubscribe'), history: i('resources:history'), tips: i('resources:tips'), action: i('resources:action'), maxContext: i('resources:maxContext'), autotune: i('resources:autotune'), autotuneCancel: i('resources:autotuneCancel'), storageAdvice: i('storage:advice'), storageRefuse: i('storage:refuse'), storageClassify: i('storage:classify') },
  on: (channel, cb) => {
    const allowed = ['engines:event', 'v1:card', 'arena:step', 'anywhere:status', 'wakeups:changed', 'wakeups:done', 'chat:event', 'engine:status', 'models:progress', 'updater:status', 'quick:run', 'quick:show', 'quick:started', 'app:command', 'localapi:status', 'browser:state', 'browser:focus', 'browser:blocked', 'mcp:status', 'deps:progress', 'code:term', 'code:exit', 'code:changed', 'projects:file', 'projects:embed', 'anywhere:event', 'anywhere:ask', 'tasks:event', 'mods:event', 'mods:web', 'app:deeplink', 'quick:command', 'accounts:event', 'resources:sample', 'resources:pressure', 'resources:queue', 'storage:advice', 'skillimport:open'];
    if (!allowed.includes(channel)) return () => {};
    const fn = (_e, data) => cb(data);
    ipcRenderer.on(channel, fn);
    return () => ipcRenderer.removeListener(channel, fn);
  },
});

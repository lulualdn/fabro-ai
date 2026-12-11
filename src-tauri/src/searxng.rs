//! Local SearXNG, installed and run by Fabro on a private port (127.0.0.1 only).
//! Install: a standalone Python (python-build-standalone, pinned) in <shared>/deps/python, the SearXNG source in
//! <shared>/deps/searxng/src, then `pip install -r requirements.txt` into that Python. An install made by Fabro 0.2
//! (venv in deps/searxng/venv) is reused as is.
use crate::{download, paths};
use parking_lot::Mutex;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Arc;
use std::time::{Duration, Instant};

static STATE: Mutex<Option<Value>> = Mutex::new(None);
static PROC: Mutex<Option<(Child, u16)>> = Mutex::new(None);
static BUSY: Mutex<()> = Mutex::new(());

pub const PY_TAG: &str = "20251014";
pub const PY_VER: &str = "3.12.12";
const SRC_ZIP: &str = "https://codeload.github.com/searxng/searxng/zip/refs/heads/master";

fn deps() -> PathBuf { crate::places::env_root().unwrap_or_else(paths::shared_dir).join("deps") }
fn dir() -> PathBuf { deps().join("searxng") }
fn src() -> PathBuf { dir().join("src") }
fn set(v: Value) { *STATE.lock() = Some(v); }

pub fn py_target() -> Result<&'static str, String> {
    if cfg!(all(windows, target_arch = "x86_64")) { Ok("x86_64-pc-windows-msvc") }
    else if cfg!(all(windows, target_arch = "aarch64")) { Ok("aarch64-pc-windows-msvc") }
    else if cfg!(all(target_os = "linux", target_arch = "x86_64")) { Ok("x86_64-unknown-linux-gnu") }
    else if cfg!(all(target_os = "linux", target_arch = "aarch64")) { Ok("aarch64-unknown-linux-gnu") }
    else if cfg!(all(target_os = "macos", target_arch = "aarch64")) { Ok("aarch64-apple-darwin") }
    else if cfg!(all(target_os = "macos", target_arch = "x86_64")) { Ok("x86_64-apple-darwin") }
    else { Err("Pas de Python embarqué pour cet ordinateur.".into()) }
}

/// The Python that runs SearXNG: the 0.2 venv if there is one, else the embedded one.
fn python() -> Option<PathBuf> {
    let venv = if cfg!(windows) { dir().join("venv/Scripts/python.exe") } else { dir().join("venv/bin/python") };
    if venv.exists() { return Some(venv); }
    let p = if cfg!(windows) { deps().join("python/python.exe") } else { deps().join("python/bin/python3") };
    p.exists().then_some(p)
}
fn installed() -> bool { python().is_some() && src().join("searx/webapp.py").exists() && dir().join("ok").exists() }

pub fn call(f: &str, a: &Value) -> Result<Value, String> {
    match f {
        "status" => Ok(status()),
        "install" => { let r = install(); if let Err(e) = &r { set(json!({ "status": "error", "error": e })); } r.map(|_| status()) }
        "start" => start(a).map(|p| json!({ "port": p })),
        "stop" => { stop(); Ok(Value::Null) }
        _ => Err(format!("unknown searx op {f}")),
    }
}

fn running_port() -> Option<u16> {
    let mut g = PROC.lock();
    if let Some((c, p)) = g.as_mut() { if matches!(c.try_wait(), Ok(None)) { return Some(*p); } }
    *g = None; None
}

fn status() -> Value {
    let st = STATE.lock().clone().unwrap_or(Value::Null);
    json!({ "installed": installed(), "port": running_port(), "state": st })
}

fn fetch(url: &str, dest: &Path, step: &'static str, from: f64, to: f64) -> Result<(), String> {
    let job = Arc::new(download::Job::default());
    let (j2, stop) = (job.clone(), Arc::new(std::sync::atomic::AtomicBool::new(false)));
    let s2 = stop.clone();
    let t = std::thread::spawn(move || while !s2.load(std::sync::atomic::Ordering::Relaxed) {
        let n = j2.received.load(std::sync::atomic::Ordering::Relaxed) as f64;
        let tot = j2.total.load(std::sync::atomic::Ordering::Relaxed) as f64;
        let k = if tot > 0.0 { (n / tot).min(1.0) } else { 0.0 };
        set(json!({ "status": "installing", "step": step, "progress": from + (to - from) * k }));
        std::thread::sleep(Duration::from_millis(300));
    });
    let r = download::fetch_to(url, dest, &[], &job, None);
    stop.store(true, std::sync::atomic::Ordering::Relaxed); let _ = t.join();
    r.map(|_| ()).map_err(|e| format!("{step} {e}"))
}

pub fn cmd(bin: &Path) -> Command {
    let mut c = Command::new(bin);
    c.env("PYTHONUTF8", "1").env("PYTHONIOENCODING", "utf-8").env("PIP_DISABLE_PIP_VERSION_CHECK", "1");
    #[cfg(windows)] { use std::os::windows::process::CommandExt; c.creation_flags(0x0800_0000); }
    c
}

fn install() -> Result<(), String> {
    let _g = BUSY.try_lock().ok_or("Installation de SearXNG déjà en cours.")?;
    if installed() { set(json!({ "status": "ready" })); return Ok(()); }
    std::fs::create_dir_all(dir()).map_err(|e| e.to_string())?;
    // 1. Python
    if python().is_none() {
        let name = format!("cpython-{PY_VER}+{PY_TAG}-{}-install_only_stripped.tar.gz", py_target()?);
        let url = std::env::var("FABRO_PYTHON_PKG").ok().filter(|s| !s.is_empty())
            .unwrap_or_else(|| format!("https://github.com/astral-sh/python-build-standalone/releases/download/{PY_TAG}/{}", name.replace('+', "%2B")));
        let tmp = deps().join(&name);
        fetch(&url, &tmp, "Téléchargement de Python…", 0.0, 0.3)?;
        set(json!({ "status": "installing", "step": "Décompression de Python…", "progress": 0.3 }));
        let _ = std::fs::remove_dir_all(deps().join("python"));
        crate::engine::extract(&tmp, &deps())?; // the archive holds a python/ folder
        let _ = std::fs::remove_file(&tmp);
        if python().is_none() { return Err("Python embarqué incomplet.".into()); }
        // not needed to run SearXNG
        let lib = if cfg!(windows) { deps().join("python/Lib") } else { deps().join("python/lib/python3.12") };
        for d in ["test", "idlelib", "tkinter", "turtledemo", "ensurepip/_bundled"] { let _ = std::fs::remove_dir_all(lib.join(d)); }
    }
    // 2. SearXNG source
    if !src().join("searx/webapp.py").exists() {
        let url = std::env::var("FABRO_SEARXNG_ZIP").ok().filter(|s| !s.is_empty()).unwrap_or_else(|| SRC_ZIP.into());
        let tmp = dir().join("src.zip");
        fetch(&url, &tmp, "Téléchargement de SearXNG…", 0.3, 0.45)?;
        let unz = dir().join("unz");
        let _ = std::fs::remove_dir_all(&unz);
        std::fs::create_dir_all(&unz).map_err(|e| e.to_string())?;
        crate::engine::extract(&tmp, &unz)?;
        let top = std::fs::read_dir(&unz).map_err(|e| e.to_string())?.flatten().map(|e| e.path())
            .find(|p| p.join("searx").is_dir()).ok_or("Archive SearXNG incomplète.")?;
        let _ = std::fs::remove_dir_all(src());
        std::fs::rename(&top, src()).map_err(|e| e.to_string())?;
        let _ = std::fs::remove_dir_all(&unz); let _ = std::fs::remove_file(&tmp);
    }
    // 3. Dependencies
    set(json!({ "status": "installing", "step": "Installation des dépendances…", "progress": 0.5 }));
    let py = python().ok_or("Python introuvable.")?;
    let mut c = cmd(&py);
    c.args(["-m", "pip", "install", "--no-input", "--disable-pip-version-check", "-r"]).arg(src().join("requirements.txt"))
        .current_dir(src()).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = c.spawn().map_err(|e| format!("pip : {e}"))?;
    let out = child.stdout.take();
    let lines = std::thread::spawn(move || {
        use std::io::BufRead;
        let mut n = 0.0f64;
        if let Some(o) = out { for l in std::io::BufReader::new(o).lines().map_while(Result::ok) {
            if l.starts_with("Collecting") || l.starts_with("Downloading") || l.contains("Installing") { n += 1.0; }
            set(json!({ "status": "installing", "step": "Installation des dépendances…", "progress": (0.5 + n / 90.0).min(0.97) }));
        } }
    });
    let mut err = String::new();
    if let Some(mut e) = child.stderr.take() { use std::io::Read; let _ = e.read_to_string(&mut err); }
    let code = child.wait().map_err(|e| e.to_string())?;
    let _ = lines.join();
    if !code.success() {
        let tail: String = err.lines().rev().take(4).collect::<Vec<_>>().into_iter().rev().collect::<Vec<_>>().join(" ");
        return Err(format!("pip : {}", tail.chars().take(400).collect::<String>()));
    }
    std::fs::write(dir().join("ok"), b"1").map_err(|e| e.to_string())?;
    set(json!({ "status": "ready" }));
    Ok(())
}

const ENGINES: &[&str] = &["google", "bing", "brave", "duckduckgo", "qwant", "wikipedia", "wikidata", "currency",
    "google images", "bing images", "brave.images", "duckduckgo images", "qwant images", "wikicommons.images",
    "youtube", "google videos", "bing videos", "brave.videos", "dailymotion", "vimeo",
    "google news", "bing news", "brave.news", "duckduckgo news", "qwant news",
    "arxiv", "google scholar", "semantic scholar", "github", "stackoverflow", "mdn", "pypi", "npm", "openstreetmap", "photon"];

fn q(s: &str) -> String { serde_json::to_string(s).unwrap_or_default() }

fn settings_file(port: u16, a: &Value) -> Result<PathBuf, String> {
    let f = dir().join("settings.yml");
    let old = std::fs::read_to_string(&f).unwrap_or_default();
    let key = regex::Regex::new(r#"secret_key: "([0-9a-f]+)""#).unwrap().captures(&old).map(|c| c[1].to_string())
        .unwrap_or_else(|| { let b: [u8; 24] = rand::random(); b.iter().map(|x| format!("{x:02x}")).collect() });
    let off: Vec<String> = a["off"].as_array().into_iter().flatten().filter_map(|x| x.as_str().map(String::from)).collect();
    let on: Vec<&str> = ENGINES.iter().copied().filter(|n| !off.iter().any(|o| o == n)).collect();
    let safe = a["safe"].as_u64().unwrap_or(0).min(2);
    let timeout = a["timeout"].as_f64().unwrap_or(3.0).clamp(1.5, 8.0);
    let lang = a["lang"].as_str().filter(|s| s.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')).unwrap_or("auto");
    let mut y = vec![
        "use_default_settings:".to_string(), "  engines:".into(), format!("    keep_only: [{}]", on.iter().map(|n| q(n)).collect::<Vec<_>>().join(", ")),
        "general:".into(), "  instance_name: \"Fabro Search\"".into(), "  enable_metrics: false".into(),
        "server:".into(), format!("  secret_key: \"{key}\""), "  bind_address: \"127.0.0.1\"".into(), format!("  port: {port}"),
        "  limiter: false".into(), "  public_instance: false".into(), "  image_proxy: true".into(), "  method: \"GET\"".into(),
        "search:".into(), "  formats: [html, json]".into(), format!("  safe_search: {safe}"), "  autocomplete: \"duckduckgo\"".into(),
        format!("  default_lang: \"{lang}\""), "  ban_time_on_fail: 5".into(), "  max_ban_time_on_fail: 60".into(),
        "valkey:".into(), "  url: false".into(),
        "ui:".into(), "  default_theme: simple".into(),
        "outgoing:".into(), format!("  request_timeout: {timeout:.1}"), format!("  max_request_timeout: {:.1}", timeout * 2.0),
        "  pool_connections: 100".into(), "  pool_maxsize: 20".into(), "  enable_http2: true".into(),
        "engines:".into(),
    ];
    for n in &on { y.push(format!("  - name: {}\n    disabled: false", q(n))); }
    y.push(String::new());
    std::fs::write(&f, y.join("\n")).map_err(|e| e.to_string())?;
    Ok(f)
}

fn shims() -> PathBuf {
    let d = dir().join("shims");
    if cfg!(windows) && !d.join("pwd.py").exists() {
        let _ = std::fs::create_dir_all(&d);
        let _ = std::fs::write(d.join("pwd.py"), "# Fabro shim: SearXNG imports pwd for Valkey, which Fabro does not use.\nimport getpass, collections\nstruct_passwd = collections.namedtuple('struct_passwd', 'pw_name pw_passwd pw_uid pw_gid pw_gecos pw_dir pw_shell')\ndef getpwuid(uid): return struct_passwd(getpass.getuser(), 'x', 0, 0, '', '', '')\ndef getpwnam(name): return getpwuid(0)\n");
    }
    d
}

fn healthy(port: u16) -> bool {
    let agent = ureq::Agent::config_builder().timeout_global(Some(Duration::from_millis(1500))).proxy(None).build().new_agent();
    agent.get(&format!("http://127.0.0.1:{port}/healthz")).call().map(|r| r.status() == 200).unwrap_or(false)
}

fn free_port() -> Result<u16, String> {
    std::net::TcpListener::bind("127.0.0.1:0").and_then(|l| l.local_addr()).map(|a| a.port()).map_err(|e| e.to_string())
}

fn start(a: &Value) -> Result<u16, String> {
    if let Some(p) = running_port() { if healthy(p) { return Ok(p); } }
    stop();
    if !installed() { return Err("SEARXNG_MISSING".into()); }
    let port = free_port()?;
    let cfg = settings_file(port, a)?;
    let sep = if cfg!(windows) { ";" } else { ":" };
    let mut c = cmd(&python().ok_or("Python introuvable.")?);
    c.args(["-m", "searx.webapp"]).current_dir(src())
        .env("SEARXNG_SETTINGS_PATH", &cfg)
        .env("PYTHONPATH", format!("{}{sep}{}", src().display(), shims().display()))
        .stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::piped());
    let mut child = c.spawn().map_err(|e| format!("SearXNG : {e}"))?;
    let err = child.stderr.take();
    let tail = Arc::new(Mutex::new(Vec::<String>::new()));
    let t2 = tail.clone();
    std::thread::spawn(move || { use std::io::BufRead; if let Some(e) = err { for l in std::io::BufReader::new(e).lines().map_while(Result::ok) {
        let mut v = t2.lock(); v.push(l); if v.len() > 6 { v.remove(0); } } } });
    let t0 = Instant::now();
    loop {
        if let Ok(Some(code)) = child.try_wait() { return Err(format!("SearXNG s'est arrêté ({code}) : {}", tail.lock().join(" ").chars().take(400).collect::<String>())); }
        if healthy(port) { break; }
        if t0.elapsed() > Duration::from_secs(60) { let _ = child.kill(); return Err("SearXNG n'a pas démarré à temps.".into()); }
        std::thread::sleep(Duration::from_millis(400));
    }
    *PROC.lock() = Some((child, port));
    Ok(port)
}

pub fn stop() {
    if let Some((mut c, _)) = PROC.lock().take() { let _ = c.kill(); let _ = c.wait(); }
}

//! ExLlamaV3 through TabbyAPI (github.com/theroyallab/tabbyAPI, AGPL-3.0, run as a separate program; ExLlamaV3 is
//! MIT). NVIDIA only (Windows x64, Linux x64). Install, in places::engine_root("tabby"):
//!   python/   its own python-build-standalone (pip and venv kept, unlike the SearXNG copy)
//!   src/      the TabbyAPI source pinned by our CI (engines release, tabbyapi.zip)
//! then `pip install .[cu12]` (PyTorch CUDA, ExLlamaV3 wheels: about 5 GB).
//! EXL3 models are folders (Hugging Face repo + branch = bits per weight), downloaded here file by file
//! (resumable) into a model library chosen by the user.
use crate::alt::{fetch, read_meta, set, write_meta};
use crate::searxng::{cmd, py_target, PY_TAG, PY_VER};
use parking_lot::Mutex;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::process::{Child, Stdio};
use std::sync::Arc;
use std::time::{Duration, Instant};

static PROC: Mutex<Option<(Child, u16, String, Arc<Mutex<Vec<String>>>)>> = Mutex::new(None);
static BUSY: Mutex<()> = Mutex::new(());

fn root() -> PathBuf { crate::places::engine_root("tabby") }
fn python() -> PathBuf { if cfg!(windows) { root().join("python/python.exe") } else { root().join("python/bin/python3") } }

fn supported() -> Result<(), String> {
    let s = crate::sys::specs();
    if !(cfg!(all(windows, target_arch = "x86_64")) || cfg!(all(target_os = "linux", target_arch = "x86_64"))) {
        return Err("ExLlamaV3 marche sur Windows et Linux (x64).".into());
    }
    if s["accel"].as_str() != Some("cuda") { return Err("ExLlamaV3 demande une carte graphique NVIDIA.".into()); }
    Ok(())
}

fn find_main(dir: &Path) -> Option<PathBuf> {
    if dir.join("main.py").exists() && dir.join("pyproject.toml").exists() { return Some(dir.to_path_buf()); }
    for e in std::fs::read_dir(dir).ok()?.flatten() { if e.path().is_dir() { if let Some(p) = find_main(&e.path()) { return Some(p); } } }
    None
}

fn pip(args: &[&str], cwd: &Path, step: &str, from: f64, to: f64, expect: f64) -> Result<(), String> {
    let mut c = cmd(&python());
    c.args(["-m", "pip"]).args(args).current_dir(cwd).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = c.spawn().map_err(|e| format!("pip : {e}"))?;
    let out = child.stdout.take();
    let st = step.to_string();
    let lines = std::thread::spawn(move || {
        use std::io::BufRead;
        let mut n = 0.0f64;
        if let Some(o) = out { for l in std::io::BufReader::new(o).lines().map_while(Result::ok) {
            if l.starts_with("Collecting") || l.contains("Downloading") || l.contains("Installing") { n += 1.0; }
            set(json!({ "status": "installing", "step": st, "detail": l.chars().take(120).collect::<String>(), "progress": (from + (to - from) * n / expect).min(to) }));
        } }
    });
    let mut err = String::new();
    if let Some(mut e) = child.stderr.take() { use std::io::Read; let _ = e.read_to_string(&mut err); }
    let code = child.wait().map_err(|e| e.to_string())?;
    let _ = lines.join();
    if !code.success() {
        let tail: String = err.lines().rev().take(4).collect::<Vec<_>>().into_iter().rev().collect::<Vec<_>>().join(" ");
        return Err(format!("pip : {}", tail.chars().take(500).collect::<String>()));
    }
    Ok(())
}

pub fn install() -> Result<Value, String> {
    let _g = BUSY.try_lock().ok_or("Installation déjà en cours.")?;
    supported()?;
    set(json!({ "status": "installing", "step": "Recherche de TabbyAPI…", "progress": 0 }));
    let (man, base) = crate::alt::manifest()?;
    let t = &man["tabby"];
    let commit = t["commit"].as_str().unwrap_or("").to_string();
    if let Some(m) = read_meta("tabby") { if m["commit"] == json!(commit) && m["ok"] == true { set(json!({ "status": "ready" })); return Ok(m); } }
    std::fs::create_dir_all(root()).map_err(|e| e.to_string())?;
    // 1. Python
    if !python().exists() {
        let name = format!("cpython-{PY_VER}+{PY_TAG}-{}-install_only_stripped.tar.gz", py_target()?);
        let url = std::env::var("FABRO_PYTHON_PKG").ok().filter(|s| !s.is_empty())
            .unwrap_or_else(|| format!("https://github.com/astral-sh/python-build-standalone/releases/download/{PY_TAG}/{}", name.replace('+', "%2B")));
        let tmp = root().join(&name);
        fetch(&url, &tmp, "Téléchargement de Python…", 0.0, 0.05)?;
        let _ = std::fs::remove_dir_all(root().join("python"));
        crate::engine::extract(&tmp, &root())?;
        let _ = std::fs::remove_file(&tmp);
        if !python().exists() { return Err("Python embarqué incomplet.".into()); }
    }
    // 2. TabbyAPI source
    let asset = t["asset"].as_str().unwrap_or("tabbyapi.zip");
    let url = if asset.starts_with("http") { asset.to_string() } else { format!("{base}{asset}") };
    let tmp = root().join("tabbyapi.zip");
    fetch(&url, &tmp, "Téléchargement de TabbyAPI…", 0.05, 0.08)?;
    let unz = root().join("src.new");
    let _ = std::fs::remove_dir_all(&unz);
    crate::engine::extract(&tmp, &unz)?;
    let _ = std::fs::remove_file(&tmp);
    let top = find_main(&unz).ok_or("Source TabbyAPI incomplète.")?;
    let src = root().join("src");
    let _ = std::fs::remove_dir_all(&src);
    std::fs::rename(&top, &src).map_err(|e| e.to_string())?;
    let _ = std::fs::remove_dir_all(&unz);
    // 3. PyTorch + ExLlamaV3 + TabbyAPI dependencies (pinned by TabbyAPI's own pyproject.toml)
    pip(&["install", "--no-input", "--disable-pip-version-check", "--no-warn-script-location", ".[cu12]"], &src,
        "Installation de PyTorch et ExLlamaV3 (environ 5 Go)…", 0.08, 0.99, 60.0)?;
    let m = json!({ "engine": "tabby", "commit": commit, "python": python(), "src": src, "ok": true,
        "installedAt": std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0) });
    write_meta("tabby", &m)?;
    set(json!({ "status": "ready" }));
    Ok(m)
}

fn healthy(port: u16) -> bool {
    let agent = ureq::Agent::config_builder().proxy(None).timeout_global(Some(Duration::from_millis(1500))).build().new_agent();
    agent.get(&format!("http://127.0.0.1:{port}/v1/models")).call().is_ok()
}

/// Starts TabbyAPI on one EXL3 model folder (stops the previous one). Blocking until it answers (model loaded).
fn start(a: &Value) -> Result<Value, String> {
    let m = read_meta("tabby").filter(|m| m["ok"] == true).ok_or("ExLlamaV3 n'est pas installé.")?;
    let dir = a["model"].as_str().ok_or("Modèle manquant.")?;
    let model = crate::host::fs::check_read(dir).map_err(|_| "Ce dossier de modèle n'est pas autorisé.".to_string())?;
    if !model.join("config.json").exists() { return Err("Ce dossier n'est pas un modèle EXL3.".into()); }
    if let Some((_, port, cur, _)) = PROC.lock().as_ref() { if cur == dir && healthy(*port) { return Ok(json!({ "port": port })); } }
    stop();
    let port = std::net::TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?.local_addr().map_err(|e| e.to_string())?.port();
    let src = PathBuf::from(m["src"].as_str().unwrap_or(""));
    let mut cfg = json!({
        "network": { "host": "127.0.0.1", "port": port, "disable_auth": true, "web_ui": false, "allowed_origins": ["http://127.0.0.1"] },
        "logging": { "log_prompt": false, "log_requests": false, "log_live_status": false },
        "model": { "model_dir": model.parent().unwrap_or(&model), "model_name": model.file_name().map(|s| s.to_string_lossy().to_string()).unwrap_or_default(),
                   "cache_mode": a["cacheMode"].as_str().unwrap_or("FP16"), "gpu_split_auto": true },
    });
    if let Some(n) = a["ctx"].as_u64() { cfg["model"]["max_seq_len"] = json!(n); cfg["model"]["cache_size"] = json!(n); }
    // Big MoE models: experts of the first N layers stay in RAM (partial loading).
    if let Some(n) = a["cpuMoeLayers"].as_u64().filter(|n| *n > 0) { cfg["model"]["cpu_moe_offload_layers"] = json!(n); }
    // JSON is valid YAML: TabbyAPI reads config.yml from its working folder.
    std::fs::write(src.join("config.yml"), serde_json::to_vec_pretty(&cfg).unwrap()).map_err(|e| e.to_string())?;
    let mut c = cmd(&python());
    c.arg("main.py").current_dir(&src).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = c.spawn().map_err(|e| format!("TabbyAPI : {e}"))?;
    let tail = Arc::new(Mutex::new(Vec::<String>::new()));
    for r in [Box::new(child.stdout.take().unwrap()) as Box<dyn std::io::Read + Send>, Box::new(child.stderr.take().unwrap())] {
        let t = tail.clone();
        std::thread::spawn(move || { use std::io::BufRead; for l in std::io::BufReader::new(r).lines().map_while(Result::ok) { let mut g = t.lock(); g.push(l); if g.len() > 40 { g.remove(0); } } });
    }
    *PROC.lock() = Some((child, port, dir.to_string(), tail.clone()));
    let t0 = Instant::now();
    loop {
        std::thread::sleep(Duration::from_millis(500));
        let dead = PROC.lock().as_mut().map(|p| matches!(p.0.try_wait(), Ok(Some(_)))).unwrap_or(true);
        if dead {
            let log = tail.lock().iter().rev().take(6).cloned().collect::<Vec<_>>().into_iter().rev().collect::<Vec<_>>().join(" | ");
            *PROC.lock() = None;
            let oom = log.contains("out of memory") || log.contains("OutOfMemory");
            return Err(if oom { "OUT_OF_MEMORY: pas assez de mémoire vidéo pour ce modèle.".into() } else { format!("TabbyAPI s'est arrêté : {}", log.chars().rev().take(500).collect::<String>().chars().rev().collect::<String>()) });
        }
        if healthy(port) { return Ok(json!({ "port": port })); }
        if t0.elapsed() > Duration::from_secs(600) { stop(); return Err("TIMEOUT: le modèle a mis trop de temps à charger.".into()); }
    }
}

pub fn stop() {
    if let Some((mut c, ..)) = PROC.lock().take() {
        let _ = c.kill();
        let _ = c.wait();
    }
}

// ───────── EXL3 models (Hugging Face) ─────────
fn hf_get(url: &str) -> Result<Value, String> {
    let agent = ureq::Agent::config_builder().timeout_global(Some(Duration::from_secs(30))).build().new_agent();
    let mut r = agent.get(url).header("User-Agent", "Fabro").call().map_err(|e| format!("Hugging Face : {e}"))?;
    serde_json::from_str(&r.body_mut().read_to_string().map_err(|e| e.to_string())?).map_err(|e| e.to_string())
}
fn safe_repo(r: &str) -> Result<String, String> {
    let ok = r.split('/').count() == 2 && r.chars().all(|c| c.is_ascii_alphanumeric() || "-_./".contains(c)) && !r.contains("..");
    if ok { Ok(r.to_string()) } else { Err("Nom de dépôt invalide.".into()) }
}
fn safe_rev(r: &str) -> Result<String, String> {
    if !r.is_empty() && r.len() < 80 && r.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c)) { Ok(r.to_string()) } else { Err("Branche invalide.".into()) }
}

/// Branches of an EXL3 repo (one per bits-per-weight) with their size.
fn variants(repo: &str) -> Result<Value, String> {
    let repo = safe_repo(repo)?;
    let refs = hf_get(&format!("https://huggingface.co/api/models/{repo}/refs"))?;
    let mut out = vec![];
    for b in refs["branches"].as_array().cloned().unwrap_or_default() {
        let name = b["name"].as_str().unwrap_or("").to_string();
        let Ok(rev) = safe_rev(&name) else { continue };
        let files = hf_get(&format!("https://huggingface.co/api/models/{repo}/tree/{rev}?recursive=1")).unwrap_or(json!([]));
        let size: u64 = files.as_array().map(|a| a.iter().filter(|f| f["type"] == "file").map(|f| f["size"].as_u64().unwrap_or(0)).sum()).unwrap_or(0);
        let has = files.as_array().map(|a| a.iter().any(|f| f["path"] == "config.json")).unwrap_or(false);
        if has { out.push(json!({ "rev": rev, "size": size })); }
    }
    Ok(json!(out))
}

static DL: Mutex<Option<Value>> = Mutex::new(None);
/// Downloads repo@rev into <lib>/exl3/<name> (lib = a model library granted through the picker). Resumable.
fn download(a: &Value) -> Result<Value, String> {
    let repo = safe_repo(a["repo"].as_str().unwrap_or(""))?;
    let rev = safe_rev(a["rev"].as_str().unwrap_or("main"))?;
    let lib = crate::host::fs::check(a["library"].as_str().unwrap_or("")).map_err(|_| "Dossier non autorisé.".to_string())?;
    let name = format!("{}-{}", repo.replace('/', "__"), rev);
    let dest = lib.join("exl3").join(&name);
    let files = hf_get(&format!("https://huggingface.co/api/models/{repo}/tree/{rev}?recursive=1"))?;
    let list: Vec<(String, u64)> = files.as_array().cloned().unwrap_or_default().iter().filter(|f| f["type"] == "file")
        .filter_map(|f| Some((f["path"].as_str()?.to_string(), f["size"].as_u64().unwrap_or(0))))
        .filter(|(p, _)| !p.contains("..") && !p.starts_with('.')).collect();
    let total: u64 = list.iter().map(|f| f.1).sum::<u64>().max(1);
    let mut done = 0u64;
    for (p, size) in &list {
        let out = dest.join(p);
        if std::fs::metadata(&out).map(|m| m.len() == *size).unwrap_or(false) { done += size; continue; }
        let job = Arc::new(crate::download::Job::default());
        let (j2, stopf) = (job.clone(), Arc::new(std::sync::atomic::AtomicBool::new(false)));
        let s2 = stopf.clone();
        let (d0, nm) = (done, name.clone());
        let ticker = std::thread::spawn(move || while !s2.load(std::sync::atomic::Ordering::Relaxed) {
            let n = j2.received.load(std::sync::atomic::Ordering::Relaxed);
            *DL.lock() = Some(json!({ "status": "downloading", "name": nm, "received": d0 + n, "total": total }));
            std::thread::sleep(Duration::from_millis(400));
        });
        let url = format!("https://huggingface.co/{repo}/resolve/{rev}/{p}");
        let r = crate::download::fetch_to(&url, &out, &[], &job, None);
        stopf.store(true, std::sync::atomic::Ordering::Relaxed);
        let _ = ticker.join();
        if let Err(e) = r { *DL.lock() = Some(json!({ "status": "error", "name": name, "error": e })); return Err(e); }
        done += size;
    }
    std::fs::write(dest.join("fabro-source.json"), serde_json::to_vec(&json!({ "repo": repo, "rev": rev })).unwrap()).map_err(|e| e.to_string())?;
    *DL.lock() = Some(json!({ "status": "done", "name": name, "received": total, "total": total }));
    Ok(json!({ "path": dest, "name": name, "size": total }))
}

/// EXL3 model folders found in the given libraries (<lib>/exl3/*).
fn list(a: &Value) -> Value {
    let mut out = vec![];
    for l in a["libraries"].as_array().cloned().unwrap_or_default() {
        let Some(l) = l.as_str() else { continue };
        let Ok(dir) = crate::host::fs::check_read(l) else { continue };
        let Ok(rd) = std::fs::read_dir(dir.join("exl3")) else { continue };
        for e in rd.flatten() {
            let p = e.path();
            if !p.join("config.json").exists() || !p.join("fabro-source.json").exists() { continue; }
            let src: Value = std::fs::read_to_string(p.join("fabro-source.json")).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or(json!({}));
            let size: u64 = std::fs::read_dir(&p).map(|r| r.flatten().filter_map(|f| f.metadata().ok()).map(|m| m.len()).sum()).unwrap_or(0);
            out.push(json!({ "path": p, "name": e.file_name().to_string_lossy(), "repo": src["repo"], "rev": src["rev"], "size": size }));
        }
    }
    json!(out)
}

pub fn call(f: &str, a: &Value) -> Result<Value, String> {
    match f {
        "start" => start(a),
        "stop" => { stop(); Ok(Value::Null) }
        "status" => {
            let mut g = PROC.lock();
            let alive = g.as_mut().map(|p| matches!(p.0.try_wait(), Ok(None))).unwrap_or(false);
            Ok(json!({ "installed": read_meta("tabby").map(|m| m["ok"] == true).unwrap_or(false), "supported": supported().err(),
                "running": alive, "port": g.as_ref().map(|p| p.1), "model": g.as_ref().map(|p| p.2.clone()) }))
        }
        "variants" => variants(a["repo"].as_str().unwrap_or("")),
        "download" => download(a),
        "dlProgress" => Ok(DL.lock().clone().unwrap_or(Value::Null)),
        "list" => Ok(list(a)),
        _ => Err(format!("unknown tabby op {f}")),
    }
}

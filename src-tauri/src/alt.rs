//! Optimized engines besides llama.cpp, built by our own CI (.github/workflows/engines.yml) and published in the
//! `engines` release of this repo with a manifest (engines.json):
//! - ik: ik_llama.cpp (github.com/ikawrakow/ik_llama.cpp, MIT). Same GGUF files and the same llama-server API,
//!   faster on CPU and when a big MoE model is only partly in video memory (experts in RAM).
//! - tabby: the TabbyAPI source (github.com/theroyallab/tabbyAPI, AGPL-3.0, run as a separate program) for
//!   ExLlamaV3, see tabby.rs.
//! Each one lives in places::engine_root(name) with a meta.json.
use crate::{download, engine, sys};
use parking_lot::Mutex;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

pub const BASE: &str = "https://github.com/lulualdn/fabro-ai/releases/download/engines/";
static STATE: Mutex<Option<Value>> = Mutex::new(None);
pub fn set(v: Value) { *STATE.lock() = Some(v); }

pub fn meta_file(name: &str) -> PathBuf { crate::places::engine_root(name).join("meta.json") }
pub fn read_meta(name: &str) -> Option<Value> {
    let m: Value = serde_json::from_str(&std::fs::read_to_string(meta_file(name)).ok()?).ok()?;
    let ok = m["bin"].as_str().map(|b| Path::new(b).exists()).unwrap_or(true);
    if ok { Some(m) } else { None }
}
pub fn write_meta(name: &str, m: &Value) -> Result<(), String> {
    crate::host::fs::write_atomic(&meta_file(name), serde_json::to_string_pretty(m).unwrap().as_bytes()).map_err(|e| e.to_string())
}

/// The manifest written by the CI. FABRO_ENGINES_MANIFEST (a file path or URL) is a test hook.
pub fn manifest() -> Result<(Value, String), String> {
    let src = std::env::var("FABRO_ENGINES_MANIFEST").ok().filter(|s| !s.is_empty()).unwrap_or_else(|| format!("{BASE}engines.json"));
    let base = src.rsplit_once('/').map(|(b, _)| format!("{b}/")).unwrap_or_default();
    let text = if src.starts_with("http") {
        let agent = ureq::Agent::config_builder().timeout_global(Some(Duration::from_secs(30))).build().new_agent();
        agent.get(&src).call().map_err(|e| format!("Liste des moteurs introuvable : {e}"))?
            .body_mut().read_to_string().map_err(|e| e.to_string())?
    } else { std::fs::read_to_string(&src).map_err(|e| e.to_string())? };
    Ok((serde_json::from_str(&text).map_err(|e| format!("engines.json : {e}"))?, base))
}

/// Downloads `url` to `dest` while publishing progress between `from` and `to`.
pub fn fetch(url: &str, dest: &Path, step: &str, from: f64, to: f64) -> Result<(), String> {
    let job = Arc::new(download::Job::default());
    let (j2, stop) = (job.clone(), Arc::new(std::sync::atomic::AtomicBool::new(false)));
    let s2 = stop.clone();
    let st = step.to_string();
    let ticker = std::thread::spawn(move || while !s2.load(std::sync::atomic::Ordering::Relaxed) {
        let n = j2.received.load(std::sync::atomic::Ordering::Relaxed) as f64;
        let t = (j2.total.load(std::sync::atomic::Ordering::Relaxed) as f64).max(1.0);
        set(json!({ "status": "installing", "step": st, "progress": from + (to - from) * (n / t).min(1.0) }));
        std::thread::sleep(Duration::from_millis(300));
    });
    let r = download::fetch_to(url, dest, &[], &job, None);
    stop.store(true, std::sync::atomic::Ordering::Relaxed);
    let _ = ticker.join();
    r.map(|_| ()).map_err(|e| format!("Téléchargement : {e}"))
}

fn plat() -> (String, String, String) {
    let s = sys::specs();
    let os = match s["platform"].as_str().unwrap_or("") { "win32" => "windows", "darwin" => "macos", _ => "linux" }.to_string();
    let arch = if s["arch"].as_str() == Some("arm64") { "arm64" } else { "x64" }.to_string();
    (os, arch, s["accel"].as_str().unwrap_or("cpu").to_string())
}

fn find_server(dir: &Path) -> Option<PathBuf> {
    let exe = if cfg!(windows) { "llama-server.exe" } else { "llama-server" };
    let mut stack = vec![dir.to_path_buf()];
    while let Some(d) = stack.pop() {
        for e in std::fs::read_dir(&d).ok()?.flatten() {
            let p = e.path();
            if p.is_dir() { stack.push(p); } else if e.file_name() == exe { return Some(p); }
        }
    }
    None
}

/// ik_llama.cpp: the best build for this computer (CUDA when there is an NVIDIA card, else CPU or Metal).
fn install_ik(force_cpu: bool) -> Result<Value, String> {
    set(json!({ "status": "installing", "step": "Recherche du moteur…", "progress": 0 }));
    let (man, base) = manifest()?;
    let ik = &man["ik"];
    let (os, arch, accel) = plat();
    let builds: Vec<&Value> = ik["builds"].as_array().map(|a| a.iter().collect()).unwrap_or_default();
    let order: &[&str] = if force_cpu { &["cpu"] } else if accel == "cuda" { &["cuda", "cpu"] } else if accel == "metal" { &["metal", "cpu"] } else { &["cpu"] };
    let pick = order.iter().find_map(|v| builds.iter().find(|b| b["os"] == json!(os) && b["arch"] == json!(arch) && b["variant"] == json!(v)))
        .ok_or("ik_llama.cpp n'a pas de version pour cet ordinateur.")?;
    let tag = ik["tag"].as_str().unwrap_or("ik");
    let id = pick["id"].as_str().unwrap_or("build");
    if let Some(m) = read_meta("ik") { if m["tag"] == json!(tag) && m["build"] == json!(id) { set(json!({ "status": "ready" })); return Ok(m); } }
    let root = crate::places::engine_root("ik");
    let dir = root.join(format!("{tag}-{id}"));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let mut files = vec![pick["asset"].as_str().unwrap_or("").to_string()];
    // CUDA runtime (cudart + cuBLAS) from the llama.cpp release the build was made for
    if pick["variant"] == "cuda" { if let Some(u) = pick["cudart"].as_str() { files.push(u.to_string()); } }
    let n = files.len() as f64;
    for (i, f) in files.iter().enumerate() {
        let url = if f.starts_with("http") { f.clone() } else { format!("{base}{f}") };
        let name = url.rsplit('/').next().unwrap_or("pkg").to_string();
        let tmp = root.join(&name);
        fetch(&url, &tmp, "Téléchargement d'ik_llama.cpp…", i as f64 / n, (i + 1) as f64 / n)?;
        set(json!({ "status": "installing", "step": "Décompression…", "progress": (i + 1) as f64 / n }));
        engine::extract(&tmp, &dir)?;
        let _ = std::fs::remove_file(&tmp);
    }
    let bin = find_server(&dir).ok_or("Le paquet ne contient pas llama-server.")?;
    #[cfg(unix)] {
        use std::os::unix::fs::PermissionsExt;
        if let Ok(rd) = std::fs::read_dir(bin.parent().unwrap_or(&dir)) { for e in rd.flatten() { let _ = std::fs::set_permissions(e.path(), std::fs::Permissions::from_mode(0o755)); } }
    }
    let (ok, out) = engine::run_bin(&bin, &dir, &["--version"], Duration::from_secs(20));
    if !ok {
        let _ = std::fs::remove_dir_all(&dir);
        return Err(format!("ik_llama.cpp ne démarre pas sur cet ordinateur : {}", out.chars().rev().take(300).collect::<String>().chars().rev().collect::<String>()));
    }
    for e in std::fs::read_dir(&root).map_err(|e| e.to_string())?.flatten() {
        if e.path().is_dir() && e.path() != dir { let _ = std::fs::remove_dir_all(e.path()); }
    }
    let m = json!({ "engine": "ik", "tag": tag, "commit": ik["commit"], "build": id, "variant": pick["variant"], "dir": dir, "bin": bin,
        "installedAt": std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0) });
    write_meta("ik", &m)?;
    set(json!({ "status": "ready" }));
    Ok(m)
}

fn remove(name: &str) -> Result<Value, String> {
    if !crate::places::ENGINES.contains(&name) || name == "strata" { return Err("Moteur inconnu.".into()); }
    if name == "tabby" { crate::tabby::stop(); }
    let root = crate::places::engine_root(name);
    let _ = std::fs::remove_dir_all(&root);
    Ok(Value::Null)
}

pub fn call(f: &str, a: &Value) -> Result<Value, String> {
    match f {
        "meta" => Ok(read_meta(a["name"].as_str().unwrap_or("ik")).unwrap_or(Value::Null)),
        "progress" => Ok(STATE.lock().clone().unwrap_or(Value::Null)),
        "manifest" => manifest().map(|m| m.0),
        "install" => {
            let r = match a["name"].as_str().unwrap_or("ik") { "ik" => install_ik(a["forceCpu"] == true), "tabby" => crate::tabby::install(), n => Err(format!("Moteur inconnu : {n}")) };
            if let Err(e) = &r { set(json!({ "status": "error", "error": e })); }
            r
        }
        "remove" => remove(a["name"].as_str().unwrap_or("")),
        _ => Err(format!("unknown alt op {f}")),
    }
}

//! Strata (github.com/Niko1221/Strata, MIT), installed and run by Fabro like llama.cpp: the « Strata Terminal »
//! package (strata-control, with its own Python) is downloaded from the latest release into
//! <shared>/engines/strata/<version>. `strata launch` then fetches the engine and the model it is asked for.
//! Beta: no external security audit, off until the user switches it on.
use crate::{download, paths};
use parking_lot::Mutex;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

static STATE: Mutex<Option<Value>> = Mutex::new(None);

fn root() -> PathBuf { crate::places::engine_root("strata") }
fn meta_file() -> PathBuf { root().join("meta.json") }
fn read_meta() -> Option<Value> { std::fs::read_to_string(meta_file()).ok().and_then(|s| serde_json::from_str(&s).ok()) }
fn set(v: Value) { *STATE.lock() = Some(v); }

pub fn call(f: &str, _a: &Value) -> Result<Value, String> {
    match f {
        "meta" => Ok(read_meta().unwrap_or(Value::Null)),
        "progress" => Ok(STATE.lock().clone().unwrap_or(Value::Null)),
        "install" => { let r = install(); if let Err(e) = &r { set(json!({ "status": "error", "error": e })); } r }
        // Where Strata keeps the models it downloads (--data-dir). The folder comes from the picker (granted).
        "setData" => {
            let mut m = read_meta().ok_or("Strata n'est pas installé.")?;
            let from = m["dataDir"].as_str().map(PathBuf::from).unwrap_or_else(|| root().join("data"));
            let to = match _a["path"].as_str().filter(|s| !s.is_empty()) {
                Some(p) => { if crate::host::fs::check(p).is_err() { return Err("Choisis le dossier avec le bouton Changer.".into()); } PathBuf::from(p).join("strata-data") }
                None => root().join("data"),
            };
            if paths::normalize(&from) != paths::normalize(&to) { crate::places::move_dir(&from, &to)?; }
            m["dataDir"] = json!(to);
            std::fs::write(meta_file(), serde_json::to_vec_pretty(&m).unwrap_or_default()).map_err(|e| e.to_string())?;
            Ok(m)
        }
        _ => Err(format!("unknown strata op {f}")),
    }
}

fn target() -> Result<&'static str, String> {
    if cfg!(all(windows, target_arch = "x86_64")) { Ok("windows-x86_64.zip") }
    else if cfg!(all(target_os = "linux", target_arch = "x86_64")) { Ok("linux-x86_64.tar.gz") }
    else if cfg!(all(target_os = "macos", target_arch = "aarch64")) { Ok("macos-arm64.tar.gz") }
    else { Err("Strata marche sur Windows x64, Linux x64 et Mac Apple Silicon.".into()) }
}

fn ver_key(v: &str) -> Vec<u32> { v.split('.').map(|x| x.parse().unwrap_or(0)).collect() }

fn find_bin(dir: &Path) -> Option<PathBuf> {
    let names: &[&str] = if cfg!(windows) { &["strata.exe", "strata.cmd", "strata.bat"] } else { &["strata"] };
    let mut stack = vec![dir.to_path_buf()];
    while let Some(d) = stack.pop() {
        let mut subs = vec![];
        for e in std::fs::read_dir(&d).ok()?.flatten() {
            let p = e.path();
            if p.is_dir() { subs.push(p); continue; }
            let n = e.file_name().to_string_lossy().to_string();
            if names.contains(&n.as_str()) && p.parent().map(|x| x.ends_with("bin")).unwrap_or(false) { return Some(p); }
        }
        stack.extend(subs);
    }
    None
}

use ureq::ResponseExt;

/// Release assets (name, url, size): the GitHub API first, then the public release page (API rate limit, proxies).
fn releases(agent: &ureq::Agent) -> Result<(String, Vec<(String, String, u64)>), String> {
    let api = agent.get("https://api.github.com/repos/Niko1221/Strata/releases/latest")
        .header("User-Agent", "Fabro").header("Accept", "application/vnd.github+json").call()
        .map_err(|e| e.to_string()).and_then(|mut r| r.body_mut().read_json::<Value>().map_err(|e| e.to_string()));
    if let Ok(rel) = api {
        let tag = rel["tag_name"].as_str().unwrap_or("").to_string();
        let l = rel["assets"].as_array().into_iter().flatten().map(|a| (a["name"].as_str().unwrap_or("").to_string(),
            a["browser_download_url"].as_str().unwrap_or("").to_string(), a["size"].as_u64().unwrap_or(0))).collect::<Vec<_>>();
        if !l.is_empty() { return Ok((tag, l)); }
    }
    let ua = "Mozilla/5.0 Fabro";
    let page = agent.get("https://github.com/Niko1221/Strata/releases/latest").header("User-Agent", ua).call().map_err(|e| format!("GitHub : {e}"))?;
    let tag = page.get_uri().path().rsplit('/').next().unwrap_or("").to_string();
    if tag.is_empty() || tag == "latest" { return Err("GitHub : dernière version introuvable.".into()); }
    let html = agent.get(&format!("https://github.com/Niko1221/Strata/releases/expanded_assets/{tag}")).header("User-Agent", ua).call()
        .map_err(|e| format!("GitHub : {e}"))?.body_mut().read_to_string().map_err(|e| e.to_string())?;
    let re = regex::Regex::new(r#"href="(/Niko1221/Strata/releases/download/[^"]+/(strata-control-[^"/]+))""#).unwrap();
    let mut l: Vec<(String, String, u64)> = re.captures_iter(&html).map(|c| (c[2].to_string(), format!("https://github.com{}", &c[1]), 0)).collect();
    l.dedup();
    Ok((tag, l))
}

fn install() -> Result<Value, String> {
    let suffix = target()?;
    set(json!({ "status": "installing", "step": "Recherche de la dernière version de Strata…", "progress": 0 }));
    let agent = ureq::Agent::config_builder().timeout_global(Some(Duration::from_secs(30))).build().new_agent();
    let (tag, assets) = match std::env::var("FABRO_STRATA_PKG") {
        // Test hook: a package URL served locally (CI, sandbox without GitHub).
        Ok(u) if !u.is_empty() => ("local".to_string(), vec![(u.rsplit('/').next().unwrap_or("").to_string(), u.clone(), 0)]),
        _ => releases(&agent)?,
    };
    // strata-control-<version>-<target>, newest version
    let mut best: Option<(Vec<u32>, String, String, u64)> = None;
    for (name, url, size) in assets {
        let Some(rest) = name.strip_prefix("strata-control-") else { continue };
        let Some(ver) = rest.strip_suffix(&format!("-{suffix}")) else { continue };
        let k = ver_key(ver);
        if best.as_ref().map(|b| k > b.0).unwrap_or(true) { best = Some((k, name.clone(), url, size)); }
    }
    let (_, name, url, size) = best.ok_or_else(|| format!("Pas de paquet Strata pour cet ordinateur dans la version {tag}."))?;
    let version = name.trim_start_matches("strata-control-").trim_end_matches(&format!("-{suffix}")).to_string();
    if let Some(m) = read_meta() { if m["version"] == json!(version) && Path::new(m["bin"].as_str().unwrap_or("")).exists() { set(json!({ "status": "ready" })); return Ok(m); } }
    std::fs::create_dir_all(root()).map_err(|e| e.to_string())?;
    let tmp = root().join(&name);
    let job = Arc::new(download::Job::default());
    let (j2, stop) = (job.clone(), Arc::new(std::sync::atomic::AtomicBool::new(false)));
    let s2 = stop.clone();
    let ticker = std::thread::spawn(move || while !s2.load(std::sync::atomic::Ordering::Relaxed) {
        let n = j2.received.load(std::sync::atomic::Ordering::Relaxed);
        let t = j2.total.load(std::sync::atomic::Ordering::Relaxed).max(size).max(1);
        set(json!({ "status": "installing", "step": "Téléchargement de Strata…", "progress": (n as f64 / t as f64).min(1.0) }));
        std::thread::sleep(Duration::from_millis(300));
    });
    let r = download::fetch_to(&url, &tmp, &[], &job, None);
    stop.store(true, std::sync::atomic::Ordering::Relaxed); let _ = ticker.join();
    r.map_err(|e| format!("Téléchargement de Strata : {e}"))?;
    set(json!({ "status": "installing", "step": "Décompression…", "progress": 1 }));
    let dir = root().join(&version);
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    crate::engine::extract(&tmp, &dir)?;
    let _ = std::fs::remove_file(&tmp);
    let bin = find_bin(&dir).ok_or("Le paquet Strata ne contient pas la commande strata.")?;
    #[cfg(unix)] {
        use std::os::unix::fs::PermissionsExt;
        for sub in ["bin", "python/bin"] {
            if let Ok(rd) = std::fs::read_dir(bin.parent().and_then(|b| b.parent()).unwrap_or(&dir).join(sub)) {
                for e in rd.flatten() { let _ = std::fs::set_permissions(e.path(), std::fs::Permissions::from_mode(0o755)); }
            }
        }
    }
    // older versions: keep only this one
    for e in std::fs::read_dir(root()).map_err(|e| e.to_string())?.flatten() {
        if e.path().is_dir() && e.file_name().to_string_lossy() != version && e.file_name() != "data" { let _ = std::fs::remove_dir_all(e.path()); }
    }
    let data = read_meta().and_then(|o| o["dataDir"].as_str().map(PathBuf::from)).unwrap_or_else(|| root().join("data"));
    let m = json!({ "version": version, "tag": tag, "bin": bin, "dir": dir, "dataDir": data, "installedAt": std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0) });
    std::fs::write(meta_file(), serde_json::to_vec_pretty(&m).unwrap_or_default()).map_err(|e| e.to_string())?;
    set(json!({ "status": "ready" }));
    Ok(m)
}

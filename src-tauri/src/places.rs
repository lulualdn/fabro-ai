//! Where Fabro keeps things, chosen by the user: folders granted to the JS core (model libraries, controlled
//! folders), the environments folder (embedded Python for SearXNG, Strata) and the output folder.
//! Machine-level file `<shared>/places.json`. A folder enters the fs scope only through the native picker
//! (`pick_folder`), never from a path the JS core sends.
use crate::{host::fs, paths};
use once_cell::sync::Lazy;
use parking_lot::RwLock;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};

#[derive(Default, Clone)]
struct Places { grants: Vec<Value>, env: Option<PathBuf>, output: Option<PathBuf>, engines: serde_json::Map<String, Value> }

static P: Lazy<RwLock<Places>> = Lazy::new(|| RwLock::new(load()));

fn file() -> PathBuf { paths::shared_dir().join("places.json") }

fn load() -> Places {
    let v: Value = std::fs::read_to_string(file()).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or(json!({}));
    let pb = |k: &str| v[k].as_str().filter(|s| !s.is_empty()).map(PathBuf::from);
    Places { grants: v["grants"].as_array().cloned().unwrap_or_default(), env: pb("env"), output: pb("output"), engines: v["engines"].as_object().cloned().unwrap_or_default() }
}

fn save(p: &Places) -> Result<(), String> {
    let v = json!({ "grants": p.grants, "env": p.env, "output": p.output, "engines": p.engines });
    std::fs::create_dir_all(paths::shared_dir()).map_err(|e| e.to_string())?;
    let tmp = file().with_extension("tmp");
    std::fs::write(&tmp, serde_json::to_vec_pretty(&v).unwrap()).map_err(|e| e.to_string())?;
    std::fs::rename(tmp, file()).map_err(|e| e.to_string())
}

/// At start: put saved folders back in the fs scope.
pub fn init() {
    let p = P.read().clone();
    for g in &p.grants { if let Some(s) = g["path"].as_str() { fs::grant(PathBuf::from(s)); } }
    if let Some(e) = &p.env { fs::grant(e.clone()); }
    if let Some(o) = &p.output { fs::grant(o.clone()); }
    for v in p.engines.values() { if let Some(s) = v.as_str() { fs::grant(PathBuf::from(s)); } }
}

/// Root of the environments (Python for SearXNG, Strata). Default: the shared data folder.
pub fn env_root() -> Option<PathBuf> { P.read().env.clone() }
pub fn output_dir() -> Option<PathBuf> { P.read().output.clone() }
/// Engines installed by Fabro besides llama.cpp (strata, ik, tabby): a folder chosen for this one engine,
/// else <environments>/engines/<name>.
pub const ENGINES: [&str; 3] = ["strata", "ik", "tabby"];
pub fn engine_custom(name: &str) -> Option<PathBuf> { P.read().engines.get(name).and_then(|v| v.as_str()).map(PathBuf::from) }
pub fn engine_root(name: &str) -> PathBuf {
    engine_custom(name).unwrap_or_else(|| env_root().unwrap_or_else(paths::shared_dir).join("engines").join(name))
}
/// Moves an engine to a folder chosen in the picker (purpose "env"), or back to the default (None).
/// Absolute paths in its meta.json follow.
pub fn set_engine_dir(name: &str, to: Option<PathBuf>) -> Result<Value, String> {
    if !ENGINES.contains(&name) { return Err("Moteur inconnu.".into()); }
    let from = engine_root(name);
    let target = match &to {
        Some(t) => { if fs::check(&t.to_string_lossy()).is_err() { return Err("Choisis le dossier avec le bouton Changer.".into()); } t.join(name) }
        None => env_root().unwrap_or_else(paths::shared_dir).join("engines").join(name),
    };
    if paths::normalize(&from) != paths::normalize(&target) {
        move_dir(&from, &target)?;
        rewrite_meta(&target.join("meta.json"), &from, &target);
    }
    let mut p = P.write();
    match to { Some(_) => { p.engines.insert(name.into(), json!(target)); } None => { p.engines.remove(name); } }
    save(&p)?; drop(p);
    Ok(view())
}
pub fn rewrite_meta(mf: &Path, a: &Path, b: &Path) {
    if let Ok(s) = std::fs::read_to_string(mf) {
        let esc = |p: &Path| serde_json::to_string(&p.to_string_lossy()).unwrap_or_default().trim_matches('"').to_string();
        let _ = std::fs::write(mf, s.replace(&esc(a), &esc(b)));
    }
}

/// Folders that would give access to too much: a drive root, the home folder itself.
fn too_wide(p: &Path) -> bool {
    p.parent().is_none() || p.components().count() <= 1 || dirs::home_dir().map(|h| paths::normalize(&h) == paths::normalize(p)).unwrap_or(false)
}

#[tauri::command]
pub async fn pick_folder(app: tauri::AppHandle, purpose: String, title: Option<String>) -> Result<Option<Value>, String> {
    use tauri_plugin_dialog::DialogExt;
    let mut d = app.dialog().file();
    if let Some(t) = title { d = d.set_title(t); }
    let Some(fp) = d.blocking_pick_folder() else { return Ok(None) };
    let dir = paths::normalize(&fp.into_path().map_err(|e| e.to_string())?);
    if too_wide(&dir) { return Err("Choisis un dossier plus précis (pas la racine du disque ni ton dossier personnel).".into()); }
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let mut p = P.write();
    match purpose.as_str() {
        "env" => { fs::grant(dir.clone()); return Ok(Some(json!({ "path": dir }))); } // applied by places.setEnv (moves the files)
        "output" => { p.output = Some(dir.clone()); }
        _ => {
            // "library" (models) or "controlled" (folders the AI may use)
            let kind = if purpose == "library" { "library" } else { "controlled" };
            let s = dir.to_string_lossy().to_string();
            if let Some(g) = p.grants.iter_mut().find(|g| g["path"] == s) { if kind == "controlled" { g["controlled"] = json!(true); } }
            else { p.grants.push(json!({ "path": s, "controlled": kind == "controlled", "write": kind == "controlled", "at": now() })); }
        }
    }
    fs::grant(dir.clone());
    save(&p)?;
    Ok(Some(json!({ "path": dir })))
}

fn now() -> u64 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0) }

fn copy_dir(a: &Path, b: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(b)?;
    for e in std::fs::read_dir(a)? {
        let e = e?; let t = e.file_type()?; let to = b.join(e.file_name());
        if t.is_dir() { copy_dir(&e.path(), &to)?; }
        else if t.is_symlink() {
            #[cfg(unix)] { let l = std::fs::read_link(e.path())?; let _ = std::os::unix::fs::symlink(l, &to); }
            #[cfg(not(unix))] { std::fs::copy(e.path(), &to)?; }
        } else { std::fs::copy(e.path(), &to)?; }
    }
    Ok(())
}

/// Moves a folder: rename when on the same disk, else copy then delete.
pub fn move_dir(a: &Path, b: &Path) -> Result<(), String> {
    if !a.exists() { return Ok(()); }
    if b.exists() && std::fs::read_dir(b).map(|mut d| d.next().is_some()).unwrap_or(false) { return Err(format!("Le dossier {} n'est pas vide.", b.display())); }
    if let Some(parent) = b.parent() { std::fs::create_dir_all(parent).map_err(|e| e.to_string())?; }
    let _ = std::fs::remove_dir(b);
    if std::fs::rename(a, b).is_ok() { return Ok(()); }
    copy_dir(a, b).map_err(|e| { let _ = std::fs::remove_dir_all(b); format!("Copie impossible : {e}") })?;
    std::fs::remove_dir_all(a).map_err(|e| e.to_string())
}

/// Environments: <root>/deps (Python + SearXNG) and <root>/engines/strata.
fn env_parts(root: &Path) -> Vec<(PathBuf, &'static str)> {
    let mut v = vec![(root.join("deps"), "deps")];
    for (n, rel) in [("strata", "engines/strata"), ("ik", "engines/ik"), ("tabby", "engines/tabby")] {
        if engine_custom(n).is_none() { v.push((root.join("engines").join(n), rel)); }
    }
    v
}

fn dir_size(p: &Path) -> u64 {
    let Ok(rd) = std::fs::read_dir(p) else { return 0 };
    rd.flatten().map(|e| match e.file_type() { Ok(t) if t.is_dir() => dir_size(&e.path()), Ok(t) if t.is_file() => e.metadata().map(|m| m.len()).unwrap_or(0), _ => 0 }).sum()
}

fn set_env(to: Option<PathBuf>) -> Result<Value, String> {
    let from = env_root().unwrap_or_else(paths::shared_dir);
    let target = to.clone().unwrap_or_else(paths::shared_dir);
    if paths::normalize(&from) == paths::normalize(&target) { return Ok(view()); }
    if let Some(t) = &to {
        // Only a folder chosen in the picker: it was granted there.
        if fs::check(&t.to_string_lossy()).is_err() { return Err("Choisis le dossier avec le bouton Changer.".into()); }
    }
    crate::searxng::stop();
    for ((a, rel), (b, _)) in env_parts(&from).into_iter().zip(env_parts(&target)) {
        move_dir(&a, &b).map_err(|e| format!("{rel} : {e}"))?;
        // meta.json keeps absolute paths: point them to the new place
        if rel.starts_with("engines/") { rewrite_meta(&b.join("meta.json"), &a, &b); }
    }
    let mut p = P.write();
    p.env = to;
    save(&p)?;
    drop(p);
    Ok(view())
}

fn view() -> Value {
    let p = P.read().clone();
    let env = p.env.clone().unwrap_or_else(paths::shared_dir);
    json!({
        "shared": paths::shared_dir(),
        "env": env, "envCustom": p.env.is_some(),
        "envSize": env_parts(&env).iter().map(|(d, _)| dir_size(d)).sum::<u64>(),
        "output": paths::output_dir(), "outputCustom": p.output.is_some(),
        "grants": p.grants,
        "engines": ENGINES.iter().map(|n| { let d = engine_root(n); json!({ "name": n, "path": d, "custom": engine_custom(n).is_some(), "size": dir_size(&d) }) }).collect::<Vec<_>>(),
    })
}

pub fn call(f: &str, a: &Value) -> Result<Value, String> {
    match f {
        "get" => Ok(view()),
        "setEngine" => set_engine_dir(a["name"].as_str().unwrap_or(""), a["path"].as_str().filter(|s| !s.is_empty()).map(PathBuf::from)),
        "setEnv" => set_env(a["path"].as_str().filter(|s| !s.is_empty()).map(PathBuf::from)),
        "resetOutput" => { let mut p = P.write(); p.output = None; save(&p)?; drop(p); Ok(view()) }
        "setGrant" => {
            // Change the flags of a folder already granted (never adds one).
            let path = a["path"].as_str().unwrap_or("");
            let mut p = P.write();
            let g = p.grants.iter_mut().find(|g| g["path"] == path).ok_or("Dossier inconnu.")?;
            for k in ["controlled", "write", "label"] { if !a[k].is_null() { g[k] = a[k].clone(); } }
            save(&p)?; drop(p); Ok(view())
        }
        "revoke" => {
            // Leaves the scope at the next start; the files are not touched.
            let path = a["path"].as_str().unwrap_or("");
            let mut p = P.write();
            if a["keepLibrary"] == true { if let Some(g) = p.grants.iter_mut().find(|g| g["path"] == path) { g["controlled"] = json!(false); g["write"] = json!(false); } }
            else { p.grants.retain(|g| g["path"] != path); fs::revoke(Path::new(path)); }
            save(&p)?; drop(p); Ok(view())
        }
        _ => Err(format!("unknown places op {f}")),
    }
}

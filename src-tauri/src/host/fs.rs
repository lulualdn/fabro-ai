//! File access for the JS core, limited to Fabro's folders (+ folders the user granted through a native dialog).
use crate::paths;
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use once_cell::sync::Lazy;
use parking_lot::RwLock;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};

static GRANTS: Lazy<RwLock<Vec<PathBuf>>> = Lazy::new(|| RwLock::new(Vec::new()));

/// Only Rust code (native file dialogs, places.rs) may call this: never exposed as an op.
pub fn grant(dir: PathBuf) { let d = paths::normalize(&dir); let mut g = GRANTS.write(); if !g.contains(&d) { g.push(d); } }
pub fn revoke(dir: &Path) { let d = paths::normalize(dir); GRANTS.write().retain(|g| g != &d); }

pub fn roots() -> Vec<PathBuf> {
    let mut r = vec![paths::shared_dir(), paths::output_dir(), std::env::temp_dir().join("fabro")];
    r.extend(GRANTS.read().iter().cloned());
    r.into_iter().map(|p| paths::normalize(&p)).collect()
}

/// Read-only: model folders of other local apps (Ollama, LM Studio), so their GGUF files can be used in place.
fn read_roots() -> Vec<PathBuf> {
    let mut r = vec![];
    if let Ok(v) = std::env::var("OLLAMA_MODELS") { if !v.is_empty() { r.push(PathBuf::from(v)); } }
    if let Some(h) = dirs::home_dir() {
        r.push(h.join(".ollama").join("models"));
        r.push(h.join(".lmstudio").join("models"));
        r.push(h.join(".cache").join("lm-studio").join("models"));
    }
    if cfg!(target_os = "linux") { r.push(PathBuf::from("/usr/share/ollama/.ollama/models")); }
    r.into_iter().map(|p| paths::normalize(&p)).collect()
}

pub fn check_read(p: &str) -> Result<PathBuf, String> {
    check(p).or_else(|e| {
        let n = paths::normalize(Path::new(p));
        let real = n.canonicalize().unwrap_or(n.clone());
        for root in read_roots() {
            let rr = root.canonicalize().unwrap_or(root.clone());
            if n.starts_with(&root) && real.starts_with(&rr) { return Ok(n); }
        }
        Err(e)
    })
}

pub fn check(p: &str) -> Result<PathBuf, String> {
    let raw = Path::new(p);
    if !raw.is_absolute() { return Err(format!("EACCES: relative path {p}")); }
    let n = paths::normalize(raw);
    // Resolve symlinks of the part that exists, so a link inside a root cannot point outside.
    let real = n.ancestors().find(|a| a.exists())
        .and_then(|a| a.canonicalize().ok().map(|c| c.join(n.strip_prefix(a).unwrap_or(Path::new("")))))
        .unwrap_or(n.clone());
    for root in roots() {
        let rr = root.canonicalize().unwrap_or(root.clone());
        if n.starts_with(&root) || real.starts_with(&rr) { return Ok(n); }
    }
    Err(format!("EACCES: outside Fabro folders: {p}"))
}

fn s<'a>(a: &'a Value, k: &str) -> Result<&'a str, String> { a[k].as_str().ok_or(format!("missing {k}")) }
fn err(e: std::io::Error, p: &str) -> String {
    let code = match e.kind() {
        std::io::ErrorKind::NotFound => "ENOENT",
        std::io::ErrorKind::PermissionDenied => "EACCES",
        std::io::ErrorKind::AlreadyExists => "EEXIST",
        _ => "EIO",
    };
    format!("{code}: {e}: {p}")
}

/// Write through a temp file then rename, like store.js writeJSON.
pub fn write_atomic(p: &Path, data: &[u8]) -> std::io::Result<()> {
    if let Some(d) = p.parent() { std::fs::create_dir_all(d)?; }
    let tmp = p.with_extension(format!("{}.tmp", std::process::id()));
    std::fs::write(&tmp, data)?;
    std::fs::rename(&tmp, p)
}

pub fn call(f: &str, a: &Value) -> Result<Value, String> {
    let path = s(a, "path").unwrap_or("");
    match f {
        "read" => {
            let p = check_read(path)?;
            let b = std::fs::read(&p).map_err(|e| err(e, path))?;
            Ok(if a["enc"] == "base64" { json!(B64.encode(b)) } else { json!(String::from_utf8_lossy(&b)) })
        }
        "write" | "append" => {
            let p = check(path)?;
            let data = if a["enc"] == "base64" { B64.decode(s(a, "data")?).map_err(|e| e.to_string())? } else { s(a, "data")?.as_bytes().to_vec() };
            if f == "append" {
                use std::io::Write;
                if let Some(d) = p.parent() { std::fs::create_dir_all(d).map_err(|e| err(e, path))?; }
                let mut fh = std::fs::OpenOptions::new().create(true).append(true).open(&p).map_err(|e| err(e, path))?;
                fh.write_all(&data).map_err(|e| err(e, path))?;
            } else {
                write_atomic(&p, &data).map_err(|e| err(e, path))?;
            }
            Ok(Value::Null)
        }
        "readAt" => {
            use std::io::{Read, Seek, SeekFrom};
            let p = check_read(path)?;
            let mut fh = std::fs::File::open(&p).map_err(|e| err(e, path))?;
            fh.seek(SeekFrom::Start(a["offset"].as_u64().unwrap_or(0))).map_err(|e| err(e, path))?;
            let mut b = vec![0u8; a["length"].as_u64().unwrap_or(0).min(64 << 20) as usize];
            let mut n = 0;
            while n < b.len() { let k = fh.read(&mut b[n..]).map_err(|e| err(e, path))?; if k == 0 { break; } n += k; }
            b.truncate(n);
            Ok(json!(B64.encode(b)))
        }
        "sha256" => {
            // Whole-file hash in Rust (models are several GB: never through JS memory).
            use sha2::{Digest, Sha256}; use std::io::Read;
            let p = check_read(path)?;
            let mut f = std::fs::File::open(&p).map_err(|e| err(e, path))?;
            let mut h = Sha256::new(); let mut b = vec![0u8; 4 << 20];
            loop { let n = f.read(&mut b).map_err(|e| err(e, path))?; if n == 0 { break; } h.update(&b[..n]); }
            Ok(json!(format!("{:x}", h.finalize())))
        }
        "realpath" => { let p = check_read(path)?; Ok(json!(p.canonicalize().map_err(|e| err(e, path))?)) }
        "statfs" => {
            // Free / total bytes of the disk holding `path` (longest mount point that prefixes it).
            let p = check(path)?;
            let p = p.canonicalize().unwrap_or(p);
            let disks = sysinfo::Disks::new_with_refreshed_list();
            let d = disks.iter().filter(|d| p.starts_with(d.mount_point())).max_by_key(|d| d.mount_point().as_os_str().len());
            match d {
                Some(d) => Ok(json!({ "bavail": d.available_space(), "blocks": d.total_space(), "bsize": 1, "kind": format!("{:?}", d.kind()) })),
                None => Err(format!("ENOENT: no disk for {path}")),
            }
        }
        "exists" => Ok(json!(check_read(path).map(|p| p.exists()).unwrap_or(false))),
        "stat" => {
            let p = check_read(path)?;
            let m = std::fs::metadata(&p).map_err(|e| err(e, path))?;
            let ms = |t: std::io::Result<std::time::SystemTime>| t.ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_millis() as u64).unwrap_or(0);
            Ok(json!({ "size": m.len(), "dir": m.is_dir(), "file": m.is_file(), "mtimeMs": ms(m.modified()), "birthtimeMs": ms(m.created()) }))
        }
        "list" => {
            let p = check_read(path)?;
            let mut out = vec![];
            for e in std::fs::read_dir(&p).map_err(|e| err(e, path))?.flatten() {
                let dir = e.file_type().map(|t| t.is_dir()).unwrap_or(false);
                out.push(json!({ "name": e.file_name().to_string_lossy(), "dir": dir }));
            }
            Ok(json!(out))
        }
        "mkdir" => { let p = check(path)?; std::fs::create_dir_all(&p).map_err(|e| err(e, path))?; Ok(Value::Null) }
        "rm" => {
            let p = check(path)?;
            if !p.exists() { return if a["force"] == true { Ok(Value::Null) } else { Err(format!("ENOENT: {path}")) }; }
            let r = if p.is_dir() {
                if a["recursive"] == true { std::fs::remove_dir_all(&p) } else { std::fs::remove_dir(&p) }
            } else { std::fs::remove_file(&p) };
            r.map_err(|e| err(e, path))?;
            Ok(Value::Null)
        }
        "rename" => {
            let from = check(s(a, "from")?)?; let to = check(s(a, "to")?)?;
            std::fs::rename(&from, &to).map_err(|e| err(e, path))?; Ok(Value::Null)
        }
        "copy" => {
            let from = check(s(a, "from")?)?; let to = check(s(a, "to")?)?;
            std::fs::copy(&from, &to).map_err(|e| err(e, path))?; Ok(Value::Null)
        }
        _ => Err(format!("unknown fs op {f}")),
    }
}

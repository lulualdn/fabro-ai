//! Resumable downloads (port of download.js): `.part` file + HTTP Range, speed limit, optional sha256,
//! progress readable with `dl.status`. Each download runs on its own thread.
use crate::host::fs::check;
use once_cell::sync::Lazy;
use parking_lot::Mutex;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

#[derive(Default)]
pub struct Job { pub received: AtomicU64, pub total: AtomicU64, pub cancel: AtomicBool, pub limit_bps: AtomicU64, pub done: AtomicBool, pub error: Mutex<Option<String>>, pub dest: PathBuf }
static JOBS: Lazy<Mutex<HashMap<u64, Arc<Job>>>> = Lazy::new(|| Mutex::new(HashMap::new()));
static NEXT: AtomicU64 = AtomicU64::new(1);

pub fn agent(timeout_s: u64) -> ureq::Agent {
    ureq::Agent::config_builder()
        .timeout_connect(Some(Duration::from_secs(20)))
        .timeout_recv_body(Some(Duration::from_secs(timeout_s)))
        .http_status_as_error(false)
        .user_agent("Fabro")
        .tls_config(tls())
        .build().into()
}
/// The OS certificate store (works behind company proxies that add their own authority).
pub fn tls() -> ureq::tls::TlsConfig {
    ureq::tls::TlsConfig::builder().root_certs(ureq::tls::RootCerts::PlatformVerifier).build()
}

/// Blocking download into `dest` (resumes `dest.part`). Returns the final size.
pub fn fetch_to(url: &str, dest: &Path, headers: &[(String, String)], job: &Job, sha256: Option<&str>) -> Result<u64, String> {
    if let Some(d) = dest.parent() { std::fs::create_dir_all(d).map_err(|e| e.to_string())?; }
    let part = PathBuf::from(format!("{}.part", dest.display()));
    let mut start = std::fs::metadata(&part).map(|m| m.len()).unwrap_or(0);
    let mut req = agent(120).get(url);
    for (k, v) in headers { req = req.header(k.as_str(), v.as_str()); }
    if start > 0 { req = req.header("Range", &format!("bytes={start}-")); }
    let mut res = req.call().map_err(|e| format!("NETWORK: {e}"))?;
    let status = res.status().as_u16();
    if status == 416 && start > 0 { std::fs::rename(&part, dest).map_err(|e| e.to_string())?; return Ok(start); }
    if !(200..300).contains(&status) { return Err(format!("HTTP {status} for {}", dest.file_name().unwrap_or_default().to_string_lossy())); }
    if start > 0 && status != 206 { start = 0; }
    let len: u64 = res.headers().get("content-length").and_then(|v| v.to_str().ok()).and_then(|v| v.parse().ok()).unwrap_or(0);
    job.total.store(start + len, Ordering::Relaxed);
    job.received.store(start, Ordering::Relaxed);
    let mut out = std::fs::OpenOptions::new().create(true).write(true).append(start > 0).truncate(start == 0).open(&part).map_err(|e| e.to_string())?;
    let mut r = res.body_mut().as_reader();
    let mut buf = vec![0u8; 1 << 16];
    let (mut win_start, mut win_bytes) = (Instant::now(), 0u64);
    loop {
        if job.cancel.load(Ordering::Relaxed) { return Err("ABORTED".into()); }
        let n = r.read(&mut buf).map_err(|e| format!("NETWORK: {e}"))?;
        if n == 0 { break; }
        out.write_all(&buf[..n]).map_err(|e| e.to_string())?;
        job.received.fetch_add(n as u64, Ordering::Relaxed);
        let cap = job.limit_bps.load(Ordering::Relaxed);
        if cap > 0 {
            win_bytes += n as u64;
            let ahead = (win_bytes as f64 / cap as f64 * 1000.0) - win_start.elapsed().as_millis() as f64;
            if ahead > 5.0 { std::thread::sleep(Duration::from_millis(ahead.min(2000.0) as u64)); }
            if win_start.elapsed() > Duration::from_secs(3) { win_start = Instant::now(); win_bytes = 0; }
        }
    }
    out.flush().map_err(|e| e.to_string())?;
    drop(out);
    if let Some(want) = sha256 {
        let mut h = Sha256::new(); let mut f = std::fs::File::open(&part).map_err(|e| e.to_string())?;
        loop { let n = f.read(&mut buf).map_err(|e| e.to_string())?; if n == 0 { break; } h.update(&buf[..n]); }
        let got: String = h.finalize().iter().map(|b| format!("{b:02x}")).collect();
        if !got.eq_ignore_ascii_case(want) { let _ = std::fs::remove_file(&part); return Err(format!("CHECKSUM: {got}")); }
    }
    std::fs::rename(&part, dest).map_err(|e| e.to_string())?;
    Ok(job.received.load(Ordering::Relaxed))
}

pub fn call(f: &str, a: &Value) -> Result<Value, String> {
    match f {
        "start" => {
            let url = a["url"].as_str().ok_or("missing url")?.to_string();
            let dest = check(a["dest"].as_str().ok_or("missing dest")?)?;
            let headers: Vec<(String, String)> = a["headers"].as_object().map(|o| o.iter().filter_map(|(k, v)| v.as_str().map(|v| (k.clone(), v.to_string()))).collect()).unwrap_or_default();
            let sha = a["sha256"].as_str().map(String::from);
            let job = Arc::new(Job { dest: dest.clone(), ..Default::default() });
            job.limit_bps.store(a["limitBps"].as_u64().unwrap_or(0), Ordering::Relaxed);
            let id = NEXT.fetch_add(1, Ordering::Relaxed);
            JOBS.lock().insert(id, job.clone());
            std::thread::spawn(move || {
                let r = fetch_to(&url, &dest, &headers, &job, sha.as_deref());
                if let Err(e) = r { *job.error.lock() = Some(e); }
                job.done.store(true, Ordering::Relaxed);
            });
            Ok(json!({ "id": id }))
        }
        "status" => {
            let id = a["id"].as_u64().ok_or("missing id")?;
            let j = JOBS.lock().get(&id).cloned().ok_or("no download")?;
            let done = j.done.load(Ordering::Relaxed);
            let err = j.error.lock().clone();
            if done { JOBS.lock().remove(&id); }
            Ok(json!({ "received": j.received.load(Ordering::Relaxed), "total": j.total.load(Ordering::Relaxed), "done": done, "error": err }))
        }
        "limit" => { if let Some(j) = JOBS.lock().get(&a["id"].as_u64().unwrap_or(0)) { j.limit_bps.store(a["limitBps"].as_u64().unwrap_or(0), Ordering::Relaxed); } Ok(Value::Null) }
        "cancel" => { if let Some(j) = JOBS.lock().get(&a["id"].as_u64().unwrap_or(0)) { j.cancel.store(true, Ordering::Relaxed); } Ok(Value::Null) }
        _ => Err(format!("unknown dl op {f}")),
    }
}

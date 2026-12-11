//! llama.cpp `llama-server` sidecar (port of the process side of engine.js): picks and installs the build for this
//! machine (CUDA / Vulkan / Metal / CPU, with fallbacks and rollback), launches instances, waits for /health,
//! classifies failures, stops them. What to launch (threads, layers, context, KV…) is planned by the JS core
//! (autotune / governor, ported from 0.2) which passes the final argv here.
use crate::{download, paths, sys};
use once_cell::sync::Lazy;
use parking_lot::Mutex;
use regex::Regex;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Arc;
use std::time::{Duration, Instant};

const EXE: &str = if cfg!(windows) { "llama-server.exe" } else { "llama-server" };
fn root() -> PathBuf { paths::in_shared("engine") }
fn meta_file() -> PathBuf { root().join("current.json") }

static STATE: Lazy<Mutex<Value>> = Lazy::new(|| Mutex::new(json!({ "status": "idle", "progress": null, "error": null })));
fn set(p: Value) { let mut s = STATE.lock(); if let (Some(o), Some(n)) = (s.as_object_mut(), p.as_object()) { for (k, v) in n { o.insert(k.clone(), v.clone()); } } }

pub struct EngErr { code: &'static str, msg: String, detail: String }
impl EngErr { fn new(code: &'static str, msg: impl Into<String>, detail: impl Into<String>) -> Self { EngErr { code, msg: msg.into(), detail: detail.into() } } }
impl std::fmt::Display for EngErr { fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result { write!(f, "{}: {}", self.code, self.msg) } }

pub fn read_meta() -> Option<Value> {
    let m: Value = serde_json::from_str(&std::fs::read_to_string(meta_file()).ok()?).ok()?;
    if Path::new(m["bin"].as_str()?).exists() { Some(m) } else { None }
}
fn write_meta(m: &Value) -> Result<(), String> { crate::host::fs::write_atomic(&meta_file(), serde_json::to_string_pretty(m).unwrap().as_bytes()).map_err(|e| e.to_string()) }

// ───────── builds ─────────
struct Cand { id: &'static str, re: Regex, variant: &'static str, cudart: bool, names: Vec<String> /* with {t} */ }
const CUDA13: [&str; 7] = ["13.3", "13.4", "13.2", "13.1", "13.0", "13.5", "13.6"];
fn r(tail: &str) -> Regex { Regex::new(&format!("^llama-[^/]*-bin-{tail}$")).unwrap() }
fn both(base: &str) -> Vec<String> { vec![format!("{base}.zip"), format!("{base}.tar.gz")] }

fn candidates(specs: &Value) -> Vec<Cand> {
    let p = specs["platform"].as_str().unwrap_or("");
    let a = specs["arch"].as_str().unwrap_or("x64");
    let accel = specs["accel"].as_str().unwrap_or("cpu");
    let mut l = vec![];
    if p == "win32" {
        if a == "arm64" {
            l.push(Cand { id: "cpu-arm64", re: r(r"win-cpu-arm64\.zip"), variant: "cpu", cudart: false, names: vec!["llama-{t}-bin-win-cpu-arm64.zip".into()] });
            l.push(Cand { id: "cpu", re: r(r"win-cpu-x64\.zip"), variant: "cpu", cudart: false, names: vec!["llama-{t}-bin-win-cpu-x64.zip".into()] });
            return l;
        }
        if accel == "cuda" {
            l.push(Cand { id: "cuda12", re: r(r"win-cuda-12[\d.]*-x64\.zip"), variant: "cuda", cudart: true, names: vec!["llama-{t}-bin-win-cuda-12.4-x64.zip".into()] });
            l.push(Cand { id: "cuda13", re: r(r"win-cuda-1[3-9][\d.]*-x64\.zip"), variant: "cuda", cudart: true, names: CUDA13.iter().map(|v| format!("llama-{{t}}-bin-win-cuda-{v}-x64.zip")).collect() });
        }
        if accel != "cpu" { l.push(Cand { id: "vulkan", re: r(r"win-vulkan-x64\.zip"), variant: "vulkan", cudart: false, names: vec!["llama-{t}-bin-win-vulkan-x64.zip".into()] }); }
        l.push(Cand { id: "cpu", re: r(r"win-cpu-x64\.zip"), variant: "cpu", cudart: false, names: vec!["llama-{t}-bin-win-cpu-x64.zip".into()] });
        return l;
    }
    if p == "darwin" {
        return if a == "arm64" { vec![Cand { id: "metal", re: r(r"macos-arm64\.(zip|tar\.gz)"), variant: "metal", cudart: false, names: both("llama-{t}-bin-macos-arm64") }] }
        else { vec![Cand { id: "cpu", re: r(r"macos-x64\.(zip|tar\.gz)"), variant: "cpu", cudart: false, names: both("llama-{t}-bin-macos-x64") }] };
    }
    let arch = if a == "arm64" { "arm64" } else { "x64" };
    if accel != "cpu" { l.push(Cand { id: "vulkan", re: r(&format!(r"ubuntu-vulkan-{arch}\.(zip|tar\.gz)")), variant: "vulkan", cudart: false, names: both(&format!("llama-{{t}}-bin-ubuntu-vulkan-{arch}")) }); }
    l.push(Cand { id: "cpu", re: r(&format!(r"ubuntu-{arch}\.(zip|tar\.gz)")), variant: "cpu", cudart: false, names: both(&format!("llama-{{t}}-bin-ubuntu-{arch}")) });
    l
}

struct Build { tag: String, id: &'static str, variant: &'static str, asset: (String, String, u64), extra: Option<(String, String, u64)> }

fn gh_get(url: &str) -> Result<(u16, String), String> {
    let mut req = download::agent(30).get(url).header("Accept", "application/vnd.github+json");
    if let Ok(t) = std::env::var("GITHUB_TOKEN") { req = req.header("Authorization", &format!("Bearer {t}")); }
    let mut res = req.call().map_err(|e| e.to_string())?;
    let st = res.status().as_u16();
    Ok((st, res.body_mut().read_to_string().unwrap_or_default()))
}
fn probe(tag: &str, name: &str) -> Option<(String, String, u64)> {
    let url = format!("https://github.com/ggml-org/llama.cpp/releases/download/{tag}/{name}");
    let res = download::agent(20).head(&url).call().ok()?;
    if !res.status().is_success() { return None; }
    let size = res.headers().get("content-length").and_then(|v| v.to_str().ok()).and_then(|v| v.parse().ok()).unwrap_or(0);
    Some((name.to_string(), url, size))
}
fn cuda_ver(name: &str) -> String { Regex::new(r"cuda-([\d.]+)-").unwrap().captures(name).map(|c| c[1].to_string()).unwrap_or_default() }

fn pick_builds(skip: &[String], bad_tags: &[String], force_cpu: bool) -> Result<Vec<Build>, EngErr> {
    let specs = sys::specs();
    let cands: Vec<Cand> = candidates(specs).into_iter().filter(|c| !skip.iter().any(|s| s == c.id || s == c.variant) && (!force_cpu || c.variant == "cpu")).collect();
    let mut notes = vec![]; let (mut net_down, mut rate) = (false, false);
    let mut out = vec![];
    match gh_get("https://api.github.com/repos/ggml-org/llama.cpp/releases?per_page=10") {
        Ok((200, body)) => {
            let rels: Vec<Value> = serde_json::from_str::<Value>(&body).ok().and_then(|v| v.as_array().cloned()).unwrap_or_default()
                .into_iter().filter(|r| r["draft"] != true && !bad_tags.iter().any(|b| r["tag_name"] == b.as_str())).collect();
            for c in &cands {
                for rel in &rels {
                    let assets = rel["assets"].as_array().cloned().unwrap_or_default();
                    let Some(a) = assets.iter().find(|x| c.re.is_match(x["name"].as_str().unwrap_or(""))) else { continue };
                    let as3 = |x: &Value| (x["name"].as_str().unwrap_or("").to_string(), x["browser_download_url"].as_str().unwrap_or("").to_string(), x["size"].as_u64().unwrap_or(0));
                    let extra = if c.cudart {
                        let want = format!("cudart-llama-bin-win-cuda-{}-x64.zip", cuda_ver(a["name"].as_str().unwrap_or("")));
                        assets.iter().find(|x| x["name"] == want.as_str()).map(as3)
                    } else { None };
                    out.push(Build { tag: rel["tag_name"].as_str().unwrap_or("").into(), id: c.id, variant: c.variant, asset: as3(a), extra });
                    break;
                }
            }
            if !out.is_empty() { return Ok(out); }
            notes.push(format!("{} releases via API", rels.len()));
        }
        Ok((st, body)) => { if body.to_lowercase().contains("rate limit") { rate = true; } notes.push(format!("GitHub API: HTTP {st}")); }
        Err(e) => { net_down = true; notes.push(e); }
    }
    // Without the API (rate limit, proxies): tags from the Atom feed, then probe the predictable URLs.
    match gh_get("https://github.com/ggml-org/llama.cpp/releases.atom") {
        Ok((200, xml)) => {
            net_down = false;
            let mut tags: Vec<String> = vec![];
            for c in Regex::new(r"releases/tag/(b\d+)").unwrap().captures_iter(&xml) { let t = c[1].to_string(); if !tags.contains(&t) && !bad_tags.contains(&t) { tags.push(t); } }
            tags.truncate(6);
            for c in &cands {
                'found: for tag in &tags {
                    for n in &c.names {
                        let name = n.replace("{t}", tag);
                        let Some(asset) = probe(tag, &name) else { continue };
                        let extra = if c.cudart { probe(tag, &format!("cudart-llama-bin-win-cuda-{}-x64.zip", cuda_ver(&name))) } else { None };
                        out.push(Build { tag: tag.clone(), id: c.id, variant: c.variant, asset, extra });
                        break 'found;
                    }
                }
            }
            if !out.is_empty() { return Ok(out); }
            notes.push(format!("{} tags via feed", tags.len()));
        }
        Ok((st, _)) => notes.push(format!("releases feed HTTP {st}")),
        Err(e) => { net_down = true; notes.push(e); }
    }
    let where_ = format!("{} {}, {}", specs["platform"], specs["arch"], specs["accel"]);
    if net_down { return Err(EngErr::new("NETWORK", "Cannot reach GitHub to download the engine", notes.join("; "))); }
    if rate { return Err(EngErr::new("RATE_LIMIT", "GitHub rate limit reached", notes.join("; "))); }
    Err(EngErr::new("NO_BUILD", format!("No compatible engine build for this computer ({where_})"), notes.join("; ")))
}

pub fn extract(file: &Path, dest: &Path) -> Result<(), String> {
    let f = std::fs::File::open(file).map_err(|e| e.to_string())?;
    if file.to_string_lossy().ends_with(".zip") {
        let mut z = zip::ZipArchive::new(f).map_err(|e| e.to_string())?;
        z.extract(dest).map_err(|e| e.to_string())
    } else {
        tar::Archive::new(flate2::read::GzDecoder::new(f)).unpack(dest).map_err(|e| e.to_string())
    }
}
fn find_binary(dir: &Path) -> Option<PathBuf> {
    for e in std::fs::read_dir(dir).ok()?.flatten() {
        let p = e.path();
        if p.is_file() && e.file_name() == EXE { return Some(p); }
        if p.is_dir() { if let Some(f) = find_binary(&p) { return Some(f); } }
    }
    None
}
/// PATH / LD_LIBRARY_PATH so the build finds its own libraries (CUDA runtime DLLs ship next to it).
pub fn bin_env(cmd: &mut Command, bin: &Path, dir: &Path) {
    let bdir = bin.parent().unwrap_or(dir);
    if cfg!(windows) {
        let p = std::env::var("PATH").unwrap_or_default();
        cmd.env("PATH", format!("{};{};{}", bdir.display(), dir.display(), p));
    } else if cfg!(target_os = "linux") {
        let l = std::env::var("LD_LIBRARY_PATH").ok().filter(|s| !s.is_empty());
        cmd.env("LD_LIBRARY_PATH", match l { Some(l) => format!("{}:{l}", bdir.display()), None => bdir.display().to_string() });
    }
    cmd.current_dir(bdir);
    #[cfg(windows)] { use std::os::windows::process::CommandExt; cmd.creation_flags(0x0800_0000); }
}
pub fn run_bin(bin: &Path, dir: &Path, args: &[&str], timeout: Duration) -> (bool, String) {
    let mut c = Command::new(bin);
    c.args(args).stdout(Stdio::piped()).stderr(Stdio::piped()).stdin(Stdio::null());
    bin_env(&mut c, bin, dir);
    let Ok(mut ch) = c.spawn() else { return (false, "cannot start".into()) };
    let t = Instant::now();
    loop {
        if let Ok(Some(st)) = ch.try_wait() {
            let mut out = String::new(); let mut err = String::new();
            if let Some(mut o) = ch.stdout.take() { let _ = o.read_to_string(&mut out); }
            if let Some(mut e) = ch.stderr.take() { let _ = e.read_to_string(&mut err); }
            return (st.success(), out + &err);
        }
        if t.elapsed() > timeout { let _ = ch.kill(); return (false, "timeout".into()); }
        std::thread::sleep(Duration::from_millis(50));
    }
}

fn install_one(b: &Build) -> Result<Value, EngErr> {
    let dir = root().join(format!("{}-{}", b.tag, b.id));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).map_err(|e| EngErr::new("DOWNLOAD", e.to_string(), ""))?;
    let mut files = vec![b.asset.clone()];
    if let Some(x) = &b.extra { files.push(x.clone()); }
    let known: u64 = files.iter().map(|f| f.2).sum();
    let mut done = 0u64;
    for (name, url, size) in files {
        let tmp = root().join(&name);
        let job = Arc::new(download::Job::default());
        let j2 = job.clone();
        let bid = b.id;
        let stop = Arc::new(std::sync::atomic::AtomicBool::new(false));
        let s2 = stop.clone();
        let ticker = std::thread::spawn(move || while !s2.load(std::sync::atomic::Ordering::Relaxed) {
            let n = j2.received.load(std::sync::atomic::Ordering::Relaxed); let t = j2.total.load(std::sync::atomic::Ordering::Relaxed);
            let den = if known > 0 { known } else { (done + t.max(n)).max(1) };
            set(json!({ "progress": ((done + n) as f64 / den as f64).min(1.0), "build": bid }));
            std::thread::sleep(Duration::from_millis(250));
        });
        let r = download::fetch_to(&url, &tmp, &[], &job, None);
        stop.store(true, std::sync::atomic::Ordering::Relaxed); let _ = ticker.join();
        if let Err(e) = r { return Err(EngErr::new(if e.starts_with("NETWORK") { "NETWORK" } else { "DOWNLOAD" }, format!("Engine download failed: {e}"), name)); }
        done += std::fs::metadata(&tmp).map(|m| m.len()).unwrap_or(size);
        extract(&tmp, &dir).map_err(|e| EngErr::new("BROKEN_BUILD", format!("Could not unpack {name}: {e}"), name.clone()))?;
        let _ = std::fs::remove_file(&tmp);
    }
    let bin = find_binary(&dir).ok_or_else(|| EngErr::new("NO_BINARY", format!("{EXE} not found in {}", b.asset.0), ""))?;
    #[cfg(unix)] { use std::os::unix::fs::PermissionsExt; let _ = std::fs::set_permissions(&bin, std::fs::Permissions::from_mode(0o755)); }
    let (ok, out) = run_bin(&bin, &dir, &["--version"], Duration::from_secs(20));
    if !ok { return Err(EngErr::new("BROKEN_BUILD", format!("The {} engine does not start on this computer", b.id), out.chars().rev().take(600).collect::<String>().chars().rev().collect::<String>())); }
    Ok(json!({ "tag": b.tag, "variant": b.variant, "build": b.id, "dir": dir, "bin": bin, "installedAt": now() }))
}
fn now() -> u64 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0) }

pub fn install(skip: &[String], bad_tags: &[String], force_cpu: bool) -> Result<Value, EngErr> {
    set(json!({ "status": "installing", "progress": 0, "error": null, "errorCode": null }));
    let res = (|| {
        let builds = pick_builds(skip, bad_tags, force_cpu)?;
        let mut tried = vec![]; let mut last = None;
        for b in &builds {
            set(json!({ "status": "installing", "progress": 0, "build": b.id }));
            match install_one(b) {
                Ok(mut meta) => {
                    if let Some(old) = read_meta() {
                        if old["dir"] != meta["dir"] { let mut o = old.clone(); o.as_object_mut().unwrap().remove("prev"); meta["prev"] = o; }
                    }
                    write_meta(&meta).map_err(|e| EngErr::new("DOWNLOAD", e, ""))?;
                    let keep: Vec<String> = [meta["dir"].as_str(), meta["prev"]["dir"].as_str()].iter().flatten().map(|s| s.to_string()).collect();
                    for e in std::fs::read_dir(root()).into_iter().flatten().flatten() {
                        if e.path().is_dir() && !keep.contains(&e.path().display().to_string()) { let _ = std::fs::remove_dir_all(e.path()); }
                    }
                    set(json!({ "status": if INST.lock().is_empty() { "idle" } else { "ready" }, "version": meta["tag"], "variant": meta["variant"], "prevVersion": meta["prev"]["tag"], "progress": null, "error": null, "errorCode": null }));
                    return Ok(meta);
                }
                Err(e) => { tried.push(format!("{}: {} {}", b.id, e.code, e.msg)); let net = e.code == "NETWORK"; last = Some(e); if net { break; } }
            }
        }
        let mut e = last.unwrap_or_else(|| EngErr::new("NO_BUILD", "No engine build could be installed", ""));
        e.detail = [vec![e.detail.clone()], tried].concat().into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join("\n");
        Err(e)
    })();
    if let Err(e) = &res { set(json!({ "status": "error", "error": e.msg, "errorCode": e.code, "errorDetail": e.detail, "progress": null })); }
    res
}

pub fn rollback(reason: &str, bad_tags: &mut Vec<String>) -> Result<Value, EngErr> {
    let meta = read_meta().ok_or_else(|| EngErr::new("NO_ROLLBACK", "No previous engine version to go back to", ""))?;
    let prev = meta["prev"].clone();
    if !prev["bin"].as_str().map(|b| Path::new(b).exists()).unwrap_or(false) { return Err(EngErr::new("NO_ROLLBACK", "No previous engine version to go back to", "")); }
    stop_all();
    if let Some(t) = meta["tag"].as_str() { bad_tags.push(t.into()); let n = bad_tags.len(); if n > 10 { bad_tags.drain(..n - 10); } }
    let mut back = prev; back["verified"] = json!(true); back["rolledBackFrom"] = meta["tag"].clone(); back["rollbackReason"] = json!(reason);
    write_meta(&back).map_err(|e| EngErr::new("NO_ROLLBACK", e, ""))?;
    if let Some(d) = meta["dir"].as_str() { let _ = std::fs::remove_dir_all(d); }
    set(json!({ "version": back["tag"], "variant": back["variant"], "prevVersion": null, "error": null, "errorCode": null }));
    Ok(back)
}

// ───────── instances ─────────
struct Inst { child: Mutex<Child>, port: u16, name: String, log: Arc<Mutex<Vec<String>>>, started: Instant }
static INST: Lazy<Mutex<HashMap<String, Arc<Inst>>>> = Lazy::new(|| Mutex::new(HashMap::new()));
static LOGTAIL: Lazy<Mutex<Vec<String>>> = Lazy::new(|| Mutex::new(Vec::new()));

pub fn free_port() -> u16 { std::net::TcpListener::bind("127.0.0.1:0").and_then(|l| l.local_addr()).map(|a| a.port()).unwrap_or(0) }

/// Below normal by default (governor.processPriority): the desktop stays responsive while a model works.
fn set_priority(pid: u32, level: &str) {
    #[cfg(unix)] unsafe { let nice = match level { "low" => 15, "below" => 5, _ => 0 }; libc::setpriority(libc::PRIO_PROCESS, pid, nice); }
    #[cfg(windows)] unsafe {
        use windows_sys::Win32::System::Threading::*;
        let h = OpenProcess(PROCESS_SET_INFORMATION, 0, pid);
        if !h.is_null() {
            let c = match level { "low" => IDLE_PRIORITY_CLASS, "below" => BELOW_NORMAL_PRIORITY_CLASS, _ => NORMAL_PRIORITY_CLASS };
            SetPriorityClass(h, c); windows_sys::Win32::Foundation::CloseHandle(h);
        }
    }
}

/// llama.cpp, or ik_llama.cpp (same server API and flags family) when flavor is "ik".
fn meta_for(flavor: &str) -> Option<Value> { if flavor == "ik" { crate::alt::read_meta("ik") } else { read_meta() } }
fn spawn(key: &str, name: &str, args: &[String], port: u16, priority: &str, flavor: &str) -> Result<Value, String> {
    let meta = meta_for(flavor).ok_or("NOT_INSTALLED: engine not installed")?;
    let bin = PathBuf::from(meta["bin"].as_str().unwrap_or(""));
    let dir = PathBuf::from(meta["dir"].as_str().unwrap_or(""));
    let mut c = Command::new(&bin);
    c.args(args).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    bin_env(&mut c, &bin, &dir);
    let mut child = c.spawn().map_err(|e| format!("START_FAILED: {e}"))?;
    set_priority(child.id(), priority);
    let log = Arc::new(Mutex::new(Vec::new()));
    for r in [Box::new(child.stdout.take().unwrap()) as Box<dyn Read + Send>, Box::new(child.stderr.take().unwrap())] {
        let (log, name) = (log.clone(), name.to_string());
        std::thread::spawn(move || {
            use std::io::BufRead;
            for l in std::io::BufReader::new(r).lines().map_while(Result::ok) {
                if l.trim().is_empty() { continue; }
                { let mut lg = log.lock(); lg.push(l.clone()); if lg.len() > 200 { lg.remove(0); } }
                let mut t = LOGTAIL.lock(); t.push(format!("[{name}] {l}")); if t.len() > 400 { t.remove(0); }
            }
        });
    }
    let pid = child.id();
    INST.lock().insert(key.to_string(), Arc::new(Inst { child: Mutex::new(child), port, name: name.into(), log, started: Instant::now() }));
    Ok(json!({ "pid": pid, "port": port }))
}

/// Waits until /health answers, or classifies why the process stopped (same rules as engine.js launch()).
fn wait_ready(key: &str, timeout: Duration) -> Result<Value, (String, String)> {
    let inst = INST.lock().get(key).cloned().ok_or(("START_FAILED".to_string(), "no such instance".to_string()))?;
    let t0 = Instant::now();
    let agent = download::agent(2);
    while t0.elapsed() < timeout {
        let exited = matches!(inst.child.lock().try_wait(), Ok(Some(_)));
        if exited {
            std::thread::sleep(Duration::from_millis(100)); // let the log threads drain
            INST.lock().remove(key);
            let log = inst.log.lock().join("\n");
            let tail = inst.log.lock().iter().rev().take(10).rev().cloned().collect::<Vec<_>>().join("\n");
            let has = |re: &str| Regex::new(&format!("(?i){re}")).unwrap().is_match(&log);
            let code = if has("out of memory|failed to allocate|cudaMalloc|ErrorOutOfDeviceMemory|unable to allocate|insufficient memory") { "OUT_OF_MEMORY" }
                else if has("unknown model architecture") { "ARCH" }
                else if has("failed to (load|read) model|invalid magic") { "MODEL_FILE" }
                else if has("invalid argument|unknown argument|error: unrecognized|error while handling argument") { "BAD_ARGS" }
                else { "START_FAILED" };
            return Err((code.into(), if tail.is_empty() { "Engine exited".into() } else { tail }));
        }
        if let Ok(r) = agent.get(&format!("http://127.0.0.1:{}/health", inst.port)).call() {
            if r.status().as_u16() == 200 { return Ok(json!({ "port": inst.port, "ms": t0.elapsed().as_millis() as u64 })); }
        }
        std::thread::sleep(Duration::from_millis(300));
    }
    stop(key);
    let tail = inst.log.lock().iter().rev().take(8).rev().cloned().collect::<Vec<_>>().join("\n");
    Err(("TIMEOUT".into(), tail))
}

pub fn stop(key: &str) {
    let Some(inst) = INST.lock().remove(key) else { return };
    let mut ch = inst.child.lock();
    #[cfg(unix)] unsafe { libc::kill(ch.id() as i32, libc::SIGTERM); }
    #[cfg(not(unix))] { let _ = ch.kill(); }
    let t = Instant::now();
    while t.elapsed() < Duration::from_secs(3) { if let Ok(Some(_)) = ch.try_wait() { return; } std::thread::sleep(Duration::from_millis(50)); }
    let _ = ch.kill(); let _ = ch.wait();
}
pub fn stop_all() { let keys: Vec<String> = INST.lock().keys().cloned().collect(); for k in keys { stop(&k); } }

fn help_text(flavor: &str) -> Result<String, String> {
    static CACHE: Lazy<Mutex<HashMap<String, String>>> = Lazy::new(|| Mutex::new(HashMap::new()));
    let meta = meta_for(flavor).ok_or("NOT_INSTALLED")?;
    let bin = meta["bin"].as_str().unwrap_or("").to_string();
    if let Some(t) = CACHE.lock().get(&bin) { return Ok(t.clone()); }
    let (_, out) = run_bin(Path::new(&bin), Path::new(meta["dir"].as_str().unwrap_or("")), &["--help"], Duration::from_secs(20));
    CACHE.lock().insert(bin, out.clone());
    Ok(out)
}

fn strs(v: &Value) -> Vec<String> { v.as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default() }
fn err(e: EngErr) -> String { serde_json::to_string(&json!({ "code": e.code, "message": e.msg, "detail": e.detail })).unwrap() }

pub fn call(f: &str, a: &Value) -> Result<Value, String> {
    match f {
        "meta" => Ok(meta_for(a["flavor"].as_str().unwrap_or("")).unwrap_or(Value::Null)),
        "status" => {
            let mut s = STATE.lock().clone();
            s["instances"] = json!(INST.lock().iter().map(|(k, i)| json!({ "key": k, "name": i.name, "port": i.port, "pid": i.child.lock().id(), "upMs": i.started.elapsed().as_millis() as u64 })).collect::<Vec<_>>());
            Ok(s)
        }
        // Blocking (runs on the host thread): the worker calls it asynchronously and polls `status` for progress.
        "install" => install(&strs(&a["skip"]), &strs(&a["badTags"]), a["forceCpu"] == true).map_err(err),
        "rollback" => { let mut bad = strs(&a["badTags"]); let m = rollback(a["reason"].as_str().unwrap_or("manual"), &mut bad).map_err(err)?; Ok(json!({ "meta": m, "badTags": bad })) }
        "markVerified" => { if let Some(mut m) = read_meta() { m["verified"] = json!(true); write_meta(&m)?; } Ok(Value::Null) }
        "latestTag" => {
            // checkUpdate(): newest release tag having this machine's build
            let m = read_meta().ok_or("NOT_INSTALLED")?;
            let builds = pick_builds(&[], &strs(&a["badTags"]), false).map_err(err)?;
            let b = builds.iter().find(|b| m["build"] == b.id).or(builds.first());
            Ok(json!(b.map(|b| b.tag.clone())))
        }
        "help" => Ok(json!(help_text(a["flavor"].as_str().unwrap_or(""))?)),
        "freePort" => Ok(json!(free_port())),
        "spawn" => spawn(a["key"].as_str().ok_or("missing key")?, a["name"].as_str().unwrap_or("model"), &strs(&a["args"]), a["port"].as_u64().unwrap_or(0) as u16, a["priority"].as_str().unwrap_or("below"), a["flavor"].as_str().unwrap_or("")),
        "wait" => wait_ready(a["key"].as_str().unwrap_or(""), Duration::from_millis(a["timeoutMs"].as_u64().unwrap_or(300_000)))
            .map_err(|(c, d)| serde_json::to_string(&json!({ "code": c, "detail": d })).unwrap()),
        "alive" => Ok(json!(INST.lock().get(a["key"].as_str().unwrap_or("")).map(|i| matches!(i.child.lock().try_wait(), Ok(None))).unwrap_or(false))),
        "stop" => { stop(a["key"].as_str().unwrap_or("")); Ok(Value::Null) }
        "stopAll" => { stop_all(); Ok(Value::Null) }
        "priority" => { for i in INST.lock().values() { set_priority(i.child.lock().id(), a["level"].as_str().unwrap_or("below")); } Ok(Value::Null) }
        "log" => Ok(json!(INST.lock().get(a["key"].as_str().unwrap_or("")).map(|i| i.log.lock().clone()).unwrap_or_default())),
        "logs" => Ok(json!(LOGTAIL.lock().clone())),
        _ => Err(format!("unknown engine op {f}")),
    }
}

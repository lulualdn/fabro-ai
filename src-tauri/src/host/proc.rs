//! Child processes for the JS core (MCP stdio servers, SearXNG, shell tool). Output is buffered; the worker
//! drains it with `proc.read` (which waits up to `waitMs` for something new).
use once_cell::sync::Lazy;
use parking_lot::{Condvar, Mutex};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::Arc;
use std::time::Duration;

#[derive(Default)]
struct Buf { out: Vec<u8>, err: Vec<u8>, code: Option<i32>, exited: bool, open: u8 }
struct P { child: Mutex<Child>, stdin: Mutex<Option<ChildStdin>>, buf: Arc<(Mutex<Buf>, Condvar)> }

static PROCS: Lazy<Mutex<HashMap<u64, Arc<P>>>> = Lazy::new(|| Mutex::new(HashMap::new()));
static NEXT: Lazy<Mutex<u64>> = Lazy::new(|| Mutex::new(1));

fn pump(mut r: impl Read + Send + 'static, buf: Arc<(Mutex<Buf>, Condvar)>, is_err: bool) {
    std::thread::spawn(move || {
        let mut chunk = [0u8; 16384];
        loop {
            match r.read(&mut chunk) {
                Ok(0) | Err(_) => { let mut b = buf.0.lock(); b.open -= 1; buf.1.notify_all(); break; }
                Ok(n) => {
                    let mut b = buf.0.lock();
                    if is_err { b.err.extend_from_slice(&chunk[..n]) } else { b.out.extend_from_slice(&chunk[..n]) }
                    buf.1.notify_all();
                }
            }
        }
    });
}

pub fn kill_all() {
    for (_, p) in PROCS.lock().drain() { let _ = p.child.lock().kill(); }
}

pub fn call(f: &str, a: &Value) -> Result<Value, String> {
    match f {
        "spawn" => {
            let cmd = a["cmd"].as_str().ok_or("missing cmd")?;
            let mut c = Command::new(cmd);
            if let Some(args) = a["args"].as_array() { c.args(args.iter().filter_map(|v| v.as_str())); }
            if let Some(cwd) = a["cwd"].as_str() { c.current_dir(cwd); }
            if let Some(env) = a["env"].as_object() { for (k, v) in env { if let Some(v) = v.as_str() { c.env(k, v); } } }
            c.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
            #[cfg(windows)] { use std::os::windows::process::CommandExt; c.creation_flags(0x0800_0000); }
            let mut child = c.spawn().map_err(|e| format!("ENOENT: {e}: {cmd}"))?;
            let buf = Arc::new((Mutex::new(Buf { open: 2, ..Default::default() }), Condvar::new()));
            pump(child.stdout.take().unwrap(), buf.clone(), false);
            pump(child.stderr.take().unwrap(), buf.clone(), true);
            let stdin = child.stdin.take();
            let pid = child.id();
            let id = { let mut n = NEXT.lock(); *n += 1; *n };
            PROCS.lock().insert(id, Arc::new(P { child: Mutex::new(child), stdin: Mutex::new(stdin), buf }));
            Ok(json!({ "id": id, "pid": pid }))
        }
        "write" => {
            let p = get(a)?;
            let mut s = p.stdin.lock();
            if a["end"] == true { *s = None; return Ok(Value::Null); }
            let w = s.as_mut().ok_or("stdin closed")?;
            w.write_all(a["data"].as_str().unwrap_or("").as_bytes()).map_err(|e| e.to_string())?;
            w.flush().map_err(|e| e.to_string())?;
            Ok(Value::Null)
        }
        "read" => {
            let p = get(a)?;
            let wait = a["waitMs"].as_u64().unwrap_or(0).min(25_000);
            let (lock, cv) = &*p.buf;
            let mut b = lock.lock();
            let deadline = std::time::Instant::now() + Duration::from_millis(wait);
            loop {
                if !b.exited && b.open == 0 {
                    if let Ok(Some(st)) = p.child.lock().try_wait() { b.exited = true; b.code = st.code(); }
                }
                if !b.out.is_empty() || !b.err.is_empty() || b.exited || std::time::Instant::now() >= deadline { break; }
                cv.wait_for(&mut b, Duration::from_millis(50));
            }
            let out = String::from_utf8_lossy(&std::mem::take(&mut b.out)).into_owned();
            let err = String::from_utf8_lossy(&std::mem::take(&mut b.err)).into_owned();
            let done = b.exited;
            let code = b.code;
            drop(b);
            if done && out.is_empty() && err.is_empty() { PROCS.lock().remove(&a["id"].as_u64().unwrap_or(0)); }
            Ok(json!({ "out": out, "err": err, "exited": done, "code": code }))
        }
        "kill" => { let p = get(a)?; let _ = p.child.lock().kill(); Ok(Value::Null) }
        _ => Err(format!("unknown proc op {f}")),
    }
}

fn get(a: &Value) -> Result<Arc<P>, String> {
    let id = a["id"].as_u64().ok_or("missing id")?;
    PROCS.lock().get(&id).cloned().ok_or_else(|| format!("no process {id}"))
}

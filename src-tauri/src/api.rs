//! Local OpenAI-compatible API (Réglages › Serveur API). A tiny HTTP/1.1 front that checks the key, lists the
//! served models and forwards each request byte-for-byte to the llama-server holding the model (streaming
//! included). Loading a model is the JS core's job: the server queues the model name, the core long-polls
//! `api.wait`, loads it and answers with `api.route`.
use parking_lot::{Condvar, Mutex};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

#[derive(Clone, Default)]
struct Cfg { port: u16, key: Option<String>, cors: String, lan: bool, models: Vec<(String, String)>, default: String }

#[derive(Default)]
struct Shared { routes: HashMap<String, Result<u16, String>>, pending: Vec<String> }

struct Server { cfg: Cfg, stop: Arc<AtomicBool> }

static SERVER: Mutex<Option<Server>> = Mutex::new(None);
static SHARED: once_cell::sync::Lazy<(Mutex<Shared>, Condvar)> = once_cell::sync::Lazy::new(|| (Mutex::new(Shared::default()), Condvar::new()));
static REQUESTS: AtomicU64 = AtomicU64::new(0);

pub fn call(f: &str, a: &Value) -> Result<Value, String> {
    match f {
        "start" => start(a),
        "stop" => { stop(); Ok(json!(true)) }
        "status" => Ok(status()),
        "wait" => Ok(wait()),
        "route" => {
            let model = a["model"].as_str().ok_or("model")?.to_string();
            let r = match a["port"].as_u64() { Some(p) => Ok(p as u16), None => Err(a["error"].as_str().unwrap_or("modèle indisponible").to_string()) };
            let (m, cv) = &*SHARED; m.lock().routes.insert(model, r); cv.notify_all(); Ok(json!(true))
        }
        "forget" => { let (m, _) = &*SHARED; m.lock().routes.clear(); Ok(json!(true)) }
        _ => Err(format!("unknown api op {f}")),
    }
}

fn status() -> Value {
    let s = SERVER.lock();
    match &*s { Some(sv) => json!({ "running": true, "port": sv.cfg.port, "requests": REQUESTS.load(Ordering::Relaxed), "lan": sv.cfg.lan }),
                None => json!({ "running": false, "requests": REQUESTS.load(Ordering::Relaxed) }) }
}

fn start(a: &Value) -> Result<Value, String> {
    stop();
    let cfg = Cfg {
        port: a["port"].as_u64().unwrap_or(11435) as u16,
        key: a["key"].as_str().filter(|k| !k.is_empty()).map(String::from),
        cors: a["cors"].as_str().unwrap_or("*").to_string(),
        lan: a["lan"].as_bool().unwrap_or(false),
        models: a["models"].as_array().map(|l| l.iter().filter_map(|m| Some((m["id"].as_str()?.to_string(), m["name"].as_str().unwrap_or("").to_string()))).collect()).unwrap_or_default(),
        default: a["default"].as_str().unwrap_or("").to_string(),
    };
    let host = if cfg.lan { "0.0.0.0" } else { "127.0.0.1" };
    let listener = TcpListener::bind((host, cfg.port)).map_err(|e| format!("port {} : {e}", cfg.port))?;
    listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    let stop_flag = Arc::new(AtomicBool::new(false));
    let (sf, c2) = (stop_flag.clone(), cfg.clone());
    std::thread::spawn(move || {
        while !sf.load(Ordering::Relaxed) {
            match listener.accept() {
                Ok((s, _)) => { let c = c2.clone(); std::thread::spawn(move || { let _ = s.set_nonblocking(false); let _ = handle(s, &c); }); }
                Err(_) => std::thread::sleep(Duration::from_millis(40)),
            }
        }
    });
    *SERVER.lock() = Some(Server { cfg, stop: stop_flag });
    Ok(status())
}

fn stop() {
    if let Some(s) = SERVER.lock().take() { s.stop.store(true, Ordering::Relaxed); }
    let (m, cv) = &*SHARED; m.lock().routes.clear(); cv.notify_all();
}

/// Long poll from the core: models that requests are waiting for.
fn wait() -> Value {
    let (m, cv) = &*SHARED;
    let mut g = m.lock();
    if g.pending.is_empty() { cv.wait_for(&mut g, Duration::from_secs(25)); }
    json!({ "need": std::mem::take(&mut g.pending), "running": SERVER.lock().is_some() })
}

fn port_for(model: &str) -> Result<u16, String> {
    let (m, cv) = &*SHARED;
    let mut g = m.lock();
    if let Some(Ok(p)) = g.routes.get(model) { return Ok(*p); }
    g.routes.remove(model);
    if !g.pending.iter().any(|x| x == model) { g.pending.push(model.to_string()); }
    cv.notify_all();
    let until = Instant::now() + Duration::from_secs(300);
    loop {
        if let Some(r) = g.routes.get(model) { return r.clone(); }
        if Instant::now() > until { return Err("le modèle met trop de temps à se charger".into()); }
        cv.wait_for(&mut g, Duration::from_secs(1));
    }
}

fn reply(s: &mut TcpStream, cfg: &Cfg, code: u16, body: &Value) -> std::io::Result<()> {
    let b = body.to_string();
    let reason = match code { 200 => "OK", 204 => "No Content", 401 => "Unauthorized", 404 => "Not Found", 400 => "Bad Request", 413 => "Payload Too Large", _ => "Service Unavailable" };
    write!(s, "HTTP/1.1 {code} {reason}\r\nContent-Type: application/json\r\nContent-Length: {}\r\n{}Connection: close\r\n\r\n{b}", b.len(), cors(cfg))
}
fn cors(cfg: &Cfg) -> String {
    if cfg.cors.is_empty() { return String::new(); }
    format!("Access-Control-Allow-Origin: {}\r\nAccess-Control-Allow-Headers: Authorization, Content-Type\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\n", cfg.cors)
}
fn err(msg: &str, kind: &str) -> Value { json!({ "error": { "message": msg, "type": kind } }) }

fn handle(mut s: TcpStream, cfg: &Cfg) -> std::io::Result<()> {
    s.set_read_timeout(Some(Duration::from_secs(30)))?;
    // Headers
    let mut buf = Vec::with_capacity(8192);
    let mut tmp = [0u8; 8192];
    let head_end = loop {
        let n = s.read(&mut tmp)?; if n == 0 { return Ok(()); }
        buf.extend_from_slice(&tmp[..n]);
        if let Some(i) = buf.windows(4).position(|w| w == b"\r\n\r\n") { break i + 4; }
        if buf.len() > 64 * 1024 { return reply(&mut s, cfg, 413, &err("headers too large", "invalid_request_error")); }
    };
    let head = String::from_utf8_lossy(&buf[..head_end]).to_string();
    let mut lines = head.split("\r\n");
    let first = lines.next().unwrap_or("");
    let mut parts = first.split(' ');
    let (method, path) = (parts.next().unwrap_or(""), parts.next().unwrap_or("/").split('?').next().unwrap_or("/").to_string());
    let mut clen = 0usize; let mut auth = String::new();
    for l in lines {
        if let Some((k, v)) = l.split_once(':') {
            match k.trim().to_ascii_lowercase().as_str() { "content-length" => clen = v.trim().parse().unwrap_or(0), "authorization" => auth = v.trim().to_string(), _ => {} }
        }
    }
    if method == "OPTIONS" { return write!(s, "HTTP/1.1 204 No Content\r\n{}Content-Length: 0\r\nConnection: close\r\n\r\n", cors(cfg)); }
    if let Some(k) = &cfg.key { if auth != format!("Bearer {k}") { return reply(&mut s, cfg, 401, &err("Invalid API key", "authentication_error")); } }
    if method == "GET" && (path == "/v1/models" || path == "/models") {
        let data: Vec<Value> = cfg.models.iter().map(|(id, name)| json!({ "id": id, "object": "model", "owned_by": "fabro", "name": name })).collect();
        return reply(&mut s, cfg, 200, &json!({ "object": "list", "data": data }));
    }
    if method == "GET" && path == "/" { return reply(&mut s, cfg, 200, &json!({ "name": "Fabro", "openai_compatible": true, "endpoints": ["/v1/models", "/v1/chat/completions", "/v1/completions", "/v1/embeddings"] })); }
    let allowed = ["/v1/chat/completions", "/v1/completions", "/v1/embeddings", "/chat/completions"];
    if method != "POST" || !allowed.contains(&path.as_str()) { return reply(&mut s, cfg, 404, &err("Not found", "invalid_request_error")); }
    if clen > 64 << 20 { return reply(&mut s, cfg, 413, &err("Request too large", "invalid_request_error")); }
    let mut body = buf[head_end..].to_vec();
    while body.len() < clen { let n = s.read(&mut tmp)?; if n == 0 { break; } body.extend_from_slice(&tmp[..n]); }
    let mut j: Value = match serde_json::from_slice(&body) { Ok(v) => v, Err(_) => return reply(&mut s, cfg, 400, &err("Invalid JSON", "invalid_request_error")) };
    let want = j["model"].as_str().unwrap_or("").to_string();
    let id = if want.is_empty() || want == "default" || want == "fabro" { cfg.default.clone() } else { want.clone() };
    let Some((id, _)) = cfg.models.iter().find(|(m, n)| *m == id || *n == id).cloned() else {
        return reply(&mut s, cfg, 404, &err(&format!("Model not found: {want}"), "invalid_request_error"));
    };
    REQUESTS.fetch_add(1, Ordering::Relaxed);
    j["model"] = json!(id);
    let out = serde_json::to_vec(&j).unwrap_or_default();
    let path = if path == "/chat/completions" { "/v1/chat/completions".to_string() } else { path };
    s.set_read_timeout(None)?;
    for attempt in 0..2 {
        let port = match port_for(&id) { Ok(p) => p, Err(e) => return reply(&mut s, cfg, 503, &err(&e, "engine_error")) };
        let Ok(mut up) = TcpStream::connect(("127.0.0.1", port)) else {
            let (m, _) = &*SHARED; m.lock().routes.remove(&id); if attempt == 0 { continue; }
            return reply(&mut s, cfg, 503, &err("moteur injoignable", "engine_error"));
        };
        write!(up, "POST {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", out.len())?;
        up.write_all(&out)?;
        // Copy the status line + headers, adding CORS, then stream the rest as-is.
        let mut h = Vec::new(); let mut one = [0u8; 1];
        while !h.ends_with(b"\r\n\r\n") { if up.read(&mut one)? == 0 { break; } h.push(one[0]); if h.len() > 64 * 1024 { break; } }
        let hs = String::from_utf8_lossy(&h);
        let hs = hs.trim_end_matches("\r\n");
        let hs: String = hs.split("\r\n").filter(|l| !l.to_ascii_lowercase().starts_with("access-control-")).collect::<Vec<_>>().join("\r\n");
        write!(s, "{hs}\r\n{}\r\n", cors(cfg))?;
        std::io::copy(&mut up, &mut s)?;
        return Ok(());
    }
    Ok(())
}

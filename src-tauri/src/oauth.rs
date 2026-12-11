//! Connexion OAuth des serveurs MCP : un petit écouteur sur 127.0.0.1 reçoit le retour du navigateur
//! (`/callback?code=…&state=…`), répond « Tu peux fermer cette page » et rend la requête au cœur JS.
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::TcpListener;
use std::sync::Mutex;
use std::time::{Duration, Instant};

static L: once_cell::sync::Lazy<Mutex<HashMap<u16, TcpListener>>> = once_cell::sync::Lazy::new(|| Mutex::new(HashMap::new()));

/// Port fixe d'abord (les serveurs enregistrent l'adresse exacte), sinon un port libre.
fn listen(want: u16) -> Result<u16, String> {
    let l = TcpListener::bind(("127.0.0.1", want)).or_else(|_| TcpListener::bind(("127.0.0.1", 0))).map_err(|e| e.to_string())?;
    let port = l.local_addr().map_err(|e| e.to_string())?.port();
    l.set_nonblocking(true).map_err(|e| e.to_string())?;
    L.lock().unwrap().insert(port, l);
    Ok(port)
}

const PAGE: &str = "<!doctype html><meta charset=utf-8><title>Fabro</title><body style=\"font:16px system-ui;display:grid;place-items:center;height:90vh;color:#1a2030\"><div><b>C'est fait.</b><p>Tu peux fermer cette page et revenir dans Fabro.</p></div>";

fn wait(port: u16, ms: u64) -> Result<Value, String> {
    let until = Instant::now() + Duration::from_millis(ms);
    loop {
        if Instant::now() > until { L.lock().unwrap().remove(&port); return Err("Connexion annulée (délai dépassé).".into()); }
        let acc = { let g = L.lock().unwrap(); let l = g.get(&port).ok_or("écoute fermée")?; l.accept() };
        match acc {
            Ok((mut s, _)) => {
                let _ = s.set_nonblocking(false);
                let _ = s.set_read_timeout(Some(Duration::from_secs(5)));
                let mut buf = [0u8; 8192];
                let n = s.read(&mut buf).unwrap_or(0);
                let req = String::from_utf8_lossy(&buf[..n]).to_string();
                let path = req.split_whitespace().nth(1).unwrap_or("/").to_string();
                if !path.starts_with("/callback") {
                    let _ = s.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
                    continue;
                }
                let _ = s.write_all(format!("HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", PAGE.len(), PAGE).as_bytes());
                L.lock().unwrap().remove(&port);
                let q = url::Url::parse(&format!("http://127.0.0.1{path}")).map_err(|e| e.to_string())?;
                let m: serde_json::Map<String, Value> = q.query_pairs().map(|(k, v)| (k.to_string(), Value::String(v.to_string()))).collect();
                return Ok(Value::Object(m));
            }
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => std::thread::sleep(Duration::from_millis(150)),
            Err(e) => return Err(e.to_string()),
        }
    }
}

pub fn call(op: &str, a: &Value) -> Result<Value, String> {
    match op {
        "listen" => Ok(json!({ "port": listen(a["port"].as_u64().unwrap_or(33418) as u16)? })),
        "wait" => wait(a["port"].as_u64().ok_or("port manquant")? as u16, a["ms"].as_u64().unwrap_or(300_000)),
        "cancel" => { L.lock().unwrap().remove(&(a["port"].as_u64().unwrap_or(0) as u16)); Ok(json!(true)) }
        _ => Err(format!("unknown oauth op {op}")),
    }
}

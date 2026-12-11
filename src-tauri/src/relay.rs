//! Internal CORS relay for the JS core: the webview may not read answers from local servers that don't send
//! CORS headers (Ollama, Strata…). `http://127.0.0.1:<relay>/<port>/<path>` is forwarded to
//! `127.0.0.1:<port>/<path>` (loopback only), streaming included, with CORS headers added.
use serde_json::{json, Value};
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::time::Duration;

static PORT: parking_lot::Mutex<Option<u16>> = parking_lot::Mutex::new(None);

pub fn call(f: &str, _a: &Value) -> Result<Value, String> {
    match f {
        "port" => Ok(json!(port()?)),
        _ => Err(format!("unknown relay op {f}")),
    }
}

fn port() -> Result<u16, String> {
    let mut g = PORT.lock();
    if let Some(p) = *g { return Ok(p); }
    let l = TcpListener::bind(("127.0.0.1", 0)).map_err(|e| e.to_string())?;
    let p = l.local_addr().map_err(|e| e.to_string())?.port();
    std::thread::spawn(move || { for s in l.incoming().flatten() { std::thread::spawn(move || { let _ = handle(s); }); } });
    *g = Some(p);
    Ok(p)
}

const CORS: &str = "Access-Control-Allow-Origin: *\r\nAccess-Control-Allow-Headers: *\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS, DELETE\r\n";

fn handle(mut s: TcpStream) -> std::io::Result<()> {
    s.set_read_timeout(Some(Duration::from_secs(30)))?;
    let mut buf = Vec::new(); let mut tmp = [0u8; 8192];
    let end = loop {
        let n = s.read(&mut tmp)?; if n == 0 { return Ok(()); }
        buf.extend_from_slice(&tmp[..n]);
        if let Some(i) = buf.windows(4).position(|w| w == b"\r\n\r\n") { break i + 4; }
        if buf.len() > 64 * 1024 { return Ok(()); }
    };
    let head = String::from_utf8_lossy(&buf[..end]).to_string();
    let mut lines = head.split("\r\n");
    let first = lines.next().unwrap_or("").to_string();
    let mut p = first.split(' ');
    let (method, target) = (p.next().unwrap_or("GET").to_string(), p.next().unwrap_or("/").to_string());
    if method == "OPTIONS" { return write!(s, "HTTP/1.1 204 No Content\r\n{CORS}Content-Length: 0\r\nConnection: close\r\n\r\n"); }
    let rest = target.trim_start_matches('/');
    let (pstr, path) = rest.split_once('/').unwrap_or((rest, ""));
    let Ok(tport) = pstr.parse::<u16>() else { return write!(s, "HTTP/1.1 400 Bad Request\r\n{CORS}Content-Length: 0\r\nConnection: close\r\n\r\n"); };
    let mut clen = 0usize; let mut ctype = "application/json".to_string(); let mut auth = String::new();
    for l in lines {
        if let Some((k, v)) = l.split_once(':') {
            match k.trim().to_ascii_lowercase().as_str() {
                "content-length" => clen = v.trim().parse().unwrap_or(0),
                "content-type" => ctype = v.trim().to_string(),
                "authorization" => auth = v.trim().to_string(),
                _ => {}
            }
        }
    }
    let mut body = buf[end..].to_vec();
    while body.len() < clen { let n = s.read(&mut tmp)?; if n == 0 { break; } body.extend_from_slice(&tmp[..n]); }
    s.set_read_timeout(None)?;
    let Ok(mut up) = TcpStream::connect(("127.0.0.1", tport)) else {
        let b = r#"{"error":{"message":"moteur injoignable"}}"#;
        return write!(s, "HTTP/1.1 502 Bad Gateway\r\n{CORS}Content-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{b}", b.len());
    };
    let auth_line = if auth.is_empty() { String::new() } else { format!("Authorization: {auth}\r\n") };
    write!(up, "{method} /{path} HTTP/1.1\r\nHost: 127.0.0.1:{tport}\r\nContent-Type: {ctype}\r\nContent-Length: {}\r\n{auth_line}Connection: close\r\n\r\n", body.len())?;
    up.write_all(&body)?;
    let mut h = Vec::new(); let mut one = [0u8; 1];
    while !h.ends_with(b"\r\n\r\n") { if up.read(&mut one)? == 0 { break; } h.push(one[0]); if h.len() > 64 * 1024 { break; } }
    let hs = String::from_utf8_lossy(&h);
    let hs: String = hs.trim_end_matches("\r\n").split("\r\n").filter(|l| !l.to_ascii_lowercase().starts_with("access-control-")).collect::<Vec<_>>().join("\r\n");
    write!(s, "{hs}\r\n{CORS}\r\n")?;
    std::io::copy(&mut up, &mut s)?;
    Ok(())
}

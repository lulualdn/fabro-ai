//! `host`: the few system calls the JS core (Web Worker) needs, served on the `fabro` URI scheme so that a
//! worker can call them synchronously (sync XHR) or asynchronously (fetch). Body: {"t": token, "op": "...", "a": {...}}.
pub mod fs;
pub mod http;
pub mod proc;

use once_cell::sync::Lazy;
use serde_json::{json, Value};

pub static TOKEN: Lazy<String> = Lazy::new(|| {
    use rand::Rng;
    let mut r = rand::rng();
    (0..32).map(|_| format!("{:x}", r.random::<u8>() & 15)).collect()
});

pub fn dispatch(body: &[u8]) -> Value {
    let req: Value = match serde_json::from_slice(body) {
        Ok(v) => v,
        Err(e) => return json!({ "ok": false, "error": format!("bad request: {e}") }),
    };
    if req["t"].as_str() != Some(TOKEN.as_str()) {
        return json!({ "ok": false, "error": "forbidden" });
    }
    let op = req["op"].as_str().unwrap_or("");
    let a = &req["a"];
    let res = match op.split_once('.') {
        Some(("fs", f)) => fs::call(f, a),
        Some(("proc", f)) => proc::call(f, a),
        Some(("http", f)) => http::call(f, a),
        Some(("sys", f)) => crate::sys::call(f, a),
        Some(("db", f)) => crate::db::call(f, a),
        Some(("engine", f)) => crate::engine::call(f, a),
        Some(("dl", f)) => crate::download::call(f, a),
        Some(("acct", f)) => crate::accounts::call(f, a),
        Some(("migrate", f)) => crate::migrate::call(f, a),
        Some(("api", f)) => crate::api::call(f, a),
        Some(("relay", f)) => crate::relay::call(f, a),
        Some(("places", f)) => crate::places::call(f, a),
        Some(("searx", f)) => crate::searxng::call(f, a),
        Some(("strata", f)) => crate::strata::call(f, a),
        Some(("alt", f)) => crate::alt::call(f, a),
        Some(("tabby", f)) => crate::tabby::call(f, a),
        Some(("web", f)) => crate::web::call(f, a),
        Some(("oauth", f)) => crate::oauth::call(f, a),
        _ => Err(format!("unknown op {op}")),
    };
    match res {
        Ok(v) => json!({ "ok": true, "v": v }),
        Err(e) => json!({ "ok": false, "error": e }),
    }
}

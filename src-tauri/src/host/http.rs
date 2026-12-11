//! HTTP without CORS for the JS core (web search, page reader, MCP over HTTP). Streaming calls to the local
//! engine go straight from the worker to llama-server, which allows CORS.
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use serde_json::{json, Value};
use std::io::Read;
use std::time::Duration;

pub fn call(f: &str, a: &Value) -> Result<Value, String> {
    if f != "request" { return Err(format!("unknown http op {f}")); }
    let url = a["url"].as_str().ok_or("missing url")?;
    if !(url.starts_with("http://") || url.starts_with("https://")) { return Err("only http(s)".into()); }
    let method = a["method"].as_str().unwrap_or("GET").to_uppercase();
    let timeout = a["timeoutMs"].as_u64().unwrap_or(30_000);
    let max = a["maxBytes"].as_u64().unwrap_or(20 << 20);
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_millis(timeout)))
        .http_status_as_error(false)
        .max_redirects(8)
        .tls_config(crate::download::tls())
        .build().into();
    let body = a["body"].as_str().map(|b| if a["bodyEnc"] == "base64" { B64.decode(b).unwrap_or_default() } else { b.as_bytes().to_vec() });
    let mut req = ureq::http::Request::builder().method(method.as_str()).uri(url);
    if let Some(h) = a["headers"].as_object() {
        for (k, v) in h { if let Some(v) = v.as_str() { req = req.header(k, v); } }
    }
    let req = req.body(body.unwrap_or_default()).map_err(|e| e.to_string())?;
    let mut res = agent.run(req).map_err(|e| e.to_string())?;
    let status = res.status().as_u16();
    let mut headers = serde_json::Map::new();
    for (k, v) in res.headers() { headers.insert(k.as_str().to_string(), json!(v.to_str().unwrap_or(""))); }
    let mut buf = Vec::new();
    res.body_mut().as_reader().take(max).read_to_end(&mut buf).map_err(|e| e.to_string())?;
    let text = a["enc"] != "base64";
    Ok(json!({
        "status": status, "headers": headers,
        "body": if text { json!(String::from_utf8_lossy(&buf)) } else { json!(B64.encode(&buf)) },
    }))
}

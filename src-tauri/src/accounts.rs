//! Local accounts (port of src/main/accounts/): same accounts.json, same scrypt hashes and key wrapping as 0.2,
//! so existing accounts and passwords keep working. Switching account no longer relaunches: the data folder
//! changes and the window reloads.
use crate::paths;
use aes_gcm::{aead::Aead, Aes256Gcm, KeyInit, Nonce};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use once_cell::sync::Lazy;
use parking_lot::Mutex;
use rand::RngCore;
use serde_json::{json, Value};
use std::path::PathBuf;
use unicode_normalization::UnicodeNormalization;

pub const MAX: usize = 4;
pub const ICONS: [&str; 12] = ["initial", "star", "sun", "moon", "rocket", "bulb", "book", "brush", "globe", "zap", "flask", "home"];
pub const COLORS: [&str; 8] = ["coral", "amber", "moss", "teal", "sky", "rose", "slate", "sand"];
const FREE: u64 = 5;

// Two locks, never taken in the other order: REG (the list) may be held while ST (the open session) is taken.
struct State { current: Option<String>, key: Option<Vec<u8>>, retired: Vec<Vec<u8>>, phase: &'static str }
static REG: Lazy<Mutex<Option<Value>>> = Lazy::new(|| Mutex::new(None));
static ST: Lazy<Mutex<State>> = Lazy::new(|| Mutex::new(State { current: None, key: None, retired: vec![], phase: "boot" }));

fn file() -> PathBuf { paths::in_shared("accounts.json") }
pub fn dir_of(id: &str) -> PathBuf { paths::in_shared("accounts").join(id.chars().filter(|c| c.is_ascii_lowercase() || c.is_ascii_digit()).collect::<String>()) }
fn rnd(n: usize) -> Vec<u8> { let mut v = vec![0u8; n]; rand::rng().fill_bytes(&mut v); v }
fn new_id() -> String { format!("a{}", rnd(5).iter().map(|b| format!("{b:02x}")).collect::<String>()) }
fn now() -> u64 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0) }
pub fn clean_name(n: &str) -> String { n.chars().filter(|c| !c.is_control() && *c != '<' && *c != '>').collect::<String>().trim().chars().take(32).collect() }

fn empty() -> Value { json!({ "version": 1, "accounts": [], "lastActive": null, "switchTo": null, "migration": null, "attempts": {}, "pendingDelete": [] }) }
fn load() -> Value {
    let read = |p: PathBuf| std::fs::read_to_string(p).ok().and_then(|t| serde_json::from_str::<Value>(&t).ok());
    let mut base = empty();
    if let Some(Value::Object(o)) = read(file()).or_else(|| read(file().with_extension("json.bak"))) {
        for (k, v) in o { base[k] = v; }
    }
    base
}
fn with_reg<R>(f: impl FnOnce(&mut Value) -> R) -> R {
    let mut r = REG.lock();
    if r.is_none() { *r = Some(load()); }
    f(r.as_mut().unwrap())
}
fn save(reg: &Value) -> Result<(), String> {
    let f = file();
    let _ = std::fs::create_dir_all(f.parent().unwrap());
    if f.exists() { let _ = std::fs::copy(&f, f.with_extension("json.bak")); }
    crate::host::fs::write_atomic(&f, serde_json::to_string_pretty(reg).unwrap().as_bytes()).map_err(|e| e.to_string())
}
pub fn exists() -> bool { file().exists() }
fn find(reg: &Value, id: &str) -> Option<usize> { reg["accounts"].as_array()?.iter().position(|a| a["id"] == id) }

fn picture_of(a: &Value) -> Value {
    if a["picture"].is_null() || a["picture"] == false { return Value::Null; }
    std::fs::read(dir_of(a["id"].as_str().unwrap_or("")).join("avatar.png")).ok()
        .map(|b| json!(format!("data:image/png;base64,{}", B64.encode(b)))).unwrap_or(Value::Null)
}
pub fn public_view(a: &Value) -> Value {
    let icon = a["icon"].as_str().filter(|i| ICONS.contains(i)).unwrap_or("initial");
    let color = a["color"].as_str().filter(|c| COLORS.contains(c)).unwrap_or("coral");
    json!({ "id": a["id"], "name": a["name"], "icon": icon, "color": color, "picture": picture_of(a),
            "hasPassword": !a["password"].is_null(), "createdAt": a["createdAt"] })
}

// ───────── crypto (same formats as password.js / vault.js) ─────────
fn scrypt_raw(pw: &str, salt: &[u8], n: u64, r: u32, p: u32, len: usize) -> Result<Vec<u8>, String> {
    let log_n = (63 - n.leading_zeros()) as u8;
    let params = scrypt::Params::new(log_n, r, p, len).map_err(|e| e.to_string())?;
    let mut out = vec![0u8; len];
    let pw: String = pw.nfc().collect();
    scrypt::scrypt(pw.as_bytes(), salt, &params, &mut out).map_err(|e| e.to_string())?;
    Ok(out)
}
fn hash(pw: &str) -> Result<Value, String> {
    let salt = rnd(16);
    let h = scrypt_raw(pw, &salt, 1 << 15, 8, 1, 32)?;
    Ok(json!({ "algo": "scrypt", "N": 1 << 15, "r": 8, "p": 1, "salt": B64.encode(salt), "hash": B64.encode(h) }))
}
fn verify(pw: &str, rec: &Value) -> bool {
    if rec["algo"] != "scrypt" { return false; }
    let (Ok(want), Ok(salt)) = (B64.decode(rec["hash"].as_str().unwrap_or("")), B64.decode(rec["salt"].as_str().unwrap_or(""))) else { return false };
    let Ok(got) = scrypt_raw(pw, &salt, rec["N"].as_u64().unwrap_or(1 << 15), rec["r"].as_u64().unwrap_or(8) as u32, rec["p"].as_u64().unwrap_or(1) as u32, want.len()) else { return false };
    got.len() == want.len() && got.iter().zip(&want).fold(0u8, |acc, (a, b)| acc | (a ^ b)) == 0
}
/// iv(12) | tag(16) | ciphertext, base64 — Node's layout (aes-gcm crate appends the tag: reorder).
pub fn seal(k: &[u8], text: &str) -> String {
    let iv = rnd(12);
    let c = Aes256Gcm::new_from_slice(k).expect("key");
    let ct = c.encrypt(Nonce::from_slice(&iv), text.as_bytes()).expect("seal");
    let (body, tag) = ct.split_at(ct.len() - 16);
    B64.encode([iv.as_slice(), tag, body].concat())
}
pub fn unseal(k: &[u8], b64: &str) -> Option<String> {
    let b = B64.decode(b64).ok()?;
    if b.len() < 28 { return None; }
    let c = Aes256Gcm::new_from_slice(k).ok()?;
    let ct = [&b[28..], &b[12..28]].concat();
    String::from_utf8(c.decrypt(Nonce::from_slice(&b[..12]), ct.as_slice()).ok()?).ok()
}
fn kek(pw: &str, salt_b64: &str) -> Result<Vec<u8>, String> { scrypt_raw(pw, &B64.decode(salt_b64).map_err(|e| e.to_string())?, 1 << 15, 8, 1, 32) }
fn wrap_key(dk: &[u8], pw: &str) -> Result<Value, String> {
    let salt = B64.encode(rnd(16));
    Ok(json!({ "salt": salt, "box": seal(&kek(pw, &salt)?, &B64.encode(dk)) }))
}
fn unwrap_key(wrap: &Value, pw: &str) -> Option<Vec<u8>> {
    let k = kek(pw, wrap["salt"].as_str()?).ok()?;
    B64.decode(unseal(&k, wrap["box"].as_str()?)?).ok()
}

// OS layer: a random machine key kept in the OS keychain ("os3:"). 0.2's Electron "enc:" values are opened
// by the migration (electron_safe.rs); "plain:" when no keychain is available, as before.
static OSKEY: Lazy<Option<Vec<u8>>> = Lazy::new(|| {
    if std::env::var("FABRO_NO_KEYCHAIN").is_ok() { return None; }
    let e = keyring::Entry::new("Fabro", "safe-storage-v3").ok()?;
    if let Ok(s) = e.get_password() { if let Ok(k) = B64.decode(s) { if k.len() == 32 { return Some(k); } } }
    let k = rnd(32);
    e.set_password(&B64.encode(&k)).ok()?;
    Some(k)
});
fn os_protect(s: &str) -> String {
    match OSKEY.as_ref() { Some(k) => format!("os3:{}", seal(k, s)), None => format!("plain:{}", B64.encode(s)) }
}
fn os_reveal(v: &str) -> Option<String> {
    if let Some(x) = v.strip_prefix("os3:") { return unseal(OSKEY.as_ref()?, x); }
    if let Some(x) = v.strip_prefix("plain:") { return String::from_utf8(B64.decode(x).ok()?).ok(); }
    if v.starts_with("enc:") { return crate::migrate::electron_reveal(v); }
    Some(v.to_string())
}
pub fn protect(s: &str) -> String {
    let inner = os_protect(s);
    match ST.lock().key.clone() { Some(k) => format!("vlt:{}", seal(&k, &inner)), None => inner }
}
pub fn reveal(v: &str) -> Option<String> {
    let Some(x) = v.strip_prefix("vlt:") else { return os_reveal(v) };
    let keys: Vec<Vec<u8>> = { let st = ST.lock(); st.key.iter().chain(st.retired.iter()).cloned().collect() };
    keys.iter().find_map(|k| unseal(k, x)).and_then(|inner| os_reveal(&inner))
}

/// Re-seals the secret fields of an account's files with the current key (password set or removed).
fn reseal_dir(dir: &std::path::Path) {
    let f = dir.join("secrets.json");
    let Ok(t) = std::fs::read_to_string(&f) else { return };
    let Ok(mut j) = serde_json::from_str::<Value>(&t) else { return };
    if let Some(o) = j.as_object_mut() {
        for v in o.values_mut() {
            if let Some(plain) = v.as_str().filter(|s| !s.is_empty()).and_then(reveal) { *v = json!(protect(&plain)); }
        }
    }
    let _ = crate::host::fs::write_atomic(&f, serde_json::to_string_pretty(&j).unwrap().as_bytes());
}

// ───────── lifecycle ─────────
fn open_acc(reg: &mut Value, id: &str, dk: Option<Vec<u8>>) -> Result<Value, String> {
    let i = find(reg, id).ok_or("ACCOUNT_NOT_FOUND")?;
    let dir = dir_of(id);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    crate::db::close_all();
    // 0.2 → 0.3 for this account (no-op once done). On failure the 0.2 files are untouched and the account stays closed.
    crate::migrate::account_v02_to_v03(&dir).map_err(|e| format!("MIGRATION_FAILED: {e}"))?;
    paths::set_data_dir(Some(dir));
    crate::db::close_all();
    reg["lastActive"] = json!(id);
    reg["switchTo"] = Value::Null;
    reg.as_object_mut().unwrap().remove("lockNext");
    save(reg)?;
    let mut st = ST.lock();
    st.current = Some(id.to_string()); st.key = dk; st.phase = "open";
    Ok(public_view(&reg["accounts"][i]))
}

/// Same rules as accounts/index.js boot(): open the target / the only passwordless account, else the picker.
pub fn boot() -> Value {
    if let Err(e) = crate::migrate::machine_v02_to_v03() { return json!({ "phase": "error", "error": e }); }
    let pending = with_reg(|reg| {
        let ids: Vec<String> = reg["pendingDelete"].as_array().cloned().unwrap_or_default().iter().filter_map(|v| v.as_str().map(String::from)).collect();
        ids
    });
    for id in pending { let _ = delete_now(&id); }
    if with_reg(|r| r["accounts"].as_array().map(|a| a.is_empty()).unwrap_or(true)) {
        if let Err(e) = crate::migrate::legacy_to_account() { return json!({ "phase": "error", "error": e }); }
        if with_reg(|r| r["accounts"].as_array().map(|a| a.is_empty()).unwrap_or(true)) {
            let name = whoami().unwrap_or_else(|| "Fabro".into());
            if let Err(e) = create(&json!({ "name": name })) { return json!({ "phase": "error", "error": e }); }
        }
    }
    with_reg(|reg| {
        let accs = reg["accounts"].as_array().cloned().unwrap_or_default();
        let target = reg["switchTo"].as_str().map(String::from);
        let lock = reg["lockNext"] == true;
        let pick = |id: Option<String>| id.and_then(|id| accs.iter().find(|a| a["id"] == id.as_str()).cloned());
        let cand = pick(target.clone()).or_else(|| if accs.len() == 1 { accs.first().cloned() } else { None });
        if let Some(a) = cand.filter(|a| a["password"].is_null() && !lock) {
            let id = a["id"].as_str().unwrap_or("").to_string();
            if let Ok(v) = open_acc(reg, &id, None) { return json!({ "phase": "open", "account": v }); }
        }
        ST.lock().phase = "pick";
        json!({ "phase": "pick", "accounts": accs.iter().map(public_view).collect::<Vec<_>>(), "lastActive": reg["lastActive"] })
    })
}

fn whoami() -> Option<String> {
    let u = std::env::var("USERNAME").or_else(|_| std::env::var("USER")).ok()?;
    let u = clean_name(&u);
    if u.is_empty() || u == "root" { return None; }
    let mut c = u.chars();
    c.next().map(|f| f.to_uppercase().collect::<String>() + c.as_str())
}

pub fn create(a: &Value) -> Result<Value, String> {
    with_reg(|reg| {
        let n = reg["accounts"].as_array().map(|l| l.len()).unwrap_or(0);
        if n >= MAX { return Err("ACCOUNT_LIMIT".into()); }
        let name = clean_name(a["name"].as_str().unwrap_or(""));
        if name.is_empty() { return Err("NAME_REQUIRED".into()); }
        let id = new_id();
        let icon = a["icon"].as_str().filter(|i| ICONS.contains(i)).unwrap_or("initial");
        let color = a["color"].as_str().filter(|c| COLORS.contains(c)).unwrap_or(COLORS[n % COLORS.len()]);
        let mut acc = json!({ "id": id, "name": name, "icon": icon, "color": color, "createdAt": now(), "password": null, "keyWrap": null });
        let dir = dir_of(&id);
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        if let Some(pw) = a["password"].as_str().filter(|p| !p.is_empty()) {
            let dk = rnd(32);
            acc["password"] = hash(pw)?;
            acc["keyWrap"] = wrap_key(&dk, pw)?;
        }
        reg["accounts"].as_array_mut().unwrap().push(acc.clone());
        save(reg)?;
        Ok(public_view(&acc))
    })
}

fn check(reg: &mut Value, id: &str, pw: &str) -> Value {
    let att = reg["attempts"][id].clone();
    let until = att["until"].as_u64().unwrap_or(0);
    if until > now() { return json!({ "ok": false, "wait": until - now() }); }
    let i = match find(reg, id) { Some(i) => i, None => return json!({ "ok": false, "error": "ACCOUNT_NOT_FOUND" }) };
    if verify(pw, &reg["accounts"][i]["password"]) {
        if let Some(o) = reg["attempts"].as_object_mut() { o.remove(id); }
        let _ = save(reg);
        return json!({ "ok": true });
    }
    let fails = att["fails"].as_u64().unwrap_or(0) + 1;
    let until = if fails < FREE { 0 } else { now() + (30_000u64 << (fails - FREE).min(5)).min(15 * 60_000) };
    reg["attempts"][id] = json!({ "fails": fails, "until": until });
    let _ = save(reg);
    json!({ "ok": false, "wrong": true, "wait": until.saturating_sub(now()), "left": FREE.saturating_sub(fails) })
}

fn delete_now(id: &str) -> Result<Value, String> {
    let dir = dir_of(id);
    let ok = !dir.exists() || std::fs::remove_dir_all(&dir).is_ok();
    with_reg(|reg| {
        if let Some(l) = reg["accounts"].as_array_mut() { l.retain(|a| a["id"] != id); }
        if let Some(o) = reg["attempts"].as_object_mut() { o.remove(id); }
        if reg["lastActive"] == id { reg["lastActive"] = reg["accounts"][0]["id"].clone(); }
        if let Some(l) = reg["pendingDelete"].as_array_mut() { l.retain(|x| x != id); }
        if !ok { reg["pendingDelete"].as_array_mut().map(|l| l.push(json!(id))); }
        save(reg)?;
        Ok(json!({ "ok": true }))
    })
}

pub fn current_id() -> Option<String> { ST.lock().current.clone() }
fn current_id_req() -> Result<String, String> { ST.lock().current.clone().ok_or_else(|| "NO_ACCOUNT".to_string()) }

pub fn call(f: &str, a: &Value) -> Result<Value, String> {
    let id = a["id"].as_str().unwrap_or("");
    match f {
        "status" => {
            let (cur, phase) = { let st = ST.lock(); (st.current.clone(), st.phase) };
            with_reg(|reg| Ok(json!({
                "phase": phase, "max": MAX,
                "current": cur.as_deref().and_then(|c| find(reg, c)).map(|i| public_view(&reg["accounts"][i])),
                "accounts": reg["accounts"].as_array().cloned().unwrap_or_default().iter().map(public_view).collect::<Vec<_>>(),
            })))
        }
        "create" => create(a),
        // Picker: open (no password) or unlock (password).
        "open" | "unlock" => with_reg(|reg| {
            let i = find(reg, id).ok_or("ACCOUNT_NOT_FOUND")?;
            let acc = reg["accounts"][i].clone();
            if acc["password"].is_null() { return open_acc(reg, id, None).map(|v| json!({ "ok": true, "account": v })); }
            if f == "open" { return Ok(json!({ "ok": false, "needPassword": true })); }
            let r = check(reg, id, a["password"].as_str().unwrap_or(""));
            if r["ok"] != true { return Ok(r); }
            let dk = unwrap_key(&acc["keyWrap"], a["password"].as_str().unwrap_or(""));
            open_acc(reg, id, dk).map(|v| json!({ "ok": true, "account": v }))
        }),
        "update" => {
            let cur = current_id_req()?;
            with_reg(|reg| {
                let i = find(reg, &cur).ok_or("ACCOUNT_NOT_FOUND")?;
                let acc = &mut reg["accounts"][i];
                if let Some(n) = a["name"].as_str() { let n = clean_name(n); if n.is_empty() { return Err("NAME_REQUIRED".into()); } acc["name"] = json!(n); }
                if let Some(x) = a["icon"].as_str().filter(|i| ICONS.contains(i)) { acc["icon"] = json!(x); }
                if let Some(x) = a["color"].as_str().filter(|c| COLORS.contains(c)) { acc["color"] = json!(x); }
                let v = public_view(acc);
                save(reg)?;
                Ok(v)
            })
        }
        "setPassword" => {
            let cur = current_id_req()?;
            let next = a["next"].as_str().filter(|s| !s.is_empty());
            with_reg(|reg| {
                let i = find(reg, &cur).ok_or("ACCOUNT_NOT_FOUND")?;
                if !reg["accounts"][i]["password"].is_null() {
                    let r = check(reg, &cur, a["current"].as_str().unwrap_or(""));
                    if r["ok"] != true { return Ok(r); }
                }
                let had_key = ST.lock().key.clone();
                match next {
                    None => {
                        { let mut st = ST.lock(); if let Some(k) = st.key.take() { st.retired.push(k); } }
                        reg["accounts"][i]["password"] = Value::Null; reg["accounts"][i]["keyWrap"] = Value::Null;
                    }
                    Some(pw) => {
                        let dk = had_key.unwrap_or_else(|| rnd(32));
                        reg["accounts"][i]["keyWrap"] = wrap_key(&dk, pw)?;
                        reg["accounts"][i]["password"] = hash(pw)?;
                        ST.lock().key = Some(dk);
                    }
                }
                save(reg)?;
                reseal_dir(&dir_of(&cur));
                Ok(json!({ "ok": true, "hasPassword": next.is_some() }))
            })
        }
        "delete" => {
            let cur = current_id_req()?;
            with_reg(|reg| -> Result<Value, String> {
                let i = find(reg, &cur).ok_or("ACCOUNT_NOT_FOUND")?;
                if a["confirm"].as_str().map(|s| s.trim()) != reg["accounts"][i]["name"].as_str() { return Ok(json!({ "ok": false, "confirm": true })); }
                if !reg["accounts"][i]["password"].is_null() {
                    let r = check(reg, &cur, a["password"].as_str().unwrap_or(""));
                    if r["ok"] != true { return Ok(r); }
                }
                Ok(json!({ "ok": true }))
            }).and_then(|r| {
                if r["ok"] != true { return Ok(r); }
                { let mut st = ST.lock(); st.current = None; st.key = None; st.phase = "pick"; }
                paths::set_data_dir(None);
                crate::db::close_all();
                delete_now(&cur)
            })
        }
        "lock" => { let mut st = ST.lock(); st.current = None; if let Some(k) = st.key.take() { st.retired.push(k); } st.phase = "pick"; paths::set_data_dir(None); crate::db::close_all(); Ok(json!({ "ok": true })) }
        "protect" => Ok(json!(protect(a["text"].as_str().unwrap_or("")))),
        "reveal" => Ok(json!(reveal(a["value"].as_str().unwrap_or("")))),
        "boot" => Ok(boot()),
        _ => Err(format!("unknown accounts op {f}")),
    }
}


#[cfg(test)]
mod tests {
    use super::*;
    // Made by 0.2 (Node crypto.scrypt / aes-256-gcm): 0.3 must open them.
    #[test]
    fn node_compat() {
        let rec = json!({ "algo": "scrypt", "N": 32768, "r": 8, "p": 1, "salt": "ABEiM0RVZneImaq7zN3u/w==", "hash": "rRYpsZmTZMnCybZwgEFtXeFnEyYSzvoBU4DsiqeRuqc=" });
        assert!(verify("mot de passé", &rec));
        assert!(!verify("mot de passe", &rec));
        assert_eq!(unseal(&[7u8; 32], "AQEBAQEBAQEBAQEBwT73iZOJ5NrWdgnPvnM9BgWE6sX1yw==").as_deref(), Some("secret"));
        let k = rnd(32);
        assert_eq!(unseal(&k, &seal(&k, "é")).as_deref(), Some("é"));
        let w = wrap_key(&k, "pw").unwrap();
        assert_eq!(unwrap_key(&w, "pw"), Some(k));
        assert_eq!(unwrap_key(&w, "nope"), None);
    }

    // The account flow of the picker and of Mon compte (ported from scripts/accounts-test.js, Electron 0.2).
    #[test]
    fn account_flow() {
        let tmp = std::env::temp_dir().join(format!("fabro-acc-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&tmp);
        std::env::set_var("FABRO_DATA", &tmp);
        std::env::set_var("FABRO_NO_KEYCHAIN", "1");
        assert_eq!(create(&json!({ "name": "  " })).unwrap_err(), "NAME_REQUIRED");
        let a = create(&json!({ "name": "Lulu<b>", "password": "chat" })).unwrap();
        assert_eq!(a["name"], "Lulub");
        let id = a["id"].as_str().unwrap().to_string();
        let b = create(&json!({ "name": "Invité" })).unwrap();
        let st = call("status", &json!({})).unwrap();
        assert_eq!(st["accounts"].as_array().unwrap().len(), 2);
        // no password: opens at once
        assert_eq!(call("open", &json!({ "id": b["id"] })).unwrap()["ok"], true);
        call("lock", &json!({})).unwrap();
        // password: open asks for it, a wrong one fails, the right one opens
        assert_eq!(call("open", &json!({ "id": id })).unwrap()["needPassword"], true);
        assert_eq!(call("unlock", &json!({ "id": id, "password": "chien" })).unwrap()["ok"], false);
        assert_eq!(call("unlock", &json!({ "id": id, "password": "chat" })).unwrap()["ok"], true);
        // secrets sealed with the account key come back
        let sealed = protect("clé-api");
        assert_eq!(reveal(&sealed).as_deref(), Some("clé-api"));
        // change the password, then the old one fails
        assert_eq!(call("setPassword", &json!({ "current": "chat", "next": "lion" })).unwrap()["ok"], true);
        call("lock", &json!({})).unwrap();
        assert_eq!(call("unlock", &json!({ "id": id, "password": "chat" })).unwrap()["ok"], false);
        assert_eq!(call("unlock", &json!({ "id": id, "password": "lion" })).unwrap()["ok"], true);
        assert_eq!(reveal(&sealed).as_deref(), Some("clé-api"));
        // rename, then delete needs the exact name and the password
        assert_eq!(call("update", &json!({ "name": "Lulu" })).unwrap()["name"], "Lulu");
        assert_eq!(call("delete", &json!({ "confirm": "lulu", "password": "lion" })).unwrap()["confirm"], true);
        assert_eq!(call("delete", &json!({ "confirm": "Lulu", "password": "lion" })).unwrap()["ok"], true);
        assert_eq!(call("status", &json!({})).unwrap()["accounts"].as_array().unwrap().len(), 1);
        let _ = std::fs::remove_dir_all(&tmp);
    }
}

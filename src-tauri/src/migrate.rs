//! Migration 0.2 → 0.3. Same rule as accounts/migrate.js: copy → verify → switch → remove the old copies;
//! the step is written down so an interrupted migration resumes; on failure the old data stays untouched.
//!   1. legacy_to_account(): a pre-accounts install becomes account #1 (as 0.2 did).
//!   2. account_v02_to_v03(dir): per account, fabro.db + settings.json + secrets.json → fabro3.sqlite.
//!      The JS core then converts old Kit artifacts once (web/core/migrate-artifacts.js).
use crate::{accounts, paths};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use rusqlite::{Connection, OpenFlags};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};

const FILES: [&str; 11] = ["settings.json", "settings.json.bak", "fabro.db", "fabro.db-wal", "fabro.db-shm", "secrets.json", "anywhere.json", "tasks.json", "usage.json", "kit-icons.json", "kit-photos.json"];
const DIRS: [&str; 10] = ["conversations", "projects", "checkpoints", "skills", "mods", "mod-data", "webimg", "thumbs", "office", "computer/shots"];
pub const SHARED_KEYS: [&str; 7] = ["engine", "modelProfiles", "libraries", "defaultLibrary", "downloads", "autoUpdate", "firstModel"];

fn items() -> impl Iterator<Item = &'static str> { FILES.iter().chain(DIRS.iter()).copied() }
fn read_json(p: &Path) -> Option<Value> { serde_json::from_str(&std::fs::read_to_string(p).ok()?).ok() }

fn sha(p: &Path) -> std::io::Result<Vec<u8>> {
    use std::io::Read;
    let mut f = std::fs::File::open(p)?; let mut h = Sha256::new(); let mut b = vec![0u8; 1 << 16];
    loop { let n = f.read(&mut b)?; if n == 0 { break; } h.update(&b[..n]); }
    Ok(h.finalize().to_vec())
}
fn copy_verified(from: &Path, to: &Path) -> Result<(), String> {
    let m = std::fs::symlink_metadata(from).map_err(|e| e.to_string())?;
    if m.is_dir() {
        std::fs::create_dir_all(to).map_err(|e| e.to_string())?;
        for e in std::fs::read_dir(from).map_err(|e| e.to_string())?.flatten() { copy_verified(&e.path(), &to.join(e.file_name()))?; }
    } else if m.is_file() {
        if let Some(d) = to.parent() { std::fs::create_dir_all(d).map_err(|e| e.to_string())?; }
        std::fs::copy(from, to).map_err(|e| format!("{e}: {}", from.display()))?;
        if sha(from).map_err(|e| e.to_string())? != sha(to).map_err(|e| e.to_string())? { return Err(format!("content differs: {}", from.display())); }
    }
    Ok(())
}

pub fn has_legacy() -> bool { items().any(|r| paths::in_shared(r).exists()) }

/// Pre-accounts install → account #1 (only when accounts.json does not exist yet).
pub fn legacy_to_account() -> Result<(), String> {
    if accounts::exists() || !has_legacy() { return Ok(()); }
    let old = read_json(&paths::in_shared("settings.json")).or_else(|| read_json(&paths::in_shared("settings.json.bak"))).unwrap_or(json!({}));
    let name = accounts::clean_name(old["userName"].as_str().unwrap_or(""));
    let acc = accounts::create(&json!({ "name": if name.is_empty() { "Fabro".to_string() } else { name } }))?;
    let id = acc["id"].as_str().unwrap_or("").to_string();
    let to = accounts::dir_of(&id);
    for rel in items() {
        let s = paths::in_shared(rel);
        if !s.exists() { continue; }
        if let Err(e) = copy_verified(&s, &to.join(rel)) {
            let _ = std::fs::remove_dir_all(&to);
            return Err(format!("migration: {e}"));
        }
    }
    let machine = paths::in_shared("machine.json");
    if !machine.exists() {
        let m: serde_json::Map<String, Value> = old.as_object().cloned().unwrap_or_default().into_iter().filter(|(k, _)| SHARED_KEYS.contains(&k.as_str())).collect();
        let _ = std::fs::write(&machine, serde_json::to_string_pretty(&m).unwrap());
    }
    for rel in items() { // the copy is verified: remove the old one
        let s = paths::in_shared(rel);
        if to.join(rel).exists() { let _ = if s.is_dir() { std::fs::remove_dir_all(&s) } else { std::fs::remove_file(&s) }; }
    }
    Ok(())
}

// ───────── per account: 0.2 files → fabro3.sqlite ─────────
pub const SCHEMA: &str = include_str!("../../web/core/store/schema.sql");

fn counts(c: &Connection) -> Value {
    let n = |t: &str| c.query_row(&format!("SELECT count(*) FROM {t}"), [], |r| r.get::<_, i64>(0)).unwrap_or(-1);
    json!({ "conversations": n("conversations"), "memories": n("memories"), "artifacts": n("artifacts"), "projects": n("projects"), "chunks": n("chunks") })
}

/// Returns {migrated, counts} — idempotent: does nothing once `meta.v02_migrated` is set.
pub fn account_v02_to_v03(dir: &Path) -> Result<Value, String> {
    let new_file = dir.join("fabro3.sqlite");
    let old_db = dir.join("fabro.db");
    let settings = dir.join("settings.json");
    if new_file.exists() {
        let c = Connection::open(&new_file).map_err(|e| e.to_string())?;
        let done: Option<String> = c.query_row("SELECT v FROM meta WHERE k='v02_migrated'", [], |r| r.get(0)).ok();
        if done.is_some() { cleanup_account(dir); return Ok(json!({ "migrated": false })); }
    }
    if !old_db.exists() && !settings.exists() { return Ok(json!({ "migrated": false })); }
    let tmp = dir.join("fabro3.sqlite.part");
    let _ = std::fs::remove_file(&tmp);
    let before;
    {
        let dst = Connection::open(&tmp).map_err(|e| e.to_string())?;
        if old_db.exists() {
            // The SQLite backup API copies a consistent snapshot (WAL included).
            let src = Connection::open_with_flags(&old_db, OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(|e| e.to_string())?;
            before = counts(&src);
            let mut dst = dst;
            {
                let b = rusqlite::backup::Backup::new(&src, &mut dst).map_err(|e| e.to_string())?;
                b.run_to_completion(256, std::time::Duration::from_millis(0), None).map_err(|e| e.to_string())?;
            }
            dst.execute_batch(SCHEMA).map_err(|e| e.to_string())?;
            finish(&dst, dir)?;
        } else {
            before = json!({});
            dst.execute_batch(SCHEMA).map_err(|e| e.to_string())?;
            finish(&dst, dir)?;
        }
    }
    // Verify before switching: integrity + same row counts.
    let check = Connection::open(&tmp).map_err(|e| e.to_string())?;
    let ok: String = check.query_row("PRAGMA integrity_check", [], |r| r.get(0)).map_err(|e| e.to_string())?;
    if ok != "ok" { return Err(format!("integrity: {ok}")); }
    let after = counts(&check);
    if let Some(o) = before.as_object() { for (k, v) in o { if after[k] != *v { return Err(format!("{k}: {v} → {}", after[k])); } } }
    check.execute("INSERT OR REPLACE INTO meta (k, v) VALUES ('v02_migrated', ?)", [after.to_string()]).map_err(|e| e.to_string())?;
    drop(check);
    std::fs::rename(&tmp, &new_file).map_err(|e| e.to_string())?;
    cleanup_account(dir);
    Ok(json!({ "migrated": true, "counts": after }))
}

fn finish(c: &Connection, dir: &Path) -> Result<(), String> {
    // settings.json → settings table (one row per top-level key)
    if let Some(Value::Object(o)) = read_json(&dir.join("settings.json")).or_else(|| read_json(&dir.join("settings.json.bak"))) {
        for (k, v) in o {
            if SHARED_KEYS.contains(&k.as_str()) { continue; }
            c.execute("INSERT OR REPLACE INTO settings (k, v) VALUES (?, ?)", [k, v.to_string()]).map_err(|e| e.to_string())?;
        }
    }
    // secrets.json: Electron "enc:" values become "os3:" (or stay sealed "vlt:" when the account has a password)
    let sf = dir.join("secrets.json");
    if let Some(Value::Object(mut o)) = read_json(&sf) {
        for v in o.values_mut() {
            if let Some(s) = v.as_str().filter(|s| s.starts_with("enc:")) {
                if let Some(plain) = electron_reveal(s) { *v = json!(accounts::protect(&plain)); }
            }
        }
        for (k, v) in o { c.execute("INSERT OR REPLACE INTO secrets (k, v) VALUES (?, ?)", [k, v.as_str().unwrap_or("").to_string()]).map_err(|e| e.to_string())?; }
    }
    Ok(())
}

/// Old copies go only once fabro3.sqlite is in place and marked migrated.
fn cleanup_account(dir: &Path) {
    for f in ["fabro.db", "fabro.db-wal", "fabro.db-shm", "settings.json", "settings.json.bak", "secrets.json"] {
        let _ = std::fs::remove_file(dir.join(f));
    }
}

pub fn machine_v02_to_v03() -> Result<(), String> {
    let f = paths::in_shared("machine3.sqlite");
    let c = crate::db::open(f.to_str().unwrap_or(""))?;
    let c = c.lock();
    c.execute_batch("CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT); CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT);").map_err(|e| e.to_string())?;
    let done: Option<String> = c.query_row("SELECT v FROM meta WHERE k='v02_migrated'", [], |r| r.get(0)).ok();
    if done.is_some() { return Ok(()); }
    if let Some(Value::Object(o)) = read_json(&paths::in_shared("machine.json")) {
        for (k, v) in o { c.execute("INSERT OR REPLACE INTO settings (k, v) VALUES (?, ?)", [k, v.to_string()]).map_err(|e| e.to_string())?; }
    }
    c.execute("INSERT OR REPLACE INTO meta (k, v) VALUES ('v02_migrated', '1')", []).map_err(|e| e.to_string())?;
    Ok(()) // machine.json stays: the 0.2 installer may still read it
}

// ───────── Electron safeStorage ("enc:" values of 0.2) ─────────
pub fn electron_reveal(v: &str) -> Option<String> {
    let raw = B64.decode(v.strip_prefix("enc:")?).ok()?;
    let plain = electron_decrypt(&raw)?;
    String::from_utf8(plain).ok()
}

#[cfg(windows)]
fn electron_decrypt(raw: &[u8]) -> Option<Vec<u8>> {
    use aes_gcm::{aead::Aead, Aes256Gcm, KeyInit, Nonce};
    if !raw.starts_with(b"v10") || raw.len() < 3 + 12 + 16 { return None; }
    let ls = read_json(&paths::in_shared("Local State"))?;
    let enc = B64.decode(ls["os_crypt"]["encrypted_key"].as_str()?).ok()?;
    let key = dpapi_unprotect(enc.strip_prefix(b"DPAPI")?)?;
    let c = Aes256Gcm::new_from_slice(&key).ok()?;
    c.decrypt(Nonce::from_slice(&raw[3..15]), &raw[15..]).ok()
}
#[cfg(windows)]
fn dpapi_unprotect(data: &[u8]) -> Option<Vec<u8>> {
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{CryptUnprotectData, CRYPT_INTEGER_BLOB};
    unsafe {
        let mut inp = CRYPT_INTEGER_BLOB { cbData: data.len() as u32, pbData: data.as_ptr() as *mut u8 };
        let mut out = CRYPT_INTEGER_BLOB { cbData: 0, pbData: std::ptr::null_mut() };
        if CryptUnprotectData(&mut inp, std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null_mut(), 0, &mut out) == 0 { return None; }
        let v = std::slice::from_raw_parts(out.pbData, out.cbData as usize).to_vec();
        LocalFree(out.pbData as _);
        Some(v)
    }
}

#[cfg(not(windows))]
fn electron_decrypt(raw: &[u8]) -> Option<Vec<u8>> {
    use aes::cipher::{block_padding::Pkcs7, BlockDecryptMut, KeyIvInit};
    // macOS: password in the keychain ("Fabro Safe Storage"), 1003 rounds. Linux "v10": the fixed "peanuts".
    let (pass, rounds): (String, u32) = if cfg!(target_os = "macos") {
        (keyring::Entry::new("Fabro Safe Storage", "Fabro Key").ok()?.get_password().ok()?, 1003)
    } else if raw.starts_with(b"v10") { ("peanuts".into(), 1) } else {
        (keyring::Entry::new("Fabro Safe Storage", "Fabro").ok()?.get_password().ok()?, 1)
    };
    if raw.len() < 3 { return None; }
    let mut key = [0u8; 16];
    pbkdf2::pbkdf2_hmac::<sha1::Sha1>(pass.as_bytes(), b"saltysalt", rounds, &mut key);
    cbc::Decryptor::<aes::Aes128>::new(&key.into(), &[b' '; 16].into()).decrypt_padded_vec_mut::<Pkcs7>(&raw[3..]).ok()
}

pub fn call(f: &str, _a: &Value) -> Result<Value, String> {
    match f {
        "status" => Ok(json!({ "dataDir": paths::data_dir(), "hasLegacy": has_legacy() })),
        _ => Err(format!("unknown migrate op {f}")),
    }
}

#[allow(dead_code)]
pub fn account_dir_list() -> Vec<PathBuf> {
    std::fs::read_dir(paths::in_shared("accounts")).map(|r| r.flatten().map(|e| e.path()).filter(|p| p.is_dir()).collect()).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn account_migration() {
        crate::db::init_extensions();
        let dir = std::env::temp_dir().join(format!("fabro-mig-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        {
            let c = Connection::open(dir.join("fabro.db")).unwrap();
            c.execute_batch("PRAGMA journal_mode=WAL;").unwrap();
            c.execute_batch(&SCHEMA.replace("CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT);", "").replace("CREATE TABLE IF NOT EXISTS secrets (k TEXT PRIMARY KEY, v TEXT);", "")).unwrap();
            for i in 0..50 { c.execute("INSERT INTO conversations (id, title, created, updated, data) VALUES (?, 'é', 1, 1, '{}')", [format!("c{i}")]).unwrap(); }
            c.execute("INSERT INTO conv_fts (conv_id, title, body) VALUES ('c1', 'élève', 'bonjour')", []).unwrap();
            c.execute("INSERT INTO memories (id, text) VALUES ('m1', 'aime le thé')", []).unwrap();
            // left open on purpose (WAL not checkpointed), as when 0.2 crashed
            std::mem::forget(c);
        }
        std::fs::write(dir.join("settings.json"), r#"{"language":"fr","engine":{"ctx":4096},"theme":"dark"}"#).unwrap();
        std::fs::write(dir.join("secrets.json"), r#"{"openai":"plain:c2Vj"}"#).unwrap();
        let r = account_v02_to_v03(&dir).unwrap();
        assert_eq!(r["migrated"], true, "{r}");
        assert_eq!(r["counts"]["conversations"], 50);
        assert!(!dir.join("fabro.db").exists() && !dir.join("settings.json").exists());
        let c = Connection::open(dir.join("fabro3.sqlite")).unwrap();
        let lang: String = c.query_row("SELECT v FROM settings WHERE k='language'", [], |r| r.get(0)).unwrap();
        assert_eq!(lang, "\"fr\"");
        let eng: Option<String> = c.query_row("SELECT v FROM settings WHERE k='engine'", [], |r| r.get(0)).ok();
        assert!(eng.is_none(), "machine keys stay out of the account");
        let n: i64 = c.query_row("SELECT count(*) FROM conv_fts WHERE conv_fts MATCH 'eleve'", [], |r| r.get(0)).unwrap();
        assert_eq!(n, 1);
        let sec: String = c.query_row("SELECT v FROM secrets WHERE k='openai'", [], |r| r.get(0)).unwrap();
        assert_eq!(sec, "plain:c2Vj");
        // second run: nothing to do
        assert_eq!(account_v02_to_v03(&dir).unwrap()["migrated"], false);
        let _ = std::fs::remove_dir_all(&dir);
    }
}

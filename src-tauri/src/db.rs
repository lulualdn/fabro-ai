//! SQLite for the JS core: one file per account (`<data>/fabro3.sqlite`) + one per machine
//! (`<shared>/machine3.sqlite`). FTS5 and sqlite-vec are built in. The worker sees a `node:sqlite`-like API
//! (web/core/shims/sqlite.js), so the ported db.js keeps its SQL as is.
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use once_cell::sync::Lazy;
use parking_lot::Mutex;
use rusqlite::types::{Value as Sql, ValueRef};
use rusqlite::{Connection, OpenFlags};
use serde_json::{json, Map, Value};
use std::collections::HashMap;
use std::sync::Arc;

static CONNS: Lazy<Mutex<HashMap<String, Arc<Mutex<Connection>>>>> = Lazy::new(|| Mutex::new(HashMap::new()));

pub fn init_extensions() {
    // Registers sqlite-vec for every connection opened afterwards.
    unsafe {
        #[allow(clippy::missing_transmute_annotations)]
        rusqlite::ffi::sqlite3_auto_extension(Some(std::mem::transmute(sqlite_vec::sqlite3_vec_init as *const ())));
    }
}

pub fn open(path: &str) -> Result<Arc<Mutex<Connection>>, String> {
    if let Some(c) = CONNS.lock().get(path) { return Ok(c.clone()); }
    let p = if path == ":memory:" { path.into() } else { crate::host::fs::check(path)? };
    if let Some(d) = p.parent() { let _ = std::fs::create_dir_all(d); }
    let c = Connection::open_with_flags(&p, OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_CREATE | OpenFlags::SQLITE_OPEN_FULL_MUTEX)
        .map_err(|e| e.to_string())?;
    c.busy_timeout(std::time::Duration::from_secs(5)).ok();
    let _ = c.execute_batch("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;");
    let arc = Arc::new(Mutex::new(c));
    CONNS.lock().insert(path.to_string(), arc.clone());
    Ok(arc)
}

pub fn close_all() { CONNS.lock().clear(); }

fn to_sql(v: &Value) -> Sql {
    match v {
        Value::Null => Sql::Null,
        Value::Bool(b) => Sql::Integer(*b as i64),
        Value::Number(n) => n.as_i64().map(Sql::Integer).unwrap_or_else(|| Sql::Real(n.as_f64().unwrap_or(0.0))),
        Value::String(s) => Sql::Text(s.clone()),
        Value::Object(o) if o.contains_key("$b64") => Sql::Blob(B64.decode(o["$b64"].as_str().unwrap_or("")).unwrap_or_default()),
        other => Sql::Text(other.to_string()),
    }
}
fn from_sql(v: ValueRef) -> Value {
    match v {
        ValueRef::Null => Value::Null,
        ValueRef::Integer(i) => json!(i),
        ValueRef::Real(f) => json!(f),
        ValueRef::Text(t) => json!(String::from_utf8_lossy(t)),
        ValueRef::Blob(b) => json!({ "$b64": B64.encode(b) }),
    }
}

fn bind(stmt: &mut rusqlite::Statement, params: &Value) -> Result<(), String> {
    match params {
        Value::Array(list) => {
            for (i, v) in list.iter().enumerate() { stmt.raw_bind_parameter(i + 1, to_sql(v)).map_err(|e| e.to_string())?; }
        }
        Value::Object(o) => {
            for (k, v) in o {
                let name = if k.starts_with([':', '@', '$']) { k.clone() } else { format!(":{k}") };
                let idx = stmt.parameter_index(&name).map_err(|e| e.to_string())?
                    .or_else(|| stmt.parameter_index(&format!("@{k}")).ok().flatten())
                    .or_else(|| stmt.parameter_index(&format!("${k}")).ok().flatten());
                if let Some(i) = idx { stmt.raw_bind_parameter(i, to_sql(v)).map_err(|e| e.to_string())?; }
            }
        }
        _ => {}
    }
    Ok(())
}

pub fn query(conn: &Connection, sql: &str, params: &Value, mode: &str) -> Result<Value, String> {
    let mut stmt = conn.prepare_cached(sql).map_err(|e| format!("{e} — {sql}"))?;
    bind(&mut stmt, params)?;
    if mode == "run" {
        let changes = stmt.raw_execute().map_err(|e| e.to_string())?;
        return Ok(json!({ "changes": changes, "lastInsertRowid": conn.last_insert_rowid() }));
    }
    let cols: Vec<String> = stmt.column_names().iter().map(|s| s.to_string()).collect();
    let mut rows = stmt.raw_query();
    let mut out = vec![];
    while let Some(r) = rows.next().map_err(|e| e.to_string())? {
        let mut m = Map::new();
        for (i, c) in cols.iter().enumerate() { m.insert(c.clone(), from_sql(r.get_ref(i).map_err(|e| e.to_string())?)); }
        out.push(Value::Object(m));
        if mode == "get" { break; }
    }
    Ok(if mode == "get" { out.into_iter().next().unwrap_or(Value::Null) } else { Value::Array(out) })
}

pub fn call(f: &str, a: &Value) -> Result<Value, String> {
    let file = a["file"].as_str().ok_or("missing file")?;
    let conn = open(file)?;
    let c = conn.lock();
    match f {
        "open" => Ok(Value::Null),
        "exec" => { c.execute_batch(a["sql"].as_str().unwrap_or("")).map_err(|e| e.to_string())?; Ok(Value::Null) }
        "run" | "get" | "all" => query(&c, a["sql"].as_str().unwrap_or(""), &a["params"], f),
        // Several statements in one round trip (one transaction): [{sql, params, mode}] → [results]
        "batch" => {
            let list = a["list"].as_array().cloned().unwrap_or_default();
            c.execute_batch("BEGIN").map_err(|e| e.to_string())?;
            let mut out = vec![];
            for q in &list {
                match query(&c, q["sql"].as_str().unwrap_or(""), &q["params"], q["mode"].as_str().unwrap_or("run")) {
                    Ok(v) => out.push(v),
                    Err(e) => { let _ = c.execute_batch("ROLLBACK"); return Err(e); }
                }
            }
            c.execute_batch("COMMIT").map_err(|e| e.to_string())?;
            Ok(Value::Array(out))
        }
        "close" => { drop(c); CONNS.lock().remove(file); Ok(Value::Null) }
        _ => Err(format!("unknown db op {f}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn fts5_and_vec() {
        init_extensions();
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch("CREATE VIRTUAL TABLE t USING fts5(body, tokenize='unicode61 remove_diacritics 2'); INSERT INTO t VALUES ('élève café');").unwrap();
        let r = query(&c, "SELECT count(*) n FROM t WHERE t MATCH ?", &json!(["eleve"]), "get").unwrap();
        assert_eq!(r["n"], 1);
        let v = query(&c, "SELECT vec_version() v", &json!([]), "get").unwrap();
        assert!(v["v"].as_str().unwrap().starts_with('v'));
        c.execute_batch("CREATE VIRTUAL TABLE v USING vec0(e float[2]); INSERT INTO v(rowid, e) VALUES (1, '[1,0]'), (2, '[0,1]');").unwrap();
        let n = query(&c, "SELECT rowid FROM v WHERE e MATCH '[0.9,0.1]' ORDER BY distance LIMIT 1", &json!([]), "get").unwrap();
        assert_eq!(n["rowid"], 1);
        let b = query(&c, "SELECT ? x", &json!([{ "$b64": "AQID" }]), "get").unwrap();
        assert_eq!(b["x"]["$b64"], "AQID");
    }
}

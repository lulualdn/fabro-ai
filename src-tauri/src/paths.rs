//! Where Fabro keeps its data. Same folder as the Electron 0.2 (`<config>/Fabro`), so migration works in place.
//!   shared_dir(): the same for every account (engine, models, account list, machine settings).
//!   data_dir():   the open account's folder, or shared_dir() before an account is open.
use once_cell::sync::Lazy;
use parking_lot::RwLock;
use std::path::{Path, PathBuf};

static CURRENT: Lazy<RwLock<Option<PathBuf>>> = Lazy::new(|| RwLock::new(None));

pub fn shared_dir() -> PathBuf {
    if let Ok(d) = std::env::var("FABRO_DATA") { return PathBuf::from(d); }
    dirs::config_dir().unwrap_or_else(std::env::temp_dir).join("Fabro")
}
pub fn data_dir() -> PathBuf { CURRENT.read().clone().unwrap_or_else(shared_dir) }
pub fn set_data_dir(dir: Option<PathBuf>) { *CURRENT.write() = dir; }
pub fn output_dir() -> PathBuf {
    if let Some(o) = crate::places::output_dir() { return o; }
    dirs::document_dir().or_else(dirs::home_dir).unwrap_or_else(std::env::temp_dir).join("Fabro")
}
pub fn in_shared(p: &str) -> PathBuf { shared_dir().join(p) }

/// Normalise without touching the disk (the file may not exist yet): resolves `.` and `..`.
pub fn normalize(p: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for c in p.components() {
        match c {
            std::path::Component::ParentDir => { out.pop(); }
            std::path::Component::CurDir => {}
            other => out.push(other.as_os_str()),
        }
    }
    out
}

//! Signed auto-update (tauri-plugin-updater). The UI asks `update_check` at start; a found update downloads in
//! the background (`update://progress` events), then `update_install` restarts into it.
use parking_lot::Mutex;
use tauri::{AppHandle, Emitter};
use tauri_plugin_updater::UpdaterExt;

static READY: Mutex<Option<(tauri_plugin_updater::Update, Vec<u8>)>> = Mutex::new(None);

#[tauri::command]
pub async fn update_check(app: AppHandle) -> Result<serde_json::Value, String> {
    if cfg!(debug_assertions) { return Ok(serde_json::json!({ "available": false, "dev": true })); }
    let up = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())?;
    let Some(up) = up else { return Ok(serde_json::json!({ "available": false })) };
    let version = up.version.clone();
    let notes = up.body.clone();
    let app2 = app.clone();
    tauri::async_runtime::spawn(async move {
        let mut got: u64 = 0;
        let r = up.download(
            |chunk, total| { got += chunk as u64; let _ = app2.emit("update://progress", serde_json::json!({ "received": got, "total": total })); },
            || {},
        ).await;
        match r {
            Ok(bytes) => { *READY.lock() = Some((up, bytes)); let _ = app2.emit("update://ready", ()); }
            Err(e) => { let _ = app2.emit("update://error", e.to_string()); }
        }
    });
    Ok(serde_json::json!({ "available": true, "version": version, "notes": notes }))
}

#[tauri::command]
pub fn update_install(app: AppHandle) -> Result<(), String> {
    let Some((up, bytes)) = READY.lock().take() else { return Err("Aucune mise à jour prête".into()) };
    crate::host::proc::kill_all(); crate::engine::stop_all(); crate::db::close_all();
    up.install(bytes).map_err(|e| e.to_string())?;
    app.restart();
}

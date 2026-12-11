mod alt;
mod api;
mod oauth;
mod web;
mod tabby;
mod places;
mod relay;
mod searxng;
mod strata;
mod browse;
mod accounts;
mod db;
mod download;
mod engine;
mod migrate;
mod host;
mod paths;
mod sys;
mod update;

use tauri::http::{Response, StatusCode};

#[tauri::command]
fn host_token() -> String { host::TOKEN.clone() }

#[tauri::command]
fn boot_info() -> serde_json::Value {
    serde_json::json!({ "version": env!("CARGO_PKG_VERSION"), "platform": sys::platform(), "selftest": std::env::var("FABRO_SELFTEST").ok(),
        // Debug builds only: a UI script run after start (scripts/ui-shots.sh drives the real window with it).
        "uitest": if cfg!(debug_assertions) { std::env::var("FABRO_UI_TEST").ok().and_then(|p| std::fs::read_to_string(p).ok()) } else { None } })
}

#[tauri::command]
fn ui_shot(name: String) { use std::io::Write; println!("SHOT {name}"); let _ = std::io::stdout().flush(); }

#[tauri::command]
fn selftest_done(app: tauri::AppHandle, report: serde_json::Value) {
    let fails = report.as_array().map(|l| l.iter().filter(|r| r["ok"] != true).count()).unwrap_or(1);
    println!("SELFTEST {}", serde_json::to_string(&report).unwrap_or_default());
    app.exit(if fails == 0 { 0 } else { 1 });
}

pub fn run() {
    db::init_extensions();
    places::init();
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| { let _ = web::APP.set(app.handle().clone()); Ok(()) })
        .register_asynchronous_uri_scheme_protocol("fabro", |_ctx, req, responder| {
            // Off the main thread: a worker's sync XHR blocks only that worker.
            std::thread::spawn(move || {
                let cors = |b: tauri::http::response::Builder| b
                    .header("Access-Control-Allow-Origin", "*")
                    .header("Access-Control-Allow-Headers", "*")
                    .header("Access-Control-Allow-Methods", "POST, OPTIONS");
                if req.method() == "OPTIONS" {
                    return responder.respond(cors(Response::builder()).status(StatusCode::NO_CONTENT).body(Vec::new()).unwrap());
                }
                let out = host::dispatch(req.body());
                let body = serde_json::to_vec(&out).unwrap_or_default();
                responder.respond(cors(Response::builder()).header("Content-Type", "application/json").body(body).unwrap());
            });
        })
        .invoke_handler(tauri::generate_handler![host_token, boot_info, selftest_done, ui_shot, update::update_check, update::update_install, browse::browse_open, browse::open_external, web::web_bounds, web::web_nav, web::web_go, places::pick_folder])
        .build(tauri::generate_context!())
        .expect("error while building Fabro")
        .run(|_app, ev| {
            if let tauri::RunEvent::Exit = ev { host::proc::kill_all(); searxng::stop(); tabby::stop(); engine::stop_all(); db::close_all(); }
        });
}

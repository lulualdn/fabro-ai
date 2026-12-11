//! Navigateur intégré : un lien d'une réponse s'ouvre dans une fenêtre Fabro avec une barre en haut
//! (Réduire, Ouvrir dans ton navigateur, Fermer). The site never gets access to Fabro's IPC: the bar's
//! buttons navigate to https://fabro.invalid/act/<action>, which on_navigation intercepts here.
use std::sync::atomic::{AtomicU32, Ordering};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

static N: AtomicU32 = AtomicU32::new(0);

fn checked(url: &str) -> Result<url::Url, String> {
    let u = url::Url::parse(url).map_err(|e| e.to_string())?;
    if u.scheme() != "http" && u.scheme() != "https" { return Err("adresse non web".into()); }
    Ok(u)
}

/// Opens in the computer's default browser.
#[tauri::command]
pub fn open_external(url: String) -> Result<(), String> {
    let u = checked(&url)?;
    let s = u.as_str();
    #[cfg(target_os = "windows")]
    { use std::os::windows::process::CommandExt; std::process::Command::new("rundll32").args(["url.dll,FileProtocolHandler", s]).creation_flags(0x0800_0000).spawn().map_err(|e| e.to_string())?; }
    #[cfg(target_os = "macos")]
    { std::process::Command::new("open").arg(s).spawn().map_err(|e| e.to_string())?; }
    #[cfg(all(unix, not(target_os = "macos")))]
    { std::process::Command::new("xdg-open").arg(s).spawn().map_err(|e| e.to_string())?; }
    Ok(())
}

const BAR: &str = r#"(function(){if(window.top!==window||document.getElementById('__fabro_bar'))return;
function go(a){location.href='https://fabro.invalid/act/'+a+'?u='+encodeURIComponent(location.href);}
function mk(){if(!document.body){return setTimeout(mk,30);}var b=document.createElement('div');b.id='__fabro_bar';
b.attachShadow({mode:'open'}).innerHTML='<style>:host{all:initial;position:fixed;z-index:2147483647;top:0;left:0;right:0;height:34px;display:flex;align-items:center;gap:6px;padding:0 8px;background:#efece5;border-bottom:1px solid #d2cdc1;font:13px -apple-system,"Segoe UI",sans-serif;color:#211f1b;box-sizing:border-box}'+
'b{font-weight:600;color:#bf5b30}span{flex:1;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;color:#6c675e}button{all:unset;cursor:pointer;padding:4px 10px;border-radius:6px;border:1px solid #d2cdc1;background:#fffefb;font-size:12px}button:hover{background:#f3f0e9}</style>'+
'<b>Fabro</b><span></span><button data-a="min">Réduire</button><button data-a="ext">Ouvrir dans mon navigateur</button><button data-a="close">Fermer</button>';
var r=b.shadowRoot;r.querySelector('span').textContent=location.host+location.pathname;
r.addEventListener('click',function(e){var t=e.target.closest('button');if(t)go(t.dataset.a);});
document.documentElement.appendChild(b);document.documentElement.style.setProperty('margin-top','34px','important');}
mk();})();"#;

#[tauri::command]
pub fn browse_open(app: AppHandle, url: String, title: Option<String>) -> Result<(), String> {
    let u = checked(&url)?;
    let label = format!("web{}", N.fetch_add(1, Ordering::Relaxed));
    let app2 = app.clone();
    let lbl = label.clone();
    WebviewWindowBuilder::new(&app, &label, WebviewUrl::External(u))
        .title(title.unwrap_or_else(|| "Fabro — navigateur".into()))
        .inner_size(1100.0, 760.0)
        .initialization_script(BAR)
        .on_navigation(move |nav| {
            if nav.host_str() != Some("fabro.invalid") { return true; }
            let act = nav.path().trim_start_matches("/act/").to_string();
            let page = nav.query_pairs().find(|(k, _)| k == "u").map(|(_, v)| v.to_string()).unwrap_or_default();
            if let Some(w) = app2.get_webview_window(&lbl) {
                match act.as_str() {
                    "min" => { let _ = w.minimize(); }
                    "ext" => { let _ = open_external(page); }
                    "close" => { let _ = w.close(); }
                    _ => {}
                }
            }
            false
        })
        .build()
        .map_err(|e| e.to_string())?;
    Ok(())
}

//! Navigateur de l'IA : une vue web enfant de la fenêtre principale, posée sur le panneau de droite de l'interface.
//! L'agent l'ouvre, la lit, clique et remplit (host ops `web.*`) ; l'interface la place (commande `web_bounds`).
//! Le site n'a jamais accès à l'IPC de Fabro : on lit la page avec eval_with_callback, rien n'est exposé à la page.
use once_cell::sync::OnceCell;
use serde_json::{json, Value};
use std::sync::{mpsc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, WebviewBuilder, WebviewUrl};

pub static APP: OnceCell<AppHandle> = OnceCell::new();
const LABEL: &str = "agentweb";
static BOUNDS: Mutex<(f64, f64, f64, f64, bool)> = Mutex::new((0.0, 0.0, 0.0, 0.0, false));

fn app() -> Result<&'static AppHandle, String> { APP.get().ok_or_else(|| "fenêtre pas prête".to_string()) }

fn checked(url: &str) -> Result<url::Url, String> {
    let u = url::Url::parse(url).map_err(|e| e.to_string())?;
    if u.scheme() != "http" && u.scheme() != "https" { return Err("adresse non web (http ou https seulement)".into()); }
    Ok(u)
}

/// Ferme les bandeaux de cookies courants (refus si possible), sans rien envoyer d'autre.
const CONSENT: &str = r#"(function(){var t=['Tout refuser','Refuser','Continuer sans accepter','Reject all','Decline','Only necessary','Necessary only','Accept all','Tout accepter','J\'accepte','Accepter'];
setTimeout(function(){var b=[].slice.call(document.querySelectorAll('button,a[role=button],[role=button]'));for(var i=0;i<t.length;i++){var x=b.find(function(e){return (e.innerText||'').trim().toLowerCase()===t[i].toLowerCase();});if(x){x.click();return;}}},900);})();"#;

fn view() -> Result<tauri::Webview, String> {
    let a = app()?;
    if let Some(w) = a.get_webview(LABEL) { return Ok(w); }
    let win = a.get_window("main").ok_or("fenêtre principale introuvable")?;
    let a2 = a.clone();
    let b = WebviewBuilder::new(LABEL, WebviewUrl::External("about:blank".parse().unwrap()))
        .initialization_script(CONSENT)
        .on_page_load(move |w, p| {
            let _ = a2.emit("web:state", json!({ "url": p.url().as_str(), "loading": matches!(p.event(), tauri::webview::PageLoadEvent::Started), "title": w.url().map(|u| u.host_str().unwrap_or("").to_string()).unwrap_or_default() }));
        })
        .on_navigation(|u| u.scheme() == "http" || u.scheme() == "https" || u.as_str() == "about:blank");
    let (x, y, w, h, show) = *BOUNDS.lock().unwrap();
    let wv = win.add_child(b, LogicalPosition::new(x, y), LogicalSize::new(w.max(1.0), h.max(1.0))).map_err(|e| e.to_string())?;
    if !show { let _ = wv.hide(); }
    Ok(wv)
}

/// Placée par l'interface : la zone du panneau de droite (coordonnées logiques), ou cachée.
#[tauri::command]
pub fn web_bounds(x: f64, y: f64, w: f64, h: f64, show: bool) -> Result<(), String> {
    *BOUNDS.lock().unwrap() = (x, y, w, h, show);
    let Some(wv) = app()?.get_webview(LABEL) else { return Ok(()) };
    let _ = wv.set_position(LogicalPosition::new(x, y));
    let _ = wv.set_size(LogicalSize::new(w.max(1.0), h.max(1.0)));
    if show { let _ = wv.show(); } else { let _ = wv.hide(); }
    Ok(())
}

#[tauri::command]
pub fn web_nav(url: String) -> Result<(), String> { open(&url) }

#[tauri::command]
pub fn web_go(dir: String) -> Result<(), String> {
    let wv = view()?;
    let js = match dir.as_str() { "back" => "history.back()", "forward" => "history.forward()", _ => "location.reload()" };
    wv.eval(js).map_err(|e| e.to_string())
}

fn open(url: &str) -> Result<(), String> {
    let u = checked(url)?;
    let wv = view()?;
    wv.navigate(u.clone()).map_err(|e| e.to_string())?;
    let _ = app()?.emit("web:open", json!({ "url": u.as_str() }));
    Ok(())
}

/// Évalue un script dans la page et attend son résultat (JSON). Hors du fil principal (les host ops tournent sur un fil à part).
fn eval(js: &str, ms: u64) -> Result<Value, String> {
    let wv = view()?;
    let (tx, rx) = mpsc::channel::<String>();
    let wrapped = format!("(function(){{try{{return JSON.stringify((function(){{{js}}})());}}catch(e){{return JSON.stringify({{__err:String(e)}});}}}})()");
    wv.eval_with_callback(wrapped, move |s| { let _ = tx.send(s); }).map_err(|e| e.to_string())?;
    let raw = rx.recv_timeout(Duration::from_millis(ms)).map_err(|_| "la page ne répond pas".to_string())?;
    // Le résultat est une chaîne JSON sérialisée une fois de plus par le moteur web.
    let first: Value = serde_json::from_str(&raw).unwrap_or(Value::String(raw.clone()));
    let v = match first { Value::String(s) => serde_json::from_str(&s).unwrap_or(Value::String(s)), v => v };
    if let Some(e) = v.get("__err").and_then(|e| e.as_str()) { return Err(e.to_string()); }
    Ok(v)
}

/// Attend la fin du chargement (readyState complete), au plus `ms`.
fn settle(ms: u64) {
    let until = std::time::Instant::now() + Duration::from_millis(ms);
    std::thread::sleep(Duration::from_millis(400));
    while std::time::Instant::now() < until {
        if let Ok(v) = eval("return document.readyState + '|' + location.href", 1500) {
            if v.as_str().map(|s| s.starts_with("complete") && !s.ends_with("about:blank")).unwrap_or(false) { std::thread::sleep(Duration::from_millis(500)); return; }
        }
        std::thread::sleep(Duration::from_millis(300));
    }
}

/// Lecture pour l'IA : adresse, titre, texte principal, et les éléments utilisables numérotés (data-fid).
const READ: &str = r#"var n=0,els=[];document.querySelectorAll('[data-fid]').forEach(function(e){e.removeAttribute('data-fid');});
document.querySelectorAll('a[href],button,input:not([type=hidden]),textarea,select,[role=button],[role=link],[role=tab],[contenteditable=true]').forEach(function(e){
 if(els.length>=150)return;var r=e.getBoundingClientRect(),s=getComputedStyle(e);if(r.width<2||r.height<2||s.visibility==='hidden'||s.display==='none')return;
 var id=++n;e.setAttribute('data-fid',id);var t=(e.innerText||e.value||e.placeholder||e.getAttribute('aria-label')||e.title||e.name||'').replace(/\s+/g,' ').trim().slice(0,70);
 var o={id:id,tag:e.tagName.toLowerCase()};if(e.type&&e.tagName!=='BUTTON')o.type=e.type;if(t)o.text=t;if(e.href&&e.tagName==='A')o.href=e.href.slice(0,120);els.push(o);});
var m=document.querySelector('main,article,[role=main]')||document.body;
return {url:location.href,title:document.title,text:(m.innerText||'').replace(/\n{3,}/g,'\n\n').slice(0,MAX),elements:els,scroll:Math.round(scrollY),height:document.documentElement.scrollHeight};"#;

fn read(max: u64) -> Result<Value, String> { eval(&READ.replace("MAX", &max.to_string()), 8000) }

pub fn call(op: &str, a: &Value) -> Result<Value, String> {
    let max = a["max"].as_u64().unwrap_or(12000).clamp(1000, 40000);
    match op {
        "open" => {
            open(a["url"].as_str().ok_or("url manquante")?)?;
            settle(15000);
            read(max)
        }
        "read" => read(max),
        "click" => {
            let id = a["id"].as_u64().ok_or("id manquant")?;
            let r = eval(&format!("var e=document.querySelector('[data-fid=\"{id}\"]');if(!e)return {{ok:false,error:'élément {id} introuvable, relis la page'}};e.scrollIntoView({{block:'center'}});e.click();return {{ok:true}};"), 5000)?;
            if r["ok"] == json!(false) { return Err(r["error"].as_str().unwrap_or("échec").into()); }
            settle(8000);
            read(max)
        }
        "type" => {
            let id = a["id"].as_u64().ok_or("id manquant")?;
            let text = serde_json::to_string(a["text"].as_str().unwrap_or("")).map_err(|e| e.to_string())?;
            let submit = a["submit"].as_bool().unwrap_or(false);
            let r = eval(&format!(r#"var e=document.querySelector('[data-fid="{id}"]');if(!e)return {{ok:false,error:'élément {id} introuvable'}};e.focus();
var p=e.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,d=Object.getOwnPropertyDescriptor(p,'value');
if(e.isContentEditable)e.innerText={text};else if(d&&d.set)d.set.call(e,{text});else e.value={text};
e.dispatchEvent(new Event('input',{{bubbles:true}}));e.dispatchEvent(new Event('change',{{bubbles:true}}));
if({submit}){{if(e.form){{e.form.requestSubmit?e.form.requestSubmit():e.form.submit();}}else{{e.dispatchEvent(new KeyboardEvent('keydown',{{key:'Enter',bubbles:true}}));}}}}return {{ok:true}};"#), 5000)?;
            if r["ok"] == json!(false) { return Err(r["error"].as_str().unwrap_or("échec").into()); }
            if submit { settle(10000); }
            read(max)
        }
        "scroll" => {
            let dy = a["dy"].as_i64().unwrap_or(700);
            eval(&format!("scrollBy(0,{dy});return true;"), 3000)?;
            std::thread::sleep(Duration::from_millis(300));
            read(max)
        }
        "back" => { eval("history.back();return true;", 3000)?; settle(8000); read(max) }
        "find" => {
            let q = serde_json::to_string(a["text"].as_str().unwrap_or("")).map_err(|e| e.to_string())?;
            eval(&format!("var q={q}.toLowerCase(),t=(document.body.innerText||''),l=t.toLowerCase(),out=[],i=0;while(out.length<8&&(i=l.indexOf(q,i))>=0){{out.push(t.slice(Math.max(0,i-160),i+240).replace(/\\s+/g,' '));i+=q.length;}}return out;"), 5000)
        }
        "state" => Ok(json!({ "open": app()?.get_webview(LABEL).is_some() })),
        "close" => { if let Some(w) = app()?.get_webview(LABEL) { let _ = w.close(); } let _ = app()?.emit("web:closed", json!({})); Ok(json!(true)) }
        _ => Err(format!("unknown web op {op}")),
    }
}

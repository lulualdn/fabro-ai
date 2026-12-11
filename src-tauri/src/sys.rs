//! Hardware detection (port of src/main/system.js): picks the engine build and the recommended model.
use crate::paths;
use once_cell::sync::OnceCell;
use serde_json::{json, Value};
use std::process::Command;
use std::time::Duration;

fn run(cmd: &str, args: &[&str]) -> Option<String> {
    let mut c = Command::new(cmd);
    c.args(args);
    #[cfg(windows)] { use std::os::windows::process::CommandExt; c.creation_flags(0x0800_0000); }
    let out = c.output().ok()?;
    if !out.status.success() { return None; }
    Some(String::from_utf8_lossy(&out.stdout).into_owned())
}

pub fn vendor_of(name: &str) -> &'static str {
    let n = name.to_lowercase();
    let has = |re: &[&str]| re.iter().any(|w| n.contains(w));
    if has(&["nvidia", "geforce", "rtx", "gtx", "quadro", "tesla"]) { "nvidia" }
    else if has(&["amd", "radeon"]) { "amd" }
    else if has(&["intel", "arc", "iris", "uhd"]) { "intel" }
    else if has(&["apple"]) { "apple" }
    else { "other" }
}

fn detect_gpus() -> Vec<Value> {
    let mut gpus = vec![];
    if let Some(smi) = run("nvidia-smi", &["--query-gpu=name,memory.total", "--format=csv,noheader,nounits"]) {
        for line in smi.lines() {
            let mut it = line.split(',').map(str::trim);
            if let (Some(name), Some(mem)) = (it.next(), it.next()) {
                if name.is_empty() { continue; }
                let gb = mem.parse::<f64>().unwrap_or(0.0) / 1024.0;
                gpus.push(json!({ "name": name, "vendor": "nvidia", "vramGB": (gb * 10.0).round() / 10.0 }));
            }
        }
    }
    if cfg!(target_os = "macos") {
        if let Some(out) = run("system_profiler", &["SPDisplaysDataType", "-json"]) {
            if let Ok(v) = serde_json::from_str::<Value>(&out) {
                for g in v["SPDisplaysDataType"].as_array().cloned().unwrap_or_default() {
                    let name = g["sppci_model"].as_str().or(g["_name"].as_str()).unwrap_or("GPU").to_string();
                    let vd = match vendor_of(&name) { "other" => "apple", v => v };
                    gpus.push(json!({ "name": name, "vendor": vd, "vramGB": null }));
                }
            }
        }
    } else if cfg!(windows) && gpus.is_empty() {
        if let Some(out) = run("powershell", &["-NoProfile", "-Command",
            "Get-CimInstance Win32_VideoController | Select-Object Name,AdapterRAM | ConvertTo-Json -Compress"]) {
            let v: Value = serde_json::from_str(&out).unwrap_or(Value::Null);
            let list = if v.is_array() { v.as_array().cloned().unwrap() } else { vec![v] };
            for g in list {
                let Some(name) = g["Name"].as_str() else { continue };
                let l = name.to_lowercase();
                if l.contains("basic display") || l.contains("remote") { continue; }
                // AdapterRAM is capped at 4 GB by WMI: a lower bound.
                let vram = g["AdapterRAM"].as_f64().map(|b| ((b / 1073741824.0) * 10.0).round() / 10.0);
                gpus.push(json!({ "name": name, "vendor": vendor_of(name), "vramGB": vram }));
            }
        }
    } else if cfg!(target_os = "linux") && gpus.is_empty() {
        if let Some(out) = run("sh", &["-c", "lspci 2>/dev/null | grep -Ei 'vga|3d|display'"]) {
            for line in out.lines().filter(|l| !l.is_empty()) {
                let name = line.split_once(": ").map(|x| x.1).unwrap_or(line);
                gpus.push(json!({ "name": name, "vendor": vendor_of(name), "vramGB": null }));
            }
        }
    }
    gpus
}

/// Pure: raw counts → topology the governor uses (same rules as system.js shapeTopology).
pub fn shape_topology(logical: usize, physical: Option<usize>, perf: Option<usize>, eff: usize, model: &str, platform: &str) -> Value {
    let logical = logical.max(1);
    let physical = physical.unwrap_or(if logical > 4 { (logical as f64 / 2.0).round() as usize } else { logical });
    let (mut p, mut e) = (perf, eff);
    if p.is_none() && platform == "win32" && model.to_lowercase().contains("intel") {
        let ultra = model.contains("Core(TM) Ultra");
        let gen12 = model.split(|c: char| !c.is_ascii_digit()).any(|w| (w.len() == 4 || w.len() == 5) && (w.starts_with("12") || w.starts_with("13") || w.starts_with("14")));
        let pp = logical as i64 - physical as i64; let ee = physical as i64 - pp;
        if pp > 0 && ee > 0 && (gen12 || ultra) { p = Some(pp as usize); e = ee as usize; }
        else if logical == physical && ultra && physical >= 8 { let x = 4.max((physical as f64 * 0.35).round() as usize); p = Some(x); e = physical - x; }
    }
    let p = match p { Some(v) => v, None => { e = 0; physical } };
    json!({ "logical": logical, "physical": physical, "perf": p, "eff": e, "smt": logical > physical, "hybrid": e > 0 })
}

fn parse_list(s: &str) -> usize {
    s.trim().split(',').filter(|x| !x.is_empty()).map(|r| match r.split_once('-') {
        Some((a, b)) => b.parse::<usize>().unwrap_or(0).saturating_sub(a.parse().unwrap_or(0)) + 1,
        None => 1,
    }).sum()
}

fn topology(logical: usize, model: &str) -> Value {
    let platform = platform();
    let (mut physical, mut perf, mut eff) = (None, None, 0usize);
    if cfg!(target_os = "linux") {
        let mut sib = std::collections::HashSet::new();
        for i in 0..logical {
            match std::fs::read_to_string(format!("/sys/devices/system/cpu/cpu{i}/topology/thread_siblings_list")) {
                Ok(t) => { sib.insert(t.trim().to_string()); }
                Err(_) => break,
            }
        }
        if !sib.is_empty() { physical = Some(sib.len()); }
        if let (Ok(core), Ok(atom)) = (std::fs::read_to_string("/sys/devices/cpu_core/cpus"), std::fs::read_to_string("/sys/devices/cpu_atom/cpus")) {
            let (pl, el) = (parse_list(&core), parse_list(&atom));
            eff = el;
            perf = Some(match physical { Some(ph) => 1.max(ph.saturating_sub(el)), None => 1.max((pl as f64 / 2.0).round() as usize) });
        }
    } else if cfg!(target_os = "macos") {
        if let Some(o) = run("sysctl", &["-n", "hw.physicalcpu", "hw.perflevel0.physicalcpu", "hw.perflevel1.physicalcpu"]) {
            let v: Vec<usize> = o.split_whitespace().map(|x| x.parse().unwrap_or(0)).collect();
            if v.first().copied().unwrap_or(0) > 0 {
                physical = Some(v[0]);
                perf = v.get(1).copied().filter(|x| *x > 0);
                eff = v.get(2).copied().unwrap_or(0);
            }
        }
    } else {
        physical = sysinfo::System::physical_core_count();
    }
    shape_topology(logical, physical, perf, eff, model, platform)
}

pub fn platform() -> &'static str {
    if cfg!(windows) { "win32" } else if cfg!(target_os = "macos") { "darwin" } else { "linux" }
}
pub fn arch() -> &'static str { if cfg!(target_arch = "aarch64") { "arm64" } else { "x64" } }

static SPECS: OnceCell<Value> = OnceCell::new();

pub fn specs() -> &'static Value {
    SPECS.get_or_init(|| {
        let mut sys = sysinfo::System::new();
        sys.refresh_memory();
        sys.refresh_cpu_list(sysinfo::CpuRefreshKind::nothing());
        let threads = sys.cpus().len().max(1);
        let model = sys.cpus().first().map(|c| c.brand().trim().to_string()).filter(|s| !s.is_empty()).unwrap_or("CPU".into());
        let ram_gb = ((sys.total_memory() as f64 / 1073741824.0) * 10.0).round() / 10.0;
        let topo = std::thread::scope(|s| {
            let t = s.spawn(|| topology(threads, &model));
            let g = detect_gpus();
            (t.join().unwrap_or(Value::Null), g)
        });
        let (topo, gpus) = topo;
        let apple_silicon = platform() == "darwin" && arch() == "arm64";
        const MIN_VRAM: f64 = 2.5;
        let vram = |g: &Value| g["vramGB"].as_f64();
        let nvidia = gpus.iter().filter(|g| g["vendor"] == "nvidia").max_by(|a, b| vram(a).unwrap_or(0.0).total_cmp(&vram(b).unwrap_or(0.0)));
        let dedicated = gpus.iter().find(|g| {
            let v = g["vendor"].as_str().unwrap_or("");
            let arc = g["name"].as_str().unwrap_or("").to_lowercase().contains("arc");
            (v == "amd" || (v == "intel" && arc)) && vram(g).map(|x| x >= MIN_VRAM).unwrap_or(true)
        });
        let mut accel = "cpu";
        if apple_silicon { accel = "metal"; }
        else if nvidia.and_then(vram).unwrap_or(0.0) >= MIN_VRAM { accel = "cuda"; }
        else if dedicated.is_some() { accel = "vulkan"; }
        let gpu_note = if accel == "cpu" && !gpus.is_empty() && !apple_silicon { "gpu-too-small" } else { "" };
        let gpu_budget = match accel {
            "metal" => ram_gb * 0.7,
            "cuda" => nvidia.and_then(vram).unwrap_or(0.0) * 0.92,
            "vulkan" => dedicated.and_then(vram).unwrap_or(4.0) * 0.85,
            _ => 0.0,
        };
        let r1 = |x: f64| (x * 10.0).round() / 10.0;
        json!({
            "platform": platform(), "arch": arch(),
            "os": format!("{} {}", sysinfo::System::name().unwrap_or_default(), sysinfo::System::os_version().unwrap_or_default()),
            "cpu": { "model": model, "threads": threads, "physical": topo["physical"], "perf": topo["perf"], "eff": topo["eff"], "hybrid": topo["hybrid"] },
            "ramGB": ram_gb, "gpus": gpus, "accel": accel, "gpuNote": gpu_note, "unified": apple_silicon,
            "gpuBudgetGB": r1(gpu_budget), "ramBudgetGB": r1(if apple_silicon { 0.0 } else { ram_gb * 0.6 }),
            "lowPower": (!apple_silicon && accel == "cpu" && (ram_gb < 12.0 || threads < 8)) || ram_gb < 6.0,
        })
    })
}

pub fn available_ram_gb() -> f64 {
    let mut s = sysinfo::System::new();
    s.refresh_memory();
    ((s.available_memory() as f64 / 1073741824.0) * 10.0).round() / 10.0
}

/// Sequential read/write speed of the disk that holds the models (MB/s). ~1-3 s.
pub fn disk_bench(dir: &std::path::Path) -> Value {
    use std::io::{Read, Write};
    let _ = std::fs::create_dir_all(dir);
    let f = dir.join(".fabro-disk-bench");
    let size: usize = 256 << 20;
    let chunk = vec![0x5au8; 8 << 20];
    let t = std::time::Instant::now();
    let w = (|| -> std::io::Result<()> {
        let mut fh = std::fs::File::create(&f)?;
        let mut n = 0; while n < size { fh.write_all(&chunk)?; n += chunk.len(); if t.elapsed() > Duration::from_secs(6) { break; } }
        fh.sync_all()
    })();
    let wsecs = t.elapsed().as_secs_f64();
    let written = std::fs::metadata(&f).map(|m| m.len() as f64).unwrap_or(0.0);
    let t2 = std::time::Instant::now();
    let mut buf = vec![0u8; 8 << 20];
    let mut read = 0f64;
    if let Ok(mut fh) = std::fs::File::open(&f) { while let Ok(n) = fh.read(&mut buf) { if n == 0 { break; } read += n as f64; } }
    let rsecs = t2.elapsed().as_secs_f64().max(1e-3);
    let _ = std::fs::remove_file(&f);
    let mb = 1048576.0;
    // The read right after the write is mostly cached: the write speed is the honest number for "SSD or not".
    let write_mbs = if w.is_ok() { written / mb / wsecs.max(1e-3) } else { 0.0 };
    json!({ "writeMBs": write_mbs.round(), "readMBs": (read / mb / rsecs).round(), "slow": write_mbs < 150.0 })
}

/// Finds a program: PATH, then the extra folders given (relative ones are under the home folder). Existence only.
fn which(a: &Value) -> Value {
    let names: Vec<String> = a["names"].as_array().map(|l| l.iter().filter_map(|v| v.as_str().map(String::from)).collect()).unwrap_or_default();
    let home = dirs::home_dir().unwrap_or_default();
    let mut ds: Vec<std::path::PathBuf> = std::env::var_os("PATH").map(|p| std::env::split_paths(&p).collect()).unwrap_or_default();
    for d in a["dirs"].as_array().into_iter().flatten().filter_map(|v| v.as_str()) {
        let d = d.replace("%LOCALAPPDATA%", &std::env::var("LOCALAPPDATA").unwrap_or_default());
        let p = std::path::PathBuf::from(&d);
        ds.push(if p.is_absolute() { p } else { home.join(p) });
    }
    for d in ds { for n in &names { let f = d.join(n); if f.is_file() { return json!(f); } } }
    Value::Null
}

pub fn call(f: &str, a: &Value) -> Result<Value, String> {
    match f {
        "which" => Ok(which(a)),
        "openUrl" => { crate::browse::open_external(a["url"].as_str().unwrap_or("").to_string())?; Ok(json!(true)) }
        "paths" => Ok(json!({
            "account": crate::accounts::current_id(),
            "shared": paths::shared_dir(), "data": paths::data_dir(), "output": paths::output_dir(),
            "home": dirs::home_dir(), "temp": std::env::temp_dir().join("fabro"),
            "platform": platform(), "arch": arch(), "sep": std::path::MAIN_SEPARATOR.to_string(),
        })),
        "specs" => Ok(specs().clone()),
        "ramAvailable" => Ok(json!(available_ram_gb())),
        "diskBench" => Ok(disk_bench(&a["dir"].as_str().map(Into::into).unwrap_or(paths::in_shared("models")))),
        "env" => Ok(json!(std::env::var(a["name"].as_str().unwrap_or("")).ok())),
        _ => Err(format!("unknown sys op {f}")),
    }
}

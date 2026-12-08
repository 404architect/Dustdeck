//! Monitor layouts: which monitors are on, where they sit, which one is the main one, and their
//! resolution and refresh rate, saved under a name and put back. This is Windows' own display
//! configuration (what Settings > Display changes). A change that leaves the screens dark must
//! not stick: unless it is kept (on the tablet) within 15 s, the layout from before comes back.

use crate::util::Res;
use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;
use serde_json::{json, Value};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use windows::Win32::Devices::Display::{
    DisplayConfigGetDeviceInfo, GetDisplayConfigBufferSizes, QueryDisplayConfig, SetDisplayConfig, DISPLAYCONFIG_DEVICE_INFO_GET_TARGET_NAME,
    DISPLAYCONFIG_MODE_INFO, DISPLAYCONFIG_MODE_INFO_TYPE_SOURCE, DISPLAYCONFIG_PATH_INFO, DISPLAYCONFIG_TARGET_DEVICE_NAME, QDC_ALL_PATHS,
    QDC_ONLY_ACTIVE_PATHS, QUERY_DISPLAY_CONFIG_FLAGS, SDC_ALLOW_CHANGES, SDC_APPLY, SDC_SAVE_TO_DATABASE, SDC_USE_SUPPLIED_DISPLAY_CONFIG,
};
use windows::Win32::Foundation::{ERROR_INSUFFICIENT_BUFFER, ERROR_SUCCESS, LUID};

/// How long a new layout waits to be kept before it is undone.
pub const KEEP_SECS: u64 = 15;

#[derive(Clone)]
struct Config {
    paths: Vec<DISPLAYCONFIG_PATH_INFO>,
    modes: Vec<DISPLAYCONFIG_MODE_INFO>,
}

/// A layout just put in place, and the one to go back to if it isn't kept.
struct Pending {
    until: Instant,
    before: Config,
}

static PENDING: Mutex<Option<Pending>> = Mutex::new(None);
static GENERATION: AtomicU64 = AtomicU64::new(0);

fn query(flags: QUERY_DISPLAY_CONFIG_FLAGS) -> Res<Config> {
    // the layout can change between asking for the sizes and reading it: then ask again
    for _ in 0..3 {
        let (mut np, mut nm) = (0u32, 0u32);
        let e = unsafe { GetDisplayConfigBufferSizes(flags, &mut np, &mut nm) };
        if e != ERROR_SUCCESS {
            return Err(crate::tr!("모니터 구성을 읽지 못했어요 ({})", "Couldn't read the monitor layout ({})", e.0));
        }
        let mut paths = vec![DISPLAYCONFIG_PATH_INFO::default(); np as usize];
        let mut modes = vec![DISPLAYCONFIG_MODE_INFO::default(); nm as usize];
        let e = unsafe { QueryDisplayConfig(flags, &mut np, paths.as_mut_ptr(), &mut nm, modes.as_mut_ptr(), None) };
        if e == ERROR_INSUFFICIENT_BUFFER {
            continue;
        }
        if e != ERROR_SUCCESS {
            return Err(crate::tr!("모니터 구성을 읽지 못했어요 ({})", "Couldn't read the monitor layout ({})", e.0));
        }
        paths.truncate(np as usize);
        modes.truncate(nm as usize);
        return Ok(Config { paths, modes });
    }
    Err(crate::tr!("모니터 구성이 계속 바뀌고 있어요", "The monitor layout keeps changing"))
}

fn set(c: &Config) -> Res<()> {
    let r = unsafe {
        SetDisplayConfig(
            Some(&c.paths),
            Some(&c.modes),
            SDC_APPLY | SDC_USE_SUPPLIED_DISPLAY_CONFIG | SDC_ALLOW_CHANGES | SDC_SAVE_TO_DATABASE,
        )
    };
    if r != 0 {
        return Err(crate::tr!(
            "모니터 구성을 바꾸지 못했어요 ({r}). 저장할 때 있던 모니터가 모두 연결돼 있는지 확인하세요",
            "Couldn't change the monitor layout ({r}). Check that the monitors it had are all connected"
        ));
    }
    Ok(())
}

// The structs are plain data: kept in deck.json as their bytes, in base64.
fn to_b64<T: Copy>(v: &[T]) -> String {
    let bytes = unsafe { std::slice::from_raw_parts(v.as_ptr() as *const u8, std::mem::size_of_val(v)) };
    B64.encode(bytes)
}

fn from_b64<T: Copy + Default>(s: &str) -> Option<Vec<T>> {
    let bytes = B64.decode(s).ok()?;
    let n = std::mem::size_of::<T>();
    if bytes.is_empty() || bytes.len() % n != 0 {
        return None;
    }
    let mut v = vec![T::default(); bytes.len() / n];
    unsafe { std::ptr::copy_nonoverlapping(bytes.as_ptr(), v.as_mut_ptr() as *mut u8, bytes.len()) };
    Some(v)
}

fn luid_key(l: LUID) -> (u32, i32) {
    (l.LowPart, l.HighPart)
}

/// The monitor's own name ("DELL U2720Q"), from its EDID.
fn target_name(adapter: LUID, id: u32) -> String {
    let mut n = DISPLAYCONFIG_TARGET_DEVICE_NAME::default();
    n.header.r#type = DISPLAYCONFIG_DEVICE_INFO_GET_TARGET_NAME;
    n.header.size = std::mem::size_of::<DISPLAYCONFIG_TARGET_DEVICE_NAME>() as u32;
    n.header.adapterId = adapter;
    n.header.id = id;
    if unsafe { DisplayConfigGetDeviceInfo(&mut n.header) } != 0 {
        return String::new();
    }
    let end = n.monitorFriendlyDeviceName.iter().position(|&c| c == 0).unwrap_or(64);
    String::from_utf16_lossy(&n.monitorFriendlyDeviceName[..end])
}

/// What a layout holds, for people: [{name, width, height, hz, x, y, main}], left to right.
fn describe(c: &Config) -> Vec<Value> {
    let mut list: Vec<Value> = c
        .paths
        .iter()
        .filter(|p| p.flags & 1 != 0) // DISPLAYCONFIG_PATH_ACTIVE
        .map(|p| {
            let idx = unsafe { p.sourceInfo.Anonymous.modeInfoIdx } as usize;
            let (mut w, mut h, mut x, mut y) = (0u32, 0u32, 0i32, 0i32);
            if let Some(m) = c.modes.get(idx).filter(|m| m.infoType == DISPLAYCONFIG_MODE_INFO_TYPE_SOURCE) {
                let s = unsafe { m.Anonymous.sourceMode };
                (w, h, x, y) = (s.width, s.height, s.position.x, s.position.y);
            }
            let r = p.targetInfo.refreshRate;
            let hz = if r.Denominator > 0 { (r.Numerator as f64 / r.Denominator as f64).round() as u32 } else { 0 };
            let name = target_name(p.targetInfo.adapterId, p.targetInfo.id);
            json!({"name": if name.is_empty() { crate::tr!("모니터", "Monitor") } else { name },
                   "width": w, "height": h, "hz": hz, "x": x, "y": y, "main": x == 0 && y == 0})
        })
        .collect();
    list.sort_by_key(|m| (m["x"].as_i64().unwrap_or(0), m["y"].as_i64().unwrap_or(0)));
    list
}

/// The monitor layout as it is now, to save: {paths, modes, monitors}.
pub fn capture() -> Res<Value> {
    let c = query(QDC_ONLY_ACTIVE_PATHS)?;
    Ok(json!({"paths": to_b64(&c.paths), "modes": to_b64(&c.modes), "monitors": describe(&c)}))
}

/// A graphics card's id (LUID) changes with every restart: point a saved layout at today's ids,
/// matching its monitors by their connector (target id) and output (source id).
fn remap(saved: &mut Config) -> Res<()> {
    let now = query(QDC_ALL_PATHS)?;
    let mut map = std::collections::HashMap::new();
    for p in &saved.paths {
        let found = now
            .paths
            .iter()
            .find(|c| c.targetInfo.id == p.targetInfo.id && c.sourceInfo.id == p.sourceInfo.id)
            .or_else(|| now.paths.iter().find(|c| c.targetInfo.id == p.targetInfo.id));
        if let Some(c) = found {
            map.insert(luid_key(p.targetInfo.adapterId), c.targetInfo.adapterId);
            map.insert(luid_key(p.sourceInfo.adapterId), c.sourceInfo.adapterId);
        }
    }
    let fix = |l: &mut LUID| {
        if let Some(n) = map.get(&luid_key(*l)) {
            *l = *n;
        }
    };
    for p in &mut saved.paths {
        fix(&mut p.sourceInfo.adapterId);
        fix(&mut p.targetInfo.adapterId);
    }
    for m in &mut saved.modes {
        fix(&mut m.adapterId);
    }
    Ok(())
}

/// Puts a saved layout ({paths, modes}) in place. It stays only if `keep` comes within
/// KEEP_SECS; otherwise (or on `undo`) the layout from before comes back.
pub fn apply(layout: &Value) -> Res<()> {
    let paths = layout["paths"].as_str().and_then(from_b64::<DISPLAYCONFIG_PATH_INFO>);
    let modes = layout["modes"].as_str().and_then(from_b64::<DISPLAYCONFIG_MODE_INFO>);
    let (Some(paths), Some(modes)) = (paths, modes) else {
        return Err(crate::tr!("저장한 모니터 구성이 망가졌어요. 다시 저장해 주세요", "The saved monitor layout is broken. Please save it again"));
    };
    let mut target = Config { paths, modes };
    remap(&mut target)?;
    // undo goes back to the last layout that was kept, even when one change follows another
    let before = match PENDING.lock().unwrap().take() {
        Some(p) => p.before,
        None => query(QDC_ONLY_ACTIVE_PATHS)?,
    };
    if let Err(e) = set(&target) {
        let _ = set(&before);
        return Err(e);
    }
    *PENDING.lock().unwrap() = Some(Pending { until: Instant::now() + Duration::from_secs(KEEP_SECS), before });
    let generation = GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_millis(250));
        if GENERATION.load(Ordering::SeqCst) != generation {
            return;
        }
        let mut pending = PENDING.lock().unwrap();
        match pending.as_ref() {
            None => return,
            Some(p) if Instant::now() >= p.until => {
                let before = pending.take().unwrap().before;
                drop(pending);
                crate::log!("monitor layout not kept: putting the old one back");
                let _ = set(&before);
                return;
            }
            _ => {}
        }
    });
    Ok(())
}

/// The new layout stays.
pub fn keep() {
    *PENDING.lock().unwrap() = None;
}

/// Back to the layout from before, now.
pub fn undo() -> Res<()> {
    let p = PENDING.lock().unwrap().take();
    match p {
        Some(p) => set(&p.before),
        None => Ok(()),
    }
}

/// Seconds left to keep a new layout, while one waits (for the tablet's question).
pub fn waiting() -> Option<u64> {
    let p = PENDING.lock().unwrap();
    p.as_ref().map(|p| p.until.saturating_duration_since(Instant::now()).as_secs() + 1)
}

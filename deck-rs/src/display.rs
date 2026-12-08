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

// ---- the tablet's monitor page: each monitor's brightness (over the cable, DDC/CI) and HDR

use windows::Win32::Devices::Display::{
    DestroyPhysicalMonitors, DisplayConfigSetDeviceInfo, GetNumberOfPhysicalMonitorsFromHMONITOR, GetPhysicalMonitorsFromHMONITOR,
    GetVCPFeatureAndVCPFeatureReply, SetVCPFeature, DISPLAYCONFIG_DEVICE_INFO_GET_ADVANCED_COLOR_INFO, DISPLAYCONFIG_DEVICE_INFO_GET_SOURCE_NAME,
    DISPLAYCONFIG_DEVICE_INFO_SET_ADVANCED_COLOR_STATE, DISPLAYCONFIG_GET_ADVANCED_COLOR_INFO, DISPLAYCONFIG_SET_ADVANCED_COLOR_STATE,
    DISPLAYCONFIG_SOURCE_DEVICE_NAME, PHYSICAL_MONITOR,
};
use windows::core::BOOL;
use windows::Win32::Foundation::{LPARAM, RECT};
use windows::Win32::Graphics::Gdi::{EnumDisplayMonitors, GetMonitorInfoW, HDC, HMONITOR, MONITORINFOEXW};

/// VCP code of the brightness ("luminance") control.
const VCP_BRIGHTNESS: u8 = 0x10;

/// Brightness read over the cable is slow (tens of ms a monitor) and the page asks every few
/// seconds: what was read or set lately is remembered for a while. None: the monitor doesn't answer.
static BRIGHT: Mutex<Option<std::collections::HashMap<String, (Instant, Option<u32>)>>> = Mutex::new(None);
const BRIGHT_KEEP: Duration = Duration::from_secs(15);

fn wide(s: &[u16]) -> String {
    let end = s.iter().position(|&c| c == 0).unwrap_or(s.len());
    String::from_utf16_lossy(&s[..end])
}

/// The GDI name ("\\.\DISPLAY1") of a path's source: what ties it to a monitor handle.
fn source_name(p: &DISPLAYCONFIG_PATH_INFO) -> String {
    let mut n = DISPLAYCONFIG_SOURCE_DEVICE_NAME::default();
    n.header.r#type = DISPLAYCONFIG_DEVICE_INFO_GET_SOURCE_NAME;
    n.header.size = std::mem::size_of::<DISPLAYCONFIG_SOURCE_DEVICE_NAME>() as u32;
    n.header.adapterId = p.sourceInfo.adapterId;
    n.header.id = p.sourceInfo.id;
    if unsafe { DisplayConfigGetDeviceInfo(&mut n.header) } != 0 {
        return String::new();
    }
    wide(&n.viewGdiDeviceName)
}

/// HDR on this monitor: Some(on) when it has HDR, None when it hasn't (a plain screen, or one
/// whose "advanced color" is only Windows' automatic color management).
fn hdr_state(p: &DISPLAYCONFIG_PATH_INFO) -> Option<bool> {
    let mut c = DISPLAYCONFIG_GET_ADVANCED_COLOR_INFO::default();
    c.header.r#type = DISPLAYCONFIG_DEVICE_INFO_GET_ADVANCED_COLOR_INFO;
    c.header.size = std::mem::size_of::<DISPLAYCONFIG_GET_ADVANCED_COLOR_INFO>() as u32;
    c.header.adapterId = p.targetInfo.adapterId;
    c.header.id = p.targetInfo.id;
    if unsafe { DisplayConfigGetDeviceInfo(&mut c.header) } != 0 {
        return None;
    }
    let bits = unsafe { c.Anonymous.value };
    // bit 0 supported, 1 enabled, 2 wide color enforced (automatic color management), 3 force disabled
    if bits & 1 == 0 || bits & 4 != 0 || bits & 8 != 0 {
        return None;
    }
    Some(bits & 2 != 0)
}

/// Every monitor handle with its GDI name.
fn monitor_handles() -> Vec<(String, HMONITOR)> {
    unsafe extern "system" fn cb(m: HMONITOR, _: HDC, _: *mut RECT, data: LPARAM) -> BOOL {
        let list = &mut *(data.0 as *mut Vec<(String, HMONITOR)>);
        let mut mi = MONITORINFOEXW::default();
        mi.monitorInfo.cbSize = std::mem::size_of::<MONITORINFOEXW>() as u32;
        if GetMonitorInfoW(m, &mut mi.monitorInfo).as_bool() {
            list.push((wide(&mi.szDevice), m));
        }
        true.into()
    }
    let mut list: Vec<(String, HMONITOR)> = vec![];
    unsafe {
        let _ = EnumDisplayMonitors(None, None, Some(cb), LPARAM(&mut list as *mut _ as isize));
    }
    list
}

/// Runs f on the physical monitor(s) behind a GDI name; the first answer counts.
fn with_physical<T>(gdi: &str, f: impl Fn(&PHYSICAL_MONITOR) -> Option<T>) -> Option<T> {
    let (_, h) = monitor_handles().into_iter().find(|(n, _)| n == gdi)?;
    let mut n = 0u32;
    unsafe { GetNumberOfPhysicalMonitorsFromHMONITOR(h, &mut n) }.ok()?;
    if n == 0 {
        return None;
    }
    let mut list = vec![PHYSICAL_MONITOR::default(); n as usize];
    unsafe { GetPhysicalMonitorsFromHMONITOR(h, &mut list) }.ok()?;
    let found = list.iter().find_map(&f);
    let _ = unsafe { DestroyPhysicalMonitors(&list) };
    found
}

fn read_brightness(gdi: &str) -> Option<u32> {
    with_physical(gdi, |m| {
        let (mut cur, mut max) = (0u32, 0u32);
        let r = unsafe { GetVCPFeatureAndVCPFeatureReply(m.hPhysicalMonitor, VCP_BRIGHTNESS, None, &mut cur, Some(&mut max)) };
        (r != 0 && max > 0).then(|| (cur * 100 + max / 2) / max)
    })
}

fn brightness(gdi: &str) -> Option<u32> {
    let mut cache = BRIGHT.lock().unwrap();
    let map = cache.get_or_insert_with(Default::default);
    if let Some((at, v)) = map.get(gdi) {
        if at.elapsed() < BRIGHT_KEEP {
            return *v;
        }
    }
    let v = read_brightness(gdi);
    map.insert(gdi.to_string(), (Instant::now(), v));
    v
}

/// The monitors that are on, left to right, for the tablet's monitor page:
/// [{id, name, main, width, height, hz, brightness: 0-100 | null, hdr: true | false | null}].
pub fn screens() -> Vec<Value> {
    let Ok(c) = query(QDC_ONLY_ACTIVE_PATHS) else {
        return vec![];
    };
    let mut list: Vec<Value> = c
        .paths
        .iter()
        .filter(|p| p.flags & 1 != 0) // DISPLAYCONFIG_PATH_ACTIVE
        .map(|p| {
            let gdi = source_name(p);
            let mut m = describe(&Config { paths: vec![*p], modes: c.modes.clone() }).pop().unwrap_or(json!({}));
            m["id"] = json!(gdi.trim_start_matches(r"\\.\"));
            m["brightness"] = json!(brightness(&gdi));
            m["hdr"] = json!(hdr_state(p));
            m
        })
        .collect();
    list.sort_by_key(|m| (m["x"].as_i64().unwrap_or(0), m["y"].as_i64().unwrap_or(0)));
    list
}

fn path_of(id: &str) -> Res<DISPLAYCONFIG_PATH_INFO> {
    let c = query(QDC_ONLY_ACTIVE_PATHS)?;
    c.paths
        .into_iter()
        .filter(|p| p.flags & 1 != 0)
        .find(|p| source_name(p).trim_start_matches(r"\\.\") == id)
        .ok_or_else(|| crate::tr!("그 모니터를 찾지 못했어요", "Couldn't find that monitor"))
}

/// Brightness 0-100 over the cable (DDC/CI). The monitor must have DDC/CI on in its own menu.
pub fn set_brightness(id: &str, percent: u32) -> Res<()> {
    let gdi = format!(r"\\.\{id}");
    let percent = percent.min(100);
    let done = with_physical(&gdi, |m| {
        let (mut cur, mut max) = (0u32, 0u32);
        let r = unsafe { GetVCPFeatureAndVCPFeatureReply(m.hPhysicalMonitor, VCP_BRIGHTNESS, None, &mut cur, Some(&mut max)) };
        if r == 0 || max == 0 {
            return None;
        }
        (unsafe { SetVCPFeature(m.hPhysicalMonitor, VCP_BRIGHTNESS, (percent * max + 50) / 100) } != 0).then_some(())
    });
    if done.is_none() {
        return Err(crate::tr!(
            "이 모니터는 밝기를 바꿀 수 없어요. 모니터 메뉴에서 DDC/CI를 켜 보세요",
            "This monitor's brightness can't be changed. Try turning on DDC/CI in the monitor's own menu"
        ));
    }
    BRIGHT.lock().unwrap().get_or_insert_with(Default::default).insert(gdi, (Instant::now(), Some(percent)));
    Ok(())
}

/// HDR on or off, as the switch in Settings > Display does.
pub fn set_hdr(id: &str, on: bool) -> Res<()> {
    let p = path_of(id)?;
    if hdr_state(&p).is_none() {
        return Err(crate::tr!("이 모니터는 HDR을 쓸 수 없어요", "This monitor has no HDR"));
    }
    let mut s = DISPLAYCONFIG_SET_ADVANCED_COLOR_STATE::default();
    s.header.r#type = DISPLAYCONFIG_DEVICE_INFO_SET_ADVANCED_COLOR_STATE;
    s.header.size = std::mem::size_of::<DISPLAYCONFIG_SET_ADVANCED_COLOR_STATE>() as u32;
    s.header.adapterId = p.targetInfo.adapterId;
    s.header.id = p.targetInfo.id;
    s.Anonymous.Anonymous._bitfield = on as u32;
    let r = unsafe { DisplayConfigSetDeviceInfo(&s.header) };
    if r != 0 {
        return Err(crate::tr!("HDR을 바꾸지 못했어요 ({r})", "Couldn't switch HDR ({r})"));
    }
    Ok(())
}

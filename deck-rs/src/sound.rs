//! Master volume, per-app volume and the default output device, through Windows Core Audio.
#![allow(non_snake_case)] // IPolicyConfig keeps its COM method names

use crate::input;
use crate::util::{self, OrMsg, Res};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::ffi::c_void;
use windows::core::{interface, Interface, GUID, HRESULT, IUnknown, IUnknown_Vtbl, PCWSTR};
use windows::Win32::Devices::FunctionDiscovery::PKEY_Device_FriendlyName;
use windows::Win32::Media::Audio::{
    eCapture, eCommunications, eConsole, eMultimedia, eRender, AudioSessionStateActive, ERole, IAudioSessionControl2,
    IAudioSessionManager2, IMMDevice, IMMDeviceEnumerator, ISimpleAudioVolume, MMDeviceEnumerator,
    DEVICE_STATE_ACTIVE, PKEY_AudioEndpoint_FormFactor,
};
use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
use windows::Win32::System::Com::{CoCreateInstance, CoTaskMemFree, CLSCTX_ALL, STGM_READ};

/// The app key the tablet uses for the master volume row.
const MASTER: &str = "__master";
/// ... and for the default microphone (its input level and mute).
const MIC: &str = "__mic";

/// Undocumented but long-stable interface that every "switch audio device" tool uses
/// (Windows has no public API for changing the default device).
#[interface("f8679f50-850a-41cf-9c72-430f290290c8")]
unsafe trait IPolicyConfig: IUnknown {
    fn GetMixFormat(&self, id: PCWSTR, fmt: *mut *mut c_void) -> HRESULT;
    fn GetDeviceFormat(&self, id: PCWSTR, default: i32, fmt: *mut *mut c_void) -> HRESULT;
    fn ResetDeviceFormat(&self, id: PCWSTR) -> HRESULT;
    fn SetDeviceFormat(&self, id: PCWSTR, a: *mut c_void, b: *mut c_void) -> HRESULT;
    fn GetProcessingPeriod(&self, id: PCWSTR, default: i32, a: *mut i64, b: *mut i64) -> HRESULT;
    fn SetProcessingPeriod(&self, id: PCWSTR, a: *mut i64) -> HRESULT;
    fn GetShareMode(&self, id: PCWSTR, mode: *mut c_void) -> HRESULT;
    fn SetShareMode(&self, id: PCWSTR, mode: *mut c_void) -> HRESULT;
    fn GetPropertyValue(&self, id: PCWSTR, key: *const c_void, value: *mut c_void) -> HRESULT;
    fn SetPropertyValue(&self, id: PCWSTR, key: *const c_void, value: *mut c_void) -> HRESULT;
    fn SetDefaultEndpoint(&self, id: PCWSTR, role: ERole) -> HRESULT;
    fn SetEndpointVisibility(&self, id: PCWSTR, visible: i32) -> HRESULT;
}
const CLSID_POLICY_CONFIG: GUID = GUID::from_u128(0x870af99c_171d_4f9e_af0d_e63df40c2bc9);

const APP_LABELS: [(&str, &str); 15] = [
    ("spotify", "Spotify"), ("chrome", "Chrome"), ("brave", "Brave"), ("msedge", "Edge"), ("firefox", "Firefox"),
    ("whale", "Whale"), ("kakaotalk", "KakaoTalk"), ("telegram", "Telegram"), ("discord", "Discord"),
    ("phoneexperiencehost", "Phone Link"), ("potplayermini64", "PotPlayer"), ("zoom", "Zoom"),
    ("slack", "Slack"), ("steam", "Steam"), ("vlc", "VLC"),
];

fn enumerator() -> Res<IMMDeviceEnumerator> {
    unsafe { CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).msg() }
}

fn device_id(d: &IMMDevice) -> Res<String> {
    unsafe {
        let p = d.GetId().msg()?;
        let s = p.to_string().msg()?;
        CoTaskMemFree(Some(p.0 as *const c_void));
        Ok(s)
    }
}

fn friendly(d: &IMMDevice) -> String {
    unsafe {
        d.OpenPropertyStore(STGM_READ)
            .and_then(|st| st.GetValue(&PKEY_Device_FriendlyName))
            .map(|v| v.to_string())
            .unwrap_or_default()
    }
}

/// "스피커(Realtek(R) Audio)" -> ("스피커", "Realtek(R) Audio")
fn split_name(f: &str) -> (String, String) {
    match f.find('(') {
        Some(i) if i > 0 => (f[..i].trim().to_string(), f[i + 1..].trim_end_matches(')').trim().to_string()),
        _ => (f.to_string(), String::new()),
    }
}

/// Software devices that sit in front of a real one (equalizers, noise removal, mixers).
const VIRTUAL: [&str; 9] = ["fxsound", "broadcast", "virtual", "voicemeeter", "vb-audio", "cable", "steam streaming", "nahimic", "sonar"];
/// Names that say nothing on their own: the part in brackets names the device instead.
const GENERIC: [&str; 9] = ["스피커", "speakers", "speaker", "헤드폰", "headphones", "헤드셋", "headset", "line", "라인"];

fn form_factor(d: &IMMDevice) -> u32 {
    unsafe {
        d.OpenPropertyStore(STGM_READ)
            .and_then(|st| st.GetValue(&PKEY_AudioEndpoint_FormFactor))
            .map(|v| v.to_string().parse().unwrap_or(10))
            .unwrap_or(10)
    }
}

/// An output device as the tablet shows it.
struct Dev {
    id: String,
    full: String,
    name: String,
    sub: String,
    /// speaker, headphones, monitor, digital or virtual (picks the icon; virtual ones are listed last)
    kind: &'static str,
}

fn describe(d: &IMMDevice) -> Res<Dev> {
    let id = device_id(d)?;
    let full = friendly(d);
    let (mut name, mut sub) = split_name(&full);
    let low = full.to_lowercase();
    let kind = if VIRTUAL.iter().any(|v| low.contains(v)) {
        "virtual"
    } else {
        match form_factor(d) {
            3 | 5 | 6 => "headphones",
            9 => "monitor",
            7 | 8 => "digital",
            _ => "speaker",
        }
    };
    // "스피커 (Realtek(R) Audio)" -> "Realtek Audio" / "스피커"
    if !sub.is_empty() && GENERIC.contains(&name.to_lowercase().as_str()) {
        let clean = sub.replace("(R)", "").replace("(TM)", "").split_whitespace().collect::<Vec<_>>().join(" ");
        sub = std::mem::replace(&mut name, clean);
    }
    Ok(Dev { id, full, name, sub, kind })
}

/// Active output devices, real ones first.
fn devices(en: &IMMDeviceEnumerator) -> Res<Vec<Dev>> {
    let mut out = render_devices(en)?.iter().map(describe).collect::<Res<Vec<_>>>()?;
    out.sort_by_key(|d| d.kind == "virtual"); // stable: keeps Windows' order otherwise
    Ok(out)
}

fn render_devices(en: &IMMDeviceEnumerator) -> Res<Vec<IMMDevice>> {
    unsafe {
        let col = en.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE).msg()?;
        let n = col.GetCount().msg()?;
        (0..n).map(|i| col.Item(i).msg()).collect()
    }
}

/// Sessions on the default output device grouped by app ("spotify", "system", ...).
fn sessions() -> Res<BTreeMap<String, Vec<IAudioSessionControl2>>> {
    util::com_init();
    let mut groups: BTreeMap<String, Vec<IAudioSessionControl2>> = BTreeMap::new();
    unsafe {
        let dev = enumerator()?.GetDefaultAudioEndpoint(eRender, eMultimedia).msg()?;
        let mgr: IAudioSessionManager2 = dev.Activate(CLSCTX_ALL, None).msg()?;
        let list = mgr.GetSessionEnumerator().msg()?;
        for i in 0..list.GetCount().msg()? {
            let Ok(c) = list.GetSession(i).and_then(|c| c.cast::<IAudioSessionControl2>()) else { continue };
            let key = if c.IsSystemSoundsSession() == HRESULT(0) {
                "system".to_string()
            } else {
                let name = input::exe_name(c.GetProcessId().unwrap_or(0));
                if name.is_empty() { continue } else { name.trim_end_matches(".exe").to_string() }
            };
            groups.entry(key).or_default().push(c);
        }
    }
    Ok(groups)
}

pub fn state() -> Value {
    match read_state() {
        Ok(v) => v,
        Err(e) => json!({"ok": false, "error": e, "devices": [], "apps": []}),
    }
}

/// The master volume of the default output device (what the taskbar speaker sets).
fn master(en: &IMMDeviceEnumerator) -> Res<IAudioEndpointVolume> {
    unsafe { en.GetDefaultAudioEndpoint(eRender, eMultimedia).msg()?.Activate::<IAudioEndpointVolume>(CLSCTX_ALL, None).msg() }
}

/// The default microphone's level and mute (what Windows' sound settings set for it), which
/// every app that records from it hears.
fn mic(en: &IMMDeviceEnumerator) -> Res<IAudioEndpointVolume> {
    unsafe { en.GetDefaultAudioEndpoint(eCapture, eConsole).msg()?.Activate::<IAudioEndpointVolume>(CLSCTX_ALL, None).msg() }
}

fn set_mic(volume: Option<f64>, mute: Option<bool>) -> Res<()> {
    util::com_init();
    let v = mic(&enumerator()?).map_err(|_| crate::tr!("마이크를 찾지 못했어요", "No microphone found"))?;
    set_endpoint(&v, volume, mute)
}

fn set_master(volume: Option<f64>, mute: Option<bool>) -> Res<()> {
    util::com_init();
    let v = master(&enumerator()?)?;
    set_endpoint(&v, volume, mute)
}

fn set_endpoint(v: &IAudioEndpointVolume, volume: Option<f64>, mute: Option<bool>) -> Res<()> {
    unsafe {
        if let Some(level) = volume {
            v.SetMasterVolumeLevelScalar((level / 100.0).clamp(0.0, 1.0) as f32, std::ptr::null()).msg()?;
        }
        if let Some(m) = mute {
            v.SetMute(m, std::ptr::null()).msg()?;
        }
    }
    Ok(())
}

fn read_state() -> Res<Value> {
    util::com_init();
    let en = enumerator()?;
    let channel = |v: IAudioEndpointVolume, key: &str, name: String| unsafe {
        let level = v.GetMasterVolumeLevelScalar().unwrap_or(0.0);
        let muted = v.GetMute().map(|b| b.as_bool()).unwrap_or(false);
        json!({"key": key, "name": name, "volume": (level * 100.0).round() as i64, "muted": muted, "active": false})
    };
    let master = master(&en).ok().map(|v| channel(v, MASTER, crate::tr!("PC 전체", "PC")));
    let mic = mic(&en).ok().map(|v| channel(v, MIC, crate::tr!("마이크", "Mic")));
    let default = default_id(&en);
    let devices: Vec<Value> = devices(&en)?
        .into_iter()
        .map(|d| json!({"id": d.id, "name": d.name, "sub": d.sub, "full": d.full, "kind": d.kind, "default": d.id == default}))
        .collect();
    let mut apps = vec![];
    for (key, list) in sessions()? {
        let Ok(vol) = list[0].cast::<ISimpleAudioVolume>() else { continue };
        let (level, muted) = unsafe { (vol.GetMasterVolume().unwrap_or(0.0), vol.GetMute().map(|b| b.as_bool()).unwrap_or(false)) };
        let active = list.iter().any(|c| unsafe { c.GetState() }.map(|s| s == AudioSessionStateActive).unwrap_or(false));
        let name = if key == "system" {
            crate::tr!("시스템 소리", "System sounds")
        } else {
            APP_LABELS.iter().find(|(k, _)| *k == key).map(|(_, v)| v.to_string()).unwrap_or_else(|| key.clone())
        };
        apps.push(json!({"key": key, "name": name, "volume": (level * 100.0).round() as i64, "muted": muted, "active": active}));
    }
    // playing apps first, then by name; system sounds last
    apps.sort_by_key(|a| (a["key"] == "system", !a["active"].as_bool().unwrap_or(false), a["name"].as_str().unwrap_or("").to_lowercase()));
    Ok(json!({"ok": true, "master": master, "mic": mic, "devices": devices, "apps": apps}))
}

fn set_app(key: &str, volume: Option<f64>, mute: Option<bool>) -> Res<()> {
    let groups = sessions()?;
    let list = groups.get(key).ok_or_else(|| crate::tr!("그 앱의 소리를 찾지 못했어요", "Couldn't find that app's sound"))?;
    for c in list {
        let v = c.cast::<ISimpleAudioVolume>().msg()?;
        unsafe {
            if let Some(level) = volume {
                v.SetMasterVolume((level / 100.0).clamp(0.0, 1.0) as f32, std::ptr::null()).msg()?;
            }
            if let Some(m) = mute {
                v.SetMute(m, std::ptr::null()).msg()?;
            }
        }
    }
    Ok(())
}

/// The mixer key of the program behind a media session's app id ("Chrome", "MSEdge",
/// "SpotifyAB.SpotifyMusic_…!Spotify", "PotPlayerMini64.exe"), if it has a mixer entry now.
pub fn app_key_for(app_id: &str) -> Option<String> {
    let id = app_id.to_lowercase();
    sessions().ok()?.into_keys().filter(|k| k != "system" && k.len() >= 3).find(|k| id.contains(k.as_str()))
}

/// (level 0..100, muted) of the program behind a media session's app id, as the mixer has it.
pub fn app_level(app_id: &str) -> Option<(i64, bool)> {
    let id = app_id.to_lowercase();
    let groups = sessions().ok()?;
    let (_, list) = groups.iter().find(|(k, _)| *k != "system" && k.len() >= 3 && id.contains(k.as_str()))?;
    let v = list[0].cast::<ISimpleAudioVolume>().ok()?;
    unsafe { Some(((v.GetMasterVolume().ok()? * 100.0).round() as i64, v.GetMute().map(|b| b.as_bool()).unwrap_or(false))) }
}

/// One app's mixer level up or down by `delta` (0..100 scale); raising it also unmutes.
pub fn nudge_app(key: &str, delta: f64) -> Res<()> {
    let groups = sessions()?;
    let list = groups.get(key).ok_or_else(|| crate::tr!("그 앱의 소리를 찾지 못했어요", "Couldn't find that app's sound"))?;
    let v = list[0].cast::<ISimpleAudioVolume>().msg()?;
    let (cur, muted) = unsafe { (v.GetMasterVolume().msg()? as f64 * 100.0, v.GetMute().map(|b| b.as_bool()).unwrap_or(false)) };
    set_app(key, Some((cur + delta).round().clamp(0.0, 100.0)), (delta > 0.0 && muted).then_some(false))
}

pub fn toggle_app_mute(key: &str) -> Res<()> {
    let groups = sessions()?;
    let list = groups.get(key).ok_or_else(|| crate::tr!("그 앱의 소리를 찾지 못했어요", "Couldn't find that app's sound"))?;
    let muted = unsafe { list[0].cast::<ISimpleAudioVolume>().msg()?.GetMute().msg()?.as_bool() };
    set_app(key, None, Some(!muted))
}

fn set_device(id: &str) -> Res<()> {
    util::com_init();
    let en = enumerator()?;
    if !devices(&en)?.iter().any(|d| d.id == id) {
        return Err(crate::tr!("그 출력 장치를 찾지 못했어요", "Couldn't find that output device"));
    }
    let w = util::wide(id);
    unsafe {
        let policy: IPolicyConfig = CoCreateInstance(&CLSID_POLICY_CONFIG, None, CLSCTX_ALL).msg()?;
        for role in [eConsole, eMultimedia, eCommunications] {
            policy.SetDefaultEndpoint(PCWSTR(w.as_ptr()), role).ok().msg()?;
        }
    }
    Ok(())
}

fn default_id(en: &IMMDeviceEnumerator) -> String {
    unsafe { en.GetDefaultAudioEndpoint(eRender, eMultimedia) }.msg().and_then(|d| device_id(&d)).unwrap_or_default()
}

/// A deck button: {"type":"sound","cmd":"device","device":"Realtek"} picks the output device whose
/// name has that text, "cycle" moves to the next real (not virtual) device, "mute" toggles the PC,
/// "micmute" toggles the default microphone.
/// "panel" (or no cmd) only opens the sound sheet on the tablet.
pub fn run(action: &Value) -> Res<()> {
    util::com_init();
    let en = enumerator()?;
    match util::s(action, "cmd") {
        "" | "panel" => Ok(()),
        "device" => {
            let want = util::s(action, "device").to_lowercase();
            if want.is_empty() {
                return Err(crate::tr!("어느 장치인지 적어 주세요 (device)", "Say which device (device)"));
            }
            let list = devices(&en)?;
            let d = list
                .iter()
                .find(|d| d.full.to_lowercase().contains(&want) || d.name.to_lowercase().contains(&want))
                .ok_or_else(|| crate::tr!("'{}' 출력 장치를 찾지 못했어요", "No output device matching '{}'", util::s(action, "device")))?;
            set_device(&d.id)
        }
        "cycle" => {
            let cur = default_id(&en);
            let real: Vec<Dev> = devices(&en)?.into_iter().filter(|d| d.kind != "virtual").collect();
            if real.is_empty() {
                return Err(crate::tr!("바꿀 출력 장치가 없어요", "No other output device to switch to"));
            }
            let next = real.iter().position(|d| d.id == cur).map(|i| (i + 1) % real.len()).unwrap_or(0);
            set_device(&real[next].id)
        }
        "mute" => {
            let muted = unsafe { master(&en)?.GetMute().msg()?.as_bool() };
            set_master(None, Some(!muted))
        }
        "micmute" => {
            let m = mic(&en).map_err(|_| crate::tr!("마이크를 찾지 못했어요", "No microphone found"))?;
            let muted = unsafe { m.GetMute().msg()?.as_bool() };
            set_endpoint(&m, None, Some(!muted))
        }
        other => Err(format!("unknown sound cmd: {other}")),
    }
}

pub fn command(req: &Value) -> Res<Value> {
    let app = || util::s(req, "app").to_string();
    let value = || util::num(req.get("value")).ok_or_else(|| crate::tr!("value가 없어요", "value is missing"));
    let on = || req.get("value").and_then(Value::as_bool).unwrap_or(false);
    match util::s(req, "cmd") {
        "volume" if app() == MASTER => set_master(Some(value()?), None)?,
        "mute" if app() == MASTER => set_master(None, Some(on()))?,
        "volume" if app() == MIC => set_mic(Some(value()?), None)?,
        "mute" if app() == MIC => set_mic(None, Some(on()))?,
        "volume" => set_app(&app(), Some(util::num(req.get("value")).ok_or_else(|| crate::tr!("value가 없어요", "value is missing"))?), None)?,
        "mute" => set_app(&app(), None, Some(req.get("value").and_then(Value::as_bool).unwrap_or(false)))?,
        "device" => set_device(util::s(req, "id"))?,
        _ => return Err("unknown sound cmd".into()),
    }
    Ok(state())
}

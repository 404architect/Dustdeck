//! macOS twin of sound.rs: the system output volume and mute through AppleScript. Per-app
//! volume, the microphone and switching the output device are not available on macOS.

use crate::input::osa;
use crate::util::{self, Res};
use serde_json::{json, Value};

/// The app key the tablet uses for the master volume row.
const MASTER: &str = "__master";

fn unavailable() -> String {
    crate::tr!("macOS에서는 쓸 수 없는 기능이에요", "Not available on macOS")
}

/// (volume 0-100, muted) of the system output.
fn read() -> Res<(i64, bool)> {
    let text = osa("get volume settings")?;
    // "output volume:50, input volume:50, alert volume:100, output muted:false"
    let field = |name: &str| text.split(',').find_map(|p| p.trim().strip_prefix(name)).map(|v| v.trim().to_string());
    let volume = field("output volume:").and_then(|v| v.parse::<i64>().ok()).ok_or_else(|| crate::tr!("이 출력 장치는 볼륨을 바꿀 수 없어요", "This output device has no volume control"))?;
    let muted = field("output muted:").is_some_and(|m| m == "true");
    Ok((volume, muted))
}

pub fn state() -> Value {
    match read() {
        Ok((volume, muted)) => json!({
            "ok": true,
            "master": {"key": MASTER, "name": crate::tr!("PC 전체", "Mac"), "volume": volume, "muted": muted, "active": false},
            "mic": null, "devices": [], "apps": [],
        }),
        Err(e) => json!({"ok": false, "error": e, "devices": [], "apps": []}),
    }
}

fn set_master(volume: Option<f64>, mute: Option<bool>) -> Res<()> {
    if let Some(v) = volume {
        osa(&format!("set volume output volume {}", v.clamp(0.0, 100.0).round() as i64))?;
    }
    if let Some(m) = mute {
        osa(&format!("set volume output muted {m}"))?;
    }
    Ok(())
}

/// A deck button: {"type":"sound","cmd":"mute"} toggles the Mac's output; "panel" (or no cmd) only
/// opens the sound sheet on the tablet. Device switching and the microphone are not available.
pub fn run(action: &Value) -> Res<()> {
    match util::s(action, "cmd") {
        "" | "panel" => Ok(()),
        "mute" => set_master(None, Some(!read()?.1)),
        "device" | "cycle" | "micmute" => Err(unavailable()),
        other => Err(format!("unknown sound cmd: {other}")),
    }
}

pub fn command(req: &Value) -> Res<Value> {
    let value = || util::num(req.get("value")).ok_or_else(|| crate::tr!("value가 없어요", "value is missing"));
    let master = util::s(req, "app") == MASTER;
    match util::s(req, "cmd") {
        "volume" if master => set_master(Some(value()?), None)?,
        "mute" if master => set_master(None, Some(req.get("value").and_then(Value::as_bool).unwrap_or(false)))?,
        "volume" | "mute" | "device" => return Err(unavailable()),
        _ => return Err("unknown sound cmd".into()),
    }
    Ok(state())
}

//! The tablet as a touchpad and keyboard for the PC ("remote" page). Only answers while the deck
//! has a remote page, so a tablet without one can't move the mouse or type.

use crate::input;
use crate::util::{self, Res};
use serde_json::{json, Value};

fn pair(v: Option<&Value>) -> Option<(i32, i32)> {
    let a = v?.as_array()?;
    let n = |i: usize| a.get(i).and_then(Value::as_f64).map(|f| f.clamp(-4000.0, 4000.0).round() as i32);
    Some((n(0)?, n(1)?))
}

/// {move: [dx, dy]} / {scroll: [dx, dy]} / {click: "left" | "right" | "middle" | "double"} /
/// {down: "left"} / {up: "left"} / {keys: "ctrl+c"} / {back: 2} / {text: "..."}; several may come
/// at once (back runs before text).
pub fn command(req: &Value, cfg: &Value) -> Res<Value> {
    let has_page = cfg.get("pages").and_then(Value::as_array).is_some_and(|p| p.iter().any(|x| util::s(x, "type") == "remote"));
    if !has_page {
        return Err(crate::tr!("리모컨 페이지가 없어요", "There is no remote page"));
    }
    if let Some((dx, dy)) = pair(req.get("move")) {
        input::mouse_move(dx, dy)?;
    }
    if let Some((dx, dy)) = pair(req.get("scroll")) {
        input::mouse_wheel(dx, dy)?;
    }
    for (k, down, up) in [("click", true, true), ("down", true, false), ("up", false, true)] {
        let b = util::s(req, k);
        if b.is_empty() {
            continue;
        }
        let (b, times) = if b == "double" { ("left", 2) } else { (b, 1) };
        if !["left", "right", "middle"].contains(&b) {
            return Err(crate::tr!("잘못된 버튼", "Unknown button"));
        }
        for _ in 0..times {
            input::mouse_button(b, down, up)?;
        }
    }
    // live typing: the tablet sends what changed in its text box, as "delete this many, then type"
    if let Some(n) = req.get("back").and_then(Value::as_u64).filter(|n| *n > 0) {
        input::send_hotkey("backspace", n.min(500) as u32)?;
    }
    let keys = util::s(req, "keys");
    if !keys.is_empty() {
        input::send_hotkey(keys, 1)?;
    }
    let text = util::s(req, "text");
    if !text.is_empty() {
        input::type_text(&text.chars().take(2000).collect::<String>())?;
    }
    Ok(json!({"ok": true}))
}

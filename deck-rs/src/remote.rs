//! The tablet as a touchpad and keyboard for the PC (the "remote" page, or its widgets: "pad", "type",
//! "keys"). Only does what the deck has a place for, so a tablet without one can't move the mouse or type.

use crate::input;
use crate::util::{self, Res};
use serde_json::{json, Value};

fn pair(v: Option<&Value>) -> Option<(i32, i32)> {
    let a = v?.as_array()?;
    let n = |i: usize| a.get(i).and_then(Value::as_f64).map(|f| f.clamp(-4000.0, 4000.0).round() as i32);
    Some((n(0)?, n(1)?))
}

/// The number pad widget: one of its keys, while the deck has one.
pub fn numpad(req: &Value, cfg: &Value) -> Res<Value> {
    if !crate::tabedit::has_widget(cfg, &["numpad"]) {
        return Err(crate::tr!("숫자 키패드가 없어요", "There is no number pad"));
    }
    let key = util::s(req, "key");
    let keys = match key {
        "+" => "numadd",
        "-" => "numsub",
        "*" => "nummul",
        "/" => "numdiv",
        "." => "numdot",
        "enter" | "backspace" | "tab" | "delete" => key,
        // these are typed as text: which key makes them depends on the keyboard
        "=" | "%" => return input::type_text(key).map(|_| json!({"ok": true})),
        d if d.len() == 1 && d.as_bytes()[0].is_ascii_digit() => return input::send_hotkey(&format!("num{d}"), 1).map(|_| json!({"ok": true})),
        _ => return Err(crate::tr!("잘못된 버튼", "Unknown button")),
    };
    input::send_hotkey(keys, 1).map(|_| json!({"ok": true}))
}

/// The keys of the "keys" widget (app.js RM_KEYS).
const KEYS: [&str; 17] = ["esc", "tab", "backspace", "enter", "left", "up", "down", "right", "ctrl+c", "ctrl+v", "ctrl+z", "ctrl+a", "alt+tab", "win", "hangul", "delete", "space"];

/// {move: [dx, dy]} / {scroll: [dx, dy]} / {click: "left" | "right" | "middle" | "double"} /
/// {down: "left"} / {up: "left"} / {keys: "ctrl+c"} / {back: 2} / {text: "..."}; several may come
/// at once (back runs before text).
pub fn command(req: &Value, cfg: &Value) -> Res<Value> {
    let has_page = cfg.get("pages").and_then(Value::as_array).is_some_and(|p| p.iter().any(|x| util::s(x, "type") == "remote"));
    let has = |kinds: &[&str]| has_page || crate::tabedit::has_widget(cfg, kinds);
    let mouse = ["move", "scroll", "click", "down", "up"].iter().any(|k| req.get(k).is_some());
    let typed = ["back", "text"].iter().any(|k| req.get(k).is_some());
    let key = util::s(req, "keys");
    // the key widget alone allows its own keys only; the text box also needs Enter
    let key_ok = key.is_empty() || has(&[]) || (KEYS.contains(&key) && has(&["keys"])) || (key == "enter" && has(&["type"]));
    if (mouse && !has(&["pad"])) || (typed && !has(&["type"])) || !key_ok {
        return Err(crate::tr!("이 버튼판에는 리모컨이 없어요", "This deck has no remote"));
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

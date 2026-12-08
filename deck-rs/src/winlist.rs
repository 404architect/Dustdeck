//! The PC's open windows for the tablet's window page, like Alt+Tab: each with its title, its
//! program and the program's icon, most recently used first. A tap brings one to the front;
//! it can also be minimized or closed. Only windows in the current list can be touched.

use crate::input::{self, Hwnd};
use crate::util::Res;
use serde_json::{json, Value};
use std::sync::Mutex;

/// Windows that asked for attention (their taskbar button flashed: a terminal's bell, a build or
/// an AI agent that finished) and have not been looked at since, oldest first.
static DONE: Mutex<Vec<Hwnd>> = Mutex::new(Vec::new());

/// The shell says a window flashed. One in front is being watched already.
pub fn flashed(w: Hwnd) {
    if w == input::foreground() {
        return;
    }
    let mut d = DONE.lock().unwrap();
    if !d.contains(&w) {
        d.push(w);
        crate::log!("window wants attention: {}", input::process_name(w));
    }
}

/// The window came to the front or went away: it is seen.
pub fn seen(w: Hwnd) {
    DONE.lock().unwrap().retain(|&x| x != w);
}

fn done_ids() -> Vec<Hwnd> {
    let open = input::alt_tab_windows();
    let mut d = DONE.lock().unwrap();
    d.retain(|w| open.contains(w));
    d.clone()
}

/// For the tablet's state: the windows waiting to be looked at.
pub fn done() -> Value {
    let v: Vec<Value> = done_ids()
        .into_iter()
        .map(|w| json!({"id": w, "title": input::window_title(w), "app": input::process_name(w)}))
        .collect();
    json!(v)
}

pub fn list() -> Value {
    let front = input::foreground();
    let done = done_ids();
    let windows: Vec<Value> = input::alt_tab_windows()
        .into_iter()
        .map(|w| {
            let path = input::exe_path_of(w);
            let app = path.rsplit('\\').next().unwrap_or("").to_string();
            // the program's own icon, taken from Windows once and kept in appicons
            let icon = if path.is_empty() { None } else { crate::appicon::icon_file(&json!({"type": "run", "path": path})) };
            json!({
                "id": w, "title": input::window_title(w), "app": app,
                "icon": icon.map(|n| format!("img:{n}")),
                "front": w == front, "min": input::is_minimized(w), "done": done.contains(&w),
            })
        })
        .collect();
    json!({"ok": true, "windows": windows, "monitors": input::monitor_count(), "arrange": cfg!(windows)})
}

/// {id, cmd: "focus" | "minimize" | "close" | "left" | "right" | "center" | "maximize" | "next-monitor"}; answers with the list as it is afterwards.
pub fn command(id: Option<&Value>, cmd: &str) -> Res<Value> {
    let id = id.and_then(Value::as_i64).ok_or_else(|| crate::tr!("잘못된 윈도우", "Unknown window"))? as Hwnd;
    if !input::alt_tab_windows().contains(&id) {
        return Err(crate::tr!("그 윈도우는 이미 닫혔어요", "That window is already closed"));
    }
    match cmd {
        "focus" => {
            input::focus_window(id)?;
            seen(id);
        }
        "minimize" => input::minimize_window(id),
        "close" => input::close_window(id),
        "left" | "right" | "center" | "maximize" | "next-monitor" => input::place(id, cmd)?,
        _ => return Err(crate::tr!("잘못된 명령", "Unknown command")),
    }
    crate::log!("window {cmd}: {}", input::process_name(id));
    // a closing window may still be there for a moment
    std::thread::sleep(std::time::Duration::from_millis(if cmd == "close" { 300 } else { 60 }));
    Ok(list())
}

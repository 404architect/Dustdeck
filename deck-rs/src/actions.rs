//! Button actions and the button data sent to the tablet.

use crate::input;
use crate::lights::LIGHTS;
use crate::media::MEDIA;
use crate::util::{self, num, wide, OrMsg, Res};
use serde_json::{json, Value};
use std::thread::sleep;
use std::time::Duration;
use windows::core::PCWSTR;
use windows::Win32::UI::Shell::ShellExecuteW;
use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

/// Like os.startfile: files, folders, URLs, "shell:AppsFolder\..." app ids.
pub fn shell_open(target: &str, params: Option<&str>) -> Res<()> {
    let t = wide(target);
    let p = params.map(wide);
    let r = unsafe {
        ShellExecuteW(
            None,
            PCWSTR(wide("open").as_ptr()),
            PCWSTR(t.as_ptr()),
            p.as_ref().map_or(PCWSTR::null(), |p| PCWSTR(p.as_ptr())),
            PCWSTR::null(),
            SW_SHOWNORMAL,
        )
    };
    if r.0 as isize <= 32 {
        return Err(crate::tr!("열지 못했어요: {target}", "Couldn't open: {target}"));
    }
    Ok(())
}

/// The programs an action is meant for ("app": exe name or list of them), lower case.
fn action_apps(action: &Value) -> Vec<String> {
    match action.get("app") {
        Some(Value::String(a)) => vec![a.to_lowercase()],
        Some(Value::Array(l)) => l.iter().filter_map(Value::as_str).map(str::to_lowercase).collect(),
        _ => vec![],
    }
}

/// Of these programs, the one whose window was in front most recently (windows are listed
/// front to back), or None if none has a window.
pub fn most_recent_app(apps: &[String]) -> Option<String> {
    input::list_windows(None).into_iter().map(|(w, _)| input::process_name(w)).find(|p| apps.contains(p))
}

/// A hotkey meant for one program first brings that program's window to the front, so the
/// keys don't land in whatever was in front before.
fn focus_app(action: &Value) -> Res<()> {
    let apps = action_apps(action);
    if apps.is_empty() || apps.contains(&input::process_name(input::foreground())) {
        return Ok(());
    }
    let win = input::list_windows(None).into_iter().find(|(w, _)| apps.contains(&input::process_name(*w)));
    let Some((hwnd, _)) = win else {
        let name = util::s(action, "app_name");
        return Err(crate::tr!("{} 창이 없어요", "No {} window is open", if name.is_empty() { apps[0].as_str() } else { name }));
    };
    input::focus_window(hwnd)?;
    sleep(Duration::from_millis(150));
    Ok(())
}

pub fn run_action(action: &Value, cfg: &Value) -> Res<()> {
    match util::s(action, "type") {
        "hotkey" => {
            focus_app(action)?;
            input::send_hotkey(util::s(action, "keys"), num(action.get("repeat")).unwrap_or(1.0) as u32)
        }
        "text" => input::type_text(util::s(action, "text")),
        // the window in front: left / right half, maximize (toggle), restore, minimize
        "window" => input::window_cmd(action.get("cmd").and_then(Value::as_str).unwrap_or("maximize")),
        "open" => shell_open(&util::expand_env(util::s(action, "target")), None),
        "run" => {
            use std::os::windows::process::CommandExt;
            let mut cmd = std::process::Command::new(util::expand_env(util::s(action, "path")));
            for a in action.get("args").and_then(Value::as_array).into_iter().flatten() {
                cmd.arg(util::expand_env(a.as_str().unwrap_or("")));
            }
            if let Some(cwd) = action.get("cwd").and_then(Value::as_str) {
                cmd.current_dir(cwd);
            }
            cmd.creation_flags(0x0000_0008 | 0x0000_0200); // DETACHED | NEW_PROCESS_GROUP
            cmd.spawn().map(|_| ()).msg()
        }
        "light" => LIGHTS.run(action, cfg),
        "media" => MEDIA.command(action.get("cmd").and_then(Value::as_str).unwrap_or("playpause"), action.get("value")),
        "multi" => {
            let delay = num(action.get("delay")).unwrap_or(80.0) as u64;
            for a in action.get("actions").and_then(Value::as_array).into_iter().flatten() {
                run_action(a, cfg)?;
                sleep(Duration::from_millis(delay));
            }
            Ok(())
        }
        "wol" => crate::nas::wake(util::s(action, "mac")),
        "nas" => crate::nas::power(util::s(action, "cmd")),
        "page" => Ok(()), // handled by the tablet
        "sound" => crate::sound::run(action),
        "obs" => crate::obs::run(action, cfg),
        other => Err(format!("unknown action type: {other}")),
    }
}

fn public_buttons(src: Option<&Value>, names: &[String]) -> Vec<Value> {
    let mut out = vec![];
    for b in src.and_then(Value::as_array).into_iter().flatten() {
        if b.is_null() || b.as_object().is_some_and(|o| o.is_empty()) {
            out.push(Value::Null); // empty slot keeps its place in the grid
            continue;
        }
        let a = b.get("action").cloned().unwrap_or(Value::Null);
        let mut item = json!({"label": util::s(b, "label"), "sub": util::s(b, "sub"),
                              "color": util::s(b, "color"), "icon": util::s(b, "icon")});
        // "confirm": needs a second tap on the tablet; "done": message shown when it worked
        if b.get("confirm").and_then(Value::as_bool).unwrap_or(false) {
            item["confirm"] = json!(true);
        }
        if !util::s(b, "done").is_empty() {
            item["done"] = json!(util::s(b, "done"));
        }
        if util::s(&a, "type") == "page" {
            if let Some(i) = names.iter().position(|n| n == util::s(&a, "page")) {
                item["goto"] = json!(i);
            }
        }
        // the sound sheet opens on the tablet itself
        if util::s(&a, "type") == "sound" && matches!(util::s(&a, "cmd"), "" | "panel") {
            item["sound"] = json!(true);
        }
        // OBS buttons light up while their scene is on air, recording runs, the input is muted...
        if util::s(&a, "type") == "obs" {
            let cmd = util::s(&a, "cmd");
            let key = match cmd {
                "scene" => util::s(&a, "scene").to_string(),
                "mute" => util::s(&a, "input").to_string(),
                "source" => format!("{}/{}", util::s(&a, "scene"), util::s(&a, "source")),
                _ => String::new(),
            };
            item["obs"] = json!({"cmd": cmd, "key": key});
        }
        if util::s(&a, "type") == "light" {
            if let Some(l) = a.get("light").and_then(Value::as_str).filter(|l| *l != "all" && *l != "*") {
                item["light"] = json!(l);
                item["show_bright"] = json!(a.get("cmd").and_then(Value::as_str).unwrap_or("toggle") == "toggle");
            }
        }
        out.push(item);
    }
    out
}

/// What the tablet needs to draw the panel. Actions stay on the server.
pub fn public_deck(cfg: &Value, version: &str) -> Value {
    let pages = cfg.get("pages").and_then(Value::as_array).cloned().unwrap_or_default();
    let names: Vec<String> = pages.iter().map(|p| util::s(p, "name").to_string()).collect();
    let or = |v: Option<&Value>, d: i64| v.and_then(Value::as_i64).filter(|x| *x > 0).unwrap_or(d);
    let out: Vec<Value> = pages
        .iter()
        .map(|p| {
            let ty = p.get("type").and_then(Value::as_str).unwrap_or("buttons");
            // pages with the same "group" share one tab-bar tile, with tabs above the page
            let mut item = json!({"name": util::s(p, "name"), "type": ty, "icon": util::s(p, "icon"), "group": util::s(p, "group"),
                                  "columns": or(p.get("columns"), 4), "rows": or(p.get("rows"), 5),
                                  "buttons": public_buttons(p.get("buttons"), &names)});
            // A page with sections shows a menu on the left; each menu item has its own key grid.
            if let Some(secs) = p.get("sections").and_then(Value::as_array).filter(|s| !s.is_empty()) {
                item["sections"] = secs
                    .iter()
                    .map(|sec| {
                        // Menus with the same "group" share one menu item on the tablet, as tabs.
                        // "apps": the programs its buttons drive, so the tablet can open the tab
                        // for the one in use.
                        let mut apps: Vec<String> = vec![];
                        for b in sec.get("buttons").and_then(Value::as_array).into_iter().flatten() {
                            for a in action_apps(b.get("action").unwrap_or(&Value::Null)) {
                                if !apps.contains(&a) {
                                    apps.push(a);
                                }
                            }
                        }
                        json!({"name": util::s(sec, "name"), "icon": util::s(sec, "icon"), "group": util::s(sec, "group"),
                               "type": sec.get("type").and_then(Value::as_str).unwrap_or("buttons"),
                               "columns": or(sec.get("columns"), 4), "rows": or(sec.get("rows"), 4),
                               "apps": apps, "buttons": public_buttons(sec.get("buttons"), &names)})
                    })
                    .collect();
            }
            item
        })
        .collect();
    json!({"title": cfg.get("title").and_then(Value::as_str).unwrap_or("Dustdeck"),
           "night": cfg.get("night").cloned().unwrap_or(Value::Null), "version": version, "pages": out})
}

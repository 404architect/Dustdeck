//! Button actions and the button data sent to the tablet.

use crate::input;
use crate::lights::LIGHTS;
use crate::media::MEDIA;
#[cfg(windows)]
use crate::util::wide;
use crate::util::{self, num, OrMsg, Res};
use serde_json::{json, Value};
use std::thread::sleep;
use std::time::Duration;
#[cfg(windows)]
use windows::core::PCWSTR;
#[cfg(windows)]
use windows::Win32::UI::Shell::ShellExecuteW;
#[cfg(windows)]
use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

/// macOS: files, folders, URLs and .app bundles go to `open`; a bare name ("Safari") is an app name.
#[cfg(not(windows))]
pub fn shell_open(target: &str, _params: Option<&str>) -> Res<()> {
    let mut cmd = std::process::Command::new("open");
    if !target.contains("://") && !target.starts_with(['/', '~', '.']) && !target.starts_with("mailto:") && !std::path::Path::new(target).exists() {
        cmd.arg("-a");
    }
    let out = cmd.arg(target).output().msg()?;
    if out.status.success() {
        Ok(())
    } else {
        let why = String::from_utf8_lossy(&out.stderr).trim().to_string();
        Err(crate::tr!("열지 못했어요: {target} {why}", "Couldn't open: {target} {why}"))
    }
}

/// macOS "run" buttons: a program with its arguments, or (no arguments, spaces in the text) a
/// shell command line, run with `sh -c`. Starts it and does not wait.
#[cfg(not(windows))]
fn run_program(action: &Value) -> Res<()> {
    use std::os::unix::process::CommandExt;
    let path = util::expand_env(util::s(action, "path"));
    let args: Vec<String> = action.get("args").and_then(Value::as_array).into_iter().flatten()
        .map(|a| util::expand_env(a.as_str().unwrap_or(""))).collect();
    let mut cmd = if path.ends_with(".app") {
        let mut c = std::process::Command::new("open");
        c.arg(&path);
        if !args.is_empty() {
            c.arg("--args").args(&args);
        }
        c
    } else if args.is_empty() && path.contains(' ') && !std::path::Path::new(&path).exists() {
        let mut c = std::process::Command::new("sh");
        c.arg("-c").arg(&path);
        c
    } else {
        let mut c = std::process::Command::new(&path);
        c.args(&args);
        c
    };
    if let Some(cwd) = action.get("cwd").and_then(Value::as_str) {
        cmd.current_dir(cwd);
    }
    cmd.process_group(0);
    cmd.spawn().map(|_| ()).msg()
}

/// Like os.startfile: files, folders, URLs, "shell:AppsFolder\..." app ids.
#[cfg(windows)]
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

/// What the editor's page title says in each language (web/edit.html, web/i18n*.js).
const EDITOR_TITLES: [&str; 5] = ["버튼 편집", "button editor", "ボタン編集", "Tasteneditor", "Editor de botones"];

/// The browser window showing the editor, found by its page title.
fn editor_window() -> Option<input::Hwnd> {
    input::list_windows(None).into_iter()
        .find(|(_, t)| t.contains("Dustdeck") && EDITOR_TITLES.iter().any(|e| t.contains(e)))
        .map(|(hwnd, _)| hwnd)
}

/// Shows the editor: brings an editor window that is already open to the front, and only opens a
/// new browser tab when there is none. A new tab is raised too once it has loaded, since Windows
/// won't let a background program raise a window (the browser would only blink on the taskbar).
pub fn open_editor(port: u64) -> Res<()> {
    open_editor_at(port, "")
}

/// A panel the editor that is already open should switch to; it picks it up on its next
/// version check (every 2 seconds) and it is handed out once.
pub static EDITOR_PANEL: std::sync::Mutex<String> = std::sync::Mutex::new(String::new());

/// The same, opening on one of the editor's panels ("settings"): a new tab through its address,
/// an open one through EDITOR_PANEL.
pub fn open_editor_at(port: u64, panel: &str) -> Res<()> {
    if let Some(hwnd) = editor_window() {
        if let Ok(mut p) = EDITOR_PANEL.lock() { *p = panel.to_string(); }
        return input::focus_window(hwnd);
    }
    let hash = if panel.is_empty() { String::new() } else { format!("#{panel}") };
    shell_open(&format!("http://127.0.0.1:{port}/edit{hash}"), None)?;
    std::thread::spawn(|| {
        for _ in 0..20 {
            sleep(Duration::from_millis(250));
            if let Some(hwnd) = editor_window() {
                let _ = input::focus_window(hwnd);
                return;
            }
        }
    });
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
        return Err(crate::tr!("{} 윈도우가 없어요", "No {} window is open", if name.is_empty() { apps[0].as_str() } else { name }));
    };
    input::focus_window(hwnd)?;
    sleep(Duration::from_millis(150));
    Ok(())
}

/// {"type": "http", "url": "...", "method": "POST", "headers": {"Authorization": "Bearer ..."},
/// "body": "text" or {json}}: a web request (Home Assistant, n8n, a webhook). Any 2xx answer is success.
fn http_action(action: &Value) -> Res<()> {
    let url = util::expand_env(util::s(action, "url"));
    let method = match util::s(action, "method").to_uppercase().as_str() {
        "" => "GET".to_string(),
        m @ ("GET" | "POST" | "PUT" | "PATCH" | "DELETE") => m.to_string(),
        m => return Err(crate::tr!("지원하지 않는 방식: {m}", "Unsupported method: {m}")),
    };
    let mut headers: Vec<(String, String)> = action
        .get("headers")
        .and_then(Value::as_object)
        .map(|o| o.iter().map(|(k, v)| (k.clone(), v.as_str().map(String::from).unwrap_or_else(|| v.to_string()))).collect())
        .unwrap_or_default();
    let body = match action.get("body") {
        None | Some(Value::Null) => None,
        Some(Value::String(t)) => Some(t.clone().into_bytes()),
        Some(v) => {
            if !headers.iter().any(|(k, _)| k.eq_ignore_ascii_case("content-type")) {
                headers.push(("Content-Type".into(), "application/json".into()));
            }
            Some(v.to_string().into_bytes())
        }
    };
    let r = crate::net::request(&method, &url, &headers, body.as_deref(), 10)?;
    if (200..300).contains(&r.status) {
        Ok(())
    } else {
        Err(crate::tr!("서버가 {}(으)로 답했어요", "The server answered {}", r.status))
    }
}

pub fn run_action(action: &Value, cfg: &Value) -> Res<()> {
    match util::s(action, "type") {
        "hotkey" => {
            focus_app(action)?;
            input::send_key_as_typed(util::s(action, "keys"), num(action.get("repeat")).unwrap_or(1.0) as u32)
        }
        "text" => input::type_text(util::s(action, "text")),
        // the window in front: left / right half, maximize (toggle), restore, minimize
        // a screenshot: "screen" | "monitor" (+ "monitor": n) | "window" | "scroll", saved in Pictures\Dustdeck
        "capture" => {
            let n = action.get("monitor").and_then(Value::as_u64).unwrap_or(1) as usize;
            match util::s(action, "cmd") {
                "scroll" => crate::capture::scroll_shot(),
                "again" => crate::capture::again(),
                "pick" => crate::capture::pick().map(|_| String::new()),
                c => crate::capture::take(if c.is_empty() { "screen" } else { c }, n),
            }
            .map(|_| ())
        }
        // a saved monitor layout (cfg.displays, by name); it undoes itself unless kept
        "display" => {
            let name = util::s(action, "name");
            let saved = cfg.get("displays").and_then(Value::as_array).into_iter().flatten().find(|d| util::s(d, "name") == name);
            let Some(saved) = saved else {
                return Err(crate::tr!("저장한 모니터 구성 '{name}'이(가) 없어요", "There is no saved monitor layout '{name}'"));
            };
            crate::display::apply(saved)
        }
        // "layout": put the windows where a saved layout (cfg.layouts, by name) had them
        "window" if util::s(action, "cmd") == "layout" => {
            let name = util::s(action, "layout");
            let layout = cfg.get("layouts").and_then(Value::as_array).into_iter().flatten().find(|l| util::s(l, "name") == name);
            let Some(layout) = layout else {
                return Err(crate::tr!("저장한 배치 '{name}'이(가) 없어요", "There is no saved layout '{name}'"));
            };
            let (placed, missing) = input::apply_layout(layout.get("windows").and_then(Value::as_array).map(Vec::as_slice).unwrap_or(&[]))?;
            crate::log!("layout {name}: {placed} placed, {missing} not open");
            Ok(())
        }
        "window" => input::window_cmd(action.get("cmd").and_then(Value::as_str).unwrap_or("maximize")),
        "open" => shell_open(&util::expand_env(util::s(action, "target")), None),
        #[cfg(not(windows))]
        "run" => run_program(action),
        #[cfg(windows)]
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
        // a pause inside a sequence ("multi"), at most a minute
        "wait" => {
            sleep(Duration::from_millis(num(action.get("ms")).unwrap_or(500.0).clamp(0.0, 60_000.0) as u64));
            Ok(())
        }
        "wol" => crate::nas::wake(util::s(action, "mac")),
        "nas" => crate::nas::power(util::s(action, "cmd")),
        "page" => Ok(()), // handled by the tablet
        "sound" => crate::sound::run(action),
        "obs" => crate::obs::run(action, cfg),
        "discord" => crate::discord::run(action),
        "pc" => crate::pc::run(action),
        // shows the weather (the tablet draws it); a press asks again now
        "weather" => {
            crate::weather::refresh(crate::weather::city(cfg));
            Ok(())
        }
        "http" => http_action(action),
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
        // "w", "h": how many cells across and down it takes (absent: one)
        let span = |k: &str| b.get(k).and_then(Value::as_u64).filter(|n| (2..=8).contains(n));
        // "widget": something shown in the cells instead of a button (the tablet draws it)
        if !util::s(b, "widget").is_empty() {
            out.push(json!({"widget": util::s(b, "widget"), "label": util::s(b, "label"), "opt": b.get("opt").cloned().unwrap_or(json!({})),
                            "color": crate::theme::color(&util::s(b, "color")), "w": span("w").unwrap_or(1), "h": span("h").unwrap_or(1)}));
            continue;
        }
        let a = b.get("action").cloned().unwrap_or(Value::Null);
        // "exe": the program's own icon, taken from Windows (a line icon if there is none)
        let exe = if util::s(b, "icon") == "exe" { crate::appicon::icon_file(&a) } else { None };
        let icon = match (util::s(b, "icon"), &exe) {
            (_, Some(n)) => format!("img:{n}"),
            ("exe", None) => "window".to_string(),
            (_, None) => icon_of(b),
        };
        let mut item = json!({"label": util::s(b, "label"), "sub": util::s(b, "sub"),
                              "color": crate::theme::color(&util::s(b, "color")), "icon": icon});
        if exe.is_some() {
            item["exe"] = json!(true);
        }
        for k in ["w", "h"] {
            if let Some(n) = span(k) {
                item[k] = json!(n);
            }
        }
        // a program button shows how many of that program's notifications wait on the PC
        if let Some(app) = crate::appicon::app_id(&a) {
            item["app"] = json!(app);
        }
        // without a color of its own, the kind of thing it does picks a quiet background
        if util::s(b, "color").is_empty() {
            item["cat"] = json!(crate::appicon::category(&a));
        }
        // "confirm": needs a second tap on the tablet; "done": message shown when it worked
        // "holdToRun": runs only when held down (a tap just says so), for buttons not to press by accident
        if b.get("holdToRun").and_then(Value::as_bool).unwrap_or(false) {
            item["holdrun"] = json!(true);
        } else if b.get("confirm").and_then(Value::as_bool).unwrap_or(false) {
            item["confirm"] = json!(true);
        }
        if !util::s(b, "done").is_empty() {
            item["done"] = json!(util::s(b, "done"));
        }
        // "hold": a second action run when the button is held down instead of tapped
        if b.get("hold").and_then(|h| h.get("type")).and_then(Value::as_str).is_some_and(|t| !t.is_empty()) {
            item["hold"] = json!(true);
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
        if util::s(&a, "type") == "weather" {
            item["weather"] = json!(true);
        }
        // dark mode, pointer acceleration and "keep awake" light up while on; the pointer speed shows its number
        if util::s(&a, "type") == "pc" && ["theme", "mouse-accel", "mouse-speed", "awake"].contains(&util::s(&a, "cmd")) {
            let screen = util::s(&a, "cmd") == "awake" && a.get("screen").and_then(Value::as_bool).unwrap_or(false);
            item["pc"] = json!(if screen { "awake-screen" } else { util::s(&a, "cmd") });
        }
        // Discord buttons light up while muted / deafened
        if util::s(&a, "type") == "discord" {
            item["discord"] = json!(if util::s(&a, "cmd") == "deafen" { "deafen" } else { "mute" });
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

/// The icon as the tablet gets it: a picture only by a name this program gives ("img:0123456789ab.png").
fn icon_of(v: &Value) -> String {
    let i = util::s(v, "icon");
    let good = i.strip_prefix("img:").is_none_or(|n| n.len() == 16 && n.ends_with(".png") && n.bytes().take(12).all(|c| c.is_ascii_hexdigit()));
    if good { i.to_string() } else { String::new() }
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
            let mut item = json!({"name": util::s(p, "name"), "type": ty, "icon": icon_of(p), "group": util::s(p, "group"),
                                  "columns": or(p.get("columns"), 4), "rows": or(p.get("rows"), 5),
                                  "face": util::s(p, "face"),
                                  // the ready-made page it came from ("status"): a tap on such a widget opens it
                                  "tpl": util::s(p, "tpl"),
                                  "apps": page_apps(p), "buttons": public_buttons(p.get("buttons"), &names),
                                  // left menu item height: small, normal (default), large or fit
                                  "menuSize": util::s(p, "menuSize"),
                                  // never offer to follow the PC away from this page ("don't ask on this tab")
                                  "stay": p.get("stay").and_then(Value::as_bool).unwrap_or(false),
                                  // never turn to this page for the program in front
                                  "noFollow": p.get("noFollow").and_then(Value::as_bool).unwrap_or(false),
                                  // switched off: kept in deck.json, left out of the tablet's tab bar
                                  "hidden": p.get("hidden").and_then(Value::as_bool).unwrap_or(false)});
            // A page with sections shows a menu on the left; each menu item has its own key grid.
            if let Some(secs) = p.get("sections").and_then(Value::as_array).filter(|s| !s.is_empty()) {
                item["sections"] = secs
                    .iter()
                    .map(|sec| {
                        // Menus with the same "group" share one menu item on the tablet, as tabs.
                        // "apps": the programs its buttons drive, so the tablet can open the tab
                        // for the one in use.
                        let apps = page_apps(sec);
                        json!({"name": util::s(sec, "name"), "icon": icon_of(sec), "group": util::s(sec, "group"),
                               "type": sec.get("type").and_then(Value::as_str).unwrap_or("buttons"),
                               "columns": or(sec.get("columns"), 4), "rows": or(sec.get("rows"), 4),
                               "face": util::s(sec, "face"),
                               "apps": apps, "buttons": public_buttons(sec.get("buttons"), &names),
                               "stay": sec.get("stay").and_then(Value::as_bool).unwrap_or(false),
                               "noFollow": sec.get("noFollow").and_then(Value::as_bool).unwrap_or(false),
                               // switched off: kept in deck.json, left out of the tablet's menu
                               "hidden": sec.get("hidden").and_then(Value::as_bool).unwrap_or(false)})
                    })
                    .collect();
            }
            item
        })
        .collect();
    let icons = crate::iconpack::used(&json!(out));
    json!({"title": cfg.get("title").and_then(Value::as_str).unwrap_or("Dustdeck"),
           "night": cfg.get("night").cloned().unwrap_or(Value::Null),
           "autopage": cfg.get("autopage").and_then(Value::as_bool).unwrap_or(false),
           // where the tab bar goes when the tablet lies on its side: left (absent), right or bottom
           "tabSide": cfg.get("tabSide").and_then(Value::as_str).unwrap_or("left"),
           // that side bar in one or two columns (absent: two only when one would be cramped)
           "railCols": cfg.get("railCols").and_then(Value::as_u64).filter(|n| *n == 1 || *n == 2).map_or(Value::Null, |n| json!(n)),
           // both left bars (tabs and a page's menu), buttons and names: "small" or "large" (absent: normal)
           // cells of the side bar left empty on purpose (the editor's free placement)
           "railGaps": cfg.get("railGaps").and_then(Value::as_array)
               .map(|g| g.iter().filter_map(Value::as_u64).filter(|n| *n < 200).collect::<Vec<_>>()).unwrap_or_default(),
           // the cell of the editor gear among the side tabs (absent: after the last tab)
           "railEdit": cfg.get("railEdit").and_then(Value::as_u64).filter(|n| *n < 200).map_or(Value::Null, |n| json!(n)),
           "navSize": cfg.get("navSize").and_then(Value::as_str).filter(|v| *v == "small" || *v == "large").map_or(Value::Null, |v| json!(v)),
           // minutes untouched before the idle screen (clock) comes up; 0 = never, absent = 10
           "idle": cfg.get("idle").and_then(Value::as_i64).map_or(Value::Null, |m| json!(m.max(0))),
           // the idle clock's look: {"font": "thin" | "bold" | "round" | "serif" | "mono", "size": "s" | "m" | "l" | "xl"}
           "clock": cfg.get("clock").cloned().unwrap_or(Value::Null),
           // the photo frame behind the idle clock: only whether it is on and how often it turns
           // (the folder stays on the PC); absent when no folder is set
           "photos": cfg.get("photos").filter(|p| !crate::util::s(p, "folder").trim().is_empty())
               .map_or(Value::Null, |p| json!({"seconds": p["seconds"].as_u64().filter(|s| *s >= 5).unwrap_or(30)})),
           // the shape of the buttons (style.css .look-*), the picture behind them, and paging by swipe
           "skin": util::s(cfg, "skin"), "look": util::s(cfg, "look"), "bg": util::s(cfg, "bg"), "bgDim": cfg.get("bgDim").and_then(Value::as_u64).filter(|n| *n <= 90).map_or(Value::Null, |n| json!(n)),
           "tabletEdit": crate::tabedit::allowed(cfg),
           // the skins' small movements: while music plays, and the picture on the hour
           "motion": cfg.get("motion").and_then(Value::as_bool).unwrap_or(true),
           "swipe": cfg.get("swipe").and_then(Value::as_bool).unwrap_or(true),
           // drawings of the collection icons this deck uses (iconpack.rs)
           "icons": icons,
           "version": version, "pages": out})
}

/// The programs a page's (or menu item's) buttons drive: its own "apps" list if it has one,
/// otherwise every "app" named by its buttons. Used to open the right tab, and to follow the
/// program in front when "autopage" is on.
fn page_apps(p: &Value) -> Vec<String> {
    if let Some(list) = p.get("apps").and_then(Value::as_array) {
        return list.iter().filter_map(Value::as_str).map(str::to_lowercase).filter(|a| !a.is_empty()).collect();
    }
    let mut apps: Vec<String> = vec![];
    for b in p.get("buttons").and_then(Value::as_array).into_iter().flatten() {
        for a in action_apps(b.get("action").unwrap_or(&Value::Null)) {
            if !apps.contains(&a) {
                apps.push(a);
            }
        }
    }
    apps
}

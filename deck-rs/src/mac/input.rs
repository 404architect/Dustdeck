//! macOS twin of input.rs: keyboard and mouse events through Quartz (CGEvent), and the open
//! windows through System Events (osascript). Same functions as the Windows module.
//!
//! Sending events needs the Accessibility permission (System Settings > Privacy & Security >
//! Accessibility). Listing and moving windows needs the Automation permission for System Events,
//! which macOS asks for the first time.
//!
//! A "window" here is an application: its id (Hwnd) is the process id, its title the title of
//! its front window. That is what the tablet's window page and the "app" field of buttons need.

use crate::util::{OrMsg, Res};
use core_graphics::display::CGDisplay;
use core_graphics::event::{CGEvent, CGEventFlags, CGEventTapLocation, CGEventType, CGMouseButton, EventField, ScrollEventUnit};
use core_graphics::event_source::{CGEventSource, CGEventSourceStateID};
use core_graphics::geometry::CGPoint;
use std::ffi::c_void;
use std::sync::Mutex;
use std::thread::sleep;
use std::time::{Duration, Instant};

#[link(name = "ApplicationServices", kind = "framework")]
extern "C" {
    fn AXIsProcessTrusted() -> u8;
    fn AXIsProcessTrustedWithOptions(options: *const c_void) -> u8;
}

// ---------------------------------------------------------------- osascript

/// Runs AppleScript and returns what it printed. Gives up after `secs` seconds (a permission
/// prompt nobody answers would otherwise block for ever).
pub fn osa_timeout(script: &str, secs: u64) -> Res<String> {
    let child = std::process::Command::new("osascript")
        .args(["-e", script])
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .spawn()
        .msg()?;
    let pid = child.id();
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let _ = tx.send(child.wait_with_output());
    });
    let out = match rx.recv_timeout(Duration::from_secs(secs)) {
        Ok(r) => r.msg()?,
        Err(_) => {
            unsafe { libc::kill(pid as i32, libc::SIGKILL) };
            return Err(crate::tr!(
                "맥이 응답하지 않아요 (권한 창이 떠 있는지 확인해 보세요)",
                "The Mac didn't answer (check whether a permission dialog is waiting)"
            ));
        }
    };
    if out.status.success() {
        return Ok(String::from_utf8_lossy(&out.stdout).trim_end_matches(['\n', '\r']).to_string());
    }
    let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
    if err.contains("-1743") || err.contains("not authorized") {
        return Err(crate::tr!(
            "자동화 권한이 필요해요: 시스템 설정 > 개인정보 보호 및 보안 > 자동화에서 Dustdeck를 켜 주세요",
            "Automation permission needed: turn Dustdeck on in System Settings > Privacy & Security > Automation"
        ));
    }
    if err.contains("-25211") || err.contains("assistive") {
        return Err(crate::tr!(
            "손쉬운 사용 권한이 필요해요: 시스템 설정 > 개인정보 보호 및 보안 > 손쉬운 사용에서 Dustdeck를 켜 주세요",
            "Accessibility permission needed: turn Dustdeck on in System Settings > Privacy & Security > Accessibility"
        ));
    }
    Err(err)
}

pub fn osa(script: &str) -> Res<String> {
    osa_timeout(script, 8)
}

/// Text for the inside of an AppleScript string literal.
pub fn osa_quote(s: &str) -> String {
    s.replace('\\', "\\\\").replace('"', "\\\"")
}

// ---------------------------------------------------------------- permission

/// Posting events silently does nothing without the Accessibility permission, so check first:
/// the first time, macOS shows its own prompt and the log says what to do.
fn ensure_trusted() -> Res<()> {
    static ASKED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
    if unsafe { AXIsProcessTrusted() } != 0 {
        return Ok(());
    }
    if !ASKED.swap(true, std::sync::atomic::Ordering::Relaxed) {
        use core_foundation::base::TCFType;
        use core_foundation::boolean::CFBoolean;
        use core_foundation::dictionary::CFDictionary;
        use core_foundation::string::CFString;
        let key = CFString::new("AXTrustedCheckOptionPrompt");
        let opts = CFDictionary::from_CFType_pairs(&[(key.as_CFType(), CFBoolean::true_value().as_CFType())]);
        unsafe { AXIsProcessTrustedWithOptions(opts.as_concrete_TypeRef() as *const c_void) };
        crate::log!("Accessibility permission is missing: keys and mouse events from the tablet are ignored until Dustdeck is allowed in System Settings > Privacy & Security > Accessibility");
    }
    Err(crate::tr!(
        "손쉬운 사용 권한이 필요해요: 시스템 설정 > 개인정보 보호 및 보안 > 손쉬운 사용에서 Dustdeck를 켠 뒤 다시 실행해 주세요",
        "Accessibility permission needed: turn Dustdeck on in System Settings > Privacy & Security > Accessibility, then start it again"
    ))
}

fn source() -> Res<CGEventSource> {
    CGEventSource::new(CGEventSourceStateID::HIDSystemState).map_err(|_| crate::tr!("입력 이벤트를 만들지 못했어요", "Couldn't create an input event"))
}

// ---------------------------------------------------------------- keys

/// Virtual key codes (ANSI layout) for the key names the editor offers.
fn keycode(name: &str) -> Option<u16> {
    let v = match name {
        "enter" => 36,
        "esc" | "escape" => 53,
        "space" => 49,
        "tab" => 48,
        "backspace" => 51,
        "delete" | "del" => 117,
        "insert" => 114,
        "home" => 115,
        "end" => 119,
        "pageup" => 116,
        "pagedown" => 121,
        "left" => 123,
        "right" => 124,
        "down" => 125,
        "up" => 126,
        "capslock" => 57,
        "printscreen" => 105, // F13, where Mac keyboards have it
        "numdot" => 65,
        "nummul" => 67,
        "numadd" => 69,
        "numdiv" => 75,
        "numsub" => 78,
        "minus" | "-" => 27,
        "equal" | "=" | "plus" => 24,
        "comma" | "," => 43,
        "period" | "." => 47,
        "slash" | "/" => 44,
        "semicolon" | ";" => 41,
        "quote" | "'" => 39,
        "[" => 33,
        "]" => 30,
        "backslash" | "\\" => 42,
        "grave" | "`" => 50,
        _ => {
            if let Some(n) = name.strip_prefix("num").and_then(|d| d.parse::<usize>().ok()) {
                if n <= 9 {
                    return Some([82, 83, 84, 85, 86, 87, 88, 89, 91, 92][n]);
                }
            }
            if let Some(n) = name.strip_prefix('f').and_then(|d| d.parse::<usize>().ok()) {
                if (1..=20).contains(&n) {
                    return Some([122, 120, 99, 118, 96, 97, 98, 100, 101, 109, 103, 111, 105, 107, 113, 106, 64, 79, 80, 90][n - 1]);
                }
            }
            let c = name.as_bytes();
            if c.len() == 1 {
                let table: &[(u8, u16)] = &[
                    (b'a', 0), (b'b', 11), (b'c', 8), (b'd', 2), (b'e', 14), (b'f', 3), (b'g', 5), (b'h', 4), (b'i', 34),
                    (b'j', 38), (b'k', 40), (b'l', 37), (b'm', 46), (b'n', 45), (b'o', 31), (b'p', 35), (b'q', 12),
                    (b'r', 15), (b's', 1), (b't', 17), (b'u', 32), (b'v', 9), (b'w', 13), (b'x', 7), (b'y', 16), (b'z', 6),
                    (b'0', 29), (b'1', 18), (b'2', 19), (b'3', 20), (b'4', 21), (b'5', 23), (b'6', 22), (b'7', 26), (b'8', 28), (b'9', 25),
                ];
                return table.iter().find(|(k, _)| *k == c[0]).map(|(_, v)| *v);
            }
            return None;
        }
    };
    Some(v)
}

fn modifier(name: &str) -> Option<CGEventFlags> {
    Some(match name {
        "ctrl" | "control" => CGEventFlags::CGEventFlagControl,
        "shift" => CGEventFlags::CGEventFlagShift,
        "alt" | "option" | "opt" => CGEventFlags::CGEventFlagAlternate,
        "win" | "cmd" | "command" | "meta" | "super" => CGEventFlags::CGEventFlagCommand,
        _ => return None,
    })
}

fn post_key(code: u16, down: bool, flags: CGEventFlags) -> Res<()> {
    let ev = CGEvent::new_keyboard_event(source()?, code, down).map_err(|_| crate::tr!("키 이벤트를 만들지 못했어요", "Couldn't create a key event"))?;
    ev.set_flags(flags);
    ev.post(CGEventTapLocation::HID);
    Ok(())
}

/// The keys with no key code of their own on a Mac keyboard: volume and the media keys.
fn system_key(name: &str) -> Option<Res<()>> {
    let osa_ok = |s: &str| Some(osa(s).map(|_| ()));
    match name {
        "volumeup" => osa_ok("set volume output volume ((output volume of (get volume settings)) + 6)"),
        "volumedown" => osa_ok("set volume output volume ((output volume of (get volume settings)) - 6)"),
        "volumemute" => osa_ok("set volume output muted (not (output muted of (get volume settings)))"),
        "playpause" => Some(crate::media::MEDIA.command("playpause", None)),
        "nexttrack" => Some(crate::media::MEDIA.command("next", None)),
        "prevtrack" => Some(crate::media::MEDIA.command("prev", None)),
        _ => None,
    }
}

pub fn send_hotkey(combo: &str, repeat: u32) -> Res<()> {
    let combo = combo.replace(' ', "").to_lowercase();
    let names: Vec<&str> = combo.split('+').filter(|p| !p.is_empty()).collect();
    if names.len() == 1 {
        if let Some(r) = system_key(names[0]) {
            return r;
        }
    }
    let mut flags = CGEventFlags::CGEventFlagNull;
    let mut codes = vec![];
    for n in names {
        if let Some(f) = modifier(n) {
            flags |= f;
        } else {
            codes.push(keycode(n).ok_or(format!("unknown key: {n}"))?);
        }
    }
    if codes.is_empty() {
        return Err(crate::tr!("누를 키가 없어요", "No key to press"));
    }
    ensure_trusted()?;
    for i in 0..repeat.max(1) {
        for &c in &codes {
            post_key(c, true, flags)?;
        }
        for &c in codes.iter().rev() {
            post_key(c, false, flags)?;
        }
        if i + 1 < repeat {
            sleep(Duration::from_millis(30));
        }
    }
    Ok(())
}

pub fn type_text(text: &str) -> Res<()> {
    if text.is_empty() {
        return Ok(());
    }
    ensure_trusted()?;
    let none = CGEventFlags::CGEventFlagNull;
    let mut chunk = String::new();
    let flush = |chunk: &mut String| -> Res<()> {
        if chunk.is_empty() {
            return Ok(());
        }
        for down in [true, false] {
            let ev = CGEvent::new_keyboard_event(source()?, 0, down).map_err(|_| crate::tr!("키 이벤트를 만들지 못했어요", "Couldn't create a key event"))?;
            ev.set_string(chunk);
            ev.post(CGEventTapLocation::HID);
        }
        chunk.clear();
        sleep(Duration::from_millis(4));
        Ok(())
    };
    for ch in text.chars() {
        match ch {
            '\n' | '\r' | '\t' => {
                flush(&mut chunk)?;
                let code = if ch == '\t' { 48 } else { 36 };
                post_key(code, true, none)?;
                post_key(code, false, none)?;
            }
            c => {
                chunk.push(c);
                if chunk.chars().count() >= 10 {
                    flush(&mut chunk)?;
                }
            }
        }
    }
    flush(&mut chunk)
}

// ---------------------------------------------------------------- mouse (the remote page)

struct Mouse {
    left: bool,
    right: bool,
    middle: bool,
    /// the last button press: (button, when, how many in a row)
    last: Option<(&'static str, Instant, i64)>,
}
static MOUSE: Mutex<Mouse> = Mutex::new(Mouse { left: false, right: false, middle: false, last: None });

fn pointer() -> Res<CGPoint> {
    CGEvent::new(source()?).map(|e| e.location()).map_err(|_| crate::tr!("마우스 위치를 읽지 못했어요", "Couldn't read the pointer position"))
}

/// The rectangle all screens cover together, to keep the pointer on them.
fn screens() -> (f64, f64, f64, f64) {
    let mut r = (0.0f64, 0.0f64, 1.0f64, 1.0f64);
    let mut first = true;
    for id in CGDisplay::active_displays().unwrap_or_default() {
        let b = CGDisplay::new(id).bounds();
        let (x0, y0, x1, y1) = (b.origin.x, b.origin.y, b.origin.x + b.size.width, b.origin.y + b.size.height);
        r = if first { (x0, y0, x1, y1) } else { (r.0.min(x0), r.1.min(y0), r.2.max(x1), r.3.max(y1)) };
        first = false;
    }
    r
}

/// Moves the pointer by this many pixels.
pub fn mouse_move(dx: i32, dy: i32) -> Res<()> {
    if dx == 0 && dy == 0 {
        return Ok(());
    }
    ensure_trusted()?;
    let p = pointer()?;
    let (x0, y0, x1, y1) = screens();
    let at = CGPoint::new((p.x + dx as f64).clamp(x0, x1 - 1.0), (p.y + dy as f64).clamp(y0, y1 - 1.0));
    let (kind, button) = {
        let m = MOUSE.lock().unwrap();
        if m.left {
            (CGEventType::LeftMouseDragged, CGMouseButton::Left)
        } else if m.right {
            (CGEventType::RightMouseDragged, CGMouseButton::Right)
        } else if m.middle {
            (CGEventType::OtherMouseDragged, CGMouseButton::Center)
        } else {
            (CGEventType::MouseMoved, CGMouseButton::Left)
        }
    };
    let ev = CGEvent::new_mouse_event(source()?, kind, at, button).map_err(|_| crate::tr!("마우스 이벤트를 만들지 못했어요", "Couldn't create a mouse event"))?;
    ev.set_integer_value_field(EventField::MOUSE_EVENT_DELTA_X, dx as i64);
    ev.set_integer_value_field(EventField::MOUSE_EVENT_DELTA_Y, dy as i64);
    ev.post(CGEventTapLocation::HID);
    Ok(())
}

/// Scrolls: dy > 0 scrolls down (the content moves up), dx > 0 right; 120 is one wheel notch.
pub fn mouse_wheel(dx: i32, dy: i32) -> Res<()> {
    if dx == 0 && dy == 0 {
        return Ok(());
    }
    ensure_trusted()?;
    // a notch is about 48 pixels; pixel units scroll smoothly like a trackpad
    let px = |v: i32| -((v as f64) * 0.4).round() as i32;
    let ev = CGEvent::new_scroll_event(source()?, ScrollEventUnit::PIXEL, 2, px(dy), -px(dx), 0)
        .map_err(|_| crate::tr!("스크롤 이벤트를 만들지 못했어요", "Couldn't create a scroll event"))?;
    ev.post(CGEventTapLocation::HID);
    Ok(())
}

/// Presses and/or lets go of "left", "right" or "middle".
pub fn mouse_button(button: &str, down: bool, up: bool) -> Res<()> {
    ensure_trusted()?;
    let (name, d, u, b): (&'static str, CGEventType, CGEventType, CGMouseButton) = match button {
        "right" => ("right", CGEventType::RightMouseDown, CGEventType::RightMouseUp, CGMouseButton::Right),
        "middle" => ("middle", CGEventType::OtherMouseDown, CGEventType::OtherMouseUp, CGMouseButton::Center),
        _ => ("left", CGEventType::LeftMouseDown, CGEventType::LeftMouseUp, CGMouseButton::Left),
    };
    let at = pointer()?;
    let mut m = MOUSE.lock().unwrap();
    let mut clicks = m.last.map_or(1, |(_, _, n)| n.max(1));
    if down {
        // a second press soon after the first, in the same place, is a double click
        clicks = match m.last {
            Some((last, t, n)) if last == name && t.elapsed() < Duration::from_millis(500) => n + 1,
            _ => 1,
        };
        m.last = Some((name, Instant::now(), clicks));
    }
    for (kind, is_down) in [(d, true), (u, false)] {
        if (is_down && !down) || (!is_down && !up) {
            continue;
        }
        let ev = CGEvent::new_mouse_event(source()?, kind, at, b).map_err(|_| crate::tr!("마우스 이벤트를 만들지 못했어요", "Couldn't create a mouse event"))?;
        ev.set_integer_value_field(EventField::MOUSE_EVENT_CLICK_STATE, clicks);
        ev.post(CGEventTapLocation::HID);
        match name {
            "right" => m.right = is_down,
            "middle" => m.middle = is_down,
            _ => m.left = is_down,
        }
    }
    Ok(())
}

/// Letter shortcuts need no input source switching on a Mac (Command+letter always means the key).
pub fn send_letter_key(combo: &str) -> Res<()> {
    send_hotkey(combo, 1)
}

pub fn send_key_as_typed(combo: &str, repeat: u32) -> Res<()> {
    send_hotkey(combo, repeat)
}

// ---------------------------------------------------------------- windows (applications)

/// The process id of an application, standing in for a window handle.
pub type Hwnd = isize;

#[derive(Clone)]
struct Win {
    pid: Hwnd,
    app: String,
    title: String,
    front: bool,
    min: bool,
}

static WINDOWS: Mutex<Option<(Instant, Vec<Win>)>> = Mutex::new(None);
const FRESH: Duration = Duration::from_millis(1500);

fn forget() {
    *WINDOWS.lock().unwrap() = None;
}

/// Applications with a window (front one first), asked from System Events at most every 1.5 s.
fn windows() -> Vec<Win> {
    if let Some((t, v)) = WINDOWS.lock().unwrap().as_ref() {
        if t.elapsed() < FRESH {
            return v.clone();
        }
    }
    const SCRIPT: &str = r#"
tell application "System Events"
  set out to ""
  repeat with p in (every application process whose background only is false)
    set n to 0
    set t to ""
    set m to false
    try
      set n to count of windows of p
      if n > 0 then
        set t to name of window 1 of p
        if t is missing value then set t to ""
        set m to value of attribute "AXMinimized" of window 1 of p
      end if
    end try
    if n > 0 then set out to out & (unix id of p) & tab & (name of p) & tab & (frontmost of p) & tab & m & tab & t & linefeed
  end repeat
  return out
end tell"#;
    let list = match osa(SCRIPT) {
        Ok(text) => {
            let mut v: Vec<Win> = text
                .lines()
                .filter_map(|l| {
                    let mut f = l.splitn(5, '\t');
                    let pid = f.next()?.trim().parse::<Hwnd>().ok()?;
                    let app = f.next()?.to_string();
                    let front = f.next()? == "true";
                    let min = f.next()? == "true";
                    let title = f.next().unwrap_or("").to_string();
                    Some(Win { pid, app, title, front, min })
                })
                .collect();
            v.sort_by_key(|w| !w.front);
            v
        }
        Err(e) => {
            crate::log!("window list failed: {e}");
            vec![]
        }
    };
    *WINDOWS.lock().unwrap() = Some((Instant::now(), list.clone()));
    list
}

fn find(pid: Hwnd) -> Option<Win> {
    windows().into_iter().find(|w| w.pid == pid)
}

pub fn process_name(hwnd: Hwnd) -> String {
    find(hwnd).map(|w| w.app.to_lowercase()).unwrap_or_default()
}

pub fn exe_name(pid: u32) -> String {
    process_name(pid as Hwnd)
}

/// The application's name (a Mac has no exe paths to show).
pub fn exe_path_of(hwnd: Hwnd) -> String {
    find(hwnd).map(|w| w.app).unwrap_or_default()
}

pub fn exe_path(pid: u32) -> String {
    exe_path_of(pid as Hwnd)
}

pub fn window_title(hwnd: Hwnd) -> String {
    find(hwnd).map(|w| if w.title.is_empty() { w.app } else { w.title }).unwrap_or_default()
}

/// Applications with a window as (id, title), optionally only one program (lower-case name).
pub fn list_windows(process: Option<&str>) -> Vec<(Hwnd, String)> {
    windows()
        .into_iter()
        .filter(|w| process.map_or(true, |p| w.app.to_lowercase() == p))
        .map(|w| (w.pid, if w.title.is_empty() { w.app } else { w.title }))
        .collect()
}

pub fn alt_tab_windows() -> Vec<Hwnd> {
    windows().into_iter().map(|w| w.pid).collect()
}

pub fn is_minimized(hwnd: Hwnd) -> bool {
    find(hwnd).is_some_and(|w| w.min)
}

fn front_pid(pid: Hwnd) -> String {
    format!("first application process whose unix id is {pid}")
}

pub fn minimize_window(hwnd: Hwnd) {
    let s = format!(
        "tell application \"System Events\" to tell ({}) to set value of attribute \"AXMinimized\" of window 1 to true",
        front_pid(hwnd)
    );
    if let Err(e) = osa(&s) {
        crate::log!("minimize failed: {e}");
    }
    forget();
}

/// Presses the close button of the application's front window.
pub fn close_window(hwnd: Hwnd) {
    let s = format!(
        "tell application \"System Events\" to tell ({}) to click (first button of window 1 whose subrole is \"AXCloseButton\")",
        front_pid(hwnd)
    );
    if let Err(e) = osa(&s) {
        crate::log!("close failed: {e}");
    }
    forget();
}

pub fn foreground() -> Hwnd {
    windows().into_iter().find(|w| w.front).map(|w| w.pid).unwrap_or(0)
}

/// Brings the application to the front (and its window back from the Dock if it was minimized).
pub fn focus_window(hwnd: Hwnd) -> Res<()> {
    let s = format!(
        "tell application \"System Events\"\n set p to {}\n set frontmost of p to true\n try\n if value of attribute \"AXMinimized\" of window 1 of p then set value of attribute \"AXMinimized\" of window 1 of p to false\n end try\nend tell",
        front_pid(hwnd)
    );
    forget();
    osa(&s).map_err(|e| if e.is_empty() { crate::tr!("윈도우를 앞으로 가져오지 못했어요", "Couldn't bring the window to the front") } else { e })?;
    forget();
    sleep(Duration::from_millis(120));
    Ok(())
}

/// Always-on-top does not exist on macOS.
pub fn is_topmost(_hwnd: Hwnd) -> bool {
    false
}

pub fn toggle_topmost(_hwnd: Hwnd) -> Res<bool> {
    Err(crate::tr!("macOS에서는 항상 위로를 쓸 수 없어요", "Always on top is not available on macOS"))
}

pub fn is_fullscreen(hwnd: Hwnd) -> bool {
    let s = format!(
        "tell application \"System Events\" to tell ({}) to return (value of attribute \"AXFullScreen\" of window 1) as text",
        front_pid(hwnd)
    );
    osa(&s).map(|t| t == "true").unwrap_or(false)
}

// ---------------------------------------------------------------- window placement

/// The window in front: "left" / "right" half of the screen, "maximize" and "restore" (both press
/// the green zoom button), "minimize". "topmost" is not available on macOS.
pub fn window_cmd(cmd: &str) -> Res<()> {
    let front = "first application process whose frontmost is true";
    let script = match cmd {
        "maximize" | "restore" => format!(
            "tell application \"System Events\" to tell ({front}) to click (first button of window 1 whose subrole is \"AXZoomButton\")"
        ),
        "minimize" => format!("tell application \"System Events\" to tell ({front}) to set value of attribute \"AXMinimized\" of window 1 to true"),
        "left" | "right" => format!(
            "tell application \"Finder\" to set b to bounds of window of desktop\n\
             set w to item 3 of b\n\
             set h to item 4 of b\n\
             set x to {}\n\
             tell application \"System Events\"\n\
             tell window 1 of ({front})\n\
             set position to {{x, 25}}\n\
             set size to {{w div 2, h - 25}}\n\
             end tell\n\
             end tell",
            if cmd == "left" { "0" } else { "(w div 2)" }
        ),
        "topmost" => return Err(crate::tr!("macOS에서는 항상 위로를 쓸 수 없어요", "Always on top is not available on macOS")),
        _ => return Err(format!("unknown window cmd: {cmd}")),
    };
    osa(&script).map(|_| ())?;
    forget();
    Ok(())
}

/// Arranging a given window (by id) is Windows-only for now: the window page hides the choices.
pub fn place(hwnd: Hwnd, cmd: &str) -> Res<()> {
    match cmd {
        "minimize" => {
            minimize_window(hwnd);
            Ok(())
        }
        _ => Err(crate::tr!("macOS에서는 아직 쓸 수 없어요", "Not available on macOS yet")),
    }
}

/// Only used to offer "to the other monitor", which macOS doesn't have yet.
pub fn monitor_count() -> usize {
    1
}

/// Saved window layouts are Windows-only for now.
pub fn capture_layout() -> Vec<serde_json::Value> {
    vec![]
}

pub fn apply_layout(_saved: &[serde_json::Value]) -> Res<(usize, usize)> {
    Err(crate::tr!("macOS에서는 아직 쓸 수 없어요", "Not available on macOS yet"))
}

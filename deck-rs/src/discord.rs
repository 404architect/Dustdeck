//! Discord's own mute (microphone) and deafen (headset) switches, pressed and read through
//! Windows UI Automation: no keyboard shortcut to set up, and Discord's window can stay
//! minimized or closed to the tray. The two are found by shape, not by their (translated)
//! names: the only pair of on/off buttons under one parent, the user panel at the bottom of
//! the channel list (a call's camera / screen share buttons sit in a panel above it, so the
//! last such pair wins).
//!
//! {"type": "discord", "cmd": "mute" | "deafen"}

use crate::util::Res;
use serde_json::{json, Value};

/// Whether the deck has Discord buttons, so the tablet's polling only reads Discord then.
pub fn used(cfg: &Value) -> bool {
    fn walk(v: &Value) -> bool {
        match v {
            Value::Object(o) => o.get("type").and_then(Value::as_str) == Some("discord") || o.values().any(walk),
            Value::Array(a) => a.iter().any(walk),
            _ => false,
        }
    }
    cfg.get("pages").is_some_and(walk)
}

#[cfg(windows)]
pub use imp::{run, snapshot};

#[cfg(not(windows))]
pub fn run(_action: &Value) -> Res<()> {
    Err(crate::tr!("디스코드 버튼은 윈도우에서만 돼요", "Discord buttons work on Windows only"))
}

#[cfg(not(windows))]
pub fn snapshot() -> Value {
    json!({"ok": false})
}

#[cfg(windows)]
mod imp {
    use super::*;
    use std::sync::Mutex;
    use std::time::{Duration, Instant};
    use windows::core::BOOL;
    use windows::Win32::Foundation::{HWND, LPARAM};
    use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_INPROC_SERVER};
    use windows::Win32::System::Variant::VARIANT;
    use windows::Win32::UI::Accessibility::*;
    use windows::Win32::UI::WindowsAndMessaging::{EnumWindows, GetClassNameW, GetWindowTextLengthW, IsIconic, IsWindowVisible};

    struct Pair {
        hwnd: isize,
        mic: IUIAutomationElement,
        headset: IUIAutomationElement,
    }
    // UI Automation elements are free-threaded (every thread here joins the MTA)
    unsafe impl Send for Pair {}

    /// The switches found last time (looked up again when they stop answering), and the last
    /// state given out, so the tablet's polling reads Discord at most twice a second.
    static PAIR: Mutex<Option<Pair>> = Mutex::new(None);
    static LAST: Mutex<Option<(Instant, Value)>> = Mutex::new(None);

    /// While Discord's window is down (minimized, or closed to the tray) it stops redrawing, and
    /// what UI Automation reads stays one press behind. Presses still work, so the state is kept
    /// here from them instead: (mic muted by itself, deafened). Discord shows the mic muted while
    /// deafened, undeafening gives the mic back as it was, and unmuting while deafened undoes both.
    static KEPT: Mutex<Option<(bool, bool)>> = Mutex::new(None);

    /// Discord's main window: Chromium's, titled, visible or not (closed to the tray hides it).
    fn window() -> Option<isize> {
        unsafe extern "system" fn cb(hwnd: HWND, lp: LPARAM) -> BOOL {
            let out = &mut *(lp.0 as *mut Vec<isize>);
            if GetWindowTextLengthW(hwnd) > 0 {
                let mut class = [0u16; 32];
                let n = GetClassNameW(hwnd, &mut class) as usize;
                if String::from_utf16_lossy(&class[..n]) == "Chrome_WidgetWin_1" {
                    out.push(hwnd.0 as isize);
                }
            }
            BOOL(1)
        }
        let mut all: Vec<isize> = vec![];
        unsafe {
            let _ = EnumWindows(Some(cb), LPARAM(&mut all as *mut _ as isize));
        }
        all.into_iter().find(|&w| crate::input::process_name(w) == "discord.exe")
    }

    fn shown(hwnd: isize) -> bool {
        let h = HWND(hwnd as *mut _);
        unsafe { IsWindowVisible(h).as_bool() && !IsIconic(h).as_bool() }
    }

    fn state_of(e: &IUIAutomationElement) -> Option<bool> {
        unsafe {
            let t = e.GetCurrentPatternAs::<IUIAutomationTogglePattern>(UIA_TogglePatternId).ok()?;
            Some(t.CurrentToggleState().ok()? == ToggleState_On)
        }
    }

    fn find() -> Option<Pair> {
        let hwnd = window()?;
        unsafe {
            let ua: IUIAutomation = CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER).ok()?;
            let root = ua.ElementFromHandle(HWND(hwnd as *mut _)).ok()?;
            let cond = ua.CreatePropertyCondition(UIA_IsTogglePatternAvailablePropertyId, &VARIANT::from(true)).ok()?;
            let walker = ua.ControlViewWalker().ok()?;
            // Chromium describes its page only once something asks: the first look can be empty
            for attempt in 0..2 {
                if attempt > 0 {
                    std::thread::sleep(Duration::from_millis(600));
                }
                let all = root.FindAll(TreeScope_Descendants, &cond).ok()?;
                let toggles: Vec<IUIAutomationElement> = (0..all.Length().unwrap_or(0)).filter_map(|i| all.GetElement(i).ok()).collect();
                let parents: Vec<Option<IUIAutomationElement>> = toggles.iter().map(|t| walker.GetParentElement(t).ok()).collect();
                let same = |a: &Option<IUIAutomationElement>, b: &Option<IUIAutomationElement>| match (a, b) {
                    (Some(a), Some(b)) => ua.CompareElements(a, b).is_ok_and(|s| s.as_bool()),
                    _ => false,
                };
                let mut found = None;
                for i in 1..toggles.len() {
                    if same(&parents[i - 1], &parents[i]) {
                        found = Some(Pair { hwnd, mic: toggles[i - 1].clone(), headset: toggles[i].clone() });
                    }
                }
                if found.is_some() {
                    return found;
                }
            }
        }
        None
    }

    /// (muted, deafened) as Discord shows them, or None while it isn't running. `fresh`: look the
    /// switches up again rather than ask the ones kept (they can go stale after a press).
    fn current(fresh: bool) -> Option<(bool, bool)> {
        crate::util::com_init();
        let mut slot = PAIR.lock().unwrap();
        let ask = |p: &Pair| Some((p.hwnd, state_of(&p.mic)?, state_of(&p.headset)?));
        let mut got = if fresh { None } else { slot.as_ref().and_then(ask) };
        if got.is_none() {
            *slot = find();
            got = slot.as_ref().and_then(ask);
        }
        let (hwnd, mute, deafen) = got?;
        let mut kept = KEPT.lock().unwrap();
        if shown(hwnd) {
            *kept = None; // Discord draws again: what it shows is right
            return Some((mute, deafen));
        }
        Some(match *kept {
            Some((mic, deaf)) => (mic || deaf, deaf),
            None => (mute, deafen),
        })
    }

    /// {"ok", "mute", "deafen"}: on means muted / deafened. Not ok while Discord isn't running.
    pub fn snapshot() -> Value {
        let mut last = LAST.lock().unwrap();
        if let Some((at, v)) = last.as_ref() {
            if at.elapsed() < Duration::from_millis(500) {
                return v.clone();
            }
        }
        let v = match current(false) {
            Some((mute, deafen)) => json!({"ok": true, "mute": mute, "deafen": deafen}),
            None => json!({"ok": false}),
        };
        *last = Some((Instant::now(), v.clone()));
        v
    }

    pub fn run(action: &Value) -> Res<()> {
        let cmd = crate::util::s(action, "cmd");
        let headset = match cmd {
            "" | "mute" => false,
            "deafen" => true,
            c => return Err(crate::tr!("모르는 디스코드 명령: {c}", "Unknown Discord command: {c}")),
        };
        // started straight to the tray (with Windows), Discord draws nothing until its window is opened once
        let not_running = || match window() {
            Some(_) => crate::tr!("디스코드 창을 한 번 열어 주세요", "Open Discord's window once first"),
            None => crate::tr!("디스코드가 켜져 있지 않아요", "Discord isn't running"),
        };
        let (mute, deafen) = current(true).ok_or_else(not_running)?;
        let hwnd = {
            let slot = PAIR.lock().unwrap();
            let p = slot.as_ref().ok_or_else(not_running)?;
            let e = if headset { &p.headset } else { &p.mic };
            unsafe {
                e.GetCurrentPatternAs::<IUIAutomationTogglePattern>(UIA_TogglePatternId)
                    .and_then(|t| t.Toggle())
                    .map_err(|e| crate::tr!("디스코드 버튼을 누르지 못했어요: {e}", "Couldn't press Discord's button: {e}"))?;
            }
            p.hwnd
        };
        if !shown(hwnd) {
            let mut kept = KEPT.lock().unwrap();
            let (mic, deaf) = kept.unwrap_or((mute && !deafen, deafen));
            *kept = Some(match (headset, deaf) {
                (true, _) => (mic, !deaf),
                (false, true) => (false, false),
                (false, false) => (!mic, false),
            });
        }
        // the next state read shows the change
        std::thread::sleep(Duration::from_millis(150));
        *LAST.lock().unwrap() = None;
        Ok(())
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    /// Presses Discord's switches (on this PC, as it is: shown or minimized) and checks what
    /// is read back after each press; leaves them as they were.
    #[test]
    #[ignore = "needs the Discord app running"]
    fn switches_toggle_and_read_back() {
        let st = || {
            let v = snapshot();
            assert_eq!(v["ok"], json!(true), "Discord not found: {v}");
            (v["mute"].as_bool().unwrap(), v["deafen"].as_bool().unwrap())
        };
        let press = |cmd: &str| run(&json!({"type": "discord", "cmd": cmd})).unwrap();
        let (m0, d0) = st();
        assert!(!d0, "start undeafened");
        press("mute");
        assert_eq!(st(), (!m0, false));
        press("mute");
        assert_eq!(st(), (m0, false));
        press("deafen");
        assert_eq!(st(), (true, true));
        press("deafen");
        assert_eq!(st(), (m0, false));
    }
}

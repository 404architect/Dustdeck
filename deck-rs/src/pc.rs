//! Switches of the PC itself: lock, sleep, monitors off, dark / light mode, the mouse pointer's
//! speed and its acceleration ("Enhance pointer precision").
//!
//! {"type": "pc", "cmd": "lock" | "sleep" | "monitors-off"}
//! {"type": "pc", "cmd": "theme", "mode": "toggle" (default) | "dark" | "light", "scope": "all" (default) | "apps"}:
//!   "all" also turns the taskbar and Start ("Windows mode") dark, and back to what they were
//!   before (kept in theme-windows.txt); "apps" only the app mode
//! {"type": "pc", "cmd": "mouse-speed", "value": 1..20, "alt": 1..20}: sets the speed; with
//!   "alt", pressing it again while the speed is "value" sets "alt" (a game speed and a desktop one)
//! {"type": "pc", "cmd": "mouse-accel", "mode": "toggle" (default) | "on" | "off"}
//! {"type": "pc", "cmd": "awake", "mode": "toggle" (default) | "on" | "off", "screen": true}: the PC does
//!   not go to sleep by itself while on; with "screen" the monitors stay on too. Ends with Dustdeck.

use crate::util::{self, Res};
use serde_json::Value;
use std::cell::RefCell;

thread_local! {
    /// What the last press here changed, in words for the tablet (see take_note).
    static NOTE: RefCell<Option<String>> = const { RefCell::new(None) };
}

#[cfg_attr(not(windows), allow(dead_code))]
fn note(text: String) {
    NOTE.with(|n| *n.borrow_mut() = Some(text));
}

/// The words of what the last press on this thread changed ("Pointer speed 12"), once.
pub fn take_note() -> Option<String> {
    NOTE.with(|n| n.borrow_mut().take())
}

#[cfg(not(windows))]
pub fn run(_action: &Value) -> Res<()> {
    Err(crate::tr!("이 버튼은 윈도우에서만 돼요", "This button works on Windows only"))
}

#[cfg(windows)]
pub fn run(action: &Value) -> Res<()> {
    let mode = util::s(action, "mode");
    match util::s(action, "cmd") {
        "lock" => imp::lock(),
        "sleep" => imp::sleep(),
        "monitors-off" => crate::input::window_cmd("monitors-off"),
        "theme" => {
            let dark = match mode {
                "dark" => true,
                "light" => false,
                _ => !imp::is_dark(),
            };
            imp::set_dark(dark, mode_all(action))?;
            note(if dark { crate::tr!("다크 모드로 바꿨어요", "Switched to dark mode") } else { crate::tr!("라이트 모드로 바꿨어요", "Switched to light mode") });
            Ok(())
        }
        "mouse-speed" => {
            let get = |k: &str| action.get(k).and_then(Value::as_u64).map(|v| v.clamp(1, 20) as u32);
            let value = get("value").ok_or_else(|| crate::tr!("마우스 속도(1~20)를 정해 주세요", "Choose a pointer speed (1-20)"))?;
            let to = match get("alt") {
                Some(alt) if imp::mouse_speed()? == value => alt,
                _ => value,
            };
            imp::set_mouse_speed(to)?;
            note(crate::tr!("마우스 속도 {to} (1~20)", "Pointer speed {to} (1-20)"));
            Ok(())
        }
        "mouse-accel" => {
            let on = match mode {
                "on" => true,
                "off" => false,
                _ => !imp::mouse_accel()?,
            };
            imp::set_mouse_accel(on)?;
            note(if on { crate::tr!("마우스 가속 켰어요", "Pointer acceleration on") } else { crate::tr!("마우스 가속 껐어요", "Pointer acceleration off") });
            Ok(())
        }
        "awake" => {
            let screen = action.get("screen").and_then(Value::as_bool).unwrap_or(false);
            let on = match mode {
                "on" => true,
                "off" => false,
                // a button of the other kind switches to its own way instead of ending it
                _ => imp::awake() != Some(screen),
            };
            imp::set_awake(on, screen)?;
            note(if on { crate::tr!("PC가 저절로 잠들지 않아요", "The PC won't go to sleep by itself") } else { crate::tr!("다시 평소처럼 잠들어요", "The PC sleeps as usual again") });
            Ok(())
        }
        c => Err(crate::tr!("모르는 PC 명령: {c}", "Unknown PC command: {c}")),
    }
}

/// What the tablet shows on these buttons: {"accel": on, "dark": apps dark, "speed": 1..20,
/// "awake": "pc" kept from sleeping | "screen" the monitors too | null}.
#[cfg(windows)]
pub fn snapshot() -> Value {
    serde_json::json!({"accel": imp::mouse_accel().ok(), "dark": imp::is_dark(), "speed": imp::mouse_speed().ok(), "awake": imp::awake().map(|s| if s { "screen" } else { "pc" })})
}

#[cfg(not(windows))]
pub fn snapshot() -> Value {
    Value::Null
}

#[cfg(windows)]
fn mode_all(action: &Value) -> bool {
    util::s(action, "scope") != "apps"
}

#[cfg(windows)]
mod imp {
    use super::*;
    use crate::util::OrMsg;
    use std::sync::mpsc::{channel, Sender};
    use std::sync::Mutex;
    use std::time::Duration;
    use windows::core::w;
    use windows::Win32::Foundation::{LPARAM, WPARAM};
    use windows::Win32::System::Power::{SetThreadExecutionState, ES_CONTINUOUS, ES_DISPLAY_REQUIRED, ES_SYSTEM_REQUIRED};
    use windows::Win32::System::Registry::{RegGetValueW, RegSetKeyValueW, HKEY_CURRENT_USER, REG_DWORD, RRF_RT_REG_DWORD};
    use windows::Win32::UI::WindowsAndMessaging::{
        SendMessageTimeoutW, SystemParametersInfoW, HWND_BROADCAST, SMTO_ABORTIFHUNG, SPIF_SENDCHANGE, SPIF_UPDATEINIFILE,
        SPI_GETMOUSE, SPI_GETMOUSESPEED, SPI_SETMOUSE, SPI_SETMOUSESPEED, SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS, WM_SETTINGCHANGE,
    };

    const SAVE: SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS = SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(SPIF_UPDATEINIFILE.0 | SPIF_SENDCHANGE.0);

    pub fn lock() -> Res<()> {
        unsafe { windows::Win32::System::Shutdown::LockWorkStation() }.msg()
    }

    pub fn sleep() -> Res<()> {
        // a moment first, so the tablet hears back before the network goes down
        std::thread::spawn(|| {
            std::thread::sleep(Duration::from_millis(600));
            unsafe {
                let _ = windows::Win32::System::Power::SetSuspendState(false, false, false);
            }
        });
        Ok(())
    }

    /// Set while the PC is kept awake (and whether the monitors are too); dropping the sender ends the thread that holds the request.
    static AWAKE: Mutex<Option<(Sender<()>, bool)>> = Mutex::new(None);

    /// None: not kept awake. Some(true): the monitors stay on too.
    pub fn awake() -> Option<bool> {
        AWAKE.lock().unwrap().as_ref().map(|a| a.1)
    }

    /// Windows ties the request to the thread that made it, so one thread makes it and waits.
    pub fn set_awake(on: bool, screen: bool) -> Res<()> {
        let mut held = AWAKE.lock().unwrap();
        *held = None;
        if !on {
            return Ok(());
        }
        let (stop, stopped) = channel::<()>();
        let (tell, told) = channel();
        std::thread::spawn(move || {
            let flags = if screen { ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_DISPLAY_REQUIRED } else { ES_CONTINUOUS | ES_SYSTEM_REQUIRED };
            // 0 means it was refused
            let ok = unsafe { SetThreadExecutionState(flags) }.0 != 0;
            let _ = tell.send(ok);
            if ok {
                let _ = stopped.recv();
                unsafe { SetThreadExecutionState(ES_CONTINUOUS) };
            }
        });
        if !told.recv().unwrap_or(false) {
            return Err(crate::tr!("절전을 막지 못했어요", "Couldn't keep the PC awake"));
        }
        *held = Some((stop, screen));
        Ok(())
    }

    const PERSONALIZE: windows::core::PCWSTR = w!("Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize");

    /// Apps in dark mode ("Choose your app mode").
    pub fn is_dark() -> bool {
        read(w!("AppsUseLightTheme")) == Some(0)
    }

    fn read(name: windows::core::PCWSTR) -> Option<u32> {
        let (mut v, mut n) = (0u32, 4u32);
        unsafe { RegGetValueW(HKEY_CURRENT_USER, PERSONALIZE, name, RRF_RT_REG_DWORD, None, Some((&mut v as *mut u32).cast()), Some(&mut n)) }
            .is_ok()
            .then_some(v)
    }

    fn write(name: windows::core::PCWSTR, v: u32) -> Res<()> {
        let r = unsafe { RegSetKeyValueW(HKEY_CURRENT_USER, PERSONALIZE, name, REG_DWORD.0, Some((&v as *const u32).cast()), 4) };
        if r.is_err() {
            return Err(crate::tr!("다크 모드를 바꾸지 못했어요", "Couldn't switch dark mode"));
        }
        Ok(())
    }

    /// Apps dark or light ("Choose your app mode"); with `all`, the Windows mode (taskbar, Start)
    /// too. Going dark keeps the Windows mode as it was in theme-windows.txt, and going light
    /// puts back exactly that; with nothing kept (it was dark already, or turned dark elsewhere)
    /// the Windows mode stays as it is. Then everyone is told, as Settings does.
    pub fn set_dark(dark: bool, all: bool) -> Res<()> {
        let kept = util::data_dir().join("theme-windows.txt");
        write(w!("AppsUseLightTheme"), if dark { 0 } else { 1 })?;
        if all {
            if dark {
                if let Some(was) = read(w!("SystemUsesLightTheme")).filter(|v| *v != 0) {
                    let _ = std::fs::write(&kept, was.to_string());
                    write(w!("SystemUsesLightTheme"), 0)?;
                }
            } else if let Some(was) = std::fs::read_to_string(&kept).ok().and_then(|t| t.trim().parse::<u32>().ok()) {
                write(w!("SystemUsesLightTheme"), was)?;
                let _ = std::fs::remove_file(&kept);
            }
        }
        unsafe {
            SendMessageTimeoutW(HWND_BROADCAST, WM_SETTINGCHANGE, WPARAM(0), LPARAM(w!("ImmersiveColorSet").as_ptr() as isize), SMTO_ABORTIFHUNG, 1000, None);
        }
        Ok(())
    }

    pub fn mouse_speed() -> Res<u32> {
        let mut v = 10u32;
        unsafe { SystemParametersInfoW(SPI_GETMOUSESPEED, 0, Some((&mut v as *mut u32).cast()), Default::default()) }.msg()?;
        Ok(v)
    }

    pub fn set_mouse_speed(v: u32) -> Res<()> {
        // the speed goes in the pointer argument's place itself
        unsafe { SystemParametersInfoW(SPI_SETMOUSESPEED, 0, Some(v as usize as *mut _), SAVE) }.msg()
    }

    /// "Enhance pointer precision": [threshold 1, threshold 2, acceleration]; acceleration 0 is off.
    pub fn mouse_accel() -> Res<bool> {
        let mut m = [0i32; 3];
        unsafe { SystemParametersInfoW(SPI_GETMOUSE, 0, Some(m.as_mut_ptr().cast()), Default::default()) }.msg()?;
        Ok(m[2] != 0)
    }

    pub fn set_mouse_accel(on: bool) -> Res<()> {
        // Windows' own values for the box ticked / unticked
        let mut m: [i32; 3] = if on { [6, 10, 1] } else { [0, 0, 0] };
        unsafe { SystemParametersInfoW(SPI_SETMOUSE, 0, Some(m.as_mut_ptr().cast()), SAVE) }.msg()
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    use serde_json::json;

    /// On, on again with the screen, off: the state follows (nothing visible changes).
    #[test]
    fn awake_follows_the_button() {
        run(&json!({"cmd": "awake"})).unwrap();
        assert_eq!(imp::awake(), Some(false));
        run(&json!({"cmd": "awake", "screen": true})).unwrap();
        assert_eq!(imp::awake(), Some(true));
        run(&json!({"cmd": "awake", "screen": true, "mode": "on"})).unwrap();
        assert_eq!(imp::awake(), Some(true));
        run(&json!({"cmd": "awake", "screen": true})).unwrap();
        assert_eq!(imp::awake(), None);
        run(&json!({"cmd": "awake", "mode": "off"})).unwrap();
        assert_eq!(imp::awake(), None);
    }

    /// Changes this PC's pointer speed, acceleration and dark mode, reads each back, and puts
    /// them back as they were.
    #[test]
    #[ignore = "changes this PC's settings for a moment"]
    fn switches_change_and_restore() {
        let speed = imp::mouse_speed().unwrap();
        let other = if speed == 7 { 13 } else { 7 };
        run(&json!({"cmd": "mouse-speed", "value": speed, "alt": other})).unwrap();
        assert_eq!(imp::mouse_speed().unwrap(), other);
        imp::set_mouse_speed(speed).unwrap();
        assert_eq!(imp::mouse_speed().unwrap(), speed);

        let accel = imp::mouse_accel().unwrap();
        run(&json!({"cmd": "mouse-accel"})).unwrap();
        assert_eq!(imp::mouse_accel().unwrap(), !accel);
        run(&json!({"cmd": "mouse-accel"})).unwrap();
        assert_eq!(imp::mouse_accel().unwrap(), accel);

        let dark = imp::is_dark();
        run(&json!({"cmd": "theme"})).unwrap();
        assert_eq!(imp::is_dark(), !dark);
        std::thread::sleep(std::time::Duration::from_secs(2));
        run(&json!({"cmd": "theme", "mode": if dark { "dark" } else { "light" }})).unwrap();
        assert_eq!(imp::is_dark(), dark);
        eprintln!("speed {speed} accel {accel} dark {dark}");
    }
}

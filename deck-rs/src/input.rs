//! Keyboard input (SendInput) and top-level window helpers.

use crate::util::{OrMsg, Res};
use std::thread::sleep;
use std::time::Duration;
use windows::core::{BOOL, PWSTR};
use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM, RECT, WPARAM};
use windows::Win32::Graphics::Gdi::{GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST};
use windows::Win32::System::Threading::{
    AttachThreadInput, GetCurrentThreadId, OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
    PROCESS_QUERY_LIMITED_INFORMATION,
};
use windows::Win32::UI::Input::Ime::ImmGetDefaultIMEWnd;
use windows::Win32::UI::Input::KeyboardAndMouse::{
    MapVirtualKeyW, SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYBD_EVENT_FLAGS,
    KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP, KEYEVENTF_UNICODE, MAPVK_VK_TO_VSC, VIRTUAL_KEY,
};
use windows::Win32::UI::WindowsAndMessaging::{
    BringWindowToTop, EnumWindows, GetForegroundWindow, GetGUIThreadInfo,
    GetWindowRect, GetWindowTextLengthW, GetWindowTextW, GetWindowThreadProcessId, IsIconic,
    IsWindowVisible, SendMessageW, SetForegroundWindow, ShowWindow, SwitchToThisWindow, GUITHREADINFO,
    SW_RESTORE,
};

// ---------------------------------------------------------------- keys

pub fn vk(name: &str) -> Option<u16> {
    let v = match name {
        "ctrl" | "control" => 0x11,
        "shift" => 0x10,
        "alt" => 0x12,
        "win" => 0x5B,
        "enter" => 0x0D,
        "esc" | "escape" => 0x1B,
        "space" => 0x20,
        "tab" => 0x09,
        "backspace" => 0x08,
        "delete" | "del" => 0x2E,
        "insert" => 0x2D,
        "home" => 0x24,
        "end" => 0x23,
        "pageup" => 0x21,
        "pagedown" => 0x22,
        "left" => 0x25,
        "up" => 0x26,
        "right" => 0x27,
        "down" => 0x28,
        "printscreen" => 0x2C,
        "capslock" => 0x14,
        "numlock" => 0x90,
        "scrolllock" => 0x91,
        "pause" => 0x13,
        "volumeup" => 0xAF,
        "volumedown" => 0xAE,
        "volumemute" => 0xAD,
        "playpause" => 0xB3,
        "nexttrack" => 0xB0,
        "prevtrack" => 0xB1,
        "stop" => 0xB2,
        "minus" | "-" => 0xBD,
        "equal" | "=" | "plus" => 0xBB,
        "comma" | "," => 0xBC,
        "period" | "." => 0xBE,
        "slash" | "/" => 0xBF,
        "semicolon" | ";" => 0xBA,
        "quote" | "'" => 0xDE,
        "[" => 0xDB,
        "]" => 0xDD,
        "backslash" | "\\" => 0xDC,
        "grave" | "`" => 0xC0,
        "hangul" => 0x15,
        "hanja" => 0x19,
        _ => {
            if let Some(n) = name.strip_prefix("num").and_then(|d| d.parse::<u16>().ok()) {
                if n <= 9 {
                    return Some(0x60 + n);
                }
            }
            if let Some(n) = name.strip_prefix('f').and_then(|d| d.parse::<u16>().ok()) {
                if (1..=24).contains(&n) {
                    return Some(0x6F + n);
                }
            }
            let c = name.as_bytes();
            if c.len() == 1 && (c[0].is_ascii_lowercase() || c[0].is_ascii_digit()) {
                return Some(c[0].to_ascii_uppercase() as u16);
            }
            return None;
        }
    };
    Some(v)
}

const EXTENDED: [u16; 20] = [
    0x2E, 0x2D, 0x24, 0x23, 0x21, 0x22, 0x25, 0x26, 0x27, 0x28, 0x5B, 0x2C, 0x90, 0xAF, 0xAE, 0xAD,
    0xB3, 0xB0, 0xB1, 0xB2,
];

fn key_input(vk: u16, up: bool, unicode: Option<u16>) -> INPUT {
    let mut flags = KEYBD_EVENT_FLAGS(0);
    let (vk, scan) = match unicode {
        Some(ch) => {
            flags |= KEYEVENTF_UNICODE;
            (0, ch)
        }
        None => {
            if EXTENDED.contains(&vk) {
                flags |= KEYEVENTF_EXTENDEDKEY;
            }
            (vk, unsafe { MapVirtualKeyW(vk as u32, MAPVK_VK_TO_VSC) } as u16)
        }
    };
    if up {
        flags |= KEYEVENTF_KEYUP;
    }
    INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT { wVk: VIRTUAL_KEY(vk), wScan: scan, dwFlags: flags, time: 0, dwExtraInfo: 0 },
        },
    }
}

fn send(inputs: &[INPUT]) -> Res<()> {
    let sent = unsafe { SendInput(inputs, std::mem::size_of::<INPUT>() as i32) };
    if sent as usize != inputs.len() {
        return Err(crate::tr!("SendInput blocked (관리자 권한 창이 앞에 있으면 막혀요)", "SendInput blocked (Windows blocks it while an admin window is in front)"));
    }
    Ok(())
}

pub fn send_hotkey(combo: &str, repeat: u32) -> Res<()> {
    let mut vks = vec![];
    for n in combo.replace(' ', "").to_lowercase().split('+').filter(|p| !p.is_empty()) {
        vks.push(vk(n).ok_or(format!("unknown key: {n}"))?);
    }
    let repeat = repeat.max(1);
    for _ in 0..repeat {
        let mut seq: Vec<INPUT> = vks.iter().map(|&v| key_input(v, false, None)).collect();
        seq.extend(vks.iter().rev().map(|&v| key_input(v, true, None)));
        send(&seq)?;
        if repeat > 1 {
            sleep(Duration::from_millis(30));
        }
    }
    Ok(())
}

pub fn type_text(text: &str) -> Res<()> {
    let mut seq = vec![];
    for unit in text.encode_utf16() {
        seq.push(key_input(0, false, Some(unit)));
        seq.push(key_input(0, true, Some(unit)));
    }
    if seq.is_empty() {
        return Ok(());
    }
    send(&seq)
}

// ---------------------------------------------------------------- mouse (the remote page)

fn mouse_input(dx: i32, dy: i32, data: i32, flags: windows::Win32::UI::Input::KeyboardAndMouse::MOUSE_EVENT_FLAGS) -> INPUT {
    use windows::Win32::UI::Input::KeyboardAndMouse::{INPUT_MOUSE, MOUSEINPUT};
    INPUT {
        r#type: INPUT_MOUSE,
        Anonymous: INPUT_0 { mi: MOUSEINPUT { dx, dy, mouseData: data as u32, dwFlags: flags, time: 0, dwExtraInfo: 0 } },
    }
}

/// Moves the pointer by this many pixels (Windows' pointer speed settings apply).
pub fn mouse_move(dx: i32, dy: i32) -> Res<()> {
    use windows::Win32::UI::Input::KeyboardAndMouse::MOUSEEVENTF_MOVE;
    if dx == 0 && dy == 0 {
        return Ok(());
    }
    send(&[mouse_input(dx, dy, 0, MOUSEEVENTF_MOVE)])
}

/// Scrolls: dy > 0 scrolls down (the content moves up), dx > 0 right; 120 is one wheel notch.
pub fn mouse_wheel(dx: i32, dy: i32) -> Res<()> {
    use windows::Win32::UI::Input::KeyboardAndMouse::{MOUSEEVENTF_HWHEEL, MOUSEEVENTF_WHEEL};
    let mut v = vec![];
    if dy != 0 {
        v.push(mouse_input(0, 0, -dy, MOUSEEVENTF_WHEEL));
    }
    if dx != 0 {
        v.push(mouse_input(0, 0, dx, MOUSEEVENTF_HWHEEL));
    }
    if v.is_empty() { Ok(()) } else { send(&v) }
}

/// Presses and/or lets go of "left", "right" or "middle".
pub fn mouse_button(button: &str, down: bool, up: bool) -> Res<()> {
    use windows::Win32::UI::Input::KeyboardAndMouse::*;
    let (d, u) = match button {
        "right" => (MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP),
        "middle" => (MOUSEEVENTF_MIDDLEDOWN, MOUSEEVENTF_MIDDLEUP),
        _ => (MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP),
    };
    let mut v = vec![];
    if down {
        v.push(mouse_input(0, 0, 0, d));
    }
    if up {
        v.push(mouse_input(0, 0, 0, u));
    }
    send(&v)
}

fn ime_window() -> Option<HWND> {
    unsafe {
        let mut info = GUITHREADINFO { cbSize: std::mem::size_of::<GUITHREADINFO>() as u32, ..Default::default() };
        let mut target = GetForegroundWindow();
        if GetGUIThreadInfo(0, &mut info).is_ok() && !info.hwndFocus.is_invalid() {
            target = info.hwndFocus;
        }
        if target.is_invalid() {
            return None;
        }
        let ime = ImmGetDefaultIMEWnd(target);
        (!ime.is_invalid()).then_some(ime)
    }
}

/// Single-letter shortcuts turn into Hangul (f -> ㄹ) when the Korean IME is on.
/// Switch the focused window to English for the keypress, then put it back.
pub fn send_letter_key(combo: &str) -> Res<()> {
    const WM_IME_CONTROL: u32 = 0x283;
    const GET_MODE: usize = 0x1;
    const SET_MODE: usize = 0x2;
    const NATIVE: isize = 0x1;
    let ime = ime_window();
    let mode = ime.map(|h| unsafe { SendMessageW(h, WM_IME_CONTROL, Some(WPARAM(GET_MODE)), Some(LPARAM(0))) }.0).unwrap_or(0);
    let korean = mode & NATIVE != 0;
    if let (true, Some(h)) = (korean, ime) {
        unsafe { SendMessageW(h, WM_IME_CONTROL, Some(WPARAM(SET_MODE)), Some(LPARAM(mode & !NATIVE))) };
        sleep(Duration::from_millis(30));
    }
    let r = send_hotkey(combo, 1);
    if let (true, Some(h)) = (korean, ime) {
        sleep(Duration::from_millis(50));
        unsafe { SendMessageW(h, WM_IME_CONTROL, Some(WPARAM(SET_MODE)), Some(LPARAM(mode))) };
    }
    r
}

// ---------------------------------------------------------------- windows

/// HWND as a plain number so it can cross threads.
pub type Hwnd = isize;

fn h(hwnd: Hwnd) -> HWND {
    HWND(hwnd as *mut _)
}

pub fn process_name(hwnd: Hwnd) -> String {
    unsafe {
        let mut pid = 0u32;
        GetWindowThreadProcessId(h(hwnd), Some(&mut pid));
        exe_name(pid)
    }
}

/// Lower-case file name of a process's exe ("brave.exe"), or "".
pub fn exe_name(pid: u32) -> String {
    exe_path(pid).rsplit('\\').next().unwrap_or("").to_lowercase()
}

/// The window's program, as a full path ("C:\\...\\brave.exe"), or "".
pub fn exe_path_of(hwnd: Hwnd) -> String {
    unsafe {
        let mut pid = 0u32;
        GetWindowThreadProcessId(h(hwnd), Some(&mut pid));
        exe_path(pid)
    }
}

/// Full path of a process's exe, or "".
pub fn exe_path(pid: u32) -> String {
    unsafe {
        let Ok(proc_) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else {
            return String::new();
        };
        let mut buf = [0u16; 512];
        let mut size = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(proc_, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut size).is_ok();
        let _ = CloseHandle(proc_);
        if !ok {
            return String::new();
        }
        String::from_utf16_lossy(&buf[..size as usize])
    }
}

pub fn window_title(hwnd: Hwnd) -> String {
    unsafe {
        let n = GetWindowTextLengthW(h(hwnd));
        if n <= 0 {
            return String::new();
        }
        let mut buf = vec![0u16; n as usize + 1];
        let got = GetWindowTextW(h(hwnd), &mut buf);
        String::from_utf16_lossy(&buf[..got.max(0) as usize])
    }
}

/// Visible titled top-level windows as (hwnd, title), optionally only from one .exe.
pub fn list_windows(process: Option<&str>) -> Vec<(Hwnd, String)> {
    unsafe extern "system" fn cb(hwnd: HWND, lp: LPARAM) -> BOOL {
        let out = &mut *(lp.0 as *mut Vec<Hwnd>);
        if IsWindowVisible(hwnd).as_bool() && GetWindowTextLengthW(hwnd) > 0 {
            out.push(hwnd.0 as isize);
        }
        BOOL(1)
    }
    let mut all: Vec<Hwnd> = vec![];
    unsafe {
        let _ = EnumWindows(Some(cb), LPARAM(&mut all as *mut _ as isize));
    }
    all.into_iter()
        .filter(|&w| process.map_or(true, |p| process_name(w) == p))
        .map(|w| (w, window_title(w)))
        .collect()
}

/// The windows Alt+Tab would offer, most recently used first: visible, titled, not owned by
/// another window, not a tool window, and not hidden by Windows ("cloaked": store apps that are
/// suspended, windows on other virtual desktops).
pub fn alt_tab_windows() -> Vec<Hwnd> {
    use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
    use windows::Win32::UI::WindowsAndMessaging::{GetClassNameW, GetWindow, GetWindowLongW, GWL_EXSTYLE, GW_OWNER, WS_EX_TOOLWINDOW};
    unsafe extern "system" fn cb(hwnd: HWND, lp: LPARAM) -> BOOL {
        let out = &mut *(lp.0 as *mut Vec<Hwnd>);
        if !IsWindowVisible(hwnd).as_bool() || GetWindowTextLengthW(hwnd) == 0 {
            return BOOL(1);
        }
        if GetWindow(hwnd, GW_OWNER).is_ok_and(|o| !o.is_invalid()) {
            return BOOL(1);
        }
        if GetWindowLongW(hwnd, GWL_EXSTYLE) as u32 & WS_EX_TOOLWINDOW.0 != 0 {
            return BOOL(1);
        }
        let mut cloaked = 0u32;
        let _ = DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, (&mut cloaked as *mut u32).cast(), 4);
        if cloaked != 0 {
            return BOOL(1);
        }
        let mut class = [0u16; 32];
        let n = GetClassNameW(hwnd, &mut class) as usize;
        let class = String::from_utf16_lossy(&class[..n]);
        if class == "Progman" || class == "Shell_TrayWnd" {
            return BOOL(1);
        }
        out.push(hwnd.0 as isize);
        BOOL(1)
    }
    let mut all: Vec<Hwnd> = vec![];
    unsafe {
        let _ = EnumWindows(Some(cb), LPARAM(&mut all as *mut _ as isize));
    }
    all
}

pub fn is_minimized(hwnd: Hwnd) -> bool {
    unsafe { IsIconic(h(hwnd)).as_bool() }
}

pub fn minimize_window(hwnd: Hwnd) {
    use windows::Win32::UI::WindowsAndMessaging::SW_MINIMIZE;
    unsafe {
        let _ = ShowWindow(h(hwnd), SW_MINIMIZE);
    }
}

/// Asks the window to close, as its X button does (it may still ask to save first).
/// Closes a window the way its X button or Alt+F4 does (SC_CLOSE), not with a bare WM_CLOSE: apps
/// that live on in the tray (KakaoTalk, Discord) hide to the tray on SC_CLOSE but quit on WM_CLOSE.
/// For ordinary windows SC_CLOSE becomes WM_CLOSE anyway.
pub fn close_window(hwnd: Hwnd) {
    use windows::Win32::UI::WindowsAndMessaging::{PostMessageW, SC_CLOSE, WM_SYSCOMMAND};
    unsafe {
        let _ = PostMessageW(Some(h(hwnd)), WM_SYSCOMMAND, WPARAM(SC_CLOSE as usize), LPARAM(0));
    }
}

pub fn foreground() -> Hwnd {
    unsafe { GetForegroundWindow().0 as isize }
}

/// Bring a window to the front. Windows blocks this for background apps, so borrow the
/// foreground thread's input state for a moment.
pub fn focus_window(hwnd: Hwnd) -> Res<()> {
    unsafe {
        if IsIconic(h(hwnd)).as_bool() {
            let _ = ShowWindow(h(hwnd), SW_RESTORE);
        }
        let fg = GetForegroundWindow();
        if fg.0 as isize == hwnd {
            return Ok(());
        }
        let me = GetCurrentThreadId();
        let fg_thread = if fg.is_invalid() { 0 } else { GetWindowThreadProcessId(fg, None) };
        let attach = fg_thread != 0 && fg_thread != me;
        if attach {
            let _ = AttachThreadInput(fg_thread, me, true);
        }
        let _ = SetForegroundWindow(h(hwnd));
        let _ = BringWindowToTop(h(hwnd));
        if attach {
            let _ = AttachThreadInput(fg_thread, me, false);
        }
        sleep(Duration::from_millis(120));
        if foreground() != hwnd {
            SwitchToThisWindow(h(hwnd), true);
            sleep(Duration::from_millis(150));
        }
        if foreground() != hwnd {
            return Err(crate::tr!("창을 앞으로 가져오지 못했어요", "Couldn't bring the window to the front"));
        }
    }
    Ok(())
}

/// A browser in video fullscreen covers its whole monitor, taskbar included.
pub fn is_topmost(hwnd: Hwnd) -> bool {
    use windows::Win32::UI::WindowsAndMessaging::{GetWindowLongW, GWL_EXSTYLE, WS_EX_TOPMOST};
    unsafe { GetWindowLongW(h(hwnd), GWL_EXSTYLE) as u32 & WS_EX_TOPMOST.0 != 0 }
}

/// Keeps the window above all others, or lets it go again. Returns whether it is now on top.
pub fn toggle_topmost(hwnd: Hwnd) -> Res<bool> {
    use windows::Win32::UI::WindowsAndMessaging::{
        SetWindowPos, HWND_NOTOPMOST, HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
    };
    unsafe {
        let on = is_topmost(hwnd);
        SetWindowPos(h(hwnd), Some(if on { HWND_NOTOPMOST } else { HWND_TOPMOST }), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE)
            .map_err(|e| crate::tr!("항상 위로 바꾸지 못했어요: {e}", "Couldn't change always-on-top: {e}"))?;
        Ok(!on)
    }
}

pub fn is_fullscreen(hwnd: Hwnd) -> bool {
    unsafe {
        let mut r = RECT::default();
        if GetWindowRect(h(hwnd), &mut r).is_err() {
            return false;
        }
        let mut info = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() };
        if !GetMonitorInfoW(MonitorFromWindow(h(hwnd), MONITOR_DEFAULTTONEAREST), &mut info).as_bool() {
            return false;
        }
        let m = info.rcMonitor;
        r.left <= m.left && r.top <= m.top && r.right >= m.right && r.bottom >= m.bottom
    }
}

#[allow(dead_code)]
pub fn check<T>(r: windows::core::Result<T>) -> Res<T> {
    r.msg()
}

// ---------------------------------------------------------------- window placement

/// Moves the window in front without keyboard shortcuts (Win+arrow depends on Windows' snap
/// settings): "left" / "right" half of its monitor, "maximize" (again: back to its old size),
/// "restore", "minimize", "topmost" (always on top; again: off).
pub fn window_cmd(cmd: &str) -> Res<()> {
    use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_EXTENDED_FRAME_BOUNDS};
    use windows::Win32::UI::WindowsAndMessaging::{
        GetClassNameW, IsZoomed, SetWindowPos, SWP_NOACTIVATE, SWP_NOZORDER, SW_MAXIMIZE, SW_MINIMIZE,
    };
    unsafe {
        let w = GetForegroundWindow();
        let mut class = [0u16; 64];
        let n = GetClassNameW(w, &mut class) as usize;
        let class = String::from_utf16_lossy(&class[..n]);
        if w.is_invalid() || ["Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd"].contains(&class.as_str()) {
            return Err(crate::tr!("앞에 있는 창이 없어요", "No window is in front"));
        }
        match cmd {
            "maximize" => {
                let _ = ShowWindow(w, if IsZoomed(w).as_bool() { SW_RESTORE } else { SW_MAXIMIZE });
            }
            "restore" => {
                let _ = ShowWindow(w, SW_RESTORE);
            }
            "minimize" => {
                let _ = ShowWindow(w, SW_MINIMIZE);
            }
            "topmost" => {
                toggle_topmost(w.0 as Hwnd)?;
            }
            "left" | "right" => {
                if IsZoomed(w).as_bool() || IsIconic(w).as_bool() {
                    let _ = ShowWindow(w, SW_RESTORE);
                }
                let mut mi = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() };
                if !GetMonitorInfoW(MonitorFromWindow(w, MONITOR_DEFAULTTONEAREST), &mut mi).as_bool() {
                    return Err(crate::tr!("모니터 정보를 읽지 못했어요", "Couldn't read the monitor layout"));
                }
                let area = mi.rcWork;
                let half = (area.right - area.left) / 2;
                let x = if cmd == "left" { area.left } else { area.left + half };
                let width = if cmd == "left" { half } else { area.right - area.left - half };
                // Windows 10/11 frames have invisible borders; widen by them so the visible
                // edges meet the screen and each other.
                let (mut outer, mut seen) = (RECT::default(), RECT::default());
                let _ = GetWindowRect(w, &mut outer);
                let got = DwmGetWindowAttribute(
                    w,
                    DWMWA_EXTENDED_FRAME_BOUNDS,
                    &mut seen as *mut RECT as *mut _,
                    std::mem::size_of::<RECT>() as u32,
                );
                let (l, t, r, b) = if got.is_ok() {
                    (seen.left - outer.left, seen.top - outer.top, outer.right - seen.right, outer.bottom - seen.bottom)
                } else {
                    (0, 0, 0, 0)
                };
                SetWindowPos(
                    w,
                    None,
                    x - l,
                    area.top - t,
                    width + l + r,
                    area.bottom - area.top + t + b,
                    SWP_NOZORDER | SWP_NOACTIVATE,
                )
                .msg()?;
            }
            _ => return Err(format!("unknown window cmd: {cmd}")),
        }
    }
    Ok(())
}

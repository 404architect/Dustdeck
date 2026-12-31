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
    IsWindowVisible, SetForegroundWindow, ShowWindow, SwitchToThisWindow, GUITHREADINFO,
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
        // the number pad's own keys (its digits are num0 to num9, below)
        "nummul" => 0x6A,
        "numadd" => 0x6B,
        "numsub" => 0x6D,
        "numdot" => 0x6E,
        "numdiv" => 0x6F,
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
        return Err(crate::tr!("SendInput blocked (관리자 권한 윈도우가 앞에 있으면 막혀요)", "SendInput blocked (Windows blocks it while an admin window is in front)"));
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

/// A key that types a character when pressed alone or with Shift, so an input method can take it.
fn types_a_character(combo: &str) -> bool {
    let c = combo.replace(' ', "").to_lowercase();
    let mut typed = false;
    for k in c.split('+').filter(|k| !k.is_empty()) {
        match k {
            "shift" => {}
            "comma" | "period" | "slash" | "backslash" | "semicolon" | "quote" | "minus" | "equal" | "plus" | "bracketleft" | "bracketright" | "grave" => typed = true,
            k if k.chars().count() == 1 => typed = true,
            _ => return false,
        }
    }
    typed
}

/// Asks the input method; None when its window does not answer in time (a hung program).
fn ime_ask(ime: HWND, what: usize, value: isize) -> Option<isize> {
    use windows::Win32::UI::WindowsAndMessaging::{SendMessageTimeoutW, SMTO_ABORTIFHUNG};
    const WM_IME_CONTROL: u32 = 0x283;
    let mut out = 0usize;
    let ok = unsafe { SendMessageTimeoutW(ime, WM_IME_CONTROL, WPARAM(what), LPARAM(value), SMTO_ABORTIFHUNG, 300, Some(&mut out)) };
    (ok.0 != 0).then_some(out as isize)
}

/// Single-letter shortcuts turn into Hangul (f -> ㄹ) when the Korean IME is on.
/// Switch the focused window to English for the keypress, then put it back.
pub fn send_letter_key(combo: &str) -> Res<()> {
    send_key_as_typed(combo, 1)
}

/// `send_hotkey` for any combination: one that would type a character goes past the input method.
pub fn send_key_as_typed(combo: &str, repeat: u32) -> Res<()> {
    const GET_MODE: usize = 0x1;
    const SET_MODE: usize = 0x2;
    const NATIVE: isize = 0x1;
    let ime = if types_a_character(combo) { ime_window() } else { None };
    let on = ime.and_then(|h| ime_ask(h, GET_MODE, 0).filter(|m| m & NATIVE != 0).map(|m| (h, m)));
    if let Some((h, mode)) = on {
        ime_ask(h, SET_MODE, mode & !NATIVE);
        sleep(Duration::from_millis(30));
    }
    let r = send_hotkey(combo, repeat);
    if let Some((h, mode)) = on {
        sleep(Duration::from_millis(50));
        ime_ask(h, SET_MODE, mode);
    }
    r
}

#[cfg(test)]
mod ime_tests {
    use super::*;

    #[test]
    fn only_typing_keys_go_past_the_input_method() {
        for c in ["f", "shift+n", "Shift + 2", "slash", "equal", "7"] {
            assert!(types_a_character(c), "{c}");
        }
        for c in ["ctrl+f", "alt+x", "win+d", "space", "f5", "shift+delete", "num1", "left", "shift", "", "hangul"] {
            assert!(!types_a_character(c), "{c}");
        }
    }
}

// ---------------------------------------------------------------- windows

/// HWND as a plain number so it can cross threads.
pub type Hwnd = isize;

fn h(hwnd: Hwnd) -> HWND {
    HWND(hwnd as *mut _)
}

/// The process id of a window's program.
pub fn window_pid(hwnd: Hwnd) -> u32 {
    let mut pid = 0u32;
    unsafe { GetWindowThreadProcessId(h(hwnd), Some(&mut pid)) };
    pid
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
            return Err(crate::tr!("윈도우를 앞으로 가져오지 못했어요", "Couldn't bring the window to the front"));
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

/// A monitor: its whole area, the part not taken by the taskbar, and whether it is the main one.
struct Monitor {
    whole: RECT,
    work: RECT,
    primary: bool,
}

/// The monitors, left to right (then top to bottom), in physical pixels.
fn monitors() -> Vec<Monitor> {
    use windows::Win32::Graphics::Gdi::{EnumDisplayMonitors, HDC, HMONITOR};
    unsafe extern "system" fn cb(m: HMONITOR, _: HDC, _: *mut RECT, data: LPARAM) -> BOOL {
        let list = &mut *(data.0 as *mut Vec<Monitor>);
        let mut mi = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() };
        if GetMonitorInfoW(m, &mut mi).as_bool() {
            list.push(Monitor { whole: mi.rcMonitor, work: mi.rcWork, primary: mi.dwFlags & 1 != 0 });
        }
        true.into()
    }
    let mut list: Vec<Monitor> = vec![];
    unsafe {
        let _ = EnumDisplayMonitors(None, None, Some(cb), LPARAM(&mut list as *mut _ as isize));
    }
    list.sort_by_key(|m| (m.whole.left, m.whole.top));
    list
}

/// The monitors left to right in physical pixels, (left, top, right, bottom, main), for
/// screenshots. Call it while a PhysicalPixels lives.
pub fn monitor_rects() -> Vec<(i32, i32, i32, i32, bool)> {
    monitors().into_iter().map(|m| (m.whole.left, m.whole.top, m.whole.right, m.whole.bottom, m.primary)).collect()
}

/// A window's edges as seen on screen (without the invisible borders), in physical pixels while a
/// PhysicalPixels lives.
pub fn window_bounds(hwnd: Hwnd) -> (i32, i32, i32, i32) {
    let (r, _) = seen_rect(h(hwnd));
    (r.left, r.top, r.right, r.bottom)
}

pub fn monitor_count() -> usize {
    let _dpi = PhysicalPixels::new();
    monitors().len()
}

/// Works in physical pixels while it lives: Dustdeck itself isn't DPI aware, and without this a
/// monitor at 150% would hand it scaled, and on mixed monitors wrong, window positions.
pub struct PhysicalPixels(windows::Win32::UI::HiDpi::DPI_AWARENESS_CONTEXT);

impl PhysicalPixels {
    pub fn new() -> Self {
        use windows::Win32::UI::HiDpi::{SetThreadDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2};
        PhysicalPixels(unsafe { SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2) })
    }
}

impl Drop for PhysicalPixels {
    fn drop(&mut self) {
        if !self.0.is_invalid() {
            unsafe {
                windows::Win32::UI::HiDpi::SetThreadDpiAwarenessContext(self.0);
            }
        }
    }
}

/// The window's edges as seen: Windows 10/11 frames have invisible borders around them.
/// Returns the seen rect and the border widths (left, top, right, bottom).
fn seen_rect(w: HWND) -> (RECT, (i32, i32, i32, i32)) {
    use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_EXTENDED_FRAME_BOUNDS};
    let (mut outer, mut seen) = (RECT::default(), RECT::default());
    unsafe {
        let _ = GetWindowRect(w, &mut outer);
        let got = DwmGetWindowAttribute(w, DWMWA_EXTENDED_FRAME_BOUNDS, &mut seen as *mut RECT as *mut _, std::mem::size_of::<RECT>() as u32);
        if got.is_err() {
            return (outer, (0, 0, 0, 0));
        }
    }
    (seen, (seen.left - outer.left, seen.top - outer.top, outer.right - seen.right, outer.bottom - seen.bottom))
}

/// Puts the window's seen edges at x, y, width, height.
fn set_seen_rect(w: HWND, x: i32, y: i32, width: i32, height: i32) -> Res<()> {
    use windows::Win32::UI::WindowsAndMessaging::{SetWindowPos, SWP_NOACTIVATE, SWP_NOZORDER};
    let (_, (l, t, r, b)) = seen_rect(w);
    let set = || unsafe { SetWindowPos(w, None, x - l, y - t, width + l + r, height + t + b, SWP_NOZORDER | SWP_NOACTIVATE) };
    set().msg()?;
    // a window that lands on a monitor of another scale resizes itself for it: set it once more
    let (now, _) = seen_rect(w);
    if (now.right - now.left - width).abs() > 2 || (now.bottom - now.top - height).abs() > 2 || (now.left - x).abs() > 2 {
        let _ = set();
    }
    Ok(())
}

fn not_a_window(w: HWND) -> bool {
    use windows::Win32::UI::WindowsAndMessaging::GetClassNameW;
    let mut class = [0u16; 64];
    let n = unsafe { GetClassNameW(w, &mut class) } as usize;
    let class = String::from_utf16_lossy(&class[..n]);
    w.is_invalid() || ["Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd"].contains(&class.as_str())
}

fn work_area_of(w: HWND) -> Res<RECT> {
    let mut mi = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() };
    if !unsafe { GetMonitorInfoW(MonitorFromWindow(w, MONITOR_DEFAULTTONEAREST), &mut mi) }.as_bool() {
        return Err(crate::tr!("모니터 정보를 읽지 못했어요", "Couldn't read the monitor layout"));
    }
    Ok(mi.rcWork)
}

/// Moves the window from one work area to another, keeping where it sits and how much of the
/// screen it takes; a maximized window ends up maximized there.
fn move_between(w: HWND, from: RECT, to: RECT) -> Res<()> {
    use windows::Win32::UI::WindowsAndMessaging::{IsZoomed, SW_MAXIMIZE};
    let zoomed = unsafe { IsZoomed(w).as_bool() };
    if zoomed {
        unsafe {
            let _ = ShowWindow(w, SW_RESTORE);
        }
    }
    let (r, _) = seen_rect(w);
    let (fw, fh) = ((from.right - from.left).max(1) as f64, (from.bottom - from.top).max(1) as f64);
    let (tw, th) = ((to.right - to.left) as f64, (to.bottom - to.top) as f64);
    let width = (((r.right - r.left) as f64 * tw / fw) as i32).clamp(200, to.right - to.left);
    let height = (((r.bottom - r.top) as f64 * th / fh) as i32).clamp(120, to.bottom - to.top);
    let x = (to.left + ((r.left - from.left) as f64 * tw / fw) as i32).clamp(to.left, to.right - width);
    let y = (to.top + ((r.top - from.top) as f64 * th / fh) as i32).clamp(to.top, to.bottom - height);
    set_seen_rect(w, x, y, width, height)?;
    if zoomed {
        unsafe {
            let _ = ShowWindow(w, SW_MAXIMIZE);
        }
    }
    Ok(())
}

/// Moves the window in front without keyboard shortcuts (Win+arrow depends on Windows' snap
/// settings); see `place` for the commands. Two act on no one window: "gather" (every window
/// onto the main monitor) and "monitors-off".
pub fn window_cmd(cmd: &str) -> Res<()> {
    match cmd {
        "gather" => return gather_windows(),
        "monitors-off" => return monitors_off(),
        _ => {}
    }
    let w = unsafe { GetForegroundWindow() };
    if not_a_window(w) {
        return Err(crate::tr!("앞에 있는 윈도우가 없어요", "No window is in front"));
    }
    place(w.0 as Hwnd, cmd)
}

/// "left" / "right" half, "top-left" / "top-right" / "bottom-left" / "bottom-right" quarter,
/// "center", "next-monitor", "maximize" (again: back to its old size), "restore", "minimize",
/// "topmost" (always on top; again: off).
pub fn place(hwnd: Hwnd, cmd: &str) -> Res<()> {
    use windows::Win32::UI::WindowsAndMessaging::{IsZoomed, SW_MAXIMIZE, SW_MINIMIZE};
    let _dpi = PhysicalPixels::new();
    let w = h(hwnd);
    unsafe {
        match cmd {
            "maximize" => {
                let _ = ShowWindow(w, if IsZoomed(w).as_bool() { SW_RESTORE } else { SW_MAXIMIZE });
                return Ok(());
            }
            "restore" => {
                let _ = ShowWindow(w, SW_RESTORE);
                return Ok(());
            }
            "minimize" => {
                let _ = ShowWindow(w, SW_MINIMIZE);
                return Ok(());
            }
            "topmost" => return toggle_topmost(hwnd).map(|_| ()),
            _ => {}
        }
        if IsIconic(w).as_bool() {
            let _ = ShowWindow(w, SW_RESTORE);
        }
        let area = work_area_of(w)?;
        if cmd == "next-monitor" {
            let list = monitors();
            if list.len() < 2 {
                return Err(crate::tr!("모니터가 하나뿐이에요", "There is only one monitor"));
            }
            let i = list.iter().position(|m| m.work == area).unwrap_or(0);
            return move_between(w, area, list[(i + 1) % list.len()].work);
        }
        let (aw, ah) = (area.right - area.left, area.bottom - area.top);
        let (hw, hh) = (aw / 2, ah / 2);
        let (x, y, width, height) = match cmd {
            "left" => (0, 0, hw, ah),
            "right" => (hw, 0, aw - hw, ah),
            "top-left" => (0, 0, hw, hh),
            "top-right" => (hw, 0, aw - hw, hh),
            "bottom-left" => (0, hh, hw, ah - hh),
            "bottom-right" => (hw, hh, aw - hw, ah - hh),
            "center" => {
                let (cw, ch) = (aw * 3 / 5, ah * 3 / 4);
                ((aw - cw) / 2, (ah - ch) / 2, cw, ch)
            }
            _ => return Err(format!("unknown window cmd: {cmd}")),
        };
        if IsZoomed(w).as_bool() {
            let _ = ShowWindow(w, SW_RESTORE);
        }
        set_seen_rect(w, area.left + x, area.top + y, width, height)
    }
}

/// Every window onto the main monitor: also brings back windows left off screen when a monitor
/// was unplugged. Minimized windows stay as they are.
fn gather_windows() -> Res<()> {
    let _dpi = PhysicalPixels::new();
    let list = monitors();
    let Some(main) = list.iter().find(|m| m.primary).or(list.first()) else {
        return Err(crate::tr!("모니터 정보를 읽지 못했어요", "Couldn't read the monitor layout"));
    };
    for hwnd in alt_tab_windows() {
        let w = h(hwnd);
        if is_minimized(hwnd) {
            continue;
        }
        let Ok(from) = work_area_of(w) else { continue };
        let (r, _) = seen_rect(w);
        // well inside the main monitor already: leave it
        let inside = |a: &RECT| r.left >= a.left - 8 && r.top >= a.top - 8 && r.right <= a.right + 8 && r.bottom <= a.bottom + 8;
        if inside(&main.work) || inside(&main.whole) {
            continue;
        }
        // (one partly off the main monitor is pulled in whole)
        let _ = move_between(w, from, main.work);
    }
    Ok(())
}

/// Turns the monitors off (moving the mouse or a key turns them on again).
fn monitors_off() -> Res<()> {
    use windows::Win32::UI::WindowsAndMessaging::{PostMessageW, HWND_BROADCAST, SC_MONITORPOWER, WM_SYSCOMMAND};
    // a moment first, so the tap that asked for it doesn't count as the wake-up
    sleep(Duration::from_millis(400));
    unsafe { PostMessageW(Some(HWND_BROADCAST), WM_SYSCOMMAND, WPARAM(SC_MONITORPOWER as usize), LPARAM(2)) }.msg()
}

// ---------------------------------------------------------------- saved layouts

/// Where every open window is now, to save as a layout: [{exe, title, state: "normal" | "max" |
/// "min", rect: [x, y, width, height]}] in physical pixels (rect is left out for "min").
pub fn capture_layout() -> Vec<serde_json::Value> {
    use windows::Win32::UI::WindowsAndMessaging::IsZoomed;
    let _dpi = PhysicalPixels::new();
    alt_tab_windows()
        .into_iter()
        .filter_map(|hwnd| {
            let exe = process_name(hwnd);
            if exe.is_empty() || exe == "dustdeck.exe" {
                return None;
            }
            let w = h(hwnd);
            let mut item = serde_json::json!({"exe": exe, "title": window_title(hwnd)});
            if is_minimized(hwnd) {
                item["state"] = "min".into();
            } else {
                let (r, _) = seen_rect(w);
                item["state"] = if unsafe { IsZoomed(w).as_bool() } { "max" } else { "normal" }.into();
                item["rect"] = serde_json::json!([r.left, r.top, r.right - r.left, r.bottom - r.top]);
            }
            Some(item)
        })
        .collect()
}

/// How alike two window titles are: the same, one inside the other, or how many words they share
/// (a browser's title is its tab's, an editor's its file's, so they drift).
fn title_score(saved: &str, now: &str) -> usize {
    if saved == now {
        return 1000;
    }
    if !saved.is_empty() && !now.is_empty() && (saved.contains(now) || now.contains(saved)) {
        return 500;
    }
    let words: Vec<&str> = saved.split(|c: char| !c.is_alphanumeric()).filter(|w| w.chars().count() > 1).collect();
    now.split(|c: char| !c.is_alphanumeric()).filter(|w| words.contains(w)).count()
}

/// Puts the open windows where a saved layout had them. A window is matched by its program and,
/// among several of the same program, by its title. Programs that aren't open are skipped.
/// Returns how many windows were placed and how many saved ones weren't found.
pub fn apply_layout(saved: &[serde_json::Value]) -> Res<(usize, usize)> {
    use windows::Win32::UI::WindowsAndMessaging::{IsZoomed, SW_MAXIMIZE, SW_MINIMIZE};
    let _dpi = PhysicalPixels::new();
    let mons = monitors();
    let mut open: Vec<(Hwnd, String, String)> =
        alt_tab_windows().into_iter().map(|w| (w, process_name(w), window_title(w))).collect();
    let (mut placed, mut missing) = (0, 0);
    for item in saved {
        let exe = item["exe"].as_str().unwrap_or("").to_lowercase();
        let title = item["title"].as_str().unwrap_or("");
        let best = open
            .iter()
            .enumerate()
            .filter(|(_, (_, e, _))| *e == exe)
            .max_by_key(|(_, (_, _, t))| title_score(title, t))
            .map(|(i, _)| i);
        let Some(i) = best else {
            missing += 1;
            continue;
        };
        let (hwnd, _, _) = open.remove(i);
        let w = h(hwnd);
        let state = item["state"].as_str().unwrap_or("normal");
        if state == "min" {
            unsafe {
                let _ = ShowWindow(w, SW_MINIMIZE);
            }
            placed += 1;
            continue;
        }
        let r: Vec<i32> = item["rect"].as_array().map(|a| a.iter().filter_map(|v| v.as_i64()).map(|v| v as i32).collect()).unwrap_or_default();
        if r.len() != 4 {
            continue;
        }
        // the monitor it was on: the one holding its middle, else (that monitor is gone) the main one
        let (cx, cy) = (r[0] + r[2] / 2, r[1] + r[3] / 2);
        let Some(mon) = mons
            .iter()
            .find(|m| cx >= m.whole.left && cx < m.whole.right && cy >= m.whole.top && cy < m.whole.bottom)
            .or_else(|| mons.iter().find(|m| m.primary))
            .or(mons.first())
        else {
            continue;
        };
        let a = mon.work;
        unsafe {
            if IsIconic(w).as_bool() || IsZoomed(w).as_bool() {
                let _ = ShowWindow(w, SW_RESTORE);
            }
        }
        if state == "max" {
            // onto that monitor first, so maximizing fills that one
            let _ = set_seen_rect(w, a.left + 40, a.top + 40, (a.right - a.left) / 2, (a.bottom - a.top) / 2);
            unsafe {
                let _ = ShowWindow(w, SW_MAXIMIZE);
            }
        } else {
            let width = r[2].clamp(200, a.right - a.left);
            let height = r[3].clamp(120, a.bottom - a.top);
            let x = r[0].clamp(a.left, a.right - width);
            let y = r[1].clamp(a.top, a.bottom - height);
            let _ = set_seen_rect(w, x, y, width, height);
        }
        placed += 1;
    }
    if placed == 0 && !saved.is_empty() {
        return Err(crate::tr!("저장한 배치의 프로그램이 하나도 열려 있지 않아요", "None of the layout's programs are open"));
    }
    Ok((placed, missing))
}

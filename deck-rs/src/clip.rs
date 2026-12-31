//! The PC's clipboard as text, for the tablet's memo page: a memo written on the tablet goes to
//! the clipboard (or is typed straight into the window in front), and what the PC copied comes
//! back to the tablet.

use crate::util::Res;
use serde_json::{json, Value};

/// {"cmd": "copy" | "type" | "get", "text"}
/// Only while the deck has a memo.
pub fn command(req: &Value, cfg: &Value) -> Res<Value> {
    if !crate::tabedit::may_add(cfg, "memo") {
        return Err(crate::tr!("이 버튼판에는 메모가 없어요", "This deck has no memo"));
    }
    let text = crate::util::s(req, "text");
    match crate::util::s(req, "cmd") {
        "copy" => set(text).map(|_| json!({"ok": true})),
        "type" => crate::input::type_text(text).map(|_| json!({"ok": true})),
        "get" => get().map(|t| json!({"ok": true, "text": t})),
        c => Err(format!("unknown clipboard command: {c}")),
    }
}

#[cfg(windows)]
const CF_UNICODETEXT: u32 = 13;

/// Opens the clipboard, trying again for a moment while another program has it open.
#[cfg(windows)]
fn open() -> Res<()> {
    use windows::Win32::System::DataExchange::OpenClipboard;
    for _ in 0..10 {
        if unsafe { OpenClipboard(None) }.is_ok() {
            return Ok(());
        }
        std::thread::sleep(std::time::Duration::from_millis(30));
    }
    Err(crate::tr!("다른 프로그램이 클립보드를 쓰고 있어요", "Another program is using the clipboard"))
}

#[cfg(windows)]
pub fn set(text: &str) -> Res<()> {
    use windows::Win32::Foundation::{GlobalFree, HANDLE, HGLOBAL};
    use windows::Win32::System::DataExchange::{CloseClipboard, EmptyClipboard, SetClipboardData};
    use windows::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE};
    // Windows line ends, so Notepad and friends show the lines
    let wide: Vec<u16> = text.replace("\r\n", "\n").replace('\n', "\r\n").encode_utf16().chain(Some(0)).collect();
    open()?;
    let r = unsafe {
        let _ = EmptyClipboard();
        match GlobalAlloc(GMEM_MOVEABLE, wide.len() * 2) {
            Ok(mem) => {
                let p = GlobalLock(mem) as *mut u16;
                if !p.is_null() {
                    std::ptr::copy_nonoverlapping(wide.as_ptr(), p, wide.len());
                }
                let _ = GlobalUnlock(mem);
                // the clipboard owns the memory once it takes it
                SetClipboardData(CF_UNICODETEXT, Some(HANDLE(mem.0))).map(|_| ()).map_err(|e| {
                    let _ = GlobalFree(Some(HGLOBAL(mem.0)));
                    e.to_string()
                })
            }
            Err(e) => Err(e.to_string()),
        }
    };
    unsafe {
        let _ = CloseClipboard();
    }
    r
}

#[cfg(windows)]
pub fn get() -> Res<String> {
    use windows::Win32::Foundation::HGLOBAL;
    use windows::Win32::System::DataExchange::{CloseClipboard, GetClipboardData, IsClipboardFormatAvailable};
    use windows::Win32::System::Memory::{GlobalLock, GlobalUnlock};
    if unsafe { IsClipboardFormatAvailable(CF_UNICODETEXT) }.is_err() {
        return Ok(String::new()); // a picture or files: no text
    }
    open()?;
    let text = unsafe {
        match GetClipboardData(CF_UNICODETEXT) {
            Ok(h) => {
                let mem = HGLOBAL(h.0);
                let p = GlobalLock(mem) as *const u16;
                let t = if p.is_null() {
                    String::new()
                } else {
                    let mut n = 0;
                    while *p.add(n) != 0 {
                        n += 1;
                    }
                    String::from_utf16_lossy(std::slice::from_raw_parts(p, n))
                };
                let _ = GlobalUnlock(mem);
                t
            }
            Err(_) => String::new(),
        }
    };
    unsafe {
        let _ = CloseClipboard();
    }
    Ok(text.replace("\r\n", "\n"))
}

#[cfg(not(windows))]
pub fn set(text: &str) -> Res<()> {
    use std::io::Write;
    let mut p = std::process::Command::new("pbcopy").stdin(std::process::Stdio::piped()).spawn().map_err(|e| e.to_string())?;
    p.stdin.take().ok_or("no stdin")?.write_all(text.as_bytes()).map_err(|e| e.to_string())?;
    p.wait().map(|_| ()).map_err(|e| e.to_string())
}

#[cfg(not(windows))]
pub fn get() -> Res<String> {
    let out = std::process::Command::new("pbpaste").output().map_err(|e| e.to_string())?;
    Ok(String::from_utf8_lossy(&out.stdout).into_owned())
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    /// Puts a line on this PC's clipboard and reads it back, then puts back what was there.
    #[test]
    #[ignore = "uses this PC's clipboard"]
    fn round_trip() {
        let was = get().unwrap();
        set("메모 test\n둘째 줄").unwrap();
        assert_eq!(get().unwrap(), "메모 test\n둘째 줄");
        set(&was).unwrap();
    }
}

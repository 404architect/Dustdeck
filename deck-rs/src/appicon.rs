//! Programs' own icons for buttons that start a program (button "icon": "exe"), and the kind of
//! thing a button does ("cat"), which picks its quiet background color on the tablet.
//!
//! An icon is asked from the Windows shell once, as a 96 px picture, and kept in the appicons
//! folder as a PNG named after the program; /icons/ serves it like an uploaded button picture
//! (kept apart so the editor's list of uploaded pictures doesn't fill up with them).

use crate::util;
use serde_json::Value;
use std::path::Path;

const SIZE: i32 = 96;

/// What a button starts, the way the shell can find it: an .exe or shortcut path, or
/// shell:AppsFolder\<app id>. None for anything that is not a program.
pub fn target(action: &Value) -> Option<String> {
    find(action).filter(|t| !far(t))
}

/// A path on another computer (\\server\share). Looking at one makes Windows sign in there, so a page file
/// from someone else could send this PC to a server of theirs just by being shown.
fn far(p: &str) -> bool {
    let sep = |c: char| c == '\\' || c == '/';
    let mut c = p.trim_start().chars();
    (c.next().is_some_and(sep) && c.next().is_some_and(|c| sep(c) || c == '?')) || p.to_lowercase().starts_with("shell:") && p.contains("\\\\")
}

fn find(action: &Value) -> Option<String> {
    match util::s(action, "type") {
        "run" => {
            let p = util::expand_env(util::s(action, "path"));
            if far(&p) {
                return None;
            }
            let name = p.rsplit(['\\', '/']).next().unwrap_or("").to_lowercase();
            // helpers that stand for a command, not a program of their own
            if matches!(name.as_str(), "rundll32.exe" | "cmd.exe" | "powershell.exe" | "pwsh.exe" | "wscript.exe" | "cscript.exe") {
                return None;
            }
            // calc.exe only starts the Calculator app; its own icon is a plain gray box
            if name == "calc.exe" || name == "calc" {
                return Some("shell:AppsFolder\\Microsoft.WindowsCalculator_8wekyb3d8bbwe!App".to_string());
            }
            resolve(&p)
        }
        "open" => {
            let t = util::s(action, "target");
            // (get: a path in Korean must not be cut inside a letter)
            if t.get(..16).is_some_and(|p| p.eq_ignore_ascii_case("shell:AppsFolder")) {
                return Some(t.to_string());
            }
            // a Steam game: the icon Steam keeps for its desktop shortcut
            if let Some(id) = t.strip_prefix("steam://rungameid/") {
                return crate::downloads::steam_icon(id.trim_end_matches('/'));
            }
            let p = util::expand_env(t);
            let low = p.to_lowercase();
            (!far(&p) && (low.ends_with(".exe") || low.ends_with(".lnk"))).then_some(p).filter(|p| Path::new(p).exists())
        }
        _ => None,
    }
}

/// The program a button starts, as its notifications name it: the app id of a Start menu entry,
/// or an exe's name without ".exe"; lower case. None for anything that is not a program.
pub fn app_id(action: &Value) -> Option<String> {
    let t = match util::s(action, "type") {
        "run" => util::s(action, "path"),
        "open" => util::s(action, "target"),
        _ => return None,
    };
    let low = t.to_lowercase();
    if let Some(id) = low.strip_prefix("shell:appsfolder\\") {
        return Some(id.to_string());
    }
    let stem = low.rsplit(['\\', '/']).next()?.strip_suffix(".exe")?;
    (stem.len() >= 3 && !["cmd", "powershell", "pwsh", "rundll32", "explorer"].contains(&stem)).then(|| stem.to_string())
}

/// A bare "notepad.exe": where Windows would find it.
fn resolve(p: &str) -> Option<String> {
    if Path::new(p).is_absolute() {
        return Path::new(p).exists().then(|| p.to_string());
    }
    let mut dirs = vec![util::expand_env("%SystemRoot%\\System32"), util::expand_env("%SystemRoot%")];
    if let Ok(path) = std::env::var("PATH") {
        dirs.extend(path.split(';').filter(|d| !d.is_empty()).map(String::from));
    }
    let name = if p.to_lowercase().ends_with(".exe") { p.to_string() } else { format!("{p}.exe") };
    dirs.iter().map(|d| Path::new(d).join(&name)).find(|f| f.exists()).map(|f| f.to_string_lossy().into_owned())
}

/// The icon file for this action ("abcdef012345.png" in the appicons folder), made the first time.
pub fn icon_file(action: &Value) -> Option<String> {
    let t = target(action)?;
    let name = format!("{}.png", &format!("{:x}", md5::compute(format!("exe:{}", t.to_lowercase())))[..12]);
    let file = util::path("appicons").join(&name);
    if file.exists() {
        return Some(name);
    }
    let png = extract(&t)?;
    let _ = std::fs::create_dir_all(util::path("appicons"));
    std::fs::write(&file, png).ok()?;
    Some(name)
}

/// What kind of thing the button does: window, app, web, media, file, keys or alert.
pub fn category(action: &Value) -> &'static str {
    let ty = util::s(action, "type");
    match ty {
        "window" => "window",
        "media" | "sound" | "obs" | "discord" => "media",
        "light" => "file",
        "run" => {
            if target(action).is_some() { "app" }
            else if util::s(action, "args").contains("LockWorkStation") || action.to_string().contains("LockWorkStation") { "alert" }
            else { "app" }
        }
        "open" => {
            let t = util::s(action, "target");
            if t.starts_with("steam://") { "app" }
            else if t.starts_with("http://") || t.starts_with("https://") { "web" }
            else if target(action).is_some() || t.to_lowercase().starts_with("shell:appsfolder") { "app" }
            else { "file" }
        }
        "hotkey" => {
            let k = util::s(action, "keys").to_lowercase().replace(' ', "");
            if k == "win+l" { "alert" } else { "keys" }
        }
        "power" | "wol" | "nas" => "alert",
        "pc" => match util::s(action, "cmd") {
            "lock" | "sleep" => "alert",
            _ => "window",
        },
        "http" | "weather" => "web",
        _ => "keys",
    }
}

/// The program's icon as PNG bytes, from the shell. Not available on macOS: buttons fall back to a line icon.
#[cfg(not(windows))]
pub(crate) fn extract(_target: &str) -> Option<Vec<u8>> {
    None
}

/// The program's icon as PNG bytes, from the shell.
#[cfg(windows)]
pub(crate) fn extract(target: &str) -> Option<Vec<u8>> {
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::SIZE;
    use windows::Win32::Graphics::Gdi::{
        CreateCompatibleDC, DeleteDC, DeleteObject, GetDIBits, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS,
    };
    use windows::Win32::UI::Shell::{IShellItemImageFactory, SHCreateItemFromParsingName, SIIGBF_BIGGERSIZEOK, SIIGBF_ICONONLY};
    util::com_init();
    let w = util::wide(target);
    unsafe {
        let factory: IShellItemImageFactory = SHCreateItemFromParsingName(PCWSTR(w.as_ptr()), None).ok()?;
        let hbm = factory.GetImage(SIZE { cx: SIZE, cy: SIZE }, SIIGBF_ICONONLY | SIIGBF_BIGGERSIZEOK).ok()?;
        let dc = CreateCompatibleDC(None);
        let mut info = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: SIZE,
                biHeight: -SIZE, // top-down rows
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };
        let mut bgra = vec![0u8; (SIZE * SIZE * 4) as usize];
        let rows = GetDIBits(dc, hbm, 0, SIZE as u32, Some(bgra.as_mut_ptr().cast()), &mut info, DIB_RGB_COLORS);
        let _ = DeleteDC(dc);
        let _ = DeleteObject(hbm.into());
        if rows == 0 {
            return None;
        }
        // BGRA, premultiplied (or with no alpha at all) -> straight RGBA
        let opaque = bgra.chunks(4).all(|p| p[3] == 0);
        let mut rgba = Vec::with_capacity(bgra.len());
        for p in bgra.chunks(4) {
            // no alpha: an old-style icon drawn on black, so black is its see-through part
            let a = if opaque { if p[0] == 0 && p[1] == 0 && p[2] == 0 { 0 } else { 255 } } else { p[3] };
            let un = |c: u8| if a == 0 || opaque { c } else { ((c as u32 * 255 + a as u32 / 2) / a as u32).min(255) as u8 };
            rgba.extend_from_slice(&[un(p[2]), un(p[1]), un(p[0]), a]);
        }
        if rgba.chunks(4).all(|p| p[3] == 0) {
            return None;
        }
        Some(png(SIZE as u32, SIZE as u32, &rgba))
    }
}

/// A minimal PNG writer: RGBA, no filtering, zlib "stored" blocks (no compression library needed;
/// a 96 px icon is about 37 KB).
fn png(w: u32, h: u32, rgba: &[u8]) -> Vec<u8> {
    let mut raw = Vec::with_capacity((w * 4 + 1) as usize * h as usize);
    for row in rgba.chunks((w * 4) as usize) {
        raw.push(0);
        raw.extend_from_slice(row);
    }
    let mut z = vec![0x78, 0x01];
    let mut chunks = raw.chunks(65535).peekable();
    while let Some(c) = chunks.next() {
        z.push(if chunks.peek().is_none() { 1 } else { 0 });
        let n = c.len() as u16;
        z.extend_from_slice(&n.to_le_bytes());
        z.extend_from_slice(&(!n).to_le_bytes());
        z.extend_from_slice(c);
    }
    let (mut a, mut b) = (1u32, 0u32);
    for &x in &raw {
        a = (a + x as u32) % 65521;
        b = (b + a) % 65521;
    }
    z.extend_from_slice(&((b << 16) | a).to_be_bytes());

    let mut out = vec![0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a];
    let mut ihdr = Vec::new();
    ihdr.extend_from_slice(&w.to_be_bytes());
    ihdr.extend_from_slice(&h.to_be_bytes());
    ihdr.extend_from_slice(&[8, 6, 0, 0, 0]);
    for (kind, data) in [(b"IHDR", &ihdr), (b"IDAT", &z), (b"IEND", &Vec::new())] {
        out.extend_from_slice(&(data.len() as u32).to_be_bytes());
        let start = out.len();
        out.extend_from_slice(kind);
        out.extend_from_slice(data);
        let crc = crc32(&out[start..]);
        out.extend_from_slice(&crc.to_be_bytes());
    }
    out
}

fn crc32(data: &[u8]) -> u32 {
    let mut c = 0xffff_ffffu32;
    for &x in data {
        c ^= x as u32;
        for _ in 0..8 {
            c = if c & 1 != 0 { 0xedb8_8320 ^ (c >> 1) } else { c >> 1 };
        }
    }
    !c
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn other_computers_are_left_alone() {
        for p in ["\\\\host\\s\\x.exe", "//host/s/x.exe", "\\/host/s/x.exe", "\\\\?\\UNC\\host\\s\\x.exe", "\\??\\UNC\\host\\s\\x.exe", " \\\\host\\x.exe", "shell:AppsFolder\\\\host\\x"] {
            assert!(far(p), "{p}");
        }
        for p in ["C:\\Windows\\notepad.exe", "notepad.exe", "\\tools\\x.exe", "shell:AppsFolder\\Microsoft.WindowsCalculator_8wekyb3d8bbwe!App", ""] {
            assert!(!far(p), "{p}");
        }
    }
}

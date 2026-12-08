//! Screenshots from the tablet: the whole screen, one monitor, the window in front, a part of a
//! monitor picked on the tablet, a long page scrolled and stitched, and the same again every few
//! seconds. Saved as PNG in Pictures\Dustdeck (single shots also go to the clipboard), listed back
//! to the tablet with small previews, and copied, shown in the folder or sent to the recycle bin
//! from there.
//!
//! Pixels come from the screen as it is drawn (GDI), so a game in exclusive fullscreen may come
//! out black; borderless and windowed games are fine.

use crate::input::{self, PhysicalPixels};
use crate::util::{self, OrMsg, Res};
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use windows::Win32::Graphics::Gdi::{
    BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC, GetDIBits, ReleaseDC, SelectObject, BITMAPINFO,
    BITMAPINFOHEADER, BI_RGB, CAPTUREBLT, DIB_RGB_COLORS, SRCCOPY,
};

/// An image in memory: RGB, 3 bytes a pixel, top row first.
#[derive(Clone)]
pub struct Img {
    w: usize,
    h: usize,
    rgb: Vec<u8>,
}

/// The monitor grabbed for "pick a part": kept until the part is saved or another is grabbed.
static REGION: Mutex<Option<Img>> = Mutex::new(None);

/// Repeated shots: {done, total, every} while running.
static REPEAT: Mutex<Option<(u32, u32, u32)>> = Mutex::new(None);
static REPEAT_STOP: AtomicBool = AtomicBool::new(false);

/// Where shots are saved: Pictures\Dustdeck.
pub fn dir() -> PathBuf {
    let pics = unsafe {
        use windows::Win32::UI::Shell::{FOLDERID_Pictures, SHGetKnownFolderPath, KF_FLAG_DEFAULT};
        SHGetKnownFolderPath(&FOLDERID_Pictures, KF_FLAG_DEFAULT, None).ok().map(|p| {
            let s = p.to_string().unwrap_or_default();
            windows::Win32::System::Com::CoTaskMemFree(Some(p.0 as *const _));
            PathBuf::from(s)
        })
    };
    let d = pics
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or_else(|| PathBuf::from(std::env::var("USERPROFILE").unwrap_or_default()).join("Pictures"))
        .join("Dustdeck");
    let _ = std::fs::create_dir_all(&d);
    d
}

/// Copies a rectangle of the screen (physical pixels, virtual-screen coordinates).
fn grab(x: i32, y: i32, w: i32, h: i32) -> Res<Img> {
    if w <= 0 || h <= 0 {
        return Err(crate::tr!("찍을 곳의 크기가 0이에요", "Nothing to capture there"));
    }
    unsafe {
        let screen = GetDC(None);
        let mem = CreateCompatibleDC(Some(screen));
        let bmp = CreateCompatibleBitmap(screen, w, h);
        let old = SelectObject(mem, bmp.into());
        let blt = BitBlt(mem, 0, 0, w, h, Some(screen), x, y, SRCCOPY | CAPTUREBLT);
        let mut bi = BITMAPINFO::default();
        bi.bmiHeader = BITMAPINFOHEADER {
            biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: w,
            biHeight: -h, // top row first
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB.0,
            ..Default::default()
        };
        let mut bgra = vec![0u8; (w * h * 4) as usize];
        SelectObject(mem, old);
        let lines = GetDIBits(mem, bmp, 0, h as u32, Some(bgra.as_mut_ptr().cast()), &mut bi, DIB_RGB_COLORS);
        let _ = DeleteObject(bmp.into());
        let _ = DeleteDC(mem);
        ReleaseDC(None, screen);
        if blt.is_err() || lines != h {
            return Err(crate::tr!("화면을 읽지 못했어요", "Couldn't read the screen"));
        }
        let mut rgb = Vec::with_capacity((w * h * 3) as usize);
        for p in bgra.chunks_exact(4) {
            rgb.extend_from_slice(&[p[2], p[1], p[0]]);
        }
        Ok(Img { w: w as usize, h: h as usize, rgb })
    }
}

/// What to capture: "screen" (every monitor), "monitor" (n, 1 is the leftmost), "window" (the
/// one in front). Returns the rectangle in physical pixels.
fn area(what: &str, monitor: usize) -> Res<(i32, i32, i32, i32)> {
    let _px = PhysicalPixels::new();
    let mons = input::monitor_rects();
    if mons.is_empty() {
        return Err(crate::tr!("모니터를 찾지 못했어요", "Couldn't find a monitor"));
    }
    Ok(match what {
        "monitor" => {
            let m = mons.get(monitor.max(1) - 1).ok_or_else(|| crate::tr!("{monitor}번 모니터가 없어요", "There is no monitor {monitor}"))?;
            (m.0, m.1, m.2 - m.0, m.3 - m.1)
        }
        "window" => {
            let (l, t, r, b) = input::window_bounds(input::foreground());
            (l, t, r - l, b - t)
        }
        _ => {
            let (l, t) = (mons.iter().map(|m| m.0).min().unwrap(), mons.iter().map(|m| m.1).min().unwrap());
            let (r, b) = (mons.iter().map(|m| m.2).max().unwrap(), mons.iter().map(|m| m.3).max().unwrap());
            (l, t, r - l, b - t)
        }
    })
}

fn shoot(what: &str, monitor: usize) -> Res<Img> {
    let (x, y, w, h) = area(what, monitor)?;
    let _px = PhysicalPixels::new();
    grab(x, y, w, h)
}

fn encode(img: &Img, fast: bool) -> Res<Vec<u8>> {
    let mut out = vec![];
    {
        let mut e = png::Encoder::new(&mut out, img.w as u32, img.h as u32);
        e.set_color(png::ColorType::Rgb);
        e.set_depth(png::BitDepth::Eight);
        e.set_compression(if fast { png::Compression::Fastest } else { png::Compression::Fast });
        let mut w = e.write_header().map_err(|e| e.to_string())?;
        w.write_image_data(&img.rgb).map_err(|e| e.to_string())?;
    }
    Ok(out)
}

fn decode(path: &std::path::Path) -> Res<Img> {
    let f = std::io::BufReader::new(std::fs::File::open(path).msg()?);
    let mut d = png::Decoder::new(f);
    d.set_transformations(png::Transformations::EXPAND | png::Transformations::STRIP_16);
    let mut r = d.read_info().map_err(|e| e.to_string())?;
    let mut buf = vec![0u8; r.output_buffer_size().ok_or("image too big")?];
    let info = r.next_frame(&mut buf).map_err(|e| e.to_string())?;
    buf.truncate(info.buffer_size());
    let (w, h) = (info.width as usize, info.height as usize);
    let rgb = match info.color_type {
        png::ColorType::Rgb => buf,
        png::ColorType::Rgba => buf.chunks_exact(4).flat_map(|p| [p[0], p[1], p[2]]).collect(),
        png::ColorType::Grayscale => buf.iter().flat_map(|&g| [g, g, g]).collect(),
        png::ColorType::GrayscaleAlpha => buf.chunks_exact(2).flat_map(|p| [p[0], p[0], p[0]]).collect(),
        _ => return Err(crate::tr!("읽을 수 없는 그림이에요", "Can't read that picture")),
    };
    Ok(Img { w, h, rgb })
}

/// Smaller copy that fits in max×max (box average).
fn shrink(img: &Img, max: usize) -> Img {
    let scale = (img.w.max(img.h) as f64 / max.max(16) as f64).max(1.0);
    if scale <= 1.0 {
        return img.clone();
    }
    let (w, h) = (((img.w as f64 / scale) as usize).max(1), ((img.h as f64 / scale) as usize).max(1));
    let mut rgb = vec![0u8; w * h * 3];
    for y in 0..h {
        let (y0, y1) = ((y as f64 * scale) as usize, (((y + 1) as f64 * scale) as usize).min(img.h).max((y as f64 * scale) as usize + 1));
        for x in 0..w {
            let (x0, x1) = ((x as f64 * scale) as usize, (((x + 1) as f64 * scale) as usize).min(img.w).max((x as f64 * scale) as usize + 1));
            let (mut r, mut g, mut b, mut n) = (0u32, 0u32, 0u32, 0u32);
            // every second pixel is plenty for a preview
            for sy in (y0..y1).step_by(2) {
                for sx in (x0..x1).step_by(2) {
                    let i = (sy * img.w + sx) * 3;
                    r += img.rgb[i] as u32;
                    g += img.rgb[i + 1] as u32;
                    b += img.rgb[i + 2] as u32;
                    n += 1;
                }
            }
            let o = (y * w + x) * 3;
            let n = n.max(1);
            rgb[o] = (r / n) as u8;
            rgb[o + 1] = (g / n) as u8;
            rgb[o + 2] = (b / n) as u8;
        }
    }
    Img { w, h, rgb }
}

/// Saves a shot as "Dustdeck 2026-12-09 21.05.33.png" (with -2, -3 when taken in the same second).
fn save(img: &Img) -> Res<String> {
    let (y, mo, d, h, mi, s) = util::local_time();
    let stem = format!("Dustdeck {y}-{mo:02}-{d:02} {h:02}.{mi:02}.{s:02}");
    let dir = dir();
    let mut name = format!("{stem}.png");
    let mut n = 2;
    while dir.join(&name).exists() {
        name = format!("{stem}-{n}.png");
        n += 1;
    }
    std::fs::write(dir.join(&name), encode(img, false)?).msg()?;
    crate::log!("screenshot {name} ({}x{})", img.w, img.h);
    Ok(name)
}

/// A shot's file, only by a plain name that is in the folder.
fn file_of(name: &str) -> Res<PathBuf> {
    if name.is_empty() || name.contains(['/', '\\', ':']) || name.contains("..") || !name.to_lowercase().ends_with(".png") {
        return Err(crate::tr!("잘못된 파일 이름", "Bad file name"));
    }
    let p = dir().join(name);
    if !p.is_file() {
        return Err(crate::tr!("그 스크린샷이 없어요", "That screenshot is gone"));
    }
    Ok(p)
}

/// Puts a picture on the clipboard (as a DIB, which every program takes).
fn to_clipboard(img: &Img) -> Res<()> {
    use windows::Win32::Foundation::{GlobalFree, HANDLE, HGLOBAL};
    use windows::Win32::System::DataExchange::{CloseClipboard, EmptyClipboard, OpenClipboard, SetClipboardData};
    use windows::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE};
    let head = BITMAPINFOHEADER {
        biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
        biWidth: img.w as i32,
        biHeight: img.h as i32, // bottom row first, as a DIB on the clipboard is read
        biPlanes: 1,
        biBitCount: 32,
        biCompression: BI_RGB.0,
        biSizeImage: (img.w * img.h * 4) as u32,
        ..Default::default()
    };
    let hs = std::mem::size_of::<BITMAPINFOHEADER>();
    let size = hs + img.w * img.h * 4;
    unsafe {
        let mem: HGLOBAL = GlobalAlloc(GMEM_MOVEABLE, size).msg()?;
        let p = GlobalLock(mem) as *mut u8;
        if p.is_null() {
            let _ = GlobalFree(Some(mem));
            return Err("clipboard memory".into());
        }
        std::ptr::copy_nonoverlapping(&head as *const _ as *const u8, p, hs);
        let px = std::slice::from_raw_parts_mut(p.add(hs), img.w * img.h * 4);
        for y in 0..img.h {
            let src = &img.rgb[(img.h - 1 - y) * img.w * 3..][..img.w * 3];
            let dst = &mut px[y * img.w * 4..][..img.w * 4];
            for x in 0..img.w {
                dst[x * 4] = src[x * 3 + 2];
                dst[x * 4 + 1] = src[x * 3 + 1];
                dst[x * 4 + 2] = src[x * 3];
                dst[x * 4 + 3] = 255;
            }
        }
        let _ = GlobalUnlock(mem);
        let mut opened = false;
        for _ in 0..10 {
            if OpenClipboard(None).is_ok() {
                opened = true;
                break;
            }
            std::thread::sleep(Duration::from_millis(30));
        }
        if !opened {
            let _ = GlobalFree(Some(mem));
            return Err(crate::tr!("다른 프로그램이 클립보드를 쓰고 있어요", "Another program is using the clipboard"));
        }
        let _ = EmptyClipboard();
        let r = SetClipboardData(8 /* CF_DIB */, Some(HANDLE(mem.0)));
        let _ = CloseClipboard();
        if r.is_err() {
            let _ = GlobalFree(Some(mem));
            return Err(crate::tr!("클립보드에 넣지 못했어요", "Couldn't put it on the clipboard"));
        }
    }
    Ok(())
}

/// One shot, saved and put on the clipboard. Returns the file name.
pub fn take(what: &str, monitor: usize) -> Res<String> {
    let img = shoot(what, monitor)?;
    let name = save(&img)?;
    let _ = to_clipboard(&img);
    Ok(name)
}

// ---- a part of a monitor, picked on the tablet

/// Grabs the monitor and keeps it; the tablet shows it and sends back the part to keep.
pub fn region_start(monitor: usize) -> Res<Value> {
    let img = shoot("monitor", monitor)?;
    let v = json!({"ok": true, "w": img.w, "h": img.h});
    *REGION.lock().unwrap() = Some(img);
    Ok(v)
}

/// Saves the part (fractions 0..1 of the grabbed monitor) and puts it on the clipboard.
pub fn region_save(x: f64, y: f64, w: f64, h: f64) -> Res<String> {
    let img = REGION.lock().unwrap().take().ok_or_else(|| crate::tr!("영역을 다시 골라 주세요", "Please pick the part again"))?;
    let c = |v: f64| v.clamp(0.0, 1.0);
    let (x0, y0) = ((c(x) * img.w as f64) as usize, (c(y) * img.h as f64) as usize);
    let (x1, y1) = (((c(x + w)) * img.w as f64) as usize, ((c(y + h)) * img.h as f64) as usize);
    if x1 <= x0 + 2 || y1 <= y0 + 2 {
        return Err(crate::tr!("고른 영역이 너무 작아요", "The part is too small"));
    }
    let (cw, ch) = (x1 - x0, y1 - y0);
    let mut rgb = Vec::with_capacity(cw * ch * 3);
    for row in y0..y1 {
        rgb.extend_from_slice(&img.rgb[(row * img.w + x0) * 3..(row * img.w + x1) * 3]);
    }
    let part = Img { w: cw, h: ch, rgb };
    let name = save(&part)?;
    let _ = to_clipboard(&part);
    Ok(name)
}

pub fn region_cancel() {
    *REGION.lock().unwrap() = None;
}

// ---- the same shot every few seconds

pub fn repeat_start(what: &str, monitor: usize, every: u32, count: u32) -> Res<()> {
    let (every, count) = (every.clamp(1, 3600), count.clamp(1, 500));
    {
        let mut r = REPEAT.lock().unwrap();
        if r.is_some() {
            return Err(crate::tr!("반복 캡처가 이미 돌고 있어요", "Repeated shots are already running"));
        }
        *r = Some((0, count, every));
    }
    REPEAT_STOP.store(false, Ordering::SeqCst);
    let what = what.to_string();
    std::thread::spawn(move || {
        for i in 0..count {
            if i > 0 {
                for _ in 0..every * 10 {
                    if REPEAT_STOP.load(Ordering::SeqCst) {
                        break;
                    }
                    std::thread::sleep(Duration::from_millis(100));
                }
            }
            if REPEAT_STOP.load(Ordering::SeqCst) {
                break;
            }
            if let Err(e) = shoot(&what, monitor).and_then(|img| save(&img)) {
                crate::log!("repeated screenshot failed: {e}");
            }
            if let Some(r) = REPEAT.lock().unwrap().as_mut() {
                r.0 = i + 1;
            }
        }
        *REPEAT.lock().unwrap() = None;
    });
    Ok(())
}

pub fn repeat_stop() {
    REPEAT_STOP.store(true, Ordering::SeqCst);
}

// ---- a long page: scroll the window in front and stitch the shots

/// A hash per row (the rightmost columns, where a scrollbar moves, left out); None for a row of
/// one color, which can't tell where it belongs.
fn row_hashes(img: &Img) -> Vec<Option<u64>> {
    let skip = 28.min(img.w / 4);
    (0..img.h)
        .map(|y| {
            let row = &img.rgb[y * img.w * 3..(y * img.w + img.w - skip) * 3];
            if row.chunks_exact(3).all(|p| p == &row[..3]) {
                return None;
            }
            let mut h: u64 = 0xcbf29ce484222325;
            for &b in row {
                h = (h ^ b as u64).wrapping_mul(0x100000001b3);
            }
            Some(h)
        })
        .collect()
}

/// Grey copy, for comparing shots.
fn grey(img: &Img) -> Vec<u8> {
    img.rgb.chunks_exact(3).map(|p| ((p[0] as u32 * 3 + p[1] as u32 * 6 + p[2] as u32) / 10) as u8).collect()
}

/// How far the content moved up from a to b, looking at rows between head and h - foot. Compares
/// pixels loosely (every few rows and columns, mean difference), so things drawn a little
/// differently after scrolling (a blinking caret, spelling marks, hover) don't throw it off.
fn shift(a: &[u8], b: &[u8], w: usize, h: usize, head: usize, foot: usize) -> Option<usize> {
    let end = h.saturating_sub(foot);
    let cols = w.saturating_sub(28.min(w / 4)); // a scrollbar moves on the right
    let diff = |d: usize| -> Option<f64> {
        let (mut sum, mut n) = (0u64, 0u64);
        for y in (head..end.checked_sub(d)?).step_by(3) {
            let (ra, rb) = (&a[(y + d) * w..(y + d) * w + cols], &b[y * w..y * w + cols]);
            for x in (0..cols).step_by(5) {
                sum += (ra[x] as i32 - rb[x] as i32).unsigned_abs() as u64;
                n += 1;
            }
        }
        (n >= 400).then(|| sum as f64 / n as f64)
    };
    let still = diff(0)?;
    if still < 0.5 {
        return None; // nothing moved: the end
    }
    let mut best: Option<(usize, f64)> = None;
    for d in 1..end.saturating_sub(head + 30) {
        if let Some(e) = diff(d) {
            if best.is_none_or(|(_, be)| e < be) {
                best = Some((d, e));
            }
        }
    }
    let (d, e) = best?;
    (e < 6.0 && e < still * 0.4).then_some(d)
}

pub fn scroll_shot() -> Res<String> {
    use windows::Win32::Foundation::POINT;
    use windows::Win32::UI::WindowsAndMessaging::{GetCursorPos, SetCursorPos};
    let (x, y, w, h) = area("window", 0)?;
    if w < 50 || h < 100 {
        return Err(crate::tr!("앞에 있는 윈도우가 너무 작아요", "The window in front is too small"));
    }
    let _px = PhysicalPixels::new();
    let mut cursor = POINT::default();
    unsafe {
        let _ = GetCursorPos(&mut cursor);
        let _ = SetCursorPos(x + w / 2, y + h / 2);
    }
    let result = (|| -> Res<Img> {
        let mut prev = grab(x, y, w, h)?;
        let mut out = prev.rgb.clone();
        let mut ph = row_hashes(&prev);
        let mut pg = grey(&prev);
        let mut tail: Vec<u8> = vec![]; // a footer that stays put, added once at the end
        let mut total_h = prev.h;
        // wheel notches a step: grown or shrunk so each step moves about half the window
        let mut notches = 3.0f64;
        for _ in 0..80 {
            input::mouse_wheel(0, (notches.round() as i32).max(1) * 120)?;
            std::thread::sleep(Duration::from_millis(500));
            let next = grab(x, y, w, h)?;
            let nh = row_hashes(&next);
            let ng = grey(&next);
            // rows that stayed where they were at the top (a header) and bottom (a footer)
            let head = ph.iter().zip(&nh).take_while(|(a, b)| a == b).count();
            if head >= prev.h {
                break; // nothing moved: the end
            }
            let foot = ph.iter().rev().zip(nh.iter().rev()).take_while(|(a, b)| a == b).count();
            let Some(d) = shift(&pg, &ng, w as usize, next.h, head, foot) else { break };
            let seen = prev.h.saturating_sub(head + foot).max(1) as f64;
            notches = (notches * (seen * 0.5 / d as f64)).clamp(1.0, 20.0);
            if tail.is_empty() && foot > 0 {
                tail = next.rgb[(next.h - foot) * w as usize * 3..].to_vec();
                out.truncate((total_h - foot) * w as usize * 3);
                total_h -= foot;
            }
            let from = next.h - foot - d;
            out.extend_from_slice(&next.rgb[from * w as usize * 3..(next.h - foot) * w as usize * 3]);
            total_h += d;
            prev = next;
            ph = nh;
            pg = ng;
            if total_h > 30000 {
                break;
            }
        }
        let foot_rows = tail.len() / (w as usize * 3);
        out.extend_from_slice(&tail);
        Ok(Img { w: w as usize, h: total_h + foot_rows, rgb: out })
    })();
    unsafe {
        let _ = SetCursorPos(cursor.x, cursor.y);
    }
    let img = result?;
    let name = save(&img)?;
    let _ = to_clipboard(&img);
    Ok(name)
}

// ---- the list, previews and what to do with a shot

/// The newest shots first (up to 40), and repeated shots while they run.
pub fn state() -> Value {
    let mut files: Vec<(std::time::SystemTime, String)> = std::fs::read_dir(dir())
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().to_string();
            if !name.to_lowercase().ends_with(".png") {
                return None;
            }
            Some((e.metadata().ok()?.modified().ok()?, name))
        })
        .collect();
    files.sort_by(|a, b| b.0.cmp(&a.0));
    let shots: Vec<Value> = files.into_iter().take(40).map(|(t, n)| json!({"name": n, "time": util::secs(t)})).collect();
    let mons: Vec<Value> = {
        let _px = PhysicalPixels::new();
        input::monitor_rects().iter().map(|m| json!({"w": m.2 - m.0, "h": m.3 - m.1, "main": m.4})).collect()
    };
    let rep = REPEAT.lock().unwrap().map(|(done, total, every)| json!({"done": done, "total": total, "every": every}));
    json!({"ok": true, "shots": shots, "monitors": mons, "repeat": rep, "folder": dir().to_string_lossy()})
}

/// A shot (or the monitor grabbed for picking a part: "-region-") as PNG, made to fit max×max.
pub fn image(name: &str, max: usize) -> Res<Vec<u8>> {
    let img = if name == "-region-" {
        REGION.lock().unwrap().clone().ok_or("no region")?
    } else {
        decode(&file_of(name)?)?
    };
    encode(&shrink(&img, max.clamp(64, 2400)), true)
}

pub fn copy(name: &str) -> Res<()> {
    to_clipboard(&decode(&file_of(name)?)?)
}

/// Opens the folder in File Explorer with the shot selected.
pub fn show(name: &str) -> Res<()> {
    let p = file_of(name)?;
    std::process::Command::new("explorer.exe").arg(format!("/select,{}", p.display())).spawn().msg()?;
    Ok(())
}

/// Sends a shot to the recycle bin.
pub fn delete(name: &str) -> Res<()> {
    use windows::Win32::UI::Shell::{SHFileOperationW, FOF_ALLOWUNDO, FOF_NOCONFIRMATION, FOF_NOERRORUI, FOF_SILENT, FO_DELETE, SHFILEOPSTRUCTW};
    let p = file_of(name)?;
    let mut from: Vec<u16> = p.as_os_str().encode_wide_z();
    from.push(0); // the list ends with two zeros
    let mut op = SHFILEOPSTRUCTW {
        wFunc: FO_DELETE,
        pFrom: windows::core::PCWSTR(from.as_ptr()),
        fFlags: (FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_SILENT | FOF_NOERRORUI).0 as u16,
        ..Default::default()
    };
    let r = unsafe { SHFileOperationW(&mut op) };
    if r != 0 {
        return Err(crate::tr!("지우지 못했어요 ({r})", "Couldn't delete it ({r})"));
    }
    Ok(())
}

trait WideZ {
    fn encode_wide_z(&self) -> Vec<u16>;
}
impl WideZ for std::ffi::OsStr {
    fn encode_wide_z(&self) -> Vec<u16> {
        use std::os::windows::ffi::OsStrExt;
        self.encode_wide().chain(std::iter::once(0)).collect()
    }
}

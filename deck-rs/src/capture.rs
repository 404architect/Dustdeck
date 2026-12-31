//! Screenshots from the tablet: the whole screen, one monitor, the active window, a part of the
//! screen or a window picked on the PC with a crosshair, a long page scrolled and stitched, the
//! last shot taken again, and the same every few seconds. Saved as PNG in Pictures\Dustdeck (or
//! the folder picked from the tablet, "captureDir" in deck.json); single shots also go to the
//! clipboard. Listed back to the tablet with small previews, and copied, shown in the folder or
//! sent to the recycle bin from there.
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

/// What a shot was of, so "again" and repeated shots can take it once more.
#[derive(Clone)]
enum Spec {
    Screen,
    Monitor(usize),
    Window(isize),
    /// physical pixels, virtual-screen coordinates: x, y, w, h
    Rect(i32, i32, i32, i32),
    Scroll,
}

static LAST: Mutex<Option<Spec>> = Mutex::new(None);

/// Repeated shots: {done, total, every} while running.
static REPEAT: Mutex<Option<(u32, u32, u32)>> = Mutex::new(None);
static REPEAT_STOP: AtomicBool = AtomicBool::new(false);

/// The crosshair is up on the PC.
static PICKING: AtomicBool = AtomicBool::new(false);

/// Where shots are saved: the folder picked from the tablet, or Pictures\Dustdeck.
pub fn dir() -> PathBuf {
    if let Ok((cfg, _)) = util::load_config() {
        let picked = util::s(&cfg, "captureDir");
        if !picked.is_empty() && std::fs::create_dir_all(picked).is_ok() {
            return PathBuf::from(picked);
        }
    }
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

/// Copies a rectangle of the screen (physical pixels, virtual-screen coordinates) as BGRA.
fn grab_bgra(x: i32, y: i32, w: i32, h: i32) -> Res<Vec<u8>> {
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
        Ok(bgra)
    }
}

/// A part of a BGRA picture (stride `full_w`) as an RGB image.
fn crop(bgra: &[u8], full_w: usize, x: usize, y: usize, w: usize, h: usize) -> Img {
    let mut rgb = Vec::with_capacity(w * h * 3);
    for row in y..y + h {
        for p in bgra[(row * full_w + x) * 4..(row * full_w + x + w) * 4].chunks_exact(4) {
            rgb.extend_from_slice(&[p[2], p[1], p[0]]);
        }
    }
    Img { w, h, rgb }
}

fn grab(x: i32, y: i32, w: i32, h: i32) -> Res<Img> {
    let bgra = grab_bgra(x, y, w, h)?;
    Ok(crop(&bgra, w as usize, 0, 0, w as usize, h as usize))
}

/// The whole desktop, every monitor: x, y, w, h. Call it while a PhysicalPixels lives.
fn desktop() -> Res<(i32, i32, i32, i32)> {
    let mons = input::monitor_rects();
    if mons.is_empty() {
        return Err(crate::tr!("모니터를 찾지 못했어요", "Couldn't find a monitor"));
    }
    let (l, t) = (mons.iter().map(|m| m.0).min().unwrap(), mons.iter().map(|m| m.1).min().unwrap());
    let (r, b) = (mons.iter().map(|m| m.2).max().unwrap(), mons.iter().map(|m| m.3).max().unwrap());
    Ok((l, t, r - l, b - t))
}

/// The window in use on the PC; the top one in Alt+Tab when that is the desktop or the taskbar.
fn active_window() -> Res<isize> {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::GetClassNameW;
    let fg = input::foreground();
    let mut class = [0u16; 32];
    let n = if fg == 0 { 0 } else { unsafe { GetClassNameW(HWND(fg as *mut _), &mut class) as usize } };
    let class = String::from_utf16_lossy(&class[..n]);
    if fg != 0 && !matches!(class.as_str(), "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd") {
        return Ok(fg);
    }
    input::alt_tab_windows().into_iter().find(|w| !input::is_minimized(*w))
        .ok_or_else(|| crate::tr!("열린 윈도우가 없어요", "No window is open"))
}

fn spec_of(what: &str, monitor: usize) -> Res<Spec> {
    Ok(match what {
        "monitor" => Spec::Monitor(monitor.max(1)),
        "window" => Spec::Window(active_window()?),
        _ => Spec::Screen,
    })
}

/// The rectangle a shot covers now, in physical pixels.
fn area(spec: &Spec) -> Res<(i32, i32, i32, i32)> {
    let _px = PhysicalPixels::new();
    Ok(match *spec {
        Spec::Monitor(n) => {
            let mons = input::monitor_rects();
            let m = mons.get(n - 1).ok_or_else(|| crate::tr!("{n}번 모니터가 없어요", "There is no monitor {n}"))?;
            (m.0, m.1, m.2 - m.0, m.3 - m.1)
        }
        Spec::Window(w) => {
            if !unsafe { windows::Win32::UI::WindowsAndMessaging::IsWindow(Some(windows::Win32::Foundation::HWND(w as *mut _))) }.as_bool() {
                return Err(crate::tr!("그 윈도우가 닫혔어요", "That window has closed"));
            }
            let (l, t, r, b) = input::window_bounds(w);
            (l, t, r - l, b - t)
        }
        Spec::Rect(x, y, w, h) => (x, y, w, h),
        Spec::Screen | Spec::Scroll => desktop()?,
    })
}

fn shoot(spec: &Spec) -> Res<Img> {
    let (x, y, w, h) = area(spec)?;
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

/// Saves a shot, puts it on the clipboard and remembers what it was of. Returns the file name.
fn keep(img: &Img, spec: Spec) -> Res<String> {
    let name = save(img)?;
    let _ = to_clipboard(img);
    *LAST.lock().unwrap() = Some(spec);
    Ok(name)
}

/// One shot: "screen", "monitor" (n, 1 is the leftmost) or "window" (the one in use).
pub fn take(what: &str, monitor: usize) -> Res<String> {
    let spec = spec_of(what, monitor)?;
    let img = shoot(&spec)?;
    keep(&img, spec)
}

/// The last shot's place once more (the same monitor, window or part of the screen).
pub fn again() -> Res<String> {
    let spec = LAST.lock().unwrap().clone().ok_or_else(|| crate::tr!("아직 찍은 게 없어요", "Nothing has been taken yet"))?;
    if let Spec::Scroll = spec {
        return scroll_shot();
    }
    let img = shoot(&spec)?;
    keep(&img, spec)
}

// ---- the same shot every few seconds

pub fn repeat_start(what: &str, monitor: usize, every: u32, count: u32) -> Res<()> {
    let (every, count) = (every.clamp(1, 3600), count.clamp(1, 500));
    let spec = if what == "again" {
        match LAST.lock().unwrap().clone() {
            Some(Spec::Scroll) | None => return Err(crate::tr!("먼저 한 번 찍어 주세요", "Take one shot first")),
            Some(s) => s,
        }
    } else {
        spec_of(what, monitor)?
    };
    {
        let mut r = REPEAT.lock().unwrap();
        if r.is_some() {
            return Err(crate::tr!("반복 캡처가 이미 돌고 있어요", "Repeated shots are already running"));
        }
        *r = Some((0, count, every));
    }
    REPEAT_STOP.store(false, Ordering::SeqCst);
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
            if let Err(e) = shoot(&spec).and_then(|img| save(&img)) {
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
    let (x, y, w, h) = area(&Spec::Window(active_window()?))?;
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
    keep(&img, Spec::Scroll)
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
    let last = match *LAST.lock().unwrap() {
        None => Value::Null,
        Some(Spec::Screen) => json!("screen"),
        Some(Spec::Monitor(n)) => json!(format!("monitor {n}")),
        Some(Spec::Window(_)) => json!("window"),
        Some(Spec::Rect(..)) => json!("part"),
        Some(Spec::Scroll) => json!("scroll"),
    };
    json!({"ok": true, "shots": shots, "monitors": mons, "repeat": rep, "folder": dir().to_string_lossy(),
           "last": last, "picking": PICKING.load(Ordering::SeqCst)})
}

/// A shot as PNG, made to fit max×max.
pub fn image(name: &str, max: usize) -> Res<Vec<u8>> {
    let img = decode(&file_of(name)?)?;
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

// ---- a part of the screen or a window, picked on the PC with a crosshair
//
// The screen is frozen into a full-screen window that dims it. Hovering lights up the window
// under the pointer; a click takes that window (or the monitor, over the desktop), a drag takes
// the box drawn. Esc or a right click puts it away. Shows and returns at once; the shot turns up
// in the tablet's list when it is taken.

mod pick {
    use super::*;
    use std::cell::RefCell;
    use windows::core::w;
    use windows::Win32::Foundation::{COLORREF, HWND, LPARAM, LRESULT, RECT, WPARAM};
    use windows::Win32::Graphics::Gdi::{
        BeginPaint, CreateDIBSection, CreateFontW, CreatePen, EndPaint, GetStockObject, InvalidateRect, LineTo, MoveToEx, Rectangle,
        SetBkColor, SetBkMode, SetTextColor, TextOutW, HBITMAP, HDC, HFONT, HGDIOBJ, HPEN, NULL_BRUSH, OPAQUE, PAINTSTRUCT, PS_SOLID,
    };
    use windows::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows::Win32::UI::Input::KeyboardAndMouse::{ReleaseCapture, SetCapture, VK_ESCAPE};
    use windows::Win32::UI::WindowsAndMessaging::*;

    /// What was picked, in the frozen picture's own pixels.
    enum Picked {
        Window(isize, RECT),
        Part(RECT),
    }

    struct Gdi {
        dc: HDC,
        bmp: HBITMAP,
        old: HGDIOBJ,
    }

    impl Drop for Gdi {
        fn drop(&mut self) {
            unsafe {
                SelectObject(self.dc, self.old);
                let _ = DeleteObject(self.bmp.into());
                let _ = DeleteDC(self.dc);
            }
        }
    }

    struct State {
        w: i32,
        h: i32,
        bright: Gdi,
        dim: Gdi,
        back: Gdi,
        font: HFONT,
        pen: HPEN,
        guide: HPEN,
        /// windows front to back, and monitors, in the picture's pixels
        wins: Vec<(isize, RECT)>,
        mons: Vec<RECT>,
        cur: (i32, i32),
        start: Option<(i32, i32)>,
        done: Option<Option<Picked>>,
    }

    thread_local! {
        static STATE: RefCell<Option<State>> = const { RefCell::new(None) };
    }

    /// A memory picture holding BGRA pixels.
    unsafe fn picture(w: i32, h: i32, bgra: &[u8]) -> Res<Gdi> {
        unsafe {
            let mut bi = BITMAPINFO::default();
            bi.bmiHeader = BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: w,
                biHeight: -h,
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            };
            let mut bits = std::ptr::null_mut();
            let bmp = CreateDIBSection(None, &bi, DIB_RGB_COLORS, &mut bits, None, 0).msg()?;
            std::ptr::copy_nonoverlapping(bgra.as_ptr(), bits as *mut u8, bgra.len());
            let dc = CreateCompatibleDC(None);
            let old = SelectObject(dc, bmp.into());
            Ok(Gdi { dc, bmp, old })
        }
    }

    fn norm(a: (i32, i32), b: (i32, i32)) -> RECT {
        RECT { left: a.0.min(b.0), top: a.1.min(b.1), right: a.0.max(b.0) + 1, bottom: a.1.max(b.1) + 1 }
    }

    fn inside(r: &RECT, p: (i32, i32)) -> bool {
        p.0 >= r.left && p.0 < r.right && p.1 >= r.top && p.1 < r.bottom
    }

    fn clip(r: RECT, w: i32, h: i32) -> RECT {
        RECT { left: r.left.max(0), top: r.top.max(0), right: r.right.min(w), bottom: r.bottom.min(h) }
    }

    impl State {
        /// The box to light up now: the one being drawn, or the window (else monitor) under the pointer.
        fn lit(&self) -> Option<(RECT, Option<isize>)> {
            if let Some(s) = self.start {
                return Some((norm(s, self.cur), None));
            }
            if let Some((h, r)) = self.wins.iter().find(|(_, r)| inside(r, self.cur)) {
                return Some((clip(*r, self.w, self.h), Some(*h)));
            }
            self.mons.iter().find(|r| inside(r, self.cur)).map(|r| (*r, None))
        }

        unsafe fn paint(&self, to: HDC) {
            unsafe {
                let b = self.back.dc;
                let _ = BitBlt(b, 0, 0, self.w, self.h, Some(self.dim.dc), 0, 0, SRCCOPY);
                let lit = self.lit();
                if let Some((r, _)) = lit {
                    let _ = BitBlt(b, r.left, r.top, r.right - r.left, r.bottom - r.top, Some(self.bright.dc), r.left, r.top, SRCCOPY);
                    let op = SelectObject(b, self.pen.into());
                    let ob = SelectObject(b, GetStockObject(NULL_BRUSH));
                    let _ = Rectangle(b, r.left, r.top, r.right, r.bottom);
                    SelectObject(b, ob);
                    SelectObject(b, op);
                }
                if self.start.is_none() {
                    // guide lines through the pointer, edge to edge
                    let op = SelectObject(b, self.guide.into());
                    let _ = MoveToEx(b, 0, self.cur.1, None);
                    let _ = LineTo(b, self.w, self.cur.1);
                    let _ = MoveToEx(b, self.cur.0, 0, None);
                    let _ = LineTo(b, self.cur.0, self.h);
                    SelectObject(b, op);
                }
                let of = SelectObject(b, self.font.into());
                SetBkMode(b, OPAQUE);
                SetBkColor(b, COLORREF(0x202020));
                SetTextColor(b, COLORREF(0xffffff));
                // the size next to the pointer
                if let Some((r, _)) = lit {
                    let t: Vec<u16> = format!(" {} × {} ", r.right - r.left, r.bottom - r.top).encode_utf16().collect();
                    let _ = TextOutW(b, self.cur.0 + 18, self.cur.1 + 18, &t);
                }
                // what to do, at the top of the monitor under the pointer
                if let Some(m) = self.mons.iter().find(|r| inside(r, self.cur)) {
                    let hint = crate::tr!(
                        "  끌어서 영역을 고르거나, 윈도우를 누르세요 · Esc 또는 오른쪽 클릭: 취소  ",
                        "  Drag over a part, or click a window · Esc or right-click: cancel  "
                    );
                    let t: Vec<u16> = hint.encode_utf16().collect();
                    let _ = TextOutW(b, m.left + 24, m.top + 24, &t);
                }
                SelectObject(b, of);
                let _ = BitBlt(to, 0, 0, self.w, self.h, Some(b), 0, 0, SRCCOPY);
            }
        }
    }

    fn at(lp: LPARAM) -> (i32, i32) {
        ((lp.0 & 0xffff) as i16 as i32, ((lp.0 >> 16) & 0xffff) as i16 as i32)
    }

    unsafe extern "system" fn proc(hwnd: HWND, msg: u32, wp: WPARAM, lp: LPARAM) -> LRESULT {
        unsafe {
            // decide inside the borrow, act on the window after it (DestroyWindow calls back in here)
            let mut finish = false;
            let mut redraw = false;
            match msg {
                WM_ERASEBKGND => return LRESULT(1),
                WM_PAINT => {
                    let mut ps = PAINTSTRUCT::default();
                    let dc = BeginPaint(hwnd, &mut ps);
                    STATE.with(|s| if let Some(s) = s.borrow().as_ref() { s.paint(dc) });
                    let _ = EndPaint(hwnd, &ps);
                    return LRESULT(0);
                }
                WM_MOUSEMOVE => {
                    STATE.with(|s| if let Some(s) = s.borrow_mut().as_mut() { s.cur = at(lp) });
                    redraw = true;
                }
                WM_LBUTTONDOWN => {
                    SetCapture(hwnd);
                    STATE.with(|s| if let Some(s) = s.borrow_mut().as_mut() { s.cur = at(lp); s.start = Some(s.cur) });
                }
                WM_LBUTTONUP => {
                    let _ = ReleaseCapture();
                    STATE.with(|s| {
                        if let Some(s) = s.borrow_mut().as_mut() {
                            s.cur = at(lp);
                            let start = s.start.take();
                            let dragged = start.is_some_and(|a| (a.0 - s.cur.0).abs() > 4 || (a.1 - s.cur.1).abs() > 4);
                            s.done = Some(if dragged {
                                Some(Picked::Part(clip(norm(start.unwrap(), s.cur), s.w, s.h)))
                            } else {
                                match s.lit() {
                                    Some((r, Some(h))) => Some(Picked::Window(h, r)),
                                    Some((r, None)) => Some(Picked::Part(r)),
                                    None => None,
                                }
                            });
                        }
                    });
                    finish = true;
                }
                WM_RBUTTONUP | WM_TIMER => finish = true,
                WM_KEYDOWN if wp.0 == VK_ESCAPE.0 as usize => finish = true,
                WM_DESTROY => {
                    PostQuitMessage(0);
                    return LRESULT(0);
                }
                _ => {}
            }
            if redraw {
                let _ = InvalidateRect(Some(hwnd), None, false);
            }
            if finish {
                let _ = DestroyWindow(hwnd);
                return LRESULT(0);
            }
            DefWindowProcW(hwnd, msg, wp, lp)
        }
    }

    /// Runs the crosshair on this thread until something is picked or it is put away.
    pub fn run() -> Res<()> {
        let _px = PhysicalPixels::new();
        let (x0, y0, w, h) = desktop()?;
        let bgra = grab_bgra(x0, y0, w, h)?;
        let local = |r: (i32, i32, i32, i32)| RECT { left: r.0 - x0, top: r.1 - y0, right: r.2 - x0, bottom: r.3 - y0 };
        let wins: Vec<(isize, RECT)> = input::alt_tab_windows()
            .into_iter()
            .filter(|w| !input::is_minimized(*w))
            .map(|w| (w, local(input::window_bounds(w))))
            .collect();
        let mons: Vec<RECT> = input::monitor_rects().iter().map(|m| local((m.0, m.1, m.2, m.3))).collect();
        let dim: Vec<u8> = bgra.iter().map(|&v| (v as u16 * 45 / 100) as u8).collect();
        unsafe {
            let state = State {
                w,
                h,
                bright: picture(w, h, &bgra)?,
                dim: picture(w, h, &dim)?,
                back: picture(w, h, &bgra)?,
                font: CreateFontW(-22, 0, 0, 0, 500, 0, 0, 0, Default::default(), Default::default(), Default::default(), Default::default(), 0, w!("Segoe UI")),
                pen: CreatePen(PS_SOLID, 2, COLORREF(0x00d0ff)),
                guide: CreatePen(PS_SOLID, 1, COLORREF(0xb0b0b0)),
                wins,
                mons,
                cur: (-100, -100),
                start: None,
                done: None,
            };
            drop(dim);
            STATE.with(|s| *s.borrow_mut() = Some(state));
            let inst = GetModuleHandleW(None).msg()?;
            let class = WNDCLASSW {
                lpfnWndProc: Some(proc),
                hInstance: inst.into(),
                lpszClassName: w!("DustdeckPick"),
                hCursor: LoadCursorW(None, IDC_CROSS).unwrap_or_default(),
                ..Default::default()
            };
            RegisterClassW(&class); // fails harmlessly when already registered
            let made = CreateWindowExW(
                WS_EX_TOPMOST | WS_EX_TOOLWINDOW,
                w!("DustdeckPick"),
                w!("Dustdeck"),
                WS_POPUP | WS_VISIBLE,
                x0,
                y0,
                w,
                h,
                None,
                None,
                Some(inst.into()),
                None,
            );
            let hwnd = match made {
                Ok(h) => h,
                Err(e) => {
                    STATE.with(|s| s.borrow_mut().take());
                    return Err(e.to_string());
                }
            };
            let _ = input::focus_window(hwnd.0 as isize);
            // nobody at the PC: put it away after a minute
            SetTimer(Some(hwnd), 1, 60_000, None);
            let mut msg = MSG::default();
            while GetMessageW(&mut msg, None, 0, 0).as_bool() {
                let _ = TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
            let state = STATE.with(|s| s.borrow_mut().take()).unwrap();
            let _ = DeleteObject(state.font.into());
            let _ = DeleteObject(state.pen.into());
            let _ = DeleteObject(state.guide.into());
            let (img, spec) = match state.done.flatten() {
                None => return Ok(()),
                Some(Picked::Window(h, r)) => (r, Spec::Window(h)),
                Some(Picked::Part(r)) => (r, Spec::Rect(r.left + x0, r.top + y0, r.right - r.left, r.bottom - r.top)),
            };
            let (cw, ch) = (img.right - img.left, img.bottom - img.top);
            if cw < 3 || ch < 3 {
                return Ok(());
            }
            let shot = crop(&bgra, w as usize, img.left as usize, img.top as usize, cw as usize, ch as usize);
            keep(&shot, spec).map(|_| ())
        }
    }
}

/// Puts the crosshair up on the PC; the shot is saved when something is picked there.
pub fn pick() -> Res<()> {
    if PICKING.swap(true, Ordering::SeqCst) {
        return Err(crate::tr!("PC에 이미 십자선이 떠 있어요", "The crosshair is already up on the PC"));
    }
    std::thread::spawn(|| {
        if let Err(e) = pick::run() {
            crate::log!("screenshot pick failed: {e}");
        }
        PICKING.store(false, Ordering::SeqCst);
    });
    Ok(())
}

// ---- the folder shots go to, picked on the PC

/// Opens a folder picker on the PC; the folder chosen there becomes "captureDir".
pub fn pick_folder() -> Res<()> {
    std::thread::spawn(|| {
        match folder_dialog() {
            Ok(Some(p)) => {
                let _one = crate::editor::editing();
                let saved = util::load_config().and_then(|(mut cfg, _)| {
                    cfg["captureDir"] = json!(p);
                    crate::editor::save_deck(&cfg)
                });
                match saved {
                    Ok(()) => crate::log!("screenshots now go to {p}"),
                    Err(e) => crate::log!("screenshot folder not saved: {e}"),
                }
            }
            Ok(None) => {}
            Err(e) => crate::log!("folder picker failed: {e}"),
        }
    });
    Ok(())
}

fn folder_dialog() -> Res<Option<String>> {
    use windows::core::HSTRING;
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoTaskMemFree, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED};
    use windows::Win32::UI::Shell::{FileOpenDialog, IFileOpenDialog, IShellItem, SHCreateItemFromParsingName, FOS_FORCEFILESYSTEM, FOS_PICKFOLDERS, SIGDN_FILESYSPATH};
    unsafe {
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let d: IFileOpenDialog = CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER).msg()?;
        d.SetOptions(d.GetOptions().msg()? | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM).msg()?;
        let _ = d.SetTitle(&HSTRING::from(crate::tr!("스크린샷을 저장할 폴더", "Folder for screenshots")));
        if let Ok(item) = SHCreateItemFromParsingName::<_, _, IShellItem>(&HSTRING::from(dir().as_os_str()), None) {
            let _ = d.SetFolder(&item);
        }
        // the server isn't the program in front, so Windows would open the picker behind:
        // bring it forward once it is up
        std::thread::spawn(|| {
            for _ in 0..30 {
                std::thread::sleep(Duration::from_millis(100));
                let me = std::process::id();
                if let Some((w, _)) = input::list_windows(None).into_iter().find(|(w, _)| input::window_pid(*w) == me) {
                    let _ = input::focus_window(w);
                    return;
                }
            }
        });
        if d.Show(None).is_err() {
            return Ok(None); // cancelled
        }
        let item = d.GetResult().msg()?;
        let p = item.GetDisplayName(SIGDN_FILESYSPATH).msg()?;
        let s = p.to_string().unwrap_or_default();
        CoTaskMemFree(Some(p.0 as *const _));
        Ok((!s.is_empty()).then_some(s))
    }
}

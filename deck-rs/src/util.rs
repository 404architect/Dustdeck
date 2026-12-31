//! Paths, logging, deck.json loading and small helpers shared by every module.

use serde_json::Value;
use std::fs;
use std::io::Write;
use std::net::UdpSocket;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

pub type Res<T> = Result<T, String>;

/// Turns any displayable error into the String errors used across the server.
pub trait OrMsg<T> {
    fn msg(self) -> Res<T>;
}
impl<T, E: std::fmt::Display> OrMsg<T> for Result<T, E> {
    fn msg(self) -> Res<T> {
        self.map_err(|e| e.to_string())
    }
}

// ---------------------------------------------------------------- paths

/// The program folder: where web/ and fullscreen.ps1 live. Normally the exe's own folder;
/// a build run from deck-rs/target/release finds the project a few folders up.
pub fn base() -> &'static Path {
    static BASE: OnceLock<PathBuf> = OnceLock::new();
    BASE.get_or_init(|| {
        let exe = std::env::current_exe().unwrap_or_default();
        let mut dir = exe.parent().map(Path::to_path_buf).unwrap_or_default();
        for _ in 0..5 {
            if dir.join("web").join("index.html").is_file() {
                return dir;
            }
            // inside Dustdeck.app: Contents/MacOS/dustdeck, with web/ in Contents/Resources
            #[cfg(target_os = "macos")]
            if dir.join("Resources").join("web").join("index.html").is_file() {
                return dir.join("Resources");
            }
            match dir.parent() {
                Some(p) => dir = p.to_path_buf(),
                None => break,
            }
        }
        exe.parent().map(Path::to_path_buf).unwrap_or_default()
    })
}

/// True when this copy runs from the Microsoft Store package (MSIX).
pub fn packaged() -> bool {
    static PACKAGED: OnceLock<bool> = OnceLock::new();
    *PACKAGED.get_or_init(|| {
        #[cfg(windows)]
        {
            let mut len = 0u32;
            // APPMODEL_ERROR_NO_PACKAGE (15700) when the exe was started outside a package
            unsafe { windows::Win32::Storage::Packaging::Appx::GetCurrentPackageFullName(&mut len, None).0 != 15700 }
        }
        #[cfg(not(windows))]
        {
            false
        }
    })
}

/// Documents\Dustdeck, for the Store package. Windows keeps a packaged app's writes to AppData
/// inside the package, out of sight of the user, Explorer and the AI assistants that edit
/// deck.json; Documents is written for real. Settings an earlier zip copy left in
/// %APPDATA%\Dustdeck come along the first time.
#[cfg(windows)]
fn packaged_dir() -> Option<PathBuf> {
    use windows::Win32::System::Com::CoTaskMemFree;
    use windows::Win32::UI::Shell::{FOLDERID_Documents, SHGetKnownFolderPath, KF_FLAG_DEFAULT};
    let docs = unsafe {
        let p = SHGetKnownFolderPath(&FOLDERID_Documents, KF_FLAG_DEFAULT, None).ok()?;
        let s = p.to_string().ok();
        CoTaskMemFree(Some(p.0 as *const _));
        s?
    };
    let dir = Path::new(&docs).join("Dustdeck");
    if !dir.join("deck.json").is_file() {
        if let Some(app) = std::env::var_os("APPDATA") {
            let old = Path::new(&app).join("Dustdeck");
            if old.join("deck.json").is_file() {
                let _ = copy_tree(&old, &dir);
            }
        }
    }
    fs::create_dir_all(&dir).ok()?;
    Some(dir)
}

#[cfg(windows)]
fn copy_tree(from: &Path, to: &Path) -> std::io::Result<()> {
    fs::create_dir_all(to)?;
    for e in fs::read_dir(from)? {
        let e = e?;
        let dest = to.join(e.file_name());
        if e.file_type()?.is_dir() {
            copy_tree(&e.path(), &dest)?;
        } else if !dest.exists() {
            fs::copy(e.path(), dest)?;
        }
    }
    Ok(())
}

/// Where the user's own files live: deck.json, token.txt, address.txt, nas.json, icons/, the log.
/// %APPDATA%\Dustdeck, so the program can sit in a folder it may not write to (Program Files);
/// Documents\Dustdeck for the Store package (see packaged_dir).
/// A program folder that already holds a deck.json keeps using it ("portable" setup).
pub fn data_dir() -> &'static Path {
    static DATA: OnceLock<PathBuf> = OnceLock::new();
    DATA.get_or_init(|| {
        #[cfg(windows)]
        if packaged() {
            if let Some(dir) = packaged_dir() {
                return dir;
            }
        }
        if base().join("deck.json").is_file() {
            return base().to_path_buf();
        }
        // macOS: ~/Library/Application Support/Dustdeck
        #[cfg(target_os = "macos")]
        let appdata = std::env::var_os("HOME").map(|h| Path::new(&h).join("Library").join("Application Support"));
        #[cfg(not(target_os = "macos"))]
        let appdata = std::env::var_os("APPDATA");
        match appdata {
            Some(app) => {
                let dir = Path::new(&app).join("Dustdeck");
                match fs::create_dir_all(&dir) {
                    Ok(()) => dir,
                    Err(_) => base().to_path_buf(),
                }
            }
            None => base().to_path_buf(),
        }
    })
}

/// A file of the user's (see data_dir).
pub fn path(name: &str) -> PathBuf {
    data_dir().join(name)
}

/// A file that ships with the program.
pub fn program(name: &str) -> PathBuf {
    base().join(name)
}

pub fn web_dir() -> PathBuf {
    program("web")
}

// ---------------------------------------------------------------- logging

static LOG: Mutex<()> = Mutex::new(());
/// Set by the CLI: its console output is its answer, so log lines go only to deck.log.
pub static QUIET: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Writes to deck.log next to deck.json (the server has no console window) and to stdout.
pub fn log(msg: &str) {
    let _g = LOG.lock();
    let line = format!("{} {}\n", clock(), msg);
    if !QUIET.load(std::sync::atomic::Ordering::Relaxed) {
        eprint!("{line}");
    }
    let p = path("deck.log");
    if let Ok(meta) = fs::metadata(&p) {
        if meta.len() > 1_000_000 {
            let _ = fs::rename(&p, path("deck.log.old"));
        }
    }
    if let Ok(mut f) = fs::OpenOptions::new().create(true).append(true).open(&p) {
        let _ = f.write_all(line.as_bytes());
    }
}

#[macro_export]
macro_rules! log {
    ($($t:tt)*) => { $crate::util::log(&format!($($t)*)) };
}

fn clock() -> String {
    let (_, _, _, h, m, s) = local_time();
    format!("{h:02}:{m:02}:{s:02}")
}

/// The local date and time as (year, month, day, hour, minute, second).
pub fn local_time() -> (u32, u32, u32, u32, u32, u32) {
    #[cfg(windows)]
    {
        let t = unsafe { windows::Win32::System::SystemInformation::GetLocalTime() };
        (t.wYear as u32, t.wMonth as u32, t.wDay as u32, t.wHour as u32, t.wMinute as u32, t.wSecond as u32)
    }
    #[cfg(not(windows))]
    {
        let now = now_secs() as libc::time_t;
        let mut tm: libc::tm = unsafe { std::mem::zeroed() };
        unsafe { libc::localtime_r(&now, &mut tm) };
        (tm.tm_year as u32 + 1900, tm.tm_mon as u32 + 1, tm.tm_mday as u32, tm.tm_hour as u32, tm.tm_min as u32, tm.tm_sec as u32)
    }
}

// ---------------------------------------------------------------- config

struct Cfg {
    mtime: Option<SystemTime>,
    data: Value,
}
static CFG: Mutex<Cfg> = Mutex::new(Cfg { mtime: None, data: Value::Null });
/// Held while deck.json is being written, so a reader never sees half a file.
pub static CFG_WRITE: Mutex<()> = Mutex::new(());

/// (config, version). Reloads deck.json when it changes on disk; a broken file keeps the last good one.
pub fn load_config() -> Res<(Value, String)> {
    let p = path("deck.json");
    let mtime = fs::metadata(&p).and_then(|m| m.modified()).msg()?;
    let mut c = CFG.lock().unwrap();
    if c.mtime != Some(mtime) {
        let _w = CFG_WRITE.lock();
        match fs::read_to_string(&p).msg().and_then(|t| serde_json::from_str::<Value>(&t).msg()) {
            Ok(mut v) => {
                crate::i18n::set_from(&v);
                crate::theme::set_from(&v);
                if crate::tabedit::upgrade(&mut v) {
                    log("deck.json has pages of the old kind: shown as widgets, saved that way with the next change");
                }
                c.data = v;
                c.mtime = Some(mtime);
                log("deck.json loaded");
            }
            Err(e) => {
                log(&format!("deck.json error, keeping previous: {e}"));
                if c.data.is_null() {
                    return Err(e);
                }
            }
        }
    }
    // to the millisecond: two changes in one second are two versions
    let ver = c.mtime.and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map(|d| d.as_millis()).unwrap_or(0);
    Ok((c.data.clone(), ver.to_string()))
}

pub fn secs(t: SystemTime) -> u64 {
    t.duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

pub fn now_secs() -> u64 {
    secs(SystemTime::now())
}

/// Newest change time of web/; the tablet reloads itself when it changes.
pub fn web_build() -> String {
    let mut newest = 0;
    if let Ok(rd) = fs::read_dir(web_dir()) {
        for e in rd.flatten() {
            if let Ok(m) = e.metadata().and_then(|m| m.modified()) {
                newest = newest.max(secs(m));
            }
        }
    }
    // the theme is part of the build: changing it makes the tablet reload its (recolored) styles
    format!("{newest}{}", crate::theme::key())
}

pub fn get_token() -> String {
    let p = path("token.txt");
    if let Ok(t) = fs::read_to_string(&p) {
        let t = t.trim();
        if !t.is_empty() {
            return t.to_string();
        }
    }
    new_token()
}

/// A fresh random key, saved to token.txt (replacing any old one).
pub fn new_token() -> String {
    let p = path("token.txt");
    let mut raw = [0u8; 9];
    getrandom::fill(&mut raw).expect("no random numbers"); // never a key that can be guessed
    use base64::Engine;
    let t = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(raw);
    let _ = fs::write(&p, &t);
    t
}

pub fn lan_ip() -> String {
    UdpSocket::bind("0.0.0.0:0")
        .and_then(|s| {
            s.connect("10.255.255.255:1")?; // no packet is sent; picks the LAN route
            s.local_addr()
        })
        .map(|a| a.ip().to_string())
        .unwrap_or_else(|_| "127.0.0.1".into())
}

/// This PC's name on the home network ("mypc.local"), easier to type than the number address:
/// Windows and macOS answer for it themselves (mDNS). None when the name has letters that can't
/// go in an address as they are (a Korean PC name).
pub fn local_name() -> Option<String> {
    mdns_name(&sysinfo::System::host_name()?)
}

fn mdns_name(host: &str) -> Option<String> {
    let name = host.trim().to_lowercase();
    let name = name.strip_suffix(".local").unwrap_or(&name);
    let good = !name.is_empty() && name.len() <= 63 && !name.starts_with('-') && !name.ends_with('-')
        && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
    good.then(|| format!("{name}.local"))
}

#[cfg(test)]
mod name_tests {
    use super::mdns_name;

    #[test]
    fn only_names_an_address_can_hold() {
        assert_eq!(mdns_name("CloudDesktop").as_deref(), Some("clouddesktop.local"));
        assert_eq!(mdns_name("My-Mac.local").as_deref(), Some("my-mac.local"));
        for bad in ["", "거실PC", "my_pc", "my pc", "-pc", "pc.home.lan"] {
            assert_eq!(mdns_name(bad), None, "{bad}");
        }
    }
}

// ---------------------------------------------------------------- json helpers

pub fn s<'a>(v: &'a Value, key: &str) -> &'a str {
    v.get(key).and_then(Value::as_str).unwrap_or("")
}

/// Reads a number that may also arrive as a string ("40").
pub fn num(v: Option<&Value>) -> Option<f64> {
    match v? {
        Value::Number(n) => n.as_f64(),
        Value::String(t) => t.trim().parse().ok().filter(|f: &f64| f.is_finite()),
        Value::Bool(b) => Some(if *b { 1.0 } else { 0.0 }),
        _ => None,
    }
}

pub fn round2(x: f64) -> f64 {
    (x * 100.0).round() / 100.0
}

pub fn md5_hex(data: &[u8]) -> String {
    format!("{:x}", md5::compute(data))
}

// ---------------------------------------------------------------- windows strings

#[cfg(windows)]
pub fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

/// %LOCALAPPDATA% style variables, like os.path.expandvars.
#[cfg(windows)]
pub fn expand_env(s: &str) -> String {
    use windows::core::PCWSTR;
    use windows::Win32::System::Environment::ExpandEnvironmentStringsW;
    let w = wide(s);
    let mut buf = vec![0u16; 32768];
    let n = unsafe { ExpandEnvironmentStringsW(PCWSTR(w.as_ptr()), Some(&mut buf)) } as usize;
    if n == 0 || n > buf.len() {
        return s.to_string();
    }
    String::from_utf16_lossy(&buf[..n.saturating_sub(1)])
}

/// %NAME% for every variable that is set, and a leading ~ for the home folder.
#[cfg(not(windows))]
pub fn expand_env(s: &str) -> String {
    let mut out = String::new();
    let mut rest = s;
    while let Some(i) = rest.find('%') {
        out.push_str(&rest[..i]);
        let after = &rest[i + 1..];
        match after.find('%').and_then(|j| std::env::var(&after[..j]).ok().map(|v| (j, v))) {
            Some((j, v)) => {
                out.push_str(&v);
                rest = &after[j + 1..];
            }
            None => {
                out.push('%');
                rest = after;
            }
        }
    }
    out.push_str(rest);
    match (out.strip_prefix('~'), std::env::var("HOME")) {
        (Some(tail), Ok(home)) if tail.is_empty() || tail.starts_with('/') => format!("{home}{tail}"),
        _ => out,
    }
}

/// WinRT DateTime (100 ns ticks since 1601) to Unix seconds.
#[cfg(windows)]
pub fn winrt_unix(ticks: i64) -> f64 {
    (ticks - 116_444_736_000_000_000) as f64 / 10_000_000.0
}

/// Every thread that touches COM / WinRT calls this once.
pub fn com_init() {
    #[cfg(windows)]
    {
        use windows::Win32::System::Com::{CoInitializeEx, COINIT_MULTITHREADED};
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        }
    }
}

// ---------------------------------------------------------------- query strings

pub fn query_param(query: &str, key: &str) -> Option<String> {
    for part in query.split('&') {
        let mut kv = part.splitn(2, '=');
        if kv.next() == Some(key) {
            return Some(percent_decode(kv.next().unwrap_or("")));
        }
    }
    None
}

pub fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        match b[i] {
            b'%' if i + 2 < b.len() => {
                let hex = std::str::from_utf8(&b[i + 1..i + 3]).unwrap_or("zz");
                match u8::from_str_radix(hex, 16) {
                    Ok(x) => {
                        out.push(x);
                        i += 3;
                        continue;
                    }
                    Err(_) => out.push(b'%'),
                }
            }
            b'+' => out.push(b' '),
            c => out.push(c),
        }
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

pub fn same_secret(a: &str, b: &str) -> bool {
    let (a, b) = (a.as_bytes(), b.as_bytes());
    if a.len() != b.len() {
        return false;
    }
    a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

/// Hand memory that is no longer used back to Windows: compact the heap (freed blocks are
/// otherwise kept for reuse) and trim the working set. Call after a tab's readers are dropped.
pub fn trim_memory() {
    #[cfg(windows)]
    {
        use windows::Win32::System::Memory::{GetProcessHeap, HeapCompact, HEAP_FLAGS};
        use windows::Win32::System::Threading::{GetCurrentProcess, SetProcessWorkingSetSize};
        unsafe {
            if let Ok(heap) = GetProcessHeap() {
                HeapCompact(heap, HEAP_FLAGS(0));
            }
            let _ = SetProcessWorkingSetSize(GetCurrentProcess(), usize::MAX, usize::MAX);
        }
    }
}

// ---------------------------------------------------------------- tablet activity

/// After this long without a request the tablet is taken to be off or asleep, and the
/// background readers (lights, media, notifications) pause until it asks again.
const ASLEEP_AFTER: std::time::Duration = std::time::Duration::from_secs(60);

static LAST_SEEN: std::sync::Mutex<Option<std::time::Instant>> = std::sync::Mutex::new(None);
static WOKEN: std::sync::Condvar = std::sync::Condvar::new();

/// A request came in: someone is looking.
pub fn touch() {
    let mut last = LAST_SEEN.lock().unwrap();
    let was_asleep = last.is_none_or(|t| t.elapsed() >= ASLEEP_AFTER);
    *last = Some(std::time::Instant::now());
    if was_asleep {
        WOKEN.notify_all();
    }
}

pub fn tablet_awake() -> bool {
    LAST_SEEN.lock().unwrap().is_some_and(|t| t.elapsed() < ASLEEP_AFTER)
}

/// Blocks a background loop while nobody is looking. Returns true if it had to wait.
pub fn wait_awake() -> bool {
    let mut last = LAST_SEEN.lock().unwrap();
    let mut waited = false;
    while last.is_none_or(|t| t.elapsed() >= ASLEEP_AFTER) {
        waited = true;
        last = WOKEN.wait(last).unwrap();
    }
    waited
}

/// Hands memory back to Windows once the tablet goes quiet.
pub fn watch_sleep() {
    std::thread::spawn(|| {
        let mut awake = false;
        loop {
            std::thread::sleep(std::time::Duration::from_secs(5));
            let now = tablet_awake();
            if awake && !now {
                crate::log!("tablet idle: background readers paused");
                std::thread::sleep(std::time::Duration::from_secs(5)); // let the loops reach their wait
                trim_memory();
            }
            awake = now;
        }
    });
}

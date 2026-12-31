//! Tray icon: shows the server is running and whether the tablet is connected, and offers
//! the pairing number, open editor / copy tablet address / open log / start with Windows /
//! disconnect all tablets / quit, and balloons (pairing). Runs the main thread's message loop.

use crate::util;
use std::io::Write;
use std::os::windows::process::CommandExt;
use std::sync::atomic::{AtomicIsize, Ordering};
use std::sync::{Mutex, OnceLock};
use windows::core::{w, PCWSTR};
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, WPARAM};
use windows::Win32::Graphics::Gdi::{CreateBitmap, CreateDIBSection, DeleteObject, BITMAPINFO, BITMAPINFOHEADER, DIB_RGB_COLORS, HGDIOBJ};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::Shell::{
    Shell_NotifyIconW, NIF_ICON, NIF_INFO, NIF_MESSAGE, NIF_TIP, NIIF_INFO, NIM_ADD, NIM_DELETE, NIM_MODIFY, NOTIFYICONDATAW,
};
use windows::Win32::UI::WindowsAndMessaging::{
    AppendMenuW, CreateIconIndirect, CreatePopupMenu, CreateWindowExW, DefWindowProcW, DestroyMenu, DispatchMessageW,
    GetCursorPos, GetMessageW, RegisterClassW, RegisterWindowMessageW, SetForegroundWindow, SetTimer, TrackPopupMenu,
    TranslateMessage, HICON, ICONINFO, MF_CHECKED, MF_GRAYED, MF_SEPARATOR, MF_STRING, MF_UNCHECKED, MSG, TPM_RETURNCMD, TPM_RIGHTBUTTON,
    WINDOW_EX_STYLE, WINDOW_STYLE, WM_APP, WM_LBUTTONDBLCLK, WM_RBUTTONUP, WM_TIMER, WM_USER, WNDCLASSW,
};

const WM_TRAY: u32 = WM_APP + 1;
const ID_EDIT: usize = 1;
const ID_COPY: usize = 2;
const ID_LOG: usize = 3;
const ID_QUIT: usize = 4;
const ID_AUTOSTART: usize = 5;
const ID_REVOKE: usize = 6;
const ID_CODE: usize = 7;
const ID_NETWORK: usize = 8;
const ID_UPDATE: usize = 9;
const ID_CHECK: usize = 10;

struct Tray {
    port: u64,
    icon: isize, // HICON, kept as a number so the struct can live in a static
    /// Explorer broadcasts this after it restarts; the icon has to be added again.
    taskbar_created: u32,
    /// The shell's window events (RegisterShellHookWindow): which window flashed, came forward, closed.
    shell_hook: u32,
}

static TRAY: OnceLock<Tray> = OnceLock::new();
/// The tray window, so other threads can show a balloon.
static HWND_NUM: AtomicIsize = AtomicIsize::new(0);

fn fill(dst: &mut [u16], s: &str) {
    let v: Vec<u16> = s.encode_utf16().take(dst.len() - 1).collect();
    dst[..v.len()].copy_from_slice(&v);
    dst[v.len()] = 0;
}

/// The page the last balloon opens when clicked (the new version notice), if it has one.
static BALLOON_LINK: Mutex<Option<String>> = Mutex::new(None);
/// Sent to WM_TRAY when the user clicks the balloon.
const NIN_BALLOONUSERCLICK: u32 = WM_USER + 5;

/// A balloon that opens a web page when clicked.
pub fn balloon_link(title: &str, text: &str, url: &str) {
    *BALLOON_LINK.lock().unwrap() = Some(url.to_string());
    show_balloon(title, text);
}

/// A Windows notification from the tray icon (used for the pairing number).
pub fn balloon(title: &str, text: &str) {
    *BALLOON_LINK.lock().unwrap() = None;
    show_balloon(title, text);
}

fn show_balloon(title: &str, text: &str) {
    let hwnd = HWND_NUM.load(Ordering::Relaxed);
    if hwnd == 0 || TRAY.get().is_none() {
        return;
    }
    let mut nid = icon_data(HWND(hwnd as *mut _));
    nid.uFlags |= NIF_INFO;
    nid.dwInfoFlags = NIIF_INFO;
    fill(&mut nid.szInfoTitle, title);
    fill(&mut nid.szInfo, text);
    unsafe {
        let _ = Shell_NotifyIconW(NIM_MODIFY, &nid);
    }
}

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(Some(0)).collect()
}

/// A 32x32 icon drawn here: a dark rounded tile holding a 2x2 grid of buttons, one lit.
fn make_icon() -> HICON {
    const N: i32 = 32;
    let mut px = vec![0u32; (N * N) as usize]; // BGRA, top row first
    let inside = |x: i32, y: i32, x0: i32, y0: i32, x1: i32, y1: i32, r: i32| {
        if x < x0 || y < y0 || x >= x1 || y >= y1 {
            return false;
        }
        let cx = if x < x0 + r { x0 + r } else if x >= x1 - r { x1 - r - 1 } else { x };
        let cy = if y < y0 + r { y0 + r } else if y >= y1 - r { y1 - r - 1 } else { y };
        (x - cx).pow(2) + (y - cy).pow(2) <= r * r
    };
    let tiles = [(7, 7, false), (17, 7, true), (7, 17, false), (17, 17, false)];
    for y in 0..N {
        for x in 0..N {
            let mut c = 0u32;
            if inside(x, y, 1, 1, 31, 31, 6) {
                c = 0xFF1C2230;
            }
            for &(tx, ty, lit) in &tiles {
                if inside(x, y, tx, ty, tx + 8, ty + 8, 2) {
                    c = if lit { 0xFFF5A524 } else { 0xFFE6E8EC };
                }
            }
            px[(y * N + x) as usize] = c;
        }
    }
    unsafe {
        let mut bmi = BITMAPINFO::default();
        bmi.bmiHeader = BITMAPINFOHEADER {
            biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: N,
            biHeight: -N, // top-down
            biPlanes: 1,
            biBitCount: 32,
            ..Default::default()
        };
        let mut bits: *mut core::ffi::c_void = std::ptr::null_mut();
        let Ok(color) = CreateDIBSection(None, &bmi, DIB_RGB_COLORS, &mut bits, None, 0) else { return HICON::default() };
        std::ptr::copy_nonoverlapping(px.as_ptr(), bits as *mut u32, px.len());
        let mask_bits = vec![0u8; (N * N / 8) as usize];
        let mask = CreateBitmap(N, N, 1, 1, Some(mask_bits.as_ptr() as *const _));
        let info = ICONINFO { fIcon: true.into(), xHotspot: 0, yHotspot: 0, hbmMask: mask, hbmColor: color };
        let icon = CreateIconIndirect(&info).unwrap_or_default();
        let _ = DeleteObject(HGDIOBJ(color.0));
        let _ = DeleteObject(HGDIOBJ(mask.0));
        icon
    }
}

fn icon_data(hwnd: HWND) -> NOTIFYICONDATAW {
    let t = TRAY.get().unwrap();
    let mut nid = NOTIFYICONDATAW {
        cbSize: std::mem::size_of::<NOTIFYICONDATAW>() as u32,
        hWnd: hwnd,
        uID: 1,
        uFlags: NIF_ICON | NIF_MESSAGE | NIF_TIP,
        uCallbackMessage: WM_TRAY,
        hIcon: HICON(t.icon as *mut _),
        ..Default::default()
    };
    let tip = if util::tablet_awake() { crate::tr!("Dustdeck · 아이패드 연결됨", "Dustdeck · tablet connected") } else { crate::tr!("Dustdeck · 아이패드 대기 중 (쉬는 중)", "Dustdeck · waiting for the tablet") };
    let tip = match crate::pair::pending_code() {
        Some(code) => crate::tr!("Dustdeck · 연결 번호 {code}", "Dustdeck · pairing number {code}"),
        None => tip,
    };
    fill(&mut nid.szTip, &tip);
    nid
}

fn copy_text(text: &str) {
    let child = std::process::Command::new("clip.exe")
        .stdin(std::process::Stdio::piped())
        .creation_flags(0x0800_0000) // CREATE_NO_WINDOW
        .spawn();
    if let Ok(mut child) = child {
        if let Some(mut stdin) = child.stdin.take() {
            let _ = stdin.write_all(text.as_bytes());
        }
        let _ = child.wait();
    }
}

// ---------------------------------------------------------------- start with Windows

/// The shortcut in the user's Startup folder that starts the server at sign-in.
fn startup_link() -> Option<std::path::PathBuf> {
    let appdata = std::env::var_os("APPDATA")?;
    Some(std::path::Path::new(&appdata).join(r"Microsoft\Windows\Start Menu\Programs\Startup\Dustdeck.lnk"))
}

/// Before the rename the shortcut was "iPad Deck.lnk" and pointed at ipad-deck.exe:
/// swap it for one with the new name that starts this exe.
fn rename_old_autostart() {
    if util::packaged() {
        return;
    }
    let Some(link) = startup_link() else { return };
    let old = link.with_file_name("iPad Deck.lnk");
    if old.is_file() {
        let _ = std::fs::remove_file(&old);
        if let Err(e) = set_autostart(true) {
            crate::log!("autostart rename failed: {e}");
        }
    }
}

/// The Store package starts with Windows through the StartupTask in its manifest (a shortcut
/// written by a packaged app would stay inside the package). Changes the task when asked and
/// says whether it is on. The WinRT waits run on a thread of their own, off the tray's.
fn package_autostart(change: Option<bool>) -> windows::core::Result<bool> {
    std::thread::spawn(move || -> windows::core::Result<bool> {
        use windows::ApplicationModel::{StartupTask, StartupTaskState};
        let task = StartupTask::GetAsync(&windows::core::HSTRING::from("DustdeckStartup"))?.join()?;
        match change {
            Some(true) => {
                task.RequestEnableAsync()?.join()?;
            }
            Some(false) => task.Disable()?,
            None => {}
        }
        let s = task.State()?;
        Ok(s == StartupTaskState::Enabled || s == StartupTaskState::EnabledByPolicy)
    })
    .join()
    .unwrap_or(Ok(false))
}

fn autostart_on() -> bool {
    if util::packaged() {
        return package_autostart(None).unwrap_or(false);
    }
    startup_link().is_some_and(|p| p.is_file())
}

fn set_autostart(on: bool) -> windows::core::Result<()> {
    use windows::core::Interface;
    if util::packaged() {
        // Off in Settings > Apps > Startup means only the user can turn it back on there.
        if package_autostart(Some(on))? != on {
            let _ = crate::actions::shell_open("ms-settings:startupapps", None);
        }
        return Ok(());
    }
    use windows::Win32::System::Com::{CoCreateInstance, IPersistFile, CLSCTX_INPROC_SERVER};
    use windows::Win32::UI::Shell::{IShellLinkW, ShellLink};
    let Some(link_path) = startup_link() else { return Ok(()) };
    if !on {
        let _ = std::fs::remove_file(&link_path);
        return Ok(());
    }
    let exe = std::env::current_exe().unwrap_or_default();
    let (exe, dir, path) = (wide(&exe.to_string_lossy()), wide(&util::base().to_string_lossy()), wide(&link_path.to_string_lossy()));
    unsafe {
        let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
        link.SetPath(PCWSTR(exe.as_ptr()))?;
        link.SetWorkingDirectory(PCWSTR(dir.as_ptr()))?;
        link.SetDescription(w!("Dustdeck"))?;
        link.cast::<IPersistFile>()?.Save(PCWSTR(path.as_ptr()), true)?;
    }
    Ok(())
}

/// First run only: a Dustdeck icon on the desktop, so the program is easy to start again after
/// it was quit. Made once; if the user deletes it, it stays deleted. The Store package points
/// the icon at its Start menu entry (its exe can't be started straight from WindowsApps).
pub fn desktop_shortcut() -> windows::core::Result<()> {
    use windows::core::Interface;
    use windows::Win32::System::Com::{CoCreateInstance, CoTaskMemFree, IPersistFile, CLSCTX_INPROC_SERVER};
    use windows::Win32::UI::Shell::{FOLDERID_Desktop, IShellLinkW, SHGetKnownFolderPath, ShellLink, KF_FLAG_DEFAULT};
    // the Desktop folder, wherever it is (OneDrive moves it)
    let desktop = unsafe {
        let p = SHGetKnownFolderPath(&FOLDERID_Desktop, KF_FLAG_DEFAULT, None)?;
        let s = p.to_string().unwrap_or_default();
        CoTaskMemFree(Some(p.0 as _));
        s
    };
    if desktop.is_empty() {
        return Ok(());
    }
    let link_path = std::path::Path::new(&desktop).join("Dustdeck.lnk");
    if link_path.exists() {
        return Ok(());
    }
    let exe = std::env::current_exe().unwrap_or_default();
    let exe_w = wide(&exe.to_string_lossy());
    let path = wide(&link_path.to_string_lossy());
    unsafe {
        let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
        if util::packaged() {
            let Some(aumid) = app_user_model_id() else { return Ok(()) };
            let explorer = wide(r"C:\Windows\explorer.exe");
            let args = wide(&format!(r"shell:AppsFolder\{aumid}"));
            link.SetPath(PCWSTR(explorer.as_ptr()))?;
            link.SetArguments(PCWSTR(args.as_ptr()))?;
        } else {
            let dir = wide(&util::base().to_string_lossy());
            link.SetPath(PCWSTR(exe_w.as_ptr()))?;
            link.SetWorkingDirectory(PCWSTR(dir.as_ptr()))?;
        }
        link.SetIconLocation(PCWSTR(exe_w.as_ptr()), 0)?;
        link.SetDescription(w!("Dustdeck"))?;
        link.cast::<IPersistFile>()?.Save(PCWSTR(path.as_ptr()), true)?;
    }
    Ok(())
}

/// The Store package's app id ("<family name>!Dustdeck"), as the Start menu knows it.
fn app_user_model_id() -> Option<String> {
    use windows::Win32::Storage::Packaging::Appx::GetCurrentApplicationUserModelId;
    let mut len = 0u32;
    unsafe {
        let _ = GetCurrentApplicationUserModelId(&mut len, None);
        if len == 0 {
            return None;
        }
        let mut buf = vec![0u16; len as usize];
        if GetCurrentApplicationUserModelId(&mut len, Some(windows::core::PWSTR(buf.as_mut_ptr()))).is_err() {
            return None;
        }
        let s = String::from_utf16_lossy(&buf[..(len as usize).saturating_sub(1)]);
        (!s.is_empty()).then_some(s)
    }
}

/// The name of a connected network Windows treats as Public. Windows' firewall keeps other
/// devices on a Public network away from the PC, so the tablet can't reach the server there.
pub fn public_network() -> Option<String> {
    use windows::Win32::Networking::NetworkListManager::{
        INetwork, INetworkListManager, NetworkListManager, NLM_ENUM_NETWORK_CONNECTED, NLM_NETWORK_CATEGORY_PUBLIC,
    };
    use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_ALL};
    unsafe {
        let nlm: INetworkListManager = CoCreateInstance(&NetworkListManager, None, CLSCTX_ALL).ok()?;
        let nets = nlm.GetNetworks(NLM_ENUM_NETWORK_CONNECTED).ok()?;
        loop {
            let mut one: [Option<INetwork>; 1] = [None];
            let mut got = 0u32;
            if nets.Next(&mut one, Some(&mut got)).is_err() || got == 0 {
                return None;
            }
            let Some(n) = one[0].take() else { return None };
            if n.GetCategory().ok() == Some(NLM_NETWORK_CATEGORY_PUBLIC) {
                return Some(n.GetName().map(|b| b.to_string()).unwrap_or_default());
            }
        }
    }
}

fn public_warning(name: &str) -> (String, String) {
    (
        crate::tr!("네트워크가 '공용'으로 되어 있어요", "Your network is set to Public"),
        crate::tr!(
            "'{name}' 네트워크가 공용이라 태블릿이 PC에 연결하지 못해요. 트레이 아이콘 메뉴에서 '개인'으로 바꿔 주세요",
            "On the Public network '{name}' Windows keeps the tablet away from this PC. Use the tray icon menu to make it Private"
        ),
    )
}

fn menu(hwnd: HWND) {
    let t = TRAY.get().unwrap();
    unsafe {
        let Ok(m) = CreatePopupMenu() else { return };
        if let Some(name) = public_network() {
            let line = wide(&crate::tr!("⚠ '{name}' 네트워크가 공용이에요 — 개인으로 바꾸기", "⚠ '{name}' is a Public network — make it Private"));
            let _ = AppendMenuW(m, MF_STRING, ID_NETWORK, PCWSTR(line.as_ptr()));
            let _ = AppendMenuW(m, MF_SEPARATOR, 0, PCWSTR::null());
        }
        let newer = crate::update::newer();
        if crate::update::busy() {
            let line = wide(&crate::tr!("업데이트하는 중…", "Updating…"));
            let _ = AppendMenuW(m, MF_STRING | MF_GRAYED, ID_UPDATE, PCWSTR(line.as_ptr()));
            let _ = AppendMenuW(m, MF_SEPARATOR, 0, PCWSTR::null());
        } else if let Some((v, _)) = &newer {
            let line = wide(&crate::tr!("새 버전 {v}로 업데이트", "Update to {v}"));
            let _ = AppendMenuW(m, MF_STRING, ID_UPDATE, PCWSTR(line.as_ptr()));
            let _ = AppendMenuW(m, MF_SEPARATOR, 0, PCWSTR::null());
        }
        if let Some(code) = crate::pair::pending_code() {
            let line = wide(&crate::tr!("아이패드 연결 번호: {code}", "Tablet pairing number: {code}"));
            let _ = AppendMenuW(m, MF_STRING | MF_GRAYED, ID_CODE, PCWSTR(line.as_ptr()));
            let _ = AppendMenuW(m, MF_SEPARATOR, 0, PCWSTR::null());
        }
        let _ = AppendMenuW(m, MF_STRING, ID_EDIT, PCWSTR(wide(&crate::tr!("버튼 편집 열기", "Open button editor")).as_ptr()));
        let _ = AppendMenuW(m, MF_STRING, ID_COPY, PCWSTR(wide(&crate::tr!("아이패드 주소 복사", "Copy tablet address")).as_ptr()));
        let _ = AppendMenuW(m, MF_STRING, ID_LOG, PCWSTR(wide(&crate::tr!("로그 보기", "Show log")).as_ptr()));
        let _ = AppendMenuW(m, MF_SEPARATOR, 0, PCWSTR::null());
        let check = if autostart_on() { MF_CHECKED } else { MF_UNCHECKED };
        let _ = AppendMenuW(m, MF_STRING | check, ID_AUTOSTART, PCWSTR(wide(&crate::tr!("윈도우 시작 시 자동 실행", "Start with Windows")).as_ptr()));
        if !util::packaged() && !crate::update::busy() && newer.is_none() {
            let _ = AppendMenuW(m, MF_STRING, ID_CHECK, PCWSTR(wide(&crate::tr!("업데이트 확인", "Check for updates")).as_ptr()));
        }
        let _ = AppendMenuW(m, MF_STRING, ID_REVOKE, PCWSTR(wide(&crate::tr!("연결된 아이패드 모두 끊기", "Disconnect all tablets")).as_ptr()));
        let _ = AppendMenuW(m, MF_SEPARATOR, 0, PCWSTR::null());
        let _ = AppendMenuW(m, MF_STRING, ID_QUIT, PCWSTR(wide(&crate::tr!("종료", "Quit")).as_ptr()));
        let mut pt = POINT::default();
        let _ = GetCursorPos(&mut pt);
        // Without this the menu does not close when clicking elsewhere.
        let _ = SetForegroundWindow(hwnd);
        let picked = TrackPopupMenu(m, TPM_RETURNCMD | TPM_RIGHTBUTTON, pt.x, pt.y, None, hwnd, None).0 as usize;
        let _ = DestroyMenu(m);
        match picked {
            ID_EDIT => open_editor(t),
            ID_COPY => copy_text(&crate::http::address()),
            ID_UPDATE | ID_CHECK => crate::update::update_now(),
            // Settings page with the connection, whose properties hold the Public / Private switch
            ID_NETWORK => {
                let _ = crate::actions::shell_open("ms-settings:network-status", None);
            }
            ID_LOG => {
                let _ = crate::actions::shell_open(&util::path("deck.log").to_string_lossy(), None);
            }
            ID_AUTOSTART => {
                let on = !autostart_on();
                match set_autostart(on) {
                    Ok(()) => crate::log!("start with Windows: {}", if on { "on" } else { "off" }),
                    Err(e) => crate::log!("start with Windows: could not change: {e}"),
                }
            }
            ID_REVOKE => {
                crate::pair::revoke_all();
                balloon(&crate::tr!("연결을 모두 끊었어요", "All tablets disconnected"), &crate::tr!("아이패드에서 다시 연결하려면 PC에 뜨는 번호를 입력하세요", "To reconnect, enter the number the PC shows on the tablet"));
            }
            ID_QUIT => {
                let _ = Shell_NotifyIconW(NIM_DELETE, &icon_data(hwnd));
                crate::log!("quit from tray");
                crate::fps::stop_session();
                std::process::exit(0);
            }
            _ => {}
        }
    }
}

/// Takes the icon away before the program ends (an update restarting it): otherwise a dead icon
/// stays in the tray until the mouse passes over it.
pub fn remove_icon() {
    let h = HWND_NUM.load(Ordering::Relaxed);
    if h != 0 {
        let _ = unsafe { Shell_NotifyIconW(NIM_DELETE, &icon_data(HWND(h as *mut _))) };
    }
}

fn open_editor(t: &Tray) {
    let _ = crate::actions::open_editor(t.port);
}

unsafe extern "system" fn wndproc(hwnd: HWND, msg: u32, wp: WPARAM, lp: LPARAM) -> LRESULT {
    let t = TRAY.get().unwrap();
    match msg {
        WM_TRAY => match lp.0 as u32 & 0xFFFF {
            WM_RBUTTONUP => menu(hwnd),
            WM_LBUTTONDBLCLK => open_editor(t),
            NIN_BALLOONUSERCLICK => {
                if let Some(url) = BALLOON_LINK.lock().unwrap().take() {
                    let _ = crate::actions::shell_open(&url, None);
                }
            }
            _ => {}
        },
        WM_TIMER => {
            let _ = unsafe { Shell_NotifyIconW(NIM_MODIFY, &icon_data(hwnd)) };
        }
        m if m == t.shell_hook && m != 0 => {
            const HSHELL_WINDOWDESTROYED: usize = 2;
            const HSHELL_WINDOWACTIVATED: usize = 4;
            const HSHELL_RUDEAPPACTIVATED: usize = 0x8004;
            const HSHELL_FLASH: usize = 0x8006;
            let w = lp.0;
            match wp.0 {
                HSHELL_FLASH => crate::winlist::flashed(w),
                HSHELL_WINDOWACTIVATED | HSHELL_RUDEAPPACTIVATED | HSHELL_WINDOWDESTROYED => crate::winlist::seen(w),
                _ => {}
            }
        }
        m if m == t.taskbar_created => {
            let _ = unsafe { Shell_NotifyIconW(NIM_ADD, &icon_data(hwnd)) };
        }
        _ => return unsafe { DefWindowProcW(hwnd, msg, wp, lp) },
    }
    LRESULT(0)
}

/// Adds the icon and runs the message loop; returns only if the window could not be made.
pub fn run(port: u64) {
    unsafe {
        util::com_init(); // the Startup shortcut is made through COM
        rename_old_autostart();
        let _ = TRAY.set(Tray { port, icon: make_icon().0 as isize, taskbar_created: RegisterWindowMessageW(w!("TaskbarCreated")), shell_hook: RegisterWindowMessageW(w!("SHELLHOOK")) });
        let Ok(inst) = GetModuleHandleW(None) else { return };
        let class = wide("DustdeckTray");
        let wc = WNDCLASSW { lpfnWndProc: Some(wndproc), hInstance: inst.into(), lpszClassName: PCWSTR(class.as_ptr()), ..Default::default() };
        RegisterClassW(&wc);
        let hwnd = match CreateWindowExW(
            WINDOW_EX_STYLE(0),
            PCWSTR(class.as_ptr()),
            w!("Dustdeck"),
            WINDOW_STYLE(0),
            0, 0, 0, 0,
            None, // a hidden top-level window: message-only windows miss TaskbarCreated
            None,
            Some(inst.into()),
            None,
        ) {
            Ok(h) => h,
            Err(e) => {
                crate::log!("tray window failed: {e}");
                return;
            }
        };
        HWND_NUM.store(hwnd.0 as isize, Ordering::Relaxed);
        if !windows::Win32::UI::WindowsAndMessaging::RegisterShellHookWindow(hwnd).as_bool() {
            crate::log!("shell hook not available: finished windows won't be marked");
        }
        let _ = Shell_NotifyIconW(NIM_ADD, &icon_data(hwnd));
        SetTimer(Some(hwnd), 1, 5000, None); // keep the tooltip's tablet status current
        // Say once at start if the network keeps the tablet out (after the icon is there to show it).
        std::thread::spawn(|| {
            util::com_init();
            std::thread::sleep(std::time::Duration::from_secs(3));
            if let Some(name) = public_network() {
                crate::log!("network '{name}' is Public: tablets can't connect");
                let (title, text) = public_warning(&name);
                balloon(&title, &text);
            }
        });
        let mut msg = MSG::default();
        while GetMessageW(&mut msg, None, 0, 0).as_bool() {
            let _ = TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
    }
}

//! macOS twin of tray.rs: a menu bar icon with "Open button editor", "Copy tablet address",
//! "Open log" and "Quit", and notifications through Notification Center. Runs the main thread's
//! AppKit event loop. Without the icon (it could not be made) the server keeps running and the
//! editor opens in the browser.

use crate::util;
use std::io::Write;
use std::sync::Arc;
use tray_icon::menu::{Menu, MenuEvent, MenuItem, PredefinedMenuItem};
use tray_icon::{Icon, TrayIconBuilder};

/// A notification. macOS notifications from a script can't carry a link, so the address goes in the text.
pub fn balloon_link(title: &str, _text: &str, url: &str) {
    balloon(title, url);
}

/// Nothing to tidy on macOS: the menu bar item goes with the process.
pub fn remove_icon() {}

/// A Notification Center message (used for the pairing number).
pub fn balloon(title: &str, text: &str) {
    let script = format!(
        "display notification \"{}\" with title \"{}\"",
        crate::input::osa_quote(text),
        crate::input::osa_quote(title)
    );
    std::thread::spawn(move || {
        if let Err(e) = crate::input::osa(&script) {
            crate::log!("notification failed: {e}");
        }
    });
}

/// Only Windows has network categories that keep the tablet out.
pub fn public_network() -> Option<String> {
    None
}

/// A 3 x 3 grid of buttons, black on transparent (a template image: macOS tints it).
fn icon() -> Option<Icon> {
    const N: usize = 36;
    let mut rgba = vec![0u8; N * N * 4];
    for cell in 0..9 {
        let (x0, y0) = (4 + (cell % 3) * 10, 4 + (cell / 3) * 10);
        for y in y0..y0 + 8 {
            for x in x0..x0 + 8 {
                // rounded corners
                let (cx, cy) = (x - x0, y - y0);
                if (cx == 0 || cx == 7) && (cy == 0 || cy == 7) {
                    continue;
                }
                let i = (y * N + x) * 4;
                rgba[i + 3] = 255;
            }
        }
    }
    Icon::from_rgba(rgba, N as u32, N as u32).ok()
}

fn copy_to_clipboard(text: &str) {
    if let Ok(mut c) = std::process::Command::new("pbcopy").stdin(std::process::Stdio::piped()).spawn() {
        if let Some(mut stdin) = c.stdin.take() {
            let _ = stdin.write_all(text.as_bytes());
        }
        let _ = c.wait();
    }
}

/// Adds the menu bar icon and runs the AppKit event loop; returns only if the icon could not be made.
pub fn run(port: u64) {
    let url = crate::http::address();
    use objc2::MainThreadMarker;
    use objc2_app_kit::{NSApplication, NSApplicationActivationPolicy};
    let fallback = |why: &str| {
        crate::log!("menu bar icon not available ({why}): opening the editor in the browser; quit Dustdeck from Activity Monitor");
        let _ = crate::actions::open_editor(port);
    };
    let Some(mtm) = MainThreadMarker::new() else {
        return fallback("not on the main thread");
    };
    let app = NSApplication::sharedApplication(mtm);
    let _ = app.setActivationPolicy(NSApplicationActivationPolicy::Accessory);
    app.finishLaunching();

    let open = MenuItem::with_id("editor", crate::tr!("버튼 편집기 열기", "Open button editor"), true, None);
    let address = MenuItem::with_id("address", crate::tr!("태블릿 주소 복사: {url}", "Copy tablet address: {url}"), true, None);
    let log = MenuItem::with_id("log", crate::tr!("로그 열기", "Open log"), true, None);
    let quit = MenuItem::with_id("quit", crate::tr!("Dustdeck 종료", "Quit Dustdeck"), true, None);
    let menu = Menu::new();
    let _ = menu.append_items(&[&open, &address, &log, &PredefinedMenuItem::separator(), &quit]);

    let mut builder = TrayIconBuilder::new().with_menu(Box::new(menu)).with_tooltip("Dustdeck");
    match icon() {
        Some(i) => builder = builder.with_icon_templated(i),
        None => builder = builder.with_title("Dustdeck"),
    }
    let _tray = match builder.build() {
        Ok(t) => t,
        Err(e) => return fallback(&e.to_string()),
    };
    let ids = (open.id().clone(), address.id().clone(), log.id().clone(), quit.id().clone());
    MenuEvent::set_event_handler(Some(Arc::new(move |e: MenuEvent| {
        if e.id == ids.0 {
            std::thread::spawn(move || {
                if let Err(e) = crate::actions::open_editor(port) {
                    crate::log!("cannot open the editor: {e}");
                }
            });
        } else if e.id == ids.1 {
            copy_to_clipboard(&crate::http::address());
        } else if e.id == ids.2 {
            let _ = crate::actions::shell_open(&util::path("deck.log").to_string_lossy(), None);
        } else if e.id == ids.3 {
            std::process::exit(0);
        }
    })));
    crate::log!("menu bar icon added");
    app.run();
}

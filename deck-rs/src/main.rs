//! Dustdeck: a LAN button panel server for old tablets (Windows).
//!
//! The tablet page (web/) is written for Safari 9 (iPad 2, iOS 9.3.5): ES5 only, XHR polling.
//! Buttons live in deck.json; the tablet only sends "page/button index" and the server runs
//! the configured action, so the tablet can never run arbitrary commands.
//!
//! Run:  dustdeck.exe             (serve; no console window, log in deck.log)
//!       dustdeck.exe --discover  (list Yeelight lamps)
//!       dustdeck.exe --gpu       (GPU reader the status tab starts; see status.rs)

#![cfg_attr(windows, windows_subsystem = "windows")]
#![cfg_attr(not(windows), allow(dead_code))] // the Windows-only helpers are unused on macOS

mod actions;
mod appicon;
mod editor;
mod http;
mod i18n;
mod iconpack;
#[cfg_attr(target_os = "macos", path = "mac/input.rs")]
mod input;
mod lights;
#[cfg_attr(target_os = "macos", path = "mac/media.rs")]
mod media;
mod chat;
mod clip;
#[cfg_attr(target_os = "macos", path = "mac/display.rs")]
mod display;
mod discord;
mod downloads;
#[cfg_attr(target_os = "macos", path = "mac/capture.rs")]
mod capture;
mod fps;
mod nas;
mod remote;
#[cfg_attr(target_os = "macos", path = "mac/net.rs")]
mod net;
#[cfg_attr(target_os = "macos", path = "mac/notify.rs")]
mod notify;
mod obs;
mod pair;
mod pc;
mod photos;
#[cfg_attr(target_os = "macos", path = "mac/sound.rs")]
mod sound;
mod status;
mod tabedit;
mod theme;
mod triggers;
#[cfg_attr(target_os = "macos", path = "mac/tray.rs")]
mod tray;
mod update;
mod util;
mod weather;
mod winlist;

use std::thread;

fn main() {
    if std::env::args().any(|a| a == "--gpu") {
        status::gpu_helper();
        return;
    }
    if std::env::args().any(|a| a == "--discover") {
        // A GUI-subsystem exe has no console; borrow the one it was started from.
        #[cfg(windows)]
        unsafe {
            let _ = windows::Win32::System::Console::AttachConsole(windows::Win32::System::Console::ATTACH_PARENT_PROCESS);
        }
        let found = lights::LIGHTS.discover(3.0);
        println!("{}", serde_json::to_string_pretty(&found).unwrap_or_default());
        return;
    }
    // For the web demo (make-demo.ps1): the themes in every language, the version, and the starter
    // decks (with the demo's extra pages, from the optional second file) both as deck.json has them
    // (for the editor) and as /api/deck sends them (for the tablet page), to a file.
    let args: Vec<String> = std::env::args().collect();
    if let Some(i) = args.iter().position(|a| a == "--demo-data") {
        let out = args.get(i + 1).cloned().unwrap_or_else(|| "demo-data.json".into());
        let extra: serde_json::Value = args.get(i + 2).and_then(|p| std::fs::read_to_string(p).ok())
            .and_then(|t| serde_json::from_str(&t).ok()).unwrap_or(serde_json::Value::Null);
        let mut data = theme::demo_json();
        for lang in i18n::CODES {
            let mut deck = i18n::starter_deck(lang);
            let mut more = extra[if lang == "ko" { "ko" } else { "en" }].clone();
            i18n::translate_deck(&mut more, lang);
            if let (Some(pages), Some(more)) = (deck["pages"].as_array_mut(), more.as_array()) {
                pages.extend(more.iter().cloned());
            }
            tabedit::upgrade(&mut deck);
            let tablet = actions::public_deck(&deck, "demo");
            data["decks"][lang] = serde_json::json!({"deck": deck, "tablet": tablet});
        }
        let _ = std::fs::write(out, serde_json::to_string_pretty(&data).unwrap_or_default());
        return;
    }
    // Also for the web demo: --css THEME IN OUT recolors a stylesheet the way the server does.
    if let Some(i) = args.iter().position(|a| a == "--css") {
        if let [name, from, to, ..] = &args[i + 1..] {
            theme::set_from(&serde_json::json!({"theme": name, "skin": name}));
            if let Ok(t) = std::fs::read_to_string(from) { let _ = std::fs::write(to, theme::css(&t)); }
        }
        return;
    }
    // First run: start from a ready-made deck in the PC's language.
    let deck = util::path("deck.json");
    let first_run = !deck.exists();
    if first_run {
        let text = serde_json::to_string_pretty(&i18n::starter_deck(i18n::code())).unwrap_or_default();
        // "setup": the editor opens with a few questions about what to show, once
        match std::fs::write(&deck, text.replacen('{', "{\n  \"setup\": true,", 1)) {
            Ok(()) => log!("first run: wrote a starter deck.json"),
            Err(e) => log!("cannot write deck.json: {e}"),
        }
    }
    let (cfg, _) = match util::load_config() {
        Ok(c) => c,
        Err(e) => {
            log!("cannot read deck.json: {e}");
            return;
        }
    };
    let port = cfg.get("port").and_then(|p| p.as_u64()).unwrap_or(8090);
    let token = util::get_token();
    // The tablet only needs the address; it pairs with a number shown on the PC.
    let url = format!("http://{}:{}/", util::lan_ip(), port);
    let _ = std::fs::write(util::path("address.txt"), format!("{url}\n"));
    http::set_token(token);
    http::set_address(&url);
    http::set_name_address(util::local_name().map(|n| format!("http://{n}:{port}/")));

    // After an update the old process is still ending: wait a little for it to let the port go.
    let after_update = std::env::args().any(|a| a == "--after-update");
    let mut bound = tiny_http::Server::http(format!("0.0.0.0:{port}"));
    for _ in 0..(if after_update { 40 } else { 0 }) {
        if bound.is_ok() {
            break;
        }
        thread::sleep(std::time::Duration::from_millis(250));
        bound = tiny_http::Server::http(format!("0.0.0.0:{port}"));
    }
    update::clean_up();
    let server = match bound {
        Ok(s) => std::sync::Arc::new(s),
        Err(e) => {
            // Usually Dustdeck is already running and the user started it again looking for it:
            // show them the editor instead of quietly doing nothing.
            log!("port {port} is busy (already running?): {e}");
            util::com_init();
            let _ = actions::open_editor(port);
            return;
        }
    };
    thread::spawn(|| lights::LIGHTS.poll_forever());
    media::MEDIA.start();
    notify::NOTIFY.start();
    update::start();
    triggers::start();
    util::watch_sleep();
    log!("Dustdeck running: {url}");
    // First run: the tray icon is easy to miss, so open the editor, which shows how to connect the tablet.
    if first_run {
        util::com_init();
        #[cfg(windows)]
        if let Err(e) = tray::desktop_shortcut() {
            log!("desktop shortcut failed: {e}");
        }
        let _ = actions::open_editor(port);
    }

    let workers: Vec<_> = (0..8)
        .map(|_| {
            let server = server.clone();
            thread::spawn(move || {
                util::com_init();
                while let Ok(req) = server.recv() {
                    // A panic in one request must not take the worker down.
                    let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| http::handle(req)));
                }
            })
        })
        .collect();
    tray::run(port);
    // Only reached if the tray could not be made: keep serving without it.
    for w in workers {
        let _ = w.join();
    }
}

//! HTTP routes. The tablet authenticates with ?k=<token> (or X-Deck-Key), which it gets by pairing; the editor only answers the PC itself.

use crate::actions::{public_deck, run_action};
use crate::editor;
use crate::input;
use crate::lights::LIGHTS;
use crate::media::{self, MEDIA, MEDIA_CMDS};
use crate::notify::NOTIFY;
use crate::util::{self, query_param, Res};
use crate::{sound, status};
use serde_json::{json, Value};
use std::fs;
use std::io::Read;
use std::sync::RwLock;
use tiny_http::{Header, Method, Request, Response};

/// The tablet's key. Tablets get it by pairing (pair.rs) and keep it; it can be replaced.
static TOKEN: RwLock<String> = RwLock::new(String::new());
/// The address the tablet opens, shown in the editor's "connect a tablet" box.
static ADDRESS: RwLock<String> = RwLock::new(String::new());
static NAME_ADDRESS: RwLock<Option<String>> = RwLock::new(None);

/// The same address by the PC's name (http://mypc.local:8090/), if it has one a tablet can type.
pub fn set_name_address(url: Option<String>) {
    *NAME_ADDRESS.write().unwrap() = url;
}

pub fn set_address(url: &str) {
    *ADDRESS.write().unwrap() = url.to_string();
}

/// The address to type on the tablet, as it is now.
pub fn address() -> String {
    fresh_address();
    ADDRESS.read().unwrap().clone()
}

/// The PC may have got its address after Dustdeck started (Wi-Fi slower than the sign-in), or a new one since.
fn fresh_address() {
    let ip = util::lan_ip();
    let mut a = ADDRESS.write().unwrap();
    if ip == "127.0.0.1" || a.contains(&format!("//{ip}:")) {
        return;
    }
    if let Some(port) = a.trim_end_matches('/').rsplit(':').next().and_then(|p| p.parse::<u16>().ok()) {
        *a = format!("http://{ip}:{port}/");
        let _ = fs::write(util::path("address.txt"), format!("{}\n", *a));
        crate::log!("the PC's address is now {}", *a);
    }
}

pub fn token() -> String {
    TOKEN.read().unwrap().clone()
}

pub fn set_token(t: String) {
    *TOKEN.write().unwrap() = t;
}

struct Reply {
    code: u16,
    body: Vec<u8>,
    ctype: &'static str,
    cache: &'static str,
}

fn json_reply(code: u16, v: Value) -> Reply {
    Reply { code, body: v.to_string().into_bytes(), ctype: "application/json; charset=utf-8", cache: "no-store" }
}

fn ok(v: Value) -> Reply {
    json_reply(200, v)
}

fn err(code: u16, msg: &str) -> Reply {
    json_reply(code, json!({"ok": false, "error": msg}))
}

fn file(name: &str, ctype: &'static str) -> Reply {
    match fs::read(util::web_dir().join(name)) {
        Ok(body) if ctype.starts_with("text/css") && name != "skins.css" => {
            let _ = util::load_config(); // the theme just picked in deck.json
            Reply { code: 200, body: crate::theme::css(&String::from_utf8_lossy(&body)).into_bytes(), ctype, cache: "no-store" }
        }
        Ok(body) => Reply { code: 200, body, ctype, cache: "no-store" },
        Err(_) => err(404, "not found"),
    }
}

fn html(name: &str) -> Reply {
    let _ = util::load_config(); // picks up a language just changed in deck.json
    match fs::read_to_string(util::web_dir().join(name)) {
        Ok(t) => Reply { code: 200, body: t.replace("{{v}}", &util::web_build()).replace("{{lang}}", crate::i18n::code()).into_bytes(),
                         ctype: "text/html; charset=utf-8", cache: "no-store" },
        Err(_) => err(404, "not found"),
    }
}

/// Counts the editor's "show the clock on the tablet" presses; the tablet shows its idle clock
/// when the number it sees in /api/state goes up.
static SHOW_CLOCK: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

fn static_type(path: &str) -> Option<&'static str> {
    Some(match path {
        "/app.js" | "/icons.js" | "/widgets.js" | "/packs.js" | "/clock.js" | "/edit.js" | "/i18n.js" | "/i18n-ja.js" | "/i18n-de.js" | "/i18n-es.js" => "application/javascript; charset=utf-8",
        "/style.css" | "/edit.css" | "/skins.css" => "text/css; charset=utf-8",
        "/manifest.json" => "application/manifest+json",
        "/icon-192.png" | "/icon-512.png" => "image/png",
        _ => return None,
    })
}

/// "mypc", or that name as home routers and Tailscale hand it out. Not just any "mypc.something": a
/// website could call itself that and point the name at this PC.
fn named(host: &str, pc: &str) -> bool {
    const HOME: [&str; 8] = ["", ".local", ".lan", ".home", ".home.arpa", ".localdomain", ".fritz.box", ".mshome.net"];
    host.strip_prefix(pc).is_some_and(|rest| {
        HOME.contains(&rest) || rest.strip_suffix(".ts.net").and_then(|t| t.strip_prefix('.')).is_some_and(|t| !t.is_empty() && !t.contains('.'))
    })
}

/// Whether a request for the editor was made by the editor itself (or by a program on this PC), and not by some
/// website that is open in the PC's browser: a browser says which page a request comes from ("Origin",
/// "Sec-Fetch-Site"), and a website that points its own name at this PC shows that name as the "Host".
fn from_own_page(host: Option<&str>, origin: Option<&str>, site: Option<&str>) -> bool {
    let host = host.unwrap_or_default().trim().to_ascii_lowercase();
    let name = match host.rsplit_once(':') {
        Some((n, port)) if port.chars().all(|c| c.is_ascii_digit()) => n,
        _ => host.as_str(),
    };
    let name = name.trim_start_matches('[').trim_end_matches(']').trim_end_matches('.');
    let own_name = || util::local_name().is_some_and(|n| named(name, n.strip_suffix(".local").unwrap_or(&n)));
    let known = host.is_empty() || name == "localhost" || name.parse::<std::net::IpAddr>().is_ok() || own_name();
    let same = origin.is_none_or(|o| o.trim().to_ascii_lowercase().strip_prefix("http").is_some_and(|o| o.strip_prefix('s').unwrap_or(o) == format!("://{host}")));
    known && same && !site.is_some_and(|s| ["cross-site", "same-site"].contains(&s.trim().to_ascii_lowercase().as_str())) // "same-site": another port of this PC
}

pub fn handle(mut req: Request) {
    let url = req.url().to_string();
    let (path, query) = url.split_once('?').unwrap_or((&url, ""));
    let (path, query) = (path.to_string(), query.to_string());
    let remote = req.remote_addr().map(|a| a.ip().to_string()).unwrap_or_default();
    let header = |name: &str| {
        req.headers().iter().find(|h| h.field.as_str().as_str().eq_ignore_ascii_case(name)).map(|h| h.value.to_string())
    };
    let key = query_param(&query, "k").filter(|k| !k.is_empty()).or_else(|| header("X-Deck-Key")).unwrap_or_default();
    let authed = {
        let t = TOKEN.read().unwrap();
        !t.is_empty() && util::same_secret(&key, &t)
    };
    if authed && path.starts_with("/api/") {
        util::touch();
    }
    // The editor can change what buttons run, so only the PC itself may use it.
    // A web page open in the PC's browser comes from the PC's address too: see from_own_page.
    let local = (remote == "127.0.0.1" || remote == "::1" || remote == util::lan_ip())
        && from_own_page(header("Host").as_deref(), header("Origin").as_deref(), path.starts_with("/api/").then(|| header("Sec-Fetch-Site")).flatten().as_deref());
    if matches!(path.as_str(), "/" | "/index.html" | "/app.js") {
        let ua: String = header("User-Agent").unwrap_or_default().chars().take(90).collect();
        crate::log!("load {path} from {remote} ({ua})");
    }

    // Only the tablet page itself may pair and only the editor may edit: not a website open somewhere, which could
    // make numbers pop up, or guess one. "application/json" is what a browser won't send to another site unasked.
    let is_post = *req.method() == Method::Post;
    let own = from_own_page(header("Host").as_deref(), header("Origin").as_deref(), header("Sec-Fetch-Site").as_deref());
    let json_sent = header("Content-Type").is_some_and(|c| c.trim().to_ascii_lowercase().starts_with("application/json"));
    let pairs = matches!(path.as_str(), "/api/pair" | "/api/pair/start");

    let reply = if is_post && pairs && !own {
        err(403, &crate::tr!("이 주소로는 연결할 수 없어요. PC 편집 화면에 나온 주소로 열어 주세요", "Can't connect at this address. Open the one shown in the editor on the PC"))
    } else if is_post && !json_sent && (pairs || path.starts_with("/api/edit/")) {
        err(415, &crate::tr!("잘못된 요청", "Bad request"))
    } else if is_post {
        let mut body = String::new();
        let _ = req.as_reader().take(16 * 1024 * 1024).read_to_string(&mut body);
        match serde_json::from_str::<Value>(if body.trim().is_empty() { "{}" } else { &body }) {
            Err(_) => err(400, &crate::tr!("잘못된 요청", "Bad request")),
            Ok(data) => post(&path, &data, authed, local, &remote),
        }
    } else {
        get(&path, &query, authed, local)
    };

    let mut resp = Response::from_data(reply.body).with_status_code(reply.code);
    // no other site may show the editor inside its own page, where a click could be led astray
    // (the tablet page may be shown: some have it in a dashboard)
    let frame = if path.starts_with("/edit") { "DENY" } else { "" };
    // an idle connection is closed after 60 s (vendor/tiny_http): tell the browser to let go of it first
    for (k, v) in [("Content-Type", reply.ctype), ("Cache-Control", reply.cache), ("X-Frame-Options", frame), ("X-Content-Type-Options", "nosniff"), ("Keep-Alive", "timeout=50")] {
        if v.is_empty() {
            continue;
        }
        if let Ok(h) = Header::from_bytes(k.as_bytes(), v.as_bytes()) {
            resp.add_header(h);
        }
    }
    // On a thread of its own: a device that doesn't take its answer must not hold up the others.
    let _ = std::thread::Builder::new().stack_size(256 * 1024).spawn(move || {
        let _ = req.respond(resp);
    });
}

/// Goes along with the address of a program icon in the editor. A picture's address is all a website can ask
/// for at this PC, and whether it loads would tell which programs are here.
fn icon_key() -> String {
    use sha2::Digest;
    let h = sha2::Sha256::digest(format!("exeicon:{}", token()));
    h.iter().take(12).map(|b| format!("{b:02x}")).collect()
}

fn get(path: &str, query: &str, authed: bool, local: bool) -> Reply {
    match path {
        "/" | "/index.html" => return html("index.html"),
        "/icon.png" | "/apple-touch-icon.png" | "/apple-touch-icon-precomposed.png" => return file("icon.png", "image/png"),
        _ => {}
    }
    if let Some(ct) = static_type(path) {
        // the tablet shows one skin and reloads for another: it gets that one's rules, not all of them
        if path == "/skins.css" && query_param(query, "mine").is_some() {
            let _ = util::load_config(); // the skin just picked in deck.json
            let mut r = file("skins.css", ct);
            if r.code == 200 {
                r.body = crate::theme::only_skin(&String::from_utf8_lossy(&r.body), &crate::theme::key()).into_bytes();
            }
            return r;
        }
        return file(&path[1..], ct);
    }
    // the pictures to put behind the buttons (web/bg), and the skins' pictures and letters
    if let Some((dir, name)) = path.strip_prefix("/bg/").map(|n| ("bg", n)).or_else(|| path.strip_prefix("/skins/").map(|n| ("skins", n))) {
        // only what is in the folder: asked for by name, older Windows opens "com1.jpg" as a device
        let known = [".jpg", ".png", ".woff"].iter().any(|e| name.ends_with(e)) && fs::read_dir(util::web_dir().join(dir)).into_iter().flatten().flatten().any(|f| f.file_name() == name);
        return match known.then(|| fs::read(util::web_dir().join(dir).join(name)).ok()).flatten() {
            Some(body) => Reply { code: 200, body, ctype: if name.ends_with(".woff") { "application/font-woff" } else if name.ends_with(".png") { "image/png" } else { "image/jpeg" }, cache: "max-age=86400" },
            None => err(404, "not found"),
        };
    }
    if let Some(name) = path.strip_prefix("/icons/") {
        // the names of the programs' icons can be worked out, so without a key they would tell what is on this PC
        if !authed && !util::same_secret(&query_param(query, "s").unwrap_or_default(), &icon_key()) {
            return err(403, "no key");
        }
        let valid = name.len() == 16 && name.ends_with(".png") && name[..12].chars().all(|c| c.is_ascii_hexdigit());
        let read = |dir: &str| fs::read(util::path(dir).join(name)).ok();
        return match valid.then(|| read("icons").or_else(|| read("appicons"))).flatten() {
            Some(body) => Reply { code: 200, body, ctype: "image/png", cache: "max-age=86400" },
            None => err(404, "not found"),
        };
    }
    if path == "/edit" || path == "/edit.html" || path.starts_with("/api/edit/") {
        if !local {
            return err(403, &crate::tr!("편집은 PC에서만 할 수 있어요", "The editor only opens on the PC itself"));
        }
        return match path {
            "/edit" | "/edit.html" => html("edit.html"),
            // the file's version (its change time): the editor reloads when it changes elsewhere
            // "panel": one the tablet asked the open editor to show (handed out once)
            "/api/edit/version" => {
                let panel = crate::actions::EDITOR_PANEL.lock().map(|mut p| std::mem::take(&mut *p)).unwrap_or_default();
                ok(util::load_config().map(|(_, v)| json!({"ok": true, "version": v, "panel": panel, "iconkey": icon_key()})).unwrap_or_else(|e| json!({"ok": false, "error": e})))
            }
            "/api/edit/deck" => match util::load_config() {
                Ok((cfg, version)) => {
                    let names: Vec<String> = cfg.get("lights").and_then(Value::as_object).map(|m| m.keys().cloned().collect()).unwrap_or_default();
                    let update = crate::update::available(&cfg);
                    ok(json!({"ok": true, "deck": cfg, "lights": names, "icons": editor::icon_names(), "themes": crate::theme::list_json(),
                        "packed": crate::iconpack::used(&cfg), "iconkey": icon_key(),
                        "update": update, "running": env!("CARGO_PKG_VERSION"), "version": version}))
                }
                Err(e) => ok(json!({"ok": false, "error": e})),
            },
            // the icon collections, for the editor's icon list: ?set= a name in iconpack::FILES
            "/api/edit/iconpack" => match crate::iconpack::read(&query_param(query, "set").unwrap_or_default()) {
                Some(body) => Reply { code: 200, body, ctype: "text/plain; charset=utf-8", cache: "no-cache" },
                None => err(404, "not found"),
            },
            "/api/edit/backups" => ok(editor::backups_json()),
            // the photo frame's pictures as the saved deck finds them (the clock settings' note)
            "/api/edit/photos" => ok(util::load_config().map(|(c, _)| crate::photos::list(&c)).unwrap_or_else(|e| json!({"ok": false, "error": e}))),
            "/api/edit/apps" => match editor::start_apps() {
                Ok(apps) => ok(json!({"ok": true, "apps": apps})),
                Err(e) => ok(json!({"ok": false, "error": e})),
            },
            "/api/edit/bookmarks" => ok(json!({"ok": true, "bookmarks": editor::bookmarks_json()})),
            "/api/edit/steam" => ok(json!({"ok": true, "games": crate::downloads::steam_games()})),
            "/api/edit/browsers" => ok(json!({"ok": true, "browsers": editor::profiles_json()})),
            "/api/edit/sound" => ok(sound::state()),
            // what the disk, brightness and HDR widgets can be told to show
            "/api/edit/parts" => ok(json!({"ok": true, "monitors": crate::display::screens(), "disks": status::snapshot()["disks"]})),
            // programs with a window open now (exe names), to pick from for "app" and page "apps"
            // a program's own icon, for the editor's preview of an "exe" button
            "/api/edit/exeicon" => {
                if !util::same_secret(&query_param(query, "s").unwrap_or_default(), &icon_key()) {
                    return err(403, "no key");
                }
                let a: Value = query_param(query, "a").and_then(|s| serde_json::from_str(&s).ok()).unwrap_or(Value::Null);
                match crate::appicon::icon_file(&a).and_then(|n| fs::read(util::path("appicons").join(n)).ok()) {
                    Some(body) => Reply { code: 200, body, ctype: "image/png", cache: "max-age=3600" },
                    None => err(404, "no icon"),
                }
            }
            "/api/edit/windows" => {
                let mut names: Vec<String> = input::list_windows(None).into_iter().map(|(w, _)| input::process_name(w)).filter(|n| !n.is_empty()).collect();
                names.sort();
                names.dedup();
                ok(json!({"ok": true, "apps": names}))
            }
            // "Save the windows as they are now" for a window layout button
            "/api/edit/layout" => ok(json!({"ok": true, "windows": input::capture_layout()})),
            // "Save the monitors as they are now" for a monitor layout button
            "/api/edit/display" => result(crate::display::capture().map(|d| json!({"ok": true, "display": d}))),
            // The editor's "connect a tablet" box: where to go, and the pairing number once the tablet asks.
            "/api/edit/connect" => { fresh_address(); ok(json!({
                "ok": true,
                "address": *ADDRESS.read().unwrap(),
                "name_address": *NAME_ADDRESS.read().unwrap(),
                "code": crate::pair::pending_code(),
                "qr": connect_qr(),
                "connected": util::tablet_awake(),
            })) }
            "/api/edit/obs" => ok(util::load_config().map(|(c, _)| crate::obs::lists(&c)).unwrap_or_else(|e| json!({"ok": false, "error": e}))),
            _ => err(404, "not found"),
        };
    }
    if !path.starts_with("/api/") {
        return err(404, "not found");
    }
    if !authed {
        return err(401, &crate::tr!("PC와 연결이 필요해요", "Connect to the PC first"));
    }
    let (cfg, version) = match util::load_config() {
        Ok(c) => c,
        Err(e) => return ok(json!({"ok": false, "error": e})),
    };
    match path {
        "/api/deck" => ok(public_deck(&cfg, &version)),
        "/api/themes" => ok(json!({"ok": true, "now": util::s(&cfg, "theme"), "themes": crate::theme::list_json()})),
        "/api/state" => ok(json!({
            "ok": true, "version": version, "build": util::web_build(), "lang": crate::i18n::code(),
            "lights": LIGHTS.snapshot(), "media": media::tablet_snapshot(), "obs": crate::obs::snapshot(&cfg),
            "discord": if crate::discord::used(&cfg) { crate::discord::snapshot() } else { Value::Null },
            "weather": crate::weather::snapshot(&cfg), "pc": crate::pc::snapshot(),
            "notify": {"count": NOTIFY.count(), "latest": NOTIFY.latest(), "apps": NOTIFY.apps()},
            "update": crate::update::available(&cfg),
            "windone": crate::winlist::done(),
            "showClock": SHOW_CLOCK.load(std::sync::atomic::Ordering::Relaxed),
            // a new monitor layout waiting to be kept: seconds left (the tablet asks)
            "display": crate::display::waiting(),
            // the program in front, for pages that follow it ("autopage")
            "front": if cfg.get("autopage").and_then(Value::as_bool).unwrap_or(false) { json!(input::process_name(input::foreground())) } else { Value::Null },
        })),
        "/api/notify" => ok(NOTIFY.snapshot()),
        "/api/windows" => ok(crate::winlist::list()),
        "/api/monitors" => ok(monitors_state(&cfg)),
        "/api/capture" => ok(crate::capture::state()),
        // a shot, made small: ?f=name&max=pixels
        "/api/capture/img" => {
            let max = query_param(query, "max").and_then(|m| m.parse().ok()).unwrap_or(320);
            match crate::capture::image(&query_param(query, "f").unwrap_or_default(), max) {
                Ok(body) => Reply { code: 200, body, ctype: "image/png", cache: "max-age=3600" },
                Err(e) => err(404, &e),
            }
        }
        "/api/chat" => ok(crate::chat::poll(&cfg, query_param(query, "after").and_then(|a| a.parse().ok()).unwrap_or(0))),
        "/api/sound" => ok(sound::state()),
        "/api/photos" => ok(crate::photos::list(&cfg)),
        // one picture of the photo frame, made to fit the tablet's screen
        "/api/photo" => {
            let n = |k: &str| query_param(query, k).and_then(|v| v.parse::<u32>().ok()).unwrap_or(1024);
            match crate::photos::picture(&cfg, &query_param(query, "name").unwrap_or_default(), n("w"), n("h")) {
                Ok(body) => Reply { code: 200, body, ctype: "image/jpeg", cache: "max-age=86400" },
                Err(e) => err(404, &e),
            }
        }
        "/api/status" => {
            // the ping leaves this PC, so it is only measured while the tablet shows it (?ping=1)
            if query_param(query, "ping").is_some() {
                status::want_ping();
            }
            let mut v = status::snapshot();
            if let Some(o) = v.as_object_mut() {
                o.insert("shutdown_in".into(), json!(power_left()));
            }
            ok(v)
        }
        // ?apps=a.exe,b.exe -> which of them was in front most recently
        "/api/running" => {
            let apps: Vec<String> = query_param(query, "apps")
                .unwrap_or_default()
                .split(',')
                .map(|a| a.trim().to_lowercase())
                .filter(|a| !a.is_empty())
                .collect();
            ok(json!({"ok": true, "app": crate::actions::most_recent_app(&apps)}))
        }
        "/api/bookmarks" => {
            let v = editor::bookmarks_for_tablet(&cfg);
            util::trim_memory(); // reading the browsers' files leaves a few MB of freed heap behind
            ok(v)
        }
        "/api/favicon" => match editor::favicon(&query_param(query, "id").unwrap_or_default()) {
            Some(body) => Reply { code: 200, body, ctype: "image/png", cache: "max-age=86400" },
            None => err(404, "no icon"),
        },
        "/api/notify/icon" => match crate::notify::icon(&query_param(query, "id").unwrap_or_default()) {
            Some(body) => Reply { code: 200, body, ctype: "image/png", cache: "max-age=86400" },
            None => err(404, "no icon"),
        },
        "/api/art" => {
            let art = MEDIA.art.lock().unwrap();
            if art.1.is_empty() || query_param(query, "id").as_deref() != Some(art.0.as_str()) {
                return err(404, "no art");
            }
            let ctype: &'static str = if art.2.contains("jpeg") || art.2.contains("jpg") { "image/jpeg" } else { "image/png" };
            Reply { code: 200, body: art.1.clone(), ctype, cache: "max-age=86400" }
        }
        "/api/discover" => ok(json!({"ok": true, "found": LIGHTS.discover(2.0)})),
        _ => err(404, "not found"),
    }
}

/// The address as a QR code for a tablet with a camera: {"size", "path" (SVG, one unit a square)}.
/// While a pairing number is waiting it goes along ("?c=123456"), so nothing has to be typed.
fn connect_qr() -> Value {
    let code: String = crate::pair::pending_code().unwrap_or_default().chars().filter(char::is_ascii_digit).collect();
    let mut url = ADDRESS.read().unwrap().clone();
    if !code.is_empty() {
        url = format!("{url}?c={code}");
    }
    let Ok(q) = qrcodegen::QrCode::encode_text(&url, qrcodegen::QrCodeEcc::Medium) else { return Value::Null };
    let mut path = String::new();
    for y in 0..q.size() {
        for x in 0..q.size() {
            if q.get_module(x, y) {
                path += &format!("M{x} {y}h1v1h-1z");
            }
        }
    }
    json!({"size": q.size(), "path": path})
}

fn result(r: Res<Value>) -> Reply {
    match r {
        Ok(v) => ok(v),
        Err(e) => ok(json!({"ok": false, "error": e})),
    }
}

fn post(path: &str, req: &Value, authed: bool, local: bool, remote: &str) -> Reply {
    // Pairing needs no key: that is how a tablet gets one.
    match path {
        "/api/pair/start" => return result(crate::pair::start(remote).map(|_| json!({"ok": true}))),
        "/api/pair" => return result(crate::pair::finish(util::s(req, "code"), remote).map(|k| json!({"ok": true, "key": k}))),
        _ => {}
    }
    if let Some(what) = path.strip_prefix("/api/edit/") {
        if !local {
            return err(403, &crate::tr!("편집은 PC에서만 할 수 있어요", "The editor only opens on the PC itself"));
        }
        return result(match what {
            // "base": the version the editor last read; if the file changed since (the CLI, a hand
            // edit), nothing is written and the editor reloads instead of overwriting it
            "save" => { let _one = editor::editing(); match (req.get("base").and_then(Value::as_str), util::load_config()) {
                (Some(base), Ok((_, now))) if base != now => Ok(json!({"ok": false, "conflict": true})),
                // an editor page from before this check: it can't tell, so it must reload first
                (None, _) => Err(crate::tr!("편집 화면을 새로고침(F5)해 주세요", "Please reload the editor (F5)")),
                _ => editor::save_deck(req.get("deck").unwrap_or(&Value::Null))
                    .map(|_| json!({"ok": true, "version": util::load_config().map(|(_, v)| v).unwrap_or_default()})),
            } },
            "icon" => editor::save_icon(util::s(req, "data")).map(|n| json!({"ok": true, "name": n})),
            "restore" => {
                let _one = editor::editing();
                editor::restore_backup(util::s(req, "name"))
                    .map(|_| json!({"ok": true, "version": util::load_config().map(|(_, v)| v).unwrap_or_default()}))
            }
            // page files: the pictures go along as base64 and get new names on the other PC
            "export" => Ok(json!({"ok": true, "images": editor::export_images(req.get("pages").unwrap_or(&Value::Null))})),
            "import" => editor::import_images(req.get("images").unwrap_or(&Value::Null)).map(|m| json!({"ok": true, "names": m})),
            // "Make a pairing number" in the editor, for when the tablet's number screen has none to show.
            "pair" => crate::pair::start_here().map(|_| json!({"ok": true})),
            // settings' "Show on the tablet": the idle clock comes up there now, to see the chosen look
            "showclock" => {
                SHOW_CLOCK.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                Ok(json!({"ok": true}))
            }
            // keep or undo a monitor layout tried from the editor
            "display" => return display_cmd(util::s(req, "cmd")),
            "test" => util::load_config().and_then(|(cfg, _)| run_action(req.get("action").unwrap_or(&Value::Null), &cfg)).map(|_| json!({"ok": true})),
            _ => return err(404, "not found"),
        });
    }
    if !authed {
        return err(401, &crate::tr!("PC와 연결이 필요해요", "Connect to the PC first"));
    }
    match path {
        "/api/media" => media_post(req),
        "/api/notify" => result(NOTIFY.command(util::s(req, "cmd"), req.get("id")).map(|_| NOTIFY.snapshot())),
        "/api/windows" => result(crate::winlist::command(req.get("id"), util::s(req, "cmd"))),
        "/api/display" => display_cmd(util::s(req, "cmd")),
        "/api/capture" => result(capture_cmd(req).inspect_err(|e| crate::log!("capture failed: {e}"))),
        "/api/fps" => result(crate::fps::grant().map(|_| json!({"ok": true}))),
        "/api/clip" => result(util::load_config().and_then(|(cfg, _)| crate::clip::command(req, &cfg))),
        "/api/speedtest" => {
            status::speed_test();
            ok(json!({"ok": true}))
        }
        "/api/monitors" => result(monitors_cmd(req).inspect_err(|e| crate::log!("monitors failed: {e}"))),
        "/api/sound" => result(sound::command(req).inspect_err(|e| crate::log!("sound failed: {e}"))),
        "/api/bookmark" => result(editor::open_bookmark(util::s(req, "id")).map(|_| json!({"ok": true}))),
        "/api/clientlog" => {
            let msg: String = util::s(req, "msg").chars().take(300).collect();
            let msg: String = msg.chars().map(|c| if c.is_control() { ' ' } else { c }).collect();
            let n = |k: &str| req.get(k).and_then(Value::as_i64).map_or("-".to_string(), |v| v.to_string());
            crate::log!("tablet error: {msg} line {} page {}", n("line"), n("page"));
            ok(json!({"ok": true}))
        }
        "/api/open-editor" => {
            // Opens the editor in the PC's default browser; the editor itself stays PC-only.
            let port = util::load_config().ok().and_then(|(c, _)| c.get("port").and_then(Value::as_u64)).unwrap_or(8090);
            crate::log!("editor opened from tablet");
            // "panel": "settings" opens it on the settings (the tablet's "turn this off" in its follow question)
            let panel = if util::s(req, "panel") == "settings" { "settings" } else { "" };
            let r = crate::actions::open_editor_at(port, panel);
            result(r.map(|_| json!({"ok": true})))
        }
        "/api/press" => press(req),
        "/api/stay" => result(set_stay(req)),
        "/api/arrange" => result(crate::tabedit::apply(req)),
        "/api/power" => result(power(req)),
        "/api/numpad" => result(util::load_config().and_then(|(cfg, _)| crate::remote::numpad(req, &cfg))),
        "/api/remote" => result(util::load_config().and_then(|(cfg, _)| crate::remote::command(req, &cfg))),
        _ => err(404, "not found"),
    }
}

/// The tablet's "don't ask on this tab again": marks a page, or one menu of it, with "stay".
/// {"page": 2, "section": 1 | null, "value": true}. Only that one flag is touched.
fn set_stay(req: &Value) -> Res<Value> {
    let _one = editor::editing();
    let (mut cfg, _) = util::load_config()?;
    let idx = |k: &str| req.get(k).and_then(Value::as_u64).map(|v| v as usize);
    let missing = || crate::tr!("그 페이지를 찾지 못했어요", "That page was not found");
    let pi = idx("page").ok_or_else(missing)?;
    let mut target = cfg.get_mut("pages").and_then(|p| p.get_mut(pi)).ok_or_else(missing)?;
    if let Some(s) = idx("section") {
        target = target.get_mut("sections").and_then(|x| x.get_mut(s)).ok_or_else(missing)?;
    }
    let obj = target.as_object_mut().ok_or_else(missing)?;
    if req.get("value").and_then(Value::as_bool).unwrap_or(true) {
        obj.insert("stay".into(), json!(true));
    } else {
        obj.remove("stay");
    }
    crate::editor::save_deck(&cfg)?;
    Ok(json!({"ok": true}))
}

fn press(req: &Value) -> Reply {
    let Ok((cfg, _)) = util::load_config() else { return err(500, &crate::tr!("deck.json을 읽지 못했어요", "Couldn't read deck.json")) };
    let idx = |k: &str| req.get(k).and_then(|v| v.as_u64().or_else(|| v.as_str()?.parse().ok())).map(|v| v as usize);
    let button = (|| {
        let mut pg = cfg.get("pages")?.get(idx("page")?)?;
        if req.get("section").is_some_and(|s| !s.is_null()) {
            pg = pg.get("sections")?.get(idx("section")?)?;
        }
        pg.get("buttons")?.get(idx("button")?).filter(|b| !b.is_null()).cloned()
    })();
    let Some(button) = button else { return err(400, &crate::tr!("잘못된 버튼", "Unknown button")) };
    let hold = req.get("hold").and_then(Value::as_bool).unwrap_or(false);
    let label = format!("{}{}", util::s(&button, "label"), if hold { " (hold)" } else { "" });
    match run_action(button.get(if hold { "hold" } else { "action" }).unwrap_or(&Value::Null), &cfg) {
        Ok(()) => {
            crate::log!("press: {label}");
            ok(json!({"ok": true, "lights": LIGHTS.snapshot(), "obs": crate::obs::snapshot(&cfg),
                       "discord": if crate::discord::used(&cfg) { crate::discord::snapshot() } else { Value::Null },
                       "weather": crate::weather::snapshot(&cfg), "note": crate::pc::take_note(), "pc": crate::pc::snapshot()}))
        }
        Err(e) => {
            crate::log!("press failed: {label} {e}");
            ok(json!({"ok": false, "error": e, "lights": LIGHTS.snapshot()}))
        }
    }
}

// ---------------------------------------------------------------- PC shutdown

/// When a shutdown asked for from the tablet will happen (cleared by cancel).
static SHUTDOWN_AT: std::sync::Mutex<Option<std::time::Instant>> = std::sync::Mutex::new(None);

fn power_left() -> Option<u64> {
    let at = (*SHUTDOWN_AT.lock().unwrap())?;
    Some(at.saturating_duration_since(std::time::Instant::now()).as_secs())
}

/// macOS: the same through System Events. A timer is a thread that waits and then asks for the
/// shutdown, unless a newer request or "cancel" bumped the counter in the meantime.
#[cfg(not(windows))]
fn power(req: &Value) -> Res<Value> {
    use std::sync::atomic::{AtomicU64, Ordering};
    static GENERATION: AtomicU64 = AtomicU64::new(0);
    match util::s(req, "cmd") {
        "shutdown" => {
            let delay = util::num(req.get("delay")).unwrap_or(-1.0) as i64;
            if ![0, 30, 60, 300, 600, 1800, 3600].contains(&delay) {
                return Err(crate::tr!("잘못된 시간", "Bad delay"));
            }
            let mine = GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
            *SHUTDOWN_AT.lock().unwrap() = Some(std::time::Instant::now() + std::time::Duration::from_secs(delay as u64));
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_secs(delay as u64));
                if GENERATION.load(Ordering::SeqCst) == mine {
                    *SHUTDOWN_AT.lock().unwrap() = None;
                    crate::log!("shutting down");
                    let _ = std::process::Command::new("osascript").args(["-e", "tell application \"System Events\" to shut down"]).output();
                }
            });
            crate::log!("shutdown in {delay}s (from tablet)");
        }
        "cancel" => {
            GENERATION.fetch_add(1, Ordering::SeqCst);
            let had = SHUTDOWN_AT.lock().unwrap().take().is_some();
            crate::log!("shutdown cancelled");
            if !had {
                return Err(crate::tr!("예약된 종료가 없어요", "No shutdown is scheduled"));
            }
        }
        "sleep" => {
            crate::log!("going to sleep (from tablet)");
            let out = std::process::Command::new("pmset").arg("sleepnow").output().map_err(|e| e.to_string())?;
            if !out.status.success() {
                return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
            }
        }
        _ => return Err(crate::tr!("잘못된 명령", "Unknown command")),
    }
    Ok(json!({"ok": true, "shutdown_in": power_left()}))
}

/// {cmd: "shutdown", delay: 0|30|60|300|600|1800|3600} or {cmd: "cancel"}, through Windows' own shutdown.exe.
#[cfg(windows)]
fn power(req: &Value) -> Res<Value> {
    use std::os::windows::process::CommandExt;
    let run = |args: &[&str]| -> Res<()> {
        let out = std::process::Command::new("shutdown").args(args).creation_flags(0x0800_0000).output().map_err(|e| e.to_string())?;
        if out.status.success() { Ok(()) } else { Err(String::from_utf8_lossy(&out.stderr).trim().to_string()) }
    };
    match util::s(req, "cmd") {
        "shutdown" => {
            let delay = util::num(req.get("delay")).unwrap_or(-1.0) as i64;
            if ![0, 30, 60, 300, 600, 1800, 3600].contains(&delay) {
                return Err(crate::tr!("잘못된 시간", "Bad delay"));
            }
            let _ = run(&["/a"]); // replace an earlier timer
            run(&["/s", "/t", &delay.to_string()])?;
            *SHUTDOWN_AT.lock().unwrap() = Some(std::time::Instant::now() + std::time::Duration::from_secs(delay as u64));
            crate::log!("shutdown in {delay}s (from tablet)");
        }
        "cancel" => {
            let r = run(&["/a"]);
            *SHUTDOWN_AT.lock().unwrap() = None;
            crate::log!("shutdown cancelled");
            r.map_err(|_| crate::tr!("예약된 종료가 없어요", "No shutdown is scheduled"))?;
        }
        // sleep, beside shutdown in the status tab's header
        "sleep" => {
            crate::log!("sleep (from tablet)");
            crate::pc::run(&json!({"cmd": "sleep"}))?;
        }
        _ => return Err(crate::tr!("잘못된 명령", "Unknown command")),
    }
    Ok(json!({"ok": true, "shutdown_in": power_left()}))
}

/// Fixed player controls: only the commands listed here can be sent.
fn media_post(req: &Value) -> Reply {
    let cmd = util::s(req, "cmd");
    if cmd == "ontop" {
        return match media::video_ontop() {
            Ok(on) => ok(json!({"ok": true, "ontop": on, "media": media::tablet_snapshot()})),
            Err(e) => {
                crate::log!("media failed: ontop {e}");
                ok(json!({"ok": false, "error": e, "media": media::tablet_snapshot()}))
            }
        };
    }
    let r = match cmd {
        #[cfg(windows)]
        "volup" | "voldown" | "mute" => media::app_volume(cmd),
        #[cfg(not(windows))]
        "volup" => input::send_hotkey("volumeup", 1),
        #[cfg(not(windows))]
        "voldown" => input::send_hotkey("volumedown", 1),
        #[cfg(not(windows))]
        "mute" => input::send_hotkey("volumemute", 1),
        c if media::browser_key_combo(c).is_some() => media::browser_key(c),
        c if MEDIA_CMDS.contains(&c) => MEDIA.command(c, req.get("value")),
        _ => return err(400, &crate::tr!("잘못된 명령", "Unknown command")),
    };
    match r {
        Ok(()) => ok(json!({"ok": true, "media": media::tablet_snapshot()})),
        Err(e) => {
            crate::log!("media failed: {cmd} {e}");
            let e = if e.is_empty() { crate::tr!("음악 앱 응답 없음", "The music app didn't answer") } else { e };
            ok(json!({"ok": false, "error": e, "media": media::tablet_snapshot()}))
        }
    }
}

/// {cmd: "keep" | "undo"} for a monitor layout that waits to be kept.
/// The tablet's screenshot page. Shots: {cmd: "screen" | "monitor" (+ monitor: n) | "window" | "scroll"};
/// a part: {cmd: "region", monitor} then {cmd: "region-save", x, y, w, h} (0..1) or "region-cancel";
/// {cmd: "repeat", what, monitor, every, count} | "repeat-stop"; a shot: {cmd: "copy" | "show" | "delete", name}.
fn capture_cmd(req: &Value) -> Res<Value> {
    use crate::capture as c;
    let n = req.get("monitor").and_then(Value::as_u64).unwrap_or(1) as usize;
    let f = |k: &str| req.get(k).and_then(Value::as_f64).unwrap_or(0.0);
    let name = util::s(req, "name");
    let mut shot = None;
    match util::s(req, "cmd") {
        w @ ("screen" | "monitor" | "window") => shot = Some(c::take(w, n)?),
        "scroll" => shot = Some(c::scroll_shot()?),
        "again" => shot = Some(c::again()?),
        "pick" => c::pick()?,
        "pick-folder" => c::pick_folder()?,
        "repeat" => c::repeat_start(util::s(req, "what"), n, f("every") as u32, f("count") as u32)?,
        "repeat-stop" => c::repeat_stop(),
        "copy" => c::copy(name)?,
        "show" => c::show(name)?,
        "folder" => {
            std::process::Command::new("explorer.exe").arg(c::dir()).spawn().map_err(|e| e.to_string())?;
        }
        "delete" => c::delete(name)?,
        _ => return Err(crate::tr!("잘못된 명령", "Unknown command")),
    }
    let mut v = c::state();
    v["shot"] = json!(shot);
    Ok(v)
}

/// The tablet's monitor page: each monitor (brightness, HDR) and the saved monitor setups by name.
fn monitors_state(cfg: &Value) -> Value {
    let saved: Vec<Value> = cfg.get("displays").and_then(Value::as_array).into_iter().flatten().map(|d| json!(util::s(d, "name"))).collect();
    json!({"ok": true, "monitors": crate::display::screens(), "displays": saved})
}

/// {cmd: "brightness", id, value} | {cmd: "hdr", id, on} | {cmd: "display", name}; answers with the page's state.
fn monitors_cmd(req: &Value) -> Res<Value> {
    let id = util::s(req, "id");
    match util::s(req, "cmd") {
        "brightness" => crate::display::set_brightness(id, req.get("value").and_then(Value::as_u64).unwrap_or(50) as u32)?,
        "hdr" => crate::display::set_hdr(id, req.get("on").and_then(Value::as_bool).unwrap_or(false))?,
        "display" => {
            let (cfg, _) = util::load_config()?;
            run_action(&json!({"type": "display", "name": util::s(req, "name")}), &cfg)?;
        }
        _ => return Err(crate::tr!("잘못된 명령", "Unknown command")),
    }
    let cfg = util::load_config().map(|(c, _)| c).unwrap_or(Value::Null);
    Ok(monitors_state(&cfg))
}

fn display_cmd(cmd: &str) -> Reply {
    result(match cmd {
        "keep" => {
            crate::display::keep();
            Ok(json!({"ok": true}))
        }
        "undo" => crate::display::undo().map(|_| json!({"ok": true})),
        _ => Err(crate::tr!("잘못된 명령", "Unknown command")),
    })
}

#[cfg(test)]
mod origin_tests {
    use super::from_own_page;

    #[test]
    fn websites_are_not_the_editor() {
        fn ok(h: &str, o: Option<&str>, s: Option<&str>) -> bool { from_own_page(Some(h), o, s) }
        assert!(ok("127.0.0.1:8090", None, None) && ok("localhost:8090", Some("http://localhost:8090"), Some("same-origin")));
        assert!(ok("192.168.0.10:8090", Some("http://192.168.0.10:8090"), None) && ok("[::1]:8090", Some("http://[::1]:8090"), None));
        assert!(from_own_page(None, None, None));
        if let Some(n) = crate::util::local_name() {
            assert!(ok(&format!("{n}:8090"), Some(&format!("http://{n}:8090")), None));
        }
        // the names a router or Tailscale gives this PC, and not a website that borrows the PC's name
        for n in ["pc", "pc.local", "pc.lan", "pc.home", "pc.fritz.box", "pc.mshome.net", "pc.tail1234.ts.net"] {
            assert!(super::named(n, "pc"), "{n}");
        }
        for n in ["pc.evil.example", "pcx", "evil.pc.local", "pc.ts.net", "pc.a.b.ts.net", "pc.lan.evil.example", "xpc.lan", ""] {
            assert!(!super::named(n, "pc"), "{n}");
        }
        assert!(ok("192.168.0.10", Some("https://192.168.0.10"), None) && !ok("192.168.0.10", Some("httpss://192.168.0.10"), None));
        // a website sending to this PC, one whose own name points here, a sandboxed page, a picture or link elsewhere
        assert!(!ok("127.0.0.1:8090", Some("https://evil.example"), None) && !ok("evil.example:8090", Some("http://evil.example:8090"), None));
        assert!(!ok("evil.example:8090", None, None) && !ok("127.0.0.1:8090", Some("null"), None) && !ok("127.0.0.1:8090", None, Some("cross-site")));
        assert!(!ok("127.0.0.1:8090", Some("http://127.0.0.1:3000"), None) && !ok("127.0.0.1.evil.example:8090", None, None));
    }
}

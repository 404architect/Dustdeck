//! Live-stream chat for the tablet's chat page: Twitch (anonymous, read-only IRC) and YouTube (read
//! like youtube.com's own chat window, with no key; the Data API with the user's key as a fallback).
//! Nothing runs until the tablet opens the page; a source stops a minute after the page was last read.

use crate::util;
use serde_json::{json, Value};
use std::collections::{HashMap, VecDeque};
use std::io::{BufRead, BufReader, Write};
use std::net::{TcpStream, ToSocketAddrs};
use std::sync::Mutex;
use std::time::{Duration, Instant};

const KEEP: usize = 300;
const IDLE: Duration = Duration::from_secs(60);

#[derive(Default)]
struct Inner {
    msgs: VecDeque<Value>,
    next: u64,
    status: HashMap<&'static str, (bool, String)>, // source -> (working, words for the tablet)
    wanted: Option<Instant>,
    gen: u64,
    setup: (String, String, String), // twitch channel, youtube target, youtube key
    running: Vec<&'static str>,
}

static CHAT: Mutex<Option<Inner>> = Mutex::new(None);

fn with<R>(f: impl FnOnce(&mut Inner) -> R) -> R {
    let mut g = CHAT.lock().unwrap();
    f(g.get_or_insert_with(Inner::default))
}

/// Still wanted, with the same settings it was started with?
fn alive(gen: u64) -> bool {
    with(|c| c.gen == gen && c.wanted.is_some_and(|t| t.elapsed() < IDLE))
}

fn status(src: &'static str, ok: bool, text: String) {
    with(|c| {
        c.status.insert(src, (ok, text));
    });
}

fn push(src: &'static str, mut m: Value) {
    with(|c| {
        c.next += 1;
        m["id"] = json!(c.next);
        m["src"] = json!(src);
        c.msgs.push_back(m);
        while c.msgs.len() > KEEP {
            c.msgs.pop_front();
        }
    });
}

/// Sleeps up to `secs`, waking early when the source is no longer wanted. False then.
fn wait(secs: u64, gen: u64) -> bool {
    for _ in 0..secs {
        if !alive(gen) {
            return false;
        }
        std::thread::sleep(Duration::from_secs(1));
    }
    alive(gen)
}

/// The tablet's read: messages after `after` (the last 50 when 0), and how each source is doing.
pub fn poll(cfg: &Value, after: u64) -> Value {
    // the channels are kept with the page or the menu the chat is on; the first one that has any wins
    let pages = cfg.get("pages").and_then(Value::as_array).cloned().unwrap_or_default();
    let set = |x: &&Value| !util::s(x, "twitch").trim().is_empty() || !util::s(x, "youtube").trim().is_empty();
    let none = Value::Null;
    let page = pages.iter()
        .chain(pages.iter().flat_map(|p| p.get("sections").and_then(Value::as_array).into_iter().flatten()))
        .find(set).unwrap_or(&none);
    let setup = (
        twitch_channel(util::s(page, "twitch")),
        util::s(page, "youtube").trim().to_string(),
        util::s(cfg, "youtubeKey").trim().to_string(),
    );
    if setup.0.is_empty() && setup.1.is_empty() {
        return json!({"ok": false, "error": crate::tr!("편집 화면에서 채팅 위젯을 눌러 채널을 넣어 주세요", "Pick the chat widget in the editor and add a channel")});
    }
    let start: Vec<&'static str> = with(|c| {
        c.wanted = Some(Instant::now());
        if c.setup != setup {
            c.setup = setup.clone();
            c.gen += 1;
            c.status.clear();
            c.msgs.clear();
        }
        let mut start = vec![];
        if !setup.0.is_empty() && !c.running.contains(&"twitch") {
            start.push("twitch");
        }
        if !setup.1.is_empty() && !c.running.contains(&"youtube") {
            start.push("youtube");
        }
        c.running.extend(start.iter().copied());
        start
    });
    let gen = with(|c| c.gen);
    for src in start {
        let s = setup.clone();
        std::thread::spawn(move || {
            if src == "twitch" {
                twitch(&s.0, gen);
            } else {
                youtube(&s.1, &s.2, gen);
            }
            with(|c| c.running.retain(|x| *x != src));
        });
    }
    with(|c| {
        let mut msgs: Vec<Value> = c.msgs.iter().filter(|m| m["id"].as_u64().unwrap_or(0) > after).cloned().collect();
        if after == 0 && msgs.len() > 50 {
            msgs.drain(..msgs.len() - 50);
        }
        let mut st = serde_json::Map::new();
        if !c.setup.0.is_empty() {
            st.insert("twitch".into(), c.status.get("twitch").map_or(json!([false, crate::tr!("연결 중", "Connecting")]), |s| json!([s.0, s.1])));
        }
        if !c.setup.1.is_empty() {
            st.insert("youtube".into(), c.status.get("youtube").map_or(json!([false, crate::tr!("연결 중", "Connecting")]), |s| json!([s.0, s.1])));
        }
        json!({"ok": true, "msgs": msgs, "status": st})
    })
}

// ---------------------------------------------------------------- Twitch

/// "name", "#name" or "https://www.twitch.tv/name" -> "name"
fn twitch_channel(s: &str) -> String {
    let s = s.trim().trim_end_matches('/');
    let s = s.rsplit('/').next().unwrap_or(s).trim_start_matches('#');
    s.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '_').collect::<String>().to_lowercase()
}

fn twitch(chan: &str, gen: u64) {
    while alive(gen) {
        match twitch_once(chan, gen) {
            Ok(()) => return,
            Err(e) => {
                status("twitch", false, e);
                if !wait(5, gen) {
                    return;
                }
            }
        }
    }
}

/// One connection, until it drops (Err) or is no longer wanted (Ok).
fn twitch_once(chan: &str, gen: u64) -> Result<(), String> {
    let lost = || crate::tr!("트위치 연결이 끊겼어요", "Lost the Twitch connection");
    let addr = "irc.chat.twitch.tv:6667".to_socket_addrs().map_err(|_| lost())?.next().ok_or_else(lost)?;
    let mut sock = TcpStream::connect_timeout(&addr, Duration::from_secs(8)).map_err(|_| crate::tr!("트위치에 연결할 수 없어요", "Can't reach Twitch"))?;
    sock.set_read_timeout(Some(Duration::from_secs(1))).ok();
    // a "justinfan" nick reads chat without an account
    let nick = format!("justinfan{}", 10000 + std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.subsec_nanos()) % 80000);
    write!(sock, "CAP REQ :twitch.tv/tags\r\nPASS SCHMOOPIIE\r\nNICK {nick}\r\nJOIN #{chan}\r\n").map_err(|_| lost())?;
    let mut reader = BufReader::new(sock.try_clone().map_err(|_| lost())?);
    let mut line = String::new();
    let mut last = Instant::now();
    loop {
        if !alive(gen) {
            let _ = sock.write_all(b"QUIT\r\n");
            return Ok(());
        }
        match reader.read_line(&mut line) {
            Ok(0) => return Err(lost()),
            Ok(_) => {}
            Err(e) if matches!(e.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) => {
                // Twitch pings every few minutes; nothing for 6 means the line is dead
                if last.elapsed() > Duration::from_secs(360) {
                    return Err(lost());
                }
                continue; // a part of a line stays in `line`
            }
            Err(_) => return Err(lost()),
        }
        last = Instant::now();
        let l = line.trim_end().to_string();
        line.clear();
        if l.starts_with("PING") {
            sock.write_all(b"PONG :tmi.twitch.tv\r\n").map_err(|_| lost())?;
            continue;
        }
        if l.contains(" RECONNECT") {
            return Err(lost());
        }
        if l.contains(&format!(" JOIN #{chan}")) || l.contains(" 366 ") {
            status("twitch", true, format!("#{chan}"));
            continue;
        }
        if let Some(m) = twitch_message(&l) {
            push("twitch", m);
        }
    }
}

/// "@tags :nick!nick@host PRIVMSG #chan :text" -> {name, color, text, role}
fn twitch_message(l: &str) -> Option<Value> {
    let (tags, rest) = match l.strip_prefix('@') {
        Some(r) => r.split_once(' ')?,
        None => ("", l),
    };
    let rest = rest.strip_prefix(':')?;
    let (prefix, rest) = rest.split_once(' ')?;
    let rest = rest.strip_prefix("PRIVMSG ")?;
    let (_, text) = rest.split_once(" :")?;
    let tag = |k: &str| {
        tags.split(';').find_map(|t| t.strip_prefix(k).and_then(|v| v.strip_prefix('=')))
            .map(|v| v.replace("\\s", " ").replace("\\:", ";").replace("\\\\", "\\"))
            .unwrap_or_default()
    };
    let mut name = tag("display-name");
    if name.is_empty() {
        name = prefix.split('!').next().unwrap_or("").to_string();
    }
    let badges = tag("badges");
    let role = if badges.contains("broadcaster/") { "owner" } else if badges.contains("moderator/") { "mod" } else { "" };
    // "/me" messages come wrapped in \x01ACTION ... \x01
    let text = text.strip_prefix("\u{1}ACTION ").map(|t| t.trim_end_matches('\u{1}')).unwrap_or(text);
    Some(json!({"name": name, "color": tag("color"), "text": text, "role": role}))
}

// ---------------------------------------------------------------- YouTube

/// YouTube chat is read the way youtube.com's own chat window reads it (no key, no quota). If that
/// stops working (YouTube changed its page) and the user has an API key, the official API is used.
fn youtube(target: &str, key: &str, gen: u64) {
    while alive(gen) {
        let video = match video_id(target) {
            Ok(v) => v,
            Err(e) => {
                status("youtube", false, e);
                if !wait(60, gen) {
                    return;
                }
                continue;
            }
        };
        let r = match web_chat(target, &video, gen) {
            Err(Broken(e)) if !key.is_empty() => {
                crate::log!("youtube web chat failed ({e}); using the API key");
                match live_chat_id(&video, key) {
                    Ok(Some(chat)) => youtube_chat(&chat, key, gen),
                    Ok(None) => Err((crate::tr!("지금 방송 중이 아니에요", "Not live right now"), 60)),
                    Err(e) => Err((e, 60)),
                }
            }
            Err(Broken(e)) => {
                crate::log!("youtube web chat failed: {e}");
                Err((crate::tr!("유튜브 채팅을 읽을 수 없어요 (업데이트가 필요하거나, API 키를 넣으면 돼요)", "Can't read YouTube chat (needs an update, or add an API key)"), 600))
            }
            Err(Soft(e, pause)) => Err((e, pause)),
            Ok(()) => Ok(()),
        };
        if let Err((e, pause)) = r {
            status("youtube", false, e);
            if !wait(pause, gen) {
                return;
            }
        }
    }
}

/// Why the web chat stopped: Soft (not live, network) waits and tries again; Broken (the page is not
/// what we expect) may need the API instead.
enum WebErr {
    Soft(String, u64),
    Broken(String),
}
use WebErr::{Broken, Soft};

const BROWSER: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

fn web_headers() -> Vec<(String, String)> {
    vec![
        ("User-Agent".into(), BROWSER.into()),
        ("Accept-Language".into(), "en".into()),
        // SOCS: skip the cookie-consent page some countries get first
        ("Cookie".into(), "SOCS=CAI".into()),
    ]
}

/// The first JSON object after `marker` in a page.
fn json_after(html: &str, marker: &str) -> Option<Value> {
    let i = html.find(marker)? + marker.len();
    let j = i + html[i..].find('{')?;
    serde_json::Deserializer::from_str(&html[j..]).into_iter::<Value>().next()?.ok()
}

/// The next continuation token and how long YouTube asks us to wait before using it.
fn next_cont(conts: &Value) -> Option<(String, u64)> {
    for c in conts.as_array()? {
        for k in ["invalidationContinuationData", "timedContinuationData", "reloadContinuationData"] {
            if let Some(t) = c[k]["continuation"].as_str() {
                return Some((t.to_string(), c[k]["timeoutMs"].as_u64().unwrap_or(3000)));
            }
        }
    }
    None
}

/// Text runs with emoji: standard emoji as themselves, channel emoji as their :shortcut:.
fn runs(v: &Value) -> String {
    let mut out = String::new();
    for r in v["runs"].as_array().into_iter().flatten() {
        if let Some(t) = r["text"].as_str() {
            out += t;
        } else if r["emoji"]["isCustomEmoji"].as_bool() == Some(true) {
            out += r["emoji"]["shortcuts"][0].as_str().unwrap_or("");
        } else {
            out += r["emoji"]["emojiId"].as_str().unwrap_or("");
        }
    }
    if out.is_empty() {
        out = v["simpleText"].as_str().unwrap_or("").to_string();
    }
    out
}

/// One chat action -> a message for the tablet (chat lines, Super Chats, stickers, new members).
fn web_message(a: &Value) -> Option<Value> {
    let item = a["addChatItemAction"]["item"].as_object()?;
    let (kind, r) = item.iter().next()?;
    let (text, paid) = match kind.as_str() {
        "liveChatTextMessageRenderer" => (runs(&r["message"]), String::new()),
        "liveChatPaidMessageRenderer" => (runs(&r["message"]), r["purchaseAmountText"]["simpleText"].as_str().unwrap_or("").to_string()),
        "liveChatPaidStickerRenderer" => (String::new(), r["purchaseAmountText"]["simpleText"].as_str().unwrap_or("").to_string()),
        "liveChatMembershipItemRenderer" => {
            let t = runs(&r["headerSubtext"]);
            (if t.is_empty() { runs(&r["message"]) } else { t }, String::new())
        }
        _ => return None,
    };
    if text.is_empty() && paid.is_empty() {
        return None;
    }
    let mut role = "";
    for b in r["authorBadges"].as_array().into_iter().flatten() {
        match b["liveChatAuthorBadgeRenderer"]["icon"]["iconType"].as_str() {
            Some("OWNER") => role = "owner",
            Some("MODERATOR") if role.is_empty() => role = "mod",
            _ => {}
        }
    }
    Some(json!({"name": r["authorName"]["simpleText"].as_str().unwrap_or(""), "text": text, "role": role, "paid": paid}))
}

/// Reads a stream's chat through the page youtube.com shows in its chat popout.
/// When `target` is a channel, its live stream is looked up again every minute: YouTube keeps an
/// ended stream's chat open for a long time, so without that a new stream would never be picked up.
fn web_chat(target: &str, video: &str, gen: u64) -> Result<(), WebErr> {
    let page = crate::net::request("GET", &format!("https://www.youtube.com/live_chat?is_popout=1&v={video}"), &web_headers(), None, 15)
        .map_err(|e| Soft(e, 30))?;
    if page.status != 200 {
        return Err(Soft(crate::tr!("유튜브가 {}(으)로 답했어요", "YouTube answered {}", page.status), 60));
    }
    let html = String::from_utf8_lossy(&page.body);
    let version = html.split("\"INNERTUBE_CLIENT_VERSION\":\"").nth(1).and_then(|s| s.split('"').next()).unwrap_or("2.20250101.00.00").to_string();
    let data = json_after(&html, "ytInitialData").ok_or_else(|| Broken("no ytInitialData".into()))?;
    let chat = &data["contents"]["liveChatRenderer"];
    if chat.is_null() {
        // a page without a chat: the stream is over, not started, or has chat turned off
        return Err(Soft(crate::tr!("지금 방송 중이 아니거나 채팅이 꺼져 있어요", "Not live, or the chat is off"), 60));
    }
    let (mut cont, mut wait_ms) = next_cont(&chat["continuations"]).ok_or_else(|| Broken("no continuation".into()))?;
    status("youtube", true, crate::tr!("연결됨", "Connected"));
    // the page holds the recent past: show only its end
    let first: Vec<Value> = chat["actions"].as_array().into_iter().flatten().filter_map(web_message).collect();
    for m in first.iter().skip(first.len().saturating_sub(20)) {
        push("youtube", m.clone());
    }
    let mut headers = web_headers();
    headers.push(("Content-Type".into(), "application/json".into()));
    headers.push(("X-Youtube-Client-Name".into(), "1".into()));
    headers.push(("X-Youtube-Client-Version".into(), version.clone()));
    let mut fails = 0;
    let channel = fixed_video(target).is_none();
    let mut checked = Instant::now();
    let mut gone = 0; // checks in a row that found the channel not live
    loop {
        if channel && checked.elapsed() >= Duration::from_secs(60) {
            checked = Instant::now();
            match channel_live(target) {
                Ok(Some(now)) if now != video => {
                    crate::log!("youtube: the channel is live on another stream now; switching");
                    return Err(Soft(crate::tr!("새 방송으로 옮기는 중", "Moving to the new stream"), 0));
                }
                // twice in a row, so one odd answer from YouTube does not drop a working chat
                Ok(None) => {
                    gone += 1;
                    if gone >= 2 {
                        return Err(Soft(crate::tr!("방송이 끝났어요", "The stream ended"), 30));
                    }
                }
                _ => gone = 0, // the same stream, or the check failed: keep reading
            }
        }
        // YouTube says how long to wait; kept between 1.5 and 10 seconds
        if !wait_ms_alive(wait_ms.clamp(1500, 10000), gen) {
            return Ok(());
        }
        let body = json!({"context": {"client": {"clientName": "WEB", "clientVersion": version}}, "continuation": cont}).to_string();
        let r = crate::net::request("POST", "https://www.youtube.com/youtubei/v1/live_chat/get_live_chat?prettyPrint=false", &headers, Some(body.as_bytes()), 15);
        let v: Value = match r {
            Ok(r) if r.status == 200 => serde_json::from_slice(&r.body).unwrap_or(Value::Null),
            Ok(r) => {
                fails += 1;
                if fails >= 3 {
                    return Err(Broken(format!("get_live_chat answered {}", r.status)));
                }
                wait_ms = 5000;
                continue;
            }
            Err(e) => {
                fails += 1;
                if fails >= 5 {
                    return Err(Soft(e, 30));
                }
                wait_ms = 5000;
                continue;
            }
        };
        let live = &v["continuationContents"]["liveChatContinuation"];
        let Some((c, ms)) = next_cont(&live["continuations"]) else {
            // no next part: the chat has ended
            return Err(Soft(crate::tr!("방송이 끝났어요", "The stream ended"), 60));
        };
        fails = 0;
        cont = c;
        wait_ms = ms;
        for a in live["actions"].as_array().into_iter().flatten() {
            if let Some(m) = web_message(a) {
                push("youtube", m);
            }
        }
    }
}

fn wait_ms_alive(ms: u64, gen: u64) -> bool {
    let end = Instant::now() + Duration::from_millis(ms);
    while Instant::now() < end {
        if !alive(gen) {
            return false;
        }
        std::thread::sleep(Duration::from_millis(250));
    }
    alive(gen)
}

fn is_video_id(s: &str) -> bool {
    s.len() == 11 && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

/// A video id, a watch/live/youtu.be address, or a channel (@handle, UC... id, channel address):
/// for a channel, the stream that is live on it now.
fn video_id(target: &str) -> Result<String, String> {
    if let Some(id) = fixed_video(target) {
        return Ok(id);
    }
    channel_live(target)?.ok_or_else(|| crate::tr!("지금 방송 중이 아니에요", "Not live right now"))
}

/// The one stream a video id or video address names; None for a channel.
fn fixed_video(target: &str) -> Option<String> {
    let t = target.trim().trim_end_matches('/');
    if is_video_id(t) {
        return Some(t.to_string());
    }
    for mark in ["v=", "youtu.be/", "/live/", "/shorts/"] {
        if let Some(i) = t.find(mark) {
            let id: String = t[i + mark.len()..].chars().take(11).collect();
            if is_video_id(&id) {
                return Some(id);
            }
        }
    }
    None
}

/// The stream live on a channel now (None: not live). Err: no such channel, or no answer.
fn channel_live(target: &str) -> Result<Option<String>, String> {
    let t = target.trim().trim_end_matches('/');
    let page = if t.starts_with("http") {
        // only YouTube itself is asked
        let host = t.split("://").nth(1).unwrap_or("").split(['/', '?', '#', '\\']).next().unwrap_or("").to_ascii_lowercase();
        if !["youtube.com", "www.youtube.com", "m.youtube.com"].contains(&host.as_str()) {
            return Err(crate::tr!("그런 유튜브 채널이 없어요", "No such YouTube channel"));
        }
        format!("{t}/live")
    } else if t.starts_with('@') {
        format!("https://www.youtube.com/{t}/live")
    } else if t.starts_with("UC") && t.len() == 24 {
        format!("https://www.youtube.com/channel/{t}/live")
    } else {
        format!("https://www.youtube.com/@{t}/live")
    };
    let r = crate::net::request("GET", &page, &web_headers(), None, 15)?;
    if r.status == 404 {
        return Err(crate::tr!("그런 유튜브 채널이 없어요", "No such YouTube channel"));
    }
    let html = String::from_utf8_lossy(&r.body);
    let canon = html.split("<link rel=\"canonical\" href=\"").nth(1).and_then(|s| s.split('"').next()).unwrap_or("");
    Ok(canon.split("watch?v=").nth(1).map(|s| s.chars().take(11).collect::<String>()).filter(|id| is_video_id(id)))
}

fn api(path: &str, key: &str) -> Result<Value, (String, u64)> {
    let headers = [("X-Goog-Api-Key".to_string(), key.to_string())];
    let r = crate::net::request("GET", &format!("https://www.googleapis.com/youtube/v3/{path}"), &headers, None, 15).map_err(|e| (e, 30))?;
    let v: Value = serde_json::from_slice(&r.body).unwrap_or(Value::Null);
    if r.status == 200 {
        return Ok(v);
    }
    let reason = v["error"]["errors"][0]["reason"].as_str().unwrap_or("").to_string();
    let detail = v["error"]["details"][0]["reason"].as_str().unwrap_or("");
    Err(match (reason.as_str(), detail) {
        ("quotaExceeded", _) | ("rateLimitExceeded", _) => (crate::tr!("오늘 유튜브 API 사용량을 다 썼어요 (내일 다시 돼요)", "Today's YouTube API quota is used up (back tomorrow)"), 1800),
        (_, "API_KEY_INVALID") | ("keyInvalid", _) => (crate::tr!("유튜브 API 키가 맞지 않아요", "The YouTube API key is not valid"), 300),
        ("liveChatEnded", _) | ("liveChatNotFound", _) | ("liveChatDisabled", _) => (crate::tr!("채팅이 끝났거나 꺼져 있어요", "The chat ended or is turned off"), 60),
        ("accessNotConfigured", _) | (_, "SERVICE_DISABLED") => (crate::tr!("구글 클라우드에서 YouTube Data API v3를 켜야 해요", "Turn on YouTube Data API v3 in Google Cloud"), 300),
        _ => (crate::tr!("유튜브가 {}(으)로 답했어요 {}", "YouTube answered {} {}", r.status, reason), 60),
    })
}

fn live_chat_id(video: &str, key: &str) -> Result<Option<String>, String> {
    let v = api(&format!("videos?part=liveStreamingDetails&id={video}"), key).map_err(|e| e.0)?;
    Ok(v["items"][0]["liveStreamingDetails"]["activeLiveChatId"].as_str().map(String::from))
}

fn enc(s: &str) -> String {
    s.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

/// Reads the chat until it ends (Err with how long to wait) or nobody looks (Ok).
fn youtube_chat(chat: &str, key: &str, gen: u64) -> Result<(), (String, u64)> {
    let mut token: Option<String> = None;
    let mut first = true;
    status("youtube", true, crate::tr!("연결됨", "Connected"));
    while alive(gen) {
        let mut path = format!("liveChat/messages?liveChatId={}&part=snippet,authorDetails&maxResults=200", enc(chat));
        if let Some(t) = &token {
            path += &format!("&pageToken={}", enc(t));
        }
        let v = api(&path, key)?;
        let items = v["items"].as_array().cloned().unwrap_or_default();
        // the first answer is the recent past: show only its end
        let skip = if first { items.len().saturating_sub(20) } else { 0 };
        for it in items.iter().skip(skip) {
            let sn = &it["snippet"];
            let au = &it["authorDetails"];
            let text = sn["displayMessage"].as_str().unwrap_or("");
            let paid = sn["superChatDetails"]["amountDisplayString"].as_str()
                .or_else(|| sn["superStickerDetails"]["amountDisplayString"].as_str()).unwrap_or("");
            if text.is_empty() && paid.is_empty() {
                continue;
            }
            let role = if au["isChatOwner"].as_bool() == Some(true) { "owner" } else if au["isChatModerator"].as_bool() == Some(true) { "mod" } else { "" };
            push("youtube", json!({"name": au["displayName"].as_str().unwrap_or(""), "text": text, "role": role, "paid": paid}));
        }
        first = false;
        if v["offlineAt"].is_string() {
            return Err((crate::tr!("방송이 끝났어요", "The stream ended"), 60));
        }
        token = v["nextPageToken"].as_str().map(String::from);
        // at least 8 s apart: each read costs quota (10,000 units a day by default)
        let ms = v["pollingIntervalMillis"].as_u64().unwrap_or(8000).max(8000);
        if !wait(ms.div_ceil(1000), gen) {
            return Ok(());
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn web_parts() {
        let a = json!({"addChatItemAction": {"item": {"liveChatTextMessageRenderer": {
            "authorName": {"simpleText": "Ann"}, "message": {"runs": [{"text": "hi "}, {"emoji": {"emojiId": "\u{1F600}"}}, {"emoji": {"isCustomEmoji": true, "shortcuts": [":wave:"]}}]},
            "authorBadges": [{"liveChatAuthorBadgeRenderer": {"icon": {"iconType": "MODERATOR"}}}]}}}});
        let m = web_message(&a).unwrap();
        assert_eq!(m["text"], "hi \u{1F600}:wave:");
        assert_eq!(m["role"], "mod");
        let p = json!({"addChatItemAction": {"item": {"liveChatPaidMessageRenderer": {"authorName": {"simpleText": "B"}, "purchaseAmountText": {"simpleText": "₩5,000"}}}}});
        assert_eq!(web_message(&p).unwrap()["paid"], "₩5,000");
        assert_eq!(next_cont(&json!([{"timedContinuationData": {"continuation": "X", "timeoutMs": 4000}}])), Some(("X".into(), 4000)));
        assert!(json_after("var ytInitialData = {\"a\": {\"b\": 1}};</script>", "ytInitialData").is_some());
    }

    #[test]
    fn parses() {
        assert_eq!(twitch_channel("https://www.twitch.tv/Some_One/"), "some_one");
        assert_eq!(twitch_channel("#abc"), "abc");
        let m = twitch_message("@badges=moderator/1;color=#FF0000;display-name=Foo\\sBar :foo!foo@foo.tmi.twitch.tv PRIVMSG #c :hi there").unwrap();
        assert_eq!(m["name"], "Foo Bar");
        assert_eq!(m["role"], "mod");
        assert_eq!(m["text"], "hi there");
        assert!(twitch_message(":tmi.twitch.tv 001 justinfan1 :Welcome").is_none());
        assert_eq!(video_id("https://www.youtube.com/watch?v=jfKfPfyJRdk&t=1").unwrap(), "jfKfPfyJRdk");
        assert_eq!(video_id("https://youtu.be/jfKfPfyJRdk").unwrap(), "jfKfPfyJRdk");
    }
}

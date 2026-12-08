//! Now playing: the Windows media session (what Spotify / browsers show in the volume flyout),
//! plus the browser-tab shortcuts for video (speed, fullscreen, close).

use crate::input::{self, Hwnd};
use crate::util::{self, round2, OrMsg, Res};
use serde_json::{json, Value};
use std::sync::{LazyLock, Mutex};
use std::thread;
use std::time::Duration;
use windows::Media::Control::{
    GlobalSystemMediaTransportControlsSession as Session,
    GlobalSystemMediaTransportControlsSessionManager as Manager,
    GlobalSystemMediaTransportControlsSessionMediaProperties as Props,
    GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
};
use windows::Media::MediaPlaybackAutoRepeatMode as Repeat;
use windows::Storage::Streams::DataReader;

const PREFER: &str = "spotify";
const APP_NAMES: [(&str, &str); 7] = [
    ("spotify", "Spotify"), ("brave", "Brave"), ("chrome", "Chrome"), ("msedge", "Edge"),
    ("firefox", "Firefox"), ("potplayer", "PotPlayer"), ("whale", "Whale"),
];
const BROWSERS: [&str; 6] = ["brave", "chrome", "msedge", "firefox", "whale", "opera"];
const BROWSER_EXE: [(&str, &str); 5] = [
    ("Brave", "brave.exe"), ("Chrome", "chrome.exe"), ("Edge", "msedge.exe"), ("Whale", "whale.exe"),
    ("Firefox", "firefox.exe"),
];
pub const MEDIA_CMDS: [&str; 9] = ["playpause", "next", "prev", "seek", "back10", "fwd10", "shuffle", "repeat", "stop"];

struct Inner {
    mgr: Option<Manager>,
    last_id: String,
    art_key: (String, String, String),
    art_tries: u32,
}

pub struct Media {
    inner: Mutex<Inner>,
    state: Mutex<Value>,
    /// (id, bytes, content type) of the current cover
    pub art: Mutex<(String, Vec<u8>, String)>,
}

pub static MEDIA: LazyLock<Media> = LazyLock::new(|| Media {
    inner: Mutex::new(Inner { mgr: None, last_id: String::new(), art_key: Default::default(), art_tries: 0 }),
    state: Mutex::new(json!({"ok": false, "error": "…"})),
    art: Mutex::new((String::new(), vec![], "image/png".into())),
});

fn sid(s: &Session) -> String {
    s.SourceAppUserModelId().map(|h| h.to_string()).unwrap_or_default()
}

fn playing(s: &Session) -> bool {
    s.GetPlaybackInfo().and_then(|i| i.PlaybackStatus()).map(|p| p == Status::Playing).unwrap_or(false)
}

impl Media {
    pub fn start(&'static self) {
        thread::spawn(move || {
            util::com_init();
            loop {
                util::wait_awake();
                if let Err(e) = self.refresh() {
                    self.inner.lock().unwrap().mgr = None;
                    *self.state.lock().unwrap() = json!({"ok": false, "error": e});
                }
                thread::sleep(Duration::from_secs(1));
                if !util::tablet_awake() {
                    // Asleep: let the session manager go; refresh() makes a new one on waking.
                    self.inner.lock().unwrap().mgr = None;
                }
            }
        });
    }

    pub fn snapshot(&self) -> Value {
        self.state.lock().unwrap().clone()
    }

    /// Whatever is playing now, else whatever played last, else Spotify. Sticking to the last
    /// playing app means pausing a YouTube video keeps showing that video.
    fn session(&self) -> Res<Option<Session>> {
        let mut inner = self.inner.lock().unwrap();
        if inner.mgr.is_none() {
            inner.mgr = Some(Manager::RequestAsync().msg()?.join().msg()?);
        }
        let mgr = inner.mgr.clone().unwrap();
        let sessions: Vec<Session> = mgr.GetSessions().msg()?.into_iter().collect();
        if sessions.is_empty() {
            return Ok(None);
        }
        let current = mgr.GetCurrentSession().ok().map(|s| sid(&s));
        let now: Vec<&Session> = sessions.iter().filter(|s| playing(s)).collect();
        if !now.is_empty() {
            let pick = now
                .iter()
                .find(|s| current.as_deref() == Some(sid(s).as_str()))
                .or_else(|| now.iter().find(|s| sid(s) == inner.last_id))
                .or_else(|| now.iter().find(|s| sid(s).to_lowercase().contains(PREFER)))
                .unwrap_or(&now[0]);
            inner.last_id = sid(pick);
            return Ok(Some((*pick).clone()));
        }
        if let Some(s) = sessions.iter().find(|s| sid(s) == inner.last_id) {
            return Ok(Some(s.clone()));
        }
        if let Some(s) = sessions.iter().find(|s| sid(s).to_lowercase().contains(PREFER)) {
            return Ok(Some(s.clone()));
        }
        Ok(Some(mgr.GetCurrentSession().unwrap_or_else(|_| sessions[0].clone())))
    }

    fn read_art(props: &Props) -> Option<(Vec<u8>, String)> {
        let thumb = props.Thumbnail().ok()?;
        let stream = thumb.OpenReadAsync().ok()?.join().ok()?;
        let size = stream.Size().ok()? as u32;
        if size == 0 {
            return None;
        }
        let ctype = stream.ContentType().map(|h| h.to_string()).unwrap_or_default();
        let reader = DataReader::CreateDataReader(&stream).ok()?;
        reader.LoadAsync(size).ok()?.join().ok()?;
        let mut buf = vec![0u8; size as usize];
        reader.ReadBytes(&mut buf).ok()?;
        Some((buf, if ctype.is_empty() { "image/png".into() } else { ctype }))
    }

    fn refresh(&self) -> Res<()> {
        let Some(s) = self.session()? else {
            *self.state.lock().unwrap() = json!({"ok": true, "active": false});
            return Ok(());
        };
        let props = s.TryGetMediaPropertiesAsync().msg()?.join().msg()?;
        let info = s.GetPlaybackInfo().msg()?;
        let is_playing = info.PlaybackStatus().msg()? == Status::Playing;
        // Playback speed, when the app reports it (browsers pass on the video's playbackRate).
        let rate = info.PlaybackRate().ok().and_then(|r| r.Value().ok()).filter(|r| *r > 0.0);
        // What the app accepts, so the iPad shows only buttons that work (Spotify: shuffle/repeat).
        let ctl = info.Controls().msg()?;
        let shuffle = if ctl.IsShuffleEnabled().unwrap_or(false) {
            json!(info.IsShuffleActive().and_then(|r| r.Value()).unwrap_or(false))
        } else {
            Value::Null
        };
        let repeat = if ctl.IsRepeatEnabled().unwrap_or(false) {
            let mode = info.AutoRepeatMode().and_then(|r| r.Value()).unwrap_or(Repeat::None);
            json!(match mode {
                Repeat::List => "list",
                Repeat::Track => "track",
                _ => "none",
            })
        } else {
            Value::Null
        };
        let tl = s.GetTimelineProperties().msg()?;
        let ticks = |t: windows::Foundation::TimeSpan| t.Duration as f64 / 10_000_000.0;
        let duration = (ticks(tl.EndTime().msg()?) - ticks(tl.StartTime().msg()?)).max(0.0);
        let mut position = ticks(tl.Position().msg()?);
        if is_playing {
            if let Ok(t) = tl.LastUpdatedTime() {
                let elapsed = util::now_secs() as f64 - util::winrt_unix(t.UniversalTime);
                if elapsed > 0.0 && elapsed < 3600.0 {
                    position += elapsed * rate.unwrap_or(1.0);
                }
            }
        }
        if duration > 0.0 {
            position = position.clamp(0.0, duration);
        }

        let title = props.Title().map(|h| h.to_string()).unwrap_or_default();
        let artist = props.Artist().map(|h| h.to_string()).unwrap_or_default();
        let album = props.AlbumTitle().map(|h| h.to_string()).unwrap_or_default();

        // Apps often swap the cover a moment after the title, so re-read it for a few ticks.
        let read = {
            let mut inner = self.inner.lock().unwrap();
            let key = (title.clone(), artist.clone(), album.clone());
            if key != inner.art_key {
                inner.art_key = key;
                inner.art_tries = 0;
            }
            inner.art_tries += 1;
            (inner.art_tries <= 3).then_some(inner.art_tries)
        };
        if let Some(tries) = read {
            match Self::read_art(&props) {
                Some((data, ctype)) => {
                    let id = util::md5_hex(&data)[..12].to_string();
                    let mut art = self.art.lock().unwrap();
                    if art.0 != id {
                        *art = (id, data, ctype);
                    }
                }
                None if tries == 1 => *self.art.lock().unwrap() = (String::new(), vec![], "image/png".into()),
                None => {}
            }
        }

        let raw_id = sid(&s);
        let app_id = raw_id.to_lowercase();
        let app = APP_NAMES
            .iter()
            .find(|(k, _)| app_id.contains(k))
            .map(|(_, v)| v.to_string())
            .unwrap_or_else(|| raw_id.split('!').next().unwrap_or("").replace(".exe", ""));
        let browser = BROWSERS.iter().any(|k| app_id.contains(k));
        let fullscreen = browser && media_window(&app, &title).map(input::is_fullscreen).unwrap_or(false);
        let art_id = self.art.lock().unwrap().0.clone();
        *self.state.lock().unwrap() = json!({
            "ok": true, "active": true, "app": app, "title": title, "artist": artist, "album": album,
            "browser": browser, "fullscreen": fullscreen, "playing": is_playing,
            "position": round2(position), "duration": round2(duration), "art": art_id,
            "shuffle": shuffle, "repeat": repeat, "can_stop": ctl.IsStopEnabled().unwrap_or(false),
            "rate": rate.map(round2),
        });
        Ok(())
    }

    pub fn command(&self, cmd: &str, value: Option<&Value>) -> Res<()> {
        if cmd == "ontop" {
            return video_ontop().map(|_| ());
        }
        // Browsers often report a stale position (players inside iframes, the site's own seek
        // bar), so "position + 10 s" can land minutes back. Let the player skip by itself.
        // But pressing keys there means taking the focus for a moment, and a full-screen game in
        // front (StarCraft II) takes it straight back and gets the arrow keys: then seek through
        // the media session instead and leave the windows alone.
        if (cmd == "back10" || cmd == "fwd10") && self.snapshot()["browser"].as_bool() == Some(true) && !game_in_front() {
            return browser_skip(cmd == "fwd10");
        }
        let s = self.session()?.ok_or_else(|| crate::tr!("재생 중인 음악 앱이 없어요", "No media app is playing"))?;
        let ok = match cmd {
            "playpause" => s.TryTogglePlayPauseAsync().msg()?.join().msg()?,
            "next" => s.TrySkipNextAsync().msg()?.join().msg()?,
            "prev" => s.TrySkipPreviousAsync().msg()?.join().msg()?,
            "stop" => s.TryStopAsync().msg()?.join().msg()?,
            "shuffle" | "repeat" => {
                let before = mode_of(&s, cmd);
                let ok = if cmd == "shuffle" {
                    s.TryChangeShuffleActiveAsync(before != "on").msg()?.join().msg()?
                } else {
                    let next = match before.as_str() {
                        "none" => Repeat::List,
                        "list" => Repeat::Track,
                        _ => Repeat::None,
                    };
                    s.TryChangeAutoRepeatModeAsync(next).msg()?.join().msg()?
                };
                // Spotify says yes to these requests and then ignores them: press its own keys instead.
                let spotify = s.SourceAppUserModelId().map(|id| id.to_string().to_lowercase().contains("spotify")).unwrap_or(false);
                if spotify {
                    thread::sleep(Duration::from_millis(900));
                    if mode_of(&s, cmd) == before {
                        spotify_key(cmd)?;
                        thread::sleep(Duration::from_millis(900));
                        // Spotify greys these out for music videos, podcasts and some single tracks
                        if mode_of(&s, cmd) == before {
                            return Err(crate::tr!("스포티파이가 바꾸지 않았어요. 지금 재생 중인 것(뮤직비디오·팟캐스트 등)은 스포티파이에서도 셔플·반복이 꺼져 있어요", "Spotify didn't change it. Spotify itself turns off shuffle and repeat for what's playing (music videos, podcasts…)"));
                        }
                    }
                    true
                } else {
                    ok
                }
            }
            "seek" | "back10" | "fwd10" => {
                let target = if cmd == "seek" {
                    util::num(value).ok_or_else(|| crate::tr!("value가 없어요", "value is missing"))?
                } else {
                    self.refresh()?;
                    let st = self.snapshot();
                    let pos = st["position"].as_f64().unwrap_or(0.0) + if cmd == "back10" { -10.0 } else { 10.0 };
                    let dur = st["duration"].as_f64().unwrap_or(0.0);
                    if dur > 1.0 { pos.clamp(0.0, dur - 1.0) } else { pos.max(0.0) }
                };
                s.TryChangePlaybackPositionAsync((target * 10_000_000.0) as i64).msg()?.join().msg()?
            }
            other => return Err(format!("unknown media cmd: {other}")),
        };
        if !ok {
            return Err(crate::tr!("음악 앱이 명령을 받지 않았어요", "The media app ignored the command"));
        }
        thread::sleep(Duration::from_millis(300));
        self.refresh()
    }
}

// ---------------------------------------------------------------- browser tab

/// The browser window showing the tab that plays. A browser window's title is the title of
/// its front tab, so match it against the media title.
pub fn media_window(app: &str, title: &str) -> Res<Hwnd> {
    let exe = BROWSER_EXE.iter().find(|(a, _)| *a == app).map(|(_, e)| *e).ok_or_else(|| crate::tr!("지금 미디어가 브라우저에서 재생 중이 아니에요", "Nothing is playing in a browser"))?;
    let windows = input::list_windows(Some(exe));
    let title = title.trim();
    if let Some((w, _)) = windows.iter().find(|(_, t)| !title.is_empty() && t.contains(title)) {
        return Ok(*w);
    }
    // Netflix titles its tab just "Netflix", never with what's playing.
    if let Some((w, _)) = windows.iter().find(|(_, t)| is_netflix(t)) {
        return Ok(*w);
    }
    if windows.len() == 1 && title.is_empty() {
        return Ok(windows[0].0);
    }
    Err(crate::tr!("재생 중인 탭을 찾지 못했어요. 그 탭이 브라우저 윈도우의 맨 앞 탭이어야 해요", "Couldn't find the playing tab. It has to be the selected tab of its browser window"))
}

/// Shuffle as "on"/"off", repeat as "none"/"list"/"track".
fn mode_of(s: &Session, cmd: &str) -> String {
    let Ok(info) = s.GetPlaybackInfo() else { return String::new() };
    if cmd == "shuffle" {
        let on = info.IsShuffleActive().and_then(|r| r.Value()).unwrap_or(false);
        return if on { "on" } else { "off" }.into();
    }
    match info.AutoRepeatMode().and_then(|r| r.Value()).unwrap_or(Repeat::None) {
        Repeat::List => "list",
        Repeat::Track => "track",
        _ => "none",
    }
    .into()
}

/// Spotify's own shortcuts (Ctrl+S shuffle, Ctrl+R repeat) sent to its window, then focus goes
/// back to the window that was in front.
fn spotify_key(cmd: &str) -> Res<()> {
    let hwnd = input::list_windows(Some("spotify.exe"))
        .into_iter()
        .map(|(w, _)| w)
        .next()
        .ok_or_else(|| crate::tr!("스포티파이 윈도우가 닫혀 있어요. 윈도우를 열어 두면 셔플·반복을 바꿀 수 있어요", "Spotify's window is closed. Keep it open to change shuffle and repeat"))?;
    let previous = input::foreground();
    input::focus_window(hwnd)?;
    let r = input::send_letter_key(if cmd == "shuffle" { "ctrl+s" } else { "ctrl+r" });
    if previous != 0 && previous != hwnd {
        thread::sleep(Duration::from_millis(100));
        let _ = input::focus_window(previous);
    }
    r
}

/// Keyboard shortcuts for the playing browser tab. Speed keys are YouTube's; F (fullscreen) works on
/// YouTube and Netflix.
pub fn browser_key_combo(cmd: &str) -> Option<&'static str> {
    Some(match cmd {
        "slower" => "shift+comma",
        "faster" => "shift+period",
        "close" => "ctrl+w",
        "fullscreen" => "f",
        "exitfull" => "esc",
        "fstoggle" => "",
        _ => return None,
    })
}

/// Clicks the web player's own fullscreen button (see fullscreen.ps1).
fn player_fullscreen(hwnd: Hwnd) -> Res<()> {
    use std::os::windows::process::CommandExt;
    let out = std::process::Command::new("powershell")
        .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-File"])
        .arg(util::program("fullscreen.ps1"))
        .args(["-Hwnd", &hwnd.to_string()])
        .creation_flags(0x0800_0000) // CREATE_NO_WINDOW
        .output()
        .msg()?;
    let stdout = String::from_utf8_lossy(&out.stdout);
    let last = stdout.trim().lines().last().unwrap_or("").trim().to_string();
    if !["button", "class", "corner", "video"].contains(&last.as_str()) {
        crate::log!("fullscreen.ps1: {} {}", stdout.trim(), String::from_utf8_lossy(&out.stderr).trim());
        return Err(crate::tr!("이 사이트에서 전체화면 버튼을 찾지 못했어요", "Couldn't find a fullscreen button on this site"));
    }
    crate::log!("fullscreen via {last}");
    Ok(())
}

fn is_netflix(window_title: &str) -> bool {
    window_title.starts_with("Netflix") || window_title.starts_with("넷플릭스")
}

/// 10 s back/forward in the playing browser tab with the player's own keys: YouTube's J / L
/// (10 s), Netflix's arrow keys once (10 s a press), elsewhere the arrow keys twice (most web
/// players skip 5 s per press).
/// Focus goes back to the window that was in front.
/// A full-screen program other than a browser is in front (a game, most likely).
fn game_in_front() -> bool {
    let front = input::foreground();
    if front == 0 || !input::is_fullscreen(front) {
        return false;
    }
    let exe = input::process_name(front).to_lowercase();
    !BROWSER_EXE.iter().any(|(_, e)| e.eq_ignore_ascii_case(&exe)) && exe != "explorer.exe"
}

fn browser_skip(forward: bool) -> Res<()> {
    let st = MEDIA.snapshot();
    let hwnd = media_window(util::s(&st, "app"), util::s(&st, "title"))?;
    let previous = input::foreground();
    input::focus_window(hwnd)?;
    let window_title = input::window_title(hwnd);
    if window_title.contains(" - YouTube") {
        input::send_letter_key(if forward { "l" } else { "j" })?;
    } else {
        let presses = if is_netflix(&window_title) { 1 } else { 2 };
        input::send_hotkey(if forward { "right" } else { "left" }, presses)?;
    }
    if previous != 0 && previous != hwnd {
        thread::sleep(Duration::from_millis(100));
        let _ = input::focus_window(previous);
    }
    Ok(())
}

/// What the tablet gets: the session, plus whether the playing video's window is kept on top
/// (so the pin button can show it; Windows doesn't tell the media session about that).
pub fn tablet_snapshot() -> Value {
    let mut st = MEDIA.snapshot();
    if st["browser"].as_bool() == Some(true) {
        let on = media_window(util::s(&st, "app"), util::s(&st, "title")).map(input::is_topmost).unwrap_or(false);
        if let Some(o) = st.as_object_mut() {
            o.insert("ontop".into(), Value::Bool(on));
        }
    }
    st
}

/// "Always on top" for the browser window playing the video, wherever the user is working.
/// Returns whether it is now on top.
pub fn video_ontop() -> Res<bool> {
    let st = MEDIA.snapshot();
    if st["browser"].as_bool() != Some(true) {
        return Err(crate::tr!(
            "브라우저에서 재생 중인 영상만 항상 위로 둘 수 있어요",
            "Only a video playing in a browser can be kept on top"
        ));
    }
    let hwnd = media_window(util::s(&st, "app"), util::s(&st, "title"))?;
    input::toggle_topmost(hwnd)
}

pub fn browser_key(cmd: &str) -> Res<()> {
    let st = MEDIA.snapshot();
    let hwnd = media_window(util::s(&st, "app"), util::s(&st, "title"))?;
    let cmd = if cmd == "fstoggle" {
        if input::is_fullscreen(hwnd) { "exitfull" } else { "fullscreen" }
    } else {
        cmd
    };
    // Netflix has no keyboard shortcut for playback speed (only its on-screen menu): say so
    // instead of sending YouTube's keys to a player that ignores them.
    if (cmd == "slower" || cmd == "faster") && is_netflix(&input::window_title(hwnd)) {
        return Err(crate::tr!(
            "넷플릭스는 이 버튼으로 속도를 못 바꿔요. 넷플릭스 화면의 속도 메뉴를 써 주세요",
            "Netflix speed can't be changed from here. Use the speed menu in the Netflix player"
        ));
    }
    let previous = input::foreground();
    input::focus_window(hwnd)?;
    let combo = browser_key_combo(cmd).ok_or_else(|| crate::tr!("잘못된 명령", "Unknown command"))?;
    if cmd == "fullscreen" {
        // YouTube and Netflix both toggle fullscreen with F; other sites get their button clicked.
        let window_title = input::window_title(hwnd);
        if window_title.contains(" - YouTube") || is_netflix(&window_title) {
            input::send_letter_key(combo)?;
        } else {
            player_fullscreen(hwnd)?;
        }
    } else {
        input::send_hotkey(combo, 1)?;
    }
    // After a speed change, give focus back to whatever was in front before.
    if (cmd == "slower" || cmd == "faster") && previous != 0 && previous != hwnd {
        thread::sleep(Duration::from_millis(100));
        let _ = input::focus_window(previous);
    }
    Ok(())
}

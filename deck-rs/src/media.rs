//! Now playing: the Windows media session (what Spotify / browsers show in the volume flyout),
//! plus the browser-tab shortcuts for video (speed, fullscreen, close).

use crate::input::{self, Hwnd};
use crate::util::{self, round2, OrMsg, Res};
use serde_json::{json, Value};
use std::sync::{LazyLock, Mutex};
use std::thread;
use std::time::{Duration, Instant};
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
pub const MEDIA_CMDS: [&str; 10] = ["playpause", "next", "prev", "seek", "back10", "fwd10", "shuffle", "repeat", "stop", "like"];

struct Inner {
    mgr: Option<Manager>,
    last_id: String,
    art_key: (String, String, String),
    art_tries: u32,
    /// when Spotify's buttons were last read, and whether shuffle / repeat were switched off there
    /// Spotify, read from its window: when, shuffle off, repeat off, the song liked
    locks: (Option<Instant>, bool, bool, Option<bool>),
}

pub struct Media {
    inner: Mutex<Inner>,
    state: Mutex<Value>,
    /// (id, bytes, content type) of the current cover
    pub art: Mutex<(String, Vec<u8>, String)>,
}

pub static MEDIA: LazyLock<Media> = LazyLock::new(|| Media {
    inner: Mutex::new(Inner { mgr: None, last_id: String::new(), art_key: Default::default(), art_tries: 0, locks: (None, false, false, None) }),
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
        let win = if browser { media_window(&app, &title).ok() } else { None };
        let fullscreen = win.is_some_and(input::is_fullscreen);
        // previous / next video: when the page offers them to Windows (playlists), or YouTube's own keys
        let youtube = win.is_some_and(|w| input::window_title(w).contains(" - YouTube"));
        let can_next = ctl.IsNextEnabled().unwrap_or(false) || youtube;
        let can_prev = ctl.IsPreviousEnabled().unwrap_or(false) || youtube;
        let art_id = self.art.lock().unwrap().0.clone();
        // the app's own mixer level, which the player's volume buttons change
        let level = crate::sound::app_level(&raw_id);
        let spotify = app_id.contains("spotify");
        let (shuffle_off, repeat_off, liked) = if spotify { self.spotify_locks(&title) } else { (false, false, None) };
        // Minimized, Spotify stops telling Windows about its window (it still names the song
        // before): the heart can't be read or pressed then, so the tablet shows it dimmed
        let like_off = spotify && liked.is_none() && spotify_window().is_some_and(input::is_minimized);
        *self.state.lock().unwrap() = json!({
            "liked": liked, "like_off": like_off,
            "shuffle_off": shuffle_off, "repeat_off": repeat_off, "can_next": can_next, "can_prev": can_prev,
            "volume": level.map(|l| l.0), "muted": level.map(|l| l.1),
            "ok": true, "active": true, "app": app, "title": title, "artist": artist, "album": album,
            "browser": browser, "fullscreen": fullscreen, "playing": is_playing,
            "position": round2(position), "duration": round2(duration), "art": art_id,
            "shuffle": shuffle, "repeat": repeat, "can_stop": ctl.IsStopEnabled().unwrap_or(false),
            "rate": rate.map(round2),
        });
        Ok(())
    }

    /// Whether Spotify has shuffle / repeat switched off, and whether the song is in Liked
    /// Songs, read from its window at most every 2 s.
    fn spotify_locks(&self, title: &str) -> (bool, bool, Option<bool>) {
        let (at, sh, rp, lk) = self.inner.lock().unwrap().locks;
        if at.is_some_and(|t| t.elapsed() < Duration::from_secs(2)) {
            return (sh, rp, lk);
        }
        let (sh, rp) = uia::find()
            .map(|b| (!uia::enabled(&b.shuffle), !uia::enabled(&b.repeat)))
            .unwrap_or((false, false));
        let lk = uia::like_button(title).map(|(_, liked)| liked);
        self.inner.lock().unwrap().locks = (Some(Instant::now()), sh, rp, lk);
        (sh, rp, lk)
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
        // Previous / next video: YouTube offers them to Windows only inside a playlist; otherwise
        // its own keys (browser_step).
        if (cmd == "next" || cmd == "prev") && self.snapshot()["browser"].as_bool() == Some(true) {
            let offered = self
                .session()?
                .and_then(|s| {
                    let c = s.GetPlaybackInfo().ok()?.Controls().ok()?;
                    if cmd == "next" { c.IsNextEnabled() } else { c.IsPreviousEnabled() }.ok()
                })
                .unwrap_or(false);
            if !offered {
                return browser_step(cmd == "next");
            }
        }
        if (cmd == "back10" || cmd == "fwd10") && self.snapshot()["browser"].as_bool() == Some(true) && !game_in_front() {
            return browser_skip(cmd == "fwd10");
        }
        let s = self.session()?.ok_or_else(|| crate::tr!("재생 중인 음악 앱이 없어요", "No media app is playing"))?;
        let spotify = sid(&s).to_lowercase().contains("spotify");
        let ok = match cmd {
            "playpause" => s.TryTogglePlayPauseAsync().msg()?.join().msg()?,
            "next" => s.TrySkipNextAsync().msg()?.join().msg()?,
            "prev" => s.TrySkipPreviousAsync().msg()?.join().msg()?,
            "stop" => s.TryStopAsync().msg()?.join().msg()?,
            // Spotify says yes to the media session's requests and then ignores them: press its
            // own buttons instead, with no window brought up.
            // Spotify's heart: adds the song to Liked Songs. Once liked, Spotify's button opens a
            // playlist menu instead, so taking it out stays in Spotify.
            "like" => {
                if !spotify {
                    return Err(crate::tr!("좋아요는 스포티파이에서만 돼요", "Liking works in Spotify only"));
                }
                let title = self.snapshot()["title"].as_str().unwrap_or("").to_string();
                let (el, liked) = uia::like_button(&title).ok_or_else(|| crate::tr!("스포티파이의 좋아요 버튼을 찾지 못했어요", "Couldn't find Spotify's like button"))?;
                if liked {
                    return Err(crate::tr!("이미 좋아요 표시한 곡이에요", "Already in Liked Songs"));
                }
                uia::press(&el)?;
                thread::sleep(Duration::from_millis(400));
                self.inner.lock().unwrap().locks.0 = None;
                true
            }
            "shuffle" | "repeat" if spotify => {
                let b = uia::find().ok_or_else(|| crate::tr!("스포티파이 창을 열어 두세요", "Keep Spotify's window open"))?;
                let el = if cmd == "shuffle" { &b.shuffle } else { &b.repeat };
                if !uia::enabled(el) {
                    return Err(if cmd == "shuffle" {
                        crate::tr!("셔플이 꺼져 있어요", "Shuffle is off here")
                    } else {
                        crate::tr!("반복이 꺼져 있어요", "Repeat is off here")
                    });
                }
                uia::press(el)?;
                thread::sleep(Duration::from_millis(400));
                true
            }
            "shuffle" | "repeat" => {
                let before = mode_of(&s, cmd);
                if cmd == "shuffle" {
                    s.TryChangeShuffleActiveAsync(before != "on").msg()?.join().msg()?
                } else {
                    let next = match before.as_str() {
                        "none" => Repeat::List,
                        "list" => Repeat::Track,
                        _ => Repeat::None,
                    };
                    s.TryChangeAutoRepeatModeAsync(next).msg()?.join().msg()?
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

/// The player's volume buttons ("volup" / "voldown" / "mute"): the playing app's level in the
/// Windows mixer (what the sound sheet's strip for it sets), not the whole PC, and with no window
/// brought up. Falls back to the PC's volume keys when the app has no mixer entry.
pub fn app_volume(cmd: &str) -> Res<()> {
    util::com_init();
    let key = MEDIA.session().ok().flatten().and_then(|s| crate::sound::app_key_for(&sid(&s)));
    let r = match (key, cmd) {
        (Some(k), "mute") => crate::sound::toggle_app_mute(&k),
        (Some(k), _) => crate::sound::nudge_app(&k, if cmd == "volup" { 5.0 } else { -5.0 }),
        (None, _) => input::send_hotkey(
            match cmd {
                "volup" => "volumeup",
                "voldown" => "volumedown",
                _ => "volumemute",
            },
            1,
        ),
    };
    // so the reply carries the new level
    let _ = MEDIA.refresh();
    r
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

fn spotify_window() -> Option<Hwnd> {
    input::list_windows(Some("spotify.exe")).into_iter().map(|(w, _)| w).next()
}

/// Windows UI Automation, which reads and presses another app's controls without bringing its
/// window up. Spotify's shuffle and repeat buttons (minimized is fine), which also say when
/// Spotify has them switched off (music videos, podcasts, the autoplay after a playlist ends),
/// as its media session doesn't; and a browser's address bar.
mod uia {
    use super::*;
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_INPROC_SERVER};
    use windows::Win32::System::Variant::VARIANT;
    use windows::Win32::UI::Accessibility::*;

    pub struct Buttons {
        pub shuffle: IUIAutomationElement,
        pub repeat: IUIAutomationElement,
    }

    pub fn enabled(el: &IUIAutomationElement) -> bool {
        unsafe { el.CurrentIsEnabled() }.map(|b| b.as_bool()).unwrap_or(false)
    }

    /// A click: a check box is toggled, a button invoked (repeat then goes off -> all -> one).
    pub fn press(el: &IUIAutomationElement) -> Res<()> {
        unsafe {
            if let Ok(t) = el.GetCurrentPatternAs::<IUIAutomationTogglePattern>(UIA_TogglePatternId) {
                return t.Toggle().msg();
            }
            el.GetCurrentPatternAs::<IUIAutomationInvokePattern>(UIA_InvokePatternId).msg()?.Invoke().msg()
        }
    }

    /// The address of a browser window's front tab: its first text box is the address bar.
    pub fn address(hwnd: Hwnd) -> Option<String> {
        unsafe {
            let ua: IUIAutomation = CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER).ok()?;
            let root = ua.ElementFromHandle(HWND(hwnd as *mut _)).ok()?;
            let cond = ua.CreatePropertyCondition(UIA_ControlTypePropertyId, &VARIANT::from(UIA_EditControlTypeId.0)).ok()?;
            let edit = root.FindFirst(TreeScope_Descendants, &cond).ok()?;
            let v = edit.GetCurrentPatternAs::<IUIAutomationValuePattern>(UIA_ValuePatternId).ok()?;
            v.CurrentValue().ok().map(|s| s.to_string())
        }
    }

    /// Presses the first button in the window with one of these names. A browser starts
    /// describing its pages only once something asks, so a first try can come back empty.
    pub fn press_named(hwnd: Hwnd, names: &[&str]) -> bool {
        unsafe {
            let Ok(ua) = CoCreateInstance::<_, IUIAutomation>(&CUIAutomation, None, CLSCTX_INPROC_SERVER) else { return false };
            let Ok(root) = ua.ElementFromHandle(HWND(hwnd as *mut _)) else { return false };
            let Ok(cond) = ua.CreatePropertyCondition(UIA_ControlTypePropertyId, &VARIANT::from(UIA_ButtonControlTypeId.0)) else { return false };
            let Ok(all) = root.FindAll(TreeScope_Descendants, &cond) else { return false };
            for i in 0..all.Length().unwrap_or(0) {
                let Ok(e) = all.GetElement(i) else { continue };
                if e.CurrentName().is_ok_and(|n| names.contains(&n.to_string().as_str())) {
                    return press(&e).is_ok();
                }
            }
        }
        false
    }

    /// Spotify's heart beside the playing song, and whether the song is liked already. Found
    /// as the last button of the group holding a link named after the song; its name says
    /// which it is ("Add to Liked Songs" until liked, in Spotify's language).
    pub fn like_button(title: &str) -> Option<(IUIAutomationElement, bool)> {
        const ADD: [&str; 2] = ["좋아요 표시한 곡에 추가", "Add to Liked Songs"];
        if title.is_empty() {
            return None;
        }
        let hwnd = spotify_window()?;
        unsafe {
            let ua: IUIAutomation = CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER).ok()?;
            let root = ua.ElementFromHandle(HWND(hwnd as *mut _)).ok()?;
            let cond = ua
                .CreateAndCondition(
                    &ua.CreatePropertyCondition(UIA_ControlTypePropertyId, &VARIANT::from(UIA_HyperlinkControlTypeId.0)).ok()?,
                    &ua.CreatePropertyCondition(UIA_NamePropertyId, &VARIANT::from(windows::core::BSTR::from(title))).ok()?,
                )
                .ok()?;
            let links = root.FindAll(TreeScope_Descendants, &cond).ok()?;
            let walker = ua.ControlViewWalker().ok()?;
            let any = ua.CreateTrueCondition().ok()?;
            for i in 0..links.Length().ok()? {
                let Ok(parent) = links.GetElement(i).and_then(|l| walker.GetParentElement(&l)) else { continue };
                let Ok(kids) = parent.FindAll(TreeScope_Children, &any) else { continue };
                let kids: Vec<IUIAutomationElement> = (0..kids.Length().unwrap_or(0)).filter_map(|j| kids.GetElement(j).ok()).collect();
                let button = |e: &IUIAutomationElement| e.CurrentControlType().ok() == Some(UIA_ButtonControlTypeId);
                // the now-playing group starts with a button (open the song) and ends with the heart
                if kids.len() >= 3 && button(&kids[0]) && button(&kids[kids.len() - 1]) {
                    let heart = kids[kids.len() - 1].clone();
                    let name = heart.CurrentName().map(|n| n.to_string()).unwrap_or_default();
                    return Some((heart, !ADD.contains(&name.as_str())));
                }
            }
        }
        None
    }

    /// The player bar, found by its shape rather than its (translated) names: shuffle, then
    /// previous / play / next (buttons), then repeat (a check box), side by side under one parent
    /// (the progress bar follows them there).
    pub fn find() -> Option<Buttons> {
        let hwnd = spotify_window()?;
        unsafe {
            let ua: IUIAutomation = CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER).ok()?;
            let root = ua.ElementFromHandle(HWND(hwnd as *mut _)).ok()?;
            let boxes_cond = ua.CreatePropertyCondition(UIA_ControlTypePropertyId, &VARIANT::from(UIA_CheckBoxControlTypeId.0)).ok()?;
            let boxes = root.FindAll(TreeScope_Descendants, &boxes_cond).ok()?;
            let walker = ua.ControlViewWalker().ok()?;
            let any = ua.CreateTrueCondition().ok()?;
            for i in 0..boxes.Length().ok()? {
                let Ok(b) = boxes.GetElement(i) else { continue };
                let Ok(parent) = walker.GetParentElement(&b) else { continue };
                let Ok(kids) = parent.FindAll(TreeScope_Children, &any) else { continue };
                let kids: Vec<IUIAutomationElement> = (0..kids.Length().unwrap_or(0)).filter_map(|j| kids.GetElement(j).ok()).collect();
                let kind = |e: &IUIAutomationElement| e.CurrentControlType().ok();
                for k in 4..kids.len() {
                    if kind(&kids[k]) == Some(UIA_CheckBoxControlTypeId)
                        && kids[k - 3..k].iter().all(|e| kind(e) == Some(UIA_ButtonControlTypeId))
                    {
                        return Some(Buttons { shuffle: kids[k - 4].clone(), repeat: kids[k].clone() });
                    }
                }
            }
        }
        None
    }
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

/// YouTube's next / previous video in the window playing it. Shorts: its own up / down buttons
/// are pressed, with no focus taken (Up as a key does nothing there); Down / Up keys if they
/// can't be found. A normal video, through its keys and then focus goes back: Shift+N; back is
/// Shift+P in a playlist, else the browser's Back (the video watched before). Shorts and normal
/// videos look alike in the window title, and Down / Up on a normal video turn it down / up
/// instead, so the address bar tells them apart.
fn browser_step(forward: bool) -> Res<()> {
    let st = MEDIA.snapshot();
    let hwnd = media_window(util::s(&st, "app"), util::s(&st, "title"))?;
    if !input::window_title(hwnd).contains(" - YouTube") {
        return Err(crate::tr!("이 사이트는 다음·이전 영상으로 못 넘겨요", "This site can't skip between videos"));
    }
    let address = uia::address(hwnd).unwrap_or_default();
    if address.contains("/shorts/") {
        let names: &[&str] = if forward { &["다음 동영상", "Next video"] } else { &["이전 동영상", "Previous video"] };
        for attempt in 0..2 {
            if uia::press_named(hwnd, names) {
                return Ok(());
            }
            if attempt == 0 {
                thread::sleep(Duration::from_millis(800));
            }
        }
    }
    let previous = input::foreground();
    input::focus_window(hwnd)?;
    let r = match (address.contains("/shorts/"), forward) {
        (true, true) => input::send_hotkey("down", 1),
        (true, false) => input::send_hotkey("up", 1),
        (false, true) => input::send_letter_key("shift+n"),
        (false, false) if address.contains("list=") => input::send_letter_key("shift+p"),
        (false, false) => input::send_hotkey("alt+left", 1),
    };
    if previous != 0 && previous != hwnd {
        thread::sleep(Duration::from_millis(100));
        let _ = input::focus_window(previous);
    }
    r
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

#[cfg(test)]
mod spotify_tests {
    use super::*;

    /// Reads (doesn't press) the heart of the song Spotify is playing on this PC.
    #[test]
    #[ignore = "needs Spotify playing"]
    fn spotify_heart_is_found() {
        crate::util::com_init();
        MEDIA.refresh().unwrap();
        let m = MEDIA.snapshot();
        eprintln!("title {} liked {}", m["title"], m["liked"]);
        assert!(m["liked"].is_boolean(), "{m}");
    }
}

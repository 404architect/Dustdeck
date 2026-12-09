//! macOS twin of media.rs: now playing and the player controls for Spotify and Apple Music,
//! through AppleScript. Only an app that is already running is asked (asking would launch it).
//! Playing video in a browser is not handled on macOS.
//!
//! The first time, macOS asks whether Dustdeck may control Spotify / Music (Automation).

use crate::input::{osa, osa_quote};
use crate::util::{self, round2, Res};
use serde_json::{json, Value};
use std::sync::{LazyLock, Mutex};
use std::thread;
use std::time::Duration;

pub const MEDIA_CMDS: [&str; 9] = ["playpause", "next", "prev", "seek", "back10", "fwd10", "shuffle", "repeat", "stop"];

#[derive(Default)]
struct Inner {
    /// the app we showed last ("Spotify" / "Music"), kept while it is paused
    last: String,
    /// the cover address fetched (or being fetched) last; the cover is fetched again only when it changes
    art_url: String,
}

pub struct Media {
    inner: Mutex<Inner>,
    state: Mutex<Value>,
    /// (id, bytes, content type) of the current cover
    pub art: Mutex<(String, Vec<u8>, String)>,
}

pub static MEDIA: LazyLock<Media> = LazyLock::new(|| Media {
    inner: Mutex::new(Inner::default()),
    state: Mutex::new(json!({"ok": false, "error": "…"})),
    art: Mutex::new((String::new(), vec![], "image/png".into())),
});

const APPS: [&str; 2] = ["Spotify", "Music"];

/// What an app says about its current track.
struct Track {
    app: &'static str,
    playing: bool,
    title: String,
    artist: String,
    album: String,
    duration: f64,
    position: f64,
    art_url: String,
}

fn number(s: &str) -> f64 {
    s.trim().replace(',', ".").parse().unwrap_or(0.0)
}

/// The part of the script that reads one app; "is running" never launches it. Fields are
/// separated by tabs; Spotify counts the duration in milliseconds, Music in seconds.
fn read_part(app: &str) -> String {
    let (dur, art) = if app == "Spotify" {
        ("((duration of tr) / 1000)", "(artwork url of tr)")
    } else {
        ("(duration of tr)", "\"\"")
    };
    format!(
        "if application \"{app}\" is running then\n\
         try\n\
         tell application \"{app}\"\n\
         set st to player state as text\n\
         if st is not \"stopped\" then\n\
         set tr to current track\n\
         set out to out & \"{app}\" & tab & st & tab & (name of tr) & tab & (artist of tr) & tab & (album of tr) & tab & {dur} & tab & player position & tab & {art} & linefeed\n\
         end if\n\
         end tell\n\
         on error e\n\
         set out to out & \"!\" & e & linefeed\n\
         end try\n\
         end if\n"
    )
}

/// Every running player's current track, in one osascript run (a new process per app and a
/// pgrep each made the screen lag seconds behind). Err only for a permission problem.
fn read_all() -> Res<Vec<Track>> {
    static SCRIPT: LazyLock<String> =
        LazyLock::new(|| format!("set out to \"\"\n{}{}return out", read_part("Spotify"), read_part("Music")));
    let out = osa(&SCRIPT)?;
    let mut tracks = vec![];
    for line in out.lines() {
        if let Some(e) = line.strip_prefix('!') {
            // a permission problem is worth showing; an app that is open but has no track is not
            if e.contains("Automation") || e.contains("자동화") || e.contains("-1743") || e.contains("answer") || e.contains("응답") {
                return Err(e.to_string());
            }
            continue;
        }
        if let Some(t) = parse(line) {
            tracks.push(t);
        }
    }
    Ok(tracks)
}

fn parse(line: &str) -> Option<Track> {
    let f: Vec<&str> = line.split('\t').collect();
    if f.len() < 7 {
        return None;
    }
    let app = APPS.into_iter().find(|a| *a == f[0])?;
    Some(Track {
        app,
        playing: f[1] == "playing",
        title: f[2].to_string(),
        artist: f[3].to_string(),
        album: f[4].to_string(),
        duration: number(f[5]),
        position: number(f[6]),
        art_url: f.get(7).unwrap_or(&"").trim().to_string(),
    })
}

/// One app's current track, read fresh (for the ±10 s buttons).
fn read(app: &'static str) -> Res<Option<Track>> {
    Ok(read_all()?.into_iter().find(|t| t.app == app))
}

fn running(app: &str) -> bool {
    osa(&format!("return application \"{app}\" is running")).map(|s| s.trim() == "true").unwrap_or(false)
}

impl Media {
    pub fn start(&'static self) {
        thread::spawn(move || loop {
            util::wait_awake();
            if let Err(e) = self.refresh() {
                *self.state.lock().unwrap() = json!({"ok": false, "error": e});
            }
            thread::sleep(Duration::from_millis(500));
        });
    }

    pub fn snapshot(&self) -> Value {
        self.state.lock().unwrap().clone()
    }

    /// Whatever plays now, else the app shown last, else the first one running.
    fn pick(&self) -> Res<Option<Track>> {
        let mut tracks = read_all()?;
        let last = self.inner.lock().unwrap().last.clone();
        let i = tracks.iter().position(|t| t.playing).or_else(|| tracks.iter().position(|t| t.app == last));
        Ok(match i {
            Some(i) => Some(tracks.swap_remove(i)),
            None => tracks.into_iter().next(),
        })
    }

    fn refresh(&self) -> Res<()> {
        let Some(t) = self.pick()? else {
            *self.state.lock().unwrap() = json!({"ok": true, "active": false});
            return Ok(());
        };
        // Fetch a cover only when its address changes (Spotify swaps it a moment after the title),
        // and off this thread, so the title and position reach the tablet without waiting for it.
        let fetch = {
            let mut inner = self.inner.lock().unwrap();
            inner.last = t.app.to_string();
            (inner.art_url != t.art_url).then(|| {
                inner.art_url = t.art_url.clone();
                t.art_url.clone()
            })
        };
        if let Some(url) = fetch {
            if url.is_empty() {
                *self.art.lock().unwrap() = (String::new(), vec![], "image/png".into());
            } else {
                thread::spawn(move || {
                    let got = cover(&url);
                    // a newer track may have come meanwhile
                    if MEDIA.inner.lock().unwrap().art_url != url {
                        return;
                    }
                    *MEDIA.art.lock().unwrap() = match got {
                        Some((data, ctype)) => (util::md5_hex(&data)[..12].to_string(), data, ctype),
                        None => (String::new(), vec![], "image/png".into()),
                    };
                });
            }
        }
        let art_id = self.art.lock().unwrap().0.clone();
        let position = if t.duration > 0.0 { t.position.clamp(0.0, t.duration) } else { t.position.max(0.0) };
        *self.state.lock().unwrap() = json!({
            "ok": true, "active": true, "app": t.app, "title": t.title, "artist": t.artist, "album": t.album,
            "browser": false, "fullscreen": false, "playing": t.playing,
            "position": round2(position), "duration": round2(t.duration), "art": art_id,
            "shuffle": null, "repeat": null, "can_stop": false, "rate": null,
        });
        Ok(())
    }

    pub fn command(&self, cmd: &str, value: Option<&Value>) -> Res<()> {
        if cmd == "ontop" {
            return video_ontop().map(|_| ());
        }
        let snap = self.snapshot();
        let app = match util::s(&snap, "app") {
            "" => match self.pick()? {
                Some(t) => t.app,
                None => return Err(crate::tr!("재생 중인 음악 앱이 없어요", "No media app is playing")),
            },
            "Spotify" => "Spotify",
            _ => "Music",
        };
        if !running(app) {
            return Err(crate::tr!("재생 중인 음악 앱이 없어요", "No media app is playing"));
        }
        let say = |what: &str| osa(&format!("tell application \"{}\" to {what}", osa_quote(app))).map(|_| ());
        match cmd {
            "playpause" => say("playpause")?,
            "next" => say("next track")?,
            "prev" => say("previous track")?,
            "seek" | "back10" | "fwd10" => {
                let target = if cmd == "seek" {
                    util::num(value).ok_or_else(|| crate::tr!("value가 없어요", "value is missing"))?
                } else {
                    // read it fresh: the last snapshot may be a second old
                    let now = read(match app { "Spotify" => "Spotify", _ => "Music" })?.map(|t| t.position).unwrap_or(0.0);
                    now + if cmd == "back10" { -10.0 } else { 10.0 }
                };
                say(&format!("set player position to {}", target.max(0.0)))?
            }
            "shuffle" | "repeat" | "stop" => return Err(crate::tr!("macOS에서는 쓸 수 없는 기능이에요", "Not available on macOS")),
            other => return Err(format!("unknown media cmd: {other}")),
        }
        thread::sleep(Duration::from_millis(150));
        self.refresh()
    }
}

/// The cover from the URL Spotify gives (Music's covers are not read).
fn cover(url: &str) -> Option<(Vec<u8>, String)> {
    if !url.starts_with("http") {
        return None;
    }
    let r = crate::net::request("GET", url, &[], None, 5).ok()?;
    if r.status != 200 || r.body.is_empty() {
        return None;
    }
    let ctype = if r.body.starts_with(&[0x89, b'P', b'N', b'G']) { "image/png" } else { "image/jpeg" };
    Some((r.body, ctype.into()))
}

// ---------------------------------------------------------------- browser tab (not on macOS)

/// No browser shortcuts on macOS: the tablet's speed / fullscreen buttons are not offered.
pub fn browser_key_combo(_cmd: &str) -> Option<&'static str> {
    None
}

pub fn tablet_snapshot() -> Value {
    MEDIA.snapshot()
}

pub fn video_ontop() -> Res<bool> {
    Err(crate::tr!("macOS에서는 쓸 수 없는 기능이에요", "Not available on macOS"))
}

pub fn browser_key(_cmd: &str) -> Res<()> {
    Err(crate::tr!("macOS에서는 쓸 수 없는 기능이에요", "Not available on macOS"))
}

//! Notification board: Windows' own notification list (what the action center shows).

use crate::util::{self, OrMsg, Res};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::sync::mpsc::{channel, Sender};
use std::sync::{LazyLock, Mutex};
use std::thread;
use std::time::Duration;
use windows::UI::Notifications::Management::{UserNotificationListener, UserNotificationListenerAccessStatus};
use windows::ApplicationModel::AppInfo;
use windows::Foundation::{Size, TypedEventHandler};
use windows::Storage::Streams::DataReader;
use windows::UI::Notifications::{KnownNotificationBindings, NotificationKinds, UserNotification};

const LIMIT: usize = 60;

#[derive(Default)]
struct Inner {
    items: Vec<Value>,
    /// notification id -> (item, app id). A toast never changes, and reading one (its app name
    /// above all) is slow, so each is read once.
    cache: HashMap<u32, (Value, Option<String>)>,
    /// Closed on the tablet but maybe not yet removed from Windows: kept out of the list.
    gone: HashSet<u32>,
    error: Option<String>,
    ready: bool,
}

/// Removals run on their own thread, so a tap is answered at once however fast they come.
enum Job {
    Remove(u32),
    Clear,
}

pub struct Notifications {
    inner: Mutex<Inner>,
    jobs: Mutex<Option<Sender<Job>>>,
}

/// App id -> icon id (None: the app has no logo), and icon id -> PNG, for the tablet's list.
static ICON_OF: LazyLock<Mutex<HashMap<String, Option<String>>>> = LazyLock::new(Default::default);
static ICONS: LazyLock<Mutex<HashMap<String, Vec<u8>>>> = LazyLock::new(Default::default);

/// The sending app's logo, read once per app.
fn icon_id(aumid: &str, info: &AppInfo) -> Option<String> {
    if let Some(known) = ICON_OF.lock().unwrap().get(aumid) {
        return known.clone();
    }
    // the Start menu's icon for the app (as on program buttons), else the logo the app registered
    let png = crate::appicon::extract(&format!("shell:AppsFolder\\{aumid}")).or_else(|| logo(info));
    let id = png.map(|png| {
        let id = util::md5_hex(&png)[..12].to_string();
        ICONS.lock().unwrap().insert(id.clone(), png);
        id
    });
    ICON_OF.lock().unwrap().insert(aumid.to_string(), id.clone());
    id
}

fn logo(info: &AppInfo) -> Option<Vec<u8>> {
    let r = info.DisplayInfo().ok()?.GetLogo(Size { Width: 64.0, Height: 64.0 }).ok()?;
    let stream = r.OpenReadAsync().ok()?.join().ok()?;
    let size = stream.Size().ok()? as u32;
    if size == 0 || size > 1 << 20 {
        return None;
    }
    let reader = DataReader::CreateDataReader(&stream).ok()?;
    reader.LoadAsync(size).ok()?.join().ok()?;
    let mut buf = vec![0u8; size as usize];
    reader.ReadBytes(&mut buf).ok()?;
    Some(buf)
}

/// PNG of an app icon by its id, for /api/notify/icon.
pub fn icon(id: &str) -> Option<Vec<u8>> {
    ICONS.lock().unwrap().get(id).cloned()
}

/// A window of the app that sent a notification. Its id names the program in most cases
/// ("KakaoTalk", "Chrome", "com.squirrel.Discord.Discord", or a path to the exe).
fn window_of(aumid: &str) -> Option<crate::input::Hwnd> {
    let id = aumid.to_lowercase();
    crate::input::alt_tab_windows().into_iter().find(|&w| {
        let exe = crate::input::process_name(w);
        let stem = exe.trim_end_matches(".exe");
        stem.len() >= 3 && id.contains(stem)
    })
}

/// Brings up the window `find` gives once there is one (for up to 5 s): a program started or
/// handed a link from here opens behind the window in front.
fn front_soon(find: impl Fn() -> Option<crate::input::Hwnd> + Send + 'static) {
    thread::spawn(move || {
        for _ in 0..20 {
            thread::sleep(Duration::from_millis(250));
            if let Some(w) = find() {
                let _ = crate::input::focus_window(w);
                return;
            }
        }
    });
}

pub static NOTIFY: LazyLock<Notifications> =
    LazyLock::new(|| Notifications { inner: Mutex::new(Inner::default()), jobs: Mutex::new(None) });

fn read(n: &UserNotification) -> Option<(Value, Option<String>)> {
    let id = n.Id().ok()?;
    let (mut app, mut aumid, mut icon) = (String::new(), None, None);
    if let Ok(info) = n.AppInfo() {
        app = info.DisplayInfo().and_then(|d| d.DisplayName()).map(|h| h.to_string()).unwrap_or_default();
        aumid = info.AppUserModelId().ok().map(|h| h.to_string()).filter(|s| !s.is_empty());
        icon = aumid.as_deref().and_then(|a| icon_id(a, &info));
    }
    let mut texts: Vec<String> = vec![];
    if let Ok(binding) = n.Notification().and_then(|t| t.Visual()).and_then(|v| v.GetBinding(&KnownNotificationBindings::ToastGeneric()?)) {
        if let Ok(els) = binding.GetTextElements() {
            for t in els {
                if let Ok(text) = t.Text() {
                    let text = text.to_string();
                    if !text.is_empty() {
                        texts.push(text);
                    }
                }
            }
        }
    }
    let cut = |s: String, n: usize| s.chars().take(n).collect::<String>();
    let time = n.CreationTime().map(|t| util::winrt_unix(t.UniversalTime) as i64).unwrap_or(0);
    Some((
        json!({"id": id, "app": if app.is_empty() { crate::tr!("알림", "Notification") } else { app },
               "title": cut(texts.first().cloned().unwrap_or_default(), 200),
               "body": cut(texts.iter().skip(1).cloned().collect::<Vec<_>>().join(" "), 400), "time": time, "icon": icon}),
        aumid,
    ))
}

/// Toast senders can't expose their click target to us, so they may write
/// %LOCALAPPDATA%\toast-links.json as {"<toast title>": "<uri>"} (the Claude Code done hook does).
/// Only link schemes are honored, never a path that would run a program.
fn registered_link(title: &str) -> Option<String> {
    let file = std::path::Path::new(&std::env::var_os("LOCALAPPDATA")?).join("toast-links.json");
    let text = std::fs::read_to_string(file).ok()?;
    let map: Value = serde_json::from_str(text.trim_start_matches('\u{feff}')).ok()?;
    let link = map.get(title)?.as_str()?;
    let lower = link.to_ascii_lowercase();
    ["vscode://", "vscode-insiders://", "https://", "http://"].iter().any(|s| lower.starts_with(s)).then(|| link.to_string())
}

/// When and how big the notification service's database last was: it changes when a toast
/// arrives or goes. None where it can't be found.
fn db_stamp() -> Option<Vec<(std::time::SystemTime, u64)>> {
    let dir = std::path::Path::new(&std::env::var_os("LOCALAPPDATA")?).join("Microsoft\\Windows\\Notifications");
    let stamp: Vec<_> = ["wpndatabase.db", "wpndatabase.db-wal"]
        .iter()
        .filter_map(|f| std::fs::metadata(dir.join(f)).ok())
        .filter_map(|m| Some((m.modified().ok()?, m.len())))
        .collect();
    (!stamp.is_empty()).then_some(stamp)
}

impl Notifications {
    pub fn start(&'static self) {
        thread::spawn(move || {
            util::com_init();
            let listener = match UserNotificationListener::Current() {
                Ok(l) => l,
                Err(e) => return self.fail(crate::tr!("알림 기능을 열지 못했어요: {e}", "Couldn't open Windows notifications: {e}")),
            };
            let allowed = listener.RequestAccessAsync().ok().and_then(|op| op.join().ok());
            if allowed != Some(UserNotificationListenerAccessStatus::Allowed) {
                return self.fail(crate::tr!("윈도우 설정 > 개인 정보 > 알림에서 앱의 알림 접근을 허용해 주세요", "Allow notification access in Windows Settings > Privacy > Notifications"));
            }
            self.inner.lock().unwrap().ready = true;
            self.start_remover();
            // Reading the whole list takes Windows' notification service seconds of heavy disk
            // work (it rewrites its database each time), so it is read only when the list may
            // have changed: when Windows says so (a packaged app gets the event), or else when
            // the service's database file changes, which costs nothing to look at.
            let (tx, rx) = channel::<()>();
            let handler = TypedEventHandler::new(move |_, _| {
                let _ = tx.send(());
                Ok(())
            });
            let _token = listener.NotificationChanged(&handler).ok();
            loop {
                util::wait_awake();
                let r = self.refresh(&listener);
                self.inner.lock().unwrap().error = r.err().map(|e| crate::tr!("알림을 읽지 못했어요: {e}", "Couldn't read notifications: {e}"));
                // the read itself touches the database: let that settle before taking its stamp
                thread::sleep(Duration::from_secs(2));
                while rx.try_recv().is_ok() {}
                let stamp = db_stamp();
                let since = std::time::Instant::now();
                loop {
                    if rx.recv_timeout(Duration::from_secs(1)).is_ok() {
                        // a burst of changes (a toast arriving, then its update) is read once
                        thread::sleep(Duration::from_millis(300));
                        break;
                    }
                    // without the database to watch, fall back to reading now and then
                    if (stamp.is_some() && db_stamp() != stamp) || (stamp.is_none() && since.elapsed() > Duration::from_secs(15)) {
                        break;
                    }
                }
            }
        });
    }

    fn fail(&self, msg: String) {
        self.inner.lock().unwrap().error = Some(msg);
    }

    fn start_remover(&'static self) {
        let (tx, rx) = channel::<Job>();
        *self.jobs.lock().unwrap() = Some(tx);
        thread::spawn(move || {
            util::com_init();
            let Ok(listener) = UserNotificationListener::Current() else { return };
            while let Ok(job) = rx.recv() {
                // Do every tap that piled up, then read the list once.
                for job in std::iter::once(job).chain(rx.try_iter()) {
                    // A second tap on the same one finds it already gone, which is fine.
                    let _ = match job {
                        Job::Remove(id) => listener.RemoveNotification(id),
                        Job::Clear => listener.ClearNotifications(),
                    };
                }
                let _ = self.refresh(&listener);
            }
        });
    }

    fn refresh(&self, listener: &UserNotificationListener) -> Res<()> {
        let found = listener.GetNotificationsAsync(NotificationKinds::Toast).msg()?.join().msg()?;
        let mut fresh = HashMap::new();
        for n in found {
            let Ok(id) = n.Id() else { continue };
            let known = self.inner.lock().unwrap().cache.get(&id).cloned();
            if let Some(entry) = known.or_else(|| read(&n)) {
                fresh.insert(id, entry);
            }
        }
        let mut inner = self.inner.lock().unwrap();
        // Once Windows has dropped one, it no longer needs hiding.
        inner.gone.retain(|id| fresh.contains_key(id));
        let mut items: Vec<Value> =
            fresh.iter().filter(|(id, _)| !inner.gone.contains(id)).map(|(_, (item, _))| item.clone()).collect();
        items.sort_by_key(|i| std::cmp::Reverse(i["time"].as_i64().unwrap_or(0)));
        items.truncate(LIMIT);
        inner.items = items;
        inner.cache = fresh;
        Ok(())
    }

    /// Takes it off the list now and has the remover thread take it out of Windows.
    fn remove_later(&self, job: Job) -> Res<()> {
        {
            let mut inner = self.inner.lock().unwrap();
            match job {
                Job::Remove(id) => {
                    inner.gone.insert(id);
                    inner.items.retain(|i| i["id"].as_u64() != Some(id as u64));
                }
                Job::Clear => {
                    let ids: Vec<u32> = inner.cache.keys().copied().collect();
                    inner.gone.extend(ids);
                    inner.items.clear();
                }
            }
        }
        let jobs = self.jobs.lock().unwrap();
        jobs.as_ref().ok_or_else(|| crate::tr!("알림 기능이 준비되지 않았어요", "Notifications aren't ready yet"))?.send(job).map_err(|_| crate::tr!("알림 기능이 멈췄어요", "Notifications stopped working"))
    }

    pub fn snapshot(&self) -> Value {
        let inner = self.inner.lock().unwrap();
        json!({"ok": inner.error.is_none(), "error": inner.error, "items": inner.items, "now": util::now_secs()})
    }

    pub fn count(&self) -> usize {
        self.inner.lock().unwrap().items.len()
    }

    /// How many wait per app: {app id, lower case: count}, for the counts on program buttons.
    pub fn apps(&self) -> Value {
        let inner = self.inner.lock().unwrap();
        let mut out = serde_json::Map::new();
        for i in &inner.items {
            let app = i["id"].as_u64().and_then(|id| inner.cache.get(&(id as u32))).and_then(|(_, a)| a.as_ref());
            if let Some(a) = app {
                let n = out.entry(a.to_lowercase()).or_insert(json!(0));
                *n = json!(n.as_u64().unwrap_or(0) + 1);
            }
        }
        Value::Object(out)
    }

    /// Newest notification, for the pop-up banner on the tablet.
    pub fn latest(&self) -> Value {
        let inner = self.inner.lock().unwrap();
        match inner.items.first() {
            None => Value::Null,
            Some(n) => {
                let body: String = n["body"].as_str().unwrap_or("").chars().take(120).collect();
                json!({"id": n["id"], "app": n["app"], "title": n["title"], "body": body, "time": n["time"]})
            }
        }
    }

    pub fn command(&self, cmd: &str, id: Option<&Value>) -> Res<()> {
        if !self.inner.lock().unwrap().ready {
            return Err(self.inner.lock().unwrap().error.clone().unwrap_or(crate::tr!("알림 기능이 준비되지 않았어요", "Notifications aren't ready yet")));
        }
        let id = || util::num(id).map(|v| v as u32).ok_or_else(|| crate::tr!("id가 없어요", "id is missing"));
        match cmd {
            "open" => {
                // Windows can't replay the toast's own click. Use the link the sender registered for this
                // title if there is one, otherwise bring up the app that sent it.
                let id = id()?;
                let (aumid, link) = {
                    let inner = self.inner.lock().unwrap();
                    let title = inner.items.iter().find(|i| i["id"].as_u64() == Some(id as u64)).and_then(|i| i["title"].as_str());
                    (inner.cache.get(&id).and_then(|c| c.1.clone()), title.and_then(registered_link))
                };
                match (link, aumid) {
                    (Some(link), _) => {
                        crate::actions::shell_open(&link, None)?;
                        // the editor a vscode:// link opens would only flash in the taskbar
                        let lower = link.to_ascii_lowercase();
                        let exe = if lower.starts_with("vscode-insiders://") {
                            Some("code - insiders.exe")
                        } else if lower.starts_with("vscode://") {
                            Some("code.exe")
                        } else {
                            None
                        };
                        if let Some(exe) = exe {
                            front_soon(move || crate::input::alt_tab_windows().into_iter().find(|&w| crate::input::process_name(w) == exe));
                        }
                    }
                    // An app that has a window open is brought to the front, like the windows page
                    // does (starting it again would open behind, or open a second window). Otherwise
                    // start it, then bring its window up once it shows.
                    (None, Some(aumid)) => match window_of(&aumid) {
                        Some(w) => crate::input::focus_window(w)?,
                        None => {
                            std::process::Command::new("explorer.exe").arg(format!("shell:AppsFolder\\{aumid}")).spawn().msg()?;
                            front_soon(move || window_of(&aumid));
                        }
                    },
                    (None, None) => return Err(crate::tr!("이 알림을 보낸 앱을 찾지 못했어요", "Couldn't find the app that sent this notification")),
                }
                self.remove_later(Job::Remove(id)) // like clicking it in Windows
            }
            "dismiss" => self.remove_later(Job::Remove(id()?)),
            "clear" => self.remove_later(Job::Clear),
            _ => Err("unknown notify cmd".into()),
        }
    }
}

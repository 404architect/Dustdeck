//! Notification board: Windows' own notification list (what the action center shows).

use crate::util::{self, OrMsg, Res};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::sync::mpsc::{channel, Sender};
use std::sync::{LazyLock, Mutex};
use std::thread;
use std::time::Duration;
use windows::UI::Notifications::Management::{UserNotificationListener, UserNotificationListenerAccessStatus};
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

pub static NOTIFY: LazyLock<Notifications> =
    LazyLock::new(|| Notifications { inner: Mutex::new(Inner::default()), jobs: Mutex::new(None) });

fn read(n: &UserNotification) -> Option<(Value, Option<String>)> {
    let id = n.Id().ok()?;
    let (mut app, mut aumid) = (String::new(), None);
    if let Ok(info) = n.AppInfo() {
        app = info.DisplayInfo().and_then(|d| d.DisplayName()).map(|h| h.to_string()).unwrap_or_default();
        aumid = info.AppUserModelId().ok().map(|h| h.to_string()).filter(|s| !s.is_empty());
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
               "body": cut(texts.iter().skip(1).cloned().collect::<Vec<_>>().join(" "), 400), "time": time}),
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
            loop {
                util::wait_awake();
                let r = self.refresh(&listener);
                self.inner.lock().unwrap().error = r.err().map(|e| crate::tr!("알림을 읽지 못했어요: {e}", "Couldn't read notifications: {e}"));
                thread::sleep(Duration::from_secs(3));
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
                    (Some(link), _) => crate::actions::shell_open(&link, None)?,
                    (None, Some(aumid)) => {
                        std::process::Command::new("explorer.exe").arg(format!("shell:AppsFolder\\{aumid}")).spawn().msg()?;
                    }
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

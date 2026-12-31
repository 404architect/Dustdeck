//! macOS twin of notify.rs. macOS gives no program access to other apps' notifications, so the
//! board is always empty and says so: the tablet shows the message instead of a list.

use crate::util::{self, Res};
use serde_json::{json, Value};
use std::sync::LazyLock;

pub struct Notifications;

pub static NOTIFY: LazyLock<Notifications> = LazyLock::new(|| Notifications);

fn unavailable() -> String {
    crate::tr!("macOS에서는 알림을 가져올 수 없어요", "Not available on macOS")
}

impl Notifications {
    pub fn start(&'static self) {}

    pub fn snapshot(&self) -> Value {
        json!({"ok": false, "error": unavailable(), "items": [], "now": util::now_secs()})
    }

    pub fn count(&self) -> usize {
        0
    }

    pub fn apps(&self) -> Value {
        json!({})
    }

    pub fn latest(&self) -> Value {
        Value::Null
    }

    pub fn command(&self, _cmd: &str, _id: Option<&Value>) -> Res<()> {
        Err(unavailable())
    }
}

/// No app icons without the notification list.
pub fn icon(_id: &str) -> Option<Vec<u8>> {
    None
}

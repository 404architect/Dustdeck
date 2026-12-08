//! Game triggers: when a program opens a window, put a saved monitor setup and a saved window
//! layout in place; when its last window closes, put back how things were before.
//!
//! deck.json: "triggers": [{"app": "eldenring.exe", "display": "Gaming", "layout": "Game"}].
//! "display" and "layout" name entries of "displays" and "layouts" (either may be left out).
//! "restore": false leaves things as they are when the program ends.
//! The tablet's page follows the program through "autopage", which already exists.
//!
//! A saved monitor setup applied here is kept at once, without the usual 15 s question: it was
//! working when it was saved, and nobody is at the tablet to answer while a game starts.

use serde_json::Value;

/// Look every few seconds, on a thread of its own. Costs nothing while there are no triggers.
pub fn start() {
    #[cfg(windows)]
    std::thread::spawn(win::watch);
}

/// What came before a trigger fired, to put back when its program ends.
#[cfg_attr(not(windows), allow(dead_code))]
struct Active {
    app: String,
    display: Option<Value>,
    windows: Option<Vec<Value>>,
    /// Checks in a row without a window of the program (a launcher closing and the game
    /// opening can leave a short gap).
    gone: u32,
}

#[cfg(windows)]
mod win {
    use super::*;
    use crate::{display, input, util};
    use std::thread::sleep;
    use std::time::Duration;

    const EVERY: Duration = Duration::from_secs(3);
    /// The program has been gone this many checks in a row: it ended.
    const GONE: u32 = 3;

    fn named<'a>(cfg: &'a Value, list: &str, name: &str) -> Option<&'a Value> {
        if name.is_empty() {
            return None;
        }
        cfg.get(list).and_then(Value::as_array).into_iter().flatten().find(|d| util::s(d, "name") == name)
    }

    fn begin(cfg: &Value, t: &Value, app: &str) -> Active {
        let restore = t.get("restore").and_then(Value::as_bool).unwrap_or(true);
        let mut a = Active { app: app.to_string(), display: None, windows: None, gone: 0 };
        crate::log!("trigger: {app} started");
        if let Some(d) = named(cfg, "displays", util::s(t, "display")) {
            if restore {
                a.display = display::capture().ok();
            }
            match display::apply(d) {
                Ok(()) => {
                    display::keep();
                    // windows move with the monitors; let them settle before placing any
                    sleep(Duration::from_secs(2));
                }
                Err(e) => crate::log!("trigger: monitor setup failed: {e}"),
            }
        }
        if let Some(l) = named(cfg, "layouts", util::s(t, "layout")) {
            if restore {
                a.windows = Some(input::capture_layout());
            }
            // the game's own window may still be opening: place what is there now
            let saved = l.get("windows").and_then(Value::as_array).map(Vec::as_slice).unwrap_or(&[]);
            if let Err(e) = input::apply_layout(saved) {
                crate::log!("trigger: layout failed: {e}");
            }
        }
        a
    }

    fn end(a: Active) {
        crate::log!("trigger: {} ended", a.app);
        if let Some(d) = a.display {
            if display::apply(&d).is_ok() {
                display::keep();
                sleep(Duration::from_secs(2));
            }
        }
        if let Some(w) = a.windows {
            let _ = input::apply_layout(&w);
        }
    }

    pub fn watch() {
        util::com_init();
        let mut active: Vec<Active> = Vec::new();
        loop {
            sleep(EVERY);
            let cfg = match util::load_config() {
                Ok((c, _)) => c,
                Err(_) => continue,
            };
            let triggers: Vec<Value> = cfg.get("triggers").and_then(Value::as_array).cloned().unwrap_or_default();
            if triggers.is_empty() && active.is_empty() {
                continue;
            }
            let running: Vec<String> = input::list_windows(None).into_iter().map(|(w, _)| input::process_name(w)).collect();
            // ended ones first, so a game that follows another puts its setup on top of the restored one
            let mut i = 0;
            while i < active.len() {
                if running.contains(&active[i].app) {
                    active[i].gone = 0;
                    i += 1;
                } else {
                    active[i].gone += 1;
                    if active[i].gone >= GONE {
                        end(active.remove(i));
                    } else {
                        i += 1;
                    }
                }
            }
            for t in &triggers {
                let app = util::s(t, "app").trim().to_lowercase();
                if app.is_empty() || active.iter().any(|a| a.app == app) || !running.contains(&app) {
                    continue;
                }
                let a = begin(&cfg, t, &app);
                active.push(a);
            }
        }
    }
}

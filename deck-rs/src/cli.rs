//! dustdeck-cli: change the deck from a terminal, a script, or an AI assistant.
//!
//! It edits the same deck.json the server and the editor use, with the same checks
//! (editor::save_deck keeps the previous file as deck.json.bak). A running server picks the
//! change up and the tablet shows it within 2 seconds. Output is JSON on stdout; on failure
//! {"ok": false, "error": ...} and exit code 1.

#![allow(dead_code)]

#[path = "actions.rs"] mod actions;
#[path = "appicon.rs"] mod appicon;
#[path = "chat.rs"] mod chat;
#[path = "clip.rs"] mod clip;
#[path = "discord.rs"] mod discord;
#[path = "downloads.rs"] mod downloads;
#[cfg_attr(not(target_os = "macos"), path = "capture.rs")] #[cfg_attr(target_os = "macos", path = "mac/capture.rs")] mod capture;
#[cfg_attr(not(target_os = "macos"), path = "display.rs")] #[cfg_attr(target_os = "macos", path = "mac/display.rs")] mod display;
#[path = "editor.rs"] mod editor;
#[path = "http.rs"] mod http;
#[path = "i18n.rs"] mod i18n;
#[cfg_attr(not(target_os = "macos"), path = "input.rs")] #[cfg_attr(target_os = "macos", path = "mac/input.rs")] mod input;
#[path = "lights.rs"] mod lights;
#[cfg_attr(not(target_os = "macos"), path = "media.rs")] #[cfg_attr(target_os = "macos", path = "mac/media.rs")] mod media;
#[path = "nas.rs"] mod nas;
#[path = "remote.rs"] mod remote;
#[path = "tabedit.rs"] mod tabedit;
#[cfg_attr(not(target_os = "macos"), path = "net.rs")] #[cfg_attr(target_os = "macos", path = "mac/net.rs")] mod net;
#[cfg_attr(not(target_os = "macos"), path = "notify.rs")] #[cfg_attr(target_os = "macos", path = "mac/notify.rs")] mod notify;
#[path = "obs.rs"] mod obs;
#[path = "pair.rs"] mod pair;
#[path = "pc.rs"] mod pc;
#[path = "photos.rs"] mod photos;
#[cfg_attr(not(target_os = "macos"), path = "sound.rs")] #[cfg_attr(target_os = "macos", path = "mac/sound.rs")] mod sound;
#[path = "status.rs"] mod status;
#[path = "fps.rs"] mod fps;
#[path = "theme.rs"] mod theme;
#[cfg_attr(not(target_os = "macos"), path = "tray.rs")] #[cfg_attr(target_os = "macos", path = "mac/tray.rs")] mod tray;
#[path = "update.rs"] mod update;
#[path = "util.rs"] mod util;
#[path = "weather.rs"] mod weather;
#[path = "winlist.rs"] mod winlist;
#[path = "iconpack.rs"] mod iconpack;

use serde_json::{json, Map, Value};
use util::Res;

const HELP: &str = r#"dustdeck-cli: edit the Dustdeck button deck (deck.json) from the command line.

Pages and menus are picked by name or by number (counting from 0).
A page with a left menu has "menus" (sections); menus that share a group show as tabs of one
menu item on the tablet. Every change is checked, saved to deck.json (the previous version is
kept in deck.json.bak), and reaches the tablet within 2 seconds.

LOOK
  deck show                              the whole deck.json
  page list                              pages, their menus and tabs, button counts
  button list --page P [--menu M]        the button slots of a page or menu
  icons [--search WORD]                  built-in icon names; with a word (English or Korean) also the
                                         collections: fl:name (outline), ff:name (filled), em:name (color emoji)
  widgets                                what can be put among the buttons besides buttons, with options
  actions                                what a button can do, with examples
  apps [--search TEXT]                   installed programs (for {"type":"open","target":"shell:AppsFolder\..."})
  obs                                    OBS scenes, inputs and sources (OBS must be running)
  sound                                  output devices and apps with sound

CHANGE BUTTONS
  button set    --page P [--menu M] --slot N [button fields]   create or replace one slot
  button add    --page P [--menu M] [button fields]            put it in the first empty slot
  button remove --page P [--menu M] --slot N
  button move   --page P [--menu M] --slot N --to N2           swap two slots
    button fields: --label TEXT --action JSON [--sub TEXT] [--icon NAME] [--color #RRGGBB]
                   [--confirm] (needs a second tap) [--long] (runs only when held down)
                   [--done TEXT] (message when it worked)
                   [--hold JSON] (what holding it down for half a second does; "" removes it)
                   [--w N] [--h N] (cells across and down, 1 = normal size; the cells it covers must be empty)
                   [--widget NAME] [--opt JSON] (a widget instead of a button: no --action; see widgets)
    --action and --hold may also be @file.json
    slots count row by row with the tablet on its side, where a grid is "rows" across and "columns" down;
    a page arranged upright ("face": "tall" in page list) is counted "columns" across and "rows" down

CHANGE PAGES AND MENUS
  page add    --name NAME [--type buttons|player|sound|notify|status|bookmarks] [--columns 4] [--rows 5] [--icon NAME]
  page set    --page P [--name NAME] [--icon NAME] [--columns N] [--rows N] [--apps "a.exe,b.exe"]
  page remove --page P
  menu add    --page P --name NAME [--tab-of M] [--icon NAME]   new left-menu item, or a tab next to menu M
  menu set    --page P --menu M [--name NAME] [--icon NAME] [--group NAME] [--columns N] [--rows N] [--apps "a.exe"]
  menu remove --page P --menu M
  deck apply  --file deck.json           replace the whole deck (checked first; "-" reads stdin)
  lang ko|en|ja|de|es                    interface language
  idle MINUTES                           untouched this long, the tablet shows a clock (0 = never; default 10)
  weather CITY | off                     the weather there on the idle clock and weather buttons (Open-Meteo)
  photos FOLDER [SECONDS] | off          the photo frame: that folder's pictures behind the daytime idle clock
  autopage on|off                        the tablet opens the page or menu for the program in front on
                                         the PC (its --apps, or else the "app" of its hotkey buttons)
  theme NAME                             colors of the tablet and the editor: black (the original), nord,
                                         gruvbox, everforest, mocha, tokyo, solarized, latte, paper
  look NAME                              the shape of the buttons: flat (the original), keycap, retro, glass,
                                         round, line
  skin NAME | off                        a whole other look: najeon (Korean mother-of-pearl lacquer), radar
                                         (control room), note (sketchbook), hanji, dancheong, celadon, blueprint, hifi, lcd,
                                         neon, chalk, walnut, subway, jogakbo,
                                         porcelain, flap, denim, comic, jelly, glass, concrete,
                                         herbarium, seachart, cassette, terrazzo; it stands in for theme, look and background
  motion on|off                          what a skin moves: a little while music plays, and a short picture on
                                         the hour or when its clock is tapped (default on)
  background NAME | off                  a picture behind the buttons: aurora, city, wood, dusk, sea, paper
  swipe on|off                           swiping sideways on the tablet turns the page (default on)
  tabs left|right|bottom                 where the tab bar goes when the tablet lies on its side (default left)
  updates on|off                         once a day, ask GitHub for a newer release and say so (default on;
                                         nothing is downloaded)

RUN
  test --page P [--menu M] --slot N      press a button now (runs on this PC)
  test --action JSON                     run an action without saving it

Ask before adding buttons that run programs or commands the user did not ask for.
"#;

const ACTIONS: &str = r#"{
  "hotkey":  {"type": "hotkey", "keys": "ctrl+shift+m", "repeat": 1, "app": ["resolve.exe"], "note": "keys: ctrl shift alt win, a-z, 0-9, f1-f24, enter esc space tab backspace delete home end pageup pagedown left up right down printscreen, playpause nexttrack prevtrack volumeup volumedown volumemute. app (optional): bring that program forward first"},
  "open":    {"type": "open", "target": "%USERPROFILE%\\Downloads", "note": "file, folder, URL, or shell:AppsFolder\\<id> from `apps`"},
  "run":     {"type": "run", "path": "calc.exe", "args": [], "cwd": "C:\\"},
  "text":    {"type": "text", "text": "Hello"},
  "window":  {"type": "window", "cmd": "left | right | maximize | restore | minimize (acts on the window in front)"},
  "media":   {"type": "media", "cmd": "playpause | next | prev"},
  "sound":   {"type": "sound", "cmd": "panel | mute | micmute | cycle | device", "device": "part of the output device name (cmd device)"},
  "obs":     {"type": "obs", "cmd": "scene | record | record_pause | stream | virtualcam | replay | replay_save | mute | source", "scene": "for scene/source", "input": "for mute", "source": "for source"},
  "discord": {"type": "discord", "cmd": "mute | deafen", "note": "the Discord app's own mic / headset mute; the button turns red while on"},
  "pc":      {"type": "pc", "cmd": "lock | sleep | monitors-off | theme | mouse-speed | mouse-accel | awake", "mode": "theme: toggle | dark | light; mouse-accel, awake: toggle | on | off", "value": 10, "alt": 6, "note": "mouse-speed: value 1-20; with alt, pressing it again at value sets alt. awake: the PC does not sleep by itself while on (\"screen\": true keeps the monitors on too); works from the tablet, not with `test`, as it ends with the program that asked"},
  "weather": {"type": "weather", "note": "shows the temperature and sky for deck.json \"weather\": {\"city\": \"Seoul\"} (also on the idle clock); a press asks again"},
  "light":   {"type": "light", "light": "name in deck.json lights, or all", "cmd": "toggle | on | off | bright | bright_step | ct | color", "value": 50},
  "page":    {"type": "page", "page": "page name"},
  "wol":     {"type": "wol", "mac": "00:11:22:33:44:55"},
  "http":    {"type": "http", "method": "GET | POST | PUT | PATCH | DELETE", "url": "http://homeassistant.local:8123/api/services/light/toggle", "headers": {"Authorization": "Bearer TOKEN"}, "body": {"entity_id": "light.desk"}, "note": "a web request (Home Assistant, n8n, webhooks); body: text, or JSON (sent as application/json); any 2xx answer is success"},
  "multi":   {"type": "multi", "actions": [{"type": "hotkey", "keys": "ctrl+c"}, {"type": "wait", "ms": 300}, {"type": "hotkey", "keys": "ctrl+v"}], "delay": 80, "note": "steps in order, delay ms between them; wait: a pause of ms"},
}"#;

fn main() {
    util::QUIET.store(true, std::sync::atomic::Ordering::Relaxed);
    util::com_init();
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.is_empty() || args.iter().any(|a| a == "--help" || a == "-h" || a == "help") {
        print!("{HELP}");
        return;
    }
    match run(&args) {
        Ok(v) => println!("{}", serde_json::to_string_pretty(&v).unwrap_or_default()),
        Err(e) => {
            println!("{}", json!({"ok": false, "error": e}));
            std::process::exit(1);
        }
    }
}

/// Positional words and --key value options (a --flag followed by another --option or nothing is true).
struct Args {
    words: Vec<String>,
    opts: Map<String, Value>,
}

fn parse(args: &[String]) -> Args {
    let (mut words, mut opts) = (vec![], Map::new());
    let mut i = 0;
    while i < args.len() {
        if let Some(k) = args[i].strip_prefix("--") {
            match args.get(i + 1).filter(|v| !v.starts_with("--")) {
                Some(v) => {
                    opts.insert(k.to_string(), json!(v));
                    i += 1;
                }
                None => {
                    opts.insert(k.to_string(), json!(true));
                }
            }
        } else {
            words.push(args[i].clone());
        }
        i += 1;
    }
    Args { words, opts }
}

impl Args {
    fn get(&self, k: &str) -> Option<&str> {
        self.opts.get(k).and_then(Value::as_str)
    }
    fn need(&self, k: &str) -> Res<&str> {
        self.get(k).ok_or_else(|| format!("--{k} is required (see dustdeck-cli --help)"))
    }
    fn flag(&self, k: &str) -> bool {
        self.opts.get(k).is_some_and(|v| v.as_bool() == Some(true) || v.as_str() == Some("true"))
    }
    fn num(&self, k: &str) -> Res<Option<i64>> {
        self.get(k).map(|v| v.parse::<i64>().map_err(|_| format!("--{k} must be a number"))).transpose()
    }
}

fn read_json_arg(v: &str) -> Res<Value> {
    let text = if v == "-" {
        let mut s = String::new();
        std::io::Read::read_to_string(&mut std::io::stdin(), &mut s).map_err(|e| e.to_string())?;
        s
    } else if let Some(path) = v.strip_prefix('@') {
        std::fs::read_to_string(path).map_err(|e| format!("{path}: {e}"))?
    } else {
        v.to_string()
    };
    serde_json::from_str(&text).map_err(|e| format!("not valid JSON: {e}"))
}

fn load() -> Res<Value> {
    util::load_config().map(|(c, _)| c)
}

fn save(deck: &Value) -> Res<Value> {
    editor::save_deck(deck)?;
    Ok(json!({"ok": true}))
}

/// Index of a page or menu given by name or number.
fn find(list: &[Value], key: &str, what: &str) -> Res<usize> {
    if let Some(i) = list.iter().position(|x| util::s(x, "name") == key) {
        return Ok(i);
    }
    if let Some(i) = key.parse::<usize>().ok().filter(|i| *i < list.len()) {
        return Ok(i);
    }
    let names: Vec<&str> = list.iter().map(|x| util::s(x, "name")).collect();
    Err(format!("no {what} '{key}'. There are: {}", names.join(", ")))
}

fn pages_mut(deck: &mut Value) -> Res<&mut Vec<Value>> {
    deck.get_mut("pages").and_then(Value::as_array_mut).ok_or_else(|| "deck.json has no pages".to_string())
}

/// The page (or one of its menus) that holds buttons: --page and optional --menu.
const WIDGETS: &str = r#"{
  "clock":   {"size": "2x2", "opt": {"style": "digital | flip | analog | lcd", "font": "thin | bold | round | serif | mono", "date": true}},
  "world":   {"size": "2x2", "opt": {"zones": [{"name": "New York", "tz": "America/New_York"}]}, "note": "up to 4; add the cities in the editor, which also stores the clock changes old tablets need"},
  "weather": {"size": "2x1", "note": "needs `weather CITY`"},
  "media":   {"size": "3x2", "note": "what is playing, with its buttons"},
  "player":  {"size": "5x4 or larger", "note": "the whole player: cover, seek bar, volume, video controls; one per page"},
  "volume":  {"size": "1x2 (upright) or 3x1", "opt": {"target": "__master | __mic | an app's key from `sound`"}},
  "mixer":   {"size": "2x2", "note": "volumes of the programs making sound"},
  "output":  {"size": "2x2", "opt": {"devices": ["id from `sound`"]}, "note": "tap a speaker or headphones to switch to it"},
  "status":  {"size": "2x2", "opt": {"show": ["cpu", "mem", "gpu", "net", "disk"]}},
  "gauge":   {"size": "2x1", "opt": {"what": "cpu | mem | gpu | vram | net | uptime"}, "note": "one reading, big"},
  "disk":    {"size": "2x2", "opt": {"names": ["C:"]}},
  "downloads": {"size": "2x2", "note": "browser downloads and Steam games on their way"},
  "bright":  {"size": "1x2 (upright) or 3x1", "opt": {"ids": ["DISPLAY1"]}, "note": "monitor brightness (DDC/CI); all monitors when no ids"},
  "hdr":     {"size": "2x1", "opt": {"ids": ["DISPLAY1"]}, "note": "HDR on or off"},
  "power":   {"size": "2x1", "opt": {"show": "both | sleep | shutdown"}},
  "pad":     {"size": "4x4", "opt": {"buttons": true}, "note": "a touchpad for the PC"},
  "type":    {"size": "3x1", "note": "a box for typing on the PC with the tablet's keyboard"},
  "keys":    {"size": "2x2", "note": "Esc, Enter, arrows, copy, paste..."},
  "fps":     {"size": "2x1", "note": "frames per second of the game in front"},
  "obs":     {"size": "2x1", "note": "recording, streaming and the scene"},
  "timer":   {"size": "2x1", "opt": {"mode": "timer | pomo", "minutes": 5}},
  "notify":  {"size": "2x2", "note": "the latest Windows notifications"},
  "chat":    {"size": "2x3", "note": "stream chat; the channels are set in the editor"},
  "photo":   {"size": "2x2", "note": "needs `photos FOLDER`"},
  "bookmarks": {"size": "3x4 or larger", "note": "browser bookmarks; one of the large lists per page"},
  "windows": {"size": "3x4 or larger", "note": "the open windows"},
  "capture": {"size": "3x4 or larger", "opt": {"simple": true}, "note": "take screenshots; simple: the three usual ones, large"},
  "memo":    {"size": "3x3 or larger", "note": "a memo to send to the PC"},
  "numpad":  {"size": "4x5 or 3x4", "note": "a number pad that types on the PC"}
}"#;

fn grid_mut<'a>(deck: &'a mut Value, a: &Args) -> Res<&'a mut Value> {
    let pages = pages_mut(deck)?;
    let pi = find(pages, a.need("page")?, "page")?;
    let page = &mut pages[pi];
    let has_menu = page.get("sections").and_then(Value::as_array).is_some_and(|s| !s.is_empty());
    match (a.get("menu"), has_menu) {
        (Some(m), true) => {
            let secs = page["sections"].as_array_mut().unwrap();
            let si = find(secs, m, "menu")?;
            if secs[si].get("rows").and_then(Value::as_i64).is_none() { secs[si]["rows"] = json!(4); }
            Ok(&mut secs[si])
        }
        (Some(_), false) => Err("this page has no left menu; leave out --menu".into()),
        (None, true) => {
            let names: Vec<&str> = page["sections"].as_array().unwrap().iter().map(|x| util::s(x, "name")).collect();
            Err(format!("this page has a left menu: add --menu (one of: {})", names.join(", ")))
        }
        (None, false) => {
            let ty = page.get("type").and_then(Value::as_str).unwrap_or("buttons");
            if ty != "buttons" {
                return Err(format!("page type '{ty}' has no buttons"));
            }
            if page.get("rows").and_then(Value::as_i64).is_none() { page["rows"] = json!(5); }
            Ok(page)
        }
    }
}

/// Slots in a grid. A page without "rows" has 5, a menu 4 (as the tablet draws them).
fn slots(grid: &Value) -> usize {
    let n = |k: &str, d: i64| grid.get(k).and_then(Value::as_i64).filter(|v| *v > 0).unwrap_or(d) as usize;
    n("columns", 4) * n("rows", 4)
}

/// Cells across and down, in the view the page was arranged in ("face": "tall", or lying down).
fn cells(grid: &Value) -> (usize, usize) {
    let n = |k: &str| grid.get(k).and_then(Value::as_i64).filter(|v| *v > 0).unwrap_or(4) as usize;
    if util::s(grid, "face") == "tall" { (n("columns"), n("rows")) } else { (n("rows"), n("columns")) }
}

fn is_empty(b: Option<&Value>) -> bool {
    b.is_none_or(|b| b.is_null() || b.as_object().is_some_and(|o| o.is_empty()))
}

/// How many cells a button takes across and down.
fn span(b: &Value) -> (usize, usize) {
    let n = |k: &str| b.get(k).and_then(Value::as_i64).unwrap_or(1).clamp(1, 8) as usize;
    (n("w"), n("h"))
}

/// Whether something of this size can sit at `slot`: inside the grid and over nothing else
/// (`slot`'s own content does not count).
fn room(grid: &Value, slot: usize, (w, h): (usize, usize)) -> Res<()> {
    let (across, down) = cells(grid);
    let (x, y) = (slot % across, slot / across);
    if x + w > across || y + h > down {
        return Err(format!("{w}x{h} cells at slot {slot} go over the edge: this grid is {across} across and {down} down"));
    }
    for (i, b) in grid.get("buttons").and_then(Value::as_array).into_iter().flatten().enumerate().take(across * down) {
        if i == slot || is_empty(Some(b)) {
            continue;
        }
        let (bx, by, (bw, bh)) = (i % across, i / across, span(b));
        if bx < x + w && x < bx + bw && by < y + h && y < by + bh {
            let name = [util::s(b, "label"), util::s(b, "widget")].into_iter().find(|s| !s.is_empty()).unwrap_or("");
            return Err(format!("slot {i} ({name}, {bw}x{bh} cells) is in the way at slot {slot}"));
        }
    }
    Ok(())
}

/// --columns / --rows. Slots are counted row by row, so with bigger items on the page they are
/// renumbered to stay where they are; it is refused when one would no longer fit.
fn resize(grid: &mut Value, a: &Args) -> Res<()> {
    for k in ["columns", "rows"] {
        if let Some(v) = a.num(k)? {
            if !(1..=10).contains(&(v as i64)) { return Err(format!("--{k} is 1 to 10")); }
        }
    }
    let old = cells(grid);
    let list = grid.get("buttons").and_then(Value::as_array).cloned().unwrap_or_default();
    for k in ["columns", "rows"] {
        if let Some(v) = a.num(k)? { grid[k] = json!(v); }
    }
    let new = cells(grid);
    if new == old || !list.iter().any(|b| span(b) != (1, 1)) {
        return Ok(());
    }
    let mut moved = vec![Value::Null; new.0 * new.1];
    // what was past the grid stays past it
    let past: Vec<Value> = list.iter().skip(old.0 * old.1).filter(|b| !is_empty(Some(b))).cloned().collect();
    for (i, b) in list.into_iter().enumerate().take(old.0 * old.1).filter(|(_, b)| !is_empty(Some(b))) {
        let (x, y, (w, h)) = (i % old.0, i / old.0, span(&b));
        if x + w > new.0 || y + h > new.1 {
            return Err(format!("slot {i} would not fit in {} across and {} down: move or shrink it first", new.0, new.1));
        }
        moved[y * new.0 + x] = b;
    }
    moved.extend(past);
    grid["buttons"] = json!(moved);
    Ok(())
}

fn buttons_mut(grid: &mut Value) -> &mut Vec<Value> {
    if !grid.get("buttons").is_some_and(Value::is_array) {
        grid["buttons"] = json!([]);
    }
    grid["buttons"].as_array_mut().unwrap()
}

fn button_from(a: &Args, old: Option<&Value>) -> Res<Value> {
    let mut b = old.filter(|o| o.is_object()).cloned().unwrap_or_else(|| json!({}));
    for k in ["label", "sub", "icon", "color", "done"] {
        if let Some(v) = a.get(k) {
            b[k] = json!(v);
        }
    }
    if a.flag("confirm") {
        b["confirm"] = json!(true);
    }
    if a.flag("long") {
        b["holdToRun"] = json!(true);
        if let Some(o) = b.as_object_mut() { o.remove("confirm"); }
    }
    // --hold JSON: what holding the button down does; --hold "" removes it
    if let Some(v) = a.get("hold") {
        if v.is_empty() {
            if let Some(o) = b.as_object_mut() { o.remove("hold"); }
        } else {
            let act = read_json_arg(v)?;
            if !act.get("type").is_some_and(Value::is_string) {
                return Err("--hold needs a \"type\" (see dustdeck-cli actions)".into());
            }
            b["hold"] = act;
        }
    }
    for k in ["w", "h"] {
        if let Some(n) = a.num(k)? {
            if !(1..=8).contains(&n) {
                return Err(format!("--{k} must be 1 to 8"));
            }
            if n > 1 { b[k] = json!(n); } else if let Some(o) = b.as_object_mut() { o.remove(k); }
        }
    }
    if let Some(v) = a.get("widget") {
        let known: Value = serde_json::from_str(WIDGETS).map_err(|e| e.to_string())?;
        if known.get(v).is_none() {
            return Err(format!("unknown widget '{v}' (see dustdeck-cli widgets)"));
        }
        b["widget"] = json!(v);
        if let Some(o) = b.as_object_mut() {
            for k in ["action", "hold", "confirm", "holdToRun"] { o.remove(k); }
        }
    } else if a.get("action").is_some() {
        // an action makes it a button again
        if let Some(o) = b.as_object_mut() { o.remove("widget"); o.remove("opt"); }
    }
    if let Some(v) = a.get("opt") {
        b["opt"] = read_json_arg(v)?;
    }
    if !util::s(&b, "widget").is_empty() {
        return Ok(b);
    }
    if let Some(v) = a.get("action") {
        let act = read_json_arg(v)?;
        if !act.get("type").is_some_and(Value::is_string) {
            return Err("--action needs a \"type\" (see dustdeck-cli actions)".into());
        }
        b["action"] = act;
    }
    if util::s(&b, "label").is_empty() {
        return Err("--label is required for a new button".into());
    }
    if !b.get("action").is_some_and(Value::is_object) {
        return Err("--action is required for a new button".into());
    }
    Ok(b)
}

/// --apps "photoshop.exe, resolve.exe": the programs that open this page or menu when
/// "autopage" is on (and pick its tab); --apps "" goes back to the programs its buttons name.
fn set_apps(target: &mut Value, a: &Args) {
    let Some(v) = a.get("apps") else { return };
    let list: Vec<String> = v.split(',').map(|s| s.trim().to_lowercase()).filter(|s| !s.is_empty()).collect();
    if let Some(o) = target.as_object_mut() {
        if list.is_empty() { o.remove("apps"); } else { o.insert("apps".into(), json!(list)); }
    }
}

fn icon_list() -> Vec<String> {
    let text = std::fs::read_to_string(util::web_dir().join("icons.js")).unwrap_or_default();
    text.lines()
        .filter_map(|l| {
            let l = l.trim_start();
            let (name, rest) = l.split_once(':')?;
            (rest.trim_start().starts_with('\'') && name.chars().all(|c| c.is_ascii_alphanumeric())).then(|| name.to_string())
        })
        .collect()
}

fn run(args: &[String]) -> Res<Value> {
    let a = parse(args);
    let w: Vec<&str> = a.words.iter().map(String::as_str).collect();
    // before the deck is read: this is also the way to put a broken deck.json right
    if w.as_slice() == ["deck", "apply"] {
        // a file name, as the help says; "@name" and "-" work too, as they do for --action
        let f = a.need("file")?;
        let new = if f == "-" || f.starts_with('@') || f.trim_start().starts_with('{') { read_json_arg(f)? } else { read_json_arg(&format!("@{f}"))? };
        return save(&new);
    }
    let mut deck = load()?;
    if !deck.is_object() {
        return Err("deck.json is not an object".into());
    }
    match w.as_slice() {
        ["deck", "show"] => Ok(deck),
        ["lang", l] if i18n::CODES.contains(l) => {
            deck["lang"] = json!(l);
            save(&deck)
        }
        ["idle", m] => {
            let m: i64 = m.parse().map_err(|_| "idle takes a number of minutes (0 = never)")?;
            deck["idle"] = json!(m.max(0));
            save(&deck)
        }
        ["weather", city @ ..] if !city.is_empty() => {
            let city = city.join(" ");
            match deck.as_object_mut() {
                Some(o) if city == "off" => { o.remove("weather"); }
                Some(o) => { o.insert("weather".into(), json!({"city": city})); }
                None => return Err("deck.json is not an object".into()),
            }
            save(&deck)
        }
        // the photo frame: photos FOLDER [SECONDS] | off
        ["photos", rest @ ..] if !rest.is_empty() => {
            let secs = rest.last().and_then(|s| s.parse::<u64>().ok()).filter(|_| rest.len() > 1);
            let folder = if secs.is_some() { rest[..rest.len() - 1].join(" ") } else { rest.join(" ") };
            match deck.as_object_mut() {
                Some(o) if folder == "off" => { o.remove("photos"); }
                Some(o) => { o.insert("photos".into(), json!({"folder": folder, "seconds": secs.unwrap_or(30).max(5)})); }
                None => return Err("deck.json is not an object".into()),
            }
            save(&deck)
        }
        ["tabs", v @ ("left" | "right" | "bottom")] => {
            match deck.as_object_mut() {
                Some(o) if *v == "left" => { o.remove("tabSide"); }
                Some(o) => { o.insert("tabSide".into(), json!(v)); }
                None => return Err("deck.json is not an object".into()),
            }
            save(&deck)
        }
        ["updates", v @ ("on" | "off")] => {
            match deck.as_object_mut() {
                Some(o) if *v == "on" => { o.remove("updateCheck"); }
                Some(o) => { o.insert("updateCheck".into(), json!(false)); }
                None => return Err("deck.json is not an object".into()),
            }
            save(&deck)
        }
        ["autopage", v @ ("on" | "off")] => {
            match deck.as_object_mut() {
                Some(o) if *v == "on" => { o.insert("autopage".into(), json!(true)); }
                Some(o) => { o.remove("autopage"); }
                None => return Err("deck.json is not an object".into()),
            }
            save(&deck)
        }
        ["theme", v] => {
            let known = theme::THEMES.iter().any(|t| t.key == *v);
            match deck.as_object_mut() {
                Some(o) if *v == "black" => { o.remove("theme"); }
                Some(o) if known => { o.insert("theme".into(), json!(v)); }
                Some(_) => return Err("theme is one of: black, nord, gruvbox, everforest, mocha, tokyo, solarized, latte, paper".into()),
                None => return Err("deck.json is not an object".into()),
            }
            save(&deck)
        }
        ["icons"] if a.get("search").is_some_and(|q| !q.trim().is_empty()) => {
            let q = a.get("search").unwrap_or("");
            let own: Vec<String> = icon_list().into_iter().filter(|n| n.contains(&q.to_lowercase())).collect();
            Ok(json!({"icons": own, "collections": iconpack::search(q, 60)}))
        }
        ["widgets"] => serde_json::from_str(WIDGETS).map_err(|e| e.to_string()),
        ["look", v] => {
            if !["flat", "keycap", "retro", "glass", "round", "line"].contains(v) {
                return Err(format!("unknown look '{v}'"));
            }
            if *v == "flat" { deck.as_object_mut().map(|o| o.remove("look")); } else { deck["look"] = json!(v); }
            save(&deck)
        }
        ["skin", v] => {
            if *v == "off" { deck.as_object_mut().map(|o| o.remove("skin")); } else {
                if !theme::SKINS.iter().any(|t| t.key == *v) {
                    return Err(format!("unknown skin '{v}'"));
                }
                deck["skin"] = json!(v);
            }
            save(&deck)
        }
        ["background", v] => {
            if *v == "off" { deck.as_object_mut().map(|o| o.remove("bg")); } else {
                if !util::web_dir().join("bg").join(format!("{v}.jpg")).is_file() {
                    return Err(format!("unknown background '{v}'"));
                }
                deck["bg"] = json!(v);
            }
            save(&deck)
        }
        ["motion", v @ ("on" | "off")] => {
            if *v == "on" { deck.as_object_mut().map(|o| o.remove("motion")); } else { deck["motion"] = json!(false); }
            save(&deck)
        }
        ["swipe", v @ ("on" | "off")] => {
            if *v == "on" { deck.as_object_mut().map(|o| o.remove("swipe")); } else { deck["swipe"] = json!(false); }
            save(&deck)
        }
        ["icons"] => Ok(json!({"icons": icon_list(), "uploaded": editor::icon_names().iter().map(|n| format!("img:{n}")).collect::<Vec<_>>()})),
        ["actions"] => serde_json::from_str(ACTIONS).map_err(|e| e.to_string()),
        ["apps"] => {
            let q = a.get("search").unwrap_or("").to_lowercase();
            let apps = editor::start_apps()?;
            let list: Vec<Value> = apps.as_array().into_iter().flatten()
                .filter(|x| q.is_empty() || util::s(x, "name").to_lowercase().contains(&q))
                .map(|x| json!({"name": util::s(x, "name"), "target": format!("shell:AppsFolder\\{}", util::s(x, "id"))}))
                .collect();
            Ok(json!(list))
        }
        ["obs"] => Ok(obs::lists(&deck)),
        ["sound"] => Ok(sound::state()),
        ["page", "list"] => {
            let pages = deck.get("pages").and_then(Value::as_array).cloned().unwrap_or_default();
            Ok(json!(pages.iter().enumerate().map(|(i, p)| {
                let mut o = json!({"index": i, "name": util::s(p, "name"), "type": p.get("type").and_then(Value::as_str).unwrap_or("buttons")});
                if !util::s(p, "group").is_empty() { o["group"] = json!(util::s(p, "group")); }
                match p.get("sections").and_then(Value::as_array) {
                    Some(secs) if !secs.is_empty() => {
                        o["menus"] = json!(secs.iter().enumerate().map(|(j, s)| {
                            let mut m = json!({"index": j, "name": util::s(s, "name"), "buttons": count(s), "slots": slots(s)});
                            if !util::s(s, "group").is_empty() { m["tab_of"] = json!(util::s(s, "group")); }
                            if util::s(s, "type") == "bookmarks" { m["type"] = json!("bookmarks"); }
                            if !util::s(s, "face").is_empty() { m["face"] = json!(util::s(s, "face")); }
                            m
                        }).collect::<Vec<_>>());
                    }
                    _ if o["type"] == "buttons" => { o["buttons"] = json!(count(p)); o["slots"] = json!(slots(p)); if !util::s(p, "face").is_empty() { o["face"] = json!(util::s(p, "face")); } }
                    _ => {}
                }
                o
            }).collect::<Vec<_>>()))
        }
        ["page", "add"] => {
            let name = a.need("name")?;
            let ty = a.get("type").unwrap_or("buttons");
            if !["buttons", "player", "sound", "notify", "status", "bookmarks", "windows", "timer", "remote", "chat", "memo", "monitors", "capture"].contains(&ty) {
                return Err(format!("unknown page type '{ty}'"));
            }
            let mut p = json!({"name": name});
            if ty == "buttons" {
                p["columns"] = json!(4);
                p["rows"] = json!(5);
                resize(&mut p, &a)?;
                p["buttons"] = json!([]);
            } else {
                p["type"] = json!(ty);
            }
            if let Some(i) = a.get("icon") { p["icon"] = json!(i); }
            let pages = pages_mut(&mut deck)?;
            if pages.iter().any(|x| util::s(x, "name") == name) {
                return Err(format!("there is already a page '{name}'"));
            }
            pages.push(p);
            crate::tabedit::upgrade(&mut deck);  // a ready-made page is made of widgets
            save(&deck)
        }
        ["page", "set"] => {
            let pages = pages_mut(&mut deck)?;
            let i = find(pages, a.need("page")?, "page")?;
            for k in ["name", "icon", "group"] {
                if let Some(v) = a.get(k) { pages[i][k] = json!(v); }
            }
            if pages[i].get("rows").and_then(Value::as_i64).is_none() && (a.get("columns").is_some() || a.get("rows").is_some()) { pages[i]["rows"] = json!(5); }
            resize(&mut pages[i], &a)?;
            set_apps(&mut pages[i], &a);
            save(&deck)
        }
        ["page", "remove"] => {
            let pages = pages_mut(&mut deck)?;
            let i = find(pages, a.need("page")?, "page")?;
            if pages.len() <= 1 {
                return Err("can't remove the last page".into());
            }
            pages.remove(i);
            save(&deck)
        }
        ["menu", "add"] => {
            let pages = pages_mut(&mut deck)?;
            let pi = find(pages, a.need("page")?, "page")?;
            let page = &mut pages[pi];
            if !page.get("sections").is_some_and(|s| s.as_array().is_some_and(|s| !s.is_empty())) {
                // first menu: the page's buttons move into it
                let buttons = page.get("buttons").cloned().unwrap_or(json!([]));
                let mut first = json!({"name": crate::tr!("기본", "Main"), "icon": "", "columns": page.get("columns").cloned().unwrap_or(json!(4)), "rows": page.get("rows").cloned().unwrap_or(json!(5)), "buttons": buttons});
                if let Some(f) = page.get("face") { first["face"] = f.clone(); }
                page["sections"] = json!([first]);
                let o = page.as_object_mut().unwrap();
                o.remove("buttons");
                o.remove("face");
            }
            let secs = page["sections"].as_array_mut().unwrap();
            let mut sec = json!({"name": a.need("name")?, "icon": a.get("icon").unwrap_or(""), "columns": 4, "rows": 4, "buttons": []});
            match a.get("tab-of") {
                Some(m) => {
                    let i = find(secs, m, "menu")?;
                    let group = match util::s(&secs[i], "group") {
                        "" => {
                            let g = util::s(&secs[i], "name").to_string();
                            secs[i]["group"] = json!(g);
                            g
                        }
                        g => g.to_string(),
                    };
                    sec["group"] = json!(group);
                    let last = secs.iter().rposition(|s| util::s(s, "group") == group).unwrap_or(i);
                    secs.insert(last + 1, sec);
                }
                None => secs.push(sec),
            }
            save(&deck)
        }
        ["menu", "set"] => {
            let menu = a.need("menu")?.to_string();
            let pages = pages_mut(&mut deck)?;
            let pi = find(pages, a.need("page")?, "page")?;
            let secs = pages[pi].get_mut("sections").and_then(Value::as_array_mut).ok_or("this page has no left menu")?;
            let i = find(secs, &menu, "menu")?;
            for k in ["name", "icon"] {
                if let Some(v) = a.get(k) { secs[i][k] = json!(v); }
            }
            if let Some(g) = a.get("group") {
                if g.is_empty() { secs[i].as_object_mut().unwrap().remove("group"); } else { secs[i]["group"] = json!(g); }
            }
            resize(&mut secs[i], &a)?;
            set_apps(&mut secs[i], &a);
            save(&deck)
        }
        ["menu", "remove"] => {
            let menu = a.need("menu")?.to_string();
            let pages = pages_mut(&mut deck)?;
            let pi = find(pages, a.need("page")?, "page")?;
            let secs = pages[pi].get_mut("sections").and_then(Value::as_array_mut).ok_or("this page has no left menu")?;
            let i = find(secs, &menu, "menu")?;
            if secs.len() <= 1 {
                return Err("can't remove the only menu; use page remove".into());
            }
            secs.remove(i);
            save(&deck)
        }
        ["button", "list"] => {
            let g = grid_mut(&mut deck, &a)?;
            let n = slots(g);
            let b = buttons_mut(g);
            Ok(json!((0..n).map(|i| json!({"slot": i, "button": b.get(i).cloned().unwrap_or(Value::Null)})).collect::<Vec<_>>()))
        }
        ["button", "set"] => {
            let slot = a.num("slot")?.ok_or("--slot is required")? as usize;
            let g = grid_mut(&mut deck, &a)?;
            let n = slots(g);
            if slot >= n {
                return Err(format!("slot {slot} is outside the {n} slots of this grid"));
            }
            let list = buttons_mut(g);
            while list.len() <= slot { list.push(Value::Null); }
            let old = list[slot].clone();
            let new = button_from(&a, Some(&old))?;
            if is_empty(Some(&old)) || span(&new) != span(&old) { room(g, slot, span(&new))?; }
            buttons_mut(g)[slot] = new;
            save(&deck).map(|_| json!({"ok": true, "slot": slot}))
        }
        ["button", "add"] => {
            let g = grid_mut(&mut deck, &a)?;
            let n = slots(g);
            let new = button_from(&a, None)?;
            buttons_mut(g);
            let slot = (0..n).find(|i| is_empty(g["buttons"].get(*i)) && room(g, *i, span(&new)).is_ok())
                .ok_or_else(|| format!("no room among the {n} slots: use button set, or make the grid bigger"))?;
            let list = buttons_mut(g);
            while list.len() <= slot { list.push(Value::Null); }
            list[slot] = new;
            save(&deck).map(|_| json!({"ok": true, "slot": slot}))
        }
        ["button", "remove"] => {
            let slot = a.num("slot")?.ok_or("--slot is required")? as usize;
            let list = buttons_mut(grid_mut(&mut deck, &a)?);
            if slot < list.len() { list[slot] = Value::Null; }
            save(&deck)
        }
        ["button", "move"] => {
            let from = a.num("slot")?.ok_or("--slot is required")? as usize;
            let to = a.num("to")?.ok_or("--to is required")? as usize;
            let g = grid_mut(&mut deck, &a)?;
            let n = slots(g);
            if from >= n || to >= n {
                return Err(format!("this grid has slots 0 to {}", n - 1));
            }
            let list = buttons_mut(g);
            while list.len() < n { list.push(Value::Null); }
            list.swap(from, to);
            for i in [from, to] {
                let b = &g["buttons"][i];
                if !is_empty(Some(b)) { room(g, i, span(b))?; }
            }
            save(&deck)
        }
        ["test"] => {
            let action = match a.get("action") {
                Some(v) => read_json_arg(v)?,
                None => {
                    let slot = a.num("slot")?.ok_or("--slot or --action is required")? as usize;
                    let mut copy = deck.clone();
                    let list = buttons_mut(grid_mut(&mut copy, &a)?).clone();
                    list.get(slot).and_then(|b| b.get("action")).cloned().ok_or_else(|| format!("slot {slot} is empty"))?
                }
            };
            actions::run_action(&action, &deck).map(|_| json!({"ok": true}))
        }
        _ => Err(format!("unknown command '{}'. Run dustdeck-cli --help", w.join(" "))),
    }
}

fn count(grid: &Value) -> usize {
    grid.get("buttons").and_then(Value::as_array).map(|b| b.iter().filter(|x| x.is_object() && !x.as_object().unwrap().is_empty()).count()).unwrap_or(0)
}

//! Editing on the tablet itself: where things sit on a page, their size, name, icon and color, what
//! a widget shows, and the theme. What a button does is never taken from the tablet: it only says
//! which of the page's own buttons goes where, and may add widgets. So a tablet can't make itself a
//! new command, and it can't add the widgets that type or move the mouse unless the deck has one.

use crate::util::{self, Res};
use serde_json::{json, Map, Value};

/// Widgets that let the tablet type, move the mouse or read the clipboard, each with what already gives it that much.
const HANDS: [(&str, &[&str]); 5] = [("memo", &["memo"]), ("pad", &["pad"]), ("type", &["type"]), ("keys", &["keys", "type"]), ("numpad", &["numpad", "type"])];

/// Whether the tablet may add this widget by itself: not one that would let it do more on the PC than it can now.
pub fn may_add(cfg: &Value, kind: &str) -> bool {
    let page = |t: &str| cfg.get("pages").and_then(Value::as_array).is_some_and(|p| p.iter().any(|x| util::s(x, "type") == t));
    HANDS.iter().find(|h| h.0 == kind).is_none_or(|h| has_widget(cfg, h.1) || page(if kind == "memo" { "memo" } else { "remote" }))
}
const KINDS: [&str; 29] = [
    "clock", "world", "weather", "media", "volume", "mixer", "output", "status", "gauge", "disk", "downloads", "bright", "hdr", "power",
    "fps", "obs", "timer", "notify", "chat", "photo", "pad", "type", "keys", "numpad",
    "bookmarks", "windows", "capture", "memo", "player",
];

/// Whether a page or menu of the deck has a widget of one of these kinds on its grid. Only what sits on a
/// grid counts: a widget's "opt" comes from the tablet as it is, and naming a widget in there must open nothing.
pub fn has_widget(cfg: &Value, kinds: &[&str]) -> bool {
    let list = |v: &Value, k: &str| v.get(k).and_then(Value::as_array).cloned().unwrap_or_default();
    let on = |g: &Value| g.get("buttons").and_then(Value::as_array).is_some_and(|b| b.iter().any(|x| kinds.contains(&util::s(x, "widget"))));
    list(cfg, "pages").iter().any(|p| on(p) || list(p, "sections").iter().any(&on))
}

/// Editing from the tablet can be turned off in the editor's settings ("tabletEdit": false).
pub fn allowed(cfg: &Value) -> bool {
    cfg.get("tabletEdit").and_then(Value::as_bool).unwrap_or(true)
}

fn bad() -> String {
    crate::tr!("바꿀 수 없는 내용이에요", "That can't be changed")
}

/// {base, op: "grid", page, section, columns, rows, face, items: [null | {from, w, h, label, icon, color, opt} | {widget, w, h, opt, color}]}
/// or {base, op: "all", steps: [any of the others, without base]}, kept together or not at all,
/// or {base, op: "order", page?, items: [{from, hidden}]} or {base, op: "bar", railCols, navSize} or {base, op: "theme", theme | skin}.
pub fn apply(req: &Value) -> Res<Value> {
    let _one = crate::editor::editing();
    let (mut cfg, version) = util::load_config()?;
    if !allowed(&cfg) {
        return Err(crate::tr!("태블릿에서 고치기가 꺼져 있어요. PC 편집 화면의 설정에서 켜 주세요", "Editing on the tablet is off. Turn it on in the editor's settings on the PC"));
    }
    if util::s(req, "base") != version {
        return Ok(json!({"ok": false, "conflict": true, "error": crate::tr!("그사이 PC에서 바뀌었어요. 다시 해 주세요", "It was changed on the PC in the meantime. Please try again")}));
    }
    // by the deck as it was: taking a widget off one page and putting it on another is no new permission
    let closed: Vec<&str> = HANDS.iter().map(|h| h.0).filter(|k| !may_add(&cfg, k)).collect();
    if util::s(req, "op") == "all" {
        let steps = req.get("steps").and_then(Value::as_array).filter(|s| !s.is_empty() && s.len() <= 500).ok_or_else(bad)?;
        for s in steps {
            step(&mut cfg, s, &closed)?;
        }
    } else {
        step(&mut cfg, req, &closed)?;
    }
    crate::editor::save_deck(&cfg)?;
    crate::log!("deck changed on the tablet");
    Ok(json!({"ok": true, "version": util::load_config().map(|(_, v)| v).unwrap_or_default()}))
}

/// One change to the deck. closed: widgets that may not be added.
fn step(cfg: &mut Value, req: &Value, closed: &[&str]) -> Res<()> {
    match util::s(req, "op") {
        "grid" => {
            let at = |k: &str| req.get(k).and_then(Value::as_u64).map(|n| n as usize);
            let mut g = at("page").and_then(|i| cfg.get_mut("pages")?.get_mut(i)).ok_or_else(bad)?;
            if let Some(s) = at("section") {
                g = g.get_mut("sections").and_then(|x| x.get_mut(s)).ok_or_else(bad)?;
            } else if g.get("sections").and_then(Value::as_array).is_some_and(|s| !s.is_empty()) {
                return Err(bad());
            }
            let ty = util::s(g, "type");
            if !ty.is_empty() && ty != "buttons" {
                return Err(bad());
            }
            regrid(g, req, closed, if at("section").is_some() { 4 } else { 5 })?;
        }
        // the order of the tabs, or of one page's menu ("page"), and which of them show
        "order" => {
            let list = match req.get("page").and_then(Value::as_u64) {
                Some(i) => cfg.get_mut("pages").and_then(|p| p.get_mut(i as usize)).and_then(|p| p.get_mut("sections")),
                None => cfg.get_mut("pages"),
            };
            reorder(list.and_then(Value::as_array_mut).ok_or_else(bad)?, req.get("items").and_then(Value::as_array).ok_or_else(bad)?)?;
        }
        // the tab bar: how many columns of tabs (0: by count) and how large
        "bar" => {
            let o = cfg.as_object_mut().ok_or_else(bad)?;
            if let Some(n) = req.get("railCols") {
                match n.as_u64() {
                    Some(0) => { o.remove("railCols"); }
                    Some(n @ 1..=2) => { o.insert("railCols".into(), json!(n)); }
                    _ => return Err(bad()),
                }
            }
            if let Some(v) = req.get("navSize") {
                match v.as_str() {
                    Some("") => { o.remove("navSize"); }
                    Some(v @ ("small" | "large")) => { o.insert("navSize".into(), json!(v)); }
                    _ => return Err(bad()),
                }
            }
        }
        "theme" => {
            let name = util::s(req, "theme");
            if let Some(skin) = req.get("skin").and_then(Value::as_str) {
                if !crate::theme::SKINS.iter().any(|s| s.key == skin) {
                    return Err(bad());
                }
                cfg["skin"] = json!(skin);
            } else {
                if !name.is_empty() && !crate::theme::known(name) {
                    return Err(bad());
                }
                let o = cfg.as_object_mut().ok_or_else(bad)?;
                o.remove("skin");
                if name.is_empty() { o.remove("theme"); } else { o.insert("theme".into(), json!(name)); }
            }
        }
        _ => return Err(bad()),
    }
    Ok(())
}

/// items: every page (or menu) once, [{from, hidden}], in the new order. At least one stays on.
fn reorder(list: &mut Vec<Value>, items: &[Value]) -> Res<()> {
    if items.len() != list.len() {
        return Err(bad());
    }
    let mut old: Vec<Option<Value>> = list.iter().cloned().map(Some).collect();
    let (mut out, mut shown) = (vec![], false);
    for it in items {
        let from = it.get("from").and_then(Value::as_u64).ok_or_else(bad)? as usize;
        let mut p = old.get_mut(from).and_then(Option::take).ok_or_else(bad)?;
        let o = p.as_object_mut().ok_or_else(bad)?;
        if it.get("hidden").and_then(Value::as_bool).unwrap_or(false) {
            o.insert("hidden".into(), json!(true));
        } else {
            o.remove("hidden");
            shown = true;
        }
        out.push(p);
    }
    if !shown {
        return Err(bad());
    }
    *list = out;
    Ok(())
}

/// Pages used to be able to be one fixed thing ("type": "notify", "player"...). They are pages of widgets
/// now, so a deck that still has such pages (an older one, a backup put back, a page file) gets them
/// turned into widgets showing the same as it is read. The file itself changes with the next save, and
/// save_deck keeps a backup of it as it was. True when something was turned.
pub fn upgrade(cfg: &mut Value) -> bool {
    let displays: Vec<String> = cfg.get("displays").and_then(Value::as_array).into_iter().flatten()
        .map(|d| util::s(d, "name").to_string()).filter(|n| !n.is_empty()).collect();
    let mut any = false;
    for p in cfg.get_mut("pages").and_then(Value::as_array_mut).into_iter().flatten() {
        for sec in p.get_mut("sections").and_then(Value::as_array_mut).into_iter().flatten() {
            any |= sec.as_object_mut().is_some_and(|s| to_widgets(s, true, &[]));
        }
        any |= p.as_object_mut().is_some_and(|p| to_widgets(p, false, &displays));
    }
    any
}

/// Whether a deck still has pages that upgrade would turn.
pub fn is_old(cfg: &Value) -> bool {
    upgrade(&mut cfg.clone())
}

/// Name, icon, tab and the page's other settings stay. displays: saved monitor setups, which the
/// monitor page showed and which come along as buttons.
fn to_widgets(p: &mut Map<String, Value>, menu: bool, displays: &[String]) -> bool {
    let ty = p.get("type").and_then(Value::as_str).unwrap_or_default().to_string();
    let (icon, mut columns, rows, mut buttons) = match ty.as_str() {
        "notify" | "bookmarks" | "windows" | "capture" | "memo" | "timer" | "player" | "chat" => {
            let icon = match ty.as_str() {
                "notify" => "bell", "bookmarks" => "bookmark", "windows" => "window", "capture" => "screenshot",
                "memo" => "note", "player" => "play", "chat" => "chat", _ => "timer",
            };
            (json!(icon), json!(4), json!(6), json!([{"widget": ty, "w": 6, "h": 4}]))
        }
        "remote" => (json!("touchpad"), json!(4), json!(6), json!([{"widget": "pad", "w": 4, "h": 4}, null, null, null, {"widget": "type", "w": 2}, null, null, null, null, null, {"widget": "keys", "w": 2, "h": 3}])),
        // as in the starter deck
        "status" | "monitors" | "sound" => {
            let d = crate::i18n::starter_deck(crate::i18n::code());
            let Some(t) = d["pages"].as_array().and_then(|l| l.iter().find(|x| util::s(x, "tpl") == ty)) else { return false };
            (t["icon"].clone(), t["columns"].clone(), t["rows"].clone(), t["buttons"].clone())
        }
        _ => return false,
    };
    if let Some(b) = buttons.as_array_mut().filter(|_| ty == "monitors") {
        // beside "screens off" and "switch screens", then the row below, then further rows of six, as the
        // editor's own page has them
        let list = displays.iter().zip([17, 21, 22, 23].into_iter().chain(24..60));
        columns = json!(4 + displays.len().min(40).saturating_sub(4).div_ceil(6));
        for (name, at) in list {
            if b.len() <= at { b.resize(at + 1, Value::Null); }
            b[at] = json!({"label": name, "icon": "monitor", "action": {"type": "display", "name": name}});
        }
    }
    p.remove("type");
    p.remove("face");
    if !menu && p.get("icon").and_then(Value::as_str).is_none_or(str::is_empty) {
        p.insert("icon".into(), icon);
    }
    for (k, v) in [("tpl", json!(ty)), ("columns", columns), ("rows", rows), ("buttons", buttons)] {
        p.insert(k.into(), v);
    }
    true
}

/// closed: widgets that may not be added. none: the rows of a grid that does not say, 4 in a menu and 5 on a page
/// (as the tablet is told).
fn regrid(g: &mut Value, req: &Value, closed: &[&str], none: u64) -> Res<()> {
    let dim = |k: &str| req.get(k).and_then(Value::as_u64).filter(|n| (1..=10).contains(n)).map(|n| n as usize).ok_or_else(bad);
    let (columns, rows, tall) = (dim("columns")?, dim("rows")?, util::s(req, "face") == "tall");
    let (across, down) = if tall { (columns, rows) } else { (rows, columns) };
    let items = req.get("items").and_then(Value::as_array).filter(|a| a.len() <= across * down).ok_or_else(bad)?;
    let old = g.get("buttons").and_then(Value::as_array).cloned().unwrap_or_default();
    // what lies beyond the grid is not shown on the tablet: it can't be meant to go, so it is kept there
    let size = |k: &str, none: u64| g.get(k).and_then(Value::as_u64).filter(|n| *n > 0).unwrap_or(none);
    let shown = (size("columns", 4).saturating_mul(size("rows", none)) as usize).min(old.len());
    let mut used = vec![false; old.len()];
    let mut taken = vec![false; across * down];
    let mut out = vec![Value::Null; across * down];
    let mut big = false;
    for (i, it) in items.iter().enumerate().filter(|(_, x)| !x.is_null()) {
        let mut b: Map<String, Value> = match it.get("from").and_then(Value::as_u64).map(|n| n as usize) {
            Some(f) => {
                if f >= old.len() || std::mem::replace(&mut used[f], true) {
                    return Err(bad());
                }
                old[f].as_object().filter(|o| !o.is_empty()).cloned().ok_or_else(bad)?
            }
            None => {
                let kind = util::s(it, "widget");
                if !KINDS.contains(&kind) || closed.contains(&kind) {
                    return Err(bad());
                }
                Map::from_iter([("widget".to_string(), json!(kind))])
            }
        };
        let n = |k: &str| it.get(k).and_then(Value::as_u64).unwrap_or(1).clamp(1, 8) as usize;
        let (x, y, w, h) = (i % across, i / across, n("w"), n("h"));
        if x + w > across || y + h > down {
            return Err(bad());
        }
        for cy in y..y + h {
            for cx in x..x + w {
                if std::mem::replace(&mut taken[cy * across + cx], true) {
                    return Err(bad());
                }
            }
        }
        for (k, v) in [("w", w), ("h", h)] {
            if v > 1 { b.insert(k.into(), json!(v)); big = true; } else { b.remove(k); }
        }
        let widget = b.contains_key("widget");
        if let Some(t) = it.get("label").and_then(Value::as_str).filter(|_| !widget) {
            b.insert("label".into(), json!(t.chars().filter(|c| !c.is_control()).take(60).collect::<String>()));
        }
        if let Some(t) = it.get("icon").and_then(Value::as_str).filter(|_| !widget) {
            if t.len() > 80 || !t.chars().all(|c| c.is_ascii_alphanumeric() || ":._-".contains(c)) {
                return Err(bad());
            }
            b.insert("icon".into(), json!(t));
        }
        if let Some(t) = it.get("color").and_then(Value::as_str) {
            if t.is_empty() {
                b.remove("color");
            } else if t.len() == 7 && t.starts_with('#') && t[1..].chars().all(|c| c.is_ascii_hexdigit()) {
                b.insert("color".into(), json!(t));
            } else {
                return Err(bad());
            }
        }
        if let Some(o) = it.get("opt").filter(|o| o.is_object() && widget) {
            if o.to_string().len() > 20_000 {
                return Err(bad());
            }
            if o.as_object().is_some_and(|m| m.is_empty()) { b.remove("opt"); } else { b.insert("opt".into(), o.clone()); }
        }
        out[i] = Value::Object(b);
    }
    out.extend(old[shown..].iter().zip(&used[shown..]).filter(|(b, used)| !b.is_null() && !**used).map(|(b, _)| b.clone()));
    while out.last().is_some_and(Value::is_null) {
        out.pop();
    }
    let o = g.as_object_mut().ok_or_else(bad)?;
    o.insert("columns".into(), json!(columns));
    o.insert("rows".into(), json!(rows));
    o.insert("buttons".into(), Value::Array(out));
    if big && tall { o.insert("face".into(), json!("tall")); } else { o.remove("face"); }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tabs_change_places() {
        let mut l = vec![json!({"name": "a"}), json!({"name": "b", "hidden": true}), json!({"name": "c"})];
        reorder(&mut l, &[json!({"from": 2}), json!({"from": 0, "hidden": true}), json!({"from": 1})]).unwrap();
        assert_eq!(l, vec![json!({"name": "c"}), json!({"name": "a", "hidden": true}), json!({"name": "b"})]);
        for wrong in [json!([{"from": 0}, {"from": 1}]), json!([{"from": 0}, {"from": 0}, {"from": 1}]), json!([{"from": 0}, {"from": 1}, {"from": 9}]),
            json!([{"from": 0, "hidden": true}, {"from": 1, "hidden": true}, {"from": 2, "hidden": true}])] {
            let was = l.clone();
            assert!(reorder(&mut l, wrong.as_array().unwrap()).is_err());
            assert_eq!(l, was);
        }
    }

    #[test]
    fn old_pages_become_widgets_as_a_deck_is_read() {
        for ty in ["notify", "bookmarks", "windows", "capture", "memo", "timer", "remote", "status", "monitors", "sound", "player", "chat"] {
            let mut d = json!({"pages": [{"name": "x", "type": ty, "group": "g", "browsers": ["b"], "twitch": "t"}]});
            assert!(is_old(&d) && upgrade(&mut d), "{ty}");
            let p = &d["pages"][0];
            assert!(p.get("type").is_none() && p["tpl"] == ty && p["group"] == "g" && p["browsers"][0] == "b" && p["twitch"] == "t", "{ty}");
            assert!(p["buttons"].as_array().is_some_and(|b| b.iter().any(|x| x.get("widget").is_some())), "{ty}");
            let was = d.clone();
            assert!(!is_old(&d) && !upgrade(&mut d) && d == was, "{ty}"); // once is enough
        }
        // menus too; saved monitor setups come along; other pages, and a page's own icon, stay as they are
        let mut d = json!({"displays": [{"name": "One"}, {"name": "Two"}], "pages": [
            {"name": "a", "sections": [{"name": "c", "type": "chat", "youtube": "@me"}, {"name": "k", "buttons": [{"label": "A"}]}]},
            {"name": "m", "type": "monitors", "icon": "star"}, {"name": "z", "type": "something-newer"}]});
        assert!(upgrade(&mut d));
        assert_eq!(d["pages"][0]["sections"][0]["buttons"][0]["widget"], "chat");
        assert_eq!(d["pages"][0]["sections"][0]["youtube"], "@me");
        assert_eq!(d["pages"][0]["sections"][1], json!({"name": "k", "buttons": [{"label": "A"}]}));
        let m = &d["pages"][1];
        assert_eq!(m["icon"], "star");
        assert_eq!(m["buttons"].as_array().unwrap().iter().filter(|b| b["action"]["type"] == "display").count(), 2);
        // nothing lies over anything else (cells as arranged: "rows" across, "columns" down)
        let (cols, mut used) = (m["rows"].as_u64().unwrap() as usize, std::collections::HashSet::new());
        for (i, b) in m["buttons"].as_array().unwrap().iter().enumerate().filter(|(_, b)| !b.is_null()) {
            for y in 0..b["h"].as_u64().unwrap_or(1) as usize { for x in 0..b["w"].as_u64().unwrap_or(1) as usize {
                assert!(used.insert(i + x + y * cols), "cell {i}");
            } }
        }
        assert_eq!(d["pages"][2]["type"], "something-newer");
        // more setups than fit beside the rest get rows of their own
        let many: Vec<Value> = (0..11).map(|i| json!({"name": format!("S{i}")})).collect();
        let mut d = json!({"displays": many, "pages": [{"name": "m", "type": "monitors"}]});
        upgrade(&mut d);
        let m = &d["pages"][0];
        assert_eq!(m["buttons"].as_array().unwrap().iter().filter(|b| b["action"]["type"] == "display").count(), 11);
        assert_eq!(m["columns"], 6);
        assert!(m["buttons"].as_array().unwrap().len() <= 36);
    }

    #[test]
    fn a_tablet_only_rearranges() {
        let start = json!({"columns": 2, "rows": 3, "buttons": [{"label": "A", "action": {"type": "run", "path": "a.exe"}}, null, {"widget": "clock"}]});
        let mut g = start.clone();
        // moved, renamed and made bigger; the action stays the PC's own even when one is sent along
        let ok = json!({"columns": 2, "rows": 3, "items": [{"from": 2, "w": 2}, null, {"from": 0, "label": "B", "action": {"type": "run", "path": "evil.exe"}}]});
        regrid(&mut g, &ok, &[], 5).unwrap();
        assert_eq!(g["buttons"][2], json!({"label": "B", "action": {"type": "run", "path": "a.exe"}}));
        assert_eq!(g["buttons"][0], json!({"widget": "clock", "w": 2}));
        let no = |items: Value, open: bool| regrid(&mut start.clone(), &json!({"columns": 2, "rows": 3, "items": items}), if open { &[] } else { &["pad"] }, 5).is_err();
        // two more than the 2 x 3 cells show: they are kept beyond the grid, also when it grows
        let mut more = json!({"columns": 2, "rows": 3, "buttons": [{"label": "0"}, {"label": "1"}, null, null, null, {"label": "5"}, {"label": "6"}, null, {"label": "8"}]});
        regrid(&mut more, &json!({"columns": 3, "rows": 3, "items": [{"from": 5}, {"from": 0}]}), &[], 5).unwrap();
        let names: Vec<&str> = more["buttons"].as_array().unwrap().iter().map(|b| b["label"].as_str().unwrap_or("-")).collect();
        assert_eq!(names, ["5", "0", "-", "-", "-", "-", "-", "-", "-", "6", "8"]);
        // a menu without "rows" shows 4 x 4 of its 20
        let mut menu = json!({"buttons": (0..20).map(|i| json!({"label": i.to_string()})).collect::<Vec<_>>()});
        let same: Vec<Value> = (0..16).map(|i| json!({"from": i})).collect();
        regrid(&mut menu, &json!({"columns": 4, "rows": 4, "items": same}), &[], 4).unwrap();
        assert_eq!(menu["buttons"].as_array().unwrap().iter().filter(|b| b.is_object()).count(), 20);
        assert!(no(json!([{"from": 9}]), false));
        assert!(no(json!([{"from": 0}, null, {"from": 0}]), false)); // twice
        assert!(no(json!([{"from": 0, "w": 2}, {"from": 2}]), false)); // over each other
        assert!(no(json!([null, null, {"from": 0, "w": 2}]), false)); // over the edge
        assert!(no(json!([{"action": {"type": "run"}}]), false));
        assert!(no(json!([{"widget": "pad"}]), false));
        assert!(!no(json!([{"widget": "pad"}]), true));
        assert!(no(json!([{"from": 0, "icon": "../x"}]), false));
        assert!(!no(json!([{"from": 2, "icon": "../x"}]), false)); // icons are for buttons: ignored on a widget
        assert!(no(json!([{"from": 0, "color": "red"}]), false));
        // a number pad doesn't open the way to a touchpad or free typing; a remote page has them all
        let deck = |b: Value| json!({"pages": [{"name": "A", "buttons": [b]}]});
        let pad = deck(json!({"widget": "numpad"}));
        assert!(may_add(&pad, "numpad") && may_add(&pad, "clock") && !may_add(&pad, "pad") && !may_add(&pad, "type") && !may_add(&pad, "keys"));
        assert!(may_add(&deck(json!({"widget": "type"})), "keys"));
        // the memo reads the clipboard, which typing or a remote page does not allow
        assert!(!may_add(&deck(json!({"widget": "type"})), "memo") && !may_add(&json!({"pages": [{"name": "R", "type": "remote"}]}), "memo"));
        assert!(!may_add(&pad, "memo") && may_add(&deck(json!({"widget": "memo"})), "memo") && !may_add(&deck(json!({"widget": "memo"})), "type"));
        // named inside a widget's settings, or an action, it is no widget
        let hidden = deck(json!({"widget": "clock", "opt": {"a": {"widget": "type"}, "b": [{"widget": "pad"}], "buttons": [{"widget": "numpad"}]}}));
        assert!(["pad", "type", "keys", "numpad"].iter().all(|k| !may_add(&hidden, k)) && !has_widget(&hidden, &["type", "pad", "numpad"]));
        assert!(has_widget(&json!({"pages": [{"name": "M", "sections": [{"name": "S", "buttons": [null, {"widget": "pad"}]}]}]}), &["pad"]));
        assert!(may_add(&json!({"pages": [{"name": "R", "type": "remote"}]}), "pad"));
    }
}

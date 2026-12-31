//! Color themes. The stylesheets are written in one palette (near black, grays, an orange
//! accent); a theme recolors them as they are served: every gray is moved onto the theme's own
//! light-to-dark ramp and tinted with its hue, and the orange family becomes the theme's accent.
//! The night clock keeps its black, which is what protects the screen.

use serde_json::{json, Value};
use std::sync::RwLock;

static CURRENT: RwLock<String> = RwLock::new(String::new());

/// One theme: grays go from `black` (what #000 becomes: the background) to `white` (what #fff
/// becomes: the text), as lightness 0..1; their tint goes from hsl hue/saturation `dark` at the
/// black end to `light` at the white end. The accent is hsl(`acc`). Most are taken from
/// well-known open palettes (Nord, Gruvbox, Everforest, Catppuccin, Tokyo Night, Solarized).
pub struct Theme {
    pub key: &'static str,
    pub ko: &'static str,
    pub en: &'static str,
    dark: (f64, f64),
    light: (f64, f64),
    black: f64,
    white: f64,
    acc: (f64, f64, f64),
}

pub const THEMES: &[Theme] = &[
    Theme { key: "nord", ko: "Nord", en: "Nord", dark: (220.0, 0.16), light: (219.0, 0.28), black: 0.21, white: 0.89, acc: (193.0, 0.43, 0.67) },
    Theme { key: "gruvbox", ko: "Gruvbox", en: "Gruvbox", dark: (20.0, 0.05), light: (43.0, 0.55), black: 0.145, white: 0.80, acc: (39.0, 0.73, 0.52) },
    Theme { key: "everforest", ko: "Everforest", en: "Everforest", dark: (206.0, 0.13), light: (41.0, 0.32), black: 0.19, white: 0.75, acc: (83.0, 0.33, 0.63) },
    Theme { key: "mocha", ko: "Catppuccin Mocha", en: "Catppuccin Mocha", dark: (240.0, 0.21), light: (226.0, 0.64), black: 0.15, white: 0.88, acc: (267.0, 0.84, 0.81) },
    Theme { key: "tokyo", ko: "Tokyo Night", en: "Tokyo Night", dark: (235.0, 0.19), light: (229.0, 0.73), black: 0.13, white: 0.86, acc: (221.0, 0.89, 0.72) },
    Theme { key: "solarized", ko: "Solarized Light", en: "Solarized Light", dark: (44.0, 0.65), light: (196.0, 0.13), black: 0.94, white: 0.32, acc: (205.0, 0.69, 0.49) },
    Theme { key: "latte", ko: "Catppuccin Latte", en: "Catppuccin Latte", dark: (220.0, 0.23), light: (234.0, 0.16), black: 0.95, white: 0.30, acc: (266.0, 0.85, 0.58) },
    Theme { key: "paper", ko: "종이 라이트", en: "Paper light", dark: (38.0, 0.30), light: (38.0, 0.30), black: 0.92, white: 0.15, acc: (19.0, 0.48, 0.46) },
];

/// Skins (deck "skin") change the whole tablet: picture, letters, key shapes and widgets come from
/// web/skins.css, and these colors go under everything else. A skin stands in for theme, look and bg.
pub const SKINS: &[Theme] = &[
    Theme { key: "najeon", ko: "자개장", en: "Mother-of-pearl", dark: (18.0, 0.22), light: (36.0, 0.30), black: 0.05, white: 0.91, acc: (330.0, 0.48, 0.80) },
    Theme { key: "radar", ko: "관제탑 레이더", en: "Radar room", dark: (158.0, 0.42), light: (146.0, 0.42), black: 0.045, white: 0.84, acc: (41.0, 0.95, 0.60) },
    Theme { key: "note", ko: "손그림 노트", en: "Sketchbook", dark: (46.0, 0.30), light: (228.0, 0.18), black: 0.95, white: 0.17, acc: (9.0, 0.78, 0.58) },
    Theme { key: "hanji", ko: "한지와 먹", en: "Ink on hanji", dark: (40.0, 0.28), light: (30.0, 0.12), black: 0.92, white: 0.13, acc: (8.0, 0.8, 0.38) },
    Theme { key: "dancheong", ko: "단청", en: "Dancheong", dark: (168.0, 0.52), light: (42.0, 0.28), black: 0.09, white: 0.93, acc: (38.0, 0.78, 0.56) },
    Theme { key: "celadon", ko: "청자", en: "Celadon", dark: (148.0, 0.16), light: (154.0, 0.28), black: 0.86, white: 0.14, acc: (155.0, 0.4, 0.27) },
    Theme { key: "blueprint", ko: "청사진", en: "Blueprint", dark: (214.0, 0.76), light: (208.0, 0.35), black: 0.13, white: 0.96, acc: (196.0, 0.88, 0.68) },
    Theme { key: "hifi", ko: "하이파이 앰프", en: "Hi-fi amplifier", dark: (34.0, 0.16), light: (38.0, 0.24), black: 0.08, white: 0.92, acc: (36.0, 0.95, 0.56) },
    Theme { key: "lcd", ko: "흑백 액정", en: "Pocket LCD", dark: (74.0, 0.32), light: (84.0, 0.4), black: 0.74, white: 0.13, acc: (82.0, 0.44, 0.17) },
    Theme { key: "neon", ko: "네온 골목", en: "Neon alley", dark: (224.0, 0.34), light: (196.0, 0.22), black: 0.04, white: 0.94, acc: (330.0, 0.95, 0.62) },
    Theme { key: "chalk", ko: "칠판", en: "Chalkboard", dark: (152.0, 0.34), light: (45.0, 0.22), black: 0.13, white: 0.94, acc: (48.0, 0.92, 0.74) },
    Theme { key: "walnut", ko: "월넛과 황동", en: "Walnut and brass", dark: (26.0, 0.38), light: (40.0, 0.32), black: 0.07, white: 0.91, acc: (40.0, 0.62, 0.58) },
    Theme { key: "subway", ko: "지하철 표지판", en: "Platform sign", dark: (218.0, 0.24), light: (214.0, 0.16), black: 0.1, white: 0.96, acc: (42.0, 0.93, 0.56) },
    Theme { key: "jogakbo", ko: "조각보", en: "Jogakbo patchwork", dark: (38.0, 0.22), light: (28.0, 0.18), black: 0.94, white: 0.15, acc: (352.0, 0.72, 0.34) },
    Theme { key: "porcelain", ko: "청화백자", en: "Blue and white porcelain", dark: (212.0, 0.18), light: (220.0, 0.65), black: 0.95, white: 0.17, acc: (220.0, 0.72, 0.36) },
    Theme { key: "flap", ko: "출발 안내판", en: "Departure board", dark: (40.0, 0.08), light: (42.0, 0.18), black: 0.07, white: 0.93, acc: (47.0, 0.96, 0.5) },
    Theme { key: "denim", ko: "데님", en: "Denim", dark: (218.0, 0.46), light: (38.0, 0.32), black: 0.12, white: 0.93, acc: (30.0, 0.78, 0.6) },
    Theme { key: "comic", ko: "만화책", en: "Comic book", dark: (48.0, 0.65), light: (35.0, 0.18), black: 0.92, white: 0.13, acc: (4.0, 0.86, 0.52) },
    Theme { key: "jelly", ko: "젤리", en: "Jelly candy", dark: (345.0, 0.55), light: (332.0, 0.72), black: 0.95, white: 0.16, acc: (338.0, 0.8, 0.46) },
    Theme { key: "glass", ko: "스테인드글라스", en: "Stained glass", dark: (230.0, 0.34), light: (40.0, 0.24), black: 0.05, white: 0.94, acc: (39.0, 0.88, 0.55) },
    Theme { key: "concrete", ko: "노출 콘크리트", en: "Raw concrete", dark: (35.0, 0.05), light: (40.0, 0.06), black: 0.24, white: 0.94, acc: (20.0, 0.98, 0.59) },
    Theme { key: "herbarium", ko: "식물 표본첩", en: "Herbarium", dark: (40.0, 0.3), light: (38.0, 0.18), black: 0.93, white: 0.15, acc: (96.0, 0.38, 0.26) },
    Theme { key: "seachart", ko: "바다 지도", en: "Sea chart", dark: (44.0, 0.32), light: (215.0, 0.32), black: 0.93, white: 0.14, acc: (328.0, 0.78, 0.34) },
    Theme { key: "cassette", ko: "카세트테이프", en: "Cassette tape", dark: (25.0, 0.28), light: (36.0, 0.36), black: 0.1, white: 0.92, acc: (22.0, 0.88, 0.55) },
    Theme { key: "terrazzo", ko: "테라초", en: "Terrazzo", dark: (38.0, 0.28), light: (34.0, 0.12), black: 0.94, white: 0.14, acc: (39.0, 0.58, 0.42) },
];

// themes that were renamed: the open palette each one followed
fn alias(k: &str) -> &str {
    match k { "charcoal" => "gruvbox", "slate" => "nord", "sage" => "everforest", _ => k }
}

// the stylesheets' own accent: #e8a33d
const BASE_ACC: (f64, f64, f64) = (36.0, 0.79, 0.57);

pub fn set_from(cfg: &Value) {
    let t = alias(cfg.get("theme").and_then(Value::as_str).unwrap_or(""));
    let skin = cfg.get("skin").and_then(Value::as_str).unwrap_or("");
    let t = if SKINS.iter().any(|x| x.key == skin) { skin } else if THEMES.iter().any(|x| x.key == t) { t } else { "" };
    *CURRENT.write().unwrap() = t.to_string();
}

/// The theme in use, or None for the original black one.
pub fn current() -> Option<&'static Theme> {
    let k = CURRENT.read().unwrap();
    THEMES.iter().chain(SKINS).find(|t| t.key == k.as_str())
}

pub fn key() -> String {
    CURRENT.read().unwrap().clone()
}

/// Whether there is a color theme (not a skin) of this name.
pub fn known(k: &str) -> bool {
    THEMES.iter().any(|t| t.key == k)
}

/// For the editor: the themes to pick from, with what it needs to recolor its own preview.
pub fn list_json() -> Value {
    let lang = crate::i18n::code();
    Value::Array(THEMES.iter().chain(SKINS).map(|t| json!({
        "skin": SKINS.iter().any(|s| s.key == t.key), "key": t.key, "name": crate::i18n::name(lang, t.ko, t.en),
        "dark": [t.dark.0, t.dark.1], "light": [t.light.0, t.light.1], "black": t.black, "white": t.white, "acc": [t.acc.0, t.acc.1, t.acc.2],
    })).collect())
}

/// For the web demo: every theme with its name in each language, and the program's version.
pub fn demo_json() -> Value {
    json!({
        "version": env!("CARGO_PKG_VERSION"),
        "themes": THEMES.iter().chain(SKINS).map(|t| json!({
            "skin": SKINS.iter().any(|s| s.key == t.key),
            "key": t.key, "names": crate::i18n::CODES.iter().map(|l| (l.to_string(), json!(crate::i18n::name(l, t.ko, t.en)))).collect::<serde_json::Map<_, _>>(),
            "dark": [t.dark.0, t.dark.1], "light": [t.light.0, t.light.1], "black": t.black, "white": t.white, "acc": [t.acc.0, t.acc.1, t.acc.2],
        })).collect::<Vec<_>>(),
    })
}

/// A color as the current theme draws it ("#rrggbb" in, "#rrggbb" out); anything else unchanged.
pub fn color(c: &str) -> String {
    match (current(), parse_hex(c)) {
        (Some(t), Some((r, g, b))) => hex(map(t, r, g, b)),
        _ => c.to_string(),
    }
}

/// web/skins.css with only the rules of skin `key`, and those that belong to no skin.
pub fn only_skin(text: &str, key: &str) -> String {
    // ".skin-najeon" and not ".skin-najeon2"
    let names = |sel: &str| sel.match_indices(".skin-").map(|(i, m)| sel[i + m.len()..].split(|c: char| !c.is_ascii_alphanumeric()).next().unwrap_or("").to_string()).collect::<Vec<_>>();
    let mut out = String::with_capacity(text.len() / 8);
    let (mut rest, mut depth, mut start) = (text, 0usize, 0usize);
    let (mut i, mut open, mut quote) = (0usize, 0usize, None::<u8>);
    while i < rest.len() {
        let b = rest.as_bytes();
        match (quote, b[i]) {
            (Some(q), c) => {
                if c == b'\\' { i += 1; } else if c == q { quote = None; }
            }
            (None, b'/') if b.get(i + 1) == Some(&b'*') => {
                let end = rest[i + 2..].find("*/").map_or(rest.len(), |e| i + 2 + e + 2);
                if depth == 0 && rest[start..i].trim().is_empty() {
                    // a comment between rules is left out, and the next rule starts after it
                    rest = &rest[end..];
                    (i, start) = (0, 0);
                } else {
                    i = end;
                }
                continue;
            }
            (None, c @ (b'"' | b'\'')) => quote = Some(c),
            (None, b'{') => {
                if depth == 0 { open = i; }
                depth += 1;
            }
            (None, b'}') if depth == 0 => start = i + 1, // one too many
            (None, b'}') => {
                depth = depth.saturating_sub(1);
                if depth == 0 {
                    let of = names(&rest[start..open]);
                    // a skin's own movements are named "sk-KEY-..."
                    let moves = rest[start..open].trim().strip_prefix("@keyframes sk-").map(|n| n.split('-').next().unwrap_or(""));
                    if moves.map_or(of.is_empty() || of.iter().any(|n| n == key), |k| k == key) {
                        out.push_str(rest[start..=i].trim());
                        out.push('\n');
                    }
                    start = i + 1;
                }
            }
            _ => {}
        }
        i += 1;
    }
    out
}

/// Recolors a stylesheet: hex and rgb()/rgba() colors inside declaration blocks, except the
/// night screen's.
pub fn css(text: &str) -> String {
    let Some(t) = current() else { return text.to_string() };
    let mut out = String::with_capacity(text.len() + 256);
    // where the open block's body starts, whether to skip it, and whether its colors keep their hue
    let mut block: Option<(usize, bool, bool)> = None;
    let mut sel_start = 0;
    let mut chars = text.char_indices().peekable();
    let mut in_comment = false;
    while let Some((i, ch)) = chars.next() {
        if in_comment {
            out.push(ch);
            if ch == '*' && text[i + 1..].starts_with('/') { out.push('/'); chars.next(); in_comment = false; }
            continue;
        }
        if ch == '/' && text[i + 1..].starts_with('*') { in_comment = true; out.push(ch); continue; }
        match ch {
            '{' => {
                let sel = &out[sel_start..];
                let skip = sel.contains("#night") || sel.contains("#n-");
                // the button kinds' colors (.cat-*) tell kinds apart: they keep their hue in every theme
                let keep = sel.contains(".cat-");
                out.push(ch);
                block = Some((out.len(), skip, keep));
                sel_start = out.len();
            }
            '}' => {
                if let Some((start, skip, keep)) = block.take() {
                    if !skip {
                        let body = recolor_decls(t, &out[start..], keep);
                        out.truncate(start);
                        out.push_str(&body);
                    }
                }
                out.push(ch);
                sel_start = out.len();
            }
            _ => out.push(ch),
        }
    }
    out
}

fn recolor_decls(t: &Theme, s: &str, keep: bool) -> String {
    let map = |t: &Theme, r: f64, g: f64, b: f64| if keep { map_keep_hue(t, r, g, b) } else { map(t, r, g, b) };
    let b = s.as_bytes();
    let mut out = String::with_capacity(s.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'#' {
            let n = b[i + 1..].iter().take_while(|c| c.is_ascii_hexdigit()).count();
            let word_after = b.get(i + 1 + n).is_some_and(|c| c.is_ascii_alphanumeric() || *c == b'-' || *c == b'_');
            if (n == 3 || n == 6) && !word_after {
                if let Some((r, g, bl)) = parse_hex(&s[i..i + 1 + n]) {
                    out.push_str(&hex(map(t, r, g, bl)));
                    i += 1 + n;
                    continue;
                }
            }
        }
        if s[i..].starts_with("rgb") {
            if let Some(close) = s[i..].find(')') {
                let inner = &s[i..i + close];
                if let Some(open) = inner.find('(') {
                    let parts: Vec<f64> = inner[open + 1..].split(',').filter_map(|p| p.trim().parse().ok()).collect();
                    if parts.len() >= 3 {
                        let (r, g, bl) = map(t, parts[0] / 255.0, parts[1] / 255.0, parts[2] / 255.0);
                        let (r, g, bl) = ((r * 255.0).round(), (g * 255.0).round(), (bl * 255.0).round());
                        if parts.len() >= 4 { out.push_str(&format!("rgba({r}, {g}, {bl}, {})", parts[3])); }
                        else { out.push_str(&format!("rgb({r}, {g}, {bl})")); }
                        i += close + 1;
                        continue;
                    }
                }
            }
        }
        let ch = s[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

fn parse_hex(c: &str) -> Option<(f64, f64, f64)> {
    let h = c.strip_prefix('#').filter(|h| h.bytes().all(|b| b.is_ascii_hexdigit()))?;
    let v = |s: &str| u8::from_str_radix(s, 16).ok().map(|x| x as f64 / 255.0);
    match h.len() {
        3 => {
            let d: Vec<String> = h.chars().map(|c| format!("{c}{c}")).collect();
            Some((v(&d[0])?, v(&d[1])?, v(&d[2])?))
        }
        6 => Some((v(&h[0..2])?, v(&h[2..4])?, v(&h[4..6])?)),
        _ => None,
    }
}

fn hex((r, g, b): (f64, f64, f64)) -> String {
    let c = |x: f64| (x.clamp(0.0, 1.0) * 255.0).round() as u8;
    format!("#{:02x}{:02x}{:02x}", c(r), c(g), c(b))
}

/// The heart of it: one color (0..1 rgb) as the theme draws it.
fn map(t: &Theme, r: f64, g: f64, b: f64) -> (f64, f64, f64) {
    let (h, s, l) = to_hsl(r, g, b);
    let ramp = |l: f64| t.black + (t.white - t.black) * l;
    let dark_theme = t.black < t.white;
    if s < 0.25 || l < 0.03 || l > 0.97 {
        // a gray: onto the theme's ramp, its tint shifting from the dark end's to the light end's
        let (hue, sat) = tint(t, l);
        return from_hsl(hue, sat, ramp(l));
    }
    if (15.0..=60.0).contains(&h) {
        // the orange family: the accent, or a surface tinted with it
        let h2 = (t.acc.0 + (h - BASE_ACC.0)).rem_euclid(360.0);
        let s2 = (s * t.acc.1 / BASE_ACC.1).min(1.0);
        let l2 = if l >= 0.4 { (t.acc.2 + (l - BASE_ACC.2)).clamp(0.2, 0.85) } else { ramp(l) };
        return from_hsl(h2, if l >= 0.4 { s2 } else { s2.min(0.35) }, l2);
    }
    // other colors (red for errors, green for "connected"...): keep the hue; dark surfaces follow
    // the ramp, bright ones stay readable on the theme's background
    let l2 = if l < 0.35 { ramp(l) } else if dark_theme { l } else { l.min(0.45) };
    from_hsl(h, if l < 0.35 { s.min(0.35) } else { s }, l2)
}

/// The grays' hue and saturation at lightness `l` (0 = black end, 1 = white end).
fn tint(t: &Theme, l: f64) -> (f64, f64) {
    let mut d = t.light.0 - t.dark.0;
    if d > 180.0 { d -= 360.0 } else if d < -180.0 { d += 360.0 }
    ((t.dark.0 + d * l).rem_euclid(360.0), t.dark.1 + (t.light.1 - t.dark.1) * l)
}

/// Like map, but a colored surface keeps its own hue (only its lightness follows the theme).
fn map_keep_hue(t: &Theme, r: f64, g: f64, b: f64) -> (f64, f64, f64) {
    let (h, s, l) = to_hsl(r, g, b);
    if s < 0.08 {
        return map(t, r, g, b);
    }
    let ramp = |l: f64| t.black + (t.white - t.black) * l;
    let dark_theme = t.black < t.white;
    if l < 0.35 {
        // a tinted button background: as far from the theme's background as it was from black
        let base = ramp(0.0);
        let l2 = if dark_theme { base + l * 0.8 } else { (base - l * 0.35).max(0.55) };
        return from_hsl(h, s.min(0.4), l2);
    }
    // its icon color: on a light theme, darker so it reads on the light button
    from_hsl(h, s, if dark_theme { l } else { (1.0 - l).max(0.3).min(0.45) })
}

fn to_hsl(r: f64, g: f64, b: f64) -> (f64, f64, f64) {
    let (mx, mn) = (r.max(g).max(b), r.min(g).min(b));
    let l = (mx + mn) / 2.0;
    if mx == mn { return (0.0, 0.0, l); }
    let d = mx - mn;
    let s = if l > 0.5 { d / (2.0 - mx - mn) } else { d / (mx + mn) };
    let h = if mx == r { (g - b) / d + if g < b { 6.0 } else { 0.0 } } else if mx == g { (b - r) / d + 2.0 } else { (r - g) / d + 4.0 };
    (h * 60.0, s, l)
}

fn from_hsl(h: f64, s: f64, l: f64) -> (f64, f64, f64) {
    if s == 0.0 { return (l, l, l); }
    let q = if l < 0.5 { l * (1.0 + s) } else { l + s - l * s };
    let p = 2.0 * l - q;
    let f = |t: f64| {
        let t = t.rem_euclid(1.0);
        if t < 1.0 / 6.0 { p + (q - p) * 6.0 * t } else if t < 0.5 { q } else if t < 2.0 / 3.0 { p + (q - p) * (2.0 / 3.0 - t) * 6.0 } else { p }
    };
    let h = h / 360.0;
    (f(h + 1.0 / 3.0), f(h), f(h - 1.0 / 3.0))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn odd_colors_are_no_colors() {
        assert!(["#가나", "#한", "#12", "", "red", "#12345g"].iter().all(|c| parse_hex(c).is_none()));
        assert!(parse_hex("#fff").is_some() && parse_hex("#1a2B3c").is_some());
    }

    #[test]
    fn one_skin_of_the_stylesheet() {
        let css = std::fs::read_to_string(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../web/skins.css")).unwrap();
        let none = only_skin(&css, "");
        assert!(!none.contains(".skin-"));
        let count = |t: &str, k: &str| t.matches(&format!(".skin-{k}")).count();
        for s in SKINS {
            let one = only_skin(&css, s.key);
            assert_eq!(one.matches('{').count(), one.matches('}').count(), "{}", s.key);
            // every rule of this skin is there, and next to nothing of the others
            assert!(count(&one, s.key) > 20 && count(&one, s.key) + 3 >= count(&css, s.key), "{}: {} of {}", s.key, count(&one, s.key), count(&css, s.key));
            assert!(one.matches(".skin-").count() <= count(&one, s.key) + 40, "{}", s.key);
            assert!(one.len() < css.len() / 3, "{} {}", s.key, one.len());
        }
        assert_eq!(only_skin("/* .skin-a { */ .skin-a b, .skin-c { x: \"}\" } .skin-ab { y: 1 } @keyframes k { from { z: 0 } } p { q: 2 }", "a"),
                   ".skin-a b, .skin-c { x: \"}\" }\n@keyframes k { from { z: 0 } }\np { q: 2 }\n");
        assert_eq!(only_skin(".skin-b /* c */ i { x: 1 } .skin-a u { x: \"\\\"}\" } p{y:1}", "a"), ".skin-a u { x: \"\\\"}\" }\np{y:1}\n");
        assert_eq!(only_skin("}}}{ p{y:1}", "a"), "");
        assert_eq!(only_skin("@keyframes sk-a-x { to { z: 0 } } @keyframes sk-ab-x { to { z: 1 } }", "a"), "@keyframes sk-a-x { to { z: 0 } }\n");
    }
}

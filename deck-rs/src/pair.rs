//! Pairing: the tablet opens just the address, asks to connect, and the PC shows a 6-digit
//! number (tray balloon, and in the tray menu). Typing it on the tablet hands over the key,
//! which the tablet keeps. "Disconnect all" in the tray makes a new key.

use crate::util::{self, Res};
use std::sync::Mutex;
use std::time::{Duration, Instant};

const VALID_FOR: Duration = Duration::from_secs(120);
const MAX_TRIES: u32 = 5;
/// After too many wrong numbers no new number is made for this long.
const LOCKOUT: Duration = Duration::from_secs(60);
/// A repeated request re-shows the balloon at most this often.
const RESHOW_AFTER: Duration = Duration::from_secs(15);

struct Pending {
    code: String,
    made: Instant,
    shown: Instant,
    tries: u32,
}

struct State {
    pending: Option<Pending>,
    locked_until: Option<Instant>,
}

static STATE: Mutex<State> = Mutex::new(State { pending: None, locked_until: None });

fn new_code() -> String {
    let mut raw = [0u8; 4];
    let _ = getrandom::fill(&mut raw);
    format!("{:06}", u32::from_le_bytes(raw) % 1_000_000)
}

/// "123456" -> "123 456", easier to read off the screen.
fn spaced(code: &str) -> String {
    format!("{} {}", &code[..3], &code[3..])
}

fn show(code: &str) {
    crate::tray::balloon(
        &crate::tr!("아이패드 연결 번호", "Tablet pairing number"),
        &crate::tr!("{}\n아이패드에 이 번호를 입력하세요 (2분 동안 유효)", "{}\nEnter this number on the tablet (valid for 2 minutes)", spaced(code)),
    );
}

/// The number waiting to be typed, for the tray menu.
pub fn pending_code() -> Option<String> {
    let s = STATE.lock().unwrap();
    s.pending.as_ref().filter(|p| p.made.elapsed() < VALID_FOR).map(|p| spaced(&p.code))
}

/// The tablet asks to connect: make a number (or keep the one still valid) and show it on the PC.
/// The balloon is shown after the lock is let go: drawing the tray icon reads the number too.
pub fn start(from: &str) -> Res<()> {
    let to_show = pick_code(from)?;
    if let Some(code) = to_show {
        show(&code);
    }
    Ok(())
}

fn pick_code(from: &str) -> Res<Option<String>> {
    let mut s = STATE.lock().unwrap();
    if let Some(t) = s.locked_until {
        if t > Instant::now() {
            return Err(crate::tr!("번호를 여러 번 틀렸어요. 1분 뒤에 다시 해 주세요", "Too many wrong numbers. Try again in a minute"));
        }
        s.locked_until = None;
    }
    Ok(match s.pending.as_mut().filter(|p| p.made.elapsed() < VALID_FOR) {
        Some(p) if p.shown.elapsed() >= RESHOW_AFTER => {
            p.shown = Instant::now();
            Some(p.code.clone())
        }
        Some(_) => None,
        None => {
            let code = new_code();
            crate::log!("pairing requested from {from}");
            s.pending = Some(Pending { code: code.clone(), made: Instant::now(), shown: Instant::now(), tries: 0 });
            Some(code)
        }
    })
}

/// The tablet sends the number it was given; on a match it gets the key.
pub fn finish(code: &str, from: &str) -> Res<String> {
    let code: String = code.chars().filter(char::is_ascii_digit).collect();
    let mut s = STATE.lock().unwrap();
    let Some(p) = s.pending.as_mut().filter(|p| p.made.elapsed() < VALID_FOR) else {
        s.pending = None;
        return Err(crate::tr!("번호가 만료됐어요. 다시 요청해 주세요", "The number expired. Ask for a new one"));
    };
    p.tries += 1;
    if util::same_secret(&code, &p.code) {
        s.pending = None;
        drop(s); // the balloon redraws the tray icon, which reads STATE
        crate::log!("tablet paired: {from}");
        crate::tray::balloon(&crate::tr!("아이패드 연결됨", "Tablet connected"), &crate::tr!("{from} 기기가 연결됐어요", "{from} is now connected"));
        return Ok(crate::http::token());
    }
    if p.tries >= MAX_TRIES {
        s.pending = None;
        s.locked_until = Some(Instant::now() + LOCKOUT);
        crate::log!("pairing: too many wrong numbers from {from}");
        return Err(crate::tr!("번호를 5번 틀렸어요. 1분 뒤에 다시 요청해 주세요", "Wrong 5 times. Ask for a new number in a minute"));
    }
    Err(crate::tr!("번호가 틀렸어요 ({}번 남음)", "Wrong number ({} tries left)", MAX_TRIES - p.tries))
}

/// Tray "disconnect all": a new key, so every paired tablet has to pair again.
pub fn revoke_all() {
    let token = util::new_token();
    crate::http::set_token(token);
    STATE.lock().unwrap().pending = None;
    crate::log!("all tablets disconnected (new key)");
}

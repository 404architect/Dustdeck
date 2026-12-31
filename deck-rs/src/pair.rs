//! Pairing: the tablet opens just the address, asks to connect, and the PC shows a 6-digit
//! number (tray balloon, and in the tray menu). Typing it on the tablet hands over the key,
//! which the tablet keeps. "Disconnect all" in the tray makes a new key.

use crate::util::{self, Res};
use std::collections::BTreeMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

const VALID_FOR: Duration = Duration::from_secs(120);
/// Wrong numbers one device may send, and all together, so that one can't use up another's.
const MAX_TRIES: u32 = 5;
const MAX_ALL: u32 = 20;
const FORGET: Duration = Duration::from_secs(3600);
/// After too many wrong numbers no new number is made for this long; twice as long each time in a row, up to MAX_LOCKOUT.
const LOCKOUT: Duration = Duration::from_secs(60);
const MAX_LOCKOUT: Duration = Duration::from_secs(16 * 60);
/// A repeated request re-shows the balloon at most this often.
const RESHOW_AFTER: Duration = Duration::from_secs(15);

struct Pending {
    code: String,
    made: Instant,
    shown: Instant,
}

struct State {
    pending: Option<Pending>,
    /// wrong numbers by device, and all together. They outlive the number they were meant for: a few guesses
    /// at each new number would add up otherwise. Forgotten when a tablet gets in, or after FORGET without one.
    tries: BTreeMap<String, u32>,
    all: u32,
    last_wrong: Option<Instant>,
    /// devices that sent too many: until when, and how many times in a row. "" is everyone.
    locks: BTreeMap<String, (Instant, u32)>,
}

static STATE: Mutex<State> = Mutex::new(State { pending: None, tries: BTreeMap::new(), all: 0, last_wrong: None, locks: BTreeMap::new() });

fn new_code() -> String {
    let mut raw = [0u8; 4];
    getrandom::fill(&mut raw).expect("no random numbers");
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

/// "Make a pairing number" in the editor: whoever sits at the PC need not wait for a lockout to end.
pub fn start_here() -> Res<()> {
    {
        let mut s = STATE.lock().unwrap();
        forgive(&mut s);
        s.pending = None; // a new number, not one that was guessed at
    }
    start("the editor")
}

/// "3" for the messages: whole minutes left, at least one.
fn minutes(d: Duration) -> u64 {
    d.as_secs().div_ceil(60).max(1)
}

fn forgive(s: &mut State) {
    s.locks.clear();
    s.tries.clear();
    s.all = 0;
    s.last_wrong = None;
}

/// How long this device still has to wait.
fn locked(s: &State, from: &str) -> Option<Duration> {
    let now = Instant::now();
    ["", from].iter().filter_map(|k| s.locks.get(*k)).filter(|l| l.0 > now).map(|l| l.0 - now).max()
}

/// One more lockout for this device ("": for everyone): twice as long as its last one.
fn lock(s: &mut State, who: &str) -> Duration {
    if s.locks.len() > 200 {
        s.locks.retain(|k, l| k.is_empty() || l.0 > Instant::now());
    }
    let l = s.locks.entry(who.to_string()).or_insert((Instant::now(), 0));
    let wait = (LOCKOUT * 2u32.pow(l.1.min(4))).min(MAX_LOCKOUT);
    *l = (Instant::now() + wait, l.1 + 1);
    wait
}

fn pick_code(from: &str) -> Res<Option<String>> {
    let mut s = STATE.lock().unwrap();
    if let Some(left) = locked(&s, from) {
        return Err(crate::tr!("번호를 여러 번 틀렸어요. {m}분 뒤에 다시 해 주세요", "Too many wrong numbers. Try again in {m} min", m = minutes(left)));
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
            s.pending = Some(Pending { code: code.clone(), made: Instant::now(), shown: Instant::now() });
            Some(code)
        }
    })
}

/// The tablet sends the number it was given; on a match it gets the key.
pub fn finish(code: &str, from: &str) -> Res<String> {
    let code: String = code.chars().filter(char::is_ascii_digit).collect();
    let mut s = STATE.lock().unwrap();
    if let Some(left) = locked(&s, from) {
        return Err(crate::tr!("번호를 여러 번 틀렸어요. {m}분 뒤에 다시 해 주세요", "Too many wrong numbers. Try again in {m} min", m = minutes(left)));
    }
    let Some(p) = s.pending.as_ref().filter(|p| p.made.elapsed() < VALID_FOR) else {
        s.pending = None;
        return Err(crate::tr!("번호가 만료됐어요. 다시 요청해 주세요", "The number expired. Ask for a new one"));
    };
    if util::same_secret(&code, &p.code) {
        s.pending = None;
        forgive(&mut s);
        drop(s); // the balloon redraws the tray icon, which reads STATE
        crate::log!("tablet paired: {from}");
        crate::tray::balloon(&crate::tr!("아이패드 연결됨", "Tablet connected"), &crate::tr!("{from} 기기가 연결됐어요", "{from} is now connected"));
        return Ok(crate::http::token());
    }
    if s.last_wrong.is_some_and(|t| t.elapsed() > FORGET) {
        forgive(&mut s);
    }
    s.last_wrong = Some(Instant::now());
    let mine = s.tries.get(from).copied().unwrap_or(0) + 1;
    s.tries.insert(from.to_string(), mine);
    // a device that was locked out before has used up its share of what all may send: alone it can't lock the others out
    if !s.locks.contains_key(from) {
        s.all += 1;
    }
    let all = s.all;
    if mine < MAX_TRIES && all < MAX_ALL {
        return Err(crate::tr!("번호가 틀렸어요 ({}번 남음)", "Wrong number ({} tries left)", MAX_TRIES - mine));
    }
    // the number stays good for the others, until they were too many
    let wait = lock(&mut s, if all >= MAX_ALL { "" } else { from });
    if all >= MAX_ALL {
        s.pending = None;
        s.tries.clear();
        s.all = 0;
        s.locks.retain(|k, _| k.is_empty()); // from here on every device counts again
    } else {
        s.tries.remove(from);
    }
    crate::log!("pairing: too many wrong numbers from {from}");
    Err(crate::tr!("번호를 5번 틀렸어요. {m}분 뒤에 다시 요청해 주세요", "Wrong 5 times. Ask for a new number in {m} min", m = minutes(wait)))
}

/// Tray "disconnect all": a new key, so every paired tablet has to pair again.
pub fn revoke_all() {
    let token = util::new_token();
    crate::http::set_token(token);
    STATE.lock().unwrap().pending = None;
    crate::log!("all tablets disconnected (new key)");
}

#[cfg(test)]
mod tests {
    use super::*;

    /// One test, since they share STATE. No number is shown: pick_code only makes it.
    #[test]
    fn wrong_numbers_add_up() {
        let wrong = |from: &str| {
            pick_code(from)?;
            let good = pending_code().unwrap();
            finish(if good == "000 000" { "111111" } else { "000000" }, from).map(|_| ())
        };
        let new_number = || STATE.lock().unwrap().pending = None;
        // four, then a new number, then one more: locked, and only this device
        (0..4).for_each(|_| assert!(wrong("a").is_err()));
        new_number();
        assert!(locked(&STATE.lock().unwrap(), "a").is_none());
        assert!(wrong("a").is_err() && locked(&STATE.lock().unwrap(), "a").is_some());
        assert!(pick_code("a").is_err() && pick_code("b").is_ok() && pending_code().is_some());
        // its lockouts over, it goes on alone: the others are not locked out
        for _ in 0..30 {
            if let Some(l) = STATE.lock().unwrap().locks.get_mut("a") {
                l.0 = Instant::now();
            }
            assert!(wrong("a").is_err());
        }
        assert!(pick_code("b").is_ok());
        // many devices with a few each, over several numbers: everyone waits
        for d in 0..5 {
            new_number();
            (0..3).for_each(|_| assert!(wrong(&format!("d{d}")).is_err()));
        }
        assert!(pick_code("someone else").is_err() && pending_code().is_none());
        // the next time takes longer, and forgiving ends it all
        let first = locked(&STATE.lock().unwrap(), "").unwrap();
        assert!(lock(&mut STATE.lock().unwrap(), "") > first);
        forgive(&mut STATE.lock().unwrap());
        assert!(pick_code("a").is_ok());
        new_number();
    }
}

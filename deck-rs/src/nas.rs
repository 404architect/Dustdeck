//! NAS power: Wake-on-LAN to turn it on, and the Synology DSM web API to shut it down or
//! restart it.
//!
//! The DSM account lives in nas.json next to deck.json, written by the user and never sent
//! to the tablet: {"host": "192.168.0.10", "port": 5000, "account": "...", "password": "..."}.
//! The account must be in the administrators group and must not use 2-step verification.

use crate::util::{self, OrMsg, Res};
use serde_json::Value;
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream, UdpSocket};
use std::time::Duration;

/// Sends the Wake-on-LAN "magic packet" (6 x FF, then the MAC 16 times) to the whole LAN.
pub fn wake(mac: &str) -> Res<()> {
    let bytes: Vec<u8> = mac
        .split(|c| c == ':' || c == '-')
        .map(|h| u8::from_str_radix(h.trim(), 16))
        .collect::<Result<_, _>>()
        .map_err(|_| crate::tr!("MAC 주소 형식이 이상해요: {mac}", "That MAC address looks wrong: {mac}"))?;
    if bytes.len() != 6 {
        return Err(crate::tr!("MAC 주소 형식이 이상해요: {mac}", "That MAC address looks wrong: {mac}"));
    }
    let mut packet = vec![0xFFu8; 6];
    for _ in 0..16 {
        packet.extend_from_slice(&bytes);
    }
    let sock = UdpSocket::bind(format!("{}:0", util::lan_ip())).or_else(|_| UdpSocket::bind("0.0.0.0:0")).msg()?;
    sock.set_broadcast(true).msg()?;
    let lan = util::lan_ip();
    let subnet = match lan.rsplit_once('.') {
        Some((net, _)) => format!("{net}.255"),
        None => "255.255.255.255".into(),
    };
    let mut sent = false;
    for target in ["255.255.255.255".to_string(), subnet] {
        for port in [9, 7] {
            sent |= sock.send_to(&packet, format!("{target}:{port}")).is_ok();
        }
    }
    if sent { Ok(()) } else { Err(crate::tr!("켜는 신호를 보내지 못했어요", "Couldn't send the wake-up signal")) }
}

/// After a refused login, nas.json's change time: until the file changes, no further login is
/// tried, since every failed login moves the NAS closer to blocking this PC (DSM auto block).
static REFUSED: std::sync::Mutex<Option<std::time::SystemTime>> = std::sync::Mutex::new(None);

fn nas_json_mtime() -> Option<std::time::SystemTime> {
    std::fs::metadata(util::path("nas.json")).and_then(|m| m.modified()).ok()
}

fn settings() -> Res<(String, u16, String, String)> {
    let text = std::fs::read_to_string(util::path("nas.json"))
        .map_err(|_| crate::tr!("nas.json이 없어요 (README의 NAS 설정을 봐 주세요)", "No nas.json (see NAS setup in the README)"))?;
    let v: Value = serde_json::from_str(&text).map_err(|_| crate::tr!("nas.json 형식이 잘못됐어요", "nas.json is not valid JSON"))?;
    let port = v.get("port").and_then(Value::as_u64).unwrap_or(5000) as u16;
    let (host, account, password) = (util::s(&v, "host"), util::s(&v, "account"), util::s(&v, "password"));
    if host.is_empty() || account.is_empty() || password.is_empty() {
        return Err(crate::tr!("nas.json에 host, account, password를 채워 주세요", "Fill in host, account and password in nas.json"));
    }
    Ok((host.to_string(), port, account.to_string(), password.to_string()))
}

fn form_encode(s: &str) -> String {
    let mut out = String::new();
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => out.push(b as char),
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

/// One POST to DSM's entry.cgi over the LAN; the body stays out of URLs and logs.
fn dsm(host: &str, port: u16, fields: &[(&str, &str)]) -> Res<Value> {
    let body: Vec<String> = fields.iter().map(|(k, v)| format!("{k}={}", form_encode(v))).collect();
    let body = body.join("&");
    let addr: SocketAddr = format!("{host}:{port}").parse().map_err(|_| crate::tr!("NAS 주소가 이상해요: {host}", "That NAS address looks wrong: {host}"))?;
    let mut s = TcpStream::connect_timeout(&addr, Duration::from_secs(3)).map_err(|_| crate::tr!("NAS에 연결할 수 없어요 (꺼져 있나요?)", "Can't reach the NAS (is it off?)"))?;
    s.set_read_timeout(Some(Duration::from_secs(10))).msg()?;
    let req = format!(
        "POST /webapi/entry.cgi HTTP/1.0\r\nHost: {host}:{port}\r\nContent-Type: application/x-www-form-urlencoded\r\nContent-Length: {}\r\n\r\n{body}",
        body.len()
    );
    s.write_all(req.as_bytes()).msg()?;
    let mut resp = Vec::new();
    let _ = s.read_to_end(&mut resp);
    let text = String::from_utf8_lossy(&resp);
    let json = text.split_once("\r\n\r\n").map(|(_, b)| b).unwrap_or("");
    serde_json::from_str(json).map_err(|_| crate::tr!("NAS 응답을 읽지 못했어요", "Couldn't read the NAS's answer"))
}

fn login_error(code: i64) -> String {
    match code {
        400 => crate::tr!("NAS 계정이나 비밀번호가 틀렸어요", "Wrong NAS account or password"),
        401 => crate::tr!("NAS 계정이 사용 중지 상태예요", "The NAS account is disabled"),
        402 => crate::tr!("이 계정은 권한이 없어요", "This account isn't allowed to do that"),
        403 | 404 | 406 => crate::tr!("2단계 인증을 쓰는 계정은 안 돼요", "Accounts with 2-step verification can't be used"),
        407 => crate::tr!("NAS가 이 PC를 차단했어요 (자동 차단 목록 확인)", "The NAS blocked this PC (check its auto-block list)"),
        // not about the account: the NAS was busy, often because it is already shutting down
        c => crate::tr!("NAS가 지금 로그인을 받지 않아요 (코드 {c}). 이미 꺼지는 중일 수 있어요", "The NAS isn't taking logins right now (code {c}). It may already be shutting down"),
    }
}

/// "shutdown" or "reboot".
pub fn power(cmd: &str) -> Res<()> {
    if cmd != "shutdown" && cmd != "reboot" {
        return Err(crate::tr!("잘못된 NAS 명령", "Unknown NAS command"));
    }
    let (host, port, account, password) = settings()?;
    if let Some(t) = *REFUSED.lock().unwrap() {
        if nas_json_mtime() == Some(t) {
            return Err(crate::tr!("지난번 NAS 로그인이 거절됐어요. nas.json을 고쳐 저장한 뒤 다시 눌러 주세요", "The last NAS login was refused. Fix nas.json, save it, then try again"));
        }
    }
    let login = dsm(&host, port, &[("api", "SYNO.API.Auth"), ("version", "6"), ("method", "login"),
                                    ("account", &account), ("passwd", &password), ("session", "dustdeck"), ("format", "sid")])?;
    if login.get("success") != Some(&Value::Bool(true)) {
        let code = login.pointer("/error/code").and_then(Value::as_i64).unwrap_or(0);
        // only a refusal about the account itself stops further tries; another code (499 while
        // the NAS is going down after an earlier press) says nothing about the password
        if matches!(code, 400 | 401 | 403 | 404 | 406 | 407) {
            *REFUSED.lock().unwrap() = nas_json_mtime();
        }
        crate::log!("nas login refused: code {code}");
        return Err(login_error(code));
    }
    *REFUSED.lock().unwrap() = None;
    let sid = login.pointer("/data/sid").and_then(Value::as_str).unwrap_or("").to_string();
    let r = dsm(&host, port, &[("api", "SYNO.Core.System"), ("version", "1"), ("method", cmd), ("_sid", &sid)])?;
    if r.get("success") == Some(&Value::Bool(true)) {
        crate::log!("nas {cmd} requested");
        return Ok(());
    }
    let _ = dsm(&host, port, &[("api", "SYNO.API.Auth"), ("version", "6"), ("method", "logout"), ("session", "dustdeck"), ("_sid", &sid)]);
    match r.pointer("/error/code").and_then(Value::as_i64).unwrap_or(0) {
        105 => Err(crate::tr!("이 계정은 관리자 권한이 없어요", "This account isn't an administrator")),
        c => Err(crate::tr!("NAS가 거절했어요 (코드 {c})", "The NAS refused (code {c})")),
    }
}

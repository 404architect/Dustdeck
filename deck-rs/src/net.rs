//! HTTP(S) requests through WinHTTP, Windows' own client (no extra library; follows the
//! system proxy settings). Used by the update check and by "http" buttons (webhooks, Home
//! Assistant and the like).

use crate::util;

pub struct Response {
    pub status: u32,
    pub body: Vec<u8>,
}

/// The parts WinHTTP wants: (https?, host, port, path with query).
fn split_url(url: &str) -> Result<(bool, String, u16, String), String> {
    let bad = || crate::tr!("주소가 올바르지 않아요: {url}", "Not a valid address: {url}");
    let (secure, rest) = if let Some(r) = url.strip_prefix("https://") {
        (true, r)
    } else if let Some(r) = url.strip_prefix("http://") {
        (false, r)
    } else {
        return Err(bad());
    };
    let (hostport, path) = match rest.find(['/', '?']) {
        Some(i) if rest[i..].starts_with('/') => (&rest[..i], rest[i..].to_string()),
        Some(i) => (&rest[..i], format!("/{}", &rest[i..])),
        None => (rest, "/".to_string()),
    };
    let (host, port) = match hostport.rsplit_once(':') {
        Some((h, p)) if !h.contains(':') || h.ends_with(']') => (h.to_string(), p.parse::<u16>().map_err(|_| bad())?),
        _ => (hostport.to_string(), if secure { 443 } else { 80 }),
    };
    if host.is_empty() {
        return Err(bad());
    }
    Ok((secure, host, port, path))
}

/// One request. headers: ("Name", "value") pairs. Waits at most `timeout_s` seconds. Reads at
/// most about 4 MB of the answer.
pub fn request(method: &str, url: &str, headers: &[(String, String)], body: Option<&[u8]>, timeout_s: i32) -> Result<Response, String> {
    fetch(method, url, headers, body, timeout_s, 4 << 20)
}

/// A file download (the update zip): like a GET request, reading up to 100 MB.
pub fn download(url: &str, timeout_s: i32) -> Result<Response, String> {
    fetch("GET", url, &[], None, timeout_s, 100 << 20)
}

fn fetch(method: &str, url: &str, headers: &[(String, String)], body: Option<&[u8]>, timeout_s: i32, max: usize) -> Result<Response, String> {
    use windows::core::PCWSTR;
    use windows::Win32::Networking::WinHttp::*;
    let (secure, host, port, path) = split_url(url)?;
    // a "User-Agent" among the headers names the client itself (WinHTTP sets it per session)
    let ua = headers.iter().find(|(k, _)| k.eq_ignore_ascii_case("user-agent")).map(|(_, v)| v.clone());
    let agent = util::wide(&ua.unwrap_or_else(|| format!("Dustdeck/{}", env!("CARGO_PKG_VERSION"))));
    let host_w = util::wide(&host);
    let path_w = util::wide(&path);
    let verb = util::wide(method);
    let head: String = headers.iter().filter(|(k, _)| !k.eq_ignore_ascii_case("user-agent")).map(|(k, v)| format!("{k}: {v}\r\n")).collect();
    let head_w: Vec<u16> = head.encode_utf16().collect();
    let t = timeout_s.max(1) * 1000;
    unsafe {
        let session = WinHttpOpen(PCWSTR(agent.as_ptr()), WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY, PCWSTR::null(), PCWSTR::null(), 0);
        if session.is_null() {
            return Err("WinHttpOpen failed".into());
        }
        let _ = WinHttpSetTimeouts(session, t, t, t, t);
        let mut handles = vec![session];
        let result = (|| {
            let conn = WinHttpConnect(session, PCWSTR(host_w.as_ptr()), port, 0);
            if conn.is_null() {
                return Err(crate::tr!("{host}에 연결할 수 없어요", "Can't reach {host}"));
            }
            handles.push(conn);
            let flags = if secure { WINHTTP_FLAG_SECURE } else { WINHTTP_OPEN_REQUEST_FLAGS(0) };
            let req = WinHttpOpenRequest(conn, PCWSTR(verb.as_ptr()), PCWSTR(path_w.as_ptr()), PCWSTR::null(), PCWSTR::null(), std::ptr::null(), flags);
            if req.is_null() {
                return Err("cannot make the request".to_string());
            }
            handles.push(req);
            let (ptr, len) = match body {
                Some(b) => (Some(b.as_ptr().cast()), b.len() as u32),
                None => (None, 0),
            };
            WinHttpSendRequest(req, if head_w.is_empty() { None } else { Some(&head_w) }, ptr, len, len, 0)
                .map_err(|e| crate::tr!("{host}에 보내지 못했어요: {}", "Couldn't send to {host}: {}", why(&e)))?;
            WinHttpReceiveResponse(req, std::ptr::null_mut())
                .map_err(|e| crate::tr!("{host}에서 답이 없어요: {}", "No answer from {host}: {}", why(&e)))?;
            let mut status = 0u32;
            let mut n = 4u32;
            WinHttpQueryHeaders(req, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER, PCWSTR::null(), Some((&mut status as *mut u32).cast()), &mut n, std::ptr::null_mut())
                .map_err(|e| e.message())?;
            let mut out = Vec::new();
            let mut buf = vec![0u8; 16 * 1024];
            loop {
                let mut got = 0u32;
                WinHttpReadData(req, buf.as_mut_ptr().cast(), buf.len() as u32, &mut got).map_err(|e| e.message())?;
                if got == 0 || out.len() > max {
                    break;
                }
                out.extend_from_slice(&buf[..got as usize]);
            }
            Ok(Response { status, body: out })
        })();
        for h in handles.into_iter().rev() {
            let _ = WinHttpCloseHandle(h);
        }
        result
    }
}

/// WinHTTP's errors have no text in the system message table: name the usual ones.
fn why(e: &windows::core::Error) -> String {
    match (e.code().0 as u32) & 0xFFFF {
        12002 => crate::tr!("시간이 초과됐어요", "timed out"),
        12007 => crate::tr!("그런 주소를 찾을 수 없어요", "no such host"),
        12029 => crate::tr!("연결할 수 없어요 (꺼져 있거나 막혀 있어요)", "can't connect (off or blocked)"),
        12030 | 12152 => crate::tr!("연결이 끊겼어요", "the connection dropped"),
        12175 | 12045 | 12038 | 12037 | 12057 => crate::tr!("보안 인증서 문제예요", "certificate problem"),
        n => {
            let m = e.message();
            if m.trim().is_empty() { format!("WinHTTP {n}") } else { m }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::split_url;

    #[test]
    fn urls() {
        assert_eq!(split_url("http://ha.local:8123/api/x?y=1").unwrap(), (false, "ha.local".into(), 8123, "/api/x?y=1".into()));
        assert_eq!(split_url("https://example.com").unwrap(), (true, "example.com".into(), 443, "/".into()));
        assert_eq!(split_url("http://10.0.0.2?a=b").unwrap(), (false, "10.0.0.2".into(), 80, "/?a=b".into()));
        assert!(split_url("ftp://x").is_err());
    }
}

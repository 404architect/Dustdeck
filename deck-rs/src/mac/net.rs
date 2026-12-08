//! macOS twin of net.rs: web requests through `curl`, which ships with macOS and follows the
//! system proxy settings. Used by the update check, the live chat and "http" buttons.

use std::io::Write;
use std::process::{Command, Stdio};

pub struct Response {
    pub status: u32,
    pub body: Vec<u8>,
}

/// One request. headers: ("Name", "value") pairs. Waits at most `timeout_s` seconds.
pub fn request(method: &str, url: &str, headers: &[(String, String)], body: Option<&[u8]>, timeout_s: i32) -> Result<Response, String> {
    if !url.starts_with("http://") && !url.starts_with("https://") {
        return Err(crate::tr!("주소가 올바르지 않아요: {url}", "Not a valid address: {url}"));
    }
    let mut cmd = Command::new("curl");
    cmd.args(["-sS", "-L", "--max-time", &timeout_s.max(1).to_string(), "-X", method, "-o", "-", "-w", "\n%{http_code}"]);
    for (k, v) in headers {
        cmd.arg("-H").arg(format!("{k}: {v}"));
    }
    if body.is_some() {
        cmd.args(["--data-binary", "@-"]);
    }
    cmd.arg(url).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = cmd.spawn().map_err(|e| e.to_string())?;
    if let Some(mut stdin) = child.stdin.take() {
        if let Some(b) = body {
            let b = b.to_vec();
            // written from a thread: a big body must not block against curl's own output
            std::thread::spawn(move || {
                let _ = stdin.write_all(&b);
            });
        }
    }
    let out = child.wait_with_output().map_err(|e| e.to_string())?;
    if !out.status.success() {
        let why = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(match out.status.code() {
            Some(6) => crate::tr!("그런 주소를 찾을 수 없어요", "no such host"),
            Some(7) => crate::tr!("연결할 수 없어요 (꺼져 있거나 막혀 있어요)", "can't connect (off or blocked)"),
            Some(28) => crate::tr!("시간이 초과됐어요", "timed out"),
            Some(35 | 51 | 58 | 60) => crate::tr!("보안 인증서 문제예요", "certificate problem"),
            _ if why.is_empty() => "curl failed".to_string(),
            _ => why,
        });
    }
    // the body, then "\n" and the status code written by -w
    let mut body = out.stdout;
    let cut = body.iter().rposition(|&c| c == b'\n').ok_or("bad curl output")?;
    let status = String::from_utf8_lossy(&body[cut + 1..]).trim().parse::<u32>().map_err(|_| "bad curl output".to_string())?;
    body.truncate(cut);
    Ok(Response { status, body })
}

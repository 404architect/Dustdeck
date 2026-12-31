//! Yeelight LAN control (TCP 55443, JSON lines) and SSDP discovery. Lamps need LAN control on.

use crate::util::{self, num, OrMsg, Res};
use serde_json::{json, Map, Value};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream, UdpSocket};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};

const PORT: u16 = 55443;

#[derive(Default)]
struct Inner {
    found: HashMap<String, Value>, // yeelight id -> {id, ip, model, name, ...}
    state: Map<String, Value>,     // configured name -> {ok, on, bright, ct}
    last_discover: Option<Instant>,
}

pub struct Lights {
    inner: Mutex<Inner>,
}

pub static LIGHTS: std::sync::LazyLock<Lights> =
    std::sync::LazyLock::new(|| Lights { inner: Mutex::new(Inner::default()) });

impl Lights {
    pub fn discover(&self, timeout: f64) -> Vec<Value> {
        let msg = b"M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1982\r\nMAN: \"ssdp:discover\"\r\nST: wifi_bulb\r\n\r\n";
        // Binding to the LAN address makes the multicast leave through the LAN interface.
        let sock = UdpSocket::bind(format!("{}:0", util::lan_ip())).or_else(|_| UdpSocket::bind("0.0.0.0:0"));
        let Ok(sock) = sock else { return vec![] };
        let _ = sock.set_multicast_ttl_v4(2);
        let _ = sock.set_read_timeout(Some(Duration::from_millis(300)));
        let target: SocketAddr = "239.255.255.250:1982".parse().unwrap();
        let mut found: HashMap<String, Value> = HashMap::new();
        let end = Instant::now() + Duration::from_secs_f64(timeout);
        let mut sends = 0;
        let mut buf = [0u8; 4096];
        while Instant::now() < end {
            if sends < 3 {
                let _ = sock.send_to(msg, target);
                sends += 1;
            }
            let Ok((n, _)) = sock.recv_from(&mut buf) else { continue };
            let text = String::from_utf8_lossy(&buf[..n]);
            let mut headers = HashMap::new();
            for line in text.split("\r\n").skip(1) {
                if let Some((k, v)) = line.split_once(':') {
                    headers.insert(k.trim().to_lowercase(), v.trim().to_string());
                }
            }
            let loc = headers.get("location").cloned().unwrap_or_default();
            let Some(rest) = loc.strip_prefix("yeelight://") else { continue };
            let ip = rest.split(':').next().unwrap_or("").to_string();
            let id = headers.get("id").cloned().unwrap_or_else(|| ip.clone());
            let g = |k: &str| headers.get(k).cloned().unwrap_or_default();
            found.insert(id.clone(), json!({"id": id, "ip": ip, "model": g("model"), "name": g("name"),
                                             "power": g("power"), "bright": g("bright")}));
        }
        let mut inner = self.inner.lock().unwrap();
        inner.found.extend(found.clone());
        inner.last_discover = Some(Instant::now());
        found.into_values().collect()
    }

    fn resolve(&self, name: &str, cfg: &Value) -> Res<String> {
        let lc = cfg.get("lights").and_then(|l| l.get(name)).ok_or(crate::tr!("deck.json에 없는 조명: {name}", "No light named {name} in deck.json"))?;
        if !util::s(lc, "ip").is_empty() {
            return Ok(util::s(lc, "ip").to_string());
        }
        let id = util::s(lc, "id").to_string();
        let stale = {
            let inner = self.inner.lock().unwrap();
            !inner.found.contains_key(&id) && inner.last_discover.map_or(true, |t| t.elapsed().as_secs() > 10)
        };
        if stale {
            self.discover(2.0);
        }
        let inner = self.inner.lock().unwrap();
        inner.found.get(&id).map(|v| util::s(v, "ip").to_string()).ok_or(crate::tr!("조명을 찾지 못함: {name}", "Light not found: {name}"))
    }

    /// A light that can't be reached may have a new address by now: it is looked for again next time.
    fn call(&self, ip: &str, method: &str, params: Value) -> Res<Value> {
        self.ask(ip, method, params).inspect_err(|_| self.inner.lock().unwrap().found.retain(|_, v| util::s(v, "ip") != ip))?
    }

    /// Outer error: not reached. Inner error: the light itself said no.
    fn ask(&self, ip: &str, method: &str, params: Value) -> Res<Res<Value>> {
        let timeout = Duration::from_secs(2);
        let addr: SocketAddr = format!("{ip}:{PORT}").parse().msg()?;
        let mut s = TcpStream::connect_timeout(&addr, timeout).msg()?;
        s.set_read_timeout(Some(Duration::from_millis(500))).msg()?;
        let line = json!({"id": 1, "method": method, "params": params}).to_string() + "\r\n";
        s.write_all(line.as_bytes()).msg()?;
        let end = Instant::now() + timeout;
        let mut buf: Vec<u8> = vec![];
        let mut chunk = [0u8; 4096];
        while Instant::now() < end {
            let n = match s.read(&mut chunk) {
                Ok(0) => break,
                Ok(n) => n,
                Err(e) if matches!(e.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) => continue,
                Err(e) => return Err(e.to_string()),
            };
            buf.extend_from_slice(&chunk[..n]);
            while let Some(pos) = buf.windows(2).position(|w| w == b"\r\n") {
                let line: Vec<u8> = buf.drain(..pos + 2).collect();
                let Ok(msg) = serde_json::from_slice::<Value>(&line[..pos]) else { continue };
                if msg.get("id") == Some(&json!(1)) {
                    // anything else is a "props" notification
                    if let Some(err) = msg.get("error") {
                        return Ok(Err(err.get("message").and_then(Value::as_str).unwrap_or("yeelight error").to_string()));
                    }
                    return Ok(Ok(msg.get("result").cloned().unwrap_or(Value::Null)));
                }
            }
        }
        Err(crate::tr!("조명 응답 없음", "The light didn't answer"))
    }

    fn refresh(&self, name: &str, cfg: &Value) {
        let st = (|| -> Res<Value> {
            let ip = self.resolve(name, cfg)?;
            let r = self.call(&ip, "get_prop", json!(["power", "bright", "ct"]))?;
            let at = |i: usize| r.get(i).and_then(Value::as_str).unwrap_or("").to_string();
            Ok(json!({"ok": true, "on": at(0) == "on", "bright": at(1).parse::<i64>().unwrap_or(0),
                      "ct": at(2).parse::<i64>().unwrap_or(0)}))
        })()
        .unwrap_or_else(|e| json!({"ok": false, "error": e}));
        self.inner.lock().unwrap().state.insert(name.to_string(), st);
    }

    fn names(cfg: &Value) -> Vec<String> {
        cfg.get("lights").and_then(Value::as_object).map(|m| m.keys().cloned().collect()).unwrap_or_default()
    }

    pub fn snapshot(&self) -> Value {
        Value::Object(self.inner.lock().unwrap().state.clone())
    }

    pub fn run(&'static self, action: &Value, cfg: &Value) -> Res<()> {
        let names = match action.get("light") {
            Some(Value::String(n)) if n == "all" || n == "*" => Self::names(cfg),
            Some(Value::String(n)) => vec![n.clone()],
            Some(Value::Array(a)) => a.iter().filter_map(Value::as_str).map(String::from).collect(),
            _ => vec![],
        };
        let cmd = action.get("cmd").and_then(Value::as_str).unwrap_or("toggle").to_string();
        let val = action.get("value").cloned().unwrap_or(Value::Null);
        let dur = num(action.get("duration")).unwrap_or(300.0) as i64;
        let handles: Vec<_> = names
            .into_iter()
            .map(|name| {
                let (cmd, val, cfg) = (cmd.clone(), val.clone(), cfg.clone());
                thread::spawn(move || {
                    let r = self.one(&name, &cmd, &val, dur, &cfg);
                    self.refresh(&name, &cfg);
                    r.map_err(|e| format!("{name}: {e}"))
                })
            })
            .collect();
        let errors: Vec<String> = handles.into_iter().filter_map(|h| h.join().ok()?.err()).collect();
        if errors.is_empty() { Ok(()) } else { Err(errors.join("; ")) }
    }

    fn one(&self, name: &str, cmd: &str, val: &Value, dur: i64, cfg: &Value) -> Res<()> {
        let ip = self.resolve(name, cfg)?;
        let v = || num(Some(val)).map(|x| x as i64).ok_or_else(|| crate::tr!("value가 숫자가 아니에요", "value is not a number"));
        let on = || self.call(&ip, "set_power", json!(["on", "smooth", dur]));
        match cmd {
            "toggle" => self.call(&ip, "toggle", json!([]))?,
            "on" => on()?,
            "off" => self.call(&ip, "set_power", json!(["off", "smooth", dur]))?,
            "bright" => {
                on()?;
                self.call(&ip, "set_bright", json!([v()?.clamp(1, 100), "smooth", dur]))?
            }
            "bright_step" => self.call(&ip, "adjust_bright", json!([v()?.clamp(-100, 100), dur]))?,
            "ct" => {
                on()?;
                self.call(&ip, "set_ct_abx", json!([v()?.clamp(1700, 6500), "smooth", dur]))?
            }
            "color" => {
                on()?;
                let hex = val.as_str().map(|t| t.trim_start_matches('#').to_string()).unwrap_or_else(|| val.to_string());
                let rgb = i64::from_str_radix(&hex, 16).msg()?;
                self.call(&ip, "set_rgb", json!([rgb, "smooth", dur]))?
            }
            other => return Err(format!("unknown light cmd: {other}")),
        };
        Ok(())
    }

    pub fn poll_forever(&'static self) {
        loop {
            util::wait_awake();
            match util::load_config() {
                Ok((cfg, _)) => {
                    let hs: Vec<_> = Self::names(&cfg)
                        .into_iter()
                        .map(|n| {
                            let cfg = cfg.clone();
                            thread::spawn(move || self.refresh(&n, &cfg))
                        })
                        .collect();
                    for h in hs {
                        let _ = h.join();
                    }
                }
                Err(e) => crate::log!("poll error: {e}"),
            }
            thread::sleep(Duration::from_secs(4));
        }
    }
}

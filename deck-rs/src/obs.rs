//! OBS Studio control through its built-in WebSocket server (obs-websocket 5, OBS 28 and later).
//!
//! Where to connect: deck.json "obs": {"host": "127.0.0.1", "port": 4455, "password": "..."}.
//! Every field is optional; without them the server reads OBS's own WebSocket settings on this
//! PC (%APPDATA%\obs-studio\plugin_config\obs-websocket\config.json), so OBS on the same PC
//! works with nothing to set up beyond turning the WebSocket server on in OBS.
//!
//! Button action: {"type": "obs", "cmd": ...}
//!   scene (with "scene"), record, record_pause, stream, virtualcam, replay, replay_save,
//!   mute (with "input"), source (with "source", optional "scene": shows / hides it).

use crate::util::{self, Res};
use base64::Engine;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::net::{TcpStream, ToSocketAddrs};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tungstenite::{Message, WebSocket};

struct Conn {
    ws: WebSocket<TcpStream>,
    next_id: u64,
}

struct Obs {
    conn: Option<Conn>,
    /// when connecting last failed: the status poll waits a while before trying again
    failed_at: Option<Instant>,
    /// last status and when it was read
    snap: (Option<Instant>, Value),
}

static OBS: Mutex<Obs> = Mutex::new(Obs { conn: None, failed_at: None, snap: (None, Value::Null) });

fn not_running() -> String {
    crate::tr!(
        "OBS에 연결할 수 없어요. OBS를 켜고 도구 > WebSocket 서버 설정에서 서버를 켜 주세요",
        "Can't reach OBS. Start OBS and turn on Tools > WebSocket Server Settings > Enable"
    )
}

/// (host, port, password) from deck.json, filled in from OBS's own settings file.
fn settings(cfg: &Value) -> (String, u16, String) {
    let mine = cfg.get("obs").cloned().unwrap_or(Value::Null);
    #[cfg(target_os = "macos")]
    let obs_dir = std::env::var_os("HOME").map(|h| std::path::Path::new(&h).join("Library").join("Application Support"));
    #[cfg(not(target_os = "macos"))]
    let obs_dir = std::env::var_os("APPDATA");
    let theirs = obs_dir
        .map(|d| std::path::Path::new(&d).join("obs-studio").join("plugin_config").join("obs-websocket").join("config.json"))
        .and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|t| serde_json::from_str::<Value>(&t).ok())
        .unwrap_or(Value::Null);
    let host = Some(util::s(&mine, "host")).filter(|h| !h.is_empty()).unwrap_or("127.0.0.1").to_string();
    let port = mine.get("port").and_then(Value::as_u64)
        .or_else(|| theirs.get("server_port").and_then(Value::as_u64))
        .unwrap_or(4455) as u16;
    let password = if mine.get("password").is_some() {
        util::s(&mine, "password").to_string()
    } else if theirs.get("auth_required").and_then(Value::as_bool).unwrap_or(false) {
        util::s(&theirs, "server_password").to_string()
    } else {
        String::new()
    };
    (host, port, password)
}

fn sha_b64(s: &str) -> String {
    base64::engine::general_purpose::STANDARD.encode(Sha256::digest(s.as_bytes()))
}

fn read_json(ws: &mut WebSocket<TcpStream>) -> Res<Value> {
    loop {
        match ws.read() {
            Ok(Message::Text(t)) => return serde_json::from_str(t.as_ref()).map_err(|e| e.to_string()),
            Ok(Message::Close(f)) => {
                // 4009: wrong password
                if f.as_ref().is_some_and(|f| u16::from(f.code) == 4009) {
                    return Err(crate::tr!(
                        "OBS 비밀번호가 틀렸어요. deck.json의 obs.password를 확인해 주세요",
                        "Wrong OBS password. Check obs.password in deck.json"
                    ));
                }
                return Err(not_running());
            }
            Ok(_) => continue,
            Err(_) => return Err(not_running()),
        }
    }
}

fn connect(cfg: &Value) -> Res<Conn> {
    let (host, port, password) = settings(cfg);
    let addr = (host.as_str(), port).to_socket_addrs().ok().and_then(|mut a| a.next()).ok_or_else(not_running)?;
    let tcp = TcpStream::connect_timeout(&addr, Duration::from_millis(800)).map_err(|_| not_running())?;
    let _ = tcp.set_read_timeout(Some(Duration::from_secs(3)));
    let _ = tcp.set_write_timeout(Some(Duration::from_secs(3)));
    let _ = tcp.set_nodelay(true);
    let (mut ws, _) = tungstenite::client(format!("ws://{host}:{port}"), tcp).map_err(|_| not_running())?;
    let hello = read_json(&mut ws)?;
    let mut ident = json!({"rpcVersion": 1, "eventSubscriptions": 0});
    if let Some(auth) = hello.pointer("/d/authentication") {
        if password.is_empty() {
            return Err(crate::tr!(
                "OBS에 비밀번호가 걸려 있어요. deck.json에 \"obs\": {{\"password\": \"...\"}}를 넣어 주세요",
                "OBS asks for a password. Add \"obs\": {{\"password\": \"...\"}} to deck.json"
            ));
        }
        let secret = sha_b64(&format!("{password}{}", util::s(auth, "salt")));
        ident["authentication"] = json!(sha_b64(&format!("{secret}{}", util::s(auth, "challenge"))));
    }
    ws.send(Message::text(json!({"op": 1, "d": ident}).to_string())).map_err(|_| not_running())?;
    let ok = read_json(&mut ws)?;
    if ok.get("op").and_then(Value::as_u64) != Some(2) {
        return Err(not_running());
    }
    crate::log!("obs: connected to {host}:{port}");
    Ok(Conn { ws, next_id: 1 })
}

impl Conn {
    fn call(&mut self, kind: &str, data: Value) -> Res<Value> {
        let id = self.next_id.to_string();
        self.next_id += 1;
        let msg = json!({"op": 6, "d": {"requestType": kind, "requestId": id, "requestData": data}});
        self.ws.send(Message::text(msg.to_string())).map_err(|_| not_running())?;
        loop {
            let v = read_json(&mut self.ws)?;
            if v.get("op").and_then(Value::as_u64) != Some(7) || v.pointer("/d/requestId").and_then(Value::as_str) != Some(id.as_str()) {
                continue;
            }
            let st = v.pointer("/d/requestStatus").cloned().unwrap_or(Value::Null);
            if st.get("result").and_then(Value::as_bool).unwrap_or(false) {
                return Ok(v.pointer("/d/responseData").cloned().unwrap_or(Value::Null));
            }
            let code = st.get("code").and_then(Value::as_u64).unwrap_or(0);
            let comment = util::s(&st, "comment").to_string();
            return Err(match code {
                600 => crate::tr!("OBS에 그런 이름이 없어요: {comment}", "OBS has nothing by that name: {comment}"),
                501 => crate::tr!("OBS 출력이 이미 켜져 있어요", "That OBS output is already running"),
                502 => crate::tr!("OBS 출력이 켜져 있지 않아요", "That OBS output isn't running"),
                _ => crate::tr!("OBS가 거절했어요: {comment} ({code})", "OBS refused: {comment} ({code})"),
            });
        }
    }
}

/// Runs f on the open connection, connecting first if needed and once more if the old
/// connection had gone away (OBS restarted).
fn with<T>(cfg: &Value, f: impl Fn(&mut Conn) -> Res<T>) -> Res<T> {
    let mut o = OBS.lock().unwrap();
    for attempt in 0..2 {
        if o.conn.is_none() {
            match connect(cfg) {
                Ok(c) => {
                    o.conn = Some(c);
                    o.failed_at = None;
                }
                Err(e) => {
                    o.failed_at = Some(Instant::now());
                    return Err(e);
                }
            }
        }
        match f(o.conn.as_mut().unwrap()) {
            Ok(v) => return Ok(v),
            Err(e) if e == not_running() && attempt == 0 => o.conn = None,
            Err(e) => return Err(e),
        }
    }
    Err(not_running())
}

fn current_scene(c: &mut Conn) -> Res<String> {
    Ok(util::s(&c.call("GetCurrentProgramScene", json!({}))?, "currentProgramSceneName").to_string())
}

fn source_item(c: &mut Conn, scene: &str, source: &str) -> Res<i64> {
    let scene = if scene.is_empty() { current_scene(c)? } else { scene.to_string() };
    let r = c.call("GetSceneItemId", json!({"sceneName": scene, "sourceName": source}))?;
    r.get("sceneItemId").and_then(Value::as_i64).ok_or_else(not_running)
}

pub fn run(action: &Value, cfg: &Value) -> Res<()> {
    let cmd = util::s(action, "cmd");
    let simple = match cmd {
        "record" => "ToggleRecord",
        "record_pause" => "ToggleRecordPause",
        "stream" => "ToggleStream",
        "virtualcam" => "ToggleVirtualCam",
        "replay" => "ToggleReplayBuffer",
        "replay_save" => "SaveReplayBuffer",
        _ => "",
    };
    // Each command reports what it changed as (field, key, new value), so the tablet can show
    // the new state in the answer to the press instead of after the next status read.
    let r = with(cfg, |c| -> Res<(&'static str, String, Value)> {
        let flag = |v: &Value, k: &str| v.get(k).and_then(Value::as_bool);
        if !simple.is_empty() {
            let v = c.call(simple, json!({}))?;
            let field = match cmd { "record_pause" => "record_paused", "replay_save" => "", other => other_field(other) };
            return Ok((field, String::new(), flag(&v, "outputActive").map(Value::Bool).unwrap_or(Value::Null)));
        }
        match cmd {
            "scene" => {
                let scene = util::s(action, "scene");
                c.call("SetCurrentProgramScene", json!({"sceneName": scene}))?;
                Ok(("scene", String::new(), json!(scene)))
            }
            "mute" => {
                let input = util::s(action, "input");
                let v = c.call("ToggleInputMute", json!({"inputName": input}))?;
                Ok(("mute", input.to_string(), flag(&v, "inputMuted").map(Value::Bool).unwrap_or(Value::Null)))
            }
            "source" => {
                let scene = if util::s(action, "scene").is_empty() { current_scene(c)? } else { util::s(action, "scene").to_string() };
                let id = source_item(c, &scene, util::s(action, "source"))?;
                let on = c.call("GetSceneItemEnabled", json!({"sceneName": scene, "sceneItemId": id}))?;
                let on = on.get("sceneItemEnabled").and_then(Value::as_bool).unwrap_or(false);
                c.call("SetSceneItemEnabled", json!({"sceneName": scene, "sceneItemId": id, "sceneItemEnabled": !on}))?;
                Ok(("source", format!("{}/{}", util::s(action, "scene"), util::s(action, "source")), json!(!on)))
            }
            other => Err(crate::tr!("알 수 없는 OBS 명령: {other}", "Unknown OBS command: {other}")),
        }
    });
    let (field, key, value) = r?;
    let mut o = OBS.lock().unwrap();
    let snap = &mut o.snap.1;
    if !field.is_empty() && snap.get("ok").and_then(Value::as_bool) == Some(true) {
        // a toggle that doesn't say its new state: flip the old one
        let flip = |old: Option<&Value>| json!(!old.and_then(Value::as_bool).unwrap_or(false));
        if key.is_empty() {
            let v = if value.is_null() { flip(snap.get(field)) } else { value };
            snap[field] = v;
        } else {
            let v = if value.is_null() { flip(snap.pointer(&format!("/{field}/{key}"))) } else { value };
            if let Some(m) = snap.get_mut(field).and_then(Value::as_object_mut) {
                m.insert(key, v);
            }
        }
        // keep it for a few seconds: OBS takes a moment to report a starting recording as active
        o.snap.0 = Some(Instant::now() + Duration::from_secs(2));
    } else {
        o.snap.0 = None;
    }
    Ok(())
}

fn other_field(cmd: &str) -> &'static str {
    match cmd {
        "record" => "record",
        "stream" => "stream",
        "virtualcam" => "virtualcam",
        "replay" => "replay",
        _ => "",
    }
}

/// The OBS buttons in deck.json: which inputs and sources the tablet needs the state of.
fn watched(cfg: &Value) -> (bool, Vec<String>, Vec<(String, String)>) {
    let (mut any, mut inputs, mut sources) = (false, vec![], vec![]);
    let mut visit = |b: &Value| {
        any |= util::s(b, "widget") == "obs";
        let a = b.get("action").unwrap_or(&Value::Null);
        if util::s(a, "type") != "obs" {
            return;
        }
        any = true;
        match util::s(a, "cmd") {
            "mute" => inputs.push(util::s(a, "input").to_string()),
            "source" => sources.push((util::s(a, "scene").to_string(), util::s(a, "source").to_string())),
            _ => {}
        }
    };
    for p in cfg.get("pages").and_then(Value::as_array).into_iter().flatten() {
        for b in p.get("buttons").and_then(Value::as_array).into_iter().flatten() {
            visit(b);
        }
        for s in p.get("sections").and_then(Value::as_array).into_iter().flatten() {
            for b in s.get("buttons").and_then(Value::as_array).into_iter().flatten() {
                visit(b);
            }
        }
    }
    (any, inputs, sources)
}

/// What the tablet shows on OBS buttons: {ok, scene, record, record_paused, stream, virtualcam,
/// replay, mute: {input: bool}, source: {"scene/source": bool}}. Null when no button uses OBS.
/// Never waits on OBS: returns the last reading and, when it is over a second old, reads again
/// in the background (after a failed connect, only every 5 seconds).
pub fn snapshot(cfg: &Value) -> Value {
    static READING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
    use std::sync::atomic::Ordering;
    if !watched(cfg).0 {
        return Value::Null;
    }
    let (fresh, last) = {
        let o = OBS.lock().unwrap();
        let backoff = o.conn.is_none() && o.failed_at.is_some_and(|t| t.elapsed() < Duration::from_secs(5));
        (backoff || o.snap.0.is_some_and(|t| t.elapsed() < Duration::from_millis(900)), o.snap.1.clone())
    };
    if !fresh && !READING.swap(true, Ordering::SeqCst) {
        let cfg = cfg.clone();
        std::thread::spawn(move || {
            let v = read_status(&cfg);
            OBS.lock().unwrap().snap = (Some(Instant::now()), v);
            READING.store(false, Ordering::SeqCst);
        });
    }
    if last.is_null() { json!({"ok": false}) } else { last }
}

fn read_status(cfg: &Value) -> Value {
    let (_, inputs, sources) = watched(cfg);
    with(cfg, |c| {
        let active = |v: &Value, k: &str| v.get(k).and_then(Value::as_bool).unwrap_or(false);
        let rec = c.call("GetRecordStatus", json!({}))?;
        let stream = c.call("GetStreamStatus", json!({}))?;
        let vcam = c.call("GetVirtualCamStatus", json!({})).unwrap_or(Value::Null);
        let replay = c.call("GetReplayBufferStatus", json!({})).unwrap_or(Value::Null);
        let scene = current_scene(c)?;
        let mut mute = serde_json::Map::new();
        for i in &inputs {
            if let Ok(v) = c.call("GetInputMute", json!({"inputName": i})) {
                mute.insert(i.clone(), json!(active(&v, "inputMuted")));
            }
        }
        let mut src = serde_json::Map::new();
        for (sc, so) in &sources {
            let sc_name = if sc.is_empty() { scene.clone() } else { sc.clone() };
            if let Ok(id) = source_item(c, &sc_name, so) {
                if let Ok(v) = c.call("GetSceneItemEnabled", json!({"sceneName": sc_name, "sceneItemId": id})) {
                    src.insert(format!("{sc}/{so}"), json!(active(&v, "sceneItemEnabled")));
                }
            }
        }
        Ok(json!({"ok": true, "scene": scene, "record": active(&rec, "outputActive"), "record_paused": active(&rec, "outputPaused"),
                  "stream": active(&stream, "outputActive"), "virtualcam": active(&vcam, "outputActive"),
                  "replay": active(&replay, "outputActive"), "mute": mute, "source": src}))
    })
    .unwrap_or_else(|_| json!({"ok": false}))
}

/// For the editor: scenes, inputs and each scene's sources.
pub fn lists(cfg: &Value) -> Value {
    let r = with(cfg, |c| {
        let names = |v: &Value, list: &str, key: &str| -> Vec<String> {
            v.get(list).and_then(Value::as_array).into_iter().flatten().map(|x| util::s(x, key).to_string()).collect()
        };
        // OBS lists scenes bottom to top
        let mut scenes = names(&c.call("GetSceneList", json!({}))?, "scenes", "sceneName");
        scenes.reverse();
        let inputs = names(&c.call("GetInputList", json!({}))?, "inputs", "inputName");
        let mut sources = serde_json::Map::new();
        for s in &scenes {
            let mut items = names(&c.call("GetSceneItemList", json!({"sceneName": s}))?, "sceneItems", "sourceName");
            items.reverse();
            sources.insert(s.clone(), json!(items));
        }
        Ok(json!({"ok": true, "scenes": scenes, "inputs": inputs, "sources": sources}))
    });
    r.unwrap_or_else(|e| json!({"ok": false, "error": e}))
}

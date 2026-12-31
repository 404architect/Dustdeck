//! Frames per second of the program in front, for the status tab.
//!
//! Games tell Windows about every finished frame ("present"), and Windows can report those
//! calls through event tracing (ETW), the same source PresentMon and the overlay tools use.
//! A real-time trace session counts them per process while the status tab is open, and is
//! stopped with the tab's other readers 10 s after the tab is left.
//!
//! Starting a trace session needs an administrator or a member of the built-in
//! "Performance Log Users" group. Without either, `start` reports `Denied`, the tablet says
//! so, and `grant` asks Windows (one UAC prompt on the PC) to add this user to that group.
//! The group takes effect at the next sign-in.

use serde_json::{json, Value};

#[cfg(windows)]
pub use win::*;

#[cfg(not(windows))]
pub struct Session;

#[cfg(not(windows))]
pub fn start() -> Result<Session, Value> {
    Err(json!({"error": "unsupported"}))
}

#[cfg(not(windows))]
impl Session {
    pub fn reading(&mut self) -> Value {
        Value::Null
    }
}

#[cfg(not(windows))]
pub fn grant() -> crate::util::Res<()> {
    Err(crate::tr!("이 PC에서는 FPS를 볼 수 없어요", "FPS isn't available on this computer"))
}

#[cfg(windows)]
mod win {
    use super::*;
    use std::collections::HashMap;
    use std::sync::Mutex;
    use std::time::Instant;
    use windows::core::{w, GUID, PCWSTR, PWSTR};
    use windows::Win32::Foundation::{ERROR_ACCESS_DENIED, ERROR_ALREADY_EXISTS, ERROR_SUCCESS};
    use windows::Win32::System::Diagnostics::Etw::*;
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::SW_HIDE;

    const NAME: PCWSTR = w!("Dustdeck FPS");

    /// Microsoft-Windows-DXGI: Present_Start (42), PresentMultiplaneOverlay_Start (55).
    /// Direct3D 10, 11 and 12 games, and Vulkan or OpenGL ones that the driver presents through DXGI.
    const DXGI: GUID = GUID::from_u128(0xCA11C036_0102_4A2D_A6AD_F03CFED5D3C9);
    /// Microsoft-Windows-D3D9: Present_Start (1). Older games.
    const D3D9: GUID = GUID::from_u128(0x783ACA0A_790E_4D7F_8451_AA850511C6B9);
    /// Microsoft-Windows-DxgKrnl: Present (184), for programs that present straight to the
    /// kernel (some Vulkan and OpenGL). Only used for a process that sent nothing above, so a
    /// frame is never counted twice.
    const DXGKRNL: GUID = GUID::from_u128(0x802EC45A_1E99_4B83_9920_87C98277BA9D);
    const DXGKRNL_PRESENT_KEYWORD: u64 = 0x0800_0000;

    /// Per process: (frames from DXGI or D3D9, frames from the kernel).
    static COUNTS: Mutex<Option<HashMap<u32, (u32, u32)>>> = Mutex::new(None);

    unsafe extern "system" fn on_event(rec: *mut EVENT_RECORD) {
        let h = unsafe { &(*rec).EventHeader };
        let id = h.EventDescriptor.Id;
        let api = (h.ProviderId == DXGI && (id == 42 || id == 55)) || (h.ProviderId == D3D9 && id == 1);
        let kernel = h.ProviderId == DXGKRNL && id == 184;
        if !api && !kernel {
            return;
        }
        if let Some(map) = COUNTS.lock().unwrap().as_mut() {
            let c = map.entry(h.ProcessId).or_insert((0, 0));
            if api { c.0 += 1 } else { c.1 += 1 }
        }
    }

    /// EVENT_TRACE_PROPERTIES followed by room for the session name, as StartTrace wants it.
    fn properties() -> Vec<u64> {
        let size = std::mem::size_of::<EVENT_TRACE_PROPERTIES>();
        let mut buf = vec![0u64; (size + 256) / 8 + 1];
        let p = buf.as_mut_ptr() as *mut EVENT_TRACE_PROPERTIES;
        unsafe {
            (*p).Wnode.BufferSize = (buf.len() * 8) as u32;
            (*p).Wnode.Flags = WNODE_FLAG_TRACED_GUID;
            (*p).Wnode.ClientContext = 1; // QueryPerformanceCounter time stamps
            (*p).LogFileMode = EVENT_TRACE_REAL_TIME_MODE;
            (*p).FlushTimer = 1;
            (*p).LoggerNameOffset = size as u32;
        }
        buf
    }

    /// Ends the measuring, also one left running: a program that exits does not end it by itself.
    pub fn stop_session() {
        let mut props = properties();
        unsafe {
            let _ = ControlTraceW(CONTROLTRACE_HANDLE { Value: 0 }, NAME, props.as_mut_ptr() as *mut _, EVENT_TRACE_CONTROL_STOP);
        }
    }

    pub struct Session {
        handle: CONTROLTRACE_HANDLE,
        trace: PROCESSTRACE_HANDLE,
        since: Instant,
    }

    /// Start counting frames. `Err` carries what the tablet shows instead:
    /// `{"error":"denied"}` when this user may not trace, `{"error":"failed","code":n}` otherwise.
    pub fn start() -> Result<Session, Value> {
        let mut handle = CONTROLTRACE_HANDLE::default();
        let mut props = properties();
        let mut r = unsafe { StartTraceW(&mut handle, NAME, props.as_mut_ptr() as *mut _) };
        if r == ERROR_ALREADY_EXISTS {
            // Left over from a server that was killed: stop it and start ours.
            stop_session();
            props = properties();
            r = unsafe { StartTraceW(&mut handle, NAME, props.as_mut_ptr() as *mut _) };
        }
        if r == ERROR_ACCESS_DENIED {
            return Err(json!({"error": "denied"}));
        }
        if r != ERROR_SUCCESS {
            crate::log!("fps: StartTrace failed: {}", r.0);
            return Err(json!({"error": "failed", "code": r.0}));
        }
        let level = TRACE_LEVEL_INFORMATION as u8;
        let code = EVENT_CONTROL_CODE_ENABLE_PROVIDER.0;
        unsafe {
            let _ = EnableTraceEx2(handle, &DXGI, code, level, 0, 0, 0, None);
            let _ = EnableTraceEx2(handle, &D3D9, code, level, 0, 0, 0, None);
            let _ = EnableTraceEx2(handle, &DXGKRNL, code, level, DXGKRNL_PRESENT_KEYWORD, 0, 0, None);
        }
        *COUNTS.lock().unwrap() = Some(HashMap::new());
        let mut log = EVENT_TRACE_LOGFILEW {
            LoggerName: PWSTR(NAME.0 as *mut u16),
            ..Default::default()
        };
        log.Anonymous1.ProcessTraceMode = PROCESS_TRACE_MODE_REAL_TIME | PROCESS_TRACE_MODE_EVENT_RECORD;
        log.Anonymous2.EventRecordCallback = Some(on_event);
        let trace = unsafe { OpenTraceW(&mut log) };
        if trace.Value == u64::MAX {
            stop_session();
            crate::log!("fps: OpenTrace failed");
            return Err(json!({"error": "failed", "code": 0}));
        }
        // ProcessTrace delivers events until the session is stopped.
        std::thread::spawn(move || unsafe {
            let _ = ProcessTrace(&[trace], None, None);
        });
        Ok(Session { handle, trace, since: Instant::now() })
    }

    impl Session {
        /// The program in front and its frames per second since the last reading.
        pub fn reading(&mut self) -> Value {
            let secs = self.since.elapsed().as_secs_f64().max(0.2);
            self.since = Instant::now();
            let counts = COUNTS.lock().unwrap().as_mut().map(std::mem::take).unwrap_or_default();
            let fg = crate::input::foreground();
            if fg == 0 {
                return Value::Null;
            }
            let pid = crate::input::window_pid(fg);
            let pick = |&(api, kernel): &(u32, u32)| if api > 0 { api } else { kernel };
            let exe = crate::input::exe_name(pid);
            let mut frames = counts.get(&pid).map(pick).unwrap_or(0);
            if frames == 0 && !exe.is_empty() {
                // Browsers and apps built like them draw in a separate GPU process of the same program.
                frames = counts.iter()
                    .filter(|(p, _)| crate::input::exe_name(**p) == exe)
                    .map(|(_, c)| pick(c))
                    .max()
                    .unwrap_or(0);
            }
            let title: String = crate::input::window_title(fg).chars().take(60).collect();
            json!({
                "fps": if frames > 0 { Some((frames as f64 / secs).round()) } else { None },
                "app": exe.trim_end_matches(".exe"),
                "title": title,
            })
        }
    }

    impl Drop for Session {
        fn drop(&mut self) {
            let mut props = properties();
            unsafe {
                let _ = ControlTraceW(self.handle, PCWSTR::null(), props.as_mut_ptr() as *mut _, EVENT_TRACE_CONTROL_STOP);
                let _ = CloseTrace(self.trace);
            }
            *COUNTS.lock().unwrap() = None;
        }
    }

    /// Ask Windows (a UAC prompt on the PC) to put this user in "Performance Log Users".
    pub fn grant() -> crate::util::Res<()> {
        use std::os::windows::process::CommandExt;
        // The user's SID, read here: after the UAC prompt the command may run as another account.
        let out = std::process::Command::new("whoami")
            .args(["/user", "/fo", "csv", "/nh"])
            .creation_flags(0x0800_0000)
            .output()
            .map_err(|e| e.to_string())?;
        let line = String::from_utf8_lossy(&out.stdout);
        let sid = line.trim().rsplit(',').next().unwrap_or("").trim_matches('"').to_string();
        if !sid.starts_with("S-1-") || !sid[4..].chars().all(|c| c.is_ascii_digit() || c == '-') {
            return Err(crate::tr!("이 계정을 알아내지 못했어요", "Couldn't tell which account this is"));
        }
        let args = format!("-NoProfile -WindowStyle Hidden -Command Add-LocalGroupMember -SID S-1-5-32-559 -Member {sid}");
        let wide = |s: &str| s.encode_utf16().chain(Some(0)).collect::<Vec<u16>>();
        let (verb, file, params) = (wide("runas"), wide("powershell.exe"), wide(&args));
        let r = unsafe {
            ShellExecuteW(None, PCWSTR(verb.as_ptr()), PCWSTR(file.as_ptr()), PCWSTR(params.as_ptr()), PCWSTR::null(), SW_HIDE)
        };
        if r.0 as isize <= 32 {
            return Err(crate::tr!("PC에서 허락하지 않았어요", "It wasn't allowed on the PC"));
        }
        Ok(())
    }
}

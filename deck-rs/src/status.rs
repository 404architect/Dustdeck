//! PC status: CPU, memory, GPU (NVIDIA, through the driver's NVML), disks, network, uptime.
//!
//! Nothing is loaded until a tablet opens the status tab. While it is open the values are
//! read every 2 s; 10 s after the tab is left, the readers are dropped again, so the server
//! carries none of it the rest of the time.
//!
//! The NVIDIA library is read in a helper process (`dustdeck.exe --gpu`): nvml-wrapper never
//! unloads nvml.dll (about 25 MB with what it pulls in), so loading it in the server would keep
//! that memory for good. The helper is killed when the tab is left, which returns all of it.
//!
//! Frames per second come from an event trace session (see fps.rs), stopped the same way.

#[cfg(windows)]
use nvml_wrapper::Nvml;
use serde_json::{json, Value};
#[cfg(windows)]
use std::io::{BufRead, BufReader, Write};
#[cfg(windows)]
use std::os::windows::process::CommandExt;
#[cfg(windows)]
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, LazyLock, Mutex};
use std::thread;
use std::time::{Duration, Instant};
use sysinfo::{Disks, Networks, System};

/// Readers that exist only while someone looks at the tab.
struct Readers {
    sys: System,
    nets: Networks,
    gpu: Option<GpuHelper>,
    /// Frames per second of the program in front; the error to show when it can't be read.
    fps: Result<crate::fps::Session, Value>,
    last_net: Instant,
}

/// The `--gpu` helper process and the last line it printed.
struct GpuHelper {
    #[cfg(windows)]
    child: Child,
    latest: Arc<Mutex<Value>>,
}

/// macOS: no GPU reading.
#[cfg(not(windows))]
impl GpuHelper {
    fn spawn() -> Option<GpuHelper> {
        None
    }
}

#[cfg(not(windows))]
pub fn gpu_helper() {}

#[cfg(windows)]
impl GpuHelper {
    fn spawn() -> Option<GpuHelper> {
        let exe = std::env::current_exe().ok()?;
        let mut child = Command::new(exe)
            .arg("--gpu")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .creation_flags(0x0800_0000) // CREATE_NO_WINDOW
            .spawn()
            .ok()?;
        let out = child.stdout.take()?;
        let latest = Arc::new(Mutex::new(Value::Null));
        let sink = latest.clone();
        thread::spawn(move || {
            for line in BufReader::new(out).lines() {
                let Ok(line) = line else { break };
                if let Ok(v) = serde_json::from_str(&line) {
                    *sink.lock().unwrap() = v;
                }
            }
        });
        Some(GpuHelper { child, latest })
    }
}

#[cfg(windows)]
impl Drop for GpuHelper {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

/// `dustdeck.exe --gpu`: print the GPU reading as one JSON line every 2 s until the server
/// closes our stdin (or kills us).
#[cfg(windows)]
pub fn gpu_helper() {
    let nvml = Nvml::init().ok();
    // Stop by ourselves if the server goes away without killing us.
    thread::spawn(|| {
        let mut buf = String::new();
        let _ = std::io::stdin().read_line(&mut buf);
        std::process::exit(0);
    });
    let mut out = std::io::stdout();
    loop {
        if writeln!(out, "{}", gpu(nvml.as_ref())).and_then(|_| out.flush()).is_err() {
            return;
        }
        thread::sleep(Duration::from_secs(2));
    }
}

struct Sampler {
    readers: Option<Readers>,
    data: Value,
    wanted: Instant,
}

const IDLE: Duration = Duration::from_secs(10);

static STATUS: LazyLock<Mutex<Sampler>> = LazyLock::new(|| {
    Mutex::new(Sampler { readers: None, data: Value::Null, wanted: Instant::now() })
});

#[cfg(windows)]
fn gpu(nvml: Option<&Nvml>) -> Value {
    use nvml_wrapper::enum_wrappers::device::TemperatureSensor;
    let Some(d) = nvml.and_then(|n| n.device_by_index(0).ok()) else { return Value::Null };
    let mem = d.memory_info().ok();
    let mb = |b: u64| (b as f64 / 1_048_576.0).round();
    json!({
        "name": d.name().unwrap_or_default(),
        "load": d.utilization_rates().ok().map(|u| u.gpu),
        "temp": d.temperature(TemperatureSensor::Gpu).ok(),
        "mem_used": mem.as_ref().map(|m| mb(m.used)),
        "mem_total": mem.as_ref().map(|m| mb(m.total)),
        "power": d.power_usage().ok().map(|mw| (mw as f64 / 1000.0).round()),
    })
}

fn sample(r: &mut Readers) -> Value {
    r.sys.refresh_cpu_usage();
    r.sys.refresh_memory();
    r.nets.refresh(true);
    let dt = r.last_net.elapsed().as_secs_f64().max(0.5);
    r.last_net = Instant::now();
    let (mut down, mut up) = (0u64, 0u64);
    for (_, n) in &r.nets {
        down += n.received();
        up += n.transmitted();
    }
    let (disks, disks_age) = disks();
    let (used, total) = (r.sys.used_memory(), r.sys.total_memory());
    json!({
        "ok": true, "error": null,
        "cpu": (r.sys.global_cpu_usage() as f64 * 10.0).round() / 10.0, "cores": r.sys.cpus().len(),
        "mem_used": used, "mem_total": total,
        "mem_percent": if total > 0 { (used as f64 / total as f64 * 1000.0).round() / 10.0 } else { 0.0 },
        "gpu": r.gpu.as_ref().map(|g| g.latest.lock().unwrap().clone()).unwrap_or(Value::Null), "down": down as f64 / dt, "up": up as f64 / dt,
        "disks": disks, "disks_age": disks_age,
        "uptime": System::uptime(),
        "fps": match r.fps.as_mut() { Ok(f) => f.reading(), Err(e) => e.clone() },
    })
}

/// Disk space hardly moves, and asking every drive (some asleep) every 2 s is wasted work:
/// read when the tab opens, then at most every 10 minutes. Returns the list and its age in seconds.
static DISKS: Mutex<Option<(Instant, Value)>> = Mutex::new(None);
const DISKS_EVERY: Duration = Duration::from_secs(600);

fn disks() -> (Value, u64) {
    let mut cache = DISKS.lock().unwrap();
    if let Some((at, v)) = cache.as_ref() {
        if at.elapsed() < DISKS_EVERY {
            return (v.clone(), at.elapsed().as_secs());
        }
    }
    let list: Vec<Value> = Disks::new_with_refreshed_list()
        .iter()
        .filter(|d| !d.is_removable())
        .map(|d| {
            let (total, free) = (d.total_space(), d.available_space());
            let used = total.saturating_sub(free);
            let name = d.mount_point().to_string_lossy().trim_end_matches('\\').to_string();
            json!({"name": name, "used": used, "total": total,
                   "percent": if total > 0 { (used as f64 / total as f64 * 1000.0).round() / 10.0 } else { 0.0 }})
        })
        .collect();
    let v = json!(list);
    *cache = Some((Instant::now(), v.clone()));
    (v, 0)
}

/// Called by the tablet's status tab every 2 s.
pub fn snapshot() -> Value {
    let mut s = STATUS.lock().unwrap();
    s.wanted = Instant::now();
    if s.readers.is_none() {
        let mut r = Readers {
            sys: System::new(),
            nets: Networks::new_with_refreshed_list(),
            gpu: GpuHelper::spawn(),
            fps: crate::fps::start(),
            last_net: Instant::now(),
        };
        // CPU usage is a difference between two readings, so take a short first pair.
        r.sys.refresh_cpu_usage();
        thread::sleep(sysinfo::MINIMUM_CPU_UPDATE_INTERVAL);
        s.data = sample(&mut r);
        s.readers = Some(r);
        thread::spawn(|| loop {
            thread::sleep(Duration::from_secs(2));
            let mut s = STATUS.lock().unwrap();
            if s.wanted.elapsed() >= IDLE {
                // Nobody is looking: drop the readers (the GPU helper process is killed).
                s.readers = None;
                s.data = Value::Null;
                drop(s);
                crate::util::trim_memory();
                return;
            }
            if let Some(r) = s.readers.as_mut() {
                let d = sample(r);
                s.data = d;
            }
        });
    }
    s.data.clone()
}

//! Screenshots are Windows-only for now.

use crate::util::Res;
use serde_json::{json, Value};

fn no<T>() -> Res<T> {
    Err(crate::tr!("macOS에서는 아직 쓸 수 없어요", "Not available on macOS yet"))
}
pub fn take(_what: &str, _monitor: usize) -> Res<String> { no() }
pub fn region_start(_monitor: usize) -> Res<Value> { no() }
pub fn region_save(_x: f64, _y: f64, _w: f64, _h: f64) -> Res<String> { no() }
pub fn region_cancel() {}
pub fn repeat_start(_what: &str, _monitor: usize, _every: u32, _count: u32) -> Res<()> { no() }
pub fn repeat_stop() {}
pub fn scroll_shot() -> Res<String> { no() }
pub fn state() -> Value { json!({"ok": false, "error": crate::tr!("macOS에서는 아직 쓸 수 없어요", "Not available on macOS yet")}) }
pub fn image(_name: &str, _max: usize) -> Res<Vec<u8>> { no() }
pub fn copy(_name: &str) -> Res<()> { no() }
pub fn show(_name: &str) -> Res<()> { no() }
pub fn delete(_name: &str) -> Res<()> { no() }
pub fn dir() -> std::path::PathBuf { std::path::PathBuf::new() }

//! Monitor layouts are Windows-only for now.

use crate::util::Res;
use serde_json::Value;

pub fn capture() -> Res<Value> {
    Err(crate::tr!("macOS에서는 아직 쓸 수 없어요", "Not available on macOS yet"))
}

pub fn apply(_layout: &Value) -> Res<()> {
    Err(crate::tr!("macOS에서는 아직 쓸 수 없어요", "Not available on macOS yet"))
}

pub fn keep() {}

pub fn undo() -> Res<()> {
    Ok(())
}

pub fn waiting() -> Option<u64> {
    None
}

pub fn screens() -> Vec<Value> {
    vec![]
}

pub fn set_brightness(_id: &str, _percent: u32) -> Res<()> {
    Err(crate::tr!("macOS에서는 아직 쓸 수 없어요", "Not available on macOS yet"))
}

pub fn set_hdr(_id: &str, _on: bool) -> Res<()> {
    Err(crate::tr!("macOS에서는 아직 쓸 수 없어요", "Not available on macOS yet"))
}

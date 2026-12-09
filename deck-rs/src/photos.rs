//! The photo frame: pictures from a folder on the PC behind the tablet's idle clock. deck.json:
//! "photos": {"folder": "C:\\Users\\me\\Pictures\\Frame", "seconds": 30}. The tablet asks for the
//! list, then for each picture made to fit its screen (a JPEG, turned upright as the camera
//! recorded it). It keeps the ones it has, so the frame goes on with the PC off.

use crate::util::{self, Res};
use serde_json::{json, Value};
use std::path::PathBuf;

const KINDS: [&str; 7] = ["jpg", "jpeg", "png", "bmp", "gif", "webp", "heic"];
/// at most this many pictures in one round (newest first)
const MAX: usize = 300;

fn folder(cfg: &Value) -> Option<PathBuf> {
    let f = cfg.get("photos").map(|p| util::expand_env(util::s(p, "folder")))?;
    (!f.trim().is_empty()).then(|| PathBuf::from(f.trim()))
}

/// {"ok", "list": [file names], "seconds"}; {"ok": true, "list": []} when no folder is set.
pub fn list(cfg: &Value) -> Value {
    let Some(dir) = folder(cfg) else { return json!({"ok": true, "list": []}) };
    let seconds = cfg["photos"]["seconds"].as_u64().filter(|s| *s >= 5).unwrap_or(30);
    let Ok(entries) = std::fs::read_dir(&dir) else {
        return json!({"ok": false, "error": crate::tr!("사진 폴더를 열 수 없어요: {}", "Can't open the photo folder: {}", dir.display())});
    };
    let mut files: Vec<(std::time::SystemTime, String)> = entries
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().to_string();
            let ext = name.rsplit('.').next()?.to_lowercase();
            let meta = e.metadata().ok()?;
            (meta.is_file() && KINDS.contains(&ext.as_str())).then(|| (meta.modified().unwrap_or(std::time::UNIX_EPOCH), name))
        })
        .collect();
    files.sort_by(|a, b| b.0.cmp(&a.0));
    files.truncate(MAX);
    json!({"ok": true, "list": files.into_iter().map(|(_, n)| n).collect::<Vec<_>>(), "seconds": seconds})
}

/// One picture from the folder, fitted within w x h, as JPEG bytes.
pub fn picture(cfg: &Value, name: &str, w: u32, h: u32) -> Res<Vec<u8>> {
    // a bare file name in that folder, nothing else
    if name.is_empty() || name.contains(['/', '\\', ':']) || name.starts_with('.') {
        return Err("bad name".into());
    }
    let dir = folder(cfg).ok_or("no photo folder")?;
    let path = dir.join(name);
    fit(&path.to_string_lossy(), w.clamp(200, 2560), h.clamp(200, 2560))
}

#[cfg(not(windows))]
fn fit(_path: &str, _w: u32, _h: u32) -> Res<Vec<u8>> {
    Err(crate::tr!("사진 액자는 윈도우에서만 돼요", "The photo frame works on Windows only"))
}

/// Decodes with Windows Imaging (any format Windows can open), turns it upright (EXIF
/// orientation), scales it down to fit and encodes a JPEG.
#[cfg(windows)]
fn fit(path: &str, w: u32, h: u32) -> Res<Vec<u8>> {
    use crate::util::OrMsg;
    use windows::core::{w, Interface, HSTRING};
    use windows::Win32::Foundation::GENERIC_READ;
    use windows::Win32::Graphics::Imaging::*;
    use windows::Win32::System::Com::StructuredStorage::{IPropertyBag2, PROPBAG2, PROPVARIANT};
    use windows::Win32::System::Com::{CoCreateInstance, IStream, CLSCTX_INPROC_SERVER, STATFLAG_NONAME, STREAM_SEEK_SET};
    use windows::Win32::System::Variant::VARIANT;
    util::com_init();
    unsafe {
        let f: IWICImagingFactory = CoCreateInstance(&CLSID_WICImagingFactory, None, CLSCTX_INPROC_SERVER).msg()?;
        let dec = f.CreateDecoderFromFilename(&HSTRING::from(path), None, GENERIC_READ, WICDecodeMetadataCacheOnDemand).msg()?;
        let frame = dec.GetFrame(0).msg()?;
        // EXIF orientation 1-8: phones save pictures sideways and say how to turn them
        let orient = frame
            .GetMetadataQueryReader()
            .ok()
            .and_then(|q| {
                let mut v = PROPVARIANT::default();
                q.GetMetadataByName(w!("/app1/ifd/{ushort=274}"), &mut v).ok()?;
                u16::try_from(&v).ok()
            })
            .unwrap_or(1);
        let turn = match orient {
            2 => WICBitmapTransformFlipHorizontal,
            3 => WICBitmapTransformRotate180,
            4 => WICBitmapTransformFlipVertical,
            5 => WICBitmapTransformOptions(WICBitmapTransformRotate90.0 | WICBitmapTransformFlipHorizontal.0),
            6 => WICBitmapTransformRotate90,
            7 => WICBitmapTransformOptions(WICBitmapTransformRotate270.0 | WICBitmapTransformFlipHorizontal.0),
            8 => WICBitmapTransformRotate270,
            _ => WICBitmapTransformRotate0,
        };
        let (mut sw, mut sh) = (0u32, 0u32);
        frame.GetSize(&mut sw, &mut sh).msg()?;
        // scale first (cheaper on the big original), sized for the picture as it will stand
        let sideways = matches!(orient, 5..=8);
        let (uw, uh) = if sideways { (sh, sw) } else { (sw, sh) };
        let k = (w as f64 / uw as f64).min(h as f64 / uh as f64).min(1.0);
        let (tw, th) = (((uw as f64 * k).round() as u32).max(1), ((uh as f64 * k).round() as u32).max(1));
        let scaler = f.CreateBitmapScaler().msg()?;
        let (pw, ph) = if sideways { (th, tw) } else { (tw, th) };
        scaler.Initialize(&frame, pw, ph, WICBitmapInterpolationModeFant).msg()?;
        let src: IWICBitmapSource = if turn == WICBitmapTransformRotate0 {
            scaler.cast().msg()?
        } else {
            let r = f.CreateBitmapFlipRotator().msg()?;
            r.Initialize(&scaler, turn).msg()?;
            r.cast().msg()?
        };
        let conv = f.CreateFormatConverter().msg()?;
        conv.Initialize(&src, &GUID_WICPixelFormat24bppBGR, WICBitmapDitherTypeNone, None, 0.0, WICBitmapPaletteTypeCustom).msg()?;

        let stream: IStream = windows::Win32::UI::Shell::SHCreateMemStream(None).ok_or("no memory stream")?;
        let enc = f.CreateEncoder(&GUID_ContainerFormatJpeg, std::ptr::null()).msg()?;
        enc.Initialize(&stream, WICBitmapEncoderNoCache).msg()?;
        let mut fe: Option<IWICBitmapFrameEncode> = None;
        let mut bag: Option<IPropertyBag2> = None;
        enc.CreateNewFrame(&mut fe, &mut bag).msg()?;
        let fe = fe.ok_or("no frame")?;
        if let Some(bag) = bag.as_ref() {
            let opt = PROPBAG2 { pstrName: windows::core::PWSTR(w!("ImageQuality").as_ptr() as *mut u16), ..Default::default() };
            let _ = bag.Write(1, &opt, &VARIANT::from(0.85f32));
        }
        fe.Initialize(bag.as_ref()).msg()?;
        fe.SetSize(tw, th).msg()?;
        let mut fmt = GUID_WICPixelFormat24bppBGR;
        fe.SetPixelFormat(&mut fmt).msg()?;
        fe.WriteSource(&conv, std::ptr::null()).msg()?;
        fe.Commit().msg()?;
        enc.Commit().msg()?;

        let mut stat = Default::default();
        stream.Stat(&mut stat, STATFLAG_NONAME).msg()?;
        let mut out = vec![0u8; stat.cbSize as usize];
        stream.Seek(0, STREAM_SEEK_SET, None).msg()?;
        let mut read = 0u32;
        stream.Read(out.as_mut_ptr().cast(), out.len() as u32, Some(&mut read)).ok().msg()?;
        out.truncate(read as usize);
        Ok(out)
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    /// Fits the newest picture in PHOTO_DIR (default Pictures\Screenshots) into 1024 x 768.
    #[test]
    #[ignore = "reads a folder of pictures on this PC"]
    fn fits_a_picture() {
        let dir = std::env::var("PHOTO_DIR").unwrap_or_else(|_| {
            format!("{}\\Pictures\\Screenshots", std::env::var("USERPROFILE").unwrap())
        });
        let cfg = json!({"photos": {"folder": dir}});
        let l = list(&cfg);
        let first = l["list"][0].as_str().expect("a picture in the folder");
        let jpg = picture(&cfg, first, 1024, 768).unwrap();
        eprintln!("{first}: {} bytes", jpg.len());
        assert_eq!(&jpg[..2], &[0xFF, 0xD8]);
    }
}

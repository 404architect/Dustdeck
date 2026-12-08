// Puts the name, version and icon into the Windows exe, so Task Manager, the startup list and
// Explorer show "Dustdeck" with its logo rather than a bare "dustdeck.exe".
fn main() {
    #[cfg(windows)]
    {
        println!("cargo:rerun-if-changed=assets/dustdeck.ico");
        let mut res = winresource::WindowsResource::new();
        res.set_icon("assets/dustdeck.ico")
            .set("FileDescription", "Dustdeck")
            .set("ProductName", "Dustdeck")
            .set("CompanyName", "404architect")
            .set("LegalCopyright", "404architect")
            .set("OriginalFilename", "dustdeck.exe");
        if let Err(e) = res.compile() {
            // no Windows SDK: build anyway, just without the name and icon
            println!("cargo:warning=exe resources skipped: {e}");
        }
    }
}

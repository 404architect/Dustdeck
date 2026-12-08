# Builds the release package: dist\Dustdeck-<version>\ and dist\Dustdeck-<version>-windows-x64.zip.
# Only the program and its web files go in. Personal files (deck.json, token.txt, nas.json,
# address.txt, logs, uploaded icons) stay out; the server writes a starter deck.json on first run.
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot

cargo build --release --manifest-path "$root\deck-rs\Cargo.toml"
if ($LASTEXITCODE -ne 0) { throw 'build failed' }
& "$root\make-notices.ps1"

$version = (Select-String -Path "$root\deck-rs\Cargo.toml" -Pattern '^version = "(.+)"').Matches[0].Groups[1].Value
$name = "Dustdeck-$version"
$out = Join-Path $root "dist\$name"
if (Test-Path $out) { Remove-Item -Recurse -Force $out }
New-Item -ItemType Directory -Force "$out\web" | Out-Null

Copy-Item "$root\deck-rs\target\release\dustdeck.exe", "$root\deck-rs\target\release\dustdeck-cli.exe" $out
Copy-Item "$root\fullscreen.ps1", "$root\README.md", "$root\README.ko.md", "$root\LICENSE", "$root\THIRD-PARTY-NOTICES.txt" $out
$webFiles = 'index.html', 'app.js', 'style.css', 'icons.js', 'i18n.js', 'icon.png', 'edit.html', 'edit.js', 'edit.css'
foreach ($f in $webFiles) { Copy-Item "$root\web\$f" "$out\web\$f" }

# Nothing personal may end up in the package.
$private = 'deck.json*', 'token.txt', 'address.txt', 'nas.json', 'deck.log*', 'icons', 'appicons', 'backups', '*.bak', '.env*'
foreach ($p in $private) {
    $hit = Get-ChildItem -Path $out -Recurse -Force -Filter $p
    if ($hit) { throw "private file in package: $($hit.FullName -join ', ')" }
}

$zip = Join-Path $root "dist\$name-windows-x64.zip"
if (Test-Path $zip) { Remove-Item -Force $zip }
Compress-Archive -Path $out -DestinationPath $zip
Write-Host "package: $zip"
Get-ChildItem -Recurse $out | Select-Object @{n = 'file'; e = { $_.FullName.Substring($out.Length + 1) } }, Length | Format-Table -AutoSize

# The web demo follows each release: rebuilt from these web files and copied into the 404architect
# site. Putting it online is that site's own deploy.
& "$root\make-demo.ps1" -Publish

# Builds the release package: dist\Dustdeck-<version>\ and dist\Dustdeck-<version>-windows-x64.zip.
# Only the program and its web files go in. Personal files (deck.json, token.txt, nas.json,
# address.txt, logs, uploaded icons) stay out; the server writes a starter deck.json on first run.
# Also dist\Dustdeck-<version>-x64.msix, the unsigned package for the Microsoft Store (the Store
# signs it). Pass the three values under Partner Center > Product identity; the Identity Name
# default is a placeholder until the name is reserved there, and the Store rejects it.
param(
    [string]$IdentityName = '404architect.Dustdeck',
    [string]$Publisher = 'CN=2E8F13B0-E0F9-4256-A275-CCBA8BFA0843',
    [string]$PublisherDisplayName = '404architect',
    # a trial build: the demo is made too, but the 404architect site keeps the one it has
    [switch]$NoSite
)
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot

# the folders of this PC (and the user name in them) stay out of the program's error messages
$env:CARGO_ENCODED_RUSTFLAGS = @("--remap-path-prefix=$env:USERPROFILE=home", "--remap-path-prefix=$root=dustdeck") -join [char]0x1f
cargo build --release --manifest-path "$root\deck-rs\Cargo.toml"
$env:CARGO_ENCODED_RUSTFLAGS = $null
if ($LASTEXITCODE -ne 0) { throw 'build failed' }
& "$root\make-notices.ps1"

$version = (Select-String -Path "$root\deck-rs\Cargo.toml" -Pattern '^version = "(.+)"').Matches[0].Groups[1].Value
$name = "Dustdeck-$version"
$out = Join-Path $root "dist\$name"
if (Test-Path $out) { Remove-Item -Recurse -Force $out }
New-Item -ItemType Directory -Force "$out\web" | Out-Null

Copy-Item "$root\deck-rs\target\release\dustdeck.exe", "$root\deck-rs\target\release\dustdeck-cli.exe" $out
Copy-Item "$root\fullscreen.ps1", "$root\README.md", "$root\README.ko.md", "$root\LICENSE", "$root\THIRD-PARTY-NOTICES.txt" $out
$webFiles = 'index.html', 'app.js', 'style.css', 'skins.css', 'icons.js', 'clock.js', 'widgets.js', 'packs.js', 'icons-fluent.txt', 'icons-tabler.txt', 'icons-duotone.txt', 'icons-emoji.txt', 'i18n.js', 'i18n-ja.js', 'i18n-de.js', 'i18n-es.js', 'icon.png', 'icon-192.png', 'icon-512.png', 'manifest.json', 'edit.html', 'edit.js', 'edit.css'
foreach ($f in $webFiles) { Copy-Item "$root\web\$f" "$out\web\$f" }
Copy-Item -Recurse "$root\web\bg" "$out\web\bg"
Copy-Item -Recurse "$root\web\skins" "$out\web\skins"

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

# --- Microsoft Store package (MSIX): the same files, plus the manifest and the logos ---
$makeappx = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\*\x64\makeappx.exe" -ErrorAction SilentlyContinue |
    Sort-Object { [version]$_.Directory.Parent.Name } -Descending | Select-Object -First 1
if (-not $makeappx) {
    Write-Warning 'Windows SDK (makeappx.exe) not found - skipped the MSIX package.'
} else {
    $stage = Join-Path $root 'dist\msix-stage'
    if (Test-Path $stage) { Remove-Item -Recurse -Force $stage }
    Copy-Item -Recurse $out $stage
    Copy-Item -Recurse "$root\Package\Assets" (Join-Path $stage 'Assets')
    $manifest = (Get-Content "$root\Package\AppxManifest.xml" -Raw).
        Replace('{IDENTITY_NAME}', $IdentityName).Replace('{PUBLISHER}', $Publisher).
        Replace('{PUBLISHER_DISPLAY_NAME}', $PublisherDisplayName).Replace('{VERSION}', "$version.0")
    [IO.File]::WriteAllText((Join-Path $stage 'AppxManifest.xml'), $manifest, (New-Object System.Text.UTF8Encoding $false))
    $msix = Join-Path $root "dist\$name-x64.msix"
    if (Test-Path $msix) { Remove-Item -Force $msix }
    & $makeappx.FullName pack /d $stage /p $msix /o | Out-Host
    if ($LASTEXITCODE -ne 0) { throw 'makeappx failed' }
    Remove-Item -Recurse -Force $stage
    Write-Host "store package: $msix"
}

# The web demo follows each release: rebuilt from these web files and copied into the 404architect
# site. Putting it online is that site's own deploy.
& "$root\make-demo.ps1" -Publish:(-not $NoSite)

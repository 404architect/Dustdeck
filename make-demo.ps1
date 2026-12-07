# Builds the web demo of the button editor: dist\demo\ (index.html and its files).
# The demo is the real editor from web\ with demo\mock.js standing in for the PC: it opens a
# starter deck (deck-rs\defaults) in English or Korean and keeps changes in the browser. Nothing
# from this PC goes in.
#   -Publish  also copy it to the 404architect site (public\demo\dustdeck); deploying that site is
#             a separate step.
param([switch]$Publish)
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$site = Join-Path (Split-Path (Split-Path $root)) '404architect\public\demo\dustdeck'

$exe = "$root\deck-rs\target\release\dustdeck.exe"
if (-not (Test-Path $exe)) {
    cargo build --release --manifest-path "$root\deck-rs\Cargo.toml"
    if ($LASTEXITCODE -ne 0) { throw 'build failed' }
}

$out = Join-Path $root 'dist\demo'
if (Test-Path $out) { Remove-Item -Recurse -Force $out }
New-Item -ItemType Directory -Force $out | Out-Null
$utf8 = New-Object System.Text.UTF8Encoding $false

# themes (both languages) and the version, from the program itself
$meta = Join-Path $out 'meta.json'
Start-Process -FilePath $exe -ArgumentList '--demo-data', "`"$meta`"" -Wait -WindowStyle Hidden
if (-not (Test-Path $meta)) { throw 'dustdeck.exe --demo-data wrote nothing' }
$metaText = [IO.File]::ReadAllText($meta)
$version = ($metaText | ConvertFrom-Json).version
Remove-Item $meta
$en = [IO.File]::ReadAllText("$root\deck-rs\defaults\deck.en.json")
$ko = [IO.File]::ReadAllText("$root\deck-rs\defaults\deck.ko.json")
[IO.File]::WriteAllText("$out\demo-data.js", "var DEMO = { meta: $metaText, decks: { en: $en, ko: $ko } };`n", $utf8)

foreach ($f in 'edit.js', 'edit.css', 'i18n.js', 'icons.js', 'icon.png') { Copy-Item "$root\web\$f" "$out\$f" }
Copy-Item "$root\demo\mock.js", "$root\demo\demo.css" $out

# the page: language from ?lang=, then the last choice, then the browser; paths made relative
$html = [IO.File]::ReadAllText("$root\web\edit.html")
$pick = "<script>var LANG = (function () { var q = /[?&]lang=(en|ko)/.exec(location.search), s = null;" +
    " try { s = localStorage.getItem('dustdeck.demo.lang'); } catch (e) {}" +
    " return q ? q[1] : s === 'en' || s === 'ko' ? s : /^ko/i.test(navigator.language || '') ? 'ko' : 'en'; })();" +
    " document.documentElement.lang = LANG;</script>"
$html = $html.Replace("<script>var LANG = '{{lang}}';</script>", $pick)
$html = $html.Replace('{{lang}}', 'en').Replace('{{v}}', $version)
$html = $html.Replace('href="/', 'href="').Replace('src="/', 'src="')
$html = $html.Replace('<script src="edit.js', "<script src=`"demo-data.js?v=$version`"></script>`n<script src=`"mock.js?v=$version`"></script>`n<script src=`"edit.js")
$html = $html.Replace('</head>', "<link rel=`"stylesheet`" href=`"demo.css?v=$version`">`n<meta name=`"description`" content=`"Dustdeck button editor demo: turn an old iPad into a Stream Deck-like controller for your PC.`">`n</head>")
if ($html -match '\{\{') { throw 'edit.html still has a {{placeholder}} the demo does not fill' }
[IO.File]::WriteAllText("$out\index.html", $html, $utf8)

# every server call the editor makes must be answered by mock.js (or turned down there on purpose)
$used = [regex]::Matches([IO.File]::ReadAllText("$root\web\edit.js"), "api\('(/api/[a-z/]+)'") | ForEach-Object { $_.Groups[1].Value } | Sort-Object -Unique
$mock = [IO.File]::ReadAllText("$root\demo\mock.js")
$missing = $used | Where-Object { $mock -notmatch [regex]::Escape("$_'") }
if ($missing) { Write-Warning "demo\mock.js does not answer: $($missing -join ', ') (the demo will say it cannot do these)" }

# nothing personal in the demo
$private = 'deck.json*', 'token.txt', 'address.txt', 'nas.json', 'deck.log*', '*.bak', '.env*'
foreach ($p in $private) {
    $hit = Get-ChildItem -Path $out -Recurse -Force -Filter $p
    if ($hit) { throw "private file in demo: $($hit.FullName -join ', ')" }
}
Write-Host "demo $version`: $out"

if ($Publish) {
    if (-not (Test-Path (Split-Path $site))) { throw "404architect site not found: $(Split-Path $site)" }
    if (Test-Path $site) { Remove-Item -Recurse -Force $site }
    Copy-Item -Recurse $out $site
    Write-Host "copied to $site (deploy the 404architect site to put it online)"
}

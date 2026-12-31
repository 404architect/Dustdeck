# Builds the web demo: dist\demo\ with two pages.
#   index.html   the tablet screen (web\index.html + app.js) in an iPad frame, with
#                demo\tablet-mock.js answering on sample data (media, notifications, bookmarks,
#                PC status, windows, sound; buttons and the touchpad show on a pretend PC)
#   editor.html  the PC's button editor (web\edit.*), with demo\mock.js standing in for the PC
#   tablet.html  only sends old links on to index.html
# Both use the starter decks (deck-rs\defaults) plus demo\extra-pages.json, in each of the program's languages.
# Nothing from this PC goes in.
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
function Save($name, $text) { [IO.File]::WriteAllText((Join-Path $out $name), $text, $utf8) }

# themes, version and the decks (editor form and tablet form), from the program itself
$meta = Join-Path $out 'meta.json'
Start-Process -FilePath $exe -ArgumentList '--demo-data', "`"$meta`"", "`"$root\demo\extra-pages.json`"" -Wait -WindowStyle Hidden
if (-not (Test-Path $meta)) { throw 'dustdeck.exe --demo-data wrote nothing' }
$metaText = [IO.File]::ReadAllText($meta)
$data = $metaText | ConvertFrom-Json
if ('en', 'ko', 'ja', 'de', 'es' | Where-Object { -not $data.decks.$_.tablet }) { throw 'demo data has no tablet decks' }
$version = $data.version
# cache key for the files: the version plus the build time, so a rebuilt demo is never served stale
$stamp = "$version-" + (Get-Date -Format 'yyMMddHHmmss')
Remove-Item $meta
Save 'demo-data.js' "var DEMO = $metaText;`n"

foreach ($f in 'edit.js', 'edit.css', 'app.js', 'style.css', 'skins.css', 'i18n.js', 'i18n-ja.js', 'i18n-de.js', 'i18n-es.js', 'icons.js', 'clock.js', 'widgets.js', 'packs.js', 'icon.png', 'icon-192.png', 'icon-512.png', 'manifest.json') { Copy-Item "$root\web\$f" "$out\$f" }
Copy-Item -Recurse "$root\web\bg" "$out\bg"
Copy-Item -Recurse "$root\web\skins" "$out\skins"
# the server recolors style.css for a skin; here each skin gets a copy of its own (tablet-mock.js picks it)
foreach ($k in ($data.themes | Where-Object skin | ForEach-Object key)) {
    Start-Process -FilePath $exe -ArgumentList '--css', $k, "`"$root\web\style.css`"", "`"$out\style-$k.css`"" -Wait -WindowStyle Hidden
}
foreach ($f in 'icons-fluent.txt', 'icons-tabler.txt', 'icons-duotone.txt', 'icons-emoji.txt') { Copy-Item "$root\web\$f" "$out\$f" }
# the icons and letters come with their licenses, here as in the zip
& "$root\make-notices.ps1"
foreach ($f in 'LICENSE', 'THIRD-PARTY-NOTICES.txt') { Copy-Item "$root\$f" "$out\$f" }
foreach ($f in 'mock.js', 'tablet-mock.js', 'bar.js', 'lang.js', 'demo.css') { Copy-Item "$root\demo\$f" "$out\$f" }

# language: ?lang=, then the last choice, then the browser
$pick = "var LANG = (function () { var q = /[?&]lang=(en|ko|ja|de|es)/.exec(location.search), s = null;" +
    " try { s = localStorage.getItem('dustdeck.demo.lang'); } catch (e) {}" +
    " if (q) return q[1]; if (!/^(en|ko|ja|de|es)$/.test(s || '')) s = (navigator.language || '').slice(0, 2).toLowerCase(); return /^(ko|ja|de|es)$/.test(s) ? s : 'en'; })();" +
    " document.documentElement.lang = LANG;"
function Page($src, $before, $extraHead) {
    $html = [IO.File]::ReadAllText($src)
    $html = $html.Replace("<script>var LANG = '{{lang}}';</script>", "<script>$pick</script>")
    $html = $html.Replace('{{lang}}', 'en').Replace('{{v}}', $stamp)
    $html = $html.Replace('href="/', 'href="').Replace('src="/', 'src="')
    $html = $html.Replace("<script src=`"$before", (($script:demoScripts | ForEach-Object { "<script src=`"$_`?v=$stamp`"></script>`n" }) -join '') + "<script src=`"$before")
    if ($extraHead) { $html = $html.Replace('</head>', "$extraHead`n</head>") }
    if ($html -match '\{\{') { throw "$src still has a {{placeholder}} the demo does not fill" }
    return $html
}
$script:demoScripts = 'demo-data.js', 'lang.js', 'bar.js', 'mock.js'
Save 'editor.html' (Page "$root\web\edit.html" 'edit.js' ("<link rel=`"stylesheet`" href=`"demo.css?v=$stamp`">`n" +
    "<meta name=`"description`" content=`"Dustdeck button editor demo: turn an old iPad into a button panel for your PC.`">"))
$script:demoScripts = 'demo-data.js', 'lang.js', 'tablet-mock.js'
Save 'tablet-app.html' (Page "$root\web\index.html" 'app.js' $null)
$tablet = [IO.File]::ReadAllText("$root\demo\tablet.html").Replace('{{v}}', $stamp).Replace('{{lang-pick}}', $pick)
if ($tablet -match '\{\{') { throw 'demo\tablet.html still has a {{placeholder}}' }
Save 'index.html' $tablet
Save 'tablet.html' "<!DOCTYPE html><meta charset=`"utf-8`"><title>Dustdeck demo</title><script>location.replace('./' + location.search);</script>`n"

# every server call the pages make should be answered by their stand-in (or turned down there on purpose)
function Check($js, $mock, $pattern) {
    $used = [regex]::Matches([IO.File]::ReadAllText("$root\web\$js"), $pattern) | ForEach-Object { $_.Groups[1].Value } | Sort-Object -Unique
    $text = [IO.File]::ReadAllText("$root\demo\$mock")
    $missing = $used | Where-Object { $text -notmatch [regex]::Escape("$_'") }
    if ($missing) { Write-Warning "demo\$mock does not answer: $($missing -join ', ') (the demo turns these down)" }
}
Check 'edit.js' 'mock.js' "api\('(/api/[a-z/]*[a-z])'"
Check 'app.js' 'tablet-mock.js' "request\('GET', '(/api/[a-z][a-z/]*)"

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

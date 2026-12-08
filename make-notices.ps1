# Writes THIRD-PARTY-NOTICES.txt: the license of every crate built into dustdeck.exe and
# dustdeck-cli.exe, plus the outside work in web\. MIT, ISC, BSD and Zlib ask for their notice to
# travel with copies of the program, so the release zip and the Store package carry this file.
# make-dist.ps1 runs it; run it by hand after changing dependencies to see the difference in git.
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$utf8 = New-Object System.Text.UTF8Encoding $false

$meta = cargo metadata --format-version 1 --filter-platform x86_64-pc-windows-msvc --manifest-path "$root\deck-rs\Cargo.toml" | ConvertFrom-Json
if ($LASTEXITCODE -ne 0) { throw 'cargo metadata failed' }
$pkgs = @{}; foreach ($p in $meta.packages) { $pkgs[$p.id] = $p }
$nodes = @{}; foreach ($n in $meta.resolve.nodes) { $nodes[$n.id] = $n }

# Only what goes into the program: normal dependencies, not build scripts or tests.
$seen = @{}
$todo = New-Object System.Collections.Stack
$todo.Push($meta.resolve.root)
while ($todo.Count) {
    $id = $todo.Pop()
    if ($seen.ContainsKey($id)) { continue }
    $seen[$id] = $true
    foreach ($d in $nodes[$id].deps) {
        if ($d.dep_kinds | Where-Object { -not $_.kind }) { $todo.Push($d.pkg) }
    }
}
$seen.Remove($meta.resolve.root)

$sb = New-Object System.Text.StringBuilder
$line = '=' * 78
[void]$sb.AppendLine('Dustdeck third-party notices')
[void]$sb.AppendLine('')
[void]$sb.AppendLine('Dustdeck itself is under the MIT license (LICENSE). It is built with the work below,')
[void]$sb.AppendLine('each under its own license. Where a crate offers a choice (for example "MIT OR Apache-2.0"),')
[void]$sb.AppendLine('Dustdeck uses it under MIT and the MIT text is given.')
[void]$sb.AppendLine('')
[void]$sb.AppendLine($line)
[void]$sb.AppendLine('Lucide icons (ISC) - shapes of some built-in button icons in web\icons.js')
[void]$sb.AppendLine('https://lucide.dev')
[void]$sb.AppendLine($line)
[void]$sb.AppendLine(@'
ISC License

Copyright (c) for portions of Lucide are held by Cole Bemis 2013-2022 as part of Feather (MIT).
All other copyright (c) for Lucide are held by Lucide Contributors 2022.

Permission to use, copy, modify, and/or distribute this software for any purpose with or without
fee is hereby granted, provided that the above copyright notice and this permission notice appear
in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS
SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE
AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT,
NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE
OF THIS SOFTWARE.
'@)

$list = $seen.Keys | ForEach-Object { $pkgs[$_] } | Sort-Object name, version
foreach ($p in $list) {
    $dir = Split-Path $p.manifest_path
    $files = Get-ChildItem $dir -File | Where-Object { $_.Name -match '^(LICEN[CS]E|COPYING|NOTICE)' } | Sort-Object Name
    $mit = $files | Where-Object { $_.Name -match 'MIT' }
    # Dual-licensed with MIT: the MIT text is enough. Otherwise every license file it ships.
    $pick = if ($mit -and $p.license -match 'MIT') { $mit } else { $files }
    if (-not $pick) { throw "no license file in $($p.name) $($p.version) ($($p.license))" }
    [void]$sb.AppendLine('')
    [void]$sb.AppendLine($line)
    [void]$sb.AppendLine("$($p.name) $($p.version) - $($p.license)")
    if ($p.repository) { [void]$sb.AppendLine($p.repository) }
    [void]$sb.AppendLine($line)
    foreach ($f in $pick) {
        [void]$sb.AppendLine(([IO.File]::ReadAllText($f.FullName, $utf8)).TrimEnd())
        [void]$sb.AppendLine('')
    }
}

$text = $sb.ToString() -replace "`r`n", "`n"
[IO.File]::WriteAllText("$root\THIRD-PARTY-NOTICES.txt", $text, $utf8)
Write-Host "THIRD-PARTY-NOTICES.txt: $($list.Count) crates"

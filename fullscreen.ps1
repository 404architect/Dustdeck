# Puts the web video in a browser window into fullscreen.
# Finds the player's own fullscreen button through Windows UI Automation and clicks it with the
# real mouse (browsers only allow fullscreen after real input). Without such a button it
# double-clicks the middle of the video. Clicking happens here, in one process, so the screen
# coordinates from UI Automation and the cursor position use the same DPI scaling.
param([long]$Hwnd, [switch]$DryRun)
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Threading;
public static class DeckMouse {
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll")] static extern void mouse_event(uint f, uint x, uint y, uint d, UIntPtr e);
  // UI Automation reports real screen pixels; without this the cursor would be placed in
  // scaled pixels on displays set above 100%.
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  struct POINT { public int X; public int Y; }
  public static bool DryRun = false;
  public static void Click(int x, int y, int times) {
    if (DryRun) { Console.WriteLine("would click " + x + "," + y + " x" + times); return; }
    POINT old; GetCursorPos(out old);
    SetCursorPos(x, y);
    Thread.Sleep(200);  // let auto-hiding player controls appear under the cursor
    for (int i = 0; i < times; i++) {
      mouse_event(0x2, 0, 0, 0, UIntPtr.Zero);
      mouse_event(0x4, 0, 0, 0, UIntPtr.Zero);
      Thread.Sleep(60);
    }
    Thread.Sleep(50);
    SetCursorPos(old.X, old.Y);
  }
}
"@

[void][DeckMouse]::SetProcessDPIAware()
[DeckMouse]::DryRun = [bool]$DryRun
$root = [Windows.Automation.AutomationElement]::FromHandle([IntPtr]$Hwnd)
function Get-Elements {
  $root.FindAll([Windows.Automation.TreeScope]::Descendants, [Windows.Automation.Condition]::TrueCondition)
}
$all = Get-Elements
# Browsers only expose page content after the first accessibility request.
if ($all.Count -lt 200) { Start-Sleep -Milliseconds 500; $all = Get-Elements }

$button = $null
$byClass = $null
$player = $null
$video = $null
foreach ($e in $all) {
  $c = $e.Current
  $r = $c.BoundingRectangle
  if (-not $button -and $c.ControlType.ProgrammaticName -eq 'ControlType.Button' -and
      $c.Name -match '(?i)^((enter )?full ?screen( \(f\))?|전체 ?화면( 모드로 전환| 보기)?( ?\(f\))?)$') {
    $button = $c
  }
  # Web pages expose their HTML class names here, e.g. "art-control-fullscreen", "vjs-fullscreen-control".
  if (-not $byClass -and $c.ClassName -match '(?i)full-?screen' -and $c.ClassName -notmatch '(?i)exit' -and
      $r.Width -gt 8 -and $r.Width -lt 120) {
    $byClass = $c
  }
  # The player box (ArtPlayer, video.js, Plyr, JW Player, ...).
  if (-not $player -and $c.ClassName -match '(?i)(^|[\s-])(art-video-player|video-js|plyr|jwplayer|dplayer|xgplayer|video-player|player)($|[\s-])' -and
      $r.Width -gt 300 -and $r.Height -gt 170) {
    $player = $c
  }
  if (-not $video -and $c.LocalizedControlType -match '(?i)video|동영상|비디오') { $video = $c }
}

if ($button) {
  $r = $button.BoundingRectangle
  [DeckMouse]::Click([int]($r.X + $r.Width / 2), [int]($r.Y + $r.Height / 2), 1)
  'button'
  exit 0
}
if ($byClass) {
  $r = $byClass.BoundingRectangle
  [DeckMouse]::Click([int]($r.X + $r.Width / 2), [int]($r.Y + $r.Height / 2), 1)
  'class'
  exit 0
}
if ($player) {
  # Players keep the fullscreen icon in the bottom-right corner of their control bar.
  # Moving the cursor there first makes auto-hidden controls show up.
  $r = $player.BoundingRectangle
  [DeckMouse]::Click([int]($r.X + $r.Width - 26), [int]($r.Y + $r.Height - 24), 1)
  'corner'
  exit 0
}
if ($video) {
  $r = $video.BoundingRectangle
  [DeckMouse]::Click([int]($r.X + $r.Width / 2), [int]($r.Y + $r.Height / 2), 2)
  'video'
  exit 0
}
'none'
exit 2

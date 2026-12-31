<h1>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/brand/dustdeck-logo-dark.png">
  <img src="docs/brand/dustdeck-logo-light.png" height="64" alt="Dustdeck">
</picture>
</h1>

English · [한국어](README.ko.md)

**That dusty tablet in your drawer finally has a job.**

Too slow to use, too good to throw away. Most of us have one. Dustdeck turns it into a button panel
for your Windows PC, and **it even runs on an old iPad (iPad 2, iOS 9)**: if the tablet can
open a web browser, it will do.

Dustdeck is one small program on your PC. Nothing to install on the tablet, no ads, no account, no cloud.
Everything stays on your home network.

**Set it up by just asking an AI.** Dustdeck comes with `dustdeck-cli`, a command-line tool, so an AI
assistant on your PC (Claude Code, Gemini CLI, Codex and the like) can build and change your buttons for you.
Say what you want ("an OBS page with a button per scene", "a Games menu with what I have installed"); it
looks up your programs, scenes and sound devices itself. No button format to learn
([how](#let-an-ai-assistant-set-up-your-buttons)).

**[Try the demo in your browser →](https://404architect.com/demo/dustdeck/)** It has the tablet screen (media, notifications, bookmarks, PC status, touchpad) and the PC editor running on sample data. There is no PC behind it, so nothing actually runs.

**[All features, with pictures →](https://404architect.com/dustdeck/)**

<p align="center">
<a href="https://youtu.be/ZRj3Ao-B0Vs"><img src="docs/screenshots/video-en.jpg" width="640" alt="Watch the Dustdeck intro video on YouTube"></a>
</p>

<p align="center">
<img src="docs/screenshots/tablet-photo.png" height="380" alt="Dustdeck running on an iPad 2"> <img src="docs/screenshots/media-player.png" height="380" alt="Now playing: the cover large over a blurred copy of itself, with playback buttons">
</p>

<p align="center">
<img src="docs/screenshots/buttons-web.png" width="19%" alt="Button pages with a side menu"> <img src="docs/screenshots/buttons-lights.png" width="19%" alt="Smart light buttons"> <img src="docs/screenshots/buttons-video-player.png" width="19%" alt="Video player hotkeys"> <img src="docs/screenshots/pc-status.png" width="19%" alt="PC status"> <img src="docs/screenshots/notifications.png" width="19%" alt="Windows notifications">
</p>

## What it does

- **Buttons**: hotkeys, open programs (Store apps too), websites, folders and files, type text, arrange
  windows, switch pages, and several actions in a row.
- **Widgets among the buttons**: a clock, weather, a timer, what is playing, volume bars, PC status, FPS,
  notifications, world clocks, OBS status, a photo frame. Buttons and widgets can be any size from 1 to 8
  cells each way: drag the corner in the editor.
- **Number pad**: a full number pad for a keyboard without one, as a page or beside your buttons.
- **Shortcut packs**: ready-made pages for 123 programs, from Photoshop, Premiere Pro and DaVinci Resolve to
  Figma, VS Code, Excel and Discord.
- **OBS**: switch scenes, start and stop recording or streaming, mute audio sources, show and hide
  sources, virtual camera, replay buffer. Buttons light up while they are live.
- **Now playing**: title, artist, cover and progress from Spotify, YouTube or any app that shows in the
  Windows media flyout. Play, pause, skip, seek, shuffle, repeat.
- **Sound mixer**: switch output devices with one tap and set each app's volume with mixer-style faders.
- **Notifications**: your Windows notifications on the tablet; tap one to open the app on the PC.
- **Browser bookmarks**: Chrome, Edge, Brave and Whale bookmarks, opened on the PC. Folders on the
  left (only the bookmarks bar unfolded; tap a folder to unfold it), its sites on the right, and the
  ones you open most at the top.
- **PC status**: the frames per second of the game in front, CPU, memory, GPU, disks, network,
  uptime, and a shutdown timer.
- **Open windows**: a list of the PC's windows like Alt+Tab, each with its program's icon. Tap one
  and its actions fold out under it: bring to front, minimize, close, and **Move**, which shows small
  pictures of the screen to tap: left half, middle, right half, whole screen, the other monitor. When a window behind others finishes
  something and flashes its taskbar button (a terminal's bell, a build, an AI coding agent that is
  done), the tablet says so and marks that window until you look at it.
- **Window arranging**: buttons that put the window in front on a half or a quarter of the screen,
  in the middle, maximized or on the next monitor; gather every window onto the main monitor; turn
  the monitors off.
- **Saved window layouts**: arrange your windows once, save them under a name ("Work", "Stream"),
  and one button puts every program back where it was, size and monitor included.
- **Monitor setups**: save which monitors are on, which one is the main one, and each one's
  resolution and refresh rate, then switch with one tap (say, one 4K screen for work, three for
  games). If the screens go dark, nothing sticks: unless you tap **Keep** on the tablet within
  15 seconds, the old setup comes back.
- **Game triggers**: when a game (any program) starts, Dustdeck switches to a saved monitor setup
  and window layout, and puts the earlier ones back when it closes. Set them in the editor under
  Settings → Programs; the tablet page can follow the game too.
- **Monitors page** (a tab beside PC status): each monitor's brightness on a fader, over the cable
  (DDC/CI, on in most monitors' own menu), HDR on and off, and your saved monitor setups one tap away.
- **Screenshots page**: capture the whole screen, one monitor, the active window, a part or a
  window picked on the PC with a crosshair (click a window or drag a box, like PicPick), or a long
  page that scrolls (stitched into one picture); take the last shot again, or repeat it every few
  seconds. Shots go to Pictures\Dustdeck (or a folder picked from the tablet) and the clipboard;
  the latest show up as thumbnails to copy, open in the folder or send to the recycle bin.
- **Timer, pomodoro and stopwatch**: one-tap presets (1 minute to 1 hour), +1 minute, pause; a
  pomodoro (25 minutes of focus, 5 of rest, a 15-minute rest after every fourth); a stopwatch with laps. They keep running on other pages, and when time is up the whole screen says so and beeps.
- **Remote**: the tablet as a touchpad and keyboard for the PC. One finger moves the pointer, a tap
  clicks, two fingers scroll, a two-finger tap right-clicks; tap, then touch again and move to drag (or hold the Left click button while moving); what you type on the tablet goes straight to the PC (Hangul too), plus
  keys like Esc, Enter, arrows, copy and paste. The tablet can only move the mouse and type while the
  deck has a remote page, or a touchpad, typing, keys, number pad or memo widget (each allows only its own part);
  it can read the PC's clipboard only with a memo widget.
- **Stream chat**: Twitch and YouTube live chat on the tablet, newest at the bottom, with paid
  messages highlighted. Twitch needs only the channel name (read-only, no sign-in). YouTube needs only
  a channel or stream address: it is read the way youtube.com's own chat window reads it, with no key
  and no quota. That is not an official API, so a change on YouTube's side can break it until an
  update; if you add a YouTube Data API key (`"youtubeKey"` in `deck.json`, kept on the PC only), it
  is used as a fallback then. Chat is read only while the chat page is open.
- **Smart lights**: Yeelight lamps on your network.
- **Set up by AI**: ask Claude Code, Gemini CLI or Codex to build your buttons in plain words
  ([how](#let-an-ai-assistant-set-up-your-buttons)).
- **A calm look**: a quiet dark screen where the buttons carry the color, tinted by
  what they do (windows, programs, websites, media, files, power). Buttons that start a program show
  that program's own icon. Nine color themes, 25 illustrated themes,
  six button shapes (flat, keycap, retro, glass, round, line) and six background pictures to pick from.
- **Over 10,000 icons**: Fluent, Tabler and Phosphor icons and color emoji are built in, searchable in English and
  Korean.
- **Desk clock and alarm**: left alone, or with the PC off, the tablet becomes a clock (numbers,
  flip, analog or a bedside digital face) with an alarm you set on the tablet itself.
- **Updates from the tray**: once a day Dustdeck checks GitHub; when a new version is out, one click
  in the tray menu downloads it, swaps the program files and restarts.
- Interface in English, Korean, Japanese, German and Spanish.

<p align="center">
<img src="docs/screenshots/windows.png" width="24%" alt="Open windows: tap one and its actions fold out; Move shows pictures of where it can go"> <img src="docs/screenshots/monitor-setup.png" width="24%" alt="After switching monitor setups the tablet asks: keep it, or it goes back in 15 seconds"> <img src="docs/screenshots/releases/2.0.17-clock-faces.png" width="24%" alt="Desk clock faces: numbers, flip, analog, bedside digital"> <img src="docs/screenshots/releases/2.0.11-timer.png" width="24%" alt="Timer with one-tap presets">
</p>

<p align="center">
<img src="docs/screenshots/screenshots-page.png" width="45%" alt="Screenshots page: whole screen, a monitor, the active window, a part picked with a crosshair, scrolling capture, again, repeated"> <img src="docs/screenshots/monitors-page.png" width="45%" alt="Monitors page: saved monitor setups, HDR, brightness per monitor">
</p>

## Why not just use it as a second monitor?

Most videos about old tablets show how to turn them into a second screen. That needs a cable, and on
an old tablet the screen and the connection usually use power faster than the cable can charge it,
so the battery runs down while you use it.

Dustdeck works differently:

- **The PC is the server.** It does the work; the tablet only shows buttons in its web browser.
- **The tablet stays on its own charger** and talks to the PC over Wi-Fi. No cable between them,
  so it can stay on your desk all day.
- Buttons send commands to the PC, so they work no matter which window is in front: skip a song or
  start recording without leaving your game.
- **Handle your other monitor mid-game.** Move or close a window on the side screen, change the
  music, the volume or the stream, all without Alt+Tab. No more game minimizing because the mouse
  slipped onto the second screen.

## Which tablets work?

Anything with a web browser that is still on your Wi-Fi. Dustdeck was built and tested on an
**iPad 2 with iOS 9.3.5**, so newer devices should have no trouble.

| Tablet | Note |
|---|---|
| iPad 2, iPad (3rd gen), iPad (4th gen), iPad mini (1st gen) | Old models stuck on iOS 9 or 10: what Dustdeck was made for |
| iPad Air, iPad mini 2 and anything newer | Works |
| Android tablets (Galaxy Tab and others) | Use Chrome |
| Amazon Fire tablets | Use the built-in Silk browser |
| An old phone | Works too; the buttons just get smaller |

The original iPad (2010, iOS 5) is too old. If you try a device that isn't listed, tell us how it went in
[Discussions](https://github.com/404architect/Dustdeck/discussions).

### Android tablets

Nothing to install from the Play Store: Dustdeck opens in the browser, the same as on an iPad.

1. Put the tablet on the **same Wi-Fi as the PC** (not mobile data, not a guest network).
2. Open **Chrome** and type the address the editor shows, starting with `http://`
   (like `http://192.168.0.5:8090/`). Chrome marks it "Not secure" because it isn't `https`. That is
   normal for a page that only lives on your home network.
3. Type the pairing number from the editor.
4. **Add it to the home screen:** Chrome's menu (⋮, top right) → **Add to Home screen** or
   **Install app** → **Add**. With Samsung Internet: menu (≡) → **Add page to** → **Home screen**.
   From then on, open Dustdeck from that icon.
5. **Keep the screen on:** Settings → Display → Screen timeout → the longest time. Many tablets stop at
   10 or 30 minutes; to keep it on for good while it charges, turn on **Developer options → Stay awake**.
   (To show Developer options, tap **Build number** seven times under Settings → About tablet; on a
   Galaxy Tab it is under About tablet → Software information.)
6. If the screen still goes dark or the page stops updating, turn off **Power saving** for the tablet.

Dustdeck was built on an iPad 2, so Android has had less testing. If something looks wrong, tell us the
tablet model and Android version in [Discussions](https://github.com/404architect/Dustdeck/discussions).

## Quick start (no tech skills needed)

**The whole setup at a glance:**

1. Download
2. Unzip
3. Run `dustdeck.exe` (the editor opens by itself)
4. On the tablet, open the address the editor shows and type the pairing number
5. Add it to the tablet's home screen
6. Set the tablet's screen to stay on
7. Turn the brightness down a little

That's it. The tablet walks you through 5 to 7 after it connects. Step by step:

**1. Download.** Go to [Releases](https://github.com/404architect/Dustdeck/releases/latest) and
download `Dustdeck-<version>-windows-x64.zip`.

**2. Unzip.** Unzip it into a folder of your own, such as `Documents\Dustdeck`.
Your buttons are saved in `%APPDATA%\Dustdeck`, so updating or moving the program keeps them.

**3. Run.** Double-click `dustdeck.exe`.
- A blue **"Windows protected your PC"** box will probably appear. This is normal: see
  [the blue warning](#the-blue-windows-protected-your-pc-warning) below. Click **More info**, then
  **Run anyway**.
- If the firewall asks, allow **private networks**. This lets the tablet reach your PC.
- **The button editor opens in your browser by itself.** Its bottom-left corner shows how to connect
  the tablet.

**4. Connect the tablet.**
- Type the address shown in the editor (like `http://192.168.0.5:8090/`) into the tablet's web browser.
  The editor also shows an address with your PC's name (like `http://mypc.local:8090/`), easier to
  type; if it doesn't open on your tablet, use the number address. Each address is paired once and keeps its own alarm and memo.
- The tablet asks for a 6-digit number. Click **Get a pairing number** in the editor's corner and
  type the number it shows.

**5 to 7. Finish on the tablet.** Once connected, the tablet shows a short guide:
- **Add to Home Screen** so it opens full screen like an app. On an iPad: Share → Add to Home Screen.
  On Android: Chrome's menu (⋮) → Add to Home screen ([more for Android](#android-tablets)).
  (The first time you open it from the home screen, you enter a pairing number once more.)
- **Keep the screen on.** iPad: Settings → Display & Brightness → Auto-Lock → Never (on iOS 9: Settings → General → Auto-Lock). Android: Settings → Display →
  Screen timeout.
- **Turn the brightness down a little.** It's on all day: easier on the eyes, the battery and the screen.

Later, Dustdeck runs quietly with an icon in the tray (bottom right of the taskbar). The first run also puts a Dustdeck icon on the desktop for starting it again (delete it and it stays gone). Lost it? Just run
`dustdeck.exe` again and the editor opens.

You now have a working starter panel: media controls, sound, notifications, bookmarks, PC status and
some useful buttons.

**5. Write down what you want.** Before changing anything, make a short list. For example:

- Buttons to open Chrome, Discord and Steam
- A "Games" menu with all my installed games
- An OBS page: record, stream, and one button per scene
- Volume buttons for Spotify and Discord
- My bedroom light on and off

**6. Let an AI build it.** If you use an AI assistant that runs on your PC (Claude Code, Gemini CLI,
Codex), open it in the Dustdeck folder (type `cmd` in File Explorer's address bar and press Enter,
then start the assistant). Copy this, add your list, and send it:

```
I use Dustdeck, a button panel for my tablet. Its command-line tool is dustdeck-cli.exe in this folder.
Run "dustdeck-cli --help" first and look at my current pages. Then set up these buttons for me:

(paste your list here)

Use dustdeck-cli to find my installed programs, OBS scenes and sound devices instead of guessing.
Test the buttons and tell me what you made.
```

The tablet updates within 2 seconds. Want something changed? Just tell it, like "make the OBS buttons
red" or "move Discord to the first slot".

No AI? Right-click the tray icon → **Open button editor**, and click any slot to change it
(see [Editing buttons](#editing-buttons)).

### The blue "Windows protected your PC" warning

The first time you run Dustdeck, Windows will probably show a blue box saying *Microsoft Defender
SmartScreen prevented an unrecognized app from starting*.

1. Click **More info** (small text under the message).
2. Click **Run anyway**.

You only do this once. Why it appears: Windows trusts programs that carry a paid code-signing
certificate or that millions of people have already run. Dustdeck is a small free project without
one, so Windows simply doesn't know it yet. It does not mean a virus was found.

Want to be sure? The full source code is in this repository, and each release lists the SHA-256 of
the zip, so you can check that your download is the one published here
(in PowerShell: `Get-FileHash Dustdeck-*.zip`).

### If something doesn't work

**Tablet can't connect?** The PC and the tablet must be on the same Wi-Fi/router, and Windows must
treat that network as **Private** (Settings → Network → your connection → Private network). If you
dismissed the firewall question, allow `dustdeck.exe` in Windows Security → Firewall → Allow an app.

**Updating:** right-click the tray icon → **Update to 2.x.x** (or **Check for updates**). Dustdeck
downloads the new version, replaces its program files and starts again. Your `deck.json`, icons and
pairing are kept. By hand: quit Dustdeck from the tray, unzip the new version over the old folder,
start it again.

## Editing buttons

Open the editor from the tray icon (double-click it), or go to `http://127.0.0.1:8090/edit` on the PC.
The editor only opens on the PC itself. Opening it again brings back the editor window that is
already open instead of a new one.

- The middle of the editor is a picture of your tablet. Click anything on it (a page tile at the
  side, an item in the left menu, a button) and its settings open on the right.
- Click an empty slot to make a button, then pick what it should do from big cards: press keys, open
  a program, open a website, and so on. Drag buttons to move them.
- Changes save immediately and reach the tablet within 2 seconds. **↶ Undo** (Ctrl+Z) takes them
  back.
- **Size and widgets**: drag the bottom right corner of a button to make it bigger. An empty slot also
  offers widgets. `"w"`, `"h"` and `"widget"` in `deck.json`; `dustdeck-cli widgets` lists them.
- **Settings → Look** picks the button shape, the background picture and its darkness. Swiping sideways
  on the tablet turns the page; it can be turned off in Settings.
- **Connecting a tablet**: scan the QR code beside the pairing number, or type the address and the number.
- Pick a name, an icon, a color and what the button does. Hotkeys are recorded by pressing them.
  **Try it on the PC** runs the button without the tablet. A button that starts a program can show
  the program's own icon (**Program icon**, the first choice after "None").
- **The same head everywhere**: a page, a menu item and a button open alike: a small tile of it,
  its name, and **Edit** right beside the name for the name and icon (clicking the tile or the name
  does the same; **Save** closes it). The on/off switch and **Delete** (it asks once) stand apart at
  the right, since they decide whether the item is there at all. Below are two tabs: a button has
  **What it does** and **How to press**; a page or menu item has **Contents** and
  **Auto-open & more**.
- A page can have a **left menu**: each menu item has its own buttons. **+ Split this menu into
  tabs** adds tabs above a menu's buttons. When adding a page, a small picture on each card shows
  the difference between **Buttons** and **Left menu + buttons**.
- **Arranging the side bar**: drag the page tiles at the side (the **Edit** tile too) to any cell. A
  tile dropped on another swaps with it; dropped on an empty cell it moves there, and empty cells can
  stay between tiles. Under the tiles, **1 col / 2 cols** sets the columns and **A A A** the size of
  both left bars (Small, Normal, Large). `"railCols"` and `"navSize": "small" | "large"` in
  `deck.json`.
- **When held**: a button can do a second thing when you hold it for half a second (short tap: next
  track, hold: previous track). Buttons with one show a small mark in their top right corner.
- **How to press**: Once, Twice (a second tap within 3 seconds) or Hold (runs only when held for half
  a second; a bar fills along the key while you hold, and a short tap just shows a hint). Good for buttons that shut something down.
  `"confirm": true` or `"holdToRun": true` in `deck.json`.
- **⚙ Settings** at the top right holds the colors, the language, the idle screen, the update
  notice and the tablet connection.
- **Tab bar when lying on its side** (in Settings): turned sideways the screen is short, so the tab
  bar stands along the left edge (or the right) and the buttons get the height. Pick **Bottom** to
  keep it under the buttons. `"tabSide": "right" | "bottom"` in `deck.json`.
- **Follow the program in use on the PC** (in Settings): when you switch programs on the PC, the
  tablet opens the page or menu for it. Each page lists the programs that open it under **Auto-open & more**,
  such as `photoshop.exe`. It never switches while you are touching the tablet. Off by default.
- **Page files**: **Export this page to a file** (in a page's settings) or **Export all pages** (in
  Settings, under Backup) saves the buttons and their pictures in one `.json` file. **Import pages
  from a file** (when adding a page, or in Settings) adds the pages from such a file, or from another
  PC's `deck.json`, after yours; nothing is replaced, and a name already taken gets a number. Header
  values that look like tokens or passwords (Authorization, API keys, cookies) are left out of the file.

The first run creates a starter deck: a Home page of widgets, a Control page with Windows, Apps, Media and OBS menus, plus Now playing, Sound, Notifications, Bookmarks, PC status, Monitors, Screenshots and a Number pad. It is saved as `%APPDATA%\Dustdeck\deck.json`. You can also edit that file by
hand; the tablet picks up changes within 2 seconds.

## Let an AI assistant set up your buttons

No need to learn the button format. `dustdeck-cli.exe` (in the zip) changes the deck from a terminal,
so an AI assistant that can run commands on your PC can build the whole panel for you.

1. Unzip Dustdeck and run `dustdeck.exe` once, so it creates your starter deck.
2. Open a terminal in the Dustdeck folder (type `cmd` in the File Explorer address bar and press Enter).
3. Start your AI assistant there: Claude Code, Gemini CLI, Codex or similar.
4. Ask for what you want, in your own words:

   > Run `dustdeck-cli --help`, then add an OBS page with record and stream buttons and one button per scene.

   > Make a "Games" menu with a button for each game installed on this PC.

5. The tablet shows the change within 2 seconds.

Web chat (claude.ai, gemini.google.com and the like) can't do this: the assistant has to run on your PC.

It can look up your installed programs, OBS scenes, sound devices and icons. Every change is checked
before it's saved, and the previous deck stays in `deck.json.bak`. A few commands:

```
dustdeck-cli page list
dustdeck-cli button add --page OBS --label "Record" --icon record --action @record.json
dustdeck-cli menu add --page Control --name "Games" --tab-of "Apps"
dustdeck-cli apps --search notepad
```

## OBS setup

In OBS 28 or later: **Tools → WebSocket Server Settings → Enable WebSocket server**. That's it for
OBS on the same PC: Dustdeck reads the port and password from OBS's own settings.

For OBS on another PC, add this to `deck.json`:

```json
"obs": {"host": "192.168.0.20", "port": 4455, "password": "..."}
```

| Action | Example |
|---|---|
| Switch scene | `{"type": "obs", "cmd": "scene", "scene": "Gameplay"}` |
| Record / pause / stream | `{"type": "obs", "cmd": "record"}` · `"record_pause"` · `"stream"` |
| Mute an audio source | `{"type": "obs", "cmd": "mute", "input": "Mic/Aux"}` |
| Show / hide a source | `{"type": "obs", "cmd": "source", "source": "Webcam"}` (add `"scene"` for another scene) |
| Virtual camera, replay buffer | `"virtualcam"` · `"replay"` · `"replay_save"` |

## Button actions in deck.json

| type | example |
|---|---|
| `hotkey` | `{"type":"hotkey","keys":"ctrl+shift+m"}`; add `"app": ["resolve.exe"]` to bring that program forward first |
| `open` | `{"type":"open","target":"%USERPROFILE%\\Downloads"}`: files, folders, URLs |
| `run` | `{"type":"run","path":"calc.exe","args":[]}` |
| `text` | `{"type":"text","text":"Hello"}` |
| `window` | `{"type":"window","cmd":"left"}`: `left`, `right`, `top-left`, `top-right`, `bottom-left`, `bottom-right`, `center`, `maximize`, `restore`, `minimize`, `next-monitor`, `topmost`; for all windows `gather` (onto the main monitor) and `monitors-off`; `{"type":"window","cmd":"layout","layout":"Work"}` puts back a saved layout (`"layouts"` in `deck.json`, saved from the editor) |
| `display` | `{"type":"display","name":"Gaming"}`: switches to a saved monitor setup (`"displays"` in `deck.json`, saved from the editor); undone after 15 seconds unless kept on the tablet |
| `capture` | `{"type":"capture","cmd":"screen"}`: `screen` (every monitor), `monitor` (with `"monitor":2`, 1 is the leftmost), `window` (the active one), `pick` (a crosshair on the PC), `scroll` (scrolls the active window to the end and stitches it), `again` (the last shot once more); saved to the screenshot folder and copied to the clipboard |
| `media` | `{"type":"media","cmd":"playpause"}`: also `next`, `prev` |
| `sound` | `{"type":"sound","cmd":"panel"}`: also `mute`, `micmute`, `cycle`, `device` with `"device":"Speakers"` |
| `obs` | see above |
| `light` | `{"type":"light","light":"lamp","cmd":"toggle"}` (find lamps with `dustdeck.exe --discover`) |
| `page` | `{"type":"page","page":"OBS"}` |
| `multi` | `{"type":"multi","actions":[...]}` |
| `http` | `{"type":"http","method":"POST","url":"http://homeassistant.local:8123/api/services/light/toggle","headers":{"Authorization":"Bearer TOKEN"},"body":{"entity_id":"light.desk"}}`: a web request for Home Assistant, n8n, IFTTT or any webhook. `GET` `POST` `PUT` `PATCH` `DELETE`; a JSON body goes out as `application/json`, a text body as is; any 2xx answer counts as success. In the editor: **Web request** |

Any button can have `"confirm": true` (needs a second tap), `"done": "message"` (shown when it worked)
and `"hold": {action}` (run when the button is held down).

`"autopage": true` at the top of `deck.json` makes the tablet follow the program in front on the PC.
A page or menu item opens for the programs in its `"apps": ["photoshop.exe"]`, or, without that, for
the `"app"` of its hotkey buttons.

After 10 minutes untouched, or half a minute after the PC goes off, the tablet shows an **idle
screen**: a clock, the date and what's playing, on black. When the PC is back, the buttons come back
by themselves. In the editor's Settings → **Clock** pick the face (numbers, flip, analog, bedside
digital), its size and the time (`"idle": minutes` in `deck.json`, `0` turns it off), and
**Show it on the tablet** to see it there at once. On OLED screens the clock moves a little every
minute so nothing burns in (on Auto, older iPads, which are all LCD, keep it still). A tap brings
the buttons back without pressing one. In the `"night": {"start": "23:00", "end": "07:00"}` hours it
comes up after 3 minutes and is dimmer.

**Alarm**: tap **Alarm** at the bottom of the idle screen, set the time and switch it on. It rings
every day at that time, also with the PC off, as long as the page stays open and the tablet's
screen doesn't lock. **Snooze** puts it off 5 minutes. iPads stay silent while the side switch is
on mute (the screen still flashes).

The Sound page's mixer has a **Mic** channel next to the PC volume: the default microphone's level and
mute, which every app that records from it hears.

## Security

- Dustdeck listens on your local network only (port 8090). Don't forward that port on your router.
- A tablet must be paired with a number shown on the PC before it can press anything. Buttons run
  only what's in `deck.json`; the tablet can't send its own commands.
- The editor only answers the PC itself, and only its own page: not other websites open in the PC's browser.
- A page file from someone else can hold buttons that start programs. The editor lists what they do and
  asks before it imports them.
- `token.txt` holds the pairing key. **Disconnect all tablets** in the tray menu makes a new one.
- Once a day Dustdeck asks GitHub (`api.github.com`) for the number of the latest release. Nothing
  about you or your buttons is sent. Nothing is downloaded until you pick **Update** in the tray menu,
  and then only the release's zip from GitHub. Turn the check off in the editor's Settings
  (**Tell me when a new version is out**) or with `dustdeck-cli updates off`.

## Notes

- Windows 10 or 11. Hotkeys can't reach a window running as administrator while Dustdeck runs as a
  normal user.
- Spotify ignores Windows' shuffle and repeat commands, so Dustdeck presses Spotify's own buttons
  through Windows accessibility; keep Spotify's window open (minimized is fine, it doesn't come up).
  When Spotify has them switched off (autoplay after a playlist, music videos, podcasts), they show
  dimmed on the tablet.
- The player's volume buttons set the playing app's own volume (as in the sound mixer), not the PC's.
- Notifications need **Settings → Privacy → Notifications** access for apps.
- Color themes follow published palettes: Nord, Gruvbox, Everforest, Catppuccin (Mocha and Latte),
  Tokyo Night and Solarized. Thanks to their authors. "Black" and "Paper" are Dustdeck's own.

## macOS (preview)

There is an early macOS build of the PC side. **It is an untested preview**: it compiles on GitHub
Actions, but nobody has run it on a Mac yet, so expect rough edges. Download
`Dustdeck-<version>-macos-preview.zip` from the latest run of the **macOS preview** workflow
(Actions tab, Artifacts). The tablet side is the same as on Windows.

- **Works (in theory):** buttons that press keys and shortcuts, type text, open apps, files and web
  addresses, run commands, web requests, lights, OBS, NAS and Wake-on-LAN; the remote page (mouse,
  scroll, typing); Spotify and Apple Music now playing and controls (cover art for Spotify only);
  Mac volume and mute; the PC status page (no GPU); shutdown; the window list; the button editor;
  `dustdeck-cli`. A menu bar icon opens the editor and quits.
- **Missing:** the notification board, per-app volume, switching the output device, the microphone
  row, programs' own icons on buttons, always-on-top, playing video in a browser (speed and
  fullscreen buttons), and the Microsoft Store package.
- **Settings** live in `~/Library/Application Support/Dustdeck`.
- **Opening an unsigned app:** the app is not signed by Apple. Right-click `Dustdeck.app`, choose
  **Open**, and confirm. Or run `xattr -dr com.apple.quarantine Dustdeck.app` in Terminal.
- **Accessibility permission:** keys, typing and the mouse need Dustdeck in **System Settings →
  Privacy & Security → Accessibility**. Without it the tablet's key buttons do nothing (the log,
  `deck.log`, says so). macOS also asks once whether Dustdeck may control System Events, Spotify and
  Music (**Automation**). The permission belongs to this exact build, so after an update you may need to
  turn it off and on again.
- `Cmd` is named `win` or `cmd` in key combinations (`cmd+c`); `ctrl` stays Control.

## Building from source

```
cd deck-rs
cargo build --release
```

`make-dist.ps1` builds the release zip. The tablet page in `web/` is plain ES5 so it runs on Safari 9;
the server reads `web/` from disk, so edits there show up without a rebuild.

## Questions and bugs

Ask questions and share ideas in [Discussions](https://github.com/404architect/Dustdeck/discussions).
Report bugs in [Issues](https://github.com/404architect/Dustdeck/issues).

## License

MIT. The background pictures (`web/bg`) were made for Dustdeck with an AI image generator. The libraries and icon shapes Dustdeck is built with keep their own licenses; see
[THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt).

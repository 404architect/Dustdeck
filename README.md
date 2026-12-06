# Dustdeck

English · [한국어](README.ko.md)

**That dusty tablet in your drawer finally has a job.**

Too slow to use, too good to throw away. Most of us have one. Dustdeck turns it into a Stream Deck–style
control panel for your Windows PC, and **it even runs on an old iPad (iPad 2, iOS 9)**: if the tablet can
open a web browser, it will do.

Dustdeck is one small program on your PC. Nothing to install on the tablet, no ads, no account, no cloud.
Everything stays on your home network.

<p align="center">
<img src="docs/screenshots/tablet-photo.png" width="45%" alt="Dustdeck running on an iPad 2">
</p>

<p align="center">
<img src="docs/screenshots/buttons-web.png" width="19%" alt="Button pages with a side menu"> <img src="docs/screenshots/buttons-lights.png" width="19%" alt="Smart light buttons"> <img src="docs/screenshots/buttons-video-player.png" width="19%" alt="Video player hotkeys"> <img src="docs/screenshots/pc-status.png" width="19%" alt="PC status"> <img src="docs/screenshots/notifications.png" width="19%" alt="Windows notifications">
</p>

## What it does

- **Buttons**: hotkeys, open programs (Store apps too), websites, folders and files, type text, arrange
  windows, switch pages, and several actions in a row.
- **OBS**: switch scenes, start and stop recording or streaming, mute audio sources, show and hide
  sources, virtual camera, replay buffer. Buttons light up while they are live.
- **Now playing**: title, artist, cover and progress from Spotify, YouTube or any app that shows in the
  Windows media flyout. Play, pause, skip, seek, shuffle, repeat.
- **Sound mixer**: switch output devices with one tap and set each app's volume with mixer-style faders.
- **Notifications**: your Windows notifications on the tablet; tap one to open the app on the PC.
- **Browser bookmarks**: Chrome, Edge, Brave and Whale bookmarks, opened on the PC.
- **PC status**: CPU, memory, GPU, disks, network, uptime, and a shutdown timer.
- **Smart lights**: Yeelight lamps on your network.
- **Set up by AI**: ask Claude Code, Gemini CLI or Codex to build your buttons in plain words
  ([how](#let-an-ai-assistant-set-up-your-buttons)).
- Korean and English interface.

## Install

1. Download `Dustdeck-<version>-windows-x64.zip` from Releases and unzip it to a folder you own,
   such as `Documents\Dustdeck` (not `Program Files`: Dustdeck saves your buttons next to itself).
2. Run `dustdeck.exe`. Windows SmartScreen may warn about an unknown publisher the first time (the
   program isn't code-signed): choose **More info → Run anyway**. When the firewall asks, allow it on
   **private networks** so the tablet can reach it.
3. A tray icon appears. Right-click it → **Copy tablet address**, and open that address
   (`http://<your-PC>:8090/`) in the tablet's browser.
4. The tablet asks for a 6-digit number. The PC shows it in a notification (and in the tray menu).
   Type it in and the tablet stays paired.
5. On the tablet, use **Share → Add to Home Screen** to get a full-screen app.

Right-click the tray icon to open the button editor, turn **Start with Windows** on, or disconnect
all tablets.

**Tablet can't connect?** The PC and the tablet must be on the same Wi-Fi/router, and Windows must
treat that network as **Private** (Settings → Network → your connection → Private network). If you
dismissed the firewall question, allow `dustdeck.exe` in Windows Security → Firewall → Allow an app.

**Updating:** quit Dustdeck from the tray, unzip the new version over the old folder, start it
again. Your `deck.json`, icons and pairing are kept.

## Editing buttons

Open the editor from the tray icon, or go to `http://127.0.0.1:8090/edit` on the PC. The editor
only opens on the PC itself.

- Click a slot to edit it, drag to move it. Changes save immediately and reach the tablet within
  2 seconds.
- Pick a name, an icon (built-in or your own image), a color, and what it does. Hotkeys are recorded
  by pressing them. **Test on PC** runs the button without the tablet.
- A page can have a **left menu**: each menu item has its own buttons. Click **+ Tab** on a menu row
  to split it into tabs, and drag tabs between rows to regroup them.
- The language picker at the top right switches the tablet, the editor and the PC's messages.

The first run creates a starter deck: a Control page with Windows, Apps, Media and OBS menus, plus Now playing, Sound, Notifications, Bookmarks and PC status. It is saved as `%APPDATA%\Dustdeck\deck.json`. You can also edit that file by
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
| `window` | `{"type":"window","cmd":"left"}`: `left`, `right`, `maximize`, `restore`, `minimize` |
| `media` | `{"type":"media","cmd":"playpause"}`: also `next`, `prev` |
| `sound` | `{"type":"sound","cmd":"panel"}`: also `mute`, `cycle`, `device` with `"device":"Speakers"` |
| `obs` | see above |
| `light` | `{"type":"light","light":"lamp","cmd":"toggle"}` (find lamps with `dustdeck.exe --discover`) |
| `page` | `{"type":"page","page":"OBS"}` |
| `multi` | `{"type":"multi","actions":[...]}` |

Any button can have `"confirm": true` (needs a second tap) and `"done": "message"` (shown when it worked).

## Security

- Dustdeck listens on your local network only (port 8090). Don't forward that port on your router.
- A tablet must be paired with a number shown on the PC before it can press anything. Buttons run
  only what's in `deck.json`; the tablet can't send its own commands.
- The editor only answers the PC itself.
- `token.txt` holds the pairing key. **Disconnect all tablets** in the tray menu makes a new one.

## Notes

- Windows 10 or 11. Hotkeys can't reach a window running as administrator while Dustdeck runs as a
  normal user.
- Spotify ignores Windows' shuffle and repeat commands, so Dustdeck presses Spotify's own keys; keep
  Spotify's window open (minimized is fine).
- Notifications need **Settings → Privacy → Notifications** access for apps.

## Building from source

```
cd deck-rs
cargo build --release
```

`make-dist.ps1` builds the release zip. The tablet page in `web/` is plain ES5 so it runs on Safari 9;
the server reads `web/` from disk, so edits there show up without a rebuild.

## Questions and bugs

Ask questions and share ideas in [Discussions](https://github.com/404architect/dustdeck/discussions).
Report bugs in [Issues](https://github.com/404architect/dustdeck/issues).

## License

MIT

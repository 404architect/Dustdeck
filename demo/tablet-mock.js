/* Dustdeck web demo: the tablet screen with no PC behind it.
   make-demo.ps1 copies the real tablet page from web/ and loads this file before app.js. It stands
   in for XMLHttpRequest on /api/* and answers with sample data that moves a little: a song that
   plays, notifications, bookmarks, PC load, open windows and sound levels. Buttons and the
   touchpad answer "done" (nothing runs). ES5, like app.js.
   DEMO (demo-data.js): { version, themes, decks: { en|ko|ja|de|es: { deck, tablet } } }. */
(function () {
  var S = L;  // i18n.js
  var now = function () { return Math.floor(Date.now() / 1000); };
  var deck = DEMO.decks[LANG].tablet;
  // ?skin=najeon|radar|note, or the skin picked in the demo's editor
  var skinQ = /[?&]skin=([a-z]*)/.exec(location.search);
  if (skinQ) deck.skin = skinQ[1];
  else try { deck.skin = (JSON.parse(localStorage.getItem('dustdeck.demo.deck.v2.' + LANG)) || {}).skin || ''; } catch (e) { /* none */ }
  if (deck.skin) {
    var sheets = document.getElementsByTagName('link');
    for (var sh = 0; sh < sheets.length; sh++) if (/(^|\/)style\.css/.test(sheets[sh].href)) sheets[sh].href = 'style-' + deck.skin + '.css';
  }
  // the "add to home screen" guide is for a real tablet, not a page inside a demo
  try { localStorage.setItem('deck.a2hs', 'done'); } catch (e) { /* private mode */ }
  // For pictures of the demo: ?page=n opens that page, ?video plays a YouTube video instead of music.
  var pageQ = /[?&]page=(\d+)/.exec(location.search);
  if (pageQ) try { localStorage.setItem('deck.page', pageQ[1]); } catch (e) { /* private mode */ }
  var video = /[?&]video\b/.test(location.search);
  var started = now();

  // ---- now playing: three made-up tracks that play through
  var TRACKS = [
    { title: 'Dust in the Afternoon', artist: 'The Old Tablets', album: 'Second Life', duration: 214, hue: 22 },
    { title: S('먼지 쌓인 서랍', 'Drawer Lights'), artist: 'Paper Signal', album: 'Wi-Fi Only', duration: 187, hue: 205 },
    { title: 'iOS 9 Forever', artist: 'Safari Nine', album: 'Legacy', duration: 243, hue: 280 }
  ];
  var tr = 0, playing = true, pos = 62, at = Date.now(), shuffle = false, repeat = 'none', vol = 70, muted = false;
  if (video) TRACKS = [{ title: S('오래된 아이패드의 새 일', 'An old iPad, a new job'),
    artist: 'Dustdeck', album: '', duration: 498, hue: 0 }];
  function position() {
    var p = pos + (playing ? (Date.now() - at) / 1000 : 0);
    if (p >= TRACKS[tr].duration) { tr = (tr + 1) % TRACKS.length; pos = 0; at = Date.now(); p = 0; }
    return p;
  }
  function media() {
    var t = TRACKS[tr], p = position();
    return { ok: true, active: true, app: video ? 'Chrome' : 'Spotify', title: TRACKS[tr].title, artist: t.artist, album: t.album,
      browser: video, fullscreen: false, playing: playing, position: p, duration: t.duration, art: 'demo' + tr,
      shuffle: video ? null : shuffle, repeat: video ? null : repeat, can_stop: true, rate: video ? 1 : null,
      can_next: true, can_prev: true, volume: vol, muted: muted };
  }
  function mediaCmd(c, v) {
    var p = position();
    if (c === 'playpause') { pos = p; at = Date.now(); playing = !playing; }
    else if (c === 'play') { pos = p; at = Date.now(); playing = true; }
    else if (c === 'pause' || c === 'stop') { pos = p; at = Date.now(); playing = false; }
    else if (c === 'next') { tr = (tr + 1) % TRACKS.length; pos = 0; at = Date.now(); }
    else if (c === 'prev') { if (p < 3) tr = (tr + TRACKS.length - 1) % TRACKS.length; pos = 0; at = Date.now(); }
    else if (c === 'seek') { pos = Math.max(0, +v || 0); at = Date.now(); }
    else if (c === 'back10' || c === 'fwd10') { pos = Math.max(0, p + (c === 'fwd10' ? 10 : -10)); at = Date.now(); }
    else if (c === 'volup' || c === 'voldown') { vol = Math.max(0, Math.min(100, vol + (c === 'volup' ? 5 : -5))); if (c === 'volup') muted = false; }
    else if (c === 'mute') muted = !muted;
    else if (c === 'shuffle') shuffle = !shuffle;
    else if (c === 'repeat') repeat = repeat === 'none' ? 'all' : repeat === 'all' ? 'one' : 'none';
    return { ok: true, media: media() };
  }
  // album art: drawn here, since only a PC can hand out the real picture
  function art(i) {
    var h = TRACKS[i % TRACKS.length].hue;
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
      '<stop offset="0" stop-color="hsl(' + h + ',70%,58%)"/><stop offset="1" stop-color="hsl(' + (h + 50) + ',60%,22%)"/></linearGradient></defs>' +
      '<rect width="300" height="300" fill="url(#g)"/><circle cx="150" cy="150" r="78" fill="none" stroke="rgba(255,255,255,.35)" stroke-width="10"/>' +
      '<circle cx="150" cy="150" r="14" fill="rgba(255,255,255,.6)"/></svg>';
    return 'data:image/svg+xml,' + encodeURIComponent(svg);
  }

  // ---- notifications
  var nid = 100;
  var notes = [
    { app: 'Slack', title: S('디자인 팀', 'Design team'), body: S('새 시안 올렸어요. 확인 부탁드려요!', 'New mockups are up, take a look!'), ago: 2 },
    { app: S('캘린더', 'Calendar'), title: S('10분 뒤 회의', 'Meeting in 10 minutes'), body: S('주간 회의 · 회의실 B', 'Weekly sync · Room B'), ago: 7 },
    { app: 'Discord', title: '#dustdeck', body: S('아이패드2에서도 잘 돌아가요 👍', 'Works great on my iPad 2 👍'), ago: 18 },
    { app: S('메일', 'Mail'), title: S('배송 시작', 'Your order has shipped'), body: S('주문하신 상품이 출발했어요.', 'It is on its way.'), ago: 42 },
    { app: 'GitHub', title: 'dustdeck', body: S('새 릴리스 v' + DEMO.version + '이 나왔어요', 'Release v' + DEMO.version + ' is out'), ago: 95 }
  ].map(function (n) { return { id: ++nid, app: n.app, title: n.title, body: n.body, time: started - n.ago * 60 }; });
  function notifyList() { return { ok: true, error: null, items: notes, now: now() }; }

  // ---- bookmarks: one browser profile with a bar and a folder
  var BM = [
    ['GitHub', 'github.com', ''], ['YouTube', 'youtube.com', ''], ['Wikipedia', 'wikipedia.org', ''],
    ['Gmail', 'mail.google.com', S('업무', 'Work')], ['Calendar', 'calendar.google.com', S('업무', 'Work')],
    ['Figma', 'figma.com', S('업무', 'Work')], ['Notion', 'notion.so', S('업무', 'Work')],
    ['Reddit', 'reddit.com', S('읽을거리', 'Reading')], ['Hacker News', 'news.ycombinator.com', S('읽을거리', 'Reading')]
  ];
  function bookmarks() {
    return { ok: true, browsers: [{ key: 'chrome:Default', title: 'Chrome', count: BM.length }],
      items: BM.map(function (b, i) { return { id: 'bm' + i, browser: 'chrome:Default', root: 'bar', path: b[2], icon: false, name: b[0], host: b[1] }; }) };
  }

  // ---- PC status: a busy-ish PC that wanders a little
  var GB = 1073741824;
  function wander(base, span) { return Math.max(0, base + Math.sin(Date.now() / 3700 + base) * span + (Math.random() - 0.5) * span * 0.6); }
  function status() {
    var mem = 32 * GB, used = wander(0.52, 0.04) * mem;
    return { ok: true, error: null, cpu: Math.round(wander(18, 9) * 10) / 10, cores: 16, mem_used: Math.round(used), mem_total: mem,
      mem_percent: Math.round(used / mem * 1000) / 10,
      gpu: { name: 'GeForce RTX 4070', load: Math.round(wander(24, 14)), temp: Math.round(wander(52, 4)), mem_used: wander(2900, 300), mem_total: 12282, power: wander(68, 20) },
      down: wander(380000, 200000), up: wander(42000, 20000),
      disks: [{ name: 'C:', used: 612 * GB, total: 1000 * GB, percent: 61.2 }, { name: 'D:', used: 1310 * GB, total: 2000 * GB, percent: 65.5 }],
      disks_age: 0, uptime: 3 * 3600 + 25 * 60 + (now() - started), shutdown_in: null,
      fps: { fps: Math.round(wander(141, 6)), app: 'dustrunner', title: 'Dust Runner' } };
  }

  // ---- open windows
  var wid = 500;
  var wins = [
    { title: 'Dustdeck - Visual Studio Code', app: 'Code.exe', icon: 'code' },
    { title: S('먼지 낀 태블릿 살리기 - Chrome', 'Reviving old tablets - Chrome'), app: 'chrome.exe', icon: 'globe' },
    { title: 'Spotify', app: 'Spotify.exe', icon: 'music' },
    { title: 'OBS Studio 31', app: 'obs64.exe', icon: 'broadcast' },
    { title: S('다운로드', 'Downloads'), app: 'explorer.exe', icon: 'folder', done: true }
  ].map(function (w, i) { return { id: ++wid, title: w.title, app: w.app, icon: w.icon, front: i === 0, min: false, done: !!w.done }; });
  function windowCmd(b) {
    var w = null;
    for (var i = 0; i < wins.length; i++) if (wins[i].id === b.id) w = wins[i];
    if (w) {
      if (b.cmd === 'close') wins.splice(wins.indexOf(w), 1);
      else if (b.cmd === 'min') { w.min = true; w.front = false; }
      else { for (var j = 0; j < wins.length; j++) wins[j].front = false; w.front = true; w.min = false; w.done = false; }
    }
    return { ok: true, windows: wins, monitors: 2, arrange: true };
  }

  // ---- monitors: brightness and HDR per monitor, saved setups
  var mons = {
    ok: true,
    monitors: [
      { id: 'DISPLAY1', name: 'LG HDR 4K', width: 3840, height: 2160, hz: 144, main: true, brightness: 70, hdr: false },
      { id: 'DISPLAY2', name: 'DELL U2419H', width: 1920, height: 1080, hz: 60, main: false, brightness: 55, hdr: null }],
    displays: [S('작업', 'Work'), S('게임', 'Gaming'), S('방송', 'Stream')]
  };
  function monitorsCmd(b) {
    for (var i = 0; i < mons.monitors.length; i++) {
      var m = mons.monitors[i];
      if (m.id !== b.id) continue;
      if (b.cmd === 'brightness') m.brightness = Math.max(0, Math.min(100, Math.round(+b.value)));
      if (b.cmd === 'hdr') m.hdr = !!b.on;
    }
    return mons;
  }

  // ---- screenshots: the page's buttons answer; there are no pictures in the demo
  var cap = { ok: true, shots: [], monitors: [{ w: 3840, h: 2160, main: true }, { w: 1920, h: 1080, main: false }], repeat: null,
    folder: 'C:\\Users\\you\\Pictures\\Dustdeck', last: null, picking: false };
  function captureCmd(b) {
    if (b.cmd === 'repeat') cap.repeat = { done: 0, total: b.count, every: b.every };
    if (b.cmd === 'repeat-stop') cap.repeat = null;
    if (/^(screen|monitor|window|scroll|pick|again|pick-folder)$/.test(b.cmd)) return { ok: false, error: S('데모에서는 PC 화면을 찍을 수 없어요', 'The demo has no PC screen to capture') };
    return JSON.parse(JSON.stringify(cap));
  }

  // ---- sound
  var snd = {
    ok: true,
    master: { key: '__master', name: S('PC 전체', 'Whole PC'), volume: 42, muted: false, active: true },
    mic: { key: '__mic', name: S('마이크', 'Microphone'), volume: 80, muted: false, active: false },
    devices: [
      { id: 'd1', name: S('스피커', 'Speakers'), sub: 'Realtek', full: S('스피커 (Realtek Audio)', 'Speakers (Realtek Audio)'), kind: 'speaker', 'default': true },
      { id: 'd2', name: S('헤드폰', 'Headphones'), sub: 'USB', full: S('헤드폰 (USB Audio)', 'Headphones (USB Audio)'), kind: 'headphones', 'default': false },
      { id: 'd3', name: 'LG HDR 4K', sub: 'NVIDIA', full: 'LG HDR 4K (NVIDIA High Definition Audio)', kind: 'monitor', 'default': false }],
    apps: [
      { key: 'spotify', name: 'Spotify', volume: 70, muted: false, active: true },
      { key: 'chrome', name: 'Chrome', volume: 100, muted: false, active: true },
      { key: 'discord', name: 'Discord', volume: 55, muted: false, active: false }]
  };
  function soundCmd(b) {
    var all = [snd.master, snd.mic].concat(snd.apps);
    for (var i = 0; i < all.length; i++) {
      if (all[i].key !== b.app) continue;
      if (b.cmd === 'volume') all[i].volume = Math.max(0, Math.min(100, Math.round(+b.value)));
      if (b.cmd === 'mute') all[i].muted = !!b.value;
    }
    if (b.cmd === 'device') for (var j = 0; j < snd.devices.length; j++) snd.devices[j]['default'] = snd.devices[j].id === b.id;
    return snd;
  }

  // ---- lights named in the deck: on and off from their buttons
  var lights = {};
  for (var ln in (DEMO.decks[LANG].deck.lights || {})) lights[ln] = { ok: true, on: true, bright: 70, ct: 3200 };

  function state() {
    var latest = notes.length ? notes[0] : null;
    return { ok: true, version: deck.version, build: 'demo', lang: LANG, lights: lights, media: media(), obs: { ok: false },
      notify: { count: notes.length, latest: latest, apps: { discord: 2 } },
      weather: { ok: true, name: S('서울', 'Seoul'), temp: 3, code: 1, day: 1, hi: 6, lo: -2 }, update: null, windone: [], front: null };
  }

  // what the PC would do, told to the demo page around the tablet (its pretend PC screen)
  function tell(msg) { try { window.parent.postMessage({ dustdeck: msg }, '*'); } catch (e) { /* not framed */ } }
  function describe(a) {
    a = a || {};
    if (a.type === 'hotkey') return a.keys;
    if (a.type === 'open') return a.target;
    if (a.type === 'text') return '"' + (a.text || '') + '"';
    if (a.type === 'multi') return (a.actions || []).map(describe).join(' → ');
    if (a.type === 'wait') return (a.ms || 0) / 1000 + 's';
    return a.type + (a.cmd ? ' ' + a.cmd : '');
  }
  // the tablet's own editing: kept until the page is loaded again
  function arrange(b) {
    if (b.op === 'all') { for (var n = 0, r; n < b.steps.length; n++) { r = arrange(b.steps[n]); if (!r.ok) return r; } return r; }
    if (b.op === 'bar') {
      if (b.railCols !== undefined) deck.railCols = b.railCols || null;
      if (b.navSize !== undefined) deck.navSize = b.navSize || null;
      deck.version = String(+new Date());
      return { ok: true, version: deck.version };
    }
    if (b.op === 'order') {
      var own = b.page === undefined ? deck : deck.pages[b.page], key = b.page === undefined ? 'pages' : 'sections', had = own[key];
      own[key] = b.items.map(function (it) { had[it.from].hidden = it.hidden; return had[it.from]; });
      deck.version = String(+new Date());
      return { ok: true, version: deck.version };
    }
    if (b.op !== 'grid') return { ok: false, error: S('데모에서는 볼 수 없어요', 'Not in the demo') };
    var p = deck.pages[b.page], g = b.section === null || b.section === undefined ? p : p.sections[b.section], was = g.buttons;
    g.buttons = b.items.map(function (it) {
      if (!it) return null;
      var o = it.from === undefined ? { widget: it.widget, opt: {} } : was[it.from];
      for (var k in it) if (k !== 'from') o[k] = it[k];
      return o;
    });
    g.columns = b.columns; g.rows = b.rows; g.face = b.face;
    deck.version = String(+new Date());
    return { ok: true, version: deck.version };
  }

  function pressed(b) {
    var p = DEMO.decks[LANG].deck.pages[b.page] || {};
    var g = b.section !== null && b.section !== undefined && p.sections ? p.sections[b.section] : p;
    var btn = g && g.buttons ? g.buttons[b.button] : null;
    if (btn) tell({ kind: 'press', label: btn.label || '', what: describe(b.hold ? btn.hold : btn.action) });
    return { ok: true };
  }

  var OFF = { ok: false, error: S('데모에서는 PC를 끄지 않아요', 'The demo does not turn a PC off') };
  function answer(method, path, b) {
    if (method === 'GET') {
      if (path === '/api/deck') return deck;
      if (path === '/api/state') return state();
      if (path === '/api/notify') return notifyList();
      if (path === '/api/status') return status();
      if (path === '/api/themes') return { ok: true, now: deck.theme || '', themes: DEMO.themes.map(function (t) { var o = {}; for (var k in t) o[k] = t[k]; o.name = t.names[LANG]; return o; }) };
      if (path === '/api/bookmarks') return bookmarks();
      if (path === '/api/windows') return { ok: true, windows: wins, monitors: 2, arrange: true };
      if (path === '/api/sound') return snd;
      if (path === '/api/monitors') return mons;
      if (path === '/api/capture') return cap;
      if (path === '/api/running') return { ok: true, app: '' };
      if (path === '/api/chat') return { ok: false, error: S('데모에는 방송 채팅이 없어요', 'No stream chat in the demo') };
      return { ok: false, error: S('데모에서는 볼 수 없어요', 'Not in the demo') };
    }
    if (path === '/api/media') return mediaCmd(b.cmd, b.value);
    if (path === '/api/notify') {
      if (b.cmd === 'clear') notes = [];
      if (b.cmd === 'dismiss') notes = notes.filter(function (n) { return n.id !== b.id; });
      return notifyList();
    }
    if (path === '/api/windows') return windowCmd(b);
    if (path === '/api/sound') return soundCmd(b);
    if (path === '/api/monitors') return monitorsCmd(b);
    if (path === '/api/capture') return captureCmd(b);
    if (path === '/api/power') return OFF;
    if (path === '/api/numpad') { tell({ kind: 'press', label: S('숫자 키패드', 'Number pad'), what: b.key }); return { ok: true }; }
    if (path === '/api/remote') { tell({ kind: 'remote', body: b }); return { ok: true }; }
    if (path === '/api/arrange') return arrange(b);
    if (path === '/api/press') return pressed(b);
    if (path === '/api/open-editor') { setTimeout(function () { window.top.location.href = 'editor.html?lang=' + LANG; }, 600); return { ok: true }; }
    // presses, touchpad, bookmarks, "don't ask here", logs: accepted, nothing runs
    return { ok: true };
  }

  function FakeXHR() { this.readyState = 0; this.status = 0; this.responseText = ''; this.timeout = 0; this.onreadystatechange = null; }
  FakeXHR.prototype.open = function (method, url) { this.method = method; this.url = url; this.readyState = 1; };
  FakeXHR.prototype.setRequestHeader = function () {};
  FakeXHR.prototype.abort = function () {};
  FakeXHR.prototype.send = function (body) {
    var self = this, path = this.url.split('?')[0].replace(/^.*?(\/api\/)/, '/api/');
    var b = null;
    try { b = body ? JSON.parse(body) : null; } catch (e) { b = null; }
    setTimeout(function () {
      self.status = 200;
      self.responseText = JSON.stringify(answer(self.method, path, b || {}));
      self.readyState = 4;
      if (self.onreadystatechange) self.onreadystatechange();
    }, 40);
  };
  window.XMLHttpRequest = FakeXHR;

  // pictures the PC would hand out: album art drawn above, anything else left blank
  function fixArt(el) {
    if (el.tagName === 'IMG') {
      var src = el.getAttribute('src') || '', m = /\/api\/art\?id=demo(\d+)/.exec(src);
      if (m) el.setAttribute('src', art(+m[1]));
    }
    var bg = el.style && el.style.backgroundImage, mb = bg && /\/api\/art\?id=demo(\d+)/.exec(bg);
    if (mb) el.style.backgroundImage = 'url("' + art(+mb[1]) + '")';
  }
  new MutationObserver(function (list) {
    for (var i = 0; i < list.length; i++) {
      if (list[i].type === 'attributes') fixArt(list[i].target);
      else for (var j = 0; j < list[i].addedNodes.length; j++) {
        var n = list[i].addedNodes[j];
        if (n.nodeType !== 1) continue;
        fixArt(n);
        var imgs = n.getElementsByTagName('img');
        for (var k = 0; k < imgs.length; k++) fixArt(imgs[k]);
      }
    }
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['src', 'style'], childList: true, subtree: true });
})();

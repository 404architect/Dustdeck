/* Dustdeck web demo: the button editor with no PC behind it.
   make-demo.ps1 copies the real editor from web/ and loads this file before edit.js. It answers
   the editor's /api/edit/* calls in the browser: the deck is a starter deck (deck-rs/defaults),
   changes are kept in this browser's localStorage, and anything that needs the PC (running a
   button, OBS, pairing a tablet, uploading pictures) answers that the demo cannot do it.
   DEMO (demo-data.js, written by make-demo.ps1): { meta: { version, themes }, decks: { en, ko } }.
   Every path the editor calls must be in ROUTES or OFF; make-demo.ps1 warns about any other. */
(function () {
  var S = function (ko, en) { return LANG === 'en' ? en : ko; };
  var KEY = 'dustdeck.demo.deck.' + LANG;
  var OFF_MSG = S('데모에서는 PC와 연결되어 있지 않아 이 기능을 쓸 수 없어요', 'This demo is not connected to a PC, so this does not work here');

  var deck = null;
  try { deck = JSON.parse(localStorage.getItem(KEY)); } catch (e) { /* none yet */ }
  if (!deck || !Array.isArray(deck.pages)) deck = JSON.parse(JSON.stringify(DEMO.decks[LANG]));
  var n = 1, version = 'demo-1';
  var themes = DEMO.meta.themes.map(function (t) { return Object.assign({}, t, { name: LANG === 'ko' ? t.ko : t.en }); });

  // what a PC would list: programs, open windows, bookmarks, sound devices
  var ROUTES = {
    'GET /api/edit/deck': function () {
      return { ok: true, deck: deck, lights: Object.keys(deck.lights || {}), icons: [], themes: themes,
        update: null, running: DEMO.meta.version, version: version };
    },
    'GET /api/edit/version': function () { return { ok: true, version: version, panel: '' }; },
    'POST /api/edit/save': function (b) {
      deck = b.deck;
      version = 'demo-' + (++n);
      try { localStorage.setItem(KEY, JSON.stringify(deck)); } catch (e) { /* private mode: kept until reload */ }
      return { ok: true, version: version };
    },
    'GET /api/edit/backups': function () { return { ok: true, backups: [] }; },
    'GET /api/edit/apps': function () {
      return { ok: true, apps: [
        { name: 'Spotify', id: 'SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify' },
        { name: 'Visual Studio Code', id: 'Microsoft.VisualStudioCode' },
        { name: 'OBS Studio', id: 'C:\\Program Files\\obs-studio\\bin\\64bit\\obs64.exe' },
        { name: 'Calculator', id: 'Microsoft.WindowsCalculator_8wekyb3d8bbwe!App' },
        { name: 'Notepad', id: 'Microsoft.WindowsNotepad_8wekyb3d8bbwe!App' }] };
    },
    'GET /api/edit/windows': function () { return { ok: true, apps: ['chrome.exe', 'code.exe', 'obs64.exe', 'spotify.exe', 'explorer.exe'] }; },
    'GET /api/edit/browsers': function () { return { ok: true, browsers: [{ key: 'chrome:Default', title: 'Chrome', count: 4 }] }; },
    'GET /api/edit/bookmarks': function () {
      return { ok: true, bookmarks: [
        { browser: 'Chrome', folder: '', name: 'GitHub', url: 'https://github.com' },
        { browser: 'Chrome', folder: '', name: 'YouTube', url: 'https://www.youtube.com' },
        { browser: 'Chrome', folder: 'Work', name: 'Gmail', url: 'https://mail.google.com' },
        { browser: 'Chrome', folder: 'Work', name: 'Calendar', url: 'https://calendar.google.com' }] };
    },
    'GET /api/edit/sound': function () {
      return { ok: true, devices: [
        { name: S('스피커', 'Speakers'), sub: 'Realtek', kind: 'output' },
        { name: S('헤드폰', 'Headphones'), sub: 'USB', kind: 'output' }] };
    },
    'GET /api/edit/connect': function () { return { ok: true, address: 'http://192.168.0.10:8090', code: '', connected: false }; },
    // a page file is written in the browser; the demo has no uploaded pictures to put in it
    'POST /api/edit/export': function () { return { ok: true, images: {} }; }
  };
  var OFF = ['/api/edit/test', '/api/edit/icon', '/api/edit/import', '/api/edit/restore', '/api/edit/pair', '/api/edit/obs'];

  var realFetch = window.fetch.bind(window);
  window.fetch = function (url, opts) {
    var u = new URL(url, location.href);
    var at = u.pathname.indexOf('/api/');
    if (at < 0) return realFetch(url, opts);
    var path = u.pathname.slice(at), method = (opts && opts.method) || 'GET';
    var route = ROUTES[method + ' ' + path], res;
    if (route) res = route(opts && opts.body ? JSON.parse(opts.body) : null);
    else res = { ok: false, error: OFF_MSG };
    return Promise.resolve(new Response(JSON.stringify(res), { headers: { 'Content-Type': 'application/json' } }));
  };

  // pictures that only a PC can give (a program's own icon, uploaded images): leave them out
  document.addEventListener('error', function (e) {
    var t = e.target;
    if (t && t.tagName === 'IMG' && /\/(api|icons)\//.test(t.getAttribute('src') || '')) t.style.visibility = 'hidden';
  }, true);

  // the demo strip in the header: what this is, the language, a fresh start
  function setLang(l) {
    try { localStorage.setItem('dustdeck.demo.lang', l); } catch (e) { /* private mode */ }
    location.href = location.pathname + '?lang=' + l;
  }
  var bar = document.createElement('div');
  bar.className = 'demo-bar';
  var tag = document.createElement('span');
  tag.className = 'demo-tag';
  tag.textContent = S('데모', 'Demo') + ' · v' + DEMO.meta.version;
  tag.title = S('PC와 연결되어 있지 않아요. 바꾼 내용은 이 브라우저에만 남아요.', 'Not connected to a PC. Changes stay in this browser only.');
  var note = document.createElement('span');
  note.className = 'demo-note';
  note.textContent = S('PC 없이 둘러보는 편집 화면이에요. 바꾼 내용은 이 브라우저에만 남아요.', 'The editor without a PC. Changes stay in this browser only.');
  var langs = document.createElement('span');
  langs.className = 'demo-langs';
  [['en', 'English'], ['ko', '한국어']].forEach(function (x) {
    var b = document.createElement('button');
    b.textContent = x[1];
    if (x[0] === LANG) b.className = 'on';
    b.onclick = function () { if (x[0] !== LANG) setLang(x[0]); };
    langs.appendChild(b);
  });
  var reset = document.createElement('button');
  reset.className = 'demo-reset';
  reset.textContent = S('처음 상태로', 'Start over');
  reset.onclick = function () {
    if (!confirm(S('바꾼 내용을 지우고 처음 상태로 돌아갈까요?', 'Clear your changes and start over?'))) return;
    try { localStorage.removeItem(KEY); } catch (e) { /* private mode */ }
    location.reload();
  };
  var gh = document.createElement('a');
  gh.className = 'demo-gh';
  gh.href = 'https://github.com/404architect/dustdeck';
  gh.target = '_blank';
  gh.rel = 'noopener';
  gh.textContent = 'GitHub';
  bar.appendChild(tag);
  bar.appendChild(note);
  bar.appendChild(langs);
  bar.appendChild(reset);
  bar.appendChild(gh);
  var brand = document.querySelector('header .brand');
  brand.parentNode.insertBefore(bar, brand.nextSibling);
})();

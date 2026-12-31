/* Dustdeck web demo: the button editor with no PC behind it.
   make-demo.ps1 copies the real editor from web/ and loads this file before edit.js. It answers
   the editor's /api/edit/* calls in the browser: the deck is a starter deck (deck-rs/defaults),
   changes are kept in this browser's localStorage, and anything that needs the PC (running a
   button, OBS, pairing a tablet, uploading pictures) answers that the demo cannot do it.
   DEMO (demo-data.js, written by make-demo.ps1): { version, themes, decks: { en|ko: { deck, tablet } } }.
   Every path the editor calls must be in ROUTES or OFF; make-demo.ps1 warns about any other. */
(function () {
  var S = L;  // i18n.js
  var KEY = 'dustdeck.demo.deck.v2.' + LANG;
  var OFF_MSG = S('데모에서는 PC와 연결되어 있지 않아 이 기능을 쓸 수 없어요', 'This demo is not connected to a PC, so this does not work here');

  var deck = null;
  try { deck = JSON.parse(localStorage.getItem(KEY)); } catch (e) { /* none yet */ }
  if (!deck || !Array.isArray(deck.pages)) deck = JSON.parse(JSON.stringify(DEMO.decks[LANG].deck));
  var n = 1, version = 'demo-1';
  var themes = DEMO.themes.map(function (t) { return Object.assign({}, t, { name: t.names[LANG] }); });

  // what a PC would list: programs, open windows, bookmarks, sound devices
  var ROUTES = {
    'GET /api/edit/deck': function () {
      return { ok: true, deck: deck, lights: Object.keys(deck.lights || {}), icons: [], packed: DEMO.decks[LANG].tablet.icons || {}, themes: themes,
        update: null, running: DEMO.version, version: version };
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
        { name: S('헤드폰', 'Headphones'), sub: 'USB', kind: 'output' }], apps: [{ key: 'spotify', name: 'Spotify' }, { key: 'chrome', name: 'Chrome' }] };
    },
    'GET /api/edit/connect': function () { return { ok: true, address: 'http://192.168.0.10:8090', name_address: 'http://mypc.local:8090/', code: '', connected: false }; },
    // a page file is written in the browser; the demo has no uploaded pictures to put in it
    'POST /api/edit/export': function () { return { ok: true, images: {} }; }
  };
  var OFF = ['/api/edit/test', '/api/edit/icon', '/api/edit/import', '/api/edit/restore', '/api/edit/pair', '/api/edit/obs'];

  var realFetch = window.fetch.bind(window);
  window.fetch = function (url, opts) {
    var u = new URL(url, location.href);
    var at = u.pathname.indexOf('/api/');
    if (at < 0) return realFetch(url, opts);
    // the icon collections are plain files beside the page here
    if (/\/api\/edit\/iconpack$/.test(u.pathname)) return realFetch('icons-' + u.searchParams.get('set') + '.txt');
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

  // the demo strip in the header (bar.js)
  var brand = document.querySelector('header .brand');
  brand.parentNode.insertBefore(demoBar('editor', function () {
    try { localStorage.removeItem(KEY); } catch (e) { /* private mode */ }
  }), brand.nextSibling);
})();

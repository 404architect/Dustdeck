/* Dustdeck client. ES5 only: must run on Safari 9 (iPad 2, iOS 9.3.5). */
(function () {
  'use strict';

  var BAR = 116, NOWBAR = 80, GAP = 12, TABGAP = 8;  // BAR: set by layoutBar()
  // On its side the screen is short, so the tab bar stands up along one edge (deck "tabSide":
  // "left" by default, "right", or "bottom" to keep it under the keys). RAIL is its width then.
  var RAIL = 0, RAILSIDE = '';
  var TOP = 0;  // height of the page-tab row above grouped pages (set in render)
  // The key comes from pairing (kept in this browser); an old ?k= address still works once.
  var key = param('k') || recall('deck.key') || '';
  var deck = null, page = 0, lights = {}, obs = null, nodes = [];
  var media = null, mediaAt = 0, player = null;
  var panel = null, notifyCount = 0;
  var nowShown = false, nowArt = null, nowPlaying = null, nowVideo = null;
  var lastTouch = 0, lastActivity = Date.now(), failures = 0, toastTimer = null, nightOn = false;
  var build = null;

  // Old Safari gives no way to see errors on the tablet, so send them to the PC log.
  window.onerror = function (msg, src, line) {
    try {
      request('POST', '/api/clientlog', { msg: String(msg), line: line, page: page }, function () {});
    } catch (e) { /* nothing else to do */ }
  };

  var SPEAKER = '<path d="M3 9h4l5-4v14l-5-4H3z"/>';
  var ICONS = {
    prev: '<svg viewBox="0 0 24 24"><path d="M6 5h2.2v14H6zM19 5v14L9 12z"/></svg>',
    next: '<svg viewBox="0 0 24 24"><path d="M15.8 5H18v14h-2.2zM5 5l10 7-10 7z"/></svg>',
    play: '<svg viewBox="0 0 24 24"><path d="M8 4.5l12 7.5-12 7.5z"/></svg>',
    pause: '<svg viewBox="0 0 24 24"><path d="M6.5 4.5h4v15h-4zM13.5 4.5h4v15h-4z"/></svg>',
    speaker: '<svg viewBox="0 0 24 24">' + SPEAKER + '<path d="M16 9a4 4 0 0 1 0 6" class="line"/></svg>',
    mute: '<svg viewBox="0 0 24 24">' + SPEAKER + '<path d="M15 9.5l5 5M20 9.5l-5 5" class="line"/></svg>',
    mic: '<svg viewBox="0 0 24 24"><path d="M9 6a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0z"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" class="line"/></svg>',
    micoff: '<svg viewBox="0 0 24 24"><path d="M9 6a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0z"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M4 4l16 16" class="line"/></svg>',
    down: '<svg viewBox="0 0 24 24">' + SPEAKER + '<path d="M15 12h6" class="line"/></svg>',
    up: '<svg viewBox="0 0 24 24">' + SPEAKER + '<path d="M15 12h6M18 9v6" class="line"/></svg>',
    back10: '<svg viewBox="0 0 24 24"><path d="M11.5 4.5L3 10.5l8.5 6zM21 4.5l-8.5 6 8.5 6z"/>' +
      '<text x="12" y="23" text-anchor="middle" font-size="6" font-weight="700">10</text></svg>',
    fwd10: '<svg viewBox="0 0 24 24"><path d="M3 4.5l8.5 6-8.5 6zM12.5 4.5l8.5 6-8.5 6z"/>' +
      '<text x="12" y="23" text-anchor="middle" font-size="6" font-weight="700">10</text></svg>',
    // always on top: an outline pin when off, a filled pin (on a lit button) when on
    pin: '<svg viewBox="0 0 24 24"><path d="M9 3h6M10 3v6l-3 4h10l-3-4V3M12 13v8M4 4l16 16" class="line heavy"/></svg>',
    pinon: '<svg viewBox="0 0 24 24"><path d="M9 3h6l-1 0v6l3 4H7l3-4V3z"/><path d="M9 3h6M12 13v8" class="line heavy"/></svg>',
    closetab: '<svg viewBox="0 0 24 24"><path d="M3 5h18v15H3zM3 9h18" class="line heavy"/>' +
      '<path d="M9.2 11.8l5.6 5.6M14.8 11.8l-5.6 5.6" class="line heavy"/></svg>',
    full: '<svg viewBox="0 0 24 24"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" class="line"/></svg>',
    unfull: '<svg viewBox="0 0 24 24"><path d="M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5" class="line"/></svg>',
    note: '<svg viewBox="0 0 24 24"><path d="M9 4v11.3A3.5 3.5 0 1 0 11 18.5V8h7V4z"/></svg>',
    shuffle: '<svg viewBox="0 0 24 24"><path d="M3 7h3.5c2 0 3.2 1 4.3 2.6l2.4 3.8C14.3 15 15.5 16 17.5 16H21' +
      'M3 16h3.5c2 0 3.2-1 4.3-2.6M13.2 9.6C14.3 8 15.5 7 17.5 7H21M18.5 4.5L21 7l-2.5 2.5M18.5 13.5L21 16l-2.5 2.5" class="line heavy"/></svg>',
    repeat: '<svg viewBox="0 0 24 24"><path d="M4 11V9.5A2.5 2.5 0 0 1 6.5 7H19M16.5 4.5L19 7l-2.5 2.5' +
      'M20 13v1.5A2.5 2.5 0 0 1 17.5 17H5M7.5 19.5L5 17l2.5-2.5" class="line heavy"/></svg>',
    repeat1: '<svg viewBox="0 0 24 24"><path d="M4 11V9.5A2.5 2.5 0 0 1 6.5 7H19M16.5 4.5L19 7l-2.5 2.5' +
      'M20 13v1.5A2.5 2.5 0 0 1 17.5 17H5M7.5 19.5L5 17l2.5-2.5" class="line heavy"/>' +
      '<text x="12" y="14.3" text-anchor="middle" font-size="7" font-weight="700">1</text></svg>'
  };

  // ------------------------------------------------------------ helpers

  function param(name) {
    var m = new RegExp('[?&]' + name + '=([^&]*)').exec(location.search);
    return m ? decodeURIComponent(m[1]) : null;
  }
  function $(id) { return document.getElementById(id); }
  function hasClass(el, c) { return (' ' + el.className + ' ').indexOf(' ' + c + ' ') >= 0; }
  function addClass(el, c) { if (!hasClass(el, c)) el.className += ' ' + c; }
  function removeClass(el, c) {
    el.className = (' ' + el.className + ' ').replace(' ' + c + ' ', ' ').replace(/^\s+|\s+$/g, '');
  }
  function setText(id, text) { var el = $(id); if (el && el.textContent !== text) el.textContent = text; }
  function pad(n) { return n < 10 ? '0' + n : String(n); }
  function fmtTime(s) { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ':' + pad(s % 60); }
  function withKey(url) { return url + (url.indexOf('?') < 0 ? '?' : '&') + 'k=' + encodeURIComponent(key); }

  function request(method, url, body, cb) {
    var r = new XMLHttpRequest();
    r.open(method, withKey(url), true);
    r.timeout = 6000;
    r.onreadystatechange = function () {
      if (r.readyState !== 4) return;
      var data = null;
      try { data = JSON.parse(r.responseText); } catch (e) { data = null; }
      if (r.status === 401) showPair();
      // The PC took the key again (it was restarted, or another copy answered for a moment):
      // nothing to pair, so drop the number screen.
      else if (r.status === 200 && pairing && key && url.indexOf('/api/pair') !== 0) hidePair();
      cb(r.status, data);
    };
    if (body) r.setRequestHeader('Content-Type', 'application/json');
    r.send(body ? JSON.stringify(body) : null);
  }

  function toast(msg, good) {
    var t = $('toast');
    t.className = good ? 'good' : '';
    t.textContent = msg;
    t.style.display = 'block';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.style.display = 'none'; }, 4000);
    timeBar(t, 4000);
  }

  // A line along the bottom of a popup that shrinks until the popup goes away.
  function timeBar(el, ms) {
    var bar = el.querySelector('.tbar');
    if (!bar) { bar = document.createElement('div'); bar.className = 'tbar'; el.appendChild(bar); }
    bar.style.webkitTransition = bar.style.transition = 'none';
    bar.style.width = '100%';
    void bar.offsetWidth;  // apply the full width before animating from it
    bar.style.webkitTransition = bar.style.transition = 'width ' + ms + 'ms linear';
    bar.style.width = '0';
  }

  // A finger that moved (scrolling a list) is not a tap. Nested taps (an X inside a card)
  // don't reach the outer element.
  function onTap(el, fn) {
    var x0 = 0, y0 = 0, moved = false;
    el.addEventListener('touchstart', function (e) {
      lastTouch = Date.now(); moved = false; x0 = e.touches[0].pageX; y0 = e.touches[0].pageY; addClass(el, 'down');
    }, false);
    el.addEventListener('touchmove', function (e) {
      var t = e.touches[0];
      if (Math.abs(t.pageY - y0) > 10 || Math.abs(t.pageX - x0) > 10) { moved = true; removeClass(el, 'down'); }
    }, false);
    el.addEventListener('touchend', function (e) {
      e.preventDefault();
      e.stopPropagation();
      lastTouch = Date.now();
      removeClass(el, 'down');
      if (!moved) fn(e);
    }, false);
    el.addEventListener('touchcancel', function () { removeClass(el, 'down'); }, false);
    el.addEventListener('click', function (e) { e.stopPropagation(); if (Date.now() - lastTouch > 800) fn(e); }, false);
  }

  // Like onTap, for a button that also does something when held down: after HOLD_MS without
  // moving, hold() runs at once (the finger is still down) and lifting it runs nothing more.
  var HOLD_MS = 500;

  function onHold(el, tap, hold) {
    var x0 = 0, y0 = 0, moved = false, held = false, timer = null;
    var start = function (x, y) {
      moved = false; held = false; x0 = x; y0 = y; addClass(el, 'down');
      clearTimeout(timer);
      timer = setTimeout(function () {
        if (moved) return;
        held = true;
        removeClass(el, 'down');
        addClass(el, 'held');
        setTimeout(function () { removeClass(el, 'held'); }, 450);
        hold();
      }, HOLD_MS);
    };
    var end = function () {
      clearTimeout(timer);
      removeClass(el, 'down');
      if (!moved && !held) tap();
      held = true;  // a mouseup after the touch must not tap again
    };
    el.addEventListener('touchstart', function (e) {
      lastTouch = Date.now(); start(e.touches[0].pageX, e.touches[0].pageY);
    }, false);
    el.addEventListener('touchmove', function (e) {
      var t = e.touches[0];
      if (Math.abs(t.pageY - y0) > 10 || Math.abs(t.pageX - x0) > 10) { moved = true; clearTimeout(timer); removeClass(el, 'down'); }
    }, false);
    el.addEventListener('touchend', function (e) {
      e.preventDefault(); e.stopPropagation(); lastTouch = Date.now(); end();
    }, false);
    el.addEventListener('touchcancel', function () { moved = true; clearTimeout(timer); removeClass(el, 'down'); }, false);
    // a mouse (the page opened in a PC browser)
    el.addEventListener('mousedown', function (e) { if (Date.now() - lastTouch > 800) start(e.pageX, e.pageY); }, false);
    el.addEventListener('mouseup', function () { if (Date.now() - lastTouch > 800) end(); }, false);
    el.addEventListener('mouseleave', function () { clearTimeout(timer); removeClass(el, 'down'); }, false);
    el.addEventListener('click', function (e) { e.stopPropagation(); }, false);
  }

  function flash(el, ok) {
    var c = ok ? 'ok' : 'err';
    addClass(el, c);
    setTimeout(function () { removeClass(el, c); }, ok ? 350 : 1200);
  }

  function iconHtml(icon) {
    if (!icon) return '';
    if (icon.indexOf('img:') === 0) return '<img src="' + withKey('/icons/' + icon.slice(4)) + '">';
    return window.deckIconSvg ? window.deckIconSvg(icon) : '';
  }

  // ------------------------------------------------------------ add to home screen

  // A web page can't put itself on the home screen, so after pairing (and on later visits in the
  // browser) the tablet shows how to do it, until the user says they've got it. Opened from the
  // home screen the page runs full screen ("standalone") and the guide stays away.
  function standalone() {
    if (window.navigator.standalone === true) return true;
    try { return !!(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches); } catch (e) { return false; }
  }

  var SHARE_SVG = '<svg viewBox="0 0 24 24" class="a2share"><path d="M12 3v12M8 7l4-4 4 4M6 10H5v11h14V10h-1" class="line"/></svg>';

  function homeGuide() {
    if (standalone() || recall('deck.a2hs') === 'done' || $('a2hs')) return;
    var ua = navigator.userAgent;
    var steps, awake, dim;
    if (/iPad|iPhone|iPod/.test(ua)) {
      // Auto-Lock sat under General up to iOS 9 and moved to Display & Brightness in iOS 10.
      var ios = parseInt((/OS (\d+)_/.exec(ua) || [])[1], 10) || 0;
      awake = ios && ios < 10 ? T('설정 → 일반 → 자동 잠금 → \'안 함\'') : T('설정 → 디스플레이 및 밝기 → 자동 잠금 → \'안 함\'');
      steps = [T('Safari 위쪽의 공유 버튼 {icon}을 누르세요', { icon: SHARE_SVG }), T('\'홈 화면에 추가\'를 누르세요'), T('오른쪽 위 \'추가\'를 누르세요')];
    } else if (/Android/.test(ua)) {
      awake = T('설정 → 디스플레이 → 화면 자동 꺼짐 → 가장 긴 시간 (또는 개발자 옵션 → \'충전 중 화면 켜짐 유지\')');
      steps = [T('브라우저 오른쪽 위 메뉴(⋮)를 누르세요'), T('\'홈 화면에 추가\' 또는 \'앱 설치\'를 누르세요'), T('\'추가\'를 누르세요')];
    } else {
      awake = T('기기 설정에서 화면 자동 꺼짐(자동 잠금)을 끄세요');
      dim = T('기기 설정에서 밝기를 낮추세요');
      steps = [T('브라우저 메뉴를 여세요'), T('\'홈 화면에 추가\'를 찾아 누르세요'), T('\'추가\'를 누르세요')];
    }
    var html = '<div class="abox"><div class="atitle">' + T('거의 다 됐어요! 태블릿에서 세 가지만 해 주세요') + '</div>' +
      '<div class="atitle sub">1. ' + T('홈 화면에 추가하세요') + '</div>' +
      '<div class="amsg">' + T('앱처럼 전체 화면으로 열리고, 주소를 다시 입력할 필요가 없어요') + '</div><ol>';
    for (var i = 0; i < steps.length; i++) html += '<li>' + steps[i] + '</li>';
    html += '</ol><div class="anote">' + T('홈 화면 아이콘으로 처음 열면 연결 번호를 한 번 더 입력해요') + '</div>' +
      '<div class="atitle sub">2. ' + T('화면이 꺼지지 않게 하세요') + '</div>' +
      '<div class="amsg">' + T('충전기에 꽂아 두고 계속 켜 두는 기기라서, 화면이 저절로 꺼지지 않게 설정해 주세요.') + '</div>' +
      '<div class="aawake">' + awake + '</div>' +
      '<div class="atitle sub">3. ' + T('밝기를 살짝 낮추세요') + '</div>' +
      '<div class="amsg">' + T('하루 종일 켜 두면 눈도 덜 부시고, 배터리와 화면도 오래가요.') + '</div>' +
      '<div class="aawake">' + dim + '</div>' +
      '<div class="abtns"><div class="abtn" id="a2hs-later">' + T('나중에') + '</div>' +
      '<div class="abtn main" id="a2hs-ok">' + T('다 했어요') + '</div></div></div>';
    var el = document.createElement('div');
    el.id = 'a2hs';
    el.innerHTML = html;
    document.body.appendChild(el);
    function close(done) {
      return function () {
        if (done) remember('deck.a2hs', 'done');
        if (el.parentNode) el.parentNode.removeChild(el);
      };
    }
    onTap($('a2hs-later'), close(false));
    onTap($('a2hs-ok'), close(true));
  }

  // ------------------------------------------------------------ pairing

  // Shown when this browser has no key (or the PC no longer accepts it): the PC shows a
  // 6-digit number, typed here on a keypad, and the PC answers with the key.
  var pairing = null;

  function showPair() {
    if (pairing) return;
    var el = document.createElement('div');
    el.id = 'pair';
    el.innerHTML = '<div class="pbox"><div class="ptitle2">' + T('PC와 연결') + '</div>' +
      '<div class="pmsg">' + T('PC에 뜬 6자리 번호를 입력하세요') + '<br>' + T('(편집 화면 왼쪽 아래, 또는 화면 오른쪽 아래 알림)') + '</div>' +
      '<div class="pdigits"></div><div class="perr"></div><div class="pkeys"></div></div>';
    document.body.appendChild(el);
    var box = el.firstChild;
    pairing = { el: el, code: '', digits: box.childNodes[2], err: box.childNodes[3], busy: false };
    var keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', T('다시 요청'), '0', T('지우기')];
    for (var i = 0; i < keys.length; i++) {
      var k = document.createElement('div');
      k.className = 'pkey' + (keys[i].length > 1 ? ' small' : '');
      k.textContent = keys[i];
      box.childNodes[4].appendChild(k);
      onTap(k, pairKey(keys[i]));
    }
    drawDigits();
    askCode();
    // A number lasts 2 minutes on the PC; keep one ready while this screen is up.
    pairing.timer = setInterval(function () { if (pairing && !pairing.busy && !pairing.code) askCode(); }, 100000);
  }

  function hidePair() {
    if (!pairing) return;
    clearInterval(pairing.timer);
    if (pairing.el.parentNode) pairing.el.parentNode.removeChild(pairing.el);
    pairing = null;
  }

  function drawDigits() {
    var html = '';
    for (var i = 0; i < 6; i++) html += '<span class="pd' + (i === 3 ? ' gap' : '') + '">' + (pairing.code.charAt(i) || '') + '</span>';
    pairing.digits.innerHTML = html;
  }

  function askCode() {
    pairing.err.textContent = '';
    request('POST', '/api/pair/start', {}, function (st, data) {
      if (!pairing) return;
      if (st !== 200 || !data) pairing.err.textContent = T('PC에 연결할 수 없어요. PC에서 Dustdeck이 켜져 있는지 확인해 주세요');
      else if (!data.ok) pairing.err.textContent = data.error;
    });
  }

  function pairKey(k) {
    return function () {
      if (!pairing || pairing.busy) return;
      if (k === T('다시 요청')) { pairing.code = ''; drawDigits(); askCode(); return; }
      if (k === T('지우기')) { pairing.code = pairing.code.slice(0, -1); drawDigits(); return; }
      if (pairing.code.length >= 6) return;
      pairing.code += k;
      drawDigits();
      if (pairing.code.length === 6) sendCode();
    };
  }

  function sendCode() {
    pairing.busy = true;
    pairing.err.textContent = '';
    request('POST', '/api/pair', { code: pairing.code }, function (st, data) {
      pairing.busy = false;
      if (st === 200 && data && data.ok && data.key) {
        remember('deck.key', data.key);
        location.replace(location.pathname);  // start over with the key
        return;
      }
      pairing.code = '';
      drawDigits();
      pairing.err.textContent = data ? (data.error || T('연결하지 못했어요')) : T('PC에 연결할 수 없어요');
    });
  }

  // ------------------------------------------------------------ deck

  function loadDeck() {
    request('GET', '/api/deck', null, function (st, data) {
      if (st === 401) return;  // the pairing screen is up
      if (st !== 200 || !data) { setTimeout(loadDeck, 3000); return; }
      deck = data;
      if (page >= deck.pages.length) page = 0;
      render();
      tick();
    });
  }

  function playerPage() {
    if (!deck) return -1;
    for (var i = 0; i < deck.pages.length; i++) if (deck.pages[i].type === 'player') return i;
    return -1;
  }

  function render() {
    if (!deck) return;
    $('grid').innerHTML = '';
    nodes = [];
    player = null;
    panel = null;
    var p = deck.pages[page];
    layoutBar();
    renderPageTabs();
    if (p.type === 'player') buildPlayer();
    else if (p.type === 'notify' || p.type === 'sound' || p.type === 'status' || p.type === 'bookmarks') buildPanel(p.type, 0);
    else if (p.sections && p.sections.length) buildMenu(p);
    else buildGrid(p, 0, null);
    renderTabs();
    setBadge();
    applyLights();
    updateMedia();
  }

  var PAGE_ICONS = { notify: 'bell', bookmarks: 'bookmark', player: 'play', sound: 'soundset', status: 'pcstatus' };

  function pageIcon(p) { return p.icon || PAGE_ICONS[p.type] || 'grid'; }

  // The tab bar: a row of square tiles, one per tab plus the editor gear, each an icon over a
  // short name. Upright they fill the screen width; on its side the screen is short, so the
  // tiles stay small and sit in the middle. The bar is one tile high.
  var LANDSCAPE_TILE = 110;

  function railSide() {
    if (!deck || window.innerWidth <= window.innerHeight) return '';
    return deck.tabSide === 'bottom' ? '' : deck.tabSide === 'right' ? 'right' : 'left';
  }

  // the width the pages get (the whole screen, less a standing tab bar)
  function viewW() { return window.innerWidth - RAIL; }

  function tileSize() {
    var n = pageEntries().length + 1;
    if (railSide()) return Math.min(LANDSCAPE_TILE, Math.floor((window.innerHeight - TABGAP * (n + 1)) / n));
    var s = Math.floor((window.innerWidth - TABGAP * (n + 1)) / n);
    return window.innerWidth > window.innerHeight ? Math.min(LANDSCAPE_TILE, s) : s;
  }

  function layoutBar() {
    var side = railSide(), s = tileSize(), bar = $('bar').style, nb = $('nowbar').style, g = $('grid').style;
    RAILSIDE = side;
    if (side) {
      RAIL = s + TABGAP * 2;
      BAR = 0;
      bar.top = '0'; bar.height = 'auto'; bar.width = RAIL + 'px';
      bar.left = side === 'left' ? '0' : 'auto';
      bar.right = side === 'right' ? '0' : 'auto';
    } else {
      RAIL = 0;
      BAR = s + TABGAP * 2;
      bar.top = 'auto'; bar.height = BAR + 'px'; bar.width = 'auto'; bar.left = '0'; bar.right = '0';
    }
    $('bar').className = side ? 'rail ' + side : '';
    var l = side === 'left' ? RAIL + 'px' : '0', r = side === 'right' ? RAIL + 'px' : '0';
    g.left = l; g.right = r; nb.left = l; nb.right = r;
    nb.bottom = BAR + 'px';
    g.bottom = (BAR + (nowShown ? NOWBAR : 0)) + 'px';
    placeSheet();
  }

  // Lying down: tabs from the top, the gear at the bottom. Upright: a centered row.
  function placeTile(el, i, n, s) {
    if (RAILSIDE) {
      el.style.left = TABGAP + 'px';
      el.style.top = (i === n - 1 ? window.innerHeight - TABGAP - s : TABGAP + i * (s + TABGAP)) + 'px';
    } else {
      var left = Math.floor((window.innerWidth - (n * s + (n - 1) * TABGAP)) / 2);
      el.style.left = (left + i * (s + TABGAP)) + 'px';
      el.style.top = TABGAP + 'px';
    }
    el.style.width = s + 'px';
    el.style.height = s + 'px';
  }

  // Pages that share a "group" name take one tile; the page is picked with tabs above it
  // (same rule as menuEntries for the left menu).
  function pageEntries() { return menuEntries(deck.pages); }

  function renderTabs() {
    var tabs = $('tabs'), entries = pageEntries(), n = entries.length + 1, s = tileSize();
    tabs.innerHTML = '';
    for (var i = 0; i < entries.length; i++) {
      var e = entries[i], first = deck.pages[e.members[0]];
      var t = document.createElement('div');
      t.className = 'tab' + (e.members.indexOf(page) >= 0 ? ' active' : '');
      t.innerHTML = '<div class="ticon">' + iconHtml(pageIcon(first)) + '</div><div class="tlabel"></div>';
      t.lastChild.textContent = e.name;
      for (var j = 0; j < e.members.length; j++) {
        if (deck.pages[e.members[j]].type !== 'notify') continue;
        var bd = document.createElement('span');
        bd.className = 'tbadge';
        bd.id = 'notify-badge';
        t.appendChild(bd);
      }
      placeTile(t, i, n, s);
      tabs.appendChild(t);
      onTap(t, goEntry(e));
    }
    placeTile($('editbtn'), n - 1, n, s);
    sizeTileContent(s);
  }

  // Icon and name scale with the tile (rules added once, then rewritten).
  function sizeTileContent(s) {
    var st = $('tilesize');
    if (!st) { st = document.createElement('style'); st.id = 'tilesize'; document.head.appendChild(st); }
    var ic = Math.round(s * 0.38), fs = Math.max(15, Math.round(s * 0.15));
    st.textContent = '.ticon{width:' + ic + 'px;height:' + ic + 'px;margin-top:' + Math.round((s - ic - fs * 1.3 - 8) / 2) + 'px}' +
      '.ticon svg{width:' + ic + 'px;height:' + ic + 'px}.tlabel{font-size:' + fs + 'px;margin-top:8px}';
  }

  // A grouped tile opens the page used last in its group.
  function goEntry(e) {
    return function () {
      if (e.members.indexOf(page) >= 0) return;
      var last = parseInt(recall('deck.pgrp.' + e.name), 10);
      go(e.members.indexOf(last) >= 0 ? last : e.members[0]);
    };
  }

  // The tab row above a grouped page; sets TOP to the room it takes.
  function renderPageTabs() {
    var old = $('pagetabs');
    if (old) old.parentNode.removeChild(old);
    var e = entryOf(pageEntries(), page);
    TOP = e.members.length > 1 ? TABROW : 0;
    $('grid').style.top = TOP + 'px';
    if (!TOP) return;
    remember('deck.pgrp.' + e.name, page);
    var names = [], icons = [];
    for (var i = 0; i < e.members.length; i++) { names.push(deck.pages[e.members[i]].name); icons.push(pageIcon(deck.pages[e.members[i]])); }
    var row = tabRow(names, icons, e.members.indexOf(page), function (i) { return goTo(e.members[i]); }, 0);
    row.id = 'pagetabs';
    // above the grid (which starts below it), clear of a standing tab bar
    row.style.left = ((RAILSIDE === 'left' ? RAIL : 0) + GAP) + 'px';
    row.style.right = ((RAILSIDE === 'right' ? RAIL : 0) + GAP) + 'px';
    document.body.appendChild(row);
  }

  function goTo(i) { return function () { go(i); }; }

  // Gear in the tab bar: opens the button editor in the PC's browser.
  function openEditor() {
    var el = $('editbtn');
    request('POST', '/api/open-editor', {}, function (st, data) {
      if (st === 200 && data && data.ok) toast(T('PC에서 편집 화면을 열었어요'), true);
      else { flash(el, false); toast((data && data.error) || T('PC에 연결할 수 없어요')); }
    });
  }

  function go(i) {
    closeSheet();
    page = i;
    try { localStorage.setItem('deck.page', String(i)); } catch (e) { /* private mode */ }
    render();
  }

  // ------------------------------------------------------------ square key grid (Stream Deck style)

  // Left menu: each item swaps the key grid on the right.
  function sectionOf(pg) {
    var n = 0;
    try { n = parseInt(localStorage.getItem('deck.sec.' + pg), 10) || 0; } catch (e) { /* private mode */ }
    return Math.min(n, deck.pages[pg].sections.length - 1);
  }

  // Menus that share a "group" name become one menu item whose grids are tabs above the keys.
  // Returns [{ name, icon, members: [section index, ...] }] in the order they first appear.
  function menuEntries(secs) {
    var out = [], byGroup = {};
    for (var i = 0; i < secs.length; i++) {
      var g = secs[i].group;
      if (g && byGroup.hasOwnProperty(g)) { out[byGroup[g]].members.push(i); continue; }
      if (g) byGroup[g] = out.length;
      out.push({ name: g || secs[i].name, icon: secs[i].icon, members: [i] });
    }
    return out;
  }

  function entryOf(entries, sec) {
    for (var i = 0; i < entries.length; i++) if (entries[i].members.indexOf(sec) >= 0) return entries[i];
    return entries[0];
  }

  function buildMenu(p) {
    var W = viewW(), H = window.innerHeight - BAR - TOP - (nowShown ? NOWBAR : 0);
    var navW = W > H ? 190 : 156, cur = sectionOf(page), secs = p.sections;
    var entries = menuEntries(secs), active = entryOf(entries, cur);
    // Items keep a comfortable height; when they don't all fit, the menu scrolls. On its side
    // the screen is short and the menu wide, so each item puts its icon beside the name and
    // takes two thirds of the height.
    // The page can pick small, large, or "fit" (every item shares the menu's height evenly).
    var wide = W > H, itemH = wide ? 64 : 96, size = p.menuSize;
    if (size === 'small') itemH = wide ? 48 : 68;
    else if (size === 'large') itemH = wide ? 84 : 128;
    else if (size === 'fit') itemH = Math.max(44, Math.min(wide ? 110 : 160, Math.floor((H - 24) / entries.length)));
    var nav = document.createElement('div');
    nav.id = 'menu';
    // short items put the icon beside the name, like on its side
    var side = wide || itemH < 80, padTop = Math.max(4, Math.floor((itemH - 68) / 2));
    nav.className = 'scroll' + (side ? ' wide' : '');
    nav.style.width = navW + 'px';
    for (var i = 0; i < entries.length; i++) {
      var e = entries[i];
      var it = document.createElement('div');
      it.className = 'mitem' + (e === active ? ' active' : '') + (e.icon ? '' : ' noicon');
      it.style.height = itemH + 'px';
      if (!side) it.style.paddingTop = Math.max(0, e.icon ? padTop - 12 : padTop + 10) + 'px';
      it.innerHTML = (e.icon ? '<div class="micon">' + iconHtml(e.icon) + '</div>' : '') +
        '<div class="mlabel"></div>';
      it.lastChild.textContent = e.name;
      nav.appendChild(it);
      onTap(it, pickEntry(e, secs));
    }
    $('grid').appendChild(nav);
    // keep where it was scrolled to (render rebuilds it), and keep the open item in sight
    var scrollKey = 'deck.menuscroll.' + page, y = parseInt(recall(scrollKey), 10) || 0;
    var activeIdx = entries.indexOf(active), aTop = 12 + activeIdx * itemH;
    if (aTop < y || aTop + itemH > y + H) y = Math.max(0, aTop - Math.floor((H - itemH) / 2));
    nav.scrollTop = y;
    nav.addEventListener('scroll', function () { remember(scrollKey, nav.scrollTop); }, false);
    var top = 0;
    if (active.members.length > 1) top = buildSubTabs(active, secs, cur, navW);
    if (secs[cur].type === 'bookmarks') buildPanel('bookmarks', navW);
    else buildGrid(secs[cur], navW, cur, top);
  }

  // A grouped item's tabs: one wide segmented bar across the top, a segment per member with
  // its icon and name. TABROW is the room it takes (bar plus the gap above it).
  var TABROW = 72;

  function tabRow(names, icons, active, onPick, x0) {
    var row = document.createElement('div');
    row.className = 'subtabs';
    row.style.left = (x0 + GAP) + 'px';
    for (var i = 0; i < names.length; i++) {
      var t = document.createElement('div');
      t.className = 'subtab' + (i === active ? ' active' : '');
      t.style.width = (100 / names.length) + '%';
      t.innerHTML = (icons[i] ? '<span class="sticon">' + iconHtml(icons[i]) + '</span>' : '') + '<span class="stname"></span>';
      t.lastChild.textContent = names[i];
      row.appendChild(t);
      onTap(t, onPick(i));
    }
    return row;
  }

  // The tab row of a grouped menu item. Returns the height it takes.
  function buildSubTabs(entry, secs, cur, x0) {
    var names = [], icons = [];
    for (var i = 0; i < entry.members.length; i++) { names.push(secs[entry.members[i]].name); icons.push(secs[entry.members[i]].icon); }
    $('grid').appendChild(tabRow(names, icons, entry.members.indexOf(cur), function (i) { return pickTab(entry, entry.members[i]); }, x0));
    return TABROW;
  }

  function remember(key, val) {
    try { localStorage.setItem(key, String(val)); } catch (e) { /* private mode */ }
  }

  function recall(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }

  function groupKey(entry) { return 'deck.grp.' + page + '.' + entry.name; }

  function pickTab(entry, m) {
    return function () {
      remember(groupKey(entry), m);
      remember('deck.sec.' + page, m);
      render();
    };
  }

  // Entering a grouped item opens the tab used last there, then switches to the tab for the
  // program used most recently on the PC (when more than one tab drives a program).
  function pickEntry(entry, secs) {
    return function () {
      var cur = sectionOf(page);
      if (entry.members.indexOf(cur) >= 0) return;
      var last = parseInt(recall(groupKey(entry)), 10);
      var first = entry.members.indexOf(last) >= 0 ? last : entry.members[0];
      remember('deck.sec.' + page, first);
      render();
      var owner = {}, list = [], withApps = 0;
      for (var i = 0; i < entry.members.length; i++) {
        var apps = secs[entry.members[i]].apps || [];
        if (apps.length) withApps++;
        for (var j = 0; j < apps.length; j++) {
          if (!owner.hasOwnProperty(apps[j])) { owner[apps[j]] = entry.members[i]; list.push(apps[j]); }
        }
      }
      if (withApps < 2) return;
      var pg = page;
      request('GET', '/api/running?apps=' + encodeURIComponent(list.join(',')), null, function (st, data) {
        if (st !== 200 || !data || !data.app || !owner.hasOwnProperty(data.app)) return;
        var m = owner[data.app];
        // only if the user is still where this tap left them
        if (page !== pg || sectionOf(page) !== first || m === first) return;
        remember(groupKey(entry), m);
        remember('deck.sec.' + page, m);
        render();
      });
    };
  }

  function setBadge() {
    var b = $('notify-badge');
    if (!b) return;
    b.textContent = notifyCount > 99 ? '99+' : String(notifyCount);
    b.style.display = notifyCount > 0 ? 'block' : 'none';
  }

  // ------------------------------------------------------------ notification board and sound panels

  function buildPanel(type, x0) {
    var el = document.createElement('div');
    el.className = 'panel ' + type;
    el.style.left = x0 + 'px';
    el.innerHTML = '<div class="phead"><span class="ptitle"></span><div class="pill pbtn"></div></div>' +
      '<div class="scroll"></div>';
    $('grid').appendChild(el);
    panel = { type: type, el: el, list: el.lastChild, key: '', data: null, touched: 0, dragging: false, compact: false };
    var btn = el.firstChild.lastChild;
    if (type === 'notify') {
      el.firstChild.firstChild.textContent = T('알림');
      btn.textContent = T('모두 지우기');
      onTap(btn, function () { notifyCmd({ cmd: 'clear' }, btn); });
    } else if (type === 'status') {
      // shutdown sits in the header: a tap picks when; while one is set it shows the time left and cancels
      el.firstChild.firstChild.textContent = T('PC 상태');
      btn.id = 'pw-head';
      addClass(btn, 'pwhead');
      btn.textContent = T('PC 종료');
      onTap(btn, function () {
        if (powerLeft !== null) powerCmd({ cmd: 'cancel' }, btn, T('종료를 취소했어요'));
        else openPowerPicker();
      });
    } else {
      el.firstChild.firstChild.textContent = { sound: T('소리'), bookmarks: T('즐겨찾기') }[type];
      btn.style.display = 'none';
      if (type === 'sound') addClass(el, 'nohead');  // the page tab above already says 소리; the mixer gets the room
    }
    panelPoll(panel);
  }

  function panelPoll(p) {
    if (panel !== p) return;  // page changed: stop
    request('GET', '/api/' + p.type, null, function (st, data) {
      if (panel !== p) return;
      if (st === 200 && data) showPanel(data);
      // bookmarks rarely change: read them once per visit
      if (p.type !== 'bookmarks') setTimeout(function () { panelPoll(p); }, p.type === 'notify' ? 3000 : 2000);
    });
  }

  function showPanel(data) {
    if (!panel) return;
    if (panel.type === 'notify') showNotify(data);
    else if (panel.type === 'status') showStatus(data);
    else if (panel.type === 'bookmarks') showBookmarks(data);
    else if (Date.now() - panel.touched > 1500) drawSound(panel, data);
  }

  function div(cls, text) {
    var d = document.createElement('div');
    d.className = cls;
    if (text !== undefined) d.textContent = text;
    return d;
  }

  function ago(sec) {
    if (sec < 60) return T('방금');
    if (sec < 3600) return T('{n}분 전', { n: Math.floor(sec / 60) });
    if (sec < 86400) return T('{n}시간 전', { n: Math.floor(sec / 3600) });
    return T('{n}일 전', { n: Math.floor(sec / 86400) });
  }

  function showNotify(data) {
    var all = data.items || [], items = [];
    for (var j = 0; j < all.length; j++) if (!dismissing[all[j].id]) items.push(all[j]);  // already closed here
    var key = (data.error || '') + Math.floor((data.now || 0) / 60);
    for (var k = 0; k < items.length; k++) key += '|' + items[k].id;
    if (key === panel.key) return;
    panel.key = key;
    panel.el.firstChild.firstChild.textContent = items.length ? T('알림 {n}개', { n: items.length }) : T('알림');
    var list = panel.list;
    list.innerHTML = '';
    if (data.error) { list.appendChild(div('pempty', data.error)); return; }
    if (!items.length) { list.appendChild(div('pempty', T('새 알림이 없어요'))); return; }
    for (var i = 0; i < items.length; i++) {
      var n = items[i], card = div('ncard');
      card.appendChild(div('napp', n.app + ' · ' + ago((data.now || 0) - n.time)));
      if (n.title) card.appendChild(div('ntitle', n.title));
      if (n.body) card.appendChild(div('nbody', n.body));
      var x = div('nx', T('닫기'));
      card.appendChild(x);
      onTap(x, dismissFn(n.id, card));
      onTap(card, openFn(n.id, card));
      list.appendChild(card);
    }
  }

  // The card goes at once; repeated taps on it while the PC is removing it do nothing.
  var dismissing = {};
  function dismissFn(id, card) {
    return function () {
      if (dismissing[id]) return;
      dismissing[id] = true;
      card.style.display = 'none';
      notifyCmd({ cmd: 'dismiss', id: id }, card);
      setTimeout(function () { delete dismissing[id]; }, 10000);
    };
  }
  function openFn(id, el) {
    return function () { notifyCmd({ cmd: 'open', id: id }, el, T('PC에서 앱을 열었어요')); };
  }

  // Pop-up banner for a notification that arrives while the tablet is open.
  var bannerTime = null, bannerId = null, bannerTimer = null;
  function checkBanner(n) {
    if (bannerTime === null) { bannerTime = n ? n.time : 0; return; }  // first poll: nothing is new yet
    if (!n || n.time <= bannerTime) return;
    bannerTime = n.time;
    bannerId = n.id;
    setText('bn-app', n.app);
    setText('bn-title', n.title);
    setText('bn-body', n.body);
    $('banner').style.display = 'block';
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(hideBanner, 8000);
    timeBar($('banner'), 8000);
  }
  function hideBanner() { $('banner').style.display = 'none'; }

  function notifyCmd(body, el, okMsg) {
    request('POST', '/api/notify', body, function (st, data) {
      if (st === 200 && data && data.ok !== false) {
        if (okMsg) toast(okMsg, true);
        if (panel && panel.type === 'notify') showNotify(data);
      }
      else {
        if (el) el.style.display = '';
        flash(el, false);
        toast(data ? (data.error || T('처리하지 못했어요')) : T('PC에 연결할 수 없어요'));
      }
    });
  }

  // ---- bookmarks: the browser's bookmark bar as tiles, its folders as pop-ups, and a search
  // box over everything. Tapping opens the page in that browser on the PC.

  var bm = null;  // { items, browsers, browser, query, open }

  function showBookmarks(d) {
    var head = panel.el.firstChild;
    var browsers = d.browsers || [];
    if (!d.ok || !browsers.length) {
      head.firstChild.textContent = T('즐겨찾기');
      head.lastChild.style.display = 'none';
      panel.list.innerHTML = '';
      panel.list.appendChild(div('pempty', d.error || T('브라우저 즐겨찾기가 없어요')));
      return;
    }
    // browsers: the profiles picked in the PC editor, in that order ({key, title, count})
    var keys = [], seen = {}, i;
    for (i = 0; i < browsers.length; i++) { keys.push(browsers[i].key); seen[browsers[i].key] = 1; }
    var saved = null;
    try { saved = localStorage.getItem('deck.bm.browser'); } catch (e) { /* private mode */ }
    var view = null;
    try { view = localStorage.getItem('deck.bm.view'); } catch (e) { /* private mode */ }
    bm = { items: d.items || [], browsers: keys, browser: seen[saved] ? saved : keys[0], query: '', open: {}, drop: null,
      view: view === 'pc' ? 'pc' : 'explorer', folder: null };

    // header: browser chips on the left (only when there is more than one), search box on the right
    head.innerHTML = '';
    var chips = div('bchips hscroll');
    if (browsers.length > 1) {
      for (i = 0; i < browsers.length; i++) {
        var c = div('bchip', browsers[i].title);
        chips.appendChild(c);
        onTap(c, pickBrowser(browsers[i].key));
      }
    } else {
      chips.appendChild(div('ptitle', browsers[0].title));
    }
    head.appendChild(chips);
    var input = document.createElement('input');
    input.type = 'search';
    input.id = 'bm-search';
    input.placeholder = T('검색');
    input.setAttribute('autocorrect', 'off');
    input.setAttribute('autocapitalize', 'off');
    input.addEventListener('input', function () { bm.query = input.value; drawBookmarks(); }, false);
    head.appendChild(input);
    // view switch: PC style (bar on top, list below) or explorer (folders left, sites right)
    var sw = div('bmview');
    sw.id = 'bm-view';
    head.appendChild(sw);
    onTap(sw, function () {
      bm.view = bm.view === 'explorer' ? 'pc' : 'explorer';
      bm.drop = null;
      try { localStorage.setItem('deck.bm.view', bm.view); } catch (e) { /* private mode */ }
      drawBookmarks();
    });
    drawBookmarks();
  }

  function pickBrowser(name) {
    return function () {
      bm.browser = name;
      bm.drop = null;
      bm.folder = null;
      try { localStorage.setItem('deck.bm.browser', name); } catch (e) { /* private mode */ }
      drawBookmarks();
    };
  }

  // A tree like the browser's side bookmark panel: the bookmark bar first, then other and mobile
  // bookmarks, each as a heading; folders open in place (tap the row), as deep as they go.
  function bmTree(mine) {
    var roots = [{ name: T('북마크바'), kids: [], map: {} }, { name: T('기타 북마크'), kids: [], map: {} },
      { name: T('모바일 북마크'), kids: [], map: {} }];
    function folder(parent, name) {
      var f = parent.map['#' + name];
      if (!f) { f = { name: name, kids: [], map: {}, n: 0 }; parent.map['#' + name] = f; parent.kids.push(f); }
      return f;
    }
    for (var i = 0; i < mine.length; i++) {
      var b = mine[i];
      var node = roots[b.root === 'other' ? 1 : b.root === 'synced' ? 2 : 0];
      var parts = b.path ? b.path.split(' / ') : [];
      for (var j = 0; j < parts.length; j++) node = folder(node, parts[j]);
      node.kids.push(b);
    }
    function count(f) {
      var n = 0;
      for (var k = 0; k < f.kids.length; k++) n += f.kids[k].kids ? count(f.kids[k]) : 1;
      f.n = n;
      return n;
    }
    for (i = 0; i < roots.length; i++) count(roots[i]);
    return roots;
  }

  function favIcon(b) {
    if (b.icon) {
      var img = document.createElement('img');
      img.className = 'bmfav';
      img.src = withKey('/api/favicon?id=' + b.id);
      return img;
    }
    return div('bmfav none', (b.name || b.host || '?').charAt(0).toUpperCase());
  }

  function bmRow(depth, chev, icon, name, sub) {
    var r = div('bmrow');
    r.style.paddingLeft = (12 + depth * 26) + 'px';
    r.appendChild(div('bmchev' + chev));
    r.appendChild(icon);
    r.appendChild(div('bmname', name));
    if (sub) r.appendChild(div('bmsub', sub));
    return r;
  }

  function linkRow(b, depth, sub) {
    var r = bmRow(depth, '', favIcon(b), b.name, sub);
    onTap(r, openBookmark(b.id, r));
    return r;
  }

  function drawTree(list, node, depth, path) {
    for (var i = 0; i < node.kids.length; i++) {
      var k = node.kids[i];
      if (!k.kids) { list.appendChild(linkRow(k, depth)); continue; }
      var key = path + '/' + k.name, open = !!bm.open[key];
      var ic = div('bmfav fold');
      ic.innerHTML = window.deckIconSvg ? window.deckIconSvg('folder') : '';
      var r = bmRow(depth, ' c' + (open ? ' open' : ''), ic, k.name, String(k.n));
      list.appendChild(r);
      onTap(r, toggleFolder(key));
      if (open) drawTree(list, k, depth + 1, key);
    }
  }

  function toggleFolder(key) {
    return function () {
      bm.open[key] = !bm.open[key];
      var top = panel.list.scrollTop, d = $('bm-drop'), dtop = d ? d.lastChild.scrollTop : 0;
      drawBookmarks();
      panel.list.scrollTop = top;
      d = $('bm-drop');
      if (d) d.lastChild.scrollTop = dtop;
    };
  }

  // The bookmark bar, sideways like in the browser: sites and folders in one row that scrolls
  // left and right. A folder drops its contents down over the list below.
  function drawBar(bar, root) {
    var el = div('bmbar hscroll');
    el.id = 'bm-bar';
    for (var i = 0; i < bar.kids.length; i++) {
      var k = bar.kids[i], c;
      if (k.kids) {
        c = div('bbm fold' + (bm.drop === k.name ? ' on' : ''));
        var ic = div('bmfav fold');
        ic.innerHTML = window.deckIconSvg ? window.deckIconSvg('folder') : '';
        c.appendChild(ic);
        c.appendChild(div('bbname', k.name));
        onTap(c, dropFolder(k.name));
      } else {
        c = div('bbm');
        c.appendChild(favIcon(k));
        c.appendChild(div('bbname', k.name));
        onTap(c, openBookmark(k.id, c));
      }
      el.appendChild(c);
    }
    root.appendChild(el);
    return el;
  }

  function dropFolder(name) {
    return function () {
      var x = $('bm-bar') ? $('bm-bar').scrollLeft : 0;
      bm.drop = bm.drop === name ? null : name;
      drawBookmarks();
      if ($('bm-bar')) $('bm-bar').scrollLeft = x;
    };
  }

  function drawBookmarks() {
    var chips = panel.el.firstChild.firstChild.childNodes, i, b;
    if (bm.browsers.length > 1) {
      for (i = 0; i < chips.length; i++) chips[i].className = 'bchip' + (bm.browsers[i] === bm.browser ? ' on' : '');
    }
    var old = $('bm-bar'), x = old ? old.scrollLeft : 0;
    if (old) old.parentNode.removeChild(old);
    if ($('bm-drop')) $('bm-drop').parentNode.removeChild($('bm-drop'));
    var list = panel.list;
    list.style.display = '';
    list.innerHTML = '';
    list.style.top = '';
    var mine = [];
    for (i = 0; i < bm.items.length; i++) if (bm.items[i].browser === bm.browser) mine.push(bm.items[i]);
    if (!mine.length) { list.appendChild(div('pempty', T('이 브라우저에는 즐겨찾기가 없어요'))); return; }
    var roots = bmTree(mine), base = bm.browser + '|';
    var sw = $('bm-view');
    if (sw) {
      sw.className = 'bmview ' + bm.view;
      sw.innerHTML = window.deckIconSvg ? window.deckIconSvg(bm.view === 'explorer' ? 'folder' : 'bookmark') : '';
      sw.appendChild(div('bmview-l', bm.view === 'explorer' ? T('탐색기') : T('PC형')));
    }

    var q = bm.query.replace(/^\s+|\s+$/g, '').toLowerCase();
    if (bm.view === 'explorer' && !q) { list.style.display = 'none'; drawExplorer(roots, mine); return; }
    if ($('bm-x')) $('bm-x').parentNode.removeChild($('bm-x'));

    // bookmark bar on top (stays put), everything else as a list under it
    if (bm.view !== 'explorer' && roots[0].kids.length) {
      drawBar(roots[0], panel.el).scrollLeft = x;
      list.style.top = (76 + 72) + 'px';
    }

    if (q) {
      var found = 0;
      for (i = 0; i < mine.length && found < 80; i++) {
        b = mine[i];
        if ((b.name + ' ' + b.host).toLowerCase().indexOf(q) < 0) continue;
        list.appendChild(linkRow(b, 0, b.path || b.host));
        found++;
      }
      if (!found) list.appendChild(div('pempty', T('찾는 즐겨찾기가 없어요')));
    } else {
      for (i = 1; i < roots.length; i++) {
        if (!roots[i].n) continue;
        list.appendChild(div('psub', roots[i].name + ' · ' + roots[i].n));
        drawTree(list, roots[i], 0, base + i);
      }
      if (!list.firstChild) list.appendChild(div('pempty', T('북마크바 말고 다른 즐겨찾기는 없어요')));
    }

    // an open bar folder: its contents drop down over the list
    var f = bm.drop && roots[0].map['#' + bm.drop];
    if (!f) { bm.drop = null; return; }
    var drop = div('bmdrop');
    drop.id = 'bm-drop';
    var head = div('bmdrop-head');
    head.appendChild(div('ptitle', f.name));
    var close = div('pill pbtn', T('닫기'));
    head.appendChild(close);
    drop.appendChild(head);
    var body = div('scroll');
    drop.appendChild(body);
    panel.el.appendChild(drop);
    onTap(close, dropFolder(f.name));
    drawTree(body, f, 0, base + '0/' + f.name);
  }

  // Explorer: folders down the left (the bookmark bar and every folder in it, then other and
  // mobile bookmarks), the chosen folder's sites on the right. One tap on the left switches;
  // nothing to open and close. "Often opened" on top lists what this tablet taps most.
  function bmKey(b) { return b.browser + '|' + b.name + '|' + b.host; }

  function bmFreq() {
    var f = null;
    try { f = JSON.parse(localStorage.getItem('deck.bm.freq') || '{}'); } catch (e) { /* private mode */ }
    return f || {};
  }

  function countOpen(b) {
    var f = bmFreq(), k = bmKey(b);
    f[k] = (f[k] || 0) + 1;
    try { localStorage.setItem('deck.bm.freq', JSON.stringify(f)); } catch (e) { /* private mode */ }
  }

  function bmFolders(roots, mine) {
    var out = [], freq = bmFreq(), often = [], i;
    for (i = 0; i < mine.length; i++) if (freq[bmKey(mine[i])]) often.push(mine[i]);
    often.sort(function (a, b) { return freq[bmKey(b)] - freq[bmKey(a)]; });
    if (often.length) out.push({ key: 'often', name: T('자주 연 것'), icon: 'star', depth: 0, node: { kids: often.slice(0, 40), n: Math.min(often.length, 40) } });
    function walk(node, depth, key) {
      for (var j = 0; j < node.kids.length; j++) {
        var k = node.kids[j];
        if (!k.kids) continue;
        out.push({ key: key + '/' + k.name, name: k.name, icon: 'folder', depth: depth, node: k });
        walk(k, depth + 1, key + '/' + k.name);
      }
    }
    for (i = 0; i < roots.length; i++) {
      if (!roots[i].n) continue;
      out.push({ key: 'r' + i, name: roots[i].name, icon: i ? 'folder' : 'bookmark', depth: 0, node: roots[i], root: true });
      walk(roots[i], 1, 'r' + i);
    }
    return out;
  }

  function drawExplorer(roots, mine) {
    var folders = bmFolders(roots, mine), cur = null, i;
    for (i = 0; i < folders.length; i++) if (folders[i].key === bm.folder) cur = folders[i];
    if (!cur) { cur = folders[0]; bm.folder = cur.key; }
    var old = $('bm-x'), lx = old ? old.firstChild.scrollTop : 0;
    if (old) old.parentNode.removeChild(old);
    var x = div('bmx');
    x.id = 'bm-x';
    var left = div('bmx-left scroll'), right = div('bmx-right scroll');
    for (i = 0; i < folders.length; i++) {
      var f = folders[i];
      var r = div('bmx-f' + (f === cur ? ' on' : '') + (f.root ? ' root' : ''));
      r.style.paddingLeft = (12 + f.depth * 18) + 'px';
      var ic = div('bmfav fold');
      ic.innerHTML = window.deckIconSvg ? window.deckIconSvg(f.icon) : '';
      r.appendChild(ic);
      r.appendChild(div('bmx-fn', f.name));
      left.appendChild(r);
      onTap(r, pickFolder(f.key));
    }
    // the folder: its sub-folders first (tap one to go there), then its sites
    var node = cur.node, subs = 0;
    for (i = 0; i < node.kids.length; i++) {
      var k = node.kids[i];
      if (!k.kids) continue;
      var ic2 = div('bmfav fold');
      ic2.innerHTML = window.deckIconSvg ? window.deckIconSvg('folder') : '';
      var row = bmRow(0, ' c', ic2, k.name, String(k.n));
      right.appendChild(row);
      onTap(row, pickFolder(cur.key + '/' + k.name));
      subs++;
    }
    for (i = 0; i < node.kids.length; i++) {
      if (node.kids[i].kids) continue;
      right.appendChild(linkRow(node.kids[i], 0, cur.key === 'often' ? (node.kids[i].path || node.kids[i].host) : node.kids[i].host));
    }
    if (!right.firstChild) right.appendChild(div('pempty', T('빈 폴더예요')));
    // folder column: about a third of the width, never wider than it needs
    var lw = Math.min(330, Math.round((panel.el.offsetWidth || 700) * 0.38));
    left.style.width = lw + 'px';
    right.style.left = lw + 'px';
    x.appendChild(left);
    x.appendChild(right);
    panel.el.appendChild(x);
    left.scrollTop = lx;
  }

  function pickFolder(key) {
    return function () {
      bm.folder = key;
      drawBookmarks();
      var r = $('bm-x');
      if (r) r.lastChild.scrollTop = 0;
    };
  }

  function openBookmark(id, el) {
    return function () {
      request('POST', '/api/bookmark', { id: id }, function (st, data) {
        if (st === 200 && data && data.ok) {
          toast(T('PC에서 열었어요'), true);
          for (var i = 0; i < bm.items.length; i++) if (bm.items[i].id === id) { countOpen(bm.items[i]); break; }
        }
        else { flash(el, false); toast((data && data.error) || T('PC에 연결할 수 없어요')); }
      });
    };
  }

  // ---- PC status

  function fmtBytes(b) {
    if (b >= 1073741824) return (b / 1073741824).toFixed(1) + ' GB';
    if (b >= 1048576) return (b / 1048576).toFixed(1) + ' MB';
    return Math.round(b / 1024) + ' KB';
  }
  function fmtUptime(sec) {
    var d = Math.floor(sec / 86400), h = Math.floor(sec % 86400 / 3600), m = Math.floor(sec % 3600 / 60);
    return (d ? T('{n}일 ', { n: d }) : '') + (d || h ? T('{n}시간 ', { n: h }) : '') + T('{n}분', { n: m });
  }
  function meter(pct) {
    pct = Math.max(0, Math.min(100, pct || 0));
    var c = pct >= 85 ? 'hot' : pct >= 60 ? 'warm' : '';
    return '<div class="smeter"><div class="sfill ' + c + '" style="width:' + pct + '%"></div></div>';
  }
  function esc(t) { return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;'); }
  function card(title, big, sub, extra) {
    return '<div class="scard"><div class="stitle">' + esc(title) + '</div><div class="sbig">' + big + '</div>' +
      (extra || '') + '<div class="ssub">' + sub + '</div></div>';
  }

  function showStatus(d) {
    var list = $('st-cards');
    if (!list) {
      list = div('');
      list.id = 'st-cards';
      panel.list.appendChild(list);
    }
    showPower(d.shutdown_in);
    // three cards a row on a tablet (upright or lying down), so everything fits without scrolling
    list.className = panel.el.offsetWidth >= 680 ? 'scols3' : '';
    if (!d.ok) { list.innerHTML = '<div class="pempty">' + esc(d.error || T('상태를 읽지 못했어요')) + '</div>'; return; }
    var html = card('CPU', Math.round(d.cpu) + '%', T('코어 {n}개', { n: d.cores }), meter(d.cpu));
    html += card(T('메모리'), Math.round(d.mem_percent) + '%', fmtBytes(d.mem_used) + ' / ' + fmtBytes(d.mem_total), meter(d.mem_percent));
    var g = d.gpu;
    if (g) {
      var vram = g.mem_total ? g.mem_used / g.mem_total * 100 : 0;
      html += card('GPU', Math.round(g.load || 0) + '%' + (g.temp !== null ? '<span class="sside">' + Math.round(g.temp) + '°C</span>' : ''),
        esc(g.name.replace('NVIDIA GeForce ', '')) + (g.power !== null ? ' · ' + Math.round(g.power) + 'W' : ''), meter(g.load));
      html += card(T('그래픽 메모리'), Math.round(vram) + '%', (g.mem_used / 1024).toFixed(1) + ' / ' + (g.mem_total / 1024).toFixed(1) + ' GB', meter(vram));
    }
    html += card(T('네트워크'), '<span class="snet">↓ ' + fmtBytes(d.down) + '/s</span>', '↑ ' + fmtBytes(d.up) + '/s', '');
    html += card(T('켜진 시간'), '<span class="snet">' + fmtUptime(d.uptime) + '</span>', T('마지막 부팅 이후'), '');
    var disks = '';
    for (var i = 0; i < d.disks.length; i++) {
      var k = d.disks[i];
      disks += '<div class="sdisk"><span class="sdname">' + esc(k.name) + '</span><span class="sdval">' +
        fmtBytes(k.used) + ' / ' + fmtBytes(k.total) + '</span>' + meter(k.percent) + '</div>';
    }
    if (disks) {
      var age = Math.floor((d.disks_age || 0) / 60);
      html += '<div class="scard wide"><div class="stitle">' + T('디스크') + '<span class="sage">' +
        (age ? T('{n}분 전에 읽음', { n: age }) : T('방금 읽음')) + ' · ' + T('10분마다 새로 읽어요') + '</span></div>' + disks + '</div>';
    }
    list.innerHTML = html;
  }

  // ---- PC shutdown, from the header of the status tab: pick when, then tap it once more.
  var POWER = [[0, T('지금')], [60, T('1분 뒤')], [300, T('5분 뒤')], [600, T('10분 뒤')], [1800, T('30분 뒤')], [3600, T('1시간 뒤')]];
  var armed = null, armTimer = null, powerLeft = null, picker = null;

  function openPowerPicker() {
    closePowerPicker();
    var back = div('sback pwback'), box = div('pwpick');
    box.appendChild(div('pwq', T('PC를 언제 끌까요?')));
    var row = div('pwrow');
    for (var i = 0; i < POWER.length; i++) {
      var b = div('pwbtn', POWER[i][1]);
      b.id = 'pw-' + POWER[i][0];
      row.appendChild(b);
      onTap(b, powerTap(POWER[i][0]));
    }
    box.appendChild(row);
    box.appendChild(div('pwnote', T('고른 버튼을 한 번 더 누르면 정해져요. 예약한 종료는 위쪽 버튼으로 취소해요.')));
    var close = div('pill pbtn pwclose', T('닫기'));
    box.appendChild(close);
    document.body.appendChild(back);
    document.body.appendChild(box);
    picker = { back: back, box: box };
    onTap(back, closePowerPicker);
    onTap(close, closePowerPicker);
  }

  function closePowerPicker() {
    disarm();
    if (!picker) return;
    document.body.removeChild(picker.back);
    document.body.removeChild(picker.box);
    picker = null;
  }

  function powerTap(sec) {
    return function () {
      var b = $('pw-' + sec);
      if (armed !== sec) {
        disarm();
        armed = sec;
        addClass(b, 'armed');
        b.textContent = T('한 번 더');
        armTimer = setTimeout(disarm, 3000);
        return;
      }
      closePowerPicker();
      powerCmd({ cmd: 'shutdown', delay: sec }, $('pw-head'), sec ? T('종료를 예약했어요') : T('PC를 끄는 중이에요'));
    };
  }

  function disarm() {
    clearTimeout(armTimer);
    armed = null;
    for (var i = 0; i < POWER.length; i++) {
      var b = $('pw-' + POWER[i][0]);
      if (b) { removeClass(b, 'armed'); b.textContent = POWER[i][1]; }
    }
  }

  function powerCmd(body, el, msg) {
    request('POST', '/api/power', body, function (st, data) {
      if (st === 200 && data && data.ok) { toast(msg, true); showPower(data.shutdown_in); }
      else { flash(el, false); toast((data && data.error) || T('PC에 연결할 수 없어요')); }
    });
  }

  function showPower(left) {
    powerLeft = left === null || left === undefined ? null : left;
    var el = $('pw-head');
    if (!el) return;
    if (powerLeft === null) { removeClass(el, 'on'); el.textContent = T('PC 종료'); return; }
    addClass(el, 'on');
    var t = left >= 3600 ? T('{h}시간 {m}분 뒤 꺼져요', { h: Math.floor(left / 3600), m: Math.floor(left % 3600 / 60) })
      : left >= 60 ? T('{m}분 {s}초 뒤 꺼져요', { m: Math.floor(left / 60), s: left % 60 }) : T('{s}초 뒤 꺼져요', { s: left });
    el.textContent = t + ' · ' + T('취소');
  }

  // ---- sound: master volume, output devices as tiles, app volumes. Drawn into the sound page
  // (panel) or into the quick sheet that opens over any page (sheet). t is either of them:
  // { list, key, data, touched, dragging, compact }.

  var DEV_ICONS = { speaker: 'speaker', headphones: 'headphones', monitor: 'monitor', digital: 'volume', 'virtual': 'sliders' };

  // Two rows, one above the other: output devices as square buttons, then a mixer with an
  // upright fader per channel (the whole PC first). Both rows run sideways and scroll that way
  // when they don't fit.
  function drawSound(t, data) {
    if (t.dragging) return;  // a finger is on a fader: don't pull it out from under it
    var W = t.list.clientWidth, H = t.list.clientHeight;
    var key = JSON.stringify(data) + '|' + W + 'x' + H;
    if (key === t.key) return;
    t.key = key;
    t.data = data;
    var list = t.list, i;
    list.innerHTML = '';
    if (!data.ok) { list.appendChild(div('pempty', data.error || T('소리 정보를 읽지 못했어요'))); return; }
    var inner = W - 40;  // the list's side padding
    var fit = function (n, lo, hi) { n = Math.max(n, 5); return Math.max(lo, Math.min(hi, Math.floor((inner - 10 * (n - 1)) / n))); };

    list.appendChild(div('psub', T('출력 장치')));
    var drow = div('drow hscroll'), dw = fit(data.devices.length, 96, 140);
    for (i = 0; i < data.devices.length; i++) {
      var tile = devTile(t, data.devices[i]);
      tile.style.width = dw + 'px';
      drow.appendChild(tile);
    }
    list.appendChild(drow);

    var chans = [], fixed;
    if (data.master) chans.push(data.master);
    if (data.mic) chans.push(data.mic);
    fixed = chans.length;
    for (i = 0; i < data.apps.length; i++) if (!t.compact || data.apps[i].active) chans.push(data.apps[i]);
    list.appendChild(div('psub', t.compact ? T('믹서 · 지금 소리 나는 앱') : T('믹서')));
    var mix = div('mixer hscroll');
    list.appendChild(mix);
    var mh = Math.max(240, H - mix.offsetTop - 24), sw = fit(chans.length, 96, 124);
    mix.style.height = mh + 'px';
    for (i = 0; i < chans.length; i++) {
      var s = strip(t, chans[i]);
      s.style.width = sw + 'px';
      if (chans[i] === data.master || chans[i] === data.mic) addClass(s, 'master');
      if (chans[i] === data.mic) addClass(s, 'mic');
      if (chans[i] === data.master && data.mic) addClass(s, 'pair');  // the mic sits right next to it
      mix.appendChild(s);
    }
    if (chans.length === fixed) mix.appendChild(div('mnote', t.compact ? T('지금 소리를 내는 앱이 없어요') : T('소리를 내는 앱이 없어요')));
  }

  // Tapping switches to the device and shows its full name (the button only has room for a short one).
  function devTile(t, d) {
    var el = div('dtile' + (d['default'] ? ' on' : '') + (d.kind === 'virtual' ? ' virt' : ''));
    el.innerHTML = '<div class="dicon">' + iconHtml(DEV_ICONS[d.kind] || 'volume') + '</div>';
    el.appendChild(div('dname', d.name));
    el.appendChild(div('dsub', d['default'] ? T('사용 중') : (d.kind === 'virtual' ? T('가상 장치') : '')));
    var full = d.full || d.name;
    onTap(el, function () {
      if (d['default']) { toast(T('사용 중 · ') + full, true); return; }
      var tiles = el.parentNode.childNodes;
      for (var i = 0; i < tiles.length; i++) removeClass(tiles[i], 'on');
      addClass(el, 'on');
      soundCmd(t, { cmd: 'device', id: d.id }, el, T('출력 장치 · ') + full);
    });
    return el;
  }

  // One mixer channel: name, − % +, an upright fader, and mute at the foot.
  function strip(t, a) {
    var el = div('mstrip' + (a.muted ? ' muted' : '') + (a.active ? ' live' : ''));
    var name = div('mname', a.name);
    if (a.active) name.innerHTML = '<span class="adot"></span>' + name.innerHTML;
    el.appendChild(name);
    var minus = div('abtn aminus', '−'), plus = div('abtn aplus', '+');
    el.appendChild(minus);
    el.appendChild(div('mpct', a.muted ? T('음소거') : String(a.volume)));
    el.appendChild(plus);
    var fader = div('mfader');
    fader.innerHTML = '<div class="mtrack"><div class="mfill" style="height:' + a.volume + '%"></div>' +
      '<div class="mknob" style="bottom:' + a.volume + '%"></div></div>';
    el.appendChild(fader);
    var mute = div('abtn amute');
    if (a.key === '__mic') mute.innerHTML = a.muted ? ICONS.micoff : ICONS.mic;
    else mute.innerHTML = a.muted ? ICONS.mute : ICONS.speaker;
    el.appendChild(mute);
    onTap(mute, function () { soundCmd(t, { cmd: 'mute', app: a.key, value: !a.muted }, mute); });
    onTap(minus, function () { setVol(t, a, a.volume - 1, el); });
    onTap(plus, function () { setVol(t, a, a.volume + 1, el); });
    bindFader(t, a, fader, el);
    return el;
  }

  // Drag up and down along the fader (or tap a spot on it). A finger that starts by moving
  // sideways is scrolling the mixer instead.
  function bindFader(t, a, fader, el) {
    var x0 = 0, y0 = 0, mode = 0;  // 0: not decided yet, 1: dragging, 2: scrolling
    var at = function (pageY) {
      var r = fader.firstChild.getBoundingClientRect(), y = pageY - (window.pageYOffset || 0);
      return Math.round(Math.max(0, Math.min(1, (r.bottom - y) / r.height)) * 100);
    };
    var stop = function () { t.dragging = false; removeClass(el, 'drag'); };
    fader.addEventListener('touchstart', function (e) {
      lastTouch = Date.now(); mode = 0; x0 = e.touches[0].pageX; y0 = e.touches[0].pageY;
    }, false);
    fader.addEventListener('touchmove', function (e) {
      var p = e.touches[0];
      if (mode === 0) {
        var dx = Math.abs(p.pageX - x0), dy = Math.abs(p.pageY - y0);
        if (dx < 6 && dy < 6) return;
        mode = dy >= dx ? 1 : 2;
        if (mode === 1) { t.dragging = true; addClass(el, 'drag'); }
      }
      if (mode !== 1) return;
      e.preventDefault();
      setVol(t, a, at(p.pageY), el);
    }, false);
    fader.addEventListener('touchend', function (e) {
      lastTouch = Date.now();
      if (mode === 2) return;
      e.preventDefault();
      stop();
      setVol(t, a, at(e.changedTouches[0].pageY), el);
    }, false);
    fader.addEventListener('touchcancel', stop, false);
    fader.addEventListener('click', function (e) { if (Date.now() - lastTouch > 800) setVol(t, a, at(e.pageY), el); }, false);
  }

  function setVol(t, a, v, el) {
    v = Math.max(0, Math.min(100, v));
    t.touched = Date.now();
    if (v === a.volume && !a.busy) return;
    a.volume = v;
    el.getElementsByClassName('mfill')[0].style.height = v + '%';
    el.getElementsByClassName('mknob')[0].style.bottom = v + '%';
    if (!a.muted) el.getElementsByClassName('mpct')[0].textContent = String(v);
    sendVol(t, a, el);
  }

  // One request at a time per channel; while it is out, only the latest value is kept and sent next.
  function sendVol(t, a, el) {
    if (a.busy) { a.dirty = true; return; }
    a.busy = true;
    a.dirty = false;
    var v = a.volume;
    request('POST', '/api/sound', { cmd: 'volume', app: a.key, value: v }, function (st, data) {
      a.busy = false;
      if (!(st === 200 && data && data.ok)) { flash(el, false); toast((data && data.error) || T('PC에 연결할 수 없어요')); return; }
      if (a.dirty || a.volume !== v) { sendVol(t, a, el); return; }
      if (!t.dragging) drawSound(t, data);
    });
  }

  function soundCmd(t, body, el, okMsg) {
    request('POST', '/api/sound', body, function (st, data) {
      if (st === 200 && data && data.ok) { t.touched = 0; drawSound(t, data); if (okMsg) toast(okMsg, true); }
      else { flash(el, false); toast((data && data.error) || T('PC에 연결할 수 없어요')); }
    });
  }

  // ---- quick sound sheet: opens over any page from the speaker in the now-playing strip or a
  // {"type":"sound"} key. Master volume, output devices and the apps making sound right now.

  var sheet = null;

  function soundPage() {
    if (!deck) return -1;
    for (var i = 0; i < deck.pages.length; i++) if (deck.pages[i].type === 'sound') return i;
    return -1;
  }

  function openSheet() {
    if (sheet) { closeSheet(); return; }
    var back = div('sback'), el = div('ssheet');
    el.innerHTML = '<div class="phead"><span class="ptitle">' + T('소리') + '</span><div class="pill pbtn sclose">' + T('닫기') + '</div></div>' +
      '<div class="scroll"></div>';
    var close = el.firstChild.lastChild, all = div('pill pbtn sall', T('모든 앱'));
    if (soundPage() >= 0) el.firstChild.appendChild(all);  // floats left of 닫기
    document.body.appendChild(back);
    document.body.appendChild(el);
    sheet = { el: el, back: back, list: el.lastChild, key: '', data: null, touched: 0, dragging: false, compact: true };
    placeSheet();
    onTap(back, closeSheet);
    onTap(close, closeSheet);
    onTap(all, function () { var i = soundPage(); closeSheet(); if (i >= 0) go(i); });
    sheetPoll(sheet);
  }

  function closeSheet() {
    if (!sheet) return;
    document.body.removeChild(sheet.el);
    document.body.removeChild(sheet.back);
    sheet = null;
  }

  function placeSheet() {
    if (!sheet) return;
    var l = RAILSIDE === 'left' ? RAIL + 'px' : '0', r = RAILSIDE === 'right' ? RAIL + 'px' : '0';
    sheet.back.style.bottom = BAR + 'px';
    sheet.el.style.bottom = BAR + 'px';
    sheet.back.style.left = l; sheet.back.style.right = r;
    sheet.el.style.left = l; sheet.el.style.right = r;
    // nearly full height: the device row plus a mixer with faders long enough to drag
    sheet.el.style.top = Math.round(window.innerHeight * (window.innerWidth > window.innerHeight ? 0.05 : 0.14)) + 'px';
  }

  function sheetPoll(s) {
    if (sheet !== s) return;
    request('GET', '/api/sound', null, function (st, data) {
      if (sheet !== s) return;
      if (st === 200 && data && Date.now() - s.touched > 1500) drawSound(s, data);
      setTimeout(function () { sheetPoll(s); }, 2000);
    });
  }

  // columns x rows are given for portrait; in landscape the grid is turned on its side.
  // x0: width taken by the left menu; sec: menu index (null on pages without a menu);
  // y0: height taken by a tab row above the keys.
  function buildGrid(p, x0, sec, y0) {
    y0 = y0 || 0;
    var W = viewW() - x0, H = window.innerHeight - BAR - TOP - (nowShown ? NOWBAR : 0) - y0;
    var cols = p.columns || 4, rows = p.rows || 5;
    if (W > H) { var t = cols; cols = rows; rows = t; }
    var s = Math.floor(Math.min((W - GAP * (cols + 1)) / cols, (H - GAP * (rows + 1)) / rows));
    var left = x0 + Math.floor((W - (s * cols + GAP * (cols - 1))) / 2);
    var top = y0 + GAP;  // keys start at the top; spare height stays below them
    var grid = $('grid');
    var buttons = p.buttons || [];
    for (var i = 0; i < cols * rows; i++) {
      var b = buttons[i];
      var d = document.createElement('div');
      d.style.left = (left + (i % cols) * (s + GAP)) + 'px';
      d.style.top = (top + Math.floor(i / cols) * (s + GAP)) + 'px';
      d.style.width = s + 'px';
      d.style.height = s + 'px';
      grid.appendChild(d);
      if (!b) { d.className = 'key empty'; continue; }
      d.className = 'key' + (b.icon ? ' has-icon' : '') + (b.hold || b.holdrun ? ' has-hold' : '') + (b.cat ? ' cat-' + b.cat : '');
      if (b.color) d.style.backgroundColor = b.color;
      var html = '';
      if (b.icon) html += '<div class="kicon' + (b.exe ? ' exe' : '') + '" style="width:' + Math.round(s * 0.4) + 'px;height:' +
        Math.round(s * 0.4) + 'px;margin-left:-' + Math.round(s * 0.2) + 'px;top:' + Math.round(s * 0.17) + 'px">' +
        iconHtml(b.icon) + '</div>';
      html += '<div class="klabel" style="font-size:' + Math.max(14, Math.round(s * (b.icon ? 0.105 : 0.13))) + 'px"></div>';
      html += '<div class="ksub" style="font-size:' + Math.max(12, Math.round(s * 0.08)) + 'px"></div>';
      d.innerHTML = html;
      var label = d.childNodes[b.icon ? 1 : 0], sub = d.childNodes[b.icon ? 2 : 1];
      label.textContent = b.label || '';
      sub.textContent = b.sub || '';
      if (b.holdrun) onHold(d, holdHint(b), pressButton(i, d, b, sec, false, true));
      else if (b.hold) onHold(d, pressButton(i, d, b, sec), pressButton(i, d, b, sec, true));
      else onTap(d, pressButton(i, d, b, sec));
      nodes.push({ el: d, sub: sub, b: b });
    }
  }

  // Buttons marked "confirm" (shutting something down) run only on a second tap within 3 s.
  var confirmEl = null, confirmTimer = null;

  function clearConfirm() {
    clearTimeout(confirmTimer);
    if (confirmEl) removeClass(confirmEl, 'confirm');
    confirmEl = null;
  }

  // hold: the button's second action, run by holding it down (no second-tap check: holding
  // already takes intent).
  // a button that runs only when held: a tap just says how
  function holdHint(b) {
    return function () { toast(T('길게 누르면 실행해요: ') + b.label); };
  }

  // now: run without the second-tap check (it was held down)
  function pressButton(i, d, b, sec, hold, now) {
    return function () {
      if (hold) {
        clearConfirm();
        request('POST', '/api/press', { page: page, section: sec, button: i, hold: true }, function (st, data) {
          var ok = st === 200 && data && data.ok;
          flash(d, ok);
          if (data && data.obs !== undefined) obs = data.obs;
          if (data && data.lights) { lights = data.lights; applyLights(); }
          if (!ok) toast((data && data.error) || T('PC에 연결할 수 없어요'));
        });
        return;
      }
      if (typeof b.goto === 'number') { go(b.goto); return; }
      if (b.sound) { openSheet(); return; }
      if (b.confirm && !now && confirmEl !== d) {
        clearConfirm();
        confirmEl = d;
        addClass(d, 'confirm');
        toast(T('한 번 더 누르면 실행해요: ') + b.label);
        confirmTimer = setTimeout(clearConfirm, 3000);
        return;
      }
      clearConfirm();
      request('POST', '/api/press', { page: page, section: sec, button: i }, function (st, data) {
        var ok = st === 200 && data && data.ok;
        flash(d, ok);
        if (data && data.obs !== undefined) obs = data.obs;
        if (data && data.lights) { lights = data.lights; applyLights(); }
        if (!ok) toast((data && data.error) || T('PC에 연결할 수 없어요'));
        else if (b.done) toast(b.done, true);
      });
    };
  }

  // OBS buttons say their state in words under the name. A colored button always means "on":
  // red while recording or streaming (on air), amber for anything else that is on (sound
  // live, source shown, scene on air, virtual camera...). Grey means off or muted.
  // Dim while OBS can't be reached.
  function applyObs(n) {
    var o = n.b.obs, live = false, lit = false, word = '';
    removeClass(n.el, 'lit'); removeClass(n.el, 'live'); removeClass(n.el, 'offline');
    if (!obs) { n.sub.textContent = n.b.sub || ''; return; }
    if (!obs.ok) { addClass(n.el, 'offline'); n.sub.textContent = T('OBS 꺼짐'); return; }
    if (o.cmd === 'scene') { lit = obs.scene === o.key; word = lit ? T('지금 장면') : ''; }
    else if (o.cmd === 'source') { lit = !!(obs.source && obs.source[o.key]); word = lit ? T('보이는 중') : T('숨김'); }
    else if (o.cmd === 'mute') { lit = !(obs.mute && obs.mute[o.key]); word = lit ? T('소리 켜짐') : T('음소거됨'); }
    else if (o.cmd === 'record_pause') { lit = !!obs.record_paused; word = lit ? T('일시정지됨') : (obs.record ? T('녹화 중') : ''); }
    else if (o.cmd === 'record') { live = !!obs.record; word = live ? T('● 녹화 중') : T('녹화 안 함'); }
    else if (o.cmd === 'stream') { live = !!obs.stream; word = live ? T('● 방송 중') : T('방송 안 함'); }
    else if (o.cmd === 'virtualcam' || o.cmd === 'replay') { lit = !!obs[o.cmd]; word = lit ? T('켜짐') : T('꺼짐'); }
    if (o.cmd !== 'replay_save') n.sub.textContent = word;
    if (lit) addClass(n.el, 'lit');
    if (live) addClass(n.el, 'live');
  }

  function applyLights() {
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (n.b.obs) { applyObs(n); continue; }
      if (!n.b.light) continue;
      var s = lights[n.b.light];
      removeClass(n.el, 'lit');
      removeClass(n.el, 'offline');
      if (!s) continue;
      if (!s.ok) { addClass(n.el, 'offline'); if (n.b.show_bright) n.sub.textContent = T('연결 안 됨'); continue; }
      if (n.b.show_bright) {
        if (s.on) addClass(n.el, 'lit');
        n.sub.textContent = s.on ? (T('켜짐 · ') + s.bright + '%') : T('꺼짐');
      }
    }
  }

  // ------------------------------------------------------------ media player

  function buildPlayer() {
    var root = document.createElement('div');
    root.id = 'player';
    root.innerHTML =
      '<div class="art" id="pl-artbox"><div class="noart">' + ICONS.note + '</div>' +
        '<div class="pic" id="pl-pic"></div><img id="pl-art"></div>' +
      '<div class="info" id="pl-info">' +
        '<div class="ctl closetab video-only" id="pl-close">' + ICONS.closetab + '</div>' +
        '<div class="meta" id="pl-meta">' +
          '<div class="app" id="pl-app"></div>' +
          '<div class="title" id="pl-title"></div>' +
          '<div class="artist" id="pl-artist"></div>' +
          '<div class="album" id="pl-album"></div>' +
        '</div>' +
        '<div class="bottom" id="pl-bottom">' +
          '<div class="progress" id="pl-progress"><div class="track"><div class="fill" id="pl-fill"></div></div></div>' +
          '<div class="times"><span id="pl-pos">0:00</span> / <span id="pl-dur">0:00</span>' +
            '<div class="fs video-only" id="pl-fs">' + ICONS.full + '</div></div>' +
          '<div class="tools">' +
            '<div class="group left music-only">' +
              '<div class="ctl small" id="pl-shuffle">' + ICONS.shuffle + '</div>' +
              '<div class="ctl small" id="pl-repeat">' + ICONS.repeat + '</div>' +
            '</div>' +
            '<div class="group left video-only">' +
              '<div class="ctl speed" id="pl-slower">−0.25x</div>' +
              '<div class="ctl speed" id="pl-faster">+0.25x</div>' +
              '<div class="ctl small" id="pl-ontop">' + ICONS.pin + '</div>' +
            '</div>' +
            '<div class="group right">' +
              '<div class="ctl small" id="pl-mute">' + ICONS.mute + '</div>' +
              '<div class="ctl small" id="pl-down">' + ICONS.down + '</div>' +
              '<div class="ctl small" id="pl-up">' + ICONS.up + '</div>' +
            '</div>' +
          '</div>' +
          '<div class="controls">' +
            '<div class="ctl edge left" id="pl-back">' + ICONS.back10 + '</div>' +
            '<div class="ctl music-only" id="pl-prev">' + ICONS.prev + '</div>' +
            '<div class="ctl main" id="pl-play">' + ICONS.play + '</div>' +
            '<div class="ctl music-only" id="pl-next">' + ICONS.next + '</div>' +
            '<div class="ctl edge right" id="pl-fwd">' + ICONS.fwd10 + '</div>' +
          '</div>' +
        '</div>' +
      '</div>';
    $('grid').appendChild(root);
    player = { root: root, art: null, playing: null, browser: null, fullscreen: false, modes: '', ontop: null };
    layoutPlayer();
    setVideoMode(false);

    // Safari 9 has no object-fit, so the cover is drawn as a background image:
    // square album art fills the box, wide video thumbnails fit inside it.
    var img = $('pl-art');
    img.onload = function () {
      var pic = $('pl-pic');
      if (!pic) return;
      var ratio = img.naturalWidth / (img.naturalHeight || 1);
      pic.style.backgroundImage = 'url("' + img.src + '")';
      pic.style.backgroundSize = ratio > 0.9 && ratio < 1.1 ? 'cover' : 'contain';
      pic.style.display = 'block';
      tint(img);
    };
    img.onerror = function () { var pic = $('pl-pic'); if (pic) pic.style.display = 'none'; };

    bindCmd('pl-prev', 'prev');
    bindCmd('pl-play', 'playpause');
    bindCmd('pl-next', 'next');
    bindCmd('pl-back', 'back10');
    bindCmd('pl-fwd', 'fwd10');
    bindCmd('pl-slower', 'slower');
    bindCmd('pl-faster', 'faster');
    bindCmd('pl-fs', 'fstoggle');
    bindCmd('pl-close', 'close');
    // always on top: say which way it went, since the PC shows no sign of it
    onTap($('pl-ontop'), function () {
      var el = $('pl-ontop');
      request('POST', '/api/media', { cmd: 'ontop' }, function (st, data) {
        if (st === 200 && data && data.ok) toast(data.ontop ? T('영상 창을 항상 위에 뒀어요') : T('항상 위를 껐어요'), true);
        else { flash(el, false); toast((data && data.error) || T('PC에 연결할 수 없어요')); }
        if (data && data.media) setMedia(data.media);
      });
    });
    bindCmd('pl-shuffle', 'shuffle');
    bindCmd('pl-repeat', 'repeat');
    bindCmd('pl-mute', 'mute');
    bindCmd('pl-down', 'voldown');
    bindCmd('pl-up', 'volup');
    var prog = $('pl-progress');
    prog.addEventListener('touchend', function (e) {
      e.preventDefault();
      lastTouch = Date.now();
      seekTo(e.changedTouches[0].pageX);
    }, false);
    prog.addEventListener('click', function (e) { if (Date.now() - lastTouch > 800) seekTo(e.pageX); }, false);
  }

  function layoutPlayer() {
    var W = viewW(), H = window.innerHeight - BAR - TOP;
    var pad = Math.round(Math.min(W, H) * 0.06);
    var box = $('pl-artbox'), info = $('pl-info'), art;
    if (W >= H) {
      // the controls beside the cover need about 470 px (shuffle, repeat and three volume buttons in one row)
      art = Math.max(160, Math.min(H - pad * 2, Math.floor(W * 0.44), W - pad * 3 - 470));
      box.style.left = pad + 'px';
      box.style.top = Math.floor((H - art) / 2) + 'px';
      info.style.left = (pad * 2 + art) + 'px';
      info.style.top = pad + 'px';
      info.style.width = (W - art - pad * 3) + 'px';
      info.style.height = (H - pad * 2) + 'px';
    } else {
      // the controls below need their full height; the cover takes what is left
      var need = $('pl-bottom').offsetHeight + 90;  // controls + title / artist
      art = Math.max(120, Math.min(W - pad * 2, Math.floor(H * 0.42), H - pad * 3 - need));
      box.style.left = Math.floor((W - art) / 2) + 'px';
      box.style.top = pad + 'px';
      info.style.left = pad + 'px';
      info.style.top = (art + pad * 2) + 'px';
      info.style.width = (W - pad * 2) + 'px';
      info.style.height = (H - art - pad * 3) + 'px';
    }
    box.style.width = art + 'px';
    box.style.height = art + 'px';
    if (parseInt(info.style.width, 10) < 540) addClass(player.root, 'narrow');
  }

  // Browser video gets speed, fullscreen and close; music apps get prev/next and, when the app
  // accepts them (Spotify does), shuffle and repeat. Both get -10/+10.
  function setVideoMode(on) {
    if (!player || player.browser === on) return;
    player.browser = on;
    var els = player.root.getElementsByTagName('div');
    for (var i = 0; i < els.length; i++) {
      if (hasClass(els[i], 'video-only')) els[i].style.display = on ? '' : 'none';
      if (hasClass(els[i], 'music-only')) els[i].style.display = on ? 'none' : '';
    }
    if (on) addClass(player.root, 'video'); else removeClass(player.root, 'video');
    fitMeta();
  }

  // Strip above the tabs on the key pages: cover, title / artist, and prev / play / next
  // (-10 / +10 for browser video, where prev / next do nothing useful).
  function updateNowBar(m, has) {
    var show = !!has && !player;
    if (show !== nowShown) {
      nowShown = show;
      $('nowbar').style.display = show ? 'block' : 'none';
      $('grid').style.bottom = (BAR + (show ? NOWBAR : 0)) + 'px';
      if (deck && !player) { render(); return; }  // keys resize to the space left
    }
    if (!show) return;
    setText('nb-title', m.title);
    setText('nb-artist', m.artist || m.app);
    if (nowPlaying !== m.playing) {
      nowPlaying = m.playing;
      $('nb-play').innerHTML = m.playing ? ICONS.pause : ICONS.play;
    }
    if (nowVideo !== !!m.browser) {
      nowVideo = !!m.browser;
      $('nb-prev').innerHTML = nowVideo ? ICONS.back10 : ICONS.prev;
      $('nb-next').innerHTML = nowVideo ? ICONS.fwd10 : ICONS.next;
    }
    if (nowArt !== m.art) {
      nowArt = m.art;
      $('nb-art').style.backgroundImage = m.art ? 'url("' + withKey('/api/art?id=' + m.art) + '")' : '';
    }
  }

  // Shuffle / repeat buttons appear only when the app reports it accepts them.
  function showModes(m) {
    var key = m.browser ? 'video' : String(m.shuffle) + '|' + String(m.repeat);
    if (player.modes === key) return;
    player.modes = key;
    var sh = $('pl-shuffle'), rp = $('pl-repeat');
    sh.style.display = m.shuffle === null || m.shuffle === undefined ? 'none' : '';
    rp.style.display = m.repeat === null || m.repeat === undefined ? 'none' : '';
    if (m.shuffle) addClass(sh, 'on'); else removeClass(sh, 'on');
    if (m.repeat && m.repeat !== 'none') addClass(rp, 'on'); else removeClass(rp, 'on');
    rp.innerHTML = m.repeat === 'track' ? ICONS.repeat1 : ICONS.repeat;
    var split = m.browser || sh.style.display !== 'none' || rp.style.display !== 'none';
    if (split) addClass(player.root, 'split'); else removeClass(player.root, 'split');
  }

  // The pin shows whether the video window is kept on top.
  function showOntop(m) {
    var el = $('pl-ontop');
    if (!el) return;
    var on = !!m.ontop;
    if (player.ontop === on) return;
    player.ontop = on;
    el.innerHTML = on ? ICONS.pinon : ICONS.pin;
    if (on) addClass(el, 'on'); else removeClass(el, 'on');
  }

  // Shorten the text block when it would run into the controls.
  function fitMeta() {
    if (!player) return;
    removeClass(player.root, 'tight');
    var room = $('pl-info').clientHeight - $('pl-bottom').offsetHeight - 12;
    if ($('pl-meta').offsetHeight > room) addClass(player.root, 'tight');
  }

  // cmd may be a function, for buttons whose command depends on the current media.
  function bindCmd(id, cmd) {
    var el = $(id);
    onTap(el, function () {
      request('POST', '/api/media', { cmd: typeof cmd === 'function' ? cmd() : cmd }, function (st, data) {
        var ok = st === 200 && data && data.ok;
        if (!ok) { flash(el, false); toast((data && data.error) || T('PC에 연결할 수 없어요')); }
        if (data && data.media) setMedia(data.media);
      });
    });
  }

  function seekTo(pageX) {
    if (!media || !media.duration) return;
    var track = $('pl-progress').firstChild;
    var r = track.getBoundingClientRect();
    var ratio = Math.max(0, Math.min(1, (pageX - r.left) / r.width));
    var pos = ratio * media.duration;
    media.position = pos;
    mediaAt = Date.now();
    progress();
    request('POST', '/api/media', { cmd: 'seek', value: pos }, function (st, data) {
      if (!(st === 200 && data && data.ok)) toast((data && data.error) || T('이동하지 못했어요'));
      if (data && data.media) setMedia(data.media);
    });
  }

  // Album colour, darkened, becomes the page background.
  function tint(img) {
    try {
      var c = document.createElement('canvas');
      c.width = 8; c.height = 8;
      var x = c.getContext('2d');
      x.drawImage(img, 0, 0, 8, 8);
      var d = x.getImageData(0, 0, 8, 8).data, r = 0, g = 0, b = 0, n = d.length / 4;
      for (var i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
      var k = 0.32;
      if (player) {
        player.root.style.backgroundColor = 'rgb(' + Math.round(r / n * k + 17 * (1 - k)) + ',' +
          Math.round(g / n * k + 19 * (1 - k)) + ',' + Math.round(b / n * k + 22 * (1 - k)) + ')';
      }
    } catch (e) { /* keep default background */ }
  }

  function currentPos() {
    if (!media) return 0;
    var p = media.position + (media.playing ? (Date.now() - mediaAt) / 1000 : 0);
    return media.duration ? Math.min(p, media.duration) : p;
  }

  function progress() {
    if (!player || !media || !media.active) return;
    var pos = currentPos();
    $('pl-fill').style.width = (media.duration ? (pos / media.duration * 100) : 0) + '%';
    setText('pl-pos', fmtTime(pos));
    setText('pl-dur', fmtTime(media.duration));
  }

  function setMedia(m) {
    media = m;
    mediaAt = Date.now();
    updateMedia();
  }

  function updateMedia() {
    var m = media, has = m && m.ok && m.active && m.title;
    var line = has ? (m.title + (m.artist ? ' · ' + m.artist : '')) : '';

    updateNowBar(m, has);
    setText('n-now', line);

    if (!player) return;
    if (!m || !m.ok || !m.active) {
      setVideoMode(false);
      setText('pl-app', '');
      setText('pl-title', !m || !m.ok ? T('미디어 정보를 가져오지 못했어요') : T('재생 중인 미디어가 없어요'));
      setText('pl-artist', !m || !m.ok ? ((m && m.error) || T('PC 연결을 확인해 주세요'))
        : T('PC에서 스포티파이나 유튜브를 틀면 여기에 나와요'));
      setText('pl-album', '');
      fitMeta();
      return;
    }
    setVideoMode(!!m.browser);
    setText('pl-app', m.app + (m.playing ? T(' · 재생 중') : T(' · 일시정지')));
    var changed = $('pl-title').textContent !== m.title;
    setText('pl-title', m.title);
    setText('pl-artist', m.artist);
    setText('pl-album', m.album);
    if (changed) fitMeta();
    if (player.fullscreen !== !!m.fullscreen) {
      player.fullscreen = !!m.fullscreen;
      $('pl-fs').innerHTML = m.fullscreen ? ICONS.unfull : ICONS.full;
    }
    showModes(m);
    showOntop(m);
    if (player.playing !== m.playing) {
      player.playing = m.playing;
      $('pl-play').innerHTML = m.playing ? ICONS.pause : ICONS.play;
    }
    if (player.art !== m.art) {
      player.art = m.art;
      if (m.art) {
        $('pl-art').src = withKey('/api/art?id=' + m.art);
      } else {
        $('pl-pic').style.display = 'none';
        player.root.style.backgroundColor = '';
      }
    }
    progress();
  }

  // ------------------------------------------------------------ polling

  // A newer Dustdeck on GitHub (the PC checks once a day): a mark on the gear, and a word once per version.
  function showUpdate(u) {
    var v = (u && u.version) || '';
    var el = $('update-badge');
    if (!el && v) {
      el = document.createElement('span');
      el.id = 'update-badge';
      el.className = 'tbadge';
      el.textContent = 'N';
      $('editbtn').appendChild(el);
    }
    if (el) el.style.display = v ? 'block' : 'none';
    if (!v) return;
    var seen = null;
    try { seen = localStorage.getItem('deck.update.seen'); } catch (e) { /* private mode */ }
    if (seen === v) return;
    try { localStorage.setItem('deck.update.seen', v); } catch (e) { /* private mode */ }
    toast(T('새 버전 {v}이 나왔어요. PC의 편집 화면에서 받을 수 있어요', { v: v }), true);
  }

  function poll() {
    request('GET', '/api/state', null, function (st, data) {
      if (st === 200 && data) {
        // the key works again (the PC was briefly another Dustdeck, or restarted): leave pairing
        if (pairing) { location.reload(); return; }
        failures = 0;
        removeClass($('dot'), 'bad');
        if (build === null) build = data.build;
        else if (data.build && data.build !== build) { location.reload(); return; }
        if (data.lang && data.lang !== LANG) { location.reload(); return; }
        lights = data.lights || {};
        obs = data.obs || null;
        if (data.media) setMedia(data.media);
        if (data.notify) {
          if (data.notify.count !== notifyCount) { notifyCount = data.notify.count; setBadge(); }
          checkBanner(data.notify.latest);
        }
        showUpdate(data.update);
        if (deck && data.version !== deck.version) loadDeck(); else applyLights();
        if (deck && deck.autopage && data.front) followFront(data.front);
      } else if (++failures >= 2) {
        addClass($('dot'), 'bad');
      }
      setTimeout(poll, player ? 1000 : 2000);
    });
  }

  // "autopage": when another program comes to the front on the PC, open the page (or menu item)
  // whose buttons drive it. Only on a change of program, and not while the tablet is being used,
  // so a page picked by hand stays put until the user switches programs again.
  var followed = null;

  function followFront(app) {
    if (app === followed) return;
    if (Date.now() - lastActivity < 4000 || sheet || pairing) return;  // try again on a later poll
    followed = app;
    var t = frontTarget(app);
    if (!t) return;
    if (t.sec !== null) {
      var secs = deck.pages[t.page].sections, e = entryOf(menuEntries(secs), t.sec);
      if (t.page === page && sectionOf(page) === t.sec) return;
      remember('deck.sec.' + t.page, t.sec);
      if (e.members.length > 1) remember('deck.grp.' + t.page + '.' + e.name, t.sec);
    } else if (t.page === page) {
      return;
    }
    if (t.page !== page) go(t.page); else render();
  }

  // The current page's menu items first, then the pages in order.
  function frontTarget(app) {
    var has = function (x) { return x && x.apps && x.apps.indexOf(app) >= 0; };
    var order = [page], i, j;
    for (i = 0; i < deck.pages.length; i++) if (i !== page) order.push(i);
    for (i = 0; i < order.length; i++) {
      var p = deck.pages[order[i]];
      if (p.sections && p.sections.length) {
        for (j = 0; j < p.sections.length; j++) if (has(p.sections[j])) return { page: order[i], sec: j };
      } else if (has(p)) {
        return { page: order[i], sec: null };
      }
    }
    return null;
  }

  // ------------------------------------------------------------ clock and night screen

  function minutes(hhmm) { var p = hhmm.split(':'); return parseInt(p[0], 10) * 60 + parseInt(p[1], 10); }

  // The idle screen: a clock, the date and what's playing, on black. It comes up when the tablet
  // has not been touched for deck.idle minutes (10 if not set, 0 = never), or for 3 minutes in
  // the night hours (deck.night), dimmer then. The first touch only wakes it.
  var DAYS = { ko: ['일', '월', '화', '수', '목', '금', '토'], en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] };
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var driftAt = 0;

  function dateLine(d) {
    if (LANG === 'en') return DAYS.en[d.getDay()] + ', ' + MONTHS[d.getMonth()] + ' ' + d.getDate();
    return (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + DAYS.ko[d.getDay()] + '요일';
  }

  function idleMinutes() {
    var v = deck && deck.idle;
    return typeof v === 'number' ? v : 10;
  }

  function tick() {
    var now = new Date(), hm = pad(now.getHours()) + ':' + pad(now.getMinutes());
    setText('n-clock', hm);
    setText('n-date', dateLine(now));
    var n = deck && deck.night, idle = Date.now() - lastActivity, night = false, show;
    if (n && n.start && n.end) {
      var m = now.getHours() * 60 + now.getMinutes(), s = minutes(n.start), e = minutes(n.end);
      night = s < e ? (m >= s && m < e) : (m >= s || m < e);
    }
    var mins = idleMinutes();
    show = !!deck && !pairing && ((night && idle > 180000) || (mins > 0 && idle > mins * 60000));
    if (show !== nightOn) {
      nightOn = show;
      $('night').style.display = show ? 'block' : 'none';
      driftAt = 0;
    }
    if (!show) return;
    $('night').className = night ? '' : 'day';
    // move to a new spot about once a minute, within a box that keeps it on screen
    if (Date.now() - driftAt > 60000) {
      driftAt = Date.now();
      var dx = Math.round((Math.random() - 0.5) * Math.min(160, window.innerWidth * 0.2));
      var dy = Math.round((Math.random() - 0.5) * Math.min(240, window.innerHeight * 0.3));
      var tr = 'translate(' + dx + 'px,' + dy + 'px)', box = $('n-box');
      box.style.webkitTransform = tr;
      box.style.transform = tr;
    }
  }

  function activity() {
    lastActivity = Date.now();
    if (nightOn) tick();
  }

  request('POST', '/api/clientlog', { msg: 'client started ' + window.innerWidth + 'x' + window.innerHeight, line: 0, page: -1 }, function () {});
  try { page = parseInt(localStorage.getItem('deck.page') || '0', 10) || 0; } catch (e) { page = 0; }
  document.addEventListener('touchstart', activity, true);
  document.addEventListener('mousedown', activity, true);
  // The page itself never scrolls; only lists marked .scroll (notifications, sound) do.
  document.addEventListener('touchmove', function (e) {
    for (var n = e.target; n && n !== document; n = n.parentNode) if (hasClass(n, 'scroll') || hasClass(n, 'hscroll')) return;
    e.preventDefault();
  }, false);
  $('night').addEventListener('touchend', function (e) { e.preventDefault(); lastTouch = Date.now(); }, false);
  onTap($('bn-x'), hideBanner);
  onTap($('banner'), function () {
    hideBanner();
    if (bannerId !== null) notifyCmd({ cmd: 'open', id: bannerId }, $('banner'), T('PC에서 앱을 열었어요'));
  });
  function openPlayer() { var i = playerPage(); if (i >= 0) go(i); }
  onTap($('nb-art'), openPlayer);
  onTap($('nb-text'), openPlayer);
  bindCmd('nb-prev', function () { return nowVideo ? 'back10' : 'prev'; });
  bindCmd('nb-play', 'playpause');
  bindCmd('nb-next', function () { return nowVideo ? 'fwd10' : 'next'; });
  $('nb-vol').innerHTML = window.deckIconSvg ? window.deckIconSvg('soundset') : '';
  onTap($('nb-vol'), openSheet);
  // the gear slot: icon, name, and the connection dot on the icon's corner
  $('editbtn').innerHTML = '<div class="ticon">' + (window.deckIconSvg ? window.deckIconSvg('gear') : '') + '</div><div class="tlabel">' + T('편집') + '</div>';
  $('editbtn').firstChild.appendChild($('dot'));
  onTap($('editbtn'), openEditor);
  window.addEventListener('resize', render, false);
  window.addEventListener('orientationchange', function () { setTimeout(render, 300); }, false);
  setInterval(function () { if (player && media && media.playing) progress(); }, 500);
  setInterval(tick, 5000);
  if (param('k')) {
    // an old bookmark with the key in it: keep the key, drop it from the address
    remember('deck.key', key);
    try { history.replaceState(null, '', location.pathname); } catch (e) { /* old browser */ }
  }
  if (!key) showPair();
  else homeGuide();
  loadDeck();
  poll();
  tick();
}());

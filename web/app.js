/* Dustdeck client. ES5 only: must run on Safari 9 (iPad 2, iOS 9.3.5). */
(function () {
  'use strict';

  window.DECK_UP = 1;  // it arrived (index.html)

  var BAR = 116, NOWBAR = 80, GAP = 12, TABGAP = 8;  // BAR: set by layoutBar()
  // On its side the screen is short, so the tab bar stands up along one edge (deck "tabSide":
  // "left" by default, "right", or "bottom" to keep it under the keys). RAIL is its width then.
  var RAIL = 0, RAILSIDE = '';
  var TOP = 0;  // height of the page-tab row above grouped pages (set in render)
  // The key comes from pairing (kept in this browser); an old ?k= address still works once.
  var key = param('k') || recall('deck.key') || '';
  var deck = null, page = 0, lights = {}, obs = null, discord = null, weather = null, pcState = null, nodes = [];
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
  // offlineSince: when the PC stopped answering (0 while it answers). Half a minute without the PC
  // turns the tablet into the idle clock (see tick); when the PC is back, the buttons come back.
  var offlineSince = 0;
  // clockNow: the editor asked for the idle clock; it stays up until the tablet is touched
  var showClockSeen = null, clockNow = false;
  function setOnline(ok) {
    if (!ok && !offlineSince) offlineSince = Date.now();
    if (ok && offlineSince) {
      offlineSince = 0;
      lastActivity = Date.now();  // the PC is back: leave the clock for the buttons
      tick();
    }
    var b = $('editbtn');
    if (!b) return;
    if (ok) { removeClass(b, 'off'); removeClass($('dot'), 'bad'); } else { addClass(b, 'off'); addClass($('dot'), 'bad'); }
    setText('edit-label', ok ? T('편집') : T('연결 끊김'));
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
  // While the finger is down a bar fills along the bottom of the key (.holding), so it shows
  // how long to keep holding: without it a hold was given up early and read as a tap.
  var HOLD_MS = 500;

  function onHold(el, tap, hold) {
    var x0 = 0, y0 = 0, moved = false, held = false, timer = null;
    var start = function (x, y) {
      moved = false; held = false; x0 = x; y0 = y; addClass(el, 'down'); addClass(el, 'holding');
      clearTimeout(timer);
      timer = setTimeout(function () {
        if (moved) return;
        held = true;
        removeClass(el, 'down'); removeClass(el, 'holding');
        addClass(el, 'held');
        setTimeout(function () { removeClass(el, 'held'); }, 450);
        hold();
      }, HOLD_MS);
    };
    var end = function () {
      clearTimeout(timer);
      removeClass(el, 'down'); removeClass(el, 'holding');
      if (!moved && !held) tap();
      held = true;  // a mouseup after the touch must not tap again
    };
    el.addEventListener('touchstart', function (e) {
      lastTouch = Date.now(); start(e.touches[0].pageX, e.touches[0].pageY);
    }, false);
    el.addEventListener('touchmove', function (e) {
      var t = e.touches[0];
      if (Math.abs(t.pageY - y0) > 10 || Math.abs(t.pageX - x0) > 10) { moved = true; clearTimeout(timer); removeClass(el, 'down'); removeClass(el, 'holding'); }
    }, false);
    el.addEventListener('touchend', function (e) {
      e.preventDefault(); e.stopPropagation(); lastTouch = Date.now(); end();
    }, false);
    el.addEventListener('touchcancel', function () { moved = true; clearTimeout(timer); removeClass(el, 'down'); removeClass(el, 'holding'); }, false);
    // a mouse (the page opened in a PC browser)
    el.addEventListener('mousedown', function (e) { if (Date.now() - lastTouch > 800) start(e.pageX, e.pageY); }, false);
    el.addEventListener('mouseup', function () { if (Date.now() - lastTouch > 800) end(); }, false);
    el.addEventListener('mouseleave', function () { clearTimeout(timer); removeClass(el, 'down'); removeClass(el, 'holding'); }, false);
    el.addEventListener('click', function (e) { e.stopPropagation(); }, false);
  }

  // Like onTap, for a button that keeps going while held (volume): a tap runs it once; held
  // past REPEAT_MS it runs again and again until the finger lifts. fn(next) calls next() when
  // its request is answered, so runs never pile up; a failed run doesn't call it and stops.
  var REPEAT_MS = 400;

  function onRepeat(el, fn) {
    var x0 = 0, y0 = 0, moved = false, down = false, repeated = false, timer = null;
    var loop = function () {
      if (!down) return;
      repeated = true;
      fn(function () { if (down) timer = setTimeout(loop, 90); });
    };
    var start = function (x, y) {
      moved = false; repeated = false; down = true; x0 = x; y0 = y; addClass(el, 'down');
      clearTimeout(timer);
      timer = setTimeout(loop, REPEAT_MS);
    };
    var stop = function () { down = false; clearTimeout(timer); removeClass(el, 'down'); };
    var end = function () {
      var tap = down && !moved && !repeated;
      stop();
      if (tap) fn(function () {});
    };
    el.addEventListener('touchstart', function (e) {
      lastTouch = Date.now(); start(e.touches[0].pageX, e.touches[0].pageY);
    }, false);
    el.addEventListener('touchmove', function (e) {
      var t = e.touches[0];
      if (Math.abs(t.pageY - y0) > 10 || Math.abs(t.pageX - x0) > 10) { moved = true; stop(); }
    }, false);
    el.addEventListener('touchend', function (e) {
      e.preventDefault(); e.stopPropagation(); lastTouch = Date.now(); end();
    }, false);
    el.addEventListener('touchcancel', function () { moved = true; stop(); }, false);
    el.addEventListener('mousedown', function (e) { if (Date.now() - lastTouch > 800) start(e.pageX, e.pageY); }, false);
    el.addEventListener('mouseup', function () { if (Date.now() - lastTouch > 800) end(); }, false);
    el.addEventListener('mouseleave', function () { if (down) { moved = true; stop(); } }, false);
    el.addEventListener('click', function (e) { e.stopPropagation(); }, false);
  }

  function flash(el, ok) {
    if (!el) return;
    var c = ok ? 'ok' : 'err';
    addClass(el, c);
    setTimeout(function () { removeClass(el, c); }, ok ? 350 : 1200);
  }

  function iconHtml(icon) {
    if (!icon) return '';
    if (icon.indexOf('img:') === 0) return !/^img:[0-9a-f]{12}\.png$/i.test(icon) ? '' : '<img src="' + withKey('/icons/' + icon.slice(4)) + '">';
    return window.deckIconSvg ? window.deckIconSvg(icon) : '';
  }

  // ------------------------------------------------------------ add to home screen

  // A web page can't put itself on the home screen, so after pairing (and on later visits in the
  // browser) the tablet shows how to do it, until the user says they've got it. Opened from the
  // home screen the page runs full screen ("standalone") and the guide stays away.
  function standalone() {
    if (window.navigator.standalone === true) return true;
    try { return !!(window.matchMedia && (window.matchMedia('(display-mode: standalone)').matches || window.matchMedia('(display-mode: fullscreen)').matches)); } catch (e) { return false; }
  }

  var SHARE_SVG = '<svg viewBox="0 0 24 24" class="a2share"><path d="M12 3v12M8 7l4-4 4 4M6 10H5v11h14V10h-1" class="line"/></svg>';

  function homeGuide() {
    if (standalone() || recall('deck.a2hs') === 'done' || $('a2hs')) return;
    var ua = navigator.userAgent;
    var steps, awake, dim = T('기기 설정에서 밝기를 낮추세요');
    if (/iPad|iPhone|iPod/.test(ua)) {
      // Auto-Lock sat under General up to iOS 9 and moved to Display & Brightness in iOS 10.
      var ios = parseInt((/OS (\d+)_/.exec(ua) || [])[1], 10) || 0;
      awake = ios && ios < 10 ? T('설정 → 일반 → 자동 잠금 → \'안 함\'') : T('설정 → 디스플레이 및 밝기 → 자동 잠금 → \'안 함\'');
      steps = [T('Safari 위쪽의 공유 버튼 {icon}을 누르세요', { icon: SHARE_SVG }), T('\'홈 화면에 추가\'를 누르세요'), T('오른쪽 위 \'추가\'를 누르세요')];
    } else if (/Android/.test(ua)) {
      awake = T('설정 → 디스플레이 → 화면 자동 꺼짐 → 가장 긴 시간 (또는 개발자 옵션 → \'충전 중 화면 켜짐 유지\')');
      // Samsung Internet (the Galaxy's own browser) keeps it under "Add page to" in its bottom menu
      if (/SamsungBrowser/.test(ua)) steps = [T('아래쪽 메뉴(≡)를 누르세요'), T('\'현재 페이지 추가\'를 누르세요'), T('\'홈 화면\'을 고르세요')];
      else steps = [T('브라우저 오른쪽 위 메뉴(⋮)를 누르세요'), T('\'홈 화면에 추가\' 또는 \'앱 설치\'를 누르세요'), T('\'추가\'를 누르세요')];
    } else {
      awake = T('기기 설정에서 화면 자동 꺼짐(자동 잠금)을 끄세요');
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
      '<div class="abtn main" id="a2hs-ok">' + T('완료') + '</div></div></div>';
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
    if (linkCode) sendLink(); else askCode();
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

  // Opened from the QR code in the editor ("?c=123456"): the number is in the address, so it goes
  // to the PC by itself. A wrong or old one falls back to typing.
  // Kept until the number screen opens: a tablet that was disconnected still has its old key, and
  // only the PC's first answer says it is no good.
  var linkCode = '';
  function readLink() {
    var c = param('c');
    if (!c) return;
    try { history.replaceState(null, '', location.pathname); } catch (e) { /* old browser */ }
    if (/^\d{6}$/.test(c)) linkCode = c;
  }
  function sendLink() {
    pairing.code = linkCode;
    linkCode = '';
    drawDigits();
    sendCode(true);
  }

  function askCode() {
    pairing.err.textContent = '';
    request('POST', '/api/pair/start', {}, function (st, data) {
      if (!pairing) return;
      if (data && data.error) pairing.err.textContent = data.error;
      else if (st !== 200 || !data) pairing.err.textContent = T('PC에 연결할 수 없어요. PC에서 Dustdeck이 켜져 있는지 확인해 주세요');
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

  function sendCode(fromLink) {
    pairing.busy = true;
    pairing.err.textContent = '';
    request('POST', '/api/pair', { code: pairing.code }, function (st, data) {
      pairing.busy = false;
      if (st === 200 && data && data.ok && data.key) {
        remember('deck.key', data.key);
        if (recall('deck.key') === data.key) {
          location.replace(location.pathname);  // start over with the key
          return;
        }
        // The browser would not keep it (private browsing on old Safari, or cookies and site
        // data blocked): reloading would lose the key and ask for a number again, in a loop.
        // Carry on with the key in memory instead; only a reload asks again.
        key = data.key;
        hidePair();
        loadDeck();
        tick();
        toast(T('이 브라우저가 연결을 기억하지 못해요. 개인정보 보호 모드를 끄면 다음에 다시 묻지 않아요'));
        return;
      }
      pairing.code = '';
      drawDigits();
      if (fromLink) askCode();  // no number was asked for yet
      pairing.err.textContent = data ? (data.error || T('연결하지 못했어요')) : T('PC에 연결할 수 없어요');
    });
  }

  // ------------------------------------------------------------ deck

  var deckTimer = 0;
  function loadDeck() {
    clearTimeout(deckTimer);  // one try at a time waits, however often it was asked for
    request('GET', '/api/deck', null, function (st, data) {
      if (st === 401) return;  // the pairing screen is up
      if (st !== 200 || !data) { clearTimeout(deckTimer); deckTimer = setTimeout(loadDeck, 3000); return; }
      if (es && !es.saving && data.version !== es.base) { endEdit(); toast(T('그사이 PC에서 바뀌어서 고치기를 멈췄어요')); }
      deck = data;
      window.DECK_PACK = data.icons || {};
      page = shownPage(page);
      render();
      tick();
    });
  }

  // the page itself if it is on, else the first page that is on (one always is)
  function shownPage(i) {
    if (i >= deck.pages.length || i < 0) i = 0;
    if (!deck.pages[i].hidden) return i;
    for (var j = 0; j < deck.pages.length; j++) if (!deck.pages[j].hidden) return j;
    return i;
  }

  // A page with nothing on it but the player, filling it: that is drawn from edge to edge, the blurred
  // cover up under the tabs, instead of in a cell.
  function onlyPlayer(p) {
    var l = p.buttons || [], b = l[0];
    if (es || (p.sections && p.sections.length) || !b || b.widget !== 'player') return false;
    for (var i = 1; i < l.length; i++) if (l[i]) return false;
    return (b.w || 1) * (b.h || 1) >= (p.columns || 4) * (p.rows || 5);
  }

  function render() {
    if (!deck) return;
    if (es) {
      if ((ed && ed.busy) || es.held) { es.stale = true; return; }  // a finger is on something: letting go draws again
      es.stale = false;
      var typing = document.activeElement && document.activeElement.tagName === 'INPUT';  // the keyboard shrinks the window
      if (!typing) es.turned = es.wide !== (window.innerWidth > window.innerHeight);
      // turned round: begin anew that way up, or if something was changed for the other, wait for it (esDraw)
      if (es.turned && !esChanged()) { setTimeout(startEdit, 0); endEdit(); }
    }
    if (es) esClear();
    $('grid').innerHTML = '';
    nodes = [];
    player = null;
    panel = null;
    tmEls = null;
    shownGrid = null;
    wgs = [];
    wgGen++;
    if (rm && rm.drag) rmSend({ up: 'left' });  // never leave the PC's button held
    rm = null;
    var p = deck.pages[page];
    layoutBar();
    dress(p);
    renderPageTabs();
    if (onlyPlayer(p)) {
      shownGrid = { g: p, sec: null, wide: window.innerWidth > window.innerHeight };
      buildPlayer();
    }
    else if (p.sections && p.sections.length) buildMenu(p);
    else buildGrid(p, 0, null);
    renderTabs();
    if (es) esDraw();
    setBadge();
    applyLights();
    updateMedia();
  }

  // The look of it all: the shape of the buttons (deck "look", style.css .look-*) and the picture
  // behind them (deck "bg", web/bg), dimmed so the names stay readable.
  var backNow = null;
  function dress(p) {
    // a skin (skins.css) brings its own picture and shapes
    var skin = deck.skin || '', bg = skin ? '' : deck.bg;
    document.body.className = (skin ? 'skin has-back skin-' + skin : deck.look ? 'look-' + deck.look : '') + (bg ? ' has-back' : '');
    if (backNow !== skin + '/' + bg) {
      sceneStop();
      backNow = skin + '/' + bg;
      $('back-pic').style.backgroundImage = bg ? 'url("' + withKey('bg/' + bg + '.jpg') + '")' : '';
      $('back').style.display = bg || skin ? 'block' : 'none';
    }
    var dim = skin ? 0 : deckDim(deck, window.getComputedStyle($('back-veil')).backgroundColor);
    $('back-veil').style.opacity = String(dim / 100);
  }

  var PAGE_ICONS = { memo: 'note', notify: 'bell', bookmarks: 'bookmark', player: 'play', sound: 'soundset', status: 'pcstatus', windows: 'window', timer: 'timer', remote: 'touchpad', chat: 'chat', monitors: 'monitor', capture: 'screenshot' };

  function pageIcon(p) { return p.icon || PAGE_ICONS[p.type] || 'grid'; }

  // The tab bar: a row of square tiles, one per tab plus the editor gear, each an icon over a
  // short name. Upright they fill the screen width; on its side the screen is short, so the
  // tiles stay small and sit in the middle. The bar is one tile high.
  var LANDSCAPE_TILE = 110;
  // On its side, RAIL_TWO tabs or more stand in two columns (left to right, then down), so every
  // tab stays one tap away at a usable size. Counted, not measured, so the editor's preview shows
  // the same as the tablet whatever its browser bars leave of the screen.
  // deck "railCols": 1 or 2 fixes it either way.
  var RAIL_TWO = 8, RAILCOLS = 1;
  // Side tiles are square and fixed, RAIL_W in one column and RAIL_TWO_W in two; when they don't
  // all fit, the tabs scroll and the gear stays put at the bottom. Sizes step up toward what gets
  // pressed: side tabs, then the section menu's items (MENU_W less the gaps), then the page's
  // buttons, each a step bigger. TILEW is the tiles' width (tileSize() sets it).
  var RAIL_W = 116, RAIL_TWO_W = 100, TILEW = 0;
  // deck "navSize": "small" or "large" scales both left bars, their buttons and their names
  // together (absent: normal), so the steps between them and the page keys stay as they are.
  function navScale() { return deck && deck.navSize === 'small' ? 0.85 : deck && deck.navSize === 'large' ? 1.15 : 1; }

  function railSide() {
    if (!deck || window.innerWidth <= window.innerHeight) return '';
    return deck.tabSide === 'bottom' ? '' : deck.tabSide === 'right' ? 'right' : 'left';
  }

  // the width the pages get (the whole screen, less a standing tab bar)
  function viewW() { return window.innerWidth - RAIL; }

  function tileSize() {
    var n = pageEntries().length + 1;
    RAILCOLS = 1;
    if (railSide()) {
      // a fixed size: side tabs (116) <= section menu (120) <= page buttons
      if (deck.railCols === 1 || (deck.railCols !== 2 && n - 1 < RAIL_TWO)) { TILEW = Math.round(RAIL_W * navScale()); return TILEW; }
      RAILCOLS = 2;
      TILEW = Math.round(RAIL_TWO_W * navScale());
      return TILEW;
    }
    var s = Math.floor((window.innerWidth - TABGAP * (n + 1)) / n);
    TILEW = window.innerWidth > window.innerHeight ? Math.min(LANDSCAPE_TILE, s) : s;
    return TILEW;
  }

  function layoutBar() {
    var side = railSide(), s = tileSize(), bar = $('bar').style, nb = $('nowbar').style, g = $('grid').style;
    RAILSIDE = side;
    if (side) {
      var np = es && navPlan(es.tabs);
      RAIL = np ? np.cols * (np.s + TABGAP) + TABGAP : RAILCOLS * TILEW + TABGAP * (RAILCOLS + 1);
      BAR = 0;
      bar.top = '0'; bar.height = 'auto'; bar.width = RAIL + 'px';
      bar.left = side === 'left' ? '0' : 'auto';
      bar.right = side === 'right' ? '0' : 'auto';
    } else {
      RAIL = 0;
      var nb2 = es && navPlan(es.tabs);
      BAR = nb2 ? nb2.rows * (nb2.s + TABGAP) + TABGAP : s + TABGAP * 2;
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
  // i: the tile's cell (on the side bar, cells can be left empty; see railCells); gear: the editor gear
  function placeTile(el, i, n, s, gear) {
    var wide = TILEW;
    if (RAILSIDE && RAILCOLS === 2) {
      // two columns: tabs left to right, then down; the gear across both at the bottom
      var last = gear;
      el.style.left = (TABGAP + (last ? 0 : i % 2) * (TILEW + TABGAP)) + 'px';
      el.style.top = (last ? window.innerHeight - TABGAP - s : TABGAP + Math.floor(i / 2) * (s + TABGAP)) + 'px';
      if (last) wide = 2 * TILEW + TABGAP;
    } else if (RAILSIDE) {
      el.style.left = TABGAP + 'px';
      el.style.top = (gear ? window.innerHeight - TABGAP - s : TABGAP + i * (s + TABGAP)) + 'px';
    } else {
      var left = Math.floor((window.innerWidth - (n * s + (n - 1) * TABGAP)) / 2);
      el.style.left = (left + i * (s + TABGAP)) + 'px';
      el.style.top = TABGAP + 'px';
    }
    el.style.width = wide + 'px';
    el.style.height = s + 'px';
  }

  // Pages that share a "group" name take one tile; the page is picked with tabs above it
  // (same rule as menuEntries for the left menu).
  function pageEntries() { return menuEntries(deck.pages); }

  // The cell of each shown tab on the side bar, which is laid out like the editor shows it:
  // deck "railGaps" lists cells left empty on purpose, a tab switched off keeps its cell (empty
  // here), and the editor gear is a tile among them, in cell "railEdit" (absent: after the last
  // tab); out.gear is its cell. Along the bottom the tabs simply follow one another.
  function railCells() {
    var out = [], gaps = RAILSIDE && deck.railGaps ? deck.railGaps : [], cell = 0, all = menuEntries(deck.pages, true);
    var gearAt = RAILSIDE && typeof deck.railEdit === 'number' ? deck.railEdit : -1;
    for (var i = 0; i < all.length; i++) {
      if (!RAILSIDE) { if (!all[i].off) out.push(out.length); continue; }
      while (gaps.indexOf(cell) >= 0 || cell === gearAt) cell++;
      if (!all[i].off) out.push(cell);
      cell++;
    }
    out.gear = gearAt >= 0 ? gearAt : cell;
    return out;
  }

  function renderTabs() {
    var tabs = $('tabs'), entries = pageEntries(), n = entries.length + 1, s = tileSize(), cells = railCells(), gear = $('editbtn');
    if (gear.parentNode === tabs) $('bar').appendChild(gear);  // kept (with its handlers) while the tabs are rebuilt
    tabs.innerHTML = '';
    for (var i = 0; i < entries.length; i++) {
      var e = entries[i], first = deck.pages[e.members[0]];
      var t = document.createElement('div');
      t.className = 'tab' + (e.members.indexOf(page) >= 0 ? ' active' : '');
      t.innerHTML = '<div class="ticon">' + iconHtml(pageIcon(first)) + '</div><div class="tlabel"></div>';
      t.lastChild.textContent = e.name;
      for (var j = 0; j < e.members.length; j++) {
        var mt = deck.pages[e.members[j]].type || '';
        if (!mt || mt === 'buttons') mt = deck.pages[e.members[j]].tpl;  // the ready-made page it came from
        if (mt !== 'notify' && mt !== 'windows') continue;
        var bd = document.createElement('span');
        bd.className = 'tbadge';
        bd.id = mt === 'notify' ? 'notify-badge' : 'win-badge';
        t.appendChild(bd);
      }
      placeTile(t, cells[i], n, s, false);
      tabs.appendChild(t);
      if (deck.tabletEdit === false) onTap(t, goEntry(e));
      else onHold(t, goEntry(e), editFrom(goEntry(e)));
    }
    // on the side the gear is one more tile among the tabs, in a cell of its own, and the whole
    // bar scrolls when they don't fit; along the bottom it closes the row
    if (RAILSIDE) { tabs.appendChild(gear); placeTile(gear, cells.gear, n, s, false); }
    else placeTile(gear, n - 1, n, s, true);
    var ts = tabs.style;
    ts.bottom = '0';
    ts.overflowY = RAILSIDE ? 'auto' : '';
    ts.overflowX = RAILSIDE ? 'hidden' : '';
    ts.webkitOverflowScrolling = RAILSIDE ? 'touch' : '';
    // the page stops touch scrolling outside areas marked 'scroll' (no rubber-banding of the whole app)
    tabs.className = RAILSIDE ? 'scroll' : '';
    // tabs hidden below: a count just above the gear ("▾ 3 more"); a tap scrolls down to them
    var more = $('tabmore');
    if (!more) {
      more = div('tabmore');
      more.id = 'tabmore';
      $('bar').appendChild(more);
      onTap(more, function () { var t = $('tabs'); t.scrollTop = t.scrollTop + t.clientHeight - tileSize(); setTimeout(tabMore, 300); });
      tabs.addEventListener('scroll', tabMore, false);
    }
    more.style.bottom = '0';
    // and tabs scrolled off the top: the same count at the top ("▴ 2 more"); a tap scrolls up
    if (!$('tabless')) {
      var less = div('');
      less.id = 'tabless';
      $('bar').appendChild(less);
      onTap(less, function () { var t = $('tabs'); t.scrollTop = Math.max(0, t.scrollTop - t.clientHeight + tileSize()); setTimeout(tabMore, 300); });
    }
    tabMore();
    sizeTileContent(s);
    // a long name ("Notifications" on a small tile) gets a smaller font before it is cut off;
    // measured on a loose copy of the text, since the label itself clips to whole pixels
    var labels = tabs.getElementsByTagName('div'), probe = document.createElement('span');
    probe.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;left:-9999px;top:0';
    document.body.appendChild(probe);
    for (var k = 0; k < labels.length; k++) {
      var lab = labels[k];
      if (!hasClass(lab, 'tlabel')) continue;
      lab.style.fontSize = '';
      var cs = window.getComputedStyle(lab), fs = parseFloat(cs.fontSize) || 15;
      probe.style.fontWeight = cs.fontWeight;
      probe.style.fontFamily = cs.fontFamily;
      probe.textContent = lab.textContent;
      var room = lab.clientWidth - 2;
      probe.style.fontSize = fs + 'px';
      while (probe.getBoundingClientRect().width > room && fs > 11) { fs -= 1; probe.style.fontSize = fs + 'px'; }
      if (fs < parseFloat(cs.fontSize)) lab.style.fontSize = fs + 'px';
    }
    document.body.removeChild(probe);
  }

  // Icon and name scale with the tile (rules added once, then rewritten).
  // Names step up like the sizes: side tabs about 15px, section menu 17px, page keys about 19px.
  function sizeTileContent(s) {
    var st = $('tilesize');
    if (!st) { st = document.createElement('style'); st.id = 'tilesize'; document.head.appendChild(st); }
    var k = navScale(), mi = Math.round(36 * k);
    // on the side, icon and name keep one size in one column or two (only the tile changes)
    var ic = RAILSIDE ? Math.round(40 * k) : Math.round(s * 0.38);
    var fs = RAILSIDE ? Math.round(15 * k) : Math.max(13, Math.round(s * 0.13)), top = Math.round((s - ic - fs * 1.3 - 8) / 2);
    // the count sits on the icon's top right corner, sized with the tile, so it stays inside it
    var bh = Math.max(18, Math.min(26, Math.round(s * 0.22)));
    st.textContent = '.ticon{width:' + ic + 'px;height:' + ic + 'px;margin-top:' + top + 'px}' +
      '.ticon svg{width:' + ic + 'px;height:' + ic + 'px}.tlabel{font-size:' + fs + 'px;margin-top:8px}' +
      '.tbadge{top:' + Math.max(2, top - Math.round(bh / 3)) + 'px;margin-left:' + Math.round(ic * 0.2) + 'px;min-width:' + bh + 'px;height:' + bh + 'px;' +
      'line-height:' + bh + 'px;border-radius:' + Math.round(bh / 2) + 'px;font-size:' + Math.round(bh * 0.6) + 'px;padding:0 ' + Math.round(bh / 4) + 'px}' +
      // the section menu's names and icons follow the same size setting
      '.mlabel{font-size:' + Math.round(17 * k) + 'px}.micon,.micon svg,.micon img{width:' + mi + 'px;height:' + mi + 'px}';
  }

  // How many tabs sit below what the side bar shows; none (or tabs along the bottom) hides the count.
  function tabMore() {
    var t = $('tabs'), m = $('tabmore'), u = $('tabless'), hidden = 0, above = 0;
    if (!m) return;
    if (RAILSIDE) {
      var bottom = t.scrollTop + t.clientHeight;
      for (var i = 0; i < t.childNodes.length; i++) {
        var c = t.childNodes[i], mid = c.offsetTop + c.offsetHeight / 2;
        if (mid > bottom) hidden++;
        else if (mid < t.scrollTop) above++;
      }
    }
    m.style.display = hidden ? 'block' : 'none';
    m.innerHTML = '<span>▾ ' + T('{n}개 더', { n: hidden }) + '</span>';
    if (u) {
      u.style.display = above ? 'block' : 'none';
      u.innerHTML = '<span>▴ ' + T('{n}개 더', { n: above }) + '</span>';
    }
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
    TOP = e.members.length > 1 ? TABROW + (es ? EDTOP - 4 : 0) : 0;
    $('grid').style.top = TOP + 'px';
    if (!TOP) return;
    remember('deck.pgrp.' + e.name, page);
    var names = [], icons = [];
    for (var i = 0; i < e.members.length; i++) { names.push(deck.pages[e.members[i]].name); icons.push(pageIcon(deck.pages[e.members[i]])); }
    var row = tabRow(names, icons, e.members.indexOf(page), function (i) { return goTo(e.members[i]); }, 0);
    row.id = 'pagetabs';
    if (es) { row.style.top = EDTOP + 4 + 'px'; row.style.zIndex = 5; }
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

  // ------------------------------------------------------------ editing on the tablet
  //
  // On the open page: its things, to drag, size, name, color and take off, plus widgets and the theme.
  // What a button does stays the PC's: only the arrangement is sent (tabedit.rs), once, on 저장.
  // Editing: es, from holding a tab down until "done" or "cancel", over as many pages as are opened meanwhile.
  // es: { base, wide, el, rows, nav, top, un, yes, title, tabs, menus (the order of the tabs, and of each menu
  //   opened: see navStore), drafts (pages changed and left, by edName), count, held, stale, turned, saving }
  // ed, the page now open in it; null when it is arranged for the other way up:
  // ed: { page, sec, wide, cols, rows (as seen), list: [{ i, b, x, y, w, h, set }], sel, undo, el, at }
  // i: the slot it had on the PC (-1: a new widget); set: what was changed besides its place.
  var ed = null, es = null, shownGrid = null;
  var ED_COLORS = ['', '#3a2a2a', '#4a2c18', '#4a4130', '#2c3a2e', '#24384a', '#2e2a48', '#44283f', '#3d4652'];
  // widgets that type or move the mouse, and what already allows as much (as in tabedit.rs)
  var ED_HANDS = { memo: ['memo'], pad: ['pad'], type: ['type'], keys: ['keys', 'type'], numpad: ['numpad', 'type'] };

  // The gear in the tab bar: what holds for the whole deck.
  function editMenu() {
    if (deck && deck.tabletEdit === false) { openEditor(); return; }
    var back = div('sback pwback'), box = div('pwpick edmenu');
    var close = function () { if (!back.parentNode) return; document.body.removeChild(back); document.body.removeChild(box); };
    var add = function (icon, name, sub, fn) {
      var b = div('edrow');
      b.innerHTML = '<div class="edic">' + iconHtml(icon) + '</div>';
      b.appendChild(div('edname', name));
      if (sub) b.appendChild(div('edsub', sub));
      box.appendChild(b);
      if (fn) onTap(b, function () { close(); fn(); });
      return b;
    };
    // one of a few, sent at once
    var pick = function (icon, name, key, now, all) {
      var r = add(icon, name, ''), seg = div('edseg');
      addClass(r, 'edpick');
      for (var i = 0; i < all.length; i++) (function (v, label) {
        var s = div('edopt' + (v === now ? ' on' : ''), label);
        seg.appendChild(s);
        onTap(s, function () {
          var body = { base: deck.version, op: 'bar' };
          body[key] = v;
          request('POST', '/api/arrange', body, function (st, r2) {
            if (st === 200 && r2 && r2.ok) { close(); loadDeck(); }
            else { toast((r2 && r2.error) || T('PC에 연결할 수 없어요')); if (r2 && r2.conflict) { close(); loadDeck(); } }
          });
        });
      })(all[i][0], all[i][1]);
      r.appendChild(seg);
    };
    box.appendChild(div('pwq', T('전체 설정')));
    add('note', T('화면 고치기'), T('페이지 순서와 버튼, 위젯을 옮기고 넣고 빼요'), startEdit);
    if (railSide()) pick('grid', T('탭 줄 수'), 'railCols', deck.railCols || 0, [[0, T('자동')], [1, T('1줄')], [2, T('2줄')]]);
    pick('up', T('탭 크기'), 'navSize', deck.navSize || '', [['small', T('작게')], ['', T('보통')], ['large', T('크게')]]);
    add('sun', T('화면 테마'), T('색과 분위기를 바꿔요'), pickTabletTheme);
    add('monitor', T('PC에서 고치기'), T('새 버튼을 만들고 할 일을 정해요'), openEditor);
    box.appendChild(div('pwnote', T('탭을 꾹 눌러도 화면을 고칠 수 있어요.')));
    document.body.appendChild(back);
    document.body.appendChild(box);
    onTap(back, close);
  }

  function edCopy(o) { var c = {}; for (var k in o) if (o.hasOwnProperty(k)) c[k] = o[k]; return c; }

  // held down, a tab or an item of the left menu: open it, and edit
  function editFrom(open) { return function () { open(); startEdit(); }; }

  function startEdit() {
    if (!deck || es || deck.tabletEdit === false) return;
    closeSheet();
    closeAsk();
    var no = div('pill edno', T('취소')), top = div('edtop');
    es = { base: deck.version, wide: window.innerWidth > window.innerHeight, el: div(''), rows: div(''), nav: div(''), top: top, un: div('pill edun', T('되돌리기')), yes: div('pill edyes', ''), title: div('edtitle'),
      tabs: navStore(deck.pages, null), menus: {}, drafts: {}, count: 0, held: false, stale: false, turned: false, saving: false };
    es.el.id = 'ednav';
    es.el.appendChild(es.rows); es.el.appendChild(es.nav); es.el.appendChild(top);
    top.appendChild(no); top.appendChild(es.un); top.appendChild(es.title); top.appendChild(es.yes);
    onTap(no, stopEdit);
    onTap(es.un, esUndo);
    onTap(es.yes, saveEdit);
    document.body.appendChild(es.el);
    edEnter();
    render();
    // everything gives a short shake: it has come loose
    addClass($('grid'), 'edwob');
    setTimeout(function () { removeClass($('grid'), 'edwob'); }, 700);
  }

  function edName(pg, sec) { return pg + '/' + (sec === null ? '' : sec); }

  // The open page itself is what is edited: it is drawn as ever, from the changed arrangement (edDraft), a
  // little smaller, and #edlay lies over it with a frame, a cross and a corner to pull for each thing.
  function edEnter() {
    var p = deck.pages[page];
    es.lock = '';
    ed = es.drafts[edName(page, p.sections && p.sections.length ? sectionOf(page) : null)] || null;  // else buildGrid makes it (edNew)
    if (ed) document.body.appendChild(ed.el);
  }
  // wide: the way round the page's buttons stand at the moment
  function edNew(g, sec, wide) {
    var list = g.buttons || [], big = window.deckSpans(list), cols = g.columns || 4, rows = g.rows || 5, i;
    if (big && wide === (g.face === 'tall')) {
      es.lock = wide ? T('이 페이지는 세로 화면에 맞춰 놓았어요. 태블릿을 세로로 돌리고 해 주세요') : T('이 페이지는 가로 화면에 맞춰 놓았어요. 태블릿을 가로로 돌리고 해 주세요');
      return;
    }
    if (wide) { i = cols; cols = rows; rows = i; }
    var plan = window.deckLayout(list, cols, rows, wide === (g.face !== 'tall'));
    ed = { page: page, sec: sec, g: g, wide: wide, cols: plan.cols, rows: plan.rows, list: [], sel: null, undo: [], el: div(''), busy: false, keys: [] };
    for (i = 0; i < plan.cells.length; i++) { var c = plan.cells[i]; ed.list.push({ i: c.i, b: list[c.i], x: c.x, y: c.y, w: c.w, h: c.h, set: {} }); }
    ed.el.id = 'edlay';
    document.body.appendChild(ed.el);
  }

  // the open page is put by, if anything on it was changed
  function esStash() {
    if (!ed) return;
    var k = edName(ed.page, ed.sec);
    if (ed.undo.length || ed.far) es.drafts[k] = ed; else delete es.drafts[k];
  }
  function edLeave() {
    if (!ed) return;
    if (ed.sheet) ed.sheet.remove();
    if (ed.el.parentNode) document.body.removeChild(ed.el);
    ed.sel = ed.pop = null;
    ed.keys = [];
    ed.busy = false;
    ed = null;
  }

  // another page (or item of its menu) while editing
  function esOpen(pg, sec) {
    if (es.saving || es.held || (ed && ed.busy)) return;
    esStash();
    edLeave();
    page = pg;
    remember('deck.page', pg);
    if (sec !== undefined) remember('deck.sec.' + pg, sec);
    edEnter();
    render();
  }

  function esChanged() {
    var k;
    if ((ed && (ed.undo.length || ed.far)) || es.tabs.hist.length) return true;
    for (k in es.menus) if (es.menus.hasOwnProperty(k) && es.menus[k].hist.length) return true;
    // the open page speaks for itself: what was put by of it may have been undone since
    for (k in es.drafts) if (es.drafts.hasOwnProperty(k) && es.drafts[k] !== ed) return true;
    return false;
  }

  function endEdit() {
    if (!es) return;
    edLeave();
    document.body.removeChild(es.el);
    es = null;
  }
  function stopEdit() { if (es.saving) return; endEdit(); page = shownPage(page); render(); }

  // the last change of what is on the screen: this page, its menu or the tabs
  function esLast() {
    var all = [ed && ed.undo, es.tabs.hist, es.menus[page] && es.menus[page].hist], best = null;
    for (var i = 0; i < 3; i++) if (all[i] && all[i].length && (!best || all[i][all[i].length - 1].t > best[best.length - 1].t)) best = all[i];
    return best;
  }
  function esUndo() {
    var from = es.saving ? null : esLast(), u, i;
    if (!from) return;
    u = from.pop();
    if (ed && from === ed.undo) { ed.list = u.list; ed.cols = u.cols; ed.rows = u.rows; ed.sel = null; drawEdit(); return; }
    var st = from === es.tabs.hist ? es.tabs : es.menus[page];
    st.list = [];
    for (i = 0; i < u.list.length; i++) { var o = u.list[i].o; o.off = u.list[i].off; st.list.push(o); }
    navPut(st);
    esState();
  }
  function esState() {
    es.un.style.opacity = esLast() ? '' : '0.35';
    es.yes.textContent = es.saving ? T('저장 중…') : T('완료');
  }

  // After the page is drawn: the tabs and the open page's menu as things to drag, where they always are, and
  // the bar on top.
  function esDraw() {
    var W = window.innerWidth, H = window.innerHeight, p = deck.pages[page], menu = p.sections && p.sections.length, l = RAILSIDE === 'left' ? RAIL : 0, r = RAILSIDE === 'right' ? RAIL : 0, x;
    while (es.nav.firstChild) es.nav.removeChild(es.nav.firstChild);
    var pane = function (x, y, w, h) { var d = div('edpane'); place(d, x, y, w, h); es.nav.appendChild(d); return d; };
    if (RAILSIDE) pane(r ? W - RAIL : 0, 0, RAIL, H); else pane(0, H - BAR, W, BAR);
    navShow(es.tabs);
    if (menu) {
      if (!es.menus[page]) es.menus[page] = navStore(p.sections, page);
      x = $('menu').offsetWidth;
      pane(l, TOP, x, H - BAR - TOP);
      navShow(es.menus[page]);
      l += x;
    }
    if (es.lock) { var d = pane(l, 0, W - l - r, H - BAR); d.className = 'edlock'; d.textContent = es.lock; }
    if (es.turned) {
      if (ed && ed.sheet) ed.sheet.close();
      l = r = 0;
      var t = pane(0, 0, W, H);
      t.className = 'edlock whole';
      t.textContent = T('고치던 화면은 그대로 있어요. 태블릿을 다시 돌리면 이어서 할 수 있어요');
    }
    place(es.top, l + 12, 8, W - l - r - 24, 48);
    es.title.style.display = W - l - r < 420 ? 'none' : '';
    (W - l - r < 420 ? addClass : removeClass)(es.top, 'slim');
    es.title.textContent = T('{name} 고치는 중', { name: (menu ? p.sections[sectionOf(page)] : p).name || '' });
    esState();
  }
  // before the page is drawn anew, its rows of tabs go
  function esClear() { while (es.rows.firstChild) es.rows.removeChild(es.rows.firstChild); }

  // The tabs, or the menu of page pg, in the order they are being put in.
  // list: [{ e (see menuEntries; e.off: as it was), off, el, sw }]
  function navStore(src, pg) {
    var all = menuEntries(src, true), st = { src: src, page: pg, list: [], hist: [], at: null };
    for (var i = 0; i < all.length; i++) st.list.push({ e: all[i], off: all[i].off, el: null, sw: null });
    return st;
  }
  function navMark(st) {
    var l = [];
    for (var i = 0; i < st.list.length; i++) l.push({ o: st.list[i], off: st.list[i].off });
    return { list: l, t: ++es.count };
  }

  // Where each goes: { s (a tile's size), cols, rows, x, y (of the first), cells }, as the bar itself has them
  // (two columns, one, or a row along the bottom). All must be in sight, so many of them get smaller first,
  // and only then stand in more columns or rows.
  function navPlan(st) {
    var W = window.innerWidth, H = window.innerHeight, g = TABGAP, n = 0, a = { cells: [], x: g, y: g }, menu = st.page !== null;
    // as in railCells: the cells left empty and the gear's are passed over
    var gaps = !menu && RAILSIDE && deck.railGaps ? deck.railGaps : [], gearAt = !menu && RAILSIDE && typeof deck.railEdit === 'number' ? deck.railEdit : -1;
    for (var i = 0; i < st.list.length; i++) { while (gaps.indexOf(n) >= 0 || n === gearAt) n++; a.cells.push(n++); }
    if (menu || RAILSIDE) {
      var full = menu ? $('menu').offsetWidth - 2 * g : TILEW, high = menu ? H - BAR - TOP : H;
      for (a.cols = menu ? 1 : RAILCOLS; ; a.cols++) { a.rows = Math.ceil(n / a.cols); a.s = Math.min(full, Math.floor((high - g) / a.rows) - g); if (a.s >= 40 || a.cols > 5) break; }
      if (menu) { a.x = (RAILSIDE === 'left' ? RAIL : 0) + g; a.y = TOP + g; }
      else if (RAILSIDE === 'right') a.x = W - a.cols * (a.s + g);
    } else {
      // the gear stands at the end of the row, so there is one more place than tabs
      a.cols = n + 1;
      a.s = Math.min(TILEW, Math.floor((W - g) / a.cols) - g);
      if (a.s < 48) { a.cols = Math.max(1, Math.floor((W - g) / (60 + g))); a.s = Math.floor((W - g) / a.cols) - g; }
      a.rows = Math.ceil(n / a.cols);
      a.x = Math.floor((W - a.cols * (a.s + g) + g) / 2);
      a.y = H - a.rows * (a.s + g);
    }
    return a;
  }
  function navX(st, i) { return st.at.x + (st.at.cells[i] % st.at.cols) * (st.at.s + TABGAP); }
  function navY(st, i) { return st.at.y + Math.floor(st.at.cells[i] / st.at.cols) * (st.at.s + TABGAP); }
  // skip: the one under the finger
  function navPut(st, skip) {
    var now = st.page === null ? page : sectionOf(page);
    for (var i = 0; i < st.list.length; i++) {
      var o = st.list[i], s = st.at.s;
      if (o === skip) continue;
      place(o.el, navX(st, i), navY(st, i), s, s);
      o.el.className = 'ordi' + (s < 60 ? ' mini' : '') + (o.off ? ' off' : '') + (o.e.members.indexOf(now) >= 0 ? ' now' : '');
      o.sw.className = 'ordx' + (o.off ? ' add' : '');
      var ic = Math.round(s * (s < 60 ? 0.5 : 0.34)), is = o.el.firstChild.style;
      is.width = is.height = ic + 'px';
      is.marginTop = Math.round(s * (s < 60 ? 0.27 : 0.17)) + 'px';
    }
  }
  function navShow(st) {
    st.at = navPlan(st);
    for (var i = 0; i < st.list.length; i++) { if (!st.list[i].el) navMake(st, st.list[i]); es.nav.appendChild(st.list[i].el); }
    navPut(st);
  }
  // the order for the PC: every page (or section) once, the ones in a group together
  function navItems(st) {
    var items = [], j, k, l = st.list;
    for (j = 0; j < l.length; j++) for (k = 0; k < l[j].e.members.length; k++) {
      var n = l[j].e.members[k];
      items.push({ from: n, hidden: l[j].off !== l[j].e.off ? l[j].off : !!st.src[n].hidden });
    }
    return items;
  }
  // What the tablet remembers by number (the open page, the open item of each menu, the page last used in a
  // group) moves along with the new order.
  function esFollow() {
    // an order that was not touched was not sent either
    var to = function (st) { var m = [], l = navItems(st); for (var i = 0; i < l.length; i++) { if (st.hist.length) m[l[i].from] = i; else m[i] = i; } return m; };
    var pages = to(es.tabs), secs = [], i, v;
    for (i = 0; i < deck.pages.length; i++) {
      v = recall('deck.sec.' + i);
      if (v !== null && es.menus[i]) v = to(es.menus[i])[parseInt(v, 10) || 0];
      secs[pages[i]] = v;
    }
    // the tab last used in each group of a menu: 'deck.grp.<page>.<group>'
    var grps = [];
    for (i = 0; i < deck.pages.length; i++) {
      var ss = deck.pages[i].sections || [], done = {};
      for (var j = 0; j < ss.length; j++) {
        if (!ss[j].group || done['g' + ss[j].group]) continue;
        done['g' + ss[j].group] = 1;
        v = parseInt(recall('deck.grp.' + i + '.' + ss[j].group), 10);
        if (es.menus[i] && !isNaN(v)) v = to(es.menus[i])[v];
        grps.push([pages[i], ss[j].group, v]);
      }
    }
    for (i = 0; i < grps.length; i++) remember('deck.grp.' + grps[i][0] + '.' + grps[i][1], grps[i][2]);
    for (i = 0; i < secs.length; i++) remember('deck.sec.' + i, secs[i] || 0);
    for (i = 0; i < es.tabs.list.length; i++) {
      v = 'deck.pgrp.' + es.tabs.list[i].e.name;
      if (recall(v) !== null && pages[recall(v)] !== undefined) remember(v, pages[recall(v)]);
    }
    page = pages[page];
    remember('deck.page', page);
  }

  // One tab as a thing to drag; tapped, its page opens for editing; its corner takes it off or puts it back.
  function navMake(st, o) {
    var first = st.src[o.e.members[0]], el = o.el = div('ordi'), px = 0, py = 0, moved = false, down = false, was = null, shifted = false;
    el.innerHTML = '<div class="ordic">' + iconHtml(st.page !== null ? first.icon || 'grid' : pageIcon(first)) + '</div>';
    el.appendChild(div('ordn', o.e.name));
    o.sw = div('ordx');
    o.sw.innerHTML = '<i></i>';
    el.appendChild(o.sw);
    onTap(o.sw, function () {
      if (es.saving) return;
      for (var j = 0, shown = 0; j < st.list.length; j++) if (!st.list[j].off) shown++;
      if (!o.off && shown < 2) { toast(T('하나는 켜져 있어야 해요')); return; }
      st.hist.push(navMark(st));
      o.off = !o.off;
      navPut(st);
      esState();
    });
    var start = function (p) { if (es.held || es.saving || (ed && ed.busy)) return; es.held = down = true; moved = shifted = false; was = navMark(st); px = p.clientX; py = p.clientY; };
    var move = function (p) {
      if (!down || !es) return;
      if (!moved && Math.abs(p.clientX - px) + Math.abs(p.clientY - py) < 8) return;
      if (!moved) { moved = true; addClass(el, 'drag'); }
      var s = st.at.s, to = 0, best = -1, from = st.list.indexOf(o);
      el.style.left = p.clientX - s / 2 + 'px';
      el.style.top = p.clientY - s / 2 + 'px';
      // the nearest place
      for (var j = 0; j < st.list.length; j++) {
        var ex = p.clientX - navX(st, j) - s / 2, ey = p.clientY - navY(st, j) - s / 2, d = ex * ex + ey * ey;
        if (best < 0 || d < best) { best = d; to = j; }
      }
      if (to !== from) { st.list.splice(from, 1); st.list.splice(to, 0, o); shifted = true; navPut(st, o); }
    };
    var end = function (tap) {
      if (!down) return;
      down = false;
      if (!es) return;
      es.held = false;
      removeClass(el, 'drag');
      for (var j = 0, same = true; j < st.list.length; j++) if (st.list[j] !== was.list[j].o) same = false;
      if (shifted && !same) st.hist.push(was);
      navPut(st);
      esState();
      if (es.stale) render();
      if (tap && !moved) navOpen(st, o);
    };
    el.addEventListener('touchstart', function (e) { lastTouch = Date.now(); if (o.sw.contains(e.target)) return; e.preventDefault(); if (e.touches.length === 1) start(e.touches[0]); }, activeOpt || false);
    el.addEventListener('touchmove', function (e) { e.preventDefault(); lastActivity = Date.now(); move(e.touches[0]); }, activeOpt || false);
    el.addEventListener('touchend', function (e) { if (!down) return; e.preventDefault(); lastTouch = Date.now(); end(true); }, false);
    el.addEventListener('touchcancel', function () { end(false); }, false);
    el.addEventListener('mousedown', function (e) {
      if (Date.now() - lastTouch < 800 || o.sw.contains(e.target)) return;
      e.preventDefault();
      start(e);
      var up = function () { document.removeEventListener('mousemove', move, true); document.removeEventListener('mouseup', up, true); end(true); };
      document.addEventListener('mousemove', move, true);
      document.addEventListener('mouseup', up, true);
    }, false);
  }
  function navOpen(st, o) {
    var on = { name: o.e.name, members: [] };
    // one that was off when the editing began has no place on the screen yet
    for (var i = 0; i < o.e.members.length; i++) if (!st.src[o.e.members[i]].hidden) on.members.push(o.e.members[i]);
    if (!on.members.length) { toast(T('숨겨 둔 페이지예요. +로 꺼내고 완료를 누른 뒤에 고칠 수 있어요')); return; }
    (st.page === null ? goEntry(on) : pickEntry(on, st.src))();
  }

  // before a change: where things are now
  function edMark() {
    var l = [];
    for (var i = 0; i < ed.list.length; i++) { l.push(edCopy(ed.list[i])); l[i].set = edCopy(ed.list[i].set); }
    ed.undo.push({ list: l, cols: ed.cols, rows: ed.rows, t: ++es.count });
    if (ed.undo.length > 40) { ed.undo.shift(); ed.far = true; }  // changed further back than can be undone
  }

  // what the PC is told about one page: where each thing goes
  function edStepOf(d) {
    var items = [], i;
    for (i = 0; i < d.cols * d.rows; i++) items.push(null);
    for (i = 0; i < d.list.length; i++) {
      var o = d.list[i], it = edCopy(o.set);
      if (o.i >= 0) it.from = o.i; else it.widget = o.b.widget;
      it.w = o.w; it.h = o.h;
      items[o.y * d.cols + o.x] = it;
    }
    return { op: 'grid', page: d.page, section: d.sec, columns: d.wide ? d.rows : d.cols, rows: d.wide ? d.cols : d.rows, face: d.wide ? '' : 'tall', items: items };
  }

  // Everything changed since the editing began, on whichever page, in one go: all of it is kept or none.
  function saveEdit() {
    if (es.saving || es.held || (ed && ed.busy)) return;
    if (!esChanged()) { stopEdit(); return; }
    var steps = [], k, was = es;
    esStash();
    for (k in es.drafts) if (es.drafts.hasOwnProperty(k)) steps.push(edStepOf(es.drafts[k]));
    for (k in es.menus) if (es.menus.hasOwnProperty(k) && es.menus[k].hist.length) steps.push({ op: 'order', page: es.menus[k].page, items: navItems(es.menus[k]) });
    if (es.tabs.hist.length) steps.push({ op: 'order', items: navItems(es.tabs) });
    es.saving = true;
    esState();
    var wait = div('edwait');  // nothing can be changed any more: it is on its way
    es.el.appendChild(wait);
    request('POST', '/api/arrange', { base: es.base, op: 'all', steps: steps }, function (st, r) {
      if (es !== was) { loadDeck(); return; }
      es.saving = false;
      es.el.removeChild(wait);
      if (st === 200 && r && r.ok) {
        esFollow();
        endEdit();
        toast(T('저장했어요'), true);
        loadDeck();
        return;
      }
      toast((r && r.error) || T('PC에 연결할 수 없어요'));
      esState();
      if (r && r.conflict) loadDeck();
    });
  }

  function edLook(o, k) { return o.set[k] !== undefined ? o.set[k] : o.b[k]; }
  function edKind(o) {
    for (var i = 0; i < window.DECK_WIDGETS.length; i++) if (window.DECK_WIDGETS[i][0] === o.b.widget) return window.DECK_WIDGETS[i];
    return [o.b.widget, o.b.widget, 'grid', [1, 1], ''];
  }

  // the page as arranged so far, for buildGrid
  function edDraft() {
    var g = edCopy(ed.g), b = [], i, k;
    for (i = 0; i < ed.cols * ed.rows; i++) b.push(null);
    for (i = 0; i < ed.list.length; i++) {
      var o = ed.list[i], c = edCopy(o.b);
      for (k in o.set) if (o.set.hasOwnProperty(k)) c[k] = o.set[k];
      c.w = o.w; c.h = o.h;
      b[o.y * ed.cols + o.x] = c;
    }
    g.buttons = b;
    g.columns = ed.wide ? ed.rows : ed.cols;
    g.rows = ed.wide ? ed.cols : ed.rows;
    g.face = ed.wide ? '' : 'tall';
    return g;
  }

  // After a change: only what is different is drawn again, everything else slides to its place. The
  // whole page is drawn only when the cells themselves change size.
  function drawEdit() {
    if (es.stale || !ed.keys.length || ed.at.cols !== ed.cols || ed.at.rows !== ed.rows || edHeavy()) render();
    else edSync();
  }

  // The large lists (bookmarks, windows...) are the page's one panel, set up while the whole page is drawn;
  // so is the player.
  var ED_LISTS = { notify: 1, bookmarks: 1, windows: 1, capture: 1, memo: 1, timer: 1, player: 1 };
  function edSig(o) { return o.w + 'x' + o.h + JSON.stringify(o.set); }
  function edHeavy() {
    var was = [], now = [], i;
    // in the order they are read in: the first of them is the one that shows
    ed.list.sort(function (a, b) { return a.y - b.y || a.x - b.x; });
    for (i = 0; i < ed.keys.length; i++) if (ED_LISTS[ed.keys[i].b.widget]) was.push(ed.keys[i]);
    for (i = 0; i < ed.list.length; i++) if (ED_LISTS[ed.list[i].b.widget]) now.push(ed.list[i]);
    for (i = 0; i < now.length; i++) if (!was[i] || was[i].b !== now[i].b || was[i].sig !== edSig(now[i])) return true;
    return was.length > now.length;
  }

  // Over the page just drawn. at: { x, y (of the first cell on the screen), sx, sy (a cell), l, r, b (the page's
  // edges), gx, gy (the first cell inside #grid), cell, sec, cols, rows }
  var EDTOP = 60, EDBAR = 74;
  function edOver(at) {
    var lay = ed.el;
    ed.at = at;
    ed.keys = [];
    ed.free = null;
    lay.innerHTML = '';
    // what is not the page goes dark
    var dark = function (l, t, w, h) { if (w > 0 && h > 0) { var d = div('eddark'); place(d, l, t, w, h); lay.appendChild(d); onTap(d, function () { toast(T('고치는 중이에요. 완료나 취소를 먼저 눌러 주세요')); }); } };
    var W = window.innerWidth, H = window.innerHeight;
    dark(0, 0, at.l, H); dark(at.r, 0, W - at.r, H); dark(at.l, at.b, at.r - at.l, H - at.b);
    var page0 = div('edpage');
    place(page0, at.l, 0, at.r - at.l, at.b);
    lay.appendChild(page0);
    onTap(page0, edNone);
    ed.plus = div('');
    lay.appendChild(ed.plus);
    ed.ghost = div('edghost');
    lay.appendChild(ed.ghost);
    ed.over = div('');
    lay.appendChild(ed.over);
    var bar = div('edbar');
    place(bar, at.l + 12, at.b - EDBAR + 6, at.r - at.l - 24, 60);
    edStep(bar, T('가로 칸'), ed.cols, function (n) { edGrid(n, ed.rows); });
    edStep(bar, T('세로 칸'), ed.rows, function (n) { edGrid(ed.cols, n); });
    edBtn(bar, T('+ 위젯'), function () { edAddWidget(); });
    if (at.r - at.l > 700) bar.appendChild(div('edhint', T('끌면 옮겨지고, 모서리를 끌면 커져요')));
    lay.appendChild(bar);
    edSync();
  }

  // Each thing on the page: { b, o (its entry in ed.list now), el (the thing), d (its frame), sig (what el was
  // drawn from) }. Both are laid down once and moved by a transform from there: the tablet moves the finished
  // picture and draws nothing again.
  function edKey(o) { for (var i = 0; i < ed.keys.length; i++) if (ed.keys[i].b === o.b) return ed.keys[i]; return null; }
  function edShift(el, dx, dy) { if (el) el.style.webkitTransform = el.style.transform = dx || dy ? 'translate3d(' + dx + 'px,' + dy + 'px,0)' : ''; }
  // to a cell; glide: sliding there
  function edGo(k, x, y, glide) {
    var a = ed.at, on = [k.el, k.d];
    for (var i = 0; i < 2; i++) {
      (glide ? addClass : removeClass)(on[i], 'edglide');
      edShift(on[i], (x - on[i].cx) * a.sx, (y - on[i].cy) * a.sy);
    }
  }
  function edDrop(el) {
    var i;
    if (!el) return;
    if (el.parentNode) el.parentNode.removeChild(el);
    for (i = wgs.length - 1; i >= 0; i--) if (wgs[i].el === el) { wgs[i].gone = true; wgs.splice(i, 1); }
    for (i = nodes.length - 1; i >= 0; i--) if (nodes[i].el === el) nodes.splice(i, 1);
  }
  // draws a thing as large as w x h cells
  function edMake(k, w, h) {
    var a = ed.at, o = k.o, b = edCopy(o.b), d = div(''), kw = w * a.sx - GAP, kh = h * a.sy - GAP, i;
    for (i in o.set) if (o.set.hasOwnProperty(i)) b[i] = o.set[i];
    edDrop(k.el);
    d.cx = o.x; d.cy = o.y;
    place(d, a.gx + o.x * a.sx, a.gy + o.y * a.sy, kw, kh);
    $('grid').appendChild(d);
    buildKey(d, b, 0, a.sec, kw, kh, a.cell);
    k.el = d;
    k.sig = w + 'x' + h + JSON.stringify(o.set);
  }

  // Brings the drawn page up to ed.list.
  function edSync() {
    var i, x, y, k, o, taken = {}, was = ed.keys, fresh = false;
    ed.keys = [];
    for (i = 0; i < ed.list.length; i++) {
      o = ed.list[i];
      for (k = null, x = 0; x < was.length; x++) if (was[x].b === o.b) { k = was.splice(x, 1)[0]; break; }
      if (!k) { k = { b: o.b, o: o, el: null, d: null, sig: '' }; edFrame(k); }
      k.o = o;
      if (k.sig !== edSig(o)) { edMake(k, o.w, o.h); fresh = true; }
      if (k.size !== o.w + 'x' + o.h) {
        k.size = o.w + 'x' + o.h;
        fresh = true;
        removeClass(k.d, 'edglide');
        edPut(k.d, o); edShift(k.d, 0, 0);
        k.d.cx = o.x; k.d.cy = o.y;
      }
      edGo(k, o.x, o.y, true);
      (ed.sel === o ? addClass : removeClass)(k.d, 'sel');
      ed.keys.push(k);
      for (x = 0; x < o.w; x++) for (y = 0; y < o.h; y++) taken[(o.x + x) + ',' + (o.y + y)] = 1;
    }
    for (i = 0; i < was.length; i++) { edDrop(was[i].el); ed.over.removeChild(was[i].d); }
    var open = [];
    for (y = 0; y < ed.rows; y++) for (x = 0; x < ed.cols; x++) if (!taken[x + ',' + y]) open.push([x, y]);
    if (ed.free !== open.join(';')) {
      ed.free = open.join(';');
      ed.plus.innerHTML = '';
      for (i = 0; i < open.length; i++) edPlus(open[i][0], open[i][1]);
    }
    ed.ghost.className = 'edghost';
    esState();
    if (ed.pop) { if (ed.pop.parentNode) ed.pop.parentNode.removeChild(ed.pop); ed.pop = null; }
    if (ed.sel) edPop(ed.sel);
    if (fresh) { applyLights(); updateMedia(); }
  }

  function edPlus(cx, cy) {
    var e = div('edplus', '+');
    edPut(e, { x: cx, y: cy, w: 1, h: 1 });
    ed.plus.appendChild(e);
    onTap(e, function () { ed.sel = null; edAddWidget(cx, cy); });
  }

  // puts something over the cells r covers
  function edPut(el, r) {
    var a = ed.at;
    place(el, a.x + r.x * a.sx, a.y + r.y * a.sy, r.w * a.sx - GAP, r.h * a.sy - GAP);
  }

  function edFrame(k) {
    var d = k.d = div('edkey'), x = div('edx'), grip = div('edgrip');
    x.innerHTML = '<i></i>';
    d.appendChild(x);
    d.appendChild(grip);
    onTap(x, function () { edRemove(k.o); });
    edPull(d, k, false);
    edPull(grip, k, true);
    ed.over.appendChild(d);
  }

  function edRemove(o) {
    edMark();
    ed.list.splice(ed.list.indexOf(o), 1);
    if (ed.sel === o) ed.sel = null;
    drawEdit();
  }

  // Where everything goes when o takes the cells at: what is in the way moves to the nearest free place. Null: no room.
  function edGrow(o, at) {
    var r = edCopy(o), done = [r], hit = [], i, x, y;
    r.x = at.x; r.y = at.y; r.w = at.w; r.h = at.h;
    if (r.x + r.w > ed.cols || r.y + r.h > ed.rows) return null;
    for (i = 0; i < ed.list.length; i++) if (ed.list[i] !== o) (window.deckMeets(ed.list[i], r) ? hit : done).push(edCopy(ed.list[i]));
    hit.sort(function (a, b) { return b.w * b.h - a.w * a.h; });
    for (i = 0; i < hit.length; i++) {
      var p = hit[i], best = null, far = 1e9;
      for (y = 0; y + p.h <= ed.rows; y++) for (x = 0; x + p.w <= ed.cols; x++) {
        var c = { x: x, y: y, w: p.w, h: p.h }, ok = true, dist = Math.abs(x - p.x) + Math.abs(y - p.y);
        if (dist >= far) continue;
        for (var j = 0; j < done.length && ok; j++) if (window.deckMeets(done[j], c)) ok = false;
        if (ok) { best = c; far = dist; }
      }
      if (!best) return null;
      p.x = best.x; p.y = best.y;
      done.push(p);
    }
    return done;
  }

  // The finger on a thing (k, see edKey) moves it, on its corner sizes it. The page shows at once how it
  // will be: the others step aside, and a frame marks the cells it will take. However often the finger
  // reports, things move once per picture the screen shows.
  var nextFrame = window.requestAnimationFrame ? function (f) { window.requestAnimationFrame(f); } : function (f) { setTimeout(f, 16); };
  function edPull(on, k, size) {
    // the red minus lies in the frame and is tapped, not pulled (its tap ends without telling the frame)
    var minus = function (e) { return !size && on.firstChild.contains(e.target); };
    var x0 = 0, y0 = 0, held = false, moved = false, key = '', next = null, o = null, px = 0, py = 0, waiting = false, mine = null;
    var start = function (p) { if (es.saving || es.held || ed.busy) return; mine = ed; held = true; moved = false; key = ''; next = null; o = k.o; x0 = px = p.clientX; y0 = py = p.clientY; ed.busy = true; ed.none = false; addClass(k.d, 'down'); };
    var aside = function () {
      // the others where they would go
      for (var i = 0; i < ed.keys.length; i++) {
        var q = ed.keys[i], n = q.o;
        if (q === k) continue;
        for (var j = 0; next && j < next.length; j++) if (next[j].b === q.b) n = next[j];
        edGo(q, n.x, n.y, true);
      }
    };
    var move = function (p) {
      if (!held) return;
      px = p.clientX; py = p.clientY;
      if (waiting) return;
      waiting = true;
      nextFrame(function () { if (waiting) { waiting = false; if (held && ed && ed === mine) follow(); } });
    };
    var follow = function () {
      var dx = px - x0, dy = py - y0, a = ed.at, r;
      if (!moved && Math.abs(dx) + Math.abs(dy) < 10) return;
      if (!moved) {
        moved = true;
        removeClass($('grid'), 'edwob');
        addClass(ed.el, 'pulling'); addClass(k.d, 'drag');
        if (size) addClass(k.d, 'sizing');
        else { removeClass(k.d, 'edglide'); removeClass(k.el, 'edglide'); addClass(k.el, 'edlift'); }
      }
      if (size) {
        var w = Math.max(a.sx * 0.6, o.w * a.sx - GAP + dx), h = Math.max(a.sy * 0.6, o.h * a.sy - GAP + dy);
        k.d.style.width = w + 'px'; k.d.style.height = h + 'px';
        r = { x: o.x, y: o.y, w: Math.max(1, Math.min(8, ed.cols - o.x, Math.round((w + GAP) / a.sx))), h: Math.max(1, Math.min(8, ed.rows - o.y, Math.round((h + GAP) / a.sy))) };
      } else {
        edShift(k.d, (o.x - k.d.cx) * a.sx + dx, (o.y - k.d.cy) * a.sy + dy);
        edShift(k.el, (o.x - k.el.cx) * a.sx + dx, (o.y - k.el.cy) * a.sy + dy);
        r = { x: Math.max(0, Math.min(ed.cols - o.w, Math.round(o.x + dx / a.sx))), y: Math.max(0, Math.min(ed.rows - o.h, Math.round(o.y + dy / a.sy))), w: o.w, h: o.h };
      }
      var at = [r.x, r.y, r.w, r.h].join();
      if (at === key) return;
      key = at;
      var same = r.x === o.x && r.y === o.y && r.w === o.w && r.h === o.h;
      next = same ? null : (size ? null : window.deckMove(ed.list, o, r.x, r.y, ed.cols, ed.rows)) || edGrow(o, r);
      ed.none = !next && !same;
      // it is seen in its new size at once
      if (size && !ed.none) {
        if (ED_LISTS[o.b.widget]) { k.el.style.width = r.w * a.sx - GAP + 'px'; k.el.style.height = r.h * a.sy - GAP + 'px'; }
        else { edMake(k, r.w, r.h); addClass(k.el, 'edlift'); }
      }
      ed.ghost.className = 'edghost on' + (ed.none ? ' no' : '');
      ed.ghost.textContent = size ? r.w + ' × ' + r.h : '';
      edPut(ed.ghost, r);
      aside();
    };
    var end = function (drop) {
      if (!held) return;
      held = false;
      if (!ed || ed !== mine) { waiting = false; return; }  // the page it was on is gone
      if (waiting) { waiting = false; if (drop) follow(); }
      ed.busy = false;
      removeClass(ed.el, 'pulling'); removeClass(k.d, 'down'); removeClass(k.d, 'drag'); removeClass(k.d, 'sizing'); removeClass(k.el, 'edlift');
      if (size && moved) {
        k.size = '';  // the frame snaps to whole cells
        if (ED_LISTS[o.b.widget]) k.sig = '';
      }
      if (!moved) { if (drop) ed.sel = ed.sel === o ? null : o; }
      else if (drop && next) { edMark(); ed.list = next; ed.sel = next[0]; }
      else if (drop && ed.none) toast(T('그 자리에는 들어갈 칸이 모자라요'));
      drawEdit();
    };
    on.addEventListener('touchstart', function (e) { lastTouch = Date.now(); e.preventDefault(); e.stopPropagation(); if (e.touches.length === 1 && !minus(e)) start(e.touches[0]); }, activeOpt || false);
    on.addEventListener('touchmove', function (e) { e.preventDefault(); e.stopPropagation(); lastActivity = Date.now(); move(e.touches[0]); }, activeOpt || false);
    on.addEventListener('touchend', function (e) { e.preventDefault(); e.stopPropagation(); lastTouch = Date.now(); end(true); }, false);
    on.addEventListener('touchcancel', function () { end(false); }, false);
    on.addEventListener('mousedown', function (e) {
      if (Date.now() - lastTouch < 800 || minus(e)) return;
      e.preventDefault(); e.stopPropagation();
      start(e);
      var up = function () { document.removeEventListener('mousemove', move, true); document.removeEventListener('mouseup', up, true); end(true); };
      document.addEventListener('mousemove', move, true);
      document.addEventListener('mouseup', up, true);
    }, false);
    on.addEventListener('click', function (e) { e.stopPropagation(); }, false);
  }

  // By the chosen thing: what else can be changed about it.
  function edPop(o) {
    var a = ed.at, p = div('edpop'), wd = o.b.widget, w;
    p.appendChild(div('edpname', wd ? window.deckWidgetName(o.b) : edLook(o, 'label') || T('이름 없음')));
    edBtn(p, wd ? T('색') : T('이름 · 색 · 아이콘'), function () { edFace(o); });
    edBtn(p, T('빼기'), function () { edRemove(o); }, 'edoff');
    ed.el.appendChild(p);
    ed.pop = p;
    w = p.offsetWidth;
    var x = a.x + o.x * a.sx + (o.w * a.sx - GAP - w) / 2, y = a.y + o.y * a.sy - 66;
    if (y < EDTOP - 4) y = a.y + (o.y + o.h) * a.sy + 6;                                   // under it
    if (y + 58 > a.b - EDBAR) y = a.y + o.y * a.sy + (o.h * a.sy - GAP - 58) / 2;  // as tall as the page: on it
    p.style.left = Math.max(a.l + 8, Math.min(a.r - w - 8, x)) + 'px';
    p.style.top = y + 'px';
  }

  function edStep(bar, name, value, fn) {
    var b = div('edstep'), minus = div('edpm', '−'), plus = div('edpm', '+');
    b.appendChild(div('edslab', name));
    b.appendChild(minus); b.appendChild(div('edval', String(value))); b.appendChild(plus);
    onTap(minus, function () { fn(value - 1); });
    onTap(plus, function () { fn(value + 1); });
    bar.appendChild(b);
  }
  function edBtn(bar, text, fn, cls) {
    var b = div('pill edbtn' + (cls ? ' ' + cls : ''), text);
    bar.appendChild(b);
    onTap(b, fn);
  }

  function edNone() { if (ed.sel) { ed.sel = null; drawEdit(); } }

  function edGrid(c, r) {
    if (c < 1 || r < 1 || c > 10 || r > 10) return;
    for (var i = 0; i < ed.list.length; i++) {
      var o = ed.list[i];
      if (o.x + o.w > c || o.y + o.h > r) { toast(T('끝 칸에 버튼이 있어요. 먼저 옮기거나 빼 주세요')); return; }
    }
    edMark();
    ed.cols = c; ed.rows = r;
    drawEdit();
  }
  function edFree(o, r) {
    if (r.x + r.w > ed.cols || r.y + r.h > ed.rows) return false;
    for (var i = 0; i < ed.list.length; i++) if (ed.list[i] !== o && window.deckMeets(ed.list[i], r)) return false;
    return true;
  }

  function edSheet(title) {
    var back = div('sback pwback'), box = div('pwpick wopts edsheet'), body = div('scroll'), done = div('pill pbtn pwclose', T('닫기'));
    box.appendChild(div('pwq', title));
    box.appendChild(done);
    box.appendChild(body);
    document.body.appendChild(back);
    document.body.appendChild(box);
    var sh = { body: body, onclose: null, remove: function () { if (!back.parentNode) return; document.body.removeChild(back); document.body.removeChild(box); if (ed) ed.sheet = null; },
      close: function () { if (!back.parentNode) return; if (sh.onclose) sh.onclose(); sh.remove(); } };
    if (ed) ed.sheet = sh;  // goes with it when the editing ends
    onTap(back, sh.close);
    onTap(done, sh.close);
    return sh;
  }

  // cx, cy: the cell it should go to; without them, the first place with room
  function edAddWidget(cx, cy) {
    var sh = edSheet(T('어떤 위젯을 놓을까요?')), have = {}, shut = false, i, j, k;
    var look = function (g) { for (j = 0; j < (g.buttons || []).length; j++) if (g.buttons[j] && g.buttons[j].widget) have[g.buttons[j].widget] = true; };
    for (i = 0; i < deck.pages.length; i++) { look(deck.pages[i]); for (k = 0; k < (deck.pages[i].sections || []).length; k++) look(deck.pages[i].sections[k]); }
    var add = function (kind) {
      var by = ED_HANDS[kind[0]];
      if (by && !have[by[0]] && !have[by[1]]) { shut = true; return; }
      var t = div('edwt');
      t.innerHTML = '<div class="edic">' + iconHtml(kind[2]) + '</div>';
      t.appendChild(div('edname', kind[1]));
      t.appendChild(div('edsub', kind[4]));
      sh.body.appendChild(t);
      onTap(t, function () {
        // its usual size, or smaller where that doesn't fit
        for (var w = Math.min(kind[3][0], ed.cols), h = Math.min(kind[3][1], ed.rows); w >= 1 && h >= 1; w > h ? w-- : h > 1 ? h-- : w--)
          for (var y = 0; y < ed.rows; y++) for (var x = 0; x < ed.cols; x++) if ((cx === undefined || (x <= cx && cx < x + w && y <= cy && cy < y + h)) && edFree(null, { x: x, y: y, w: w, h: h })) {
            edMark();
            ed.sel = { i: -1, b: { widget: kind[0] }, x: x, y: y, w: w, h: h, set: {} };
            ed.list.push(ed.sel);
            sh.close();
            drawEdit();
            return;
          }
        toast(T('빈칸이 없어요. 칸 수를 늘리거나 버튼을 하나 빼 주세요'));
      });
    };
    for (i = 0; i < window.DECK_WIDGETS.length; i++) add(window.DECK_WIDGETS[i]);
    if (shut) sh.body.appendChild(div('pwnote', T('숫자 키패드, 터치패드, 글 입력처럼 PC에 직접 입력하는 위젯은 안전을 위해 PC에서 처음 한 번 넣어야 여기에 나와요.')));
  }

  function edFace(o) {
    var sh = edSheet(o.b.widget ? edKind(o)[1] : T('이름 · 색 · 아이콘')), name = null, i, was = JSON.stringify(o.set);
    edMark();
    var set = function (k, v) { o.set[k] = v; drawEdit(); };
    if (!o.b.widget) {
      name = document.createElement('input');
      name.className = 'rtext edinput';
      name.value = edLook(o, 'label') || '';
      name.setAttribute('placeholder', T('이름'));
      name.setAttribute('maxlength', '60');
      sh.body.appendChild(name);
    }
    var row = div('edcolors'), pick = function (el, all, fn) { onTap(el, function () { for (var j = 0; j < all.childNodes.length; j++) removeClass(all.childNodes[j], 'on'); addClass(el, 'on'); fn(); }); };
    for (i = 0; i < ED_COLORS.length; i++) (function (c) {
      var s = div('edcolor' + ((edLook(o, 'color') || '') === c ? ' on' : ''));
      s.style.backgroundColor = c || '#22252b';
      if (!c) s.textContent = T('기본');
      row.appendChild(s);
      pick(s, row, function () { set('color', c); });
    })(ED_COLORS[i]);
    sh.body.appendChild(row);
    if (!o.b.widget) {
      var icons = div('edicons');
      for (var k in window.DECK_ICONS) if (window.DECK_ICONS.hasOwnProperty(k)) (function (n) {
        var t = div('edicon' + (edLook(o, 'icon') === n ? ' on' : ''));
        t.innerHTML = iconHtml(n);
        icons.appendChild(t);
        pick(t, icons, function () { set('icon', n); });
      })(k);
      sh.body.appendChild(icons);
    }
    sh.onclose = function () {
      if (name && name.value !== (edLook(o, 'label') || '')) o.set.label = name.value;
      if (JSON.stringify(o.set) === was) ed.undo.pop();
      drawEdit();
    };
  }

  function pickTabletTheme() {
    request('GET', '/api/themes', null, function (st, data) {
      if (st !== 200 || !data || !data.ok) { toast((data && data.error) || T('PC에 연결할 수 없어요')); return; }
      var sh = edSheet(T('화면 테마')), i, list = [];
      for (i = 0; i < data.themes.length; i++) if (data.themes[i].skin) list.push(data.themes[i]);
      list.push({ key: '', name: T('검정 (처음 색)'), dark: [220, 0.1], black: 0.03, white: 0.95, acc: [36, 0.79, 0.57] });
      for (i = 0; i < data.themes.length; i++) if (!data.themes[i].skin) list.push(data.themes[i]);
      var add = function (t) {
        var b = div('edtheme' + ((deck.skin || data.now || '') === t.key ? ' on' : '')), sw = div('edsw'), hue = t.black > t.white ? t.light : t.dark;
        if (t.skin) sw.style.backgroundImage = 'url("' + withKey('skins/' + t.key + '-mini.jpg') + '")';
        else {
          sw.style.backgroundColor = 'hsl(' + hue[0] + ',' + hue[1] * 100 + '%,' + t.black * 100 + '%)';
          sw.innerHTML = '<i style="background:hsl(' + hue[0] + ',' + hue[1] * 100 + '%,' + (t.black + (t.white - t.black) * 0.17) * 100 + '%)"></i><i style="background:hsl(' + t.acc[0] + ',' + t.acc[1] * 100 + '%,' + t.acc[2] * 100 + '%)"></i>';
        }
        b.appendChild(sw);
        b.appendChild(div('edname', t.name));
        sh.body.appendChild(b);
        onTap(b, function () {
          var body = { base: deck.version, op: 'theme' };
          body[t.skin ? 'skin' : 'theme'] = t.key;
          request('POST', '/api/arrange', body, function (st2, r) {
            if (st2 === 200 && r && r.ok) location.reload();
            else toast((r && r.error) || T('PC에 연결할 수 없어요'));
          });
        });
      };
      for (i = 0; i < list.length; i++) add(list[i]);
    });
  }

  // Swiping sideways over the page turns to the next or previous tab (deck "swipe": false turns it
  // off), unless the finger is on something that is itself dragged or scrolled sideways.
  function swipeFrom(t) {
    for (var n = t; n && n !== document; n = n.parentNode) {
      if (n.id === 'grid') return true;
      if (hasClass(n, 'noswipe') || hasClass(n, 'mfader') || n.id === 'pl-progress' || n.id === 'menu' || /^(INPUT|TEXTAREA)$/.test(n.tagName)) return false;
      if (hasClass(n, 'hscroll') && n.scrollWidth > n.clientWidth) return false;
    }
    return false;
  }

  var swipe = null;
  function swipeStart(e) {
    swipe = null;
    if (!deck || deck.swipe === false || e.touches.length !== 1 || sheet || pairing || nightOn || !swipeFrom(e.target)) return;
    swipe = { x: e.touches[0].clientX, y: e.touches[0].clientY, at: Date.now() };
  }
  function swipeEnd(e) {
    var s = swipe, t = e.changedTouches[0];
    swipe = null;
    if (!s || !t || e.touches.length || Date.now() - s.at > 800) return;
    var dx = t.clientX - s.x, dy = t.clientY - s.y;
    if (Math.abs(dx) < 80 || Math.abs(dx) < Math.abs(dy) * 2) return;
    var entries = pageEntries(), order = [], i;
    for (i = 0; i < entries.length; i++) order = order.concat(entries[i].members);
    i = order.indexOf(page) + (dx < 0 ? 1 : -1);
    if (i < 0 || i >= order.length) return;
    e.preventDefault();
    e.stopPropagation();
    go(order[i]);
    var g = $('grid');
    g.className = '';
    void g.offsetWidth;  // start the slide again
    g.className = dx < 0 ? 'from-right' : 'from-left';
  }

  function go(i) {
    if (es) { esOpen(i); return; }
    closeSheet();
    page = i;
    try { localStorage.setItem('deck.page', String(i)); } catch (e) { /* private mode */ }
    render();
  }

  // ------------------------------------------------------------ square key grid

  // Left menu: each item swaps the key grid on the right.
  function sectionOf(pg) {
    var n = 0;
    try { n = parseInt(localStorage.getItem('deck.sec.' + pg), 10) || 0; } catch (e) { /* private mode */ }
    var secs = deck.pages[pg].sections;
    n = Math.min(n, secs.length - 1);
    if (secs[n].hidden) for (var i = 0; i < secs.length; i++) if (!secs[i].hidden) return i;  // switched off: the first one on
    return n;
  }

  // Menus that share a "group" name become one menu item whose grids are tabs above the keys.
  // Returns [{ name, icon, members: [section index, ...] }] in the order they first appear.
  // withOff: keep items switched off in the editor too (marked off when all their pages are)
  function menuEntries(secs, withOff) {
    var out = [], byGroup = {};
    for (var i = 0; i < secs.length; i++) {
      if (secs[i].hidden && !withOff) continue;  // switched off in the editor
      var g = secs[i].group;
      if (g && byGroup.hasOwnProperty(g)) {
        var e = out[byGroup[g]];
        e.members.push(i);
        if (!secs[i].hidden) e.off = false;
        continue;
      }
      if (g) byGroup[g] = out.length;
      out.push({ name: g || secs[i].name, icon: secs[i].icon, members: [i], off: !!secs[i].hidden });
    }
    return out;
  }

  function entryOf(entries, sec) {
    for (var i = 0; i < entries.length; i++) if (entries[i].members.indexOf(sec) >= 0) return entries[i];
    return entries[0];
  }

  // The section menu: rounded buttons like the side tabs, a fixed width on each side of the screen.
  var MENU_W = 136, MENU_W_TALL = 136;  // items: 120 square

  function buildMenu(p) {
    var W = viewW(), H = window.innerHeight - BAR - TOP - (nowShown ? NOWBAR : 0);
    // a fixed width, whatever the tab bar beside it does, so the page's buttons stay put
    var k = navScale(), navW = Math.round((W > H ? MENU_W : MENU_W_TALL) * k), cur = sectionOf(page), secs = p.sections;
    var entries = menuEntries(secs), active = entryOf(entries, cur);
    // Items are square tiles like the side tabs, the icon over the name; when they don't all
    // fit, the menu scrolls. Their size follows deck "navSize" (one setting for both left bars).
    var itemH = navW - 2 * TABGAP;
    var nav = document.createElement('div');
    nav.id = 'menu';
    // short items put the icon beside the name, like on its side
    var side = false, padTop = Math.max(4, Math.floor((itemH - 64 * k) / 2));
    nav.className = 'scroll';
    nav.style.width = navW + 'px';
    for (var i = 0; i < entries.length; i++) {
      var e = entries[i];
      var it = document.createElement('div');
      it.className = 'mitem' + (e === active ? ' active' : '') + (e.icon ? '' : ' noicon');
      it.style.height = itemH + 'px';
      it.style.marginBottom = TABGAP + 'px';
      if (!side) it.style.paddingTop = Math.max(0, e.icon ? padTop - 12 : padTop + 10) + 'px';
      it.innerHTML = (e.icon ? '<div class="micon">' + iconHtml(e.icon) + '</div>' : '') +
        '<div class="mlabel"></div>';
      it.lastChild.textContent = e.name;
      nav.appendChild(it);
      if (deck.tabletEdit === false) onTap(it, pickEntry(e, secs));
      else onHold(it, pickEntry(e, secs), editFrom(pickEntry(e, secs, true)));
    }
    $('grid').appendChild(nav);
    // keep where it was scrolled to (render rebuilds it), and keep the open item in sight
    var scrollKey = 'deck.menuscroll.' + page, y = parseInt(recall(scrollKey), 10) || 0;
    var activeIdx = entries.indexOf(active), aTop = TABGAP + activeIdx * (itemH + TABGAP);
    if (aTop < y || aTop + itemH > y + H) y = Math.max(0, aTop - Math.floor((H - itemH) / 2));
    nav.scrollTop = y;
    nav.addEventListener('scroll', function () { remember(scrollKey, nav.scrollTop); }, false);
    var top = 0;
    if (active.members.length > 1) top = buildSubTabs(active, secs, cur, navW);
    buildGrid(secs[cur], navW, cur, top);
  }

  // A grouped item's tabs: one wide segmented bar across the top, a segment per member with
  // its icon and name. TABROW is the room it takes (bar plus the gap above it).
  var TABROW = 72;

  function tabRow(names, icons, active, onPick, x0) {
    var row = document.createElement('div');
    row.className = 'subtabs';
    row.style.left = (x0 + GAP) + 'px';
    // many tabs: the names need the room more than the icons do
    var tight = false, each = (viewW() - x0 - GAP * 2) / names.length;
    for (var j = 0; j < names.length; j++) if (icons[j] && names[j].length * 18 + 40 > each) tight = true;
    for (var i = 0; i < names.length; i++) {
      var t = document.createElement('div');
      t.className = 'subtab' + (i === active ? ' active' : '');
      t.style.width = (100 / names.length) + '%';
      t.innerHTML = (icons[i] && !tight ? '<span class="sticon">' + iconHtml(icons[i]) + '</span>' : '') + '<span class="stname"></span>';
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
    var row = tabRow(names, icons, entry.members.indexOf(cur), function (i) { return pickTab(entry, entry.members[i]); }, x0);
    if (!es) { $('grid').appendChild(row); return TABROW; }
    // being edited: over the page, below the top bar
    var up = TOP || EDTOP - 4;
    row.style.left = (RAILSIDE === 'left' ? RAIL : 0) + x0 + GAP + 'px';
    row.style.right = (RAILSIDE === 'right' ? RAIL : 0) + 12 + 'px';
    row.style.top = up + 8 + 'px';
    es.rows.appendChild(row);
    return TABROW + up - TOP;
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
      if (es) { esOpen(page, m); return; }
      remember('deck.sec.' + page, m);
      render();
    };
  }

  // Entering a grouped item opens the tab used last there, then switches to the tab for the
  // program used most recently on the PC (when more than one tab drives a program).
  // only: just open it, without looking which program is in use
  function pickEntry(entry, secs, only) {
    return function () {
      var cur = sectionOf(page);
      if (entry.members.indexOf(cur) >= 0) return;
      var last = parseInt(recall(groupKey(entry)), 10);
      var first = entry.members.indexOf(last) >= 0 ? last : entry.members[0];
      if (es) { esOpen(page, first); return; }
      remember('deck.sec.' + page, first);
      render();
      if (only) return;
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

  // What this tablet does when something happens on the PC, set on the notification page (알림 설정)
  // and kept on the tablet: { pop: pop-ups, done: "a window finished", num: counts, mute: { app: 1 } }.
  // Only what is turned off is written down.
  var noticeSet = { off: {}, mute: {} };
  try {
    var savedSet = JSON.parse(recall('deck.notice') || 'null');
    if (savedSet && savedSet.off && savedSet.mute) noticeSet = savedSet;
  } catch (e) { /* unreadable: everything on */ }
  // off.all is the switch over all of them: the ones below keep what was chosen
  function noticeOn(what) { return !noticeSet.off.all && !noticeSet.off[what]; }
  function muted(app) { return noticeSet.mute.hasOwnProperty(app); }

  function setBadge() {
    var b = $('notify-badge');
    if (b) {
      b.textContent = notifyCount > 99 ? '99+' : String(notifyCount);
      b.style.display = notifyCount > 0 && noticeOn('num') ? 'block' : 'none';
    }
    b = $('win-badge');
    if (b) {
      b.textContent = String(winDone.length);
      b.style.display = winDone.length > 0 && noticeOn('done') ? 'block' : 'none';
    }
  }

  // Windows that finished something on the PC (their taskbar button flashed): a count on the
  // "open windows" tab, and a short note the first time each one shows up.
  var winDone = [], winDoneSeen = {};

  function checkWinDone(list) {
    list = list || [];
    var key = '', fresh = null, now = {};
    for (var i = 0; i < list.length; i++) {
      key += list[i].id + ',';
      now[list[i].id] = true;
      if (!winDoneSeen[list[i].id]) fresh = list[i];
    }
    var old = '';
    for (var j = 0; j < winDone.length; j++) old += winDone[j].id + ',';
    winDone = list;
    winDoneSeen = now;
    if (key === old) return;
    setBadge();
    if (fresh && noticeOn('done') && hasWindowsPage()) toast(T('작업이 끝났어요: ') + (fresh.title || fresh.app), true);
  }

  function hasWindowsPage() {
    for (var i = 0; i < deck.pages.length; i++) if (deck.pages[i].tpl === 'windows') return true;
    return false;
  }

  // ------------------------------------------------------------ notification board and sound panels

  // host: the widget it lives in (hostPanel); without one it is the page
  // opt: the widget's settings
  function buildPanel(type, x0, host, opt) {
    var el = document.createElement('div');
    el.className = 'panel ' + type;
    el.style.left = x0 + 'px';
    el.innerHTML = '<div class="phead"><span class="ptitle"></span><div class="pill pbtn"></div></div>' +
      '<div class="scroll"></div>';
    (host || $('grid')).appendChild(el);
    panel = { type: type, el: el, list: el.lastChild, key: '', data: null, touched: 0, dragging: false, compact: false };
    var btn = el.firstChild.lastChild;
    if (type === 'notify') {
      el.firstChild.firstChild.textContent = T('알림');
      btn.textContent = T('모두 지우기');
      onTap(btn, function () { notifyCmd({ cmd: 'clear' }, btn); });
      var set = btn.cloneNode(false), setFor = panel;
      set.textContent = T('알림 설정');
      set.style.marginRight = '10px';
      btn.parentNode.appendChild(set);  // floats to the left of 모두 지우기
      onTap(set, function () {
        setFor.setOpen = !setFor.setOpen;
        set.textContent = setFor.setOpen ? T('설정 닫기') : T('알림 설정');
        setFor.key = '';
        if (setFor.data) showNotify(setFor.data);
        setFor.list.scrollTop = 0;
      });
    } else if (type === 'capture') {
      el.firstChild.firstChild.textContent = T('스크린샷');
      btn.textContent = T('폴더 열기');
      onTap(btn, function () { captureCmd({ cmd: 'folder' }, btn); });
      // the simple look has the three usual ones, large; the rest is a tap away
      var more = btn.cloneNode(false), moreFor = panel;
      moreFor.simple = !!(opt && opt.simple);
      if (moreFor.simple) {
        more.textContent = T('더 보기');
        more.style.marginRight = '10px';
        btn.parentNode.appendChild(more);
        onTap(more, function () {
          moreFor.simple = !moreFor.simple;
          more.textContent = moreFor.simple ? T('더 보기') : T('간단히');
          change.style.display = moreFor.simple ? 'none' : '';
          moreFor.key = '';
          if (moreFor.data) drawCapture(moreFor, moreFor.data);
          moreFor.list.scrollTop = 0;
        });
      }
      // changing the folder sits beside opening it
      var change = btn.cloneNode(false);
      change.textContent = T('폴더 바꾸기');
      change.style.marginRight = '10px';
      if (moreFor.simple) change.style.display = 'none';
      btn.parentNode.appendChild(change);  // floats to the left of 폴더 열기
      onTap(change, function () { captureCmd({ cmd: 'pick-folder' }, change, function () { toast(T('PC에 뜬 창에서 폴더를 고르세요'), true); }); });
    } else {
      el.firstChild.firstChild.textContent = { bookmarks: T('즐겨찾기'), windows: T('윈도우 제어') }[type];
      btn.style.display = 'none';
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
    else if (panel.type === 'bookmarks') showBookmarks(data);
    else if (panel.type === 'windows') showWindows(data);
    else if (panel.type === 'capture') drawCapture(panel, data);
  }

  // A new monitor layout waits to be kept, and the PC puts the old one back after 15 s: ask here,
  // where it can be answered even when the PC's screens went dark.
  var dispAsk = null, dispEnd = 0, dispTimer = null, dispAnswered = 0;
  function askDisplay(left) {
    if (typeof left !== 'number' || Date.now() - dispAnswered < 3000) {
      if (dispAsk) { clearInterval(dispTimer); dispAsk.parentNode.removeChild(dispAsk); dispAsk = null; }
      return;
    }
    dispEnd = Date.now() + left * 1000;
    if (dispAsk) return;
    dispAsk = div('dispask');
    var box = div('da-box'), sub = div('da-sub'), btns = div('da-btns');
    var undo = div('da-btn', T('되돌리기')), keep = div('da-btn da-keep', T('그대로 두기'));
    box.appendChild(div('da-title', T('바뀐 모니터 구성을 그대로 둘까요?')));
    box.appendChild(sub);
    btns.appendChild(undo);
    btns.appendChild(keep);
    box.appendChild(btns);
    dispAsk.appendChild(box);
    document.body.appendChild(dispAsk);
    function answer(cmd) {
      return function () {
        dispAnswered = Date.now();
        askDisplay(null);
        request('POST', '/api/display', { cmd: cmd }, function (st, data) {
          if (st === 200 && data && data.ok) toast(cmd === 'keep' ? T('이 모니터 구성을 그대로 둬요') : T('원래 모니터 구성으로 돌렸어요'), true);
          else toast((data && data.error) || T('PC에 연결할 수 없어요'));
        });
      };
    }
    onTap(undo, answer('undo'));
    onTap(keep, answer('keep'));
    function draw() {
      var s = Math.max(0, Math.ceil((dispEnd - Date.now()) / 1000));
      sub.textContent = T('{n}초 뒤에 원래대로 돌아가요', { n: s });
      if (s <= 0) askDisplay(null);
    }
    draw();
    dispTimer = setInterval(draw, 250);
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

  // The switches on top of the notifications: what pops up on this tablet, and which apps may.
  function noticeRows(all) {
    var box = div('nset'), rest = div('nsrest' + (noticeSet.off.all ? ' rest' : '')), into = box;
    function row(name, note, on, flip) {
      var r = div('nsrow' + (on() ? ' on' : ''));
      r.innerHTML = '<div class="nsw"><i></i></div>';
      r.appendChild(div('nsname', name));
      if (note) r.appendChild(div('nsnote', note));
      onTap(r, function () {
        if (r.parentNode === rest && noticeSet.off.all) { toast(T('알림 전체 끄기가 켜져 있어요')); return; }
        flip();
        (on() ? addClass : removeClass)(r, 'on');
        (noticeSet.off.all ? addClass : removeClass)(rest, 'rest');
        remember('deck.notice', JSON.stringify(noticeSet));
        if (!noticeOn('pop')) hideBanner();
        setBadge();
        applyLights();
      });
      into.appendChild(r);
    }
    function what(key) {
      return [function () { return !noticeSet.off[key]; }, function () { if (noticeSet.off[key]) delete noticeSet.off[key]; else noticeSet.off[key] = 1; }];
    }
    // the one over all the others; they go grey while it is on
    row(T('알림 전체 끄기'), T('팝업, 안내, 빨간 숫자가 모두 안 나와요. 온 알림은 이 페이지에 그대로 쌓여요'),
      function () { return !!noticeSet.off.all; }, function () { if (noticeSet.off.all) delete noticeSet.off.all; else noticeSet.off.all = 1; });
    box.appendChild(rest);
    into = rest;
    var pop = what('pop'), done = what('done'), num = what('num');
    row(T('새 알림 팝업'), T('알림이 오면 화면 가운데에 잠깐 띄워요'), pop[0], pop[1]);
    row(T('작업 끝남 안내'), T('PC에서 뒤에 있던 윈도우가 일을 끝내면 알려줘요'), done[0], done[1]);
    row(T('알림 수 표시'), T('탭과 앱 버튼에 붙는 빨간 숫자'), num[0], num[1]);
    // the apps that sent something lately, and the ones already silenced
    var apps = [], seen = {}, i;
    for (i = 0; i < all.length; i++) if (all[i].app && !seen.hasOwnProperty(all[i].app)) { seen[all[i].app] = 1; apps.push(all[i].app); }
    for (var m in noticeSet.mute) if (muted(m) && !seen.hasOwnProperty(m)) apps.push(m);
    if (apps.length) rest.appendChild(div('nshead', T('팝업을 띄울 앱')));
    for (i = 0; i < apps.length; i++) {
      (function (app) {
        row(app, '', function () { return !muted(app); }, function () { if (muted(app)) delete noticeSet.mute[app]; else noticeSet.mute[app] = 1; });
      }(apps[i]));
    }
    return box;
  }

  function showNotify(data) {
    panel.data = data;
    var all = data.items || [], items = [];
    for (var j = 0; j < all.length; j++) if (!dismissing[all[j].id]) items.push(all[j]);  // already closed here
    var key = (data.error || '') + Math.floor((data.now || 0) / 60);
    for (var k = 0; k < items.length; k++) key += '|' + items[k].id;
    if (key === panel.key) return;
    panel.key = key;
    panel.el.firstChild.firstChild.textContent = items.length ? T('알림 {n}개', { n: items.length }) : T('알림');
    var list = panel.list;
    list.innerHTML = '';
    if (panel.setOpen) list.appendChild(noticeRows(all));
    else if (noticeSet.off.all) list.appendChild(div('nsoff', T('알림을 모두 꺼 뒀어요. 알림 설정에서 다시 켤 수 있어요')));
    if (data.error) { list.appendChild(div('pempty', data.error)); return; }
    if (!items.length) { list.appendChild(div('pempty', T('새 알림이 없어요'))); return; }
    for (var i = 0; i < items.length; i++) {
      var n = items[i], card = div('ncard');
      // which app sent it: its own icon, or its first letter when Windows has none
      var ic = div('nicon');
      if (n.icon) { ic.className = 'nicon img'; ic.style.backgroundImage = 'url("' + withKey('/api/notify/icon?id=' + n.icon) + '")'; }
      else ic.textContent = (n.app || '?').charAt(0).toUpperCase();
      card.appendChild(ic);
      card.appendChild(div('napp', n.app + ' · ' + ago((data.now || 0) - n.time)));
      if (n.title) card.appendChild(div('ntitle', n.title));
      if (n.body) card.appendChild(div('nbody', n.body));
      // what a tap does, said on a button: open the app on the PC, or close the notification
      var open = div('nopen', T('열기')), x = div('nx', T('닫기'));
      card.appendChild(open);
      card.appendChild(x);
      onTap(open, openFn(n.id, open));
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
    if (!noticeOn('pop') || muted(n.app)) return;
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
    bm = { items: d.items || [], browsers: keys, browser: seen[saved] ? saved : keys[0], query: '', folder: null };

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
    drawBookmarks();
  }

  function pickBrowser(name) {
    return function () {
      bm.browser = name;
      bm.folder = null;
      try { localStorage.setItem('deck.bm.browser', name); } catch (e) { /* private mode */ }
      drawBookmarks();
    };
  }

  // The bookmarks as a tree of folders: the bookmark bar, other and mobile bookmarks.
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
    var letter = (b.name || b.host || '?').charAt(0).toUpperCase();
    if (b.icon) {
      var img = document.createElement('img');
      img.className = 'bmfav';
      // an icon the browser can't draw becomes the letter, not a broken-image mark
      var swap = function () {
        if (img.parentNode) img.parentNode.replaceChild(div('bmfav none', letter), img);
      };
      img.onerror = swap;
      img.onload = function () { if (!img.naturalWidth) swap(); };
      img.src = withKey('/api/favicon?id=' + b.id);
      return img;
    }
    return div('bmfav none', letter);
  }

  function bmRow(depth, chev, icon, name, sub) {
    var r = div('bmrow');
    r.style.paddingLeft = (12 + depth * 26) + 'px';
    r.appendChild(icon);
    r.appendChild(div('bmname', name));
    if (sub) r.appendChild(div('bmsub', sub));
    return r;
  }

  function linkRow(b, depth, sub) {
    // the address beside a name only when it says something the name doesn't (claude.ai · claude.ai says it twice)
    if (sub && String(b.name || '').toLowerCase().replace(/^www\./, '') === String(sub).toLowerCase().replace(/^www\./, '')) sub = '';
    var r = bmRow(depth, '', favIcon(b), b.name, sub);
    onTap(r, openBookmark(b.id, r));
    return r;
  }

  function drawBookmarks() {
    var chips = panel.el.firstChild.firstChild.childNodes, i, b;
    if (bm.browsers.length > 1) {
      for (i = 0; i < chips.length; i++) chips[i].className = 'bchip' + (bm.browsers[i] === bm.browser ? ' on' : '');
    }
    var list = panel.list;
    list.style.display = '';
    list.innerHTML = '';
    list.style.top = '';
    var mine = [];
    for (i = 0; i < bm.items.length; i++) if (bm.items[i].browser === bm.browser) mine.push(bm.items[i]);
    if (!mine.length) { list.appendChild(div('pempty', T('이 브라우저에는 즐겨찾기가 없어요'))); return; }
    // explorer: folders on the left, sites on the right; while searching, the matches as a list
    var q = bm.query.replace(/^\s+|\s+$/g, '').toLowerCase();
    if (!q) { list.style.display = 'none'; drawExplorer(bmTree(mine), mine); return; }
    if ($('bm-x')) $('bm-x').parentNode.removeChild($('bm-x'));
    var found = 0;
    for (i = 0; i < mine.length && found < 80; i++) {
      b = mine[i];
      if ((b.name + ' ' + b.host).toLowerCase().indexOf(q) < 0) continue;
      list.appendChild(linkRow(b, 0, b.path || b.host));
      found++;
    }
    if (!found) list.appendChild(div('pempty', T('찾는 즐겨찾기가 없어요')));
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

  // Which folders of the explorer's tree are unfolded (kept while the app is open). Only the
  // bookmark bar is at first; the rest unfold when tapped.
  var bmUnfold = { r0: true };

  function bmFolders(roots, mine) {
    var out = [], freq = bmFreq(), often = [], i;
    for (i = 0; i < mine.length; i++) if (freq[bmKey(mine[i])]) often.push(mine[i]);
    often.sort(function (a, b) { return freq[bmKey(b)] - freq[bmKey(a)]; });
    if (often.length) out.push({ key: 'often', name: T('자주 연 것'), icon: 'star', depth: 0, node: { kids: often.slice(0, 40), n: Math.min(often.length, 40) } });
    function walk(node, depth, key) {
      for (var j = 0; j < node.kids.length; j++) {
        var k = node.kids[j];
        if (!k.kids) continue;
        out.push({ key: key + '/' + k.name, name: k.name, icon: 'folder', depth: depth, node: k, parent: key, subs: hasSubs(k) });
        walk(k, depth + 1, key + '/' + k.name);
      }
    }
    for (i = 0; i < roots.length; i++) {
      if (!roots[i].n) continue;
      out.push({ key: 'r' + i, name: roots[i].name, icon: i ? 'folder' : 'bookmark', depth: 0, node: roots[i], root: true, subs: hasSubs(roots[i]) });
      walk(roots[i], 1, 'r' + i);
    }
    return out;
  }

  function hasSubs(node) {
    for (var i = 0; i < node.kids.length; i++) if (node.kids[i].kids) return true;
    return false;
  }

  // shown when every folder above it is unfolded ("r0/a/b" sits under "r0" and "r0/a")
  function treeShown(f) {
    if (!f.parent) return true;
    var p = f.parent.split('/');
    for (var i = 1; i <= p.length; i++) if (!bmUnfold[p.slice(0, i).join('/')]) return false;
    return true;
  }

  // Tapping a folder opens it on the right and unfolds it; tapping the open one again folds it.
  function tapFolder(f) {
    return function () {
      if (bm.folder === f.key) { if (f.subs) bmUnfold[f.key] = !bmUnfold[f.key]; drawBookmarks(); return; }
      if (f.subs) bmUnfold[f.key] = true;
      pickFolder(f.key)();
    };
  }

  function drawExplorer(roots, mine) {
    var folders = bmFolders(roots, mine), cur = null, i;
    for (i = 0; i < folders.length; i++) if (folders[i].key === bm.folder) cur = folders[i];
    if (!cur) { cur = folders[0]; bm.folder = cur.key; }
    // the folder on the right is always visible in the tree
    var up = cur.key.split('/');
    for (i = 1; i < up.length; i++) bmUnfold[up.slice(0, i).join('/')] = true;
    var old = $('bm-x'), lx = old ? old.firstChild.scrollTop : 0;
    if (old) old.parentNode.removeChild(old);
    var x = div('bmx');
    x.id = 'bm-x';
    var left = div('bmx-left scroll'), right = div('bmx-right scroll');
    for (i = 0; i < folders.length; i++) {
      var f = folders[i];
      if (!treeShown(f)) continue;
      var r = div('bmx-f' + (f === cur ? ' on' : '') + (f.root ? ' root' : ''));
      r.style.paddingLeft = (8 + f.depth * 18) + 'px';
      r.appendChild(div('bmx-ch', f.subs ? (bmUnfold[f.key] ? '▾' : '▸') : ''));
      var ic = div('bmfav fold');
      ic.innerHTML = window.deckIconSvg ? window.deckIconSvg(f.icon) : '';
      r.appendChild(ic);
      r.appendChild(div('bmx-fn', f.name));
      left.appendChild(r);
      onTap(r, tapFolder(f));
    }
    // the folder's sites only: its folders are in the tree on the left (unfolded by now)
    var node = cur.node;
    for (i = 0; i < node.kids.length; i++) {
      if (node.kids[i].kids) continue;
      right.appendChild(linkRow(node.kids[i], 0, cur.key === 'often' ? (node.kids[i].path || node.kids[i].host) : node.kids[i].host));
    }
    if (!right.firstChild) right.appendChild(div('pempty', cur.subs ? T('여기엔 폴더만 있어요. 왼쪽에서 폴더를 고르세요') : T('빈 폴더예요')));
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

  // ---- open windows, as a list: tap a window and its actions open under it (bring it to the
  // front, arrange it, minimize, close); tap it again to fold them. One is open at a time.
  // Redrawn only when the list changes, so a tap is never lost to a redraw (the open one stays open).
  var winOpen = null, winPos = null;

  function showWindows(d) {
    if (!d || !d.ok) return;
    var key = JSON.stringify(d.windows);
    if (panel.key === key && !panel.forced) return;
    panel.key = key;
    panel.forced = false;
    var list = panel.list;
    list.innerHTML = '';
    if (!d.windows.length) { list.appendChild(div('pempty', T('열린 윈도우가 없어요'))); return; }
    var found = false;
    for (var i = 0; i < d.windows.length; i++) {
      list.appendChild(winItem(d.windows[i], d));
      if (d.windows[i].id === winOpen) found = true;
    }
    if (!found) winOpen = null;
  }

  // d: the list's answer (whether windows can be arranged, how many monitors)
  function winItem(w, d) {
    var item = div('witem' + (w.id === winOpen ? ' open' : '')), row = div('wrow' + (w.front ? ' front' : '') + (w.done ? ' done' : ''));
    item.id = 'wi-' + w.id;
    var ic = div('wico');
    ic.innerHTML = iconHtml(w.icon || 'window');
    row.appendChild(ic);
    row.appendChild(div('wtitle', w.title));
    var app = w.app.replace(/\.exe$/i, '');
    row.appendChild(div('wapp', app + (w.done ? ' · ' + T('끝났어요') : w.front ? ' · ' + T('지금 앞') : w.min ? ' · ' + T('최소화됨') : '')));
    row.appendChild(div('wchev'));
    item.appendChild(row);
    var acts = div('wacts'), btns = [['focus', T('앞으로'), ' wmain']];
    if (d.arrange) btns.push(['pos', T('위치 바꾸기'), ' wposbtn']);
    btns.push(['minimize', T('최소화')], ['close', T('윈도우 닫기'), ' wclose']);
    for (var i = 0; i < btns.length; i++) {
      var bt = div('wbtn' + (btns[i][2] || ''), btns[i][1]);
      acts.appendChild(bt);
      onTap(bt, btns[i][0] === 'pos' ? winPosToggle(w.id, item) : winCmd(w.id, btns[i][0], bt));
    }
    item.appendChild(acts);
    // where to put it, as pictures of a screen: left half, middle, right half, whole screen, the other monitor
    if (d.arrange) {
      var spots = [['left', T('왼쪽 반')], ['center', T('가운데')], ['right', T('오른쪽 반')], ['maximize', T('최대화')]];
      if (d.monitors > 1) spots.push(['next-monitor', T('다른 모니터')]);
      var pos = div('wposrow');
      for (var j = 0; j < spots.length; j++) {
        var sp = div('wspot');
        sp.title = spots[j][1];
        sp.innerHTML = spots[j][0] === 'next-monitor'
          ? '<div class="scr s1"></div><div class="arr"></div><div class="scr s2"><div class="area a-f"></div></div>'
          : '<div class="scr"><div class="area a-' + spots[j][0] + '"></div></div>';
        pos.appendChild(sp);
        onTap(sp, winCmd(w.id, spots[j][0], sp));
      }
      item.appendChild(pos);
      if (w.id === winOpen && w.id === winPos) addClass(item, 'pos');
    }
    onTap(row, function () {
      var was = winOpen;
      winFold();
      if (was !== w.id) { winOpen = w.id; addClass(item, 'open'); }
    });
    return item;
  }

  function winFold() {
    var el = winOpen !== null && $('wi-' + winOpen);
    if (el) { removeClass(el, 'open'); removeClass(el, 'pos'); }
    winOpen = null;
    winPos = null;
  }

  // "Move": shows or hides the pictures of where the window can go
  function winPosToggle(id, item) {
    return function () {
      if (winPos === id) { winPos = null; removeClass(item, 'pos'); }
      else { winPos = id; addClass(item, 'pos'); }
    };
  }

  function winCmd(id, cmd, el) {
    return function () {
      request('POST', '/api/windows', { id: id, cmd: cmd }, function (st, data) {
        var ok = st === 200 && data && data.ok;
        flash(el, ok);
        if (!ok) toast((data && data.error) || T('PC에 연결할 수 없어요'));
        if (panel && panel.type === 'windows' && data && data.windows) { panel.forced = true; showWindows(data); }
      });
    };
  }


  // ---- timer and stopwatch. Both run on the tablet by the clock (Date.now), kept in localStorage,
  // so they go on while another page is open and survive a reload. When the timer ends, the whole
  // screen says so (and beeps) whatever page is up, until it is tapped.
  var TM_PRESETS = [1, 3, 5, 10, 15, 25, 30, 60];
  var tm = { dur: 300000, end: 0, left: 0 };        // end: running until then; left: paused with this much
  var sw = { start: 0, acc: 0, laps: [] };            // start: running since then; acc: time before that
  // Pomodoro: focus and rest in turn, a long rest after every fourth focus. tm.pomo = {n: which focus
  // (from 1), rest: resting}; the next part starts when the ring is tapped away (tm.wait: not yet).
  var POMO = { focus: 25, rest: 5, big: 15, every: 4 };
  var tmEls = null, ringing = '', ringTimer = null, audio = null;

  (function () {
    try {
      var a = JSON.parse(localStorage.getItem('deck.timer') || 'null');
      if (a && typeof a.dur === 'number') tm = a;
      var b = JSON.parse(localStorage.getItem('deck.stopwatch') || 'null');
      if (b && typeof b.acc === 'number') sw = b;
    } catch (e) { /* private mode or bad data: start fresh */ }
  })();

  function tmSave() { remember('deck.timer', JSON.stringify(tm)); remember('deck.stopwatch', JSON.stringify(sw)); }

  function tmLeft() { return tm.end ? Math.max(0, tm.end - Date.now()) : tm.left || tm.dur; }
  function swTime() { return sw.acc + (sw.start ? Date.now() - sw.start : 0); }

  function clockText(ms, tenths) {
    var s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, t = h ? h + ':' + pad(m) + ':' + pad(s % 60) : pad(m) + ':' + pad(s % 60);
    return tenths ? t + '.' + Math.floor(ms % 1000 / 100) : t;
  }

  // a countdown shows whole seconds rounded up, so it reads 00:01 until the very end
  function countText(ms) { return clockText(Math.ceil(ms / 1000) * 1000, false); }

  function minsText(m) { return m >= 60 ? (m / 60) + T('시간') : m + T('분'); }

  // iOS only lets a page make sound after a touch: the first tap on the timer opens the audio
  function audioUnlock() {
    if (audio) return;
    var C = window.AudioContext || window.webkitAudioContext;
    if (!C) return;
    try {
      audio = new C();
      var b = audio.createBuffer(1, 1, 22050), s = audio.createBufferSource();
      s.buffer = b;
      s.connect(audio.destination);
      (s.start || s.noteOn).call(s, 0);
    } catch (e) { audio = null; }
  }

  function beep() {
    if (!audio) return;
    try {
      for (var i = 0; i < 3; i++) {
        var o = audio.createOscillator(), g = audio.createGain(), t0 = audio.currentTime + i * 0.22;
        o.frequency.value = 880;
        g.gain.value = 0.35;
        o.connect(g);
        g.connect(audio.destination);
        (o.start || o.noteOn).call(o, t0);
        (o.stop || o.noteOff).call(o, t0 + 0.14);
      }
    } catch (e) { /* no sound then; the screen still says it */ }
  }

  function tmStart(ms) {
    audioUnlock();
    tm.wait = false;
    if (ms) { tm.dur = ms; tm.pomo = null; }
    tm.end = Date.now() + (ms || tm.left || tm.dur);
    tm.left = 0;
    tmSave();
    tmDraw();
  }

  function tmPause() { tm.left = tmLeft(); tm.end = 0; tmSave(); tmDraw(); }
  function tmReset() {
    if (tm.pomo) tm.dur = tm.was || tm.dur;  // the length from before the pomodoro
    tm.end = 0;
    tm.left = 0;
    tm.wait = false;
    tm.pomo = null;
    tmSave(); tmDraw(); }

  function pomoStart() {
    if (!tm.pomo) tm.was = tm.dur;
    tm.pomo = { n: 1, rest: false };
    tm.dur = POMO.focus * 60000;
    tm.left = 0;
    tmStart(0);
  }

  // a part is over: set up the next one and say so; it starts when the ring is tapped away
  function pomoNext() {
    var p = tm.pomo, m;
    if (p.rest) { p.rest = false; p.n++; m = POMO.focus; }
    else { p.rest = true; m = p.n % POMO.every ? POMO.rest : POMO.big; }
    tm.dur = m * 60000;
    tm.wait = true;
    tmSave();
    pomoCall();
  }

  function pomoCall() {
    var p = tm.pomo, m = Math.round(tm.dur / 60000);
    ring(p.rest ? T('{n}번째 집중 끝! 누르면 {m}분 쉬어요', { n: p.n, m: m }) : T('휴식 끝! 누르면 {m}분 집중해요', { m: m }), p.rest ? T('휴식') : T('집중'), false);
  }

  function tmName() {
    if (!tm.pomo) return T('타이머');
    return tm.pomo.rest ? T('휴식') : T('집중 {n}', { n: tm.pomo.n });
  }

  function tmAdd(ms) {
    audioUnlock();
    if (tm.end) tm.end += ms;
    else if (tm.left) tm.left += ms;
    else tm.dur += ms;
    tmSave();
    tmDraw();
  }

  function swToggle() {
    if (sw.start) { sw.acc += Date.now() - sw.start; sw.start = 0; } else sw.start = Date.now();
    tmSave();
    tmDraw();
  }

  function swLapOrReset() {
    if (sw.start) {
      sw.laps.unshift(swTime());
      if (sw.laps.length > 99) sw.laps.pop();
    } else {
      sw.acc = 0;
      sw.laps = [];
    }
    tmSave();
    tmDraw(true);
  }

  // Runs twice a second whatever page is up: rings the timer when it is due.
  function tmCheck() {
    if (tm.wait && tm.pomo && !ringing) pomoCall();  // the page was reloaded while it rang
    if (tm.end && Date.now() >= tm.end && !ringing) {
      tm.end = 0;
      tm.left = 0;
      if (tm.pomo) pomoNext();
      else {
        tmSave();
        ring(T('{d} 타이머', { d: minsText(Math.round(tm.dur / 60000)) }), '00:00', false);
      }
    }
    alarmCheck();
    if (tmEls) tmDraw();
    drawWidgets('timer');
    if (nightOn) setText('n-timer', tm.end ? tmName() + ' ' + countText(tmLeft()) : '');
  }

  // The whole-screen call for the timer and the alarm. snooze: offer "again in 5 minutes".
  function ring(title, sub, snooze) {
    clearInterval(ringTimer);  // an alarm takes over from a timer still ringing
    ringing = snooze ? 'alarm' : 'timer';
    lastActivity = Date.now();
    hideAlarmPanel();
    if (nightOn) tick();  // wake the idle screen
    var el = $('ring');
    $('r-title').textContent = title;
    $('r-sub').textContent = sub;
    $('r-snooze').style.display = snooze ? 'inline-block' : 'none';
    $('r-ok').textContent = snooze ? T('중단') : T('확인');
    el.style.display = 'block';
    var n = 0;
    beep();
    ringTimer = setInterval(function () {
      el.className = ++n % 2 ? 'on' : '';
      if (n % 2 === 0 && n < 120) beep();  // a minute of beeps, then only the light
    }, 500);
  }

  function ringStop() {
    var was = ringing;
    ringing = '';
    clearInterval(ringTimer);
    $('ring').style.display = 'none';
    $('ring').className = '';
    if (was === 'timer' && tm.wait) tmStart(0);
    if (tmEls) tmDraw();
  }

  // ---- alarm. Set on the tablet from the idle screen and kept there (localStorage), so it rings
  // with the PC off too, as long as this page stays open and the iPad's screen does not lock.
  // Every day at the time while it is on; "5 minutes again" puts it off once.
  var alarm = { on: false, time: '07:00', snooze: 0, last: '' };
  (function () {
    try {
      var a = JSON.parse(localStorage.getItem('deck.alarm') || 'null');
      if (a && typeof a.time === 'string') alarm = a;
    } catch (e) { /* start with none */ }
  })();
  function alarmSave() { remember('deck.alarm', JSON.stringify(alarm)); drawAlarm(); }

  function alarmCheck() {
    if (ringing === 'alarm') return;
    var now = new Date(), hm = pad(now.getHours()) + ':' + pad(now.getMinutes()), key = now.toDateString() + ' ' + alarm.time;
    if (alarm.on && hm === alarm.time && alarm.last !== key) {
      alarm.last = key;
      alarm.snooze = 0;
      alarmRing();
    } else if (alarm.snooze && Date.now() >= alarm.snooze) {
      alarm.snooze = 0;
      alarmRing();
    }
  }

  // a pomodoro nobody answered stops waiting: it would ring again right after the alarm
  function alarmRing() {
    if (tm.wait) { tm.wait = false; tmSave(); }
    alarmSave();
    ring(T('알람'), alarm.time, true);
  }

  // a small alarm clock (two bells, a face with hands, feet)
  var ALARM_SVG = '<svg viewBox="0 0 24 24"><path d="M5 13a7 7 0 1 0 14 0a7 7 0 1 0-14 0M12 9.5V13l2.5 1.5M3.5 6.5l3-3M20.5 6.5l-3-3M7.5 19l-2 2.5M16.5 19l2 2.5"/></svg>';

  function drawAlarm() {
    var el = $('n-alarm');
    el.className = alarm.on || alarm.snooze ? 'on' : '';
    // what is set (and how long until it rings), then the button that opens the alarm settings
    var st;
    if (alarm.snooze) st = T('{t}에 다시 울려요', { t: pad(new Date(alarm.snooze).getHours()) + ':' + pad(new Date(alarm.snooze).getMinutes()) });
    else if (alarm.on) st = alarm.time + '  ·  ' + untilText(alarm.time);
    else st = T('알람 꺼짐');
    var html = '<span class="na-st">' + ALARM_SVG + esc(st) + '</span><span class="na-btn">' + esc(T('알람 설정')) + '</span>';
    if (el.innerHTML !== html) el.innerHTML = html;
    if ($('n-apanel').style.display !== 'block') return;
    var p = alarm.time.split(':');
    setText('ap-h', p[0]);
    setText('ap-m', p[1]);
    $('ap-on').className = alarm.on ? 'on' : '';
    $('ap-note').textContent = alarm.on ? T('매일 {t}에 울려요 ({u}). PC가 꺼져도 울리니 이 화면을 켜 둔 채로 두세요.', { t: alarm.time, u: untilText(alarm.time) })
      : T('켜면 매일 이 시간에 울려요.');
  }

  // "in 7 h 45 min" until the next hh:mm
  function untilText(hm) {
    var p = hm.split(':'), now = new Date(), m = (parseInt(p[0], 10) * 60 + parseInt(p[1], 10) - now.getHours() * 60 - now.getMinutes() + 1440) % 1440 || 1440;
    var h = Math.floor(m / 60);
    return h ? T('{h}시간 {m}분 뒤', { h: h, m: m % 60 }) : T('{m}분 뒤', { m: m });
  }

  function alarmShift(dh, dm) {
    var p = alarm.time.split(':'), t = (parseInt(p[0], 10) * 60 + parseInt(p[1], 10) + dh * 60 + dm + 1440) % 1440;
    if (dm) t = Math.round(t / 5) * 5 % 1440;  // minutes go in fives
    alarm.time = pad(Math.floor(t / 60)) + ':' + pad(t % 60);
    alarm.on = true;
    alarm.snooze = 0;
    alarm.last = '';
    audioUnlock();
    alarmSave();
  }

  function showAlarmPanel() { audioUnlock(); $('n-apanel').style.display = 'block'; drawAlarm(); }
  function hideAlarmPanel() { $('n-apanel').style.display = 'none'; }

  function alarmUi(t) {
    for (var n = t; n && n !== document; n = n.parentNode) if (n.id === 'n-alarm' || n.id === 'n-apanel') return true;
    return false;
  }

  function buildTimer(host) {
    var el = div('panel timer');
    (host || $('grid')).appendChild(el);
    panel = { type: 'timer', el: el };
    var wide = el.offsetWidth >= 680;
    if (wide) addClass(el, 'wide');

    var a = div('tmcard tmt'), b = div('tmcard tms');
    var name = div('tmlabel');
    a.appendChild(name);
    var tt = div('tmtime');
    a.appendChild(tt);
    var chips = div('tmchips');
    for (var i = 0; i < TM_PRESETS.length; i++) {
      var c = div('tmchip', minsText(TM_PRESETS[i]));
      onTap(c, (function (m) { return function () { tmStart(m * 60000); }; })(TM_PRESETS[i]));
      chips.appendChild(c);
    }
    var pomo = div('tmchip pomo', T('뽀모도로 · {f}분 집중, {r}분 휴식', { f: POMO.focus, r: POMO.rest }));
    onTap(pomo, pomoStart);
    chips.appendChild(pomo);
    a.appendChild(chips);
    var go = div('tmbtn main'), plus = div('tmbtn plus', T('+1분')), reset = div('tmbtn', T('초기화'));
    onTap(go, function () { if (tm.end) tmPause(); else tmStart(0); });
    onTap(plus, function () { tmAdd(60000); });
    onTap(reset, tmReset);
    var row = div('tmrow');
    row.appendChild(go);
    row.appendChild(plus);
    row.appendChild(reset);
    a.appendChild(row);

    b.appendChild(div('tmlabel', T('스톱워치')));
    var st = div('tmtime');
    b.appendChild(st);
    var laps = div('tmlaps scroll');
    b.appendChild(laps);
    var sgo = div('tmbtn main'), lap = div('tmbtn');
    onTap(sgo, swToggle);
    onTap(lap, swLapOrReset);
    var row2 = div('tmrow two');
    row2.appendChild(sgo);
    row2.appendChild(lap);
    b.appendChild(row2);

    el.appendChild(a);
    el.appendChild(b);
    // a phone's cards are too short for full-size chips above the buttons
    if (a.offsetHeight < (wide ? 480 : 430)) addClass(el, 'tight');
    // shorter still: the timer keeps the 262px it needs, the stopwatch takes the rest, the page scrolls if it must
    var H = el.offsetHeight, need = wide ? 302 : 462;
    if (a.offsetHeight < 262) {
      a.style.height = '262px';
      a.style.bottom = 'auto';
      b.style.bottom = 'auto';
      b.style.top = wide ? '20px' : '292px';
      b.style.height = (wide ? 262 : Math.max(150, H - 312)) + 'px';
      if (H < need) {
        addClass(el, 'scroll');
        el.style.overflowY = 'auto';
        el.style.webkitOverflowScrolling = 'touch';
      }
    }
    tmEls = { name: name, pomo: pomo, tt: tt, go: go, st: st, sgo: sgo, lap: lap, laps: laps, card: a };
    tmDraw(true);
  }

  var tmLapKey = '';

  function tmDraw(force) {
    var e = tmEls;
    if (!e || !panel || panel.type !== 'timer') { tmEls = null; return; }
    var left = tmLeft();
    setTextEl(e.tt, countText(left));
    setTextEl(e.name, tm.pomo ? T('뽀모도로') + ' · ' + tmName() : tmName());
    (tm.pomo ? addClass : removeClass)(e.pomo, 'on');
    setTextEl(e.go, tm.end ? T('일시정지') : tm.left ? T('계속') : T('시작'));
    e.card.className = 'tmcard tmt' + (tm.end ? ' run' : tm.left ? ' paused' : '');
    setTextEl(e.st, clockText(swTime(), true));
    setTextEl(e.sgo, sw.start ? T('정지') : sw.acc ? T('계속') : T('시작'));
    setTextEl(e.lap, sw.start ? T('랩') : T('초기화'));
    var key = sw.laps.join(',');
    if (force || key !== tmLapKey) {
      tmLapKey = key;
      e.laps.innerHTML = '';
      for (var i = 0; i < sw.laps.length; i++) {
        var r = div('tmlap'), n = sw.laps.length - i, d = sw.laps[i] - (sw.laps[i + 1] || 0);
        r.appendChild(div('tln', T('랩') + ' ' + n));
        r.appendChild(div('tlt', clockText(sw.laps[i], true)));
        r.appendChild(div('tld', '+' + clockText(d, true)));
        e.laps.appendChild(r);
      }
    }
  }

  function setTextEl(el, t) { if (el.textContent !== t) el.textContent = t; }


  // ---- remote: a touchpad and keyboard for the PC. One finger moves the pointer (faster moves go
  // further), a tap clicks, two fingers scroll, a two-finger tap right-clicks. Moves are added up
  // and sent one request at a time, so a slow network sends fewer, bigger steps instead of a queue.
  var RM_KEYS = [['Esc', 'esc'], ['Tab', 'tab'], ['⌫', 'backspace'], ['Enter', 'enter'],
    ['←︎', 'left'], ['↑︎', 'up'], ['↓︎', 'down'], ['→︎', 'right'],
    ['copy', 'ctrl+c'], ['paste', 'ctrl+v'], ['undo', 'ctrl+z'], ['all', 'ctrl+a'],
    ['Alt+Tab', 'alt+tab'], ['Win', 'win'], LANG === 'ko' || LANG === 'en' ? ['lang', 'hangul'] : ['Del', 'delete'], ['Space', 'space']];
  var rm = null;

  // The memo page: text written on the tablet (kept on the tablet, so it stays with the PC off)
  // goes to the PC's clipboard or is typed into the window in front; what the PC copied comes back.
  function buildMemo(host) {
    var el = div('panel memo');
    (host || $('grid')).appendChild(el);
    panel = { type: 'memo', el: el };
    var W = el.offsetWidth, H = el.offsetHeight, g = 20, rowH = 64;
    var row = div('mrow');
    var text = document.createElement('textarea');
    text.className = 'mtext scroll';
    text.setAttribute('placeholder', T('여기에 쓰고 위 버튼으로 PC에 보내요'));
    try { text.value = localStorage.getItem('deck.memo') || ''; } catch (e) { /* private mode */ }
    text.addEventListener('input', function () { try { localStorage.setItem('deck.memo', text.value); } catch (e) { /* full */ } }, false);
    place(row, g, g, W - 2 * g, rowH);
    place(text, g, 2 * g + rowH, W - 2 * g, H - 3 * g - rowH);
    el.appendChild(row);
    el.appendChild(text);
    var send = function (cmd, done) {
      return function () {
        request('POST', '/api/clip', { cmd: cmd, text: text.value }, function (st, data) {
          if (st === 200 && data && data.ok) done(data);
          else toast((data && data.error) || T('PC에 연결할 수 없어요'));
        });
      };
    };
    var pill = function (label, fn) { var p = div('pill', label); onTap(p, fn); row.appendChild(p); return p; };
    pill(T('PC로 복사'), send('copy', function () { toast(T('PC 클립보드에 넣었어요. Ctrl+V로 붙여 넣어요'), true); }));
    pill(W < 480 ? T('바로 입력') : T('PC에 바로 입력'), send('type', function () { toast(T('PC에서 지금 쓰는 칸에 입력했어요'), true); }));
    pill(W < 480 ? T('가져오기') : T('PC에서 가져오기'), send('get', function (d) {
      if (!d.text) { toast(T('PC 클립보드에 글자가 없어요')); return; }
      text.value = d.text;
      try { localStorage.setItem('deck.memo', text.value); } catch (e) { /* full */ }
    }));
    pill(T('지우기'), function () {
      if (!text.value) return;
      if (!confirmEl || confirmEl !== row) { clearConfirm(); confirmEl = row; toast(T('한 번 더 누르면 지워요')); confirmTimer = setTimeout(clearConfirm, 3000); return; }
      clearConfirm();
      text.value = '';
      try { localStorage.removeItem('deck.memo'); } catch (e) { /* private mode */ }
    });
  }


  // What the page sends to the PC goes through one line (rm), new with every page drawn.
  function rmReady() {
    if (!rm) rm = { busy: false, mx: 0, my: 0, sx: 0, sy: 0, queue: [], drag: false, hold: {}, warned: false };
    return rm;
  }
  function clickBtns(row) {
    // the left button is held while the finger stays on it (move with another finger on the pad);
    // a short press is a click
    var lb = div('rbtn', T('왼쪽 클릭')), rb = div('rbtn', T('오른쪽 클릭'));
    var lbDown = function (e) { if (e) e.preventDefault(); addClass(lb, 'on'); rmHold('btn', true); };
    var lbUp = function (e) { if (e) e.preventDefault(); lastTouch = Date.now(); removeClass(lb, 'on'); rmHold('btn', false); };
    lb.addEventListener('touchstart', lbDown, false);
    lb.addEventListener('touchend', lbUp, false);
    lb.addEventListener('touchcancel', lbUp, false);
    lb.addEventListener('mousedown', function () { if (Date.now() - lastTouch > 800) lbDown(); }, false);
    lb.addEventListener('mouseup', function () { if (Date.now() - lastTouch > 800) lbUp(); }, false);
    onTap(rb, function () { rmSend({ click: 'right' }); });
    row.appendChild(lb);
    row.appendChild(rb);
  }
  function typeBox(kb) {
    var mine = rmReady();
    var form = document.createElement('form'), input = document.createElement('input'), send = div('rsend', 'Enter');
    form.className = 'rform';
    input.className = 'rtext';
    input.setAttribute('placeholder', T('눌러서 키보드 열기'));
    input.setAttribute('autocomplete', 'off');
    input.setAttribute('autocorrect', 'off');
    input.setAttribute('autocapitalize', 'off');
    // Typing goes to the PC as it happens: every change to the box is sent as "delete what changed,
    // type the new end". That also follows Hangul being put together (ㅎ -> 하 -> 한 is one letter
    // replaced each time).
    var sent = '';
    var sync = function () {
      var v = input.value, p = 0;
      if (v === sent) return;
      while (p < v.length && p < sent.length && v.charAt(p) === sent.charAt(p)) p++;
      var body = {};
      if (sent.length > p) body.back = sent.length - p;
      if (v.length > p) body.text = v.slice(p);
      sent = v;
      rmSend(body);
    };
    var sendText = function () {
      sync();
      rmSend({ keys: 'enter' });
      input.value = '';
      sent = '';
    };
    var events = ['input', 'keyup', 'compositionend', 'change'];
    for (var ev = 0; ev < events.length; ev++) input.addEventListener(events[ev], sync, false);
    // backspace on an empty box still deletes on the PC
    input.addEventListener('keydown', function (e) {
      if ((e.keyCode === 8 || e.key === 'Backspace') && !input.value) rmSend({ back: 1 });
    }, false);
    // some keyboards change the box without telling (Hangul being composed): look now and then
    var poll = setInterval(function () {
      if (rm !== mine || !document.body.contains(input)) { clearInterval(poll); return; }
      if (document.activeElement === input) sync();
    }, 250);
    form.onsubmit = function (e) { e.preventDefault(); sendText(); return false; };
    onTap(send, sendText);
    form.appendChild(input);
    form.appendChild(send);
    kb.appendChild(form);
  }
  function remoteKey(def) {
    var names = { copy: T('복사'), paste: T('붙여넣기'), undo: L('되돌리기', 'Undo '), all: L('전체 선택', 'Select all '), lang: T('한/영') };  // with a space: short words for a small key (i18n-de.js...)
    var k = div('rkey', names[def[0]] || def[0]);
    onTap(k, function () { rmSend({ keys: def[1] }); });
    return k;
  }

  function place(el, x, y, w, h) {
    el.style.left = x + 'px';
    el.style.top = y + 'px';
    el.style.width = w + 'px';
    el.style.height = h + 'px';
  }

  // The PC's left button is down while the on-screen button is held or the pad is dragging
  // (tap, then touch again and move: like a laptop touchpad); up when neither is.
  function rmHold(who, on) {
    if (!rm) return;
    rm.hold[who] = on;
    var want = !!(rm.hold.btn || rm.hold.pad);
    if (want === rm.drag) return;
    rm.drag = want;
    rmSend(want ? { down: 'left' } : { up: 'left' });
  }

  function padTouch(pad) {
    var lx = 0, ly = 0, t0 = 0, moved = false, most = 0, travel = 0, lastTap = 0, armed = false;
    // only fingers on the pad count: a thumb holding the left button is not a second finger here
    var at = function (e) {
      var x = 0, y = 0, n = e.targetTouches.length;
      for (var i = 0; i < n; i++) { x += e.targetTouches[i].pageX; y += e.targetTouches[i].pageY; }
      if (n) { lx = x / n; ly = y / n; }
    };
    pad.addEventListener('touchstart', function (e) {
      e.preventDefault();
      if (e.targetTouches.length === e.changedTouches.length) {
        t0 = Date.now(); moved = false; most = 0; travel = 0;
        armed = t0 - lastTap < 300;  // touched again right after a tap: a drag may follow
      }
      most = Math.max(most, e.targetTouches.length);
      at(e);
      addClass(pad, 'down');
    }, false);
    pad.addEventListener('touchmove', function (e) {
      e.preventDefault();
      if (!rm) return;  // the page was drawn anew under the finger
      var px = lx, py = ly;
      at(e);
      var dx = lx - px, dy = ly - py, d = Math.sqrt(dx * dx + dy * dy);
      travel += d;
      if (travel > 8) moved = true;
      if (e.targetTouches.length >= 2) {
        // two fingers: the page follows the fingers, like scrolling on the tablet itself
        rm.sy -= dy * 3;
        rm.sx -= dx * 3;
      } else {
        if (armed && moved && !rm.hold.pad) rmHold('pad', true);
        var f = 1.2 + Math.min(d, 30) * 0.12;
        rm.mx += dx * f;
        rm.my += dy * f;
      }
      rmFlush();
    }, false);
    var end = function (e) {
      e.preventDefault();
      lastTouch = Date.now();
      if (e.targetTouches.length) { at(e); return; }
      removeClass(pad, 'down');
      if (rm && rm.hold.pad) { rmHold('pad', false); armed = false; lastTap = 0; return; }
      armed = false;
      if (e.type === 'touchend' && !moved && Date.now() - t0 < 350) {
        rmSend({ click: most >= 2 ? 'right' : 'left' });
        lastTap = most >= 2 ? 0 : Date.now();
      }
    };
    pad.addEventListener('touchend', end, false);
    pad.addEventListener('touchcancel', end, false);

    // A mouse works the pad too (a PC browser, a tablet with a mouse): drag moves the pointer,
    // a short click clicks, the wheel scrolls. Mouse events a finger leaves behind are ignored.
    var mx = 0, my = 0, mt = 0, mtravel = 0;
    pad.addEventListener('mousedown', function (e) {
      if (Date.now() - lastTouch < 800 || !rm) return;
      e.preventDefault();
      mtravel = 0; mx = e.pageX; my = e.pageY; mt = Date.now();
      addClass(pad, 'down');
      // only while the button is held: the pad is made anew with every page, the document stays
      document.addEventListener('mousemove', mmove, false);
      document.addEventListener('mouseup', mup, false);
    }, false);
    var mmove = function (e) {
      if (!rm) return;
      var dx = e.pageX - mx, dy = e.pageY - my;
      mx = e.pageX; my = e.pageY;
      mtravel += Math.abs(dx) + Math.abs(dy);
      rm.mx += dx * 1.5;
      rm.my += dy * 1.5;
      rmFlush();
    };
    var mup = function (e) {
      document.removeEventListener('mousemove', mmove, false);
      document.removeEventListener('mouseup', mup, false);
      removeClass(pad, 'down');
      if (rm && mtravel < 5 && Date.now() - mt < 350) rmSend({ click: e.button === 2 ? 'right' : 'left' });
    };
    pad.addEventListener('wheel', function (e) {
      if (!rm) return;
      e.preventDefault();
      // the same way round as two fingers: wheel down scrolls the page down
      rm.sy += e.deltaY;
      rm.sx += e.deltaX;
      rmFlush();
    }, false);
  }

  function rmSend(extra) {
    if (!rm) return;
    rm.queue.push(extra);
    rmFlush();
  }

  function rmFlush(old) {
    var mine = old || rm;
    if (!mine || mine.busy) return;
    var mx = Math.round(mine.mx), my = Math.round(mine.my), sx = Math.round(mine.sx), sy = Math.round(mine.sy);
    var body = mine.queue.length ? mine.queue.shift() : {};
    if (mx || my) { body.move = [mx, my]; mine.mx -= mx; mine.my -= my; }
    if (sx || sy) { body.scroll = [sx, sy]; mine.sx -= sx; mine.sy -= sy; }
    var empty = true;
    for (var k in body) if (body.hasOwnProperty(k)) empty = false;
    if (empty) return;
    mine.busy = true;
    request('POST', '/api/remote', body, function (st, data) {
      mine.busy = false;
      if (!(st === 200 && data && data.ok) && !mine.warned) {
        mine.warned = true;
        toast((data && data.error) || T('PC에 연결할 수 없어요'));
      }
      // also after the page is gone: the PC's button must not stay held
      if (rm === mine || mine.queue.length) rmFlush(mine);
    });
  }


  // ---- live-stream chat (Twitch, YouTube), read on the PC: newest at the bottom; the list follows
  // new messages unless it was scrolled up to read.
  var CHAT_NAMES = { twitch: 'Twitch', youtube: 'YouTube' };

  // w: the widget it is in. It keeps its own watch instead of being the page's one panel, so another large
  // list can sit beside it.
  function buildChat(w, el) {
    var gen = wgGen, p = { type: 'chat', list: el.lastChild, st: el.firstChild.lastChild, after: 0, stick: true, count: 0 };
    p.list.addEventListener('scroll', function () {
      p.stick = p.list.scrollTop + p.list.clientHeight >= p.list.scrollHeight - 60;
    }, false);
    var ask = function () {
      if (gen !== wgGen || w.gone) return;
      if (nightOn) { setTimeout(ask, 1000); return; }
      request('GET', '/api/chat?after=' + p.after, null, function (st, data) {
        if (gen !== wgGen || w.gone) return;
        if (st === 200 && data) showChat(p, data);
        setTimeout(ask, 1500);
      });
    };
    ask();
  }

  function showChat(p, d) {
    if (!d.ok) {
      if (!p.count) { p.list.innerHTML = ''; p.list.appendChild(div('pempty', d.error || '')); }
      return;
    }
    var html = '';
    for (var s in d.status) {
      if (!d.status.hasOwnProperty(s)) continue;
      html += '<span class="chpill ' + s + (d.status[s][0] ? ' ok' : '') + '"><i></i>' + CHAT_NAMES[s] + '<b></b></span>';
    }
    if (p.st.getAttribute('data-k') !== html + JSON.stringify(d.status)) {
      p.st.setAttribute('data-k', html + JSON.stringify(d.status));
      p.st.innerHTML = html;
      var bs = p.st.getElementsByTagName('b'), j = 0;
      for (var s2 in d.status) if (d.status.hasOwnProperty(s2)) bs[j++].textContent = d.status[s2][0] ? '' : ' · ' + d.status[s2][1];
    }
    if (!d.msgs.length) {
      if (!p.count && !p.list.firstChild) p.list.appendChild(div('pempty', T('아직 채팅이 없어요')));
      return;
    }
    if (!p.count) p.list.innerHTML = '';
    for (var i = 0; i < d.msgs.length; i++) {
      var m = d.msgs[i];
      p.after = Math.max(p.after, m.id);
      p.list.appendChild(chatRow(m));
      p.count++;
    }
    while (p.list.childNodes.length > 200) p.list.removeChild(p.list.firstChild);
    if (p.stick) p.list.scrollTop = p.list.scrollHeight;
  }

  function chatRow(m) {
    var r = div('chm' + (m.paid ? ' paid' : '')), name = document.createElement('span');
    r.appendChild(document.createElement('i')).className = 'chsrc ' + m.src;
    name.className = 'chn' + (m.role ? ' ' + m.role : '');
    name.textContent = m.name;
    if (m.color && !m.role) name.style.color = readable(m.color);
    r.appendChild(name);
    if (m.paid) r.appendChild(div('chpaid', m.paid));
    var t = document.createElement('span');
    t.className = 'cht';
    t.textContent = m.text;
    r.appendChild(t);
    return r;
  }

  // a chat name color that can be read on the dark background: dark colors are mixed with white
  function readable(hex) {
    var m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
    if (!m) return '';
    var n = parseInt(m[1], 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    var l = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    if (l < 0.55) { var k = (0.55 - l) / (1 - l) + 0.15; r += (255 - r) * k; g += (255 - g) * k; b += (255 - b) * k; }
    return 'rgb(' + Math.round(r) + ',' + Math.round(g) + ',' + Math.round(b) + ')';
  }

  // ---- PC status

  function fmtBytes(b) {
    if (b >= 1099511627776) return (b / 1099511627776).toFixed(1) + ' TB';
    if (b >= 1073741824) return (b / 1073741824).toFixed(b >= 107374182400 ? 0 : 1) + ' GB';
    if (b >= 1048576) return (b / 1048576).toFixed(1) + ' MB';
    return Math.round(b / 1024) + ' KB';
  }
  function fmtUptime(sec) {
    var d = Math.floor(sec / 86400), h = Math.floor(sec % 86400 / 3600), m = Math.floor(sec % 3600 / 60);
    return (d ? T('{n}일 ', { n: d }) : '') + (d || h ? T('{n}시간 ', { n: h }) : '') + T('{n}분', { n: m });
  }
  function meter(pct) {
    pct = Math.max(0, Math.min(100, pct || 0));
    var c = pct >= 92 ? 'hot' : pct >= 80 ? 'warm' : '';
    return '<div class="smeter"><div class="sfill ' + c + '" style="width:' + pct + '%"></div></div>';
  }
  function esc(t) { return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;'); }
  // a reading as a big number with its unit small beside it: '16%' -> 16 + small %, '16시간 48분' -> 16 시간 48 분
  function num(t) { return esc(t).replace(/([^\d.\s]+)/g, '<span class="sunit">$1</span>'); }
  function card(title, big, sub, extra) {
    return '<div class="scard"><div class="stitle">' + esc(title) + '</div><div class="sbig">' + big + '</div>' +
      (extra || '') + '<div class="ssub">' + sub + '</div></div>';
  }


  function allowFps() {
    request('POST', '/api/fps', {}, function (st, data) {
      if (st === 200 && data && data.ok) toast(T('PC에 뜬 창에서 예를 누르고, 로그아웃했다가 다시 로그인하면 보여요'), true);
      else toast((data && data.error) || T('PC에 연결할 수 없어요'));
    });
  }

  // Downloads in progress (browser files, Steam games): a wide card, only while there are some.
  function downloadsCard(dl, bare) {
    var rows = '', i, f;
    if (!dl) return '';
    for (i = 0; i < (dl.steam || []).length; i++) {
      f = dl.steam[i];
      var pct = f.total ? f.done / f.total * 100 : 0;
      rows += '<div class="sdisk"><span class="sdname">' + esc(f.name) + '</span><span class="sdval">' +
        (f.running ? '' : T('일시정지됨') + ' · ') + Math.floor(pct) + '% · ' + fmtBytes(f.done) + ' / ' + fmtBytes(f.total) + '</span>' + meter(pct) + '</div>';
    }
    for (i = 0; i < (dl.files || []).length; i++) {
      f = dl.files[i];
      rows += '<div class="sdisk"><span class="sdname">' + esc(f.name) + '</span><span class="sdval">' + fmtBytes(f.size) +
        (f.speed ? ' · ' + fmtBytes(f.speed) + '/s' : '') + '</span></div>';
    }
    if (bare || !rows) return rows;
    return '<div class="scard wide"><div class="stitle">' + T('다운로드 중') + '<span class="sage">' + T('브라우저 · 스팀') + '</span></div>' + rows + '</div>';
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
    box.appendChild(div('pwnote', T('고른 버튼을 한 번 더 누르면 정해져요. 예약한 종료는 PC 종료 버튼을 다시 눌러 취소해요.')));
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
    drawWidgets('power');
    var el = $('pw-head');
    if (!el) return;
    if (powerLeft === null) { removeClass(el, 'on'); el.textContent = T('PC 종료'); return; }
    addClass(el, 'on');
    el.textContent = leftText(left) + ' · ' + T('취소');
  }
  function leftText(left) {
    return left >= 3600 ? T('{h}시간 {m}분 뒤 꺼져요', { h: Math.floor(left / 3600), m: Math.floor(left % 3600 / 60) })
      : left >= 60 ? T('{m}분 {s}초 뒤 꺼져요', { m: Math.floor(left / 60), s: left % 60 }) : T('{s}초 뒤 꺼져요', { s: left });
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
    if (a.noMute) { bindFader(t, a, fader, el); onTap(minus, function () { setVol(t, a, a.volume - 1, el); }); onTap(plus, function () { setVol(t, a, a.volume + 1, el); }); return el; }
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
    if (a.paint) a.paint();
    else {
      el.getElementsByClassName('mfill')[0].style.height = v + '%';
      el.getElementsByClassName('mknob')[0].style.bottom = v + '%';
      if (!a.muted) el.getElementsByClassName('mpct')[0].textContent = String(v);
    }
    sendVol(t, a, el);
  }

  // One request at a time per channel; while it is out, only the latest value is kept and sent next.
  function sendVol(t, a, el) {
    if (a.busy) { a.dirty = true; return; }
    a.busy = true;
    a.dirty = false;
    var v = a.volume;
    var url = a.url || '/api/sound', body = a.url ? a.body(v) : { cmd: 'volume', app: a.key, value: v };
    request('POST', url, body, function (st, data) {
      a.busy = false;
      if (!(st === 200 && data && data.ok)) { flash(el, false); toast((data && data.error) || T('PC에 연결할 수 없어요')); return; }
      if (a.dirty || a.volume !== v) { sendVol(t, a, el); return; }
      if (!t.dragging) (t.draw || drawSound)(t, data);  // draw: a widget's (soundHost, monHost)
    });
  }

  function soundCmd(t, body, el, okMsg) {
    request('POST', '/api/sound', body, function (st, data) {
      if (st === 200 && data && data.ok) { t.touched = 0; (t.draw || drawSound)(t, data); if (okMsg) toast(okMsg, true); }
      else { flash(el, false); toast((data && data.error) || T('PC에 연결할 수 없어요')); }
    });
  }


  function monBody(id) { return function (v) { return { cmd: 'brightness', id: id, value: v }; }; }


  // ---- screenshots: what to capture as tiles (whole screen, each monitor, the active window, a
  // part or a window picked on the PC with a crosshair, a long page, the last one again, and the
  // same every few seconds from a small popup), then the latest shots as small pictures; tap one
  // to see it big and copy it, show it in the folder or bin it. The folder can be changed here.
  var capRep = { what: 'screen', monitor: 1, every: 5, count: 10 }, capPop = null;

  function captureCmd(body, el, done) {
    if (el) addClass(el, 'busy');
    request('POST', '/api/capture', body, function (st, data) {
      if (el) removeClass(el, 'busy');
      var ok = st === 200 && data && data.ok;
      if (el) flash(el, ok);
      if (!ok) { toast((data && data.error) || T('PC에 연결할 수 없어요')); return; }
      if (data.shot) toast(T('찍었어요 · 클립보드에도 복사했어요'), true);
      if (panel && panel.type === 'capture') { panel.key = ''; drawCapture(panel, data); }
      if (done) done(data);
    });
  }

  function capTile(icon, name, sub, fn) {
    var el = div('dtile' + (sub ? '' : ' nosub'));
    el.innerHTML = '<div class="dicon">' + iconHtml(icon) + '</div>';
    el.appendChild(div('dname', name));
    if (sub) el.appendChild(div('dsub', sub));
    onTap(el, function (e) { fn.call(el, e); });
    return el;
  }

  function capPill(text, on, fn) {
    var el = div('cpill' + (on ? ' on' : ''), text);
    onTap(el, fn);
    return el;
  }

  // what the last shot was of, for the "again" tile
  function capLast(last) {
    if (!last) return '';
    var m = /^monitor (\d+)$/.exec(last);
    if (m) return T('모니터 {n}', { n: +m[1] });
    return { screen: T('전체 화면'), window: T('그 윈도우'), part: T('고른 영역'), scroll: T('스크롤 캡처') }[last] || '';
  }

  function drawCapture(t, data) {
    var W = t.list.clientWidth;
    var key = JSON.stringify(data) + '|' + W;
    if (key === t.key) return;
    t.key = key;
    t.data = data;
    if (capPop) capPop.draw(data);
    var list = t.list, i;
    list.innerHTML = '';
    if (!data.ok) { list.appendChild(div('pempty', data.error || T('스크린샷을 쓸 수 없어요'))); return; }
    var mons = data.monitors || [];

    var row = div('drow capwhat' + (t.simple ? ' capbig' : ''));
    row.appendChild(capTile('screenshot', T('전체 화면'), mons.length > 1 ? T('모니터 {n}개', { n: mons.length }) : '', function () { captureCmd({ cmd: 'screen' }, this); }));
    if (mons.length > 1 && !t.simple) for (i = 0; i < mons.length; i++) (function (n, m) {
      row.appendChild(capTile('monitor', T('모니터 {n}', { n: n }), m.w + '×' + m.h + (m.main ? ' · ' + T('주') : ''), function () { captureCmd({ cmd: 'monitor', monitor: n }, this); }));
    })(i + 1, mons[i]);
    row.appendChild(capTile('window', T('선택된 윈도우'), T('PC에서 지금 쓰는 것'), function () { captureCmd({ cmd: 'window' }, this); }));
    row.appendChild(capTile('crop', T('영역 선택'), data.picking ? T('PC에서 고르는 중') : T('PC에서 십자선으로'), function () {
      captureCmd({ cmd: 'pick' }, this, function () { toast(T('PC 화면에서 끌어서 고르거나 윈도우를 누르세요'), true); });
    }));
    if (!t.simple) row.appendChild(capTile('longpage', T('스크롤 캡처'), T('긴 페이지 이어 찍기'), function () {
      toast(T('선택된 윈도우를 끝까지 내리며 찍어요. 잠시 기다려 주세요'), true);
      captureCmd({ cmd: 'scroll' }, this);
    }));
    var again = capTile('refresh', T('다시 찍기'), data.last ? capLast(data.last) : T('방금 찍은 곳을 한 번 더'), function () {
      if (!t.data.last) { toast(T('먼저 한 번 찍어 주세요')); return; }
      captureCmd({ cmd: 'again' }, this);
    });
    if (!data.last) addClass(again, 'dim');
    if (!t.simple) row.appendChild(again);
    var rp = data.repeat;
    // while it runs it shows in the simple look, too: it can be stopped there
    if (!t.simple || rp) row.appendChild(capTile('timer', T('반복 캡처'), rp ? T('찍는 중 {d}/{t}장', { d: rp.done, t: rp.total }) : T('몇 초마다 계속'), function () { openRepeat(); }));
    // four to a row on a tablet lying down, three standing up; they wrap, so none hide to the side
    var per = t.simple ? row.childNodes.length : W >= 680 ? 4 : W >= 440 ? 3 : 2, tw = Math.floor((W - 40 - (per - 1) * 10) / per);
    for (i = 0; i < row.childNodes.length; i++) {
      row.childNodes[i].style.width = tw + 'px';
      row.childNodes[i].style.marginRight = (i + 1) % per ? '10px' : '0';
    }
    list.appendChild(row);

    var head = div('chead');
    head.appendChild(div('psub', T('최근 스크린샷')));
    var where = div('cwhere', data.folder || '');
    head.appendChild(where);
    list.appendChild(head);
    var shots = data.shots || [];
    if (!shots.length) { list.appendChild(div('mnote', T('아직 찍은 게 없어요'))); return; }
    var grid = div('cgrid'), cw = Math.floor((W - 40 - 30) / 4);
    for (i = 0; i < shots.length && i < 12; i++) (function (sh) {
      var c = div('cshot');
      c.style.width = cw + 'px';
      var img = document.createElement('img');
      img.src = withKey('/api/capture/img?max=320&f=' + encodeURIComponent(sh.name));
      img.style.height = Math.round(cw * 0.6) + 'px';
      c.appendChild(img);
      c.appendChild(div('ctime', sh.name.replace(/^Dustdeck /, '').replace(/\.png$/i, '').replace(/^\d{4}-/, '').replace(/\./g, ':')));
      onTap(c, function () { viewShot(sh.name); });
      grid.appendChild(c);
    })(shots[i]);
    list.appendChild(grid);
  }

  // Repeated shots, in a popup: what, how often, how many; while running, how far and a stop.
  function openRepeat() {
    if (capPop) return;
    var back = div('cview cask'), box = div('cv-ask cpop');
    var close = function () { if (back.parentNode) back.parentNode.removeChild(back); capPop = null; };
    var draw = function (data) {
      if (!data || !data.ok) return;
      var mons = data.monitors || [], i;
      box.innerHTML = '';
      box.appendChild(div('cv-q', T('반복 캡처')));
      var rp = data.repeat;
      if (rp) {
        box.appendChild(div('cpop-now', T('찍는 중 {d}/{t}장 · {s}초마다', { d: rp.done, t: rp.total, s: rp.every })));
        var acts = div('cpop-acts'), stop = div('cpill stop', T('멈추기')), shut = div('cpill', T('닫기'));
        onTap(stop, function () { captureCmd({ cmd: 'repeat-stop' }, stop); });
        onTap(shut, close);
        acts.appendChild(stop);
        acts.appendChild(shut);
        box.appendChild(acts);
        return;
      }
      var line = function (label, items) {
        var l = div('cpop-line');
        l.appendChild(div('cpop-label', label));
        var p = div('cpop-pills');
        for (var k = 0; k < items.length; k++) p.appendChild(items[k]);
        l.appendChild(p);
        box.appendChild(l);
      };
      var redraw = function () { draw(panel && panel.data ? panel.data : data); };
      var whats = [['screen', 1, T('전체 화면')]];
      if (mons.length > 1) for (i = 0; i < mons.length; i++) whats.push(['monitor', i + 1, T('모니터 {n}', { n: i + 1 })]);
      if (data.last && data.last !== 'scroll') whats.push(['again', 1, T('방금 찍은 곳')]);
      var wp = [];
      for (i = 0; i < whats.length; i++) (function (w) {
        wp.push(capPill(w[2], capRep.what === w[0] && (w[0] !== 'monitor' || capRep.monitor === w[1]), function () { capRep.what = w[0]; capRep.monitor = w[1]; redraw(); }));
      })(whats[i]);
      line(T('찍을 곳'), wp);
      var ev = [], ct = [], E = [3, 5, 10, 30, 60], C = [5, 10, 30, 100];
      for (i = 0; i < E.length; i++) (function (e) {
        ev.push(capPill(e < 60 ? T('{s}초', { s: e }) : T('1분'), capRep.every === e, function () { capRep.every = e; redraw(); }));
      })(E[i]);
      line(T('간격'), ev);
      for (i = 0; i < C.length; i++) (function (c) {
        ct.push(capPill(T('{n}장', { n: c }), capRep.count === c, function () { capRep.count = c; redraw(); }));
      })(C[i]);
      line(T('장수'), ct);
      var acts2 = div('cpop-acts'), no = div('cpill', T('취소')), go = div('cpill go', T('반복 시작'));
      onTap(no, close);
      onTap(go, function () { captureCmd({ cmd: 'repeat', what: capRep.what, monitor: capRep.monitor, every: capRep.every, count: capRep.count }, go); });
      acts2.appendChild(no);
      acts2.appendChild(go);
      box.appendChild(acts2);
    };
    // the picked target may be gone (a monitor unplugged, nothing taken yet)
    if (capRep.what === 'again' && !(panel && panel.data && panel.data.last)) capRep.what = 'screen';
    back.appendChild(box);
    onTap(back, function (e) { if (e && e.target === back) close(); });
    document.body.appendChild(back);
    capPop = { draw: draw };
    draw(panel && panel.data);
  }

  // A shot big, over everything, with what can be done with it.
  function viewShot(name) {
    var back = div('cview'), img = document.createElement('img'), bar = div('cv-bar');
    img.src = withKey('/api/capture/img?max=1600&f=' + encodeURIComponent(name));
    back.appendChild(img);
    var close = function () { if (back.parentNode) back.parentNode.removeChild(back); };
    var act = function (label, cls, fn) { var b = div('cpill ' + cls, label); onTap(b, function () { fn(b); }); bar.appendChild(b); };
    act(T('복사'), '', function (b) { captureCmd({ cmd: 'copy', name: name }, b, function () { toast(T('클립보드에 복사했어요'), true); }); });
    act(T('폴더에서 보기'), '', function (b) { captureCmd({ cmd: 'show', name: name }, b); });
    act(T('휴지통으로'), 'del', function (b) { captureCmd({ cmd: 'delete', name: name }, b, close); });
    act(T('닫기'), 'go', close);
    back.appendChild(bar);
    document.body.appendChild(back);
  }

  // ---- quick sound sheet: opens over any page from the speaker in the now-playing strip or a
  // {"type":"sound"} key. Master volume, output devices and the apps making sound right now.

  var sheet = null;

  function soundPage() {
    return deck ? pageOf('sound') : -1;
  }

  function openSheet() {
    if (sheet) { closeSheet(); return; }
    var back = div('sback'), el = div('ssheet');
    el.innerHTML = '<div class="phead"><span class="ptitle">' + T('소리') + '</span><div class="pill pbtn sclose">' + T('닫기') + '</div></div>' +
      '<div class="scroll"></div>';
    var close = el.firstChild.lastChild, all = div('pill pbtn sall', T('소리 페이지로 ›'));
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

  // Which way round a page with things larger than a cell is laid: as the tablet stands. But one arranged
  // upright stays so where its room is upright too (beside a menu and a wide tab bar on a tablet on its side).
  function layWide(p, W, H) { return window.innerWidth > window.innerHeight && !(p.face === 'tall' && W <= H); }

  // columns x rows are given for portrait; in landscape the grid is turned on its side.
  // x0: width taken by the left menu; sec: menu index (null on pages without a menu);
  // y0: height taken by a tab row above the keys.
  function buildGrid(p, x0, sec, y0) {
    shownGrid = { g: p, sec: sec };
    y0 = y0 || 0;
    var W = viewW() - x0, H = window.innerHeight - BAR - TOP - (nowShown ? NOWBAR : 0) - y0;
    var room = window.innerHeight - BAR - (TOP ? TABROW : 0) - (y0 ? TABROW : 0);  // the height without what comes and goes
    // being edited: the page as it is so far, between the two bars. It stands as it does when not edited
    if (es && !ed) edNew(p, sec, window.deckSpans(p.buttons || []) ? layWide(p, W, room) : W > room - (nowShown ? NOWBAR : 0));
    if (ed) { p = edDraft(); var up = Math.max(0, EDTOP - TOP - y0); H -= up + EDBAR; y0 += up; }
    var cols = p.columns || 4, rows = p.rows || 5;
    var buttons = p.buttons || [], big = window.deckSpans(buttons);
    // with things larger than a cell the page has a side it was arranged for (widgets.js)
    var wide = big ? layWide(p, W, room) : W > H;
    if (ed) wide = ed.wide;
    shownGrid.wide = wide;
    if (wide) { var t = cols; cols = rows; rows = t; }
    var plan = window.deckLayout(buttons, cols, rows, wide === (p.face !== 'tall'));
    rows = plan.rows;
    var s = Math.floor(Math.min((W - GAP * (cols + 1)) / cols, (H - GAP * (rows + 1)) / rows));
    // A screen wider than the grid (a 16:10 Android tablet on its side) would leave empty
    // bands left and right: let the keys grow sideways into them, a little (wide keys look heavy).
    var sw = Math.max(s, Math.min(Math.floor((W - GAP * (cols + 1)) / cols), Math.round(s * 1.15)));
    // with widgets on it a page also grows downwards into spare height, a little
    if (big || ed) s = Math.max(s, Math.min(Math.floor((H - GAP * (rows + 1)) / rows), Math.round(s * 1.2)));
    var left = x0 + Math.floor((W - (sw * cols + GAP * (cols - 1))) / 2);
    var top = y0 + GAP;  // keys start at the top; spare height stays below them
    var grid = $('grid');
    if (ed) {
      var box = grid.getBoundingClientRect();
      edOver({ x: box.left + left, y: box.top + top, sx: sw + GAP, sy: s + GAP, l: box.left + x0, r: box.left + x0 + W, b: box.top + y0 + H + EDBAR,
        gx: left, gy: top, cell: s, sec: sec, cols: ed.cols, rows: ed.rows });
      return;
    }
    var cells = plan.cells.concat(plan.empty);
    for (var c = 0; c < cells.length; c++) {
      var at = cells[c], d = document.createElement('div');
      var kw = (at.w || 1) * (sw + GAP) - GAP, kh = (at.h || 1) * (s + GAP) - GAP;
      place(d, left + at.x * (sw + GAP), top + at.y * (s + GAP), kw, kh);
      grid.appendChild(d);
      if (c < plan.cells.length) buildKey(d, buttons[at.i], at.i, sec, kw, kh, s, plan.cells.length === 1 && at.w * at.h >= cols * rows);
      else d.className = 'key empty';
    }
  }

  // The letter size at which a name fits a width: size, or a little smaller for a long one, not under 12. By
  // counting (Latin letters are about half as wide as Asian ones): measuring makes an old tablet lay out the page.
  function fitText(text, size, room) {
    for (var i = 0, w = 0; i < text.length; i++) w += text.charCodeAt(i) > 0x2e00 ? 1 : /[iljtfr.,:|! ]/.test(text.charAt(i)) ? 0.33 : /[A-ZÄÖÜmw]/.test(text.charAt(i)) ? 0.72 : 0.57;
    return w * size > room ? Math.max(Math.min(12, size), Math.floor(room / w)) : size;
  }

  // Fills d with button b (number i of its grid). cell: the height of one cell.
  function buildKey(d, b, i, sec, kw, kh, cell, alone) {
    if (b.widget) { buildWidget(d, b, kw, kh, { sec: sec, i: i }, alone); return; }
    // a big button's icon and name grow with it, a little less than it does
    var s = Math.min(kw, kh);
    if (s > cell) s = Math.round(cell + (s - cell) * 0.6);
    d.className = 'key' + (b.icon ? ' has-icon' : '') + (b.hold || b.holdrun ? ' has-hold' : '') + (b.cat ? ' cat-' + b.cat : '');
    if (b.color) { d.style.backgroundColor = b.color; addClass(d, 'own'); }
    // on a small key the icon starts below the small text, which never gets smaller than 12px
    var html = '', subSize = Math.max(12, Math.round(s * 0.08));
    if (b.icon) html += '<div class="kicon' + (b.exe ? ' exe' : '') + '" style="width:' + Math.round(s * 0.4) + 'px;height:' +
      Math.round(s * 0.4) + 'px;margin-left:-' + Math.round(s * 0.2) + 'px;top:' + Math.max(Math.round(s * 0.17), Math.round(kh * 0.07) + Math.round(subSize * 1.3)) + 'px">' +
      iconHtml(b.icon) + '</div>';
    html += '<div class="klabel" style="font-size:' + fitText(b.label || '', Math.max(14, Math.round(s * (b.icon ? 0.14 : (b.label || '').length < 3 ? 0.34 : 0.16) * navScale())), kw - 22) + 'px"></div>';
    html += '<div class="ksub" style="font-size:' + subSize + 'px"></div>';
    d.innerHTML = html;
    var label = d.childNodes[b.icon ? 1 : 0], sub = d.childNodes[b.icon ? 2 : 1];
    label.textContent = b.label || '';
    sub.textContent = b.sub || '';
    if (b.app) d.appendChild(div('kbadge'));
    if (b.holdrun) onHold(d, holdHint(b), pressButton(i, d, b, sec, false, true));
    else if (b.hold) onHold(d, pressButton(i, d, b, sec), pressButton(i, d, b, sec, true));
    else onTap(d, pressButton(i, d, b, sec));
    nodes.push({ el: d, sub: sub, label: label, b: b });
  }

  // Buttons marked "confirm" (shutting something down) run only on a second tap within 3 s.
  var confirmEl = null, confirmTimer = null;

  function clearConfirm() {
    clearTimeout(confirmTimer);
    if (confirmEl) removeClass(confirmEl, 'confirm');
    if (confirmEl && confirmEl.ask) { confirmEl.removeChild(confirmEl.ask); confirmEl.ask = null; }
    confirmEl = null;
  }

  // hold: the button's second action, run by holding it down (no second-tap check: holding
  // already takes intent).
  // a button that runs only when held: a tap just says how
  function holdHint(b) {
    return function () { toast(T('짧게 누르면 안 돼요. 막대가 찰 때까지 꾹 눌러요: ') + b.label); };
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
          if (data && data.discord !== undefined) discord = data.discord;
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
        d.ask = div('kask', T('한 번 더'));
        d.ask.appendChild(div('kleft'));
        d.appendChild(d.ask);
        toast(T('3초 안에 한 번 더 누르면 실행해요: ') + b.label);
        confirmTimer = setTimeout(clearConfirm, 3000);
        return;
      }
      clearConfirm();
      request('POST', '/api/press', { page: page, section: sec, button: i }, function (st, data) {
        var ok = st === 200 && data && data.ok;
        flash(d, ok);
        if (data && data.obs !== undefined) obs = data.obs;
        if (data && data.discord !== undefined) discord = data.discord;
        if (data && data.weather !== undefined) weather = data.weather;
        if (data && data.pc !== undefined) pcState = data.pc;
        if (data && data.lights) { lights = data.lights; applyLights(); }
        if (!ok) toast((data && data.error) || T('PC에 연결할 수 없어요'));
        else if (b.done) toast(b.done, true);
        else if (data.note) toast(data.note, true);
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

  // Weather (Open-Meteo, on the PC): the sky by WMO code, as an icon and a word.
  function sky(w) {
    var c = w.code, k;
    if (c === 0) k = w.day ? ['sun', T('맑음')] : ['moon', T('맑음')];
    else if (c <= 2) k = w.day ? ['cloudsun', T('구름 조금')] : ['cloud', T('구름 조금')];
    else if (c === 3) k = ['cloud', T('흐림')];
    else if (c === 45 || c === 48) k = ['fog', T('안개')];
    else if (c >= 95) k = ['storm', T('뇌우')];
    else if ((c >= 71 && c <= 77) || c === 85 || c === 86) k = ['snow', T('눈')];
    else k = ['rain', T('비')];
    return { icon: k[0], word: k[1] };
  }

  // A weather button: the temperature big, the sky and today's high / low under it.
  function applyWeather(n) {
    var w = weather, ic = n.el.querySelector('.kicon');
    if (!w || !w.ok || w.temp === null || w.temp === undefined) {
      n.label.textContent = n.b.label || '';
      n.sub.textContent = w && w.ok === false ? T('날씨를 못 받았어요') : (w ? '' : T('설정에서 도시를 정해 주세요'));
      return;
    }
    var s = sky(w);
    n.label.textContent = w.temp + '°';
    n.sub.textContent = s.word + (w.hi !== null && w.lo !== null ? ' · ' + w.hi + '° / ' + w.lo + '°' : '');
    if (ic && ic.getAttribute('data-sky') !== s.icon) { ic.setAttribute('data-sky', s.icon); ic.innerHTML = iconHtml(s.icon); }
  }

  // Discord buttons go red while muted / deafened (as in Discord), dim while it isn't running.
  function applyDiscord(n) {
    var which = n.b.discord, on;
    removeClass(n.el, 'live'); removeClass(n.el, 'offline');
    if (!discord) { n.sub.textContent = n.b.sub || ''; return; }
    if (!discord.ok) { addClass(n.el, 'offline'); n.sub.textContent = T('디스코드 꺼짐'); return; }
    on = !!discord[which];
    if (on) addClass(n.el, 'live');
    if (which === 'deafen') n.sub.textContent = on ? T('헤드셋 꺼짐') : T('헤드셋 켜짐');
    else n.sub.textContent = on ? T('마이크 꺼짐') : T('마이크 켜짐');
  }

  // PC setting buttons say their state: dark mode, pointer acceleration and keep awake light up while on,
  // the pointer speed shows the speed now
  function applyPc(n) {
    var s = pcState, c = n.b.pc;
    removeClass(n.el, 'lit');
    if (!s) { n.sub.textContent = n.b.sub || ''; return; }
    if (c === 'theme') {
      if (s.dark) addClass(n.el, 'lit');
      n.sub.textContent = s.dark ? T('지금 다크') : T('지금 라이트');
    } else if (c === 'mouse-accel' && s.accel !== null && s.accel !== undefined) {
      if (s.accel) addClass(n.el, 'lit');
      n.sub.textContent = s.accel ? T('가속 켜짐') : T('가속 꺼짐');
    } else if (c === 'mouse-speed' && s.speed) {
      n.sub.textContent = T('지금 속도 ') + s.speed;
    } else if (c === 'awake' || c === 'awake-screen') {
      // two ways to stay awake, the monitors on too or not: only the one in use is lit
      var up = s.awake === (c === 'awake' ? 'pc' : 'screen');
      if (up) addClass(n.el, 'lit');
      n.sub.textContent = up ? T('절전 막는 중') : T('평소처럼');
    }
  }

  // How many of a program's notifications wait, by the app id Windows gives them (appicon.rs app_id).
  var appCounts = {};
  function countFor(app) {
    var n = 0;
    if (!noticeOn('num')) return 0;
    for (var k in appCounts) {
      if (!appCounts.hasOwnProperty(k)) continue;
      if (k === app || (app.indexOf('!') < 0 && k.replace(/\.exe$/, '').split(/[\\\/.!]/).indexOf(app) >= 0)) n += appCounts[k];
    }
    return n;
  }

  function applyLights() {
    drawWidgets();
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (n.b.app) {
        var bd = n.el.lastChild, c = countFor(n.b.app);
        bd.textContent = c > 99 ? '99+' : String(c);
        bd.style.display = c ? 'block' : 'none';
      }
      if (n.b.obs) { applyObs(n); continue; }
      if (n.b.discord) { applyDiscord(n); continue; }
      if (n.b.weather) { applyWeather(n); continue; }
      if (n.b.pc) { applyPc(n); continue; }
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

  // ------------------------------------------------------------ widgets
  //
  // Things among the buttons that show something by themselves (widgets.js has the list). Each kind
  // has make(w), which fills w.el once, and draw(w), which brings it up to date. w: { kind, el, box,
  // opt, W, H, U }; U is the text size in px that fits the widget (its CSS sizes are in em).
  // Kinds that need more than /api/state ask for it themselves (feed), only while they are on the
  // open page and the idle screen is down.
  var wgs = [], wgGen = 0, wgData = {};
  var FEEDS = { sound: ['/api/sound', 2000], monitors: ['/api/monitors', 3000], status: ['/api/status', 2000], notify: ['/api/notify', 3000] };

  function hasWidget(kind) {
    for (var i = 0; i < wgs.length; i++) if (wgs[i].kind === kind) return true;
    return false;
  }

  // alone: nothing else is on the grid and it fills it, so it can't be made larger: it shows all it has,
  // however small the screen
  function buildWidget(d, b, W, H, at, alone) {
    var k = WG[b.widget];
    d.className = 'key wg wg-' + b.widget + (b.color ? ' own' : '');
    if (b.color) d.style.backgroundColor = b.color;
    var w = { kind: b.widget, at: at, alone: !!alone, el: d, opt: b.opt || {}, W: W, H: H, U: Math.max(14, Math.min(22, k && k.unit ? k.unit(W, H) : Math.min(W / 15, H / 8))), box: div('wgin') };
    w.box.style.fontSize = Math.round(w.U) + 'px';
    d.appendChild(w.box);
    if (!k) { w.box.appendChild(div('wgnote', b.widget)); return; }  // made by a newer editor
    k.make(w);
    wgs.push(w);
    k.draw(w);
    if (k.feed) startFeed(k.feed);
  }

  // What a skin moves (skins.css, "sk-..."), unless the deck says "motion": false: a little decoration
  // behind the music widgets while something plays, and a picture over the page for a few seconds on
  // the hour, or when a clock widget is tapped.
  function moving() { return !!(deck && deck.skin && deck.motion !== false); }
  function pieces(el, n) { for (var i = 0; i < n; i++) el.appendChild(document.createElement('i')); return el; }
  function addFx(w) {
    if (!moving()) return;
    w.fx = pieces(div('fxm'), 4);
    w.el.insertBefore(w.fx, w.box);
  }
  function fxRun() {
    var on = !!(media && media.active && media.playing) && !nightOn && !ed;
    for (var i = 0; i < wgs.length; i++) if (wgs[i].fx && wgs[i].fxOn !== on) {
      wgs[i].fxOn = on;
      wgs[i].fx.className = 'fxm' + (on ? ' run' : '');
    }
  }
  var sceneEnd = 0, sceneHour = new Date().getHours();
  function sceneStop() {
    var s = $('scene');
    if (sceneEnd) { clearTimeout(sceneEnd); sceneEnd = 0; }
    if (s) s.parentNode.removeChild(s);
  }
  function sceneShow() {
    if (!moving() || nightOn || pairing || sheet || ed || es || sceneEnd) return;
    var s = pieces(div(''), 8);
    s.id = 'scene';
    document.body.appendChild(s);
    sceneEnd = setTimeout(sceneStop, 6200);
  }
  function sceneTick(now) {
    var h = now.getHours();
    if (h === sceneHour) return;
    sceneHour = h;
    if (now.getMinutes() === 0) sceneShow();  // not hours later, when a sleeping tablet wakes up
  }

  // The larger widgets are the whole lists: bookmarks, windows, screenshots, a memo, and notifications or
  // the timer when given the room. The page has one of these at a time (panel). False: not here.
  function hostPanel(w, type, minW, minH) {
    if (panel || (!w.alone && (w.W < minW || w.H < minH))) return false;
    w.hosted = true;
    addClass(w.el, 'wghost');
    w.box.style.fontSize = '';
    if (type === 'memo') buildMemo(w.box);
    else if (type === 'timer') buildTimer(w.box);
    else buildPanel(type, 0, w.box, w.opt);
    addClass(panel.el, w.W < 560 ? 'slimhost' : 'inhost');
    return true;
  }
  function listWidget(type, minW, minH) {
    return { make: function (w) {
      if (hostPanel(w, type, minW, minH)) return;
      note(w, panel ? T('이런 큰 위젯은 한 페이지에 하나만 놓을 수 있어요') : T('칸을 더 크게 하면 여기에 나와요'));
    }, draw: function () {} };
  }

  function drawWidgets(kind) {
    if (nightOn || (ed && ed.busy)) return;
    for (var i = 0; i < wgs.length; i++) if (!kind || wgs[i].kind === kind) WG[wgs[i].kind].draw(wgs[i]);
  }

  var feeding = {};
  function startFeed(name) {
    if (feeding[name] === wgGen) return;
    feeding[name] = wgGen;
    var gen = wgGen, ask = function () {
      if (gen !== wgGen) return;
      if (nightOn) { setTimeout(ask, 1000); return; }
      var path = FEEDS[name][0];
      // the ping is a connection to the internet: only while a widget here shows it
      if (name === 'status') for (var n = 0; n < wgs.length; n++) if (wgs[n].kind === 'gauge' && wgs[n].opt.what === 'net') { path += '?ping=1'; break; }
      request('GET', path, null, function (st, data) {
        if (gen !== wgGen) return;
        if (st === 200 && data) { wgData[name] = data; for (var i = 0; i < wgs.length && !(ed && ed.busy); i++) if (WG[wgs[i].kind].feed === name) WG[wgs[i].kind].draw(wgs[i]); }
        setTimeout(ask, FEEDS[name][1]);
      });
    };
    ask();
  }

  function pageOf(type) {
    for (var i = 0; i < deck.pages.length; i++) if (deck.pages[i].tpl === type && !deck.pages[i].hidden) return i;
    return -1;
  }
  // a tap on the widget opens the full page of the same thing, when the deck has one
  function opens(w, type) {
    if (pageOf(type) >= 0 && pageOf(type) !== page) onTap(w.el, function () { var i = pageOf(type); if (i >= 0) go(i); });
  }
  function part(w, cls, parent) { var d = div(cls); (parent || w.box).appendChild(d); return d; }
  // redraw only when what it shows has changed
  function same(w, key) { if (w.key === key) return true; w.key = key; return false; }
  function note(w, text) { w.box.innerHTML = ''; w.box.appendChild(div('wgnote', text)); }

  // The time in another city: { h, m, day: days ahead of here }. Zones carry their clock changes for
  // the coming years ("shifts": [[from (unix seconds), minutes from UTC], ...]), worked out by the
  // editor, because old Safari knows no time zones; one without them asks the browser.
  function zoneTime(z, now) {
    var t = now.getTime(), d = null, i;
    if (z.shifts && z.shifts.length) {
      var off = z.shifts[0][1];
      for (i = 0; i < z.shifts.length; i++) if (z.shifts[i][0] * 1000 <= t) off = z.shifts[i][1];
      d = new Date(t + off * 60000);
      return { h: d.getUTCHours(), m: d.getUTCMinutes(), day: dayGap(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), now) };
    }
    if (!window.Intl) return null;  // it would ignore the zone and say the time here
    try { d = new Date(now.toLocaleString('en-US', { timeZone: z.tz })); } catch (e) { return null; }
    if (isNaN(d.getTime())) return null;
    return { h: d.getHours(), m: d.getMinutes(), day: dayGap(d.getFullYear(), d.getMonth(), d.getDate(), now) };
  }
  function dayGap(y, m, d, now) {
    return Math.round((Date.UTC(y, m, d) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
  }

  // A volume bar filled with the finger: it moves by as much as the finger does, from where it was,
  // so a touch alone never jumps the volume. up: it stands (else it lies). a: the channel.
  function volBar(t, a, el, up) {
    var from = 0, v0 = 0, on = false;
    el.className += ' noswipe wvol' + (up ? ' up' : '');
    el.innerHTML = '<div class="wvfill"></div><div class="wvtop"><span class="wvname"></span><span class="wvpct"></span></div><div class="wvic"></div>';
    var fill = el.childNodes[0], name = el.childNodes[1].firstChild, pct = el.childNodes[1].lastChild, ic = el.childNodes[2], icNow = null;
    a.paint = function () {
      fill.style[up ? 'height' : 'width'] = a.volume + '%';
      (a.muted ? addClass : removeClass)(el, 'muted');
      setTextEl(name, a.name || '');
      setTextEl(pct, a.muted ? T('음소거') : String(a.volume));
      var want = a.key === '__mic' ? (a.muted ? 'micoff' : 'mic') : (a.muted ? 'mute' : 'speaker');
      if (icNow !== want && !a.icon) { icNow = want; ic.innerHTML = ICONS[want]; }
    };
    var move = function (p) {
      var len = up ? el.offsetHeight : el.offsetWidth, d = up ? from - p.clientY : p.clientX - from;
      setVol(t, a, Math.round(v0 + d / len * 100), el);
    };
    var begin = function (p) { on = true; t.dragging = true; from = up ? p.clientY : p.clientX; v0 = a.volume; };
    var end = function () { on = false; t.dragging = false; };
    el.addEventListener('touchstart', function (e) { lastTouch = Date.now(); begin(e.targetTouches[0]); }, false);
    el.addEventListener('touchmove', function (e) { e.preventDefault(); lastActivity = Date.now(); if (on) move(e.targetTouches[0]); }, false);
    el.addEventListener('touchend', function () { lastTouch = Date.now(); end(); }, false);
    el.addEventListener('touchcancel', end, false);
    el.addEventListener('mousedown', function (e) {
      if (Date.now() - lastTouch < 800) return;
      begin(e);
      var mv = function (x) { if (on) move(x); }, off = function () { end(); document.removeEventListener('mousemove', mv, true); document.removeEventListener('mouseup', off, true); };
      document.addEventListener('mousemove', mv, true);
      document.addEventListener('mouseup', off, true);
    }, false);
    if (a.icon) { addClass(ic, 'drawn'); ic.innerHTML = iconHtml(a.icon); }
    else if (a.noMute) ic.style.display = 'none';
    else {
      ic.addEventListener('touchstart', function (e) { e.stopPropagation(); }, false);  // a tap here is not a drag
      ic.addEventListener('mousedown', function (e) { e.stopPropagation(); }, false);
      onTap(ic, function () { soundCmd(t, { cmd: 'mute', app: a.key, value: !a.muted }, el); });
    }
  }

  // every channel the PC reports: the PC itself, the microphone, then the programs
  function channels(d) {
    var out = [];
    if (d && d.ok) {
      if (d.master) out.push(d.master);
      if (d.mic) out.push(d.mic);
      out = out.concat(d.apps || []);
    }
    return out;
  }
  function takeVolumes(w, list) {
    for (var i = 0; i < list.length; i++) {
      var a = w.chan[list[i].key];
      if (!a || a.busy) continue;
      a.volume = list[i].volume; a.muted = list[i].muted; a.name = list[i].name;
      a.paint();
    }
  }
  // what soundCmd and setVol need to know a widget by; an answer to them is news for every sound widget
  function soundHost() {
    return { touched: 0, dragging: false, draw: function (t, data) { wgData.sound = data; drawWidgets('volume'); drawWidgets('mixer'); drawWidgets('output'); } };
  }
  function handsOff(w) { return w.t.dragging || Date.now() - w.t.touched < 1500; }

  // The number pad's keys: [what it types, shown as, column, row, columns, rows]
  var PAD_KEYS = [['backspace', '⌫', 0, 0], ['/', '÷', 1, 0], ['*', '×', 2, 0], ['-', '−', 3, 0],
    ['7', '7', 0, 1], ['8', '8', 1, 1], ['9', '9', 2, 1], ['+', '+', 3, 1, 1, 2],
    ['4', '4', 0, 2], ['5', '5', 1, 2], ['6', '6', 2, 2],
    ['1', '1', 0, 3], ['2', '2', 1, 3], ['3', '3', 2, 3], ['enter', 'Enter', 3, 3, 1, 2],
    ['0', '0', 0, 4, 2, 1], ['.', '.', 2, 4]];
  // One key at a time, in the order they were pressed: two requests at once could swap digits.
  var padQueue = [], padBusy = false;
  function padSend(el) {
    if (padBusy || !padQueue.length) return;
    padBusy = true;
    request('POST', '/api/numpad', { key: padQueue.shift() }, function (st, data) {
      padBusy = false;
      if (st === 200 && data && data.ok) { padSend(el); return; }
      padQueue = [];  // don't type the rest after a gap
      flash(el, false);
      toast((data && data.error) || T('PC에 연결할 수 없어요'));
    });
  }
  // typed as the finger lands (not when it lifts), so quick typing with two fingers works
  function padKey(el, k) {
    var timer = null;
    var press = function () {
      addClass(el, 'down');
      padQueue.push(k);
      padSend(el);
      clearTimeout(timer);
      if (k === 'backspace') timer = setTimeout(function again() { if (padQueue.length < 2) { padQueue.push(k); padSend(el); } timer = setTimeout(again, 90); }, REPEAT_MS);
    };
    var lift = function () { clearTimeout(timer); removeClass(el, 'down'); };
    el.addEventListener('touchstart', function (e) { lastTouch = Date.now(); e.preventDefault(); press(); }, activeOpt || false);
    el.addEventListener('touchend', function (e) { lastTouch = Date.now(); e.preventDefault(); lift(); }, false);
    el.addEventListener('touchcancel', lift, false);
    el.addEventListener('mousedown', function () { if (Date.now() - lastTouch > 800) press(); }, false);
    el.addEventListener('mouseup', lift, false);
    el.addEventListener('mouseleave', lift, false);
  }

  // A heading with a gear: the gear picks what the widget shows. Returns the height it takes; the rest
  // of the widget is w.body. A small widget has no room for it.
  function gearHead(w, title, pick) {
    var h = w.H >= 200 && w.W >= 200 ? 44 : 0;
    if (h) {
      var hd = part(w, 'wghead'), gear = div('wggear');
      hd.appendChild(div('wgtitle', title));
      if (deck.tabletEdit !== false) {
        gear.innerHTML = iconHtml('gear');
        hd.appendChild(gear);
        onTap(gear, function () { pick(w); });
      }
    }
    w.body = part(w, 'wgbody');
    w.body.style.top = h + 'px';
    return h;
  }

  // A list of switches over the page. items: [[value, name, on]]; done(values that are on) when closed
  // with 저장. At least one stays on.
  function pickSheet(title, hint, items, done) {
    var back = div('sback pwback'), box = div('pwpick wopts'), list = div('scroll'), i, was = deck.version, on0 = page;
    box.appendChild(div('pwq', title));
    if (hint) box.appendChild(div('pwnote', hint));
    var close = function () { document.body.removeChild(back); document.body.removeChild(box); };
    var row = function (it) {
      var r = div('nsrow' + (it[2] ? ' on' : ''), it[1]), sw = div('nsw');
      sw.innerHTML = '<i></i>';
      r.appendChild(sw);
      list.appendChild(r);
      onTap(r, function () { it[2] = !it[2]; (it[2] ? addClass : removeClass)(r, 'on'); });
    };
    for (i = 0; i < items.length; i++) row(items[i]);
    if (!items.length) list.appendChild(div('pwnote', T('고를 것이 없어요')));
    box.appendChild(list);
    var foot = div('wofoot'), no = div('pill pbtn', T('취소')), yes = div('pill pbtn woyes', T('저장'));
    foot.appendChild(no); foot.appendChild(yes);
    box.appendChild(foot);
    document.body.appendChild(back);
    document.body.appendChild(box);
    onTap(back, close);
    onTap(no, close);
    onTap(yes, function () {
      var on = [];
      for (var j = 0; j < items.length; j++) if (items[j][2]) on.push(items[j][0]);
      if (items.length && !on.length) { toast(T('하나는 켜져 있어야 해요')); return; }
      close();
      // the widget is found again by its place: only while that is the same page of the same deck
      if (deck.version !== was || page !== on0) { toast(T('그사이 화면이 바뀌었어요. 다시 해 주세요')); return; }
      if (items.length) done(on);
    });
  }

  // The page's own arrangement as the PC wants it back (tabedit.rs): which button is where, nothing else.
  function gridItems(g) {
    var out = [], b = g.buttons || [], n = Math.min(b.length, (g.columns || 4) * (g.rows || 5));  // the PC keeps what lies beyond
    for (var i = 0; i < n; i++) out.push(b[i] ? { from: i, w: b[i].w || 1, h: b[i].h || 1 } : null);
    return out;
  }
  function saveGrid(pi, sec, g, items, done) {
    request('POST', '/api/arrange', { base: deck.version, op: 'grid', page: pi, section: sec, columns: g.columns || 4, rows: g.rows || 5, face: g.face || '', items: items }, function (st, data) {
      var ok = st === 200 && data && data.ok;
      if (!ok) toast((data && data.error) || T('PC에 연결할 수 없어요'));
      if (ok || (data && data.conflict)) loadDeck();
      if (done) done(ok);
    });
  }
  // one widget's settings, chosen on the tablet
  function saveOpt(w, key, value) {
    var p = deck.pages[page], g = w.at.sec === null || w.at.sec === undefined ? p : p.sections[w.at.sec], items = gridItems(g), opt = {};
    for (var k in w.opt) if (w.opt.hasOwnProperty(k)) opt[k] = w.opt[k];
    if (value === null) delete opt[key]; else opt[key] = value;
    items[w.at.i].opt = opt;
    saveGrid(page, w.at.sec === undefined ? null : w.at.sec, g, items);
  }

  function shownDevice(w, d) { return w.opt.devices ? w.opt.devices.indexOf(d.id) >= 0 : d.kind !== 'virtual' || d['default']; }
  function pickDevices(w) {
    var d = wgData.sound && wgData.sound.devices || [], items = [];
    for (var i = 0; i < d.length; i++) items.push([d[i].id, d[i].full || d[i].name, shownDevice(w, d[i])]);
    pickSheet(T('보여 줄 출력 장치'), '', items, function (on) { saveOpt(w, 'devices', on); });
  }
  function pickChannels(w) {
    var all = channels(wgData.sound), items = [], have = {}, i;
    for (i = 0; i < all.length; i++) { have[all[i].key] = 1; items.push([all[i].key, all[i].name, !w.opt.apps || w.opt.apps.indexOf(all[i].key) >= 0]); }
    // programs chosen before that are not running now stay chosen
    for (i = 0; i < (w.opt.apps || []).length; i++) if (!have[w.opt.apps[i]]) items.push([w.opt.apps[i], w.opt.apps[i], true]);
    pickSheet(T('보여 줄 소리'), T('모두 켜 두면 소리 나는 앱이 저절로 나와요.'), items, function (on) { saveOpt(w, 'apps', on.length === items.length ? null : on); });
  }

  // the brightness and HDR widgets share one answer
  function monHost() {
    return { touched: 0, dragging: false, draw: function (t, data) { wgData.monitors = data; drawWidgets('bright'); drawWidgets('hdr'); } };
  }
  function monsFor(w, has) {
    var d = wgData.monitors, out = [];
    for (var i = 0; i < (d && d.monitors || []).length; i++) if (has(d.monitors[i]) && (!w.opt.ids || w.opt.ids.indexOf(d.monitors[i].id) >= 0)) out.push(d.monitors[i]);
    return out;
  }
  function barRow(name, val, pct, h) {
    return '<div class="wsrow" style="height:' + h + 'px"><div class="wsmid"><span class="wsval">' + esc(val) + '</span><span class="wsname">' + esc(name) + '</span>' + (pct === null ? '' : meter(pct)) + '</div></div>';
  }

  // one reading of the PC: [name, big text, small text, percent or null]
  function reading(d, what) {
    var g = d.gpu;
    if (what === 'mem') return [T('메모리'), Math.round(d.mem_percent) + '%', fmtBytes(d.mem_used) + ' / ' + fmtBytes(d.mem_total), d.mem_percent];
    if (what === 'gpu') return g ? ['GPU', Math.round(g.load || 0) + '%', (g.temp ? Math.round(g.temp) + '°C · ' : '') + g.name.replace('NVIDIA GeForce ', ''), g.load] : null;
    if (what === 'vram') return g && g.mem_total ? [T('그래픽 메모리'), Math.round(g.mem_used / g.mem_total * 100) + '%', (g.mem_used / 1024).toFixed(1) + ' / ' + (g.mem_total / 1024).toFixed(1) + ' GB', g.mem_used / g.mem_total * 100] : null;
    if (what === 'net') return [T('네트워크'), '↓ ' + fmtBytes(d.down) + '/s', '↑ ' + fmtBytes(d.up) + '/s' + (typeof d.ping === 'number' ? ' · ' + T('핑') + ' ' + Math.round(d.ping) + 'ms' : d.ping === null ? ' · ' + T('인터넷 연결 안 됨') : '') +
      (d.speed && d.speed.mbps ? ' · ' + T('속도 {n} Mbps', { n: Math.round(d.speed.mbps) }) : ''), null];
    if (what === 'uptime') return [T('켜진 시간'), fmtUptime(d.uptime), '', null];
    return ['CPU', Math.round(d.cpu) + '%', T('코어 {n}개', { n: d.cores }) + ' · ' + T('{t} 켜짐', { t: fmtUptime(d.uptime) }), d.cpu];
  }

  var WG = {
    output: {
      feed: 'sound',
      make: function (w) { w.t = soundHost(); w.top = gearHead(w, T('출력 장치'), pickDevices); },
      draw: function (w) {
        var d = wgData.sound, list = [], i, key = '';
        if (!d) return;
        for (i = 0; i < (d.devices || []).length; i++) if (shownDevice(w, d.devices[i])) { list.push(d.devices[i]); key += d.devices[i].id + d.devices[i].name + d.devices[i]['default'] + '|'; }
        if (same(w, key || 'none')) return;
        w.body.innerHTML = '';
        if (!list.length) { w.body.appendChild(div('wgnote', d.error || T('지금 연결된 장치가 없어요'))); return; }
        // as many columns as keep the names readable
        var g = 8, W = w.W - 24, H = w.H - w.top - (w.top ? 12 : 24), cols = Math.max(1, Math.min(list.length, Math.floor((W + g) / (w.W > w.H * 1.4 ? 130 : 180)))), rows = Math.ceil(list.length / cols);
        var tw = Math.floor((W - g * (cols - 1)) / cols), th = Math.max(52, Math.min(150, Math.floor((H - g * (rows - 1)) / rows)));
        var room = Math.max(1, Math.floor((H + g) / (th + g))) * cols;
        for (i = 0; i < list.length && i < room; i++) outTile(w, list[i], 12 + (i % cols) * (tw + g), (w.top ? 0 : 12) + Math.floor(i / cols) * (th + g), tw, th);
      }
    },

    gauge: {
      feed: 'status',
      make: function (w) { if ((w.opt.what || 'cpu') !== 'net') opens(w, 'status'); },
      draw: function (w) {
        var d = wgData.status, what = w.opt.what || 'cpu', r;
        if (!d) return;
        if (!d.ok || !(r = reading(d, what))) { w.key = ''; note(w, d.ok ? T('이 PC에서는 읽을 수 없어요') : d.error || T('상태를 읽지 못했어요')); return; }
        if (same(w, r.join('|') + (d.speed && d.speed.busy))) return;
        w.box.innerHTML = '';
        var m = part(w, 'wgmid');
        m.innerHTML = '<div class="wsname">' + esc(r[0]) + '</div><div class="wgbig' + (r[1].length > 6 ? ' long' : '') + '">' + num(r[1]) + '</div>' + (r[3] === null ? '' : meter(r[3])) +
          (w.H > w.U * 6.5 && w.W > w.U * 9 && r[2] ? '<div class="wwsub">' + esc(r[2]) + '</div>' : '');
        if (what === 'net' && w.W > w.U * 12) {
          var go = part(w, 'wgpill');
          go.textContent = d.speed && d.speed.busy ? T('재는 중…') : T('속도 재기');
          onTap(go, function () {
            go.textContent = T('재는 중…');
            request('POST', '/api/speedtest', {}, function (st, data) { if (!(st === 200 && data && data.ok)) toast((data && data.error) || T('PC에 연결할 수 없어요')); });
          });
        }
      }
    },

    disk: {
      feed: 'status',
      make: function (w) { opens(w, 'status'); },
      draw: function (w) {
        var d = wgData.status, list = [], i, html = '';
        if (!d) return;
        for (i = 0; i < (d.disks || []).length; i++) if (!w.opt.names || w.opt.names.indexOf(d.disks[i].name) >= 0) list.push(d.disks[i]);
        if (!list.length) { w.key = ''; note(w, d.error || T('디스크를 읽지 못했어요')); return; }
        list = list.slice(0, Math.max(1, Math.floor((w.H - w.U * 1.2) / (w.U * 2.1))));
        for (i = 0; i < list.length; i++) html += barRow(list[i].name, w.W > w.U * 13 ? fmtBytes(list[i].used) + ' / ' + fmtBytes(list[i].total) : Math.round(list[i].percent) + '%', list[i].percent, Math.min(w.U * 4, Math.floor((w.H - w.U * 1.2) / list.length)));
        if (!same(w, html)) w.box.innerHTML = '<div class="wgmid">' + html + '</div>';
      }
    },

    downloads: {
      feed: 'status',
      make: function () {},
      draw: function (w) {
        var html = wgData.status && downloadsCard(wgData.status.downloads, true);
        if (!wgData.status || same(w, html || 'none')) return;
        if (!html) { note(w, T('받고 있는 파일이 없어요')); return; }
        w.box.innerHTML = '<div class="wsname">' + esc(T('다운로드 중')) + '</div>' + html;
      }
    },

    bright: {
      feed: 'monitors',
      unit: function (W, H) { return H > W ? W / 9 : Math.min(W / 15, H / 5); },
      make: function (w) { w.t = monHost(); w.chan = {}; },
      draw: function (w) {
        var i, key = '';
        if (!wgData.monitors || handsOff(w)) return;
        var list = monsFor(w, function (m) { return m.brightness !== null && m.brightness !== undefined; });
        if (!list.length) { w.key = ''; w.chan = {}; note(w, T('밝기를 바꿀 수 있는 모니터가 없어요. 모니터 메뉴에서 DDC/CI를 켜 보세요')); return; }
        for (i = 0; i < list.length; i++) key += list[i].id + '|';
        if (!same(w, key)) {
          w.box.innerHTML = '';
          w.chan = {};
          var n = list.length;
          // no room for one bar each: the first (main) one only
          if (n > 1 && w.W / n < 72 && w.H / n < 60) { list = [list[0]]; n = 1; }
          var up = w.H > w.W / n, g = n > 1 ? 10 : 0, bw = (w.W - g * (n + 1)) / n, bh = (w.H - g * (n + 1)) / n;
          for (i = 0; i < n; i++) {
            var m = list[i], el = part(w, n > 1 ? 'wxrow wbmany' : 'wvfull');
            if (n > 1) place(el, Math.round(up ? g + i * (bw + g) : g), Math.round(up ? g : g + i * (bh + g)), Math.round(up ? bw : w.W - g * 2), Math.round(up ? w.H - g * 2 : bh));
            w.chan[m.id] = { key: m.id, name: m.name, volume: m.brightness, muted: false, icon: 'sun', url: '/api/monitors', body: monBody(m.id) };
            volBar(w.t, w.chan[m.id], el, up);
          }
        }
        for (i = 0; i < list.length; i++) {
          var c = w.chan[list[i].id];
          if (!c || c.busy) continue;
          c.volume = list[i].brightness;
          c.paint();
        }
      }
    },

    hdr: {
      feed: 'monitors',
      make: function () {},
      draw: function (w) {
        if (!wgData.monitors) return;
        var list = monsFor(w, function (m) { return m.hdr === true || m.hdr === false; }), i, key = '';
        for (i = 0; i < list.length; i++) key += list[i].id + list[i].hdr;
        if (same(w, key || 'none')) return;
        if (!list.length) { note(w, T('HDR을 쓸 수 있는 모니터가 없어요')); return; }
        w.box.innerHTML = '';
        var n = Math.min(list.length, Math.max(1, Math.floor(w.H / 56)));
        for (i = 0; i < n; i++) hdrRow(w, list[i], Math.floor(w.H / n), n);
      }
    },

    power: {
      feed: 'status',
      make: function (w) {
        var show = w.opt.show || 'both', both = show === 'both', side = w.W > w.H;
        var add = function (icon, label, k) {
          var b = part(w, 'wpbtn');
          if (both) { b.style[side ? 'width' : 'height'] = '50%'; if (k) b.style[side ? 'left' : 'top'] = '50%'; }
          b.innerHTML = '<div class="wpin"><div class="wpic">' + iconHtml(icon) + '</div><div class="wpname"></div></div>';
          var name = b.getElementsByClassName('wpname')[0];
          name.textContent = label;
          return { el: b, name: name };
        };
        if (show !== 'shutdown') {
          var s = add('moon', T('절전'), 0), timer = null;
          var off = function () { timer = null; removeClass(s.el, 'armed'); s.name.textContent = T('절전'); };
          onTap(s.el, function () {
            if (!timer) { addClass(s.el, 'armed'); s.name.textContent = T('한 번 더'); timer = setTimeout(off, 3000); return; }
            clearTimeout(timer);
            off();
            powerCmd({ cmd: 'sleep' }, s.el, T('PC를 절전 모드로 바꿔요'));
          });
        }
        if (show !== 'sleep') {
          w.idle = w.W < 200 && both ? T('종료') : T('PC 종료');
          w.off = add('power', w.idle, 1);
          onTap(w.off.el, function () {
            if (powerLeft !== null) powerCmd({ cmd: 'cancel' }, w.off.el, T('종료를 취소했어요'));
            else openPowerPicker();
          });
        }
      },
      draw: function (w) {
        if (!w.off) return;
        if (w.seen !== wgData.status && wgData.status) { w.seen = wgData.status; powerLeft = w.seen.shutdown_in === undefined ? null : w.seen.shutdown_in; }
        (powerLeft === null ? removeClass : addClass)(w.off.el, 'armed');
        setTextEl(w.off.name, powerLeft === null ? w.idle : leftText(powerLeft) + '\n' + T('눌러서 취소'));
      }
    },

    pad: {
      make: function (w) {
        var rowH = w.opt.buttons !== false && w.H >= 240 ? Math.min(72, Math.round(w.H * 0.18)) : 0, g = 10;
        addClass(w.el, 'noswipe');
        rmReady();
        var pad = part(w, 'rpad');
        place(pad, 0, 0, w.W, rowH ? w.H - rowH - g : w.H);
        if (w.W >= 320 && w.H >= 240) pad.appendChild(div('rhint', T('한 손가락: 움직이기 · 톡: 클릭') + '\n' + T('두 손가락: 스크롤 · 두 손가락 톡: 오른쪽 클릭') + '\n' + T('톡 하고 다시 대고 끌기: 누른 채로 옮기기')));
        else pad.innerHTML = '<div class="rpic">' + iconHtml('touchpad') + '</div>';
        padTouch(pad);
        if (!rowH) return;
        var row = part(w, 'rrow');
        place(row, 0, w.H - rowH, w.W, rowH);
        clickBtns(row);
        for (var i = 0; i < 2; i++) row.childNodes[i].style.height = row.childNodes[i].style.lineHeight = rowH + 'px';
      },
      draw: function () {}
    },

    type: {
      make: function (w) {
        var h = part(w, 'wtype');
        addClass(w.el, 'noswipe');
        typeBox(h);
        if (w.W < 340) { addClass(h, 'slim'); h.getElementsByTagName('input')[0].setAttribute('placeholder', T('글 쓰기')); }
        h.style.top = Math.round((w.H - 60) / 2) + 'px';
      },
      draw: function () {}
    },

    keys: {
      make: function (w) {
        var g = 8, cols = w.W > w.H * 2.6 && w.W >= 480 ? 8 : w.W < 170 ? 2 : 4, rows = Math.max(1, Math.min(Math.ceil(16 / cols), Math.floor((w.H + g) / (44 + g))));
        var kw = (w.W - g * (cols - 1)) / cols, kh = (w.H - g * (rows - 1)) / rows;
        rmReady();
        for (var i = 0; i < cols * rows; i++) {
          var k = remoteKey(RM_KEYS[i]), x = i % cols, y = Math.floor(i / cols);
          place(k, Math.round(x * (kw + g)), Math.round(y * (kh + g)), Math.round(kw), Math.round(kh));
          k.style.lineHeight = Math.round(kh) + 'px';
          k.style.fontSize = Math.max(11, Math.min(20, Math.round(kw / 4.8))) + 'px';
          w.box.appendChild(k);
        }
      },
      draw: function () {}
    },

    clock: {
      make: function (w) { w.face = part(w, 'wcface'); w.date = part(w, 'wcdate'); if (w.opt.date === false) w.date.style.display = 'none'; if (moving()) onTap(w.el, sceneShow); },
      draw: function (w) {
        var now = new Date(), look = { style: w.opt.style || (deck.skin === 'radar' ? 'radar' : ''), font: w.opt.font, size: 'm' };
        if (!w.col) {
          var fg = window.getComputedStyle(w.box, null).color;
          w.col = { fg: fg, dim: 'rgba(128,128,128,0.10)', card: 'rgba(128,128,128,0.18)' };
          // drawn once at full size to learn its shape, then to fit
          var h1 = window.deckClock.draw(w.face, look, now, 1, false, w.col), w1 = w.face.firstChild.offsetWidth || 1;
          w.k = Math.min((w.W - w.U * 2) / w1, (w.H - w.U * (w.opt.date === false ? 2 : 4.2)) / h1);
        }
        var h = window.deckClock.draw(w.face, look, now, w.k, false, w.col);
        w.face.style.height = h + 'px';
        setTextEl(w.date, dateLine(now));
        w.box.style.paddingTop = Math.max(0, Math.round((w.H - h - (w.opt.date === false ? 0 : w.U * 2.2)) / 2)) + 'px';
      }
    },

    world: {
      make: function (w) {
        var z = (w.opt.zones || []).slice(0, Math.max(1, Math.floor(w.H / (w.U * 2.9))));
        w.rows = [];
        if (!z.length) { note(w, T('편집 화면에서 도시를 골라 주세요')); return; }
        for (var i = 0; i < z.length; i++) {
          var r = part(w, 'wzrow'), left = part(w, 'wzleft', r);
          r.style.height = Math.floor((w.H - w.U * 1.4) / z.length) + 'px';
          var inner = part(w, 'wzmid', left);
          inner.appendChild(div('wzname', z[i].name));
          w.rows.push({ z: z[i], sub: part(w, 'wzsub', inner), time: part(w, 'wztime', r) });
        }
      },
      draw: function (w) {
        var now = new Date();
        for (var i = 0; i < w.rows.length; i++) {
          var r = w.rows[i], t = zoneTime(r.z, now);
          setTextEl(r.time, t ? pad(t.h) + ':' + pad(t.m) : '--:--');
          setTextEl(r.sub, !t ? '' : t.day > 0 ? T('내일') : t.day < 0 ? T('어제') : T('오늘'));
        }
      }
    },

    weather: {
      make: function () {},
      draw: function (w) {
        var x = weather, ok = x && x.ok && x.temp !== null && x.temp !== undefined;
        if (same(w, JSON.stringify(x))) return;
        if (!ok) { note(w, x ? T('날씨를 못 받았어요') : T('설정에서 도시를 정해 주세요')); return; }
        var s = sky(x);
        w.box.innerHTML = '';
        if (w.H > w.W * 0.8) addClass(w.el, 'stack');
        var m = part(w, 'wwmid'), ic = part(w, 'wwic', m), t = part(w, 'wwtext', m);
        ic.innerHTML = iconHtml(s.icon);
        t.appendChild(div('wwtemp', x.temp + '°'));
        t.appendChild(div('wwsub', s.word + (x.hi !== null && x.lo !== null ? ' · ' + x.hi + '° / ' + x.lo + '°' : '')));
        if (x.name) t.appendChild(div('wwsub', x.name));
      }
    },

    media: {
      unit: function (W, H) { return W > H * 1.25 ? Math.min(W / 21, H / 9) : W / 15; },
      make: function (w) {
        addFx(w);
        var side = w.W > w.H * 1.25, P = Math.round(w.U);
        // beside each other when it is wide, else the cover over the words
        var btn = Math.max(40, Math.min(72, Math.round(w.H * (side ? 0.3 : 0.2))));
        var art = side ? Math.min(w.H - P * 2, Math.round(w.W * 0.42)) : Math.max(0, Math.min(w.W - P * 2, w.H - P * 3 - btn - Math.round(w.U * 3.4)));
        w.art = part(w, 'wmart');
        w.art.innerHTML = ICONS.note;
        w.art.style.width = w.art.style.height = art + 'px';
        w.art.style.left = (side ? P : Math.round((w.W - art) / 2)) + 'px';
        w.art.style.top = (side ? Math.round((w.H - art) / 2) : P) + 'px';
        if (art < 40) w.art.style.display = 'none';
        var info = part(w, 'wminfo');
        info.style.left = (side ? art + P * 2 : P) + 'px';
        info.style.top = (side ? Math.max(P, Math.round((w.H - w.U * 3.2 - btn) / 2 - w.U * 0.4)) : (art < 40 ? P : art + P * 1.5)) + 'px';
        w.title = part(w, 'wmtitle', info);
        w.artist = part(w, 'wmartist', info);
        var ctl = part(w, 'wmctl');
        ctl.style.left = info.style.left;
        ctl.style.height = btn + 'px';
        ctl.style.bottom = (side ? Math.max(P, Math.round((w.H - w.U * 3.2 - btn) / 2 - w.U * 0.4)) : P) + 'px';
        w.btns = [];
        for (var i = 0; i < 3; i++) {
          var c = part(w, 'wmbtn', ctl);
          c.style.height = btn + 'px';
          w.btns.push(c);
          mediaTap(c, i);
        }
        w.bar = part(w, 'wmfill', part(w, 'wmbar'));
        onTap(w.art, openPlayer);
        onTap(info, openPlayer);
      },
      draw: function (w) {
        var m = media, has = m && m.ok && m.active && m.title;
        setTextEl(w.title, has ? m.title : T('재생 중인 미디어가 없어요'));
        setTextEl(w.artist, has ? m.artist || m.app : '');
        w.bar.style.width = has && m.duration ? currentPos() / m.duration * 100 + '%' : '0';
        var key = !has ? 'none' : [m.playing, !!m.browser, m.art].join('|');
        if (same(w, key)) return;
        w.btns[0].innerHTML = has && m.browser ? ICONS.back10 : ICONS.prev;
        w.btns[1].innerHTML = has && m.playing ? ICONS.pause : ICONS.play;
        w.btns[2].innerHTML = has && m.browser ? ICONS.fwd10 : ICONS.next;
        w.art.style.backgroundImage = has && m.art ? 'url("' + withKey('/api/art?id=' + m.art) + '")' : '';
        w.art.className = 'wmart' + (has && m.art ? ' on' : '');
      }
    },

    // the whole player where there is room for its rows of buttons, else as "media"
    player: {
      unit: function (W, H) { return WG.media.unit(W, H); },
      make: function (w) {
        if (player || w.W < 440 || w.H < 400) { WG.media.make(w); w.small = true; addClass(w.el, 'wg-media'); return; }
        addClass(w.el, 'wghost');
        w.box.style.fontSize = '';
        buildPlayer({ el: w.box, W: w.W, H: w.H });
      },
      draw: function (w) { if (w.small) WG.media.draw(w); }
    },

    volume: {
      feed: 'sound',
      unit: function (W, H) { return H > W ? W / 9 : Math.min(W / 15, H / 5); },
      make: function (w) { w.t = soundHost(); w.chan = {}; w.target = w.opt.target || '__master'; },
      draw: function (w) {
        var list = channels(wgData.sound), a = null;
        if (!wgData.sound || handsOff(w)) return;
        for (var i = 0; i < list.length; i++) if (list[i].key === w.target) a = list[i];
        if (!a) { w.chan = {}; w.key = ''; note(w, (w.opt.name ? w.opt.name + '\n' : '') + T('지금은 꺼져 있어요')); return; }
        if (!same(w, a.key)) {
          w.box.innerHTML = '';
          var c = { key: a.key, name: a.name, volume: a.volume, muted: a.muted, noMute: a.noMute };
          w.chan[a.key] = c;
          volBar(w.t, c, part(w, 'wvfull'), w.H > w.W);
        }
        takeVolumes(w, [a]);
      }
    },

    mixer: {
      feed: 'sound',
      make: function (w) { w.t = soundHost(); w.chan = {}; w.top = gearHead(w, T('앱별 볼륨'), pickChannels); },
      draw: function (w) {
        var d = wgData.sound, list = [], all = channels(d), i, only = w.opt.apps;
        if (!d || handsOff(w)) return;
        if (only) all = all.filter(function (a) { return only.indexOf(a.key) >= 0; });
        // Rows must not jump about under a finger: each keeps its place, new ones come last, and one
        // that falls silent stays for a minute.
        var by = {}, order = [], now = Date.now();
        w.last = w.last || {};
        for (i = 0; i < all.length; i++) {
          if (only || all[i] === d.master || (all[i] !== d.mic && all[i].active)) w.last[all[i].key] = now;
          if (now - (w.last[all[i].key] || 0) < 60000) by[all[i].key] = all[i];
        }
        for (i = 0; i < (w.order || []).length; i++) if (by[w.order[i]]) { order.push(w.order[i]); }
        for (i = 0; i < all.length; i++) if (by[all[i].key] && order.indexOf(all[i].key) < 0) order.push(all[i].key);
        var P = Math.round(w.U * 0.7), room = w.H - w.top, most = Math.max(1, Math.floor((room - P) / (Math.max(48, w.U * 2.6) + P)));
        // no room for all: a silent one makes way first
        for (i = order.length - 1; i >= 0 && order.length > most; i--) if (w.last[order[i]] !== now) order.splice(i, 1);
        w.order = order;
        for (i = 0; i < Math.min(most, order.length); i++) list.push(by[order[i]]);
        var key = '';
        for (i = 0; i < list.length; i++) key += list[i].key + '|';
        if (!same(w, key)) {
          w.body.innerHTML = '';
          w.chan = {};
          var rh = Math.min(84, Math.floor((room - P * (list.length + 1)) / Math.max(1, list.length)));
          for (i = 0; i < list.length; i++) {
            var row = part(w, 'wxrow', w.body), a = list[i];
            row.style.height = rh + 'px';
            row.style.margin = P + 'px ' + P + 'px 0';
            w.chan[a.key] = { key: a.key, name: a.name, volume: a.volume, muted: a.muted, noMute: a.noMute };
            volBar(w.t, w.chan[a.key], row, false);
          }
          if (!list.length) w.body.appendChild(div('wgnote', (d && d.error) || T('소리를 내는 앱이 없어요')));
        }
        takeVolumes(w, list);
      }
    },

    status: {
      feed: 'status',
      make: function (w) { opens(w, 'status'); },
      draw: function (w) {
        var d = wgData.status, rows = [], show = w.opt.show && w.opt.show.length ? w.opt.show : ['cpu', 'mem', 'gpu', 'net'], i;
        if (!d) return;
        if (!d.ok) { note(w, d.error || T('상태를 읽지 못했어요')); w.key = ''; return; }
        for (i = 0; i < show.length; i++) {
          if (show[i] === 'cpu') rows.push(['CPU', Math.round(d.cpu) + '%', d.cpu]);
          else if (show[i] === 'mem') rows.push([T('메모리'), Math.round(d.mem_percent) + '%', d.mem_percent]);
          else if (show[i] === 'gpu' && d.gpu) rows.push(['GPU', Math.round(d.gpu.load || 0) + '%' + (d.gpu.temp ? ' · ' + Math.round(d.gpu.temp) + '°' : ''), d.gpu.load]);
          else if (show[i] === 'net') rows.push([T('네트워크'), '↓ ' + fmtBytes(d.down) + '/s', null]);
          else if (show[i] === 'disk' && d.disks && d.disks[0]) rows.push([d.disks[0].name, Math.round(d.disks[0].percent) + '%', d.disks[0].percent]);
        }
        rows = rows.slice(0, Math.max(1, Math.floor((w.H - w.U) / (w.U * 1.9))));
        var html = '', rh = Math.floor((w.H - w.U * 1.2) / Math.max(1, rows.length));
        for (i = 0; i < rows.length; i++) {
          html += '<div class="wsrow" style="height:' + rh + 'px"><div class="wsmid"><span class="wsname">' + esc(rows[i][0]) + '</span><span class="wsval">' + esc(rows[i][1]) + '</span>' +
            (rows[i][2] === null ? '' : meter(rows[i][2])) + '</div></div>';
        }
        if (!same(w, html)) w.box.innerHTML = html;
      }
    },

    fps: {
      feed: 'status',
      make: function (w) { opens(w, 'status'); },
      draw: function (w) {
        var f = wgData.status && wgData.status.fps;
        if (!wgData.status || same(w, JSON.stringify(f || null))) return;
        if (!f || f.error) { note(w, f && f.error === 'denied' ? T('PC에서 한 번 허락이 필요해요') : T('FPS를 읽지 못했어요'));
          if (f && f.error === 'denied') {
            var ok = div('wtbtn main', T('허락하기'));
            w.box.lastChild.appendChild(document.createElement('br'));
            w.box.lastChild.appendChild(ok);
            onTap(ok, allowFps);
          }
          return;
        }
        w.box.innerHTML = '';
        var m = part(w, 'wfmid');
        m.innerHTML = '<div class="wfnum">' + (f.fps === null ? '–' : Math.round(f.fps)) + '<span>FPS</span></div>';
        m.appendChild(div('wwsub', f.title || f.app || T('그리는 화면이 없어요')));
      }
    },

    obs: {
      make: function () {},
      draw: function (w) {
        if (same(w, JSON.stringify(obs))) return;
        if (!obs || !obs.ok) { removeClass(w.el, 'live'); note(w, T('OBS 꺼짐')); return; }
        (obs.record || obs.stream ? addClass : removeClass)(w.el, 'live');
        w.box.innerHTML = '';
        var m = part(w, 'wfmid');
        var state = obs.stream && obs.record ? T('방송 · 녹화 중') : obs.stream ? T('방송 중') : obs.record_paused ? T('녹화 일시정지') : obs.record ? T('녹화 중') : T('쉬는 중');
        m.appendChild(div('wobig', state));
        if (obs.scene) m.appendChild(div('wwsub', T('장면') + ' · ' + obs.scene));
      }
    },

    bookmarks: listWidget('bookmarks', 280, 240),
    windows: listWidget('windows', 280, 220),
    capture: listWidget('capture', 280, 240),
    memo: listWidget('memo', 260, 200),

    timer: {
      make: function (w) {
        if ((w.alone || w.H >= 520 || w.W >= 680) && hostPanel(w, 'timer', 340, 320)) return;
        var pomo = w.opt.mode === 'pomo', ms = (w.opt.minutes || 5) * 60000, m = part(w, 'wtmid');
        w.name = part(w, 'wtname', m);
        w.time = part(w, 'wttime', m);
        w.row = part(w, 'wtrow', m);
        w.go = part(w, 'wtbtn main', w.row);
        w.no = part(w, 'wtbtn', w.row);
        w.idle = function () { return !tm.end && !tm.left && !tm.pomo; };
        onTap(w.go, function () {
          if (tm.end) tmPause();
          else if (w.idle()) { if (pomo) pomoStart(); else tmStart(ms); }
          else tmStart(0);
          drawWidgets('timer');
        });
        onTap(w.no, function () { if (w.idle()) return; tmReset(); drawWidgets('timer'); });
      },
      draw: function (w) {
        if (w.hosted) return;
        var idle = w.idle(), pomo = w.opt.mode === 'pomo';
        setTextEl(w.name, idle ? (pomo ? T('뽀모도로') : T('타이머')) : tmName());
        setTextEl(w.time, countText(idle ? (pomo ? POMO.focus : w.opt.minutes || 5) * 60000 : tmLeft()));
        setTextEl(w.go, tm.end ? T('일시정지') : idle ? T('시작') : T('계속'));
        setTextEl(w.no, T('초기화'));
        w.no.style.opacity = idle ? '0.35' : '';
      }
    },

    notify: {
      feed: 'notify',
      make: function (w) { if (!hostPanel(w, 'notify', 420, 380)) w.list = part(w, 'wnlist'); },
      draw: function (w) {
        if (w.hosted) return;
        var d = wgData.notify, i;
        if (!d) return;
        var items = d.items || [], most = Math.max(1, Math.floor((w.H - w.U) / (w.U * 3.5)));
        var key = most + (d.error || '') + Math.floor((d.now || 0) / 60);
        for (i = 0; i < items.length; i++) key += '|' + items[i].id;
        if (same(w, key)) return;
        w.box.innerHTML = '';
        if (!items.length) { note(w, d.error || T('새 알림이 없어요')); return; }
        for (i = 0; i < items.length && i < most; i++) {
          var n = items[i], r = part(w, 'wnrow'), ic = part(w, 'wnic', r);
          if (n.icon) ic.style.backgroundImage = 'url("' + withKey('/api/notify/icon?id=' + n.icon) + '")';
          else { ic.className = 'wnic none'; ic.textContent = (n.app || '?').charAt(0).toUpperCase(); }
          r.appendChild(div('wnapp', n.app + ' · ' + ago((d.now || 0) - n.time)));
          r.appendChild(div('wntitle', n.title || n.body || ''));
          onTap(r, openFn(n.id, r));
        }
      }
    },

    chat: {
      make: function (w) {
        var el = w.box;
        if (w.alone || (w.W >= 380 && w.H >= 320)) {  // with room: a heading and how each site is doing
          addClass(w.el, 'wghost');
          w.box.style.fontSize = '';
          el = div('panel chat ' + (w.W < 560 ? 'slimhost' : 'inhost'));
          el.innerHTML = '<div class="phead"><span class="ptitle"></span><div class="chst"></div></div><div class="scroll chlist"></div>';
          el.firstChild.firstChild.textContent = T('채팅');
          w.box.appendChild(el);
        } else el.innerHTML = '<div style="display:none"><div></div></div><div class="scroll chlist wchat"></div>';
        buildChat(w, el);
      },
      draw: function () {}
    },

    photo: {
      make: function (w) {
        w.pics = [part(w, 'wppic'), part(w, 'wppic')];
        w.at = 0; w.front = 0; w.n = Math.floor(Math.random() * 1000);
        onTap(w.el, function () { w.at = 0; WG.photo.draw(w); });
      },
      draw: function (w) {
        if (!deck.photos) { if (!same(w, 'none')) note(w, T('설정의 시계 탭에서 사진 폴더를 정해 주세요')); return; }
        if (!ph.names.length || w.loading || (w.at && Date.now() - w.at < (deck.photos.seconds || 30) * 1000)) return;
        var img = new Image(), dpr = window.devicePixelRatio || 1;
        w.loading = true;
        w.at = Date.now();
        img.onload = function () {
          w.loading = false;
          var back = w.pics[1 - w.front], front = w.pics[w.front];
          back.style.backgroundImage = 'url("' + img.src + '")';
          back.style.opacity = '1';
          front.style.opacity = '0';
          w.front = 1 - w.front;
        };
        img.onerror = function () { w.loading = false; };
        // twice the widget's size at least one way, so the crop to fill it stays sharp
        img.src = withKey('/api/photo?name=' + encodeURIComponent(ph.names[w.n++ % ph.names.length]) + '&w=' + Math.round(Math.max(w.W, w.H) * dpr * 1.4) + '&h=' + Math.round(Math.max(w.W, w.H) * dpr * 1.4));
      }
    },

    numpad: {
      make: function (w) {
        // the page's own gap, so at 4 by 5 cells its keys line up with the buttons beside it
        var g = w.W > 300 && w.H > 300 ? GAP : 6, kw = (w.W - g * 3) / 4, kh = (w.H - g * 4) / 5;
        addClass(w.el, 'noswipe');
        for (var i = 0; i < PAD_KEYS.length; i++) {
          var k = PAD_KEYS[i], el = part(w, 'npk' + (/^\d$|^\.$/.test(k[0]) ? '' : k[0] === 'enter' ? ' enter' : ' op'));
          var h = (k[5] || 1) * (kh + g) - g;
          el.style.left = Math.round(k[2] * (kw + g)) + 'px';
          el.style.top = Math.round(k[3] * (kh + g)) + 'px';
          el.style.width = Math.round((k[4] || 1) * (kw + g) - g) + 'px';
          el.style.height = el.style.lineHeight = Math.round(h) + 'px';
          el.style.fontSize = Math.round(Math.min(kw, kh) * (k[0] === 'enter' ? 0.26 : 0.42)) + 'px';
          el.textContent = k[1];
          padKey(el, k[0]);
        }
      },
      draw: function () {}
    }
  };

  function outTile(w, d, x, y, W, H) {
    var el = part(w, 'wotile' + (d['default'] ? ' on' : '') + (H < 92 ? ' flat' : ''), w.body), full = d.full || d.name;
    place(el, x, y, W, H);
    el.innerHTML = '<div class="wpic">' + iconHtml(DEV_ICONS[d.kind] || 'volume') + '</div>';
    el.appendChild(div('wpname', d.name));
    onTap(el, function () {
      if (d['default']) { toast(T('사용 중 · ') + full, true); return; }
      soundCmd(w.t, { cmd: 'device', id: d.id }, el, T('출력 장치 · ') + full);
    });
  }

  function hdrRow(w, m, h, n) {
    var r = part(w, 'nsrow whrow' + (m.hdr ? ' on' : '') + (w.W < 180 ? ' tiny' : '')), mid = part(w, 'whmid', r);
    r.style.height = h + 'px';
    mid.appendChild(div('wntitle', n > 1 ? m.name : 'HDR'));
    if (n < 2 && w.W >= 180) mid.appendChild(div('wwsub', m.name));
    var sw = part(w, 'nsw', r);
    sw.innerHTML = '<i></i>';
    onTap(r, function () {
      request('POST', '/api/monitors', { cmd: 'hdr', id: m.id, on: !m.hdr }, function (st, data) {
        if (st === 200 && data && data.ok) monHost().draw(null, data);
        else { flash(w.el, false); toast((data && data.error) || T('PC에 연결할 수 없어요')); }
      });
    });
  }

  // the media widget's three buttons; a browser's video skips 10 seconds instead of tracks
  function mediaTap(el, i) {
    onTap(el, function () {
      var video = media && media.browser;
      request('POST', '/api/media', { cmd: i === 1 ? 'playpause' : i ? (video ? 'fwd10' : 'next') : (video ? 'back10' : 'prev') }, function (st, data) {
        if (!(st === 200 && data && data.ok)) { flash(el, false); toast((data && data.error) || T('PC에 연결할 수 없어요')); }
        if (data && data.media) setMedia(data.media);
      });
    });
  }

  // ------------------------------------------------------------ media player

  // host: { el, W, H }, a widget's place; without it, the whole page
  function buildPlayer(host) {
    var root = document.createElement('div');
    root.id = 'player';
    root.innerHTML =
      '<div class="bg" id="pl-bg"></div>' +
      '<div class="art" id="pl-artbox"><div class="noart">' + ICONS.note + '</div>' +
        '<div class="pic" id="pl-pic"></div><img id="pl-art"></div>' +
      // video's window buttons, as a pair in the top right corner of the page
      '<div class="corner" id="pl-corner">' +
        '<div class="ctl closetab video-only" id="pl-close">' + ICONS.closetab + '</div>' +
        '<div class="fs video-only" id="pl-fs">' + ICONS.full + '</div></div>' +
      '<div class="info" id="pl-info">' +
        '<div class="meta" id="pl-meta">' +
          '<div class="app" id="pl-app"></div>' +
          '<div class="title" id="pl-title"></div>' +
          '<div class="artist" id="pl-artist"></div>' +
          '<div class="album" id="pl-album"></div>' +
        '</div>' +
        '<div class="bottom" id="pl-bottom">' +
          '<div class="progress" id="pl-progress"><div class="track"><div class="fill" id="pl-fill"></div></div></div>' +
          '<div class="times"><span id="pl-pos">0:00</span><span class="rem" id="pl-dur">0:00</span></div>' +
          '<div class="tools">' +
            '<div class="group left music-only">' +
              '<div class="ctl small" id="pl-shuffle">' + ICONS.shuffle + '</div>' +
              '<div class="ctl small" id="pl-repeat">' + ICONS.repeat + '</div>' +
            '</div>' +
            '<div class="group left video-only">' +
              '<div class="speedcap"><div class="ctl speed" id="pl-slower">−</div>' +
                '<span class="speedlbl" id="pl-rate">' + T('속도') + '</span>' +
                '<div class="ctl speed" id="pl-faster">+</div></div>' +
              '<div class="ctl small" id="pl-ontop">' + ICONS.pin + '</div>' +
            '</div>' +
            '<div class="group right">' +
              '<div class="ctl small" id="pl-mute">' + ICONS.mute + '</div>' +
              '<div class="ctl small" id="pl-down">' + ICONS.down + '</div>' +
              '<span class="vollbl" id="pl-vol"></span>' +
              '<div class="ctl small" id="pl-up">' + ICONS.up + '</div>' +
            '</div>' +
          '</div>' +
          '<div class="controls">' +
            '<div class="ctl edge left" id="pl-back">' + ICONS.back10 + '</div>' +
            '<div class="ctl skip" id="pl-prev">' + ICONS.prev + '</div>' +
            '<div class="ctl main" id="pl-play">' + ICONS.play + '</div>' +
            '<div class="ctl skip" id="pl-next">' + ICONS.next + '</div>' +
            '<div class="ctl edge right" id="pl-fwd">' + ICONS.fwd10 + '</div>' +
          '</div>' +
        '</div>' +
      '</div>';
    (host ? host.el : $('grid')).appendChild(root);
    player = { root: root, host: host, art: null, playing: null, browser: null, fullscreen: false, modes: '', ontop: null };
    layoutPlayer();
    setVideoMode(false);

    // Safari 9 has no object-fit, so the cover is drawn as a background image:
    // square album art fills the box, wide video thumbnails fit inside it.
    var img = $('pl-art');
    img.onload = function () {
      var pic = $('pl-pic');
      if (!pic || !player || !player.art) return;  // the music stopped while it was on its way
      var ratio = img.naturalWidth / (img.naturalHeight || 1);
      pic.style.backgroundImage = 'url("' + img.src + '")';
      pic.style.backgroundSize = ratio > 0.9 && ratio < 1.1 ? 'cover' : 'contain';
      pic.style.display = 'block';
      $('pl-bg').style.backgroundImage = 'url("' + softBg(img) + '")';
      $('pl-bg').style.opacity = '1';
      // the cover's shape: square covers stay square, video frames up to 16:9
      var shape = ratio >= 1.1 ? Math.min(ratio, 16 / 9) : 1;
      if (player && player.artRatio !== shape) { player.artRatio = shape; layoutPlayer(); }
      tint(img);
    };
    img.onerror = function () {
      var pic = $('pl-pic');
      if (pic) pic.style.display = 'none';
      if (player && player.artRatio) { player.artRatio = 0; layoutPlayer(); }
    };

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
        if (st === 200 && data && data.ok) toast(data.ontop ? T('영상 윈도우를 항상 위에 뒀어요') : T('항상 위를 껐어요'), true);
        else { flash(el, false); toast((data && data.error) || T('PC에 연결할 수 없어요')); }
        if (data && data.media) setMedia(data.media);
      });
    });
    bindCmd('pl-shuffle', 'shuffle');
    bindCmd('pl-repeat', 'repeat');
    bindCmd('pl-mute', 'mute');
    bindRepeat('pl-down', 'voldown');
    bindRepeat('pl-up', 'volup');
    var prog = $('pl-progress');
    prog.addEventListener('touchend', function (e) {
      e.preventDefault();
      lastTouch = Date.now();
      seekTo(e.changedTouches[0].pageX);
    }, false);
    prog.addEventListener('click', function (e) { if (Date.now() - lastTouch > 800) seekTo(e.pageX); }, false);
  }

  function layoutPlayer() {
    var host = player.host, up = host ? 0 : TOP;
    var W = host ? host.W : viewW(), H = host ? host.H : window.innerHeight - BAR - TOP;
    var pad = Math.round(Math.min(W, H) * 0.06);
    var info = $('pl-info'), vw = Math.min(W - pad * 2, 760);
    // video has more buttons in its rows, and two more on top
    var small = host || H < 460;  // a phone on its side has as little height as a small widget
    (small && H < (player.browser ? 660 : 560) ? addClass : removeClass)(player.root, 'low');
    var tiny = player.browser && vw < 440, flat = player.browser && H < 380;
    (tiny ? addClass : removeClass)(player.root, 'tiny');  // speed and volume in two rows
    (flat ? addClass : removeClass)(player.root, 'flat');  // one row, and the title beside the corner buttons
    (vw < (player.browser ? 640 : 520) ? addClass : removeClass)(player.root, 'slim');  // a phone too, not only a small widget
    // no cover beside the controls, for music or video: the cover sits in the middle above the
    // title, and the title and the buttons take the middle of the page below it
    var box = $('pl-artbox'), r = (player && player.artRatio) || 0;
    addClass(player.root, 'stacked');  // the look, with or without a cover
    // video: the close / fullscreen pair takes the top right, so the picture and the title start
    // below it (a long title or a wide thumbnail would run under it)
    var lead = player.browser && !flat ? 64 + 12 : 0;
    // the cover gets what the title and the controls leave over
    var room = H - pad * 2 - lead - 18 - $('pl-bottom').offsetHeight - $('pl-meta').offsetHeight;
    if ((small || tiny) && room < 64) r = 0;  // no room for it: the words and the buttons matter more
    var th = r ? Math.max(small || tiny ? 64 : 96, Math.min(300, room, Math.floor(vw / r))) : 0;
    var bw = Math.round(th * r), top = (r ? pad + th + 18 : pad) + lead;
    box.style.display = r ? '' : 'none';
    box.style.width = bw + 'px';
    box.style.height = th + 'px';
    box.style.left = Math.floor((W - bw) / 2) + 'px';
    // the page reaches up under the translucent page tabs, so the blurred cover fills it all
    player.root.style.top = -up + 'px';
    box.style.top = (up + pad + lead) + 'px';
    $('pl-corner').style.top = (up + pad) + 'px';
    $('pl-corner').style.right = Math.floor((W - vw) / 2) + 'px';
    info.style.left = Math.floor((W - vw) / 2) + 'px';
    info.style.top = (up + top) + 'px';
    info.style.width = vw + 'px';
    info.style.height = (H - top - pad) + 'px';
    if (vw < 540) addClass(player.root, 'narrow'); else removeClass(player.root, 'narrow');
    spreadControls();
  }

  // prev / play / next sit in the middle of the row with -10 / +10 at its ends (hidden on a
  // narrow music layout). Spread them so the gaps between all of them are even, instead of a
  // fixed 14px that leaves them bunched up in a wide row.
  function spreadControls() {
    if (!player) return;
    var cw = $('pl-info').offsetWidth, prev = $('pl-prev'), play = $('pl-play'), next = $('pl-next');
    // video keeps -10 / +10 at the edges even when narrow
    var edges = player.browser || !hasClass(player.root, 'narrow');
    // four gaps either way: edge|prev|play|next|edge, or the two outer margins and the two inner gaps
    var used = 92 * 2 + 108 + (edges ? 96 * 2 : 0);
    var gap = Math.max(8, Math.min(72, Math.floor((cw - used) / 4)));
    play.style.margin = '0';
    prev.style.margin = '0 ' + gap + 'px 0 0';
    next.style.margin = '0 0 0 ' + gap + 'px';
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
    layoutPlayer(); // video's button row is wider, so the cover gives up some room
    fitMeta();
  }

  // Strip above the tabs on the key pages: cover, title / artist, and prev / play / next
  // (-10 / +10 for browser video, where prev / next do nothing useful).
  function updateNowBar(m, has) {
    var show = !!has && !player && !hasWidget('media') && !hasWidget('player');  // the widget says the same
    if (show !== nowShown) {
      nowShown = show;
      $('nowbar').style.display = show ? 'block' : 'none';
      $('grid').style.bottom = (BAR + (show ? NOWBAR : 0)) + 'px';
      if (deck && !(player && !player.host)) { render(); return; }  // keys resize to the space left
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

  // Shuffle / repeat buttons appear only when the app reports it accepts them, and go away while
  // the app itself has them switched off (Spotify: autoplay, music videos...).
  function showModes(m) {
    var key = m.browser ? 'video' : String(m.shuffle) + '|' + String(m.repeat) + '|' + !!m.shuffle_off + '|' + !!m.repeat_off;
    if (player.modes === key) return;
    player.modes = key;
    var sh = $('pl-shuffle'), rp = $('pl-repeat');
    var hasSh = m.shuffle !== null && m.shuffle !== undefined, hasRp = m.repeat !== null && m.repeat !== undefined;
    sh.style.display = hasSh && !m.shuffle_off ? '' : 'none';
    rp.style.display = hasRp && !m.repeat_off ? '' : 'none';
    if (m.shuffle) addClass(sh, 'on'); else removeClass(sh, 'on');
    if (m.repeat && m.repeat !== 'none') addClass(rp, 'on'); else removeClass(rp, 'on');
    rp.innerHTML = m.repeat === 'track' ? ICONS.repeat1 : ICONS.repeat;
    // by what the app has, not what shows now: the volume buttons stay put when those two go
    var split = m.browser || hasSh || hasRp;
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

  // volume up / down: held, they keep going (see onRepeat)
  function bindRepeat(id, cmd) {
    var el = $(id);
    onRepeat(el, function (next) {
      request('POST', '/api/media', { cmd: cmd }, function (st, data) {
        var ok = st === 200 && data && data.ok;
        if (data && data.media) setMedia(data.media);
        if (!ok) { flash(el, false); toast((data && data.error) || T('PC에 연결할 수 없어요')); return; }
        next();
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

  // Whether the theme writes in dark letters (the light ones do); the player's background follows.
  function darkInk() {
    var c = (window.getComputedStyle($('pl-title')).color.match(/[\d.]+/g) || [255, 255, 255]);
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] < 128;
  }

  // Album colour, darkened, becomes the page background.
  // The page background: the cover shrunk to a few pixels on a canvas, darkened and made more
  // colourful there, then stretched over the page, which smooths it into a blur. A CSS blur
  // filter this size took the iPad 2 seconds to redraw, holding up taps and the screen with it.
  // Under dark letters it is made pale instead.
  function softBg(img) {
    try {
      var pale = darkInk(), n = 12, c = document.createElement('canvas');
      c.width = n; c.height = n;
      var x = c.getContext('2d');
      x.drawImage(img, 0, 0, n, n);
      var im = x.getImageData(0, 0, n, n), d = im.data;
      for (var i = 0; i < d.length; i += 4) {
        var r = d[i], g = d[i + 1], b = d[i + 2], l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        if (pale) {
          // toward white (or down from it) to a brightness between 205 and 230
          var to = 205 + l / 255 * 25, up = l < to, m = up ? (to - l) / (255 - l) : to / l;
          d[i] = up ? r + (255 - r) * m : r * m;
          d[i + 1] = up ? g + (255 - g) * m : g * m;
          d[i + 2] = up ? b + (255 - b) * m : b * m;
          continue;
        }
        // saturate 1.5, then brightness 0.55; a pale cover goes darker still, or the white
        // buttons over it would fade into it
        r = Math.max(0, Math.min(255, l + (r - l) * 1.5)) * 0.55;
        g = Math.max(0, Math.min(255, l + (g - l) * 1.5)) * 0.55;
        b = Math.max(0, Math.min(255, l + (b - l) * 1.5)) * 0.55;
        l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        var k = l > 60 ? (60 + (l - 60) * 0.3) / l : 1;
        d[i] = r * k; d[i + 1] = g * k; d[i + 2] = b * k;
      }
      x.putImageData(im, 0, 0);
      return c.toDataURL('image/png');
    } catch (e) {
      return img.src;
    }
  }

  function tint(img) {
    try {
      var c = document.createElement('canvas');
      c.width = 8; c.height = 8;
      var x = c.getContext('2d');
      x.drawImage(img, 0, 0, 8, 8);
      var d = x.getImageData(0, 0, 8, 8).data, r = 0, g = 0, b = 0, n = d.length / 4;
      for (var i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
      var pale = darkInk(), k = pale ? 0.15 : 0.32, to = pale ? [240, 240, 240] : [17, 19, 22];
      if (player) {
        player.root.style.backgroundColor = 'rgb(' + Math.round(r / n * k + to[0] * (1 - k)) + ',' +
          Math.round(g / n * k + to[1] * (1 - k)) + ',' + Math.round(b / n * k + to[2] * (1 - k)) + ')';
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
    // time left, as music apps show it under the bar
    setText('pl-dur', '-' + fmtTime(Math.max(0, (media.duration || 0) - pos)));
  }

  function setMedia(m) {
    media = m;
    mediaAt = Date.now();
    updateMedia();
  }

  function noArt() {
    $('pl-art').removeAttribute('src');  // old Safari sends no load event when the same address is set again
    $('pl-pic').style.display = 'none';
    $('pl-bg').style.opacity = '0';
    player.root.style.backgroundColor = '';
    if (player.artRatio) { player.artRatio = 0; layoutPlayer(); }
  }
  function updateMedia() {
    var m = media, has = m && m.ok && m.active && m.title;
    var line = has ? (m.title + (m.artist ? ' · ' + m.artist : '')) : '';

    updateNowBar(m, has);
    setText('n-now', line);
    drawWidgets('media');
    drawWidgets('player');

    if (!player) return;
    if (!m || !m.ok || !m.active) {
      setVideoMode(false);
      setText('pl-app', '');
      setText('pl-title', !m || !m.ok ? T('미디어 정보를 가져오지 못했어요') : T('재생 중인 미디어가 없어요'));
      setText('pl-artist', !m || !m.ok ? ((m && m.error) || T('PC 연결을 확인해 주세요'))
        : T('PC에서 스포티파이나 유튜브를 틀면 여기에 나와요'));
      setText('pl-album', '');
      // nor the last cover, or a pause button for nothing
      if (player.playing) { player.playing = false; $('pl-play').innerHTML = ICONS.play; }
      if (player.art) { player.art = ''; noArt(); }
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
    // the speed between - and +, when the app reports it (browsers do); otherwise just the word
    // (a paused video may stop reporting it: keep showing the last one)
    if (m.rate) player.rate = m.rate;
    setText('pl-rate', player.rate ? (Math.round(player.rate * 100) / 100) + '×' : T('속도'));
    if (player.fullscreen !== !!m.fullscreen) {
      player.fullscreen = !!m.fullscreen;
      $('pl-fs').innerHTML = m.fullscreen ? ICONS.unfull : ICONS.full;
    }
    // the playing app's own mixer level, between - and + (none when the PC can't tell)
    var vol = $('pl-vol'), hasVol = typeof m.volume === 'number';
    vol.style.display = hasVol ? '' : 'none';
    setText('pl-vol', hasVol ? String(m.volume) : '');
    if (m.muted) { addClass(vol, 'muted'); addClass($('pl-mute'), 'on'); }
    else { removeClass(vol, 'muted'); removeClass($('pl-mute'), 'on'); }
    // video: previous / next video only where the site has them (YouTube, Shorts, playlists);
    // otherwise the place stays empty so play keeps the middle
    $('pl-prev').style.visibility = !m.browser || m.can_prev ? '' : 'hidden';
    $('pl-next').style.visibility = !m.browser || m.can_next ? '' : 'hidden';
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
        noArt();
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
        setOnline(true);
        if (build === null) build = data.build;
        else if (data.build && data.build !== build) { location.reload(); return; }
        if (data.lang && data.lang !== LANG) { location.reload(); return; }
        lights = data.lights || {};
        obs = data.obs || null;
        discord = data.discord || null;
        weather = data.weather || null;
        pcState = data.pc || null;
        if (data.media) setMedia(data.media);
        if (data.notify) {
          appCounts = data.notify.apps || {};
          if (data.notify.count !== notifyCount) { notifyCount = data.notify.count; setBadge(); }
          checkBanner(data.notify.latest);
        }
        showUpdate(data.update);
        if (deck) checkWinDone(data.windone);
        askDisplay(data.display);
        // the editor's "show on the tablet" button: the idle clock now (the first number seen is only noted)
        if (typeof data.showClock === 'number') {
          if (showClockSeen !== null && data.showClock > showClockSeen) { clockNow = true; tick(); }
          showClockSeen = data.showClock;
        }
        if (deck && data.version !== deck.version) loadDeck(); else applyLights();
        $('fpause').style.display = deck && deck.autopage && followPaused() ? 'block' : 'none';
        if (deck && deck.autopage && data.front) followFront(data.front);
      } else if (++failures >= 2) {
        setOnline(false);
      }
      setTimeout(poll, player ? 1000 : 2000);
    });
  }

  // "autopage": when another program comes to the front on the PC, open the page (or menu item)
  // whose buttons drive it. Only on a change of program, and not while the tablet is being used,
  // so a page picked by hand stays put until the user switches programs again.
  // It asks first: a box at the top counts down 10 seconds and then turns, unless the user says
  // to stay, or never to ask on this tab (the tab gets "stay" in deck.json; the editor undoes it).
  var followed = null, ask = null, ASK_SECONDS = 10;

  function followFront(app) {
    if (app === followed) return;
    if (Date.now() - lastActivity < 4000 || sheet || pairing || es || document.getElementsByClassName('wopts').length) return;  // try again on a later poll
    followed = app;
    closeAsk();  // a question about the program before is out of date
    var here = whereNow(), t = frontTarget(app);
    if (followPaused() || here.obj.stay || !t || isAt(t)) return;
    askFollow(t, here);
  }

  // The open page, or its open menu item: { page, sec (null without a menu), obj (its deck entry) }.
  function whereNow() {
    var p = deck.pages[page];
    if (p.sections && p.sections.length) { var s = sectionOf(page); return { page: page, sec: s, obj: p.sections[s] }; }
    return { page: page, sec: null, obj: p };
  }

  function isAt(t) {
    return t.page === page && (t.sec === null || sectionOf(page) === t.sec);
  }

  function moveTo(t) {
    if (t.sec !== null) {
      var e = entryOf(menuEntries(deck.pages[t.page].sections), t.sec);
      remember('deck.sec.' + t.page, t.sec);
      if (e.members.length > 1) remember('deck.grp.' + t.page + '.' + e.name, t.sec);
    }
    if (t.page !== page) go(t.page); else render();
  }

  function askFollow(t, here) {
    var name = t.sec !== null ? deck.pages[t.page].sections[t.sec].name : deck.pages[t.page].name;
    var el = $('ask'), left = ASK_SECONDS;
    el.innerHTML = '';
    el.appendChild(div('ak-title', T('자동으로 넘어가도록 설정하셨습니다')));
    var sub = div('ak-sub', T('{n}초 뒤 {name} 화면으로 전환됩니다', { n: left, name: name }));
    el.appendChild(sub);
    var row = div('ak-btns'), stay = div('pill', T('여기 머물기')), now = div('pill ak-go', T('지금 넘어가기')),
      never = div('pill', T('이 탭에서는 묻지 않기')), off = div('pill', T('잠시 끄기'));
    row.appendChild(stay); row.appendChild(now); row.appendChild(never); row.appendChild(off);
    el.appendChild(row);
    el.style.display = 'block';
    timeBar(el, ASK_SECONDS * 1000);
    // the user may have moved on by hand meanwhile: then the countdown doesn't drag them off
    var stillHere = function () { return page === here.page && (here.sec === null || sectionOf(page) === here.sec); };
    ask = { timer: setInterval(function () {
      left -= 1;
      if (left > 0) { sub.textContent = T('{n}초 뒤 {name} 화면으로 전환됩니다', { n: left, name: name }); return; }
      closeAsk();
      if (stillHere()) moveTo(t);
    }, 1000) };
    onTap(stay, closeAsk);
    onTap(now, function () { closeAsk(); moveTo(t); });
    onTap(never, function () {
      closeAsk();
      here.obj.stay = true;
      request('POST', '/api/stay', { page: here.page, section: here.sec, value: true }, function (st, data) {
        if (st === 200 && data && data.ok) toast(T('이 탭에서는 다시 묻지 않아요 · 편집기에서 되돌릴 수 있어요'), true);
        else toast((data && data.error) || T('PC에 연결할 수 없어요'));
      });
    });
    // nothing follows until the pill at the top is tapped (kept on this tablet only)
    onTap(off, function () { closeAsk(); setFollowPaused(true); });
  }

  function followPaused() { return recall('deck.follow.paused') === '1'; }

  function setFollowPaused(on) {
    remember('deck.follow.paused', on ? '1' : '');
    $('fpause').style.display = on ? 'block' : 'none';
    toast(on ? T('페이지 넘기기를 잠시 껐어요 · 위의 표시를 누르면 다시 켜져요') : T('페이지 넘기기를 다시 켰어요'), true);
  }

  function closeAsk() {
    if (!ask) return;
    clearInterval(ask.timer);
    ask = null;
    $('ask').style.display = 'none';
  }

  // The current page's menu items first, then the pages in order.
  function frontTarget(app) {
    var has = function (x) { return x && x.apps && x.apps.indexOf(app) >= 0; };
    var order = [page], i, j;
    for (i = 0; i < deck.pages.length; i++) if (i !== page) order.push(i);
    for (i = 0; i < order.length; i++) {
      var p = deck.pages[order[i]];
      if (p.hidden) continue;
      if (p.sections && p.sections.length) {
        for (j = 0; j < p.sections.length; j++) if (!p.sections[j].noFollow && !p.sections[j].hidden && has(p.sections[j])) return { page: order[i], sec: j };
      } else if (!p.noFollow && has(p)) {
        return { page: order[i], sec: null };
      }
    }
    return null;
  }

  // ------------------------------------------------------------ clock and night screen

  function minutes(hhmm) { var p = hhmm.split(':'); return parseInt(p[0], 10) * 60 + parseInt(p[1], 10); }

  // The idle screen: a clock, the date and what's playing, on black. It comes up when the tablet
  // has not been touched for deck.idle minutes (10 if not set, 0 = never), or for 3 minutes in
  // the night hours (deck.night), dimmer then, and when the PC has been off for half a minute.
  // The first touch only wakes it.
  var driftAt = 0;

  function dateLine(d) { return dayText(d); }

  // Whether the idle screen drifts: deck.clock.move if set in the editor; otherwise only where the
  // screen might be OLED. An iPad on iOS 12 or older is always LCD (the first OLED iPad came with
  // iPadOS 17, and newer iPads don't say their model), so those keep still.
  function clockMoves() {
    var m = deck && deck.clock && deck.clock.move;
    if (m === true || m === false) return m;
    var ua = navigator.userAgent, ios = parseInt((/OS (\d+)_/.exec(ua) || [])[1], 10) || 0;
    return !(/iPad|iPhone|iPod/.test(ua) && ios && ios <= 12);
  }

  function idleMinutes() {
    var v = deck && deck.idle;
    return typeof v === 'number' ? v : 10;
  }

  // ---- photo frame (deck.photos, set in the editor's clock tab): pictures from a folder on the
  // PC behind the idle clock in the daytime, a new one every deck.photos.seconds. The PC makes
  // each one fit this screen. The last PH_KEEP stay loaded here, so the frame keeps turning
  // through those while the PC is off.
  var PH_KEEP = 12;
  var ph = { names: [], pos: 0, listAt: 0, listing: false, loading: false, ready: [], k: 0, at: 0, front: 0, on: false };

  function photoList() {
    ph.listing = true;
    ph.listAt = Date.now();
    request('GET', '/api/photos', null, function (status, d) {
      ph.listing = false;
      if (status !== 200 || !d || !d.ok || !d.list) return;
      var names = d.list.slice(), i, j, t;
      for (i = names.length - 1; i > 0; i--) { j = Math.floor(Math.random() * (i + 1)); t = names[i]; names[i] = names[j]; names[j] = t; }
      ph.names = names;
      ph.pos = 0;
    });
  }

  function photoLoad() {
    if (ph.loading || !ph.names.length) return;
    var name = ph.names[ph.pos % ph.names.length], i;
    ph.pos++;
    for (i = 0; i < ph.ready.length; i++) if (ph.ready[i].name === name) return;
    var dpr = window.devicePixelRatio || 1, img = new Image();
    var w = Math.round(window.innerWidth * dpr), h = Math.round(window.innerHeight * dpr);
    ph.loading = true;
    img.onload = function () {
      ph.loading = false;
      ph.ready.push({ name: name, img: img });
      if (ph.ready.length > PH_KEEP) ph.ready.shift();
    };
    img.onerror = function () { ph.loading = false; };
    img.src = withKey('/api/photo?name=' + encodeURIComponent(name) + '&w=' + w + '&h=' + h);
  }

  function photoShow(on) {
    if (on !== ph.on) {
      ph.on = on;
      $('n-photos').style.display = on ? 'block' : 'none';
      $('night').className = $('night').className.replace(/ ?photo/g, '') + (on ? ' photo' : '');
      if (on) ph.at = 0;
    }
  }

  // called by tick; idle: the idle screen is up in the daytime
  function photoTick(idle) {
    var p = deck && deck.photos;
    if (!p) {
      if (ph.names.length || ph.ready.length) { ph.names = []; ph.ready = []; }
      photoShow(false);
      return;
    }
    if (!ph.listing && (!ph.listAt || Date.now() - ph.listAt > 600000)) photoList();
    // a couple ready before the idle screen comes up, then one more for each picture shown
    if (ph.ready.length < (idle ? PH_KEEP : 2)) photoLoad();
    photoShow(idle && ph.ready.length > 0);
    if (!ph.on || Date.now() - ph.at < (p.seconds || 30) * 1000) return;
    ph.at = Date.now();
    var item = ph.ready[ph.k % ph.ready.length];
    ph.k++;
    var layers = [$('n-ph0'), $('n-ph1')], back = layers[1 - ph.front], front = layers[ph.front];
    if (front.firstChild && front.firstChild === item.img) return;  // only one picture
    while (back.firstChild) back.removeChild(back.firstChild);
    // fit the screen as it is now (the tablet may have turned since the picture came)
    var im = item.img, dpr = window.devicePixelRatio || 1;
    var f = Math.min(window.innerWidth / (im.naturalWidth / dpr), window.innerHeight / (im.naturalHeight / dpr), 1);
    im.style.width = Math.round(im.naturalWidth / dpr * f) + 'px';
    im.style.height = Math.round(im.naturalHeight / dpr * f) + 'px';
    back.appendChild(im);
    back.style.opacity = '1';
    front.style.opacity = '0';
    ph.front = 1 - ph.front;
    photoLoad();
  }

  function tick() {
    var now = new Date();
    sceneTick(now);
    var wx = weather && weather.ok && weather.temp !== null && weather.temp !== undefined ? '   ' + sky(weather).word + ' ' + weather.temp + '°' : '';
    setText('n-date', dateLine(now) + wx);
    var n = deck && deck.night, idle = Date.now() - lastActivity, night = false, show;
    if (n && n.start && n.end) {
      var m = now.getHours() * 60 + now.getMinutes(), s = minutes(n.start), e = minutes(n.end);
      night = s < e ? (m >= s && m < e) : (m >= s || m < e);
    }
    var mins = idleMinutes();
    // no PC for half a minute (and not just touched): a desk clock until the PC is back
    var pcOff = offlineSince && Date.now() - offlineSince > 30000 && idle > 30000;
    show = !!deck && !pairing && (clockNow || pcOff || (night && idle > 180000) || (mins > 0 && idle > mins * 60000));
    if (show !== nightOn) {
      nightOn = show;
      driftAt = 0;
      $('night').style.display = show ? 'block' : 'none';
      if (show) drawAlarm(); else hideAlarmPanel();
      driftAt = 0;
    }
    photoTick(show && !night);
    if (!show) return;
    $('night').className = (night ? '' : 'day') + (ph.on ? ' photo' : '');
    drawAlarm();
    if (window.deckClock) {
      var ch = window.deckClock.draw($('n-clock'), deck.clock, now, 1, night);
      $('n-clock').style.top = (30 - ch) + 'px';
      // centre the clock and the date on the screen; the song, timer and alarm lines hang below
      $('n-box').style.marginTop = -Math.round((108 - ch) / 2) + 'px';  // 108: the date's foot (36 + 42) + 30
    }
    // move to a new spot about once a minute, within a box that keeps it on screen (OLED burn-in);
    // screens that can't burn in (see clockMoves) stay put in the middle
    if (Date.now() - driftAt > 60000) {
      driftAt = Date.now();
      var moves = clockMoves();
      var dx = moves ? Math.round((Math.random() - 0.5) * Math.min(70, window.innerWidth * 0.1)) : 0;
      var dy = moves ? Math.round((Math.random() - 0.5) * Math.min(70, window.innerHeight * 0.1)) : 0;
      var tr = 'translate(' + dx + 'px,' + dy + 'px)', box = $('n-box');
      box.style.webkitTransform = tr;
      box.style.transform = tr;
      var al = $('n-alarm');  // the alarm line moves along (only sideways and up: it sits at the bottom)
      tr = 'translate(' + dx + 'px,' + Math.min(0, dy) + 'px)';
      al.style.webkitTransform = tr;
      al.style.transform = tr;
    }
  }

  function activity(e) {
    if (nightOn && e && alarmUi(e.target)) return;  // setting the alarm keeps the idle screen up
    lastActivity = Date.now();
    clockNow = false;
    if (nightOn) tick();
  }

  request('POST', '/api/clientlog', { msg: 'client started ' + window.innerWidth + 'x' + window.innerHeight, line: 0, page: -1 }, function () {});
  try { page = parseInt(localStorage.getItem('deck.page') || '0', 10) || 0; } catch (e) { page = 0; }
  document.addEventListener('touchstart', activity, true);
  document.addEventListener('mousedown', activity, true);
  document.addEventListener('touchstart', swipeStart, true);
  document.addEventListener('touchend', swipeEnd, true);
  document.addEventListener('touchcancel', function () { swipe = null; }, true);
  // The page itself never scrolls; only lists marked .scroll (the menu, the side tabs,
  // notifications) do, and only while they have somewhere to go. A list already at its top or
  // bottom, or one that fits, would hand the drag on to the page, which then slides as a whole.
  var touchX = 0, touchY = 0;
  // Chrome (Android) ignores preventDefault in a document's touch handlers unless they are
  // registered as not passive; Safari 9 doesn't know the option, so it gets plain capture.
  var activeOpt = false;
  try {
    window.addEventListener('test', null, Object.defineProperty({}, 'passive', { get: function () { activeOpt = { passive: false }; return false; } }));
  } catch (err) { /* old browser */ }
  document.addEventListener('touchstart', function (e) {
    if (e.touches.length) { touchX = e.touches[0].clientX; touchY = e.touches[0].clientY; }
  }, activeOpt || false);
  document.addEventListener('touchmove', function (e) {
    var t = e.touches[0], dx = t ? t.clientX - touchX : 0, dy = t ? t.clientY - touchY : 0;
    for (var n = e.target; n && n !== document; n = n.parentNode) {
      if (hasClass(n, 'hscroll')) {
        var across = Math.abs(dx) >= Math.abs(dy);
        if (across && n.scrollWidth > n.clientWidth) return;
        break;
      }
      if (hasClass(n, 'scroll')) {
        var room = n.scrollHeight - n.clientHeight;
        if (room > 0 && ((dy > 0 && n.scrollTop > 0) || (dy < 0 && n.scrollTop < room) || dy === 0)) return;
        break;
      }
    }
    e.preventDefault();
  }, activeOpt || false);
  $('night').addEventListener('touchend', function (e) { e.preventDefault(); lastTouch = Date.now(); }, false);
  onTap($('bn-x'), hideBanner);
  onTap($('banner'), function () {
    hideBanner();
    if (bannerId !== null) notifyCmd({ cmd: 'open', id: bannerId }, $('banner'), T('PC에서 앱을 열었어요'));
  });
  function openPlayer() { var i = deck ? pageOf('player') : -1; if (i >= 0 && i !== page) go(i); }
  onTap($('nb-art'), openPlayer);
  onTap($('nb-text'), openPlayer);
  $('fpause').textContent = T('페이지 넘기기 꺼짐 · 다시 켜기');
  onTap($('fpause'), function () { setFollowPaused(false); });
  bindCmd('nb-prev', function () { return nowVideo ? 'back10' : 'prev'; });
  bindCmd('nb-play', 'playpause');
  bindCmd('nb-next', function () { return nowVideo ? 'fwd10' : 'next'; });
  $('nb-vol').innerHTML = window.deckIconSvg ? window.deckIconSvg('soundset') : '';
  onTap($('nb-vol'), openSheet);
  // the gear slot: icon, name, and the connection dot on the icon's corner
  // the gear slot: the editor; while the PC can't be reached, a big red X that says so
  var svg = function (n) { return window.deckIconSvg ? window.deckIconSvg(n) : ''; };
  $('editbtn').innerHTML = '<div class="ticon online">' + svg('gear') + '</div><div class="ticon offline">' + svg('x') +
    '</div><div class="tlabel" id="edit-label"></div>';
  $('editbtn').appendChild($('dot'));
  setOnline(true);
  onTap($('editbtn'), editMenu);
  window.addEventListener('resize', render, false);
  window.addEventListener('orientationchange', function () { setTimeout(render, 300); }, false);
  setInterval(function () { if (media && media.playing) { if (player) progress(); drawWidgets('media'); drawWidgets('player'); } fxRun(); drawWidgets('clock'); drawWidgets('world'); }, 500);
  setInterval(tick, 5000);
  setInterval(tmCheck, 250);
  onTap($('ring'), ringStop);
  onTap($('r-snooze'), function () {
    alarm.snooze = Date.now() + 5 * 60000;
    alarmSave();
    ringStop();
  });
  onTap($('n-alarm'), showAlarmPanel);
  onTap($('ap-h+'), function () { alarmShift(1, 0); });
  onTap($('ap-h-'), function () { alarmShift(-1, 0); });
  onTap($('ap-m+'), function () { alarmShift(0, 5); });
  onTap($('ap-m-'), function () { alarmShift(0, -5); });
  onTap($('ap-on'), function () { alarm.on = !alarm.on; alarm.snooze = 0; alarm.last = ''; audioUnlock(); alarmSave(); });
  onTap($('ap-done'), hideAlarmPanel);
  if (param('k')) {
    // an old bookmark with the key in it: keep the key, drop it from the address
    remember('deck.key', key);
    try { history.replaceState(null, '', location.pathname); } catch (e) { /* old browser */ }
  }
  readLink();
  if (!key) showPair();
  else homeGuide();
  loadDeck();
  poll();
  tick();
}());

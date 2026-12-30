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
    try { return !!(window.matchMedia && (window.matchMedia('(display-mode: standalone)').matches || window.matchMedia('(display-mode: fullscreen)').matches)); } catch (e) { return false; }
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
      // Samsung Internet (the Galaxy's own browser) keeps it under "Add page to" in its bottom menu
      if (/SamsungBrowser/.test(ua)) steps = [T('아래쪽 메뉴(≡)를 누르세요'), T('\'현재 페이지 추가\'를 누르세요'), T('\'홈 화면\'을 고르세요')];
      else steps = [T('브라우저 오른쪽 위 메뉴(⋮)를 누르세요'), T('\'홈 화면에 추가\' 또는 \'앱 설치\'를 누르세요'), T('\'추가\'를 누르세요')];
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
      pairing.err.textContent = data ? (data.error || T('연결하지 못했어요')) : T('PC에 연결할 수 없어요');
    });
  }

  // ------------------------------------------------------------ deck

  function loadDeck() {
    request('GET', '/api/deck', null, function (st, data) {
      if (st === 401) return;  // the pairing screen is up
      if (st !== 200 || !data) { setTimeout(loadDeck, 3000); return; }
      deck = data;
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

  function playerPage() {
    if (!deck) return -1;
    for (var i = 0; i < deck.pages.length; i++) if (deck.pages[i].type === 'player' && !deck.pages[i].hidden) return i;
    return -1;
  }

  function render() {
    if (!deck) return;
    $('grid').innerHTML = '';
    nodes = [];
    player = null;
    panel = null;
    tmEls = null;
    if (rm && rm.drag) rmSend({ up: 'left' });  // never leave the PC's button held
    rm = null;
    var p = deck.pages[page];
    layoutBar();
    renderPageTabs();
    if (p.type === 'player') buildPlayer();
    else if (p.type === 'notify' || p.type === 'sound' || p.type === 'status' || p.type === 'bookmarks' || p.type === 'windows' || p.type === 'monitors' || p.type === 'capture') buildPanel(p.type, 0);
    else if (p.type === 'timer') buildTimer();
    else if (p.type === 'remote') buildRemote();
    else if (p.type === 'memo') buildMemo();
    else if (p.type === 'chat') buildChat();
    else if (p.sections && p.sections.length) buildMenu(p);
    else buildGrid(p, 0, null);
    renderTabs();
    setBadge();
    applyLights();
    updateMedia();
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
      RAIL = RAILCOLS * TILEW + TABGAP * (RAILCOLS + 1);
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
        var mt = deck.pages[e.members[j]].type;
        if (mt !== 'notify' && mt !== 'windows') continue;
        var bd = document.createElement('span');
        bd.className = 'tbadge';
        bd.id = mt === 'notify' ? 'notify-badge' : 'win-badge';
        t.appendChild(bd);
      }
      placeTile(t, cells[i], n, s, false);
      tabs.appendChild(t);
      onTap(t, goEntry(e));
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
      onTap(it, pickEntry(e, secs));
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
    if (secs[cur].type === 'bookmarks') buildPanel('bookmarks', navW);
    else if (secs[cur].type === 'chat') buildChat(navW, top);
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
    if (b) {
      b.textContent = notifyCount > 99 ? '99+' : String(notifyCount);
      b.style.display = notifyCount > 0 ? 'block' : 'none';
    }
    b = $('win-badge');
    if (b) {
      b.textContent = String(winDone.length);
      b.style.display = winDone.length > 0 ? 'block' : 'none';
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
    if (fresh && hasWindowsPage()) toast(T('작업이 끝났어요: ') + (fresh.title || fresh.app), true);
  }

  function hasWindowsPage() {
    for (var i = 0; i < deck.pages.length; i++) if (deck.pages[i].type === 'windows') return true;
    return false;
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
      // sleep beside it: a second tap within 3 s puts the PC to sleep
      var nap = btn.cloneNode(false), napArmed = null;
      nap.id = 'pw-sleep';
      nap.textContent = T('절전');
      nap.style.marginRight = '10px';
      btn.parentNode.appendChild(nap);  // floats to the left of PC 종료
      onTap(nap, function () {
        if (!napArmed) {
          addClass(nap, 'on');
          nap.textContent = T('한 번 더 누르면 절전');
          napArmed = setTimeout(function () { napArmed = null; removeClass(nap, 'on'); nap.textContent = T('절전'); }, 3000);
          return;
        }
        clearTimeout(napArmed);
        napArmed = null;
        removeClass(nap, 'on');
        nap.textContent = T('절전');
        powerCmd({ cmd: 'sleep' }, nap, T('PC를 절전 모드로 바꿔요'));
      });
    } else if (type === 'capture') {
      el.firstChild.firstChild.textContent = T('스크린샷');
      btn.textContent = T('폴더 열기');
      onTap(btn, function () { captureCmd({ cmd: 'folder' }, btn); });
      // changing the folder sits beside opening it
      var change = btn.cloneNode(false);
      change.textContent = T('폴더 바꾸기');
      change.style.marginRight = '10px';
      btn.parentNode.appendChild(change);  // floats to the left of 폴더 열기
      onTap(change, function () { captureCmd({ cmd: 'pick-folder' }, change, function () { toast(T('PC에 뜬 창에서 폴더를 고르세요'), true); }); });
    } else {
      el.firstChild.firstChild.textContent = { sound: T('소리'), bookmarks: T('즐겨찾기'), windows: T('윈도우 제어'), monitors: T('모니터') }[type];
      btn.style.display = 'none';
      if (type === 'sound' || type === 'monitors') addClass(el, 'nohead');  // the page tab above already says 소리; the mixer gets the room
    }
    panelPoll(panel);
  }

  function panelPoll(p) {
    if (panel !== p) return;  // page changed: stop
    request('GET', '/api/' + p.type, null, function (st, data) {
      if (panel !== p) return;
      if (st === 200 && data) showPanel(data);
      // bookmarks rarely change: read them once per visit
      if (p.type !== 'bookmarks') setTimeout(function () { panelPoll(p); }, p.type === 'notify' || p.type === 'monitors' ? 3000 : 2000);
    });
  }

  function showPanel(data) {
    if (!panel) return;
    if (panel.type === 'notify') showNotify(data);
    else if (panel.type === 'status') showStatus(data);
    else if (panel.type === 'bookmarks') showBookmarks(data);
    else if (panel.type === 'windows') showWindows(data);
    else if (panel.type === 'capture') drawCapture(panel, data);
    else if (Date.now() - panel.touched > 1500) (panel.type === 'monitors' ? drawMonitors : drawSound)(panel, data);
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

  function buildTimer() {
    var el = div('panel timer');
    $('grid').appendChild(el);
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
    ['Alt+Tab', 'alt+tab'], ['Win', 'win'], ['lang', 'hangul'], ['Space', 'space']];
  var rm = null;

  // The memo page: text written on the tablet (kept on the tablet, so it stays with the PC off)
  // goes to the PC's clipboard or is typed into the window in front; what the PC copied comes back.
  function buildMemo() {
    var el = div('panel memo');
    $('grid').appendChild(el);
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
    pill(T('PC에 바로 입력'), send('type', function () { toast(T('PC에서 지금 쓰는 칸에 입력했어요'), true); }));
    pill(T('PC에서 가져오기'), send('get', function (d) {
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

  function buildRemote() {
    var el = div('panel remote');
    $('grid').appendChild(el);
    panel = { type: 'remote', el: el };
    var W = el.offsetWidth, H = el.offsetHeight, g = 16, wide = W > H, rowH = 72;
    var pad = div('rpad'), row = div('rrow'), kb = div('rkb');
    pad.appendChild(div('rhint', T('한 손가락: 움직이기 · 톡: 클릭') + '\n' + T('두 손가락: 스크롤 · 두 손가락 톡: 오른쪽 클릭') + '\n' + T('톡 하고 다시 대고 끌기: 누른 채로 옮기기')));
    var pw, ph, kbBox;
    if (wide) {
      var kw = Math.round(W * 0.38);
      pw = W - kw - 3 * g;
      ph = H - 3 * g - rowH;
      kbBox = [2 * g + pw, g, kw, H - 2 * g];
    } else {
      var kh = 330;
      pw = W - 2 * g;
      ph = H - kh - rowH - 4 * g;
      kbBox = [g, H - g - kh, pw, kh];
    }
    place(pad, g, g, pw, ph);
    place(row, g, 2 * g + ph, pw, rowH);
    place(kb, kbBox[0], kbBox[1], kbBox[2], kbBox[3]);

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
      if (!rm || rm.panel !== panel || panel.el !== el) { clearInterval(poll); return; }
      if (document.activeElement === input) sync();
    }, 250);
    form.onsubmit = function (e) { e.preventDefault(); sendText(); return false; };
    onTap(send, sendText);
    form.appendChild(input);
    form.appendChild(send);
    kb.appendChild(form);
    var keys = div('rkeys'), names = { copy: T('복사'), paste: T('붙여넣기'), undo: T('되돌리기'), all: T('전체 선택'), lang: T('한/영') };
    for (var i = 0; i < RM_KEYS.length; i++) {
      var k = div('rkey', names[RM_KEYS[i][0]] || RM_KEYS[i][0]);
      onTap(k, (function (combo) { return function () { rmSend({ keys: combo }); }; })(RM_KEYS[i][1]));
      keys.appendChild(k);
    }
    kb.appendChild(keys);

    el.appendChild(pad);
    el.appendChild(row);
    el.appendChild(kb);
    rm = { panel: panel, busy: false, mx: 0, my: 0, sx: 0, sy: 0, queue: [], drag: false, hold: {}, warned: false };
    padTouch(pad);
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
    var mdown = false, mx = 0, my = 0, mt = 0, mtravel = 0;
    pad.addEventListener('mousedown', function (e) {
      if (Date.now() - lastTouch < 800 || !rm) return;
      e.preventDefault();
      mdown = true; mtravel = 0; mx = e.pageX; my = e.pageY; mt = Date.now();
      addClass(pad, 'down');
    }, false);
    document.addEventListener('mousemove', function (e) {
      if (!mdown || !rm) return;
      var dx = e.pageX - mx, dy = e.pageY - my;
      mx = e.pageX; my = e.pageY;
      mtravel += Math.abs(dx) + Math.abs(dy);
      rm.mx += dx * 1.5;
      rm.my += dy * 1.5;
      rmFlush();
    }, false);
    document.addEventListener('mouseup', function (e) {
      if (!mdown) return;
      mdown = false;
      removeClass(pad, 'down');
      if (rm && mtravel < 5 && Date.now() - mt < 350) rmSend({ click: e.button === 2 ? 'right' : 'left' });
    }, false);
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

  function rmFlush() {
    if (!rm || rm.busy) return;
    var mx = Math.round(rm.mx), my = Math.round(rm.my), sx = Math.round(rm.sx), sy = Math.round(rm.sy);
    var body = rm.queue.length ? rm.queue.shift() : {};
    if (mx || my) { body.move = [mx, my]; rm.mx -= mx; rm.my -= my; }
    if (sx || sy) { body.scroll = [sx, sy]; rm.sx -= sx; rm.sy -= sy; }
    var empty = true;
    for (var k in body) if (body.hasOwnProperty(k)) empty = false;
    if (empty) return;
    var mine = rm;
    mine.busy = true;
    request('POST', '/api/remote', body, function (st, data) {
      mine.busy = false;
      if (!(st === 200 && data && data.ok) && !mine.warned) {
        mine.warned = true;
        toast((data && data.error) || T('PC에 연결할 수 없어요'));
      }
      if (rm === mine) rmFlush();
    });
  }


  // ---- live-stream chat (Twitch, YouTube), read on the PC: newest at the bottom; the list follows
  // new messages unless it was scrolled up to read.
  var CHAT_NAMES = { twitch: 'Twitch', youtube: 'YouTube' };

  function buildChat(x0, top) {
    var el = div('panel chat');
    if (x0) el.style.left = x0 + 'px';
    if (top) el.style.top = top + 'px';
    el.innerHTML = '<div class="phead"><span class="ptitle"></span><div class="chst"></div></div><div class="scroll chlist"></div>';
    el.firstChild.firstChild.textContent = T('채팅');
    $('grid').appendChild(el);
    var p = { type: 'chat', el: el, list: el.lastChild, st: el.firstChild.lastChild, after: 0, stick: true, count: 0 };
    panel = p;
    p.list.addEventListener('scroll', function () {
      p.stick = p.list.scrollTop + p.list.clientHeight >= p.list.scrollHeight - 60;
    }, false);
    chatPoll(p);
  }

  function chatPoll(p) {
    if (panel !== p) return;
    request('GET', '/api/chat?after=' + p.after, null, function (st, data) {
      if (panel !== p) return;
      if (st === 200 && data) showChat(p, data);
      setTimeout(function () { chatPoll(p); }, 1500);
    });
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
    var html = fpsCard(d.fps) + card('CPU', num(Math.round(d.cpu) + '%'), T('코어 {n}개', { n: d.cores }) + ' · ' + T('{t} 켜짐', { t: fmtUptime(d.uptime) }), meter(d.cpu));
    html += card(T('메모리'), num(Math.round(d.mem_percent) + '%'), fmtBytes(d.mem_used) + ' / ' + fmtBytes(d.mem_total), meter(d.mem_percent));
    var g = d.gpu;
    if (g) {
      var vram = g.mem_total ? g.mem_used / g.mem_total * 100 : 0;
      html += card('GPU', num(Math.round(g.load || 0) + '%') + (g.temp !== null ? '<span class="sside">' + Math.round(g.temp) + '°C</span>' : ''),
        esc(g.name.replace('NVIDIA GeForce ', '')) + (g.power !== null ? ' · ' + Math.round(g.power) + 'W' : ''), meter(g.load));
      html += card(T('그래픽 메모리'), num(Math.round(vram) + '%'), (g.mem_used / 1024).toFixed(1) + ' / ' + (g.mem_total / 1024).toFixed(1) + ' GB', meter(vram));
    }
    html += netCard(d);
    html += downloadsCard(d.downloads);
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
    fitCards(list);
    var sp = $('st-speedgo');
    if (sp) onTap(sp, function () {
      request('POST', '/api/speedtest', {}, function (st, data) {
        if (!(st === 200 && data && data.ok)) { flash(sp, false); toast((data && data.error) || T('PC에 연결할 수 없어요')); }
      });
      sp.textContent = T('재는 중…');
    });
    var go = $('st-fpsgo');
    if (go) onTap(go, function () {
      request('POST', '/api/fps', {}, function (st, data) {
        if (st === 200 && data && data.ok) toast(T('PC에 뜬 창에서 예를 누르고, 로그아웃했다가 다시 로그인하면 보여요'), true);
        else { flash(go, false); toast((data && data.error) || T('PC에 연결할 수 없어요')); }
      });
    });
  }

  // Downloads in progress (browser files, Steam games): a wide card, only while there are some.
  function downloadsCard(dl) {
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
    if (!rows) return '';
    return '<div class="scard wide"><div class="stitle">' + T('다운로드 중') + '<span class="sage">' + T('브라우저 · 스팀') + '</span></div>' + rows + '</div>';
  }

  // The network in one card: what comes in now (big), what goes out, the time to reach Cloudflare
  // (a ping, every 2 s) and, on request, a download speed test.
  function netCard(d) {
    var ping = d.ping, speed = d.speed || {};
    var sub = '↑ ' + esc(fmtBytes(d.up) + '/s') + ' · ';
    if (ping === undefined) sub += esc(T('핑')) + ' –';  // not measured yet
    else if (ping === null) sub += esc(T('인터넷 연결 안 됨'));
    else sub += esc(T('핑')) + ' <span class="sping ' + (ping >= 100 ? 'hot' : ping >= 50 ? 'warm' : '') + '">' + Math.round(ping) + 'ms</span>';
    if (speed.mbps) sub += ' · ' + esc(T('속도 {n} Mbps', { n: Math.round(speed.mbps) }));
    else if (speed.age !== undefined && !speed.busy) sub += ' · ' + esc(T('속도를 재지 못했어요'));
    // the speed test button sits in the title row, so this card is as tall as the others
    var pill = '<span class="pill sfgo scorner" id="st-speedgo">' + esc(speed.busy ? T('재는 중…') : T('속도 재기')) + '</span>';
    return card(T('네트워크'), '<span class="sunit">↓ </span>' + num(fmtBytes(d.down) + '/s'), sub, '<div class="smeter" style="visibility:hidden"></div>')
      .replace('</div><div class="sbig">', pill + '</div><div class="sbig">');
  }

  // Frames per second of the program in front, a card like the others; none where it can't be read (a Mac).
  function fpsCard(f) {
    if (!f || f.error === 'unsupported') return '';
    if (f.error === 'denied') return card('FPS', num('—'), esc(T('PC에서 한 번 허락이 필요해요')), '<span class="pill sfgo" id="st-fpsgo">' + esc(T('허락하기')) + '</span>');
    if (f.error) return card('FPS', num('—'), esc(T('FPS를 읽지 못했어요')), '<div class="smeter" style="visibility:hidden"></div>');
    return card('FPS', f.fps === null ? num('—') : num(String(Math.round(f.fps))), esc(f.title || f.app || '') || esc(T('그리는 화면이 없어요')), '<div class="smeter" style="visibility:hidden"></div>');
  }

  // Cards fill whole rows: with three a row, a short last row shares its room (two halves, or the
  // last four as two pairs); with two a row, a card left alone takes the row.
  function fitCards(list) {
    var cards = [], i, c;
    for (i = 0; i < list.childNodes.length; i++) {
      c = list.childNodes[i];
      if (c.className.indexOf('wide') < 0) cards.push(c);
    }
    var three = list.className === 'scols3', n = cards.length, halfFrom = n;
    if (three) halfFrom = n % 3 === 2 ? n - 2 : n % 3 === 1 && n >= 4 ? n - 4 : n;
    for (i = 0; i < n; i++) {
      var half = !three || i >= halfFrom, pos = half ? (three ? i - halfFrom : i) : i;
      cards[i].style.width = half ? '48.5%' : '';
      cards[i].style.marginRight = half ? (pos % 2 ? '0' : '3%') : (pos % 3 === 2 ? '0' : '3%');
    }
    if (!three && n % 2) { cards[n - 1].style.width = '100%'; cards[n - 1].style.marginRight = '0'; }
    // one height for all of them, the tallest one's
    var tall = 0;
    for (i = 0; i < n; i++) { cards[i].style.height = ''; tall = Math.max(tall, cards[i].offsetHeight); }
    for (i = 0; i < n; i++) cards[i].style.height = tall + 'px';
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
    var url = a.url || '/api/sound', body = a.url ? a.body(v) : { cmd: 'volume', app: a.key, value: v };
    request('POST', url, body, function (st, data) {
      a.busy = false;
      if (!(st === 200 && data && data.ok)) { flash(el, false); toast((data && data.error) || T('PC에 연결할 수 없어요')); return; }
      if (a.dirty || a.volume !== v) { sendVol(t, a, el); return; }
      if (!t.dragging) (t.draw || drawSound)(t, data);
    });
  }

  function soundCmd(t, body, el, okMsg) {
    request('POST', '/api/sound', body, function (st, data) {
      if (st === 200 && data && data.ok) { t.touched = 0; drawSound(t, data); if (okMsg) toast(okMsg, true); }
      else { flash(el, false); toast((data && data.error) || T('PC에 연결할 수 없어요')); }
    });
  }

  // ---- monitors: saved monitor setups and HDR as tiles, then a brightness fader per monitor
  // (over the cable, DDC/CI), drawn like the sound mixer.
  function drawMonitors(t, data) {
    if (t.dragging) return;
    var W = t.list.clientWidth, H = t.list.clientHeight;
    var key = JSON.stringify(data) + '|' + W + 'x' + H;
    if (key === t.key) return;
    t.key = key;
    t.draw = drawMonitors;
    var list = t.list, i;
    list.innerHTML = '';
    if (!data.ok || !data.monitors || !data.monitors.length) { list.appendChild(div('pempty', data.error || T('모니터 정보를 읽지 못했어요'))); return; }
    var inner = W - 40;
    var fit = function (n, lo, hi) { n = Math.max(n, 5); return Math.max(lo, Math.min(hi, Math.floor((inner - 10 * (n - 1)) / n))); };

    list.appendChild(div('psub', T('저장한 모니터 구성')));
    if (data.displays.length) {
      var srow = div('drow hscroll'), tw = fit(data.displays.length, 150, 220);
      for (i = 0; i < data.displays.length; i++) {
        var st = monTile(t, 'monitor', data.displays[i], '', false, { cmd: 'display', name: data.displays[i] });
        st.style.width = tw + 'px';
        srow.appendChild(st);
      }
      list.appendChild(srow);
    } else list.appendChild(div('mnote', T('편집 화면의 모니터 구성 버튼에서 지금 구성을 저장하면 여기 나와요')));

    var hdr = [];
    for (i = 0; i < data.monitors.length; i++) if (data.monitors[i].hdr === true || data.monitors[i].hdr === false) hdr.push(data.monitors[i]);
    if (hdr.length) {
      list.appendChild(div('psub', 'HDR'));
      var hrow = div('drow hscroll'), hw = fit(hdr.length, 150, 220);
      for (i = 0; i < hdr.length; i++) {
        var m = hdr[i];
        var ht = monTile(t, 'sun', m.name, m.hdr ? T('켜짐') : T('꺼짐'), m.hdr, { cmd: 'hdr', id: m.id, on: !m.hdr });
        ht.style.width = hw + 'px';
        hrow.appendChild(ht);
      }
      list.appendChild(hrow);
    }

    list.appendChild(div('psub', T('밝기')));
    var mix = div('mixer hscroll');
    list.appendChild(mix);
    var mh = Math.max(240, H - mix.offsetTop - 24), sw = fit(data.monitors.length, 96, 124);
    mix.style.height = mh + 'px';
    for (i = 0; i < data.monitors.length; i++) {
      var mo = data.monitors[i], s;
      if (mo.brightness === null || mo.brightness === undefined) {
        s = div('mstrip off');
        s.appendChild(div('mname', mo.name));
        s.appendChild(div('mnote', T('밝기를 바꿀 수 없는 모니터예요. 모니터 메뉴에서 DDC/CI를 켜 보세요')));
      } else {
        s = strip(t, { key: mo.id, name: mo.name, volume: mo.brightness, muted: false, active: false, noMute: true,
          url: '/api/monitors', body: monBody(mo.id) });
      }
      s.style.width = sw + 'px';
      mix.appendChild(s);
    }
  }

  function monBody(id) { return function (v) { return { cmd: 'brightness', id: id, value: v }; }; }

  function monTile(t, icon, name, sub, on, body) {
    var el = div('dtile' + (on ? ' on' : '') + (sub ? '' : ' nosub'));
    el.innerHTML = '<div class="dicon">' + iconHtml(icon) + '</div>';
    el.appendChild(div('dname', name));
    if (sub) el.appendChild(div('dsub', sub));
    onTap(el, function () {
      request('POST', '/api/monitors', body, function (st, data) {
        if (st === 200 && data && data.ok) { flash(el, true); t.touched = 0; drawMonitors(t, data); }
        else { flash(el, false); toast((data && data.error) || T('PC에 연결할 수 없어요')); }
      });
    });
    return el;
  }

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

    var row = div('drow capwhat');
    row.appendChild(capTile('screenshot', T('전체 화면'), mons.length > 1 ? T('모니터 {n}개', { n: mons.length }) : '', function () { captureCmd({ cmd: 'screen' }, this); }));
    if (mons.length > 1) for (i = 0; i < mons.length; i++) (function (n, m) {
      row.appendChild(capTile('monitor', T('모니터 {n}', { n: n }), m.w + '×' + m.h + (m.main ? ' · ' + T('주') : ''), function () { captureCmd({ cmd: 'monitor', monitor: n }, this); }));
    })(i + 1, mons[i]);
    row.appendChild(capTile('window', T('선택된 윈도우'), T('PC에서 지금 쓰는 것'), function () { captureCmd({ cmd: 'window' }, this); }));
    row.appendChild(capTile('crop', T('영역 선택'), data.picking ? T('PC에서 고르는 중') : T('PC에서 십자선으로'), function () {
      captureCmd({ cmd: 'pick' }, this, function () { toast(T('PC 화면에서 끌어서 고르거나 윈도우를 누르세요'), true); });
    }));
    row.appendChild(capTile('longpage', T('스크롤 캡처'), T('긴 페이지 이어 찍기'), function () {
      toast(T('선택된 윈도우를 끝까지 내리며 찍어요. 잠시 기다려 주세요'), true);
      captureCmd({ cmd: 'scroll' }, this);
    }));
    var again = capTile('refresh', T('다시 찍기'), data.last ? capLast(data.last) : T('방금 찍은 곳을 한 번 더'), function () {
      if (!t.data.last) { toast(T('먼저 한 번 찍어 주세요')); return; }
      captureCmd({ cmd: 'again' }, this);
    });
    if (!data.last) addClass(again, 'dim');
    row.appendChild(again);
    var rp = data.repeat;
    row.appendChild(capTile('timer', T('반복 캡처'), rp ? T('찍는 중 {d}/{t}장', { d: rp.done, t: rp.total }) : T('몇 초마다 계속'), function () { openRepeat(); }));
    // four to a row on a tablet lying down, three standing up; they wrap, so none hide to the side
    var per = W >= 680 ? 4 : 3, tw = Math.floor((W - 40 - (per - 1) * 10) / per);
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
    if (!deck) return -1;
    for (var i = 0; i < deck.pages.length; i++) if (deck.pages[i].type === 'sound' && !deck.pages[i].hidden) return i;
    return -1;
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

  // columns x rows are given for portrait; in landscape the grid is turned on its side.
  // x0: width taken by the left menu; sec: menu index (null on pages without a menu);
  // y0: height taken by a tab row above the keys.
  function buildGrid(p, x0, sec, y0) {
    y0 = y0 || 0;
    var W = viewW() - x0, H = window.innerHeight - BAR - TOP - (nowShown ? NOWBAR : 0) - y0;
    var cols = p.columns || 4, rows = p.rows || 5;
    if (W > H) { var t = cols; cols = rows; rows = t; }
    var s = Math.floor(Math.min((W - GAP * (cols + 1)) / cols, (H - GAP * (rows + 1)) / rows));
    // A screen wider than the grid (a 16:10 Android tablet on its side) would leave empty
    // bands left and right: let the keys grow sideways into them, a little (wide keys look heavy).
    var sw = Math.max(s, Math.min(Math.floor((W - GAP * (cols + 1)) / cols), Math.round(s * 1.15)));
    var left = x0 + Math.floor((W - (sw * cols + GAP * (cols - 1))) / 2);
    var top = y0 + GAP;  // keys start at the top; spare height stays below them
    var grid = $('grid');
    var buttons = p.buttons || [];
    for (var i = 0; i < cols * rows; i++) {
      var b = buttons[i];
      var d = document.createElement('div');
      d.style.left = (left + (i % cols) * (sw + GAP)) + 'px';
      d.style.top = (top + Math.floor(i / cols) * (s + GAP)) + 'px';
      d.style.width = sw + 'px';
      d.style.height = s + 'px';
      grid.appendChild(d);
      if (!b) { d.className = 'key empty'; continue; }
      d.className = 'key' + (b.icon ? ' has-icon' : '') + (b.hold || b.holdrun ? ' has-hold' : '') + (b.cat ? ' cat-' + b.cat : '');
      if (b.color) d.style.backgroundColor = b.color;
      var html = '';
      if (b.icon) html += '<div class="kicon' + (b.exe ? ' exe' : '') + '" style="width:' + Math.round(s * 0.4) + 'px;height:' +
        Math.round(s * 0.4) + 'px;margin-left:-' + Math.round(s * 0.2) + 'px;top:' + Math.round(s * 0.17) + 'px">' +
        iconHtml(b.icon) + '</div>';
      html += '<div class="klabel" style="font-size:' + Math.max(14, Math.round(s * (b.icon ? 0.14 : 0.16) * navScale())) + 'px"></div>';
      html += '<div class="ksub" style="font-size:' + Math.max(12, Math.round(s * 0.08)) + 'px"></div>';
      d.innerHTML = html;
      var label = d.childNodes[b.icon ? 1 : 0], sub = d.childNodes[b.icon ? 2 : 1];
      label.textContent = b.label || '';
      sub.textContent = b.sub || '';
      if (b.holdrun) onHold(d, holdHint(b), pressButton(i, d, b, sec, false, true));
      else if (b.hold) onHold(d, pressButton(i, d, b, sec), pressButton(i, d, b, sec, true));
      else onTap(d, pressButton(i, d, b, sec));
      nodes.push({ el: d, sub: sub, label: label, b: b });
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
    return function () { toast(T('손을 떼지 말고 막대가 찰 때까지 누르고 있어요: ') + b.label); };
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
        toast(T('한 번 더 누르면 실행해요: ') + b.label);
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

  function applyLights() {
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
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

  // ------------------------------------------------------------ media player

  function buildPlayer() {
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
    var W = viewW(), H = window.innerHeight - BAR - TOP;
    var pad = Math.round(Math.min(W, H) * 0.06);
    var info = $('pl-info'), vw = Math.min(W - pad * 2, 760);
    // no cover beside the controls, for music or video: the cover sits in the middle above the
    // title, and the title and the buttons take the middle of the page below it
    var box = $('pl-artbox'), r = (player && player.artRatio) || 0;
    addClass(player.root, 'stacked');  // the look, with or without a cover
    // video: the close / fullscreen pair takes the top right, so the picture and the title start
    // below it (a long title or a wide thumbnail would run under it)
    var lead = player.browser ? 64 + 12 : 0;
    // the cover gets what the title and the controls leave over
    var room = H - pad * 2 - lead - 18 - $('pl-bottom').offsetHeight - $('pl-meta').offsetHeight;
    var th = r ? Math.max(96, Math.min(300, room, Math.floor(vw / r))) : 0;
    var bw = Math.round(th * r), top = (r ? pad + th + 18 : pad) + lead;
    box.style.display = r ? '' : 'none';
    box.style.width = bw + 'px';
    box.style.height = th + 'px';
    box.style.left = Math.floor((W - bw) / 2) + 'px';
    // the page reaches up under the translucent page tabs, so the blurred cover fills it all
    player.root.style.top = -TOP + 'px';
    box.style.top = (TOP + pad + lead) + 'px';
    $('pl-corner').style.top = (TOP + pad) + 'px';
    $('pl-corner').style.right = Math.floor((W - vw) / 2) + 'px';
    info.style.left = Math.floor((W - vw) / 2) + 'px';
    info.style.top = (TOP + top) + 'px';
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
    var key = m.browser ? 'video' : String(m.shuffle) + '|' + String(m.repeat) + '|' + !!m.shuffle_off + '|' + !!m.repeat_off;
    if (player.modes === key) return;
    player.modes = key;
    var sh = $('pl-shuffle'), rp = $('pl-repeat');
    sh.style.display = m.shuffle === null || m.shuffle === undefined ? 'none' : '';
    rp.style.display = m.repeat === null || m.repeat === undefined ? 'none' : '';
    if (m.shuffle) addClass(sh, 'on'); else removeClass(sh, 'on');
    if (m.repeat && m.repeat !== 'none') addClass(rp, 'on'); else removeClass(rp, 'on');
    rp.innerHTML = m.repeat === 'track' ? ICONS.repeat1 : ICONS.repeat;
    // switched off in the app itself (Spotify: autoplay, music videos...): dimmed, still tappable to say why
    if (m.shuffle_off) addClass(sh, 'locked'); else removeClass(sh, 'locked');
    if (m.repeat_off) addClass(rp, 'locked'); else removeClass(rp, 'locked');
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
      if (hasClass(el, 'locked')) return;  // switched off in the app itself; dimmed says so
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

  // Album colour, darkened, becomes the page background.
  // The page background: the cover shrunk to a few pixels on a canvas, darkened and made more
  // colourful there, then stretched over the page, which smooths it into a blur. A CSS blur
  // filter this size took the iPad 2 seconds to redraw, holding up taps and the screen with it.
  function softBg(img) {
    try {
      var n = 12, c = document.createElement('canvas');
      c.width = n; c.height = n;
      var x = c.getContext('2d');
      x.drawImage(img, 0, 0, n, n);
      var im = x.getImageData(0, 0, n, n), d = im.data;
      for (var i = 0; i < d.length; i += 4) {
        var r = d[i], g = d[i + 1], b = d[i + 2], l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        // saturate 1.5, then brightness 0.55
        d[i] = Math.max(0, Math.min(255, l + (r - l) * 1.5)) * 0.55;
        d[i + 1] = Math.max(0, Math.min(255, l + (g - l) * 1.5)) * 0.55;
        d[i + 2] = Math.max(0, Math.min(255, l + (b - l) * 1.5)) * 0.55;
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
    // time left, as music apps show it under the bar
    setText('pl-dur', '-' + fmtTime(Math.max(0, (media.duration || 0) - pos)));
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
        $('pl-pic').style.display = 'none';
        $('pl-bg').style.opacity = '0';
        player.root.style.backgroundColor = '';
        if (player.artRatio) { player.artRatio = 0; layoutPlayer(); }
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
    if (Date.now() - lastActivity < 4000 || sheet || pairing) return;  // try again on a later poll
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
  var DAYS = { ko: ['일', '월', '화', '수', '목', '금', '토'], en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] };
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var driftAt = 0;

  function dateLine(d) {
    if (LANG === 'en') return DAYS.en[d.getDay()] + ', ' + MONTHS[d.getMonth()] + ' ' + d.getDate();
    return (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + DAYS.ko[d.getDay()] + '요일';
  }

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
  function openPlayer() { var i = playerPage(); if (i >= 0) go(i); }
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
  onTap($('editbtn'), openEditor);
  window.addEventListener('resize', render, false);
  window.addEventListener('orientationchange', function () { setTimeout(render, 300); }, false);
  setInterval(function () { if (player && media && media.playing) progress(); }, 500);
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
  if (!key) showPair();
  else homeGuide();
  loadDeck();
  poll();
  tick();
}());

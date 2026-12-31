// What the tablet (app.js) and the editor (edit.js) must agree on about a button grid: which cells
// each thing takes, and the widgets there are. ES5 only: the tablet may be an iPad 2 on iOS 9.
//
// A slot of page.buttons may take more than one cell ("w" across, "h" down, in the view the page was
// arranged in: page.face "tall", or lying down when absent). A slot with "widget" shows something
// by itself instead of being a button: { widget, w, h, opt, color }.
(function () {
  // name, icon, usual size [w, h], what it shows
  window.DECK_WIDGETS = [
    ['numpad', T('숫자 키패드'), 'calc', [4, 5], T('숫자와 계산 키를 PC에 입력')],
    ['clock', T('시계'), 'clock', [2, 2], T('모양을 고를 수 있는 시계')],
    ['world', T('세계 시계'), 'globe', [2, 2], T('다른 도시의 지금 시각')],
    ['weather', T('날씨'), 'cloudsun', [2, 1], T('지금 기온과 하늘')],
    ['media', T('재생 중'), 'music', [3, 2], T('지금 나오는 곡과 조작 버튼')],
    ['player', T('재생 화면'), 'play', [5, 4], T('큰 표지와 재생 막대, 소리, 영상 조작까지 한 번에')],
    ['volume', T('볼륨 막대'), 'volume', [1, 2], T('PC, 마이크, 앱 하나의 소리')],
    ['mixer', T('앱별 볼륨'), 'sliders', [2, 2], T('소리 나는 앱마다 막대 하나')],
    ['output', T('출력 장치'), 'speaker', [2, 2], T('스피커, 헤드폰을 눌러서 바꿔요')],
    ['status', T('PC 상태'), 'pcstatus', [2, 2], T('CPU, 메모리, 그래픽, 네트워크')],
    ['gauge', T('수치 하나 크게'), 'chart', [2, 1], T('CPU나 메모리 같은 것 하나를 큰 숫자로')],
    ['disk', T('디스크'), 'folder', [2, 2], T('드라이브마다 쓴 용량')],
    ['downloads', T('다운로드'), 'download', [2, 2], T('받고 있는 파일과 스팀 게임')],
    ['bright', T('모니터 밝기'), 'sun', [1, 2], T('손가락으로 밀어서 밝기를 바꿔요')],
    ['hdr', 'HDR', 'monitor', [2, 1], T('모니터의 HDR을 켜고 꺼요')],
    ['power', T('절전 · 종료'), 'power', [2, 1], T('절전과 종료 예약')],
    ['pad', T('터치패드'), 'touchpad', [3, 3], T('PC의 마우스를 움직이고 클릭해요')],
    ['type', T('글 입력'), 'keyboard', [3, 1], T('태블릿 자판으로 PC에 글을 써요')],
    ['keys', T('키보드 키'), 'keyboard', [2, 2], T('Esc, Enter, 방향키, 복사, 붙여넣기')],
    ['fps', 'FPS', 'game', [2, 1], T('하는 게임의 초당 프레임')],
    ['obs', T('방송 상태'), 'broadcast', [2, 1], T('OBS 녹화, 방송, 지금 장면')],
    ['timer', T('타이머'), 'timer', [2, 1], T('남은 시간과 시작 버튼')],
    ['notify', T('알림'), 'bell', [2, 2], T('최근 윈도우 알림')],
    ['chat', T('방송 채팅'), 'chat', [2, 3], T('트위치, 유튜브 채팅')],
    ['photo', T('사진'), 'camera', [2, 2], T('PC 폴더의 사진이 넘어가요')],
    ['bookmarks', T('즐겨찾기'), 'bookmark', [3, 4], T('PC 브라우저 즐겨찾기를 폴더째로')],
    ['windows', T('열린 윈도우'), 'window', [3, 4], T('PC에 열린 윈도우를 앞으로 가져오고 옮겨요')],
    ['capture', T('스크린샷'), 'screenshot', [3, 4], T('화면, 윈도우, 영역을 골라 찍어요')],
    ['memo', T('메모'), 'note', [3, 3], T('쓴 글을 PC로 보내고 가져와요')]
  ];

  function spans(list) {
    for (var i = 0; i < (list || []).length; i++) if (list[i] && (list[i].w > 1 || list[i].h > 1)) return true;
    return false;
  }

  // Where everything goes on a grid of cols x rows: { cells: [{ i, x, y, w, h }], empty: [{ i, x, y }],
  // rows, exact }. i is the slot number, counted row by row in the arranged view.
  // exact: this is the view the page was arranged in, so things sit where they were put. Otherwise
  // (the tablet turned), or when they would overlap or stick out, they are fitted in reading order, each in
  // the first place with room; rows are added when they don't fit.
  // Without anything larger than a cell both views read the slots row by row, as ever.
  // What is listed beyond the grid (it was made smaller, or a menu was folded into the page) is not shown,
  // but it stays in the deck: whoever writes a page back keeps it. all: fit that in as well.
  function layout(list, cols, rows, exact, all) {
    var out, i, b, n;
    list = list || [];
    if (exact || (!all && !spans(list))) {
      out = start(cols, rows, true);
      for (i = 0; i < cols * rows; i++) {
        b = list[i];
        if (!b) continue;
        var x = i % cols, y = Math.floor(i / cols), w = b.w || 1, h = b.h || 1;
        if (x + w > cols || y + h > rows || !free(out, x, y, w, h)) { out = null; break; }
        put(out, i, x, y, w, h);
      }
      if (out) return finish(out);
    }
    out = start(cols, rows, false);
    // one thing that fills the page fills it turned, too
    for (i = 1; i < list.length && !list[i]; i++) { /* anything else? */ }
    if (i >= list.length && list[0] && list[0].w === rows && list[0].h === cols) { put(out, 0, 0, 0, cols, rows); return finish(out); }
    n = all ? list.length : Math.min(cols * rows, list.length);
    for (i = 0; i < n; i++) if (list[i]) fit(out, i, Math.min(list[i].w || 1, cols), list[i].h || 1);
    return finish(out);
  }
  function start(cols, rows, exact) { return { cols: cols, rows: rows, exact: exact, cells: [], empty: [], taken: {} }; }
  function free(o, x, y, w, h) {
    for (var a = x; a < x + w; a++) for (var b = y; b < y + h; b++) if (o.taken[a + ',' + b]) return false;
    return true;
  }
  function put(o, i, x, y, w, h) {
    for (var a = x; a < x + w; a++) for (var b = y; b < y + h; b++) o.taken[a + ',' + b] = true;
    o.cells.push({ i: i, x: x, y: y, w: w, h: h });
    if (y + h > o.rows) o.rows = y + h;
  }
  function fit(o, i, w, h) {
    for (var y = 0; y < 100; y++) for (var x = 0; x + w <= o.cols; x++) if (free(o, x, y, w, h)) { put(o, i, x, y, w, h); return; }
  }
  function finish(o) {
    for (var y = 0; y < o.rows; y++) for (var x = 0; x < o.cols; x++) if (!o.taken[x + ',' + y]) o.empty.push({ i: y * o.cols + x, x: x, y: y });
    return o;
  }

  // How much of the background picture the theme's color covers, in percent. The pictures are dark:
  // on a light theme (`veil`, its background color as the browser says it) the see-through looks
  // would put dark text on them, so there the picture only shimmers through.
  function dim(deck, veil) {
    var d = typeof deck.bgDim === 'number' ? deck.bgDim : 10, c = /(\d+)\D+(\d+)\D+(\d+)/.exec(veil || '');
    var pale = c && +c[1] + +c[2] + +c[3] > 380;
    return pale && (deck.look === 'line' || deck.look === 'glass') ? Math.max(d, 82) : d;
  }

  // Moves what is in cell i of a layout to cell (x, y): what lies there changes places with it, or goes
  // to a cell it left. cells: [{ i, x, y, w, h, ... }]. Gives the new list, or null without room.
  function meets(a, b) { return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h; }
  function copy(o) { var c = {}; for (var k in o) if (o.hasOwnProperty(k)) c[k] = o[k]; return c; }
  function move(cells, a, x, y, cols, rows) {
    var r = copy(a), done = [r], hit = [], k, n;
    r.x = Math.max(0, Math.min(x, cols - r.w)); r.y = Math.max(0, Math.min(y, rows - r.h));
    for (k = 0; k < cells.length; k++) if (cells[k] !== a) (meets(cells[k], r) ? hit : done).push(copy(cells[k]));
    for (k = 0; k < hit.length; k++) {
      var o = hit[k], spots = [], ok = false;
      if (o.w <= a.w && o.h <= a.h) spots.push([o.x + a.x - r.x, o.y + a.y - r.y]);
      for (var b = a.y; b < a.y + a.h; b++) for (var c = a.x; c < a.x + a.w; c++) spots.push([c, b]);
      for (n = 0; n < spots.length && !ok; n++) {
        o.x = spots[n][0]; o.y = spots[n][1];
        ok = o.x >= 0 && o.y >= 0 && o.x + o.w <= cols && o.y + o.h <= rows;
        for (var d = 0; d < done.length && ok; d++) if (meets(done[d], o)) ok = false;
      }
      if (!ok) return null;
      done.push(o);
    }
    return done;
  }

  // What to call a widget in a picture of the page: the reading or the sound it is set to, else its kind.
  var WHAT = { cpu: 'CPU', mem: T('메모리'), gpu: 'GPU', vram: T('그래픽 메모리'), net: T('네트워크'), uptime: T('켜진 시간') };
  window.deckWidgetName = function (b) {
    var o = b.opt || {}, i;
    if (b.widget === 'gauge') return WHAT[o.what || 'cpu'] || '';
    if (b.widget === 'volume') return o.target === '__mic' ? T('마이크') : o.target && o.target !== '__master' ? o.name || o.target : T('PC 전체');
    for (i = 0; i < window.DECK_WIDGETS.length; i++) if (window.DECK_WIDGETS[i][0] === b.widget) return window.DECK_WIDGETS[i][1];
    return b.widget;
  };
  window.deckMove = move;
  window.deckMeets = meets;
  window.deckDim = dim;
  window.deckSpans = spans;
  window.deckLayout = layout;
})();

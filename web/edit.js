// Dustdeck editor. Runs in the PC's own browser (modern JS is fine here).
'use strict';

const state = { deck: null, lights: [], images: [], page: 0, sec: 0, slot: null, apps: null, bookmarks: null, windows: null,
  focus: 'help', picking: false, more: false };
let saveTimer = null;
let dragFrom = null;
// undo: the deck as it was before each burst of changes (changes less than a second apart are one step)
const undoStack = [];
let lastJson = null, lastChange = 0;

const TYPES = [
  ['hotkey', T('단축키')],
  ['app', T('프로그램 실행')],
  ['bookmark', T('북마크 · 웹 주소')],
  ['open', T('폴더 · 파일 열기')],
  ['text', T('글자 입력')],
  ['media', T('미디어 조작')],
  ['sound', T('소리 · 출력 장치')],
  ['obs', 'OBS'],
  ['discord', T('디스코드')],
  ['pc', T('PC 설정')],
  ['weather', T('날씨')],
  ['steam', T('스팀 게임')],
  ['window', T('윈도우 배치')],
  ['display', T('모니터 구성')],
  ['capture', T('스크린샷')],
  ['light', T('조명')],
  ['page', T('다른 페이지로 이동')],
  ['http', T('웹 요청 (자동화)')],
  ['multi', T('여러 동작 묶기')],
  ['json', T('직접 입력 (JSON)')],
];
const COLORS = ['', '#3a2a2a', '#4a2c18', '#4a4130', '#2c3a2e', '#24384a', '#2e2a48', '#44283f', '#3d4652'];
const KEY_NAMES = {
  Enter: 'enter', Escape: 'esc', Space: 'space', Tab: 'tab', Backspace: 'backspace', Delete: 'delete',
  Insert: 'insert', Home: 'home', End: 'end', PageUp: 'pageup', PageDown: 'pagedown',
  ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', PrintScreen: 'printscreen',
  Minus: 'minus', Equal: 'equal', Comma: 'comma', Period: 'period', Slash: 'slash', Semicolon: 'semicolon',
  Quote: 'quote', BracketLeft: '[', BracketRight: ']', Backslash: 'backslash', Backquote: 'grave',
  MediaPlayPause: 'playpause', MediaTrackNext: 'nexttrack', MediaTrackPrevious: 'prevtrack',
  AudioVolumeUp: 'volumeup', AudioVolumeDown: 'volumedown', AudioVolumeMute: 'volumemute',
  Lang1: 'hangul', Lang2: 'hanja',
};

// ---------------------------------------------------------------- tiny DOM helper

function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else if (v !== undefined && v !== null && v !== false) el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}
const $ = (id) => document.getElementById(id);

async function api(path, body) {
  const r = await fetch(path, body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  return r.json();
}

// What kind of thing a button does: its quiet color when it has none of its own (appicon.rs).
function buttonCat(a) {
  a = a || {};
  const t = a.target || '';
  if (a.type === 'window' || a.type === 'display') return 'window';
  if (['media', 'sound', 'obs', 'discord'].includes(a.type)) return 'media';
  if (a.type === 'light') return 'file';
  if (a.type === 'run') return JSON.stringify(a).includes('LockWorkStation') ? 'alert' : 'app';
  if (a.type === 'open') return /^steam:/i.test(t) ? 'app' : /^https?:/i.test(t) ? 'web' : /^shell:AppsFolder|\.(exe|lnk)$/i.test(t) ? 'app' : 'file';
  if (a.type === 'hotkey') return (a.keys || '').replace(/\s/g, '').toLowerCase() === 'win+l' ? 'alert' : 'keys';
  if (['power', 'wol', 'nas'].includes(a.type)) return 'alert';
  if (a.type === 'pc') return ['lock', 'sleep'].includes(a.cmd) ? 'alert' : 'window';
  if (a.type === 'http' || a.type === 'weather') return 'web';
  return 'keys';
}
const isProgram = (a) => !!a && ((a.type === 'run' && !/(rundll32|cmd|powershell|pwsh|wscript|cscript)(\.exe)?$/i.test(a.path || ''))
  || (a.type === 'open' && /^shell:AppsFolder|^steam:\/\/rungameid\/|\.(exe|lnk)$/i.test(a.target || '')));
// a button's icon; "exe" is the program's own icon, which the server takes from Windows
function buttonIcon(b) {
  if (b.icon === 'exe') return h('img', { class: 'exe', src: '/api/edit/exeicon?a=' + encodeURIComponent(JSON.stringify(b.action || {})) });
  return iconNode(b.icon);
}

function iconNode(icon) {
  if (!icon) return null;
  if (icon.startsWith('img:')) return h('img', { src: '/icons/' + icon.slice(4) });
  return h('span', { html: window.deckIconSvg(icon) });
}

// ---------------------------------------------------------------- colors of the chosen theme
//
// The server recolors the stylesheets for the theme picked in settings (theme.rs); a button's
// own background color is recolored the same way, here for the editor's preview.

function themeColor(c) {
  const t = (state.themes || []).find((x) => x.key === state.deck.theme);
  const m = /^#([0-9a-f]{6})$/i.exec(c || '');
  if (!t || !m) return c;
  const n = parseInt(m[1], 16);
  let [h, s, l] = toHsl((n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255);
  const ramp = (x) => t.black + (t.white - t.black) * x;
  let out;
  if (s < 0.25 || l < 0.03 || l > 0.97) out = [...themeTint(t, l), ramp(l)];
  else if (h >= 15 && h <= 60) {
    const s2 = Math.min(1, s * t.acc[1] / 0.79);
    out = l >= 0.4 ? [(t.acc[0] + h - 36 + 360) % 360, s2, Math.min(0.85, Math.max(0.2, t.acc[2] + l - 0.57))]
      : [(t.acc[0] + h - 36 + 360) % 360, Math.min(s2, 0.35), ramp(l)];
  } else out = [h, l < 0.35 ? Math.min(s, 0.35) : s, l < 0.35 ? ramp(l) : t.black < t.white ? l : Math.min(l, 0.45)];
  return '#' + fromHsl(...out).map((x) => Math.round(Math.max(0, Math.min(1, x)) * 255).toString(16).padStart(2, '0')).join('');
}
// the grays' hue and saturation at lightness l: from the theme's dark end to its light end
function themeTint(t, l) {
  let d = t.light[0] - t.dark[0];
  if (d > 180) d -= 360; else if (d < -180) d += 360;
  return [((t.dark[0] + d * l) % 360 + 360) % 360, t.dark[1] + (t.light[1] - t.dark[1]) * l];
}
function toHsl(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
function fromHsl(h, s, l) {
  if (!s) return [l, l, l];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t) => { t = ((t % 1) + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 0.5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  h /= 360;
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)];
}

// ---------------------------------------------------------------- data helpers

const page = () => state.deck.pages[state.page];
const isButtons = (p) => (p.type || 'buttons') === 'buttons';
function slots(p) {
  const n = (p.columns || 4) * (p.rows || 5);
  p.buttons = p.buttons || [];
  while (p.buttons.length < n) p.buttons.push(null);
  return n;
}
// Pages with a left menu keep one key grid per menu item (page.sections); others keep page.buttons.
const hasMenu = (p) => Array.isArray(p.sections) && p.sections.length > 0;
function grid() {
  const p = page();
  if (!hasMenu(p)) return p;
  state.sec = Math.min(state.sec, p.sections.length - 1);
  return p.sections[state.sec];
}
const current = () => (state.slot === null ? null : grid().buttons[state.slot]);
const trim = (list) => { while (list.length && !list[list.length - 1]) list.pop(); };

function changed() {
  const now = Date.now();
  if (lastJson && now - lastChange > 1000) {
    undoStack.push(lastJson);
    if (undoStack.length > 60) undoStack.shift();
  }
  lastChange = now;
  lastJson = JSON.stringify(state.deck);
  if ($('undo')) $('undo').disabled = !undoStack.length;
  setStatus(T('저장 중…'), 'saving');
  dirty = true;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 450);
}

// Unsaved changes here; while there are, a change of the file elsewhere is not pulled in.
let dirty = false;

// The deck as the file has it now (changed by the CLI, an AI assistant, a hand edit or another
// editor window), keeping the page that is open.
async function reloadDeck(message) {
  const r = await api('/api/edit/deck');
  if (!r.ok) return;
  state.deck = r.deck;
  state.version = r.version;
  state.images = r.icons || state.images;
  lastJson = JSON.stringify(state.deck);
  undoStack.length = 0;
  dirty = false;
  if (state.page >= state.deck.pages.length) state.page = 0;
  const p = state.deck.pages[state.page];
  if (!p.sections || state.sec >= p.sections.length) state.sec = 0;
  if (state.focus === 'slot' || state.focus === 'pick') state.focus = 'help';
  renderAll();
  setStatus(message);
}

setInterval(async () => {
  if (dirty || !state.deck) return;
  try {
    const r = await api('/api/edit/version');
    if (r.ok && state.version && r.version !== state.version && !dirty) await reloadDeck(T('다른 곳에서 바뀐 내용을 불러왔어요'));
    // the tablet asked for a panel (its "turn off" in the follow question)
    if (r.ok && DECK_PANELS.includes(r.panel)) { if (r.panel === 'settings') state.settingsTab = 'follow'; select(r.panel); }
  } catch (e) { /* the server is restarting */ }
}, 2000);

async function save() {
  // trailing empty slots are not worth keeping in the file
  const deck = JSON.parse(JSON.stringify(state.deck));
  for (const p of deck.pages) {
    if (p.buttons) trim(p.buttons);
    for (const sec of p.sections || []) if (sec.buttons) trim(sec.buttons);
  }
  try {
    const r = await api('/api/edit/save', { deck, base: state.version });
    if (r.ok) { state.version = r.version; dirty = false; setStatus(T('저장됨 · 태블릿에 곧 반영돼요')); }
    else if (r.conflict) await reloadDeck(T('다른 곳에서 파일이 바뀌어서 그 내용을 불러왔어요. 방금 바꾼 건 다시 해 주세요.'));
    else setStatus(T('저장 실패: ') + r.error, 'error');
  } catch (e) {
    setStatus(T('저장 실패: 서버에 연결할 수 없어요'), 'error');
  }
}

// Saving goes on by itself, so the line only speaks while something happens: a message fades
// after a few seconds, an error stays until the next one.
let statusTimer = null;
function setStatus(text, cls = '') {
  const s = $('status');
  s.textContent = text;
  s.className = cls;
  clearTimeout(statusTimer);
  if (text && !cls) statusTimer = setTimeout(() => { s.textContent = ''; }, 4000);
}

// ---------------------------------------------------------------- what things are and look like

const KIND_NAMES = { notify: T('알림'), sound: T('소리'), status: T('PC 상태'), bookmarks: T('즐겨찾기'), player: T('미디어 재생'), windows: T('윈도우 제어'), timer: T('타이머'), remote: T('리모컨'), chat: T('채팅'), monitors: T('모니터'), capture: T('스크린샷'), memo: T('메모') };
const KIND_NOTES = {
  remote: T('태블릿을 PC의 터치패드와 키보드로 써요. 한 손가락으로 움직이고 톡 치면 클릭, 두 손가락으로 스크롤해요. 이 페이지가 있을 때만 태블릿이 마우스와 키보드를 움직일 수 있어요.'),
  timer: T('타이머, 뽀모도로(25분 집중, 5분 휴식 반복), 스톱워치예요. 태블릿에서 돌아가고, 다른 페이지를 보고 있어도 시간이 되면 화면 가득 알려줘요. 고칠 버튼이 없어요.'),
  windows: T('PC에 열린 윈도우를 Alt+Tab처럼 보여줘요. 누르면 그 윈도우가 앞으로 와요. 고칠 버튼이 없어요.'),
  notify: T('PC에 온 윈도우 알림을 그대로 보여줘요. 고칠 버튼이 없어요.'),
  sound: T('스피커와 프로그램별 볼륨을 자동으로 보여줘요. 고칠 버튼이 없어요.'),
  status: T('CPU · 메모리 · GPU · 디스크 · 네트워크를 자동으로 보여줘요. 고칠 버튼이 없어요.'),
  player: T('지금 나오는 음악 · 영상에 맞춰 자동으로 꾸며져요. 고칠 버튼이 없어요.'),
  bookmarks: T('PC 브라우저의 즐겨찾기를 보여줘요. 태블릿에서 누르면 PC에서 열려요.'),
  capture: T('전체 화면, 모니터, 선택된 윈도우, PC에서 십자선으로 고른 영역, 긴 페이지를 찍고, 방금 찍은 곳을 다시 찍거나 몇 초마다 반복해서 찍어요. 저장 폴더도 여기서 바꿔요. 고칠 버튼이 없어요.'),
  monitors: T('모니터마다 밝기와 HDR을 바꾸고, 저장한 모니터 구성으로 바꿔요. 밝기는 모니터 메뉴에서 DDC/CI가 켜져 있어야 해요. 고칠 버튼이 없어요.'),
};
const PAGE_ICONS = { memo: 'note', notify: 'bell', bookmarks: 'bookmark', player: 'play', sound: 'soundset', status: 'pcstatus', windows: 'window', timer: 'timer', remote: 'touchpad', chat: 'chat', monitors: 'monitor', capture: 'screenshot' };
const pageIcon = (p) => p.icon || PAGE_ICONS[p.type] || 'grid';

// The big cards shown when a slot is empty: what the new button should do.
const ACTION_CARDS = [
  ['app', T('프로그램 열기'), 'window', T('크롬, 카톡, 게임 같은 프로그램을 켜요')],
  ['bookmark', T('웹사이트 열기'), 'globe', T('유튜브 같은 사이트를 PC에서 열어요')],
  ['hotkey', T('단축키 누르기'), 'keyboard', T('Ctrl+C 같은 키를 대신 눌러요')],
  ['media', T('음악 · 영상'), 'play', T('재생, 멈춤, 다음 곡')],
  ['sound', T('소리'), 'volume', T('음소거, 스피커 바꾸기')],
  ['open', T('폴더 · 파일 열기'), 'folder', T('자주 여는 폴더를 바로 열어요')],
  ['text', T('글자 입력'), 'note', T('자주 쓰는 문장을 대신 입력해요')],
  ['window', T('윈도우 배치'), 'split', T('반쪽·4분할·최대화, 다른 모니터로, 저장한 배치 불러오기')],
  ['display', T('모니터 구성'), 'monitor', T('켤 모니터, 주 모니터, 해상도, 주사율을 저장해 두고 한 번에 바꾸기')],
  ['capture', T('스크린샷'), 'screenshot', T('전체 화면, 모니터 하나, 선택된 윈도우, 고른 영역, 긴 페이지를 찍어요')],
  ['page', T('다른 페이지로'), 'right', T('태블릿 화면을 넘겨요')],
  ['obs', 'OBS', 'broadcast', T('방송 · 녹화 조작')],
  ['steam', T('스팀 게임'), 'game', T('설치된 스팀 게임을 골라 바로 실행')],
  ['weather', T('날씨'), 'cloudsun', T('지금 기온과 하늘, 오늘 최고·최저 기온')],
  ['pc', T('PC 설정'), 'gear', T('잠금, 절전, 잠들지 않기, 다크 모드, 마우스 속도')],
  ['discord', T('디스코드'), 'mic', T('마이크 · 헤드셋 음소거, 상태가 버튼 색으로 보여요')],
  ['light', T('조명'), 'bulb', T('스마트 조명 켜고 끄기')],
  ['http', T('웹 요청'), 'home', T('Home Assistant 같은 자동화에 신호 보내기')],
  ['multi', T('여러 동작 묶기'), 'task', T('단축키, 글자 입력, 기다리기를 차례로 해요')],
  ['json', T('직접 입력'), 'code', T('고급 사용자용')],
];
const cardOf = (type) => ACTION_CARDS.find((c) => c[0] === type) || ACTION_CARDS[ACTION_CARDS.length - 1];

// A little picture of a page: buttons only, or a menu down the left with buttons beside it.
const pagePic = (menu) => h('div', { class: 'pgpic' + (menu ? ' menu' : '') },
  menu ? h('div', { class: 'pg-menu' }, [0, 1, 2, 3].map((i) => h('i', { class: i === 0 ? 'on' : '' }))) : null,
  h('div', { class: 'pg-keys' }, Array.from({ length: menu ? 6 : 8 }, () => h('i'))));

const PAGE_CARDS = [
  ['buttons', T('버튼판'), 'grid', T('버튼 한 판만 있어요. 버튼이 많지 않을 때 좋아요.'), pagePic(false)],
  ['menu', T('왼쪽 메뉴 + 버튼판'), 'sliders', T('왼쪽에 메뉴가 생기고, 메뉴마다 버튼판이 따로 있어요. 버튼이 많아서 나눠 담을 때 좋아요. 예: 윈도우 · 웹 · AI'), pagePic(true)],
  ['player', T('미디어 재생'), 'play', T('지금 나오는 음악 · 영상을 크게 보여줘요')],
  ['sound', T('소리'), 'soundset', T('스피커와 프로그램별 볼륨')],
  ['notify', T('알림'), 'bell', T('PC에 온 알림을 보여줘요')],
  ['status', T('PC 상태'), 'pcstatus', T('CPU · 메모리 · 온도')],
  ['bookmarks', T('즐겨찾기'), 'bookmark', T('PC 브라우저 즐겨찾기')],
  ['windows', T('윈도우 제어'), 'window', T('PC에 열린 윈도우 · 누르면 앞으로')],
  ['monitors', T('모니터'), 'monitor', T('밝기 · HDR · 모니터 구성')],
  ['capture', T('스크린샷'), 'screenshot', T('전체 · 윈도우 · 영역 · 스크롤 · 반복 캡처')],
  ['timer', T('타이머'), 'timer', T('타이머 · 뽀모도로 · 스톱워치')],
  ['memo', T('메모'), 'note', T('태블릿에서 쓴 글을 PC로 보내고, PC에서 복사한 글을 가져와요')],
  ['remote', T('리모컨'), 'touchpad', T('터치패드 · 키보드로 PC 조작')],
  ['chat', T('방송 채팅'), 'chat', T('트위치 · 유튜브 채팅 보기')],
];

// A new button's name and picture for actions whose choice already says what it is.
const MEDIA_SHORT = { playpause: [T('재생'), 'play'], next: [T('다음 곡'), 'next'], prev: [T('이전 곡'), 'prev'],
  back10: [T('10초 뒤로'), 'left'], fwd10: [T('10초 앞으로'), 'right'], ontop: [T('항상 위'), 'up'] };
const WINDOW_SHORT = { left: [T('왼쪽 절반'), 'left'], right: [T('오른쪽 절반'), 'right'], maximize: [T('최대화'), 'monitor'],
  restore: [T('원래 크기'), 'window'], minimize: [T('최소화'), 'down'], topmost: [T('항상 위'), 'up'],
  'top-left': [T('왼쪽 위'), 'grid'], 'top-right': [T('오른쪽 위'), 'grid'], 'bottom-left': [T('왼쪽 아래'), 'grid'],
  'bottom-right': [T('오른쪽 아래'), 'grid'], center: [T('가운데'), 'window'], 'next-monitor': [T('다른 모니터'), 'monitor'],
  gather: [T('윈도우 모으기'), 'split'], 'monitors-off': [T('화면 끄기'), 'moon'], layout: [T('배치 불러오기'), 'grid'] };
function autoName(b, was, now) {
  if (!now) return;
  if (!b.label || b.label === T('새 버튼') || (was && b.label === was[0])) b.label = now[0];
  if (!b.icon || (was && b.icon === was[1])) b.icon = now[1];
}

// ---------------------------------------------------------------- the pretend iPad
//
// The middle of the editor draws the tablet the way it looks: the tab bar at the bottom, the left
// menu, tabs on top and the key grid. Clicking any part selects it and the right panel shows only
// the settings for that part.

// Tab bar entries in the order the iPad shows them: pages sharing a group share one tab.
function tabEntries() {
  const out = [], byGroup = {};
  state.deck.pages.forEach((p, i) => {
    if (p.group && byGroup[p.group]) { byGroup[p.group].pages.push(i); return; }
    const e = { group: p.group || '', pages: [i] };
    if (p.group) byGroup[p.group] = e;
    out.push(e);
  });
  return out;
}

function select(focus, extra = {}) {
  // the name and icon fields opened with 수정 belong to the item they were opened on
  if (focus !== state.focus || Object.keys(extra).some((k) => extra[k] !== state[k])) state.editLook = false;
  Object.assign(state, { focus, picking: false }, extra);
  if (focus !== 'slot') state.slot = null;
  renderAll();
}
const selectPage = (i) => select('page', { page: i, sec: 0 });

// Dragging a tab or a menu item onto another moves it to that place (the rest shift along);
// dropped on the empty space of its list, it goes to the end. kind keeps tabs and menu items
// from landing in each other's list. Followed by hand with pointer events, not the browser's
// drag and drop, which with a real mouse often ended without a drop and put the item back.
let sorting = null;  // { kind, i, move, el, x, y, on, ghost, dx, dy, over }
function sortable(el, kind, i, move) {
  el.title = T('눌러서 고치기 · 끌어서 순서 바꾸기');
  el.dataset.sort = kind;
  el.sortIndex = i;
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.pointerType === 'touch') return;
    sorting = { kind, i, move, el, x: e.clientX, y: e.clientY, on: false };
  });
  return el;
}
function sortEnd(el, kind, count, move) {
  el.sortEnd = { kind, count };
  return el;
}
// Where a drop lands: the item of this kind under the pointer; between items (the gaps of a
// list), the nearest one; below or after every item of the list, the end.
function sortTarget(x, y, kind) {
  for (let n = document.elementFromPoint(x, y); n; n = n.parentElement) {
    if (n.dataset && n.dataset.sort === kind) return { el: n, i: n.sortIndex };
    if (n.sortEnd && n.sortEnd.kind === kind) {
      let best = null, bestD = Infinity, lastBottom = -Infinity;
      for (const it of n.querySelectorAll(`[data-sort="${kind}"]`)) {
        const r = it.getBoundingClientRect();
        if (!r.width) continue;  // not shown (a spare cell)
        lastBottom = Math.max(lastBottom, r.bottom);
        const d = Math.hypot(x - (r.left + r.width / 2), y - (r.top + r.height / 2));
        if (d < bestD) { bestD = d; best = it; }
      }
      if (!best || y > lastBottom) return { el: null, i: n.sortEnd.count - 1 };
      return { el: best, i: best.sortIndex };
    }
  }
  return null;
}
function sortClear(d) {
  d.el.classList.remove('dragging');
  if (d.over) d.over.classList.remove('dragover');
  if (d.ghost) d.ghost.remove();
  document.body.classList.remove('sorting');
}
document.addEventListener('pointermove', (e) => {
  const d = sorting;
  if (!d) return;
  if (!d.on) {
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return;  // still a click
    d.on = true;
    const r = d.el.getBoundingClientRect();
    d.dx = d.x - r.left;
    d.dy = d.y - r.top;
    d.ghost = d.el.cloneNode(true);
    d.ghost.classList.add('sort-ghost');
    Object.assign(d.ghost.style, { width: r.width + 'px', height: r.height + 'px' });
    document.body.appendChild(d.ghost);
    d.el.classList.add('dragging');
    document.body.classList.add('sorting');
  }
  d.ghost.style.left = (e.clientX - d.dx) + 'px';
  d.ghost.style.top = (e.clientY - d.dy) + 'px';
  const t = sortTarget(e.clientX, e.clientY, d.kind), over = t && t.el !== d.el ? t.el : null;
  if (over !== d.over) {
    if (d.over) d.over.classList.remove('dragover');
    if (over) over.classList.add('dragover');
    d.over = over;
  }
});
document.addEventListener('pointerup', (e) => {
  const d = sorting;
  sorting = null;
  if (!d || !d.on) return;
  sortClear(d);
  // the click that ends a drag must not also select the item it started on
  const stop = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
  window.addEventListener('click', stop, true);
  setTimeout(() => window.removeEventListener('click', stop, true), 0);
  const t = sortTarget(e.clientX, e.clientY, d.kind);
  if (t && t.i !== d.i) d.move(d.i, t.i);
});
document.addEventListener('pointercancel', () => { if (sorting && sorting.on) sortClear(sorting); sorting = null; });
const moveIn = (list, from, to) => { const [x] = list.splice(from, 1); list.splice(to, 0, x); return list; };

const click = (cls, on, sel, onclick, ...kids) => h('div', { class: cls + ' click' + (on ? ' on' : '') + (sel ? ' sel' : ''), onclick }, ...kids);

// how the pretend tablet stands: 'wide' (on its side, the default) or 'tall'
let orient = localStorage.getItem('deck.edit.orient') === 'tall' ? 'tall' : 'wide';
function setOrient(o) {
  orient = o;
  localStorage.setItem('deck.edit.orient', o);
  renderIpad();
  renderPanel();  // the size picture follows the way the tablet stands
}
// on its side the tab bar stands along one edge, as on the tablet (deck "tabSide")
const railSide = () => orient !== 'wide' || state.deck.tabSide === 'bottom' ? '' : state.deck.tabSide === 'right' ? 'right' : 'left';

function renderIpad() {
  const p = page();
  const ents = tabEntries();
  const curEnt = ents.find((e) => e.pages.includes(state.page));
  const f = state.focus;

  const rail = railSide();
  // two columns as the tablet does it: chosen in the settings, or on their own from 8 shown tabs
  // (RAIL_TWO in app.js)
  const shown = ents.filter((e) => !e.pages.every((i) => state.deck.pages[i].hidden)).length;
  const two = rail && (state.deck.railCols === 2 || (state.deck.railCols !== 1 && shown >= 8));
  // deck "navSize" scales both left bars together, as navScale() in app.js does
  const k = state.deck.navSize === 'small' ? 0.85 : state.deck.navSize === 'large' ? 1.15 : 1;
  // On its side the bar is a grid of cells a tab can be put in, gaps allowed (deck "railGaps",
  // the empty cells before the last tile), the editor gear one more tile (deck "railEdit", its
  // cell; absent: after the last tab); railCells() in app.js reads them the same way. A tile
  // dropped on another swaps places with it; on an empty cell, it moves there; below the last
  // row, into the first free cell after it (spare cells, never shown: showing them while
  // dragging moved every row under the pointer). Standing up, the tabs are a plain row.
  const GEAR = 'gear';
  const gaps = rail ? (state.deck.railGaps || []) : [];
  const gearAt = rail && typeof state.deck.railEdit === 'number' ? state.deck.railEdit : -1;
  const cells = [];
  for (const e of ents) {
    while (gaps.includes(cells.length) || cells.length === gearAt) cells.push(cells.length === gearAt ? GEAR : null);
    cells.push(e);
  }
  if (rail) {
    while (cells.length < gearAt) cells.push(null);
    if (!cells.includes(GEAR)) cells.push(GEAR);
  }
  const used = cells.length;
  if (rail) { const per = two ? 2 : 1; while (cells.length < (Math.ceil(used / per) + 1) * per) cells.push(null); }
  const moveCell = (a, b) => {
    const next = cells.slice(), x = next[a];
    if (!x) return;
    next[a] = next[b];
    next[b] = x;
    const last = next.reduce((m, e, i) => (e ? i : m), -1);
    const g = [];
    for (let i = 0; i < last; i++) if (!next[i]) g.push(i);
    if (g.length) state.deck.railGaps = g; else delete state.deck.railGaps;
    state.deck.railEdit = next.indexOf(GEAR);
    reorderPages(next.filter((c) => c && c !== GEAR));
  };
  const moveTab = rail ? moveCell : (a, b) => reorderPages(moveIn(tabEntries(), a, b));
  const tabbar = sortEnd(h('div', { class: 'm-tabbar' + (rail ? ' rail' : '') + (two ? ' two' : ''),
    // the tiles share the bar's height so it never scrolls
    style: (two ? `grid-template-rows: repeat(${Math.ceil(used / 2)}, minmax(0, 1fr)) min-content;` : '') +
      (rail ? `width: ${((two ? 17 : 10) * k).toFixed(1)}%;` : '') },
    cells.map((e, c) => {
      if (!e) return sortable(h('div', { class: 'm-tab empty' + (c >= used ? ' spare' : ''), title: '' }), 'tab', c, moveTab);
      // the gear: opens the settings, as it opens the editor on the tablet
      if (e === GEAR) return sortable(click('m-tab gear', false, f === 'settings', () => select('settings'),
        h('div', { class: 'm-ti' }, iconNode('gear')), h('div', { class: 'm-tl' }, T('편집'))), 'tab', c, moveTab);
      const first = state.deck.pages[e.pages[0]];
      const on = e === curEnt;
      return sortable(click('m-tab' + (e.pages.every((i) => state.deck.pages[i].hidden) ? ' off' : ''), on, on && f === 'page', () => selectPage(on ? state.page : e.pages[0]),
        h('div', { class: 'm-ti' }, iconNode(pageIcon(first))), h('div', { class: 'm-tl' }, e.group || first.name)),
        'tab', c, moveTab);
    }),
    // standing up the bar is a row and "add" is one more tile in it; on its side the bar ends in a
    // footer: an outlined "add a page" and a small switch for one or two columns of tabs
    // (deck "railCols"; absent = by count)
    rail ? h('div', { class: 'm-foot' },
      click('m-addpage', f === 'newpage', false, () => select('newpage'), h('span', { class: 'plus' }, '+'), h('span', {}, T('페이지 추가'))),
      h('div', { class: 'm-cols', title: T('탭 줄 수') }, [1, 2].map((n) =>
        h('button', { class: (two ? 2 : 1) === n ? 'on' : '', title: n === 1 ? T('한 줄') : T('두 줄'),
          onclick: () => { state.deck.railCols = n; changed(); renderIpad(); } },
          // a little picture of the bar: one or two columns of small tiles, then the words
          h('span', { class: 'glyph g' + n }, Array.from({ length: 3 * n }, () => h('i'))),
          h('span', { class: 'gl' }, n === 1 ? T('1줄') : T('2줄'))))),
      // one size for both left bars (deck "navSize")
      h('div', { class: 'm-cols m-size', title: T('왼쪽 크기') }, [['small', T('작게')], ['normal', T('보통')], ['large', T('크게')]].map(([v, t], i) =>
        h('button', { class: (state.deck.navSize || 'normal') === v ? 'on' : '', title: t,
          onclick: () => { if (v === 'normal') delete state.deck.navSize; else state.deck.navSize = v; changed(); renderIpad(); } },
          h('span', { class: 'ga', style: `font-size:${9 + i * 2}px` }, LANG === 'en' ? 'A' : '가'))))) :
    click('m-tab add', false, f === 'newpage', () => select('newpage'),
      h('div', { class: 'm-ti plus' }, '+'), h('div', { class: 'm-tl' }, T('페이지 추가')))),
    // below everything: the first free cell after the last tab
    'tab', rail ? used + 1 : ents.length, moveTab);

  const main = [];
  // pages grouped into one tab: their names along the top
  if (curEnt.group) {
    main.push(h('div', { class: 'm-strip' },
      curEnt.pages.map((i, k) => sortable(click('m-stab' + (state.deck.pages[i].hidden ? ' off' : ''), i === state.page, i === state.page && f === 'page', () => selectPage(i), state.deck.pages[i].name),
        'pstrip', k, (a, b) => { const ents = tabEntries(); moveIn(ents.find((e) => e.pages.includes(state.page)).pages, a, b); reorderPages(ents); })),
      click('m-stab add', false, false, addPageToGroup, '+')));
  }
  let menu = null;
  if (!isButtons(p)) {
    main.push(kindScreen(p.type, () => selectPage(state.page), f === 'page'));
  } else {
    const g = grid();
    if (hasMenu(p)) {
      const rows = menuRows(p);
      menu = sortEnd(h('div', { class: 'm-menu size-normal', style: `width: ${(13.5 * k).toFixed(1)}%` },
        rows.map((row, k) => {
          const on = row.secs.includes(g);
          const first = row.secs[0];
          return sortable(click('m-mi' + (row.secs.every((x) => x.hidden) ? ' off' : ''), on, on && f === 'menu' && !row.group, () => select('menu', { sec: p.sections.indexOf(on ? g : first) }),
            h('span', { class: 'm-mic' }, iconNode(first.icon || (first.type === 'bookmarks' ? 'bookmark' : first.type === 'chat' ? 'chat' : 'grid'))),
            h('span', { class: 'm-mil' }, row.group || first.name || T('이름 없음'))),
            'menu', k, (a, b) => setRows(p, moveIn(menuRows(p), a, b), g));
        }),
        click('m-mi add', false, false, addMenu, h('span', { class: 'm-mic plus' }, '+'), h('span', { class: 'm-mil' }, T('메뉴 추가')))),
        'menu', rows.length, (a, b) => setRows(p, moveIn(menuRows(p), a, b), g));
      const row = rows.find((r) => r.secs.includes(g));
      if (row.group) {
        main.push(h('div', { class: 'm-strip' },
          row.secs.map((sec, k) => sortable(click('m-stab' + (sec.hidden ? ' off' : ''), sec === g, sec === g && f === 'menu', () => select('menu', { sec: p.sections.indexOf(sec) }), sec.name || T('이름 없음')),
            'mstrip', k, (a, b) => { const rs = menuRows(p); moveIn(rs.find((r) => r.secs.includes(g)).secs, a, b); setRows(p, rs, g); })),
          click('m-stab add', false, false, () => addTab(p, row), '+')));
      }
    }
    if (g.type === 'bookmarks' || g.type === 'chat') main.push(kindScreen(g.type, () => select('menu'), f === 'menu'));
    else main.push(keyGrid(g));
  }

  const body = h('div', { class: 'm-body' }, menu, h('div', { class: 'm-main' }, main));
  $('ipad').className = orient + (rail ? ' rail-' + rail : '');
  $('ipad').replaceChildren(h('div', { class: 'm-screen' }, rail === 'left' ? [tabbar, body] : [body, tabbar]));
  document.querySelectorAll('#orient button').forEach((b) => b.classList.toggle('on', b.dataset.o === orient));
  fitGrid();
}

// a page or menu that shows something by itself (notifications, sound...): a picture of it
function kindScreen(type, onclick, sel) {
  return click('m-kind', false, sel, onclick,
    h('div', { class: 'm-kic' }, iconNode(PAGE_ICONS[type] || 'play')),
    h('div', { class: 'm-kt' }, KIND_NAMES[type] || T('미디어')),
    h('p', {}, KIND_NOTES[type] || ''));
}

function keyGrid(g) {
  if (!g.rows) g.rows = hasMenu(page()) ? 4 : 5;
  const n = slots(g);
  const el = h('div', { class: 'm-grid' });
  el.style.gridTemplateColumns = `repeat(${gridDims(g)[0]}, var(--slot))`;
  for (let i = 0; i < n; i++) {
    const b = g.buttons[i];
    const cell = h('div', {
      class: 'slot' + (b ? '' : ' empty') + (state.focus === 'slot' && state.slot === i ? ' selected' : ''),
      draggable: b ? 'true' : null,
      title: b ? T('눌러서 고치기 · 끌어서 옮기기') : T('눌러서 버튼 만들기'),
      onclick: () => select('slot', { slot: i }),
      ondragstart: () => { dragFrom = i; },
      ondragover: (e) => { e.preventDefault(); cell.classList.add('dragover'); },
      ondragleave: () => cell.classList.remove('dragover'),
      ondrop: (e) => {
        e.preventDefault();
        if (dragFrom === null || dragFrom === i) return;
        [g.buttons[dragFrom], g.buttons[i]] = [g.buttons[i], g.buttons[dragFrom]];
        dragFrom = null; changed(); select('slot', { slot: i });
      },
    });
    if (b) {
      if (b.color) cell.style.background = themeColor(b.color);
      else cell.classList.add('cat-' + buttonCat(b.action));
      const ic = buttonIcon(b);
      if (ic) cell.append(h('div', { class: 'ic' }, ic));
      cell.append(h('div', { class: 'lb' }, b.label || ''));
      if (b.hold || b.holdToRun) cell.classList.add('has-hold');
    } else {
      cell.append(h('div', { class: 'plus' }, '+'));
    }
    el.append(cell);
  }
  return h('div', { class: 'm-gridwrap' }, el);
}

const gridDims = (g) => orient === 'wide' ? [g.rows || 5, g.columns || 4] : [g.columns || 4, g.rows || 5];

// the keys as big as the pretend screen allows
function fitGrid() {
  const wrap = document.querySelector('.m-gridwrap');
  if (!wrap) return;
  const [cols, rows] = gridDims(grid()), gap = 8;
  const s = Math.floor(Math.min((wrap.clientWidth - gap * (cols - 1)) / cols, (wrap.clientHeight - gap * (rows - 1)) / rows));
  wrap.style.setProperty('--slot', Math.max(36, Math.min(150, s)) + 'px');
}

// ---------------------------------------------------------------- changing pages and menus

function addPageToGroup() {
  const g = page().group;
  const i = state.page + 1;
  state.deck.pages.splice(i, 0, { name: T('새 페이지'), group: g, columns: 4, rows: 5, buttons: [] });
  changed(); selectPage(i);
}

function newPage(kind) {
  const p = kind === 'buttons' ? { name: T('새 페이지'), columns: 4, rows: 5, buttons: [] }
    : kind === 'menu' ? { name: T('새 페이지'), sections: [{ name: T('기본'), icon: '', columns: 4, rows: 4, buttons: [] }] }
    : { name: KIND_NAMES[kind], type: kind };
  // the monitor page goes with PC status, as a tab beside it
  const st = kind === 'monitors' && state.deck.pages.find((x) => x.type === 'status');
  if (st) {
    st.group = st.group || st.name;
    p.group = st.group;
    let at = -1;
    state.deck.pages.forEach((x, i) => { if (x.group === st.group) at = i; });
    state.deck.pages.splice(at + 1, 0, p);
    changed(); selectPage(at + 1);
    return;
  }
  state.deck.pages.push(p);
  changed(); selectPage(state.deck.pages.length - 1);
}

// Ready-made pages of one program's shortcuts, each button named after what it does. The keys are
// the programs' own defaults on Windows, from their help pages (checked 2026-12-30). A string is a
// shortcut sent to that program; an object is an action of its own.
const PACKS = [
  { name: 'Discord', icon: 'chat', app: 'discord.exe', keys: [
    [T('디코 마이크'), { type: 'discord', cmd: 'mute' }, 'mic'], [T('디코 헤드셋'), { type: 'discord', cmd: 'deafen' }, 'headphones'],
    [T('빠른 이동'), 'ctrl+k', 'search'], [T('전화 받기'), 'ctrl+enter', 'bell'], [T('전화 거절'), 'esc', 'x']] },
  { name: 'Zoom', icon: 'video', app: 'zoom.exe', keys: [
    [T('마이크'), 'alt+a', 'mic'], [T('카메라'), 'alt+v', 'video'], [T('화면 공유'), 'alt+s', 'monitor'], [T('손 들기'), 'alt+y', 'up'],
    [T('채팅'), 'alt+h', 'chat'], [T('참가자'), 'alt+u', 'grid'], [T('녹화'), 'alt+r', 'record']] },
  { name: 'Teams', icon: 'video', app: 'ms-teams.exe', keys: [
    [T('마이크'), 'ctrl+shift+m', 'mic'], [T('카메라'), 'ctrl+shift+o', 'video'], [T('화면 공유'), 'ctrl+shift+e', 'monitor'], [T('손 들기'), 'ctrl+shift+k', 'up'],
    [T('전화 받기'), 'ctrl+shift+s', 'bell'], [T('전화 거절'), 'ctrl+shift+d', 'x'], [T('통화 끝내기'), 'ctrl+shift+h', 'power']] },
  { name: 'Photoshop', icon: 'crop', app: 'photoshop.exe', keys: [
    [T('실행 취소'), 'ctrl+z', 'left'], [T('다시 실행'), 'ctrl+shift+z', 'right'], [T('자유 변형'), 'ctrl+t', 'crop'], [T('새 레이어'), 'ctrl+shift+n', 'note'],
    [T('레이어 복제'), 'ctrl+j', 'copy'], [T('보이는 것 병합'), 'ctrl+shift+e', 'grid'], [T('선택 해제'), 'ctrl+d', 'x'], [T('선택 반전'), 'shift+f7', 'split'],
    [T('레벨'), 'ctrl+l', 'sun'], [T('화면에 맞추기'), 'ctrl+0', 'monitor']] },
];

function addPack(name) {
  const k = PACKS.find((x) => x.name === name);
  state.deck.pages.push({ name: k.name, icon: k.icon, columns: 4, rows: 5,
    buttons: k.keys.map(([label, act, icon]) => ({ label, icon, action: typeof act === 'string' ? { type: 'hotkey', keys: act, app: [k.app] } : { ...act } })) });
  changed(); selectPage(state.deck.pages.length - 1);
}

function reorderPages(ents) {
  const cur = page();
  state.deck.pages = ents.flatMap((e) => e.pages.map((i) => state.deck.pages[i]));
  state.page = state.deck.pages.indexOf(cur);
  changed(); renderAll();
}
function addMenu() {
  const p = page();
  const rows = menuRows(p);
  const sec = { name: T('새 메뉴'), icon: '', columns: 4, rows: 4, buttons: [] };
  rows.push({ group: '', secs: [sec] });
  state.focus = 'menu';
  setRows(p, rows, sec);
}
function addTab(p, row) {
  const rows = menuRows(p);
  const r = rows.find((x) => x.secs[0] === row.secs[0]);
  if (!r.group) r.group = uniqueGroup(p, r.secs[0].name);
  const sec = { name: T('새 탭'), icon: '', columns: r.secs[0].columns || 4, rows: r.secs[0].rows || 4, buttons: [] };
  r.secs.push(sec);
  state.focus = 'menu';
  setRows(p, rows, sec);
}

// Turning the menu on moves the page's buttons into a first menu item; turning it off
// gathers every menu's buttons back onto the page.
function setMenu(p, on) {
  if (on && !hasMenu(p)) {
    p.sections = [{ name: T('기본'), icon: '', columns: p.columns || 4, rows: 4, buttons: p.buttons || [] }];
    delete p.buttons;
  } else if (!on && hasMenu(p)) {
    p.buttons = p.sections.flatMap((sec) => (sec.buttons || []).filter(Boolean));
    delete p.sections;
  }
  state.sec = 0; state.slot = null;
}

// Rows of the left menu in the order the iPad shows them: [{ group, secs: [section, ...] }].
// A row with tabs is a group (sections sharing a "group" name).
function menuRows(p) {
  const rows = [], byGroup = {};
  for (const sec of p.sections) {
    const g = sec.type === 'bookmarks' ? '' : (sec.group || '');
    if (g && byGroup[g]) { byGroup[g].secs.push(sec); continue; }
    const row = { group: g, secs: [sec] };
    if (g) byGroup[g] = row;
    rows.push(row);
  }
  return rows;
}

// Writes rows back as the flat section list (a group's tabs next to each other) and keeps the
// given section selected. A group left with one tab becomes a plain menu item again.
function setRows(p, rows, selected) {
  for (const r of rows) {
    // a group keeps its name even with a single tab left: it may be one on purpose ("웹" with only
    // 브라우저 in it); 탭에서 빼서 따로 메뉴로 is how a tab leaves its group
    for (const sec of r.secs) { if (r.group) sec.group = r.group; else delete sec.group; }
  }
  p.sections = rows.filter((r) => r.secs.length).flatMap((r) => r.secs);
  state.sec = Math.max(0, p.sections.indexOf(selected));
  state.slot = null;
  changed(); renderAll();
}
const takeSec = (rows, sec) => { for (const r of rows) { const i = r.secs.indexOf(sec); if (i >= 0) r.secs.splice(i, 1); } };

function uniqueGroup(p, name, except) {
  const used = new Set(p.sections.map((x) => x.group).filter((g) => g && g !== except));
  const base = name || T('묶음');
  let g = base, n = 2;
  while (used.has(g)) g = base + ' ' + n++;
  return g;
}

// The programs a page's buttons send keys to (what the page follows when it names none itself).
function autoApps(g) {
  const out = [];
  for (const b of g.buttons || []) {
    const a = b && b.action && b.action.app;
    for (const x of Array.isArray(a) ? a : a ? [a] : []) if (!out.includes(x.toLowerCase())) out.push(x.toLowerCase());
  }
  return out;
}

// <datalist id="window-names">: programs with a window open on the PC right now.
function windowList() {
  const dl = h('datalist', { id: 'window-names' });
  const fill = () => dl.replaceChildren(...(state.windows || []).map((n) => h('option', { value: n })));
  if (state.windows) fill();
  else api('/api/edit/windows').then((r) => { state.windows = r.apps || []; fill(); }).catch(() => {});
  return dl;
}

// Game triggers (deck.triggers: [{app, display, layout, restore}]): when the program opens a window,
// the server puts a saved monitor setup and window layout in place, and puts back the earlier
// ones when it closes. The tablet's page follows through "autopage" above.
function triggerBox() {
  const box = h('div', { class: 'layout-box trigger-box' });
  const draw = () => {
    const list = state.deck.triggers || [];
    const names = (key) => (state.deck[key] || []).map((x) => x.name);
    const pick = (t, key, label, saved) => [h('label', {}, label),
      h('select', { onchange: (e) => { if (e.target.value) t[key] = e.target.value; else delete t[key]; changed(); } },
        h('option', { value: '', selected: !t[key] }, T('바꾸지 않기')),
        saved.map((n) => h('option', { value: n, selected: t[key] === n }, n)))];
    const row = (t) => {
      const restore = h('input', { type: 'checkbox', checked: t.restore !== false });
      restore.addEventListener('change', () => { if (restore.checked) delete t.restore; else t.restore = false; changed(); });
      return h('div', { class: 'trigger' },
        h('label', {}, T('프로그램')),
        h('input', { value: t.app || '', list: 'window-names', placeholder: T('예: ') + 'eldenring.exe',
          onchange: (e) => { t.app = e.target.value.trim().toLowerCase(); changed(); } }),
        pick(t, 'display', T('모니터 구성'), names('displays')),
        pick(t, 'layout', T('윈도우 배치'), names('layouts')),
        h('label', { class: 'check' }, restore, T('끝나면 원래대로 돌리기')),
        h('button', { onclick: () => {
          list.splice(list.indexOf(t), 1);
          if (!list.length) delete state.deck.triggers;
          changed(); draw();
        } }, T('이 연결 지우기')));
    };
    box.replaceChildren(
      h('h3', {}, T('게임을 켜면')),
      h('p', { class: 'note' }, T('프로그램이 켜지면 저장한 모니터 구성과 윈도우 배치로 바꾸고, 끝나면 켜기 전으로 돌려요. 모니터 구성과 배치는 버튼 편집에서 "모니터 구성"이나 "윈도우 배치" 버튼을 만들 때 저장해요. 태블릿 페이지는 위의 "페이지 넘기기"로 따라와요.')),
      ...list.map(row),
      h('button', { class: 'wide', onclick: () => {
        (state.deck.triggers || (state.deck.triggers = [])).push({ app: '' });
        changed(); draw();
      } }, T('게임 연결 추가')),
      windowList());
  };
  draw();
  return box;
}

// Saved window layouts (deck.layouts: [{name, windows: [{exe, title, state, rect}]}]): pick the one
// this button brings back, save the windows as they are now under a new name, or save over one.
function layoutBox(a, b, refresh) {
  const layouts = state.deck.layouts || (state.deck.layouts = []);
  const box = h('div', { class: 'layout-box' });
  const STATE = { max: T('최대화'), min: T('최소화'), normal: '' };
  const pick = (n) => {
    const was = a.layout;
    a.layout = n;
    // the button's name follows the layout's, unless it was named by hand
    if (b.label !== '-' && (!b.label || b.label === was || b.label === WINDOW_SHORT.layout[0])) b.label = n;
  };
  const draw = (msg) => {
    const cur = layouts.find((l) => l.name === a.layout);
    const name = h('input', { type: 'text', placeholder: T('새 배치 이름 (예: 방송용)') });
    const capture = async (into) => {
      const n = name.value.trim();
      if (!into && !n) { name.focus(); return; }
      let r;
      try { r = await api('/api/edit/layout'); } catch (e) { draw(T('서버에 연결할 수 없어요')); return; }
      if (!r.ok || !r.windows.length) { draw(T('열린 윈도우가 없어요')); return; }
      let target = into || layouts.find((l) => l.name === n);
      if (target) target.windows = r.windows;
      else layouts.push(target = { name: n, windows: r.windows });
      pick(target.name);
      refresh();
      draw(T('윈도우 {n}개의 자리를 저장했어요', { n: r.windows.length }));
    };
    box.replaceChildren(
      h('label', {}, T('불러올 배치')),
      layouts.length
        ? h('select', { onchange: (e) => { pick(e.target.value); refresh(); draw(); } },
          h('option', { value: '', selected: !cur }, T('고르세요')),
          layouts.map((l) => h('option', { value: l.name, selected: l === cur }, l.name)))
        : h('p', { class: 'note' }, T('아직 저장한 배치가 없어요')),
      cur ? h('ul', { class: 'layout-list' }, cur.windows.map((w) => h('li', {},
        h('b', {}, w.exe.replace(/\.exe$/i, '')), STATE[w.state] ? ' · ' + STATE[w.state] : '', h('small', {}, w.title)))) : '',
      cur ? h('div', { class: 'layout-acts' },
        h('button', { onclick: () => capture(cur) }, T('지금 배치로 다시 저장')),
        h('button', { onclick: () => {
          if (!confirm(T('\'{n}\' 배치를 지울까요? 이 배치를 쓰는 다른 버튼도 동작하지 않게 돼요.', { n: cur.name }))) return;
          layouts.splice(layouts.indexOf(cur), 1);
          a.layout = '';
          refresh(); draw();
        } }, T('이 배치 지우기'))) : '',
      h('div', { class: 'layout-new' }, name, h('button', { class: 'primary', onclick: () => capture(null) }, T('지금 윈도우 배치를 새로 저장'))),
      h('p', { class: 'note' }, msg || T('PC에서 윈도우들을 원하는 자리에 놓고 저장하세요. 버튼을 누르면 프로그램마다 저장한 자리로 돌아가요. 꺼져 있는 프로그램은 건너뛰어요.')));
  };
  draw();
  return box;
}

// Saved monitor layouts (deck.displays: [{name, paths, modes, monitors}]): which monitors are on,
// where they sit, the main one, resolution and refresh rate. Pick the one this button puts in
// place, or save the monitors as they are now.
function displayBox(a, b, refresh) {
  const displays = state.deck.displays || (state.deck.displays = []);
  const box = h('div', { class: 'layout-box' });
  const pick = (n) => {
    const was = a.name;
    a.name = n;
    if (b.label !== '-' && (!b.label || b.label === was || b.label === T('새 버튼'))) b.label = n;
  };
  const draw = (msg) => {
    const cur = displays.find((d) => d.name === a.name);
    const name = h('input', { type: 'text', placeholder: T('새 구성 이름 (예: 게임용)') });
    const capture = async (into) => {
      const n = name.value.trim();
      if (!into && !n) { name.focus(); return; }
      let r;
      try { r = await api('/api/edit/display'); } catch (e) { draw(T('서버에 연결할 수 없어요')); return; }
      if (!r.ok) { draw(r.error || T('모니터 구성을 읽지 못했어요')); return; }
      let target = into || displays.find((d) => d.name === n);
      if (!target) displays.push(target = { name: n });
      Object.assign(target, r.display);
      pick(target.name);
      refresh();
      draw(T('모니터 {n}대의 구성을 저장했어요', { n: r.display.monitors.length }));
    };
    box.replaceChildren(
      h('label', {}, T('바꿀 모니터 구성')),
      displays.length
        ? h('select', { onchange: (e) => { pick(e.target.value); refresh(); draw(); } },
          h('option', { value: '', selected: !cur }, T('고르세요')),
          displays.map((d) => h('option', { value: d.name, selected: d === cur }, d.name)))
        : h('p', { class: 'note' }, T('아직 저장한 모니터 구성이 없어요')),
      cur ? h('ul', { class: 'layout-list' }, (cur.monitors || []).map((m) => h('li', {},
        h('b', {}, m.name), m.main ? ' · ' + T('주 모니터') : '',
        h('small', {}, m.width + '×' + m.height + ' · ' + m.hz + 'Hz')))) : '',
      cur ? h('div', { class: 'layout-acts' },
        h('button', { onclick: () => capture(cur) }, T('지금 구성으로 다시 저장')),
        h('button', { onclick: () => {
          if (!confirm(T('\'{n}\' 모니터 구성을 지울까요? 이 구성을 쓰는 다른 버튼도 동작하지 않게 돼요.', { n: cur.name }))) return;
          displays.splice(displays.indexOf(cur), 1);
          a.name = '';
          refresh(); draw();
        } }, T('이 구성 지우기'))) : '',
      h('div', { class: 'layout-new' }, name, h('button', { class: 'primary', onclick: () => capture(null) }, T('지금 모니터 구성을 새로 저장'))),
      h('p', { class: 'note' }, msg || T('윈도우 설정 > 디스플레이에서 모니터를 원하는 대로 맞춘 뒤 저장하세요. 버튼을 누르면 그 구성으로 바뀌고, 태블릿에서 15초 안에 \'그대로 두기\'를 누르지 않으면 원래대로 돌아가요. 화면이 안 나와도 안전해요.')));
  };
  draw();
  return box;
}

// Bookmarks page: which browser profiles the iPad shows (page.browsers, a list of profile keys).
// Ticking boxes changes nothing until 완료; nothing picked means every profile that has bookmarks.
function browserPicker(p) {
  const box = h('div', { class: 'browser-pick' }, h('p', { class: 'note' }, T('불러오는 중…')));
  const done = h('button', { class: 'primary', disabled: true }, T('완료'));
  const msg = h('span', { class: 'note', style: 'margin-left:12px' });
  const wrap = h('div', { class: 'picker' },
    h('label', {}, T('태블릿에 보여줄 즐겨찾기')),
    h('p', { class: 'note' }, T('하나만 고르면 태블릿에 브라우저 고르는 칸 없이 바로 보여요. 아무것도 안 고르면 즐겨찾기가 있는 프로필을 전부 보여줘요.')),
    box, h('div', { style: 'margin-top:12px' }, done, msg));
  api('/api/edit/browsers').then((r) => {
    const list = r.browsers || [];
    if (!list.length) { box.replaceChildren(h('p', { class: 'note' }, T('이 PC에서 크롬·브레이브·엣지·웨일 프로필을 찾지 못했어요.'))); return; }
    const picked = new Set(p.browsers || []);
    const same = () => { const now = list.map((x) => x.key).filter((k) => picked.has(k)); const was = p.browsers || []; return now.length === was.length && now.every((k, i) => k === was[i]); };
    box.replaceChildren(...list.map((b) => {
      const cb = h('input', { type: 'checkbox', checked: picked.has(b.key), style: 'width:auto;margin-right:10px' });
      cb.addEventListener('change', () => {
        if (cb.checked) picked.add(b.key); else picked.delete(b.key);
        done.disabled = same();
        msg.textContent = done.disabled ? '' : T('완료를 눌러야 반영돼요');
      });
      return h('label', { class: 'pick-row' }, cb, h('span', {}, b.title), h('small', {}, T('{n}개', { n: b.count })));
    }));
    done.addEventListener('click', () => {
      p.browsers = list.map((x) => x.key).filter((k) => picked.has(k));
      done.disabled = true;
      msg.textContent = T('반영했어요');
      changed();
    });
  }).catch(() => box.replaceChildren(h('p', { class: 'note' }, T('목록을 불러오지 못했어요.'))));
  return wrap;
}

// ---------------------------------------------------------------- right panel: small parts

// Folded: the icon in use and a 변경 button; the full list only opens on 변경, and folds
// again once an icon is picked.
function iconPicker(cur, onPick, opts = {}) {
  const box = h('div', { class: 'icon-pick' });
  const wrap = h('div', { class: 'icons' });
  let value = cur || '', open = false;
  const set = (v) => { value = v; open = false; draw(); onPick(v); };
  const shown = () => {
    if (!value) return h('span', { class: 'ic-none' }, opts.none || T('없음'));
    if (value === 'exe' && opts.exe) return h('img', { class: 'exe', src: '/api/edit/exeicon?a=' + encodeURIComponent(JSON.stringify(opts.exe)) });
    if (value.startsWith('img:')) return h('img', { src: '/icons/' + value.slice(4) });
    return h('span', { html: window.deckIconSvg(value) });
  };
  const draw = () => {
    if (!open) {
      box.replaceChildren(h('div', { class: 'ic-row' }, h('div', { class: 'ic-cur', title: T('지금 아이콘 · 눌러서 바꾸기'), onclick: () => { open = true; draw(); } }, shown()),
        h('button', { onclick: () => { open = true; draw(); } }, T('변경'))));
      return;
    }
    drawList();
    box.replaceChildren(wrap, h('div', { class: 'ic-row' }, h('button', { onclick: () => { open = false; draw(); } }, T('닫기'))));
  };
  const drawList = () => {
    const btns = [h('button', { class: value ? '' : 'on', onclick: () => set('') }, opts.none || T('없음'))];
    if (opts.exe) {
      btns.push(h('button', { class: 'exe-pick' + (value === 'exe' ? ' on' : ''), title: T('프로그램 아이콘'), onclick: () => set('exe') },
        h('img', { src: '/api/edit/exeicon?a=' + encodeURIComponent(JSON.stringify(opts.exe)) })));
    }
    if (opts.images) {
      for (const img of state.images) {
        const v = 'img:' + img;
        btns.push(h('button', { class: value === v ? 'on' : '', onclick: () => set(v) }, h('img', { src: '/icons/' + img })));
      }
    }
    for (const n of Object.keys(window.DECK_ICONS)) {
      btns.push(h('button', { class: value === n ? 'on' : '', title: n, html: window.deckIconSvg(n), onclick: () => set(n) }));
    }
    wrap.replaceChildren(...btns);
  };
  draw();
  box.redraw = (v) => { value = v || ''; draw(); };
  return box;
}

function stepper(val, min, max, on) {
  const num = h('span', { class: 'st-n' }, String(val));
  const go = (d) => () => {
    const v = Math.min(max, Math.max(min, val + d));
    if (v === val || on(v) === false) return;  // on() returns false to refuse the new value
    val = v; num.textContent = v;
  };
  return h('div', { class: 'stepper' }, h('button', { onclick: go(-1), title: T('줄이기') }, '−'), num, h('button', { onclick: go(1), title: T('늘리기') }, '+'));
}

// How many keys across and down, for a page or a menu item: two steppers beside a small tablet
// that draws the grid, so it is plain which number runs sideways (↔) and which up and down (↕).
// The grid size as it looks in the editor's current view. The deck keeps columns x rows for the
// tablet standing up; lying down the tablet turns the grid on its side, so there "across" is rows.
function sizeFields(g, defRows) {
  const wide = orient === 'wide';
  const acrossKey = wide ? 'rows' : 'columns', downKey = wide ? 'columns' : 'rows';
  const val = (k) => g[k] || (k === 'rows' ? defRows : 4);
  const pic = h('div', { class: 'sz-pic' });
  const draw = () => {
    const c = val(acrossKey), r = val(downKey);
    pic.style.gridTemplateColumns = `repeat(${c}, 1fr)`;
    pic.style.gridTemplateRows = `repeat(${r}, 1fr)`;
    pic.replaceChildren(...Array.from({ length: c * r }, () => h('i')));
  };
  // Buttons keep their row and column in this view: a wider grid gains empty keys on the right,
  // a taller one empty keys at the bottom. Keys are stored by slot number (row by row), so a width
  // change moves each button to the slot that keeps its place. Shrinking may only drop an empty
  // right column or bottom row; a button there would be cut off, so the change is refused.
  const warn = h('p', { class: 'note sz-warn' });
  const set = (key) => (v) => {
    const A = val(acrossKey), D = val(downKey);
    const nA = key === acrossKey ? v : A, nD = key === downKey ? v : D;
    const b = g.buttons || [];
    let cut = 0;
    b.forEach((x, i) => { if (x && (i % A >= nA || Math.floor(i / A) >= nD)) cut++; });
    if (cut) {
      warn.textContent = key === acrossKey
        ? T('오른쪽 끝 줄에 버튼이 {n}개 있어서 가로를 줄일 수 없어요. 그 버튼을 다른 칸으로 옮기거나 지운 뒤 줄여 주세요.', { n: cut })
        : T('맨 아래 줄에 버튼이 {n}개 있어서 세로를 줄일 수 없어요. 그 버튼을 다른 칸으로 옮기거나 지운 뒤 줄여 주세요.', { n: cut });
      return false;
    }
    warn.textContent = '';
    if (nA !== A) {
      const out = [];
      b.forEach((x, i) => { if (x) out[Math.floor(i / A) * nA + i % A] = x; });
      g.buttons = Array.from({ length: out.length }, (_, i) => out[i] || null);
    }
    g[key] = v; state.slot = null; changed(); renderIpad(); draw();
  };
  draw();
  return [
    h('label', {}, T('버튼 칸 수')),
    h('div', { class: 'sz' },
      h('div', { class: 'sz-tab' + (wide ? ' wide' : '') }, pic),
      h('div', { class: 'sz-ctl' },
        h('div', {}, h('small', {}, '↔ ' + T('가로 (옆으로 몇 칸)')), stepper(val(acrossKey), 2, 8, set(acrossKey))),
        h('div', {}, h('small', {}, '↕ ' + T('세로 (위아래로 몇 칸)')), stepper(val(downKey), 2, 8, set(downKey))))),
    warn,
    h('p', { class: 'note' }, wide
      ? T('태블릿을 눕혔을 때 기준이에요. 세우면 가로와 세로가 서로 바뀌어요.')
      : T('태블릿을 세웠을 때 기준이에요. 눕히면 가로와 세로가 서로 바뀌어요.')),
  ];
}

function nameField(label, obj, onName) {
  return [h('label', {}, label), h('input', { class: 'big', value: obj.name || '', oninput: (e) => {
    obj.name = e.target.value || T('이름 없음'); onName && onName(obj.name); changed(); renderIpad();
  } })];
}

// Page and menu panels come in tabs, so nothing sits folded away at the bottom. The tab picked
// stays while other pages and menus are picked (going through menus to set their programs).
// Pages and menus have two tabs: what is in it, and the rest (programs that open it, groups,
// export). The name and icon are changed from the head, as on a key (see shownSwitch).
const PANEL_TABS = [['content', T('담는 것')], ['more', T('자동 열기 · 기타')]];
function panelTabs() {
  const cur = PANEL_TABS.some(([k]) => k === state.panelTab) ? state.panelTab : 'content';
  const bar = h('div', { class: 'seg settings-tabs' }, PANEL_TABS.map(([k, label]) =>
    h('button', { class: k === cur ? 'on' : '', onclick: () => { state.panelTab = k; renderPanel(); } }, label)));
  return [cur, bar];
}

// The 프로그램 연결 tab of a page or menu: which programs open it, and whether the tablet stays there.
function followFields(g, label) {
  if (!state.deck.autopage) {
    const on = h('input', { type: 'checkbox' });
    on.addEventListener('change', () => { state.deck.autopage = true; changed(); renderPanel(); });
    return [h('label', { class: 'check toggle' }, on, T('PC에서 쓰는 프로그램에 맞춰 페이지 넘기기')),
      h('p', { class: 'note' }, T('켜면 포토샵을 쓸 때 포토샵 페이지가 열리는 식으로 태블릿 화면이 따라와요.'))];
  }
  const noFollow = h('input', { type: 'checkbox', checked: !!g.noFollow });
  noFollow.addEventListener('change', () => { if (noFollow.checked) g.noFollow = true; else delete g.noFollow; changed(); renderPanel(); });
  return [
    ...(label ? [h('label', { class: 'check' }, noFollow, T('이 화면으로는 넘어오지 않기')),
      h('p', { class: 'note' }, T('버튼에 프로그램이 지정돼 있어도, 그 프로그램을 쓸 때 이 화면으로 넘어오지 않아요.'))] : []),
    ...((label && !g.noFollow && appsField(g, label)) || []),
    ...(stayField(g) || [])];
}

function more(...kids) {
  const d = h('details', { class: 'more', ontoggle: () => { state.more = d.open; } }, h('summary', {}, T('더 보기')), ...kids);
  d.open = !!state.more;
  return d;
}

// a button that asks once more before it deletes
const kicker = (text) => h('div', { class: 'p-kicker' }, text);
const titleEl = (text) => h('h2', { class: 'p-title' }, text);

// Delete, the same everywhere (pages, menus, keys): a "지우기" button beside the name that turns
// red and asks once before it deletes.
function binBtn(label, fn) {
  const b = h('button', { class: 'p-del', title: label }, T('지우기'));
  b.addEventListener('click', () => {
    if (b.dataset.armed) { fn(); return; }
    b.dataset.armed = '1';
    b.textContent = T('한 번 더 누르면 지워져요');
  });
  return b;
}

// The on/off switch shared by the editor: a checkbox drawn as a sliding switch (see label.check in
// edit.css). Here it sits right of a panel title and says whether the tablet shows that item.
// list: the item's siblings, so the last one shown cannot be switched off.
// del: { label, fn } puts a delete button beside the switch (a first press asks, a second deletes).
// head: { kicker, icon } lays it out like a key's head: a small tile of it, its kind over its
// name, then the switch and delete, so tabs, menus and keys read alike.
function shownSwitch(title, item, list, lastMsg, del, head) {
  const box = h('input', { type: 'checkbox', checked: !item.hidden });
  box.addEventListener('change', () => {
    if (!box.checked && list.filter((x) => !x.hidden).length <= 1) { box.checked = true; setStatus(lastMsg, 'error'); return; }
    if (box.checked) delete item.hidden; else item.hidden = true;
    changed(); renderAll();
  });
  const sw = h('label', { class: 'check shown', title: T('태블릿에 보이기') }, box, h('span', {}, item.hidden ? T('꺼짐') : T('켜짐')));
  if (head) {
    const tile = h('div', { class: 'preview' }, h('div', { class: 'slot big' },
      h('div', { class: 'ic' }, iconNode(head.icon)), h('div', { class: 'lb' }, item.name || '')));
    return headBox(tile, kicker(head.kicker), title, sw, editBtn(), del ? binBtn(del.label, del.fn) : null);
  }
  return h('div', { class: 'p-title-row' }, title, sw, del ? binBtn(del.label, del.fn) : null);
}
// Name and icon (and a key's look) are changed from the head: pressing the tile, the name or
// "수정" opens the fields right under it; pressing 저장 closes them. Picking another item
// closes them (see select).
// closing them with 저장 also writes the file, as the 저장 button at the top does
const toggleLook = () => { if (state.editLook && dirty) save(); state.editLook = !state.editLook; renderPanel(); };
const lookOpener = (el) => { el.classList.add('look-open'); el.title = T('이름과 아이콘 바꾸기'); el.addEventListener('click', toggleLook); return el; };
const editBtn = () => h('button', { class: 'p-edit' + (state.editLook ? ' on' : ''), onclick: toggleLook }, state.editLook ? T('저장') : T('수정'));
const lookBox = (...kids) => state.editLook ? h('div', { class: 'look-box' }, ...kids) : null;
// The head of a page, menu or key. 수정 changes its name and icon, so it sits right beside the
// name. The on/off switch and 지우기 decide whether the item is there at all, a different kind of
// thing, so they stand apart at the right end.
const headBox = (tile, kick, title, sw, edit, del) => h('div', { class: 'b-head' }, lookOpener(tile),
  h('div', { class: 'b-name' }, lookOpener(kick), h('div', { class: 'b-title' }, lookOpener(title), edit)),
  h('div', { class: 'b-life' }, sw, del));
// the name on the small tile in a panel's head follows the name being typed
const headTile = (name) => { const lb = document.querySelector('#panel .b-head .preview .lb'); if (lb) lb.textContent = name; };
const offNote = (item) => item.hidden
  ? h('p', { class: 'note off-note' }, T('꺼져 있어요. 태블릿에는 안 보이지만 버튼은 그대로 남아 있어요. 다시 켜면 돌아와요.')) : null;
// pic: a little picture shown in place of the icon, where words alone don't tell two apart
const cards = (list, onPick, cur) => h('div', { class: 'cards' }, list.map(([v, name, icon, desc, pic]) =>
  h('button', { class: 'card' + (v === cur ? ' on' : '') + (pic ? ' pic' : ''), onclick: () => onPick(v) },
    pic ? pic.cloneNode(true) : h('span', { class: 'cic' }, iconNode(icon)), h('b', {}, name), h('small', {}, desc))));

// ---------------------------------------------------------------- right panel: what to show

function renderPanel() {
  const f = state.focus, p = page();
  let parts;
  if (f === 'colors' || f === 'backup') { state.settingsTab = f; state.focus = 'settings'; return renderPanel(); }
  if (DECK_PANELS.includes(f)) parts = settingsPanel(f);
  else if (f === 'newpage') parts = newPagePanel();
  else if (f === 'page') parts = pagePanel();
  else if (f === 'menu' && isButtons(p) && hasMenu(p)) parts = menuPanel();
  else if (f === 'slot' && state.slot !== null && isButtons(p) && grid().type !== 'bookmarks') parts = current() && !state.picking ? buttonPanel() : pickPanel();
  else parts = helpPanel();
  document.querySelectorAll('header [data-panel]').forEach((b) => b.classList.toggle('on', b.dataset.panel === f));
  const box = $('panel');
  box.replaceChildren(...parts.flat().filter(Boolean));
  box.scrollTop = 0;
  if ($('connect')) { connectKey = ''; refreshConnect(); }
}
const renderPad = () => renderIpad();
const renderInspector = () => renderPanel();

function helpPanel() {
  return [
    titleEl(T('이렇게 고쳐요')),
    h('ol', { class: 'steps' },
      h('li', {}, T('가운데 태블릿 화면에서 바꾸고 싶은 곳을 눌러요.')),
      h('li', {}, T('빈 칸(+)을 누르면 새 버튼을 만들어요.')),
      h('li', {}, T('버튼을 끌어다 놓으면 자리가 바뀌어요.')),
      h('li', {}, T('저장 버튼은 없어요. 바꾸면 바로 태블릿에 나와요.'))),
    h('p', { class: 'note' }, T('잘못 바꿨으면 위쪽 되돌리기를 누르세요.')),
    h('div', { id: 'connect' }),
  ];
}

// the header's whole-deck panels: settings (with colors and backup as its tabs) and connecting the tablet
const DECK_PANELS = ['colors', 'settings', 'backup', 'connect'];

function settingsPanel(part) {
  const lang = h('select', { onchange: async (e) => {
    state.deck.lang = e.target.value;
    clearTimeout(saveTimer);
    await save();
    sessionStorage.setItem('deck.edit.reopen', 'settings');
    location.reload();
  } }, h('option', { value: 'ko', selected: LANG === 'ko' }, '한국어'), h('option', { value: 'en', selected: LANG === 'en' }, 'English'));
  const clock = state.deck.clock || {};
  // a small tablet-shaped preview of the idle screen (landscape, about a third of an iPad's size)
  const pvTime = h('div', { class: 'cp-time' }), pvDate = h('div', { class: 'cp-date' });
  const preview = h('div', { class: 'clock-pv' }, h('div', { class: 'cp-box' }, pvTime, pvDate));
  const drawPreview = () => {
    const c = state.deck.clock || {}, k = 0.3125, now = new Date();
    if (window.deckClock) {
      const ch = window.deckClock.draw(pvTime, c, now, k, false);
      pvTime.style.top = 30 * k - ch + 'px';
      pvTime.parentNode && (pvTime.parentNode.style.marginTop = -Math.round((108 * k - ch) / 2) + 'px');
    }
    pvDate.textContent = LANG === 'en'
      ? now.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
      : (now.getMonth() + 1) + '월 ' + now.getDate() + '일 ' + '일월화수목금토'[now.getDay()] + '요일';
    clockFont.disabled = (c.style || 'digital') !== 'digital';
  };
  const setClock = (k, v) => { state.deck.clock = Object.assign({}, state.deck.clock || {}, { [k]: v }); drawPreview(); changed(); };
  const clockFont = h('select', { onchange: (e) => setClock('font', e.target.value) },
    [['thin', T('얇게 (기본)')], ['bold', T('굵게')], ['round', T('둥글게')], ['serif', T('명조')], ['mono', T('디지털 (고정폭)')]]
      .map(([v, t]) => h('option', { value: v, selected: v === (clock.font || 'thin') }, t)));
  const clockStyle = h('select', { onchange: (e) => { setClock('style', e.target.value); renderPanel(); } },
    [['digital', T('숫자 (기본)')], ['flip', T('플립 시계')], ['analog', T('바늘 시계')], ['lcd', T('디지털 알람시계')]]
      .map(([v, t]) => h('option', { value: v, selected: v === (clock.style || 'digital') }, t)));
  const moveNow = clock.move === true ? 'on' : clock.move === false ? 'off' : 'auto';
  const clockMove = h('select', { onchange: (e) => setClock('move', e.target.value === 'auto' ? null : e.target.value === 'on') },
    [['auto', T('자동 (태블릿에 맞게)')], ['on', T('움직이기')], ['off', T('움직이지 않기')]]
      .map(([v, t]) => h('option', { value: v, selected: v === moveNow }, t)));
  const clockSize = h('select', { onchange: (e) => setClock('size', e.target.value) },
    [['s', T('작게')], ['m', T('보통 (기본)')], ['l', T('크게')], ['xl', T('아주 크게')]]
      .map(([v, t]) => h('option', { value: v, selected: v === (clock.size || 'm') }, t)));
  drawPreview();
  const idleNow = typeof state.deck.idle === 'number' ? state.deck.idle : 10;
  const idleSel = h('select', { onchange: (e) => { state.deck.idle = +e.target.value; changed(); } },
    [0, 1, 3, 5, 10, 30, 60].map((m) => h('option', { value: m, selected: m === idleNow }, m ? T('{n}분 뒤', { n: m }) : T('쓰지 않기'))));
  const sideNow = state.deck.tabSide || 'left';
  const tabSide = h('div', { class: 'seg' }, [['left', T('왼쪽')], ['right', T('오른쪽')], ['bottom', T('아래')]].map(([v, label]) =>
    h('button', { class: v === sideNow ? 'on' : '', onclick: () => {
      if (v === 'left') delete state.deck.tabSide; else state.deck.tabSide = v;
      changed(); renderPanel();
    } }, label)));
  const updates = h('input', { type: 'checkbox', checked: state.deck.updateCheck !== false });
  updates.addEventListener('change', () => {
    if (updates.checked) delete state.deck.updateCheck; else state.deck.updateCheck = false;
    changed();
  });
  const follow = h('input', { type: 'checkbox', checked: !!state.deck.autopage });
  follow.addEventListener('change', () => {
    if (follow.checked) state.deck.autopage = true; else delete state.deck.autopage;
    changed(); renderPanel();
  });
  // the server recolors the stylesheet: fetch it again rather than reloading, so this panel stays open
  const pickTheme = async (key) => {
    if (key) state.deck.theme = key; else delete state.deck.theme;
    clearTimeout(saveTimer);
    await save();
    const css = document.querySelector('link[rel=stylesheet]');
    const next = css.cloneNode();
    next.href = 'edit.css?t=' + Date.now();  // relative, so the web demo finds its own copy
    next.onload = () => css.remove();
    css.after(next);
    renderAll();
  };
  const swatch = (bg, key, acc) => h('span', { class: 'tsw' }, h('i', { style: `background:${bg}` }), h('i', { style: `background:${key}` }), h('i', { style: `background:${acc}` }));
  const darkThemes = (state.themes || []).filter((t) => t.black < t.white), lightThemes = (state.themes || []).filter((t) => t.black > t.white);
  const hsl = (a, b, c) => `hsl(${a},${b * 100}%,${c * 100}%)`;
  const themeBtn = (t) => h('button', { class: 'theme' + (state.deck.theme === t.key ? ' on' : ''), onclick: () => pickTheme(t.key) },
    swatch(hsl(...themeTint(t, 0), t.black), hsl(...themeTint(t, 0.15), t.black + (t.white - t.black) * 0.15), hsl(t.acc[0], t.acc[1], t.acc[2])), t.name);
  const themes = h('div', { class: 'themes' },
    h('div', { class: 'tgroup' }, T('어두운 색')),
    h('button', { class: 'theme' + (state.deck.theme ? '' : ' on'), onclick: () => pickTheme('') }, swatch('#050607', '#22252b', '#e8a33d'), T('검정 (처음 색)')),
    darkThemes.map(themeBtn),
    h('div', { class: 'tgroup' }, T('밝은 색')),
    lightThemes.map(themeBtn));
  if (part === 'connect') return [
    kicker(T('전체')), titleEl(T('태블릿 연결')),
    h('div', { id: 'connect' }),
  ];
  // settings come in tabs: general, the idle clock, following the program in use on the PC, colors, backup
  const TABS = [['general', T('일반')], ['clock', T('시계')], ['follow', T('프로그램 연결')], ['colors', T('화면 색')], ['backup', T('백업')]];
  const tab = TABS.some(([k]) => k === state.settingsTab) ? state.settingsTab : 'general';
  const tabs = h('div', { class: 'seg settings-tabs' }, TABS.map(([k, label]) =>
    h('button', { class: k === tab ? 'on' : '', onclick: () => { state.settingsTab = k; renderPanel(); } }, label)));
  if (tab === 'colors') return [
    kicker(T('전체')), titleEl(T('설정')), tabs, themes,
    h('p', { class: 'note' }, T('태블릿과 이 편집 화면에 함께 적용돼요. 대기 화면 시계는 화면 보호를 위해 늘 검은색이에요.')),
    h('p', { class: 'note' }, T('OLED 태블릿(최신 아이패드 프로, 갤럭시 탭 S)은 어두운 색이 배터리와 번인에 좋아요. LCD 태블릿은 어느 색이든 같아요.')),
  ];
  if (tab === 'backup') return [
    kicker(T('전체')), titleEl(T('설정')), tabs,
    h('div', { class: 'row-btns' },
      h('button', { onclick: () => exportPages(state.deck.pages, 'dustdeck-all-pages') }, T('모든 페이지 내보내기')),
      importButton()),
    h('p', { class: 'note' }, T('모든 페이지를 파일 하나로 저장해요. 가져오면 지금 페이지 뒤에 붙어요(바뀌지 않아요).')),
    autoBackups(),
  ];
  if (tab === 'clock') return [
    kicker(T('전체')), titleEl(T('설정')), tabs,
    preview,
    h('button', { class: 'clock-show', onclick: (e) => {
      const b = e.currentTarget;
      api('/api/edit/showclock', {}).then((r) => {
        b.textContent = r && r.ok ? T('아이패드에 띄웠어요. 화면을 누르면 돌아와요') : T('띄우지 못했어요');
        setTimeout(() => { b.textContent = T('아이패드에 시계 띄워 보기'); }, 4000);
      });
    } }, T('아이패드에 시계 띄워 보기')),
    h('label', {}, T('시계 모양')), clockStyle,
    h('label', {}, T('크기')), clockSize,
    (clock.style || 'digital') === 'digital' ? [h('label', {}, T('글꼴')), clockFont] : null,
    h('label', {}, T('날씨 (도시 이름)')), cityInput(),
    h('label', {}, T('사진 액자 (PC의 사진 폴더)')), photoFields(),
    h('label', {}, T('대기 화면이 뜨는 때')), idleSel,
    h('p', { class: 'note' }, T('태블릿을 이만큼 안 만지거나 PC가 꺼지면 검은 화면에 시계가 떠요. 누르면 돌아와요.')),
    h('label', {}, T('조금씩 움직이기 (OLED 화면 보호)')), clockMove,
    h('p', { class: 'note' }, T('OLED 화면은 같은 자리에 글자가 오래 있으면 자국이 남아서, 시계가 1분마다 조금씩 자리를 옮겨요. 자동이면 옛 아이패드(iOS 12 이하, 모두 LCD)에서는 가운데에 가만히 있어요.')),
    h('p', { class: 'note' }, T('알람은 아이패드의 대기 화면 아래 "알람 설정"을 눌러 맞춰요. PC가 꺼져도 울려요.')),
  ];
  if (tab === 'follow') return [
    kicker(T('전체')), titleEl(T('설정')), tabs,
    h('label', { class: 'check' }, follow, T('PC에서 쓰는 프로그램에 맞춰 페이지 넘기기')),
    h('p', { class: 'note' }, state.deck.autopage
      ? T('PC에서 다른 프로그램을 앞으로 가져오면 태블릿이 그 프로그램용 페이지로 넘어갈지 묻고, 10초 뒤에 넘어가요. 어느 프로그램이 어느 화면을 여는지는 페이지나 메뉴를 누른 뒤 "프로그램 연결" 탭에서 정해요. 태블릿을 만지는 중에는 묻지 않아요.')
      : T('켜면 포토샵을 쓸 때 포토샵 페이지가 열리는 식으로 태블릿 화면이 따라와요.')),
    triggerBox(),
  ];
  return [
    kicker(T('전체')), titleEl(T('설정')), tabs,
    h('label', {}, T('언어')), lang,
    h('label', {}, T('가로로 눕혔을 때 탭 자리')), tabSide,
    h('p', { class: 'note' }, T('태블릿을 눕히면 화면 높이가 짧아져서, 아래 탭을 옆에 세워 버튼 자리를 넓혀요. 세웠을 때는 늘 아래에 있어요.')),
    h('label', { class: 'check' }, updates, T('새 버전이 나오면 알려주기')),
    h('p', { class: 'note' }, T('하루에 한 번 GitHub에 최신 버전을 물어봐요. 새 버전이 있으면 트레이 아이콘 메뉴에서 바로 업데이트할 수 있어요. 지금 버전 {v}', { v: state.running })),
  ];
}

// 백업 tab: the automatic backups the PC keeps (backups/ next to deck.json), newest first, each
// with a button that puts it back. Putting one back first backs up what is there now.
function autoBackups() {
  const list = h('div', { class: 'bk-list' }, h('p', { class: 'note' }, T('불러오는 중…')));
  api('/api/edit/backups').then((r) => {
    const items = (r && r.backups) || [];
    if (!items.length) { list.replaceChildren(h('p', { class: 'note' }, T('아직 자동 백업이 없어요. 무언가를 바꾸면 그 전 상태가 저장돼요.'))); return; }
    list.replaceChildren(...items.map((b) => {
      const btn = h('button', { onclick: async () => {
        if (!confirm(T('{t} 상태로 되돌릴까요? 지금 상태도 백업해 두니 다시 되돌릴 수 있어요.', { t: b.time }))) return;
        btn.disabled = true;
        const res = await api('/api/edit/restore', { name: b.name });
        if (!res.ok) { setStatus(T('되돌리기 실패: ') + res.error, 'error'); btn.disabled = false; return; }
        await reloadDeck(T('{t} 상태로 되돌렸어요', { t: b.time }));
        renderAll();
      } }, T('이 시점으로'));
      return h('div', { class: 'bk-row' },
        h('div', {}, h('b', {}, b.time), h('small', {}, T('페이지 {p}개 · 메뉴 {m}개 · 버튼 {n}개', { p: b.pages, m: b.menus, n: b.buttons }))), btn);
    }));
  }).catch(() => list.replaceChildren(h('p', { class: 'note' }, T('목록을 불러오지 못했어요'))));
  return [h('label', {}, T('자동 백업')),
    h('p', { class: 'note' }, T('바꿀 때마다 그 전 상태를 PC에 저장해요(5분에 한 번, 페이지나 메뉴가 없어질 때는 바로). 최근 100개까지 남아요.')),
    list];
}

// The chat page: which channels; the YouTube key is kept at the top of deck.json (never sent to
// the tablet, never in a page file).
function chatFields(p) {
  const field = (obj, k, label, ph, type = 'text') => [h('label', {}, label), h('input', { type, value: obj[k] || '', placeholder: ph,
    autocomplete: 'off', onchange: (e) => { const v = e.target.value.trim(); if (v) obj[k] = v; else delete obj[k]; changed(); } })];
  return [
    ...field(p, 'twitch', T('트위치 채널'), T('예: zackrawrr 또는 twitch.tv 주소')),
    h('p', { class: 'note' }, T('로그인 없이 읽기만 해요.')),
    ...field(p, 'youtube', T('유튜브 채널 또는 방송 주소'), T('예: @채널핸들, 채널 주소, 방송 주소')),
    ...field(state.deck, 'youtubeKey', T('유튜브 API 키 (선택)'), 'AIza...', 'password'),
    h('p', { class: 'note' }, T('유튜브 채팅은 키 없이 유튜브 사이트의 채팅창과 같은 방식으로 읽어요. 채팅 페이지를 보는 동안만 읽어요.')),
    h('p', { class: 'note' }, T('API 키는 넣지 않아도 돼요. 유튜브가 사이트를 바꿔서 위 방식이 안 될 때만 공식 API(YouTube Data API v3)로 대신 읽어요. 키는 이 PC의 deck.json에만 있고 태블릿이나 내보낸 파일에는 들어가지 않아요.')),
  ];
}

function newPagePanel() {
  return [kicker(T('페이지')), titleEl(T('어떤 페이지를 만들까요?')), cards(PAGE_CARDS, newPage),
    h('h3', { class: 'sub-h' }, T('프로그램별 단축키 묶음')),
    cards(PACKS.map((k) => [k.name, k.name, k.icon, k.keys.slice(0, 4).map((x) => x[0]).join(' · ')]), addPack),
    h('p', { class: 'note' }, T('고르면 이름 붙은 버튼이 든 페이지가 하나 생겨요. 누르면 그 프로그램을 앞으로 가져온 뒤 키를 눌러요. 회의 프로그램은 회의 창을 앞에 두고 쓰세요. 프로그램에서 단축키를 바꿨다면 버튼에서도 바꿔 주세요.')),
    h('h3', { class: 'sub-h' }, T('다른 곳에서 만든 페이지')), importButton(),
    h('p', { class: 'note' }, T('내보낸 페이지 파일(.json)이나 다른 PC의 deck.json을 고르면 그 페이지들이 뒤에 붙어요. 그림도 함께 와요.'))];
}

// ---------------------------------------------------------------- page files (export / import)

// Header values that look like passwords or tokens are left out of a page file, so a shared page
// never carries them; the count is told to the user.
const SECRET_HEADER = /auth|token|key|secret|cookie|session|password/i;

function scrubSecrets(v) {
  let n = 0;
  const walk = (x) => {
    if (Array.isArray(x)) { x.forEach(walk); return; }
    if (!x || typeof x !== 'object') return;
    if (x.type === 'http' && x.headers) {
      for (const k of Object.keys(x.headers)) if (SECRET_HEADER.test(k) && x.headers[k]) { x.headers[k] = ''; n++; }
    }
    Object.values(x).forEach(walk);
  };
  walk(v);
  return n;
}

async function exportPages(pages, fileName) {
  const copy = JSON.parse(JSON.stringify(pages));
  const removed = scrubSecrets(copy);
  const r = await api('/api/edit/export', { pages: copy });
  if (!r.ok) { setStatus(T('내보내기 실패: ') + r.error, 'error'); return; }
  const file = { dustdeck: 'pages', version: 1, app: state.running || '', pages: copy, images: r.images };
  const url = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' }));
  const a = h('a', { href: url, download: fileName.replace(/[\\/:*?"<>|]+/g, '_') + '.json' });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  setStatus(removed ? T('내보냈어요. 토큰·비밀번호 {n}개는 빼고 저장했어요.', { n: removed }) : T('내보냈어요. 다운로드 폴더를 보세요.'));
}

// A page file from exportPages, or a whole deck.json: its pages are added after the current ones
// (a name already taken gets a number), with their pictures.
async function importPages(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch { setStatus(T('읽을 수 없는 파일이에요'), 'error'); return; }
  const pages = data && Array.isArray(data.pages) ? data.pages : null;
  if (!pages || !pages.length || !pages.every((p) => p && typeof p === 'object' && typeof p.name === 'string')) {
    setStatus(T('Dustdeck 페이지 파일이 아니에요'), 'error');
    return;
  }
  let names = {};
  if (data.images && Object.keys(data.images).length) {
    const r = await api('/api/edit/import', { images: data.images });
    if (!r.ok) { setStatus(T('가져오기 실패: ') + r.error, 'error'); return; }
    names = r.names;
  }
  const remap = (x) => {
    if (Array.isArray(x)) { x.forEach(remap); return; }
    if (!x || typeof x !== 'object') return;
    if (typeof x.icon === 'string' && x.icon.startsWith('img:')) {
      const n = names[x.icon.slice(4)];
      if (n) { x.icon = 'img:' + n; if (!state.images.includes(n)) state.images.unshift(n); }
    }
    Object.values(x).forEach(remap);
  };
  const taken = new Set(state.deck.pages.map((p) => p.name));
  const first = state.deck.pages.length;
  for (const p of pages) {
    remap(p);
    let name = p.name, i = 2;
    while (taken.has(name)) name = `${p.name} (${i++})`;
    p.name = name;
    taken.add(name);
    state.deck.pages.push(p);
  }
  changed();
  selectPage(first);
  setStatus(T('페이지 {n}개를 가져왔어요', { n: pages.length }));
}

function importButton() {
  const input = h('input', { type: 'file', accept: '.json,application/json', style: 'display:none', onchange: (e) => {
    if (e.target.files[0]) importPages(e.target.files[0]);
    e.target.value = '';
  } });
  return [h('button', { class: 'wide', onclick: () => input.click() }, T('파일에서 페이지 가져오기')), input];
}


// "the programs that open this page" (with follow-the-front-program on)
function appsField(g, label) {
  if (!state.deck.autopage) return null;
  const auto = autoApps(g);
  return [h('label', {}, label), h('input', { value: (g.apps || []).join(', '), list: 'window-names',
    placeholder: auto.length ? T('자동: ') + auto.join(', ') : T('예: ') + 'photoshop.exe',
    title: T('이 프로그램이 PC에서 앞에 오면 태블릿이 이 화면으로 넘어가요. 비워 두면 버튼에 지정된 프로그램을 써요.'),
    onchange: (e) => {
      const list = e.target.value.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
      if (list.length) g.apps = list; else delete g.apps;
      changed();
    } }), windowList()];
}

// "stay": while this page or menu is open, the tablet never offers to follow the PC elsewhere.
// The tablet sets it from its "don't ask on this tab again" answer; this is where it is undone.
function stayField(g) {
  if (!state.deck.autopage) return null;
  const box = h('input', { type: 'checkbox', checked: !!g.stay });
  box.addEventListener('change', () => { if (box.checked) g.stay = true; else delete g.stay; changed(); });
  return [h('label', { class: 'check' }, box, T('여기 있을 때는 다른 페이지로 넘어가지 않기')),
    h('p', { class: 'note' }, T('PC에서 프로그램이 바뀌어도 넘어갈지 묻지 않아요. 태블릿에서 "이 탭에서는 묻지 않기"를 누르면 켜져요.'))];
}

function pagePanel() {
  const p = page();
  const title = titleEl(p.name);
  const ents = tabEntries();
  const ent = ents.find((e) => e.pages.includes(state.page));
  const [tab, tabs] = panelTabs();
  const out = [
    shownSwitch(title, p, state.deck.pages, T('페이지가 하나는 켜져 있어야 해요'), state.deck.pages.length > 1 ? { label: T('이 페이지 지우기'), fn: () => {
      state.deck.pages.splice(state.page, 1);
      changed(); select('help', { page: Math.max(0, state.page - 1), sec: 0 });
    } } : null, { kicker: p.group ? T('페이지 · 묶음 "{g}"', { g: p.group }) : T('페이지'), icon: pageIcon(p) }), offNote(p),
    lookBox(nameField(T('이름'), p, (n) => { title.textContent = n; headTile(n); }),
      h('label', {}, T('아이콘')), iconPicker(p.icon, (v) => { if (v) p.icon = v; else delete p.icon; changed(); renderIpad(); renderPanel(); }, { none: T('기본') })),
    tabs].filter(Boolean);
  if (tab === 'more') {
    const groups = [...new Set(state.deck.pages.map((x) => x.group).filter(Boolean))];
    out.push(h('label', {}, T('프로그램 연결')));
    if (hasMenu(p)) out.push(h('p', { class: 'note' }, T('왼쪽 메뉴가 있는 페이지는 메뉴마다 정해요. 태블릿 화면의 왼쪽 메뉴를 누르고 "더 보기" 탭을 보세요.')));
    else out.push(followFields(p, isButtons(p) ? T('이 페이지를 열 프로그램') : null));
    out.push(h('label', {}, T('묶음 (페이지 칸 하나로 합치기)')),
      h('input', { value: p.group || '', list: 'page-group-names', placeholder: T('없음'),
        onchange: (e) => { const g = e.target.value.trim(); if (g) p.group = g; else delete p.group; changed(); renderAll(); } }),
      h('datalist', { id: 'page-group-names' }, groups.map((g) => h('option', { value: g }))),
      h('p', { class: 'note' }, T('같은 묶음 이름을 적은 페이지끼리 왼쪽 페이지 칸 하나로 합쳐지고, 화면 위쪽 탭으로 나뉘어요.')),
      h('button', { class: 'wide', onclick: () => exportPages([p], 'dustdeck-' + p.name) }, T('이 페이지 파일로 내보내기')),
      h('p', { class: 'note' }, T('버튼과 그림을 파일 하나로 저장해요. 다른 PC에서 가져오거나 다른 사람과 나눌 수 있어요. 웹 요청의 토큰은 빼고 저장해요.')));
    return out;
  }
  // 내용: what the page holds
  if (isButtons(p)) {
    const menuToggle = h('input', { type: 'checkbox', checked: hasMenu(p) });
    menuToggle.addEventListener('change', () => {
      // turning the menu off folds every menu's buttons into one board: names, icons, tabs and empty
      // slots are gone, so it asks first
      if (!menuToggle.checked && hasMenu(p) && !confirm(T('왼쪽 메뉴 {n}개가 없어지고 버튼이 한 판에 모여요. 메뉴 이름, 아이콘, 탭, 빈칸 자리는 사라져요. 끌까요?', { n: p.sections.length }))) {
        menuToggle.checked = true;
        return;
      }
      setMenu(p, menuToggle.checked); changed(); renderAll();
    });
    out.push(h('label', { class: 'check toggle' }, menuToggle, T('왼쪽 메뉴 쓰기')),
      h('p', { class: 'note' }, T('메뉴마다 버튼판이 따로 생겨요. 태블릿에서 왼쪽 메뉴를 누르면 오른쪽 버튼이 바뀌어요.')));
    if (!hasMenu(p)) out.push(sizeFields(p, 5));
    else out.push(h('p', { class: 'note' }, T('메뉴 이름과 칸 수는 태블릿 화면의 왼쪽 메뉴를 눌러서 고쳐요.')));
  } else if (p.type === 'bookmarks') {
    out.push(browserPicker(p));
  } else if (p.type === 'chat') {
    out.push(chatFields(p));
  } else {
    out.push(h('p', { class: 'note' }, KIND_NOTES[p.type] || ''));
  }
  return out;
}

function menuPanel() {
  const p = page(), sel = grid();
  const rows = menuRows(p);
  const row = rows.find((r) => r.secs.includes(sel));
  const ri = rows.indexOf(row);
  const inGroup = !!row.group;
  const title = titleEl(sel.name);
  const [tab, tabs] = panelTabs();
  const out = [
    shownSwitch(title, sel, p.sections, T('메뉴가 하나는 켜져 있어야 해요'), p.sections.length > 1 ? { label: inGroup ? T('이 탭 지우기') : T('이 메뉴 지우기'), fn: () => {
      takeSec(rows, sel);
      state.focus = 'help';
      setRows(p, rows, row.secs[0] || p.sections.find((x) => x !== sel));
    } } : null, { kicker: inGroup ? T('왼쪽 메뉴 "{g}" 안의 탭', { g: row.group }) : T('왼쪽 메뉴'),
      icon: sel.icon || (sel.type === 'bookmarks' ? 'bookmark' : sel.type === 'chat' ? 'chat' : 'grid') }), offNote(sel),
    lookBox(nameField(inGroup ? T('탭 이름') : T('메뉴 이름'), sel, (n) => { title.textContent = n; headTile(n); }),
      h('label', {}, T('아이콘')), iconPicker(sel.icon, (v) => { sel.icon = v; changed(); renderIpad(); renderPanel(); })),
    tabs].filter(Boolean);
  if (tab === 'more') {
    return out.concat(h('label', {}, T('프로그램 연결')), followFields(sel, sel.type ? null : T('이 메뉴를 열 프로그램')),
      menuMore(p, rows, row, ri, sel, inGroup));
  }
  // 내용: its kind, then what that kind holds
  out.push(h('label', {}, T('종류')), h('select', { onchange: (e) => {
    const v = e.target.value;
    if (v === 'bookmarks') { sel.type = 'bookmarks'; delete sel.group; } else if (v === 'chat') sel.type = 'chat';
    else { delete sel.type; sel.buttons = sel.buttons || []; }
    changed(); renderAll();
  } }, h('option', { value: 'buttons', selected: !sel.type }, T('버튼판')),
  inGroup ? null : h('option', { value: 'bookmarks', selected: sel.type === 'bookmarks' }, T('브라우저 즐겨찾기 목록')),
  h('option', { value: 'chat', selected: sel.type === 'chat' }, T('방송 채팅'))));
  if (sel.type === 'bookmarks') out.push(browserPicker(sel));
  else if (sel.type === 'chat') out.push(chatFields(sel));
  else {
    out.push(sizeFields(sel, 4),
      h('button', { class: 'wide', onclick: () => addTab(p, row) }, inGroup ? T('+ 탭 하나 더') : T('+ 이 메뉴를 탭으로 나누기')),
      h('p', { class: 'note' }, T('탭을 만들면 태블릿에서 버튼판 위에 탭이 생겨요.')));
  }
  return out;
}

// The 더 보기 tab of a menu, after its programs: its group, moving it in or out of a group.
function menuMore(p, rows, row, ri, sel, inGroup) {
  const others = rows.filter((r) => r !== row && r.secs[0].type !== 'bookmarks');
  const join = sel.type === 'bookmarks' || !others.length ? null : [
    h('label', {}, T('다른 메뉴 안의 탭으로 넣기')),
    h('select', { onchange: (e) => {
      const target = others[+e.target.value];
      if (!target) return;
      if (!target.group) target.group = uniqueGroup(p, target.secs[0].name);
      takeSec(rows, sel);
      target.secs.push(sel);
      setRows(p, rows, sel);
    } }, h('option', { value: '' }, T('고르세요')), others.map((r, i) => h('option', { value: i }, r.group || r.secs[0].name)))];
  const out = [
    inGroup ? [h('label', {}, T('묶음 이름 (왼쪽 메뉴에 보이는 이름)')), h('input', { value: row.group, onchange: (e) => {
      const g = e.target.value.trim();
      if (!g || g === row.group) { e.target.value = row.group; return; }
      row.group = uniqueGroup(p, g, row.group);
      setRows(p, rows, sel);
    } })] : null,
    inGroup ? h('button', { class: 'wide', onclick: () => {
      takeSec(rows, sel);
      rows.splice(ri + 1, 0, { group: '', secs: [sel] });
      setRows(p, rows, sel);
    } }, T('탭에서 빼서 따로 메뉴로')) : null,
    join,
  ];
  return out;
}

// an empty slot, or "change what this button does": big cards to choose from
function pickPanel() {
  const b = current();
  const list = ACTION_CARDS.filter(([v]) => v !== 'light' || state.lights.length);
  const pick = (type) => {
    const c = cardOf(type);
    if (!b) {
      const nb = { label: T('새 버튼'), icon: type === 'app' ? 'exe' : c[2], action: defaultAction(type) };
      if (type === 'media') autoName(nb, null, MEDIA_SHORT.playpause);
      if (type === 'window') autoName(nb, null, WINDOW_SHORT.maximize);
      if (type === 'page') nb.label = nb.action.page;
      grid().buttons[state.slot] = nb;
    } else {
      const old = cardOf(editorType(b.action));
      b.action = defaultAction(type);
      if (!b.icon || b.icon === old[2]) b.icon = c[2];
    }
    state.picking = false;
    changed(); renderAll();
  };
  return [
    kicker(b ? T('버튼') : T('빈 칸')),
    titleEl(b ? T('누르면 무엇을 할까요?') : T('이 칸에 무엇을 넣을까요?')),
    cards(list, pick, b ? editorType(b.action) : null),
    b ? h('button', { class: 'wide', onclick: () => { state.picking = false; renderPanel(); } }, T('그대로 두기')) : null,
  ];
}

function buttonPanel() {
  const b = current();
  const preview = h('div', { class: 'preview' });
  const drawPreview = () => {
    const key = h('div', { class: 'slot big' + (b.color ? '' : ' cat-' + buttonCat(b.action)) });
    if (b.color) key.style.background = themeColor(b.color);
    const ic = buttonIcon(b);
    if (ic) key.append(h('div', { class: 'ic' }, ic));
    key.append(h('div', { class: 'lb' }, b.label || ''));
    preview.replaceChildren(key);
  };
  drawPreview();
  const refresh = () => { changed(); renderIpad(); drawPreview(); };

  const type = editorType(b.action);
  const card = cardOf(type);
  const actionBox = h('div', { class: 'action-box' });
  actionFields(actionBox, type, b, refresh);

  const test = h('button', { class: 'primary wide', onclick: async () => {
    // the PC runs what is saved: a layout saved a moment ago must be in the file first
    if (dirty) await save();
    const r = await api('/api/edit/test', { action: b.action });
    setStatus(r.ok ? T('시험 실행 완료') : T('시험 실행 실패: ') + r.error, r.ok ? '' : 'error');
    // a new monitor layout goes back by itself unless kept
    if (r.ok && b.action && b.action.type === 'display') {
      const keep = confirm(T('바뀐 모니터 구성을 그대로 둘까요? 15초 안에 답하지 않으면 원래대로 돌아가요.'));
      const k = await api('/api/edit/display', { cmd: keep ? 'keep' : 'undo' });
      setStatus(keep && k.ok ? T('이 모니터 구성을 그대로 둬요') : T('원래 모니터 구성으로 돌렸어요'));
    }
  } }, T('PC에서 눌러 보기'));

  const label = h('input', { class: 'big', value: b.label || '', oninput: (e) => { b.label = e.target.value; refresh(); } });
  const icons = iconPicker(b.icon, (v) => { b.icon = v; refresh(); }, { images: true, exe: isProgram(b.action) ? b.action : null });
  const upload = h('input', { type: 'file', accept: 'image/*', style: 'display:none', onchange: async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const data = await toPng(file);
    const r = await api('/api/edit/icon', { data });
    if (!r.ok) { setStatus(T('이미지 올리기 실패: ') + r.error, 'error'); return; }
    if (!state.images.includes(r.name)) state.images.unshift(r.name);
    b.icon = 'img:' + r.name; icons.redraw(b.icon); refresh();
  } });

  const swatches = h('div', { class: 'swatches' });
  const drawSwatches = () => {
    swatches.replaceChildren(...COLORS.map((c) => h('button', {
      class: (b.color || '') === c ? 'on' : '', title: c || T('기본'),
      style: `background:${themeColor(c || '#22252b')}`, onclick: () => { b.color = c; if (!c) delete b.color; drawSwatches(); refresh(); },
    })), h('input', { type: 'color', value: b.color || '#22252b', oninput: (e) => { b.color = e.target.value; refresh(); }, onchange: drawSwatches }));
  };
  drawSwatches();

  // long press: a second action, edited with the same fields. The fields write to a stand-in
  // button whose "action" is b.hold, so they never rename or re-icon the real button.
  const holdHost = { get action() { return b.hold; }, set action(v) { b.hold = v; }, label: '-', icon: '-' };
  const holdType = b.hold ? editorType(b.hold) : '';
  const holdSel = h('select', { onchange: (e) => {
    if (e.target.value) b.hold = defaultAction(e.target.value); else delete b.hold;
    changed(); renderPanel();
  } }, h('option', { value: '', selected: !b.hold }, T('없음 (누를 때와 같아요)')),
  TYPES.filter(([v]) => v !== 'page').map(([v, t]) => h('option', { value: v, selected: v === holdType }, t)));
  const holdBox = h('div');
  if (b.hold) actionFields(holdBox, holdType, holdHost, refresh);
  const holdTest = b.hold ? h('button', { onclick: async () => {
    const r = await api('/api/edit/test', { action: b.hold });
    setStatus(r.ok ? T('시험 실행 완료') : T('시험 실행 실패: ') + r.error, r.ok ? '' : 'error');
  } }, T('길게 누르기 시험 실행')) : null;

  // how it is pressed: once, twice (a second tap within 3 s), or held down (half a second)
  const pressNow = b.holdToRun ? 'long' : b.confirm ? 'twice' : 'once';
  const pressSeg = h('div', { class: 'seg' }, [['once', T('한 번')], ['twice', T('두 번')], ['long', T('길게')]].map(([v, label]) =>
    h('button', { class: v === pressNow ? 'on' : '', onclick: () => {
      delete b.confirm; delete b.holdToRun;
      if (v === 'twice') b.confirm = true;
      if (v === 'long') b.holdToRun = true;
      changed(); renderPanel();
    } }, label)));
  const pressNote = { once: T('누르면 바로 해요.'), twice: T('실수로 누르지 않게, 한 번 더 눌러야 해요.'),
    long: T('실수로 누르지 않게, 0.5초 넘게 누르고 있어야 해요. 짧게 누르면 안내만 떠요.') }[pressNow];

  // two tabs: what it does, and how it must be pressed. Its look opens from the head.
  const TABS = [['action', T('하는 일')], ['press', T('누르는 법')]];
  const tab = TABS.some(([k]) => k === state.buttonTab) ? state.buttonTab : 'action';
  const tabs = h('div', { class: 'seg settings-tabs' }, TABS.map(([k, t]) =>
    h('button', { class: k === tab ? 'on' : '', onclick: () => { state.buttonTab = k; renderPanel(); } }, t)));
  // deleting is about the key itself, whatever tab is open: it sits in the head, beside its name
  const del = binBtn(T('이 버튼 지우기'), () => { grid().buttons[state.slot] = null; changed(); select('slot', { slot: state.slot }); });
  const head = [headBox(preview, kicker(T('버튼')), titleEl(b.label || T('이름 없음')), null, editBtn(), del),
    lookBox(h('label', {}, T('이름')), label,
    h('label', {}, T('작은 글씨 (이름 아래)')),
    h('input', { value: b.sub || '', placeholder: T('비워 둬도 돼요'), oninput: (e) => { b.sub = e.target.value; refresh(); } }),
    h('label', {}, T('아이콘')), icons,
    h('button', { style: 'margin-top:6px', onclick: () => upload.click() }, T('내 그림 올리기')), upload,
    h('label', {}, T('배경색')), swatches),
    tabs].filter(Boolean);
  if (tab === 'press') return [...head,
    h('label', {}, T('누르는 방식')), pressSeg,
    h('p', { class: 'note' }, pressNote),
    b.holdToRun ? null : h('label', {}, T('길게 누르면')),
    b.holdToRun ? null : h('p', { class: 'note' }, T('0.5초 넘게 누르고 있으면 이 동작을 해요. 태블릿 버튼 오른쪽 위에 작은 표시가 생겨요.')),
    b.holdToRun ? null : holdSel, b.holdToRun ? null : holdBox, b.holdToRun ? null : holdTest,
  ];
  return [...head,
    h('div', { class: 'cur-action' }, h('span', { class: 'cic' }, iconNode(card[2])), h('b', {}, card[1]),
      h('button', { onclick: () => { state.picking = true; renderPanel(); } }, T('바꾸기'))),
    actionBox,
    test,
  ];
}

// ---------------------------------------------------------------- action fields

function editorType(a) {
  if (!a || !a.type) return 'hotkey';
  if (a.type === 'open' && /^steam:\/\/rungameid\//i.test(a.target || '')) return 'steam';
  if (a.type === 'open' && /^shell:AppsFolder\\/i.test(a.target || '')) return 'app';
  if (a.type === 'open' && /^https?:/i.test(a.target || '')) return 'bookmark';
  if (a.type === 'run') return 'app';
  if (['hotkey', 'open', 'text', 'media', 'sound', 'obs', 'discord', 'pc', 'weather', 'window', 'light', 'page', 'http', 'multi', 'wait', 'display', 'capture'].includes(a.type)) return a.type;
  return 'json';
}

function defaultAction(type) {
  switch (type) {
    case 'hotkey': return { type: 'hotkey', keys: '' };
    case 'app': return { type: 'open', target: '' };
    case 'bookmark': return { type: 'open', target: 'https://' };
    case 'open': return { type: 'open', target: '' };
    case 'text': return { type: 'text', text: '' };
    case 'media': return { type: 'media', cmd: 'playpause' };
    case 'sound': return { type: 'sound', cmd: 'panel' };
    case 'obs': return { type: 'obs', cmd: 'scene', scene: '' };
    case 'discord': return { type: 'discord', cmd: 'mute' };
    case 'pc': return { type: 'pc', cmd: 'lock' };
    case 'weather': return { type: 'weather' };
    case 'steam': return { type: 'open', target: '' };
    case 'window': return { type: 'window', cmd: 'maximize' };
    case 'display': return { type: 'display', name: '' };
    case 'capture': return { type: 'capture', cmd: 'screen' };
    case 'light': return { type: 'light', light: state.lights[0] || 'all', cmd: 'toggle' };
    case 'page': return { type: 'page', page: state.deck.pages[0].name };
    case 'http': return { type: 'http', method: 'POST', url: 'http://' };
    case 'multi': return { type: 'multi', actions: [{ type: 'hotkey', keys: '' }], delay: 80 };
    case 'wait': return { type: 'wait', ms: 500 };
    default: return {};
  }
}

// The city for the weather (deck.json "weather": {"city"}), shared by the clock settings and weather buttons.
function cityInput() {
  return h('input', { type: 'text', placeholder: T('예: 서울, 부산, Tokyo'), value: (state.deck.weather && state.deck.weather.city) || '',
    onchange: (e) => {
      const c = e.target.value.trim();
      if (c) state.deck.weather = { city: c }; else delete state.deck.weather;
      changed();
    } });
}

// The photo frame behind the idle clock (deck.json "photos": {"folder", "seconds"}): a folder on
// this PC and how often the picture changes. A note under it says how many pictures were found.
function photoFields() {
  const p = state.deck.photos || {};
  const note = h('p', { class: 'note' });
  const check = () => {
    if (!state.deck.photos) { note.textContent = T('폴더를 적으면 낮 시간 대기 화면에 그 폴더 사진이 시계 뒤로 넘어가요. 밤 시간에는 시계만 떠요.'); return; }
    note.textContent = T('사진을 찾는 중…');
    api('/api/edit/photos').then((r) => {
      note.textContent = r.ok ? (r.list.length ? T('사진 {n}장을 찾았어요. 최근 300장까지 섞어서 보여 줘요.').replace('{n}', r.list.length) : T('이 폴더에 사진이 없어요 (하위 폴더는 보지 않아요).')) : r.error;
    }).catch(() => { note.textContent = ''; });
  };
  const folder = h('input', { type: 'text', placeholder: T('예: C:\\Users\\이름\\Pictures\\액자'), value: p.folder || '',
    onchange: (e) => {
      const f = e.target.value.trim().replace(/^"|"$/g, '');
      if (f) state.deck.photos = { folder: f, seconds: (state.deck.photos && state.deck.photos.seconds) || 30 };
      else delete state.deck.photos;
      changed();
      setTimeout(check, 1200);
    } });
  const secs = h('select', { onchange: (e) => {
    if (!state.deck.photos) return;
    state.deck.photos.seconds = Number(e.target.value);
    changed();
  } }, [10, 30, 60, 300].map((n) => h('option', { value: n, selected: (p.seconds || 30) === n ? '' : null },
    n < 60 ? T('{n}초마다').replace('{n}', n) : T('{n}분마다').replace('{n}', n / 60))));
  check();
  return [folder, h('div', { class: 'row' }, secs), note];
}

function actionFields(box, type, b, refresh) {
  const a = b.action || (b.action = defaultAction(type));
  const fill = (name, icon) => {
    if (!b.label || b.label === T('새 버튼')) b.label = name;
    if (!b.icon && icon) b.icon = icon;
  };

  if (type === 'hotkey') {
    const text = h('input', { value: a.keys || '', placeholder: T('예: ctrl+shift+m'), oninput: (e) => { a.keys = e.target.value.trim(); refresh(); } });
    const cap = h('button', { class: 'capture' }, a.keys ? pretty(a.keys) : T('여기를 누르고 단축키를 눌러 주세요'));
    cap.addEventListener('click', () => {
      cap.classList.add('listening');
      cap.textContent = T('키를 누르세요…');
      const onKey = (e) => {
        e.preventDefault();
        if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;
        const parts = [];
        if (e.ctrlKey) parts.push('ctrl');
        if (e.shiftKey) parts.push('shift');
        if (e.altKey) parts.push('alt');
        if (e.metaKey) parts.push('win');
        parts.push(codeToKey(e.code));
        a.keys = parts.join('+');
        text.value = a.keys;
        cap.textContent = pretty(a.keys);
        cap.classList.remove('listening');
        window.removeEventListener('keydown', onKey, true);
        refresh();
      };
      window.addEventListener('keydown', onKey, true);
    });
    const rep = h('input', { type: 'number', min: 1, max: 20, value: a.repeat || 1, oninput: (e) => { const n = +e.target.value; if (n > 1) a.repeat = n; else delete a.repeat; refresh(); } });
    const cur = Array.isArray(a.app) ? a.app : a.app ? [a.app] : [];
    const app = h('input', { value: cur.join(', '), list: 'window-names', placeholder: T('비워 두면 앞에 있는 윈도우로 보내요'),
      onchange: (e) => {
        const list = e.target.value.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
        if (list.length) a.app = list; else delete a.app;
        refresh();
      } });
    box.replaceChildren(cap,
      h('details', { class: 'more inner' }, h('summary', {}, T('직접 적기 · 반복 · 보낼 프로그램')),
        h('label', {}, T('직접 고치기')), text,
        h('p', { class: 'note' }, T('Win 키 조합은 윈도우가 먼저 가로채서 녹화가 안 돼요. win+e 처럼 직접 적어 주세요.')),
        h('label', {}, T('반복 횟수')), rep,
        h('label', {}, T('보낼 프로그램 (선택)')), app, windowList(),
        h('p', { class: 'note' }, T('적어 두면 그 프로그램 윈도우를 먼저 앞으로 가져온 뒤 키를 보내요. 예: photoshop.exe'))));
    return;
  }

  if (type === 'app') {
    const chosen = h('p', { class: 'note' }, a.type === 'run' ? T('직접 실행: ') + a.path : (a.target ? T('선택됨: ') + a.target.replace(/^shell:AppsFolder\\/i, '') : T('아래 목록에서 골라 주세요')));
    const search = h('input', { placeholder: T('프로그램 이름으로 찾기') });
    const list = h('div', { class: 'list' }, h('div', {}, T('불러오는 중…')));
    const draw = () => {
      const q = search.value.trim().toLowerCase();
      const items = (state.apps || []).filter((x) => !q || x.name.toLowerCase().includes(q)).slice(0, 200);
      list.replaceChildren(...items.map((x) => h('div', {
        class: a.target === 'shell:AppsFolder\\' + x.id ? 'on' : '',
        onclick: () => {
          b.action = { type: 'open', target: 'shell:AppsFolder\\' + x.id };
          if (!b.icon || b.icon === 'window') b.icon = 'exe';
          fill(x.name, 'exe'); changed(); renderPad(); renderInspector();
        },
      }, x.name, h('small', {}, x.id))));
    };
    search.addEventListener('input', draw);
    loadApps().then(draw);
    box.replaceChildren(chosen, search, list);
    return;
  }

  if (type === 'bookmark') {
    const url = h('input', { value: a.target || '', oninput: (e) => { a.target = e.target.value.trim(); refresh(); } });
    const search = h('input', { placeholder: T('북마크 이름이나 주소로 찾기') });
    const list = h('div', { class: 'list' }, h('div', {}, T('불러오는 중…')));
    const draw = () => {
      const q = search.value.trim().toLowerCase();
      const items = (state.bookmarks || []).filter((x) => !q || (x.name + ' ' + x.url + ' ' + x.folder).toLowerCase().includes(q)).slice(0, 300);
      list.replaceChildren(...(items.length ? items.map((x) => h('div', {
        class: a.target === x.url ? 'on' : '',
        onclick: () => { a.target = x.url; url.value = x.url; fill(x.name, 'globe'); changed(); renderPad(); draw(); },
      }, x.name || x.url, h('small', {}, `${x.browser} · ${x.folder}`))) : [h('div', {}, T('북마크가 없어요'))]));
    };
    search.addEventListener('input', draw);
    loadBookmarks().then(draw);
    box.replaceChildren(h('label', {}, T('주소')), url, h('label', {}, T('브라우저 북마크에서 고르기')), search, list);
    return;
  }

  if (type === 'open') {
    box.replaceChildren(h('label', {}, T('열 폴더나 파일 경로')),
      h('input', { value: a.target || '', placeholder: T('예: ') + 'C:\\dev, %USERPROFILE%\\Downloads', oninput: (e) => { a.target = e.target.value.trim(); refresh(); } }));
    return;
  }

  if (type === 'text') {
    box.replaceChildren(h('label', {}, T('입력할 글자')),
      h('textarea', { oninput: (e) => { a.text = e.target.value; refresh(); } }, a.text || ''));
    return;
  }

  if (type === 'media') {
    const opts = [['playpause', T('재생 / 일시정지')], ['next', T('다음')], ['prev', T('이전')], ['back10', T('10초 뒤로')], ['fwd10', T('10초 앞으로')], ['ontop', T('재생 중인 영상 윈도우 항상 위 (다시 누르면 해제)')]];
    box.replaceChildren(h('label', {}, T('조작')), h('select', { onchange: (e) => {
      const was = MEDIA_SHORT[a.cmd]; a.cmd = e.target.value;
      if (b.label !== '-') { autoName(b, was, MEDIA_SHORT[a.cmd]); refresh(); renderPanel(); } else refresh();
    } },
      opts.map(([v, t]) => h('option', { value: v, selected: a.cmd === v }, t))));
    return;
  }

  if (type === 'sound') {
    const cmds = [['panel', T('태블릿에 소리 창 띄우기')], ['device', T('이 출력 장치로 바꾸기')], ['cycle', T('다음 출력 장치로 (가상 장치 빼고)')], ['mute', T('PC 전체 음소거 켜고 끄기')], ['micmute', T('마이크 음소거 켜고 끄기')]];
    const pick = h('div');
    const drawPick = async () => {
      if (a.cmd !== 'device') { pick.replaceChildren(); return; }
      const st = await api('/api/edit/sound');
      const devs = (st.devices || []).filter((d) => d.kind !== 'virtual');
      // stored as text matched inside the device's name, so it survives Windows renumbering the device
      if (!a.device && devs[0]) { a.device = devs[0].name; fill(devs[0].name, 'speaker'); refresh(); }
      pick.replaceChildren(h('label', {}, T('출력 장치')), h('select', { onchange: (e) => { if (b.label === a.device) b.label = e.target.value; a.device = e.target.value; refresh(); } },
        devs.map((d) => h('option', { value: d.name, selected: a.device === d.name }, d.name + (d.sub ? ' · ' + d.sub : '')))));
    };
    box.replaceChildren(h('label', {}, T('동작')), h('select', { onchange: (e) => { a.cmd = e.target.value; if (a.cmd !== 'device') delete a.device; refresh(); drawPick(); } },
      cmds.map(([v, t]) => h('option', { value: v, selected: a.cmd === v }, t))), pick);
    if (a.cmd === 'panel') fill(T('소리'), 'volume');
    drawPick();
    return;
  }

  if (type === 'obs') {
    const cmds = [['scene', T('장면 바꾸기')], ['record', T('녹화 시작 / 끝')], ['record_pause', T('녹화 일시정지 / 계속')],
      ['stream', T('방송 시작 / 끝')], ['mute', T('오디오 음소거 켜고 끄기')], ['source', T('소스 보이기 / 숨기기')],
      ['virtualcam', T('가상 카메라 켜고 끄기')], ['replay', T('리플레이 버퍼 켜고 끄기')], ['replay_save', T('리플레이 저장')]];
    const ICON = { scene: 'window', record: 'record', record_pause: 'pause', stream: 'broadcast', mute: 'mic', source: 'eye', virtualcam: 'video', replay: 'history', replay_save: 'save' };
    const NAME = { record: T('녹화'), record_pause: T('일시정지'), stream: T('방송'), virtualcam: T('가상 카메라'), replay: T('리플레이'), replay_save: T('리플레이 저장') };
    const pick = h('div');
    const msg = h('p', { class: 'note' });
    let lists = null, auto = null;
    const setLabel = (name) => { if (!b.label || b.label === T('새 버튼') || b.label === auto) { b.label = name; auto = name; } };
    const sel = (label, key, items, onPick) => [h('label', {}, label), h('select', { onchange: (e) => { a[key] = e.target.value; onPick && onPick(); refresh(); drawPick(); } },
      h('option', { value: '', selected: !a[key] }, key === 'scene' && a.cmd === 'source' ? T('지금 방송 중인 장면') : T('고르세요')),
      items.map((n) => h('option', { value: n, selected: a[key] === n }, n)))];
    const drawPick = () => {
      if (!lists) { pick.replaceChildren(); return; }
      if (!lists.ok) { pick.replaceChildren(); msg.textContent = lists.error || ''; return; }
      msg.textContent = '';
      if (a.cmd === 'scene') pick.replaceChildren(...sel(T('장면'), 'scene', lists.scenes, () => setLabel(a.scene)));
      else if (a.cmd === 'mute') pick.replaceChildren(...sel(T('오디오 소스'), 'input', lists.inputs, () => setLabel(a.input)));
      else if (a.cmd === 'source') {
        const items = a.scene ? (lists.sources[a.scene] || []) : [...new Set(Object.values(lists.sources).flat())];
        pick.replaceChildren(...sel(T('장면'), 'scene', lists.scenes), ...sel(T('소스'), 'source', items, () => setLabel(a.source)));
      } else pick.replaceChildren();
    };
    const load = h('button', { onclick: () => { lists = null; msg.textContent = T('불러오는 중…'); api('/api/edit/obs').then((r) => { lists = r; drawPick(); }); } }, T('OBS 목록 다시 읽기'));
    box.replaceChildren(h('label', {}, T('동작')), h('select', { onchange: (e) => {
      a.cmd = e.target.value;
      for (const k of ['scene', 'input', 'source']) delete a[k];
      if (NAME[a.cmd]) setLabel(NAME[a.cmd]);
      if (!b.icon || Object.values(ICON).includes(b.icon)) b.icon = ICON[a.cmd];
      refresh(); drawPick();
    } }, cmds.map(([v, t]) => h('option', { value: v, selected: a.cmd === v }, t))), pick, msg,
    h('div', { style: 'margin-top:8px' }, load),
    h('p', { class: 'note' }, T('OBS의 도구 > WebSocket 서버 설정에서 서버를 켜 두세요. 같은 PC의 OBS라면 비밀번호는 자동으로 읽어요.')));
    load.click();
    return;
  }

  if (type === 'display') {
    box.replaceChildren(displayBox(a, b, refresh));
    return;
  }

  if (type === 'steam') {
    let games = [];
    const sel = h('select', { onchange: (e) => {
      const g = games.find((x) => x.appid === e.target.value);
      if (!g) return;
      const was = a.name;
      a.target = 'steam://rungameid/' + g.appid;
      if (!b.label || b.label === T('새 버튼') || b.label === T('스팀 게임') || b.label === was) b.label = g.name;
      a.name = g.name;
      b.icon = 'exe';
      refresh(); renderPanel();
    } }, h('option', { value: '' }, T('불러오는 중…')));
    api('/api/edit/steam').then((r) => {
      games = (r && r.games) || [];
      const cur = (/rungameid\/(\d+)/.exec(a.target || '') || [])[1];
      sel.replaceChildren(h('option', { value: '' }, games.length ? T('게임을 고르세요') : T('설치된 스팀 게임이 없어요')),
        ...games.map((g) => h('option', { value: g.appid, selected: g.appid === cur }, g.name)));
    });
    box.replaceChildren(h('label', {}, T('게임')), sel,
      h('p', { class: 'note' }, T('누르면 스팀이 그 게임을 실행해요. 버튼 그림은 스팀의 게임 아이콘이에요.')));
    return;
  }

  if (type === 'weather') {
    if (!b.label || b.label === T('새 버튼')) b.label = T('날씨');
    if (!b.icon) b.icon = 'cloudsun';
    box.replaceChildren(h('label', {}, T('도시')), cityInput(),
      h('p', { class: 'note' }, T('태블릿에서 버튼 이름 자리에 기온이, 아래에 하늘과 오늘 최고·최저 기온이 보여요. 대기 화면 시계 아래에도 나와요. 날씨는 Open-Meteo(무료)에서 15분마다 받아 와요.')));
    return;
  }

  if (type === 'pc') {
    const opts = [['lock', T('PC 잠금')], ['sleep', T('절전')], ['monitors-off', T('모니터 끄기 (마우스나 키보드로 다시 켜져요)')],
      ['theme', T('다크 모드 / 라이트 모드')], ['mouse-speed', T('마우스 포인터 속도')], ['mouse-accel', T('마우스 가속 (포인터 정확도 향상)')],
      ['awake', T('PC 잠들지 않게 하기')]];
    const NAME = { lock: T('잠금'), sleep: T('절전'), 'monitors-off': T('모니터 끄기'), theme: T('다크 모드'), 'mouse-speed': T('마우스 속도'), 'mouse-accel': T('마우스 가속'), awake: T('잠들지 않기') };
    const ICON = { lock: 'lock', sleep: 'moon', 'monitors-off': 'monitor', theme: 'sun', 'mouse-speed': 'touchpad', 'mouse-accel': 'touchpad', awake: 'eye' };
    const more = h('div');
    const select = (label, key, list) => [h('label', {}, label), h('select', { onchange: (e) => { a[key] = e.target.value; refresh(); } },
      list.map(([v, t]) => h('option', { value: v, selected: (a[key] || list[0][0]) === v }, t)))];
    const speed = (label, key, def) => [h('label', {}, label), h('input', { type: 'number', min: 1, max: 20, value: a[key] || def,
      oninput: (e) => { const v = Math.round(+e.target.value); if (v >= 1 && v <= 20) a[key] = v; else if (key === 'alt' && !e.target.value) delete a.alt; refresh(); } })];
    const drawMore = () => more.replaceChildren(...(
      a.cmd === 'theme' ? [...select(T('바꾸는 방법'), 'mode', [['toggle', T('누를 때마다 다크 ↔ 라이트')], ['dark', T('다크 모드로')], ['light', T('라이트 모드로')]]),
        ...select(T('바꾸는 범위'), 'scope', [['all', T('앱과 작업 표시줄 모두')], ['apps', T('앱만 (작업 표시줄은 그대로)')]]),
        h('p', { class: 'note' }, T('라이트로 돌아올 때 작업 표시줄은 다크로 바꾸기 전 색으로 돌아가요.'))] :
      a.cmd === 'mouse-accel' ? select(T('바꾸는 방법'), 'mode', [['toggle', T('누를 때마다 켜기 ↔ 끄기')], ['on', T('켜기')], ['off', T('끄기')]]) :
      a.cmd === 'awake' ? [...select(T('바꾸는 방법'), 'mode', [['toggle', T('누를 때마다 켜기 ↔ 끄기')], ['on', T('켜기')], ['off', T('끄기')]]),
        h('label', {}, T('모니터')), h('select', { onchange: (e) => { if (e.target.value) a.screen = true; else delete a.screen; refresh(); } },
          h('option', { value: '', selected: !a.screen }, T('평소처럼 꺼져요')), h('option', { value: '1', selected: !!a.screen }, T('모니터도 켜 둬요'))),
        h('p', { class: 'note' }, T('켜 두면 다운로드나 방송 중에 PC가 저절로 절전으로 들어가지 않아요. 켜져 있는 동안 버튼에 불이 들어오고, Dustdeck을 끄면 풀려요.'))] :
      a.cmd === 'mouse-speed' ? [...speed(T('속도 (1~20, 윈도우 기본 10)'), 'value', 10), ...speed(T('다시 누르면 이 속도로 (비워 두면 안 바꿔요)'), 'alt', ''),
        h('p', { class: 'note' }, T('게임용 속도와 평소 속도를 번갈아 쓸 때 좋아요. 마우스 자체의 DPI는 마우스 프로그램에서만 바뀌어요.'))] : []));
    box.replaceChildren(h('label', {}, T('조작')), h('select', { onchange: (e) => {
      const was = NAME[a.cmd];
      a.cmd = e.target.value;
      delete a.mode; delete a.value; delete a.alt; delete a.screen;
      if (a.cmd === 'mouse-speed') a.value = 10;
      if (!b.label || b.label === T('새 버튼') || b.label === was) b.label = NAME[a.cmd];
      if (!b.icon || Object.values(ICON).includes(b.icon)) b.icon = ICON[a.cmd];
      refresh(); drawMore(); renderPanel();
    } }, opts.map(([v, t]) => h('option', { value: v, selected: a.cmd === v }, t))), more);
    if (!b.label || b.label === T('새 버튼') || b.label === T('PC 설정')) b.label = NAME[a.cmd];
    if (!b.icon || b.icon === 'gear') b.icon = ICON[a.cmd];
    drawMore();
    return;
  }

  if (type === 'discord') {
    const opts = [['mute', T('마이크 음소거 켜고 끄기')], ['deafen', T('헤드셋 음소거 켜고 끄기')]];
    const NAME = { mute: T('디코 마이크'), deafen: T('디코 헤드셋') };
    if (!b.label || b.label === T('새 버튼') || b.label === T('디스코드')) b.label = NAME[a.cmd];
    box.replaceChildren(h('label', {}, T('조작')), h('select', { onchange: (e) => {
      const was = NAME[a.cmd];
      a.cmd = e.target.value;
      if (!b.label || b.label === was) b.label = NAME[a.cmd];
      b.icon = a.cmd === 'deafen' ? 'headphones' : 'mic';
      refresh(); renderPanel();
    } }, opts.map(([v, t]) => h('option', { value: v, selected: a.cmd === v }, t))),
    h('p', { class: 'note' }, T('디스코드 앱(PC 프로그램)의 음소거 버튼을 대신 눌러요. 디스코드 창은 내려 두거나 닫아 둬도 돼요. 음소거 중에는 버튼이 빨갛게 보여요.')));
    if (!b.icon || b.icon === 'mic' || b.icon === 'headphones') b.icon = a.cmd === 'deafen' ? 'headphones' : 'mic';
    return;
  }

  if (type === 'capture') {
    const opts = [['screen', T('전체 화면 (모든 모니터)')], ['monitor', T('모니터 하나')], ['window', T('선택된 윈도우 (PC에서 지금 쓰는 것)')],
      ['pick', T('영역 선택 (PC 화면에 십자선이 떠요)')], ['scroll', T('스크롤 캡처 (선택된 윈도우를 끝까지 내리며)')], ['again', T('다시 찍기 (방금 찍은 곳을 한 번 더)')]];
    const NAME = { screen: T('스크린샷'), monitor: T('모니터 캡처'), window: T('윈도우 캡처'), pick: T('영역 선택'), scroll: T('스크롤 캡처'), again: T('다시 찍기') };
    const mon = h('div');
    const drawMon = () => mon.replaceChildren(...(a.cmd === 'monitor' ? [h('label', {}, T('몇 번째 모니터 (왼쪽부터 1)')),
      h('input', { type: 'number', min: 1, max: 9, value: a.monitor || 1, oninput: (e) => { a.monitor = Math.max(1, +e.target.value || 1); refresh(); } })] : []));
    box.replaceChildren(h('label', {}, T('찍을 곳')), h('select', { onchange: (e) => {
      const was = NAME[a.cmd];
      a.cmd = e.target.value;
      if (a.cmd !== 'monitor') delete a.monitor; else a.monitor = a.monitor || 1;
      if (!b.label || b.label === T('새 버튼') || b.label === was) b.label = NAME[a.cmd];
      refresh(); drawMon();
    } }, opts.map(([v, t]) => h('option', { value: v, selected: a.cmd === v }, t))), mon,
    h('p', { class: 'note' }, T('스크린샷 폴더(처음에는 사진 폴더의 Dustdeck 폴더)에 PNG로 저장되고 클립보드에도 복사돼요. 폴더는 태블릿의 스크린샷 페이지에서 바꿔요.')));
    if (!b.icon) b.icon = 'screenshot';
    drawMon();
    return;
  }

  if (type === 'window') {
    const opts = [['left', T('화면 왼쪽 절반')], ['right', T('화면 오른쪽 절반')],
      ['top-left', T('왼쪽 위 4분의 1')], ['top-right', T('오른쪽 위 4분의 1')], ['bottom-left', T('왼쪽 아래 4분의 1')], ['bottom-right', T('오른쪽 아래 4분의 1')],
      ['center', T('가운데에 알맞은 크기로')], ['maximize', T('최대화 (다시 누르면 원래 크기)')], ['restore', T('원래 크기로')], ['minimize', T('최소화')],
      ['topmost', T('항상 위 (다시 누르면 해제)')], ['next-monitor', T('다른 모니터로 보내기')]];
    // these two act on no one window
    const all = [['gather', T('모든 윈도우를 주 모니터로 모으기')], ['monitors-off', T('모니터 화면 끄기')]];
    const notes = { gather: T('모니터를 뺐을 때 화면 밖으로 사라진 윈도우도 돌아와요.'), 'monitors-off': T('마우스를 움직이거나 키를 누르면 다시 켜져요.') };
    const opt = ([v, t]) => h('option', { value: v, selected: a.cmd === v }, t);
    box.replaceChildren(h('label', {}, T('윈도우 배치')), h('select', { onchange: (e) => {
      const was = WINDOW_SHORT[a.cmd]; a.cmd = e.target.value;
      if (b.label !== '-') { autoName(b, was, WINDOW_SHORT[a.cmd]); refresh(); renderPanel(); } else { refresh(); renderPanel(); }
    } },
      h('optgroup', { label: T('앞에 있는 윈도우를') }, opts.map(opt)),
      h('optgroup', { label: T('모든 윈도우와 화면') }, all.map(opt)),
      h('optgroup', { label: T('저장한 배치') }, opt(['layout', T('저장한 윈도우 배치 불러오기')]))),
      notes[a.cmd] ? h('p', { class: 'note' }, notes[a.cmd]) : '',
      a.cmd === 'layout' ? layoutBox(a, b, refresh) : '');
    return;
  }

  if (type === 'light') {
    const cmds = [['toggle', T('켜기 / 끄기')], ['on', T('켜기')], ['off', T('끄기')], ['bright', T('밝기 정하기')], ['bright_step', T('밝기 올리고 내리기')], ['color', T('색 바꾸기 (모든 색)')], ['ct', T('흰빛 온도 (따뜻한 흰색 ~ 차가운 흰색)')]];
    const DEFAULTS = { bright: 50, bright_step: 10, ct: 4000, color: '#FF7A1A' };
    const valueBox = h('div');
    // the value field that fits the command: a slider, a number, or colors to pick from
    const slider = (min, max, step, unit, marks) => {
      const num = h('span', { class: 'lv-num' }, a.value + unit);
      const range = h('input', { type: 'range', min, max, step, value: a.value,
        oninput: (e) => { a.value = +e.target.value; num.textContent = a.value + unit; refresh(); } });
      return [h('div', { class: 'lv-row' }, range, num),
        marks ? h('div', { class: 'lv-marks' }, marks.map(([v, t]) => h('button', { onclick: () => { a.value = v; refresh(); drawValue(); } }, t))) : null];
    };
    const drawValue = () => {
      const c = a.cmd;
      if (DEFAULTS[c] !== undefined && (a.value === undefined || a.value === '' || (c === 'color') !== (typeof a.value === 'string'))) a.value = DEFAULTS[c];
      if (!(c in DEFAULTS)) delete a.value;
      if (c === 'bright') valueBox.replaceChildren(h('label', {}, T('밝기 (%)')), ...slider(1, 100, 1, '%', [[10, '10%'], [30, '30%'], [50, '50%'], [100, '100%']]));
      else if (c === 'bright_step') valueBox.replaceChildren(h('label', {}, T('한 번에 바뀌는 양 (%)')), ...slider(-50, 50, 5, '%', [[-20, '−20'], [-10, '−10'], [10, '+10'], [20, '+20']]),
        h('p', { class: 'note' }, T('+는 밝게, −는 어둡게 해요.')));
      else if (c === 'ct') valueBox.replaceChildren(h('label', {}, T('색온도 (K)')), ...slider(1700, 6500, 100, 'K', [[2700, T('전구색')], [4000, T('백색')], [6500, T('주광색')]]));
      else if (c === 'color') {
        const hex = String(a.value).toUpperCase();
        const SW = ['#FF3B30', '#FF7A1A', '#FFC400', '#7CFC00', '#00C853', '#00BCD4', '#2979FF', '#7C4DFF', '#E040FB', '#FF4081', '#FFFFFF'];
        const pick = (v) => { a.value = v.toUpperCase(); refresh(); drawValue(); };
        // a rainbow strip: drag along it to pick any hue at full color
        const hueOf = (x) => { const r = parseInt(x.slice(1, 3), 16) / 255, g = parseInt(x.slice(3, 5), 16) / 255, b = parseInt(x.slice(5, 7), 16) / 255;
          const mx = Math.max(r, g, b), d = mx - Math.min(r, g, b); if (!d) return 0;
          const hh = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return Math.round((hh * 60 + 360) % 360); };
        const hexOf = (deg) => { const f = (n) => { const k = (n + deg / 60) % 6; return Math.round(255 * (1 - Math.max(0, Math.min(k, 4 - k, 1)))); };
          return '#' + [f(5), f(3), f(1)].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase(); };
        const dot = h('span', { class: 'lv-dot', style: `background:${hex}` });
        const hue = h('input', { type: 'range', class: 'hue', min: 0, max: 359, step: 1, value: /^#[0-9A-F]{6}$/.test(hex) ? hueOf(hex) : 24,
          oninput: (e) => { a.value = hexOf(+e.target.value); dot.style.background = a.value; refresh(); }, onchange: () => drawValue() });
        valueBox.replaceChildren(h('label', {}, T('색')),
          h('div', { class: 'lv-row' }, hue, dot),
          h('div', { class: 'swatches' }, SW.map((v) => h('button', { class: hex === v ? 'on' : '', title: v, style: `background:${v}`, onclick: () => pick(v) })),
            h('input', { type: 'color', value: /^#[0-9A-F]{6}$/.test(hex) ? hex.toLowerCase() : '#ff7a1a', title: T('다른 색 고르기'), onchange: (e) => pick(e.target.value) })),
          h('p', { class: 'note' }, T('지금 고른 색: {c} · 색을 바꿀 수 있는 조명에서만 돼요.', { c: hex })));
      } else valueBox.replaceChildren();
    };
    box.replaceChildren(
      h('label', {}, T('조명')),
      h('select', { onchange: (e) => { a.light = e.target.value; refresh(); } },
        [...state.lights, 'all'].map((n) => h('option', { value: n, selected: a.light === n }, n === 'all' ? T('모든 조명') : n))),
      h('label', {}, T('동작')),
      h('select', { onchange: (e) => { a.cmd = e.target.value; delete a.value; drawValue(); refresh(); } }, cmds.map(([v, t]) => h('option', { value: v, selected: a.cmd === v }, t))),
      valueBox);
    drawValue();
    return;
  }

  if (type === 'page') {
    box.replaceChildren(h('label', {}, T('이동할 페이지')), h('select', { onchange: (e) => { a.page = e.target.value; refresh(); } },
      state.deck.pages.map((p) => h('option', { value: p.name, selected: a.page === p.name }, p.name))));
    return;
  }

  if (type === 'http') {
    // headers as "Name: value" lines; the body as text, or JSON when it reads as JSON
    const headText = Object.entries(a.headers || {}).map(([k, v]) => `${k}: ${v}`).join('\n');
    const bodyText = a.body === undefined ? '' : typeof a.body === 'string' ? a.body : JSON.stringify(a.body, null, 2);
    box.replaceChildren(
      h('label', {}, T('방식')),
      h('select', { onchange: (e) => { a.method = e.target.value; refresh(); } },
        ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map((m) => h('option', { value: m, selected: (a.method || 'GET') === m }, m))),
      h('label', {}, T('주소')),
      h('input', { value: a.url || '', placeholder: 'http://homeassistant.local:8123/api/services/light/toggle',
        oninput: (e) => { a.url = e.target.value.trim(); refresh(); } }),
      h('label', {}, T('헤더 (한 줄에 하나, 이름: 값)')),
      h('textarea', { style: 'min-height:70px', placeholder: 'Authorization: Bearer ...', oninput: (e) => {
        const o = {};
        for (const line of e.target.value.split('\n')) {
          const i = line.indexOf(':');
          if (i > 0) o[line.slice(0, i).trim()] = line.slice(i + 1).trim();
        }
        if (Object.keys(o).length) a.headers = o; else delete a.headers;
        refresh();
      } }, headText),
      h('label', {}, T('보낼 내용 (비워 둬도 돼요)')),
      h('textarea', { style: 'min-height:90px', placeholder: '{"entity_id": "light.desk"}', oninput: (e) => {
        const v = e.target.value;
        if (!v.trim()) delete a.body;
        else { try { a.body = JSON.parse(v); } catch { a.body = v; } }
        refresh();
      } }, bodyText),
      h('p', { class: 'note' }, T('Home Assistant, n8n, 웹훅 같은 곳에 요청을 보내요. 2xx로 답하면 성공이에요. 토큰은 이 PC의 deck.json에만 저장돼요.')));
    return;
  }

  if (type === 'wait') {
    box.replaceChildren(h('label', {}, T('기다릴 시간 (초)')),
      h('input', { type: 'number', min: 0, max: 60, step: 0.1, value: (a.ms ?? 500) / 1000,
        oninput: (e) => { a.ms = Math.round(Math.max(0, Math.min(60, +e.target.value || 0)) * 1000); refresh(); } }));
    return;
  }

  if (type === 'multi') {
    multiFields(box, a, refresh);
    return;
  }

  const ta = h('textarea', { style: 'min-height:180px' }, JSON.stringify(a, null, 2));
  const msg = h('p', { class: 'note' }, T('동작을 JSON으로 직접 적어요. README에 형식이 있어요.'));
  ta.addEventListener('input', () => {
    try { b.action = JSON.parse(ta.value); msg.textContent = T('올바른 형식이에요'); refresh(); } catch { msg.textContent = T('JSON 형식이 아직 맞지 않아요'); }
  });
  box.replaceChildren(ta, msg);
}

// 여러 동작 묶기: numbered steps, each one an ordinary action (or a pause) edited with the same
// fields as a button, run top to bottom with a short gap between them.
const STEP_TYPES = () => [['wait', T('기다리기')], ...TYPES.filter(([v]) => v !== 'page' && v !== 'json' && v !== 'multi')];
function multiFields(box, a, refresh) {
  if (!Array.isArray(a.actions)) a.actions = [];
  const steps = a.actions;
  const draw = () => {
    const rows = steps.map((step, i) => {
      const host = { get action() { return steps[i]; }, set action(v) { steps[i] = v; }, label: '-', icon: '-' };
      const t = editorType(step);
      const fields = h('div', { class: 'ms-fields' });
      actionFields(fields, t, host, refresh);
      const move = (d) => () => { [steps[i], steps[i + d]] = [steps[i + d], steps[i]]; refresh(); draw(); };
      return h('div', { class: 'ms-step' },
        h('div', { class: 'ms-head' }, h('span', { class: 'ms-num' }, String(i + 1)),
          h('select', { onchange: (e) => { steps[i] = defaultAction(e.target.value); refresh(); draw(); } },
            STEP_TYPES().map(([v, label]) => h('option', { value: v, selected: v === t }, label))),
          h('button', { title: T('위로'), disabled: i === 0, onclick: move(-1) }, '▲'),
          h('button', { title: T('아래로'), disabled: i === steps.length - 1, onclick: move(1) }, '▼'),
          h('button', { title: T('빼기'), onclick: () => { steps.splice(i, 1); refresh(); draw(); } }, '✕')),
        fields);
    });
    box.replaceChildren(
      h('p', { class: 'note' }, T('위에서부터 차례로 해요.')),
      ...rows,
      h('button', { class: 'wide', onclick: () => { steps.push({ type: 'hotkey', keys: '' }); refresh(); draw(); } }, T('+ 동작 추가')),
      h('label', {}, T('동작 사이 간격 (초)')),
      h('input', { type: 'number', min: 0, max: 5, step: 0.05, value: (a.delay ?? 80) / 1000,
        oninput: (e) => { a.delay = Math.round(Math.max(0, Math.min(5, +e.target.value || 0)) * 1000); refresh(); } }),
      h('p', { class: 'note' }, T('더 오래 기다려야 하는 곳에는 "기다리기" 동작을 넣으세요.')));
  };
  draw();
}

function codeToKey(code) {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase();
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^F\d+$/.test(code)) return code.toLowerCase();
  if (/^Numpad\d$/.test(code)) return 'num' + code.slice(6);
  return KEY_NAMES[code] || code.toLowerCase();
}
const pretty = (keys) => keys.split('+').map((k) => (k.length === 1 ? k.toUpperCase() : k[0].toUpperCase() + k.slice(1))).join(' + ');

async function loadApps() {
  if (!state.apps) state.apps = (await api('/api/edit/apps')).apps || [];
  return state.apps;
}
async function loadBookmarks() {
  if (!state.bookmarks) state.bookmarks = (await api('/api/edit/bookmarks')).bookmarks || [];
  return state.bookmarks;
}

// Shrink an uploaded picture to a 144px square PNG before sending it.
function toPng(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = c.height = 144;
      const s = Math.min(img.width, img.height);
      c.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 144, 144);
      resolve(c.toDataURL('image/png'));
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}

// ---------------------------------------------------------------- connect a tablet

// Bottom of the pages column: the address to open on the tablet, and the pairing number as soon as
// the tablet asks for one, so a first-time user never has to find the tray icon.
let connectKey = '';
async function refreshConnect() {
  let r;
  try { r = await api('/api/edit/connect'); } catch (e) { return; }
  if (!r.ok) return;
  const key = [r.address, r.name_address, r.code, r.connected].join('|');
  if (key === connectKey) return;
  connectKey = key;
  const addrRow = (url) => {
    const copy = h('button', { onclick: async () => {
      try { await navigator.clipboard.writeText(url); copy.textContent = T('복사됨'); } catch (e) { /* select it by hand */ }
    } }, T('복사'));
    return h('div', { class: 'addr' }, h('code', {}, url), copy);
  };
  // the PC's name is easier to type, but not every tablet and router finds it: the number stays first
  const addr = [addrRow(r.address)].concat(r.name_address
    ? [h('p', {}, T('외우기 쉬운 주소 (안 열리면 위의 숫자 주소를 쓰세요)')), addrRow(r.name_address)] : []);
  const makeCode = (label) => h('button', { class: 'primary', onclick: async () => {
    const res = await api('/api/edit/pair', {});
    if (!res.ok) { setStatus(res.error, 'error'); return; }
    connectKey = '';
    refreshConnect();
  } }, label);
  let box;
  if (r.code) {
    box = h('div', { class: 'box waiting' },
      h('h3', {}, T('태블릿 연결 번호')),
      h('div', { class: 'code' }, r.code),
      h('p', {}, T('태블릿에 이 번호를 입력하세요 (2분 동안 유효)')));
  } else if (r.connected) {
    box = h('div', { class: 'box' },
      h('div', { class: 'ok' }, T('태블릿 연결됨')),
      h('p', {}, T('다른 태블릿을 연결하려면 그 태블릿에서 이 주소를 여세요')), addr,
      makeCode(T('연결 번호 만들기')));
  } else {
    box = h('div', { class: 'box waiting' },
      h('h3', {}, T('태블릿 연결하기')),
      h('p', {}, T('1. 태블릿 웹 브라우저에서 이 주소를 여세요')), addr,
      h('p', {}, T('2. 태블릿에 번호 입력 화면이 뜨면, 아래 버튼을 눌러 번호를 받으세요')),
      makeCode(T('연결 번호 만들기')));
  }
  if ($('connect')) $('connect').replaceChildren(box);
}

// ---------------------------------------------------------------- start

function renderAll() {
  const p = page();
  if (hasMenu(p)) state.sec = Math.min(state.sec, p.sections.length - 1);
  renderIpad();
  renderPanel();
  $('undo').disabled = !undoStack.length;
}

function undo() {
  if (!undoStack.length) return;
  state.deck = JSON.parse(undoStack.pop());
  lastJson = JSON.stringify(state.deck);
  lastChange = 0;
  state.page = Math.min(state.page, state.deck.pages.length - 1);
  state.sec = 0; state.slot = null; state.focus = 'help'; state.picking = false;
  clearTimeout(saveTimer);
  setStatus(T('저장 중…'), 'saving');
  saveTimer = setTimeout(save, 100);
  renderAll();
}

(async () => {
  const r = await api('/api/edit/deck');
  if (!r.ok) { setStatus(r.error || T('불러오기 실패'), 'error'); return; }
  state.deck = r.deck;
  state.lights = r.lights || [];
  state.images = r.icons || [];
  state.themes = r.themes || [];
  state.update = r.update || null;
  state.running = r.running || '';
  state.version = r.version;
  lastJson = JSON.stringify(state.deck);
  setStatus('');
  const tools = h('div', { class: 'h-tools' },
    state.update ? h('button', { class: 'update', title: T('지금 버전 {v}', { v: state.running }),
      onclick: () => window.open(state.update.url, '_blank') }, T('새 버전 {v} 받기', { v: state.update.version })) : null,
    h('button', { id: 'undo', disabled: true, onclick: undo, title: 'Ctrl+Z' }, T('되돌리기')),
    h('span', { class: 'h-sep' }),
    h('button', { 'data-panel': 'settings', onclick: () => select('settings') }, iconNode('gear'), T('설정')),
    // the project page: source, releases, questions
    h('a', { class: 'gh', href: 'https://github.com/404architect/dustdeck', target: '_blank', rel: 'noopener', title: T('Dustdeck 프로젝트 페이지 (GitHub)'),
      html: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>GitHub' }));
  document.querySelector('header').append(tools);
  // connecting a tablet sits by the name, top left
  document.querySelector('.brand').append(h('div', { class: 'h-tools' },
    h('button', { 'data-panel': 'connect', onclick: () => select('connect') }, iconNode('broadcast'), T('연결'))));
  // back where it was after a reload it caused itself (a language change)
  if (sessionStorage.getItem('deck.edit.reopen') === 'settings' || location.hash === '#settings') state.focus = 'settings';
  if (location.hash === '#settings') state.settingsTab = 'follow';
  sessionStorage.removeItem('deck.edit.reopen');
  $('orient').replaceChildren(...[['wide', T('가로 화면')], ['tall', T('세로 화면')]].map(([o, label]) =>
    h('button', { 'data-o': o, onclick: () => setOrient(o) }, label)));
  renderAll();
  let resizeTimer = null;
  window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(fitGrid, 60); });
  window.addEventListener('keydown', (e) => {
    if (e.defaultPrevented) return;
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); undo(); }
    else if (e.key === 'Escape' && !typing) select('help');
  });
  refreshConnect();
  setInterval(refreshConnect, 1500);
})();

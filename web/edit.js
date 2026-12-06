// Dustdeck editor. Runs in the PC's own browser (modern JS is fine here).
'use strict';

const state = { deck: null, lights: [], images: [], page: 0, sec: 0, slot: null, apps: null, bookmarks: null };
let saveTimer = null;
let dragFrom = null;

const TYPES = [
  ['hotkey', T('단축키')],
  ['app', T('프로그램 실행')],
  ['bookmark', T('북마크 · 웹 주소')],
  ['open', T('폴더 · 파일 열기')],
  ['text', T('글자 입력')],
  ['media', T('미디어 조작')],
  ['sound', T('소리 · 출력 장치')],
  ['obs', 'OBS'],
  ['window', T('창 배치')],
  ['light', T('조명')],
  ['page', T('다른 페이지로 이동')],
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

function iconNode(icon) {
  if (!icon) return null;
  if (icon.startsWith('img:')) return h('img', { src: '/icons/' + icon.slice(4) });
  return h('span', { html: window.deckIconSvg(icon) });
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
  setStatus(T('저장 중…'), 'saving');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 450);
}

async function save() {
  // trailing empty slots are not worth keeping in the file
  const deck = JSON.parse(JSON.stringify(state.deck));
  for (const p of deck.pages) {
    if (p.buttons) trim(p.buttons);
    for (const sec of p.sections || []) if (sec.buttons) trim(sec.buttons);
  }
  try {
    const r = await api('/api/edit/save', { deck });
    if (r.ok) setStatus(T('저장됨 · 아이패드에 곧 반영돼요'));
    else setStatus(T('저장 실패: ') + r.error, 'error');
  } catch (e) {
    setStatus(T('저장 실패: 서버에 연결할 수 없어요'), 'error');
  }
}

function setStatus(text, cls = '') {
  const s = $('status');
  s.textContent = text;
  s.className = cls;
}

// ---------------------------------------------------------------- pages column

const KIND_NAMES = { notify: T('알림'), sound: T('소리'), status: T('PC 상태'), bookmarks: T('즐겨찾기'), player: T('미디어 재생') };
const PAGE_ICONS = { notify: 'bell', bookmarks: 'bookmark', player: 'play', sound: 'volume', status: 'pcstatus' };
const pageKind = (p) => !isButtons(p) ? (KIND_NAMES[p.type] || T('미디어')) : hasMenu(p) ? T('메뉴 {n}개', { n: p.sections.length }) : `${p.columns || 4}×${p.rows || 5}`;

function renderPages() {
  // left column: the pages as the iPad's tab bar has them, grouped pages under their group name
  const list = $('page-list');
  const items = [];
  let lastGroup = null;
  state.deck.pages.forEach((p, i) => {
    if (p.group && p.group !== lastGroup) items.push(h('div', { class: 'page-group' }, p.group));
    lastGroup = p.group || null;
    items.push(h('div', {
      class: 'page-item' + (i === state.page ? ' active' : '') + (p.group ? ' in-group' : ''),
      onclick: () => { state.page = i; state.sec = 0; state.slot = null; renderAll(); },
    }, h('span', { class: 'pi' }, iconNode(p.icon || PAGE_ICONS[p.type] || 'grid')), h('span', { class: 'pn' }, p.name), h('small', {}, pageKind(p))));
  });
  list.replaceChildren(...items);

  // middle column, top: this page's settings in one row
  const p = page();
  const field = (label, ...control) => h('div', { class: 'field' }, h('label', {}, label), ...control);
  const nameInput = h('input', { value: p.name, oninput: (e) => { p.name = e.target.value || T('이름 없음'); renderPagesList(); changed(); } });
  // the icon over the name in the iPad's tab bar; empty: the default for the page's kind
  const iconSel = h('select', { onchange: (e) => { if (e.target.value) p.icon = e.target.value; else delete p.icon; changed(); renderPages(); } },
    h('option', { value: '', selected: !p.icon }, T('기본')),
    Object.keys(window.DECK_ICONS).map((n) => h('option', { value: n, selected: n === p.icon }, n)));
  const pageGroups = [...new Set(state.deck.pages.map((x) => x.group).filter(Boolean))];
  const pageGroup = h('input', { value: p.group || '', list: 'page-group-names', placeholder: T('없음'),
    title: T('같은 묶음 이름을 적은 페이지끼리 아이패드 아래 탭 한 칸으로 합쳐지고, 페이지 위쪽 탭으로 나뉘어요.'),
    onchange: (e) => {
      const g = e.target.value.trim();
      if (g) p.group = g; else delete p.group;
      changed(); renderPages();
    } });
  const fields = [
    field(T('이름'), nameInput),
    field(T('아래 탭 아이콘'), iconSel),
    field(T('묶음 (탭 한 칸으로)'), pageGroup, h('datalist', { id: 'page-group-names' }, pageGroups.map((g) => h('option', { value: g })))),
  ];
  if (isButtons(p)) {
    const g = grid();
    const sel = (key, val) => h('select', {
      onchange: (e) => { g[key] = +e.target.value; state.slot = null; changed(); renderAll(); },
    }, [2, 3, 4, 5, 6, 7, 8].map((n) => h('option', { value: n, selected: n === val }, T('{n}칸', { n }))));
    fields.push(field((hasMenu(p) ? T('이 메뉴의 ') : '') + T('가로 × 세로'), h('div', { class: 'row2' }, sel('columns', g.columns || 4), sel('rows', g.rows || (hasMenu(p) ? 4 : 5)))));
  }
  const tools = [];
  if (isButtons(p)) {
    const menuToggle = h('input', { type: 'checkbox', checked: hasMenu(p) });
    menuToggle.addEventListener('change', () => { setMenu(p, menuToggle.checked); changed(); renderAll(); });
    tools.push(h('label', { class: 'check', title: T('메뉴마다 버튼판이 따로 있어요. 아이패드에서 왼쪽 메뉴를 누르면 오른쪽 버튼이 바뀌어요.') }, menuToggle, T('왼쪽 메뉴 사용')));
    tools.push(h('span', { class: 'note' }, T('가로 × 세로는 아이패드를 세웠을 때 기준이에요. 눕히면 바뀌어요.')));
  } else {
    tools.push(h('span', { class: 'note' }, KIND_NAMES[p.type] ? T('{name} 화면이에요.', { name: KIND_NAMES[p.type] }) : ''));
  }
  const del = h('button', { class: 'danger' }, T('이 페이지 지우기'));
  del.addEventListener('click', () => {
    if (state.deck.pages.length <= 1) return;
    if (del.dataset.armed) {
      state.deck.pages.splice(state.page, 1);
      state.page = 0; state.slot = null; changed(); renderAll();
    } else {
      del.dataset.armed = '1';
      del.textContent = T('한 번 더 누르면 지워져요');
    }
  });
  $('page-settings').replaceChildren(
    h('div', { class: 'ps-head' }, h('h2', {}, T('이 페이지')), del),
    h('div', { class: 'ps-fields' }, fields),
    h('div', { class: 'ps-tools' }, tools));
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

// ---------------------------------------------------------------- left menu (rows and tabs)
//
// The page's sections are shown the way the iPad's left menu shows them: one row per menu item.
// A row with tabs is a group (sections sharing a "group" name); its tabs sit in the row.
// "+ tab" adds a tab to a row, dragging a tab onto another row moves it there, and dragging it
// to the strip below the rows makes it a menu item of its own.

// Rows in the order the iPad shows them: [{ group, secs: [section, ...] }].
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
    if (r.secs.length === 1 && r.group) { delete r.secs[0].group; r.group = ''; }
    for (const sec of r.secs) { if (r.group) sec.group = r.group; else delete sec.group; }
  }
  p.sections = rows.filter((r) => r.secs.length).flatMap((r) => r.secs);
  state.sec = Math.max(0, p.sections.indexOf(selected));
  state.slot = null;
  changed(); renderAll();
}

function uniqueGroup(p, name, except) {
  const used = new Set(p.sections.map((x) => x.group).filter((g) => g && g !== except));
  const base = name || T('묶음');
  let g = base, n = 2;
  while (used.has(g)) g = base + ' ' + n++;
  return g;
}

let menuDrag = null; // the section being dragged between rows

function renderMenuBar() {
  const bar = $('menu-bar');
  const p = page();
  if (!isButtons(p) || !hasMenu(p)) { bar.replaceChildren(); bar.style.display = 'none'; return; }
  bar.style.display = '';
  const sel = grid();
  const rows = menuRows(p);
  const take = (sec) => { for (const r of rows) { const i = r.secs.indexOf(sec); if (i >= 0) r.secs.splice(i, 1); } };
  const pick = (sec) => () => { state.sec = p.sections.indexOf(sec); state.slot = null; renderAll(); };
  const dragProps = (sec) => sec.type === 'bookmarks' ? {} : {
    draggable: 'true',
    ondragstart: (e) => { menuDrag = sec; e.dataTransfer.effectAllowed = 'move'; e.stopPropagation(); bar.classList.add('dragging'); },
    ondragend: () => { menuDrag = null; bar.classList.remove('dragging'); },
  };
  // Dropping on a row joins it (a plain row becomes a group named after it);
  // dropping on a tab puts it in front of that tab.
  const dropOn = (row, before) => ({
    ondragover: (e) => {
      if (!menuDrag || row.secs[0].type === 'bookmarks') return;
      e.preventDefault(); e.stopPropagation(); e.currentTarget.classList.add('dragover');
    },
    ondragleave: (e) => e.currentTarget.classList.remove('dragover'),
    ondrop: (e) => {
      e.preventDefault(); e.stopPropagation();
      const sec = menuDrag; menuDrag = null; bar.classList.remove('dragging');
      if (!sec || sec === before) return;
      if (row.secs.length === 1 && row.secs[0] === sec) return;
      if (!row.group) row.group = uniqueGroup(p, row.secs[0].name);
      take(sec);
      const at = before ? row.secs.indexOf(before) : -1;
      if (at >= 0) row.secs.splice(at, 0, sec); else row.secs.push(sec);
      setRows(p, rows, sec);
    },
  });
  const addTab = (row) => () => {
    if (!row.group) row.group = uniqueGroup(p, row.secs[0].name);
    const sec = { name: T('새 탭'), icon: '', columns: row.secs[0].columns || 4, rows: row.secs[0].rows || 4, buttons: [] };
    row.secs.push(sec);
    setRows(p, rows, sec);
  };
  const moveRow = (i, d) => (e) => {
    e.stopPropagation();
    const j = i + d;
    if (j < 0 || j >= rows.length) return;
    [rows[i], rows[j]] = [rows[j], rows[i]];
    setRows(p, rows, sel);
  };

  const rowEls = rows.map((row, i) => {
    const grouped = !!row.group;
    const first = row.secs[0];
    const isSel = row.secs.includes(sel);
    const head = h('div', {
      class: 'mrow-head' + (isSel ? ' on' : ''),
      title: grouped ? T('아이패드 왼쪽 메뉴에 이 이름으로 보여요') : '',
      onclick: pick(isSel ? sel : first),
      ...(grouped ? {} : dragProps(first)),
    }, h('span', { class: 'mi' }, iconNode(first.icon)), h('span', { class: 'nm' }, grouped ? row.group : (first.name || T('이름 없음'))));
    const tabs = grouped ? row.secs.map((sec) => h('button', {
      class: 'mtab' + (sec === sel ? ' on' : ''), onclick: pick(sec), ...dragProps(sec), ...dropOn(row, sec),
    }, iconNode(sec.icon), h('span', { class: 'nm' }, sec.name || T('이름 없음')))) : [];
    const plus = first.type === 'bookmarks' ? null
      : h('button', { class: 'mtab add', title: T('이 메뉴를 탭으로 나눠요. 아이패드에서 버튼판 위에 탭이 생겨요.'), onclick: addTab(row) }, T('+ 탭'));
    const arrows = h('span', { class: 'mrow-move' },
      h('button', { title: T('위로'), onclick: moveRow(i, -1) }, '▲'), h('button', { title: T('아래로'), onclick: moveRow(i, 1) }, '▼'));
    return h('div', { class: 'mrow' + (isSel ? ' sel' : ''), ...dropOn(row, null) }, head, h('div', { class: 'mtabs' }, tabs, plus), arrows);
  });
  // drop here: the tab leaves its group and becomes a menu item of its own
  const loose = h('div', {
    class: 'mrow-loose',
    ondragover: (e) => { if (menuDrag) { e.preventDefault(); loose.classList.add('dragover'); } },
    ondragleave: () => loose.classList.remove('dragover'),
    ondrop: (e) => {
      e.preventDefault();
      const sec = menuDrag; menuDrag = null; bar.classList.remove('dragging');
      if (!sec) return;
      take(sec);
      rows.push({ group: '', secs: [sec] });
      setRows(p, rows, sec);
    },
  }, T('여기에 놓으면 따로 메뉴가 돼요'));
  const add = h('button', { class: 'ghost mrow-add', onclick: () => {
    const sec = { name: T('새 메뉴'), icon: '', columns: 4, rows: 4, buttons: [] };
    rows.push({ group: '', secs: [sec] });
    setRows(p, rows, sec);
  } }, T('+ 메뉴 추가'));

  // the selected menu item or tab
  const row = rows.find((r) => r.secs.includes(sel));
  const inGroup = !!row.group;
  const nameInput = h('input', { value: sel.name, oninput: (e) => {
    sel.name = e.target.value || T('이름 없음');
    const el = bar.querySelector(inGroup ? '.mtab.on .nm' : '.mrow-head.on .nm');
    if (el) el.textContent = sel.name;
    changed();
  } });
  const iconSel = h('select', { onchange: (e) => { sel.icon = e.target.value; changed(); renderMenuBar(); } },
    h('option', { value: '', selected: !sel.icon }, T('아이콘 없음')),
    Object.keys(window.DECK_ICONS).map((n) => h('option', { value: n, selected: n === sel.icon }, n)));
  const groupName = inGroup ? h('input', { value: row.group, onchange: (e) => {
    const g = e.target.value.trim();
    if (!g || g === row.group) { e.target.value = row.group; return; }
    row.group = uniqueGroup(p, g, row.group);
    setRows(p, rows, sel);
  } }) : null;
  const shift = (d) => () => {
    const i = row.secs.indexOf(sel), j = i + d;
    if (j < 0 || j >= row.secs.length) return;
    [row.secs[i], row.secs[j]] = [row.secs[j], row.secs[i]];
    setRows(p, rows, sel);
  };
  const unGroup = h('button', { onclick: () => {
    take(sel);
    rows.splice(rows.indexOf(row) + 1, 0, { group: '', secs: [sel] });
    setRows(p, rows, sel);
  } }, T('탭에서 빼서 따로 메뉴로'));
  const kindSel = h('select', { onchange: (e) => {
    if (e.target.value === 'bookmarks') { sel.type = 'bookmarks'; delete sel.group; } else { delete sel.type; sel.buttons = sel.buttons || []; }
    state.slot = null; changed(); renderAll();
  } }, h('option', { value: 'buttons', selected: sel.type !== 'bookmarks' }, T('버튼판')),
    h('option', { value: 'bookmarks', selected: sel.type === 'bookmarks' }, T('브라우저 즐겨찾기 목록')));
  const del = h('button', { class: 'danger' }, inGroup ? T('이 탭 지우기') : T('이 메뉴 지우기'));
  del.addEventListener('click', () => {
    if (p.sections.length <= 1) { del.textContent = T('메뉴가 하나뿐이에요'); return; }
    if (del.dataset.armed) { take(sel); setRows(p, rows, row.secs[0] || p.sections.find((x) => x !== sel)); }
    else { del.dataset.armed = '1'; del.textContent = T('한 번 더 누르면 버튼까지 지워져요'); }
  });
  const tools = h('div', { class: 'menu-tools' },
    inGroup ? h('div', { style: 'grid-column:1/-1' }, h('label', {}, T('묶음 이름 (아이패드 왼쪽 메뉴에 보이는 이름)')), groupName) : null,
    h('div', {}, h('label', {}, inGroup ? T('탭 이름') : T('메뉴 이름')), nameInput),
    h('div', {}, h('label', {}, T('아이콘')), iconSel),
    inGroup ? null : h('div', { style: 'grid-column:1/-1' }, h('label', {}, T('종류')), kindSel),
    h('div', { class: 'menu-btns' },
      inGroup ? h('button', { onclick: shift(-1) }, T('◀ 탭 앞으로')) : null,
      inGroup ? h('button', { onclick: shift(1) }, T('탭 뒤로 ▶')) : null,
      inGroup ? unGroup : null, del),
    h('p', { class: 'note', style: 'grid-column:1/-1' }, inGroup
      ? T('탭을 다른 줄로 끌어다 놓으면 그 메뉴로 옮겨져요. 들어갈 때 PC에서 최근에 쓴 프로그램의 탭이 열려요.')
      : T('+ 탭을 누르면 이 메뉴 안에 탭이 생겨요. 메뉴를 다른 줄로 끌어다 놓으면 그 메뉴의 탭이 돼요.')));
  bar.replaceChildren(h('div', { class: 'mrows' }, h('div', { class: 'mrows-title' }, T('아이패드 왼쪽 메뉴')), rowEls, loose, add), tools);
}

// Bookmarks page: which browser profiles the iPad shows (page.browsers, a list of profile keys).
// Ticking boxes changes nothing until 완료; nothing picked means every profile that has bookmarks.
function browserPicker(p) {
  const box = h('div', { class: 'browser-pick' }, h('p', { class: 'note' }, T('불러오는 중…')));
  const done = h('button', { class: 'primary', disabled: true }, T('완료'));
  const msg = h('span', { class: 'note', style: 'margin-left:12px' });
  const wrap = h('div', { class: 'picker' },
    h('h2', {}, T('아이패드에 보여줄 즐겨찾기')),
    h('p', { class: 'note' }, T('하나만 고르면 아이패드에 브라우저 고르는 칸 없이 바로 보여요. 아무것도 안 고르면 즐겨찾기가 있는 프로필을 전부 보여줘요.')),
    box, h('div', { style: 'margin-top:16px' }, done, msg));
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

function renderPagesList() {
  document.querySelectorAll('.page-item .pn').forEach((s, i) => { s.textContent = state.deck.pages[i].name; });
}

// ---------------------------------------------------------------- grid

function renderPad() {
  const p = grid();
  const pad = $('pad');
  if (p.type === 'bookmarks') {
    pad.style.gridTemplateColumns = '';
    pad.replaceChildren(browserPicker(p));
    return;
  }
  if (!isButtons(p)) {
    pad.style.gridTemplateColumns = '';
    pad.replaceChildren(h('p', { class: 'empty-msg' }, {
      notify: T('알림 화면은 PC의 윈도우 알림을 그대로 보여줘요. 편집할 버튼이 없어요.'),
      sound: T('소리 화면은 출력 장치와 앱별 볼륨을 자동으로 보여줘요. 편집할 버튼이 없어요.'),
      status: T('상태 화면은 CPU·메모리·GPU·디스크·네트워크를 자동으로 보여줘요. 편집할 버튼이 없어요.'),
    }[p.type] || T('미디어 화면은 재생 중인 음악·영상에 맞춰 자동으로 구성돼요.')));
    return;
  }
  if (p.type === 'bookmarks') {
    pad.style.gridTemplateColumns = '';
    pad.replaceChildren(h('p', { class: 'empty-msg' }, T('이 메뉴는 PC 브라우저(크롬·브레이브·엣지·웨일)의 즐겨찾기를 자동으로 보여줘요. 아이패드에서 누르면 PC에서 열려요.')));
    return;
  }
  if (!p.rows) p.rows = hasMenu(page()) ? 4 : 5;
  const n = slots(p);
  pad.style.gridTemplateColumns = `repeat(${p.columns || 4}, var(--slot))`;
  const cells = [];
  for (let i = 0; i < n; i++) {
    const b = p.buttons[i];
    const cell = h('div', {
      class: 'slot' + (b ? '' : ' empty') + (state.slot === i ? ' selected' : ''),
      draggable: b ? 'true' : null,
      onclick: () => { if (!b) p.buttons[i] = { label: T('새 버튼'), icon: '', action: { type: 'hotkey', keys: '' } }; if (!b) changed(); state.slot = i; renderPad(); renderInspector(); },
      ondragstart: () => { dragFrom = i; },
      ondragover: (e) => { e.preventDefault(); cell.classList.add('dragover'); },
      ondragleave: () => cell.classList.remove('dragover'),
      ondrop: (e) => {
        e.preventDefault();
        if (dragFrom === null || dragFrom === i) return;
        [p.buttons[dragFrom], p.buttons[i]] = [p.buttons[i], p.buttons[dragFrom]];
        state.slot = i; dragFrom = null; changed(); renderPad(); renderInspector();
      },
    });
    if (b) {
      if (b.color) cell.style.background = b.color;
      const ic = iconNode(b.icon);
      if (ic) cell.append(h('div', { class: 'ic' }, ic));
      cell.append(h('div', { class: 'lb' }, b.label || ''));
    } else {
      cell.append('+');
    }
    cells.push(cell);
  }
  pad.replaceChildren(...cells);
}

// ---------------------------------------------------------------- inspector

function editorType(a) {
  if (!a || !a.type) return 'hotkey';
  if (a.type === 'open' && /^shell:AppsFolder\\/i.test(a.target || '')) return 'app';
  if (a.type === 'open' && /^https?:/i.test(a.target || '')) return 'bookmark';
  if (a.type === 'run') return 'app';
  if (['hotkey', 'open', 'text', 'media', 'sound', 'obs', 'window', 'light', 'page'].includes(a.type)) return a.type;
  return 'json';
}

function renderInspector() {
  document.body.classList.toggle('no-inspector', !isButtons(page()));
  const box = $('inspector');
  const b = current();
  if (!b) {
    box.replaceChildren(h('p', { class: 'empty-msg' }, isButtons(page()) ? T('왼쪽 화면에서 칸을 눌러 주세요.') : ''));
    return;
  }
  const refresh = () => { changed(); renderPad(); };

  const label = h('input', { value: b.label || '', oninput: (e) => { b.label = e.target.value; refresh(); } });
  const sub = h('input', { value: b.sub || '', placeholder: T('비워 둬도 돼요'), oninput: (e) => { b.sub = e.target.value; refresh(); } });

  // icons
  const iconGrid = h('div', { class: 'icons' });
  const drawIcons = () => {
    const btns = [h('button', { class: b.icon ? '' : 'on', title: T('아이콘 없음'), onclick: () => { b.icon = ''; drawIcons(); refresh(); } }, T('없음'))];
    for (const img of state.images) {
      const v = 'img:' + img;
      btns.push(h('button', { class: b.icon === v ? 'on' : '', onclick: () => { b.icon = v; drawIcons(); refresh(); } }, h('img', { src: '/icons/' + img })));
    }
    for (const name of Object.keys(window.DECK_ICONS)) {
      btns.push(h('button', { class: b.icon === name ? 'on' : '', title: name, html: window.deckIconSvg(name), onclick: () => { b.icon = name; drawIcons(); refresh(); } }));
    }
    iconGrid.replaceChildren(...btns);
  };
  drawIcons();
  const upload = h('input', { type: 'file', accept: 'image/*', style: 'display:none', onchange: async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const data = await toPng(file);
    const r = await api('/api/edit/icon', { data });
    if (!r.ok) { setStatus(T('이미지 올리기 실패: ') + r.error, 'error'); return; }
    if (!state.images.includes(r.name)) state.images.unshift(r.name);
    b.icon = 'img:' + r.name; drawIcons(); refresh();
  } });

  // colors
  const swatches = h('div', { class: 'swatches' });
  const drawSwatches = () => {
    swatches.replaceChildren(...COLORS.map((c) => h('button', {
      class: (b.color || '') === c ? 'on' : '', title: c || T('기본'),
      style: `background:${c || '#22252b'}`, onclick: () => { b.color = c; if (!c) delete b.color; drawSwatches(); refresh(); },
    })), h('input', { type: 'color', value: b.color || '#22252b', oninput: (e) => { b.color = e.target.value; refresh(); }, onchange: drawSwatches }));
  };
  drawSwatches();

  // action
  const type = editorType(b.action);
  const typeSel = h('select', { onchange: (e) => { b.action = defaultAction(e.target.value); changed(); renderInspector(); } },
    TYPES.map(([v, t]) => h('option', { value: v, selected: v === type }, t)));
  const actionBox = h('div');
  actionFields(actionBox, type, b, refresh);

  const test = h('button', { onclick: async () => {
    const r = await api('/api/edit/test', { action: b.action });
    setStatus(r.ok ? T('시험 실행 완료') : T('시험 실행 실패: ') + r.error, r.ok ? '' : 'error');
  } }, T('PC에서 시험 실행'));
  const clear = h('button', { class: 'danger', onclick: () => { grid().buttons[state.slot] = null; state.slot = null; changed(); renderAll(); } }, T('이 칸 비우기'));

  box.replaceChildren(
    h('h2', {}, T('버튼')),
    h('label', {}, T('이름')), label,
    h('label', {}, T('작은 글씨')), sub,
    h('label', {}, T('아이콘')), iconGrid,
    h('button', { style: 'margin-top:6px', onclick: () => upload.click() }, T('이미지 올리기')), upload,
    h('label', {}, T('배경색')), swatches,
    h('label', {}, T('누르면')), typeSel,
    actionBox,
    h('div', { class: 'actions' }, test, clear),
  );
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
    case 'window': return { type: 'window', cmd: 'maximize' };
    case 'light': return { type: 'light', light: state.lights[0] || 'all', cmd: 'toggle' };
    case 'page': return { type: 'page', page: state.deck.pages[0].name };
    default: return {};
  }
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
    box.replaceChildren(cap, h('label', {}, T('직접 고치기')), text,
      h('p', { class: 'note' }, T('Win 키 조합은 윈도우가 먼저 가로채서 녹화가 안 돼요. win+e 처럼 직접 적어 주세요.')),
      h('label', {}, T('반복 횟수')), rep);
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
          fill(x.name, 'window'); changed(); renderPad(); renderInspector();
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
    const opts = [['playpause', T('재생 / 일시정지')], ['next', T('다음')], ['prev', T('이전')], ['back10', T('10초 뒤로')], ['fwd10', T('10초 앞으로')], ['ontop', T('재생 중인 영상 창 항상 위 (다시 누르면 해제)')]];
    box.replaceChildren(h('label', {}, T('조작')), h('select', { onchange: (e) => { a.cmd = e.target.value; refresh(); } },
      opts.map(([v, t]) => h('option', { value: v, selected: a.cmd === v }, t))));
    return;
  }

  if (type === 'sound') {
    const cmds = [['panel', T('아이패드에 소리 창 띄우기')], ['device', T('이 출력 장치로 바꾸기')], ['cycle', T('다음 출력 장치로 (가상 장치 빼고)')], ['mute', T('PC 전체 음소거 켜고 끄기')]];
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

  if (type === 'window') {
    const opts = [['left', T('화면 왼쪽 절반')], ['right', T('화면 오른쪽 절반')], ['maximize', T('최대화 (다시 누르면 원래 크기)')], ['restore', T('원래 크기로')], ['minimize', T('최소화')], ['topmost', T('항상 위 (다시 누르면 해제)')]];
    box.replaceChildren(h('label', {}, T('앞에 있는 창을')), h('select', { onchange: (e) => { a.cmd = e.target.value; refresh(); } },
      opts.map(([v, t]) => h('option', { value: v, selected: a.cmd === v }, t))));
    return;
  }

  if (type === 'light') {
    const cmds = [['toggle', T('켜기 / 끄기')], ['on', T('켜기')], ['off', T('끄기')], ['bright', T('밝기 정하기 (1~100)')], ['bright_step', T('밝기 올리고 내리기 (−100~100)')], ['ct', T('색온도 (1700~6500K)')], ['color', T('색 (#FF7A1A)')]];
    const value = h('input', { value: a.value ?? '', oninput: (e) => { const v = e.target.value.trim(); a.value = /^-?\d+$/.test(v) ? +v : v; refresh(); } });
    box.replaceChildren(
      h('label', {}, T('조명')),
      h('select', { onchange: (e) => { a.light = e.target.value; refresh(); } },
        [...state.lights, 'all'].map((n) => h('option', { value: n, selected: a.light === n }, n === 'all' ? T('모든 조명') : n))),
      h('label', {}, T('동작')),
      h('select', { onchange: (e) => { a.cmd = e.target.value; refresh(); } }, cmds.map(([v, t]) => h('option', { value: v, selected: a.cmd === v }, t))),
      h('label', {}, T('값 (필요한 동작만)')), value);
    return;
  }

  if (type === 'page') {
    box.replaceChildren(h('label', {}, T('이동할 페이지')), h('select', { onchange: (e) => { a.page = e.target.value; refresh(); } },
      state.deck.pages.map((p) => h('option', { value: p.name, selected: a.page === p.name }, p.name))));
    return;
  }

  const ta = h('textarea', { style: 'min-height:180px' }, JSON.stringify(a, null, 2));
  const msg = h('p', { class: 'note' }, T('여러 동작 묶기(multi) 같은 건 여기서 적어요. README에 형식이 있어요.'));
  ta.addEventListener('input', () => {
    try { b.action = JSON.parse(ta.value); msg.textContent = T('올바른 형식이에요'); refresh(); } catch { msg.textContent = T('JSON 형식이 아직 맞지 않아요'); }
  });
  box.replaceChildren(ta, msg);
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
  const key = [r.address, r.code, r.connected].join('|');
  if (key === connectKey) return;
  connectKey = key;
  const copy = h('button', { onclick: async () => {
    try { await navigator.clipboard.writeText(r.address); copy.textContent = T('복사됨'); } catch (e) { /* select it by hand */ }
  } }, T('복사'));
  const addr = h('div', { class: 'addr' }, h('code', {}, r.address), copy);
  const makeCode = (label) => h('button', { class: 'primary', onclick: async () => {
    const res = await api('/api/edit/pair', {});
    if (!res.ok) { setStatus(res.error, 'error'); return; }
    connectKey = '';
    refreshConnect();
  } }, label);
  let box;
  if (r.code) {
    box = h('div', { class: 'box waiting' },
      h('h3', {}, T('아이패드 연결 번호')),
      h('div', { class: 'code' }, r.code),
      h('p', {}, T('아이패드에 이 번호를 입력하세요 (2분 동안 유효)')));
  } else if (r.connected) {
    box = h('div', { class: 'box' },
      h('div', { class: 'ok' }, T('아이패드 연결됨')),
      h('p', {}, T('다른 태블릿을 연결하려면 그 태블릿에서 이 주소를 여세요')), addr,
      makeCode(T('연결 번호 만들기')));
  } else {
    box = h('div', { class: 'box waiting' },
      h('h3', {}, T('태블릿 연결하기')),
      h('p', {}, T('1. 태블릿 웹 브라우저에서 이 주소를 여세요')), addr,
      h('p', {}, T('2. 태블릿에 번호 입력 화면이 뜨면, 아래 버튼을 눌러 번호를 받으세요')),
      makeCode(T('연결 번호 만들기')));
  }
  $('connect').replaceChildren(box);
}

// ---------------------------------------------------------------- start

function renderAll() { renderPages(); renderMenuBar(); renderPad(); renderInspector(); }

$('add-page').addEventListener('click', () => {
  state.deck.pages.push({ name: T('새 페이지'), columns: 4, rows: 5, buttons: [] });
  state.page = state.deck.pages.length - 1; state.sec = 0; state.slot = null; changed(); renderAll();
});

(async () => {
  const r = await api('/api/edit/deck');
  if (!r.ok) { setStatus(r.error || T('불러오기 실패'), 'error'); return; }
  state.deck = r.deck;
  state.lights = r.lights || [];
  state.images = r.icons || [];
  setStatus(T('준비됨'));
  renderAll();
  // language of the tablet, this editor and the PC's messages (deck.json "lang")
  const lang = h('select', { id: 'lang', title: T('언어'), onchange: async (e) => {
    state.deck.lang = e.target.value;
    clearTimeout(saveTimer);
    await save();
    location.reload();
  } }, h('option', { value: 'ko', selected: LANG === 'ko' }, '한국어'), h('option', { value: 'en', selected: LANG === 'en' }, 'English'));
  document.querySelector('header').append(lang);
  refreshConnect();
  setInterval(refreshConnect, 1500);
})();

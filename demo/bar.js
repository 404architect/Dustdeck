/* Dustdeck web demo: the strip in the header of both demo pages (the editor and the tablet).
   demoBar(where, onReset): where is 'editor' or 'tablet'; onReset clears that page's demo data.
   Needs LANG and DEMO (demo-data.js). ES5, like the tablet page. */
function demoBar(where, onReset) {
  var S = L;  // i18n.js
  var el = function (tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  };
  var go = function (page, lang) {
    try { localStorage.setItem('dustdeck.demo.lang', lang); } catch (e) { /* private mode */ }
    location.href = page + '?lang=' + lang;
  };
  var here = where === 'editor' ? 'editor.html' : 'index.html';

  var bar = el('div', 'demo-bar');
  var tag = el('span', 'demo-tag', S('데모', 'Demo') + ' · v' + DEMO.version);
  tag.title = S('PC와 연결되어 있지 않아요. 보이는 내용은 예시이고, 바꾼 내용은 이 브라우저에만 남아요.',
    'Not connected to a PC. What you see is sample data; changes stay in this browser only.');
  bar.appendChild(tag);

  // the two halves of Dustdeck: the editor on the PC, the screen on the tablet
  var views = el('span', 'demo-seg demo-views');
  // the tablet first: it is what Dustdeck looks like in use; the editor is how it is set up
  [['index.html', S('태블릿 화면', 'Tablet screen')], ['editor.html', S('PC 편집 화면', 'PC editor')]].forEach(function (v) {
    var b = el('button', v[0] === here ? 'on' : '', v[1]);
    b.onclick = function () { if (v[0] !== here) go(v[0], LANG); };
    views.appendChild(b);
  });
  bar.appendChild(views);

  bar.appendChild(el('span', 'demo-note', where === 'editor'
    ? S('PC 없이 둘러보는 편집 화면이에요. 바꾼 내용은 이 브라우저에만 남아요.', 'The editor without a PC. Changes stay in this browser only.')
    : S('예시 데이터로 움직이는 태블릿 화면이에요. 눌러 보세요.', 'The tablet screen running on sample data. Tap around.')));

  var langs = el('span', 'demo-seg demo-langs');
  [['en', 'English'], ['ko', '한국어'], ['ja', '日本語'], ['de', 'Deutsch'], ['es', 'Español']].forEach(function (x) {
    var b = el('button', x[0] === LANG ? 'on' : '', x[0].toUpperCase());
    b.title = x[1];
    b.onclick = function () { if (x[0] !== LANG) go(here, x[0]); };
    langs.appendChild(b);
  });
  bar.appendChild(langs);

  var reset = el('button', 'demo-reset', S('처음 상태로', 'Start over'));
  reset.onclick = function () {
    if (!confirm(S('바꾼 내용을 지우고 처음 상태로 돌아갈까요?', 'Clear your changes and start over?'))) return;
    onReset();
    location.reload();
  };
  bar.appendChild(reset);
  return bar;
}

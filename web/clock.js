// The idle screen's clock faces, shared by the tablet (app.js) and the editor's preview (edit.js).
// ES5 only: the tablet may be an iPad 2 on iOS 9.
//
// deckClock.draw(el, look, now, k, night, col) fills el with the clock and returns its height in px.
//   look:  deck.clock = { style: 'digital' | 'flip' | 'analog' | 'lcd', font, size: 's' | 'm' | 'l' | 'xl' }
//   k:     scale (1 on the tablet, smaller for the preview)
//   night: dimmer colors for the night hours
//   col:   { fg, dim, card } instead of the idle screen's grays (the clock widget)
// Faces redraw only when the minute (or the look) changes, so calling it every few seconds is cheap.
(function () {
  var SIZES = { s: 110, m: 150, l: 190, xl: 230 };
  var STYLES = ['digital', 'flip', 'analog', 'lcd', 'radar'];

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function hhmm(now) { return pad(now.getHours()) + pad(now.getMinutes()); }
  function colors(night) {
    return night ? { fg: '#3c3c3c', dim: '#101010', card: '#0b0b0b' } : { fg: '#8b8b8b', dim: '#161616', card: '#151515' };
  }
  function mk(tag, cls) { var e = document.createElement(tag); if (cls) e.className = cls; return e; }

  // a canvas sized w x h css px, sharp on retina screens
  function canvas(el, w, h) {
    var c = el.firstChild, r = window.devicePixelRatio || 1;
    if (!c || c.tagName !== 'CANVAS') { el.innerHTML = ''; c = mk('canvas', 'dc-canvas'); el.appendChild(c); }
    c.width = Math.round(w * r); c.height = Math.round(h * r);
    c.style.width = w + 'px'; c.style.height = h + 'px';
    var g = c.getContext('2d');
    g.setTransform(r, 0, 0, r, 0, 0);
    g.clearRect(0, 0, w, h);
    return g;
  }

  function digital(el, look, now, k, size) {
    var lh = Math.round(size * 1.07) * k;
    el.innerHTML = '';
    var t = mk('div', 'dc-text f-' + (look.font || 'thin'));
    t.style.whiteSpace = 'nowrap';
    t.style.fontSize = size * k + 'px';
    t.style.lineHeight = lh + 'px';
    t.textContent = pad(now.getHours()) + ':' + pad(now.getMinutes());
    // a line of text has room above the digits (for accents) that would make the clock look low:
    // lift the text by that much and count only the digits and a little room under them
    t.style.marginTop = -Math.round(size * 0.23 * k) + 'px';
    el.appendChild(t);
    return Math.round(size * 0.84 * k);
  }

  // Flip clock: four cards; a card that changes folds shut and opens on the new digit.
  function flip(el, look, now, k, size, col, fresh) {
    var h = Math.round(size * 1.05 * k), w = Math.round(size * 0.66 * k), digits = hhmm(now);
    var row = el.firstChild;
    if (fresh || !row || !row.cards) {
      el.innerHTML = '';
      row = mk('div', 'dc-flip');
      row.cards = [];
      for (var i = 0; i < 4; i++) {
        if (i === 2) {
          var colon = mk('div', 'dc-colon');
          colon.style.width = Math.round(size * 0.22 * k) + 'px';
          colon.style.height = h + 'px';
          colon.innerHTML = '<i></i><i></i>';
          row.appendChild(colon);
        }
        var c = mk('div', 'dc-card');
        c.style.width = w + 'px';
        c.style.height = h + 'px';
        c.style.lineHeight = h + 'px';
        c.style.fontSize = Math.round(size * 0.82 * k) + 'px';
        c.style.borderRadius = Math.max(3, Math.round(size * 0.07 * k)) + 'px';
        c.style.margin = '0 ' + Math.max(1, Math.round(size * 0.025 * k)) + 'px';
        c.textContent = digits.charAt(i);
        row.cards.push(c);
        row.appendChild(c);
      }
      el.appendChild(row);
    }
    var dots = row.getElementsByTagName('i');
    for (var d = 0; d < dots.length; d++) {
      var s = Math.max(2, Math.round(size * 0.07 * k));
      dots[d].style.width = dots[d].style.height = s + 'px';
      dots[d].style.background = col.fg;
    }
    for (var j = 0; j < 4; j++) {
      var card = row.cards[j], v = digits.charAt(j);
      card.style.color = col.fg;
      card.style.backgroundColor = col.card;
      if (card.textContent !== v) {
        (function (card, v) {
          card.className = 'dc-card fold';
          setTimeout(function () { card.textContent = v; card.className = 'dc-card'; }, 180);
        })(card, v);
      }
    }
    return h;
  }

  // Dial with hour and minute hands (no second hand: the screen is redrawn every few seconds).
  function analog(el, look, now, k, size, col) {
    var d = Math.round(Math.min(size * 2.2, 460) * k), r = d / 2, g = canvas(el, d, d);
    var lw = Math.max(1, size * 0.02 * k);
    g.strokeStyle = col.fg;
    g.fillStyle = col.fg;
    g.lineCap = 'round';
    g.lineWidth = lw;
    g.beginPath();
    g.arc(r, r, r - lw, 0, Math.PI * 2);
    g.stroke();
    for (var i = 0; i < 60; i++) {
      var a = i * Math.PI / 30, big = i % 5 === 0, r1 = r - lw * (big ? 7 : 4), r2 = r - lw * 2.5;
      if (!big && d < 90) continue;
      g.lineWidth = big ? lw * 1.6 : lw * 0.7;
      g.beginPath();
      g.moveTo(r + Math.sin(a) * r1, r - Math.cos(a) * r1);
      g.lineTo(r + Math.sin(a) * r2, r - Math.cos(a) * r2);
      g.stroke();
    }
    // the hour numbers, inside the ticks
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '300 ' + Math.round(r * 0.17) + 'px "Helvetica Neue", "Segoe UI", Arial, sans-serif';
    for (var n = 1; n <= 12; n++) {
      var an = n * Math.PI / 6, rn = r - lw * 7 - r * 0.13;
      g.fillText(String(n), r + Math.sin(an) * rn, r - Math.cos(an) * rn + r * 0.01);
    }
    var m = now.getMinutes(), hr = now.getHours() % 12 + m / 60;
    function hand(angle, len, width) {
      g.lineWidth = width;
      g.beginPath();
      g.moveTo(r - Math.sin(angle) * len * 0.12, r + Math.cos(angle) * len * 0.12);
      g.lineTo(r + Math.sin(angle) * len, r - Math.cos(angle) * len);
      g.stroke();
    }
    hand(hr * Math.PI / 6, r * 0.48, lw * 3.2);
    hand(m * Math.PI / 30, r * 0.72, lw * 2.2);
    g.beginPath();
    g.arc(r, r, lw * 2.6, 0, Math.PI * 2);
    g.fill();
    return d;
  }

  // A radar scope (the radar skin's clock): the minute is the far blip, the hour the near one, each
  // at its place on the dial, with the time written in the middle; a beam goes round (CSS).
  function radar(el, look, now, k, size, col) {
    var d = Math.round(Math.min(size * 2.2, 460) * k), r = d / 2;
    if (!el.firstChild || el.firstChild.className !== 'dc-scope' || el.firstChild.offsetWidth !== d) {
      el.innerHTML = '';
      var s = mk('div', 'dc-scope'), face = mk('div'), beam = mk('div', 'dc-beam'), t = mk('div', 'dc-stime');
      s.style.width = s.style.height = d + 'px';
      t.style.fontSize = Math.round(d * 0.17) + 'px';
      t.style.lineHeight = d + 'px';
      s.appendChild(face); s.appendChild(beam); s.appendChild(t);
      el.appendChild(s);
      var b = canvas(beam, d, d), steps = 26;  // the beam's fading tail
      for (var j = 0; j < steps; j++) {
        b.fillStyle = 'rgba(80, 255, 170, ' + (0.3 * (1 - j / steps)) + ')';
        b.beginPath(); b.moveTo(r, r);
        b.arc(r, r, r * 0.97, -Math.PI / 2 - (j + 1) * 0.045, -Math.PI / 2 - j * 0.045 + 0.004);
        b.fill();
      }
    }
    var g = canvas(el.firstChild.firstChild, d, d), lw = Math.max(1, d * 0.004), i;
    g.strokeStyle = 'rgba(80, 255, 170, 0.42)';
    g.lineWidth = lw;
    for (i = 1; i <= 3; i++) { g.beginPath(); g.arc(r, r, r * 0.97 * i / 3, 0, Math.PI * 2); g.stroke(); }
    g.beginPath(); g.moveTo(r, r * 0.03); g.lineTo(r, r * 1.97); g.moveTo(r * 0.03, r); g.lineTo(r * 1.97, r); g.stroke();
    for (i = 0; i < 60; i++) {
      var a = i * Math.PI / 30, big = i % 5 === 0;
      g.lineWidth = big ? lw * 2.4 : lw;
      g.beginPath();
      g.moveTo(r + Math.sin(a) * r * (big ? 0.89 : 0.93), r - Math.cos(a) * r * (big ? 0.89 : 0.93));
      g.lineTo(r + Math.sin(a) * r * 0.97, r - Math.cos(a) * r * 0.97);
      g.stroke();
    }
    function blip(angle, at, w, color) {
      var x = r + Math.sin(angle) * r * at, y = r - Math.cos(angle) * r * at;
      g.fillStyle = color; g.strokeStyle = color; g.lineWidth = lw * 1.6;
      g.beginPath(); g.arc(x, y, w, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.arc(x, y, w * 2.1, 0, Math.PI * 2); g.stroke();
    }
    var m = now.getMinutes();
    blip(m * Math.PI / 30, 0.76, d * 0.017, '#ffc04d');
    blip((now.getHours() % 12 + m / 60) * Math.PI / 6, 0.5, d * 0.024, '#6dffb8');
    el.firstChild.lastChild.textContent = pad(now.getHours()) + ':' + pad(m);
    return d;
  }

  // Seven-segment digits like a bedside alarm clock, with the unlit segments faintly there.
  var SEGS = ['abcdef', 'bc', 'abged', 'abgcd', 'fgbc', 'afgcd', 'afgedc', 'abc', 'abcdefg', 'abcdfg'];
  function lcd(el, look, now, k, size, col) {
    var dh = size * 0.95 * k, dw = dh * 0.56, t = dw * 0.17, gap = dw * 0.32, cw = dw * 0.45;
    var w = Math.ceil(dw * 4 + gap * 4 + cw + dw * 0.12), h = Math.ceil(dh), g = canvas(el, w, h), digits = hhmm(now);
    var skew = dw * 0.12;
    function seg(x, y, horiz, len, on) {
      g.fillStyle = on ? col.fg : col.dim;
      g.beginPath();
      var s = y / dh * -skew + skew; // lean the digit a little to the right
      if (horiz) {
        g.moveTo(x + s, y); g.lineTo(x + t / 2 + s, y - t / 2); g.lineTo(x + len - t / 2 + s, y - t / 2);
        g.lineTo(x + len + s, y); g.lineTo(x + len - t / 2 + s, y + t / 2); g.lineTo(x + t / 2 + s, y + t / 2);
      } else {
        var s2 = (y + len) / dh * -skew + skew;
        g.moveTo(x + s, y); g.lineTo(x + t / 2 + s, y + t / 2); g.lineTo(x + t / 2 + s2, y + len - t / 2);
        g.lineTo(x + s2, y + len); g.lineTo(x - t / 2 + s2, y + len - t / 2); g.lineTo(x - t / 2 + s, y + t / 2);
      }
      g.closePath();
      g.fill();
    }
    function digit(x, n) {
      var on = SEGS[n], m = dh / 2, top = t / 2 + 1, bot = dh - t / 2 - 1, L = x + t / 2, R = x + dw - t / 2;
      seg(L + 1, top, true, R - L - 2, on.indexOf('a') >= 0);
      seg(R, top + 1, false, m - top - 2, on.indexOf('b') >= 0);
      seg(R, m + 1, false, bot - m - 2, on.indexOf('c') >= 0);
      seg(L + 1, bot, true, R - L - 2, on.indexOf('d') >= 0);
      seg(L, m + 1, false, bot - m - 2, on.indexOf('e') >= 0);
      seg(L, top + 1, false, m - top - 2, on.indexOf('f') >= 0);
      seg(L + 1, m, true, R - L - 2, on.indexOf('g') >= 0);
    }
    var x = 0;
    for (var i = 0; i < 4; i++) {
      if (i === 2) {
        g.fillStyle = col.fg;
        g.fillRect(x + cw / 2 - t / 2 + skew * 0.6, dh * 0.3, t, t);
        g.fillRect(x + cw / 2 - t / 2 + skew * 0.3, dh * 0.64, t, t);
        x += cw + gap;
      }
      digit(x, +digits.charAt(i));
      x += dw + gap;
    }
    return h;
  }

  var CSS = '.dc-canvas{display:inline-block;vertical-align:top}' +
    '.dc-text{font-weight:200}' +
    '.dc-text.f-bold{font-weight:600}' +
    '.dc-text.f-round{font-family:"Avenir Next",Avenir,"Segoe UI",sans-serif;font-weight:500}' +
    '.dc-text.f-serif{font-family:Georgia,"Times New Roman",serif;font-weight:400}' +
    '.dc-text.f-mono{font-family:Menlo,Consolas,"Courier New",monospace;font-weight:400;letter-spacing:-0.04em}' +
    '.dc-flip{display:inline-block;vertical-align:top;white-space:nowrap}' +
    '.dc-card{display:inline-block;vertical-align:top;position:relative;text-align:center;font-weight:600;' +
    'font-family:"Helvetica Neue","Segoe UI",Arial,sans-serif;' +
    '-webkit-transition:-webkit-transform .18s ease-in;transition:transform .18s ease-in}' +
    '.dc-card:after{content:"";position:absolute;left:0;right:0;top:50%;height:2px;margin-top:-1px;background:#000}' +
    '.dc-card.fold{-webkit-transform:scaleY(0.04);transform:scaleY(0.04)}' +
    '.dc-colon{display:inline-block;vertical-align:top;position:relative}' +
    '.dc-colon i{position:absolute;left:50%;border-radius:50%;-webkit-transform:translateX(-50%);transform:translateX(-50%)}' +
    '.dc-colon i:first-child{top:31%}.dc-colon i+i{top:62%}';
  var st = document.createElement('style');
  st.appendChild(document.createTextNode(CSS));
  (document.head || document.documentElement).appendChild(st);

  window.deckClock = {
    styles: STYLES,
    draw: function (el, look, now, k, night, own) {
      look = look || {};
      var style = STYLES.indexOf(look.style) >= 0 ? look.style : 'digital', size = SIZES[look.size] || 150, col = own || colors(night);
      var key = [style, look.font, size, k, night, col.fg].join('|'), minute = hhmm(now), fresh = el.dcKey !== key;
      if (!fresh && el.dcMinute === minute) return el.dcHeight;
      el.dcKey = key;
      el.dcMinute = minute;
      el.style.color = col.fg;
      el.dcHeight = style === 'flip' ? flip(el, look, now, k, size, col, fresh)
        : style === 'analog' ? analog(el, look, now, k, size, col)
        : style === 'radar' ? radar(el, look, now, k, size, col)
        : style === 'lcd' ? lcd(el, look, now, k, size, col)
        : digital(el, look, now, k, size);
      return el.dcHeight;
    }
  };
})();

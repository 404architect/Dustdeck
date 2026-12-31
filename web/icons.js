/* Built-in button icons (24x24, drawn with stroke). Shared by the tablet and the editor. ES5. */
window.DECK_ICONS = {
  play: 'M7 4l13 8-13 8z',
  pause: 'M8 5v14M16 5v14',
  next: 'M5 5l10 7-10 7zM19 5v14',
  prev: 'M19 5L9 12l10 7zM5 5v14',
  volume: 'M4 9h4l5-4v14l-5-4H4zM17 9a4 4 0 0 1 0 6M19.5 6.5a8 8 0 0 1 0 11',
  mute: 'M4 9h4l5-4v14l-5-4H4zM17 9l5 6M22 9l-5 6',
  soundset: 'M2 6.5h2.6L8.3 3.5v10L4.6 10.5H2zM11 6a3.2 3.2 0 0 1 0 5M20.35 14.69L22.04 14.98L22.04 16.62L20.35 16.91L19.92 17.95L20.91 19.35L19.75 20.51L18.35 19.52L17.31 19.95L17.02 21.64L15.38 21.64L15.09 19.95L14.05 19.52L12.65 20.51L11.49 19.35L12.48 17.95L12.05 16.91L10.36 16.62L10.36 14.98L12.05 14.69L12.48 13.65L11.49 12.25L12.65 11.09L14.05 12.08L15.09 11.65L15.38 9.96L17.02 9.96L17.31 11.65L18.35 12.08L19.75 11.09L20.91 12.25L19.92 13.65zM14.30 15.8a1.9 1.9 0 1 0 3.8 0a1.9 1.9 0 1 0-3.8 0',
  speaker: 'M6 3h12v18H6zM12 7h.01M9 14.5a3 3 0 1 0 6 0a3 3 0 1 0-6 0',
  headphones: 'M4 16v-4a8 8 0 0 1 16 0v4M4 15h3v6H4zM17 15h3v6h-3z',
  sliders: 'M6 4v16M12 4v16M18 4v16M4 9h4M10 15h4M16 7h4',
  mic: 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3',
  camera: 'M3 7h4l2-3h6l2 3h4v13H3zM8 13a4 4 0 1 0 8 0a4 4 0 1 0-8 0',
  record: 'M5 12a7 7 0 1 0 14 0a7 7 0 1 0-14 0M10 12a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
  broadcast: 'M10 12a2 2 0 1 0 4 0a2 2 0 1 0-4 0M7.8 7.8a6 6 0 0 0 0 8.4M16.2 7.8a6 6 0 0 1 0 8.4M4.9 4.9a10 10 0 0 0 0 14.2M19.1 4.9a10 10 0 0 1 0 14.2',
  eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zM9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0',
  history: 'M3 12a9 9 0 1 0 2.6-6.4M3 4v5h5M12 7v5l3 2',
  save: 'M5 3h11l3 3v15H5zM8 3v5h7V3M8 21v-7h8v7',
  stop: 'M6 6h12v12H6z',
  video: 'M3 6h13v12H3zM16 10l5-3v10l-5-3',
  music: 'M9 18V5l11-2v13M3 18a3 3 0 1 0 6 0a3 3 0 1 0-6 0M14 16a3 3 0 1 0 6 0a3 3 0 1 0-6 0',
  monitor: 'M3 4h18v12H3zM8 20h8M12 16v4',
  pcstatus: 'M3 4h18v12H3zM8 20h8M12 16v4M6 10.5h3l1.5-3 3 6 1.5-3h3',
  window: 'M3 4h18v16H3zM3 9h18',
  split: 'M3 4h18v16H3zM12 4v16',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  screenshot: 'M3 8V4h4M17 4h4v4M21 16v4h-4M7 20H3v-4M8 12a4 4 0 1 0 8 0a4 4 0 1 0-8 0',
  crop: 'M6 2v14a2 2 0 0 0 2 2h14M18 22V8a2 2 0 0 0-2-2H2',
  longpage: 'M7 3h10v18H7zM12 8v8M9 13l3 3 3-3',
  left: 'M19 12H5M11 6l-6 6 6 6',
  right: 'M5 12h14M13 6l6 6-6 6',
  up: 'M12 19V5M6 11l6-6 6 6',
  down: 'M12 5v14M6 13l6 6 6-6',
  folder: 'M3 6h6l2 2h10v11H3z',
  file: 'M6 3h8l4 4v14H6zM14 3v4h4',
  download: 'M12 3v12M7 10l5 5 5-5M4 20h16',
  globe: 'M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0M3 12h18M12 3c3.5 3.5 3.5 14.5 0 18M12 3c-3.5 3.5-3.5 14.5 0 18',
  search: 'M4 11a7 7 0 1 0 14 0a7 7 0 1 0-14 0M16 16l5 5',
  code: 'M8 7l-5 5 5 5M16 7l5 5-5 5',
  terminal: 'M3 5h18v14H3zM7 9l3 3-3 3M12 15h5',
  keyboard: 'M2 6h20v12H2zM6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10',
  mail: 'M3 6h18v12H3zM3 6l9 7 9-7',
  chat: 'M4 5h16v11H9l-5 4z',
  calendar: 'M4 5h16v15H4zM4 10h16M8 3v4M16 3v4',
  calc: 'M6 3h12v18H6zM9 7h6M9 12h.01M12 12h.01M15 12h.01M9 16h.01M12 16h.01M15 16h.01',
  note: 'M5 3h14v18H5zM9 8h6M9 12h6M9 16h4',
  clipboard: 'M9 3h6v4H9zM7 5H5v16h14V5h-2',
  copy: 'M8 8h12v12H8zM4 16V4h12',
  chart: 'M3 3v18h18M7 15l4-4 3 3 6-7',
  task: 'M4 4h16v16H4zM8 12l3 3 5-6',
  lock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4',
  power: 'M12 3v9M6.3 6.3a8 8 0 1 0 11.4 0',
  refresh: 'M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14',
  // Cog outline with teeth (shape after the ISC-licensed Lucide 'settings' icon).
  gear: 'M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2zM9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0',
  home: 'M3 11l9-8 9 8M5 9v11h14V9',
  bell: 'M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 20.5a2 2 0 0 0 4 0',
  bookmark: 'M6 3h12v18l-6-4-6 4z',
  bulb: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z',
  sun: 'M8 12a4 4 0 1 0 8 0a4 4 0 1 0-8 0M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  moon: 'M20 14A8 8 0 1 1 10 4a6 6 0 0 0 10 10z',
  star: 'M12 3l2.8 5.8 6.2.9-4.5 4.4 1 6.2L12 17.4l-5.5 2.9 1-6.2L3 9.7l6.2-.9z',
  heart: 'M12 20s-8-5-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 9c0 6-8 11-8 11z',
  game: 'M6 8h12a4 4 0 0 1 4 4v1a3 3 0 0 1-5.5 1.7L15 13H9l-1.5 1.7A3 3 0 0 1 2 13v-1a4 4 0 0 1 4-4zM7 10.5v3M5.5 12h3M16 11h.01M18 13h.01',
  clock: 'M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0M12 7v5l3.5 2',
  timer: 'M5 13a7 7 0 1 0 14 0a7 7 0 1 0-14 0M12 9v4l2.5 2M10 2h4M12 2v4M18.5 5.5l1.5 1.5',
  touchpad: 'M3 4h18v16H3zM3 15h18M12 15v5',
  x: 'M6 6l12 12M18 6L6 18',
  // weather (the idle clock and weather buttons)
  cloud: 'M7 18h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 9.5 4.3 4.3 0 0 0 7 18z',
  cloudsun: 'M9 3.5v1.5M3.5 9H5M5 5l1 1M13 5l-1 1M6.3 11.3A3.5 3.5 0 1 1 12 7.6M9 20h8a3.5 3.5 0 0 0 .5-7 5 5 0 0 0-9.4 1A3 3 0 0 0 9 20z',
  rain: 'M7 15h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 6.5 4.3 4.3 0 0 0 7 15zM8 18l-1 3M12 18l-1 3M16 18l-1 3',
  snow: 'M7 15h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 6.5 4.3 4.3 0 0 0 7 15zM8 19h.01M12 18h.01M16 19h.01M10 21.5h.01M14 21.5h.01',
  fog: 'M4 9h16M6 13h12M4 17h16M8 21h8',
  storm: 'M7 15h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 6.5 4.3 4.3 0 0 0 7 15zM12 13l-2 4h4l-2 4'
};

// Icons of the big collections (iconpack.rs) are named "fl:home", "tl:home", "em:apple"...; the
// drawings in use come with the deck and wait in DECK_PACK: { v: size, d: path to fill }, { v, l: path
// to stroke, like the icons above }, { v, t: pale shape, d: path } or { v, b: svg }.
window.DECK_PACK = {};

window.deckIconSvg = function (name) {
  if (name.indexOf(':') > 0) {
    var p = window.DECK_PACK[name], box = p ? '0 0 ' + p.v + ' ' + p.v : '';
    if (!p) return '';
    if (p.l) return '<svg viewBox="' + box + '"><path d="' + p.l + '"/></svg>';
    if (p.t) return '<svg class="pf" viewBox="' + box + '"><path d="' + p.t + '" opacity="0.25"/><path d="' + p.d + '"/></svg>';
    return p.b ? '<svg class="pe" viewBox="' + box + '">' + p.b + '</svg>' : '<svg class="pf" viewBox="' + box + '"><path d="' + p.d + '"/></svg>';
  }
  var d = window.DECK_ICONS[name];
  return d ? '<svg viewBox="0 0 24 24"><path d="' + d + '"/></svg>' : '';
};

/* The Clock and weather card (ES5: it runs on Chromium 68 too). It keeps the time itself; the weather comes in the message of the launcher:
   m.data is what the meteoclock add-on's service said (translated words included), m.lang and m.clock the language and the clock format of
   the launcher, m.ink, m.font and m.fs the theme's text, m.align the side of its place. The frame has no network. The whole card is one
   button for the remote: OK opens the launcher's panel for the city, the unit and the station.
   It draws no box of its own, only type on Home's background, arranged for the shape of its place (layout()):
     band    a short place (under 260px): one line, the time, the weather now and the three days side by side
     column  a place taller than wide: the time over the weather now over the days, one under the other
     center  a centred place: the time large in the middle, the weather now and the days in one line under it
     panel   any other: the time and the weather now on top, the days in a line under them (from the right on a place at the right) */
var ICON = {
  sun: '<circle cx="12" cy="12" r="5" fill="#FFD36B"/><g stroke="#FFD36B" stroke-width="2" stroke-linecap="round"><path d="M12 2v2.4M12 19.6V22M2 12h2.4M19.6 12H22M4.9 4.9l1.7 1.7M17.4 17.4l1.7 1.7M4.9 19.1l1.7-1.7M17.4 6.6l1.7-1.7"/></g>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" fill="#dfe6f5"/>',
  part: '<circle cx="9" cy="8" r="3.6" fill="#FFD36B"/><g stroke="#FFD36B" stroke-width="1.8" stroke-linecap="round"><path d="M9 1.6v1.4M3 8H1.6M4.6 3.6l1 1M13.4 3.6l-1 1"/></g><path d="M8 20h9.2a3.6 3.6 0 0 0 .4-7.18A5.2 5.2 0 0 0 7.8 13.6 3.2 3.2 0 0 0 8 20z" fill="#e9eef6"/>',
  partn:
    '<path d="M13 9.2A4.6 4.6 0 0 1 7.2 3.4a4.6 4.6 0 1 0 5.8 5.8z" fill="#dfe6f5"/><path d="M8 20h9.2a3.6 3.6 0 0 0 .4-7.18A5.2 5.2 0 0 0 7.8 13.6 3.2 3.2 0 0 0 8 20z" fill="#c9d2e2"/>',
  cloud: '<path d="M7 19h10.5a4 4 0 0 0 .5-7.97A6 6 0 0 0 6.4 12.6 3.3 3.3 0 0 0 7 19z" fill="#e9eef6"/>',
  fog: '<g stroke="#e9eef6" stroke-width="2" stroke-linecap="round"><path d="M4 9h16M3 13h18M5 17h14"/></g>',
  rain: '<path d="M7 15h10.5a4 4 0 0 0 .5-7.97A6 6 0 0 0 6.4 8.6 3.3 3.3 0 0 0 7 15z" fill="#cfd8e6"/><g stroke="#7CC4FF" stroke-width="2" stroke-linecap="round"><path d="M9 18l-1 3M13 18l-1 3M17 18l-1 3"/></g>',
  snow: '<path d="M7 15h10.5a4 4 0 0 0 .5-7.97A6 6 0 0 0 6.4 8.6 3.3 3.3 0 0 0 7 15z" fill="#cfd8e6"/><g stroke="#fff" stroke-width="2.4" stroke-linecap="round"><path d="M8 19h.01M12 21h.01M16 19h.01M10 22h.01M14 18.5h.01"/></g>',
  storm:
    '<path d="M7 15h10.5a4 4 0 0 0 .5-7.97A6 6 0 0 0 6.4 8.6 3.3 3.3 0 0 0 7 15z" fill="#b9c3d6"/><path d="M12.8 14.5l-2.4 4h3l-2 4" fill="none" stroke="#FFD36B" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
};
var M = null,
  sentKey = '',
  timeEl = null,
  dateEl = null;
function el(tag, cls, text) {
  var e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
function svg(k) {
  var s = el('span');
  s.innerHTML = '<svg class="ic" viewBox="0 0 24 24">' + (ICON[k] || ICON.cloud) + '</svg>';
  return s.firstChild;
}
function deg(v) {
  return typeof v === 'number' && isFinite(v) ? Math.round(v) + '°' : '–';
}
function lang() {
  return (M && M.lang) || 'en';
}
function timeText(d) {
  try {
    return d.toLocaleTimeString(lang(), (M && M.clock) || { hour: '2-digit', minute: '2-digit' });
  } catch (e) {
    return (d.getHours() < 10 ? '0' : '') + d.getHours() + ':' + (d.getMinutes() < 10 ? '0' : '') + d.getMinutes();
  }
}
function dateText(d, o) {
  try {
    return d.toLocaleDateString(lang(), o);
  } catch (e) {
    return d.toDateString();
  }
}
/* 2026-11-30 as a date of this TV's calendar (not parsed as UTC) */
function ymd(s) {
  var p = String(s).split('-');
  return new Date(+p[0], +p[1] - 1, +p[2], 12);
}
/* the time and date: written only when they changed */
function tick() {
  if (!timeEl) return;
  var d = new Date(),
    t = timeText(d),
    dt = dateText(d, { weekday: 'long', day: 'numeric', month: 'long' });
  if (timeEl.textContent !== t) timeEl.textContent = t;
  if (dateEl && dateEl.textContent !== dt) dateEl.textContent = dt;
}
/* the arrangement for the frame's shape and the side of its place */
function layout() {
  var w = window.innerWidth,
    h = window.innerHeight,
    a = (M && M.align) || 'left';
  if (h < 260) return 'band';
  if (w < h) return 'column';
  if (a === 'center') return 'center';
  return a === 'right' ? 'panel right' : 'panel';
}
/* tell the launcher where the button is (the whole card), once for each size */
function sendButtons(list) {
  var key = JSON.stringify(list);
  if (key === sentKey) return;
  sentKey = key;
  parent.postMessage({ cytvCard: 'buttons', buttons: list }, '*');
}
function nowView(d, lay) {
  var box = el('div', 'now'),
    big = el('div', 'big'),
    txt = el('div', 'txt'),
    n = d.now;
  if (!n) return box;
  big.appendChild(svg(n.icon));
  big.appendChild(el('div', 'tmp', deg(n.temp)));
  box.appendChild(big);
  txt.appendChild(el('div', 'cond', n.text || ''));
  var src = lay === 'band' ? d.city : [d.city, n.from].filter(Boolean).join(' · ');
  if (src) txt.appendChild(el('div', 'src', src));
  box.appendChild(txt);
  return box;
}
function daysView(d, lay) {
  var box = el('div', 'days'),
    long = lay === 'column';
  (d.days || []).slice(0, 3).forEach(function (x) {
    var c = el('div', 'day'),
      t = el('div', 'hl');
    c.appendChild(el('div', 'wd', dateText(ymd(x.date), { weekday: long ? 'long' : 'short', day: 'numeric' })));
    c.appendChild(svg(x.icon));
    t.appendChild(el('span', 'hi', deg(x.max)));
    t.appendChild(el('span', 'lo', deg(x.min)));
    c.appendChild(t);
    if (long) c.appendChild(el('div', 'cd', x.text || ''));
    if (typeof x.rain === 'number' && x.rain >= 1) c.appendChild(el('div', 'rn', x.rain + (d.unit === 'f' ? ' in' : ' mm')));
    box.appendChild(c);
  });
  return box;
}
function draw() {
  var mc = document.getElementById('mc'),
    d = M && M.data,
    lay = layout();
  document.documentElement.dir = (M && M.dir) || 'ltr';
  document.body.className = lay + (d ? '' : ' wait');
  if (M && M.font) document.body.style.fontFamily = M.font;
  if (M && M.ink) document.body.style.color = M.ink;
  if (M && M.fs) document.body.style.setProperty('--fs', String(M.fs));
  mc.textContent = '';
  var top = el('div', 'top'),
    clock = el('div', 'clock');
  timeEl = el('div', 'time');
  dateEl = el('div', 'date');
  clock.appendChild(timeEl);
  clock.appendChild(dateEl);
  top.appendChild(clock);
  mc.appendChild(top);
  tick();
  if (!d) return sendButtons([]);
  var L = d.labels || {};
  if (d.empty || d.error) {
    var msg = el('div', 'msg');
    msg.appendChild(el('div', 'm1', d.error || L['Choose a city'] || ''));
    if (!d.error) msg.appendChild(el('div', 'm2', L['Select to set it on the TV'] || ''));
    top.appendChild(el('div', 'sep'));
    top.appendChild(msg);
  } else {
    top.appendChild(el('div', 'sep'));
    top.appendChild(nowView(d, lay));
    if (d.days && d.days.length) {
      /* the band keeps everything on its one line; the others put the days under the top */
      if (lay !== 'band') mc.appendChild(el('div', 'rule'));
      else top.appendChild(el('div', 'sep'));
      (lay === 'band' ? top : mc).appendChild(daysView(d, lay));
    }
    if (d.credit) mc.appendChild(el('div', 'credit', d.credit));
  }
  sendButtons([hug()]);
}
/* the button is the box the card's type takes (#mc shrinks to it on a line, see card.css), so the focus ring hugs the words and not the
   whole place; in percent of the frame */
function hug() {
  var b = document.getElementById('mc').getBoundingClientRect(),
    W = window.innerWidth || 1,
    H = window.innerHeight || 1,
    pc = function (v, of) {
      return Math.max(0, Math.min(100, Math.round((v / of) * 1000) / 10));
    };
  return { name: 'settings', x: pc(b.left, W), y: pc(b.top, H), w: pc(b.width, W), h: pc(b.height, H), r: 28, look: 'edge' };
}
setInterval(tick, 1000);
window.addEventListener('resize', function () {
  if (M) draw();
});
window.addEventListener('message', function (e) {
  var m = e.data && e.data.cytvCard;
  if (!m || typeof m !== 'object') return;
  /* the same context again (it is sent every few seconds): nothing to draw */
  var k = JSON.stringify(m);
  if (M && k === M._k) return;
  M = m;
  M._k = k;
  draw();
});
parent.postMessage({ cytvCard: 'ready' }, '*');

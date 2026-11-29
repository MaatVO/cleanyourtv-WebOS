/* ---------- the Live TV tile: the channel watched last plays in it, muted (theme: live.source, live.preview, live.info, live.wide) ------
   One <video> inside the tile, only while Home shows, the tile is on screen and nothing covers it (a menu, a card's sheet, a page of the
   book, another app). The TV has one decoder for this: the preview is let go before Live TV or an app opens, so their own video gets it.
   live.source iptv: the tile is Live TV (__live); the channel and what is on now come from the iptv add-on (/api/live/last), and nothing
   plays until a channel was watched there. live.source tuner: the tile is LG's TV app (com.webos.app.livetv); the tile plays the TV's
   tuner as LG's own channel editor shows its small picture (a <source> tv:// of type service/webos-broadcast: the channel the tuner was
   on last), and the service names the channel from the broadcast's id (/api/tuner/current). */
var TUNER_APP = 'com.webos.app.livetv';
/* the tile the live.* settings of the theme are for */
function liveTileId() {
  return TH.live && TH.live.source === 'tuner' ? TUNER_APP : '__live';
}
var LIVETILE = {
  v: null /* the <video> */,
  ch: null /* {num, name, logo, key, streams} */,
  now: null /* {title, start, end} */,
  si: 0 /* the stream tried */,
  vi: 0 /* the way it is tried (plain src, then typed HLS) */,
  playing: false,
  paged: false /* a page of the book showed at the last check */,
  failedAt: 0 /* every stream failed: try again later */,
  askedAt: 0,
  asking: false,
  startT: 0,
  lastKey: Date.now(),
  IDLE_MS: 10 * 60000 /* no key for this long: stop (an OLED, the network) */,
  START_MS: 12000,
  RETRY_MS: 5 * 60000,
  ASK_MS: 60000 /* what is on now is asked again this often */,
  SETTLE_MS: 700 /* the dock's slide back from the grid (0.45 s at the slowest effects.speed) and the plane's catching up */,
  grid: false,
  slidAt: 0,
  on: function () {
    return !!(TH.live && TH.live.preview);
  },
  tuner: function () {
    return !!(TH.live && TH.live.source === 'tuner');
  },
  tile: function () {
    return tiles[liveTileId()] || null;
  },
  /* may the tile play now? '' when it may, else why not (logged when the reason changes: tools/diagnose.sh, Share log) */
  blocked: function () {
    var d = LIVETILE.tile();
    if (!LIVETILE.on()) return 'preview off';
    if (!d || !d.parentNode) return 'no ' + liveTileId() + ' tile on Home';
    if (document.hidden) return 'Home hidden';
    if (window.PAGER && PAGER.on) return 'a page shows';
    if (stack.length) return 'a menu is open';
    if (window.CS && CS.on) return 'a sheet is open';
    if (moving) return 'a tile is moving';
    /* The tuner's picture is a video plane of the TV under the page, moved to where the tile is after the page has moved it: it trails a
       sliding tile. So the picture shows only while the focus is on the dock or the bar (the grid open slides the dock away), and only once
       the slide back has ended. */
    var grid = rows.length > 2 && r >= 2;
    if (grid !== LIVETILE.grid) {
      LIVETILE.grid = grid;
      LIVETILE.slidAt = Date.now();
    }
    if (grid) return 'the app grid has the focus';
    if (Date.now() - LIVETILE.slidAt < LIVETILE.SETTLE_MS) return 'the dock is sliding';
    if (Date.now() - LIVETILE.lastKey > LIVETILE.IDLE_MS) return 'idle';
    /* on screen: the grid can be scrolled, or (push, overlay) closed under the dock */
    var b = d.getBoundingClientRect();
    return b.width > 0 && b.bottom > 0 && b.top < 1080 && b.right > 0 && b.left < 1920 ? '' : 'off screen';
  },
  allowed: function () {
    var why = LIVETILE.blocked();
    if (why !== LIVETILE.why) {
      LIVETILE.why = why;
      if (why && why !== 'preview off') logLine('live tile: waiting (' + why + ')');
    }
    return !why;
  },
  why: null,
  /* the same order as the Live TV page (variantsFor in the iptv page): a plain src first, typed HLS after */
  variants: function (url) {
    if (url === 'tv://') return [{ src: url, type: 'service/webos-broadcast' }];
    if (/\.m3u8(\?|$)/.test(url)) return [{ src: url, type: '' }];
    if (/\/live\/.+\.ts(\?|$)/.test(url))
      return [
        { src: url, type: '' },
        { src: url.replace(/\.ts(\?|$)/, '.m3u8$1'), type: 'application/x-mpegURL' },
      ];
    return [
      { src: url, type: '' },
      { src: url, type: 'application/x-mpegURL' },
    ];
  },
  /* the channel and its programme from the service; cb(changed) */
  ask: function (cb) {
    if (LIVETILE.asking) return;
    /* the tuner: nothing to ask before it plays (its channel is named once the broadcast has an id, see named) */
    if (LIVETILE.tuner()) {
      LIVETILE.askedAt = Date.now();
      var had = LIVETILE.ch && LIVETILE.ch.key === 'tuner';
      if (!had) {
        LIVETILE.ch = { key: 'tuner', num: 0, name: '', streams: ['tv://'] };
        LIVETILE.now = null;
        LIVETILE.failedAt = 0;
      } else if (LIVETILE.v && LIVETILE.v.mediaId) LIVETILE.named(LIVETILE.v.mediaId);
      if (cb) cb(!had);
      return;
    }
    LIVETILE.asking = true;
    LIVETILE.askedAt = Date.now();
    api('/api/live/last').then(
      function (x) {
        LIVETILE.asking = false;
        var c = x && x.channel && x.channel.streams && x.channel.streams.length ? x.channel : null,
          changed = (c ? c.key : '') !== (LIVETILE.ch ? LIVETILE.ch.key : '');
        LIVETILE.ch = c;
        LIVETILE.now = (x && x.now) || null;
        if (changed) LIVETILE.failedAt = 0;
        LIVETILE.info();
        if (cb) cb(changed);
      },
      function () {
        LIVETILE.asking = false;
      }
    );
  },
  /* the name of the channel and what is on, over the picture (live.info); swapped, not rewritten (webOS 5 leaves old text) */
  info: function () {
    var d = LIVETILE.tile();
    if (!d) return;
    var old = d._lvInfo;
    if (old && old.parentNode) old.parentNode.removeChild(old);
    d._lvInfo = null;
    if (!TH.live || !TH.live.info || !LIVETILE.ch || !LIVETILE.ch.name) return;
    var box = document.createElement('div'),
      n = document.createElement('div'),
      p = document.createElement('div');
    box.className = 'lvinfo';
    n.className = 'lvname';
    p.className = 'lvnow';
    n.textContent = (LIVETILE.ch.num ? LIVETILE.ch.num + '  ' : '') + LIVETILE.ch.name;
    p.textContent = LIVETILE.now && LIVETILE.now.title ? LIVETILE.now.title : '';
    box.appendChild(n);
    if (p.textContent) box.appendChild(p);
    d.appendChild(box);
    d._lvInfo = box;
  },
  start: function () {
    var d = LIVETILE.tile(),
      c = LIVETILE.ch;
    if (!d || !c || LIVETILE.v) return;
    LIVETILE.si = 0;
    LIVETILE.vi = 0;
    var box = document.createElement('div'),
      v = document.createElement('video');
    box.className = 'lvbox';
    v.muted = true;
    v.setAttribute('muted', '');
    v.autoplay = true;
    v.setAttribute('playsinline', '');
    v.addEventListener('playing', LIVETILE.shown);
    /* the tuner's broadcast has an id once it is loaded (webOS sets video.mediaId): the service names the channel from it */
    v.addEventListener('loadedmetadata', function () {
      if (LIVETILE.v !== v) return;
      logLine('live tile: loaded' + (v.mediaId ? ' (media ' + String(v.mediaId).slice(0, 40) + ')' : ''));
      if (LIVETILE.tuner() && v.mediaId) LIVETILE.named(v.mediaId);
      /* a broadcast may not report time moving: its metadata is enough to show it */
      if (LIVETILE.tuner()) LIVETILE.shown();
    });
    v.addEventListener('timeupdate', function () {
      if (v.currentTime > 0) LIVETILE.shown();
    });
    /* capture: a failing <source> reports on the <source>, and that event does not bubble */
    v.addEventListener(
      'error',
      function (e) {
        if (LIVETILE.v === v && (e.target === v || e.target.parentNode === v)) {
          logLine('live tile: error ' + (v.error ? v.error.code + ' ' + (v.error.message || '') : 'on the source'));
          LIVETILE.next();
        }
      },
      true
    );
    box.appendChild(v);
    d.insertBefore(box, d.firstChild);
    d._lvBox = box;
    LIVETILE.v = v;
    LIVETILE.try();
    logLine('live tile: preview of channel ' + (c.num || '?'));
  },
  try: function () {
    var v = LIVETILE.v,
      c = LIVETILE.ch;
    if (!v || !c) return;
    var d = LIVETILE.variants(c.streams[LIVETILE.si])[LIVETILE.vi];
    clearTimeout(LIVETILE.startT);
    while (v.firstChild) v.removeChild(v.firstChild);
    if (!d.type) v.src = d.src;
    else {
      v.removeAttribute('src');
      var s = document.createElement('source');
      s.src = d.src;
      s.type = d.type;
      v.appendChild(s);
      v.load();
    }
    LIVETILE.startT = setTimeout(function () {
      if (LIVETILE.v === v && !LIVETILE.playing) LIVETILE.next();
    }, LIVETILE.START_MS);
  },
  /* the next way to play it, the next stream, or give up for a while */
  next: function () {
    var c = LIVETILE.ch;
    if (!c || !LIVETILE.v) return;
    LIVETILE.playing = false;
    var t = LIVETILE.tile();
    if (t) t.classList.remove('lvon');
    if (LIVETILE.vi < LIVETILE.variants(c.streams[LIVETILE.si]).length - 1) LIVETILE.vi++;
    else if (LIVETILE.si < c.streams.length - 1) {
      LIVETILE.si++;
      LIVETILE.vi = 0;
    } else {
      logLine(
        'live tile: ' +
          (LIVETILE.tuner() ? 'the tuner does not play here' : 'no stream of channel ' + (c.num || '?') + ' plays') +
          ', again in 5 min'
      );
      LIVETILE.failedAt = Date.now();
      LIVETILE.stop();
      return;
    }
    LIVETILE.try();
  },
  /* the tuner's channel, from the id of the broadcast this tile plays: its name and number over the picture (live.info) */
  named: function (bid) {
    api('/api/tuner/current', { bid: String(bid) }).then(
      function (x) {
        if (!x || !x.name || !LIVETILE.ch || LIVETILE.ch.key !== 'tuner') return;
        if (x.name === LIVETILE.ch.name && x.num === LIVETILE.ch.num) return;
        LIVETILE.ch.name = x.name;
        LIVETILE.ch.num = x.num || 0;
        LIVETILE.now = x.now ? { title: x.now } : null;
        LIVETILE.info();
      },
      function () {}
    );
  },
  shown: function () {
    if (LIVETILE.playing) return;
    LIVETILE.playing = true;
    clearTimeout(LIVETILE.startT);
    var d = LIVETILE.tile();
    if (d) d.classList.add('lvon');
  },
  /* let the decoder go (Live TV, an app, a menu, idle) */
  stop: function () {
    clearTimeout(LIVETILE.startT);
    LIVETILE.playing = false;
    var v = LIVETILE.v,
      d = LIVETILE.tile();
    LIVETILE.v = null;
    if (d) d.classList.remove('lvon');
    if (!v) return;
    try {
      v.pause();
      v.removeAttribute('src');
      while (v.firstChild) v.removeChild(v.firstChild);
      v.load();
    } catch (e) {}
    var box = v.parentNode;
    if (box && box.parentNode) box.parentNode.removeChild(box);
  },
  /* checked every second and after each redraw of Home: start, keep or stop */
  sync: function () {
    var d = LIVETILE.tile(),
      L = TH.live;
    if (d) {
      d.classList.toggle('lvw', !!(L && L.wide > 1 && d.parentNode && d.parentNode.id === 'dock'));
      if (d._lvInfo && d._lvInfo.parentNode !== d) d._lvInfo = null;
      if (!!d._lvInfo !== !!(L && L.info && LIVETILE.ch)) LIVETILE.info();
    }
    /* back on Home from a page of the book (Live TV is one): the channel may have changed there */
    var paged = !!(window.PAGER && PAGER.on);
    if (LIVETILE.paged && !paged) LIVETILE.askedAt = 0;
    LIVETILE.paged = paged;
    if (!L || !(L.preview || L.info)) return LIVETILE.stop();
    if (!d || !d.parentNode || document.hidden) {
      LIVETILE.allowed(); /* logs why */
      return LIVETILE.stop();
    }
    if (!paged && (!LIVETILE.askedAt || Date.now() - LIVETILE.askedAt > LIVETILE.ASK_MS))
      return LIVETILE.ask(function (changed) {
        if (changed) LIVETILE.stop();
        LIVETILE.sync();
      });
    if (!LIVETILE.allowed()) return LIVETILE.stop();
    if (LIVETILE.v) {
      /* the box was taken out of the tile (the tile was built again): start again */
      if (!(d._lvBox && d._lvBox.parentNode === d)) return LIVETILE.stop();
      /* a redraw of Home takes the tile out of the page for a moment, which pauses the video */
      if (LIVETILE.v.paused) {
        var pr = LIVETILE.v.play();
        if (pr && pr.catch) pr.catch(function () {});
      }
      return;
    }
    if (LIVETILE.ch && Date.now() - LIVETILE.failedAt > LIVETILE.RETRY_MS) LIVETILE.start();
  },
};
document.addEventListener(
  'keydown',
  function () {
    LIVETILE.lastKey = Date.now();
  },
  true
);
/* Home shown again: the channel may have changed in Live TV, ask at once */
document.addEventListener('visibilitychange', function () {
  if (document.hidden) LIVETILE.stop();
  else {
    LIVETILE.lastKey = Date.now();
    LIVETILE.askedAt = 0;
  }
});
setInterval(LIVETILE.sync, 1000);

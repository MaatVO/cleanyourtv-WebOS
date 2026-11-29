// The meteoclock add-on: the service part of the Clock and weather card (cards/meteoclock/). The card draws the time itself; it asks for its
// data every minute (cards.feed) and the weather comes through meteo.js: now and the next three days from ECMWF, a weather station
// optionally. The words are translated here, in the language of the screens, so the page in its closed frame needs no translation. Words
// the service's own i18n files do not have yet are translated by the add-on itself (Italian first), so the card is translated on a service
// that is older than the add-on.
const path = require('path');
const meteo = require('./meteo');
const GEO = process.env.CYTV_GEO_URL || 'https://geocoding-api.open-meteo.com/v1/search';

const OWN = {
  it: {
    Mist: 'Foschia',
    'Station %s': 'Stazione %s',
    'Local model': 'Modello locale',
    'Choose a city': 'Scegli una città',
    'Select to set it on the TV': 'Selezionala per impostarla sulla TV',
    'Next days': 'Prossimi giorni',
    'Weather data: %s': 'Dati meteo: %s',
  },
};
const MODEL_NAME = { ecmwf_ifs: 'ECMWF IFS 9 km', ecmwf_ifs025: 'ECMWF IFS 0.25°', best_match: '' };

function create(ctx) {
  const i18n = ctx.util.i18n;
  ctx.util.mkdirp(ctx.dataDir);
  const m = meteo.create({ path: path.join(ctx.dataDir, 'meteo.json'), fetch: ctx.fetch });
  const lang = () => i18n.lang(null, ctx.env.lang());
  const T = s => {
    const L = lang(),
      v = i18n.tr(L, s);
    return v === s && OWN[L] && OWN[L][s] ? OWN[L][s] : v;
  };
  const LABELS = ['Choose a city', 'Select to set it on the TV', 'Next days', 'Today', 'Weather data: %s'];
  const source = (now, T2) => {
    if (!now) return '';
    if (now.src === 'station' && now.station) return T2('Station %s').replace('%s', now.station.name) + ' · ' + now.station.km + ' km';
    return MODEL_NAME[now.model] || T2('Local model');
  };

  async function feed(id, opt) {
    const labels = {};
    LABELS.forEach(l => (labels[l] = T(l)));
    const lat = parseFloat(opt.lat),
      lon = parseFloat(opt.lon);
    if (!isFinite(lat) || !isFinite(lon)) return { empty: true, labels };
    const r = await m.get(lat, lon, opt.unit, opt.station === 'off' ? 0 : parseInt(opt.station, 10) || 0);
    if (r.error) return { error: T(r.error), labels };
    return {
      labels,
      unit: r.unit,
      at: r.at,
      city: String(opt.place || '').slice(0, 60),
      now: r.now
        ? { temp: r.now.temp, icon: r.now.icon, text: T(r.now.word), day: r.now.day, src: r.now.src, from: source(r.now, T) }
        : null,
      days: r.days.map(d => {
        const k = meteo.wmoKind(d.code, true);
        return { date: d.date, icon: k[0], text: T(k[1]), max: d.max, min: d.min, rain: d.rain };
      }),
      credit: T('Weather data: %s').replace('%s', (r.model ? 'ECMWF' : '') + (r.model ? ' · ' : '') + 'Open-Meteo'),
    };
  }
  // the card's one button (settings) is the launcher's own: nothing reaches the add-on
  function action() {
    return { error: 'no such action' };
  }
  // the city search of the launcher's settings panel: {places: [{name, area, lat, lon}]}
  async function places(q, lng) {
    const n = String(q || '')
      .trim()
      .slice(0, 80);
    if (n.length < 2) return { places: [] };
    try {
      const r = await ctx.fetch.read(
        GEO + '?count=6&format=json&name=' + encodeURIComponent(n) + '&language=' + encodeURIComponent(lng || 'en'),
        {
          headers: { 'User-Agent': 'cleanyourtv-meteoclock' },
          maxBytes: 128 * 1024,
          totalMs: 15000,
          allowHttp: () => !!process.env.CYTV_GEO_URL,
        }
      );
      const j = JSON.parse(r.body.toString('utf8'));
      const ok = (v, lo, hi) => typeof v === 'number' && isFinite(v) && v >= lo && v <= hi;
      return {
        places: (j.results || [])
          .filter(p => ok(p.latitude, -90, 90) && ok(p.longitude, -180, 180))
          .map(p => ({
            name: String(p.name || '').slice(0, 60),
            area: [p.admin1, p.country].filter(Boolean).join(', ').slice(0, 80),
            lat: Math.round(p.latitude * 100) / 100,
            lon: Math.round(p.longitude * 100) / 100,
          })),
      };
    } catch (e) {
      return { error: 'City search is not available now.' };
    }
  }
  return { cards: { feed, action, places }, handle: (q, r) => r.end('{}') };
}

module.exports = { create, OWN };

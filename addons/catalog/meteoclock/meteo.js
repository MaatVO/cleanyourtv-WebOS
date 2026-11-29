// The data of the clock and weather card (the meteoclock add-on). Two parts, asked and kept apart, both from ECMWF's IFS HRES (9 km), the
// European Centre's own high resolution model, through Open-Meteo (free, no key); its 0.25 degree open data run when the first gives
// nothing, and Open-Meteo's best local model for the place after that:
//   now:      the weather at this moment, asked at most every 10 minutes. Optionally (the card's Station option, off by default) a weather
//             station that reports within a distance replaces the temperature and the sky: METAR, the official reports of airports and air
//             bases, from the Aviation Weather Center of NOAA (free, no key).
//   forecast: the next three days, asked at most every hour (the model runs every 6 hours).
// The last answers are kept in meteo.json, so Home shows them at once and while the internet is away. Only the coordinates of the chosen
// place (and a box around them, for the stations) leave the TV.
//   create({path, fetch}) -> { get(lat, lon, unit, km) -> {now, days, model, at} | {error} }
// Node 8 (webOS 5 and 6): no ?. or ??, no Promise.finally.
const fs = require('fs');
const OM = process.env.CYTV_METEO_OM_URL || 'https://api.open-meteo.com/v1/forecast',
  METAR = process.env.CYTV_METEO_METAR_URL || 'https://aviationweather.gov/api/data/metar',
  MODELS = ['ecmwf_ifs', 'ecmwf_ifs025'],
  NOW_MODELS = MODELS.concat(['']), // '': Open-Meteo's best local model
  FC_EVERY = 60 * 60 * 1000,
  NOW_EVERY = 10 * 60 * 1000,
  OBS_MAX = 2 * 3600 * 1000, // a station report older than this is not "now"
  OLD = 24 * 3600 * 1000; // a kept answer older than a day is not shown

const num = (v, lo, hi) => typeof v === 'number' && isFinite(v) && v >= lo && v <= hi;
const r2 = n => Math.round(n * 100) / 100;
const f3 = n => (Math.round(n * 1000) / 1000).toFixed(3);
const whole = v => (typeof v === 'number' && isFinite(v) ? Math.round(v) : null);
const toF = c => (c * 9) / 5 + 32;

function read(fetch, url) {
  return fetch
    .read(url, {
      headers: { 'User-Agent': 'cleanyourtv-meteoclock', Accept: 'application/json' },
      maxBytes: 256 * 1024,
      totalMs: 15000,
      allowHttp: () => !!(process.env.CYTV_METEO_OM_URL || process.env.CYTV_METEO_METAR_URL),
    })
    .then(r => {
      const s = r.body.toString('utf8').trim();
      return s ? JSON.parse(s) : null; // the station service answers nothing (204) when no station is in the box
    });
}

// kilometres between two points (haversine)
function km(lat1, lon1, lat2, lon2) {
  const R = 6371,
    rad = Math.PI / 180,
    a =
      Math.pow(Math.sin(((lat2 - lat1) * rad) / 2), 2) +
      Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.pow(Math.sin(((lon2 - lon1) * rad) / 2), 2);
  return 2 * R * Math.asin(Math.sqrt(a));
}

// WMO weather codes (Open-Meteo): an icon and a word (English, translated by the service)
function wmoKind(code, day) {
  const n = day === false;
  if (code === 0) return [n ? 'moon' : 'sun', 'Clear sky'];
  if (code <= 2) return [n ? 'partn' : 'part', 'Partly cloudy'];
  if (code === 3) return ['cloud', 'Cloudy'];
  if (code === 45 || code === 48) return ['fog', 'Fog'];
  if (code >= 51 && code <= 57) return ['rain', 'Drizzle'];
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return ['rain', 'Rain'];
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return ['snow', 'Snow'];
  if (code >= 95) return ['storm', 'Thunderstorm'];
  return ['cloud', 'Cloudy'];
}

// A METAR report as an icon and a word: the weather it reports first (wxString: TS, SN, RA, DZ, FG, BR...), else the most cloud of its
// layers (cover and clouds: SKC/CLR/CAVOK none, FEW/SCT some, BKN/OVC most or all of the sky).
const COVER = { SKC: 0, CLR: 0, NSC: 0, NCD: 0, CAVOK: 0, FEW: 1, SCT: 1, BKN: 2, OVC: 3, OVX: 3 };
function metarKind(m, day) {
  const wx = String((m && m.wxString) || ''),
    n = day === false;
  if (/TS/.test(wx)) return ['storm', 'Thunderstorm'];
  if (/SN|SG|PL|GR|GS/.test(wx)) return ['snow', 'Snow'];
  if (/RA|SH|UP/.test(wx)) return ['rain', 'Rain'];
  if (/DZ/.test(wx)) return ['rain', 'Drizzle'];
  if (/FG/.test(wx)) return ['fog', 'Fog'];
  let c = COVER[String((m && m.cover) || '').toUpperCase()];
  if (c === undefined) c = -1;
  ((m && m.clouds) || []).forEach(l => {
    const v = COVER[String((l && l.cover) || '').toUpperCase()];
    if (v !== undefined && v > c) c = v;
  });
  if (/BR|HZ|FU/.test(wx) && c < 2) return ['fog', 'Mist'];
  if (c === 0) return [n ? 'moon' : 'sun', 'Clear sky'];
  if (c === 1) return [n ? 'partn' : 'part', 'Partly cloudy'];
  if (c >= 2) return ['cloud', 'Cloudy'];
  return null; // the report says nothing of the sky: the model's icon is used
}

// "Rome/Fiumicino Arpt, RM, IT" -> "Rome Fiumicino"
function stationName(s) {
  return (
    String(s || '')
      .split(',')[0]
      .replace(/\s+(Arpt|Airport|AB|AFB|Intl|Heliport)\b\.?/gi, '')
      .replace(/\s*\/\s*/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 40) || 'Station'
  );
}

// the nearest station that reported in the last two hours, within maxKm: {id, name, km, tempC, at, m} or null
function nearest(list, lat, lon, maxKm, now) {
  let best = null;
  (Array.isArray(list) ? list : []).forEach(m => {
    if (!m || !num(m.temp, -90, 70) || !num(m.lat, -90, 90) || !num(m.lon, -180, 180)) return;
    const at = num(m.obsTime, 0, 1e11) ? m.obsTime * 1000 : Date.parse(m.reportTime || '');
    if (!(now - at <= OBS_MAX)) return;
    const d = km(lat, lon, m.lat, m.lon);
    if (d > maxKm || (best && best.km <= d)) return;
    best = { id: String(m.icaoId || '').slice(0, 8), name: stationName(m.name), km: d, tempC: m.temp, at, m };
  });
  return best;
}

function create(opts) {
  const file = opts.path,
    fetch = opts.fetch;
  let cache = {};
  try {
    cache = JSON.parse(fs.readFileSync(file, 'utf8')) || {};
  } catch (_) {}
  const busy = {};
  const keep = () => {
    try {
      for (const k of Object.keys(cache)) if (!cache[k] || Date.now() - (cache[k].at || 0) > OLD) delete cache[k];
      fs.writeFileSync(file + '.tmp', JSON.stringify(cache));
      fs.renameSync(file + '.tmp', file);
    } catch (_) {}
  };
  // one request at a time for each key; the kept answer when it fails
  function once(key, fn) {
    if (!busy[key])
      busy[key] = fn().then(
        v => {
          delete busy[key];
          return v;
        },
        e => {
          delete busy[key];
          throw e;
        }
      );
    return busy[key];
  }

  // the next three days (not today) from ECMWF, in the unit asked
  async function forecast(lat, lon, unit) {
    let last = null;
    for (const model of MODELS) {
      try {
        const j = await read(
          fetch,
          OM +
            '?latitude=' +
            lat +
            '&longitude=' +
            lon +
            '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum&timezone=auto&forecast_days=4&models=' +
            model +
            (unit === 'f' ? '&temperature_unit=fahrenheit&precipitation_unit=inch' : '')
        );
        const d = (j && j.daily) || {},
          at = (a, i) => (Array.isArray(a) ? a[i] : undefined);
        const days = (d.time || []).slice(1, 4).map((t, k) => {
          const i = k + 1,
            code = at(d.weather_code, i);
          return {
            date: String(t).slice(0, 10),
            code: typeof code === 'number' ? code : null,
            max: whole(at(d.temperature_2m_max, i)),
            min: whole(at(d.temperature_2m_min, i)),
            rain: typeof at(d.precipitation_sum, i) === 'number' ? Math.round(at(d.precipitation_sum, i) * 10) / 10 : null,
          };
        });
        if (days.length === 3 && days.every(x => x.max !== null && x.min !== null && x.code !== null))
          return { at: Date.now(), model, days };
        last = new Error('no forecast from ' + model);
      } catch (e) {
        last = e;
      }
    }
    throw last || new Error('no forecast');
  }

  // the model's weather now: ECMWF, then the fallbacks; {c, model} or null
  async function modelNow(lat, lon) {
    for (const model of NOW_MODELS) {
      try {
        const j = await read(
          fetch,
          OM +
            '?latitude=' +
            lat +
            '&longitude=' +
            lon +
            '&current=temperature_2m,weather_code,is_day&timezone=auto' +
            (model ? '&models=' + model : '')
        );
        const c = j && j.current;
        if (c && typeof c.temperature_2m === 'number' && typeof c.weather_code === 'number') return { c, model: model || 'best_match' };
      } catch (_) {}
    }
    return null;
  }
  // the weather now: the model's (always, for day or night and as the fallback), a station's over it when the card asks for one
  async function current(lat, lon, unit, maxKm) {
    const box = maxKm > 0 ? [maxKm / 111, maxKm / (111 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)))] : null;
    const both = await Promise.all([
      modelNow(lat, lon),
      box
        ? read(fetch, METAR + '?format=json&bbox=' + [f3(lat - box[0]), f3(lon - box[1]), f3(lat + box[0]), f3(lon + box[1])].join(',')).then(
            l => l,
            () => null
          )
        : Promise.resolve(null),
    ]);
    const mn = both[0],
      c = mn ? mn.c : null,
      day = c ? c.is_day !== 0 : true,
      st = box ? nearest(both[1], lat, lon, maxKm, Date.now()) : null;
    if (st) {
      const k = metarKind(st.m, day) || (c ? wmoKind(c.weather_code | 0, day) : ['cloud', 'Cloudy']);
      return {
        at: Date.now(),
        src: 'station',
        model: mn ? mn.model : '',
        temp: Math.round(unit === 'f' ? toF(st.tempC) : st.tempC),
        icon: k[0],
        word: k[1],
        day,
        station: { id: st.id, name: st.name, km: Math.round(st.km), at: st.at },
      };
    }
    if (!c || typeof c.temperature_2m !== 'number') throw new Error('no weather for this place');
    const k = wmoKind(c.weather_code | 0, day);
    return {
      at: Date.now(),
      src: 'model',
      model: mn.model,
      temp: Math.round(unit === 'f' ? toF(c.temperature_2m) : c.temperature_2m),
      icon: k[0],
      word: k[1],
      day,
      station: null,
    };
  }

  // a kept part when it is recent enough, else a new one (the kept one, up to a day old, if that fails)
  async function part(key, every, fn) {
    const had = cache[key];
    if (had && Date.now() - had.at < every) return had;
    try {
      const v = await once(key, fn);
      cache[key] = v;
      keep();
      return v;
    } catch (e) {
      if (had && Date.now() - had.at < OLD) return had;
      throw e;
    }
  }

  async function get(lat, lon, unit, maxKm) {
    if (!num(lat, -90, 90) || !num(lon, -180, 180)) return { error: 'no place chosen' };
    unit = unit === 'f' ? 'f' : 'c';
    maxKm = num(maxKm, 0, 200) ? Math.round(maxKm) : 0;
    const la = r2(lat),
      lo = r2(lon),
      at = la + ',' + lo + ',' + unit;
    const res = await Promise.all([
      part('now:' + at + ',' + maxKm, NOW_EVERY, () => current(la, lo, unit, maxKm)).then(
        v => v,
        e => ({ error: String(e.message || e) })
      ),
      part('fc:' + at, FC_EVERY, () => forecast(la, lo, unit)).then(
        v => v,
        e => ({ error: String(e.message || e) })
      ),
    ]);
    const now = res[0],
      fc = res[1];
    if (now.error && fc.error) return { error: now.error };
    return {
      at: Math.min(now.at || Date.now(), fc.at || Date.now()),
      unit,
      now: now.error ? null : now,
      days: fc.error ? [] : fc.days,
      model: fc.error ? '' : fc.model,
    };
  }
  return { get };
}

module.exports = { create, km, metarKind, wmoKind, nearest, stationName };

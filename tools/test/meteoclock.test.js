// The meteoclock add-on (addons/catalog/meteoclock): the Clock and weather card's data from stand-ins for Open-Meteo and the METAR service:
// now and the next three days from ECMWF (the 0.25 degree run, then the best local model, when a model gives nothing), a station only when
// the card asks for one and only within its distance and two hours, the sky of a METAR report, the answers kept, and the words in Italian
// from the add-on's own list on a service that does not have them.
const path = require('path');
const { root, ok, serve, req, run, tmp } = require('./lib');

run(async () => {
  const nc = req('netcompat');
  const dir = path.join(root, 'addons', 'catalog', 'meteoclock');
  const meteo = require(path.join(dir, 'meteo.js'));

  // ---- the sky of a METAR report ----
  ok(meteo.metarKind({ wxString: '-TSRA', cover: 'OVC' }, true)[0] === 'storm', 'METAR: a thunderstorm wins over rain and cloud');
  ok(meteo.metarKind({ wxString: '-RA', cover: 'BKN' }, true)[1] === 'Rain', 'METAR: rain');
  ok(meteo.metarKind({ wxString: 'DZ' }, true)[1] === 'Drizzle', 'METAR: drizzle');
  ok(meteo.metarKind({ wxString: 'FG' }, true)[0] === 'fog', 'METAR: fog');
  ok(meteo.metarKind({ wxString: 'BR', cover: 'FEW' }, true)[1] === 'Mist', 'METAR: mist under a clear sky');
  ok(meteo.metarKind({ cover: 'CAVOK' }, false)[0] === 'moon', 'METAR: CAVOK at night is a clear night');
  ok(meteo.metarKind({ cover: 'SCT', clouds: [{ cover: 'OVC' }] }, true)[0] === 'cloud', 'METAR: the most cloud of the layers counts');
  ok(meteo.metarKind({ cover: 'FEW' }, false)[0] === 'partn', 'METAR: a few clouds at night');
  ok(meteo.metarKind({}, true) === null, 'METAR: a report that says nothing of the sky leaves it to the model');
  ok(meteo.stationName('Rome/Fiumicino Arpt, RM, IT') === 'Rome Fiumicino', 'a station name without the airport words');
  ok(meteo.wmoKind(45, true)[1] === 'Fog' && meteo.wmoKind(2, false)[0] === 'partn', 'WMO codes: fog, a partly cloudy night');

  // ---- the nearest station ----
  const now = Date.now(),
    s = (id, lat, lon, ago, temp) => ({ icaoId: id, name: id + ' Arpt, X', lat, lon, temp, obsTime: Math.floor((now - ago) / 1000) });
  const list = [s('FAR', 42.25, 12.62, 0, 8), s('OLD', 41.9, 12.52, 3 * 3600 * 1000, 5), s('NEAR', 41.98, 12.5, 600000, 9), s('BAD', 41.89, 12.5, 0)];
  ok(meteo.nearest(list, 41.9, 12.5, 50, now).id === 'NEAR', 'the nearest station that reported in the last two hours, with a temperature');
  ok(meteo.nearest(list, 41.9, 12.5, 5, now) === null, 'no station within the distance: none');
  ok(Math.abs(meteo.km(41.9, 12.5, 42.25, 12.62) - 40.2) < 1, 'distances in kilometres');

  // ---- stand-ins for Open-Meteo and the METAR service ----
  const asked = { om: [], metar: 0 };
  let ifsEmpty = true,
    omDown = false,
    stations = [];
  const dates = ['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02'];
  const om = await serve((q, r) => {
    asked.om.push(q.url);
    if (omDown) {
      r.writeHead(500);
      return r.end('{}');
    }
    const model = (/models=([\w]+)/.exec(q.url) || [])[1] || '';
    r.writeHead(200, { 'content-type': 'application/json' });
    if (/current=/.test(q.url))
      return r.end(JSON.stringify({ current: { temperature_2m: model === 'ecmwf_ifs' ? 8.6 : 11, weather_code: 3, is_day: 1 } }));
    const empty = model === 'ecmwf_ifs' && ifsEmpty;
    r.end(
      JSON.stringify({
        daily: {
          time: dates,
          weather_code: dates.map(() => (empty ? null : 61)),
          temperature_2m_max: dates.map((_, i) => (empty ? null : 7.4 + i)),
          temperature_2m_min: dates.map((_, i) => (empty ? null : 1.6 - i)),
          precipitation_sum: dates.map(() => 3.24),
        },
      })
    );
  });
  const mt = await serve((q, r) => {
    asked.metar++;
    if (!stations.length) {
      r.writeHead(204);
      return r.end();
    }
    r.writeHead(200, { 'content-type': 'application/json' });
    r.end(JSON.stringify(stations));
  });
  process.env.CYTV_METEO_OM_URL = om.url;
  process.env.CYTV_METEO_METAR_URL = mt.url;
  process.env.CYTV_GEO_URL = om.url + '/geo';
  // the module reads the addresses when it is loaded: load it again with the stand-ins
  for (const f of ['meteo.js', 'service.js']) delete require.cache[require.resolve(path.join(dir, f))];

  let lang = 'it';
  const ctx = {
    id: 'meteoclock',
    dir,
    dataDir: path.join(tmp, 'addon-data', 'meteoclock'),
    log: () => {},
    fetch: req('fetch'),
    util: { lanIp: () => '127.0.0.1', randomInt: nc.randomInt, mkdirp: nc.mkdirp, i18n: req('i18n') },
    env: { lang: () => lang, wallpaperSize: () => '4k' },
    settings: { get: () => ({}), set: () => {} },
  };
  const svc = require(path.join(dir, 'service.js')).create(ctx);
  const opt = { place: 'Somewhere', lat: '41.9', lon: '12.5', unit: 'c', station: 'off' };

  let d = await svc.cards.feed('meteoclock', {});
  ok(d.empty === true && d.labels['Choose a city'] === 'Scegli una città', 'no city: the card is told so, in Italian, and asks nobody');
  ok(asked.om.length === 0 && asked.metar === 0, 'no city: no request');

  d = await svc.cards.feed('meteoclock', opt);
  ok(d.now && d.now.temp === 9 && d.now.src === 'model' && d.now.from === 'ECMWF IFS 9 km', 'now: from ECMWF IFS HRES, rounded');
  ok(d.now.text === 'Nuvoloso', 'now: the sky in Italian');
  ok(asked.om.some(u => /current=/.test(u) && /models=ecmwf_ifs(&|$)/.test(u)), 'now: ECMWF is asked for by name');
  ok(asked.metar === 0, 'the station option off: no station is asked');
  ok(
    d.days.length === 3 && d.days[0].date === '2026-11-30' && d.days[0].max === 8 && d.days[2].min === -1 && asked.om.some(u => /daily=/.test(u) && /models=ecmwf_ifs025/.test(u)),
    'the next three days, not today, from the 0.25 degree run when HRES gives nothing'
  );
  ok(d.days[0].icon === 'rain' && d.days[0].text === 'Pioggia' && d.days[0].rain === 3.2, 'a day: its sky, in Italian, and its rain');
  ok(/ECMWF · Open-Meteo/.test(d.credit) && /^Dati meteo/.test(d.credit), 'the credit names ECMWF and Open-Meteo');

  const n = asked.om.length;
  await svc.cards.feed('meteoclock', opt);
  ok(asked.om.length === n, 'asked again within ten minutes: the kept answer, no request');

  // a station within the distance the card allows
  stations = [s('LIRF', 41.8, 12.24, 600000, 6)];
  stations[0].name = 'Rome/Fiumicino Arpt, RM, IT';
  stations[0].cover = 'CAVOK';
  d = await svc.cards.feed('meteoclock', Object.assign({}, opt, { station: '50' }));
  ok(
    d.now.src === 'station' && d.now.temp === 6 && d.now.icon === 'sun' && d.now.from === 'Stazione Rome Fiumicino · 24 km',
    'station within 50 km: its temperature and sky, named in Italian with the distance'
  );
  d = await svc.cards.feed('meteoclock', Object.assign({}, opt, { station: '20' }));
  ok(d.now.src === 'model' && d.now.temp === 9, 'the same station past 20 km: the model');
  d = await svc.cards.feed('meteoclock', Object.assign({}, opt, { station: '50', unit: 'f', lat: '41.85' }));
  ok(d.now.src === 'station' && d.now.temp === 43, 'a station in Fahrenheit is converted from Celsius');

  // everything down: the kept answers, for a day
  omDown = true;
  stations = [];
  const svc2 = require(path.join(dir, 'service.js')).create(ctx);
  d = await svc2.cards.feed('meteoclock', opt);
  ok(d.now && d.now.temp === 9 && d.days.length === 3, 'the services down: the answers kept in meteo.json');
  d = await svc2.cards.feed('meteoclock', Object.assign({}, opt, { lat: '10', lon: '10' }));
  ok(!!d.error, 'the services down and nothing kept for the place: an error');

  // the words the add-on brings itself are only used where the service has none
  lang = 'en';
  ok((await svc.cards.feed('meteoclock', {})).labels['Choose a city'] === 'Choose a city', 'in English the words stay English');

  om.server.close();
  mt.server.close();
});

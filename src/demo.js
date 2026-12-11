'use strict';
// DEMO MODE: clearly labelled simulated data in a separate database (data/demo.sqlite).
const { pointAt } = require('./geo');

function startDemo(svc) {
  const route = svc.route;
  if (!route) { console.warn('[demo] no route'); return; }
  const speed = 1.45; // m/s incl. small rests
  let e = svc.expedition();
  if (!e.started_at) {
    const start = Date.now() - 5 * 3600 * 1000;
    svc.db.prepare("UPDATE expeditions SET status = 'in_progress', started_at = ?, status_changed_at = ?, name = ? WHERE id = 1").run(start, start, '[DEMO] HK62 — Hong Kong Island in One Day');
    svc.addJournal({ type: 'start', title: '[DEMO] The expedition begins', description: 'Simulated data for testing. Not a real expedition.', ts: start });
    svc.addJournal({ type: 'sunrise', title: '[DEMO] Sunrise at the Southern Coast', ts: start + 2.8 * 3600e3 });
    svc.addJournal({ type: 'breakfast', title: '[DEMO] Breakfast in Stanley', description: 'Тестовая заметка на русском. 測試中文筆記。', ts: start + 3.2 * 3600e3 });
    e = svc.expedition();
  }
  const t0 = e.started_at;
  const noise = () => (Math.random() - 0.5) * 0.00012;
  const add = (t) => {
    const m = Math.min(route.total, (t - t0) / 1000 * speed);
    const p = pointAt(route, m);
    svc.insertPoint({ source: 'demo', lat: p.lat + noise(), lon: p.lon + noise(), tst: Math.round(t), acc: 8 + Math.random() * 20, batt: Math.max(5, Math.round(100 - (t - t0) / 3600e3 * 4)), vel: 5 });
  };
  const last = svc.db.prepare("SELECT MAX(tst) t FROM gps_points WHERE source = 'demo'").get().t || t0;
  for (let t = last + 30000; t <= Date.now(); t += 30000) add(t);
  setInterval(() => add(Date.now()), 20000).unref();
  console.log('[demo] simulated walker running');
}

module.exports = { startDemo };

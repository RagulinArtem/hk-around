'use strict';
// Post-hoc analytics + achievements, derived only from stored data (so it can always be recomputed).
// Public variant: aggregates only (no coordinates), from delayed data. Admin variant adds positions.
const { haversine } = require('./geo');

const HKT = 8 * 3600e3;
const hkHour = (t) => new Date(t + HKT).getUTCHours();
const hkMin = (t) => new Date(t + HKT).getUTCMinutes();

// same filters as the progress engine (accuracy, jumps, jitter, gaps)
function walkTrack(points) {
  const out = []; let prev = null, dist = 0;
  for (const p of points) {
    if (p.acc != null && p.acc > 60) continue;
    if (!prev) { prev = p; out.push({ tst: p.tst, lat: p.lat, lon: p.lon, alt: p.alt, batt: p.batt, m: 0 }); continue; }
    const dt = (p.tst - prev.tst) / 1000; if (dt <= 0) continue;
    const d = haversine(prev.lat, prev.lon, p.lat, p.lon);
    if (dt <= 900 && d / dt > 4 && d > 50) continue;
    if (d < 10) continue;
    if (dt <= 900) dist += d;
    out.push({ tst: p.tst, lat: p.lat, lon: p.lon, alt: p.alt, batt: p.batt, m: dist });
    prev = p;
  }
  return out;
}

function mAt(track, t) {
  if (!track.length || t <= track[0].tst) return 0;
  let lo = 0, hi = track.length - 1;
  if (t >= track[hi].tst) return track[hi].m;
  while (lo < hi - 1) { const mid = (lo + hi) >> 1; if (track[mid].tst <= t) lo = mid; else hi = mid; }
  const a = track[lo], b = track[hi];
  return a.m + (b.m - a.m) * ((t - a.tst) / Math.max(1, b.tst - a.tst));
}
function posAt(track, t) {
  let best = null;
  for (const p of track) { if (p.tst <= t) best = p; else break; }
  return best;
}

const ACH = [
  // id, emoji, en, ru, zh
  ['first-step', '👣', 'First steps', 'Первые шаги', '第一步'],
  ['night-walker', '🌙', 'Night walker: 3 km before 06:00', 'Ночной ходок: 3 км до 06:00', '夜行者：06:00 前行 3 公里'],
  ['sunrise', '🌅', 'Walking at sunrise', 'Встретил рассвет в пути', '日出時仍在路上'],
  ['km10', '🔟', '10 km', '10 км', '10 公里'],
  ['half', '🏅', 'Half marathon (21.1 km)', 'Полумарафон (21,1 км)', '半馬（21.1 公里）'],
  ['km30', '💪', '30 km', '30 км', '30 公里'],
  ['marathon', '🏆', 'Marathon distance (42.2 km)', 'Марафонская дистанция (42,2 км)', '全馬距離（42.2 公里）'],
  ['km50', '🚀', '50 km', '50 км', '50 公里'],
  ['fast-km', '⚡', 'A kilometre under 9 minutes', 'Километр быстрее 9 минут', '一公里少於 9 分鐘'],
  ['steady', '🐢', '4 hours of moving time', '4 часа в движении', '移動 4 小時'],
  ['dragon', '🐉', "Conquered Dragon's Back", 'Покорил Драконий хребет', '征服龍脊'],
  ['halfway', '🌊', 'Big Wave Bay: halfway reset', 'Big Wave Bay: половина пути', '大浪灣：半程'],
  ['harbour', '🌃', 'Back to the harbour', 'Вернулся к гавани', '回到維港'],
  ['night-owl', '🦉', 'Still walking after 22:00', 'Всё ещё в пути после 22:00', '22:00 後仍在路上'],
  ['first-photo', '📸', 'First photo from the trail', 'Первое фото с тропы', '第一張沿途相片'],
  ['dim-sum', '🥟', 'Food stop logged', 'Отметил перекус', '補給站'],
  ['cheers-100', '👏', '100 cheers from viewers', '100 подбадриваний от зрителей', '收到 100 次打氣'],
  ['cheers-1000', '🔥', '1,000 cheers from viewers', '1000 подбадриваний', '收到 1000 次打氣'],
  ['finish', '🎆', 'The whole island!', 'Весь остров!', '行完成個港島！'],
];

function analyze({ points, expedition, checkpoints = [], journal = [], cheers = 0, messages = 0, isPublic = true, nowRef = Date.now() }) {
  const e = expedition || {};
  const track = walkTrack(points);
  const start = e.started_at || (track[0] && track[0].tst) || null;
  const end = Math.min(e.finished_at || Infinity, nowRef, track.length ? track[track.length - 1].tst : nowRef);
  const total = track.length ? track[track.length - 1].m : 0;
  const unlocked = new Map();
  const unlock = (id, tst) => { if (tst && !unlocked.has(id)) unlocked.set(id, tst); };

  // km splits
  const splits = []; let lastKmT = start, k = 1;
  for (const p of track) {
    while (p.m >= k * 1000) { const dur = (p.tst - lastKmT) / 60000; splits.push({ km: k, at: p.tst, min: +dur.toFixed(1) }); lastKmT = p.tst; k++; }
  }
  // moving time
  let moving = 0;
  for (let i = 1; i < track.length; i++) { const dt = (track[i].tst - track[i - 1].tst) / 1000; const d = track[i].m - track[i - 1].m; if (dt <= 300 && d / dt >= 0.3) moving += dt; }

  // hourly (HKT)
  const hourly = [];
  if (start) for (let h = Math.floor((start + HKT) / 3600e3) * 3600e3 - HKT; h < end; h += 3600e3) {
    const a = Math.max(h, start), b = Math.min(h + 3600e3, end);
    hourly.push({ hour: `${String(hkHour(h)).padStart(2, '0')}:00`, from: h, km: +((mAt(track, b) - mAt(track, a)) / 1000).toFixed(2) });
  }
  // per-minute timeline (admin: with positions)
  const minutes = [];
  if (start && track.length) for (let t = Math.ceil(start / 60000) * 60000; t <= end; t += 60000) {
    const row = { t, km: +(mAt(track, t) / 1000).toFixed(3), speed_kmh: +((mAt(track, t) - mAt(track, t - 300000)) / 1000 * 12).toFixed(2) };
    if (!isPublic) { const p = posAt(track, t); if (p) { row.lat = p.lat; row.lon = p.lon; row.batt = p.batt ?? null; } }
    minutes.push(row);
  }

  // achievements
  if (track[0]) unlock('first-step', track.find((p) => p.m > 50)?.tst);
  const at = (m) => (track.find((p) => p.m >= m) || {}).tst;
  unlock('km10', at(10000)); unlock('half', at(21097)); unlock('km30', at(30000)); unlock('marathon', at(42195)); unlock('km50', at(50000));
  const night = track.find((p) => p.m >= 3000 && hkHour(p.tst) < 6 && hkHour(p.tst) >= 0 && p.tst - start < 12 * 3600e3);
  if (night) unlock('night-walker', night.tst);
  const sunrise = track.find((p) => hkHour(p.tst) === 6 && hkMin(p.tst) >= 38 && hkMin(p.tst) <= 59);
  if (sunrise) unlock('sunrise', sunrise.tst);
  const owl = track.find((p) => hkHour(p.tst) >= 22 && p.tst - start > 6 * 3600e3);
  if (owl) unlock('night-owl', owl.tst);
  const fast = splits.find((s) => s.min > 0 && s.min < 9);
  if (fast) unlock('fast-km', fast.at);
  if (moving >= 4 * 3600) { let acc = 0; for (let i = 1; i < track.length; i++) { const dt = (track[i].tst - track[i - 1].tst) / 1000; const d = track[i].m - track[i - 1].m; if (dt <= 300 && d / dt >= 0.3) acc += dt; if (acc >= 4 * 3600) { unlock('steady', track[i].tst); break; } } }
  const cp = (seq) => checkpoints.find((c) => c.seq === seq && c.status === 'reached' && c.at);
  if (cp(4)) unlock('dragon', cp(4).at);
  if (cp(5)) unlock('halfway', cp(5).at);
  if (cp(7)) unlock('harbour', cp(7).at);
  const photo = journal.filter((j) => j.photo).sort((a, b) => a.ts - b.ts)[0];
  if (photo) unlock('first-photo', photo.ts);
  const food = journal.filter((j) => ['breakfast', 'lunch', 'dinner'].includes(j.type)).sort((a, b) => a.ts - b.ts)[0];
  if (food) unlock('dim-sum', food.ts);
  if (cheers >= 100) unlock('cheers-100', start ? Math.min(end, nowRef) : null);
  if (cheers >= 1000) unlock('cheers-1000', start ? Math.min(end, nowRef) : null);
  if (e.finished_at) unlock('finish', e.finished_at);

  const achievements = ACH.map(([id, emoji, en, ru, zh]) => ({ id, emoji, title: { en, ru, zh }, at: unlocked.get(id) || null }));
  const fastest = splits.filter((s) => s.min > 0).sort((a, b) => a.min - b.min)[0] || null;
  const alts = track.map((p) => p.alt).filter((a) => typeof a === 'number' && a > -50 && a < 1000);
  return {
    started_at: start, finished_at: e.finished_at || null, until: end,
    totals: { km: +(total / 1000).toFixed(2), moving_min: Math.round(moving / 60), elapsed_min: start ? Math.round((end - start) / 60000) : 0, avg_kmh: moving ? +((total / 1000) / (moving / 3600)).toFixed(2) : null, points: points.length, max_alt: alts.length ? Math.round(Math.max(...alts)) : null, cheers, messages, journal: journal.length },
    fastest_km: fastest, splits, hourly, minutes,
    stages: checkpoints.map((c) => ({ seq: c.seq, name: c.name, title: c.stage_title, status: c.status, at: c.at, target: c.target_time })),
    achievements,
  };
}

module.exports = { analyze, ACH };

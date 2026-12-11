'use strict';
// Progress engine: actual distance, route progress (map-matching with sequence), checkpoints, milestones, ETA.
const { haversine, matchOnRoute, pointAt } = require('./geo');

const DEFAULTS = {
  maxAccForDistance: 60,   // m; worse fixes are ignored for distance
  maxAccForMatch: 100,     // m
  maxSpeed: 4.0,           // m/s (~14 km/h) — faster implies GPS jump or transport
  gapSec: 15 * 60,         // don't connect points separated by > 15 min
  minStep: 10,             // m; jitter filter
  matchDist: 120,          // m; max distance from GPX line to count as "on route"
  walkSpeedMax: 3.0,       // m/s; route advance faster than this is counted as skipped, not walked
  cpReachM: 150,           // m before checkpoint route position that counts as reached
  milestonesKm: [10, 20, 30, 40, 50, 60],
};

function routeIndexForM(route, m) {
  const cum = route.cum;
  let lo = 0, hi = cum.length - 1;
  while (lo < hi - 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= m) lo = mid; else hi = mid; }
  return lo;
}

/**
 * @param {object} p
 *  route: prepared route {points, cum, total, elevation}
 *  points: GPS points sorted by tst (already window-filtered)
 *  checkpoints: rows sorted by seq
 *  startedAt, endAt (ms): session bounds; nowRef: reference "now" for ETA/elapsed
 */
function computeProgress({ route, points, checkpoints = [], startedAt, nowRef, manualCutoff = Infinity, opts = {} }) {
  const o = { ...DEFAULTS, ...opts };
  const res = {
    distanceM: 0, movingSec: 0, gaps: 0, rejected: 0,
    routePosM: 0, routeCoveredM: 0, routeSkippedM: 0, onRoute: null, offRouteM: null,
    milestones: [], samples: [], segments: [], last: null, checkpoints: [], eta: null, elevGainSoFar: null,
  };
  if (!route) return res;

  // ---- actual distance + display segments
  let prev = null, jumpRun = 0, seg = [];
  for (const p of points) {
    if (p.acc != null && p.acc > o.maxAccForDistance) { res.rejected++; continue; }
    if (!prev) { prev = p; seg.push(p); continue; }
    const dt = (p.tst - prev.tst) / 1000;
    if (dt <= 0) continue;
    const d = haversine(prev.lat, prev.lon, p.lat, p.lon);
    if (dt > o.gapSec) { res.gaps++; if (seg.length) res.segments.push(seg); seg = [p]; prev = p; jumpRun = 0; continue; }
    if (d / dt > o.maxSpeed && d > 50) {
      res.rejected++; jumpRun++;
      if (jumpRun >= 3) { if (seg.length) res.segments.push(seg); seg = [p]; prev = p; jumpRun = 0; res.gaps++; }
      continue;
    }
    jumpRun = 0;
    if (d < o.minStep) continue; // jitter: keep anchor
    const before = res.distanceM;
    res.distanceM += d;
    if (dt <= 300 && d / dt >= 0.3) res.movingSec += dt;
    for (const km of o.milestonesKm) {
      if (before < km * 1000 && res.distanceM >= km * 1000) res.milestones.push({ km, tst: p.tst, lat: p.lat, lon: p.lon });
    }
    seg.push(p);
    prev = p;
  }
  if (seg.length) res.segments.push(seg);

  // ---- route progress (sequential map matching; never jumps to the end of the loop)
  let pos = 0, lastT = startedAt || (points[0] && points[0].tst) || 0;
  const samples = [{ t: lastT, m: 0 }];
  for (const p of points) {
    if (p.acc != null && p.acc > o.maxAccForMatch) continue;
    const dt = Math.max(1, (p.tst - lastT) / 1000);
    const maxAdv = 600 + 3.5 * dt;
    const tol = o.matchDist + Math.min(p.acc || 0, 60);
    const mt = matchOnRoute(route, p.lat, p.lon, Math.max(0, pos - 300), Math.min(route.total, pos + maxAdv), tol);
    if (!mt) { res.onRoute = false; res.offRouteM = Math.round(nearestDistApprox(route, p, pos)); continue; }
    res.onRoute = true; res.offRouteM = Math.round(mt.d);
    if (mt.m > pos) {
      const adv = mt.m - pos;
      if (adv <= 300 || adv / dt <= o.walkSpeedMax) res.routeCoveredM += adv; else res.routeSkippedM += adv;
      pos = mt.m;
      lastT = p.tst;
      samples.push({ t: p.tst, m: pos });
    }
  }
  res.routePosM = pos;
  res.samples = samples;

  // ---- last point
  if (points.length) res.last = points[points.length - 1];

  // ---- elevation along route
  if (route.elevation && route.elevation.available && route.elevation.gainAt) {
    res.elevGainSoFar = route.elevation.gainAt[routeIndexForM(route, pos)] || 0;
  }

  // ---- checkpoints
  let currentFound = false;
  for (const cp of checkpoints) {
    let status = 'pending', at = null, how = null;
    if (cp.manual_status && cp.manual_at && cp.manual_at <= manualCutoff) { status = cp.manual_status === 'skipped' ? 'skipped' : 'reached'; at = cp.manual_at; how = cp.manual_status; }
    if (status === 'pending' && cp.route_m != null && pos >= cp.route_m - o.cpReachM && !cp.is_finish) {
      const s = samples.find((x) => x.m >= cp.route_m - o.cpReachM);
      status = 'reached'; at = s ? s.t : null; how = 'auto';
    }
    const out = { id: cp.id, seq: cp.seq, name: cp.name, stage_title: cp.stage_title, stage_route: cp.stage_route, target_time: cp.target_time, planned_km: cp.planned_km, route_m: cp.route_m, lat: cp.lat, lon: cp.lon, is_finish: !!cp.is_finish, status, at, how, current: false };
    if (!currentFound && status === 'pending') { out.current = true; currentFound = true; }
    res.checkpoints.push(out);
  }

  // ---- ETA (route progress rate: blend of last 2h and overall incl. rests)
  const tNow = nowRef;
  const elapsedSec = startedAt ? (tNow - startedAt) / 1000 : 0;
  if (startedAt && elapsedSec > 30 * 60 && pos > 1000) {
    const overall = pos / elapsedSec;
    const tWin = tNow - 2 * 3600 * 1000;
    let base = samples[0];
    for (const s of samples) { if (s.t <= tWin) base = s; else break; }
    const winSec = (tNow - Math.max(base.t, startedAt)) / 1000;
    const recent = winSec > 600 ? (pos - base.m) / winSec : overall;
    const rate = 0.5 * overall + 0.5 * recent;
    const remaining = route.total - pos;
    if (rate > 0.2 && remaining > 0) res.eta = { at: Math.round(tNow + (remaining / rate) * 1000), paceMinPerKm: Math.round((1000 / rate / 60) * 10) / 10 };
  }
  return res;
}

function nearestDistApprox(route, p, pos) {
  // distance to route around current position (±3 km), for "off route by X m"
  let best = Infinity;
  const { points, cum } = route;
  for (let i = 0; i < points.length; i += 2) {
    if (cum[i] < pos - 3000 || cum[i] > pos + 3000) continue;
    const d = haversine(p.lat, p.lon, points[i].lat, points[i].lon);
    if (d < best) best = d;
  }
  return best === Infinity ? 0 : best;
}

/**
 * Snap checkpoints (landmark coordinates) onto the route in order.
 */
function snapCheckpoints(route, cps) {
  let from = 0;
  return cps.map((cp, i) => {
    if (cp.is_finish) { return { ...cp, route_m: route.total, lat: route.points[route.points.length - 1].lat, lon: route.points[route.points.length - 1].lon }; }
    let best = null;
    for (let j = 0; j < route.points.length; j++) {
      if (route.cum[j] < from + 200) continue;
      if (route.cum[j] > route.total - 500) break;
      const d = haversine(cp.lat, cp.lon, route.points[j].lat, route.points[j].lon);
      if (!best || d < best.d) best = { d, j };
    }
    if (!best) return { ...cp, route_m: null };
    from = route.cum[best.j];
    const pt = route.points[best.j];
    return { ...cp, route_m: route.cum[best.j], lat: pt.lat, lon: pt.lon, snap_dist: Math.round(best.d) };
  });
}

module.exports = { computeProgress, snapCheckpoints, pointAt, DEFAULTS };

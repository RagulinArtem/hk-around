'use strict';
// Geometry helpers: Haversine, GPX parsing, route preparation and map-matching.
const { XMLParser, XMLValidator } = require('fast-xml-parser');

const R = 6371000;
const toRad = (d) => (d * Math.PI) / 180;

function haversine(lat1, lon1, lat2, lon2) {
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

function validLatLon(lat, lon) {
  return Number.isFinite(lat) && Number.isFinite(lon) && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180 && !(lat === 0 && lon === 0);
}

/**
 * Parse GPX text safely (no entity expansion, no DTD) into tracks of points.
 * Returns { name, points: [{lat, lon, ele, time}] } using trk/trkseg/trkpt, falling back to rte/rtept.
 */
function parseGpx(xml) {
  if (typeof xml !== 'string' || xml.length < 20) throw new Error('Empty GPX');
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('GPX with DTD/entities is not allowed');
  const valid = XMLValidator.validate(xml);
  if (valid !== true) throw new Error('Invalid XML: ' + (valid.err && valid.err.msg));
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '',
    processEntities: false,
    parseTagValue: false,
    isArray: (name) => ['trk', 'trkseg', 'trkpt', 'rte', 'rtept', 'wpt'].includes(name),
  });
  const doc = parser.parse(xml);
  const gpx = doc.gpx;
  if (!gpx) throw new Error('Not a GPX document');
  const pts = [];
  let name = '';
  const take = (p) => {
    const lat = parseFloat(p.lat);
    const lon = parseFloat(p.lon);
    if (!validLatLon(lat, lon)) return;
    const ele = p.ele !== undefined ? parseFloat(p.ele) : null;
    const time = p.time ? Date.parse(p.time) : null;
    pts.push({ lat, lon, ele: Number.isFinite(ele) ? ele : null, time: Number.isFinite(time) ? time : null });
  };
  for (const trk of gpx.trk || []) {
    if (!name && trk.name) name = String(trk.name);
    for (const seg of trk.trkseg || []) for (const p of seg.trkpt || []) take(p);
  }
  if (!pts.length) for (const rte of gpx.rte || []) { if (!name && rte.name) name = String(rte.name); for (const p of rte.rtept || []) take(p); }
  if (pts.length < 2) throw new Error('GPX contains no track points');
  return { name: name.slice(0, 200), points: pts };
}

// Signed area in a local planar projection (positive => counter-clockwise).
function signedArea(points) {
  const lat0 = points[0].lat, lon0 = points[0].lon;
  const k = Math.cos(toRad(lat0));
  let a = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i], q = points[(i + 1) % points.length];
    const x1 = (p.lon - lon0) * k, y1 = p.lat - lat0, x2 = (q.lon - lon0) * k, y2 = q.lat - lat0;
    a += x1 * y2 - x2 * y1;
  }
  return a / 2;
}

function cumulative(points) {
  const cum = [0];
  for (let i = 1; i < points.length; i++) cum.push(cum[i - 1] + haversine(points[i - 1].lat, points[i - 1].lon, points[i].lat, points[i].lon));
  return cum;
}

function nearestIndex(points, lat, lon) {
  let best = 0, bd = Infinity;
  for (let i = 0; i < points.length; i++) {
    const d = haversine(lat, lon, points[i].lat, points[i].lon);
    if (d < bd) { bd = d; best = i; }
  }
  return { index: best, distance: bd };
}

/**
 * Prepare a closed loop: orient counter-clockwise, rotate to start near (startLat, startLon), close loop.
 */
function prepareRoute(points, { direction = 'ccw', startLat, startLon } = {}) {
  let pts = points.map((p) => ({ lat: p.lat, lon: p.lon, ele: p.ele }));
  // drop consecutive duplicates
  pts = pts.filter((p, i) => i === 0 || p.lat !== pts[i - 1].lat || p.lon !== pts[i - 1].lon);
  const gap = haversine(pts[0].lat, pts[0].lon, pts[pts.length - 1].lat, pts[pts.length - 1].lon);
  const closed = gap < 1000;
  const area = signedArea(pts);
  let reversed = false;
  if (direction === 'ccw' && area < 0) { pts.reverse(); reversed = true; }
  if (direction === 'cw' && area > 0) { pts.reverse(); reversed = true; }
  let rotatedFrom = 0;
  if (closed && Number.isFinite(startLat) && Number.isFinite(startLon)) {
    // remove closing duplicate point if present
    const last = pts[pts.length - 1];
    if (haversine(pts[0].lat, pts[0].lon, last.lat, last.lon) < 5) pts.pop();
    const { index } = nearestIndex(pts, startLat, startLon);
    rotatedFrom = index;
    pts = pts.slice(index).concat(pts.slice(0, index));
    pts.push({ ...pts[0] }); // close the loop explicitly
  }
  const cum = cumulative(pts);
  const total = cum[cum.length - 1];
  return { points: pts, cum, total, closed, reversed, rotatedFrom, originalArea: area, elevation: elevationStats(pts) };
}

function elevationStats(pts) {
  const eles = pts.map((p) => p.ele);
  const have = eles.filter((e) => e !== null && Number.isFinite(e)).length;
  if (have < pts.length * 0.8) return { available: false };
  // fill missing, moving-average smoothing, hysteresis threshold
  let last = eles.find((e) => e !== null);
  const filled = eles.map((e) => (e === null ? last : (last = e)));
  const w = 5;
  const sm = filled.map((_, i) => {
    let s = 0, n = 0;
    for (let j = Math.max(0, i - w); j <= Math.min(filled.length - 1, i + w); j++) { s += filled[j]; n++; }
    return s / n;
  });
  const gainAt = [0];
  let gain = 0, loss = 0, ref = sm[0];
  for (let i = 1; i < sm.length; i++) {
    const d = sm[i] - ref;
    if (d >= 3) { gain += d; ref = sm[i]; } else if (d <= -3) { loss -= d; ref = sm[i]; }
    gainAt.push(gain);
  }
  return { available: true, gain: Math.round(gain), loss: Math.round(loss), min: Math.round(Math.min(...sm)), max: Math.round(Math.max(...sm)), gainAt: gainAt.map((g) => Math.round(g)) };
}

// Project point onto segment in local planar coords. Returns {d (m), t (0..1)}.
function projectToSegment(lat, lon, a, b) {
  const k = Math.cos(toRad(lat)) * 111320;
  const m = 110540;
  const ax = (a.lon - lon) * k, ay = (a.lat - lat) * m, bx = (b.lon - lon) * k, by = (b.lat - lat) * m;
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 > 0 ? -(ax * dx + ay * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  const px = ax + t * dx, py = ay + t * dy;
  return { d: Math.sqrt(px * px + py * py), t };
}

/**
 * Find best match along route within [fromM, toM]. Returns {m, d} or null.
 */
function matchOnRoute(route, lat, lon, fromM, toM, maxDist) {
  const { points, cum } = route;
  let best = null;
  // binary search start index
  let lo = 0, hi = cum.length - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid + 1] !== undefined && cum[mid + 1] < fromM) lo = mid + 1; else hi = mid; }
  for (let i = Math.max(0, lo); i < points.length - 1 && cum[i] <= toM; i++) {
    const { d, t } = projectToSegment(lat, lon, points[i], points[i + 1]);
    if (d > maxDist) continue;
    const m = cum[i] + t * (cum[i + 1] - cum[i]);
    if (m < fromM || m > toM) continue;
    // prefer closest; tie-break on smallest forward progress
    if (!best || d < best.d - 5 || (Math.abs(d - best.d) <= 5 && m < best.m)) best = { m, d };
  }
  return best;
}

function pointAt(route, m) {
  const { points, cum } = route;
  if (m <= 0) return points[0];
  if (m >= route.total) return points[points.length - 1];
  let lo = 0, hi = cum.length - 1;
  while (lo < hi - 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= m) lo = mid; else hi = mid; }
  const t = (m - cum[lo]) / (cum[hi] - cum[lo] || 1);
  return { lat: points[lo].lat + t * (points[hi].lat - points[lo].lat), lon: points[lo].lon + t * (points[hi].lon - points[lo].lon) };
}

// Douglas-Peucker-ish simplification by min spacing (fast, good enough for display)
function thin(points, minSpacingM) {
  if (points.length < 3) return points.slice();
  const out = [points[0]];
  let last = points[0];
  for (let i = 1; i < points.length - 1; i++) {
    if (haversine(last.lat, last.lon, points[i].lat, points[i].lon) >= minSpacingM) { out.push(points[i]); last = points[i]; }
  }
  out.push(points[points.length - 1]);
  return out;
}

module.exports = { haversine, validLatLon, parseGpx, prepareRoute, signedArea, cumulative, nearestIndex, matchOnRoute, pointAt, thin, elevationStats };

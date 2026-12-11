'use strict';
const fs = require('fs');
const { openDb, makeSettings } = require('./db');
const geo = require('./geo');
const { computeProgress, snapCheckpoints } = require('./compute');
const POIS = require('./pois');

// Stage plan. lat/lon = approximate public landmark used only to snap onto the GPX.
const STAGES = [
  { name: 'Aberdeen', stage_title: 'Into the Night', stage_route: 'Pok Fu Lam → Cyberport → Wah Fu → Aberdeen', target_time: '06:00', planned_km: 7, lat: 22.2478, lon: 114.1545 },
  { name: 'Stanley', stage_title: 'Southern Coast', stage_route: 'Deep Water Bay → Repulse Bay → Stanley', target_time: '09:30', planned_km: 18, lat: 22.2185, lon: 114.2108 },
  { name: 'Tai Tam Reservoir', stage_title: 'Into the Wild', stage_route: 'Stanley → Tai Tam Reservoir', target_time: '11:30', planned_km: 25, lat: 22.2478, lon: 114.2215 },
  { name: "Dragon's Back", stage_title: 'The Dragon', stage_route: "To Tei Wan → Dragon's Back", target_time: '14:30', planned_km: 34, lat: 22.2340, lon: 114.2435 },
  { name: 'Big Wave Bay', stage_title: 'Halfway Reset', stage_route: 'Big Wave Bay', target_time: '15:30', planned_km: 37, lat: 22.2448, lon: 114.2470 },
  { name: 'Chai Wan', stage_title: 'Back to Civilization', stage_route: 'Siu Sai Wan → Chai Wan', target_time: '18:00', planned_km: 44, lat: 22.2650, lon: 114.2375 },
  { name: 'North Point', stage_title: 'Eastern Harbour', stage_route: 'Shau Kei Wan → Quarry Bay → North Point', target_time: '20:00', planned_km: 51, lat: 22.2915, lon: 114.2005 },
  { name: 'Central', stage_title: 'Hong Kong by Night', stage_route: 'Wan Chai → Central', target_time: '22:30', planned_km: 59, lat: 22.2853, lon: 114.1617 },
  { name: 'Finish — Pok Fu Lam', stage_title: 'The Final Mile', stage_route: 'Sai Ying Pun → Kennedy Town → Pok Fu Lam', target_time: '00:00', planned_km: 62, lat: null, lon: null, is_finish: 1 },
];

const JOURNAL_TYPES = ['start', 'sunrise', 'checkpoint', 'breakfast', 'lunch', 'dinner', 'rest', 'photo', 'weather', 'milestone', 'route_change', 'sunset', 'finish', 'note'];
const STATUSES = ['ready', 'in_progress', 'resting', 'completed', 'ended_early'];

class Service {
  constructor(config) {
    this.config = config;
    this.db = openDb(config.dbFile);
    this.settings = makeSettings(this.db);
    this.route = null;
    this._cache = new Map();
    fs.mkdirSync(config.uploadsDir, { recursive: true });
    this.ensureExpedition();
    this.loadRoute();
    if (!this.route) this.importRouteFromDisk();
    if (this.settings.get('public_delay_min', null) === null) this.settings.set('public_delay_min', config.publicDelayMin);
    if (this.settings.get('privacy_radius_m', null) === null) this.settings.set('privacy_radius_m', config.privacyRadiusM);
    if (this.settings.get('sharing_paused_at', undefined) === undefined) this.settings.set('sharing_paused_at', null);
    if (this.settings.get('public_track_source', null) === null) this.settings.set('public_track_source', 'live');
  }

  invalidate() { this._cache.clear(); }

  // ---------- expedition ----------
  ensureExpedition() {
    const e = this.db.prepare('SELECT * FROM expeditions WHERE id = 1').get();
    if (!e) {
      this.db.prepare('INSERT INTO expeditions(id, name, status, planned_start, is_demo, created_at) VALUES(1, ?, ?, ?, ?, ?)')
        .run('HK62 — Hong Kong Island in One Day', 'ready', Date.parse(this.config.plannedStart) || null, this.config.demo ? 1 : 0, Date.now());
    }
  }
  expedition() { return this.db.prepare('SELECT * FROM expeditions WHERE id = 1').get(); }

  // ---------- route ----------
  loadRoute() {
    const row = this.db.prepare("SELECT * FROM route_metadata WHERE kind = 'route' AND active = 1 ORDER BY id DESC LIMIT 1").get();
    if (!row) { this.route = null; return; }
    const points = JSON.parse(row.points_json);
    const cum = geo.cumulative(points);
    this.route = { id: row.id, name: row.name, source: row.source, points, cum, total: cum[cum.length - 1], reversed: !!row.reversed, elevation: JSON.parse(row.elevation_json || '{"available":false}') };
    this.pois = this.snapPois();
    this.invalidate();
  }

  importRouteFromDisk() {
    for (const f of [this.config.routeGpx, this.config.bundledRouteGpx]) {
      try {
        if (fs.existsSync(f)) { this.importRoute(fs.readFileSync(f, 'utf8'), { source: f }); console.log(`[route] imported ${f}: ${(this.route.total / 1000).toFixed(2)} km`); return true; }
      } catch (e) { console.error('[route] failed to import', f, e.message); }
    }
    console.warn('[route] no route GPX found — upload one in /admin');
    return false;
  }

  importRoute(xml, { source = 'upload', direction = 'ccw', startLat, startLon } = {}) {
    const parsed = geo.parseGpx(xml);
    const sLat = Number.isFinite(startLat) ? startLat : this.config.startLat;
    const sLon = Number.isFinite(startLon) ? startLon : this.config.startLon;
    const prep = geo.prepareRoute(parsed.points, { direction, startLat: sLat, startLon: sLon });
    if (prep.total < 1000) throw new Error('Route is too short');
    const tx = this.db.transaction(() => {
      this.db.prepare("UPDATE route_metadata SET active = 0 WHERE kind = 'route'").run();
      this.db.prepare(`INSERT INTO route_metadata(kind, name, source, total_m, reversed, rotated_from, elevation_gain, elevation_json, points_json, active, created_at)
        VALUES('route', ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`).run(parsed.name || 'Route', String(source).slice(0, 200), prep.total, prep.reversed ? 1 : 0, prep.rotatedFrom,
        prep.elevation.available ? prep.elevation.gain : null, JSON.stringify(prep.elevation), JSON.stringify(prep.points.map((p) => ({ lat: +p.lat.toFixed(6), lon: +p.lon.toFixed(6), ele: p.ele }))), Date.now());
    });
    tx();
    this.loadRoute();
    this.resnapCheckpoints();
    return { name: parsed.name, points: prep.points.length, total_m: Math.round(prep.total), reversed: prep.reversed, closed: prep.closed, elevation_gain: prep.elevation.available ? prep.elevation.gain : null };
  }

  resnapCheckpoints() {
    if (!this.route) return;
    let rows = this.db.prepare('SELECT * FROM checkpoints ORDER BY seq').all();
    if (!rows.length) {
      const ins = this.db.prepare('INSERT INTO checkpoints(seq, name, stage_title, stage_route, target_time, planned_km, lat, lon, is_finish) VALUES(?,?,?,?,?,?,?,?,?)');
      STAGES.forEach((s, i) => ins.run(i + 1, s.name, s.stage_title, s.stage_route, s.target_time, s.planned_km, s.lat, s.lon, s.is_finish || 0));
      rows = this.db.prepare('SELECT * FROM checkpoints ORDER BY seq').all();
    }
    // Snap using the default landmark (or the admin-edited lat/lon) for each checkpoint
    const snapped = snapCheckpoints(this.route, rows.map((r) => ({ ...r, lat: r.lat, lon: r.lon })));
    const up = this.db.prepare('UPDATE checkpoints SET route_m = ?, lat = ?, lon = ? WHERE id = ?');
    for (const s of snapped) up.run(s.route_m, s.lat, s.lon, s.id);
    this.invalidate();
  }

  snapPois() {
    // nearest route position for each POI (POIs are listed in walking order; search forward)
    let from = 0;
    return POIS.map((p) => {
      let best = null;
      for (let j = 0; j < this.route.points.length; j++) {
        if (this.route.cum[j] < from) continue;
        const d = geo.haversine(p.lat, p.lon, this.route.points[j].lat, this.route.points[j].lon);
        if (!best || d < best.d) best = { d, j };
      }
      if (best && best.d < 3000) from = Math.max(0, this.route.cum[best.j] - 2000);
      return { ...p, route_m: best && best.d < 3000 ? Math.round(this.route.cum[best.j]) : null };
    });
  }

  checkpoints() { return this.db.prepare('SELECT * FROM checkpoints ORDER BY seq').all(); }

  // ---------- GPS ----------
  insertPoint(pt) {
    const r = this.db.prepare(`INSERT OR IGNORE INTO gps_points(source, lat, lon, tst, received_at, acc, alt, vel, batt, tid) VALUES(?,?,?,?,?,?,?,?,?,?)`)
      .run(pt.source, pt.lat, pt.lon, pt.tst, Date.now(), pt.acc ?? null, pt.alt ?? null, pt.vel ?? null, pt.batt ?? null, pt.tid ?? null);
    this.invalidate();
    if (r.changes) this.afterIngest();
    return r.changes > 0;
  }

  sessionPoints(until) {
    const e = this.expedition();
    if (!e.started_at) return [];
    const end = Math.min(e.finished_at || Infinity, until);
    // ORDER BY device time handles late / out-of-order delivery
    return this.db.prepare('SELECT lat, lon, tst, acc, alt, vel, batt, source FROM gps_points WHERE tst >= ? AND tst <= ? ORDER BY tst, id').all(e.started_at, Number.isFinite(end) ? end : 8.64e15);
  }

  afterIngest() {
    // auto milestones from recorded distance (uses real-time data; public journal applies delay)
    const e = this.expedition();
    if (!e.started_at || !this.route) return;
    const pr = computeProgress({ route: this.route, points: this.sessionPoints(Date.now() + 600000), checkpoints: [], startedAt: e.started_at, nowRef: Date.now() });
    const ins = this.db.prepare(`INSERT OR IGNORE INTO journal_entries(type, title, description, lat, lon, visibility, ts, auto_key, created_at) VALUES('milestone', ?, ?, ?, ?, 'public', ?, ?, ?)`);
    for (const m of pr.milestones) ins.run(`${m.km} km`, `${m.km} km of recorded distance`, m.lat, m.lon, m.tst, `milestone_${m.km}`, Date.now());
  }

  // ---------- state ----------
  delayMs() { return Math.max(0, Number(this.settings.get('public_delay_min', 12))) * 60000; }

  publicCutoff(now = Date.now()) {
    const paused = this.settings.get('sharing_paused_at', null);
    let cutoff = now - this.delayMs();
    if (paused) cutoff = Math.min(cutoff, paused);
    return cutoff;
  }

  inPrivacyZone(p) {
    const r = Number(this.settings.get('privacy_radius_m', 500));
    const zones = [];
    if (this.route) zones.push({ lat: this.route.points[0].lat, lon: this.route.points[0].lon, r });
    zones.push({ lat: this.config.startLat, lon: this.config.startLon, r });
    if (Number.isFinite(this.config.homeLat) && Number.isFinite(this.config.homeLon)) zones.push({ lat: this.config.homeLat, lon: this.config.homeLon, r: this.config.homeRadiusM });
    return zones.some((z) => geo.haversine(p.lat, p.lon, z.lat, z.lon) < z.r);
  }

  buildState({ isPublic }) {
    const now = Date.now();
    const key = isPublic ? 'public' : 'admin';
    const c = this._cache.get(key);
    if (c && now - c.at < (isPublic ? 10000 : 2000)) return c.value;
    const e = this.expedition();
    const cutoff = isPublic ? this.publicCutoff(now) : now + 10 * 60000;
    const points = this.sessionPoints(cutoff);
    const nowRef = isPublic ? Math.min(now, e.finished_at || Infinity, Math.max(cutoff, e.started_at || 0)) : Math.min(now, e.finished_at || Infinity);
    const pr = computeProgress({ route: this.route, points, checkpoints: this.checkpoints(), startedAt: e.started_at, nowRef, manualCutoff: isPublic ? cutoff : Infinity });
    const total = this.route ? this.route.total : null;
    const finished = !!e.finished_at;
    const endRef = finished ? e.finished_at : now;
    const elapsedSec = e.started_at ? Math.max(0, (endRef - e.started_at) / 1000) : 0;

    let last = pr.last;
    let lastHidden = null;
    let track = pr.segments.map((s) => geo.thin(s, isPublic ? 25 : 5));
    if (isPublic) {
      track = track.map((s) => s.filter((p) => !this.inPrivacyZone(p))).filter((s) => s.length > 1);
      if (last && this.inPrivacyZone(last)) { lastHidden = 'privacy_zone'; last = null; }
    }
    const lastOut = last ? (isPublic
      ? { lat: +last.lat.toFixed(5), lon: +last.lon.toFixed(5), tst: last.tst, acc: last.acc != null ? Math.round(last.acc) : null }
      : { lat: last.lat, lon: last.lon, tst: last.tst, acc: last.acc, batt: last.batt, vel: last.vel, alt: last.alt, source: last.source }) : null;
    const lastAny = pr.last ? pr.last.tst : null;

    const movingSec = pr.movingSec;
    const avgMoving = movingSec > 600 ? pr.distanceM / movingSec : null;
    const avgOverall = elapsedSec > 600 && pr.distanceM > 200 ? pr.distanceM / elapsedSec : null;
    const current = pr.checkpoints.find((x) => x.current) || null;
    const remaining = total != null ? Math.max(0, total - pr.routePosM) : null;

    const value = {
      generated_at: now,
      demo: this.config.demo,
      expedition: {
        name: e.name, participant: this.config.participant, status: e.status, planned_start: e.planned_start, started_at: e.started_at, finished_at: e.finished_at,
        status_changed_at: e.status_changed_at,
      },
      sharing: { paused: !!this.settings.get('sharing_paused_at', null), delay_min: isPublic ? Math.round(this.delayMs() / 60000) : Math.round(this.delayMs() / 60000), cutoff: isPublic ? cutoff : null },
      stats: {
        distance_m: Math.round(pr.distanceM),
        planned_m: total != null ? Math.round(total) : null,
        route_pos_m: Math.round(pr.routePosM),
        route_covered_m: Math.round(pr.routeCoveredM),
        route_skipped_m: Math.round(pr.routeSkippedM),
        progress_pct: total ? Math.min(100, Math.round((pr.routeCoveredM / total) * 1000) / 10) : null,
        remaining_m: remaining != null ? Math.round(remaining) : null,
        elapsed_sec: Math.round(elapsedSec),
        moving_sec: movingSec > 600 ? Math.round(movingSec) : null,
        avg_speed_kmh: avgMoving ? Math.round(avgMoving * 36) / 10 : null,
        avg_overall_kmh: avgOverall ? Math.round(avgOverall * 36) / 10 : null,
        eta: !finished && e.started_at && pr.eta ? pr.eta : null,
        elevation_gain_planned: this.route && this.route.elevation.available ? this.route.elevation.gain : null,
        elevation_gain_route_so_far: pr.elevGainSoFar,
        gps_gaps: pr.gaps,
        on_route: pr.onRoute,
        off_route_m: isPublic ? null : pr.offRouteM,
        points: points.length,
      },
      last_location: lastOut,
      last_location_hidden: lastHidden,
      last_update_at: lastAny,
      current_stage: current ? { seq: current.seq, title: current.stage_title, route: current.stage_route, target_time: current.target_time } : null,
      next_checkpoint: current ? { name: current.name, route_m: current.route_m != null ? Math.round(current.route_m) : null, distance_m: current.route_m != null ? Math.max(0, Math.round(current.route_m - pr.routePosM)) : null, target_time: current.target_time } : null,
      checkpoints: pr.checkpoints.map((cp) => ({ ...cp, route_m: cp.route_m != null ? Math.round(cp.route_m) : null, lat: cp.lat != null ? +cp.lat.toFixed(5) : null, lon: cp.lon != null ? +cp.lon.toFixed(5) : null })),
      track: track.map((s) => s.map((p) => [+p.lat.toFixed(isPublic ? 5 : 6), +p.lon.toFixed(isPublic ? 5 : 6)])),
      progress_line_m: Math.round(pr.routePosM),
    };
    if (isPublic && this.settings.get('public_track_source', 'live') === 'imported') {
      const imp = this.importedTrack();
      if (imp) value.imported_track = imp.points.map((p) => [+p.lat.toFixed(5), +p.lon.toFixed(5)]);
    }
    if (!isPublic) {
      const lp = this.db.prepare('SELECT * FROM gps_points ORDER BY received_at DESC LIMIT 1').get();
      value.last_received = lp ? { lat: lp.lat, lon: lp.lon, tst: lp.tst, received_at: lp.received_at, acc: lp.acc, batt: lp.batt, source: lp.source } : null;
      value.total_points_all = this.db.prepare('SELECT COUNT(*) n FROM gps_points').get().n;
      value.settings = {
        public_delay_min: this.settings.get('public_delay_min', 12), privacy_radius_m: this.settings.get('privacy_radius_m', 500),
        sharing_paused_at: this.settings.get('sharing_paused_at', null), public_track_source: this.settings.get('public_track_source', 'live'),
      };
      value.imported = this.importedTrackInfo();
    }
    this._cache.set(key, { at: now, value });
    return value;
  }

  publicRoute() {
    if (!this.route) return { available: false };
    const pts = geo.thin(this.route.points, 15);
    return {
      available: true,
      name: 'Hong Kong Island Coastal Trail — counter-clockwise',
      attribution: this.config.routeAttribution,
      total_m: Math.round(this.route.total),
      elevation_gain: this.route.elevation.available ? this.route.elevation.gain : null,
      start: { lat: +this.config.startLat.toFixed(4), lon: +this.config.startLon.toFixed(4), label: 'Start / Finish — Pok Fu Lam' },
      // [lat, lon, cumulative metres]
      points: pts.map((p) => {
        const i = this.route.points.indexOf(p);
        return [p.lat, p.lon, Math.round(this.route.cum[i])];
      }),
      pois: (this.pois || []).map((p) => ({ id: p.id, emoji: p.emoji, lat: p.lat, lon: p.lon, name: p.name, known: p.known, fact: p.fact, route_m: p.route_m })),
      checkpoints: this.checkpoints().map((c) => ({ seq: c.seq, name: c.name, stage_title: c.stage_title, stage_route: c.stage_route, target_time: c.target_time, planned_km: c.planned_km, route_m: c.route_m != null ? Math.round(c.route_m) : null, lat: c.lat, lon: c.lon, is_finish: !!c.is_finish })),
    };
  }

  // ---------- journal ----------
  journal({ isPublic }) {
    if (isPublic) {
      const cutoff = this.publicCutoff();
      const rows = this.db.prepare("SELECT id, type, title, description, photo, external_url, checkpoint_id, lat, lon, ts FROM journal_entries WHERE deleted = 0 AND visibility = 'public' AND ts <= ? ORDER BY ts DESC LIMIT 500").all(cutoff);
      return rows.map((r) => {
        const out = { ...r, lat: r.lat != null ? +r.lat.toFixed(4) : null, lon: r.lon != null ? +r.lon.toFixed(4) : null };
        if (out.lat != null && this.inPrivacyZone(r)) { out.lat = null; out.lon = null; }
        return out;
      });
    }
    return this.db.prepare('SELECT * FROM journal_entries WHERE deleted = 0 ORDER BY ts DESC LIMIT 1000').all();
  }

  addJournal(j) {
    const r = this.db.prepare(`INSERT INTO journal_entries(type, title, description, photo, external_url, checkpoint_id, lat, lon, visibility, ts, auto_key, created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(j.type, j.title, j.description || null, j.photo || null, j.external_url || null, j.checkpoint_id || null, j.lat ?? null, j.lon ?? null, j.visibility || 'public', j.ts || Date.now(), j.auto_key || null, Date.now());
    this.invalidate();
    return r.lastInsertRowid;
  }

  updateJournal(id, j) {
    const cur = this.db.prepare('SELECT * FROM journal_entries WHERE id = ? AND deleted = 0').get(id);
    if (!cur) return false;
    const m = { ...cur, ...j };
    this.db.prepare('UPDATE journal_entries SET type=?, title=?, description=?, photo=?, external_url=?, checkpoint_id=?, lat=?, lon=?, visibility=?, ts=?, updated_at=? WHERE id=?')
      .run(m.type, m.title, m.description, m.photo, m.external_url, m.checkpoint_id, m.lat, m.lon, m.visibility, m.ts, Date.now(), id);
    this.invalidate();
    return true;
  }

  deleteJournal(id) {
    // soft delete so auto milestones are not re-created
    const r = this.db.prepare('UPDATE journal_entries SET deleted = 1, updated_at = ? WHERE id = ?').run(Date.now(), id);
    this.invalidate();
    return r.changes > 0;
  }

  // ---------- imported final track (e.g. Strava) ----------
  importFinalTrack(xml, name) {
    const parsed = geo.parseGpx(xml);
    const tx = this.db.transaction(() => {
      this.db.prepare("DELETE FROM imported_points").run();
      this.db.prepare("DELETE FROM route_metadata WHERE kind = 'final_import'").run();
      const info = this.db.prepare("INSERT INTO route_metadata(kind, name, source, total_m, points_json, active, created_at) VALUES('final_import', ?, 'upload', ?, '[]', 1, ?)")
        .run(String(name || parsed.name || 'Final track').slice(0, 200), geo.cumulative(parsed.points).pop(), Date.now());
      const ins = this.db.prepare('INSERT INTO imported_points(track_id, seq, lat, lon, ele, tst) VALUES(?,?,?,?,?,?)');
      parsed.points.forEach((p, i) => ins.run(info.lastInsertRowid, i, p.lat, p.lon, p.ele, p.time));
    });
    tx();
    this.invalidate();
    return this.importedTrackInfo();
  }

  importedTrackInfo() {
    const r = this.db.prepare("SELECT id, name, total_m, created_at FROM route_metadata WHERE kind = 'final_import' ORDER BY id DESC LIMIT 1").get();
    if (!r) return null;
    const n = this.db.prepare('SELECT COUNT(*) n FROM imported_points WHERE track_id = ?').get(r.id).n;
    return { ...r, total_m: Math.round(r.total_m), points: n };
  }

  importedTrack() {
    const info = this.importedTrackInfo();
    if (!info) return null;
    const pts = this.db.prepare('SELECT lat, lon, ele, tst FROM imported_points WHERE track_id = ? ORDER BY seq').all(info.id);
    return { info, points: geo.thin(pts.filter((p) => !this.inPrivacyZone(p)), 15) };
  }
}

module.exports = { Service, STAGES, JOURNAL_TYPES, STATUSES };

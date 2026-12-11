'use strict';
// Discover layer: curated stories (code) + admin/personal + generated stories (DB), with validation.
const CURATED = require('./stories').concat(require('./moments'), require('./jokes')).map((s) => ({ ...s, title: Object.fromEntries(Object.entries(s.title).filter(([, v]) => v)), body: Object.fromEntries(Object.entries(s.body).filter(([, v]) => v)) }));
const geo = require('./geo');

const KINDS = ['legend', 'history', 'stat', 'nature', 'food', 'tip', 'guide', 'personal', 'ai', 'joke'];
const LANGS = ['en', 'ru', 'zh'];
const clean = (s, max) => (typeof s === 'string' ? s.replace(/[\u0000-\u0009\u000B-\u001F\u007F‪-‮⁦-⁩]/g, '').trim().slice(0, max) : '');

function i18nField(v, max) {
  const out = {};
  if (typeof v === 'string') { const t = clean(v, max); if (t) out.en = t; return out; }
  if (v && typeof v === 'object') for (const l of LANGS) { const t = clean(v[l], max); if (t) out[l] = t; }
  return out;
}

function validate(b) {
  const kind = KINDS.includes(b.kind) ? b.kind : null;
  if (!kind) throw new Error('Invalid kind');
  const title = i18nField(b.title, 120), body = i18nField(b.body, 900);
  if (!Object.keys(title).length || !Object.keys(body).length) throw new Error('Title and text required');
  let lat = b.lat == null || b.lat === '' ? null : Number(b.lat), lon = b.lon == null || b.lon === '' ? null : Number(b.lon);
  if (lat !== null || lon !== null) { if (!geo.validLatLon(lat, lon) || lat < 22.1 || lat > 22.4 || lon < 114.0 || lon > 114.35) throw new Error('Location must be on Hong Kong Island'); }
  let link = clean(b.link || '', 400) || null;
  if (link && !/^https:\/\/[^\s<>"]+$/i.test(link)) throw new Error('Link must be https://');
  const photo = b.photo && /^[a-f0-9]{32}\.jpg$/.test(b.photo) ? b.photo : null;
  const unlock_m = b.unlock_km != null && b.unlock_km !== '' && Number.isFinite(Number(b.unlock_km)) ? Math.max(0, Number(b.unlock_km) * 1000) : null;
  return { kind, title, body, lat, lon, link, photo, unlock_m };
}

class Stories {
  constructor(db, settings, getRoute = () => null) { this.db = db; this.settings = settings; this.getRoute = getRoute; this._rm = new Map(); }

  // distance along the loop for a pinned story (null if far from the trail or unpinned) — cached
  routeM(lat, lon) {
    if (lat == null || lon == null) return null;
    const k = `${lat},${lon}`;
    if (this._rm.has(k)) return this._rm.get(k);
    const r = this.getRoute();
    let v = null;
    if (r && r.points && r.points.length) { const n = geo.nearestIndex(r.points, lat, lon); if (n.distance < 2500) v = Math.round(r.cum[n.index]); }
    this._rm.set(k, v);
    return v;
  }

  // machine translations (filled in by the background generator), keyed by story id
  translations() {
    if (this._tr && Date.now() - this._tr.at < 60000) return this._tr.map;
    const map = new Map();
    for (const r of this.db.prepare("SELECT key, text FROM ai_cache WHERE key LIKE 'tr:%'").all()) { try { map.set(r.key.slice(3), JSON.parse(r.text)); } catch { /* skip */ } }
    this._tr = { at: Date.now(), map };
    return map;
  }

  withTr(o, tr) {
    const t = tr.get(o.id);
    if (!t) return o;
    const title = { ...o.title }, body = { ...o.body };
    for (const l of LANGS) { if (!title[l] && t.title && typeof t.title[l] === 'string') title[l] = clean(t.title[l], 120); if (!body[l] && t.body && typeof t.body[l] === 'string') body[l] = clean(t.body[l], 900); }
    return { ...o, title, body };
  }

  // stories missing a language that have no translation yet (for the generator)
  missingLangs(limit = 6) {
    const tr = this.translations();
    const all = CURATED.map((s) => ({ id: s.id, title: s.title, body: s.body }))
      .concat(this.db.prepare('SELECT * FROM stories WHERE hidden = 0 ORDER BY id DESC LIMIT 1500').all().map((r) => this.rowOut(r)));
    return all.filter((s) => !tr.has(s.id) && LANGS.some((l) => !s.title[l] || !s.body[l])).slice(0, limit);
  }

  hiddenCurated() { return new Set(this.settings.get('hidden_stories', [])); }

  add(b, source = 'admin', sid = null) {
    const v = validate(b);
    const n = this.db.prepare('SELECT COUNT(*) n FROM stories').get().n;
    if (n >= 2000) throw new Error('Story limit reached');
    const r = this.db.prepare('INSERT OR IGNORE INTO stories(sid, kind, lat, lon, title_json, body_json, link, photo, source, unlock_m, created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
      .run(sid ? String(sid).slice(0, 80) : null, v.kind, v.lat, v.lon, JSON.stringify(v.title), JSON.stringify(v.body), v.link, v.photo, source, v.unlock_m, Date.now());
    return r.changes ? r.lastInsertRowid : null;
  }

  rowOut(r) {
    return { id: 'db' + r.id, kind: r.kind, lat: r.lat, lon: r.lon, title: JSON.parse(r.title_json), body: JSON.parse(r.body_json), link: r.link, photo: r.photo, source: r.source, unlock_m: r.unlock_m, hidden: !!r.hidden, created_at: r.created_at };
  }

  publicList(progressM, started) {
    const hidden = this.hiddenCurated();
    const cur = CURATED.filter((s) => !hidden.has(s.id)).map((s) => ({ id: s.id, kind: s.kind, lat: s.lat, lon: s.lon, title: s.title, body: s.body, link: s.link || null, img: s.img || null, source: s.kind === 'personal' ? 'personal' : 'curated' }));
    const rows = this.db.prepare('SELECT * FROM stories WHERE hidden = 0 ORDER BY created_at').all()
      .filter((r) => r.unlock_m == null || (started && progressM >= r.unlock_m - 2500))
      .map((r) => { const o = this.rowOut(r); delete o.hidden; delete o.unlock_m; return o; });
    const tr = this.translations();
    return cur.concat(rows).map((o) => { const x = this.withTr(o, tr); x.route_m = this.routeM(o.lat, o.lon); return x; });
  }

  adminList() {
    const hidden = this.hiddenCurated();
    return CURATED.map((s) => ({ ...s, source: s.kind === 'personal' ? 'personal' : 'curated', hidden: hidden.has(s.id) }))
      .concat(this.db.prepare('SELECT * FROM stories ORDER BY created_at DESC LIMIT 1000').all().map((r) => this.rowOut(r)))
      .map((o) => this.withTr({ ...o, route_m: this.routeM(o.lat, o.lon) }, this.translations()));
  }

  setHidden(id, hidden) {
    if (String(id).startsWith('db')) return this.db.prepare('UPDATE stories SET hidden = ? WHERE id = ?').run(hidden ? 1 : 0, Number(String(id).slice(2))).changes > 0;
    if (!CURATED.find((s) => s.id === id)) return false;
    const h = this.hiddenCurated();
    if (hidden) h.add(id); else h.delete(id);
    this.settings.set('hidden_stories', [...h]);
    return true;
  }

  remove(id) {
    if (!String(id).startsWith('db')) return false;
    return this.db.prepare('DELETE FROM stories WHERE id = ?').run(Number(String(id).slice(2))).changes > 0;
  }
}

module.exports = { Stories, KINDS, GUIDES: require('./stories').GUIDES };

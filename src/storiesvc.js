'use strict';
// Discover layer: curated stories (code) + admin/personal + generated stories (DB), with validation.
const CURATED = require('./stories').concat(require('./moments'));
const geo = require('./geo');

const KINDS = ['legend', 'history', 'stat', 'nature', 'food', 'tip', 'guide', 'personal', 'ai'];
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
  constructor(db, settings) { this.db = db; this.settings = settings; }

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
    return cur.concat(rows);
  }

  adminList() {
    const hidden = this.hiddenCurated();
    return CURATED.map((s) => ({ ...s, source: s.kind === 'personal' ? 'personal' : 'curated', hidden: hidden.has(s.id) }))
      .concat(this.db.prepare('SELECT * FROM stories ORDER BY created_at DESC LIMIT 1000').all().map((r) => this.rowOut(r)));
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

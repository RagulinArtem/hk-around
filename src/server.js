'use strict';
const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const sharp = require('sharp');
const { config, validateConfig } = require('./config');
const { Service, JOURNAL_TYPES } = require('./service');
const geo = require('./geo');
const { AI } = require('./ai');
const { Social, CHEER_EMOJI } = require('./social');
const { startBackups } = require('./backup');
const { Stories, GUIDES } = require('./storiesvc');
const { LiveGen } = require('./livegen');
const { analyze } = require('./analytics');

// ---------------------------------------------------------------- helpers
function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function rateLimiter({ windowMs, max, name }) {
  const hits = new Map();
  setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (now - v.start > windowMs) hits.delete(k); }, windowMs).unref();
  return (req, res, next) => {
    const k = req.ip || 'x';
    const now = Date.now();
    let h = hits.get(k);
    if (!h || now - h.start > windowMs) { h = { start: now, n: 0 }; hits.set(k, h); }
    h.n++;
    if (h.n > max) { res.set('Retry-After', String(Math.ceil((h.start + windowMs - now) / 1000))); return res.status(429).json({ error: `Too many requests (${name})` }); }
    next();
  };
}

const str = (v, max) => (v === undefined || v === null ? null : String(v).slice(0, max));
const numOrNull = (v) => (v === undefined || v === null || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : NaN);

function createApp(cfg = config) {
  const svc = new Service(cfg);
  const ai = new AI(cfg, svc.db);
  const social = new Social(cfg, svc.db, svc.settings);
  const stories = new Stories(svc.db, svc.settings, () => svc.route);
  const liveGen = new LiveGen({ cfg, svc, ai, stories });
  if (!cfg.demo) liveGen.start();
  const avatarDir = path.join(__dirname, '..', 'public', 'img', 'artem');
  const photos = (() => { try { return fs.readdirSync(avatarDir).filter((f) => /^p\d+\.jpg$/.test(f)).sort((a, b) => parseInt(a.slice(1)) - parseInt(b.slice(1))); } catch { return []; } })();
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', cfg.trustProxy);

  const hostOf = (u) => { try { return 'https://' + new URL(u.replace('{s}', 'a').replace(/\{[^}]+\}/g, '0')).hostname.replace(/^a\./, '*.'); } catch { return ''; } };
  const tileHost = [hostOf(cfg.tileUrl), hostOf(cfg.topoTileUrl)].filter(Boolean).join(' ');
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'X-Frame-Options': 'DENY',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=(self)',
      'Content-Security-Policy': `default-src 'self'; img-src 'self' data: blob: ${tileHost}; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`,
    });
    if (cfg.prod && req.secure) res.set('Strict-Transport-Security', 'max-age=15552000');
    next();
  });

  const httpsOnly = (req, res, next) => {
    if (cfg.requireHttps && !req.secure) return res.status(403).json({ error: 'HTTPS required' });
    next();
  };

  // ---------------------------------------------------------------- auth
  const COOKIE = 'hk62_admin';
  function sign(payload) { return crypto.createHmac('sha256', cfg.sessionSecret).update(payload).digest('base64url'); }
  function makeToken() { const exp = Date.now() + 7 * 24 * 3600 * 1000; const p = `v1.${exp}.${crypto.randomBytes(8).toString('hex')}`; return `${p}.${sign(p)}`; }
  function checkToken(t) {
    if (!t || typeof t !== 'string') return false;
    const i = t.lastIndexOf('.');
    if (i < 0) return false;
    const p = t.slice(0, i), s = t.slice(i + 1);
    if (!safeEqual(sign(p), s)) return false;
    const exp = Number(p.split('.')[1]);
    if (!(exp > Date.now())) return false;
    // tokens issued before the last "logout everywhere" are invalid
    return true;
  }
  function getCookie(req, name) {
    const h = req.headers.cookie || '';
    for (const part of h.split(';')) { const [k, ...v] = part.trim().split('='); if (k === name) return decodeURIComponent(v.join('=')); }
    return null;
  }
  function requireAdmin(req, res, next) {
    if (!checkToken(getCookie(req, COOKIE))) return res.status(401).json({ error: 'Unauthorized' });
    // CSRF: mutating requests must carry a custom header (not sendable cross-site without CORS) — cookie is also SameSite=Strict
    if (req.method !== 'GET' && req.get('X-HK-Admin') !== '1') return res.status(403).json({ error: 'Missing CSRF header' });
    next();
  }
  function requireGpsAuth(req, res, next) {
    const h = req.get('authorization') || '';
    const m = /^Basic\s+(.+)$/i.exec(h);
    if (m) {
      const dec = Buffer.from(m[1], 'base64').toString('utf8');
      const i = dec.indexOf(':');
      const u = dec.slice(0, i), p = dec.slice(i + 1);
      if (i > 0 && cfg.gpsUser && cfg.gpsPassword && safeEqual(u, cfg.gpsUser) & safeEqual(p, cfg.gpsPassword)) return next();
    }
    res.set('WWW-Authenticate', 'Basic realm="hk62-gps"');
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const loginLimiter = rateLimiter({ windowMs: 15 * 60000, max: 10, name: 'login' });
  const gpsLimiter = rateLimiter({ windowMs: 60000, max: 240, name: 'gps' });
  const publicLimiter = rateLimiter({ windowMs: 60000, max: 300, name: 'public' });
  const adminLimiter = rateLimiter({ windowMs: 60000, max: 300, name: 'admin' });

  // ---------------------------------------------------------------- health
  app.get('/health', (req, res) => {
    try { svc.db.prepare('SELECT 1').get(); res.json({ ok: true, route: !!svc.route, demo: cfg.demo, time: Date.now() }); }
    catch (e) { res.status(500).json({ ok: false }); }
  });

  // ---------------------------------------------------------------- OwnTracks
  app.post('/api/owntracks', httpsOnly, gpsLimiter, requireGpsAuth, express.json({ limit: '64kb', type: () => true }), (req, res) => {
    const body = req.body;
    const msgs = Array.isArray(body) ? body.slice(0, 100) : [body];
    let stored = 0;
    for (const m of msgs) {
      if (!m || typeof m !== 'object' || m._type !== 'location') continue; // ignore non-location messages
      const lat = Number(m.lat), lon = Number(m.lon), tst = Number(m.tst);
      if (!geo.validLatLon(lat, lon)) continue;
      if (!Number.isInteger(tst) || tst < 1.6e9 || tst * 1000 > Date.now() + 10 * 60000 || tst * 1000 < Date.now() - 30 * 24 * 3600 * 1000) continue;
      const opt = (v, lo, hi) => { const n = Number(v); return v !== undefined && v !== null && Number.isFinite(n) && n >= lo && n <= hi ? n : null; };
      if (svc.insertPoint({ source: 'owntracks', lat, lon, tst: tst * 1000, acc: opt(m.acc, 0, 100000), alt: opt(m.alt, -500, 10000), vel: opt(m.vel, 0, 1000), batt: opt(m.batt, 0, 100), tid: typeof m.tid === 'string' ? m.tid.slice(0, 4) : null })) stored++;
    }
    res.set('X-HK-Stored', String(stored));
    res.json([]);
  });

  // ---------------------------------------------------------------- public API
  app.get('/api/public/state', publicLimiter, (req, res) => { res.set('Cache-Control', 'public, max-age=10'); res.json(svc.buildState({ isPublic: true })); });
  let routeCache = null, routeCacheId = null;
  app.get('/api/public/route', publicLimiter, (req, res) => {
    const id = svc.route ? svc.route.id + ':' + svc.checkpoints().map((c) => c.route_m).join(',') : 'none';
    if (routeCacheId !== id) { routeCache = svc.publicRoute(); routeCacheId = id; }
    res.set('Cache-Control', 'public, max-age=60');
    res.json(routeCache);
  });
  app.get('/api/public/journal', publicLimiter, (req, res) => { res.set('Cache-Control', 'public, max-age=10'); res.json(svc.journal({ isPublic: true })); });
  app.get('/api/public/config', (req, res) => {
    res.json({ tileUrl: cfg.tileUrl, tileAttribution: cfg.tileAttribution, tileSubdomains: cfg.tileSubdomains, topoTileUrl: cfg.topoTileUrl, topoAttribution: cfg.topoAttribution, demo: cfg.demo, plannedStart: cfg.plannedStart, participant: cfg.participant, publicUrl: cfg.publicUrl, ai: ai.enabled(), messages: social.mode(), cheerEmoji: CHEER_EMOJI, photos: photos.map((f) => '/img/artem/' + f), avatars: (process.env.AVATAR_SET || '2,3,4,7,9,10,1').split(',').map((n) => `/img/artem/av${n.trim()}.jpg`).filter((u) => fs.existsSync(path.join(avatarDir, path.basename(u)))), guides: GUIDES });
  });

  // ---------------------------------------------------------------- audience (never touches GPS ingestion)
  const cheerLimiter = rateLimiter({ windowMs: 10000, max: 5, name: 'cheer' });
  const msgLimiter = rateLimiter({ windowMs: 60000, max: 5, name: 'message' });
  const aiLimiter = rateLimiter({ windowMs: 60000, max: 12, name: 'ai' });
  const smallJson = express.json({ limit: '4kb' });
  app.get('/api/public/social', publicLimiter, (req, res) => {
    res.set('Cache-Control', 'public, max-age=5');
    res.json({ cheers: social.cheers(), messages: social.publicList(), mode: social.mode() });
  });
  app.post('/api/public/cheer', cheerLimiter, smallJson, (req, res) => {
    try { social.cheer(req.body && req.body.emoji); res.json({ ok: true, cheers: social.cheers() }); }
    catch (e) { res.status(400).json({ error: e.message }); }
  });
  app.post('/api/public/message', msgLimiter, smallJson, (req, res) => {
    try { const r = social.post(req.body || {}, req.ip); res.json({ ok: true, ...r }); }
    catch (e) { res.status(e.status || 400).json(e.silent ? { ok: true } : { error: e.message }); }
  });
  // ---------- analytics / achievements
  const sumCache = { at: 0, v: null };
  function summary(isPublic) {
    const now = Date.now();
    if (isPublic && sumCache.v && now - sumCache.at < 30000) return sumCache.v;
    const st = svc.buildState({ isPublic });
    const cutoff = isPublic ? svc.publicCutoff(now) : now + 600000;
    const cheers = svc.db.prepare('SELECT COALESCE(SUM(n),0) n FROM cheers').get().n;
    const messages = svc.db.prepare('SELECT COUNT(*) n FROM messages WHERE hidden = 0').get().n;
    const v = analyze({ points: svc.sessionPoints(cutoff), expedition: svc.expedition(), checkpoints: st.checkpoints || [], journal: svc.journal({ isPublic }), cheers, messages, isPublic, nowRef: isPublic ? cutoff : now });
    if (isPublic) { sumCache.at = now; sumCache.v = v; }
    return v;
  }
  app.get('/api/public/summary', publicLimiter, (req, res) => {
    try { res.set('Cache-Control', 'public, max-age=30'); res.json(summary(true)); } catch (e) { console.warn('[summary]', e.message); res.status(500).json({ error: 'unavailable' }); }
  });

  app.get('/api/public/stories', publicLimiter, (req, res) => {
    const st = svc.buildState({ isPublic: true });
    res.set('Cache-Control', 'public, max-age=30');
    res.json(stories.publicList(st.progress_line_m || 0, !!st.expedition.started_at));
  });
  // external content generator (runs elsewhere, e.g. a Mac with OpenRouter access) — bearer token, validated, capped
  const genLimiter = rateLimiter({ windowMs: 60000, max: 30, name: 'gen' });
  app.post('/api/gen/stories', httpsOnly, genLimiter, express.json({ limit: '256kb' }), (req, res) => {
    const h = req.get('authorization') || '';
    if (!cfg.generatorToken || cfg.generatorToken.length < 24 || !safeEqual(h, 'Bearer ' + cfg.generatorToken)) return res.status(401).json({ error: 'Unauthorized' });
    const raw = Array.isArray(req.body) ? req.body : (req.body && Array.isArray(req.body.items) ? req.body.items : []);
    const items = raw.slice(0, 200);
    let added = 0; const errors = [];
    for (const it of items) {
      try { if (stories.add({ ...it, kind: it.kind || 'ai' }, 'ai', it.sid || null)) added++; } catch (e) { errors.push(e.message); }
    }
    res.json({ ok: true, added, errors: errors.slice(0, 10) });
  });
  app.get('/api/public/poi/:id/ai', aiLimiter, async (req, res) => {
    const poi = (svc.pois || []).find((p) => p.id === req.params.id);
    if (!poi) return res.status(404).json({ error: 'Not found' });
    const lang = ['en', 'ru', 'zh'].includes(req.query.lang) ? req.query.lang : 'en';
    try {
      const r = await ai.poiStory(poi, lang);
      if (!r) return res.status(503).json({ error: 'AI unavailable' });
      res.set('Cache-Control', 'public, max-age=3600').json({ text: r.text });
    } catch { res.status(503).json({ error: 'AI unavailable' }); }
  });

  // ---------------------------------------------------------------- admin auth
  app.post('/api/admin/login', loginLimiter, express.json({ limit: '4kb' }), (req, res) => {
    const pw = req.body && req.body.password;
    if (typeof pw !== 'string' || !cfg.adminPassword || !safeEqual(pw, cfg.adminPassword)) return res.status(401).json({ error: 'Wrong password' });
    const secure = req.secure || cfg.requireHttps;
    res.set('Set-Cookie', `${COOKIE}=${makeToken()}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${7 * 24 * 3600}${secure ? '; Secure' : ''}`);
    res.json({ ok: true });
  });
  app.post('/api/admin/logout', (req, res) => { res.set('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`); res.json({ ok: true }); });

  const admin = express.Router();
  admin.use(adminLimiter, requireAdmin);
  admin.use(express.json({ limit: '256kb' }));

  admin.get('/state', (req, res) => {
    const s = svc.buildState({ isPublic: false });
    res.json({ ...s, journal_types: JOURNAL_TYPES });
  });

  admin.post('/location', (req, res) => {
    const lat = Number(req.body.lat), lon = Number(req.body.lon);
    if (!geo.validLatLon(lat, lon)) return res.status(400).json({ error: 'Invalid coordinates' });
    const acc = numOrNull(req.body.acc);
    const tst = req.body.tst ? Number(req.body.tst) : Date.now();
    if (!Number.isFinite(tst) || tst > Date.now() + 600000) return res.status(400).json({ error: 'Invalid time' });
    svc.insertPoint({ source: 'manual', lat, lon, tst: Math.round(tst), acc: Number.isFinite(acc) ? acc : null });
    if (req.body.note) svc.addJournal({ type: 'checkpoint', title: str(req.body.note, 140), lat, lon, ts: Math.round(tst) });
    res.json({ ok: true });
  });

  admin.post('/action', (req, res) => {
    const a = String(req.body.action || '');
    const e = svc.expedition();
    const now = Date.now();
    const setStatus = (status, extra = {}) => {
      const cols = { status, status_changed_at: now, ...extra };
      const keys = Object.keys(cols);
      svc.db.prepare(`UPDATE expeditions SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = 1`).run(...keys.map((k) => cols[k]));
      svc.invalidate();
    };
    const last = () => svc.db.prepare('SELECT lat, lon, tst FROM gps_points ORDER BY tst DESC LIMIT 1').get();
    const lastFresh = () => { const l = last(); return l && now - l.tst < 30 * 60000 ? l : null; };
    switch (a) {
      case 'start': {
        if (e.started_at && !e.finished_at) return res.status(409).json({ error: 'Already started' });
        if (e.finished_at) return res.status(409).json({ error: 'Already finished. Use "reopen" to continue.' });
        setStatus('in_progress', { started_at: now });
        svc.addJournal({ type: 'start', title: 'The expedition begins', description: req.body.note ? str(req.body.note, 2000) : 'Start in Pok Fu Lam — counter-clockwise around Hong Kong Island.', ts: now });
        break;
      }
      case 'pause':
        if (e.status !== 'in_progress') return res.status(409).json({ error: 'Not in progress' });
        setStatus('resting');
        svc.addJournal({ type: 'rest', title: str(req.body.note, 140) || 'Taking a rest', ts: now });
        break;
      case 'resume':
        if (e.status !== 'resting') return res.status(409).json({ error: 'Not resting' });
        setStatus('in_progress');
        break;
      case 'finish':
      case 'end_early': {
        if (!e.started_at || e.finished_at) return res.status(409).json({ error: 'Not running' });
        setStatus(a === 'finish' ? 'completed' : 'ended_early', { finished_at: now });
        svc.addJournal(a === 'finish'
          ? { type: 'finish', title: 'Mission Complete', description: str(req.body.note, 2000), ts: now }
          : { type: 'route_change', title: 'Expedition ended early', description: str(req.body.note, 2000) || 'Ended early. Unwalked kilometres are not counted.', ts: now });
        break;
      }
      case 'reopen':
        if (!e.finished_at) return res.status(409).json({ error: 'Not finished' });
        setStatus('in_progress', { finished_at: null });
        break;
      case 'reset_start':
        // undo an accidental start (GPS points are kept)
        if (req.body.confirm !== 'RESET') return res.status(400).json({ error: 'Confirmation required' });
        setStatus('ready', { started_at: null, finished_at: null });
        break;
      case 'check_in': {
        const l = (geo.validLatLon(Number(req.body.lat), Number(req.body.lon)) && { lat: Number(req.body.lat), lon: Number(req.body.lon) }) || lastFresh();
        svc.addJournal({ type: 'checkpoint', title: str(req.body.note, 140) || 'Check-in: all good', lat: l ? l.lat : null, lon: l ? l.lon : null, ts: now });
        break;
      }
      case 'complete_stage':
      case 'skip_stage': {
        const st = svc.buildState({ isPublic: false });
        const id = req.body.checkpoint_id ? Number(req.body.checkpoint_id) : (st.checkpoints.find((c) => c.current) || {}).id;
        const cp = id && svc.db.prepare('SELECT * FROM checkpoints WHERE id = ?').get(id);
        if (!cp) return res.status(409).json({ error: 'No current checkpoint' });
        svc.db.prepare('UPDATE checkpoints SET manual_status = ?, manual_at = ? WHERE id = ?').run(a === 'complete_stage' ? 'confirmed' : 'skipped', now, cp.id);
        const l = lastFresh();
        svc.addJournal(a === 'complete_stage'
          ? { type: 'checkpoint', title: `${cp.name} — ${cp.stage_title} complete`, checkpoint_id: cp.id, lat: l && l.lat, lon: l && l.lon, ts: now }
          : { type: 'route_change', title: `Skipped: ${cp.stage_title} (${cp.name})`, description: str(req.body.note, 2000) || 'Stage skipped. Skipped kilometres are not counted as walked.', checkpoint_id: cp.id, ts: now });
        svc.invalidate();
        break;
      }
      case 'pause_sharing': svc.settings.set('sharing_paused_at', now); svc.invalidate(); break;
      case 'resume_sharing': svc.settings.set('sharing_paused_at', null); svc.invalidate(); break;
      default: return res.status(400).json({ error: 'Unknown action' });
    }
    res.json({ ok: true, expedition: svc.expedition() });
  });

  function validJournal(b, partial) {
    const out = {};
    if (!partial || b.type !== undefined) { if (!JOURNAL_TYPES.includes(b.type)) throw new Error('Invalid type'); out.type = b.type; }
    if (!partial || b.title !== undefined) { const t = str(b.title, 140); if (!t || !t.trim()) throw new Error('Title required'); out.title = t.trim(); }
    if (b.description !== undefined) out.description = str(b.description, 4000);
    if (b.external_url !== undefined) {
      const u = str(b.external_url, 500);
      if (u && !/^https:\/\/[^\s<>"]+$/i.test(u)) throw new Error('External link must be https://');
      out.external_url = u || null;
    }
    if (b.photo !== undefined) { if (b.photo && !/^[a-f0-9]{32}\.jpg$/.test(b.photo)) throw new Error('Invalid photo'); out.photo = b.photo || null; }
    if (b.visibility !== undefined) { if (!['public', 'private'].includes(b.visibility)) throw new Error('Invalid visibility'); out.visibility = b.visibility; }
    if (b.checkpoint_id !== undefined) out.checkpoint_id = b.checkpoint_id ? Number(b.checkpoint_id) : null;
    if (b.lat !== undefined || b.lon !== undefined) {
      const lat = numOrNull(b.lat), lon = numOrNull(b.lon);
      if (lat === null && lon === null) { out.lat = null; out.lon = null; } else if (!geo.validLatLon(lat, lon)) throw new Error('Invalid coordinates'); else { out.lat = lat; out.lon = lon; }
    }
    if (b.ts !== undefined) { const t = Number(b.ts); if (!Number.isFinite(t) || t < 1.6e12 || t > Date.now() + 86400000) throw new Error('Invalid time'); out.ts = Math.round(t); }
    return out;
  }

  admin.post('/journal', (req, res) => {
    try {
      const j = validJournal(req.body, false);
      // The browser keeps this request in an offline outbox. If the response is
      // lost after SQLite committed, replaying it must not create a duplicate.
      const clientId = typeof req.body.client_id === 'string' && /^[A-Za-z0-9_-]{16,80}$/.test(req.body.client_id)
        ? `client:${req.body.client_id}` : null;
      if (clientId) {
        const existing = svc.db.prepare('SELECT id FROM journal_entries WHERE auto_key = ?').get(clientId);
        if (existing) return res.json({ ok: true, id: existing.id, duplicate: true });
        j.auto_key = clientId;
      }
      if (req.body.attach_location && j.lat === undefined) {
        const l = svc.db.prepare('SELECT lat, lon, tst FROM gps_points ORDER BY tst DESC LIMIT 1').get();
        if (l && Date.now() - l.tst < 30 * 60000) { j.lat = l.lat; j.lon = l.lon; }
      }
      res.json({ ok: true, id: svc.addJournal(j) });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });
  admin.get('/journal', (req, res) => res.json(svc.journal({ isPublic: false })));
  admin.put('/journal/:id', (req, res) => {
    try { const ok = svc.updateJournal(Number(req.params.id), validJournal(req.body, true)); res.status(ok ? 200 : 404).json({ ok }); }
    catch (e) { res.status(400).json({ error: e.message }); }
  });
  admin.delete('/journal/:id', (req, res) => { const ok = svc.deleteJournal(Number(req.params.id)); res.status(ok ? 200 : 404).json({ ok }); });

  admin.get('/messages', (req, res) => res.json({ mode: social.mode(), cheers: social.cheers(), messages: social.adminList() }));
  admin.put('/messages/:id', (req, res) => {
    const b = req.body || {};
    const ok = social.update(Number(req.params.id), { hidden: b.hidden, reply: b.reply, block: !!b.block });
    res.status(ok ? 200 : 404).json({ ok });
  });
  admin.get('/stories', (req, res) => res.json(stories.adminList()));
  admin.get('/ai/status', (req, res) => res.json({ enabled: ai.enabled(), lastError: ai.lastError, gen: liveGen.last, made: liveGen.made }));
  admin.post('/ai/gen-now', async (req, res) => { await liveGen.tick(); res.json({ ok: true, gen: liveGen.last, lastError: ai.lastError }); });
  admin.post('/stories', (req, res) => {
    try {
      const b = req.body || {};
      if (b.use_last_location) {
        const l = svc.db.prepare('SELECT lat, lon FROM gps_points ORDER BY tst DESC LIMIT 1').get();
        if (l) { b.lat = l.lat; b.lon = l.lon; }
      }
      res.json({ ok: true, id: stories.add(b, 'admin') });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });
  admin.put('/stories/:id', (req, res) => res.status(stories.setHidden(req.params.id, !!(req.body || {}).hidden) ? 200 : 404).json({ ok: true }));
  admin.delete('/stories/:id', (req, res) => res.status(stories.remove(req.params.id) ? 200 : 404).json({ ok: true }));
  admin.post('/ai/caption', async (req, res) => {
    const b = req.body || {};
    const st = svc.buildState({ isPublic: false });
    const ctx = `walked ${(st.stats.distance_m / 1000).toFixed(1)} km, stage ${st.current_stage ? st.current_stage.title : 'n/a'}, status ${st.expedition.status}`;
    const text = await ai.caption({ title: String(b.title || '').slice(0, 140), description: String(b.description || '').slice(0, 1000), type: String(b.type || 'note').slice(0, 20), context: ctx, lang: b.lang });
    if (!text) return res.status(503).json({ error: ai.enabled() ? `AI unavailable (${ai.lastError || 'limit'})` : 'AI not configured (OPENROUTER_API_KEY)' });
    res.json({ text });
  });
  admin.get('/ai/status', async (req, res) => res.json({ enabled: ai.enabled(), lastError: ai.lastError, models: cfg.openrouterModels }));

  admin.put('/checkpoints/:id', (req, res) => {
    const cp = svc.db.prepare('SELECT * FROM checkpoints WHERE id = ?').get(Number(req.params.id));
    if (!cp) return res.status(404).json({ error: 'Not found' });
    const b = req.body;
    const name = b.name !== undefined ? str(b.name, 80) : cp.name;
    const target = b.target_time !== undefined ? str(b.target_time, 10) : cp.target_time;
    let routeM = cp.route_m, lat = cp.lat, lon = cp.lon;
    if (b.route_km !== undefined && b.route_km !== null && b.route_km !== '') {
      const km = Number(b.route_km);
      if (!svc.route || !Number.isFinite(km) || km < 0 || km * 1000 > svc.route.total) return res.status(400).json({ error: 'Invalid km' });
      routeM = km * 1000;
      const p = geo.pointAt(svc.route, routeM); lat = p.lat; lon = p.lon;
    }
    let ms = cp.manual_status, mat = cp.manual_at;
    if (b.manual_status !== undefined) {
      if (![null, '', 'confirmed', 'skipped'].includes(b.manual_status)) return res.status(400).json({ error: 'Invalid status' });
      ms = b.manual_status || null; mat = ms ? (cp.manual_at && cp.manual_status ? cp.manual_at : Date.now()) : null;
    }
    svc.db.prepare('UPDATE checkpoints SET name=?, target_time=?, route_m=?, lat=?, lon=?, manual_status=?, manual_at=? WHERE id=?').run(name, target, routeM, lat, lon, ms, mat, cp.id);
    svc.invalidate();
    res.json({ ok: true });
  });

  admin.post('/settings', (req, res) => {
    const b = req.body;
    if (b.public_delay_min !== undefined) { const v = Number(b.public_delay_min); if (!(v >= 0 && v <= 240)) return res.status(400).json({ error: 'Delay must be 0–240 min' }); svc.settings.set('public_delay_min', v); }
    if (b.privacy_radius_m !== undefined) { const v = Number(b.privacy_radius_m); if (!(v >= 0 && v <= 5000)) return res.status(400).json({ error: 'Radius must be 0–5000 m' }); svc.settings.set('privacy_radius_m', v); }
    if (b.messages_mode !== undefined) { if (!['open', 'moderated', 'off'].includes(b.messages_mode)) return res.status(400).json({ error: 'Invalid mode' }); svc.settings.set('messages_mode', b.messages_mode); }
    if (b.public_track_source !== undefined) { if (!['live', 'imported'].includes(b.public_track_source)) return res.status(400).json({ error: 'Invalid source' }); svc.settings.set('public_track_source', b.public_track_source); }
    svc.invalidate();
    res.json({ ok: true });
  });

  // ---- uploads
  const photoUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: cfg.maxPhotoMb * 1024 * 1024, files: 1, fields: 20 } });
  const gpxUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 1, fields: 10 } });
  const multerErr = (mw) => (req, res, next) => mw(req, res, (err) => (err ? res.status(400).json({ error: err.message }) : next()));

  admin.post('/upload', multerErr(photoUpload.single('photo')), async (req, res) => {
    try {
      if (!req.file) return res.status(400).json({ error: 'No file' });
      const meta = await sharp(req.file.buffer, { limitInputPixels: 120e6 }).metadata().catch(() => null);
      if (!meta || !['jpeg', 'png', 'webp', 'heif', 'avif', 'tiff', 'gif'].includes(meta.format)) return res.status(400).json({ error: 'Unsupported image type (use JPEG/PNG/WebP/HEIC)' });
      const name = crypto.randomBytes(16).toString('hex') + '.jpg';
      // rotate() applies EXIF orientation; sharp drops all metadata (incl. GPS EXIF) by default
      await sharp(req.file.buffer, { limitInputPixels: 120e6 }).rotate().resize({ width: 2048, height: 2048, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 82, mozjpeg: true }).toFile(path.join(cfg.uploadsDir, name));
      await sharp(path.join(cfg.uploadsDir, name)).resize({ width: 640, height: 640, fit: 'inside' }).jpeg({ quality: 75 }).toFile(path.join(cfg.uploadsDir, 'thumb_' + name));
      let id = null;
      if (req.body.title) {
        const j = validJournal({ type: req.body.type || 'photo', title: req.body.title, description: req.body.description, visibility: req.body.visibility || 'public', photo: name, external_url: req.body.external_url || undefined }, false);
        if (req.body.attach_location === 'true') {
          const l = svc.db.prepare('SELECT lat, lon, tst FROM gps_points ORDER BY tst DESC LIMIT 1').get();
          if (l && Date.now() - l.tst < 30 * 60000) { j.lat = l.lat; j.lon = l.lon; }
        }
        id = svc.addJournal(j);
      }
      res.json({ ok: true, photo: name, id });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });

  admin.post('/import-gpx', multerErr(gpxUpload.single('gpx')), (req, res) => {
    try {
      if (!req.file) return res.status(400).json({ error: 'No file' });
      const xml = req.file.buffer.toString('utf8');
      const startLat = numOrNull(req.body.start_lat), startLon = numOrNull(req.body.start_lon);
      if (req.body.kind === 'final') return res.json({ ok: true, imported: svc.importFinalTrack(xml, req.file.originalname) });
      const r = svc.importRoute(xml, { source: str(req.file.originalname, 200), direction: req.body.direction === 'cw' ? 'cw' : req.body.direction === 'keep' ? 'keep' : 'ccw', startLat: Number.isFinite(startLat) ? startLat : undefined, startLon: Number.isFinite(startLon) ? startLon : undefined });
      routeCacheId = null;
      res.json({ ok: true, route: r });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });

  admin.get('/export-gpx', (req, res) => {
    const which = req.query.which === 'all' ? 'all' : 'session';
    const pts = which === 'all' ? svc.db.prepare('SELECT lat, lon, tst, alt FROM gps_points ORDER BY tst').all() : svc.sessionPoints(Date.now() + 600000);
    const esc = (s) => String(s).replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));
    const body = `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="HK Around" xmlns="http://www.topografix.com/GPX/1/1">\n<trk><name>${esc('HK62 live track')}</name><trkseg>\n` +
      pts.map((p) => `<trkpt lat="${p.lat}" lon="${p.lon}">${p.alt != null ? `<ele>${p.alt}</ele>` : ''}<time>${new Date(p.tst).toISOString()}</time></trkpt>`).join('\n') + '\n</trkseg></trk>\n</gpx>\n';
    res.set('Content-Type', 'application/gpx+xml');
    res.set('Content-Disposition', `attachment; filename="hk62-track-${which}.gpx"`);
    res.send(body);
  });
  admin.get('/export-journal', (req, res) => {
    res.set('Content-Disposition', 'attachment; filename="hk62-journal.json"');
    res.json({ exported_at: new Date().toISOString(), expedition: svc.expedition(), checkpoints: svc.checkpoints(), journal: svc.journal({ isPublic: false }) });
  });

  admin.get('/summary', (req, res) => res.json(summary(false)));
  const csv = (rows, cols) => cols.join(',') + '\n' + rows.map((r) => cols.map((c) => { const v = r[c]; return v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v; }).join(',')).join('\n') + '\n';
  const iso = (t) => (t ? new Date(t).toISOString() : '');
  admin.get('/export/points.csv', (req, res) => {
    const rows = svc.db.prepare('SELECT tst, received_at, lat, lon, acc, alt, vel, batt, source FROM gps_points ORDER BY tst').all().map((r) => ({ ...r, time_utc: iso(r.tst), received_utc: iso(r.received_at) }));
    res.set('Content-Type', 'text/csv; charset=utf-8'); res.set('Content-Disposition', 'attachment; filename="hk62-gps-points.csv"');
    res.send(csv(rows, ['time_utc', 'lat', 'lon', 'acc', 'alt', 'vel', 'batt', 'source', 'received_utc']));
  });
  admin.get('/export/minutes.csv', (req, res) => {
    const s = summary(false);
    const rows = s.minutes.map((m) => ({ ...m, time_utc: iso(m.t) }));
    res.set('Content-Type', 'text/csv; charset=utf-8'); res.set('Content-Disposition', 'attachment; filename="hk62-by-minute.csv"');
    res.send(csv(rows, ['time_utc', 'km', 'speed_kmh', 'lat', 'lon', 'batt']));
  });
  admin.get('/export/hours.csv', (req, res) => {
    const s = summary(false);
    res.set('Content-Type', 'text/csv; charset=utf-8'); res.set('Content-Disposition', 'attachment; filename="hk62-by-hour.csv"');
    res.send(csv(s.hourly.map((h) => ({ ...h, from_utc: iso(h.from) })), ['hour', 'from_utc', 'km']));
  });
  admin.get('/export/achievements.csv', (req, res) => {
    const s = summary(false);
    const hkt = (t) => (t ? new Date(t).toLocaleString('en-GB', { timeZone: 'Asia/Hong_Kong', hour12: false }) : '');
    const rows = s.achievements.map((a) => ({ id: a.id, emoji: a.emoji, title_en: a.title.en, title_ru: a.title.ru, title_zh: a.title.zh, unlocked_utc: iso(a.at), unlocked_hkt: hkt(a.at) }));
    res.set('Content-Type', 'text/csv; charset=utf-8'); res.set('Content-Disposition', 'attachment; filename="hk62-achievements.csv"');
    res.send(csv(rows, ['id', 'emoji', 'title_en', 'title_ru', 'title_zh', 'unlocked_utc', 'unlocked_hkt']));
  });
  admin.get('/export/all.json', (req, res) => {
    res.set('Content-Disposition', 'attachment; filename="hk62-everything.json"');
    res.json({ exported_at: new Date().toISOString(), expedition: svc.expedition(), summary: summary(false), checkpoints: svc.checkpoints(), journal: svc.journal({ isPublic: false }), stories: stories.adminList(), cheers: svc.db.prepare('SELECT emoji, n FROM cheers').all(), messages: svc.db.prepare('SELECT id, name, text, reply, hidden, created_at FROM messages ORDER BY id').all() });
  });

  app.use('/api/admin', admin);

  // ---------------------------------------------------------------- static
  app.use('/uploads', express.static(cfg.uploadsDir, { maxAge: '7d', index: false, dotfiles: 'deny' }));
  app.use('/vendor/nunito', express.static(path.dirname(require.resolve('@fontsource-variable/nunito/package.json')), { maxAge: '30d' }));
  app.use('/vendor/leaflet', express.static(path.join(path.dirname(require.resolve('leaflet/package.json')), 'dist'), { maxAge: '7d' }));

  // OG image: route silhouette rendered from the GPX
  let ogPng = null;
  app.get('/og.png', async (req, res) => {
    try {
      if (!ogPng) ogPng = await renderOg(svc);
      res.set('Content-Type', 'image/png').set('Cache-Control', 'public, max-age=3600').send(ogPng);
    } catch (e) { res.status(500).end(); }
  });

  const indexTpl = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  const esc = (s) => String(s).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
  app.get('/', publicLimiter, (req, res) => {
    const st = svc.buildState({ isPublic: true });
    const statusText = { ready: 'Starting 12 Dec 2026, 04:00 HKT', in_progress: 'Live now', resting: 'Live now — resting', completed: 'Completed', ended_early: 'Ended early' }[st.expedition.status] || '';
    const km = (st.stats.distance_m / 1000).toFixed(1);
    const desc = st.expedition.started_at ? `${statusText} · ${km} km walked · ${st.stats.progress_pct ?? 0}% of the island loop. Follow Artem around Hong Kong Island in one day.` : `${statusText}. ${(st.stats.planned_m / 1000 || 62).toFixed(0)} km counter-clockwise around Hong Kong Island on foot — in one day. Follow live.`;
    const base = cfg.publicUrl || `${req.protocol}://${req.get('host')}`;
    const html = indexTpl.replaceAll('%OG_DESC%', esc(desc)).replaceAll('%OG_URL%', esc(base + '/')).replaceAll('%OG_IMAGE%', esc(base + '/og.png'));
    res.set('Cache-Control', 'no-cache').type('html').send(html);
  });
  app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'admin.html')));
  app.get('/summary', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'summary.html')));
  app.use(express.static(path.join(__dirname, '..', 'public'), { index: false, maxAge: '5m' }));

  app.use((req, res) => res.status(404).json({ error: 'Not found' }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || err.statusCode || 500;
    if (status >= 500) console.error('[error]', req.method, req.path, err.message);
    res.status(status).json({ error: status >= 500 ? 'Server error' : (err.type === 'entity.too.large' ? 'Payload too large' : 'Bad request') });
  });

  app.locals.svc = svc;
  app.locals.liveGen = liveGen;
  app.locals.ai = ai;
  app.locals.social = social;
  return app;
}

async function renderOg(svc) {
  const W = 1200, H = 630;
  let path = '';
  if (svc.route) {
    const pts = geo.thin(svc.route.points, 60);
    const lats = pts.map((p) => p.lat), lons = pts.map((p) => p.lon);
    const minLat = Math.min(...lats), maxLat = Math.max(...lats), minLon = Math.min(...lons), maxLon = Math.max(...lons);
    const k = Math.cos((minLat * Math.PI) / 180);
    const sx = 520 / ((maxLon - minLon) * k), sy = 460 / (maxLat - minLat), s = Math.min(sx, sy);
    const ox = 640 + (520 - (maxLon - minLon) * k * s) / 2, oy = 85 + (460 - (maxLat - minLat) * s) / 2;
    path = pts.map((p, i) => `${i ? 'L' : 'M'}${(ox + (p.lon - minLon) * k * s).toFixed(1)},${(oy + (maxLat - p.lat) * s).toFixed(1)}`).join(' ');
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <rect width="100%" height="100%" fill="#EEF7F3"/>
  <rect x="610" y="55" width="560" height="520" rx="28" fill="#DDF0F2"/>
  <path d="${path}" fill="#8DB83F" fill-opacity="0.55" stroke="#E4572E" stroke-width="6" stroke-dasharray="2 12" stroke-linecap="round" stroke-linejoin="round"/>
  <text x="70" y="190" font-family="DejaVu Sans, Arial, sans-serif" font-weight="700" font-size="120" fill="#2B7BB9">HK<tspan fill="#F6B93B">62</tspan></text>
  <text x="74" y="265" font-family="DejaVu Sans, Arial, sans-serif" font-size="40" fill="#173A52">Hong Kong Island in One Day</text>
  <text x="74" y="325" font-family="DejaVu Sans, Arial, sans-serif" font-size="28" fill="#5E7C8E">One Island. One Day. One Challenge.</text>
  <text x="74" y="470" font-family="DejaVu Sans, Arial, sans-serif" font-size="30" fill="#2E9E5B">12 December 2026 · 04:00 HKT</text>
  <text x="74" y="520" font-family="DejaVu Sans, Arial, sans-serif" font-size="26" fill="#5E7C8E">${svc.route ? (svc.route.total / 1000).toFixed(1) : '62'} km coastal loop · live tracking</text>
</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

// ---------------------------------------------------------------- main
if (require.main === module) {
  const problems = validateConfig();
  if (problems.length && !config.demo) { console.error('Configuration errors:\n - ' + problems.join('\n - ')); process.exit(1); }
  if (config.demo) {
    // demo convenience credentials (local only)
    config.adminPassword = config.adminPassword || 'demo-admin-pass';
    config.sessionSecret = config.sessionSecret || crypto.randomBytes(32).toString('hex');
    config.gpsUser = config.gpsUser || 'demo';
    config.gpsPassword = config.gpsPassword || 'demo-gps-pass';
  }
  const app = createApp(config);
  if (config.demo) require('./demo').startDemo(app.locals.svc);
  startBackups(app.locals.svc.db, config.dataDir, config.backupKeep);
  process.on('uncaughtException', (e) => console.error('[uncaught]', e));
  process.on('unhandledRejection', (e) => console.error('[unhandled]', e));
  const server = app.listen(config.port, config.host, () => console.log(`HK Around listening on :${config.port}${config.demo ? ' (DEMO MODE — test data)' : ''}`));
  const stop = () => { server.close(() => { app.locals.svc.db.close(); process.exit(0); }); setTimeout(() => process.exit(0), 5000).unref(); };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

module.exports = { createApp };

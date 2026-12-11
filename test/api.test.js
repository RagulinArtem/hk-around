'use strict';
// End-to-end API tests: node --test test/
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROUTE = path.join(__dirname, '..', 'data', 'route.gpx');

function makeCfg(dir) {
  const { config } = require('../src/config');
  return {
    ...config, demo: false, prod: false, requireHttps: false, dataDir: dir,
    dbFile: path.join(dir, 'hk62.sqlite'), uploadsDir: path.join(dir, 'uploads'), routeGpx: ROUTE,
    adminPassword: 'admin-test-password', sessionSecret: 'x'.repeat(40), gpsUser: 'artem', gpsPassword: 'gps-test-password', generatorToken: 'g'.repeat(32),
  };
}

async function boot(cfg) {
  const { createApp } = require('../src/server');
  const app = createApp(cfg);
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  return { app, server, base, svc: app.locals.svc, close: () => new Promise((r) => { server.close(() => { app.locals.svc.db.close(); r(); }); }) };
}

const gpsAuth = 'Basic ' + Buffer.from('artem:gps-test-password').toString('base64');
const post = (base, url, body, headers = {}) => fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });

async function login(base) {
  const r = await post(base, '/api/admin/login', { password: 'admin-test-password' });
  assert.equal(r.status, 200);
  const cookie = r.headers.get('set-cookie').split(';')[0];
  return { Cookie: cookie, 'X-HK-Admin': '1' };
}

test('HK62 end-to-end', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hk62-'));
  const cfg = makeCfg(dir);
  let ctx = await boot(cfg);
  const { base } = ctx;
  let admin;

  await t.test('health + route loaded from GPX, counter-clockwise from Pok Fu Lam', async () => {
    const h = await (await fetch(base + '/health')).json();
    assert.equal(h.ok, true); assert.equal(h.route, true);
    const r = await (await fetch(base + '/api/public/route')).json();
    assert.equal(r.available, true);
    assert.ok(r.total_m > 55000 && r.total_m < 66000, 'length ' + r.total_m);
    assert.ok(r.points.length > 500);
    // first checkpoint (Aberdeen) comes before Stanley => counter-clockwise
    const ab = r.checkpoints.find((c) => c.name === 'Aberdeen'), st = r.checkpoints.find((c) => c.name === 'Stanley');
    assert.ok(ab.route_m < st.route_m);
    const fin = r.checkpoints.find((c) => c.is_finish);
    assert.equal(fin.route_m, r.total_m);
  });

  await t.test('index has Open Graph tags', async () => {
    const html = await (await fetch(base + '/')).text();
    assert.match(html, /og:image" content="http:\/\/127\.0\.0\.1:\d+\/og\.png"/);
    const og = await fetch(base + '/og.png');
    assert.equal(og.status, 200); assert.equal(og.headers.get('content-type'), 'image/png');
  });

  await t.test('unauthorized users cannot change data', async () => {
    assert.equal((await post(base, '/api/admin/action', { action: 'start' })).status, 401);
    assert.equal((await post(base, '/api/admin/location', { lat: 22.25, lon: 114.15 })).status, 401);
    assert.equal((await post(base, '/api/admin/journal', { type: 'note', title: 'x' })).status, 401);
    assert.equal((await fetch(base + '/api/admin/state')).status, 401);
    assert.equal((await post(base, '/api/owntracks', { _type: 'location', lat: 22.25, lon: 114.15, tst: 1 })).status, 401);
    assert.equal((await post(base, '/api/owntracks', { _type: 'location' }, { Authorization: 'Basic ' + Buffer.from('artem:wrong').toString('base64') })).status, 401);
    assert.equal((await post(base, '/api/admin/login', { password: 'nope' })).status, 401);
    admin = await login(base);
    // CSRF header required
    const r = await post(base, '/api/admin/action', { action: 'start' }, { Cookie: admin.Cookie });
    assert.equal(r.status, 403);
  });

  const route = ctx.svc.route;
  const { pointAt } = require('../src/geo');
  const now = Date.now();
  const startAt = now - 3 * 3600e3;

  await t.test('OwnTracks payload is stored, deduplicated; non-location ignored; before start not published', async () => {
    const p0 = pointAt(route, 100);
    const pre = { _type: 'location', lat: p0.lat, lon: p0.lon, tst: Math.floor((startAt - 3600e3) / 1000), acc: 10, batt: 90, tid: 'ar' };
    let r = await post(base, '/api/owntracks', pre, { Authorization: gpsAuth });
    assert.equal(r.status, 200); assert.deepEqual(await r.json(), []);
    assert.equal(r.headers.get('x-hk-stored'), '1');
    r = await post(base, '/api/owntracks', pre, { Authorization: gpsAuth });
    assert.equal(r.headers.get('x-hk-stored'), '0', 'duplicate ignored');
    r = await post(base, '/api/owntracks', { _type: 'transition', event: 'enter' }, { Authorization: gpsAuth });
    assert.equal(r.status, 200); assert.deepEqual(await r.json(), []);
    r = await post(base, '/api/owntracks', { _type: 'location', lat: 999, lon: 114, tst: Math.floor(now / 1000) }, { Authorization: gpsAuth });
    assert.equal(r.headers.get('x-hk-stored'), '0', 'invalid coords rejected');
    const big = await fetch(base + '/api/owntracks', { method: 'POST', headers: { Authorization: gpsAuth, 'Content-Type': 'application/json' }, body: JSON.stringify({ _type: 'location', pad: 'x'.repeat(100000) }) });
    assert.equal(big.status, 413);
    const n = ctx.svc.db.prepare('SELECT COUNT(*) n FROM gps_points').get().n;
    assert.equal(n, 1);
    const pub = await (await fetch(base + '/api/public/state')).json();
    assert.equal(pub.track.length, 0); assert.equal(pub.last_location, null);
  });

  await t.test('admin starts challenge', async () => {
    const r = await post(base, '/api/admin/action', { action: 'start' }, admin);
    assert.equal(r.status, 200);
    // backdate start for the simulation
    ctx.svc.db.prepare('UPDATE expeditions SET started_at = ? WHERE id = 1').run(startAt);
    ctx.svc.invalidate();
    assert.equal((await post(base, '/api/admin/action', { action: 'start' }, admin)).status, 409);
  });

  await t.test('walk simulation: distance, progress, delay, privacy, out-of-order delivery', async () => {
    // 3h at 1.4 m/s, one point every 30 s, sent in shuffled order
    const pts = [];
    for (let t2 = startAt + 30000; t2 <= now - 60000; t2 += 30000) {
      const m = ((t2 - startAt) / 1000) * 1.4;
      const p = pointAt(route, m);
      pts.push({ _type: 'location', lat: p.lat, lon: p.lon, tst: Math.floor(t2 / 1000), acc: 12, vel: 5, batt: 80 });
    }
    // add a GPS glitch far away
    pts.push({ _type: 'location', lat: 22.30, lon: 114.30, tst: Math.floor((startAt + 3600e3 + 15000) / 1000), acc: 15 });
    const shuffled = pts.slice().sort(() => Math.random() - 0.5);
    for (let i = 0; i < shuffled.length; i += 50) {
      const r = await post(base, '/api/owntracks', shuffled.slice(i, i + 50), { Authorization: gpsAuth });
      assert.equal(r.status, 200);
    }
    const adm = await (await fetch(base + '/api/admin/state', { headers: admin })).json();
    const expected = 3 * 3600 * 1.4 - 60 * 1.4;
    assert.ok(Math.abs(adm.stats.route_pos_m - expected) < 400, `route pos ${adm.stats.route_pos_m} vs ${expected}`);
    assert.ok(adm.stats.distance_m > expected * 0.9 && adm.stats.distance_m < expected * 1.05, `distance ${adm.stats.distance_m}`);
    assert.equal(adm.stats.route_skipped_m, 0);
    assert.ok(adm.stats.eta, 'eta available');
    assert.ok(adm.checkpoints.find((c) => c.name === 'Aberdeen').status === 'reached');

    const pub = await (await fetch(base + '/api/public/state')).json();
    // public data is delayed: last public point must be older than delay
    assert.ok(pub.last_location.tst <= Date.now() - 12 * 60000, 'public last point delayed');
    assert.ok(pub.stats.route_pos_m < adm.stats.route_pos_m - 500, 'public progress delayed');
    // no real-time position anywhere in the public state (route geometry itself is public)
    const { haversine: hv } = require('../src/geo');
    const exact = adm.last_received;
    const pubPts = pub.track.flat().concat(pub.last_location ? [[pub.last_location.lat, pub.last_location.lon]] : []);
    assert.ok(exact);
    const recent = ctx.svc.db.prepare('SELECT lat, lon FROM gps_points WHERE tst > ?').all(Date.now() - 12 * 60000 + 5000);
    assert.ok(recent.length > 10);
    for (const [la, lo] of pubPts) for (const r of recent) assert.ok(hv(la, lo, r.lat, r.lon) > 3, 'real-time position leaked');
    // privacy zone: no public track point within radius of start
    const { haversine } = require('../src/geo');
    for (const seg of pub.track) for (const [la, lo] of seg) assert.ok(haversine(la, lo, route.points[0].lat, route.points[0].lon) >= 500);
    assert.equal(pub.stats.off_route_m, null);
    assert.equal(pub.settings, undefined);
  });

  await t.test('manual location + journal entry; private entries hidden; milestones auto-created', async () => {
    const p = pointAt(route, 15500);
    let r = await post(base, '/api/admin/location', { lat: p.lat, lon: p.lon, acc: 8, note: 'Manual fix' }, admin);
    assert.equal(r.status, 200);
    r = await post(base, '/api/admin/journal', { type: 'breakfast', title: 'Breakfast in Stanley', description: '<script>alert(1)</script> Завтрак 早餐', ts: Date.now() - 20 * 60000 }, admin);
    assert.equal(r.status, 200);
    r = await post(base, '/api/admin/journal', { type: 'note', title: 'secret', visibility: 'private', ts: Date.now() - 20 * 60000 }, admin);
    assert.equal(r.status, 200);
    r = await post(base, '/api/admin/journal', { type: 'note', title: 'fresh', ts: Date.now() }, admin);
    assert.equal((await post(base, '/api/admin/journal', { type: 'bogus', title: 'x' }, admin)).status, 400);
    assert.equal((await post(base, '/api/admin/journal', { type: 'note', title: 'x', external_url: 'javascript:alert(1)' }, admin)).status, 400);
    const offlineJournal = { type: 'note', title: 'Offline note', client_id: 'offline_test_123456789' };
    const firstOffline = await post(base, '/api/admin/journal', offlineJournal, admin);
    const secondOffline = await post(base, '/api/admin/journal', offlineJournal, admin);
    assert.equal(firstOffline.status, 200); assert.equal(secondOffline.status, 200);
    assert.equal((await firstOffline.clone().json()).id, (await secondOffline.json()).id, 'offline replay is idempotent');
    const pubJ = await (await fetch(base + '/api/public/journal')).json();
    assert.ok(pubJ.find((j) => j.title === 'Breakfast in Stanley'));
    assert.ok(!pubJ.find((j) => j.title === 'secret'), 'private hidden');
    assert.ok(!pubJ.find((j) => j.title === 'fresh'), 'fresh entry delayed');
    const admJ = await (await fetch(base + '/api/admin/journal', { headers: admin })).json();
    assert.ok(admJ.find((j) => j.auto_key === 'milestone_10'), 'milestone 10 km');
    // delete milestone; it must not come back
    const ms = admJ.find((j) => j.auto_key === 'milestone_10');
    assert.equal((await fetch(base + `/api/admin/journal/${ms.id}`, { method: 'DELETE', headers: admin })).status, 200);
    ctx.svc.afterIngest();
    const admJ2 = await (await fetch(base + '/api/admin/journal', { headers: admin })).json();
    assert.ok(!admJ2.find((j) => j.auto_key === 'milestone_10'));
  });

  await t.test('audience: cheers, messages, moderation, abuse limits; AI degrades gracefully', async () => {
    let r = await post(base, '/api/public/cheer', { emoji: '🔥' });
    assert.equal(r.status, 200);
    assert.equal((await r.json()).cheers['🔥'], 1);
    assert.equal((await post(base, '/api/public/cheer', { emoji: '<b>' })).status, 400);
    r = await post(base, '/api/public/message', { name: '<img src=x onerror=alert(1)>', text: 'Давай, Артём! 加油！', lang: 'ru' });
    assert.equal(r.status, 200, await r.clone().text());
    assert.equal((await post(base, '/api/public/message', { name: 'spam', text: 'visit www.spam.com now' })).status, 400);
    assert.equal((await post(base, '/api/public/message', { name: 'x', text: '' })).status, 400);
    assert.equal((await post(base, '/api/public/message', { name: 'x', text: 'y'.repeat(5000) })).status, 413);
    await post(base, '/api/public/message', { text: 'two' });
    await post(base, '/api/public/message', { text: 'three' });
    assert.equal((await post(base, '/api/public/message', { text: 'four' })).status, 429, 'per-sender limit');
    let soc = await (await fetch(base + '/api/public/social')).json();
    const m = soc.messages.find((x) => x.text.startsWith('Давай'));
    assert.ok(m); assert.equal(m.ip_hash, undefined, 'no ip hash in public');
    // admin reply + hide
    assert.equal((await fetch(base + `/api/admin/messages/${m.id}`, { method: 'PUT', headers: { ...admin, 'Content-Type': 'application/json' }, body: JSON.stringify({ reply: 'Спасибо!' }) })).status, 200);
    soc = await (await fetch(base + '/api/public/social')).json();
    assert.equal(soc.messages.find((x) => x.id === m.id).reply, 'Спасибо!');
    await fetch(base + `/api/admin/messages/${m.id}`, { method: 'PUT', headers: { ...admin, 'Content-Type': 'application/json' }, body: JSON.stringify({ hidden: true }) });
    soc = await (await fetch(base + '/api/public/social')).json();
    assert.ok(!soc.messages.find((x) => x.id === m.id), 'hidden message not public');
    // unauthenticated moderation is refused
    assert.equal((await fetch(base + `/api/admin/messages/${m.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: '{"hidden":false}' })).status, 401);
    // POIs and AI fallback (no key configured => 503, page keeps working)
    const rt = await (await fetch(base + '/api/public/route')).json();
    assert.ok(rt.pois.length >= 15 && rt.pois.every((p) => p.name.en && p.name.ru && p.name.zh));
    const kmOrder = rt.pois.map((p) => p.route_m).filter((x) => x != null);
    assert.ok(kmOrder.length >= 15);
    assert.equal((await fetch(base + '/api/public/poi/stanley/ai?lang=ru')).status, 503);
    assert.equal((await fetch(base + '/api/public/poi/nope/ai')).status, 404);
    // GPS ingestion still fine
    r = await post(base, '/api/owntracks', { _type: 'location', lat: 22.25, lon: 114.15, tst: Math.floor(Date.now() / 1000) - 5 }, { Authorization: gpsAuth });
    assert.equal(r.status, 200);
  });

  await t.test('stories: curated list, generator token, validation, drip unlock, admin hide', async () => {
    let r = await fetch(base + '/api/public/stories');
    assert.equal(r.status, 200);
    const curated = await r.json();
    assert.ok(curated.length >= 20, 'curated stories present');
    const cfgPub = await (await fetch(base + '/api/public/config')).json();
    assert.ok(Array.isArray(cfgPub.guides) && cfgPub.guides.length > 3);
    // generator endpoint needs bearer token
    const item = { sid: 'ai-test-1', kind: 'ai', lat: 22.245, lon: 114.155, title: { en: 'Test AI', ru: 'Тест' }, body: { en: 'Body', ru: 'Текст' } };
    assert.equal((await post(base, '/api/gen/stories', { items: [item] })).status, 401);
    assert.equal((await post(base, '/api/gen/stories', { items: [item] }, { Authorization: 'Bearer wrong' })).status, 401);
    const G = { Authorization: 'Bearer ' + 'g'.repeat(32) };
    const far = { ...item, sid: 'ai-test-far', unlock_km: 58 };
    const bad = [{ ...item, sid: 'x1', lat: 40, lon: 10 }, { ...item, sid: 'x2', link: 'javascript:alert(1)' }, { ...item, sid: 'x3', body: {} }, { ...item, sid: 'x4', kind: 'evil' }];
    r = await post(base, '/api/gen/stories', { items: [item, item, far, ...bad] }, G);
    assert.equal(r.status, 200);
    const gj = await r.json();
    assert.equal(gj.added, 2, 'dedupe by sid + reject invalid');
    const pub = await (await fetch(base + '/api/public/stories')).json();
    assert.ok(pub.find((s) => s.title.en === 'Test AI'));
    assert.ok(!pub.find((s) => s.sid === 'ai-test-far' || (s.title && s.title.en === 'Test AI' && s.unlock_m > 50000)), 'far story locked');
    // admin personal moment + hide
    r = await post(base, '/api/admin/stories', { kind: 'personal', title: { en: 'Hi', ru: 'Привет' }, body: { en: 'x', ru: 'x' }, use_last_location: true }, admin);
    assert.equal(r.status, 200);
    const list = await (await fetch(base + '/api/admin/stories', { headers: admin })).json();
    const mine = list.find((s) => s.title.en === 'Hi');
    assert.ok(mine);
    r = await fetch(base + `/api/admin/stories/${mine.id}`, { method: 'PUT', headers: { ...admin, 'Content-Type': 'application/json' }, body: JSON.stringify({ hidden: true }) });
    assert.equal(r.status, 200);
    const pub2 = await (await fetch(base + '/api/public/stories')).json();
    assert.ok(!pub2.find((s) => s.title.en === 'Hi'), 'hidden story not public');
    assert.equal((await fetch(base + '/api/admin/stories')).status, 401);
  });

  await t.test('analytics: public summary has no coordinates, admin exports are complete', async () => {
    let r = await fetch(base + '/api/public/summary');
    assert.equal(r.status, 200);
    const pub = await r.json();
    assert.ok(pub.totals.km > 1, 'distance computed');
    assert.ok(pub.hourly.length >= 1 && pub.minutes.length > 10);
    assert.ok(pub.minutes.every((m) => m.lat === undefined && m.lon === undefined), 'no positions in public summary');
    assert.ok(pub.achievements.find((a) => a.id === 'first-step').at, 'first-step unlocked');
    assert.equal((await fetch(base + '/api/admin/summary')).status, 401);
    assert.equal((await fetch(base + '/api/admin/export/points.csv')).status, 401);
    const adm = await (await fetch(base + '/api/admin/summary', { headers: admin })).json();
    assert.ok(adm.minutes.some((m) => m.lat != null));
    const csvText = await (await fetch(base + '/api/admin/export/points.csv', { headers: admin })).text();
    const n = ctx.svc.db.prepare('SELECT COUNT(*) n FROM gps_points').get().n;
    assert.equal(csvText.trim().split('\n').length, n + 1, 'every stored point exported');
    for (const u of ['minutes.csv', 'hours.csv', 'achievements.csv', 'all.json']) assert.equal((await fetch(base + '/api/admin/export/' + u, { headers: admin })).status, 200, u);
    const everything = await (await fetch(base + '/api/admin/export/all.json', { headers: admin })).json();
    assert.ok(Array.isArray(everything.stories), 'full JSON includes quest stories');
  });

  await t.test('pause sharing freezes public data', async () => {
    await post(base, '/api/admin/action', { action: 'pause_sharing' }, admin);
    ctx.svc.invalidate();
    const pub = await (await fetch(base + '/api/public/state')).json();
    assert.equal(pub.sharing.paused, true);
    await post(base, '/api/admin/action', { action: 'resume_sharing' }, admin);
  });

  await t.test('photo upload strips EXIF and compresses', async () => {
    const sharp = require('sharp');
    const img = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: '#336699' } }).jpeg().withExif({ IFD0: { Copyright: 'test' } }).toBuffer();
    const fd = new FormData();
    fd.append('photo', new Blob([img], { type: 'image/jpeg' }), 'a.jpg');
    fd.append('title', 'Dragon\'s Back');
    const r = await fetch(base + '/api/admin/upload', { method: 'POST', headers: admin, body: fd });
    const j = await r.json();
    assert.equal(r.status, 200, JSON.stringify(j));
    const meta = await sharp(path.join(cfg.uploadsDir, j.photo)).metadata();
    assert.ok(meta.width <= 2048); assert.equal(meta.exif, undefined);
    const bad = new FormData(); bad.append('photo', new Blob([Buffer.from('not an image')], { type: 'image/jpeg' }), 'x.jpg');
    assert.equal((await fetch(base + '/api/admin/upload', { method: 'POST', headers: admin, body: bad })).status, 400);
  });

  await t.test('stage skip, finish, GPX export', async () => {
    assert.equal((await post(base, '/api/admin/action', { action: 'skip_stage', note: 'weather' }, admin)).status, 200);
    assert.equal((await post(base, '/api/admin/action', { action: 'finish' }, admin)).status, 200);
    const adm = await (await fetch(base + '/api/admin/state', { headers: admin })).json();
    assert.equal(adm.expedition.status, 'completed');
    assert.ok(adm.checkpoints.some((c) => c.status === 'skipped'));
    const gpx = await (await fetch(base + '/api/admin/export-gpx', { headers: admin })).text();
    assert.match(gpx, /<trkpt lat=/);
    const { parseGpx } = require('../src/geo');
    assert.ok(parseGpx(gpx).points.length > 300);
    // malicious XML is rejected
    const fd = new FormData();
    fd.append('gpx', new Blob(['<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "aaaa">]><gpx>&a;</gpx>']), 'evil.gpx');
    fd.append('kind', 'final');
    assert.equal((await fetch(base + '/api/admin/import-gpx', { method: 'POST', headers: admin, body: fd })).status, 400);
    // final (Strava) import kept separate from live data
    const fd2 = new FormData(); fd2.append('gpx', new Blob([gpx]), 'strava.gpx'); fd2.append('kind', 'final');
    assert.equal((await fetch(base + '/api/admin/import-gpx', { method: 'POST', headers: admin, body: fd2 })).status, 200);
  });

  const before = ctx.svc.db.prepare('SELECT COUNT(*) n FROM gps_points').get().n;
  await ctx.close();

  await t.test('data persists after restart', async () => {
    ctx = await boot(cfg);
    const n = ctx.svc.db.prepare('SELECT COUNT(*) n FROM gps_points').get().n;
    assert.equal(n, before);
    const a2 = await login(ctx.base);
    const adm = await (await fetch(ctx.base + '/api/admin/state', { headers: a2 })).json();
    assert.equal(adm.expedition.status, 'completed');
    assert.ok(adm.imported);
  });
  await ctx.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

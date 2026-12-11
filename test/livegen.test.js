'use strict';
// Live story generator against a mock OpenRouter-compatible gateway (incl. garbage + timeouts).
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

test('live generator adds drip stories, survives bad AI output', async () => {
  let mode = 'good';
  const mock = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => {
      assert.equal(req.headers.authorization, 'Bearer gw-token');
      if (mode === 'down') { res.writeHead(502); return res.end(); }
      const content = mode === 'garbage' ? 'not json at all' : JSON.stringify({ items: [
        { kind: 'legend', title: { en: 'Mock legend', ru: 'Легенда', zh: '傳說' }, body: { en: 'Body', ru: 'Текст', zh: '內容' } },
        { kind: 'stat', title: { en: 'Mock stat' }, body: { en: 'Numbers' } },
      ] });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ model: 'mock', choices: [{ message: { content } }] }));
    });
  });
  await new Promise((r) => mock.listen(0, '127.0.0.1', r));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hkgen-'));
  const { config } = require('../src/config');
  const cfg = { ...config, demo: false, prod: false, dataDir: dir, dbFile: path.join(dir, 'db.sqlite'), uploadsDir: path.join(dir, 'up'), routeGpx: path.join(__dirname, '..', 'data', 'route.gpx'),
    adminPassword: 'x'.repeat(12), sessionSecret: 'y'.repeat(40), gpsUser: 'a', gpsPassword: 'b'.repeat(12), openrouterKey: 'gw-token', openrouterBase: `http://127.0.0.1:${mock.address().port}/api/v1`, liveGen: false };
  const { createApp } = require('../src/server');
  const app = createApp(cfg);
  const gen = app.locals.liveGen;
  await gen.tick();
  const rows = app.locals.svc.db.prepare("SELECT * FROM stories WHERE source='ai'").all();
  assert.equal(rows.length, 2);
  assert.ok(rows.every((r) => r.unlock_m != null), 'pre-start stories are drip-locked');
  mode = 'garbage'; await gen.tick();
  mode = 'down'; await gen.tick();
  assert.equal(app.locals.svc.db.prepare("SELECT COUNT(*) n FROM stories WHERE source='ai'").get().n, 2);
  app.locals.svc.db.close(); mock.close();
});

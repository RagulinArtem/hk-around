'use strict';
// Hourly online SQLite backups into data/backups, keeping the newest N. Never throws.
const fs = require('fs');
const path = require('path');

function startBackups(db, dataDir, keep = 72, everyMs = 3600e3) {
  const dir = path.join(dataDir, 'backups');
  let running = false;
  async function run() {
    if (running) return;
    running = true;
    try {
      fs.mkdirSync(dir, { recursive: true });
      const ts = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-');
      const file = path.join(dir, `hk62-${ts}.sqlite`);
      await db.backup(file);
      const files = fs.readdirSync(dir).filter((f) => /^hk62-.*\.sqlite$/.test(f)).sort();
      for (const f of files.slice(0, Math.max(0, files.length - keep))) fs.rmSync(path.join(dir, f), { force: true });
    } catch (e) {
      console.error('[backup] failed:', e.message);
    } finally { running = false; }
  }
  setTimeout(run, 60e3).unref();
  setInterval(run, everyMs).unref();
  return run;
}

module.exports = { startBackups };

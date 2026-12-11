'use strict';
const Database = require('better-sqlite3');
const fs = require('fs');
const path = require('path');

function openDb(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  db.exec(`
  CREATE TABLE IF NOT EXISTS expeditions (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'ready',          -- ready | in_progress | resting | completed | ended_early
    planned_start INTEGER,
    started_at INTEGER,
    finished_at INTEGER,
    status_changed_at INTEGER,
    is_demo INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS gps_points (
    id INTEGER PRIMARY KEY,
    source TEXT NOT NULL,                           -- owntracks | manual | demo
    lat REAL NOT NULL, lon REAL NOT NULL,
    tst INTEGER NOT NULL,                           -- device fix time (ms)
    received_at INTEGER NOT NULL,                   -- server receive time (ms)
    acc REAL, alt REAL, vel REAL, batt REAL, tid TEXT,
    UNIQUE(source, tst, lat, lon)
  );
  CREATE INDEX IF NOT EXISTS gps_tst ON gps_points(tst);
  CREATE TABLE IF NOT EXISTS imported_points (
    id INTEGER PRIMARY KEY, track_id INTEGER NOT NULL, seq INTEGER NOT NULL,
    lat REAL NOT NULL, lon REAL NOT NULL, ele REAL, tst INTEGER
  );
  CREATE TABLE IF NOT EXISTS route_metadata (
    id INTEGER PRIMARY KEY,
    kind TEXT NOT NULL DEFAULT 'route',             -- route | final_import
    name TEXT, source TEXT,
    total_m REAL, reversed INTEGER, rotated_from INTEGER,
    elevation_gain REAL, elevation_json TEXT,
    points_json TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS checkpoints (
    id INTEGER PRIMARY KEY,
    seq INTEGER NOT NULL,
    name TEXT NOT NULL,
    stage_title TEXT,
    stage_route TEXT,
    target_time TEXT,
    planned_km REAL,
    route_m REAL,
    lat REAL, lon REAL,
    manual_status TEXT,                            -- null | confirmed | skipped
    manual_at INTEGER,
    is_finish INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS journal_entries (
    id INTEGER PRIMARY KEY,
    type TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    photo TEXT,
    external_url TEXT,
    checkpoint_id INTEGER,
    lat REAL, lon REAL,
    visibility TEXT NOT NULL DEFAULT 'public',
    ts INTEGER NOT NULL,
    auto_key TEXT UNIQUE,
    deleted INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS journal_ts ON journal_entries(ts);
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    text TEXT NOT NULL,
    emoji TEXT,
    lang TEXT,
    ip_hash TEXT,
    hidden INTEGER NOT NULL DEFAULT 0,
    reply TEXT,
    reply_at INTEGER,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS messages_created ON messages(created_at);
  CREATE TABLE IF NOT EXISTS cheers (emoji TEXT PRIMARY KEY, n INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS stories (
    id INTEGER PRIMARY KEY,
    sid TEXT UNIQUE,
    kind TEXT NOT NULL,
    lat REAL, lon REAL,
    title_json TEXT NOT NULL,
    body_json TEXT NOT NULL,
    link TEXT, photo TEXT,
    source TEXT NOT NULL DEFAULT 'admin',
    unlock_m REAL,
    hidden INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS ai_cache (key TEXT PRIMARY KEY, text TEXT NOT NULL, model TEXT, created_at INTEGER NOT NULL);
  `);
  return db;
}

function makeSettings(db) {
  const get = db.prepare('SELECT value FROM settings WHERE key = ?');
  const set = db.prepare('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  return {
    get(key, def) { const r = get.get(key); if (!r) return def; try { return JSON.parse(r.value); } catch { return def; } },
    set(key, value) { set.run(key, JSON.stringify(value)); },
  };
}

module.exports = { openDb, makeSettings };

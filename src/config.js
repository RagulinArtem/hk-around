'use strict';
const path = require('path');

const env = process.env;
const num = (v, d) => (v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d);
const bool = (v, d) => (v === undefined || v === '' ? d : /^(1|true|yes|on)$/i.test(v));

const DEMO = bool(env.DEMO_MODE, false);
const DATA_DIR = path.resolve(env.DATA_DIR || path.join(__dirname, '..', 'data'));
const PROD = env.NODE_ENV === 'production';

const config = {
  port: num(env.PORT, 8080),
  host: env.HOST || '0.0.0.0',
  prod: PROD,
  demo: DEMO,
  dataDir: DATA_DIR,
  dbFile: path.join(DATA_DIR, DEMO ? 'demo.sqlite' : 'hk62.sqlite'),
  uploadsDir: path.join(DATA_DIR, DEMO ? 'uploads-demo' : 'uploads'),
  routeGpx: env.ROUTE_GPX_PATH || path.join(DATA_DIR, 'route.gpx'),
  bundledRouteGpx: path.join(__dirname, '..', 'route', 'route.gpx'),
  adminPassword: env.ADMIN_PASSWORD || '',
  sessionSecret: env.SESSION_SECRET || '',
  gpsUser: env.GPS_USER || '',
  gpsPassword: env.GPS_PASSWORD || '',
  requireHttps: bool(env.REQUIRE_HTTPS, PROD),
  trustProxy: env.TRUST_PROXY || 'loopback, linklocal, uniquelocal',
  publicUrl: (env.PUBLIC_URL || '').replace(/\/$/, ''),
  publicDelayMin: num(env.PUBLIC_DELAY_MINUTES, 12),
  privacyRadiusM: num(env.PRIVACY_RADIUS_M, 500),
  // public start/finish point — a public place in Pok Fu Lam, NOT a private address
  startLat: num(env.START_LAT, 22.2625),
  startLon: num(env.START_LON, 114.1272),
  // optional extra private zone (e.g. accommodation) — never published
  homeLat: num(env.HOME_LAT, NaN),
  homeLon: num(env.HOME_LON, NaN),
  homeRadiusM: num(env.HOME_RADIUS_M, 600),
  plannedStart: env.PLANNED_START || '2026-12-12T04:00:00+08:00',
  participant: env.PARTICIPANT_NAME || 'Artem',
  // CARTO basemaps now require an API key -> ignore an old CARTO URL and fall back to OpenStreetMap
  tileUrl: env.TILE_URL && !/cartocdn\.com/.test(env.TILE_URL) ? env.TILE_URL : 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  tileAttribution: env.TILE_ATTRIBUTION && !/carto/i.test(env.TILE_ATTRIBUTION) ? env.TILE_ATTRIBUTION : '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  tileSubdomains: env.TILE_SUBDOMAINS || 'abc',
  topoTileUrl: env.TOPO_TILE_URL || 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
  topoAttribution: env.TOPO_TILE_ATTRIBUTION || 'Map data &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, SRTM | Style &copy; <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)',
  // optional AI (OpenRouter). Site works fully without it.
  openrouterKey: env.OPENROUTER_API_KEY || '',
  openrouterBase: (env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1').replace(/\/$/, ''),
  liveGen: env.LIVE_GEN !== 'false',
  liveGenMinutes: Number(env.LIVE_GEN_MINUTES || 12),
  openrouterModels: (env.OPENROUTER_MODEL || 'openai/gpt-4o-mini,anthropic/claude-3.5-haiku').split(',').map((s) => s.trim()).filter(Boolean),
  aiHourlyLimit: num(env.AI_HOURLY_LIMIT, 40),
  messagesDailyLimit: num(env.MESSAGES_DAILY_LIMIT, 500),
  backupKeep: num(env.BACKUP_KEEP, 72),
  generatorToken: env.GENERATOR_TOKEN || '',
  maxPhotoMb: num(env.MAX_PHOTO_MB, 25),
  routeAttribution: env.ROUTE_ATTRIBUTION || 'Route: Hong Kong Island Coastal Trail (coastaltrailchallenge.hk)',
};

function validateConfig() {
  const problems = [];
  if (!config.adminPassword || config.adminPassword.length < 10) problems.push('ADMIN_PASSWORD must be set (>= 10 chars)');
  if (!config.sessionSecret || config.sessionSecret.length < 32) problems.push('SESSION_SECRET must be set (>= 32 chars)');
  if (!config.gpsUser || !config.gpsPassword || config.gpsPassword.length < 10) problems.push('GPS_USER and GPS_PASSWORD (>= 10 chars) must be set');
  return problems;
}

module.exports = { config, validateConfig };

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
  tileUrl: env.TILE_URL || 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
  tileAttribution: env.TILE_ATTRIBUTION || '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
  tileSubdomains: env.TILE_SUBDOMAINS || 'abcd',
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

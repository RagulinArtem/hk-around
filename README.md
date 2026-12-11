# HK Around: HK62, Hong Kong Island in One Day

A live expedition tracker for a personal challenge: walking the whole Hong Kong Island Coastal Trail counter-clockwise in one day on **12 December 2026**, starting at **04:00 HKT** in Pok Fu Lam.

It's a single Node.js service (Express + SQLite + Leaflet) that runs in Docker. Location comes from the native **OwnTracks** iPhone app in HTTP mode. The public page polls every 25 s and shows position data with a **server-side privacy delay**.

* `/` is the public page: map, progress, stats, stages, journal, countdown before the start and a report after the finish
* `/admin` is the one-handed control panel (password login)

## Quick start (production)

```bash
git clone git@github.com:RagulinArtem/hk-around.git && cd hk-around
cp .env.example .env            # then fill in the secrets (see below)
sudo chown -R 1000:1000 data    # the container runs as uid 1000
docker compose up -d --build
curl -s http://127.0.0.1:8080/health
```

The app listens on `127.0.0.1:8080` only. Put HTTPS in front of it with your existing reverse proxy, or with Caddy (`deploy/Caddyfile.example`) or nginx (`deploy/nginx.example.conf`). OwnTracks requests are refused unless they arrive over HTTPS (`REQUIRE_HTTPS=true`, detected through `X-Forwarded-Proto` from a trusted local proxy).

All data lives in `./data` (the volume): `hk62.sqlite`, `uploads/` and `route.gpx`. It survives restarts and rebuilds.

### Local development / demo

```bash
npm install
npm test                         # end-to-end API tests
npm run demo                     # DEMO_MODE: simulated walker, separate data/demo.sqlite, admin password demo-admin-pass
```

Demo mode is off by default. It uses its own database and uploads folder, and every page shows a "DEMO MODE" banner, so demo data never mixes with the real challenge.

## Environment variables

| Variable | Required | Meaning |
|---|---|---|
| `ADMIN_PASSWORD` | yes | Password for `/admin` (at least 10 characters) |
| `SESSION_SECRET` | yes | HMAC key for admin cookies (at least 32 characters) |
| `GPS_USER`, `GPS_PASSWORD` | yes | HTTP Basic credentials that OwnTracks uses |
| `PUBLIC_URL` | recommended | e.g. `https://hk62.example.com`, used for Open Graph and Share |
| `REQUIRE_HTTPS` | default `true` in production | Rejects OwnTracks requests that don't arrive over HTTPS |
| `TRUST_PROXY` | default local ranges | Which proxies may set `X-Forwarded-*` |
| `HOST_PORT` | default `8080` | Host port bound to 127.0.0.1 |
| `PUBLIC_DELAY_MINUTES` | default `12` | Public delay for all location data (can also be changed in the admin panel) |
| `PRIVACY_RADIUS_M` | default `500` | No public GPS points within this radius of start/finish |
| `START_LAT`, `START_LON` | default Pok Fu Lam public point | Public start/finish point. Never use a home address. |
| `HOME_LAT`, `HOME_LON`, `HOME_RADIUS_M` | optional | Extra private zone that is never published |
| `PLANNED_START` | `2026-12-12T04:00:00+08:00` | Drives the countdown |
| `TILE_URL`, `TILE_SUBDOMAINS`, `TILE_ATTRIBUTION` | CARTO dark | Map tiles. Use a legal provider and keep the attribution. |
| `MAX_PHOTO_MB` | `25` | Upload limit |
| `DEMO_MODE` | `false` | Demo simulation |

## OwnTracks on iPhone: step by step

1. Install **OwnTracks** from the App Store.
2. Open the app, tap **ⓘ / Settings**, then go to **Connection**:
   * **Mode**: `HTTP`
   * **URL**: `https://YOUR-DOMAIN/api/owntracks`
   * **Authentication**: ON. **UserID** = `GPS_USER`, **Password** = `GPS_PASSWORD`
   * **TrackerID**: `ar` (any 2 characters). **DeviceID**: `iphone`
3. iOS Settings → OwnTracks → Location: **Always**, **Precise Location ON**. Background App Refresh: ON.
4. In OwnTracks, tap the monitoring-mode icon (top left of the map) and choose **Move** mode during the challenge. This gives continuous updates while moving, so expect higher battery use and bring a power bank. **Significant** mode saves battery but only updates every ~500 m or 5 min.
5. Optional, in Settings: `locatorInterval` = 30 s, `locatorDisplacement` = 50 m.
6. Test it: tap the **publish** (↑) button. Then open `/admin` and check that GPS shows "fix 0s ago" with a green dot.
7. Points received before **Start Challenge** are stored but never published.

If OwnTracks fails, use **Send Current Location** in `/admin` (browser geolocation, one tap) as a backup.

## Admin panel

Start / Pause (Rest) / Resume / Check In / Send Current Location / Add Note / Upload Photo / Complete Stage / Skip Stage / Finish / End Early / Pause Public Sharing. The panel also has journal editing (edit, delete, toggle private), checkpoint correction (km along the route, name, target time, manual status), delay and privacy settings, route GPX import (direction, new start point), final Strava GPX import (stored separately from live data, shown publicly only if you choose it), GPX/JSON/CSV export, "Undo start" and "Reopen". The top of the panel has a `tel:999` button and an HKSOS reminder. This site is **not** an emergency system.

The admin page has a small offline outbox for manual GPS fixes, journal notes and text stories. It stores JSON in the phone browser, retries after the connection returns, and uses client IDs so a lost response cannot duplicate a note. Photos still need a connection for the upload itself. The main location channel is OwnTracks: its HTTP mode queues publishes while the endpoint is unreachable, and this server accepts queued batches and ignores duplicate fixes. Claude, OpenRouter and the admin browser page are not required for GPS ingestion or the public site to run.

## How the numbers are computed

* **Distance walked** is the Haversine sum of GPS points. It ignores fixes with accuracy worse than 60 m, jumps faster than 14 km/h, and jitter under 10 m. Points more than 15 minutes apart are **not** connected.
* **Route progress** comes from sequential map matching to the original GPX (within 120 m), using a forward window that depends on elapsed time. It can't jump to the end of the loop even though start and finish are the same point. Route advance faster than 10.8 km/h (taxi, bus or a skipped section) goes into the **skipped** total and is not counted.
* **Checkpoints** are reached automatically when route progress passes them. The participant can confirm or skip them manually.
* **ETA** blends the route-progress rate over the last 2 hours with the overall rate (rests included). It appears only after 30 min and 1 km.
* **Elevation gain** is the planned figure from the GPX (smoothed, 3 m hysteresis). "So far" is the gain along the route up to the current position. GPS altitude is not used.
* **Milestones** at 10/20/…/60 km are created automatically from recorded distance. If you delete one, it stays deleted.

## Privacy

* Every public endpoint (`/api/public/*` and the OG text) uses data only up to `now − delay`. That covers the track, the last position, stats, checkpoints and the journal.
* GPS points inside the privacy zone(s) are removed from public output, and so are points outside the active session.
* **Pause Public Sharing** freezes all public data at that moment.
* Uploaded photos are re-encoded with all EXIF stripped (including GPS), resized to at most 2048 px, and saved under random names.

## API

`GET /api/public/state`, `GET /api/public/route`, `GET /api/public/journal`, `POST /api/owntracks` (Basic auth; returns `[]`), `POST /api/admin/login`, `GET /api/admin/state`, `POST /api/admin/location`, `POST /api/admin/action`, `POST|GET /api/admin/journal`, `PUT|DELETE /api/admin/journal/:id`, `PUT /api/admin/checkpoints/:id`, `POST /api/admin/settings`, `POST /api/admin/upload`, `POST /api/admin/import-gpx`, `GET /api/admin/export-gpx`, `GET /api/admin/export-journal`, `GET /health`.

Admin analytics exports are available at `/api/admin/export/points.csv`, `/api/admin/export/minutes.csv`, `/api/admin/export/hours.csv`, `/api/admin/export/achievements.csv` and `/api/admin/export/all.json`. The last one includes the derived summary, every achievement timestamp, journal, stories, cheers and messages.

Admin endpoints need the signed HttpOnly SameSite=Strict cookie and an `X-HK-Admin: 1` header (CSRF protection). The app also uses rate limiting, body-size limits, parameterized SQL, and GPX parsing without DTD/entities.

## Backup

```bash
./scripts/backup.sh               # → ./backups/hk62-YYYYMMDD-HHMMSS.tar.gz (consistent online SQLite snapshot + photos)
# restore: docker compose down && tar -xzf backups/hk62-….tar.gz -C data && mv data/backup-tmp.sqlite data/hk62.sqlite && docker compose up -d
```

Test OwnTracks from the command line:

```bash
GPS_USER=artem GPS_PASSWORD=… ./scripts/test-owntracks.sh https://YOUR-DOMAIN
```

### Morning runbook

```bash
docker compose ps
curl -fsS https://YOUR-DOMAIN/health
GPS_USER=artem GPS_PASSWORD=… ./scripts/test-owntracks.sh https://YOUR-DOMAIN
./scripts/backup.sh ./backups
```

Then open `/admin`, confirm the latest GPS fix and battery value, and keep the OwnTracks app in Move mode with iOS Location set to Always and Precise Location enabled. A temporary loss of cellular service is expected to recover through OwnTracks' queue; the admin outbox is an additional fallback for manual fixes and notes.

## Route data

`data/route.gpx` is the "62KM Hong Kong Island Coastal Trail Loop" GPX, from TrailWatch / coastaltrailchallenge.hk. On import it is reversed to counter-clockwise, rotated to start in Pok Fu Lam and closed. The measured length is **59.3 km**, with about 1,900 m of planned elevation gain. **The licence for publishing this track has not been verified.** Check the terms on coastaltrailchallenge.hk before you make the site public. The repository is private for that reason.

## v2 notes

* **Languages:** EN / RU / 中文 switcher on the public page (`public/i18n.js`). POI texts are in `src/pois.js`.
* **Audience:** viewers can send emoji cheers and short messages (max 280 chars, no links, 3 per 10 min per sender, 500 per day in total). In `/admin` you can hide, reply to, or block a sender, and switch the mode between open, moderated and closed.
* **AI (optional):** set `OPENROUTER_API_KEY`. POI "Tell me more" texts are cached in `ai_cache` forever. OpenRouter refuses requests from some server regions (it does from the Timeweb VPS). In that case, generate the texts from another machine and insert them into `ai_cache` (`key = poi:<id>:<lang>`). The site works fully without AI.
* **Backups:** the app writes an online SQLite snapshot to `data/backups/` every hour and keeps the newest `BACKUP_KEEP` (72).

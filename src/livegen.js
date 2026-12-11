'use strict';
// Background story generator. Runs inside the app on a timer, only when AI is reachable
// (e.g. through the HOSTkey gateway). Completely optional: every error is swallowed and
// the next tick simply tries again. It never touches GPS data.
//  - before the start: fills the route with "drip" stories that unlock as Artem walks
//  - during the walk: writes fresh stories for the next few km ahead of the public position
const LANGS = 'en (English), ru (Russian), zh (Traditional Chinese)';
const THEMES = ['a local legend or ghost story', 'a surprising piece of history', 'a fun number or statistic', 'wildlife or plants you can spot here', 'a food or drink worth trying nearby', 'how locals use this place today', 'a film, song or pop-culture link', 'geology, weather or the sea here', 'a tip or encouragement for a tired long-distance walker', 'a feng shui or naming story'];

class LiveGen {
  constructor({ cfg, svc, ai, stories }) {
    Object.assign(this, { cfg, svc, ai, stories });
    this.timer = null; this.busy = false; this.last = null; this.made = 0;
  }

  start() {
    if (!this.cfg.liveGen || !this.ai.enabled()) return;
    const ms = Math.max(3, this.cfg.liveGenMinutes) * 60000;
    setTimeout(() => this.tick(), 60000).unref();
    this.timer = setInterval(() => this.tick(), ms);
    this.timer.unref();
  }

  aiCount() { return this.svc.db.prepare("SELECT COUNT(*) n FROM stories WHERE source = 'ai'").get().n; }

  nearestPlace(m) {
    const pois = (this.svc.pois || []).filter((p) => p.route_m != null);
    let best = null;
    for (const p of pois) { const d = Math.abs(p.route_m - m); if (!best || d < best.d) best = { p, d }; }
    return best ? best.p : null;
  }

  pointAt(m) {
    const r = this.svc.route; if (!r) return null;
    let i = r.cum.findIndex((c) => c >= m); if (i < 0) i = r.cum.length - 1;
    return r.points[i];
  }

  async tick() {
    if (this.busy) return; this.busy = true;
    try {
      const st = this.svc.buildState({ isPublic: true });
      const e = st.expedition || {};
      if (e.finished_at) return;
      const route = this.svc.route; if (!route) return;
      const started = !!e.started_at;
      const count = this.aiCount();
      if (count >= 600) return;
      let targetM, unlockKm = null;
      if (started) targetM = Math.min(route.total - 200, (st.progress_line_m || 0) + 1500 + Math.random() * 3000);
      else { if (count >= 260) return; targetM = Math.random() * (route.total - 500); unlockKm = Math.max(0, targetM / 1000 - 2.5); }
      const pt = this.pointAt(targetM); if (!pt) return;
      const place = this.nearestPlace(targetM);
      const themes = [...THEMES].sort(() => Math.random() - 0.5).slice(0, 2);
      const recent = this.svc.db.prepare("SELECT title_json FROM stories WHERE source='ai' AND lat BETWEEN ? AND ? AND lon BETWEEN ? AND ? ORDER BY id DESC LIMIT 12")
        .all(pt.lat - 0.01, pt.lat + 0.01, pt.lon - 0.012, pt.lon + 0.012).map((r) => { try { return JSON.parse(r.title_json).en; } catch { return ''; } }).filter(Boolean);
      const r = await this.ai.complete([
        { role: 'system', content: 'You write short, accurate, family-friendly trivia for a public live map that friends use to follow Artem walking the whole Hong Kong Island Coastal Trail (about 60 km) in one day. No politics, nothing graphic, no personal data. Never invent numbers or dates you are not sure about. Output JSON only.' },
        { role: 'user', content: `Location on the trail: ${pt.lat.toFixed(4)}, ${pt.lon.toFixed(4)} (km ${(targetM / 1000).toFixed(1)} of the loop, nearest landmark: ${place ? place.name.en : 'Hong Kong Island'}). Write 2 items about this exact area, themes: ${themes.join('; ')}. Avoid repeating these existing titles: ${recent.join(' | ') || 'none'}. Each item: kind (one of legend, history, stat, nature, food, tip), title (<= 60 chars) and body (<= 300 chars) in ${LANGS}. Return {"items":[{"kind":"","title":{"en":"","ru":"","zh":""},"body":{"en":"","ru":"","zh":""}}]}` },
      ], { maxTokens: 1400, timeoutMs: 40000, json: true });
      if (!r) return;
      let items = [];
      try { items = JSON.parse(r.text.replace(/^```(json)?|```$/g, '')).items || []; } catch { return; }
      let added = 0;
      for (const it of items.slice(0, 2)) {
        const jitter = () => (Math.random() - 0.5) * 0.003;
        try {
          if (this.stories.add({ kind: 'ai', lat: +(pt.lat + jitter()).toFixed(5), lon: +(pt.lon + jitter()).toFixed(5), title: it.title, body: it.body, unlock_km: unlockKm }, 'ai', `live-${Date.now()}-${added}`)) added++;
        } catch { /* invalid item, skip */ }
      }
      this.made += added; this.last = { at: Date.now(), added, km: +(targetM / 1000).toFixed(1) };
    } catch (e) {
      console.warn('[livegen]', e.message);
    } finally { this.busy = false; }
  }
}

module.exports = { LiveGen };

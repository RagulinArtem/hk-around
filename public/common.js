/* Shared helpers (public + admin). No user text is ever injected as HTML. */
(function () {
  const TZ = 'Asia/Hong_Kong';
  const el = (tag, attrs, ...children) => {
    const n = document.createElement(tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? '' : v);
    }
    for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) n.append(c.nodeType ? c : document.createTextNode(String(c)));
    return n;
  };
  const fmtKm = (m, d = 1) => (m === null || m === undefined ? '—' : (m / 1000).toFixed(d) + ' km');
  const fmtDur = (sec) => {
    if (sec === null || sec === undefined) return '—';
    sec = Math.max(0, Math.round(sec));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
    return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`;
  };
  const fmtTime = (ms, opts = {}) => (ms ? new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', ...opts }).format(new Date(ms)) : '—');
  const fmtDateTime = (ms) => (ms ? new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(ms)) : '—');
  const ago = (ms, now = Date.now()) => {
    if (!ms) return '—';
    const s = Math.round((now - ms) / 1000);
    if (s < 60) return `${Math.max(0, s)}s ago`;
    if (s < 3600) return `${Math.round(s / 60)} min ago`;
    if (s < 86400) return `${Math.floor(s / 3600)}h ${Math.round((s % 3600) / 60)}m ago`;
    return `${Math.round(s / 86400)} days ago`;
  };
  const STATUS = {
    ready: { label: 'Ready', cls: 'ready' },
    in_progress: { label: 'In Progress', cls: 'live' },
    resting: { label: 'Resting', cls: 'rest' },
    completed: { label: 'Completed', cls: 'done' },
    ended_early: { label: 'Ended Early', cls: 'early' },
  };
  const TYPE_ICON = { start: '🚩', sunrise: '🌅', checkpoint: '📍', breakfast: '🥐', lunch: '🍜', dinner: '🍽️', rest: '⏸', photo: '📷', weather: '🌦️', milestone: '🏅', route_change: '↪︎', sunset: '🌇', finish: '🏁', note: '✎' };
  async function api(url, opts = {}) {
    const { admin, timeoutMs, signal: callerSignal, ...fetchOpts } = opts;
    const ctrl = new AbortController();
    const timeout = Number.isFinite(timeoutMs) ? timeoutMs : (fetchOpts.body instanceof FormData ? 30000 : 12000);
    const timer = setTimeout(() => ctrl.abort(), timeout);
    if (callerSignal) {
      if (callerSignal.aborted) ctrl.abort();
      else callerSignal.addEventListener('abort', () => ctrl.abort(), { once: true });
    }
    try {
      const res = await fetch(url, { credentials: 'same-origin', ...fetchOpts, signal: ctrl.signal, headers: { ...(fetchOpts.body && !(fetchOpts.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}), ...(admin ? { 'X-HK-Admin': '1' } : {}), ...(fetchOpts.headers || {}) } });
      let data = null;
      try { data = await res.json(); } catch { /* ignore */ }
      if (!res.ok) { const err = new Error((data && data.error) || `HTTP ${res.status}`); err.status = res.status; throw err; }
      return data;
    } finally { clearTimeout(timer); }
  }
  function makeMap(id, cfg) {
    const map = L.map(id, { zoomControl: true, attributionControl: true, zoomSnap: 0.5, zoomDelta: 1, wheelPxPerZoomLevel: 70, wheelDebounceTime: 20, inertiaDeceleration: 2600 });
    map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
    const base = L.tileLayer(cfg.tileUrl, { attribution: cfg.tileAttribution, subdomains: cfg.tileSubdomains || 'abc', maxZoom: 19, crossOrigin: false, className: 'tiles-base' });
    const topo = cfg.topoTileUrl ? L.tileLayer(cfg.topoTileUrl, { attribution: cfg.topoAttribution, subdomains: 'abc', maxZoom: 17, className: 'tiles-topo' }) : null;
    base.addTo(map);
    // if a tile provider fails repeatedly, quietly switch to the other one
    let errs = 0;
    base.on('tileerror', () => { if (++errs === 12 && topo && !map.hasLayer(topo)) { map.removeLayer(base); topo.addTo(map); } });
    map.setView([22.255, 114.19], 12);
    map._hk = { base, topo };
    return map;
  }
  // split route [lat,lon,m] into done/remaining at metres
  function splitRoute(points, m) {
    const done = [], rem = [];
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      if (p[2] <= m) done.push([p[0], p[1]]);
      else {
        if (done.length && i > 0 && !rem.length) {
          const a = points[i - 1], t = (m - a[2]) / (p[2] - a[2] || 1);
          const mid = [a[0] + (p[0] - a[0]) * t, a[1] + (p[1] - a[1]) * t];
          done.push(mid); rem.push(mid);
        }
        rem.push([p[0], p[1]]);
      }
    }
    return { done, rem };
  }
  const ICON = (name, color, size = 18) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${(window.HK_ICONS || {})[name] || ''}</svg>`;
  // teardrop map pin in a stage colour with a white disc and a line icon
  const PIN = (name, color) => `<svg xmlns="http://www.w3.org/2000/svg" width="34" height="44" viewBox="0 0 34 44"><path d="M17 43c0 0 15-15.2 15-26A15 15 0 0 0 2 17c0 10.8 15 26 15 26z" fill="${color}" stroke="#fff" stroke-width="2.5"/><circle cx="17" cy="17" r="10.5" fill="#fff"/><g transform="translate(8.6 8.6) scale(0.7)" fill="none" stroke="${color}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${(window.HK_ICONS || {})[name] || ''}</g></svg>`;
  const STAGE_COLORS = ['#E4572E', '#EC6FA0', '#F39237', '#2E9E5B', '#8DB83F', '#E3B505', '#2B7BB9', '#3B4BA8', '#16A3A3'];
  window.HK = { el, fmtKm, fmtDur, fmtTime, fmtDateTime, ago, STATUS, TYPE_ICON, api, makeMap, splitRoute, TZ, STAGE_COLORS, ICON, PIN };
})();

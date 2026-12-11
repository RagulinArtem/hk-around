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
    const res = await fetch(url, { credentials: 'same-origin', ...opts, headers: { ...(opts.body && !(opts.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}), ...(opts.admin ? { 'X-HK-Admin': '1' } : {}), ...(opts.headers || {}) } });
    let data = null;
    try { data = await res.json(); } catch { /* ignore */ }
    if (!res.ok) { const err = new Error((data && data.error) || `HTTP ${res.status}`); err.status = res.status; throw err; }
    return data;
  }
  function makeMap(id, cfg) {
    const map = L.map(id, { zoomControl: true, attributionControl: true, zoomSnap: 0.25, zoomDelta: 0.5 });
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
  const STAGE_COLORS = ['#E4572E', '#EC6FA0', '#F39237', '#2E9E5B', '#8DB83F', '#E3B505', '#2B7BB9', '#3B4BA8', '#16A3A3'];
  window.HK = { el, fmtKm, fmtDur, fmtTime, fmtDateTime, ago, STATUS, TYPE_ICON, api, makeMap, splitRoute, TZ, STAGE_COLORS };
})();

/* HK62 public page */
(async function () {
  const { el, fmtKm, fmtDur, fmtTime, fmtDateTime, ago, STATUS, TYPE_ICON, api, makeMap, splitRoute } = window.HK;
  const $ = (id) => document.getElementById(id);
  const POLL_MS = 25000;

  const cfg = await api('/api/public/config');
  if (cfg.demo) $('demo-banner').hidden = false;
  const map = makeMap('map', cfg);
  const layers = { remaining: null, done: null, track: L.layerGroup().addTo(map), cps: L.layerGroup().addTo(map), me: null, start: null, imported: null };
  let route = null, state = null, routeBounds = null, firstFit = true;

  function fitRoute() { if (routeBounds) map.fitBounds(routeBounds, { padding: [18, 18] }); }
  $('btn-fit').onclick = fitRoute;
  $('btn-route').onclick = () => { fitRoute(); $('map').scrollIntoView({ behavior: 'smooth' }); };
  $('btn-follow').onclick = () => {
    if (state && state.last_location) map.setView([state.last_location.lat, state.last_location.lon], 15);
    else fitRoute();
  };
  $('btn-share').onclick = async () => {
    const url = cfg.publicUrl || location.origin + '/';
    const data = { title: 'HK62 — Hong Kong Island in One Day', text: 'Follow Artem walking around Hong Kong Island in one day', url };
    try {
      if (navigator.share) await navigator.share(data);
      else { await navigator.clipboard.writeText(url); $('btn-share').textContent = 'Link copied ✓'; setTimeout(() => ($('btn-share').textContent = 'Share Expedition'), 2500); }
    } catch { /* cancelled */ }
  };
  const lb = $('lightbox');
  lb.querySelector('.close').onclick = () => lb.close();
  lb.onclick = (e) => { if (e.target === lb) lb.close(); };

  async function loadRoute() {
    route = await api('/api/public/route');
    if (!route.available) return;
    const latlngs = route.points.map((p) => [p[0], p[1]]);
    routeBounds = L.latLngBounds(latlngs);
    $('route-attrib').textContent = `${route.attribution} · ${(route.total_m / 1000).toFixed(1)} km loop, counter-clockwise. Map data © OpenStreetMap contributors.`;
    const startIcon = L.divIcon({ className: 'start-icon', html: '<span>S/F</span>', iconSize: [34, 34], iconAnchor: [17, 17] });
    layers.start = L.marker([route.points[0][0], route.points[0][1]], { icon: startIcon, title: route.start.label, keyboard: false }).bindTooltip('Start / Finish — Pok Fu Lam').addTo(map);
    fitRoute();
  }

  function drawRoute() {
    if (!route || !route.available) return;
    const m = state ? state.progress_line_m || 0 : 0;
    const { done, rem } = splitRoute(route.points, m);
    if (layers.remaining) layers.remaining.remove();
    if (layers.done) layers.done.remove();
    layers.remaining = L.polyline(rem.length ? rem : route.points.map((p) => [p[0], p[1]]), { color: '#F8C56C', weight: 3.5, opacity: 0.85, dashArray: '7 8', lineJoin: 'round' }).addTo(map);
    layers.done = done.length > 1 ? L.polyline(done, { color: '#34D399', weight: 5.5, opacity: 0.95, lineJoin: 'round' }).addTo(map) : null;
    layers.track.clearLayers();
    const trk = state && (state.imported_track ? [state.imported_track] : state.track);
    for (const seg of trk || []) L.polyline(seg, { color: '#F1F5F9', weight: 1.6, opacity: 0.55 }).addTo(layers.track);
    layers.cps.clearLayers();
    const cps = (state && state.checkpoints) || route.checkpoints;
    for (const c of cps) {
      if (c.lat == null || c.is_finish) continue;
      const st = c.status || 'pending';
      const icon = L.divIcon({ className: `cp-icon ${st}${c.current ? ' current' : ''}`, html: `<span>${c.seq}</span>`, iconSize: [22, 22], iconAnchor: [11, 11] });
      L.marker([c.lat, c.lon], { icon, keyboard: false }).bindTooltip(`${c.seq}. ${c.name} — ${c.stage_title} (target ${c.target_time})`).addTo(layers.cps);
    }
    if (layers.me) { layers.me.remove(); layers.me = null; }
    if (state && state.last_location) {
      const stale = Date.now() - state.last_location.tst > 30 * 60000 + (state.sharing.delay_min * 60000);
      const icon = L.divIcon({ className: `me-icon${stale ? ' stale' : ''}`, html: '<span class="pulse"></span><span class="dot"></span>', iconSize: [26, 26], iconAnchor: [13, 13] });
      layers.me = L.marker([state.last_location.lat, state.last_location.lon], { icon, zIndexOffset: 1000 }).bindTooltip(`Last shared position · ${fmtTime(state.last_location.tst)} HKT`).addTo(map);
    }
  }

  function renderStatus() {
    const e = state.expedition;
    const s = STATUS[e.status] || STATUS.ready;
    const st = $('status');
    st.textContent = s.label;
    st.className = `pill ${s.cls}`;
    const live = $('live-badge');
    if (state.sharing.paused && e.started_at && !e.finished_at) { live.hidden = false; live.textContent = 'Live sharing paused'; live.className = 'pill warn'; }
    else if (e.started_at && !e.finished_at) { live.hidden = false; live.textContent = `Delayed live tracking · ${state.sharing.delay_min} min`; live.className = 'pill ghost'; }
    else live.hidden = true;
  }

  function renderStats() {
    const s = state.stats, e = state.expedition;
    $('pct').textContent = s.progress_pct != null ? s.progress_pct.toFixed(s.progress_pct < 10 ? 1 : 0) : '0';
    $('remaining').textContent = fmtKm(s.remaining_m);
    $('bar-fill').style.width = `${Math.min(100, (s.route_pos_m / (s.planned_m || 1)) * 100)}%`;
    const cpBar = $('bar-cps');
    cpBar.replaceChildren(...(state.checkpoints || []).filter((c) => c.route_m != null && !c.is_finish).map((c) => el('i', { style: `left:${(c.route_m / s.planned_m) * 100}%`, class: c.status, title: c.name })));
    let note = 'Confirmed progress along the original GPX route.';
    if (s.route_skipped_m > 200) note += ` ${fmtKm(s.route_skipped_m)} skipped — not counted.`;
    if (e.started_at && s.on_route === false) note += ' Currently away from the GPX line — progress paused.';
    $('progress-note').textContent = note;
    $('s-dist').textContent = fmtKm(s.distance_m, 2);
    $('s-plan').textContent = fmtKm(s.planned_m);
    $('s-elapsed').textContent = e.started_at ? fmtDur(s.elapsed_sec) : '—';
    $('s-started').textContent = e.started_at ? `started ${fmtTime(e.started_at)} HKT` : 'not started';
    $('s-moving').textContent = s.moving_sec ? fmtDur(s.moving_sec) : '—';
    $('s-speed').textContent = s.avg_speed_kmh ? `${s.avg_speed_kmh.toFixed(1)} km/h` : '—';
    $('s-speed-h').textContent = s.avg_overall_kmh ? `moving · ${s.avg_overall_kmh.toFixed(1)} overall` : 'moving';
    if (e.finished_at) { $('s-eta').textContent = fmtTime(e.finished_at); $('s-eta-h').textContent = e.status === 'completed' ? 'finished' : 'ended'; }
    else if (s.eta) { $('s-eta').textContent = fmtTime(s.eta.at); $('s-eta-h').textContent = `Estimated · ${fmtDateTime(s.eta.at).split(',')[0]}`; }
    else { $('s-eta').textContent = '—'; $('s-eta-h').textContent = e.started_at ? 'Estimated · need more data' : 'Estimated'; }
    if (s.elevation_gain_planned != null) {
      $('s-elev').textContent = e.started_at && s.elevation_gain_route_so_far != null ? `${s.elevation_gain_route_so_far} m` : `${s.elevation_gain_planned} m`;
      $('s-elev-h').textContent = e.started_at ? `of ~${s.elevation_gain_planned} m · route est.` : 'planned · from GPX';
    } else { $('s-elev').textContent = 'N/A'; $('s-elev-h').textContent = 'no reliable data'; }
    // freshness
    const fr = $('freshness');
    const lastT = state.last_location ? state.last_location.tst : state.last_update_at;
    if (e.started_at && !e.finished_at) {
      const effectiveAge = lastT ? Date.now() - lastT - state.sharing.delay_min * 60000 : null;
      let msg, cls = 'ok';
      if (state.sharing.paused) { msg = 'Live sharing is paused by the participant.'; cls = 'warn'; }
      else if (!lastT) { msg = `No location shared yet. Positions appear with a ${state.sharing.delay_min}-minute delay.`; cls = 'warn'; }
      else if (state.last_location_hidden === 'privacy_zone') { msg = 'Near start/finish — exact position hidden for privacy.'; }
      else if (effectiveAge > 20 * 60000) { msg = `No new GPS data for ${fmtDur(effectiveAge / 1000)} (beyond the ${state.sharing.delay_min}-min delay). Signal may be lost.`; cls = 'stale'; }
      else msg = `Position as of ${fmtTime(lastT)} HKT · ${state.sharing.delay_min}-min privacy delay`;
      fr.hidden = false; fr.textContent = msg; fr.className = `freshness ${cls}`;
    } else fr.hidden = true;
    $('s-last').textContent = lastT ? fmtTime(lastT) : '—';
    $('s-last-h').textContent = lastT ? `${ago(lastT)} · HKT` : 'no data yet';
  }

  function renderStage() {
    const e = state.expedition;
    const cs = state.current_stage, nx = state.next_checkpoint;
    if (e.finished_at) { $('stage-title').textContent = e.status === 'completed' ? 'Mission Complete' : 'Expedition ended early'; $('stage-route').textContent = ''; $('next-cp').textContent = ''; return; }
    $('stage-title').textContent = cs ? `${cs.seq}. ${cs.title}` : '—';
    $('stage-route').textContent = cs ? cs.route : '';
    $('next-cp').replaceChildren(nx ? el('span', null, 'Next checkpoint: ', el('b', { text: nx.name }), nx.distance_m != null && e.started_at ? ` · ${fmtKm(nx.distance_m)} to go` : '', nx.target_time ? ` · target ${nx.target_time}` : '') : '');
  }

  function renderStages() {
    const list = $('stages');
    const cps = state.checkpoints || [];
    let prevKm = 0;
    list.replaceChildren(...cps.map((c) => {
      const km = c.route_m != null ? c.route_m / 1000 : null;
      const segKm = km != null ? km - prevKm : null; if (km != null) prevKm = km;
      const stLabel = c.status === 'reached' ? (c.at ? `✓ ${fmtTime(c.at)}` : '✓') : c.status === 'skipped' ? 'skipped' : c.current && state.expedition.started_at && !state.expedition.finished_at ? 'now' : '';
      return el('li', { class: `stage ${c.status}${c.current ? ' current' : ''}` },
        el('div', { class: 'stage-num', text: String(c.seq) }),
        el('div', { class: 'stage-body' },
          el('div', { class: 'stage-name' }, el('b', { text: c.stage_title }), el('span', { class: 'muted', text: ` · ${c.stage_route}` })),
          el('div', { class: 'muted small' }, `→ ${c.name}`, km != null ? ` · km ${km.toFixed(1)}` : '', segKm != null ? ` (+${segKm.toFixed(1)})` : '')),
        el('div', { class: 'stage-time' }, el('div', { text: c.target_time || '' }), el('div', { class: 'stage-st', text: stLabel })));
    }));
  }

  function renderCountdown() {
    const e = state.expedition;
    const cd = $('countdown');
    if (e.started_at) { cd.hidden = true; return; }
    cd.hidden = false;
    const t = e.planned_start - Date.now();
    if (t <= 0) { $('countdown-value').textContent = 'Starting soon'; return; }
    const d = Math.floor(t / 86400000), h = Math.floor((t % 86400000) / 3600000), m = Math.floor((t % 3600000) / 60000), s = Math.floor((t % 60000) / 1000);
    $('countdown-value').textContent = `${d ? d + 'd ' : ''}${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function renderFinish() {
    const e = state.expedition, s = state.stats, fc = $('finish-card');
    if (!e.finished_at) { fc.hidden = true; return; }
    fc.hidden = false;
    fc.replaceChildren(
      el('div', { class: 'eyebrow', text: e.status === 'completed' ? 'Expedition report · Completed' : 'Expedition report · Ended early' }),
      el('div', { class: 'finish-big' }, el('b', { text: fmtKm(s.distance_m) }), el('span', { class: 'muted', text: ` walked in ${fmtDur(s.elapsed_sec)}` })),
      el('div', { class: 'muted', text: `${fmtDateTime(e.started_at)} → ${fmtDateTime(e.finished_at)} HKT · ${s.progress_pct ?? 0}% of the original route${s.route_skipped_m > 200 ? ` · ${fmtKm(s.route_skipped_m)} skipped` : ''}` }));
  }

  async function renderJournal() {
    const items = await api('/api/public/journal');
    const box = $('journal');
    if (!items.length) { box.replaceChildren(el('p', { class: 'muted', text: state && state.expedition.started_at ? `No entries yet. Updates appear with a ${state.sharing.delay_min}-minute delay.` : 'Journal entries will appear here during the expedition.' })); return; }
    box.replaceChildren(...items.map((j) => {
      const node = el('article', { class: `entry t-${j.type}` },
        el('div', { class: 'entry-icon', text: TYPE_ICON[j.type] || '•' }),
        el('div', { class: 'entry-body' },
          el('div', { class: 'entry-head' }, el('b', { text: j.title }), el('time', { class: 'muted small', text: `${fmtTime(j.ts)} HKT` })),
          j.description ? el('p', { class: 'entry-desc', text: j.description }) : null,
          j.photo ? el('img', { class: 'entry-photo', src: `/uploads/thumb_${j.photo}`, alt: j.title, loading: 'lazy', onclick: () => { lb.querySelector('img').src = `/uploads/${j.photo}`; lb.showModal(); } }) : null,
          j.external_url ? el('a', { href: j.external_url, target: '_blank', rel: 'noopener noreferrer nofollow', class: 'ext', text: 'Open video / link ↗' }) : null,
          j.lat != null ? el('button', { class: 'linkish small', text: 'Show on map', onclick: () => { map.setView([j.lat, j.lon], 15); $('map').scrollIntoView({ behavior: 'smooth' }); } }) : null));
      return node;
    }));
  }

  async function refresh() {
    try {
      state = await api('/api/public/state');
      renderStatus(); renderStats(); renderStage(); renderStages(); renderCountdown(); renderFinish(); drawRoute();
      if (firstFit) { firstFit = false; fitRoute(); }
      await renderJournal();
    } catch (e) {
      const fr = $('freshness'); fr.hidden = false; fr.textContent = 'Connection problem — retrying…'; fr.className = 'freshness stale';
    }
  }

  await loadRoute();
  await refresh();
  setInterval(refresh, POLL_MS);
  setInterval(() => { if (state) { renderCountdown(); } }, 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
})();

/* HK62 public page */
(async function () {
  const { el, fmtKm, fmtDur, fmtTime, fmtDateTime, TYPE_ICON, api, makeMap, STAGE_COLORS, ICON, PIN } = window.HK;
  const I = window.I18N, t = I.t;
  const $ = (id) => document.getElementById(id);
  const POLL_MS = 25000;
  const DEFAULT_CP = ['Aberdeen', 'Stanley', 'Tai Tam Reservoir', "Dragon's Back", 'Big Wave Bay', 'Chai Wan', 'North Point', 'Central', 'Finish — Pok Fu Lam'];
  const POI_ICON = { cyberport: 'lightbulb', 'waterfall-bay': 'droplets', aberdeen: 'sailboat', 'deep-water-bay': 'fish', 'repulse-bay': 'umbrella', stanley: 'landmark', 'tai-tam': 'bridge', 'dragons-back': 'mountain', 'big-wave-bay': 'waves', 'chai-wan': 'building-2', 'shau-kei-wan': 'castle', 'quarry-bay': 'building-2', 'north-point': 'tram-front', 'causeway-bay': 'star', 'wan-chai': 'flower-2', central: 'ferris-wheel', 'sai-ying-pun': 'utensils-crossed', 'kennedy-town': 'sunset' };
  const KIND = { legend: ['scroll', '#7C5CFF'], history: ['book-open', '#2B7BB9'], stat: ['chart-column', '#F39237'], nature: ['leaf', '#2E9E5B'], food: ['soup', '#E4572E'], tip: ['lightbulb', '#E3B505'], guide: ['info', '#16A3A3'], personal: ['heart', '#EC6FA0'], ai: ['sparkles', '#7C5CFF'], joke: ['star', '#FF5D8F'] };
  let storiesData = [], storyKind = 'all', storyStage = 'all', storiesMore = false, lastPassM = null, storiesOn = true, avatarUrl = null;
  const safe = (fn) => { try { fn(); } catch (e) { console.error(e); } };

  let cfg = { tileUrl: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', tileAttribution: '&copy; OpenStreetMap contributors' };
  try { cfg = await api('/api/public/config'); } catch { /* defaults */ }
  if (cfg.demo) $('demo-banner').hidden = false;

  const map = makeMap('map', cfg);
  window.HK_MAP = map;
  const layers = { stages: L.layerGroup().addTo(map), track: L.layerGroup().addTo(map), cps: L.layerGroup().addTo(map), stories: L.layerGroup().addTo(map), memories: L.layerGroup().addTo(map), pois: L.layerGroup().addTo(map), me: null };
  let route = null, state = null, social = null, journal = [], routeBounds = null, firstFit = true;
  const poiMarkers = new Map();

  // ---------- static text + language
  function applyStatic() {
    document.querySelectorAll('[data-i]').forEach((n) => { n.textContent = t(n.dataset.i); });
    document.querySelectorAll('[data-ph]').forEach((n) => { n.placeholder = t(n.dataset.ph); });
    document.querySelectorAll('.lang button').forEach((b) => b.classList.toggle('on', b.dataset.lang === I.lang));
    const topoOn = map._hk.topo && map.hasLayer(map._hk.topo);
    $('btn-layer').textContent = topoOn ? t('layer_map') : t('layer_terrain');
    $('btn-layer').hidden = !map._hk.topo;
  }
  document.querySelectorAll('.lang button').forEach((b) => b.addEventListener('click', () => { I.set(b.dataset.lang); applyStatic(); renderAll(); drawPois(); }));

  function fitRoute() { if (routeBounds) map.fitBounds(routeBounds, { padding: [14, 14] }); }
  $('btn-fit').onclick = fitRoute;
  $('btn-route').onclick = () => { fitRoute(); $('map').scrollIntoView({ behavior: 'smooth' }); };
  $('btn-follow').onclick = () => {
    if (state && state.last_location) { map.setView([state.last_location.lat, state.last_location.lon], 15); if (layers.me) layers.me.openTooltip(); }
    else fitRoute();
    $('map').scrollIntoView({ behavior: 'smooth' });
  };
  $('btn-layer').onclick = () => {
    const { base, topo } = map._hk;
    if (!topo) return;
    if (map.hasLayer(topo)) { map.removeLayer(topo); base.addTo(map); } else { map.removeLayer(base); topo.addTo(map); }
    applyStatic();
  };
  $('btn-share').onclick = async () => {
    const url = cfg.publicUrl || location.origin + '/';
    try {
      if (navigator.share) await navigator.share({ title: 'HK62 — Hong Kong Island in One Day', text: t('title'), url });
      else { await navigator.clipboard.writeText(url); $('btn-share').textContent = t('share_copied'); setTimeout(() => ($('btn-share').textContent = t('share')), 2500); }
    } catch { /* cancelled */ }
  };
  const lb = $('lightbox');
  lb.querySelector('.close').onclick = () => lb.close();
  lb.onclick = (e) => { if (e.target === lb) lb.close(); };

  // ---------- route + stages
  const stageOf = (m) => {
    const cps = (state && state.checkpoints) || (route && route.checkpoints) || [];
    for (let i = 0; i < cps.length; i++) if (cps[i].route_m != null && m <= cps[i].route_m) return i;
    return Math.max(0, cps.length - 1);
  };

  async function loadRoute() {
    try { route = await api('/api/public/route'); } catch { route = null; }
    if (!route || !route.available) return;
    routeBounds = L.latLngBounds(route.points.map((p) => [p[0], p[1]]));
    $('route-attrib').textContent = `${route.attribution} · ${(route.total_m / 1000).toFixed(1)} km loop, counter-clockwise. Map data © OpenStreetMap contributors.`;
    const startIcon = L.divIcon({ className: 'start-icon', html: '<span>S/F</span>', iconSize: [38, 38], iconAnchor: [19, 19] });
    L.marker([route.points[0][0], route.points[0][1]], { icon: startIcon, keyboard: false, zIndexOffset: 500 }).bindTooltip(() => t('sf')).addTo(map);
    fitRoute();
  }

  function drawRoute() {
    if (!route || !route.available) return;
    const m = state ? state.progress_line_m || 0 : 0;
    layers.stages.clearLayers();
    // split the route into stage-coloured runs, each into done / remaining
    let run = [], runStage = null, runDone = null;
    const flush = () => {
      if (run.length > 1) {
        const c = STAGE_COLORS[runStage % STAGE_COLORS.length];
        if (runDone) {
          L.polyline(run, { color: '#ffffff', weight: 9, opacity: 0.9, lineJoin: 'round', interactive: false }).addTo(layers.stages);
          L.polyline(run, { color: c, weight: 6, opacity: 1, lineJoin: 'round', interactive: false }).addTo(layers.stages);
        } else {
          L.polyline(run, { color: c, weight: 4, opacity: 0.75, dashArray: '2 9', lineCap: 'round', lineJoin: 'round', interactive: false }).addTo(layers.stages);
        }
      }
    };
    const pts = route.points;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const s = stageOf(p[2]);
      const d = p[2] <= m;
      if (s !== runStage || d !== runDone) {
        const last = run[run.length - 1];
        flush();
        run = last ? [last] : [];
        runStage = s; runDone = d;
      }
      run.push([p[0], p[1]]);
    }
    flush();

    layers.track.clearLayers();
    const trk = state && (state.imported_track ? [state.imported_track] : state.track);
    for (const seg of trk || []) L.polyline(seg, { color: '#173A52', weight: 2, opacity: 0.55, interactive: false }).addTo(layers.track);

    layers.cps.clearLayers();
    const cps = (state && state.checkpoints) || route.checkpoints;
    cps.forEach((c, i) => {
      if (c.lat == null || c.is_finish) return;
      const st = c.status || 'pending';
      const color = STAGE_COLORS[i % STAGE_COLORS.length];
      const icon = L.divIcon({ className: `cp-icon ${st}${c.current ? ' current' : ''}`, html: `<span style="--c:${color}">${c.seq}</span>`, iconSize: [26, 26], iconAnchor: [13, 13] });
      const stg = I.stage(c.seq, c.stage_title, c.stage_route);
      L.marker([c.lat, c.lon], { icon, keyboard: false, zIndexOffset: 300 }).bindTooltip(el('span', { text: `${c.seq}. ${I.cp(c.seq, c.name, c.name === DEFAULT_CP[c.seq - 1])} — ${stg.title} · ${t('target', { t: c.target_time })}` })).addTo(layers.cps);
    });

    if (layers.me) { layers.me.remove(); layers.me = null; }
    if (state && state.last_location) {
      const stale = Date.now() - state.last_location.tst > 30 * 60000 + state.sharing.delay_min * 60000;
      const dot = avatarUrl ? `<span class="dot photo" style="background-image:url('${avatarUrl}')"></span>` : '<span class="dot">🚶</span>';
      const icon = L.divIcon({ className: `me-icon${stale ? ' stale' : ''}`, html: `<span class="pulse"></span>${dot}`, iconSize: [40, 40], iconAnchor: [20, 20] });
      layers.me = L.marker([state.last_location.lat, state.last_location.lon], { icon, zIndexOffset: 1000 }).bindTooltip(t('you_here', { t: fmtTime(state.last_location.tst) }), { direction: 'top', offset: [0, -16] }).addTo(map);
    }
  }

  // ---------- POIs
  function poiPopup(p) {
    const passed = state && p.route_m != null && state.progress_line_m >= p.route_m;
    const aiBox = el('div', { class: 'ai-box' });
    const box = el('div', { class: 'poi-pop' },
      el('div', { class: 'poi-h' }, iconEl(POI_ICON[p.id] || 'star', '#E4572E', 22, 'poi-emoji'), el('div', null, el('b', { text: I.tr(p.name) }), el('div', { class: 'muted small', text: `${p.name.zh}${p.route_m != null ? ' · ' + t('km_mark', { km: (p.route_m / 1000).toFixed(1) }) : ''}${state && state.expedition.started_at && p.route_m != null ? ' · ' + (passed ? t('passed') : t('ahead')) : ''}` }))),
      el('div', { class: 'poi-sec' }, el('div', { class: 'eyebrow', text: t('known_for') }), el('p', { text: I.tr(p.known) })),
      el('div', { class: 'poi-sec' }, el('div', { class: 'eyebrow', text: t('fun_fact') }), el('p', { text: I.tr(p.fact) })),
      cfg.ai ? el('button', { class: 'btn ai-btn', type: 'button', text: t('ai_more'), onclick: async (e) => {
        const b = e.currentTarget; b.disabled = true; aiBox.replaceChildren(el('p', { class: 'muted small', text: t('loading') }));
        try { const r = await api(`/api/public/poi/${encodeURIComponent(p.id)}/ai?lang=${I.lang}`); aiBox.replaceChildren(el('p', { text: r.text }), el('div', { class: 'muted tiny', text: t('ai_note') })); b.remove(); }
        catch { aiBox.replaceChildren(el('p', { class: 'muted small', text: t('ai_fail') })); b.disabled = false; }
      } }) : null,
      aiBox);
    return box;
  }

  function drawPois() {
    if (!route || !route.pois) return;
    layers.pois.clearLayers(); poiMarkers.clear();
    for (const p of route.pois) {
      const s = p.route_m != null ? stageOf(p.route_m) : 0;
      const icon = L.divIcon({ className: 'poi-pin', html: PIN(POI_ICON[p.id] || 'star', STAGE_COLORS[s % STAGE_COLORS.length]), iconSize: [34, 44], iconAnchor: [17, 43], popupAnchor: [0, -38], tooltipAnchor: [0, -30] });
      const mk = L.marker([p.lat, p.lon], { icon, keyboard: true, title: I.tr(p.name), zIndexOffset: 200 })
        .bindPopup(() => poiPopup(p), { maxWidth: 300, minWidth: 230, autoPanPadding: [20, 60] })
        .bindTooltip(I.tr(p.name), { direction: 'top' });
      mk.addTo(layers.pois);
      poiMarkers.set(p.id, mk);
    }
    renderPlaces();
  }

  function renderPlaces() {
    if (!route || !route.pois) return;
    $('places').replaceChildren(...route.pois.map((p) => {
      const s = p.route_m != null ? stageOf(p.route_m) : 0;
      const passed = state && state.expedition.started_at && p.route_m != null && state.progress_line_m >= p.route_m;
      return el('button', { class: `place${passed ? ' passed' : ''}`, type: 'button', style: `--c:${STAGE_COLORS[s % STAGE_COLORS.length]}`, onclick: () => {
        const mk = poiMarkers.get(p.id); if (!mk) return;
        $('map').scrollIntoView({ behavior: 'smooth' });
        map.setView([p.lat, p.lon], 15); setTimeout(() => mk.openPopup(), 350);
      } },
      iconEl(POI_ICON[p.id] || 'star', STAGE_COLORS[s % STAGE_COLORS.length], 26, 'place-emoji'),
      el('span', { class: 'place-name', text: I.tr(p.name) }),
      el('span', { class: 'place-km', text: p.route_m != null ? (passed ? '✓ ' : '') + t('km_mark', { km: (p.route_m / 1000).toFixed(1) }) : '' }));
    }));
  }

  function iconEl(name, color, size, cls) {
    const span = document.createElement('span');
    if (cls) span.className = cls;
    span.innerHTML = ICON(name, color, size); // static, trusted icon markup
    return span;
  }

  // ---------- Artem: avatar + gallery
  function initMeet() {
    const av = (cfg.avatars || []).slice(), ph = cfg.photos || [];
    if (!av.length && !ph.length) { $('meet').hidden = true; return; }
    avatarUrl = av[0] || null;
    const box = $('avatar');
    const imgs = av.map((u, i) => el('img', { src: u, alt: 'Artem', class: i === 0 ? 'on' : '', loading: i < 2 ? 'eager' : 'lazy' }));
    box.replaceChildren(...imgs);
    let k = 0;
    if (imgs.length > 1) setInterval(() => { imgs[k].classList.remove('on'); k = (k + 1) % imgs.length; imgs[k].classList.add('on'); }, 3500);
    $('gallery').replaceChildren(...ph.map((u) => el('img', { src: u, alt: 'Artem', loading: 'lazy', onclick: () => { lb.querySelector('img').src = u; lb.showModal(); } })));
  }

  // ---------- Discover: stories
  function storyNode(st) {
    const [ic, col] = KIND[st.kind] || KIND.tip;
    const badge = st.source === 'ai' ? t('ai_badge') : st.kind === 'personal' || st.source === 'admin' ? t('personal_badge') : '';
    return el('div', { class: 'story', style: `--c:${col}` },
      iconEl(ic, col, 18, 'story-ic'),
      el('div', null,
        el('b', { text: I.tr(st.title) }),
        el('p', { text: I.tr(st.body) }),
        st.img ? el('img', { class: 'entry-photo', src: st.img.replace(/\.jpg$/, '_t.jpg'), alt: '', loading: 'lazy', onclick: () => { lb.querySelector('img').src = st.img; lb.showModal(); } }) : null,
        st.photo ? el('img', { class: 'entry-photo', src: `/uploads/thumb_${st.photo}`, alt: '', loading: 'lazy', onclick: () => { lb.querySelector('img').src = `/uploads/${st.photo}`; lb.showModal(); } }) : null,
        el('div', { class: 'row', style: 'justify-content:flex-start;gap:12px' },
          badge ? el('span', { class: 'src', style: 'flex:none', text: badge }) : null,
          st.lat != null ? el('button', { class: 'linkish small', style: 'flex:none', text: t('show_on_map'), onclick: () => { $('map').scrollIntoView({ behavior: 'smooth' }); map.setView([st.lat, st.lon], 15); } }) : null,
          st.link ? el('a', { href: st.link, target: '_blank', rel: 'noopener noreferrer nofollow', class: 'small', style: 'flex:none', text: '↗' }) : null)));
  }
  function renderStories() {
    const kinds = ['all', ...Object.keys(KIND).filter((k) => storiesData.some((s) => s.kind === k))];
    $('kinds').replaceChildren(...kinds.map((k) => {
      const b = el('button', { class: `kind-chip${storyKind === k ? ' on' : ''}`, type: 'button', onclick: () => { storyKind = k; storiesMore = false; renderStories(); } });
      if (k !== 'all') b.append(iconEl(KIND[k][0], storyKind === k ? '#fff' : KIND[k][1], 14));
      b.append(document.createTextNode(k === 'all' ? t('all') : t('k_' + k)));
      return b;
    }));
    const cps = (state && state.checkpoints) || (route && route.checkpoints) || [];
    $('stagesf').replaceChildren(...['all', ...cps.map((_, i) => i)].map((k) => el('button', { class: `kind-chip${storyStage === k ? ' on' : ''}`, type: 'button', style: `--c:${k === 'all' ? '#1d3557' : STAGE_COLORS[k % STAGE_COLORS.length]}`, text: k === 'all' ? t('all_stages') : `${k + 1}. ${I.stage(cps[k].seq, cps[k].stage_title).title}`, onclick: () => { storyStage = k; storiesMore = false; renderStories(); } })));
    const list = storiesData.filter((s) => (storyKind === 'all' || s.kind === storyKind) && (storyStage === 'all' || (s.route_m != null && stageOf(s.route_m) === storyStage)));
    // newest generated/personal first, then curated in walking order
    const rank = (s) => (s.kind === 'personal' ? 2 : s.source === 'ai' ? 1 : 0);
    const order = storyStage === 'all' ? list.slice().sort((a, b) => rank(b) - rank(a) || (b.created_at || 0) - (a.created_at || 0)) : list.slice().sort((a, b) => a.route_m - b.route_m);
    safe(renderUpNext);
    const shown = order.slice(0, storiesMore ? 60 : 6).map(storyNode);
    if (!storiesMore && order.length > 6) shown.push(el('button', { class: 'chip', type: 'button', style: 'margin-top:8px', text: `+${order.length - 6}`, onclick: () => { storiesMore = true; renderStories(); } }));
    $('stories').replaceChildren(...(order.length ? shown : [el('p', { class: 'muted small', text: t('stories_none') })]));
    layers.stories.clearLayers();
    storyVis();
    if (!storiesOn) return;
    layers.memories.clearLayers();
    for (const st of storiesData) {
      if (st.lat == null || st.kind !== 'personal') continue;
      const thumb = st.img ? st.img.replace(/\.jpg$/, '_t.jpg') : null;
      const html = thumb ? `<span class="mem-ph" style="background-image:url('${thumb}')"></span><i>💭</i>` : '<span class="mem-ph heart">❤️</span>';
      const icon = L.divIcon({ className: 'mem-pin', html, iconSize: [46, 46], iconAnchor: [23, 23], popupAnchor: [0, -20] });
      L.marker([st.lat, st.lon], { icon, keyboard: false, zIndexOffset: 400 })
        .bindTooltip(el('span', { text: I.tr(st.title) }), { direction: 'top', offset: [0, -20] })
        .bindPopup(() => el('div', { class: 'story-card-pop mem-pop' }, el('div', { class: 'mem-kicker', text: t('mem_kicker') }), st.img ? el('img', { src: thumb, alt: '', style: 'width:100%;border-radius:10px;margin-bottom:6px;cursor:zoom-in', onclick: () => { lb.querySelector('img').src = st.img; lb.showModal(); } }) : null, el('b', { text: I.tr(st.title) }), el('p', { text: I.tr(st.body) })), { maxWidth: 300 })
        .addTo(layers.memories);
    }
    for (const st of storiesData) {
      if (st.lat == null || st.kind === 'personal') continue;
      const [ic, col] = KIND[st.kind] || KIND.tip;
      const icon = L.divIcon({ className: 'story-pin', html: `<span style="--c:${col}">${ICON(ic, col, 14)}</span>`, iconSize: [26, 26], iconAnchor: [13, 13] });
      L.marker([st.lat, st.lon], { icon, keyboard: false, zIndexOffset: 100 })
        .bindPopup(() => el('div', { class: 'story-card-pop' }, st.img ? el('img', { src: st.img.replace(/\.jpg$/, '_t.jpg'), alt: '', style: 'width:100%;border-radius:10px;margin-bottom:6px;cursor:zoom-in', onclick: () => { lb.querySelector('img').src = st.img; lb.showModal(); } }) : null, el('b', { text: I.tr(st.title) }), el('p', { text: I.tr(st.body) })), { maxWidth: 290 })
        .addTo(layers.stories);
    }
  }
  // what is coming up next along the trail (public, delayed position)
  function aheadItems(fromM, toM) {
    const pois = ((route && route.pois) || []).filter((p) => p.route_m != null).map((p) => ({ m: p.route_m, name: I.tr(p.name), poi: true, id: 'poi:' + p.id }));
    const sts = storiesData.filter((s) => s.route_m != null).map((s) => ({ m: s.route_m, name: I.tr(s.title), id: s.id }));
    return pois.concat(sts).filter((x) => x.m > fromM && x.m <= toM).sort((a, b) => a.m - b.m);
  }
  function renderUpNext() {
    const box = $('upnext');
    if (!state || !state.expedition.started_at || state.expedition.finished_at) { box.hidden = true; return; }
    const m = state.progress_line_m || 0;
    const next = aheadItems(m, m + 4000).slice(0, 4);
    box.hidden = !next.length;
    box.replaceChildren(el('b', { text: t('up_next') }), ...next.map((x) => el('span', { text: `${x.poi ? '📍' : '•'} ${x.name} · ${((x.m - m) / 1000).toFixed(1)} km` })));
  }
  // "Artem is passing …" alerts: in-page toast, plus a system notification if the viewer allowed it
  function checkPassing() {
    if (!state || !state.expedition.started_at) return;
    const m = state.progress_line_m || 0;
    const key = 'hk_pass_m';
    if (lastPassM === null) { const v = Number(localStorage.getItem(key)); lastPassM = Number.isFinite(v) && v > 0 && v <= m ? v : m; }
    if (m <= lastPassM) return;
    const passed = aheadItems(lastPassM, m).filter((x) => x.poi);
    const extra = aheadItems(lastPassM, m).filter((x) => !x.poi);
    lastPassM = m; try { localStorage.setItem(key, String(m)); } catch { /* private mode */ }
    const top = passed[passed.length - 1] || extra[extra.length - 1];
    if (!top) return;
    const msg = t('passing', { place: top.name });
    const sub = extra.length ? t('new_stories', { n: extra.length }) : '';
    const box = $('passing');
    box.replaceChildren(document.createTextNode(msg), sub ? el('small', { text: sub }) : '');
    box.hidden = false;
    box.onclick = () => { box.hidden = true; storyStage = stageOf(m); renderStories(); $('discover-card').scrollIntoView({ behavior: 'smooth' }); };
    clearTimeout(checkPassing.t); checkPassing.t = setTimeout(() => { box.hidden = true; }, 9000);
    try { if (localStorage.getItem('hk_bell') === '1' && 'Notification' in window && Notification.permission === 'granted' && document.hidden) new Notification('HK Around', { body: msg + (sub ? ' · ' + sub : ''), icon: avatarUrl || undefined, tag: 'hk-pass' }); } catch { /* not supported */ }
  }
  (function initBell() {
    const b = $('btn-bell');
    if (!('Notification' in window)) { b.title = t('bell_inpage'); }
    const sync = () => b.classList.toggle('on', localStorage.getItem('hk_bell') === '1');
    sync();
    b.onclick = async () => {
      const on = localStorage.getItem('hk_bell') === '1';
      if (on) { localStorage.setItem('hk_bell', '0'); sync(); return; }
      try { if ('Notification' in window && Notification.permission === 'default') await Notification.requestPermission(); } catch { /* ignore */ }
      localStorage.setItem('hk_bell', '1'); sync();
      const box = $('passing'); box.replaceChildren(document.createTextNode(t('bell_on'))); box.hidden = false; setTimeout(() => { box.hidden = true; }, 4000);
    };
  })();

  async function refreshStories() {
    try { storiesData = await api('/api/public/stories'); safe(renderStories); } catch { /* keep */ }
  }
  $('btn-dice').onclick = () => {
    if (!storiesData.length) return;
    const st = storiesData[Math.floor(Math.random() * storiesData.length)];
    if (st.lat != null) {
      $('map').scrollIntoView({ behavior: 'smooth' });
      map.setView([st.lat, st.lon], 15);
      setTimeout(() => L.popup({ maxWidth: 290 }).setLatLng([st.lat, st.lon]).setContent(el('div', { class: 'story-card-pop' }, el('b', { text: I.tr(st.title) }), el('p', { text: I.tr(st.body) }))).openOn(map), 400);
    } else { storyKind = 'all'; renderStories(); }
  };
  // story pins appear from zoom 12 so the whole-island view stays clean
  const storyVis = () => { const show = storiesOn && map.getZoom() >= 12; if (show && !map.hasLayer(layers.stories)) layers.stories.addTo(map); if (!show && map.hasLayer(layers.stories)) map.removeLayer(layers.stories); };
  map.on('zoomend', storyVis);
  $('btn-mem').onclick = () => { const on = !map.hasLayer(layers.memories); if (on) layers.memories.addTo(map); else map.removeLayer(layers.memories); $('btn-mem').classList.toggle('on', on); };
  $('btn-stories').onclick = () => { storiesOn = !storiesOn; $('btn-stories').classList.toggle('on', storiesOn); renderStories(); };
  function renderGuides() {
    $('guides').replaceChildren(...(cfg.guides || []).map((g) => el('a', { class: 'guide', href: g.url, target: '_blank', rel: 'noopener noreferrer' }, g.title, el('span', { text: I.tr(g.note) }))));
  }

  // ---------- panels
  function renderStatus() {
    const e = state.expedition;
    const st = $('status');
    st.textContent = t('st_' + e.status);
    st.className = `pill st-${e.status}`;
    const live = $('live-badge');
    if (state.sharing.paused && e.started_at && !e.finished_at) { live.hidden = false; live.textContent = t('paused'); live.className = 'pill warn'; }
    else if (e.started_at && !e.finished_at) { live.hidden = false; live.textContent = t('delayed', { n: state.sharing.delay_min }); live.className = 'pill ghost'; }
    else live.hidden = true;
  }

  function renderStats() {
    const s = state.stats, e = state.expedition;
    $('pct').textContent = s.progress_pct != null ? s.progress_pct.toFixed(s.progress_pct < 10 ? 1 : 0) : '0';
    $('remaining').textContent = fmtKm(s.remaining_m);
    const total = s.planned_m || 1, pos = s.route_pos_m || 0;
    const cps = state.checkpoints || [];
    let prev = 0;
    $('bar').replaceChildren(...cps.filter((c) => c.route_m != null).map((c, i) => {
      const w = ((c.route_m - prev) / total) * 100;
      const fill = Math.max(0, Math.min(1, (pos - prev) / Math.max(1, c.route_m - prev)));
      prev = c.route_m;
      return el('div', { class: 'seg', style: `width:${w}%;--c:${STAGE_COLORS[i % STAGE_COLORS.length]}`, title: I.stage(c.seq, c.stage_title).title }, el('i', { style: `width:${fill * 100}%` }));
    }));
    let note = t('progress_note');
    if (s.route_skipped_m > 200) note += ' ' + t('skipped_note', { km: fmtKm(s.route_skipped_m) });
    if (e.started_at && s.on_route === false) note += ' ' + t('off_route');
    $('progress-note').textContent = note;
    $('s-dist').textContent = fmtKm(s.distance_m, 2);
    $('s-plan').textContent = fmtKm(s.planned_m);
    $('s-elapsed').textContent = e.started_at ? fmtDur(s.elapsed_sec) : '—';
    $('s-started').textContent = e.started_at ? t('started', { t: fmtTime(e.started_at) }) : t('not_started');
    $('s-moving').textContent = s.moving_sec ? fmtDur(s.moving_sec) : '—';
    $('s-speed').textContent = s.avg_speed_kmh ? `${s.avg_speed_kmh.toFixed(1)} km/h` : '—';
    $('s-speed-h').textContent = s.avg_overall_kmh ? t('overall', { v: s.avg_overall_kmh.toFixed(1) }) : t('speed_h');
    if (e.finished_at) { $('s-eta').textContent = fmtTime(e.finished_at); $('s-eta-h').textContent = e.status === 'completed' ? t('finished') : t('ended'); }
    else if (s.eta) { $('s-eta').textContent = fmtTime(s.eta.at); $('s-eta-h').textContent = `${t('estimated')} · ${fmtDateTime(s.eta.at).split(',')[0]}`; }
    else { $('s-eta').textContent = '—'; $('s-eta-h').textContent = e.started_at ? t('need_data') : t('estimated'); }
    if (s.elevation_gain_planned != null) {
      $('s-elev').textContent = e.started_at && s.elevation_gain_route_so_far != null ? `${s.elevation_gain_route_so_far} m` : `${s.elevation_gain_planned} m`;
      $('s-elev-h').textContent = e.started_at ? t('elev_route', { v: s.elevation_gain_planned }) : t('elev_plan');
    } else { $('s-elev').textContent = 'N/A'; $('s-elev-h').textContent = t('na'); }
    const fr = $('freshness');
    const lastT = state.last_location ? state.last_location.tst : state.last_update_at;
    if (e.started_at && !e.finished_at) {
      const age = lastT ? Date.now() - lastT - state.sharing.delay_min * 60000 : null;
      let msg, cls = 'ok';
      if (state.sharing.paused) { msg = t('fresh_paused'); cls = 'warn'; }
      else if (!lastT) { msg = t('fresh_none', { n: state.sharing.delay_min }); cls = 'warn'; }
      else if (state.last_location_hidden === 'privacy_zone') msg = t('fresh_zone');
      else if (age > 20 * 60000) { msg = t('fresh_stale', { d: fmtDur(age / 1000) }); cls = 'stale'; }
      else msg = t('fresh_pos', { t: fmtTime(lastT), n: state.sharing.delay_min });
      fr.hidden = false; fr.textContent = msg; fr.className = `freshness ${cls}`;
    } else fr.hidden = true;
    $('s-last').textContent = lastT ? fmtTime(lastT) : '—';
    $('s-last-h').textContent = lastT ? `HKT · ${fmtDateTime(lastT).split(',')[0]}` : t('no_data');
  }

  function renderStage() {
    const e = state.expedition, cs = state.current_stage, nx = state.next_checkpoint;
    const card = $('stage-card');
    if (e.finished_at) { $('stage-title').textContent = e.status === 'completed' ? '🏁 ' + t('st_completed') : t('st_ended_early'); $('stage-route').textContent = ''; $('next-cp').textContent = ''; return; }
    const stg = cs ? I.stage(cs.seq, cs.title, cs.route) : null;
    card.style.setProperty('--c', cs ? STAGE_COLORS[(cs.seq - 1) % STAGE_COLORS.length] : '#2B7BB9');
    $('stage-title').textContent = stg ? `${cs.seq}. ${stg.title}` : '—';
    $('stage-route').textContent = stg ? stg.route : '';
    const cpSeq = cs ? cs.seq : 0;
    $('next-cp').replaceChildren(nx ? el('span', null, `${t('next_cp')}: `, el('b', { text: I.cp(cpSeq, nx.name, nx.name === DEFAULT_CP[cpSeq - 1]) }), nx.distance_m != null && e.started_at ? ` · ${t('to_go', { km: fmtKm(nx.distance_m) })}` : '', nx.target_time ? ` · ${t('target', { t: nx.target_time })}` : '') : '');
  }

  function renderStages() {
    const cps = state.checkpoints || [];
    let prevKm = 0;
    $('stages').replaceChildren(...cps.map((c, i) => {
      const km = c.route_m != null ? c.route_m / 1000 : null;
      const segKm = km != null ? km - prevKm : null; if (km != null) prevKm = km;
      const stg = I.stage(c.seq, c.stage_title, c.stage_route);
      const stLabel = c.status === 'reached' ? (c.at ? `✓ ${fmtTime(c.at)}` : '✓') : c.status === 'skipped' ? t('skipped') : c.current && state.expedition.started_at && !state.expedition.finished_at ? t('now') : '';
      return el('li', { class: `stage ${c.status}${c.current ? ' current' : ''}`, style: `--c:${STAGE_COLORS[i % STAGE_COLORS.length]}` },
        el('div', { class: 'stage-num', text: String(c.seq) }),
        el('div', { class: 'stage-body' },
          el('div', { class: 'stage-name' }, el('b', { text: stg.title })),
          el('div', { class: 'muted small' }, stg.route, km != null ? ` · ${km.toFixed(1)} km` : '', segKm != null ? ` (+${segKm.toFixed(1)})` : '')),
        el('div', { class: 'stage-time' }, el('div', { text: c.target_time || '' }), el('div', { class: 'stage-st', text: stLabel })));
    }));
  }

  function renderCountdown() {
    const e = state.expedition, cd = $('countdown');
    if (e.started_at) { cd.hidden = true; return; }
    cd.hidden = false;
    const ms = e.planned_start - Date.now();
    if (ms <= 0) { $('countdown-value').textContent = t('starting_soon'); return; }
    const d = Math.floor(ms / 86400000), h = Math.floor((ms % 86400000) / 3600000), m = Math.floor((ms % 3600000) / 60000), s = Math.floor((ms % 60000) / 1000);
    $('countdown-value').textContent = `${d ? d + 'd ' : ''}${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function renderFinish() {
    const e = state.expedition, s = state.stats, fc = $('finish-card');
    if (!e.finished_at) { fc.hidden = true; return; }
    fc.hidden = false;
    fc.replaceChildren(
      el('div', { class: 'eyebrow', text: `${t('report')} · ${t('st_' + e.status)}` }),
      el('div', { class: 'finish-big' }, el('b', { text: fmtKm(s.distance_m) }), el('span', { class: 'muted', text: ` ${t('walked_in', { d: fmtDur(s.elapsed_sec) })}` })),
      el('div', { class: 'muted', text: `${fmtDateTime(e.started_at)} → ${fmtDateTime(e.finished_at)} HKT · ${t('of_route', { p: s.progress_pct ?? 0 })}` }));
  }

  function renderJournal() {
    const box = $('journal');
    if (!journal.length) { box.replaceChildren(el('p', { class: 'muted', text: state && state.expedition.started_at ? t('no_entries_live', { n: state.sharing.delay_min }) : t('no_entries') })); return; }
    box.replaceChildren(...journal.map((j) => el('article', { class: `entry t-${j.type}` },
      el('div', { class: 'entry-icon', text: TYPE_ICON[j.type] || '•' }),
      el('div', { class: 'entry-body' },
        el('div', { class: 'entry-head' }, el('b', { text: j.title }), el('time', { class: 'muted small', text: `${fmtTime(j.ts)}` })),
        j.description ? el('p', { class: 'entry-desc', text: j.description }) : null,
        j.photo ? el('img', { class: 'entry-photo', src: `/uploads/thumb_${j.photo}`, alt: j.title, loading: 'lazy', onclick: () => { lb.querySelector('img').src = `/uploads/${j.photo}`; lb.showModal(); } }) : null,
        j.external_url ? el('a', { href: j.external_url, target: '_blank', rel: 'noopener noreferrer nofollow', class: 'ext', text: t('open_link') }) : null,
        j.lat != null ? el('button', { class: 'linkish small', text: t('show_on_map'), onclick: () => { map.setView([j.lat, j.lon], 15); $('map').scrollIntoView({ behavior: 'smooth' }); } }) : null))));
  }

  // ---------- audience
  function renderCheers() {
    const counts = (social && social.cheers) || {};
    const emojis = cfg.cheerEmoji || Object.keys(counts);
    $('cheers').replaceChildren(...emojis.map((e) => el('button', { class: 'cheer', type: 'button', 'aria-label': `Cheer ${e}`, onclick: (ev) => sendCheer(e, ev.currentTarget) },
      el('span', { class: 'cheer-e', text: e }), el('span', { class: 'cheer-n', text: String(counts[e] || 0) }))));
  }
  function floatEmoji(e, from) {
    const r = from.getBoundingClientRect();
    for (let i = 0; i < 6; i++) {
      const f = el('span', { class: 'floater', text: e, style: `left:${r.left + r.width / 2 + (Math.random() - 0.5) * 60}px;top:${r.top + window.scrollY}px;animation-delay:${i * 70}ms` });
      $('floaters').append(f); setTimeout(() => f.remove(), 1800);
    }
  }
  async function sendCheer(e, btn) {
    floatEmoji(e, btn);
    if (navigator.vibrate) navigator.vibrate(15);
    const n = btn.querySelector('.cheer-n'); n.textContent = String(Number(n.textContent) + 1);
    try { window.dispatchEvent(new CustomEvent('hk:cheer', { detail: e })); } catch { /* ignore */ }
    try { const r = await api('/api/public/cheer', { method: 'POST', body: JSON.stringify({ emoji: e }) }); if (social) social.cheers = r.cheers; } catch { /* rate-limited: fine */ }
  }
  function renderMessages() {
    const list = (social && social.messages) || [];
    const closed = social && social.mode === 'off';
    $('msg-form').hidden = closed;
    if (closed) $('msg-status').textContent = t('msg_closed');
    $('messages').replaceChildren(...(list.length ? list.map((m) => el('div', { class: 'msg' },
      el('div', { class: 'msg-h' }, el('b', { text: `${m.emoji ? m.emoji + ' ' : ''}${m.name}` }), el('span', { class: 'muted tiny', text: fmtDateTime(m.created_at) })),
      el('p', { text: m.text }),
      m.reply ? el('div', { class: 'msg-reply' }, el('b', { text: `🚶 ${t('reply')}: ` }), m.reply) : null))
      : [el('p', { class: 'muted small', text: t('msg_empty') })]));
  }
  $('msg-text').addEventListener('input', () => { $('msg-count').textContent = `${$('msg-text').value.length}/280`; });
  $('msg-name').value = localStorage.getItem('hk_name') || '';
  $('msg-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const btn = ev.submitter || $('msg-form').querySelector('button');
    btn.disabled = true;
    try {
      localStorage.setItem('hk_name', $('msg-name').value);
      const r = await api('/api/public/message', { method: 'POST', body: JSON.stringify({ name: $('msg-name').value, text: $('msg-text').value, lang: I.lang }) });
      $('msg-text').value = ''; $('msg-count').textContent = '0/280';
      $('msg-status').textContent = r.pending ? t('msg_pending') : t('msg_sent');
      await refreshSocial();
    } catch (e) { $('msg-status').textContent = e.message; }
    finally { btn.disabled = false; }
  });

  async function refreshSocial() {
    try { social = await api('/api/public/social'); } catch { return; }
    safe(renderCheers); safe(renderMessages);
  }

  function renderAll() {
    if (!state) return;
    safe(renderStatus); safe(renderStats); safe(renderStage); safe(renderStages); safe(renderCountdown); safe(renderFinish); safe(drawRoute); safe(renderPlaces); safe(renderJournal); safe(renderCheers); safe(renderMessages); safe(renderStories); safe(renderGuides);
  }

  async function refresh() {
    try {
      state = await api('/api/public/state');
      try { journal = await api('/api/public/journal'); } catch { /* keep old */ }
      renderAll();
      safe(checkPassing);
      try { window.dispatchEvent(new CustomEvent('hk:state', { detail: state })); } catch { /* old browser */ }
      if (firstFit) { firstFit = false; fitRoute(); drawPois(); }
    } catch {
      const fr = $('freshness'); fr.hidden = false; fr.textContent = t('conn'); fr.className = 'freshness stale';
    }
  }

  applyStatic();
  safe(initMeet);
  safe(renderGuides);
  await loadRoute();
  await refresh();
  refreshSocial();
  refreshStories();
  setInterval(refreshStories, 120000);
  setInterval(refresh, POLL_MS);
  setInterval(refreshSocial, 20000);
  setInterval(() => { if (state) safe(renderCountdown); }, 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { refresh(); refreshSocial(); } });
})();

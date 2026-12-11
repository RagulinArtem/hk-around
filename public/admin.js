/* HK62 admin — one-handed outdoor control panel */
(async function () {
  const { el, fmtKm, fmtDur, fmtTime, fmtDateTime, ago, STATUS, api, makeMap } = window.HK;
  const $ = (id) => document.getElementById(id);
  const A = (url, opts = {}) => api(url, { ...opts, admin: true });
  let state = null, map = null, meLayer = null, trackLayer = null, routeLayer = null;

  const TEMPLATES = [
    ['sunrise', 'Sunrise at the Southern Coast'], ['breakfast', 'Breakfast in Stanley'], ['checkpoint', 'Tai Tam Reservoir'],
    ['checkpoint', "Dragon's Back"], ['rest', 'Halfway Reset'], ['checkpoint', 'Back to Civilization'],
    ['sunset', 'Victoria Harbour at Night'], ['finish', 'Mission Complete'],
    ['lunch', 'Lunch'], ['dinner', 'Dinner'], ['weather', 'Weather update'], ['route_change', 'Route change'],
  ];

  function toast(msg, err) {
    const t = el('div', { class: `toast${err ? ' err' : ''}`, text: msg, role: 'status' });
    document.body.append(t);
    setTimeout(() => t.remove(), err ? 5000 : 2500);
  }
  async function run(label, fn) {
    try {
      const r = await fn();
      toast(r && r.queued ? `${label} queued — will send when signal returns` : `${label} ✓`);
      if (!(r && r.queued)) { try { await refresh(); } catch { /* the write may already have succeeded */ } }
      return r;
    } catch (e) { if (e.status === 401) return showLogin(); toast(`${label} failed: ${e.message}`, true); }
  }
  function showLogin() { $('login-view').hidden = false; $('main-view').hidden = true; }

  $('login-form').onsubmit = async (e) => {
    e.preventDefault();
    try { await api('/api/admin/login', { method: 'POST', body: JSON.stringify({ password: $('pw').value }) }); $('pw').value = ''; await start(); }
    catch (err) { toast(err.message, true); }
  };
  $('btn-logout').onclick = async () => { await api('/api/admin/logout', { method: 'POST' }); showLogin(); };

  // ---- actions
  const CONFIRM = {
    start: 'Start the challenge now? The clock starts immediately.',
    finish: 'Finish the challenge now?',
    end_early: 'End the expedition early? Unwalked km are not counted.',
    skip_stage: 'Skip the current stage? Skipped km are not counted.',
    reopen: 'Reopen the expedition (clear finish time)?',
  };
  document.querySelectorAll('[data-act]').forEach((b) => {
    b.addEventListener('click', async () => {
      const act = b.dataset.act;
      if (CONFIRM[act] && !confirm(CONFIRM[act])) return;
      let note;
      if (act === 'end_early' || act === 'skip_stage') { note = prompt('Reason (optional, e.g. weather):') || undefined; }
      await run(b.textContent.trim(), () => A('/api/admin/action', { method: 'POST', body: JSON.stringify({ action: act, note }) }));
    });
  });
  $('btn-reset').onclick = async () => {
    const c = prompt('Type RESET to undo the start (GPS points are kept).');
    if (c !== 'RESET') return;
    await run('Undo start', () => A('/api/admin/action', { method: 'POST', body: JSON.stringify({ action: 'reset_start', confirm: 'RESET' }) }));
  };
  $('btn-sharing').onclick = async () => {
    const paused = state && state.settings.sharing_paused_at;
    await run(paused ? 'Sharing resumed' : 'Sharing paused', () => A('/api/admin/action', { method: 'POST', body: JSON.stringify({ action: paused ? 'resume_sharing' : 'pause_sharing' }) }));
  };

  function getPosition() {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) return reject(new Error('Geolocation not available'));
      navigator.geolocation.getCurrentPosition((p) => resolve(p), (e) => reject(new Error(e.message || 'Location denied')), { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
    });
  }
  $('btn-sendloc').onclick = async () => {
    const b = $('btn-sendloc'); b.disabled = true; b.textContent = '📍 Locating…';
    try {
      const p = await getPosition();
      await run('Location sent', () => sendOrQueue('/api/admin/location', { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, tst: p.timestamp }));
    } catch (e) { toast(e.message, true); }
    finally { b.disabled = false; b.textContent = '📍 Send Current Location'; }
  };
  $('btn-checkin').onclick = async () => {
    const note = prompt('Check-in note (optional):', 'All good');
    if (note === null) return;
    let body = { action: 'check_in', note };
    try { const p = await getPosition(); body = { ...body, lat: p.coords.latitude, lon: p.coords.longitude }; await A('/api/admin/location', { method: 'POST', body: JSON.stringify({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, tst: p.timestamp }) }); } catch { /* fall back to last OwnTracks point */ }
    await run('Checked in', () => A('/api/admin/action', { method: 'POST', body: JSON.stringify(body) }));
  };
  $('btn-note').onclick = () => { resetForm(); $('n-type').value = 'note'; $('note-form').scrollIntoView({ behavior: 'smooth' }); $('n-title').focus(); };
  $('btn-photo').onclick = () => { resetForm(); $('n-type').value = 'photo'; $('note-form').scrollIntoView({ behavior: 'smooth' }); $('n-photo').click(); };

  // ---- journal form
  function resetForm() { $('n-id').value = ''; $('n-title').value = ''; $('n-desc').value = ''; $('n-url').value = ''; $('n-photo').value = ''; $('n-vis').value = 'public'; $('n-loc').checked = true; $('note-h').textContent = 'Add journal entry'; $('n-cancel').hidden = true; }
  $('n-cancel').onclick = resetForm;
  $('tpls').replaceChildren(...TEMPLATES.map(([type, title]) => el('button', { type: 'button', class: 'mini', text: title, onclick: () => { $('n-type').value = type; $('n-title').value = title; } })));
  // ---- offline outbox: text entries made without signal are kept on the phone and sent later
  const OUTBOX = 'hk_outbox';
  const outbox = () => { try { return JSON.parse(localStorage.getItem(OUTBOX) || '[]'); } catch { return []; } };
  const saveOutbox = (q) => { try { localStorage.setItem(OUTBOX, JSON.stringify(q.slice(-50))); } catch { /* full */ } renderOutbox(); };
  function renderOutbox() { const n = outbox().length; const b = $('outbox'); if (b) { b.hidden = !n; b.textContent = `📤 ${n} waiting to send (no signal). Retrying automatically.`; } }
  const isNetErr = (err) => !err.status; // fetch threw: offline / timeout
  const clientId = () => (window.crypto && typeof window.crypto.randomUUID === 'function' ? window.crypto.randomUUID().replace(/-/g, '') : `${Date.now()}_${Math.random().toString(36).slice(2)}`);
  async function sendOrQueue(url, body) {
    try { return await A(url, { method: 'POST', body: JSON.stringify(body) }); }
    catch (err) { if (!isNetErr(err)) throw err; const q = outbox(); q.push({ url, body, at: Date.now() }); saveOutbox(q); toast('No signal: saved on this phone, will send automatically'); return { queued: true }; }
  }
  async function flushOutbox() {
    const q = outbox(); if (!q.length) return;
    const rest = [];
    for (let i = 0; i < q.length; i++) {
      const it = q[i];
      try { await A(it.url, { method: 'POST', body: JSON.stringify(it.body) }); }
      catch (err) {
        if (isNetErr(err)) { rest.push(it, ...q.slice(i + 1)); break; }
        if (err.status === 401) rest.push(it); /* keep until the admin logs in again */
        /* other 4xx validation errors are dropped */
      }
    }
    saveOutbox(rest);
    if (rest.length < q.length) { toast(`Sent ${q.length - rest.length} saved item(s) ✓`); refresh().catch(() => {}); }
  }
  setInterval(() => flushOutbox().catch(() => {}), 20000);
  window.addEventListener('online', () => flushOutbox().catch(() => {}));

  // Convert any browser-decodable image (incl. iPhone HEIC in Safari) to JPEG before upload,
  // because the server cannot decode HEVC-based HEIC. Falls back to the original file.
  async function toJpeg(file) {
    if (!file || (file.type === 'image/jpeg' && file.size < 6e6)) return file;
    try {
      const url = URL.createObjectURL(file);
      const img = await new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = url; });
      const k = Math.min(1, 2400 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.86));
      return blob ? new File([blob], 'photo.jpg', { type: 'image/jpeg' }) : file;
    } catch { return file; }
  }
  async function uploadPhoto(file) {
    const fd = new FormData(); fd.append('photo', await toJpeg(file));
    return (await A('/api/admin/upload', { method: 'POST', body: fd })).photo;
  }

  async function renderStories() {
    try {
      const list = await A('/api/admin/stories');
      $('s-count').textContent = list.length;
      $('slist').replaceChildren(...list.map((s) => el('div', { class: 'row', style: `justify-content:space-between;opacity:${s.hidden ? 0.45 : 1};border-bottom:1px solid #eee;padding:4px 0` },
        el('span', { class: 'small', style: 'flex:1', text: `[${s.kind}${s.source === 'ai' ? ' ✨' : ''}] ${(s.title && (s.title.en || s.title.ru)) || ''}` }),
        el('button', { type: 'button', class: 'mini', style: 'flex:none', text: s.hidden ? 'Show' : 'Hide', onclick: () => run('story', async () => { await A(`/api/admin/stories/${s.id}`, { method: 'PUT', body: JSON.stringify({ hidden: !s.hidden }) }); renderStories(); }) }),
        String(s.id).startsWith('db') ? el('button', { type: 'button', class: 'mini', style: 'flex:none', text: '✕', onclick: () => run('story', async () => { await A(`/api/admin/stories/${s.id}`, { method: 'DELETE' }); renderStories(); }) }) : null)));
    } catch { /* ignore */ }
  }
  $('story-form').onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('s-save'); btn.disabled = true;
    try {
      const file = $('s-photo').files[0];
      const t = $('s-title').value.trim(), b = $('s-body').value.trim();
      const body = { sid: clientId(), kind: $('s-kind').value, title: { en: t, ru: t }, body: { en: b, ru: b }, use_last_location: $('s-loc').checked };
      if (file) body.photo = await uploadPhoto(file);
      const r = await sendOrQueue('/api/admin/stories', body);
      if (!r.queued) toast('Added ✓'); $('s-title').value = ''; $('s-body').value = ''; $('s-photo').value = ''; renderStories();
    } catch (err) { if (err.status === 401) showLogin(); else toast(err.message, true); }
    finally { btn.disabled = false; }
  };

  $('note-form').onsubmit = async (e) => {
    e.preventDefault();
    const id = $('n-id').value;
    const file = $('n-photo').files[0];
    const btn = $('n-save'); btn.disabled = true; btn.textContent = file ? 'Uploading…' : 'Saving…';
    try {
      let photo;
      if (file) {
        photo = await uploadPhoto(file);
      }
      const body = { type: $('n-type').value, title: $('n-title').value, description: $('n-desc').value, visibility: $('n-vis').value, external_url: $('n-url').value || '', client_id: clientId() };
      if (photo) body.photo = photo;
      if (id) await A(`/api/admin/journal/${id}`, { method: 'PUT', body: JSON.stringify(body) });
      else await sendOrQueue('/api/admin/journal', { ...body, attach_location: $('n-loc').checked });
      toast('Saved ✓'); resetForm(); await refresh();
    } catch (err) { if (err.status === 401) showLogin(); else toast(err.message, true); }
    finally { btn.disabled = false; btn.textContent = 'Save entry'; }
  };

  async function renderJournal() {
    const items = await A('/api/admin/journal');
    $('jlist').replaceChildren(...(items.length ? items.map((j) => el('div', { class: 'list-item' },
      el('div', { class: 'row', style: 'justify-content:space-between' }, el('b', { text: `${j.title}`, style: 'flex:1' }), el('span', { class: 'muted small', style: 'flex:none', text: `${fmtDateTime(j.ts)} · ${j.type}${j.visibility === 'private' ? ' · PRIVATE' : ''}` })),
      j.description ? el('div', { class: 'small', style: 'white-space:pre-wrap', text: j.description }) : null,
      j.photo ? el('img', { src: `/uploads/thumb_${j.photo}`, style: 'max-width:160px;border-radius:8px', alt: '' }) : null,
      el('div', { class: 'row', style: 'justify-content:flex-start' },
        el('button', { class: 'mini', style: 'flex:none', text: 'Edit', onclick: () => { $('n-id').value = j.id; $('n-type').value = j.type; $('n-title').value = j.title; $('n-desc').value = j.description || ''; $('n-url').value = j.external_url || ''; $('n-vis').value = j.visibility; $('note-h').textContent = 'Edit entry'; $('n-cancel').hidden = false; $('note-form').scrollIntoView({ behavior: 'smooth' }); } }),
        el('button', { class: 'mini', style: 'flex:none', text: j.visibility === 'public' ? 'Make private' : 'Make public', onclick: () => run('Updated', () => A(`/api/admin/journal/${j.id}`, { method: 'PUT', body: JSON.stringify({ visibility: j.visibility === 'public' ? 'private' : 'public' }) })) }),
        el('button', { class: 'mini danger', style: 'flex:none', text: 'Delete', onclick: () => confirm('Delete this entry?') && run('Deleted', () => A(`/api/admin/journal/${j.id}`, { method: 'DELETE' })) }))))
      : [el('p', { class: 'muted', text: 'No entries yet.' })]));
  }

  let seenMsgs = Number(localStorage.getItem('hk_seen_msgs') || 0);
  async function renderMessages() {
    let d;
    try { d = await A('/api/admin/messages'); } catch { return; }
    $('msg-mode').value = d.mode;
    const total = Object.values(d.cheers).reduce((a, b) => a + b, 0);
    $('cheer-sum').textContent = `${total} cheers · ${Object.entries(d.cheers).filter(([, n]) => n).map(([e, n]) => `${e}${n}`).join(' ')}`;
    const newest = d.messages.length ? d.messages[0].id : 0;
    $('msg-badge').textContent = String(d.messages.filter((m) => m.id > seenMsgs).length);
    $('msglist').replaceChildren(...(d.messages.length ? d.messages.slice(0, 80).map((m) => {
      const reply = el('input', { value: m.reply || '', placeholder: 'Reply publicly…', maxlength: '500' });
      return el('div', { class: `list-item${m.hidden ? ' hidden-msg' : ''}` },
        el('div', { class: 'row', style: 'justify-content:space-between' }, el('b', { style: 'flex:1', text: `${m.emoji ? m.emoji + ' ' : ''}${m.name}` }), el('span', { class: 'muted small', style: 'flex:none', text: `${fmtDateTime(m.created_at)}${m.hidden ? ' · HIDDEN' : ''}` })),
        el('div', { style: 'white-space:pre-wrap;overflow-wrap:anywhere', text: m.text }),
        el('div', { class: 'row' }, reply, el('button', { class: 'mini', style: 'flex:none', text: 'Reply', onclick: () => run('Reply saved', () => A(`/api/admin/messages/${m.id}`, { method: 'PUT', body: JSON.stringify({ reply: reply.value }) })) })),
        el('div', { class: 'row', style: 'justify-content:flex-start' },
          el('button', { class: 'mini', style: 'flex:none', text: m.hidden ? 'Show' : 'Hide', onclick: () => run(m.hidden ? 'Shown' : 'Hidden', () => A(`/api/admin/messages/${m.id}`, { method: 'PUT', body: JSON.stringify({ hidden: !m.hidden }) })) }),
          el('button', { class: 'mini danger', style: 'flex:none', text: 'Block sender', onclick: () => confirm('Hide all messages from this sender and block them?') && run('Blocked', () => A(`/api/admin/messages/${m.id}`, { method: 'PUT', body: JSON.stringify({ block: true }) })) })));
    }) : [el('p', { class: 'muted', text: 'No messages yet.' })]));
    $('msglist').onclick = () => { seenMsgs = newest; localStorage.setItem('hk_seen_msgs', String(newest)); $('msg-badge').textContent = '0'; };
  }
  $('msg-mode').onchange = () => run('Messages mode saved', () => A('/api/admin/settings', { method: 'POST', body: JSON.stringify({ messages_mode: $('msg-mode').value }) }));
  $('n-ai').onclick = async () => {
    const b = $('n-ai'); b.disabled = true; b.textContent = '✨ Writing…';
    try {
      const r = await A('/api/admin/ai/caption', { method: 'POST', body: JSON.stringify({ title: $('n-title').value, description: $('n-desc').value, type: $('n-type').value }) });
      $('n-desc').value = r.text; toast('AI text ready — edit if needed');
    } catch (e) { toast(e.message, true); }
    finally { b.disabled = false; b.textContent = '✨ Polish text with AI'; }
  };

  function renderCheckpoints() {
    $('cplist').replaceChildren(...state.checkpoints.map((c) => {
      const km = el('input', { value: c.route_m != null ? (c.route_m / 1000).toFixed(2) : '', inputmode: 'decimal', style: 'max-width:90px' });
      const name = el('input', { value: c.name });
      const tt = el('input', { value: c.target_time || '', style: 'max-width:80px' });
      const st = el('select', null, ...[['', c.status === 'reached' && c.how === 'auto' ? 'auto (reached)' : 'auto'], ['confirmed', 'confirmed'], ['skipped', 'skipped']].map(([v, l]) => el('option', { value: v, text: l })));
      st.value = c.how === 'confirmed' ? 'confirmed' : c.how === 'skipped' ? 'skipped' : '';
      return el('div', { class: 'list-item' },
        el('div', null, el('b', { text: `${c.seq}. ${c.stage_title}` }), el('span', { class: 'muted small', text: ` · ${c.status}${c.at ? ' ' + fmtTime(c.at) : ''}${c.current ? ' · CURRENT' : ''}` })),
        el('div', { class: 'row' }, name, km, tt, st,
          el('button', { class: 'mini', style: 'flex:none', text: 'Save', onclick: () => run('Checkpoint saved', () => A(`/api/admin/checkpoints/${c.id}`, { method: 'PUT', body: JSON.stringify({ name: name.value, route_km: c.is_finish ? undefined : km.value, target_time: tt.value, manual_status: st.value }) })) })));
    }));
  }

  function renderGps() {
    const lr = state.last_received;
    const age = lr ? Date.now() - lr.tst : null;
    $('gps-dot').className = `gps-dot ${age == null ? 'bad' : age < 5 * 60000 ? 'ok' : age < 20 * 60000 ? 'warn' : 'bad'}`;
    $('gps-age').textContent = lr ? `fix ${ago(lr.tst)}` : 'no data';
    const rows = lr ? [
      ['Source', lr.source], ['Fix time', `${fmtDateTime(lr.tst)} HKT`], ['Received', `${fmtTime(lr.received_at, { second: '2-digit' })} (${ago(lr.received_at)})`],
      ['Position', `${lr.lat.toFixed(5)}, ${lr.lon.toFixed(5)}`], ['Accuracy', lr.acc != null ? `±${Math.round(lr.acc)} m` : '—'], ['Battery', lr.batt != null ? `${lr.batt}%` : '—'],
      ['Points', `${state.stats.points} in session / ${state.total_points_all} total`],
    ] : [['Status', 'No GPS points received yet. Check OwnTracks settings.']];
    $('gps-kv').replaceChildren(...rows.flatMap(([k, v]) => [el('dt', { text: k }), el('dd', { text: String(v) })]));
  }

  let adminStories = [], routePois = [], aheadAt = 0;
  async function renderAhead() {
    if (!state || !state.expedition.started_at) return;
    const now = Date.now();
    if (now - aheadAt > 5 * 60000) {
      aheadAt = now;
      try { adminStories = await A('/api/admin/stories'); } catch { /* keep */ }
      try { const r = await api('/api/public/route'); routePois = r.pois || []; } catch { /* keep */ }
    }
    const m = state.stats.route_pos_m || 0;
    const lang = navigator.language && navigator.language.startsWith('ru') ? 'ru' : 'en';
    const tr = (o) => (o && (o[lang] || o.en || o.ru)) || '';
    const items = routePois.filter((p) => p.route_m != null).map((p) => ({ m: p.route_m, t: '📍 ' + tr(p.name), b: tr(p.fact) }))
      .concat(adminStories.filter((x) => !x.hidden && x.route_m != null).map((x) => ({ m: x.route_m, t: tr(x.title), b: tr(x.body) })))
      .filter((x) => x.m > m - 200 && x.m <= m + 3000).sort((a, b) => a.m - b.m).slice(0, 8);
    $('ahead').replaceChildren(...(items.length ? items.map((x) => el('details', { style: 'margin:4px 0' }, el('summary', { text: `${x.t} · ${Math.max(0, (x.m - m) / 1000).toFixed(1)} km` }), el('p', { class: 'small', text: x.b }))) : [el('span', { text: 'Nothing pinned in the next 3 km.' })]));
  }

  function renderStats() {
    const s = state.stats, e = state.expedition;
    const rows = [
      ['Status', (STATUS[e.status] || {}).label], ['Started', e.started_at ? fmtDateTime(e.started_at) : '—'], ['Elapsed', e.started_at ? fmtDur(s.elapsed_sec) : '—'],
      ['Distance walked', fmtKm(s.distance_m, 2)], ['Route progress', `${s.progress_pct ?? 0}% · at km ${(s.route_pos_m / 1000).toFixed(2)} / ${fmtKm(s.planned_m)}`],
      ['Skipped', fmtKm(s.route_skipped_m, 2)], ['On route', s.on_route == null ? '—' : s.on_route ? `yes (±${s.off_route_m} m)` : `NO — ${s.off_route_m} m away`],
      ['Moving', s.moving_sec ? fmtDur(s.moving_sec) : '—'], ['Avg speed', s.avg_speed_kmh ? `${s.avg_speed_kmh} km/h moving` : '—'],
      ['ETA', s.eta ? `${fmtDateTime(s.eta.at)} (${s.eta.paceMinPerKm} min/km)` : '—'],
      ['Stage', state.current_stage ? `${state.current_stage.seq}. ${state.current_stage.title}` : '—'],
      ['Next', state.next_checkpoint ? `${state.next_checkpoint.name} · ${fmtKm(state.next_checkpoint.distance_m)}` : '—'],
      ['Public', state.settings.sharing_paused_at ? `PAUSED since ${fmtTime(state.settings.sharing_paused_at)}` : `delay ${state.settings.public_delay_min} min · privacy ${state.settings.privacy_radius_m} m`],
    ];
    $('stats-kv').replaceChildren(...rows.flatMap(([k, v]) => [el('dt', { text: k }), el('dd', { text: String(v) })]));
    const st = STATUS[e.status] || STATUS.ready;
    $('status').textContent = st.label; $('status').className = `pill ${st.cls}`;
    $('hdr-sub').textContent = e.name;
    const can = {
      start: !e.started_at, pause: e.status === 'in_progress', resume: e.status === 'resting', complete_stage: !!e.started_at && !e.finished_at, skip_stage: !!e.started_at && !e.finished_at,
      finish: !!e.started_at && !e.finished_at, end_early: !!e.started_at && !e.finished_at, reopen: !!e.finished_at,
    };
    document.querySelectorAll('[data-act]').forEach((b) => { if (b.dataset.act in can) b.disabled = !can[b.dataset.act]; });
    $('btn-sharing').textContent = state.settings.sharing_paused_at ? '▶ Resume Public Sharing' : '⏸ Pause Public Sharing';
    if (document.activeElement !== $('set-delay')) $('set-delay').value = state.settings.public_delay_min;
    if (document.activeElement !== $('set-radius')) $('set-radius').value = state.settings.privacy_radius_m;
    $('set-tracksrc').value = state.settings.public_track_source;
    $('imp-info').textContent = state.imported ? `Imported: ${state.imported.name} · ${fmtKm(state.imported.total_m)} · ${state.imported.points} pts` : 'No final track imported.';
    $('route-info').textContent = s.planned_m ? `Active route: ${fmtKm(s.planned_m, 2)}${s.elevation_gain_planned ? ` · +${s.elevation_gain_planned} m` : ''}` : 'No route loaded!';
  }

  function renderMap() {
    if (!map) return;
    trackLayer.clearLayers();
    for (const seg of state.track) L.polyline(seg, { color: '#E4572E', weight: 4 }).addTo(trackLayer);
    if (meLayer) meLayer.remove();
    const lr = state.last_received;
    if (lr) {
      meLayer = L.circleMarker([lr.lat, lr.lon], { radius: 8, color: '#fff', weight: 3, fillColor: '#E4572E', fillOpacity: 1 }).addTo(map);
      if (lr.acc) L.circle([lr.lat, lr.lon], { radius: lr.acc, color: '#E4572E', weight: 1, fillOpacity: 0.08 }).addTo(trackLayer);
    }
  }

  async function refresh() {
    try {
      state = await A('/api/admin/state');
      renderAhead().catch(() => {});
      if (!$('n-type').options.length) $('n-type').replaceChildren(...state.journal_types.map((t) => el('option', { value: t, text: t.replace('_', ' ') }))); $('n-type').value = 'note';
      renderGps(); renderStats(); renderCheckpoints(); renderMap();
      await renderJournal();
      await renderMessages();
    } catch (e) { if (e.status === 401) showLogin(); else toast(`Refresh failed: ${e.message}`, true); }
  }

  // ---- settings & GPX
  $('save-settings').onclick = () => run('Settings saved', () => A('/api/admin/settings', { method: 'POST', body: JSON.stringify({ public_delay_min: Number($('set-delay').value), privacy_radius_m: Number($('set-radius').value) }) }));
  $('save-tracksrc').onclick = () => run('Track source saved', () => A('/api/admin/settings', { method: 'POST', body: JSON.stringify({ public_track_source: $('set-tracksrc').value }) }));
  $('gpx-route-btn').onclick = async () => {
    const f = $('gpx-route').files[0]; if (!f) return toast('Choose a GPX file', true);
    if (!confirm('Replace the active route? Checkpoints will be re-snapped.')) return;
    const fd = new FormData(); fd.append('gpx', f); fd.append('direction', $('gpx-dir').value);
    if ($('gpx-lat').value) fd.append('start_lat', $('gpx-lat').value);
    if ($('gpx-lon').value) fd.append('start_lon', $('gpx-lon').value);
    const r = await run('Route imported', () => A('/api/admin/import-gpx', { method: 'POST', body: fd }));
    if (r) toast(`Route: ${(r.route.total_m / 1000).toFixed(2)} km${r.route.reversed ? ', reversed' : ''}`);
  };
  $('gpx-final-btn').onclick = async () => {
    const f = $('gpx-final').files[0]; if (!f) return toast('Choose a GPX file', true);
    const fd = new FormData(); fd.append('gpx', f); fd.append('kind', 'final');
    await run('Final track imported', () => A('/api/admin/import-gpx', { method: 'POST', body: fd }));
  };

  async function start() {
    $('login-view').hidden = true; $('main-view').hidden = false;
    if (!map) {
      const cfg = await api('/api/public/config');
      if (cfg.demo) $('demo-banner').hidden = false;
      map = makeMap('adm-map', cfg);
      trackLayer = L.layerGroup().addTo(map);
      const route = await api('/api/public/route');
      if (route.available) { routeLayer = L.polyline(route.points.map((p) => [p[0], p[1]]), { color: '#2B7BB9', weight: 3, dashArray: '5 6' }).addTo(map); map.fitBounds(routeLayer.getBounds()); }
    }
    await refresh();
    renderStories();
    renderOutbox();
    flushOutbox().catch(() => {});
  }

  try { await A('/api/admin/state'); await start(); } catch { showLogin(); }
  setInterval(() => { if (!$('main-view').hidden && !document.hidden) refresh(); }, 20000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('main-view').hidden) refresh(); });
})();

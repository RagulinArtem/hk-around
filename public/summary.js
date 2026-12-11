// Public stats dashboard: aggregates only (no coordinates), from delayed data. Plain SVG charts.
(function () {
  'use strict';
  const I = window.I18N;
  const TX = {
    title: ['Stats & achievements', 'Статистика и ачивки', '數據與成就'],
    note: ['Delayed public data, updates every minute. Times in Hong Kong time.', 'Публичные данные с задержкой, обновляются раз в минуту. Время гонконгское.', '公開數據有延遲，每分鐘更新。時間為香港時間。'],
    km: ['Distance', 'Дистанция', '距離'], elapsed: ['Elapsed', 'Прошло времени', '經過時間'], moving: ['Moving', 'В движении', '移動時間'], avg: ['Avg moving speed', 'Средняя скорость', '平均移動速度'],
    fastest: ['Fastest km', 'Быстрый км', '最快一公里'], cheers: ['Cheers', 'Подбадривания', '打氣'], messages: ['Messages', 'Сообщения', '留言'], ach: ['Achievements', 'Ачивки', '成就'],
    hourly: ['Kilometres per hour of the day', 'Километры по часам', '每小時公里數'], pace: ['Distance over time', 'Дистанция во времени', '距離走勢'], splits: ['Minutes per kilometre', 'Минут на километр', '每公里分鐘'],
    stages: ['Stages', 'Этапы', '路段'], back: ['← Back to the live map', '← Назад к живой карте', '← 返回即時地圖'], none: ['Data appears after the start.', 'Данные появятся после старта.', '開始後會顯示數據。'],
    reached: ['reached', 'пройден', '已到達'], pending: ['ahead', 'впереди', '未到'], skipped: ['skipped', 'пропущен', '略過'], target: ['plan', 'план', '計劃'],
  };
  const li = () => ({ en: 0, ru: 1, zh: 2 }[I.lang] || 0);
  const tx = (k) => (TX[k] || [k])[li()] || TX[k][0];
  const hk = (t) => new Date(t).toLocaleTimeString('en-GB', { timeZone: 'Asia/Hong_Kong', hour: '2-digit', minute: '2-digit' });
  const dur = (m) => `${Math.floor(m / 60)}h ${String(Math.round(m % 60)).padStart(2, '0')}m`;
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const NS = 'http://www.w3.org/2000/svg';
  const svgEl = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };
  const COLORS = ['#E4572E', '#EC6FA0', '#F39237', '#2E9E5B', '#8DB83F', '#E3B505', '#2B7BB9', '#3B4BA8', '#16A3A3'];
  let data = null;

  function bars(box, items, { label, value, fmt }) {
    box.replaceChildren();
    if (!items.length) { box.append(el('p', 'muted small', tx('none'))); return; }
    const W = 640, H = 200, pad = 26, max = Math.max(...items.map(value), 0.001), bw = (W - pad) / items.length;
    const s = svgEl('svg', { viewBox: `0 0 ${W} ${H + 24}`, role: 'img' });
    items.forEach((it, i) => {
      const v = value(it), h = Math.max(2, (v / max) * (H - 20));
      const r = svgEl('rect', { x: pad + i * bw + 2, y: H - h, width: Math.max(2, bw - 4), height: h, rx: 4, fill: COLORS[i % COLORS.length] });
      const tt = svgEl('title', {}); tt.textContent = `${label(it)}: ${fmt(v)}`; r.append(tt); s.append(r);
      if (items.length <= 24 || i % Math.ceil(items.length / 24) === 0) { const tl = svgEl('text', { x: pad + i * bw + bw / 2, y: H + 16, 'text-anchor': 'middle', 'font-size': 11, fill: '#5b6b7f' }); tl.textContent = label(it); s.append(tl); }
    });
    const top = svgEl('text', { x: 2, y: 12, 'font-size': 11, fill: '#5b6b7f' }); top.textContent = fmt(max); s.append(top);
    box.append(s);
  }
  function line(box, pts) {
    box.replaceChildren();
    if (pts.length < 2) { box.append(el('p', 'muted small', tx('none'))); return; }
    const W = 640, H = 200, t0 = pts[0].t, t1 = pts[pts.length - 1].t, max = Math.max(...pts.map((p) => p.km), 1);
    const x = (t) => 30 + ((t - t0) / Math.max(1, t1 - t0)) * (W - 40), y = (k) => H - (k / max) * (H - 16);
    const d = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.km).toFixed(1)}`).join('');
    const s = svgEl('svg', { viewBox: `0 0 ${W} ${H + 24}`, role: 'img' });
    const grad = svgEl('linearGradient', { id: 'g', x1: 0, x2: 1, y1: 0, y2: 0 });
    COLORS.forEach((c, i) => grad.append(svgEl('stop', { offset: `${(i / (COLORS.length - 1)) * 100}%`, 'stop-color': c })));
    const defs = svgEl('defs', {}); defs.append(grad); s.append(defs);
    s.append(svgEl('path', { d: `${d}L${x(t1)},${H}L${x(t0)},${H}Z`, fill: 'url(#g)', opacity: 0.18 }));
    s.append(svgEl('path', { d, fill: 'none', stroke: 'url(#g)', 'stroke-width': 4, 'stroke-linejoin': 'round' }));
    for (let i = 0; i <= 4; i++) { const t = t0 + (i / 4) * (t1 - t0); const tl = svgEl('text', { x: x(t), y: H + 16, 'text-anchor': 'middle', 'font-size': 11, fill: '#5b6b7f' }); tl.textContent = hk(t); s.append(tl); }
    const top = svgEl('text', { x: 2, y: 12, 'font-size': 11, fill: '#5b6b7f' }); top.textContent = `${max.toFixed(1)} km`; s.append(top);
    box.append(s);
  }

  function render() {
    document.querySelectorAll('.lang button').forEach((b) => b.classList.toggle('on', b.dataset.lang === I.lang));
    $('s-title').textContent = tx('title'); $('s-note').textContent = tx('note'); $('back').textContent = tx('back');
    for (const k of ['hourly', 'pace', 'splits', 'stages']) $('h-' + k).textContent = tx(k);
    $('h-ach').textContent = tx('ach');
    if (!data) return;
    const T = data.totals, got = data.achievements.filter((a) => a.at).length;
    const tiles = [[tx('km'), `${T.km} km`], [tx('elapsed'), dur(T.elapsed_min)], [tx('moving'), dur(T.moving_min)], [tx('avg'), T.avg_kmh ? `${T.avg_kmh} km/h` : '—'],
      [tx('fastest'), data.fastest_km ? `${data.fastest_km.min} min (km ${data.fastest_km.km})` : '—'], [tx('cheers'), String(T.cheers)], [tx('messages'), String(T.messages)], [tx('ach'), `${got}/${data.achievements.length}`]];
    $('tiles').replaceChildren(...tiles.map(([k, v], i) => { const d = el('div', 'tile'); d.style.setProperty('--c', COLORS[i % COLORS.length]); d.append(el('span', 'muted small', k), el('b', null, v)); return d; }));
    bars($('hourly'), data.hourly, { label: (h) => h.hour.slice(0, 2), value: (h) => h.km, fmt: (v) => `${v.toFixed(1)} km` });
    line($('pace'), data.minutes.filter((_, i) => i % 5 === 0).map((m) => ({ t: m.t, km: m.km })));
    bars($('splits'), data.splits, { label: (s) => String(s.km), value: (s) => s.min, fmt: (v) => `${v.toFixed(1)} min` });
    $('stages').replaceChildren(...data.stages.map((s, i) => { const r = el('div', 'stage-row'); r.style.setProperty('--c', COLORS[i % COLORS.length]); r.append(el('b', null, `${s.seq}. ${s.name}`), el('span', 'muted small', `${s.status === 'reached' && s.at ? hk(s.at) : tx(s.status === 'skipped' ? 'skipped' : 'pending')} · ${tx('target')} ${s.target || '—'}`)); return r; }));
    $('ach').replaceChildren(...data.achievements.map((a) => { const b = el('div', `ach${a.at ? ' on' : ''}`); b.append(el('span', 'ach-e', a.at ? a.emoji : '🔒'), el('span', 'ach-t', a.title[I.lang] || a.title.en), el('span', 'ach-w', a.at ? hk(a.at) : '')); return b; }));
  }
  async function load() { try { const r = await fetch('/api/public/summary'); if (r.ok) { data = await r.json(); render(); } } catch { /* offline */ } }
  document.querySelectorAll('.lang button').forEach((b) => b.addEventListener('click', () => { I.set(b.dataset.lang); render(); }));
  render(); load(); setInterval(load, 60000);
})();

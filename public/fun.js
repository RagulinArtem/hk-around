// Easter eggs and celebrations. Purely decorative: every handler is guarded, nothing here can
// break the map, the stats or the cheers.
(function () {
  'use strict';
  const L = window.L, I = window.I18N;
  const lang = () => (I && I.lang) || 'en';
  const T = {
    egg_found: { en: '🥟 You found a hidden dumpling! {n}/{t}', ru: '🥟 Ты нашёл спрятанный пельмешек! {n}/{t}', zh: '🥟 你搵到一粒隱藏餃子！{n}/{t}' },
    egg_all: { en: '🏆 All dumplings found! You are an honorary Hong Konger.', ru: '🏆 Все пельмешки найдены! Ты почётный гонконгец.', zh: '🏆 全部餃子搵晒！你係榮譽香港人。' },
    logo: { en: '🐉 Dragon mode on. Artem got +10 to stamina.', ru: '🐉 Режим дракона включён. Артём получил +10 к выносливости.', zh: '🐉 龍模式開啟，Artem 體力 +10。' },
    rain: { en: '🥟 Dim sum rain!', ru: '🥟 Дождь из дим‑самов!', zh: '🥟 落點心雨！' },
    combo: { en: '🔥 Super fan! You sent {n} cheers.', ru: '🔥 Суперфанат! Ты отправил {n} подбадриваний.', zh: '🔥 超級粉絲！你已打氣 {n} 次。' },
    km10: { en: '🎉 Artem has walked 10 km!', ru: '🎉 Артём прошёл 10 км!', zh: '🎉 Artem 已行咗 10 公里！' },
    half: { en: '🏅 Half marathon done: 21.1 km!', ru: '🏅 Полумарафон позади: 21,1 км!', zh: '🏅 完成半馬：21.1 公里！' },
    km30: { en: '💪 30 km: halfway around the island!', ru: '💪 30 км: половина острова!', zh: '💪 30 公里：已經行咗半個島！' },
    marathon: { en: '🏆 A full marathon: 42.2 km on foot!', ru: '🏆 Целый марафон: 42,2 км пешком!', zh: '🏆 全馬距離：步行 42.2 公里！' },
    km50: { en: '🚀 50 km! The finish is getting close.', ru: '🚀 50 км! Финиш уже близко.', zh: '🚀 50 公里！終點就快到。' },
    finish: { en: '🎆 Artem finished the whole island!', ru: '🎆 Артём обошёл весь остров!', zh: '🎆 Artem 行完成個港島！' },
    sunrise: { en: '🌅 Sunrise over Hong Kong Island. Day one of the legend.', ru: '🌅 Рассвет над островом. Легенда начинается.', zh: '🌅 港島日出，傳奇開始。' },
    lights: { en: '✨ 20:00: Symphony of Lights is on over the harbour.', ru: '✨ 20:00: над гаванью начинается Symphony of Lights.', zh: '✨ 晚上八點：幻彩詠香江開始。' },
  };
  const t = (k, v = {}) => { const o = T[k] || {}; let s = o[lang()] || o.en || ''; for (const [a, b] of Object.entries(v)) s = s.replace(`{${a}}`, b); return s; };
  const store = { get: (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } } };

  // ---- toast + emoji confetti
  function toast(msg) {
    const box = document.getElementById('passing');
    if (!box) return;
    box.replaceChildren(document.createTextNode(msg));
    box.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(() => { box.hidden = true; }, 6000);
  }
  function confetti(chars = ['🎉', '🥟', '🧋', '✨', '🐉'], n = 36) {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const layer = document.createElement('div');
    layer.className = 'fun-rain';
    for (let i = 0; i < n; i++) {
      const s = document.createElement('span');
      s.textContent = chars[i % chars.length];
      s.style.left = Math.random() * 100 + 'vw';
      s.style.animationDelay = Math.random() * 1.2 + 's';
      s.style.fontSize = 18 + Math.random() * 18 + 'px';
      layer.appendChild(s);
    }
    document.body.appendChild(layer);
    setTimeout(() => layer.remove(), 4200);
  }

  // ---- 1. hidden dumplings on the map (visible only when zoomed in close)
  const EGGS = [
    [22.2478, 114.1555], [22.2366, 114.1952], [22.2184, 114.2132], [22.2399, 114.2290], [22.2465, 114.2449],
    [22.2665, 114.2405], [22.2847, 114.2196], [22.2800, 114.1840], [22.2867, 114.1527], [22.2852, 114.1325],
  ];
  function initEggs() {
    const map = window.HK_MAP; if (!map || !L) return;
    const found = new Set(store.get('hk_eggs', []));
    const layer = L.layerGroup();
    EGGS.forEach((ll, i) => {
      if (found.has(i)) return;
      const icon = L.divIcon({ className: 'egg-pin', html: '<span>🥟</span>', iconSize: [24, 24], iconAnchor: [12, 12] });
      const m = L.marker(ll, { icon, keyboard: false, title: '?' });
      m.on('click', () => {
        found.add(i); store.set('hk_eggs', [...found]); layer.removeLayer(m);
        if (found.size >= EGGS.length) { toast(t('egg_all')); confetti(['🥟', '🏆', '🎉']); } else { toast(t('egg_found', { n: found.size, t: EGGS.length })); confetti(['🥟'], 14); }
      });
      m.addTo(layer);
    });
    const vis = () => { const show = map.getZoom() >= 15; if (show && !map.hasLayer(layer)) layer.addTo(map); if (!show && map.hasLayer(layer)) map.removeLayer(layer); };
    map.on('zoomend', vis); vis();
  }

  // ---- 2. tap the HK62 logo 5 times
  function initLogo() {
    const logo = document.querySelector('.logo'); if (!logo) return;
    let taps = 0, timer = null;
    logo.style.cursor = 'pointer';
    logo.addEventListener('click', (e) => {
      e.preventDefault();
      taps++; clearTimeout(timer); timer = setTimeout(() => { taps = 0; }, 1500);
      if (taps >= 5) { taps = 0; logo.classList.add('dragon'); setTimeout(() => logo.classList.remove('dragon'), 2400); toast(t('logo')); confetti(['🐉', '🔥', '✨']); }
    });
  }

  // ---- 3. type "dimsum" (or "点心") anywhere outside inputs
  function initTyping() {
    let buf = '';
    document.addEventListener('keydown', (e) => {
      if (e.target && /input|textarea|select/i.test(e.target.tagName)) return;
      if (!e.key || e.key.length !== 1) return;
      buf = (buf + e.key.toLowerCase()).slice(-12);
      if (buf.endsWith('dimsum') || buf.endsWith('点心') || buf.endsWith('пельмени')) { buf = ''; toast(t('rain')); confetti(['🥟', '🥠', '🍤', '🧋'], 48); }
    });
  }

  // ---- 3b. on phones: tap Artem's avatar 3 times quickly
  function initAvatar() {
    const av = document.getElementById('avatar'); if (!av) return;
    let taps = 0, timer = null;
    av.addEventListener('click', () => {
      taps++; clearTimeout(timer); timer = setTimeout(() => { taps = 0; }, 900);
      if (taps >= 3) { taps = 0; toast(t('rain')); confetti(['🥟', '🥠', '🍤', '🧋'], 48); }
    });
  }

  // ---- 4. cheer combos
  function initCheers() {
    let n = store.get('hk_cheer_n', 0);
    window.addEventListener('hk:cheer', () => {
      n++; store.set('hk_cheer_n', n);
      if (n === 10 || n === 50 || n === 100) { toast(t('combo', { n })); confetti(['🔥', '👏', '💪'], 24); }
    });
  }

  // ---- 5. milestones + time-of-day moments (once per browser)
  const MILESTONES = [[10000, 'km10'], [21097, 'half'], [30000, 'km30'], [42195, 'marathon'], [50000, 'km50']];
  function initMilestones() {
    let first = true;
    window.addEventListener('hk:state', (ev) => {
      try {
        const s = ev.detail; if (!s || !s.expedition || !s.expedition.started_at) return;
        const seen = new Set(store.get('hk_seen', []));
        const walked = Math.max((s.stats && s.stats.distance_m) || 0, s.progress_line_m || 0);
        const fire = (key, chars) => { if (seen.has(key)) return; seen.add(key); store.set('hk_seen', [...seen]); if (!first) { toast(t(key)); confetti(chars); } };
        // on the very first load we only record what already happened, without fireworks
        for (const [m, key] of MILESTONES) if (walked >= m) fire(key, ['🎉', '🏅', '🥟', '✨']);
        if (s.expedition.finished_at) fire('finish', ['🎆', '🎇', '🏆', '🎉']);
        const hk = new Date(Date.now() + 8 * 3600e3); const hh = hk.getUTCHours(), mm = hk.getUTCMinutes();
        if (!s.expedition.finished_at && hh === 6 && mm >= 40) fire('sunrise', ['🌅', '☀️']);
        if (!s.expedition.finished_at && hh === 20 && mm < 20) fire('lights', ['✨', '🌃', '💡']);
        first = false;
      } catch { /* decorative only */ }
    });
  }

  function init() {
    for (const f of [initEggs, initLogo, initTyping, initAvatar, initCheers, initMilestones]) { try { f(); } catch (e) { console.warn('[fun]', e); } }
  }
  if (document.readyState === 'complete') setTimeout(init, 1500); else window.addEventListener('load', () => setTimeout(init, 1500));
})();

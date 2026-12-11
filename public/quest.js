// Quest card on the main page: achievements unlocked so far (from delayed public data).
(function () {
  'use strict';
  const L = () => (window.I18N && window.I18N.lang) || 'en';
  const TX = {
    title: { en: 'Artem\'s quest', ru: 'Квест Артёма', zh: 'Artem 的任務' },
    unlocked: { en: '{n} of {t} achievements unlocked', ru: 'Открыто ачивок: {n} из {t}', zh: '已解鎖 {n} / {t} 個成就' },
    stats: { en: '📊 Live stats & charts', ru: '📊 Статистика и графики', zh: '📊 即時數據及圖表' },
    locked: { en: 'locked', ru: 'закрыто', zh: '未解鎖' },
    new_ach: { en: '🏆 Achievement unlocked: {a}', ru: '🏆 Новая ачивка: {a}', zh: '🏆 解鎖成就：{a}' },
  };
  const tx = (k, v = {}) => { let s = (TX[k] || {})[L()] || (TX[k] || {}).en || ''; for (const [a, b] of Object.entries(v)) s = s.replace(`{${a}}`, b); return s; };
  const hk = (t) => new Date(t).toLocaleTimeString('en-GB', { timeZone: 'Asia/Hong_Kong', hour: '2-digit', minute: '2-digit' });
  let data = null, first = true, all = false;

  function el(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }

  function render() {
    const card = document.getElementById('quest-card'); if (!card || !data) return;
    const a = data.achievements || [];
    const got = a.filter((x) => x.at);
    card.querySelector('h2').textContent = tx('title');
    card.querySelector('.q-sum').textContent = tx('unlocked', { n: got.length, t: a.length });
    const bar = card.querySelector('.q-bar i'); bar.style.width = `${a.length ? Math.round(got.length / a.length * 100) : 0}%`;
    const grid = card.querySelector('.q-grid');
    const locked = a.filter((x) => !x.at);
    const shown = all ? a : got.concat(locked.slice(0, 3));
    grid.replaceChildren(...shown.map((x) => {
      const b = el('div', `ach${x.at ? ' on' : ''}`);
      b.title = (x.title[L()] || x.title.en) + (x.at ? ` · ${hk(x.at)} HKT` : ` · ${tx('locked')}`);
      b.append(el('span', 'ach-e', x.at ? x.emoji : '🔒'), el('span', 'ach-t', x.title[L()] || x.title.en), el('span', 'ach-w', x.at ? hk(x.at) : ''));
      return b;
    }));
    if (!all && locked.length > 3) { const more = el('button', 'ach more', `+${locked.length - 3} 🔒`); more.type = 'button'; more.onclick = () => { all = true; render(); }; grid.append(more); }
    card.querySelector('.q-link').textContent = tx('stats');
    card.hidden = false;
  }

  function announce(newOnes) {
    const box = document.getElementById('passing'); if (!box || !newOnes.length) return;
    const x = newOnes[newOnes.length - 1];
    box.replaceChildren(document.createTextNode(tx('new_ach', { a: `${x.emoji} ${x.title[L()] || x.title.en}` })));
    box.hidden = false; setTimeout(() => { box.hidden = true; }, 7000);
  }

  async function load() {
    try {
      const r = await fetch('/api/public/summary', { headers: { Accept: 'application/json' } });
      if (!r.ok) return;
      data = await r.json();
      let seen = []; try { seen = JSON.parse(localStorage.getItem('hk_ach') || '[]'); } catch { /* ignore */ }
      const nowGot = (data.achievements || []).filter((x) => x.at).map((x) => x.id);
      const fresh = (data.achievements || []).filter((x) => x.at && !seen.includes(x.id));
      try { localStorage.setItem('hk_ach', JSON.stringify(nowGot)); } catch { /* ignore */ }
      if (!first && fresh.length) announce(fresh);
      first = false;
      render();
    } catch { /* offline: keep old */ }
  }
  document.addEventListener('click', (e) => { if (e.target && e.target.closest && e.target.closest('.lang button')) setTimeout(render, 50); });
  load();
  setInterval(load, 90000);
})();

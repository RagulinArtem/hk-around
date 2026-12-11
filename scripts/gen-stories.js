#!/usr/bin/env node
'use strict';
// Generates a batch of short, family-friendly AI stories for the Discover layer and posts them
// to the live app. Run from any machine that can reach OpenRouter (the VPS IP is blocked there).
//   OPENROUTER_API_KEY=... GENERATOR_TOKEN=... APP_URL=https://hk.example node scripts/gen-stories.js
// Stories are spread along the route and unlock as Artem walks (unlock_km), so viewers get fresh
// content all day. Safe to re-run: items are deduplicated by sid.
const KEY = process.env.OPENROUTER_API_KEY, TOKEN = process.env.GENERATOR_TOKEN, APP = (process.env.APP_URL || '').replace(/\/$/, '');
const MODEL = process.env.GEN_MODEL || 'openai/gpt-4o-mini';
const PER_POI = Number(process.env.PER_POI || 3);
if (!KEY || !TOKEN || !APP) { console.error('Need OPENROUTER_API_KEY, GENERATOR_TOKEN, APP_URL'); process.exit(1); }

async function ask(prompt) {
  const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: MODEL, temperature: 0.7, response_format: { type: 'json_object' }, messages: [
      { role: 'system', content: 'You write short, accurate, family-friendly trivia for a public live map of a hike around Hong Kong Island. No politics, no tragedies in graphic detail, no personal data, no made-up numbers: if unsure, write about something you are sure of. Output JSON only.' },
      { role: 'user', content: prompt },
    ] }),
  });
  if (!r.ok) throw new Error(`OpenRouter ${r.status}`);
  const j = await r.json();
  return JSON.parse(j.choices[0].message.content);
}

(async () => {
  const items = [];
  const route = await (await fetch(`${APP}/api/public/route`)).json();
  let list = route.pois || [];
  // STEP_KM=1.5 → one stop every 1.5 km along the whole route, named after the nearest landmark
  const STEP = Number(process.env.STEP_KM || 0);
  if (STEP > 0 && Array.isArray(route.points)) {
    const pts = route.points; const total = pts[pts.length - 1][2];
    list = [];
    for (let m = 500; m < total - 300; m += STEP * 1000) {
      const p = pts.find((q) => q[2] >= m) || pts[pts.length - 1];
      const near = (route.pois || []).filter((x) => x.route_m != null).sort((a, b) => Math.abs(a.route_m - m) - Math.abs(b.route_m - m))[0];
      list.push({ id: `r${Math.round(m / 100)}`, lat: p[0], lon: p[1], route_m: m, name: { en: `the Hong Kong Island Coastal Trail at km ${(m / 1000).toFixed(1)}, near ${near ? near.name.en : 'the coast'}` } });
    }
  }
  for (const p of list) {
    const name = p.name.en;
    try {
      const out = await ask(`Place: ${name}, Hong Kong Island. Write about this specific stretch (what is around, what a walker sees, local stories) (approx ${p.lat}, ${p.lon}). Write ${PER_POI} different items a hiker or a viewer would enjoy: a lesser-known fact, a local legend or folk story, a number/statistic, a food or nature note. Each item: kind (one of legend, history, stat, nature, food, tip), title and body in three languages: en, ru, zh (Traditional Chinese). Title <= 60 chars, body <= 320 chars. Return {"items":[{"kind":"...","title":{"en":"","ru":"","zh":""},"body":{"en":"","ru":"","zh":""}}]}`);
      (out.items || []).slice(0, PER_POI).forEach((it, i) => {
        items.push({ sid: `ai-${p.id}-${i}`, kind: 'ai', lat: +(p.lat + (Math.random() - 0.5) * 0.004).toFixed(5), lon: +(p.lon + (Math.random() - 0.5) * 0.004).toFixed(5), title: it.title, body: it.body, unlock_km: p.route_m != null ? Math.max(0, p.route_m / 1000 - 3) : null });
      });
      console.log('ok', name, (out.items || []).length);
    } catch (e) { console.error('skip', name, e.message); }
  }
  const r = await fetch(`${APP}/api/gen/stories`, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ items }) });
  console.log('posted', r.status, await r.text());
})();

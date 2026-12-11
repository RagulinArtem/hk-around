'use strict';
// Optional OpenRouter integration. Every call: server-side only, cached, hard timeout, global hourly budget.
// Any failure returns null — callers must always have a non-AI fallback.

const LANG_NAME = { en: 'English', ru: 'Russian', zh: 'Traditional Chinese (Hong Kong)' };

class AI {
  constructor(config, db) {
    this.config = config;
    this.db = db;
    this.calls = [];
    this.inflight = new Map();
    this.lastError = null;
  }

  enabled() { return !!this.config.openrouterKey; }

  budgetOk() {
    const now = Date.now();
    this.calls = this.calls.filter((t) => now - t < 3600e3);
    return this.calls.length < this.config.aiHourlyLimit;
  }

  async complete(messages, { maxTokens = 260, timeoutMs = 15000, json = false } = {}) {
    if (!this.enabled() || !this.budgetOk()) return null;
    this.calls.push(Date.now());
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const body = { messages, max_tokens: maxTokens, temperature: 0.7 };
      if (json) body.response_format = { type: 'json_object' };
      const models = this.config.openrouterModels;
      if (models.length > 1) body.models = models; else body.model = models[0];
      const res = await fetch(`${this.config.openrouterBase || 'https://openrouter.ai/api/v1'}/chat/completions`, {
        method: 'POST',
        signal: ctrl.signal,
        headers: { Authorization: `Bearer ${this.config.openrouterKey}`, 'Content-Type': 'application/json', 'X-Title': 'HK Around' },
        body: JSON.stringify(body),
      });
      if (!res.ok) { this.lastError = `HTTP ${res.status}`; console.warn('[ai] openrouter', res.status); return null; }
      const j = await res.json();
      const text = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
      if (typeof text !== 'string' || !text.trim()) { this.lastError = 'empty'; return null; }
      this.lastError = null;
      return { text: text.trim().slice(0, json ? 8000 : 1500), model: j.model || '' };
    } catch (e) {
      this.lastError = e.name === 'AbortError' ? 'timeout' : 'network';
      console.warn('[ai] failed:', this.lastError);
      return null;
    } finally { clearTimeout(timer); }
  }

  cached(key) { return this.db.prepare('SELECT text, model, created_at FROM ai_cache WHERE key = ?').get(key) || null; }
  store(key, r) { this.db.prepare('INSERT OR REPLACE INTO ai_cache(key, text, model, created_at) VALUES(?,?,?,?)').run(key, r.text, r.model || '', Date.now()); }

  // "Tell me more" about a POI — cached forever per POI + language, deduplicated while in flight.
  async poiStory(poi, lang) {
    const key = `poi:${poi.id}:${lang}`;
    const c = this.cached(key);
    if (c) return c;
    if (this.inflight.has(key)) return this.inflight.get(key);
    const p = (async () => {
      const r = await this.complete([
        { role: 'system', content: 'You write short, warm, accurate travel snippets for a live map that friends use to follow a one-day walk around Hong Kong Island. Never invent precise numbers or dates you are not sure about. No markdown, no lists, no emojis except at most one.' },
        { role: 'user', content: `In ${LANG_NAME[lang] || 'English'}, write 3 short sentences about "${poi.name.en}" (${poi.name.zh}) on Hong Kong Island for people following a walker on the Hong Kong Island Coastal Trail. Background: ${poi.known.en} ${poi.fact.en} Include one surprising or fun detail and one thing the walker might see or feel there.` },
      ]);
      if (r) this.store(key, r);
      return r ? this.cached(key) : null;
    })();
    this.inflight.set(key, p);
    try { return await p; } finally { this.inflight.delete(key); }
  }

  // Admin helper: polish a quick note into a short public journal caption.
  async caption({ title, description, type, context, lang }) {
    const r = await this.complete([
      { role: 'system', content: 'You help an endurance walker write short, upbeat public journal posts during a one-day walk around Hong Kong Island. Keep the facts given, do not invent places or numbers. Max 2 sentences, no hashtags, no markdown.' },
      { role: 'user', content: `Language: ${LANG_NAME[lang] || 'same as the note'}. Entry type: ${type}. Title: ${title || ''}. Note: ${description || ''}. Context: ${context || ''}. Write the post text.` },
    ], { maxTokens: 160, timeoutMs: 15000 });
    return r ? r.text : null;
  }
}

module.exports = { AI };

'use strict';
// Viewer cheers + support messages, with moderation and abuse limits.
const crypto = require('crypto');

const CHEER_EMOJI = ['👏', '🔥', '💪', '🥟', '🧋', '❤️'];
const LINK_RE = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|ru|io|xyz|top|cn|hk|me|link|ly|gg|app|site|info|biz|tk)\b|t\.me\/|@[a-z0-9_]{4,})/i;

function cleanText(s, max) {
  if (typeof s !== 'string') return '';
  // strip control chars (keep newlines), collapse whitespace, cap length
  return s.replace(/[\u0000-\u0009\u000B-\u001F\u007F​-‏‪-‮⁦-⁩]/g, '').replace(/\n{3,}/g, '\n\n').replace(/[ \t]{2,}/g, ' ').trim().slice(0, max);
}

class Social {
  constructor(config, db, settings) {
    this.config = config;
    this.db = db;
    this.settings = settings;
    const ins = db.prepare('INSERT OR IGNORE INTO cheers(emoji, n) VALUES(?, 0)');
    for (const e of CHEER_EMOJI) ins.run(e);
  }

  ipHash(ip) { return crypto.createHmac('sha256', this.config.sessionSecret || 'x').update(String(ip)).digest('hex').slice(0, 24); }

  mode() { return this.settings.get('messages_mode', 'open'); } // open | moderated | off

  cheer(emoji) {
    if (!CHEER_EMOJI.includes(emoji)) throw new Error('Unknown emoji');
    this.db.prepare('UPDATE cheers SET n = n + 1 WHERE emoji = ?').run(emoji);
  }

  cheers() {
    const rows = this.db.prepare('SELECT emoji, n FROM cheers').all();
    const out = {};
    for (const e of CHEER_EMOJI) out[e] = (rows.find((r) => r.emoji === e) || { n: 0 }).n;
    return out;
  }

  post({ name, text, emoji, lang }, ip) {
    const mode = this.mode();
    if (mode === 'off') throw Object.assign(new Error('Messages are closed'), { status: 403 });
    const n = cleanText(name, 40) || 'Anonymous';
    const t = cleanText(text, 280);
    if (t.length < 1) throw new Error('Message is empty');
    if (LINK_RE.test(t) || LINK_RE.test(n)) throw new Error('Links are not allowed');
    const blocked = this.settings.get('blocked_ips', []);
    const h = this.ipHash(ip);
    if (blocked.includes(h)) throw Object.assign(new Error('Thanks!'), { status: 202, silent: true });
    const day = this.db.prepare('SELECT COUNT(*) n FROM messages WHERE created_at > ?').get(Date.now() - 86400e3).n;
    if (day >= this.config.messagesDailyLimit) throw Object.assign(new Error('Message limit reached for today'), { status: 429 });
    const recent = this.db.prepare('SELECT COUNT(*) n FROM messages WHERE ip_hash = ? AND created_at > ?').get(h, Date.now() - 10 * 60e3).n;
    if (recent >= 3) throw Object.assign(new Error('Please wait a few minutes before sending another message'), { status: 429 });
    const dup = this.db.prepare('SELECT 1 FROM messages WHERE text = ? AND created_at > ?').get(t, Date.now() - 3600e3);
    if (dup) throw new Error('Same message already sent');
    const e = CHEER_EMOJI.includes(emoji) ? emoji : null;
    const r = this.db.prepare('INSERT INTO messages(name, text, emoji, lang, ip_hash, hidden, created_at) VALUES(?,?,?,?,?,?,?)')
      .run(n, t, e, ['en', 'ru', 'zh'].includes(lang) ? lang : null, h, mode === 'moderated' ? 1 : 0, Date.now());
    return { id: r.lastInsertRowid, pending: mode === 'moderated' };
  }

  publicList(limit = 60) {
    return this.db.prepare('SELECT id, name, text, emoji, reply, reply_at, created_at FROM messages WHERE hidden = 0 ORDER BY created_at DESC LIMIT ?').all(limit);
  }

  adminList() {
    return this.db.prepare('SELECT id, name, text, emoji, lang, ip_hash, hidden, reply, reply_at, created_at FROM messages ORDER BY created_at DESC LIMIT 300').all();
  }

  update(id, { hidden, reply, block }) {
    const m = this.db.prepare('SELECT * FROM messages WHERE id = ?').get(id);
    if (!m) return false;
    if (hidden !== undefined) this.db.prepare('UPDATE messages SET hidden = ? WHERE id = ?').run(hidden ? 1 : 0, id);
    if (reply !== undefined) {
      const r = cleanText(reply, 500);
      this.db.prepare('UPDATE messages SET reply = ?, reply_at = ? WHERE id = ?').run(r || null, r ? Date.now() : null, id);
    }
    if (block && m.ip_hash) {
      const b = new Set(this.settings.get('blocked_ips', []));
      b.add(m.ip_hash);
      this.settings.set('blocked_ips', [...b].slice(-500));
      this.db.prepare('UPDATE messages SET hidden = 1 WHERE ip_hash = ?').run(m.ip_hash);
    }
    return true;
  }
}

module.exports = { Social, CHEER_EMOJI, cleanText, LINK_RE };

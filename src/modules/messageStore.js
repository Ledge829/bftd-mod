'use strict';

const { run, get, tx } = require('../db/database');
const settings = require('../core/settings');
const config = require('../config');

const buffer = new Map(); // id -> row (not yet flushed; also serves lookups)

function add(m) {
  if (!m.guild || m.author?.bot || !settings.hasMessageLogging(m.guild.id)) return;
  buffer.set(m.id, [
    m.id, m.guild.id, m.channelId, m.author.id, m.author.tag,
    (m.content || '').slice(0, 4000),
    m.attachments.size ? JSON.stringify([...m.attachments.values()].map((a) => a.url).slice(0, 10)) : null,
    m.createdTimestamp
  ]);
}

function flush() {
  if (!buffer.size) return;
  const rows = [...buffer.values()];
  buffer.clear();
  try {
    tx(() => {
      for (const r of rows) run('INSERT OR REPLACE INTO messages (id, guild_id, channel_id, author_id, author_name, content, attachments, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', ...r);
    });
  } catch (err) {
    console.error('[messageStore] flush failed:', err.message);
  }
}

function rowToObj(r) {
  return { id: r[0], guild_id: r[1], channel_id: r[2], author_id: r[3], author_name: r[4], content: r[5], attachments: r[6], created_at: r[7] };
}

function find(id) {
  const b = buffer.get(id);
  if (b) return rowToObj(b);
  return get('SELECT * FROM messages WHERE id = ?', id);
}

const forget = (id) => {
  buffer.delete(id);
  run('DELETE FROM messages WHERE id = ?', id);
};

function updateContent(id, content) {
  const b = buffer.get(id);
  if (b) b[5] = content.slice(0, 4000);
  else run('UPDATE messages SET content = ? WHERE id = ?', content.slice(0, 4000), id);
}

function start() {
  setInterval(flush, 3000).unref();
  const prune = () => run('DELETE FROM messages WHERE created_at < ?', Date.now() - config.messageCacheHours * 36e5);
  setInterval(prune, 30 * 60000).unref();
  prune();
}

module.exports = { add, flush, find, forget, updateContent, start };

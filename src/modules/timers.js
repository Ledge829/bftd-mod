'use strict';

const { run, get, all } = require('../db/database');

function add({ guildId, userId = null, channelId = null, type, runAt, payload = null }) {
  return run('INSERT INTO timers (guild_id, user_id, channel_id, type, run_at, payload) VALUES (?, ?, ?, ?, ?, ?)', guildId, userId, channelId, type, runAt, payload ? JSON.stringify(payload) : null);
}
const cancel = (guildId, userId, type) => run('DELETE FROM timers WHERE guild_id = ? AND user_id = ? AND type = ?', guildId, userId, type);
const cancelChannel = (guildId, channelId, type) => run('DELETE FROM timers WHERE guild_id = ? AND channel_id = ? AND type = ?', guildId, channelId, type);
const due = (now = Date.now()) => all('SELECT * FROM timers WHERE run_at <= ? ORDER BY run_at LIMIT 50', now);
const remove = (id) => run('DELETE FROM timers WHERE id = ?', id);
const bump = (id, delayMs) => run('UPDATE timers SET attempts = attempts + 1, run_at = ? WHERE id = ?', Date.now() + delayMs, id);

module.exports = { add, cancel, cancelChannel, due, remove, bump };

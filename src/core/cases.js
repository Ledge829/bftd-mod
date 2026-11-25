'use strict';

const { run, get, all, tx } = require('../db/database');
const settings = require('./settings');

function createCase({ guildId, type, user, moderator, reason, durationMs = null }) {
  return tx(() => {
    const number = settings.nextCaseNumber(guildId);
    const now = Date.now();
    return get(
      `INSERT INTO cases (guild_id, case_number, type, user_id, user_name, moderator_id, moderator_name, reason, duration_ms, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
      guildId, number, type, user.id, user.tag ?? user.username, moderator?.id, moderator?.tag ?? moderator?.username,
      reason || null, durationMs, durationMs ? now + durationMs : null, now
    );
  });
}

const getCase = (guildId, number) => get('SELECT * FROM cases WHERE guild_id = ? AND case_number = ?', guildId, number);
const userCases = (guildId, userId, limit = 100) => all('SELECT * FROM cases WHERE guild_id = ? AND user_id = ? ORDER BY case_number DESC LIMIT ?', guildId, userId, limit);
const modCases = (guildId, modId, limit = 100) => all('SELECT * FROM cases WHERE guild_id = ? AND moderator_id = ? ORDER BY case_number DESC LIMIT ?', guildId, modId, limit);
const recentCases = (guildId, limit = 10) => all('SELECT * FROM cases WHERE guild_id = ? ORDER BY case_number DESC LIMIT ?', guildId, limit);
const setReason = (guildId, number, reason) => run('UPDATE cases SET reason = ? WHERE guild_id = ? AND case_number = ?', reason, guildId, number);
const setLogMessage = (id, channelId, messageId) => run('UPDATE cases SET log_channel_id = ?, log_message_id = ? WHERE id = ?', channelId, messageId, id);
const deleteCase = (guildId, number) => run('DELETE FROM cases WHERE guild_id = ? AND case_number = ?', guildId, number);
const deactivate = (guildId, userId, types) =>
  run(`UPDATE cases SET active = 0 WHERE guild_id = ? AND user_id = ? AND active = 1 AND type IN (${types.map(() => '?').join(',')})`, guildId, userId, ...types);
const countWarns = (guildId, userId) => get("SELECT COUNT(*) AS n FROM cases WHERE guild_id = ? AND user_id = ? AND type = 'warn' AND active = 1", guildId, userId).n;

module.exports = { createCase, getCase, userCases, modCases, recentCases, setReason, setLogMessage, deleteCase, deactivate, countWarns };

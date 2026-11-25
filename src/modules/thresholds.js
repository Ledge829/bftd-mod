'use strict';

const { run, get, all } = require('../db/database');
const cases = require('../core/cases');

const list = (guildId) => all('SELECT * FROM warn_thresholds WHERE guild_id = ? ORDER BY count', guildId);
const set = (guildId, count, action, durationMs) =>
  run('INSERT INTO warn_thresholds (guild_id, count, action, duration_ms) VALUES (?, ?, ?, ?) ON CONFLICT (guild_id, count) DO UPDATE SET action = excluded.action, duration_ms = excluded.duration_ms', guildId, count, action, durationMs ?? null);
const remove = (guildId, count) => run('DELETE FROM warn_thresholds WHERE guild_id = ? AND count = ?', guildId, count).changes > 0;

/** Called after every warning: if the user just reached a configured count, apply the punishment. */
async function check(guild, user, client) {
  const n = cases.countWarns(guild.id, user.id);
  const t = get('SELECT * FROM warn_thresholds WHERE guild_id = ? AND count = ?', guild.id, n);
  if (!t) return null;
  const modkit = require('../core/modkit');
  const { botOutranks } = require('../core/permissions');
  const reason = `Reached ${n} warnings`;
  const member = await guild.members.fetch(user.id).catch(() => null);
  if (t.action === 'ban') return modkit.ban(guild, user, client.user, reason, { deleteDays: 0, forceDm: true });
  if (!member || !botOutranks(member)) return null;
  if (t.action === 'kick') return modkit.kick(guild, member, client.user, reason, { forceDm: true });
  if (t.action === 'mute') return modkit.mute(guild, member, client.user, reason, t.duration_ms || 3600000, { forceDm: true });
  return null;
}

module.exports = { list, set, remove, check };

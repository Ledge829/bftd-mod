'use strict';

const { run, get, all } = require('../db/database');
const { truncate, formatDuration } = require('../core/parse');

const active = new Set(); // "guild:user"

function load() {
  for (const r of all('SELECT guild_id, user_id FROM afk')) active.add(`${r.guild_id}:${r.user_id}`);
}

const clean = (t) => truncate((t || '').replace(/@(everyone|here)/g, '@​$1').replace(/<@[!&]?\d+>/g, '').replace(/discord(?:\.gg|(?:app)?\.com\/invite)\/\S+/gi, '[invite removed]').trim(), 100);

function set(guildId, userId, reason) {
  run('INSERT INTO afk (guild_id, user_id, reason, since) VALUES (?, ?, ?, ?) ON CONFLICT (guild_id, user_id) DO UPDATE SET reason = excluded.reason, since = excluded.since', guildId, userId, clean(reason) || 'AFK', Date.now());
  active.add(`${guildId}:${userId}`);
}

function clear(guildId, userId) {
  const row = get('SELECT * FROM afk WHERE guild_id = ? AND user_id = ?', guildId, userId);
  run('DELETE FROM afk WHERE guild_id = ? AND user_id = ?', guildId, userId);
  active.delete(`${guildId}:${userId}`);
  const pings = all('SELECT * FROM afk_mentions WHERE guild_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT 10', guildId, userId);
  run('DELETE FROM afk_mentions WHERE guild_id = ? AND user_id = ?', guildId, userId);
  return { row, pings };
}

/** Called for every guild message (after command handling). `isAfkCommand` stops the command from instantly cancelling itself. */
async function onMessage(message, { isAfkCommand }) {
  const g = message.guild.id;
  if (!isAfkCommand && active.has(`${g}:${message.author.id}`)) {
    const { row, pings } = clear(g, message.author.id);
    let text = `👋 Welcome back ${message.author}, I removed your AFK${row ? ` (you were away ${formatDuration(Date.now() - row.since)})` : ''}.`;
    if (pings.length) text += `\nYou were mentioned **${pings.length}${pings.length === 10 ? '+' : ''}** time(s):\n` + pings.map((p) => `• <@${p.mentioner_id}> in <#${p.channel_id}> — [jump](https://discord.com/channels/${g}/${p.channel_id}/${p.message_id})`).join('\n');
    const note = await message.reply({ content: text, allowedMentions: { parse: [], repliedUser: false } }).catch(() => null);
    if (note && !pings.length) setTimeout(() => note.delete().catch(() => {}), 8000);
  }
  if (!message.mentions.users.size) return;
  const lines = [];
  for (const user of message.mentions.users.values()) {
    if (user.id === message.author.id || !active.has(`${g}:${user.id}`)) continue;
    const row = get('SELECT * FROM afk WHERE guild_id = ? AND user_id = ?', g, user.id);
    if (!row) continue;
    lines.push(`💤 **${user.username}** is AFK: ${row.reason} — <t:${Math.floor(row.since / 1000)}:R>`);
    run('INSERT INTO afk_mentions (guild_id, user_id, mentioner_id, channel_id, message_id, snippet, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', g, user.id, message.author.id, message.channelId, message.id, truncate(message.content, 100), Date.now());
    if (lines.length >= 3) break;
  }
  if (lines.length) message.reply({ content: lines.join('\n'), allowedMentions: { parse: [], repliedUser: false } }).catch(() => {});
}

module.exports = { load, set, clear, onMessage, clean };

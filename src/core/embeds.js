'use strict';

const { EmbedBuilder } = require('discord.js');

const COLORS = { ban: 0xed4245, unban: 0x57f287, kick: 0xffa500, mute: 0xfee75c, unmute: 0x57f287, warn: 0xfee75c, softban: 0xed4245, note: 0x5865f2, jail: 0xe67e22, unjail: 0x57f287, info: 0x5865f2, ok: 0x57f287, error: 0xed4245 };

const ok = (t) => `✅ *${t}*`;
const fail = (t) => `❌ ${t}`;

function caseEmbed(c, client) {
  const e = new EmbedBuilder()
    .setColor(COLORS[c.type.replace('temp', '')] ?? COLORS.info)
    .setAuthor({ name: `Case #${c.case_number} | ${label(c.type)}` })
    .addFields(
      { name: 'User', value: `${c.user_name || 'Unknown'} (<@${c.user_id}>)\n\`${c.user_id}\``, inline: true },
      { name: 'Moderator', value: c.moderator_id ? `<@${c.moderator_id}>` : 'Unknown', inline: true }
    )
    .setTimestamp(c.created_at);
  if (c.duration_ms) e.addFields({ name: 'Duration', value: require('./parse').formatDuration(c.duration_ms), inline: true });
  e.addFields({ name: 'Reason', value: (c.reason || 'No reason provided').slice(0, 1024) });
  return e;
}

const LABELS = { ban: 'Ban', tempban: 'Tempban', unban: 'Unban', kick: 'Kick', softban: 'Softban', mute: 'Mute', unmute: 'Unmute', warn: 'Warn', note: 'Note', jail: 'Jail', unjail: 'Unjail' };
const label = (t) => LABELS[t] || t;

const base = (color = COLORS.info) => new EmbedBuilder().setColor(color).setTimestamp();

module.exports = { COLORS, ok, fail, caseEmbed, label, base };

'use strict';

const { PermissionFlagsBits: P } = require('discord.js');
const { get, run } = require('../db/database');
const timers = require('../modules/timers');
const logger = require('./logger');
const { base, COLORS } = require('./embeds');

async function lockChannel(channel, moderator, reason, durationMs) {
  const everyone = channel.guild.roles.everyone;
  const ow = channel.permissionOverwrites.cache.get(everyone.id);
  const previous = ow?.deny.has(P.SendMessages) ? 'deny' : ow?.allow.has(P.SendMessages) ? 'allow' : 'neutral';
  if (!get('SELECT 1 FROM locks WHERE guild_id = ? AND channel_id = ?', channel.guild.id, channel.id))
    run('INSERT INTO locks (guild_id, channel_id, previous, locked_by, locked_at) VALUES (?, ?, ?, ?, ?)', channel.guild.id, channel.id, previous, moderator?.id, Date.now());
  await channel.permissionOverwrites.edit(everyone, { SendMessages: false, AddReactions: false, SendMessagesInThreads: false }, { reason: `Lock by ${moderator?.tag}: ${reason || 'no reason'}` });
  timers.cancelChannel(channel.guild.id, channel.id, 'unlock');
  if (durationMs) timers.add({ guildId: channel.guild.id, channelId: channel.id, type: 'unlock', runAt: Date.now() + durationMs });
  logger.log(channel.guild.id, 'channel', base(COLORS.warn).setTitle('🔒 Channel locked').setDescription(`${channel} locked by ${moderator}.\n**Reason:** ${reason || 'No reason provided'}`));
}

async function unlockChannel(channel, moderator, reason) {
  const everyone = channel.guild.roles.everyone;
  const row = get('SELECT previous FROM locks WHERE guild_id = ? AND channel_id = ?', channel.guild.id, channel.id);
  const value = row?.previous === 'allow' ? true : row?.previous === 'deny' ? false : null;
  await channel.permissionOverwrites.edit(everyone, { SendMessages: value, AddReactions: value === false ? false : null, SendMessagesInThreads: value === false ? false : null }, { reason: `Unlock by ${moderator?.tag}: ${reason || ''}` });
  run('DELETE FROM locks WHERE guild_id = ? AND channel_id = ?', channel.guild.id, channel.id);
  timers.cancelChannel(channel.guild.id, channel.id, 'unlock');
  logger.log(channel.guild.id, 'channel', base(COLORS.ok).setTitle('🔓 Channel unlocked').setDescription(`${channel} unlocked by ${moderator}.`));
}

const isLocked = (guildId, channelId) => Boolean(get('SELECT 1 FROM locks WHERE guild_id = ? AND channel_id = ?', guildId, channelId));

module.exports = { lockChannel, unlockChannel, isLocked };

'use strict';

const { AuditLogEvent } = require('discord.js');
const modkit = require('../core/modkit');
const settings = require('../core/settings');

/**
 * Captures bans/kicks/timeouts done by humans in Discord's UI (or other bots)
 * and turns them into cases, so the modlog is complete no matter how staff act.
 */
async function lookup(guild, type, targetId, windowMs = 10000) {
  if (!guild.members.me?.permissions.has('ViewAuditLog')) return null;
  try {
    const logs = await guild.fetchAuditLogs({ type, limit: 6 });
    return logs.entries.find((e) => e.targetId === targetId && Date.now() - e.createdTimestamp < windowMs) || null;
  } catch {
    return null;
  }
}

async function capture(guild, kind, user, auditType, caseType, extra = {}) {
  if (!settings.logChannelFor(guild.id, 'moderation')) return;
  if (modkit.wasBotAction(guild.id, user.id, kind)) return;
  await new Promise((r) => setTimeout(r, 1500)); // audit entries lag the gateway event slightly
  const entry = await lookup(guild, auditType, user.id);
  if (!entry || entry.executorId === guild.client.user.id) return;
  await modkit.record(guild, { type: caseType, user, moderator: entry.executor, reason: entry.reason, dm: true, ...extra });
}

function start(client) {
  client.on('guildBanAdd', (ban) => capture(ban.guild, 'ban', ban.user, AuditLogEvent.MemberBanAdd, 'ban').catch(() => {}));
  client.on('guildBanRemove', (ban) => capture(ban.guild, 'unban', ban.user, AuditLogEvent.MemberBanRemove, 'unban').catch(() => {}));
  client.on('guildMemberRemove', (member) => {
    if (modkit.wasBotAction(member.guild.id, member.id, 'kick') || modkit.wasBotAction(member.guild.id, member.id, 'ban')) return;
    capture(member.guild, 'kick', member.user, AuditLogEvent.MemberKick, 'kick').catch(() => {});
  });
  client.on('guildMemberUpdate', (oldM, newM) => {
    const was = oldM.communicationDisabledUntilTimestamp;
    const now = newM.communicationDisabledUntilTimestamp;
    if (now && now > Date.now() && now !== was) {
      capture(newM.guild, 'timeout', newM.user, AuditLogEvent.MemberUpdate, 'mute', { durationMs: now - Date.now() }).catch(() => {});
    }
  });
}

module.exports = { start };

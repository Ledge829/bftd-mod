'use strict';

const cases = require('./cases');
const settings = require('./settings');
const logger = require('./logger');
const { caseEmbed, base, COLORS } = require('./embeds');
const { truncate, formatDuration } = require('./parse');
const timers = require('../modules/timers');

/** Moderation actions the bot itself just performed, so audit-log capture doesn't double-log them. */
const recent = new Map(); // `${guild}:${user}:${type}` -> expiry
function markBotAction(guildId, userId, type) {
  recent.set(`${guildId}:${userId}:${type}`, Date.now() + 15000);
}
function wasBotAction(guildId, userId, type) {
  const k = `${guildId}:${userId}:${type}`;
  const exp = recent.get(k);
  if (!exp) return false;
  if (exp < Date.now()) return recent.delete(k), false;
  return true;
}
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of recent) if (v < now) recent.delete(k);
}, 60000).unref();

const PAST = { ban: 'banned', tempban: 'banned', kick: 'kicked', softban: 'softbanned', mute: 'muted', unmute: 'unmuted', warn: 'warned', unban: 'unbanned', note: 'noted', jail: 'jailed', unjail: 'released from jail' };

/** Rich DM so the user knows what happened, why, for how long and which case it is. */
function dmEmbed(guild, type, c, reason, durationMs, context) {
  const positive = type === 'unmute' || type === 'unjail';
  const e = base(COLORS[type.replace('temp', '')] ?? COLORS.info)
    .setTitle(`You have been ${PAST[type] || type} in ${guild.name}`)
    .addFields({ name: 'Reason', value: truncate(reason || 'No reason provided', 1000) });
  if (durationMs) e.addFields({ name: 'Duration', value: formatDuration(durationMs), inline: true });
  if (c) e.addFields({ name: 'Case', value: `#${c.case_number}`, inline: true });
  if (context) e.addFields({ name: 'Details', value: truncate(context, 1000) });
  if (!positive) e.setFooter({ text: 'If you think this was a mistake, contact the server staff.' });
  return e;
}

/** Record a case, post it to the modlog, and DM the user (always for automod via forceDm; otherwise per the DM setting). */
async function record(guild, { type, user, moderator, reason, durationMs = null, dm = true, dmText, forceDm = false, context }) {
  const c = cases.createCase({ guildId: guild.id, type, user, moderator, reason, durationMs });
  if (dm && (forceDm || settings.getSettings(guild.id).dm_on_action) && type !== 'note' && type !== 'unban') {
    const payload = dmText ? { content: dmText } : { embeds: [dmEmbed(guild, type, c, reason, durationMs, context)] };
    // DM first so it is delivered before a kick/ban removes the shared server
    await Promise.race([user.send?.(payload).catch(() => {}), new Promise((r) => setTimeout(r, 2500))]);
  }
  const msg = await logger.sendNow(guild.id, 'moderation', caseEmbed(c));
  if (msg) cases.setLogMessage(c.id, msg.channelId, msg.id);
  return c;
}

async function ban(guild, user, moderator, reason, { deleteDays = 1, durationMs = null, forceDm = false, context } = {}) {
  markBotAction(guild.id, user.id, 'ban');
  const c = await record(guild, { type: durationMs ? 'tempban' : 'ban', user, moderator, reason, durationMs, forceDm, context });
  await guild.members.ban(user.id, { deleteMessageSeconds: Math.min(7, Math.max(0, deleteDays)) * 86400, reason: auditReason(moderator, reason) });
  if (durationMs) timers.add({ guildId: guild.id, userId: user.id, type: 'unban', runAt: Date.now() + durationMs, payload: { case: c.case_number } });
  return c;
}

async function unban(guild, user, moderator, reason) {
  markBotAction(guild.id, user.id, 'unban');
  await guild.members.unban(user.id, auditReason(moderator, reason));
  timers.cancel(guild.id, user.id, 'unban');
  cases.deactivate(guild.id, user.id, ['ban', 'tempban']);
  return record(guild, { type: 'unban', user, moderator, reason });
}

async function kick(guild, member, moderator, reason, opts = {}) {
  markBotAction(guild.id, member.id, 'kick');
  const c = await record(guild, { type: 'kick', user: member.user, moderator, reason, ...opts });
  await member.kick(auditReason(moderator, reason));
  return c;
}

async function softban(guild, member, moderator, reason, deleteDays = 7) {
  markBotAction(guild.id, member.id, 'ban');
  markBotAction(guild.id, member.id, 'unban');
  const c = await record(guild, { type: 'softban', user: member.user, moderator, reason });
  await guild.members.ban(member.id, { deleteMessageSeconds: deleteDays * 86400, reason: auditReason(moderator, reason) });
  await guild.members.unban(member.id, 'Softban');
  return c;
}

const MAX_TIMEOUT = 28 * 864e5;
async function mute(guild, member, moderator, reason, durationMs, opts = {}) {
  const ms = Math.min(durationMs, MAX_TIMEOUT);
  markBotAction(guild.id, member.id, 'timeout');
  const c = await record(guild, { type: 'mute', user: member.user, moderator, reason, durationMs: ms, ...opts });
  await member.timeout(ms, auditReason(moderator, reason));
  return c;
}

async function unmute(guild, member, moderator, reason) {
  markBotAction(guild.id, member.id, 'timeout');
  await member.timeout(null, auditReason(moderator, reason));
  cases.deactivate(guild.id, member.id, ['mute']);
  return record(guild, { type: 'unmute', user: member.user, moderator, reason });
}

async function warn(guild, user, moderator, reason, opts = {}) {
  const c = await record(guild, { type: 'warn', user, moderator, reason, ...opts });
  require('../modules/thresholds').check(guild, user, guild.client).catch((e) => console.warn('[thresholds]', e.message));
  return c;
}
const note = (guild, user, moderator, reason) => record(guild, { type: 'note', user, moderator, reason, dm: false });

function auditReason(moderator, reason) {
  return truncate(`${moderator?.tag ?? moderator?.username ?? 'Unknown'}: ${reason || 'No reason provided'}`, 500);
}

module.exports = { record, ban, unban, kick, softban, mute, unmute, warn, note, markBotAction, wasBotAction, PAST };

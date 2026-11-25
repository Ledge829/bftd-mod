'use strict';

const { PermissionFlagsBits: P } = require('discord.js');
const { run, get, all } = require('../db/database');
const settings = require('../core/settings');
const modkit = require('../core/modkit');
const cases = require('../core/cases');
const timers = require('./timers');
const { UserError } = require('../core/commandHandler');

const getJail = (guildId, userId) => get('SELECT * FROM jailed WHERE guild_id = ? AND user_id = ?', guildId, userId);
const listJailed = (guildId) => all('SELECT * FROM jailed WHERE guild_id = ? ORDER BY jailed_at DESC', guildId);

function jailRole(guild) {
  const id = settings.getSettings(guild.id).jail_role_id;
  const role = id && guild.roles.cache.get(id);
  if (!role) throw new UserError(`Jail isn't set up yet. An admin should run \`${settings.getPrefix(guild.id)}jailsetup\` first.`);
  return role;
}

/** Roles the bot can't touch (managed / above it) must stay on the member. */
const sticky = (member) => member.roles.cache.filter((r) => r.id !== member.guild.id && (r.managed || r.comparePositionTo(member.guild.members.me.roles.highest) >= 0));

async function jail(guild, member, moderator, reason, durationMs) {
  const role = jailRole(guild);
  if (getJail(guild.id, member.id)) throw new UserError('That member is already jailed.');
  if (role.comparePositionTo(guild.members.me.roles.highest) >= 0) throw new UserError('The Jailed role is above my highest role; move my role higher.');
  const keepOff = member.roles.cache.filter((r) => r.id !== guild.id && r.id !== role.id && !sticky(member).has(r.id));
  const now = Date.now();
  const c = await modkit.record(guild, { type: 'jail', user: member.user, moderator, reason, durationMs });
  run('INSERT INTO jailed (guild_id, user_id, roles, jailed_by, jailed_at, expires_at, case_number) VALUES (?, ?, ?, ?, ?, ?, ?)',
    guild.id, member.id, JSON.stringify([...keepOff.keys()]), moderator?.id, now, durationMs ? now + durationMs : null, c.case_number);
  try {
    await member.roles.set([...sticky(member).keys(), role.id], `Jailed by ${moderator?.tag}: ${reason || 'no reason'}`);
  } catch (err) {
    run('DELETE FROM jailed WHERE guild_id = ? AND user_id = ?', guild.id, member.id);
    cases.deleteCase(guild.id, c.case_number);
    throw err;
  }
  if (member.voice?.channel) member.voice.disconnect('Jailed').catch(() => {});
  if (durationMs) timers.add({ guildId: guild.id, userId: member.id, type: 'unjail', runAt: now + durationMs });
  return c;
}

/** Restores saved roles. Works even if the member already left (just clears the record). */
async function unjail(guild, userId, moderator, reason, user) {
  const row = getJail(guild.id, userId);
  if (!row) throw new UserError('That member is not jailed.');
  const role = guild.roles.cache.get(settings.getSettings(guild.id).jail_role_id);
  const member = await guild.members.fetch(userId).catch(() => null);
  if (member) {
    const me = guild.members.me.roles.highest;
    const saved = JSON.parse(row.roles).filter((id) => {
      const r = guild.roles.cache.get(id);
      return r && !r.managed && r.comparePositionTo(me) < 0;
    });
    const current = member.roles.cache.filter((r) => r.id !== guild.id && r.id !== role?.id).map((r) => r.id);
    await member.roles.set([...new Set([...current, ...saved])], `Unjailed by ${moderator?.tag}: ${reason || ''}`);
  }
  run('DELETE FROM jailed WHERE guild_id = ? AND user_id = ?', guild.id, userId);
  timers.cancel(guild.id, userId, 'unjail');
  cases.deactivate(guild.id, userId, ['jail']);
  return modkit.record(guild, { type: 'unjail', user: user || member?.user || { id: userId, tag: 'Unknown' }, moderator, reason });
}

/** Creates the Jailed role + #jail channel and hides everything else from the role. */
async function setup(guild, onProgress = () => {}) {
  const me = guild.members.me;
  const s = settings.getSettings(guild.id);
  let role = s.jail_role_id && guild.roles.cache.get(s.jail_role_id);
  if (!role) role = await guild.roles.create({ name: 'Jailed', permissions: [], colour: 0xe67e22, reason: 'Jail setup' });
  settings.update(guild.id, 'jail_role_id', role.id);

  let channel = s.jail_channel_id && guild.channels.cache.get(s.jail_channel_id);
  if (!channel) {
    channel = await guild.channels.create({
      name: 'jail', topic: 'You have been jailed by a moderator. Talk to staff here.', reason: 'Jail setup',
      permissionOverwrites: [
        { id: guild.id, deny: [P.ViewChannel] },
        { id: role.id, allow: [P.ViewChannel, P.SendMessages, P.ReadMessageHistory] },
        { id: me.id, allow: [P.ViewChannel, P.SendMessages, P.ManageChannels] }
      ]
    });
  }
  settings.update(guild.id, 'jail_channel_id', channel.id);

  const targets = guild.channels.cache.filter((c) => c.id !== channel.id && !c.isThread() && c.permissionOverwrites);
  let done = 0, failed = 0;
  for (const c of targets.values()) {
    try {
      await c.permissionOverwrites.edit(role, { ViewChannel: false, SendMessages: false, Connect: false, AddReactions: false }, { reason: 'Jail setup' });
      done++;
    } catch {
      failed++;
    }
    if (done % 25 === 0) onProgress(done, targets.size);
  }
  return { role, channel, done, failed };
}

/** Keeps new channels hidden from jailed members. */
async function onChannelCreate(channel) {
  if (!channel.guild || channel.isThread?.()) return;
  const s = settings.getSettings(channel.guild.id);
  if (!s.jail_role_id || channel.id === s.jail_channel_id) return;
  await channel.permissionOverwrites.edit(s.jail_role_id, { ViewChannel: false, SendMessages: false, Connect: false }, { reason: 'Jail: hide new channel' }).catch(() => {});
}

/** Leaving and rejoining does not clear jail. */
async function onMemberAdd(member) {
  const row = getJail(member.guild.id, member.id);
  if (!row) return;
  if (row.expires_at && row.expires_at < Date.now()) return unjail(member.guild, member.id, member.client.user, 'Jail expired').catch(() => {});
  const role = member.guild.roles.cache.get(settings.getSettings(member.guild.id).jail_role_id);
  if (role) await member.roles.add(role, 'Rejoined while jailed').catch(() => {});
}

module.exports = { jail, unjail, setup, getJail, listJailed, onChannelCreate, onMemberAdd };

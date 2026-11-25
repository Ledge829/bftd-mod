'use strict';

const timers = require('./timers');
const cases = require('../core/cases');
const modkit = require('../core/modkit');
const { run } = require('../db/database');

const handlers = {
  async unban(client, t) {
    const guild = client.guilds.cache.get(t.guild_id);
    if (!guild) return;
    modkit.markBotAction(guild.id, t.user_id, 'unban');
    await guild.members.unban(t.user_id, 'Temporary ban expired').catch((e) => {
      if (e.code !== 10026) throw e; // already unbanned
    });
    cases.deactivate(guild.id, t.user_id, ['tempban']);
    const user = await client.users.fetch(t.user_id).catch(() => ({ id: t.user_id, tag: 'Unknown' }));
    await modkit.record(guild, { type: 'unban', user, moderator: client.user, reason: 'Temporary ban expired', dm: false });
  },
  async unlock(client, t) {
    const guild = client.guilds.cache.get(t.guild_id);
    const channel = guild?.channels.cache.get(t.channel_id);
    if (channel) await require('./lockdown').unlockChannel(channel, client.user, 'Timed lock expired');
  },
  async unjail(client, t) {
    const guild = client.guilds.cache.get(t.guild_id);
    if (guild) await require('./jail').unjail(guild, t.user_id, client.user, 'Jail expired').catch((e) => {
      if (!e.userMessage) throw e; // not jailed anymore
    });
  },
  async removeRole(client, t) {
    const p = JSON.parse(t.payload || '{}');
    const guild = client.guilds.cache.get(t.guild_id);
    const member = await guild?.members.fetch(t.user_id).catch(() => null);
    if (member && p.roleId) await member.roles.remove(p.roleId, 'Timed role expired');
  }
};

function start(client) {
  const tick = async () => {
    try {
      for (const t of timers.due()) {
        try {
          await handlers[t.type]?.(client, t);
          timers.remove(t.id);
        } catch (err) {
          console.warn(`[scheduler] ${t.type} failed (attempt ${t.attempts + 1}): ${err.message}`);
          if (t.attempts >= 5) timers.remove(t.id);
          else timers.bump(t.id, 60000);
        }
      }
      run('DELETE FROM afk_mentions WHERE created_at < ?', Date.now() - 7 * 864e5);
    } catch (err) {
      console.error('[scheduler]', err);
    }
  };
  setInterval(tick, 15000).unref?.();
  setTimeout(tick, 5000);
}

module.exports = { start };

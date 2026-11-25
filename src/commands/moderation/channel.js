'use strict';

const { ok } = require('../../core/embeds');
const { parseDuration, formatDuration, shift, extractId, resolveMember } = require('../../core/parse');
const { UserError } = require('../../core/commandHandler');
const lockdown = require('../../core/lockdown');
const { outranks, botOutranks } = require('../../core/permissions');

function channelArg(ctx, text = ctx.args) {
  const [tok, rest] = shift(text);
  const id = extractId(tok);
  const ch = id && ctx.guild.channels.cache.get(id);
  return ch && ch.isTextBased() && !ch.isThread() ? { channel: ch, rest } : { channel: ctx.channel, rest: text };
}

module.exports = [
  {
    name: 'purge', aliases: ['clear', 'prune', 'clean'], level: 'mod', usage: 'purge <1-1000> [@user] [bots|links|attachments|contains <text>]',
    description: 'Bulk-delete recent messages (under 14 days old), optionally filtered.',
    async run(ctx) {
      const [n, restArgs] = shift(ctx.args);
      const count = parseInt(n, 10);
      if (!count || count < 1 || count > 1000) throw new UserError(`Usage: \`${ctx.prefix}purge <1-1000> [@user|bots|links|attachments|contains <text>]\``);
      const [fTok, fRest] = shift(restArgs);
      const uid = extractId(fTok);
      const f = (fTok || '').toLowerCase();
      const filter = uid ? (m) => m.author.id === uid
        : f === 'bots' ? (m) => m.author.bot
        : f === 'links' ? (m) => /https?:\/\//i.test(m.content)
        : f === 'attachments' ? (m) => m.attachments.size > 0
        : f === 'contains' && fRest ? (m) => m.content.toLowerCase().includes(fRest.toLowerCase())
        : () => true;
      await ctx.message.delete().catch(() => {});
      let deleted = 0;
      let before;
      const cutoff = Date.now() - 14 * 864e5 + 60000;
      for (let scanned = 0; deleted < count && scanned < count * 5 && scanned < 2000;) {
        const batch = await ctx.channel.messages.fetch({ limit: 100, before });
        if (!batch.size) break;
        scanned += batch.size;
        before = batch.last().id;
        const targets = [...batch.filter((m) => filter(m) && m.createdTimestamp > cutoff && !m.pinned).values()].slice(0, count - deleted);
        if (targets.length) deleted += (await ctx.channel.bulkDelete(targets, true)).size;
        if (batch.last().createdTimestamp < cutoff) break;
      }
      const note = await ctx.channel.send(ok(`Deleted ${deleted} message${deleted === 1 ? '' : 's'}.`));
      setTimeout(() => note.delete().catch(() => {}), 4000);
    }
  },
  {
    name: 'slowmode', aliases: ['slow'], level: 'mod', usage: 'slowmode [#channel] <duration|off>',
    description: 'Set channel slowmode (up to 6h). `off` disables it.',
    async run(ctx) {
      const { channel, rest } = channelArg(ctx);
      const off = /^(off|0)$/i.test(rest);
      const ms = off ? 0 : parseDuration(rest) ?? (/^\d+$/.test(rest) ? parseInt(rest, 10) * 1000 : null);
      if (ms === null || ms > 21600000) throw new UserError(`Usage: \`${ctx.prefix}slowmode [#channel] <10s|5m|off>\` (max 6h)`);
      await channel.setRateLimitPerUser(Math.round(ms / 1000), `Slowmode by ${ctx.author.tag}`);
      await ctx.reply(ok(ms ? `Slowmode in #${channel.name} set to ${formatDuration(ms)}.` : `Slowmode in #${channel.name} disabled.`));
    }
  },
  {
    name: 'lock', level: 'mod', usage: 'lock [#channel] [duration] [reason]',
    description: 'Stop @everyone from sending messages in a channel. Optionally timed.',
    async run(ctx) {
      const { channel, rest } = channelArg(ctx);
      const [first, after] = shift(rest);
      const ms = parseDuration(first);
      await lockdown.lockChannel(channel, ctx.author, ms ? after : rest, ms);
      await ctx.reply(ok(`#${channel.name} locked${ms ? ` for ${formatDuration(ms)}` : ''}.`));
    }
  },
  {
    name: 'unlock', level: 'mod', usage: 'unlock [#channel]',
    description: 'Restore a locked channel.',
    async run(ctx) {
      const { channel } = channelArg(ctx);
      await lockdown.unlockChannel(channel, ctx.author, 'Manual unlock');
      await ctx.reply(ok(`#${channel.name} unlocked.`));
    }
  },
  {
    name: 'nick', aliases: ['nickname', 'setnick'], level: 'mod', usage: 'nick <user> <new nickname|reset>',
    description: 'Change or reset a member\'s nickname.',
    async run(ctx) {
      const { member, rest } = await ctx.takeMember();
      if (!member) throw new UserError(`Usage: \`${ctx.prefix}nick <user> <nickname|reset>\``);
      if (!outranks(ctx.member, member) && member.id !== ctx.author.id) throw new UserError('You cannot change that member\'s nickname.');
      if (!botOutranks(member)) throw new UserError('My highest role is not above that member.');
      const reset = !rest || /^reset$/i.test(rest);
      await member.setNickname(reset ? null : rest.slice(0, 32), `By ${ctx.author.tag}`);
      await ctx.reply(ok(reset ? 'Nickname reset.' : `Nickname changed to ${rest.slice(0, 32)}.`));
    }
  },
  {
    name: 'role', aliases: ['r'], level: 'mod', usage: 'role <user> <role name|id>  (toggles)',
    description: 'Add or remove a role from a member.',
    async run(ctx) {
      const { member, rest } = await ctx.takeMember();
      if (!member || !rest) throw new UserError(`Usage: \`${ctx.prefix}role <user> <role>\``);
      const id = extractId(rest);
      const role = (id && ctx.guild.roles.cache.get(id)) || ctx.guild.roles.cache.find((r) => r.name.toLowerCase() === rest.toLowerCase()) || ctx.guild.roles.cache.find((r) => r.name.toLowerCase().includes(rest.toLowerCase()));
      if (!role || role.id === ctx.guild.id) throw new UserError("I couldn't find that role.");
      if (role.managed) throw new UserError('That role is managed by an integration.');
      if (ctx.member.id !== ctx.guild.ownerId && role.comparePositionTo(ctx.member.roles.highest) >= 0) throw new UserError('You can only manage roles below your highest role.');
      if (role.comparePositionTo(ctx.guild.members.me.roles.highest) >= 0) throw new UserError('That role is above my highest role.');
      const has = member.roles.cache.has(role.id);
      await (has ? member.roles.remove(role, `By ${ctx.author.tag}`) : member.roles.add(role, `By ${ctx.author.tag}`));
      await ctx.reply(ok(`${has ? 'Removed' : 'Added'} **${role.name}** ${has ? 'from' : 'to'} ${member.user.tag}.`));
    }
  }
];

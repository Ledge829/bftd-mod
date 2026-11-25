'use strict';

const modkit = require('../../core/modkit');
const { pick } = require('../../core/target');
const { ok } = require('../../core/embeds');
const settings = require('../../core/settings');
const { parseDuration, formatDuration, leadingFlags, shift } = require('../../core/parse');
const { UserError } = require('../../core/commandHandler');

const done = (ctx, c, verb, user) => ctx.reply(ok(`${user.tag ?? user.username} was ${verb}. (Case #${c.case_number})`));

function banFlags(rest) {
  const { flags, rest: r } = leadingFlags(rest, ['d']);
  let days = 1;
  if (flags.d !== undefined) {
    days = parseInt(flags.d, 10);
    if (Number.isNaN(days) || days < 0 || days > 7) throw new UserError('`-d` must be a number of days from 0 to 7.');
  }
  return { days, rest: r };
}

module.exports = [
  {
    name: 'ban', aliases: ['b'], level: 'mod', usage: 'ban <user> [-d days] [reason]',
    description: 'Ban a member or any user ID. Deletes 1 day of messages by default (`-d 0-7`).',
    async run(ctx) {
      const { user, rest } = await pick(ctx);
      const { days, rest: reason } = banFlags(rest);
      const c = await modkit.ban(ctx.guild, user, ctx.author, reason, { deleteDays: days });
      await done(ctx, c, 'banned', user);
    }
  },
  {
    name: 'tempban', aliases: ['tb'], level: 'mod', usage: 'tempban <user> <duration> [-d days] [reason]',
    description: 'Ban for a set time (e.g. `1d`, `12h`, `2w`). Auto-unbans.',
    async run(ctx) {
      const { user, rest } = await pick(ctx);
      const [dur, after] = shift(rest);
      const ms = parseDuration(dur);
      if (!ms) throw new UserError(`Give a duration like \`30m\`, \`12h\` or \`7d\`. Usage: \`${ctx.prefix}tempban <user> <duration> [reason]\``);
      const { days, rest: reason } = banFlags(after);
      const c = await modkit.ban(ctx.guild, user, ctx.author, reason, { deleteDays: days, durationMs: ms });
      await ctx.reply(ok(`${user.tag ?? user.username} was banned for ${formatDuration(ms)}. (Case #${c.case_number})`));
    }
  },
  {
    name: 'unban', aliases: ['ub'], level: 'mod', usage: 'unban <user id> [reason]',
    description: 'Remove a ban.',
    async run(ctx) {
      const { user, rest } = await pick(ctx, { allowSelf: true });
      try {
        await ctx.guild.bans.fetch(user.id);
      } catch {
        throw new UserError('That user is not banned.');
      }
      const c = await modkit.unban(ctx.guild, user, ctx.author, rest);
      await done(ctx, c, 'unbanned', user);
    }
  },
  {
    name: 'kick', aliases: ['k'], level: 'mod', usage: 'kick <user> [reason]',
    description: 'Kick a member.',
    async run(ctx) {
      const { member, user, rest } = await pick(ctx, { needMember: true });
      const c = await modkit.kick(ctx.guild, member, ctx.author, rest);
      await done(ctx, c, 'kicked', user);
    }
  },
  {
    name: 'softban', aliases: ['sb'], level: 'mod', usage: 'softban <user> [reason]',
    description: 'Ban and immediately unban to wipe 7 days of their messages.',
    async run(ctx) {
      const { member, user, rest } = await pick(ctx, { needMember: true });
      const c = await modkit.softban(ctx.guild, member, ctx.author, rest);
      await done(ctx, c, 'softbanned', user);
    }
  },
  {
    name: 'mute', aliases: ['timeout', 'tm', 'tempmute'], level: 'mod', usage: 'mute <user> [duration] [reason]',
    description: 'Time a member out (default 1 hour, max 28 days).',
    async run(ctx) {
      const { member, user, rest } = await pick(ctx, { needMember: true });
      const [first, after] = shift(rest);
      let ms = parseDuration(first);
      let reason = after;
      if (!ms) {
        ms = settings.getSettings(ctx.guild.id).default_mute_ms;
        reason = rest;
      }
      const c = await modkit.mute(ctx.guild, member, ctx.author, reason, ms);
      await ctx.reply(ok(`${user.tag ?? user.username} was muted for ${formatDuration(c.duration_ms)}. (Case #${c.case_number})`));
    }
  },
  {
    name: 'unmute', aliases: ['untimeout', 'um'], level: 'mod', usage: 'unmute <user> [reason]',
    description: 'Remove a timeout.',
    async run(ctx) {
      const { member, user, rest } = await pick(ctx, { needMember: true });
      if (!member.isCommunicationDisabled()) throw new UserError('That member is not muted.');
      const c = await modkit.unmute(ctx.guild, member, ctx.author, rest);
      await done(ctx, c, 'unmuted', user);
    }
  },
  {
    name: 'warn', aliases: ['w'], level: 'mod', usage: 'warn <user> <reason>',
    description: 'Warn a user. They are DMed and a case is logged.',
    async run(ctx) {
      const { user, rest } = await pick(ctx);
      if (!rest) throw new UserError(`A reason is required. Usage: \`${ctx.prefix}warn <user> <reason>\``);
      const c = await modkit.warn(ctx.guild, user, ctx.author, rest);
      await done(ctx, c, 'warned', user);
    }
  },
  {
    name: 'note', level: 'mod', usage: 'note <user> <text>',
    description: 'Add a private moderator note to a user (no DM).',
    async run(ctx) {
      const { user, rest } = await pick(ctx, { allowSelf: true });
      if (!rest) throw new UserError(`Usage: \`${ctx.prefix}note <user> <text>\``);
      const c = await modkit.note(ctx.guild, user, ctx.author, rest);
      await ctx.reply(ok(`Note added for ${user.tag ?? user.username}. (Case #${c.case_number})`));
    }
  },
  {
    name: 'massban', level: 'admin', usage: 'massban <id> <id> ... [reason after --]',
    description: 'Ban many user IDs at once (up to 30). Separate the reason with `--`.',
    async run(ctx) {
      const [idsPart, reason] = ctx.args.split(/\s+--\s*/);
      const ids = [...new Set((idsPart.match(/\d{15,22}/g) || []))].filter((id) => id !== ctx.author.id);
      if (!ids.length) throw new UserError(`Usage: \`${ctx.prefix}massban <id> <id> ... -- reason\``);
      if (ids.length > 30) throw new UserError('Max 30 IDs per massban.');
      let banned = 0;
      for (const id of ids) {
        const user = await ctx.client.users.fetch(id).catch(() => null);
        if (!user) continue;
        const member = await ctx.guild.members.fetch(id).catch(() => null);
        if (member && !require('../../core/permissions').outranks(ctx.member, member)) continue;
        try {
          await modkit.ban(ctx.guild, user, ctx.author, reason || 'Massban', { deleteDays: 1 });
          banned++;
        } catch {
          /* skip */
        }
      }
      await ctx.reply(ok(`Banned ${banned} of ${ids.length} users.`));
    }
  }
];

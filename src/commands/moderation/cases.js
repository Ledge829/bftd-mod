'use strict';

const { EmbedBuilder } = require('discord.js');
const cases = require('../../core/cases');
const { caseEmbed, label, COLORS, ok } = require('../../core/embeds');
const { pick } = require('../../core/target');
const { shift, extractId, resolveUser, truncate, formatDuration } = require('../../core/parse');
const { UserError } = require('../../core/commandHandler');
const logger = require('../../core/logger');

const ICON = { ban: '🔨', tempban: '⏳', unban: '🕊️', kick: '👢', softban: '🧹', mute: '🔇', unmute: '🔊', warn: '⚠️', note: '📝' };
const ts = (ms) => `<t:${Math.floor(ms / 1000)}:d>`;

function page(rows, p, per = 8) {
  const pages = Math.max(1, Math.ceil(rows.length / per));
  const i = Math.min(Math.max(1, p), pages);
  return { slice: rows.slice((i - 1) * per, i * per), i, pages };
}

function historyEmbed(title, rows, p, user) {
  const { slice, i, pages } = page(rows, p);
  const e = new EmbedBuilder().setColor(COLORS.info).setTitle(title);
  if (user) e.setThumbnail(user.displayAvatarURL());
  e.setDescription(
    slice.length
      ? slice.map((c) => `${ICON[c.type] || '•'} **#${c.case_number}** ${label(c.type)} • ${ts(c.created_at)}${c.duration_ms ? ` • ${formatDuration(c.duration_ms)}` : ''}\n> ${truncate(c.reason || 'No reason provided', 120)} — <@${c.moderator_id}>`).join('\n')
      : 'Nothing here.'
  ).setFooter({ text: `Page ${i}/${pages} • ${rows.length} total` });
  return e;
}

async function userArg(ctx) {
  const [tok, rest] = shift(ctx.args);
  const user = tok ? await resolveUser(ctx.client, tok) : ctx.author;
  if (!user) throw new UserError("I couldn't find that user.");
  const p = parseInt(tok && extractId(tok) ? shift(rest)[0] : tok, 10);
  return { user, page: Number.isNaN(p) ? 1 : p };
}

module.exports = [
  {
    name: 'cases', aliases: ['modlogs', 'history', 'infractions'], level: 'mod', usage: 'cases <user> [page]',
    description: 'Show every moderation case for a user.',
    async run(ctx) {
      const { user, page: p } = await userArg(ctx);
      await ctx.reply({ embeds: [historyEmbed(`Cases for ${user.tag ?? user.username}`, cases.userCases(ctx.guild.id, user.id, 500), p, user)] });
    }
  },
  {
    name: 'warnings', aliases: ['warns'], level: 'mod', usage: 'warnings <user> [page]',
    description: 'Show a user\'s warnings.',
    async run(ctx) {
      const { user, page: p } = await userArg(ctx);
      const rows = cases.userCases(ctx.guild.id, user.id, 500).filter((c) => c.type === 'warn');
      await ctx.reply({ embeds: [historyEmbed(`Warnings for ${user.tag ?? user.username}`, rows, p, user)] });
    }
  },
  {
    name: 'notes', level: 'mod', usage: 'notes <user> [page]',
    description: 'Show moderator notes for a user.',
    async run(ctx) {
      const { user, page: p } = await userArg(ctx);
      const rows = cases.userCases(ctx.guild.id, user.id, 500).filter((c) => c.type === 'note');
      await ctx.reply({ embeds: [historyEmbed(`Notes for ${user.tag ?? user.username}`, rows, p, user)] });
    }
  },
  {
    name: 'modstats', aliases: ['modcases'], level: 'mod', usage: 'modstats [moderator]',
    description: 'Show cases handled by a moderator.',
    async run(ctx) {
      const { user, page: p } = await userArg(ctx);
      await ctx.reply({ embeds: [historyEmbed(`Cases by ${user.tag ?? user.username}`, cases.modCases(ctx.guild.id, user.id, 500), p, user)] });
    }
  },
  {
    name: 'case', level: 'mod', usage: 'case <number>',
    description: 'Look up one case.',
    async run(ctx) {
      const n = parseInt(ctx.args, 10);
      const c = Number.isNaN(n) ? null : cases.getCase(ctx.guild.id, n);
      if (!c) throw new UserError(`Case not found. Usage: \`${ctx.prefix}case <number>\``);
      await ctx.reply({ embeds: [caseEmbed(c)] });
    }
  },
  {
    name: 'reason', level: 'mod', usage: 'reason <case number> <new reason>',
    description: 'Edit the reason on a case.',
    async run(ctx) {
      const [num, reason] = shift(ctx.args);
      const c = cases.getCase(ctx.guild.id, parseInt(num, 10));
      if (!c || !reason) throw new UserError(`Usage: \`${ctx.prefix}reason <case number> <new reason>\``);
      cases.setReason(ctx.guild.id, c.case_number, reason);
      if (c.log_channel_id && c.log_message_id) {
        const ch = ctx.guild.channels.cache.get(c.log_channel_id);
        const msg = await ch?.messages.fetch(c.log_message_id).catch(() => null);
        if (msg) await msg.edit({ embeds: [caseEmbed({ ...c, reason })] }).catch(() => {});
      }
      await ctx.reply(ok(`Updated reason for case #${c.case_number}.`));
    }
  },
  {
    name: 'delcase', aliases: ['delwarn', 'removecase'], level: 'admin', usage: 'delcase <case number>',
    description: 'Delete a case (e.g. remove a warning).',
    async run(ctx) {
      const c = cases.getCase(ctx.guild.id, parseInt(ctx.args, 10));
      if (!c) throw new UserError(`Case not found. Usage: \`${ctx.prefix}delcase <number>\``);
      cases.deleteCase(ctx.guild.id, c.case_number);
      await ctx.reply(ok(`Case #${c.case_number} deleted.`));
    }
  },
  {
    name: 'clearwarnings', aliases: ['clearwarns'], level: 'admin', usage: 'clearwarnings <user>',
    description: 'Delete all warnings for a user.',
    async run(ctx) {
      const { user } = await pick(ctx, { allowSelf: true });
      const { run } = require('../../db/database');
      const r = run("DELETE FROM cases WHERE guild_id = ? AND user_id = ? AND type = 'warn'", ctx.guild.id, user.id);
      await ctx.reply(ok(`Cleared ${r.changes} warning(s) for ${user.tag ?? user.username}.`));
    }
  },
  {
    name: 'modlog', level: 'admin', usage: 'modlog <#channel|off>',
    description: 'Shortcut: set where moderation cases are posted.',
    async run(ctx) {
      const settings = require('../../core/settings');
      if (/^off$/i.test(ctx.args)) {
        settings.removeLogChannel(ctx.guild.id, 'moderation');
        return ctx.reply(ok('Moderation log disabled.'));
      }
      const id = extractId(ctx.args);
      const ch = id && ctx.guild.channels.cache.get(id);
      if (!ch?.isTextBased()) throw new UserError(`Usage: \`${ctx.prefix}modlog #channel\``);
      settings.setLogChannel(ctx.guild.id, 'moderation', ch.id);
      await ctx.reply(ok(`Moderation cases will be posted in #${ch.name}.`));
    }
  }
];

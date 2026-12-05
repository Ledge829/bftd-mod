'use strict';

const { EmbedBuilder } = require('discord.js');
const cases = require('../../core/cases');
const { all, get } = require('../../db/database');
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
    name: 'modcases', aliases: ['modhistory'], level: 'mod', usage: 'modcases [moderator] [page]',
    description: 'List the individual cases a moderator has handled.',
    async run(ctx) {
      const { user, page: p } = await userArg(ctx);
      await ctx.reply({ embeds: [historyEmbed(`Cases by ${user.tag ?? user.username}`, cases.modCases(ctx.guild.id, user.id, 500), p, user)] });
    }
  },
  {
    name: 'modstats', aliases: ['ms'], level: 'mod', usage: 'modstats [moderator] | modstats top [week|month|all]',
    description: 'Moderation statistics for a moderator: actions in the past week, past month and all time. `modstats top` ranks everyone.',
    async run(ctx) {
      const [first, rest] = shift(ctx.args);
      if (first && first.toLowerCase() === 'top') {
        const period = ['week', 'month', 'all'].includes(rest.toLowerCase()) ? rest.toLowerCase() : 'week';
        const since = period === 'week' ? Date.now() - 7 * 864e5 : period === 'month' ? Date.now() - 30 * 864e5 : 0;
        const rows = all("SELECT moderator_id, COUNT(*) AS n FROM cases WHERE guild_id = ? AND created_at >= ? AND type != 'note' AND moderator_id IS NOT NULL GROUP BY moderator_id ORDER BY n DESC LIMIT 15", ctx.guild.id, since);
        return ctx.reply({ embeds: [new EmbedBuilder().setColor(COLORS.info).setTitle(`Top moderators — ${{ week: 'past week', month: 'past month', all: 'all time' }[period]}`)
          .setDescription(rows.length ? rows.map((r, i) => `**${i + 1}.** <@${r.moderator_id}> — ${r.n.toLocaleString('en-US')} action${r.n === 1 ? '' : 's'}`).join('\n') : 'No moderation actions yet.')
          .setFooter({ text: 'Counts warns, mutes, kicks, bans, jails and their reversals' })] });
      }
      const user = first ? await resolveUser(ctx.client, first) : ctx.author;
      if (!user) throw new UserError("I couldn't find that user.");
      const now = Date.now();
      const rows = all('SELECT type, SUM(created_at >= ?) AS w, SUM(created_at >= ?) AS m, COUNT(*) AS a FROM cases WHERE guild_id = ? AND moderator_id = ? GROUP BY type', now - 7 * 864e5, now - 30 * 864e5, ctx.guild.id, user.id);
      const by = Object.fromEntries(rows.map((r) => [r.type, r]));
      const LINES = [['Warns', ['warn']], ['Mutes', ['mute']], ['Kicks', ['kick']], ['Bans', ['ban', 'tempban', 'softban']], ['Jails', ['jail']], ['Unbans', ['unban']], ['Unmutes', ['unmute']], ['Unjails', ['unjail']], ['Notes', ['note']]];
      const sum = (types, k) => types.reduce((a, t) => a + (by[t]?.[k] || 0), 0);
      const pad = (v, w) => String(v).padStart(w);
      let table = `${'Action'.padEnd(9)}${pad('7d', 7)}${pad('30d', 7)}${pad('All', 8)}\n${'─'.repeat(31)}\n`;
      let tw = 0, tm = 0, ta = 0;
      for (const [label, types] of LINES) {
        const w = sum(types, 'w'), m = sum(types, 'm'), a = sum(types, 'a');
        tw += w; tm += m; ta += a;
        table += `${label.padEnd(9)}${pad(w, 7)}${pad(m, 7)}${pad(a, 8)}\n`;
      }
      table += `${'─'.repeat(31)}\n${'Total'.padEnd(9)}${pad(tw, 7)}${pad(tm, 7)}${pad(ta, 8)}`;
      const last = get('SELECT created_at FROM cases WHERE guild_id = ? AND moderator_id = ? ORDER BY created_at DESC LIMIT 1', ctx.guild.id, user.id);
      await ctx.reply({ embeds: [new EmbedBuilder().setColor(COLORS.info)
        .setAuthor({ name: `${user.tag ?? user.username} — moderation stats`, iconURL: user.displayAvatarURL() })
        .setDescription('```\n' + table + '\n```' + (last ? `\nLast action <t:${Math.floor(last.created_at / 1000)}:R>` : '\nNo moderation actions recorded.'))
        .setFooter({ text: 'Counted live from the case log • past week / month are rolling windows' })] });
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

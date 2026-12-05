'use strict';

const { EmbedBuilder } = require('discord.js');
const counter = require('../../modules/messageCounter');
const { COLORS } = require('../../core/embeds');
const { shift, resolveUser } = require('../../core/parse');
const { UserError } = require('../../core/commandHandler');

const n = (v) => Number(v).toLocaleString('en-US');

function historyNote(guildId) {
  const s = counter.backfillStatus(guildId);
  if (s.job.running && !s.job.paused) return `History import in progress (${n(s.done || 0)}/${n(s.total || 0)} channels) — counts will keep rising`;
  if (s.completedAt) return 'Full history counted';
  const since = counter.trackingSince();
  return since ? `Counting since ${new Date(since).toISOString().slice(0, 10)}` : 'Counting live';
}

module.exports = [
  {
    name: 'messages', aliases: ['m', 'msgs', 'msgcount', 'mymessages'], usage: 'messages [user]',
    description: 'See how many messages you (or someone else) have sent in this server.',
    async run(ctx) {
      const [tok] = shift(ctx.args);
      const user = tok ? await resolveUser(ctx.client, tok) : ctx.author;
      if (!user) throw new UserError("I couldn't find that user.");
      const s = counter.userStats(ctx.guild.id, user.id);
      const e = new EmbedBuilder().setColor(COLORS.info)
        .setAuthor({ name: user.tag ?? user.username, iconURL: user.displayAvatarURL() })
        .setDescription(`${user.id === ctx.author.id ? 'You have' : `**${user.username}** has`} sent **${n(s.total)}** message${s.total === 1 ? '' : 's'} in this server.`)
        .addFields(
          { name: 'Today', value: n(s.today), inline: true },
          { name: 'Last 7 days', value: n(s.week), inline: true },
          { name: 'Last 30 days', value: n(s.month), inline: true }
        )
        .setFooter({ text: historyNote(ctx.guild.id) });
      if (s.rank) e.addFields({ name: 'Server rank', value: `#${n(s.rank)}`, inline: true });
      if (s.channels.length) e.addFields({ name: 'Most active in', value: s.channels.map((c) => `<#${c.channel_id}> — ${n(c.count)}`).join('\n'), inline: true });
      await ctx.reply({ embeds: [e] });
    }
  },
  {
    name: 'msgtop', aliases: ['mtop', 'topmessages'], usage: 'msgtop [today|week|month|all]',
    description: 'Message leaderboard for the server.',
    async run(ctx) {
      const period = ['today', 'week', 'month', 'all'].includes(ctx.args.toLowerCase()) ? ctx.args.toLowerCase() : 'week';
      const rows = counter.top(ctx.guild.id, period, 10);
      const label = { today: 'today', week: 'the last 7 days', month: 'the last 30 days', all: 'all time' }[period];
      await ctx.reply({ embeds: [new EmbedBuilder().setColor(COLORS.info).setTitle(`Top chatters — ${label}`)
        .setDescription(rows.length ? rows.map((r, i) => `**${i + 1}.** <@${r.user_id}> — ${n(r.n)}`).join('\n') : 'No messages counted yet.')
        .setFooter({ text: historyNote(ctx.guild.id) })] });
    }
  }
];

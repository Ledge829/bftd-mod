'use strict';

const { EmbedBuilder, version } = require('discord.js');
const { COLORS } = require('../../core/embeds');
const { shift, extractId, resolveUser, resolveMember } = require('../../core/parse');
const { UserError } = require('../../core/commandHandler');
const registry = require('../../core/registry');
const { levelOf, LEVELS } = require('../../core/permissions');
const cases = require('../../core/cases');
const { get } = require('../../db/database');

const t = (ms) => `<t:${Math.floor(ms / 1000)}:F> (<t:${Math.floor(ms / 1000)}:R>)`;

module.exports = [
  {
    name: 'help', aliases: ['commands', 'h'], usage: 'help [command]',
    description: 'List commands, or show help for one.',
    async run(ctx) {
      const mine = levelOf(ctx.member);
      const visible = registry.all().filter((c) => LEVELS[c.level] <= mine);
      const [name] = shift(ctx.args);
      if (name) {
        const c = registry.find(name);
        if (!c || !visible.includes(c)) throw new UserError('No such command.');
        return ctx.reply({ embeds: [new EmbedBuilder().setColor(COLORS.info).setTitle(`${ctx.prefix}${c.name}`).setDescription(c.description || '—').addFields({ name: 'Usage', value: `\`${ctx.prefix}${c.usage || c.name}\`` }, ...(c.aliases.length ? [{ name: 'Aliases', value: c.aliases.map((a) => `\`${a}\``).join(' ') }] : []))] });
      }
      const groups = {};
      for (const c of visible) (groups[c.category] ||= []).push(c.name);
      const e = new EmbedBuilder().setColor(COLORS.info).setTitle('Commands').setDescription(`Prefix: \`${ctx.prefix}\` • \`${ctx.prefix}help <command>\` for details`);
      for (const [cat, names] of Object.entries(groups)) e.addFields({ name: cat[0].toUpperCase() + cat.slice(1), value: names.sort().map((n) => `\`${n}\``).join(' ') });
      await ctx.reply({ embeds: [e] });
    }
  },
  {
    name: 'ping', description: 'Check bot latency.', usage: 'ping',
    async run(ctx) {
      const m = await ctx.reply('🏓 Pinging…');
      await m.edit(`🏓 Pong! Message: **${m.createdTimestamp - ctx.message.createdTimestamp}ms** • API: **${Math.round(ctx.client.ws.ping)}ms**`);
    }
  },
  {
    name: 'userinfo', aliases: ['ui', 'whois', 'user'], usage: 'userinfo [user]', description: 'Information about a user.',
    async run(ctx) {
      const [tok] = shift(ctx.args);
      const user = tok ? await resolveUser(ctx.client, tok) : ctx.author;
      if (!user) throw new UserError("I couldn't find that user.");
      const member = await resolveMember(ctx.guild, user.id);
      const e = new EmbedBuilder().setColor(member?.displayColor || COLORS.info).setAuthor({ name: user.tag, iconURL: user.displayAvatarURL() }).setThumbnail(user.displayAvatarURL({ size: 256 }))
        .addFields({ name: 'User', value: `${user}\n\`${user.id}\`${user.bot ? ' 🤖' : ''}`, inline: true }, { name: 'Created', value: t(user.createdTimestamp) });
      if (member) {
        e.addFields({ name: 'Joined', value: t(member.joinedTimestamp) });
        const roles = member.roles.cache.filter((r) => r.id !== ctx.guild.id).sort((a, b) => b.position - a.position).map((r) => r.toString());
        if (roles.length) e.addFields({ name: `Roles (${roles.length})`, value: roles.slice(0, 20).join(' ') + (roles.length > 20 ? ' …' : '') });
        if (member.communicationDisabledUntilTimestamp > Date.now()) e.addFields({ name: 'Muted until', value: `<t:${Math.floor(member.communicationDisabledUntilTimestamp / 1000)}:R>` });
      } else e.setFooter({ text: 'Not in this server' });
      if (levelOf(ctx.member) >= LEVELS.mod) {
        const n = get("SELECT COUNT(*) AS c, SUM(type='warn') AS w FROM cases WHERE guild_id = ? AND user_id = ?", ctx.guild.id, user.id);
        e.addFields({ name: 'Moderation', value: `${n.c || 0} case(s) • ${n.w || 0} warning(s)` });
      }
      await ctx.reply({ embeds: [e] });
    }
  },
  {
    name: 'avatar', aliases: ['av', 'pfp'], usage: 'avatar [user]', description: "Show a user's avatar.",
    async run(ctx) {
      const [tok] = shift(ctx.args);
      const user = tok ? await resolveUser(ctx.client, tok) : ctx.author;
      if (!user) throw new UserError("I couldn't find that user.");
      await ctx.reply({ embeds: [new EmbedBuilder().setColor(COLORS.info).setTitle(user.tag).setImage(user.displayAvatarURL({ size: 1024 }))] });
    }
  },
  {
    name: 'serverinfo', aliases: ['si', 'server'], usage: 'serverinfo', description: 'Information about this server.',
    async run(ctx) {
      const g = ctx.guild;
      await ctx.reply({ embeds: [new EmbedBuilder().setColor(COLORS.info).setTitle(g.name).setThumbnail(g.iconURL({ size: 256 }))
        .addFields({ name: 'Owner', value: `<@${g.ownerId}>`, inline: true }, { name: 'Members', value: g.memberCount.toLocaleString(), inline: true }, { name: 'Channels', value: String(g.channels.cache.size), inline: true }, { name: 'Roles', value: String(g.roles.cache.size), inline: true }, { name: 'Boosts', value: `${g.premiumSubscriptionCount || 0} (tier ${g.premiumTier})`, inline: true }, { name: 'Created', value: t(g.createdTimestamp) })
        .setFooter({ text: `ID: ${g.id}` })] });
    }
  },
  {
    name: 'roleinfo', aliases: ['ri'], usage: 'roleinfo <role>', description: 'Information about a role.',
    async run(ctx) {
      const id = extractId(ctx.args);
      const r = (id && ctx.guild.roles.cache.get(id)) || ctx.guild.roles.cache.find((x) => x.name.toLowerCase() === ctx.args.toLowerCase());
      if (!r) throw new UserError(`Usage: \`${ctx.prefix}roleinfo <role>\``);
      await ctx.reply({ embeds: [new EmbedBuilder().setColor(r.color || COLORS.info).setTitle(r.name).addFields({ name: 'ID', value: r.id, inline: true }, { name: 'Members', value: String(r.members.size), inline: true }, { name: 'Position', value: String(r.position), inline: true }, { name: 'Mentionable', value: r.mentionable ? 'Yes' : 'No', inline: true }, { name: 'Hoisted', value: r.hoist ? 'Yes' : 'No', inline: true }, { name: 'Created', value: t(r.createdTimestamp) })] });
    }
  },
  {
    name: 'botinfo', aliases: ['stats', 'about'], usage: 'botinfo', description: 'Bot statistics.',
    async run(ctx) {
      const up = process.uptime();
      await ctx.reply({ embeds: [new EmbedBuilder().setColor(COLORS.info).setTitle('BFTD Bot').addFields({ name: 'Uptime', value: `${Math.floor(up / 86400)}d ${Math.floor(up / 3600) % 24}h ${Math.floor(up / 60) % 60}m`, inline: true }, { name: 'Memory', value: `${Math.round(process.memoryUsage().rss / 1048576)} MB`, inline: true }, { name: 'Ping', value: `${Math.round(ctx.client.ws.ping)}ms`, inline: true }, { name: 'Commands', value: String(registry.all().length), inline: true }, { name: 'discord.js', value: version, inline: true }, { name: 'Node', value: process.version, inline: true })] });
    }
  }
];

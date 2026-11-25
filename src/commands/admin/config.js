'use strict';

const { EmbedBuilder } = require('discord.js');
const settings = require('../../core/settings');
const { ok, COLORS } = require('../../core/embeds');
const { shift, extractId, parseDuration, formatDuration } = require('../../core/parse');
const { UserError } = require('../../core/commandHandler');

const roleFrom = (ctx, text) => {
  const id = extractId(text);
  return (id && ctx.guild.roles.cache.get(id)) || ctx.guild.roles.cache.find((r) => r.name.toLowerCase() === (text || '').toLowerCase());
};

function staffCommand(level) {
  return {
    name: `${level}role`, aliases: [`${level}roles`], level: 'admin', usage: `${level}role <add|remove|list> [role]`,
    description: `Configure which roles count as ${level === 'mod' ? 'moderators' : 'admins'} for this bot.`,
    async run(ctx) {
      const [sub, rest] = shift(ctx.args);
      const cur = settings.staffRoles(ctx.guild.id)[level];
      if (!sub || sub === 'list') return ctx.reply(cur.size ? `**${level} roles:** ${[...cur].map((r) => `<@&${r}>`).join(' ')}` : `No ${level} roles set. (Members with matching Discord permissions already count.)`);
      const role = roleFrom(ctx, rest);
      if (!role) throw new UserError(`Usage: \`${ctx.prefix}${level}role <add|remove|list> <role>\``);
      if (sub === 'add') {
        settings.addStaffRole(ctx.guild.id, role.id, level);
        return ctx.reply(ok(`${role.name} is now a ${level} role.`));
      }
      if (sub === 'remove') {
        settings.removeStaffRole(ctx.guild.id, role.id);
        return ctx.reply(ok(`${role.name} removed.`));
      }
      throw new UserError(`Usage: \`${ctx.prefix}${level}role <add|remove|list> <role>\``);
    }
  };
}

module.exports = [
  {
    name: 'prefix', level: 'admin', usage: 'prefix [new prefix]',
    description: 'Show or change the command prefix (1–5 characters, no spaces).',
    async run(ctx) {
      if (!ctx.args) return ctx.reply(`My prefix here is \`${ctx.prefix}\`. Change it with \`${ctx.prefix}prefix <new>\`.`);
      if (ctx.args.length > 5 || /\s/.test(ctx.args) || /[`@#]/.test(ctx.args)) throw new UserError('A prefix must be 1–5 characters, with no spaces, backticks, `@` or `#`.');
      settings.setPrefix(ctx.guild.id, ctx.args);
      await ctx.reply(ok(`Prefix changed to ${ctx.args}`));
    }
  },
  staffCommand('mod'),
  staffCommand('admin'),
  {
    name: 'logs', aliases: ['logging', 'log'], level: 'admin', usage: 'logs <set|off|on|remove|ignore|list> …',
    description: 'Configure logging. `logs set <category|all> #channel`, `logs off <category>`, `logs ignore #channel/@user`, `logs list`.',
    async run(ctx) {
      const cats = settings.LOG_CATEGORIES;
      const [sub, rest] = shift(ctx.args);
      const usage = `Categories: ${cats.map((c) => `\`${c}\``).join(', ')}, or \`all\`.\nExample: \`${ctx.prefix}logs set message #message-logs\``;
      if (!sub || sub === 'list') {
        const map = settings.logChannels(ctx.guild.id);
        const e = new EmbedBuilder().setColor(COLORS.info).setTitle('Logging').setDescription(cats.map((c) => { const r = map.get(c); return `${r?.enabled ? '🟢' : r ? '🔴' : '⚪'} **${c}** — ${r ? `<#${r.channel_id}>` : 'not set'}`; }).join('\n') + `\n\n${usage}`);
        const ig = [...settings.ignored(ctx.guild.id)];
        if (ig.length) e.addFields({ name: 'Ignored', value: ig.map((i) => `<#${i}>/<@${i}>`).join(' ').slice(0, 1000) });
        return ctx.reply({ embeds: [e] });
      }
      if (sub === 'ignore') {
        const id = extractId(rest);
        if (!id) throw new UserError('Mention a channel or user to toggle ignoring.');
        const now = settings.toggleIgnore(ctx.guild.id, id, ctx.guild.channels.cache.has(id) ? 'channel' : 'user');
        return ctx.reply(ok(now ? 'Now ignoring that in logs.' : 'No longer ignoring that.'));
      }
      const [catTok, chTok] = shift(rest);
      const targets = catTok?.toLowerCase() === 'all' ? cats : cats.includes(catTok?.toLowerCase()) ? [catTok.toLowerCase()] : null;
      if (!targets) throw new UserError(usage);
      if (sub === 'set') {
        const ch = ctx.guild.channels.cache.get(extractId(chTok));
        if (!ch?.isTextBased()) throw new UserError(`Mention a text channel. ${usage}`);
        if (!ch.permissionsFor(ctx.guild.members.me)?.has(['ViewChannel', 'SendMessages', 'EmbedLinks'])) throw new UserError(`I need View Channel, Send Messages and Embed Links in ${ch}.`);
        for (const c of targets) settings.setLogChannel(ctx.guild.id, c, ch.id);
        return ctx.reply(ok(`${targets.length > 1 ? 'All log categories' : `${targets[0]} logs`} will go to #${ch.name}.`));
      }
      if (sub === 'off' || sub === 'on') {
        for (const c of targets) settings.setLogEnabled(ctx.guild.id, c, sub === 'on' ? 1 : 0);
        return ctx.reply(ok(`${targets.join(', ')} logging turned ${sub}.`));
      }
      if (sub === 'remove') {
        for (const c of targets) settings.removeLogChannel(ctx.guild.id, c);
        return ctx.reply(ok(`Removed ${targets.join(', ')}.`));
      }
      throw new UserError(usage);
    }
  },
  {
    name: 'settings', aliases: ['config'], level: 'admin', usage: 'settings [dm <on|off> | defaultmute <duration>]',
    description: 'View or change general moderation settings.',
    async run(ctx) {
      const [sub, rest] = shift(ctx.args);
      const s = settings.getSettings(ctx.guild.id);
      if (sub === 'dm') {
        if (!/^(on|off)$/i.test(rest)) throw new UserError(`Usage: \`${ctx.prefix}settings dm <on|off>\``);
        settings.update(ctx.guild.id, 'dm_on_action', /^on$/i.test(rest) ? 1 : 0);
        return ctx.reply(ok(`DM on moderation action turned ${rest.toLowerCase()}.`));
      }
      if (sub === 'defaultmute') {
        const ms = parseDuration(rest);
        if (!ms || ms > 28 * 864e5) throw new UserError('Give a duration up to 28d, e.g. `1h`.');
        settings.update(ctx.guild.id, 'default_mute_ms', ms);
        return ctx.reply(ok(`Default mute length is now ${formatDuration(ms)}.`));
      }
      await ctx.reply({ embeds: [new EmbedBuilder().setColor(COLORS.info).setTitle('Settings').addFields(
        { name: 'Prefix', value: `\`${ctx.prefix}\``, inline: true },
        { name: 'DM users on action', value: s.dm_on_action ? 'On' : 'Off', inline: true },
        { name: 'Default mute', value: formatDuration(s.default_mute_ms), inline: true },
        { name: 'Cases so far', value: String(s.case_counter), inline: true }
      )] });
    }
  }
];

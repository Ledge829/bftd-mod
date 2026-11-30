'use strict';

const { EmbedBuilder } = require('discord.js');
const config = require('../../modules/automod/config');
const msgs = require('../../modules/automod/messages');
const { RULES, MODES } = require('../../modules/automod/definitions');
const { ok, COLORS } = require('../../core/embeds');
const { shift, extractId, truncate } = require('../../core/parse');
const { UserError } = require('../../core/commandHandler');

const RULE_SCOPES = new Set(['default', 'channelrules', ...Object.keys(RULES)]);
const KINDS = ['notice', 'dm'];

/** scope token → stored scope key, or null when the token isn't a scope (then it is the start of the template text). */
function parseScope(ctx, token) {
  const t = (token || '').toLowerCase();
  if (RULE_SCOPES.has(t)) return `${t}`;
  const id = extractId(token);
  if (id && ctx.guild.channels.cache.has(id)) return `ch:${id}`;
  return null;
}
const scopeName = (s) => (s.startsWith('ch:') ? `<#${s.slice(3)}>` : `**${s}**`);

function sampleHit(scope) {
  const isCh = scope.startsWith('ch:') || scope === 'channelrules';
  return isCh
    ? { kind: 'channel', rule: 'emojionly', scope: scope.slice(3), reason: 'channel rule: emojionly', why: MODES.emojionly.why, duration: 600000 }
    : { kind: 'automod', rule: RULES[scope] ? scope : 'spam', reason: '8 messages in 5s', why: RULES[RULES[scope] ? scope : 'spam'].why, duration: 600000 };
}

function preview(ctx, kind, scope, action = 'delete') {
  const cfg = config.get(ctx.guild.id);
  const hit = sampleHit(scope);
  hit.action = action;
  const tpl = msgs.resolve(cfg, kind, hit);
  if (!tpl) return '*(switched off — nothing is sent)*';
  const label = hit.kind === 'channel' ? `Channel rule: ${hit.rule}` : RULES[hit.rule].label;
  const fake = { author: ctx.author, guild: ctx.guild, channelId: ctx.channel.id, content: 'example of what they typed here' };
  return msgs.render(tpl, msgs.buildVars({ kind, message: fake, hit, label, action }));
}

module.exports = {
  name: 'automsg', aliases: ['automodmsg', 'amsg'], level: 'admin', usage: 'automsg <set|off|reset|show|preview|time> …',
  description: 'Customise the channel notice and DM people get when automod or a channel rule removes their message.',
  async run(ctx) {
    const [sub = 'show', rest] = shift(ctx.args);
    const gid = ctx.guild.id;
    const help = () => new EmbedBuilder().setColor(COLORS.info).setTitle('Automod messages')
      .setDescription([
        `**Set:** \`${ctx.prefix}automsg set <notice|dm> [default|channelrules|<rule>|#channel] <text>\``,
        `**Off:** \`${ctx.prefix}automsg off <notice|dm> [scope]\` • **Reset:** \`${ctx.prefix}automsg reset <notice|dm> [scope]\``,
        `**Preview:** \`${ctx.prefix}automsg preview <notice|dm> [scope]\` • **Time:** \`${ctx.prefix}automsg time <seconds>\` (how long the channel notice stays)`,
        '',
        'Most specific wins: a **#channel** beats **channelrules**, a **rule name** (spam, invites…) beats **default**. Without a scope, `default` is used.',
        `Use \`\\n\` for a new line. **Placeholders:** ${Object.entries(msgs.PLACEHOLDERS).map(([k, v]) => `\`{${k}}\` ${v}`).join(' • ')}`
      ].join('\n'));

    switch (sub.toLowerCase()) {
      case 'show': case 'list': case 'help': {
        const cfg = config.get(gid);
        const rows = [...cfg.messages].filter(([k]) => !k.endsWith('|time')).map(([k, v]) => { const [scope, kind] = k.split('|'); return `${scopeName(scope)} ${kind}: ${v === '__off__' ? '*off*' : `\`${truncate(v.replace(/\n/g, ' '), 80)}\``}`; });
        return ctx.reply({ embeds: [help().addFields({ name: 'Customised', value: rows.length ? truncate(rows.join('\n'), 1000) : 'Nothing — built-in defaults are used.' }, { name: 'Notice stays for', value: `${cfg.noticeSeconds}s`, inline: true })] });
      }
      case 'time': {
        const n = parseInt(rest, 10);
        if (Number.isNaN(n) || n < 1 || n > 60) throw new UserError('Give a number of seconds from 1 to 60.');
        config.setMessage(gid, 'default', 'time', String(n));
        return ctx.reply(ok(`Channel notices will disappear after ${n}s.`));
      }
      case 'set': case 'off': case 'reset': case 'preview': {
        const [kindTok, r2] = shift(rest);
        const kind = (kindTok || '').toLowerCase();
        if (!KINDS.includes(kind)) throw new UserError(`First say which message: \`notice\` (in the channel) or \`dm\`. Example: \`${ctx.prefix}automsg set dm default Hey {username}…\``);
        const [scopeTok, r3] = shift(r2);
        const scope = parseScope(ctx, scopeTok);
        const text = scope ? r3 : r2; // no scope given → "default" and everything after kind is the template
        const useScope = scope || 'default';
        if (sub === 'preview') {
          const action = ['delete', 'warn', 'mute', 'kick', 'ban'].includes((text || '').toLowerCase()) ? text.toLowerCase() : 'delete';
          const out = preview(ctx, kind, useScope, action);
          return kind === 'dm'
            ? ctx.reply({ content: `Preview of the **DM** for ${scopeName(useScope)} (action: ${action}):`, embeds: [new EmbedBuilder().setColor(COLORS.warn).setTitle(msgs.TITLES[action](ctx.guild.name)).setDescription(out)] })
            : ctx.reply({ content: `Preview of the **channel notice** for ${scopeName(useScope)} (action: ${action}):\n${out}` });
        }
        if (sub === 'off') {
          config.setMessage(gid, useScope, kind, '__off__');
          return ctx.reply(ok(`The ${kind} for ${useScope.startsWith('ch:') ? `<#${useScope.slice(3)}>` : useScope} is now switched off.`));
        }
        if (sub === 'reset') {
          return ctx.reply(config.removeMessage(gid, useScope, kind) ? ok(`Reset the ${kind} for ${useScope.startsWith('ch:') ? `<#${useScope.slice(3)}>` : useScope} to the default.`) : 'That was already using the default.');
        }
        if (!text) throw new UserError(`Include the message text. Example: \`${ctx.prefix}automsg set ${kind} ${useScope === 'default' ? '' : useScope + ' '}Hey {username}, …\``);
        if (text.length > 1000) throw new UserError('Keep it under 1000 characters.');
        const unknown = [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).filter((k) => !(k in msgs.PLACEHOLDERS));
        if (unknown.length) throw new UserError(`Unknown placeholder(s): ${[...new Set(unknown)].map((u) => `{${u}}`).join(', ')}. Available: ${Object.keys(msgs.PLACEHOLDERS).map((k) => `{${k}}`).join(' ')}`);
        config.setMessage(gid, useScope, kind, text);
        return ctx.reply({ content: ok(`${kind === 'dm' ? 'DM' : 'Channel notice'} updated for ${useScope.startsWith('ch:') ? `<#${useScope.slice(3)}>` : useScope}. Preview:`) + `\n${preview(ctx, kind, useScope).slice(0, 1500)}` });
      }
      default:
        return ctx.reply({ embeds: [help()] });
    }
  }
};

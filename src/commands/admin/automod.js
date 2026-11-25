'use strict';

const { EmbedBuilder } = require('discord.js');
const config = require('../../modules/automod/config');
const thresholds = require('../../modules/thresholds');
const { RULES, ACTIONS } = require('../../modules/automod/definitions');
const { ok, COLORS } = require('../../core/embeds');
const { shift, extractId, parseDuration, formatDuration, truncate } = require('../../core/parse');
const { UserError } = require('../../core/commandHandler');

const ruleNames = Object.keys(RULES);
const ruleList = () => ruleNames.map((r) => `\`${r}\``).join(', ');

function needRule(ctx, name) {
  const r = (name || '').toLowerCase();
  if (!RULES[r]) throw new UserError(`Unknown rule. Rules: ${ruleList()}`);
  return r;
}

function describe(name, r) {
  const p = Object.entries(r.p).map(([k, v]) => `${k}=${v}`).join(', ');
  return `${r.enabled ? '🟢' : '🔴'} **${name}** — ${RULES[name].label} • ${r.action}${r.action === 'mute' ? ` ${formatDuration(r.duration)}` : ''}${p ? ` • ${p}` : ''}`;
}

const normDomain = (v) => (v || '').toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[/?#\s]/)[0];
const normCode = (v) => (v || '').toLowerCase().replace(/^.*\//, '').replace(/[^a-z0-9-]/g, '');
const KINDS = { linkallow: normDomain, linkblock: normDomain, inviteallow: normCode };

module.exports = [
  {
    name: 'automod', aliases: ['am'], level: 'admin', usage: 'automod <status|enable|disable|action|set|staff|preset|reset> …',
    description: 'Configure automod rules: enable/disable, punishment, thresholds, presets.',
    async run(ctx) {
      const [sub = 'status', rest] = shift(ctx.args);
      const gid = ctx.guild.id;
      switch (sub.toLowerCase()) {
        case 'status': case 'list': {
          const cfg = config.get(gid);
          return ctx.reply({ embeds: [new EmbedBuilder().setColor(COLORS.info).setTitle('Automod').setDescription(ruleNames.map((n) => describe(n, cfg.rules[n])).join('\n'))
            .addFields({ name: 'Staff exempt', value: cfg.staffExempt ? 'Yes — moderators and admins are not filtered (`automod staff off` to filter everyone)' : 'No — everyone is filtered' },
              { name: 'Words / links', value: `${cfg.words.raw.length} banned word(s) • ${cfg.linkAllow.size} allowed / ${cfg.linkBlock.size} blocked domain(s) • ${cfg.inviteAllow.size} allowed invite(s)` },
              { name: 'Exempt', value: `${cfg.exemptRoles.size} role(s), ${cfg.exemptChannels.size} channel(s)` })
            .setFooter({ text: `${ctx.prefix}automod enable <rule> • ${ctx.prefix}automod preset basic|strict • ${ctx.prefix}channelrule for per-channel rules` })] });
        }
        case 'enable': case 'on': case 'disable': case 'off': {
          const on = ['enable', 'on'].includes(sub.toLowerCase());
          const targets = rest.toLowerCase() === 'all' ? ruleNames : [needRule(ctx, rest)];
          for (const t of targets) config.setEnabled(gid, t, on);
          return ctx.reply(ok(`${targets.length > 1 ? 'All rules' : `${targets[0]} rule`} ${on ? 'enabled' : 'disabled'}.`));
        }
        case 'action': {
          const [rn, r2] = shift(rest);
          const rule = needRule(ctx, rn);
          const [act, d] = shift(r2);
          if (!ACTIONS.includes((act || '').toLowerCase())) throw new UserError(`Usage: \`${ctx.prefix}automod action <rule> <${ACTIONS.join('|')}> [duration for mute]\``);
          const ms = d ? parseDuration(d) : null;
          if (d && (!ms || ms > 28 * 864e5)) throw new UserError('Duration must be like `10m`, `1h` (max 28d).');
          config.setAction(gid, rule, act.toLowerCase(), ms);
          return ctx.reply(ok(`${rule}: the message is deleted and the user is ${act.toLowerCase() === 'delete' ? 'not punished' : `${act.toLowerCase()}${act.toLowerCase() === 'mute' ? ` (${formatDuration(ms || config.get(gid).rules[rule].duration)})` : ''}`}.`));
        }
        case 'set': {
          const [rn, r2] = shift(rest);
          const rule = needRule(ctx, rn);
          const [key, val] = shift(r2);
          const schema = RULES[rule].schema[key];
          if (!schema) throw new UserError(`\`${rule}\` settings: ${Object.keys(RULES[rule].schema).map((k) => `\`${k}\``).join(', ') || 'none'}.`);
          let v;
          if (schema.type === 'int') {
            v = parseInt(val, 10);
            if (Number.isNaN(v) || v < schema.min || v > schema.max) throw new UserError(`\`${key}\` must be a number from ${schema.min} to ${schema.max}.`);
          } else {
            v = (val || '').toLowerCase();
            if (!schema.values.includes(v)) throw new UserError(`\`${key}\` must be one of: ${schema.values.join(', ')}.`);
          }
          config.setParam(gid, rule, key, v);
          return ctx.reply(ok(`${rule}.${key} set to ${v}.`));
        }
        case 'staff': {
          if (!/^(on|off)$/i.test(rest)) throw new UserError(`Usage: \`${ctx.prefix}automod staff <on|off>\` — on = moderators/admins are exempt, off = everyone is filtered.`);
          config.setStaffExempt(gid, /^on$/i.test(rest));
          return ctx.reply(ok(/^on$/i.test(rest) ? 'Staff are now exempt from automod and channel rules.' : 'Everyone, including staff, is now subject to automod and channel rules.'));
        }
        case 'preset': {
          if (!/^(basic|strict)$/i.test(rest)) throw new UserError(`Usage: \`${ctx.prefix}automod preset <basic|strict>\`\n**basic:** spam, duplicates, mentions, invites, zalgo, newlines, repeat\n**strict:** everything`);
          config.applyPreset(gid, rest.toLowerCase());
          return ctx.reply(ok(`Applied the ${rest.toLowerCase()} preset. Tune with \`${ctx.prefix}automod status\`.`));
        }
        case 'reset': {
          const rule = needRule(ctx, rest);
          config.resetRule(gid, rule);
          return ctx.reply(ok(`${rule} reset to defaults (disabled).`));
        }
        default:
          throw new UserError(`Usage: \`${ctx.prefix}automod <status|enable|disable|action|set|staff|preset|reset>\`. Rules: ${ruleList()}`);
      }
    }
  },
  {
    name: 'automodexempt', aliases: ['amexempt'], level: 'admin', usage: 'automodexempt <add|remove|list> <@role|#channel>',
    description: 'Exempt roles (from automod and channel rules) or channels (from automod rules) from filtering.',
    async run(ctx) {
      const [sub = 'list', rest] = shift(ctx.args);
      const gid = ctx.guild.id;
      if (sub === 'list') {
        const c = config.get(gid);
        return ctx.reply(`**Exempt roles:** ${[...c.exemptRoles].map((i) => `<@&${i}>`).join(' ') || 'none'}\n**Exempt channels:** ${[...c.exemptChannels].map((i) => `<#${i}>`).join(' ') || 'none'}`);
      }
      const id = extractId(rest);
      const role = ctx.guild.roles.cache.get(id) || ctx.guild.roles.cache.find((r) => r.name.toLowerCase() === rest.toLowerCase());
      const channel = ctx.guild.channels.cache.get(id);
      const target = role || channel;
      if (!['add', 'remove'].includes(sub) || !target) throw new UserError(`Usage: \`${ctx.prefix}automodexempt <add|remove|list> <@role|#channel>\``);
      config.setExempt(gid, target.id, role ? 'role' : 'channel', sub === 'add');
      return ctx.reply(ok(`${role ? role.name : '#' + channel.name} ${sub === 'add' ? 'is now exempt' : 'is no longer exempt'}.`));
    }
  },
  {
    name: 'badwords', aliases: ['badword', 'bw'], level: 'admin', usage: 'badwords <add|remove|list|clear> [word, word, …]',
    description: 'Manage the banned-word list. Matching ignores case, leetspeak, lookalike letters, spacing and repeats. Prefix a word with ~ to match inside other words.',
    async run(ctx) {
      const [sub = 'list', rest] = shift(ctx.args);
      const gid = ctx.guild.id;
      if (sub === 'list') {
        const w = config.get(gid).words.raw;
        return ctx.reply(w.length ? `**Banned words (${w.length}):** ||${truncate(w.join(', '), 1800)}||` : 'No banned words yet.');
      }
      if (sub === 'clear') {
        config.clearList(gid, 'word');
        return ctx.reply(ok('Banned word list cleared.'));
      }
      const words = rest.split(',').map((w) => w.trim()).filter(Boolean).slice(0, 50);
      if (!['add', 'remove'].includes(sub) || !words.length) throw new UserError(`Usage: \`${ctx.prefix}badwords <add|remove|list|clear> word1, word2\` (\`~word\` also matches inside other words)`);
      let n = 0;
      for (const w of words) {
        if (sub === 'add') n += config.addWord(gid, w) ? 1 : 0;
        else {
          const sub2 = w.startsWith('~');
          const { normWord } = require('../../modules/automod/normalize');
          const nw = normWord(sub2 ? w.slice(1) : w);
          n += nw && config.removeList(gid, 'word', sub2 ? '~' + nw.replace(/ /g, '') : nw) ? 1 : 0;
        }
      }
      if (sub === 'add' && !config.get(gid).rules.words.enabled) ctx.reply(`ℹ️ The words rule is off. Turn it on with \`${ctx.prefix}automod enable words\`.`).catch(() => {});
      return ctx.reply(ok(`${sub === 'add' ? 'Added' : 'Removed'} ${n} word(s).`));
    }
  },
  {
    name: 'automodlist', aliases: ['amlist'], level: 'admin', usage: 'automodlist <add|remove|list> <linkallow|linkblock|inviteallow> [value]',
    description: 'Allowed/blocked link domains and allowed invite codes (e.g. your own server\'s invite).',
    async run(ctx) {
      const [sub = 'list', rest] = shift(ctx.args);
      const [kind, value] = shift(rest);
      const gid = ctx.guild.id;
      if (sub === 'list') {
        const c = config.get(gid);
        return ctx.reply(`**Allowed domains:** ${[...c.linkAllow].join(', ') || 'none'}\n**Blocked domains:** ${[...c.linkBlock].join(', ') || 'none'}\n**Allowed invites:** ${[...c.inviteAllow].join(', ') || 'none'}`);
      }
      const norm = KINDS[(kind || '').toLowerCase()];
      const v = norm?.(value);
      if (!['add', 'remove'].includes(sub) || !norm || !v) throw new UserError(`Usage: \`${ctx.prefix}automodlist <add|remove> <linkallow|linkblock|inviteallow> <domain or invite code>\``);
      const changed = sub === 'add' ? config.addList(gid, kind.toLowerCase(), v) : config.removeList(gid, kind.toLowerCase(), v);
      return ctx.reply(changed ? ok(`${sub === 'add' ? 'Added' : 'Removed'} ${v}.`) : `Nothing changed (${v} ${sub === 'add' ? 'already there' : 'not found'}).`);
    }
  },
  {
    name: 'warnthreshold', aliases: ['warnpunish', 'warnaction'], level: 'admin', usage: 'warnthreshold <set|remove|list> …',
    description: 'Automatic punishment when a user reaches N warnings, e.g. `warnthreshold set 3 mute 1h`.',
    async run(ctx) {
      const [sub = 'list', rest] = shift(ctx.args);
      const gid = ctx.guild.id;
      if (sub === 'list') {
        const rows = thresholds.list(gid);
        return ctx.reply(rows.length ? rows.map((r) => `**${r.count} warnings** → ${r.action}${r.action === 'mute' ? ` ${formatDuration(r.duration_ms || 3600000)}` : ''}`).join('\n') : 'No warn thresholds set.');
      }
      const [n, r2] = shift(rest);
      const count = parseInt(n, 10);
      if (Number.isNaN(count) || count < 1 || count > 50) throw new UserError(`Usage: \`${ctx.prefix}warnthreshold set <count> <mute|kick|ban> [duration]\` / \`remove <count>\``);
      if (sub === 'remove') return ctx.reply(thresholds.remove(gid, count) ? ok(`Removed the ${count}-warning rule.`) : 'No rule for that count.');
      if (sub !== 'set') throw new UserError(`Usage: \`${ctx.prefix}warnthreshold <set|remove|list>\``);
      const [act, d] = shift(r2);
      if (!['mute', 'kick', 'ban'].includes((act || '').toLowerCase())) throw new UserError('Action must be `mute`, `kick` or `ban`.');
      const ms = d ? parseDuration(d) : null;
      if (d && (!ms || ms > 28 * 864e5)) throw new UserError('Duration must be like `1h` (max 28d).');
      thresholds.set(gid, count, act.toLowerCase(), ms);
      return ctx.reply(ok(`At ${count} warnings: ${act.toLowerCase()}${act.toLowerCase() === 'mute' ? ` for ${formatDuration(ms || 3600000)}` : ''}.`));
    }
  }
];

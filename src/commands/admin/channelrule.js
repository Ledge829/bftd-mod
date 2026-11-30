'use strict';

const { EmbedBuilder } = require('discord.js');
const config = require('../../modules/automod/config');
const { MODES } = require('../../modules/automod/definitions');
const { ok, COLORS } = require('../../core/embeds');
const { shift, extractId, truncate } = require('../../core/parse');
const { UserError } = require('../../core/commandHandler');

const ALIAS = { emoji: 'emojionly', emojis: 'emojionly', media: 'mediaonly', images: 'mediaonly', imageonly: 'mediaonly', text: 'textonly', links: 'linksonly', nolink: 'nolinks', noinvite: 'noinvites', nomention: 'nomentions', nocap: 'nocaps', min: 'minlength', max: 'maxlength', lines: 'maxlines', maxline: 'maxlines', linelimit: 'maxlines', block: 'blockregex' };
const modeNames = Object.keys(MODES);
const modeHelp = () => modeNames.map((m) => `• \`${m}\` — ${MODES[m].desc}`).join('\n');

function channelFrom(ctx, tok) {
  const ch = ctx.guild.channels.cache.get(extractId(tok));
  if (!ch) throw new UserError(`Mention a channel or category. Usage: \`${ctx.prefix}channelrule set #channel <mode> [value]\``);
  return ch;
}

module.exports = {
  name: 'channelrule', aliases: ['cr', 'channelmode', 'chanrule'], level: 'admin', usage: 'channelrule <set|remove|list|clear|modes> …',
  description: 'Per-channel content rules, e.g. an emoji-only trading channel. Messages that break a rule are deleted instantly.',
  async run(ctx) {
    const [sub = 'list', rest] = shift(ctx.args);
    const gid = ctx.guild.id;
    switch (sub.toLowerCase()) {
      case 'modes':
        return ctx.reply({ embeds: [new EmbedBuilder().setColor(COLORS.info).setTitle('Channel rule modes').setDescription(modeHelp()).setFooter({ text: `${ctx.prefix}channelrule set #channel emojionly` })] });
      case 'list': {
        const [tok] = shift(rest);
        const ch = tok ? channelFrom(ctx, tok) : null;
        const rows = config.listChannelRules(gid, ch?.id);
        if (!rows.length) return ctx.reply(ch ? `No rules on ${ch}.` : `No channel rules yet. Try \`${ctx.prefix}channelrule set #channel emojionly\`.`);
        const byCh = {};
        for (const r of rows) (byCh[r.channel_id] ||= []).push(`\`${r.mode}\`${r.value ? ` = ${truncate(r.value, 60)}` : ''}`);
        return ctx.reply({ embeds: [new EmbedBuilder().setColor(COLORS.info).setTitle('Channel rules').setDescription(Object.entries(byCh).map(([id, m]) => `<#${id}> — ${m.join(', ')}`).join('\n'))] });
      }
      case 'set': case 'add': {
        const [tok, r2] = shift(rest);
        const [m, value] = shift(r2);
        const ch = channelFrom(ctx, tok);
        const mode = ALIAS[(m || '').toLowerCase()] || (m || '').toLowerCase();
        const def = MODES[mode];
        if (!def) throw new UserError(`Unknown mode. Modes:\n${modeHelp()}`);
        let v = null;
        if (def.value === 'int') {
          v = parseInt(value, 10);
          if (Number.isNaN(v) || v < 1 || v > 4000) throw new UserError(`\`${mode}\` needs a number of characters (1–4000).`);
          v = String(v);
        } else if (def.value === 'text') {
          if (!value || value.length > 100) throw new UserError(`\`${mode}\` needs some text (up to 100 characters).`);
          v = value;
        } else if (def.value === 'regex') {
          if (!value || !config.safeRegex(value)) throw new UserError('That regex is invalid or too complex (max 200 chars, no nested repetition).');
          v = value;
        } else if (def.value === 'action') {
          if (!['delete', 'warn', 'mute'].includes((value || '').toLowerCase())) throw new UserError('Action must be `delete`, `warn` or `mute`.');
          v = value.toLowerCase();
        }
        config.setChannelRule(gid, ch.id, mode, v);
        const canDelete = ch.permissionsFor?.(ctx.guild.members.me)?.has('ManageMessages');
        return ctx.reply(ok(`Rule \`${mode}\`${v ? ` (${truncate(v, 60)})` : ''} set on ${ch.name}.`) + (canDelete === false ? `\n⚠️ I don't have **Manage Messages** in ${ch}, so I can't delete violating messages there yet.` : '') + (config.get(gid).staffExempt ? `\nℹ️ Staff are exempt by default (\`${ctx.prefix}automod staff off\` to filter them too).` : ''));
      }
      case 'remove': case 'delete': {
        const [tok, m] = shift(rest);
        const ch = channelFrom(ctx, tok);
        const mode = m ? ALIAS[m.toLowerCase()] || m.toLowerCase() : null;
        const n = config.removeChannelRule(gid, ch.id, mode);
        return ctx.reply(n ? ok(`Removed ${mode ? `\`${mode}\`` : 'all rules'} from ${ch.name}.`) : 'Nothing to remove.');
      }
      case 'clear': {
        const ch = channelFrom(ctx, shift(rest)[0]);
        return ctx.reply(ok(`Removed ${config.removeChannelRule(gid, ch.id)} rule(s) from ${ch.name}.`));
      }
      default:
        throw new UserError(`Usage: \`${ctx.prefix}channelrule <set|remove|list|clear|modes>\` — e.g. \`${ctx.prefix}channelrule set #trading emojionly\``);
    }
  }
};

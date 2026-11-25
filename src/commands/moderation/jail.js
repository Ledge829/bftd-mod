'use strict';

const jail = require('../../modules/jail');
const { pick } = require('../../core/target');
const { ok } = require('../../core/embeds');
const { parseDuration, formatDuration, shift } = require('../../core/parse');
const { UserError } = require('../../core/commandHandler');

module.exports = [
  {
    name: 'jail', level: 'mod', usage: 'jail <user> [duration] [reason]',
    description: 'Strip a member\'s roles and confine them to the jail channel. Roles are restored on unjail.',
    async run(ctx) {
      const { member, user, rest } = await pick(ctx, { needMember: true });
      const [first, after] = shift(rest);
      const ms = parseDuration(first);
      const c = await jail.jail(ctx.guild, member, ctx.author, ms ? after : rest, ms);
      await ctx.reply(ok(`${user.tag ?? user.username} was jailed${ms ? ` for ${formatDuration(ms)}` : ''}. (Case #${c.case_number})`));
    }
  },
  {
    name: 'unjail', aliases: ['release'], level: 'mod', usage: 'unjail <user> [reason]',
    description: 'Release a member from jail and restore their roles.',
    async run(ctx) {
      const { user, rest } = await pick(ctx, { allowSelf: true });
      const c = await jail.unjail(ctx.guild, user.id, ctx.author, rest, user);
      await ctx.reply(ok(`${user.tag ?? user.username} was released from jail. (Case #${c.case_number})`));
    }
  },
  {
    name: 'jailed', level: 'mod', usage: 'jailed',
    description: 'List currently jailed members.',
    async run(ctx) {
      const rows = jail.listJailed(ctx.guild.id);
      await ctx.reply(rows.length ? `**Jailed (${rows.length}):**\n` + rows.slice(0, 25).map((r) => `• <@${r.user_id}> — by <@${r.jailed_by}> <t:${Math.floor(r.jailed_at / 1000)}:R>${r.expires_at ? `, releases <t:${Math.floor(r.expires_at / 1000)}:R>` : ''}`).join('\n') : 'Nobody is jailed.');
    }
  },
  {
    name: 'jailsetup', level: 'admin', usage: 'jailsetup',
    description: 'Create the Jailed role and #jail channel, and hide all other channels from jailed members.',
    async run(ctx) {
      const note = await ctx.channel.send('⏳ Setting up jail (this edits every channel\'s permissions, give it a minute)…');
      const r = await jail.setup(ctx.guild);
      note.delete().catch(() => {});
      await ctx.reply(ok(`Jail ready: role ${r.role.name}, channel #${r.channel.name}. Hid ${r.done} channels${r.failed ? ` (${r.failed} failed — check my permissions there)` : ''}. New channels are hidden automatically. Keep my role above Jailed.`));
    }
  }
];

'use strict';

const counter = require('../../modules/messageCounter');
const { ok } = require('../../core/embeds');
const { shift, formatDuration } = require('../../core/parse');
const { UserError } = require('../../core/commandHandler');
const { EmbedBuilder } = require('discord.js');
const { COLORS } = require('../../core/embeds');

const n = (v) => Number(v || 0).toLocaleString('en-US');

module.exports = {
  name: 'msgbackfill', aliases: ['backfill', 'importmessages'], level: 'admin', usage: 'msgbackfill <start|pause|status>',
  description: 'Import message history from before the counter existed, so ?messages includes old messages. Runs in the background and survives restarts.',
  async run(ctx) {
    const [sub = 'status'] = shift(ctx.args);
    const gid = ctx.guild.id;
    switch (sub.toLowerCase()) {
      case 'start': case 'resume': {
        if (!(await counter.startBackfill(ctx.client, gid))) throw new UserError('An import is already running. Check `' + ctx.prefix + 'msgbackfill status`.');
        return ctx.reply(ok('History import started. It runs in the background and picks up where it left off if the bot restarts. Check progress with `' + ctx.prefix + 'msgbackfill status`.'));
      }
      case 'pause': case 'stop':
        return ctx.reply(counter.pauseBackfill() ? ok('Pausing after the current batches. Run `start` again to resume where it stopped.') : 'No import is running.');
      case 'status': {
        const s = counter.backfillStatus(gid);
        const j = s.job;
        const pct = s.total ? Math.round(((s.done || 0) / s.total) * 100) : 0;
        const e = new EmbedBuilder().setColor(COLORS.info).setTitle('Message history import')
          .addFields(
            { name: 'State', value: j.running && !j.paused ? `Running — ${j.phase}` : j.paused ? 'Paused' : s.completedAt ? 'Complete' : 'Not started', inline: true },
            { name: 'Channels', value: `${n(s.done)}/${n(s.total)} done (${pct}%)${s.skipped ? ` • ${n(s.skipped)} skipped (no access)` : ''}`, inline: true },
            { name: 'Old messages counted', value: n(s.counted), inline: true },
            { name: 'Speed', value: j.running ? `${n(s.perMin)} messages/min` : '—', inline: true },
            { name: 'Running for', value: j.running ? formatDuration(Date.now() - j.startedAt) : '—', inline: true }
          )
          .setFooter({ text: 'Live counting and downtime catch-up are always on, independent of this import.' });
        return ctx.reply({ embeds: [e] });
      }
      default:
        throw new UserError(`Usage: \`${ctx.prefix}msgbackfill <start|pause|status>\``);
    }
  }
};

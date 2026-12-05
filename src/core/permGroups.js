'use strict';

/**
 * Permission groups for staff ranks. A rank can be granted a whole group (e.g. `bans`),
 * a single command (e.g. `purge`), or everything (`*`). Commands not listed here that are
 * staff-only are only reachable with `*` or by naming the command directly.
 */
const GROUPS = {
  warns: { desc: 'Warn users and keep notes', commands: ['warn', 'note', 'warnings', 'notes'] },
  mutes: { desc: 'Mute / unmute (timeouts)', commands: ['mute', 'unmute'] },
  kicks: { desc: 'Kick and softban', commands: ['kick', 'softban'] },
  bans: { desc: 'Ban, tempban, unban, massban', commands: ['ban', 'tempban', 'unban', 'massban'] },
  jail: { desc: 'Jail and release members', commands: ['jail', 'unjail', 'jailed'] },
  cases: { desc: 'View cases, history and mod stats; edit reasons', commands: ['cases', 'case', 'warnings', 'notes', 'modstats', 'reason'] },
  delcases: { desc: 'Delete cases / clear warnings', commands: ['delcase', 'clearwarnings'] },
  channels: { desc: 'Purge, slowmode, lock/unlock', commands: ['purge', 'slowmode', 'lock', 'unlock'] },
  members: { desc: 'Change nicknames and toggle roles', commands: ['nick', 'role'] },
  embeds: { desc: 'Send as the bot: say, embeds, webhooks', commands: ['say', 'embed', 'embedjson', 'webhook', 'embedsave', 'embedpost', 'embedlist', 'embeddelete', 'editembed'] },
  automod: { desc: 'Configure automod, channel rules, banned words, warn thresholds', commands: ['automod', 'automodexempt', 'badwords', 'automodlist', 'warnthreshold', 'channelrule', 'automsg'] },
  config: { desc: 'Bot settings: logs, mod log, prefix, jail setup', commands: ['prefix', 'logs', 'settings', 'modlog', 'modrole', 'adminrole', 'jailsetup', 'msgbackfill'] }
};

const PRESETS = {
  trial: ['warns', 'mutes', 'cases'],
  mod: ['warns', 'mutes', 'cases', 'kicks', 'jail', 'channels', 'members'],
  senior: ['warns', 'mutes', 'cases', 'kicks', 'jail', 'channels', 'members', 'bans', 'delcases', 'embeds'],
  head: ['warns', 'mutes', 'cases', 'kicks', 'jail', 'channels', 'members', 'bans', 'delcases', 'embeds', 'automod', 'config']
};

const byCommand = new Map(); // command name -> [group names]
for (const [g, def] of Object.entries(GROUPS)) for (const c of def.commands) (byCommand.get(c) || byCommand.set(c, []).get(c)).push(g);

module.exports = { GROUPS, PRESETS, groupsOf: (cmd) => byCommand.get(cmd) || [] };

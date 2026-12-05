'use strict';

/**
 * Slash definitions for every prefix command. `build(values)` turns slash options back into the
 * argument string the prefix command already parses, so each command's logic exists exactly once.
 * Option types: user, string, int, channel, role, bool, number. `choices` for fixed lists.
 */
const T = { string: 3, int: 4, bool: 5, user: 6, channel: 7, role: 8, number: 10 };
const o = (type, name, description, extra = {}) => ({ type, name, description, ...extra });
const user = (d = 'The user', req = true) => o('user', 'user', d, { required: req });
const reason = (req = false) => o('string', 'reason', 'Reason', { required: req });
const channelOpt = (d = 'Channel (default: this one)') => o('channel', 'channel', d);
const dur = (name = 'duration', d = 'Duration, e.g. 30m, 12h, 7d', req = false) => o('string', name, d, { required: req });

const mention = { user: (id) => `<@${id}>`, channel: (id) => `<#${id}>`, role: (id) => `<@&${id}>` };
const m = (v, k) => (v[k] === undefined ? '' : v[k]);
const join = (...parts) => parts.filter((p) => p !== '' && p !== undefined && p !== null).join(' ');

const LOG_CATS = ['moderation', 'message', 'member', 'channel', 'role', 'server', 'voice', 'invite', 'command', 'automod', 'all'].map((c) => ({ name: c, value: c }));

module.exports = {
  ban: { options: [user(), o('int', 'delete_days', 'Days of messages to delete (0-7, default 1)', { min: 0, max: 7 }), reason()], build: (v) => join(v.user, v.delete_days !== undefined && `-d ${v.delete_days}`, v.reason) },
  tempban: { options: [user(), dur('duration', 'How long, e.g. 1d, 12h, 2w', true), o('int', 'delete_days', 'Days of messages to delete (0-7)', { min: 0, max: 7 }), reason()], build: (v) => join(v.user, v.duration, v.delete_days !== undefined && `-d ${v.delete_days}`, v.reason) },
  unban: { options: [o('user', 'user', 'The banned user', { required: true }), reason()], build: (v) => join(v.user, v.reason) },
  kick: { options: [user(), reason()], build: (v) => join(v.user, v.reason) },
  softban: { options: [user(), reason()], build: (v) => join(v.user, v.reason) },
  mute: { options: [user(), dur('duration', 'Duration (default 1h, max 28d)'), reason()], build: (v) => join(v.user, v.duration, v.reason) },
  unmute: { options: [user(), reason()], build: (v) => join(v.user, v.reason) },
  warn: { options: [user(), reason(true)], build: (v) => join(v.user, v.reason) },
  note: { options: [user(), o('string', 'text', 'Note text', { required: true })], build: (v) => join(v.user, v.text) },
  jail: { options: [user(), dur(), reason()], build: (v) => join(v.user, v.duration, v.reason) },
  unjail: { options: [user(), reason()], build: (v) => join(v.user, v.reason) },
  jailed: { options: [] },
  jailsetup: { options: [] },
  massban: { options: [o('string', 'ids', 'User IDs separated by spaces', { required: true }), reason()], build: (v) => (v.reason ? `${v.ids} -- ${v.reason}` : v.ids) },

  cases: { options: [user('User (default: you)', false), o('int', 'page', 'Page', { min: 1 })], build: (v) => join(v.user, v.page) },
  warnings: { options: [user('User (default: you)', false), o('int', 'page', 'Page', { min: 1 })], build: (v) => join(v.user, v.page) },
  notes: { options: [user('User (default: you)', false), o('int', 'page', 'Page', { min: 1 })], build: (v) => join(v.user, v.page) },
  modstats: { options: [user('Moderator (default: you)', false), o('string', 'top', 'Or show the leaderboard for a period', { choices: [{ name: 'top - past week', value: 'week' }, { name: 'top - past month', value: 'month' }, { name: 'top - all time', value: 'all' }] })], build: (v) => (v.top ? `top ${v.top}` : m(v, 'user')) },
  modcases: { options: [user('Moderator (default: you)', false), o('int', 'page', 'Page', { min: 1 })], build: (v) => join(v.user, v.page) },
  messages: { options: [user('User (default: you)', false)], build: (v) => m(v, 'user') },
  msgtop: { options: [o('string', 'period', 'Time period', { choices: ['today', 'week', 'month', 'all'].map((c) => ({ name: c, value: c })) })], build: (v) => m(v, 'period') },
  msgbackfill: { ephemeral: true, subs: [
    { name: 'start', description: 'Import old message history (runs in the background)', options: [] },
    { name: 'pause', description: 'Pause the import', options: [] },
    { name: 'status', description: 'Show import progress', options: [] }] },
  case: { options: [o('int', 'number', 'Case number', { required: true, min: 1 })], build: (v) => String(v.number) },
  reason: { options: [o('int', 'number', 'Case number', { required: true, min: 1 }), o('string', 'reason', 'New reason', { required: true })], build: (v) => join(v.number, v.reason) },
  delcase: { options: [o('int', 'number', 'Case number', { required: true, min: 1 })], build: (v) => String(v.number) },
  clearwarnings: { options: [user()], build: (v) => v.user },
  modlog: { options: [channelOpt('Channel for moderation cases'), o('bool', 'disable', 'Turn the moderation log off')], build: (v) => (v.disable ? 'off' : m(v, 'channel')) },

  purge: { options: [o('int', 'amount', 'How many messages (1-1000)', { required: true, min: 1, max: 1000 }), o('user', 'user', 'Only this user\'s messages'), o('string', 'filter', 'Only this kind of message', { choices: [{ name: 'bots', value: 'bots' }, { name: 'links', value: 'links' }, { name: 'attachments', value: 'attachments' }] }), o('string', 'contains', 'Only messages containing this text')],
    build: (v) => join(v.amount, v.user || (v.contains ? `contains ${v.contains}` : v.filter)) },
  slowmode: { options: [dur('duration', '10s, 5m, 1h or off (max 6h)', true), channelOpt()], build: (v) => join(v.channel, v.duration) },
  lock: { options: [channelOpt(), dur(), reason()], build: (v) => join(v.channel, v.duration, v.reason) },
  unlock: { options: [channelOpt()], build: (v) => m(v, 'channel') },
  nick: { options: [user('Member'), o('string', 'nickname', 'New nickname (blank or "reset" to clear)')], build: (v) => join(v.user, v.nickname) },
  role: { options: [user('Member'), o('role', 'role', 'Role to toggle', { required: true })], build: (v) => join(v.user, v.role) },

  say: { ephemeral: true, options: [o('string', 'message', 'What to say', { required: true }), channelOpt()], build: (v) => join(v.channel, v.message) },
  embed: { ephemeral: true, options: [channelOpt('Where to post the embed')], build: (v) => m(v, 'channel') },
  embedjson: { ephemeral: true, options: [o('string', 'json', 'Embed JSON (Discohook works)', { required: true }), channelOpt()], build: (v) => join(v.channel, v.json) },
  webhook: { ephemeral: true, options: [o('string', 'message', 'Message text'), o('string', 'username', 'Name to send as'), o('string', 'avatar', 'Avatar URL'), o('string', 'json', 'Or paste Discohook JSON instead'), channelOpt()],
    build: (v) => (v.json ? join(v.channel, v.json) : join(v.channel, join(v.username && `name=${v.username}`, v.avatar && `avatar=${v.avatar}`), `| ${v.message || ''}`)) },
  embedsave: { ephemeral: true, options: [o('string', 'name', 'Template name', { required: true }), o('string', 'json', 'Embed JSON', { required: true })], build: (v) => join(v.name, v.json) },
  embedpost: { ephemeral: true, options: [o('string', 'name', 'Template name', { required: true }), channelOpt()], build: (v) => join(v.name, v.channel) },
  embedlist: { ephemeral: true, options: [] },
  embeddelete: { ephemeral: true, options: [o('string', 'name', 'Template name', { required: true })], build: (v) => v.name },
  editembed: { ephemeral: true, options: [o('string', 'link', 'Link to the bot\'s message', { required: true }), o('string', 'content', 'New text or JSON', { required: true })], build: (v) => join(v.link, v.content) },

  prefix: { ephemeral: true, options: [o('string', 'new_prefix', 'New prefix (leave blank to view)')], build: (v) => m(v, 'new_prefix') },
  modrole: { ephemeral: true, subs: [
    { name: 'add', description: 'Add a moderator role', options: [o('role', 'role', 'Role', { required: true })] },
    { name: 'remove', description: 'Remove a moderator role', options: [o('role', 'role', 'Role', { required: true })] },
    { name: 'list', description: 'List moderator roles', options: [] }] },
  adminrole: { ephemeral: true, subs: [
    { name: 'add', description: 'Add an admin role', options: [o('role', 'role', 'Role', { required: true })] },
    { name: 'remove', description: 'Remove an admin role', options: [o('role', 'role', 'Role', { required: true })] },
    { name: 'list', description: 'List admin roles', options: [] }] },
  logs: { ephemeral: true, subs: [
    { name: 'list', description: 'Show logging setup', options: [] },
    { name: 'set', description: 'Send a log category to a channel', options: [o('string', 'category', 'Log category', { required: true, choices: LOG_CATS }), o('channel', 'channel', 'Channel', { required: true })] },
    { name: 'on', description: 'Turn a category on', options: [o('string', 'category', 'Log category', { required: true, choices: LOG_CATS })] },
    { name: 'off', description: 'Turn a category off', options: [o('string', 'category', 'Log category', { required: true, choices: LOG_CATS })] },
    { name: 'remove', description: 'Remove a category\'s channel', options: [o('string', 'category', 'Log category', { required: true, choices: LOG_CATS })] },
    { name: 'ignore', description: 'Toggle ignoring a channel or user in logs', options: [o('channel', 'channel', 'Channel to ignore'), o('user', 'user', 'User to ignore')] }] },
  settings: { ephemeral: true, subs: [
    { name: 'view', description: 'Show settings', options: [] },
    { name: 'dm', description: 'DM users when they are punished', options: [o('string', 'state', 'on or off', { required: true, choices: [{ name: 'on', value: 'on' }, { name: 'off', value: 'off' }] })] },
    { name: 'defaultmute', description: 'Default mute length', options: [dur('duration', 'e.g. 1h, 1d (max 28d)', true)] }] },

  afk: { options: [o('string', 'reason', 'Why you are AFK')], build: (v) => m(v, 'reason') },
  help: { ephemeral: true, options: [o('string', 'command', 'Command name')], build: (v) => m(v, 'command') },
  ping: { options: [] },
  userinfo: { options: [user('User (default: you)', false)], build: (v) => m(v, 'user') },
  avatar: { options: [user('User (default: you)', false)], build: (v) => m(v, 'user') },
  serverinfo: { options: [] },
  roleinfo: { options: [o('role', 'role', 'Role', { required: true })], build: (v) => v.role },
  botinfo: { options: [] },

  T, mention
};

const RULE_CH = ['spam', 'duplicates', 'mentions', 'invites', 'links', 'words', 'caps', 'emoji', 'zalgo', 'newlines', 'repeat'].map((c) => ({ name: c, value: c }));
const ruleOpt = (all = false) => o('string', 'rule', 'Automod rule', { required: true, choices: all ? [...RULE_CH, { name: 'all', value: 'all' }] : RULE_CH });
const ACT_CH = ['delete', 'warn', 'mute', 'kick', 'ban'].map((c) => ({ name: c, value: c }));
const MODE_CH = ['emojionly', 'mediaonly', 'textonly', 'nolinks', 'linksonly', 'noinvites', 'nomentions', 'noemoji', 'nocaps', 'minlength', 'maxlength', 'maxlines', 'contains', 'notcontains', 'regex', 'blockregex', 'action'].map((c) => ({ name: c, value: c }));
const KIND_CH = [{ name: 'linkallow (allowed domain)', value: 'linkallow' }, { name: 'linkblock (blocked domain)', value: 'linkblock' }, { name: 'inviteallow (allowed invite code)', value: 'inviteallow' }];

Object.assign(module.exports, {
  automod: { ephemeral: true, subs: [
    { name: 'status', description: 'Show all automod rules', options: [] },
    { name: 'enable', description: 'Turn a rule on', options: [ruleOpt(true)] },
    { name: 'disable', description: 'Turn a rule off', options: [ruleOpt(true)] },
    { name: 'action', description: 'Set what happens when a rule triggers', options: [ruleOpt(), o('string', 'action', 'Punishment (message is always deleted)', { required: true, choices: ACT_CH }), dur('duration', 'Mute length, e.g. 10m')] },
    { name: 'set', description: 'Tune a rule threshold', options: [ruleOpt(), o('string', 'setting', 'Setting name, e.g. max, seconds, percent, mode', { required: true }), o('string', 'value', 'New value', { required: true })] },
    { name: 'staff', description: 'Exempt staff from automod and channel rules?', options: [o('string', 'state', 'on = staff exempt, off = everyone filtered', { required: true, choices: [{ name: 'on', value: 'on' }, { name: 'off', value: 'off' }] })] },
    { name: 'preset', description: 'Apply a ready-made rule set', options: [o('string', 'name', 'Preset', { required: true, choices: [{ name: 'basic', value: 'basic' }, { name: 'strict', value: 'strict' }] })] },
    { name: 'reset', description: 'Reset a rule to defaults', options: [ruleOpt()] }] },
  automodexempt: { ephemeral: true, subs: [
    { name: 'add', description: 'Exempt a role or channel', options: [o('role', 'role', 'Role (exempt from automod and channel rules)'), o('channel', 'channel', 'Channel (exempt from automod rules)')] },
    { name: 'remove', description: 'Remove an exemption', options: [o('role', 'role', 'Role'), o('channel', 'channel', 'Channel')] },
    { name: 'list', description: 'List exemptions', options: [] }] },
  badwords: { ephemeral: true, subs: [
    { name: 'add', description: 'Add banned words (comma separated)', options: [o('string', 'words', 'word1, word2 (prefix ~ to match inside words)', { required: true })] },
    { name: 'remove', description: 'Remove banned words', options: [o('string', 'words', 'word1, word2', { required: true })] },
    { name: 'list', description: 'Show banned words', options: [] },
    { name: 'clear', description: 'Delete the whole list', options: [] }] },
  automodlist: { ephemeral: true, subs: [
    { name: 'add', description: 'Add an allowed/blocked domain or allowed invite', options: [o('string', 'kind', 'What to add', { required: true, choices: KIND_CH }), o('string', 'value', 'Domain or invite code', { required: true })] },
    { name: 'remove', description: 'Remove an entry', options: [o('string', 'kind', 'What to remove', { required: true, choices: KIND_CH }), o('string', 'value', 'Domain or invite code', { required: true })] },
    { name: 'list', description: 'Show the lists', options: [] }] },
  warnthreshold: { ephemeral: true, subs: [
    { name: 'set', description: 'Punish at N warnings', options: [o('int', 'count', 'Warning count', { required: true, min: 1, max: 50 }), o('string', 'action', 'Action', { required: true, choices: [{ name: 'mute', value: 'mute' }, { name: 'kick', value: 'kick' }, { name: 'ban', value: 'ban' }] }), dur('duration', 'Mute length, e.g. 1h')] },
    { name: 'remove', description: 'Remove a threshold', options: [o('int', 'count', 'Warning count', { required: true, min: 1, max: 50 })] },
    { name: 'list', description: 'List thresholds', options: [] }] },
  channelrule: { ephemeral: true, subs: [
    { name: 'set', description: 'Add a content rule to a channel (e.g. emojionly)', options: [o('channel', 'channel', 'Channel or category', { required: true }), o('string', 'mode', 'Rule', { required: true, choices: MODE_CH }), o('string', 'value', 'Value for minlength/maxlength/contains/regex/action')] },
    { name: 'remove', description: 'Remove one rule (or all) from a channel', options: [o('channel', 'channel', 'Channel or category', { required: true }), o('string', 'mode', 'Rule (blank = all)', { choices: MODE_CH })] },
    { name: 'list', description: 'List channel rules', options: [o('channel', 'channel', 'Only this channel')] },
    { name: 'clear', description: 'Remove every rule from a channel', options: [o('channel', 'channel', 'Channel or category', { required: true })] },
    { name: 'modes', description: 'Explain every mode', options: [] }] }
});

{
  const SCOPE_CH = ['default', 'channelrules', 'spam', 'duplicates', 'mentions', 'invites', 'links', 'words', 'caps', 'emoji', 'zalgo', 'newlines', 'repeat'].map((c) => ({ name: c, value: c }));
  const kind = () => o('string', 'type', 'Which message', { required: true, choices: [{ name: 'notice (in the channel)', value: 'notice' }, { name: 'dm (private message)', value: 'dm' }] });
  const scope = () => o('string', 'scope', 'Applies to (default: everything)', { choices: SCOPE_CH });
  const chScope = () => o('channel', 'channel', 'Only this channel (can combine with mode)');
  const modeScope = () => o('string', 'mode', 'Only this channel rule (e.g. emojionly, maxlines)', { choices: ['emojionly', 'mediaonly', 'textonly', 'nolinks', 'linksonly', 'noinvites', 'nomentions', 'noemoji', 'nocaps', 'minlength', 'maxlength', 'maxlines', 'contains', 'notcontains', 'regex', 'blockregex'].map((c) => ({ name: c, value: c })) });
  const PERM_HELP = 'Groups/commands, e.g. warns mutes bans purge (or all)';
  Object.assign(module.exports, {
    ranks: { ephemeral: true, subs: [
      { name: 'list', description: 'Show all ranks', options: [] },
      { name: 'perms', description: 'Show permission groups', options: [] },
      { name: 'create', description: 'Create a rank (one word, e.g. trialmod)', options: [o('string', 'name', 'Rank name', { required: true })] },
      { name: 'delete', description: 'Delete a rank', options: [o('string', 'rank', 'Rank name', { required: true })] },
      { name: 'addrole', description: 'Attach a Discord role to a rank', options: [o('string', 'rank', 'Rank name', { required: true }), o('role', 'role', 'Discord role', { required: true })] },
      { name: 'removerole', description: 'Detach a Discord role from a rank', options: [o('string', 'rank', 'Rank name', { required: true }), o('role', 'role', 'Discord role', { required: true })] },
      { name: 'grant', description: 'Give a rank permissions', options: [o('string', 'rank', 'Rank name', { required: true }), o('string', 'permissions', PERM_HELP, { required: true })] },
      { name: 'revoke', description: 'Take permissions away from a rank', options: [o('string', 'rank', 'Rank name', { required: true }), o('string', 'permissions', PERM_HELP, { required: true })] },
      { name: 'preset', description: 'Give a rank a ready-made permission set', options: [o('string', 'rank', 'Rank name', { required: true }), o('string', 'preset', 'Preset', { required: true, choices: ['trial', 'mod', 'senior', 'head'].map((c) => ({ name: c, value: c })) })] },
      { name: 'mode', description: 'legacy = ranks + old mod roles, ranks = ranks only', options: [o('string', 'mode', 'Mode', { required: true, choices: [{ name: 'legacy', value: 'legacy' }, { name: 'ranks', value: 'ranks' }] })] }] },
    automsg: { ephemeral: true, subs: [
      { name: 'show', description: 'Show customised messages and placeholders', options: [] },
      { name: 'set', description: 'Change a notice or DM', options: [kind(), scope(), chScope(), modeScope(), o('string', 'text', 'Message text ({user} {why} {outcome} {message}… use \\n for new lines)', { required: true })] },
      { name: 'off', description: 'Turn a notice or DM off', options: [kind(), scope(), chScope(), modeScope()] },
      { name: 'reset', description: 'Go back to the default', options: [kind(), scope(), chScope(), modeScope()] },
      { name: 'preview', description: 'See how a notice or DM looks', options: [kind(), scope(), chScope(), modeScope(), o('string', 'action', 'Pretend the action was…', { choices: ['delete', 'warn', 'mute', 'kick', 'ban'].map((c) => ({ name: c, value: c })) })] },
      { name: 'time', description: 'How long channel notices stay (seconds)', options: [o('int', 'seconds', 'Seconds (1-60)', { required: true, min: 1, max: 60 })] }] }
  });
}

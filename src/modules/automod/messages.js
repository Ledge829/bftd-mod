'use strict';

const { formatDuration, truncate } = require('../../core/parse');

/** Built-in defaults. {placeholders} are filled in at send time; admins can override any of them per guild/rule/channel. */
const DEFAULTS = {
  notice: '🚫 {user}, your message was removed — {why}.{outcome}',
  dm: 'Hey {username}, your message in {channel} was removed because **{why}**.\n{outcome}\n\n> {message}\n\nIf you think this was a mistake, please contact the server staff.'
};

const PLACEHOLDERS = {
  user: 'mention of the person',
  username: 'their name (no ping)',
  server: 'server name',
  channel: 'the channel',
  message: 'what they wrote (shortened)',
  rule: 'rule that triggered (e.g. Emoji spam, or Channel rule: emojionly)',
  why: 'plain-English reason (e.g. this channel only allows emojis)',
  trigger: 'technical detail (e.g. 8 emojis)',
  action: 'warn / mute / kick / ban / delete',
  outcome: 'sentence describing what happened to them (empty if only deleted, in channel notices)',
  duration: 'mute length, if any',
  limit: 'the limit set on the channel rule (e.g. max lines)'
};

const TITLES = {
  delete: (s) => `Message removed in ${s}`,
  warn: (s) => `Warning from ${s}`,
  mute: (s) => `You were muted in ${s}`,
  kick: (s) => `You were kicked from ${s}`,
  ban: (s) => `You were banned from ${s}`
};

const PAST = { warn: 'warned', mute: 'muted', kick: 'kicked', ban: 'banned' };

function outcomeText(kind, action, durationMs) {
  if (action === 'delete') return kind === 'dm' ? 'No further action was taken.' : '';
  const dur = action === 'mute' ? ` for ${formatDuration(durationMs)}` : '';
  if (kind === 'dm') return `You have also been **${PAST[action]}${dur}**.`;
  return ` You have been ${PAST[action]}${dur}.`;
}

const flat = (s, n) => truncate((s || '*no text*').replace(/\s+/g, ' ').replace(/@/g, '@​'), n);

function buildVars({ kind, message, hit, label, action }) {
  return {
    user: `<@${message.author.id}>`,
    username: message.author.username || message.author.tag,
    server: message.guild.name,
    channel: `<#${message.channelId}>`,
    message: flat(message.content, 300),
    rule: label,
    why: (hit.why || '').replace('{limit}', hit.limit ?? ''),
    trigger: hit.reason,
    action,
    outcome: outcomeText(kind, action, hit.duration),
    duration: action === 'mute' ? formatDuration(hit.duration) : '',
    limit: hit.limit ?? ''
  };
}

const render = (template, vars) => template.replace(/\\n/g, '\n').replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m)).trim();

/** Most specific wins: channel+mode → channel → mode (any channel) → "channelrules" / rule name → default → built-in. null = switched off. */
function resolve(cfg, kind, hit) {
  const scopes = [];
  if (hit.kind === 'channel') {
    for (const id of new Set([hit.channelId, hit.scope].filter(Boolean))) scopes.push(`ch:${id}:${hit.rule}`);
    for (const id of new Set([hit.channelId, hit.scope].filter(Boolean))) scopes.push(`ch:${id}`);
    scopes.push(`mode:${hit.rule}`, 'channelrules', 'default');
  } else scopes.push(hit.rule, 'default');
  for (const s of scopes) {
    const t = cfg.messages.get(`${s}|${kind}`);
    if (t === '__off__') return null;
    if (t) return t;
  }
  return DEFAULTS[kind];
}

module.exports = { DEFAULTS, PLACEHOLDERS, TITLES, buildVars, render, resolve };

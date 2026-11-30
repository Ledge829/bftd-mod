'use strict';

const { run, get, all, tx } = require('../../db/database');
const settings = require('../../core/settings');
const { RULES, MODES } = require('./definitions');
const { normWord } = require('./normalize');

const cache = new Map();

function load(guildId) {
  const rules = {};
  for (const [name, def] of Object.entries(RULES)) rules[name] = { enabled: false, action: def.action, duration: def.duration, p: { ...def.defaults } };
  for (const r of all('SELECT * FROM automod_rules WHERE guild_id = ?', guildId)) {
    const t = rules[r.rule];
    if (!t) continue;
    t.enabled = Boolean(r.enabled);
    if (r.action) t.action = r.action;
    if (r.duration_ms) t.duration = r.duration_ms;
    if (r.config) Object.assign(t.p, JSON.parse(r.config));
  }
  const lists = { word: [], linkallow: [], linkblock: [], inviteallow: [] };
  for (const l of all('SELECT kind, value FROM automod_lists WHERE guild_id = ?', guildId)) lists[l.kind]?.push(l.value);

  // compiled word matcher
  const exact = new Set();
  const phrases = [];
  const subs = [];
  for (const w of lists.word) {
    if (w.startsWith('~')) subs.push(w.slice(1));
    else if (w.includes(' ')) phrases.push(` ${w} `);
    else exact.add(w);
  }
  const subRe = subs.length ? new RegExp(subs.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')) : null;

  const exemptRoles = new Set();
  const exemptChannels = new Set();
  for (const e of all('SELECT target_id, kind FROM automod_exempt WHERE guild_id = ?', guildId)) (e.kind === 'role' ? exemptRoles : exemptChannels).add(e.target_id);

  const channelRules = new Map();
  for (const c of all('SELECT channel_id, mode, value FROM channel_rules WHERE guild_id = ?', guildId)) {
    let e = channelRules.get(c.channel_id);
    if (!e) channelRules.set(c.channel_id, (e = { modes: {} }));
    if (c.mode === 'action') e.action = c.value;
    else e.modes[c.mode] = MODES[c.mode]?.value === 'regex' ? safeRegex(c.value) : MODES[c.mode]?.value === 'int' ? parseInt(c.value, 10) : c.value;
  }

  const messages = new Map();
  for (const m of all('SELECT scope, kind, template FROM automod_messages WHERE guild_id = ?', guildId)) messages.set(`${m.scope}|${m.kind}`, m.template);
  const noticeSeconds = Math.min(60, Math.max(1, parseInt(messages.get('default|time'), 10) || 5));

  const cfg = {
    guildId, messages, noticeSeconds, rules, words: { exact, phrases, subRe, raw: lists.word },
    linkAllow: new Set(lists.linkallow), linkBlock: new Set(lists.linkblock), inviteAllow: new Set(lists.inviteallow),
    exemptRoles, exemptChannels, channelRules,
    staffExempt: Boolean(settings.getSettings(guildId).automod_staff_exempt)
  };
  cfg.active = channelRules.size > 0 || Object.values(rules).some((r) => r.enabled);
  cache.set(guildId, cfg);
  return cfg;
}

const get_ = (guildId) => cache.get(guildId) || load(guildId);
const invalidate = (guildId) => cache.delete(guildId);

/** Reject obviously catastrophic patterns (nested quantifiers) and anything that won't compile. */
function safeRegex(src) {
  try {
    if (!src || src.length > 200 || /(\([^)]*[+*][^)]*\))[+*{]/.test(src)) return null;
    return new RegExp(src, 'iu');
  } catch {
    return null;
  }
}

// ---- mutations (all validate, persist, then drop the cache) -------------------
function ensureRule(guildId, rule) {
  run('INSERT OR IGNORE INTO automod_rules (guild_id, rule) VALUES (?, ?)', guildId, rule);
}
function setEnabled(guildId, rule, on) {
  ensureRule(guildId, rule);
  run('UPDATE automod_rules SET enabled = ? WHERE guild_id = ? AND rule = ?', on ? 1 : 0, guildId, rule);
  invalidate(guildId);
}
function setAction(guildId, rule, action, durationMs) {
  ensureRule(guildId, rule);
  run('UPDATE automod_rules SET action = ?, duration_ms = COALESCE(?, duration_ms) WHERE guild_id = ? AND rule = ?', action, durationMs ?? null, guildId, rule);
  invalidate(guildId);
}
function setParam(guildId, rule, key, value) {
  ensureRule(guildId, rule);
  const cur = get_(guildId).rules[rule].p;
  run('UPDATE automod_rules SET config = ? WHERE guild_id = ? AND rule = ?', JSON.stringify({ ...cur, [key]: value }), guildId, rule);
  invalidate(guildId);
}
function resetRule(guildId, rule) {
  run('DELETE FROM automod_rules WHERE guild_id = ? AND rule = ?', guildId, rule);
  invalidate(guildId);
}
function addList(guildId, kind, value) {
  const r = run('INSERT OR IGNORE INTO automod_lists (guild_id, kind, value) VALUES (?, ?, ?)', guildId, kind, value);
  invalidate(guildId);
  return r.changes > 0;
}
function removeList(guildId, kind, value) {
  const r = run('DELETE FROM automod_lists WHERE guild_id = ? AND kind = ? AND value = ?', guildId, kind, value);
  invalidate(guildId);
  return r.changes > 0;
}
const clearList = (guildId, kind) => (run('DELETE FROM automod_lists WHERE guild_id = ? AND kind = ?', guildId, kind), invalidate(guildId));
function addWord(guildId, raw) {
  const sub = raw.startsWith('~');
  const n = normWord(sub ? raw.slice(1) : raw);
  if (!n || n.length < 2) return null;
  const stored = sub ? '~' + n.replace(/ /g, '') : n;
  return addList(guildId, 'word', stored) ? stored : false;
}
function setExempt(guildId, targetId, kind, on) {
  if (on) run('INSERT OR REPLACE INTO automod_exempt (guild_id, target_id, kind) VALUES (?, ?, ?)', guildId, targetId, kind);
  else run('DELETE FROM automod_exempt WHERE guild_id = ? AND target_id = ?', guildId, targetId);
  invalidate(guildId);
}
function setStaffExempt(guildId, on) {
  settings.update(guildId, 'automod_staff_exempt', on ? 1 : 0);
  invalidate(guildId);
}
function setChannelRule(guildId, channelId, mode, value) {
  run('INSERT INTO channel_rules (guild_id, channel_id, mode, value) VALUES (?, ?, ?, ?) ON CONFLICT (guild_id, channel_id, mode) DO UPDATE SET value = excluded.value', guildId, channelId, mode, value ?? null);
  invalidate(guildId);
}
function removeChannelRule(guildId, channelId, mode) {
  const r = mode
    ? run('DELETE FROM channel_rules WHERE guild_id = ? AND channel_id = ? AND mode = ?', guildId, channelId, mode)
    : run('DELETE FROM channel_rules WHERE guild_id = ? AND channel_id = ?', guildId, channelId);
  invalidate(guildId);
  return r.changes;
}
const listChannelRules = (guildId, channelId) =>
  channelId ? all('SELECT * FROM channel_rules WHERE guild_id = ? AND channel_id = ? ORDER BY mode', guildId, channelId) : all('SELECT * FROM channel_rules WHERE guild_id = ? ORDER BY channel_id, mode', guildId);

function setMessage(guildId, scope, kind, template) {
  run('INSERT INTO automod_messages (guild_id, scope, kind, template) VALUES (?, ?, ?, ?) ON CONFLICT (guild_id, scope, kind) DO UPDATE SET template = excluded.template', guildId, scope, kind, template);
  invalidate(guildId);
}
function removeMessage(guildId, scope, kind) {
  const r = run('DELETE FROM automod_messages WHERE guild_id = ? AND scope = ? AND kind = ?', guildId, scope, kind);
  invalidate(guildId);
  return r.changes > 0;
}

function applyPreset(guildId, preset) {
  const sets = {
    basic: { spam: 1, duplicates: 1, mentions: 1, invites: 1, zalgo: 1, newlines: 1, repeat: 1 },
    strict: { spam: 1, duplicates: 1, mentions: 1, invites: 1, links: 1, words: 1, caps: 1, emoji: 1, zalgo: 1, newlines: 1, repeat: 1 }
  }[preset];
  tx(() => {
    for (const name of Object.keys(RULES)) setEnabled(guildId, name, Boolean(sets[name]));
  });
}

module.exports = { get: get_, invalidate, setMessage, removeMessage, setEnabled, setAction, setParam, resetRule, addList, removeList, clearList, addWord, setExempt, setStaffExempt, setChannelRule, removeChannelRule, listChannelRules, applyPreset, safeRegex };

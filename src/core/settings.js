'use strict';

const { run, get, all } = require('../db/database');
const config = require('../config');

const LOG_CATEGORIES = ['moderation', 'message', 'member', 'channel', 'role', 'server', 'voice', 'invite', 'command', 'automod'];

const cache = new Map(); // guildId -> row

function ensure(guildId) {
  run('INSERT OR IGNORE INTO guild_settings (guild_id, created_at) VALUES (?, ?)', guildId, Date.now());
}

function getSettings(guildId) {
  let row = cache.get(guildId);
  if (!row) {
    ensure(guildId);
    row = get('SELECT * FROM guild_settings WHERE guild_id = ?', guildId);
    cache.set(guildId, row);
  }
  return row;
}

function update(guildId, column, value) {
  if (!['prefix', 'dm_on_action', 'default_mute_ms', 'jail_role_id', 'jail_channel_id', 'automod_staff_exempt', 'perm_mode'].includes(column)) throw new Error('bad column');
  ensure(guildId);
  run(`UPDATE guild_settings SET ${column} = ? WHERE guild_id = ?`, value, guildId);
  cache.delete(guildId);
}

const getPrefix = (guildId) => getSettings(guildId).prefix || config.defaultPrefix;
const setPrefix = (guildId, prefix) => update(guildId, 'prefix', prefix);

/** Atomic per-guild case numbers. */
function nextCaseNumber(guildId) {
  ensure(guildId);
  const row = get('UPDATE guild_settings SET case_counter = case_counter + 1 WHERE guild_id = ? RETURNING case_counter', guildId);
  cache.delete(guildId);
  return row.case_counter;
}

// ---- staff roles -----------------------------------------------------------
const staffCache = new Map();
function staffRoles(guildId) {
  let v = staffCache.get(guildId);
  if (!v) {
    v = { mod: new Set(), admin: new Set() };
    for (const r of all('SELECT role_id, level FROM staff_roles WHERE guild_id = ?', guildId)) v[r.level].add(r.role_id);
    staffCache.set(guildId, v);
  }
  return v;
}
function addStaffRole(guildId, roleId, level) {
  run('INSERT INTO staff_roles (guild_id, role_id, level) VALUES (?, ?, ?) ON CONFLICT (guild_id, role_id) DO UPDATE SET level = excluded.level', guildId, roleId, level);
  staffCache.delete(guildId);
}
function removeStaffRole(guildId, roleId) {
  run('DELETE FROM staff_roles WHERE guild_id = ? AND role_id = ?', guildId, roleId);
  staffCache.delete(guildId);
}

// ---- log channels ----------------------------------------------------------
const logCache = new Map();
function logChannels(guildId) {
  let v = logCache.get(guildId);
  if (!v) {
    v = new Map();
    for (const r of all('SELECT category, channel_id, enabled FROM log_channels WHERE guild_id = ?', guildId)) v.set(r.category, r);
    logCache.set(guildId, v);
  }
  return v;
}
function setLogChannel(guildId, category, channelId) {
  run('INSERT INTO log_channels (guild_id, category, channel_id, enabled) VALUES (?, ?, ?, 1) ON CONFLICT (guild_id, category) DO UPDATE SET channel_id = excluded.channel_id, enabled = 1', guildId, category, channelId);
  logCache.delete(guildId);
}
function setLogEnabled(guildId, category, enabled) {
  run('UPDATE log_channels SET enabled = ? WHERE guild_id = ? AND category = ?', enabled, guildId, category);
  logCache.delete(guildId);
}
function removeLogChannel(guildId, category) {
  run('DELETE FROM log_channels WHERE guild_id = ? AND category = ?', guildId, category);
  logCache.delete(guildId);
}
/** Channel id for a category, or null when not configured / disabled. */
function logChannelFor(guildId, category) {
  const r = logChannels(guildId).get(category);
  return r && r.enabled ? r.channel_id : null;
}
function hasMessageLogging(guildId) {
  return Boolean(logChannelFor(guildId, 'message'));
}

// ---- log ignores -----------------------------------------------------------
const ignoreCache = new Map();
function ignored(guildId) {
  let v = ignoreCache.get(guildId);
  if (!v) {
    v = new Set(all('SELECT target_id FROM log_ignores WHERE guild_id = ?', guildId).map((r) => r.target_id));
    ignoreCache.set(guildId, v);
  }
  return v;
}
function toggleIgnore(guildId, targetId, kind) {
  if (ignored(guildId).has(targetId)) run('DELETE FROM log_ignores WHERE guild_id = ? AND target_id = ?', guildId, targetId);
  else run('INSERT INTO log_ignores (guild_id, target_id, kind) VALUES (?, ?, ?)', guildId, targetId, kind);
  ignoreCache.delete(guildId);
  return ignored(guildId).has(targetId);
}

module.exports = {
  LOG_CATEGORIES, getSettings, update, getPrefix, setPrefix, nextCaseNumber,
  staffRoles, addStaffRole, removeStaffRole,
  logChannels, setLogChannel, setLogEnabled, removeLogChannel, logChannelFor, hasMessageLogging,
  ignored, toggleIgnore
};

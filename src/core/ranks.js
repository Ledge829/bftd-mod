'use strict';

const { run, get, all, tx } = require('../db/database');
const { groupsOf, GROUPS } = require('./permGroups');

const cache = new Map(); // guildId -> { roleToRanks: Map(roleId -> [rank]), perms: Map(rank -> Set), names: [] }

function load(guildId) {
  const names = all('SELECT name FROM staff_ranks WHERE guild_id = ? ORDER BY name', guildId).map((r) => r.name);
  const perms = new Map(names.map((n) => [n, new Set()]));
  for (const p of all('SELECT rank, perm FROM rank_perms WHERE guild_id = ?', guildId)) perms.get(p.rank)?.add(p.perm);
  const roleToRanks = new Map();
  for (const r of all('SELECT rank, role_id FROM rank_roles WHERE guild_id = ?', guildId)) (roleToRanks.get(r.role_id) || roleToRanks.set(r.role_id, []).get(r.role_id)).push(r.rank);
  const v = { names, perms, roleToRanks };
  cache.set(guildId, v);
  return v;
}
const data = (guildId) => cache.get(guildId) || load(guildId);
const invalidate = (guildId) => cache.delete(guildId);

// ---- queries used on the hot path ---------------------------------------------------
function ranksOf(member) {
  const d = data(member.guild.id);
  if (!d.roleToRanks.size) return [];
  const out = new Set();
  member.roles.cache.some((role) => {
    for (const r of d.roleToRanks.get(role.id) || []) out.add(r);
    return false;
  });
  return [...out];
}

/** Does any rank the member holds grant this command (directly, via a group, or via `*`)? */
function allows(member, command) {
  const d = data(member.guild.id);
  if (!d.roleToRanks.size) return false;
  const groups = groupsOf(command.name);
  for (const rank of ranksOf(member)) {
    const p = d.perms.get(rank);
    if (!p) continue;
    if (p.has('*') || p.has(command.name)) return true;
    for (const g of groups) if (p.has(g)) return true;
  }
  return false;
}
const hasAnyRank = (member) => ranksOf(member).length > 0;

// ---- management -------------------------------------------------------------------------
const NAME_RE = /^[a-z0-9_-]{1,24}$/;
const validName = (n) => NAME_RE.test(n);
const list = (guildId) => {
  const d = data(guildId);
  return d.names.map((name) => ({ name, perms: [...d.perms.get(name)].sort(), roles: [...d.roleToRanks].filter(([, rs]) => rs.includes(name)).map(([id]) => id) }));
};
const exists = (guildId, name) => data(guildId).names.includes(name);

function create(guildId, name) {
  const r = run('INSERT OR IGNORE INTO staff_ranks (guild_id, name, created_at) VALUES (?, ?, ?)', guildId, name, Date.now());
  invalidate(guildId);
  return r.changes > 0;
}
function remove(guildId, name) {
  tx(() => {
    run('DELETE FROM staff_ranks WHERE guild_id = ? AND name = ?', guildId, name);
    run('DELETE FROM rank_roles WHERE guild_id = ? AND rank = ?', guildId, name);
    run('DELETE FROM rank_perms WHERE guild_id = ? AND rank = ?', guildId, name);
  });
  invalidate(guildId);
}
function addRole(guildId, name, roleId) {
  run('INSERT OR REPLACE INTO rank_roles (guild_id, rank, role_id) VALUES (?, ?, ?)', guildId, name, roleId);
  invalidate(guildId);
}
function removeRole(guildId, name, roleId) {
  const r = run('DELETE FROM rank_roles WHERE guild_id = ? AND rank = ? AND role_id = ?', guildId, name, roleId);
  invalidate(guildId);
  return r.changes > 0;
}
function grant(guildId, name, perms) {
  tx(() => {
    for (const p of perms) run('INSERT OR IGNORE INTO rank_perms (guild_id, rank, perm) VALUES (?, ?, ?)', guildId, name, p);
  });
  invalidate(guildId);
}
function revoke(guildId, name, perms) {
  tx(() => {
    for (const p of perms) run('DELETE FROM rank_perms WHERE guild_id = ? AND rank = ? AND perm = ?', guildId, name, p);
  });
  invalidate(guildId);
}

/** Validate user-typed permission names against groups, commands, or all. Returns { ok: [], bad: [] }. */
function parsePerms(text, commandNames) {
  const ok = [];
  const bad = [];
  for (const raw of (text || '').toLowerCase().split(/[\s,]+/).filter(Boolean)) {
    if (raw === 'all' || raw === '*') ok.push('*');
    else if (GROUPS[raw] || commandNames.has(raw)) ok.push(raw);
    else bad.push(raw);
  }
  return { ok: [...new Set(ok)], bad };
}

module.exports = { ranksOf, allows, hasAnyRank, validName, list, exists, create, remove, addRole, removeRole, grant, revoke, parsePerms, invalidate };

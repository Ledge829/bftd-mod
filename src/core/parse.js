'use strict';

const UNITS = { s: 1e3, m: 6e4, h: 36e5, d: 864e5, w: 6048e5, mo: 2592e6, y: 31536e6 };
const DURATION_RE = /^(\d+(?:\.\d+)?)(mo|y|w|d|h|m|s)$/i;

/** "10m", "1h30m", "2d", "1w" -> ms. null when not a duration. */
function parseDuration(text) {
  if (!text) return null;
  const parts = text.toLowerCase().match(/(\d+(?:\.\d+)?)(mo|y|w|d|h|m|s)/g);
  if (!parts || parts.join('') !== text.toLowerCase()) return null;
  let total = 0;
  for (const p of parts) {
    const m = DURATION_RE.exec(p);
    total += parseFloat(m[1]) * UNITS[m[2]];
  }
  return total > 0 ? Math.round(total) : null;
}

function formatDuration(ms) {
  if (!ms) return '0 seconds';
  const out = [];
  let rest = ms;
  for (const [name, size] of [['day', 864e5], ['hour', 36e5], ['minute', 6e4], ['second', 1e3]]) {
    const n = Math.floor(rest / size);
    if (n) {
      out.push(`${n} ${name}${n === 1 ? '' : 's'}`);
      rest -= n * size;
    }
    if (out.length === 2) break;
  }
  return out.join(' ') || 'less than a second';
}

/** Splits off the first whitespace-delimited token. */
function shift(text) {
  const t = (text || '').trimStart();
  const i = t.search(/\s/);
  return i === -1 ? [t, ''] : [t.slice(0, i), t.slice(i).trim()];
}

const ID_RE = /^<?[@#&!]*(\d{15,22})>?$/;
const extractId = (token) => (token && ID_RE.exec(token)?.[1]) || null;

/** Resolves a user mention / id to a User (fetching if needed). */
async function resolveUser(client, token) {
  const id = extractId(token);
  if (!id) return null;
  try {
    return await client.users.fetch(id);
  } catch {
    return null;
  }
}

async function resolveMember(guild, id) {
  try {
    return await guild.members.fetch(id);
  } catch {
    return null;
  }
}

/** Pulls leading flags like "-s" / "-d 7" off the start of rest text. */
function leadingFlags(text, valued = []) {
  const flags = {};
  let rest = (text || '').trim();
  for (;;) {
    const m = /^-([a-z])(?:\s+|$)/i.exec(rest);
    if (!m) break;
    const f = m[1].toLowerCase();
    rest = rest.slice(m[0].length);
    if (valued.includes(f)) {
      const [v, r] = shift(rest);
      flags[f] = v;
      rest = r;
    } else flags[f] = true;
  }
  return { flags, rest };
}

const truncate = (s, n) => (s && s.length > n ? s.slice(0, n - 1) + '…' : s || '');

module.exports = { parseDuration, formatDuration, shift, extractId, resolveUser, resolveMember, leadingFlags, truncate };

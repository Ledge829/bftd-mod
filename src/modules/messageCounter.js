'use strict';

const { run, get, all, tx } = require('../db/database');
const config = require('../config');

/**
 * Accurate message counting, designed so nothing is ever counted twice or missed:
 *
 *   per channel:   [ ...history (backfill, walks backwards)... | snapshot | ...live + catch-up (moves forward)... ]
 *
 *  - live_cursor  = id of the newest message already counted. A message is only counted if its id is greater,
 *                   and the cursor is saved in the SAME transaction as the counts, so a crash can't desync them.
 *  - catch-up     = on every start/reconnect (and hourly) we fetch everything after live_cursor, so downtime,
 *                   dropped gateway events and restarts never lose messages. Live messages that arrive while a
 *                   channel is catching up are queued, then applied in order.
 *  - backfill     = optional history import that counts everything at or before the snapshot taken when the
 *                   channel was first seen. Resumable; it never overlaps the live range.
 */
const DAY = 864e5;
const KEEP_DAYS = 40; // daily buckets only need to cover today / 7d / 30d
const toDay = (ts) => Math.floor(ts / DAY);

const states = new Map(); // channelId -> { guildId, cursor: BigInt, ready, pending: [] }
let aggTotal = new Map();
let aggChan = new Map();
let aggDay = new Map();
const dirtyCursors = new Set();

const countable = (m) => m.guild && m.author && !m.author.bot && !m.webhookId && (m.type === 0 || m.type === 19);
const brief = (m) => ({ id: m.id, g: m.guild.id, c: m.channelId, u: m.author.id, ts: m.createdTimestamp });

const bump = (map, key, n = 1) => map.set(key, (map.get(key) || 0) + n);

function add(b) {
  bump(aggTotal, `${b.g}|${b.u}`);
  bump(aggChan, `${b.g}|${b.u}|${b.c}`);
  if (toDay(b.ts) >= toDay(Date.now()) - KEEP_DAYS) bump(aggDay, `${b.g}|${b.u}|${toDay(b.ts)}`);
}

function apply(st, channelId, b) {
  const id = BigInt(b.id);
  if (id <= st.cursor) return;
  st.cursor = id;
  dirtyCursors.add(channelId);
  add(b);
}
function advance(st, channelId, idStr) {
  const id = BigInt(idStr);
  if (id > st.cursor) {
    st.cursor = id;
    dirtyCursors.add(channelId);
  }
}

/** Writes buffered counts and cursors together, atomically. */
function flush() {
  if (!aggTotal.size && !dirtyCursors.size) return;
  const totals = aggTotal, chans = aggChan, days = aggDay, cursors = [...dirtyCursors];
  aggTotal = new Map(); aggChan = new Map(); aggDay = new Map(); dirtyCursors.clear();
  try {
    tx(() => {
      writeCounts(totals, chans, days);
      for (const c of cursors) {
        const st = states.get(c);
        if (st) run('UPDATE msg_state SET live_cursor = ? WHERE guild_id = ? AND channel_id = ?', st.cursor.toString(), st.guildId, c);
      }
    });
  } catch (err) {
    console.error('[messageCounter] flush failed, will retry:', err.message);
    for (const [k, v] of totals) bump(aggTotal, k, v);
    for (const [k, v] of chans) bump(aggChan, k, v);
    for (const [k, v] of days) bump(aggDay, k, v);
    for (const c of cursors) dirtyCursors.add(c);
  }
}

function writeCounts(totals, chans, days) {
  for (const [k, n] of totals) {
    const [g, u] = k.split('|');
    run('INSERT INTO msg_counts (guild_id, user_id, total) VALUES (?, ?, ?) ON CONFLICT (guild_id, user_id) DO UPDATE SET total = total + excluded.total', g, u, n);
  }
  for (const [k, n] of chans) {
    const [g, u, c] = k.split('|');
    run('INSERT INTO msg_channel_counts (guild_id, user_id, channel_id, count) VALUES (?, ?, ?, ?) ON CONFLICT (guild_id, user_id, channel_id) DO UPDATE SET count = count + excluded.count', g, u, c, n);
  }
  for (const [k, n] of days) {
    const [g, u, d] = k.split('|');
    run('INSERT INTO msg_daily (guild_id, user_id, day, count) VALUES (?, ?, ?, ?) ON CONFLICT (guild_id, user_id, day) DO UPDATE SET count = count + excluded.count', g, u, parseInt(d, 10), n);
  }
}

// ---- state ----------------------------------------------------------------------------------
function createState(guildId, channelId, liveCursor, bfBefore, ready = true) {
  const done = bfBefore == null ? 1 : 0;
  run('INSERT OR IGNORE INTO msg_state (guild_id, channel_id, live_cursor, bf_before, bf_done) VALUES (?, ?, ?, ?, ?)', guildId, channelId, liveCursor.toString(), bfBefore == null ? null : bfBefore.toString(), done);
  const st = { guildId, cursor: liveCursor, ready, pending: [] };
  states.set(channelId, st);
  return st;
}

/** Load saved cursors. Call before login so live messages are queued, not lost. */
function load() {
  for (const r of all('SELECT guild_id, channel_id, live_cursor FROM msg_state')) states.set(r.channel_id, { guildId: r.guild_id, cursor: BigInt(r.live_cursor), ready: false, pending: [] });
}

function onMessage(m) {
  if (!countable(m)) return;
  let st = states.get(m.channelId);
  if (!st) {
    // first time we see this channel: count from this message on; everything older is "history"
    const id = BigInt(m.id);
    st = createState(m.guild.id, m.channelId, id - 1n, id);
  }
  if (!st.ready) return void st.pending.push(brief(m));
  apply(st, m.channelId, brief(m));
}

/** Make sure every channel/thread we can see has a state row (cursor = its newest message right now). */
async function initChannels(client) {
  for (const guild of client.guilds.cache.values()) {
    if (config.guildId && guild.id !== config.guildId) continue;
    const addCh = (ch) => {
      if (!ch?.messages || states.has(ch.id)) return;
      const last = ch.lastMessageId ? BigInt(ch.lastMessageId) : 0n;
      createState(guild.id, ch.id, last, last ? last + 1n : null);
    };
    for (const ch of guild.channels.cache.values()) if (ch.isTextBased?.() && !ch.isThread?.()) addCh(ch);
    try {
      const active = await guild.channels.fetchActiveThreads();
      for (const t of active.threads.values()) addCh(t);
    } catch {
      /* missing permission: threads are picked up when they get a live message */
    }
  }
}

// ---- catch-up --------------------------------------------------------------------------------
const cmpId = (a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : BigInt(a.id) > BigInt(b.id) ? 1 : 0);
const warnedSkip = new Set();

async function catchUpChannel(client, channelId) {
  const st = states.get(channelId);
  if (!st) return;
  st.ready = false;
  try {
    const ch = client.channels.cache.get(channelId) || (await client.channels.fetch(channelId));
    if (ch?.messages) {
      for (let guard = 0; guard < 20000; guard++) {
        const batch = await ch.messages.fetch({ limit: 100, after: st.cursor.toString() });
        if (!batch.size) break;
        for (const m of [...batch.values()].sort(cmpId)) {
          if (countable(m)) apply(st, channelId, brief(m));
          else advance(st, channelId, m.id);
        }
        if (batch.size < 100) break;
      }
    }
  } catch (err) {
    if (err.code === 10003) {
      states.delete(channelId);
      run('DELETE FROM msg_state WHERE channel_id = ?', channelId);
      return;
    }
    if (!(err.code === 50001 || err.code === 50013)) console.warn(`[messageCounter] catch-up failed for ${channelId}: ${err.message}`);
    else if (!warnedSkip.has(channelId)) {
      warnedSkip.add(channelId);
      console.warn(`[messageCounter] No read access to ${channelId}; its messages are counted live only.`);
    }
  }
  // apply what arrived while we were catching up, in order
  const queued = st.pending.sort(cmpId);
  st.pending = [];
  for (const b of queued) apply(st, channelId, b);
  st.ready = true;
}

let catching = false;
async function catchUpAll(client) {
  if (catching) return;
  catching = true;
  try {
    const ids = [...states.keys()];
    let i = 0;
    await Promise.all(Array.from({ length: 4 }, async () => {
      while (i < ids.length) await catchUpChannel(client, ids[i++]);
    }));
    flush();
  } finally {
    catching = false;
  }
}

// ---- backfill (history import) ----------------------------------------------------------------
const job = { running: false, paused: false, guildId: null, startedAt: 0, counted: 0, recent: [], phase: 'idle' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const kvGet = (k) => get('SELECT value FROM kv WHERE key = ?', k)?.value ?? null;
const kvSet = (k, v) => (v == null ? run('DELETE FROM kv WHERE key = ?', k) : run('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', k, v));

async function discoverThreads(guild) {
  for (const ch of guild.channels.cache.values()) {
    if (!ch.threads?.fetchArchived) continue;
    for (const type of ['public', 'private']) {
      try {
        const res = await ch.threads.fetchArchived({ type, fetchAll: true });
        for (const t of res.threads.values()) {
          if (states.has(t.id)) continue;
          const last = t.lastMessageId ? BigInt(t.lastMessageId) : 0n;
          createState(guild.id, t.id, last, last ? last + 1n : null);
        }
      } catch {
        /* no access to this thread list */
      }
    }
  }
}

function markSkipped(guildId, channelId, reason) {
  run('UPDATE msg_state SET skipped = 1, skip_reason = ? WHERE guild_id = ? AND channel_id = ?', reason, guildId, channelId);
}

async function backfillChannel(client, row) {
  const ch = client.channels.cache.get(row.channel_id) || (await client.channels.fetch(row.channel_id).catch(() => null));
  if (!ch?.messages) return markSkipped(row.guild_id, row.channel_id, 'channel not found');
  const perms = ch.permissionsFor?.(ch.guild.members.me);
  if (perms && !perms.has(['ViewChannel', 'ReadMessageHistory'])) return markSkipped(row.guild_id, row.channel_id, 'no access');
  let before = row.bf_before;
  let failures = 0;
  while (job.running && !job.paused) {
    let batch;
    try {
      batch = await ch.messages.fetch({ limit: 100, before });
      failures = 0;
    } catch (err) {
      if ([50001, 50013, 10003].includes(err.code)) return markSkipped(row.guild_id, row.channel_id, `error ${err.code}`);
      if (++failures >= 6) return markSkipped(row.guild_id, row.channel_id, `failed: ${err.message}`);
      await sleep(3000 * failures);
      continue;
    }
    const totals = new Map(), chans = new Map(), days = new Map();
    let n = 0, oldest = null;
    const cut = toDay(Date.now()) - KEEP_DAYS;
    for (const m of batch.values()) {
      if (oldest === null || BigInt(m.id) < BigInt(oldest)) oldest = m.id;
      if (!countable(m)) continue;
      n++;
      const b = brief(m);
      bump(totals, `${b.g}|${b.u}`);
      bump(chans, `${b.g}|${b.u}|${b.c}`);
      if (toDay(b.ts) >= cut) bump(days, `${b.g}|${b.u}|${toDay(b.ts)}`);
    }
    const done = batch.size < 100 ? 1 : 0;
    tx(() => {
      writeCounts(totals, chans, days);
      run('UPDATE msg_state SET bf_before = ?, bf_count = bf_count + ?, bf_done = ? WHERE guild_id = ? AND channel_id = ?', oldest ?? before, n, done, row.guild_id, row.channel_id);
    });
    job.counted += n;
    job.recent.push([Date.now(), n]);
    if (done || oldest == null) return;
    before = oldest;
    await sleep(50);
  }
}

async function startBackfill(client, guildId) {
  if (job.running) return false;
  const guild = client.guilds.cache.get(guildId);
  if (!guild) return false;
  Object.assign(job, { running: true, paused: false, guildId, startedAt: Date.now(), counted: 0, recent: [], phase: 'discovering threads' });
  kvSet('backfill_guild', guildId);
  (async () => {
    try {
      await initChannels(client);
      await discoverThreads(guild);
      job.phase = 'importing history';
      const queue = all('SELECT * FROM msg_state WHERE guild_id = ? AND bf_done = 0 AND skipped = 0 ORDER BY channel_id', guildId);
      let i = 0;
      await Promise.all(Array.from({ length: 4 }, async () => {
        while (job.running && !job.paused && i < queue.length) await backfillChannel(client, queue[i++]);
      }));
      if (job.running && !job.paused) {
        job.phase = 'complete';
        kvSet('backfill_guild', null);
        kvSet('backfill_completed', String(Date.now()));
      } else job.phase = 'paused';
    } catch (err) {
      console.error('[messageCounter] backfill crashed:', err);
      job.phase = 'error: ' + err.message;
    } finally {
      job.running = false;
    }
  })();
  return true;
}

function pauseBackfill() {
  if (!job.running) return false;
  job.paused = true;
  kvSet('backfill_guild', job.guildId); // stays resumable
  return true;
}

function backfillStatus(guildId) {
  const s = get('SELECT COUNT(*) AS total, SUM(bf_done) AS done, SUM(skipped) AS skipped, SUM(bf_count) AS counted FROM msg_state WHERE guild_id = ?', guildId);
  const cutoff = Date.now() - 60000;
  job.recent = job.recent.filter(([t]) => t >= cutoff);
  const perMin = job.recent.reduce((a, [, n]) => a + n, 0);
  return { ...s, job: { ...job }, perMin, completedAt: kvGet('backfill_completed') };
}

/** Start everything. Call once the client is ready. */
async function start(client) {
  if (!kvGet('counting_since')) kvSet('counting_since', String(Date.now()));
  await initChannels(client);
  await catchUpAll(client);
  setInterval(flush, 5000).unref();
  setInterval(() => catchUpAll(client).catch(() => {}), 60 * 60000).unref();
  setInterval(() => run('DELETE FROM msg_daily WHERE day < ?', toDay(Date.now()) - KEEP_DAYS - 5), 6 * 60 * 60000).unref();
  const resume = kvGet('backfill_guild');
  if (resume) startBackfill(client, resume).catch(() => {});
}

/** After a gateway re-identify, re-run catch-up so dropped events can't cause gaps. */
const resync = (client) => catchUpAll(client).catch(() => {});

// ---- queries ----------------------------------------------------------------------------------
function userStats(guildId, userId) {
  flush();
  const today = toDay(Date.now());
  const total = get('SELECT total FROM msg_counts WHERE guild_id = ? AND user_id = ?', guildId, userId)?.total || 0;
  const sum = (since) => get('SELECT COALESCE(SUM(count), 0) AS n FROM msg_daily WHERE guild_id = ? AND user_id = ? AND day >= ?', guildId, userId, since).n;
  return {
    total, today: sum(today), week: sum(today - 6), month: sum(today - 29),
    rank: total ? get('SELECT COUNT(*) + 1 AS r FROM msg_counts WHERE guild_id = ? AND total > ?', guildId, total).r : null,
    channels: all('SELECT channel_id, count FROM msg_channel_counts WHERE guild_id = ? AND user_id = ? ORDER BY count DESC LIMIT 3', guildId, userId)
  };
}
function top(guildId, period, limit = 10) {
  flush();
  const today = toDay(Date.now());
  if (period === 'all') return all('SELECT user_id, total AS n FROM msg_counts WHERE guild_id = ? ORDER BY total DESC LIMIT ?', guildId, limit);
  const since = period === 'today' ? today : period === 'week' ? today - 6 : today - 29;
  return all('SELECT user_id, SUM(count) AS n FROM msg_daily WHERE guild_id = ? AND day >= ? GROUP BY user_id ORDER BY n DESC LIMIT ?', guildId, since, limit);
}
const trackingSince = () => parseInt(kvGet('counting_since'), 10) || null;

module.exports = { load, start, resync, onMessage, flush, userStats, top, trackingSince, startBackfill, pauseBackfill, backfillStatus, catchUpAll, initChannels, _states: states, _job: job };

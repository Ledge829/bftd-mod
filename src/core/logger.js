'use strict';

const settings = require('./settings');

/**
 * Batched log sender. Embeds are queued per channel and flushed every 2s,
 * up to 10 embeds per Discord message — keeps a 92k-member server's log
 * volume well inside rate limits.
 */
const queues = new Map(); // channelId -> { embeds: [], files: [] }
let client = null;
let timer = null;

function init(c) {
  client = c;
  timer = setInterval(flush, 2000);
  timer.unref?.();
}

/** Queue an embed for a category. Returns false if that category isn't logged. */
function log(guildId, category, embed, { ignoreIds = [] } = {}) {
  const channelId = settings.logChannelFor(guildId, category);
  if (!channelId) return false;
  const ig = settings.ignored(guildId);
  if (ignoreIds.some((id) => id && ig.has(id))) return false;
  let q = queues.get(channelId);
  if (!q) queues.set(channelId, (q = []));
  q.push(embed);
  if (q.length >= 10) flushChannel(channelId);
  return true;
}

async function flushChannel(channelId) {
  const q = queues.get(channelId);
  if (!q || !q.length) return;
  queues.delete(channelId);
  try {
    const ch = client.channels.cache.get(channelId) || (await client.channels.fetch(channelId));
    for (let i = 0; i < q.length; i += 10) await ch.send({ embeds: q.slice(i, i + 10), allowedMentions: { parse: [] } });
  } catch (err) {
    console.warn(`[logger] Could not send to ${channelId}: ${err.message}`);
  }
}

async function flush() {
  for (const id of [...queues.keys()]) await flushChannel(id);
}

/** Send one embed immediately and return the message (used for case logs so the id can be stored). */
async function sendNow(guildId, category, embed) {
  const channelId = settings.logChannelFor(guildId, category);
  if (!channelId) return null;
  try {
    const ch = client.channels.cache.get(channelId) || (await client.channels.fetch(channelId));
    return await ch.send({ embeds: [embed], allowedMentions: { parse: [] } });
  } catch (err) {
    console.warn(`[logger] Could not send to ${channelId}: ${err.message}`);
    return null;
  }
}

module.exports = { init, log, sendNow, flush };

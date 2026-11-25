'use strict';

const hooks = new Map(); // channelId -> webhook
const NAME = 'BFTD Relay';

async function getHook(channel) {
  const target = channel.isThread() ? channel.parent : channel;
  let h = hooks.get(target.id);
  if (h) return { hook: h, threadId: channel.isThread() ? channel.id : undefined };
  const existing = await target.fetchWebhooks();
  h = existing.find((w) => w.name === NAME && w.owner?.id === channel.client.user.id) || (await target.createWebhook({ name: NAME, reason: 'Embed/webhook relay' }));
  hooks.set(target.id, h);
  return { hook: h, threadId: channel.isThread() ? channel.id : undefined };
}

/** Send via webhook (custom name/avatar). Recreates the webhook if it was deleted. */
async function send(channel, payload, retry = true) {
  const { hook, threadId } = await getHook(channel);
  try {
    return await hook.send({ ...payload, threadId, allowedMentions: payload.allowedMentions || { parse: [] } });
  } catch (err) {
    if (err.code === 10015 && retry) {
      hooks.delete((channel.isThread() ? channel.parent : channel).id);
      return send(channel, payload, false);
    }
    throw err;
  }
}

module.exports = { send };

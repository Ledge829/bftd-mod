'use strict';

const { ok } = require('../../core/embeds');
const { extractId, shift } = require('../../core/parse');
const { UserError } = require('../../core/commandHandler');
const { parsePayload } = require('../../core/embedJson');
const relay = require('../../core/relay');
const { run, get, all } = require('../../db/database');

function takeChannel(ctx, text) {
  const [tok, rest] = shift(text);
  const id = extractId(tok);
  const ch = id && ctx.guild.channels.cache.get(id);
  if (ch && ch.isTextBased()) return { channel: ch, rest };
  return { channel: ctx.channel, rest: text };
}

async function deliver(ctx, channel, payload) {
  const me = channel.permissionsFor(ctx.guild.members.me);
  if (!me?.has(['ViewChannel', 'SendMessages'])) throw new UserError(`I can't send messages in ${channel}.`);
  const user = channel.permissionsFor(ctx.member);
  if (!user?.has(['ViewChannel', 'SendMessages']) && ctx.member.id !== ctx.guild.ownerId) throw new UserError(`You can't send messages in ${channel}.`);
  // Plain bot message; @everyone/roles are only pinged if the sender could ping them.
  const canPing = user?.has('MentionEveryone');
  const allowedMentions = canPing ? { parse: ['users', 'roles', 'everyone'] } : { parse: ['users'] };
  if (payload.username || payload.avatarURL) return relay.send(channel, { content: payload.content, embeds: payload.embeds, username: payload.username, avatarURL: payload.avatarURL, allowedMentions });
  return channel.send({ content: payload.content, embeds: payload.embeds, allowedMentions });
}

module.exports = [
  {
    name: 'say', level: 'admin', usage: 'say [#channel] <message>',
    description: 'Make the bot send a message.',
    async run(ctx) {
      const { channel, rest } = takeChannel(ctx, ctx.args);
      if (!rest && !ctx.message.attachments.size) throw new UserError(`Usage: \`${ctx.prefix}say [#channel] <message>\``);
      await deliver(ctx, channel, { content: rest });
      await ctx.message.delete().catch(() => {});
      if (channel.id !== ctx.channel.id) await ctx.reply(ok(`Sent to #${channel.name}.`));
    }
  },
  {
    name: 'embedjson', aliases: ['ej', 'sendembed'], level: 'admin', usage: 'embedjson [#channel] <json>',
    description: 'Send an embed from JSON (paste from Discohook or any embed generator).',
    async run(ctx) {
      const { channel, rest } = takeChannel(ctx, ctx.args);
      if (!rest) throw new UserError(`Usage: \`${ctx.prefix}embedjson [#channel] <json>\` — Discohook JSON works.`);
      const p = parsePayload(rest);
      if (p.error) throw new UserError(p.error);
      await deliver(ctx, channel, p);
      await ctx.reply(ok(`Embed sent to #${channel.name}.`));
    }
  },
  {
    name: 'webhook', aliases: ['wh'], level: 'admin', usage: 'webhook [#channel] <name=Name> <avatar=URL> | <message or json>',
    description: 'Send a message as any name/avatar through a webhook. Text: `?webhook #chan name=Bob avatar=https://… | hello`. Or paste Discohook JSON.',
    async run(ctx) {
      const { channel, rest } = takeChannel(ctx, ctx.args);
      if (!rest) throw new UserError(`Usage: \`${ctx.prefix}webhook [#channel] name=Name avatar=URL | message\` or paste JSON.`);
      let payload;
      if (/^[\[{`]/.test(rest)) {
        payload = parsePayload(rest);
        if (payload.error) throw new UserError(payload.error);
      } else {
        const [head, ...body] = rest.split('|');
        const name = /name=(.+?)(?=\s+avatar=|$)/i.exec(head)?.[1]?.trim();
        const avatar = /avatar=(\S+)/i.exec(head)?.[1];
        const content = body.join('|').trim();
        if (!content) throw new UserError('Put the message after a `|`.');
        payload = { content, username: name, avatarURL: avatar };
      }
      payload.username ||= ctx.guild.name;
      await deliver(ctx, channel, payload);
      await ctx.message.delete().catch(() => {});
    }
  },
  {
    name: 'embedsave', level: 'admin', usage: 'embedsave <name> <json>',
    description: 'Save embed JSON as a reusable template.',
    async run(ctx) {
      const [name, json] = shift(ctx.args);
      if (!name || !json) throw new UserError(`Usage: \`${ctx.prefix}embedsave <name> <json>\``);
      const p = parsePayload(json);
      if (p.error) throw new UserError(p.error);
      run('INSERT INTO saved_embeds (guild_id, name, json, updated_by, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (guild_id, name) DO UPDATE SET json = excluded.json, updated_by = excluded.updated_by, updated_at = excluded.updated_at',
        ctx.guild.id, name.toLowerCase(), json.trim().replace(/^```(?:json)?\s*|\s*```$/g, ''), ctx.author.id, Date.now());
      await ctx.reply(ok(`Saved template **${name.toLowerCase()}**. Send it with \`${ctx.prefix}embedpost ${name.toLowerCase()} [#channel]\`.`));
    }
  },
  {
    name: 'embedpost', aliases: ['postembed'], level: 'admin', usage: 'embedpost <name> [#channel]',
    description: 'Send a saved embed template.',
    async run(ctx) {
      const [name, after] = shift(ctx.args);
      const row = name && get('SELECT json FROM saved_embeds WHERE guild_id = ? AND name = ?', ctx.guild.id, name.toLowerCase());
      if (!row) throw new UserError(`No template called \`${name || ''}\`. See \`${ctx.prefix}embedlist\`.`);
      const { channel } = takeChannel(ctx, after);
      await deliver(ctx, channel, parsePayload(row.json));
      await ctx.reply(ok(`Posted **${name}** in #${channel.name}.`));
    }
  },
  {
    name: 'embedlist', level: 'admin', usage: 'embedlist',
    description: 'List saved embed templates.',
    async run(ctx) {
      const rows = all('SELECT name FROM saved_embeds WHERE guild_id = ? ORDER BY name', ctx.guild.id);
      await ctx.reply(rows.length ? `**Saved embeds:** ${rows.map((r) => `\`${r.name}\``).join(', ')}` : 'No saved embeds yet.');
    }
  },
  {
    name: 'embeddelete', level: 'admin', usage: 'embeddelete <name>',
    description: 'Delete a saved embed template.',
    async run(ctx) {
      const r = run('DELETE FROM saved_embeds WHERE guild_id = ? AND name = ?', ctx.guild.id, ctx.args.toLowerCase());
      if (!r.changes) throw new UserError('No template with that name.');
      await ctx.reply(ok('Template deleted.'));
    }
  },
  {
    name: 'editembed', aliases: ['editmsg'], level: 'admin', usage: 'editembed <message link> <json or text>',
    description: 'Edit a message the bot sent earlier.',
    async run(ctx) {
      const [link, rest] = shift(ctx.args);
      const m = /channels\/\d+\/(\d+)\/(\d+)/.exec(link || '');
      if (!m || !rest) throw new UserError(`Usage: \`${ctx.prefix}editembed <message link> <json or text>\``);
      const ch = ctx.guild.channels.cache.get(m[1]);
      const msg = await ch?.messages.fetch(m[2]).catch(() => null);
      if (!msg) throw new UserError("I couldn't find that message.");
      if (msg.author.id !== ctx.client.user.id) throw new UserError('I can only edit my own messages. (Webhook-sent messages can only be edited by their webhook.)');
      const p = /^[\[{`]/.test(rest) ? parsePayload(rest) : { content: rest, embeds: [] };
      if (p.error) throw new UserError(p.error);
      await msg.edit({ content: p.content ?? null, embeds: p.embeds, allowedMentions: { parse: [] } });
      await ctx.reply(ok('Message edited.'));
    }
  }
];

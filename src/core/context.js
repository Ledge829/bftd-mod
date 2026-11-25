'use strict';

const { resolveUser, resolveMember, shift, extractId } = require('./parse');

/** Everything a command needs, built once per invocation. */
function makeContext(client, message, prefix, command, args) {
  const ctx = {
    client, message, prefix, command, args,
    guild: message.guild, member: message.member, channel: message.channel, author: message.author,
    reply: (content) => {
      const payload = typeof content === 'string' ? { content } : content;
      return message.channel.send({ allowedMentions: { parse: [] }, ...payload });
    },
    /** Reply as a reply-to-message (used for errors so it's clear what failed). */
    error: (text) => message.reply({ content: `❌ ${text}`, allowedMentions: { parse: [], repliedUser: false } }).catch(() => {})
  };
  /** Take the next token as a user; returns { user, rest } (user null when missing/invalid). */
  ctx.takeUser = async (text = args) => {
    const [tok, rest] = shift(text);
    return { user: await resolveUser(client, tok), rest, token: tok };
  };
  ctx.takeMember = async (text = args) => {
    const [tok, rest] = shift(text);
    const id = extractId(tok);
    return { member: id ? await resolveMember(message.guild, id) : null, rest, token: tok };
  };
  return ctx;
}

module.exports = { makeContext };

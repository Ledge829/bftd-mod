'use strict';

const registry = require('./registry');
const settings = require('./settings');
const { hasLevel } = require('./permissions');
const { makeContext } = require('./context');
const logger = require('./logger');
const { base, COLORS } = require('./embeds');
const { truncate, shift } = require('./parse');

/** Returns true if the message was handled as a command. */
async function handle(client, message) {
  if (!message.guild || message.author.bot) return false;
  const prefix = settings.getPrefix(message.guild.id);
  let content = message.content;
  if (content.startsWith(prefix)) content = content.slice(prefix.length);
  else {
    const m = new RegExp(`^<@!?${client.user.id}>\\s+`).exec(content);
    if (!m) return false;
    content = content.slice(m[0].length);
  }
  const [name, args] = shift(content);
  if (!name) return false;
  const command = registry.find(name);
  if (!command) return false;

  // Unauthorised members get silence: no spam, and no hint which commands exist.
  const member = message.member || (await message.guild.members.fetch(message.author.id).catch(() => null));
  message.member ??= member;
  if (!hasLevel(member, command.level)) return true;

  const ctx = makeContext(client, message, prefix, command, args);
  try {
    await command.run(ctx);
    if (command.level !== 'everyone')
      logger.log(message.guild.id, 'command', base(COLORS.info).setAuthor({ name: `${message.author.tag}`, iconURL: message.author.displayAvatarURL() })
        .setDescription(`Used \`${truncate(message.content, 300)}\` in ${message.channel}`).setFooter({ text: `User ID: ${message.author.id}` }), { ignoreIds: [message.channel.id] });
  } catch (err) {
    if (err.userMessage) await ctx.error(err.userMessage);
    else {
      console.error(`[command:${command.name}]`, err);
      await ctx.error(err.code === 50013 || err.code === 50001 ? "I don't have permission to do that." : `Something went wrong: ${truncate(err.message, 150)}`);
    }
  }
  return true;
}

/** Throw from a command to show a friendly error. */
class UserError extends Error {
  constructor(m) {
    super(m);
    this.userMessage = m;
  }
}

module.exports = { handle, UserError };

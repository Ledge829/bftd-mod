'use strict';

const { UserError } = require('./commandHandler');
const { outranks, botOutranks } = require('./permissions');
const { resolveMember, shift, extractId, resolveUser } = require('./parse');

/** Parses "<user> [rest]" and validates the moderator can act on them. */
async function pick(ctx, { needMember = false, allowSelf = false, text = ctx.args, usage } = {}) {
  const [tok, rest] = shift(text);
  const id = extractId(tok);
  if (!id) throw new UserError(`Usage: \`${ctx.prefix}${usage || ctx.command.usage || ctx.command.name}\``);
  const user = await resolveUser(ctx.client, tok);
  if (!user) throw new UserError("I couldn't find that user.");
  if (!allowSelf && user.id === ctx.author.id) throw new UserError("You can't do that to yourself.");
  if (user.id === ctx.client.user.id) throw new UserError("I'm not going to do that to myself.");
  const member = await resolveMember(ctx.guild, user.id);
  if (needMember && !member) throw new UserError('That user is not in this server.');
  if (member) {
    if (!outranks(ctx.member, member)) throw new UserError('You cannot moderate someone with an equal or higher role than yours.');
    if (!botOutranks(member)) throw new UserError('My highest role is not above that member, so I cannot moderate them.');
  }
  return { user, member, rest };
}

module.exports = { pick };

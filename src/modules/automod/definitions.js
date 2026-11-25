'use strict';

const int = (min, max) => ({ type: 'int', min, max });
const ACTIONS = ['delete', 'warn', 'mute', 'kick', 'ban'];

/** Every automod rule: defaults, what admins can tune, and the message shown to the offender. */
const RULES = {
  spam: { label: 'Message spam', notice: 'slow down, you are sending messages too fast.', defaults: { max: 6, seconds: 5 }, schema: { max: int(2, 50), seconds: int(1, 120) }, action: 'mute', duration: 600000 },
  duplicates: { label: 'Duplicate messages', notice: 'stop repeating the same message.', defaults: { max: 3, seconds: 60 }, schema: { max: int(2, 20), seconds: int(5, 600) }, action: 'warn', duration: 600000 },
  mentions: { label: 'Mass mentions', notice: 'too many mentions in one message.', defaults: { max: 5 }, schema: { max: int(1, 50) }, action: 'mute', duration: 600000 },
  invites: { label: 'Discord invites', notice: 'server invites are not allowed here.', defaults: {}, schema: {}, action: 'warn', duration: 600000 },
  links: { label: 'Links', notice: 'that link is not allowed here.', defaults: { mode: 'blocklist' }, schema: { mode: { type: 'enum', values: ['blocklist', 'blockall'] } }, action: 'delete', duration: 600000 },
  words: { label: 'Banned words', notice: 'watch your language.', defaults: {}, schema: {}, action: 'warn', duration: 600000 },
  caps: { label: 'Excessive caps', notice: 'please don\'t shout.', defaults: { min: 12, percent: 70 }, schema: { min: int(5, 200), percent: int(30, 100) }, action: 'delete', duration: 600000 },
  emoji: { label: 'Emoji spam', notice: 'too many emojis.', defaults: { max: 10 }, schema: { max: int(2, 100) }, action: 'delete', duration: 600000 },
  zalgo: { label: 'Zalgo / glitch text', notice: 'glitch text is not allowed.', defaults: { max: 5 }, schema: { max: int(2, 50) }, action: 'delete', duration: 600000 },
  newlines: { label: 'Too many lines', notice: 'too many line breaks.', defaults: { max: 12 }, schema: { max: int(3, 100) }, action: 'delete', duration: 600000 },
  repeat: { label: 'Repeated characters', notice: 'too many repeated characters.', defaults: { max: 15 }, schema: { max: int(5, 200) }, action: 'delete', duration: 600000 }
};

/** Per-channel content rules (set with the channelrule command). */
const MODES = {
  emojionly: { desc: 'Only emojis (no text, no attachments)', notice: 'this channel only allows emojis.' },
  mediaonly: { desc: 'Every message must have an attachment (image/video/file)', notice: 'this channel only allows attachments.' },
  textonly: { desc: 'No attachments or embeds', notice: 'this channel is text only.' },
  nolinks: { desc: 'No links', notice: 'links are not allowed in this channel.' },
  linksonly: { desc: 'Every message must contain a link', notice: 'messages here must contain a link.' },
  noinvites: { desc: 'No Discord invites (even if automod is off)', notice: 'invites are not allowed in this channel.' },
  nomentions: { desc: 'No user/role/@everyone mentions', notice: 'mentions are not allowed in this channel.' },
  noemoji: { desc: 'No emojis', notice: 'emojis are not allowed in this channel.' },
  nocaps: { desc: 'No all-caps messages', notice: 'please don\'t shout.' },
  minlength: { desc: 'Minimum message length (value = characters)', notice: 'your message is too short for this channel.', value: 'int' },
  maxlength: { desc: 'Maximum message length (value = characters)', notice: 'your message is too long for this channel.', value: 'int' },
  contains: { desc: 'Message must contain this text (value = text)', notice: 'your message is missing required text for this channel.', value: 'text' },
  notcontains: { desc: 'Message must NOT contain this text (value = text)', notice: 'your message contains text not allowed in this channel.', value: 'text' },
  regex: { desc: 'Message must match this regex (value = pattern)', notice: 'your message doesn\'t match the format required here.', value: 'regex' },
  blockregex: { desc: 'Message must NOT match this regex (value = pattern)', notice: 'your message contains something not allowed here.', value: 'regex' },
  action: { desc: 'What happens on violation: delete (default), warn or mute', value: 'action' }
};

module.exports = { RULES, MODES, ACTIONS };

'use strict';

const { ChannelType } = require('discord.js');
const logger = require('../core/logger');
const store = require('./messageStore');
const { base, COLORS } = require('../core/embeds');
const { truncate } = require('../core/parse');
const settings = require('../core/settings');

const ts = (ms) => `<t:${Math.floor(ms / 1000)}:R>`;
const userLine = (u) => `${u} (${u.tag})`;
const author = (e, u) => e.setAuthor({ name: u.tag, iconURL: u.displayAvatarURL() }).setFooter({ text: `ID: ${u.id}` });

function start(client) {
  const on = (event, fn) =>
    client.on(event, async (...a) => {
      try {
        await fn(...a);
      } catch (err) {
        console.warn(`[logEvents:${event}]`, err.message);
      }
    });

  // ---- messages -----------------------------------------------------------
  on('messageCreate', (m) => store.add(m));

  on('messageDelete', async (m) => {
    if (!m.guild || !settings.logChannelFor(m.guild.id, 'message')) return;
    const row = store.find(m.id);
    store.forget(m.id);
    if (!row && m.partial) {
      return logger.log(m.guild.id, 'message', base(COLORS.error).setTitle('Message deleted').setDescription(`A message that was not cached was deleted in <#${m.channelId}>.\nID: \`${m.id}\``), { ignoreIds: [m.channelId] });
    }
    const authorId = row?.author_id || m.author?.id;
    if (m.author?.bot) return;
    const content = row?.content ?? m.content ?? '';
    const atts = row?.attachments ? JSON.parse(row.attachments) : [...(m.attachments?.values() || [])].map((a) => a.url);
    const e = base(COLORS.error).setTitle('Message deleted').setDescription(`**Channel:** <#${m.channelId}>\n**Author:** <@${authorId}>\n\n${truncate(content, 3500) || '*no text*'}`).setFooter({ text: `Author ID: ${authorId} • Message ID: ${m.id}` });
    if (atts.length) e.addFields({ name: 'Attachments', value: truncate(atts.join('\n'), 1000) });
    logger.log(m.guild.id, 'message', e, { ignoreIds: [m.channelId, authorId] });
  });

  on('messageUpdate', async (oldM, newM) => {
    if (!newM.guild || newM.author?.bot || !settings.logChannelFor(newM.guild.id, 'message')) return;
    if (newM.content == null) return;
    const row = store.find(newM.id);
    const before = oldM.content ?? row?.content;
    if (before == null || before === newM.content) return;
    store.updateContent(newM.id, newM.content);
    const e = author(base(COLORS.warn).setTitle('Message edited'), newM.author).setDescription(`**Channel:** ${newM.channel} • [Jump to message](${newM.url})`)
      .addFields({ name: 'Before', value: truncate(before, 1000) || '*empty*' }, { name: 'After', value: truncate(newM.content, 1000) || '*empty*' });
    logger.log(newM.guild.id, 'message', e, { ignoreIds: [newM.channelId, newM.author.id] });
  });

  on('messageDeleteBulk', (messages, channel) => {
    if (!channel.guild) return;
    const lines = [...messages.values()].reverse().map((m) => {
      const row = store.find(m.id);
      return `${row?.author_name || m.author?.tag || 'Unknown'}: ${truncate(row?.content ?? m.content ?? '', 150)}`;
    });
    for (const m of messages.values()) store.forget(m.id);
    logger.log(channel.guild.id, 'message', base(COLORS.error).setTitle(`${messages.size} messages bulk deleted`).setDescription(`**Channel:** ${channel}\n\`\`\`\n${truncate(lines.join('\n'), 3500).replace(/```/g, "'''")}\n\`\`\``), { ignoreIds: [channel.id] });
  });

  // ---- members ------------------------------------------------------------
  on('guildMemberAdd', (m) => {
    const age = Date.now() - m.user.createdTimestamp;
    const e = author(base(COLORS.ok).setTitle('Member joined'), m.user).setDescription(`${userLine(m.user)}\n**Account created:** ${ts(m.user.createdTimestamp)}${age < 7 * 864e5 ? '\n⚠️ **New account (under 7 days old)**' : ''}`).setThumbnail(m.user.displayAvatarURL());
    logger.log(m.guild.id, 'member', e);
  });

  on('guildMemberRemove', (m) => {
    const roles = m.roles?.cache.filter((r) => r.id !== m.guild.id).map((r) => r.toString()).join(' ');
    const e = author(base(COLORS.error).setTitle('Member left'), m.user).setDescription(`${userLine(m.user)}${m.joinedTimestamp ? `\n**Joined:** ${ts(m.joinedTimestamp)}` : ''}${roles ? `\n**Roles:** ${truncate(roles, 800)}` : ''}`);
    logger.log(m.guild.id, 'member', e);
  });

  on('guildMemberUpdate', (o, n) => {
    if (o.partial) return;
    const g = n.guild.id;
    if (o.nickname !== n.nickname)
      logger.log(g, 'member', author(base(COLORS.info).setTitle('Nickname changed'), n.user).addFields({ name: 'Before', value: o.nickname || '*none*', inline: true }, { name: 'After', value: n.nickname || '*none*', inline: true }), { ignoreIds: [n.id] });
    const added = n.roles.cache.filter((r) => !o.roles.cache.has(r.id));
    const removed = o.roles.cache.filter((r) => !n.roles.cache.has(r.id));
    if (added.size || removed.size) {
      const e = author(base(COLORS.info).setTitle('Member roles updated'), n.user);
      if (added.size) e.addFields({ name: 'Added', value: added.map((r) => r.toString()).join(' ') });
      if (removed.size) e.addFields({ name: 'Removed', value: removed.map((r) => r.toString()).join(' ') });
      logger.log(g, 'role', e, { ignoreIds: [n.id] });
    }
  });

  on('userUpdate', (o, n) => {
    if (o.partial || (o.username === n.username && o.avatar === n.avatar)) return;
    for (const guild of client.guilds.cache.values()) {
      if (!guild.members.cache.has(n.id)) continue;
      const e = author(base(COLORS.info).setTitle(o.username !== n.username ? 'Username changed' : 'Avatar changed'), n);
      if (o.username !== n.username) e.addFields({ name: 'Before', value: o.username, inline: true }, { name: 'After', value: n.username, inline: true });
      logger.log(guild.id, 'member', e);
    }
  });

  // ---- channels / roles / server ------------------------------------------
  const kindOf = (c) => ({ [ChannelType.GuildText]: 'Text channel', [ChannelType.GuildVoice]: 'Voice channel', [ChannelType.GuildCategory]: 'Category', [ChannelType.GuildAnnouncement]: 'Announcement channel', [ChannelType.GuildForum]: 'Forum' }[c.type] || 'Channel');
  on('channelCreate', (c) => c.guild && logger.log(c.guild.id, 'channel', base(COLORS.ok).setTitle(`${kindOf(c)} created`).setDescription(`${c} (\`${c.name}\`)`).setFooter({ text: `ID: ${c.id}` })));
  on('channelDelete', (c) => c.guild && logger.log(c.guild.id, 'channel', base(COLORS.error).setTitle(`${kindOf(c)} deleted`).setDescription(`\`#${c.name}\``).setFooter({ text: `ID: ${c.id}` })));
  on('channelUpdate', (o, n) => {
    if (!n.guild) return;
    const diffs = [];
    if (o.name !== n.name) diffs.push(`**Name:** \`${o.name}\` → \`${n.name}\``);
    if (o.topic !== n.topic) diffs.push(`**Topic:** ${truncate(o.topic || 'none', 200)} → ${truncate(n.topic || 'none', 200)}`);
    if (o.rateLimitPerUser !== n.rateLimitPerUser) diffs.push(`**Slowmode:** ${o.rateLimitPerUser}s → ${n.rateLimitPerUser}s`);
    if (o.nsfw !== n.nsfw) diffs.push(`**NSFW:** ${o.nsfw} → ${n.nsfw}`);
    if (diffs.length) logger.log(n.guild.id, 'channel', base(COLORS.warn).setTitle(`${kindOf(n)} updated`).setDescription(`${n}\n${diffs.join('\n')}`).setFooter({ text: `ID: ${n.id}` }));
  });

  on('roleCreate', (r) => logger.log(r.guild.id, 'role', base(COLORS.ok).setTitle('Role created').setDescription(`${r} (\`${r.name}\`)`).setFooter({ text: `ID: ${r.id}` })));
  on('roleDelete', (r) => logger.log(r.guild.id, 'role', base(COLORS.error).setTitle('Role deleted').setDescription(`\`${r.name}\``).setFooter({ text: `ID: ${r.id}` })));
  on('roleUpdate', (o, n) => {
    const diffs = [];
    if (o.name !== n.name) diffs.push(`**Name:** \`${o.name}\` → \`${n.name}\``);
    if (o.color !== n.color) diffs.push(`**Color:** #${o.color.toString(16).padStart(6, '0')} → #${n.color.toString(16).padStart(6, '0')}`);
    if (!o.permissions.equals(n.permissions)) {
      const a = n.permissions.missing(o.permissions);
      const r = o.permissions.missing(n.permissions);
      if (a.length) diffs.push(`**Permissions added:** ${a.join(', ')}`);
      if (r.length) diffs.push(`**Permissions removed:** ${r.join(', ')}`);
    }
    if (diffs.length) logger.log(n.guild.id, 'role', base(COLORS.warn).setTitle('Role updated').setDescription(`${n}\n${truncate(diffs.join('\n'), 3500)}`).setFooter({ text: `ID: ${n.id}` }));
  });

  on('guildUpdate', (o, n) => {
    const diffs = [];
    if (o.name !== n.name) diffs.push(`**Name:** ${o.name} → ${n.name}`);
    if (o.icon !== n.icon) diffs.push('**Icon changed**');
    if (o.verificationLevel !== n.verificationLevel) diffs.push(`**Verification level:** ${o.verificationLevel} → ${n.verificationLevel}`);
    if (diffs.length) logger.log(n.id, 'server', base(COLORS.warn).setTitle('Server updated').setDescription(diffs.join('\n')));
  });

  on('emojiCreate', (e) => logger.log(e.guild.id, 'server', base(COLORS.ok).setTitle('Emoji created').setDescription(`${e} \`:${e.name}:\``)));
  on('emojiDelete', (e) => logger.log(e.guild.id, 'server', base(COLORS.error).setTitle('Emoji deleted').setDescription(`\`:${e.name}:\``)));

  // ---- voice ---------------------------------------------------------------
  on('voiceStateUpdate', (o, n) => {
    if (o.channelId === n.channelId || !n.member) return;
    const g = n.guild.id;
    const text = !o.channelId ? `joined ${n.channel}` : !n.channelId ? `left ${o.channel}` : `moved from ${o.channel} to ${n.channel}`;
    logger.log(g, 'voice', author(base(!o.channelId ? COLORS.ok : !n.channelId ? COLORS.error : COLORS.info).setTitle('Voice'), n.member.user).setDescription(`${n.member} ${text}`), { ignoreIds: [n.id] });
  });

  // ---- invites -------------------------------------------------------------
  on('inviteCreate', (i) => i.guild && logger.log(i.guild.id, 'invite', base(COLORS.ok).setTitle('Invite created').setDescription(`\`${i.code}\` to ${i.channel} by ${i.inviter ?? 'unknown'}${i.maxUses ? ` • max ${i.maxUses} uses` : ''}`)));
  on('inviteDelete', (i) => i.guild && logger.log(i.guild.id, 'invite', base(COLORS.error).setTitle('Invite deleted').setDescription(`\`${i.code}\` in ${i.channel}`)));
}

module.exports = { start };

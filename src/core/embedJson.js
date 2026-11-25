'use strict';

const { EmbedBuilder } = require('discord.js');

/** Accepts Discohook-style {content, username, avatar_url, embeds:[]}, {embeds:[]}, a single embed object, or an embed array. */
function parsePayload(text) {
  let raw = text.trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
  let data;
  try {
    data = JSON.parse(raw);
  } catch (e) {
    return { error: `That isn't valid JSON (${e.message}).` };
  }
  if (Array.isArray(data)) data = { embeds: data };
  else if (!data.embeds && !data.content && (data.title || data.description || data.fields || data.image || data.author)) data = { embeds: [data] };
  const embeds = (data.embeds || []).slice(0, 10).map(toEmbed);
  if (!embeds.length && !data.content) return { error: 'Nothing to send: add `content` and/or `embeds`.' };
  return { content: data.content || undefined, embeds, username: data.username, avatarURL: data.avatar_url || data.avatarURL };
}

function toEmbed(e) {
  const b = new EmbedBuilder();
  if (e.title) b.setTitle(String(e.title).slice(0, 256));
  if (e.url) b.setURL(e.url);
  if (e.description) b.setDescription(String(e.description).slice(0, 4096));
  if (e.color !== undefined) b.setColor(typeof e.color === 'string' ? parseInt(e.color.replace('#', ''), 16) : e.color);
  if (e.timestamp) b.setTimestamp(e.timestamp === true ? new Date() : new Date(e.timestamp));
  if (e.footer?.text) b.setFooter({ text: String(e.footer.text).slice(0, 2048), iconURL: e.footer.icon_url });
  if (e.image?.url) b.setImage(e.image.url);
  if (e.thumbnail?.url) b.setThumbnail(e.thumbnail.url);
  if (e.author?.name) b.setAuthor({ name: String(e.author.name).slice(0, 256), url: e.author.url, iconURL: e.author.icon_url });
  if (Array.isArray(e.fields)) b.addFields(e.fields.slice(0, 25).map((f) => ({ name: String(f.name).slice(0, 256), value: String(f.value).slice(0, 1024), inline: Boolean(f.inline) })));
  return b;
}

module.exports = { parsePayload };

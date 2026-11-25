'use strict';

const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } = require('discord.js');
const { extractId } = require('../../core/parse');
const { ok } = require('../../core/embeds');

const field = (id, label, style, { value, required = false, max = 1000, placeholder } = {}) =>
  new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style).setRequired(required).setMaxLength(max).setValue(value || '').setPlaceholder(placeholder || ''));

function render(s) {
  const e = new EmbedBuilder();
  if (s.title) e.setTitle(s.title);
  if (s.description) e.setDescription(s.description);
  if (s.color) e.setColor(s.color);
  if (s.footer) e.setFooter({ text: s.footer });
  if (s.author) e.setAuthor({ name: s.author });
  if (s.image) e.setImage(s.image);
  if (s.thumbnail) e.setThumbnail(s.thumbnail);
  if (!s.title && !s.description && !s.image && !s.author && !s.footer) e.setDescription('*Empty embed — use the buttons below to fill it in.*');
  return e;
}

const rows = (disabled = false) => [
  new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('text').setLabel('Title & text').setStyle(ButtonStyle.Primary).setDisabled(disabled),
    new ButtonBuilder().setCustomId('style').setLabel('Color / footer / author').setStyle(ButtonStyle.Secondary).setDisabled(disabled),
    new ButtonBuilder().setCustomId('images').setLabel('Images').setStyle(ButtonStyle.Secondary).setDisabled(disabled)
  ),
  new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('send').setLabel('Send').setStyle(ButtonStyle.Success).setDisabled(disabled),
    new ButtonBuilder().setCustomId('cancel').setLabel('Cancel').setStyle(ButtonStyle.Danger).setDisabled(disabled)
  )
];

async function modal(i, id, title, inputs) {
  await i.showModal(new ModalBuilder().setCustomId(`${id}:${i.id}`).setTitle(title).addComponents(...inputs));
  return i.awaitModalSubmit({ time: 5 * 60000, filter: (m) => m.customId === `${id}:${i.id}` && m.user.id === i.user.id }).catch(() => null);
}

module.exports = {
  name: 'embed', aliases: ['eb', 'embedbuilder'], level: 'admin', usage: 'embed [#channel]',
  description: 'Interactive embed builder with live preview. Opens buttons and forms; Send posts it.',
  async run(ctx) {
    const id = extractId(ctx.args);
    const target = (id && ctx.guild.channels.cache.get(id)) || ctx.channel;
    const s = { color: 0x5865f2 };
    const panel = await ctx.channel.send({ content: `**Embed builder** — posting to ${target}`, embeds: [render(s)], components: rows(), allowedMentions: { parse: [] } });
    const collector = panel.createMessageComponentCollector({ filter: (i) => i.user.id === ctx.author.id, time: 15 * 60000 });

    collector.on('collect', async (i) => {
      try {
        if (i.customId === 'cancel') {
          collector.stop('cancel');
          return i.update({ content: 'Embed builder cancelled.', embeds: [], components: [] });
        }
        if (i.customId === 'send') {
          const perms = target.permissionsFor(ctx.guild.members.me);
          if (!perms?.has(['ViewChannel', 'SendMessages', 'EmbedLinks'])) return i.reply({ content: `❌ I can't send embeds in ${target}.`, ephemeral: true });
          await target.send({ embeds: [render(s)], allowedMentions: { parse: [] } });
          collector.stop('sent');
          return i.update({ content: ok(`Embed sent to #${target.name}.`), embeds: [], components: [] });
        }
        if (i.customId === 'text') {
          const m = await modal(i, 'text', 'Title & text', [field('title', 'Title', TextInputStyle.Short, { value: s.title, max: 256 }), field('description', 'Description', TextInputStyle.Paragraph, { value: s.description, max: 4000 })]);
          if (!m) return;
          s.title = m.fields.getTextInputValue('title') || undefined;
          s.description = m.fields.getTextInputValue('description') || undefined;
          return m.update({ embeds: [render(s)] });
        }
        if (i.customId === 'style') {
          const m = await modal(i, 'style', 'Color, footer & author', [
            field('color', 'Color (hex, e.g. #ff0000)', TextInputStyle.Short, { value: s.color ? '#' + s.color.toString(16).padStart(6, '0') : '', max: 7 }),
            field('footer', 'Footer', TextInputStyle.Short, { value: s.footer, max: 2000 }),
            field('author', 'Author name', TextInputStyle.Short, { value: s.author, max: 256 })
          ]);
          if (!m) return;
          const c = m.fields.getTextInputValue('color').replace('#', '');
          s.color = /^[0-9a-f]{6}$/i.test(c) ? parseInt(c, 16) : s.color;
          s.footer = m.fields.getTextInputValue('footer') || undefined;
          s.author = m.fields.getTextInputValue('author') || undefined;
          return m.update({ embeds: [render(s)] });
        }
        if (i.customId === 'images') {
          const m = await modal(i, 'images', 'Images', [
            field('image', 'Large image URL', TextInputStyle.Short, { value: s.image, max: 500, placeholder: 'https://…' }),
            field('thumbnail', 'Thumbnail URL', TextInputStyle.Short, { value: s.thumbnail, max: 500, placeholder: 'https://…' })
          ]);
          if (!m) return;
          const url = (v) => (/^https?:\/\//i.test(v) ? v : undefined);
          s.image = url(m.fields.getTextInputValue('image'));
          s.thumbnail = url(m.fields.getTextInputValue('thumbnail'));
          return m.update({ embeds: [render(s)] });
        }
      } catch (err) {
        console.warn('[embed builder]', err.message);
      }
    });
    collector.on('end', (_c, reason) => {
      if (reason === 'time') panel.edit({ content: 'Embed builder timed out.', components: rows(true) }).catch(() => {});
    });
  }
};

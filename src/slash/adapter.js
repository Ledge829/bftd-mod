'use strict';

const crypto = require('crypto');
const registry = require('../core/registry');
const { hasLevel } = require('../core/permissions');
const { makeContext } = require('../core/context');
const settings = require('../core/settings');
const logger = require('../core/logger');
const { base, COLORS } = require('../core/embeds');
const { truncate } = require('../core/parse');
const { get, run } = require('../db/database');
const config = require('../config');
const specs = require('./specs');

const { T, mention } = specs;
const cut = (s, n) => truncate(s || '-', n);

function optionJson(op) {
  const j = { type: T[op.type], name: op.name, description: cut(op.description, 100) };
  if (op.required) j.required = true;
  if (op.choices) j.choices = op.choices;
  if (op.min !== undefined) j[op.type === 'int' || op.type === 'number' ? 'min_value' : 'min_length'] = op.min;
  if (op.max !== undefined) j[op.type === 'int' || op.type === 'number' ? 'max_value' : 'max_length'] = op.max;
  return j;
}
const ordered = (opts) => [...opts.filter((o) => o.required), ...opts.filter((o) => !o.required)].map(optionJson);

/** Raw API payload for every command that has a spec. */
function buildDefinitions() {
  return registry.all().map((cmd) => {
    const spec = specs[cmd.name];
    if (!spec) throw new Error(`No slash spec for command "${cmd.name}"`);
    const description = cut((cmd.description || cmd.name).split(/(?<=\.)\s/)[0], 100);
    const def = { name: cmd.name, description, dm_permission: false };
    def.options = spec.subs ? spec.subs.map((s) => ({ type: 1, name: s.name, description: cut(s.description, 100), options: ordered(s.options) })) : ordered(spec.options || []);
    return def;
  });
}

/** Translate slash options into the exact string the prefix parser expects. */
function argsFrom(interaction, spec) {
  const sub = spec.subs ? interaction.options.getSubcommand() : null;
  const opts = sub ? spec.subs.find((s) => s.name === sub).options : spec.options;
  const v = {};
  for (const op of opts) {
    const raw = interaction.options.get(op.name);
    if (raw == null || raw.value === undefined) continue;
    v[op.name] = op.type in mention ? mention[op.type](raw.value) : String(raw.value);
  }
  if (sub) {
    // Sub-command specs map straight onto "<sub> <args…>"; logs ignore takes channel or user.
    const vals = opts.map((o) => v[o.name]).filter(Boolean);
    return [sub === 'view' ? '' : sub, ...vals].filter(Boolean).join(' ');
  }
  return spec.build ? spec.build(v) : '';
}

async function handle(client, interaction) {
  if (!interaction.guild || !interaction.isChatInputCommand()) return;
  if (config.guildId && interaction.guild.id !== config.guildId) return;
  const command = registry.find(interaction.commandName);
  const spec = specs[interaction.commandName];
  if (!command || !spec) return;

  const member = interaction.member?.roles?.cache ? interaction.member : await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
  if (!hasLevel(member, command.level)) return interaction.reply({ content: "❌ You don't have permission to use this command.", ephemeral: true }).catch(() => {});

  const ephemeral = Boolean(spec.ephemeral);
  await interaction.deferReply({ ephemeral }).catch(() => {});
  const args = argsFrom(interaction, spec);
  const prefix = settings.getPrefix(interaction.guild.id);

  let replied = false;
  const wrap = (m) => ({ id: m?.id, createdTimestamp: Date.now(), edit: (p) => interaction.editReply(p), delete: () => interaction.deleteReply().catch(() => {}) });
  const respond = async (content) => {
    const payload = { allowedMentions: { parse: [] }, ...(typeof content === 'string' ? { content } : content) };
    if (!replied) {
      replied = true;
      return wrap(await interaction.editReply(payload));
    }
    return wrap(await interaction.followUp({ ...payload, ephemeral }));
  };

  const message = {
    content: `${prefix}${command.name} ${args}`, id: interaction.id, guild: interaction.guild, member, channel: interaction.channel, channelId: interaction.channelId,
    author: interaction.user, createdTimestamp: interaction.createdTimestamp, attachments: { size: 0 }, mentions: { users: new Map() },
    delete: async () => {}, reply: (p) => respond(p)
  };
  const ctx = makeContext(client, message, prefix, command, args);
  ctx.reply = respond;
  ctx.error = async (text) => {
    if (!replied) {
      replied = true;
      return interaction.editReply({ content: `❌ ${text}` }).catch(() => {});
    }
    return interaction.followUp({ content: `❌ ${text}`, ephemeral: true }).catch(() => {});
  };

  try {
    await command.run(ctx);
    if (!replied) await interaction.deleteReply().catch(() => {});
    if (command.level !== 'everyone')
      logger.log(interaction.guild.id, 'command', base(COLORS.info).setAuthor({ name: interaction.user.tag, iconURL: interaction.user.displayAvatarURL() })
        .setDescription(`Used \`/${command.name}${args ? ' ' + truncate(args, 250) : ''}\` in ${interaction.channel}`).setFooter({ text: `User ID: ${interaction.user.id}` }), { ignoreIds: [interaction.channelId] });
  } catch (err) {
    if (err.userMessage) await ctx.error(err.userMessage);
    else {
      console.error(`[slash:${command.name}]`, err);
      await ctx.error(err.code === 50013 || err.code === 50001 ? "I don't have permission to do that." : `Something went wrong: ${truncate(err.message, 150)}`);
    }
  }
}

/** Registers commands with Discord only when the definitions changed (or FORCE_DEPLOY=1). */
async function register(client) {
  const defs = buildDefinitions();
  const hash = crypto.createHash('sha1').update(JSON.stringify(defs) + (config.guildId || 'global')).digest('hex');
  const row = get("SELECT value FROM kv WHERE key = 'slash_hash'");
  if (row?.value === hash && process.env.FORCE_DEPLOY !== '1') return console.log('[slash] Definitions unchanged, skipping registration.');
  if (config.guildId) {
    const guild = client.guilds.cache.get(config.guildId) || (await client.guilds.fetch(config.guildId));
    await guild.commands.set(defs);
  } else {
    await client.application.commands.set(defs);
  }
  run("INSERT INTO kv (key, value) VALUES ('slash_hash', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", hash);
  console.log(`[slash] Registered ${defs.length} slash commands${config.guildId ? ' to guild' : ' globally'}.`);
}

module.exports = { handle, register, buildDefinitions, argsFrom };

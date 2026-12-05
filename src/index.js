'use strict';

const { Client, GatewayIntentBits: I, Partials, Options, ActivityType } = require('discord.js');
const config = require('./config');

if (!config.token) {
  console.error('[boot] DISCORD_TOKEN is not set.');
  process.exit(1);
}

const db = require('./db/database');
const registry = require('./core/registry');
const logger = require('./core/logger');
const handler = require('./core/commandHandler');
const afk = require('./modules/afk');
const store = require('./modules/messageStore');
const scheduler = require('./modules/scheduler');
const automod = require('./modules/automod/engine');
const counter = require('./modules/messageCounter');
counter.load();

const client = new Client({
  intents: [I.Guilds, I.GuildMembers, I.GuildMessages, I.MessageContent, I.GuildModeration, I.GuildVoiceStates, I.GuildInvites, I.GuildExpressions],
  partials: [Partials.Message, Partials.Channel, Partials.GuildMember, Partials.User],
  allowedMentions: { parse: [], repliedUser: false },
  makeCache: Options.cacheWithLimits({
    ...Options.DefaultMakeCacheSettings,
    MessageManager: 0, ReactionManager: 0, PresenceManager: 0, StageInstanceManager: 0, ThreadMemberManager: 0, GuildScheduledEventManager: 0
  }),
  sweepers: { ...Options.DefaultSweeperSettings, users: { interval: 3600, filter: () => (u) => !u.bot && u.id !== client.user.id } }
});

console.log(`[boot] ${registry.load()} commands loaded • database: ${db.file}`);
afk.load();

client.once('clientReady', () => {
  console.log(`[boot] Logged in as ${client.user.tag} in ${client.guilds.cache.size} server(s)`);
  client.user.setPresence({ activities: [{ name: '?help | BFTD', type: ActivityType.Watching }] });
  logger.init(client);
  store.start();
  scheduler.start(client);
  counter.start(client).catch((e) => console.error('[messageCounter] start failed:', e));
  client.on('shardResume', () => counter.resync(client));
  client.on('shardReady', () => counter.resync(client));
  require('./slash/adapter').register(client).catch((e) => console.error('[slash] registration failed:', e.message));
  require('./modules/logEvents').start(client);
  require('./modules/auditWatcher').start(client);
  const jail = require('./modules/jail');
  client.on('guildMemberAdd', (m) => jail.onMemberAdd(m).catch(() => {}));
  client.on('channelCreate', (c) => jail.onChannelCreate(c).catch(() => {}));
});

client.on('messageCreate', async (message) => {
  try {
    if (!message.guild || message.author.bot) return;
    if (config.guildId && message.guild.id !== config.guildId) return;
    counter.onMessage(message);
    if (automod.check(message)) return;
    const handled = await handler.handle(client, message);
    const prefix = require('./core/settings').getPrefix(message.guild.id);
    const isAfkCommand = handled && /^afk(\s|$)/i.test(message.content.slice(prefix.length));
    await afk.onMessage(message, { isAfkCommand });
  } catch (err) {
    console.error('[messageCreate]', err);
  }
});

client.on('messageUpdate', (o, n) => {
  try {
    if (!config.guildId || n.guild?.id === config.guildId) automod.checkEdit(o, n);
  } catch (err) {
    console.error('[automod:edit]', err);
  }
});

client.on('interactionCreate', (i) => {
  if (i.isChatInputCommand()) require('./slash/adapter').handle(client, i).catch((e) => console.error('[interaction]', e));
});

client.on('error', (e) => console.error('[client]', e));
process.on('unhandledRejection', (e) => console.error('[unhandledRejection]', e));
process.on('uncaughtException', (e) => console.error('[uncaughtException]', e));

let closing = false;
async function shutdown(sig) {
  if (closing) return;
  closing = true;
  console.log(`[boot] ${sig} received, saving and shutting down…`);
  try {
    store.flush();
    counter.flush();
    await logger.flush();
  } catch {
    /* best effort */
  }
  db.close();
  client.destroy();
  process.exit(0);
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

client.login(config.token);

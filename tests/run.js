'use strict';
process.env.DB_FILE = ':memory:';
process.env.DISCORD_TOKEN = 'x';
const assert = require('assert');
const registry = require('../src/core/registry');
const n = registry.load();
console.log(`loaded ${n} commands`);
const settings = require('../src/core/settings');
const logger = require('../src/core/logger');
const handler = require('../src/core/commandHandler');
const cases = require('../src/core/cases');
const afk = require('../src/modules/afk');
const { P } = { P: require('discord.js').PermissionFlagsBits };

const sent = [];
const chan = { id: 'c1', isTextBased: () => true, send: async (p) => { sent.push(p); return { id: 'm', channelId: 'c1', createdTimestamp: Date.now(), edit: async () => {}, delete: async () => {} }; }, isThread: () => false };
const bans = [];
const users = { '222222222222222222': { id: '222222222222222222', tag: 'victim#0', username: 'victim', bot: false, send: async () => {}, displayAvatarURL: () => '' } };
const guild = {
  id: 'g1', name: 'BFTD', ownerId: 'owner', channels: { cache: new Map([['c1', chan]]) }, roles: { cache: new Map() },
  members: { me: { roles: { highest: { comparePositionTo: () => 1 } }, permissions: { has: () => true } },
    fetch: async (id) => { if (id === 'mod1') return modMember; if (id in users) return Object.assign(Object.create(null), { id, user: users[id], guild, roles: { highest: { comparePositionTo: () => -1 }, cache: { some: () => false } }, permissions: { has: () => false }, kick: async () => {}, timeout: async () => {}, isCommunicationDisabled: () => false }); throw Object.assign(new Error('x'), { code: 10007 }); },
    ban: async (id, o) => bans.push([id, o]), unban: async () => {} },
  bans: { fetch: async () => ({}) }
};
const modMember = { id: 'mod1', guild, roles: { highest: { comparePositionTo: () => 1 }, cache: { some: () => false } }, permissions: { has: (f) => f === P.BanMembers || f === P.KickMembers } };
const plain = { id: 'u9', guild, roles: { highest: { comparePositionTo: () => 0 }, cache: { some: () => false } }, permissions: { has: () => false } };
const client = { user: { id: 'bot' }, users: { fetch: async (id) => { if (users[id]) return users[id]; throw new Error('nf'); } }, channels: { cache: new Map([['c1', chan]]) }, ws: { ping: 1 } };
logger.init(client);
settings.setLogChannel('g1', 'moderation', 'c1');

const msg = (content, member, id = 'a1') => ({ content, guild, member, channel: chan, channelId: 'c1', id: 'x' + Math.random(), author: { id: member.id, tag: member.id + '#0', username: member.id, bot: false, displayAvatarURL: () => '' }, reply: async (p) => { sent.push(p); return { delete: async () => {} }; }, delete: async () => {}, mentions: { users: new Map() }, attachments: new Map() });

(async () => {
  // permission silence
  sent.length = 0;
  assert.equal(await handler.handle(client, msg('?ban 222222222222222222 spam', plain)), true);
  assert.equal(sent.length, 0, 'unauthorised user gets no reply');

  // ban by mod
  await handler.handle(client, msg('?ban 222222222222222222 -d 3 being rude', modMember));
  assert.equal(bans.length, 1); assert.equal(bans[0][1].deleteMessageSeconds, 3 * 86400);
  assert.ok(sent.some((p) => typeof p.content === 'string' && p.content.includes('was banned')), 'confirmation sent');
  assert.equal(cases.userCases('g1', '222222222222222222')[0].type, 'ban');

  // warn + warnings
  await handler.handle(client, msg('?warn 222222222222222222 stop', modMember));
  assert.equal(cases.countWarns('g1', '222222222222222222'), 1);
  // missing reason
  sent.length = 0;
  await handler.handle(client, msg('?warn 222222222222222222', modMember));
  assert.ok(sent.some((p) => String(p.content).includes('reason is required')));

  // prefix change (admin only: mod must be silently ignored)
  await handler.handle(client, msg('?prefix !', modMember));
  assert.equal(settings.getPrefix('g1'), '?');
  const admin = { ...modMember, permissions: { has: () => true } };
  await handler.handle(client, msg('?prefix !', admin));
  assert.equal(settings.getPrefix('g1'), '!');
  assert.equal(await handler.handle(client, msg('?ping', plain)), false, 'old prefix no longer works');
  assert.equal(await handler.handle(client, msg('!afk gone fishing', plain)), true);

  // afk
  afk.set('g1', 'u9', 'brb <@123456789012345678> @everyone');
  const { row } = afk.clear('g1', 'u9');
  assert.ok(row.reason.includes('@​everyone') && !row.reason.includes('<@'));

  // ---- slash ----
  const slash = require('../src/slash/adapter');
  const defs = slash.buildDefinitions();
  assert.equal(defs.length, registry.all().length, 'every command has a slash definition');
  assert.ok(defs.length <= 100);
  for (const d of defs) {
    assert.match(d.name, /^[\w-]{1,32}$/); assert.ok(d.description.length >= 1 && d.description.length <= 100, d.name);
    for (const op of d.options) { assert.ok(op.description.length <= 100, d.name + '.' + op.name); for (const x of op.options || []) assert.ok(x.description.length <= 100); }
    const flat = d.options.filter((x) => x.type !== 1); assert.ok(flat.length <= 25);
    let seenOpt = false; for (const x of flat) { if (!x.required) seenOpt = true; else assert.ok(!seenOpt, d.name + ' required after optional'); }
  }
  const fake = (name, vals, sub) => ({ commandName: name, options: { getSubcommand: () => sub, get: (n) => (n in vals ? { value: vals[n] } : null) } });
  const specs = require('../src/slash/specs');
  assert.equal(slash.argsFrom(fake('ban', { user: '222222222222222222', delete_days: 3, reason: 'rude' }), specs.ban), '<@222222222222222222> -d 3 rude');
  assert.equal(slash.argsFrom(fake('mute', { user: '1', duration: '10m' }), specs.mute), '<@1> 10m');
  assert.equal(slash.argsFrom(fake('logs', { category: 'message', channel: '5' }, 'set'), specs.logs), 'set message <#5>');
  assert.equal(slash.argsFrom(fake('webhook', { message: 'hi', username: 'Bob', channel: '5' }), specs.webhook), '<#5> name=Bob | hi');
  assert.equal(slash.argsFrom(fake('purge', { amount: 10, contains: 'spam' }), specs.purge), '10 contains spam');

  // full slash round trip: /warn
  const replies = [];
  const inter = { guild, user: modMember.user || { id: 'mod1', tag: 'mod#0', username: 'mod', displayAvatarURL: () => '' }, member: modMember, channel: chan, channelId: 'c1', id: 'i1', createdTimestamp: Date.now(), commandName: 'warn',
    isChatInputCommand: () => true, deferReply: async () => {}, editReply: async (p) => { replies.push(p); return { id: 'r' }; }, followUp: async (p) => { replies.push(p); return { id: 'r2' }; }, deleteReply: async () => {}, reply: async (p) => replies.push(p),
    options: { getSubcommand: () => null, get: (n) => ({ user: { value: '222222222222222222' }, reason: { value: 'slash warn' } }[n] ?? null) } };
  await slash.handle(client, inter);
  assert.ok(replies.some((r) => String(r.content).includes('was warned')), 'slash warn replied: ' + JSON.stringify(replies));
  assert.equal(cases.countWarns('g1', '222222222222222222'), 2);
  // slash denial
  replies.length = 0;
  await slash.handle(client, { ...inter, member: plain, user: { id: 'u9' } });
  assert.ok(String(replies[0].content).includes("don't have permission") && replies[0].ephemeral);

  // ---- jail ----
  class Coll extends Map { some(fn) { for (const [k, v] of this) if (fn(v, k)) return true; return false; } filter(fn) { const c = new Coll(); for (const [k, v] of this) if (fn(v, k)) c.set(k, v); return c; } map(fn) { return [...this].map(([k, v]) => fn(v, k)); } }
  const role = (id, opts = {}) => ({ id, name: id, managed: false, comparePositionTo: () => -1, ...opts });
  const jr = role('JAIL');
  guild.roles.cache.set('JAIL', jr); guild.roles.cache.set('R1', role('R1')); guild.roles.cache.set('R2', role('R2')); guild.roles.cache.set('BOOST', role('BOOST', { managed: true }));
  settings.update('g1', 'jail_role_id', 'JAIL');
  let applied = null;
  const target = { id: '333333333333333333', guild, user: { id: '333333333333333333', tag: 't#0', send: async () => {}, displayAvatarURL: () => '' },
    roles: { cache: new Coll([['g1', role('g1')], ['R1', guild.roles.cache.get('R1')], ['R2', guild.roles.cache.get('R2')], ['BOOST', guild.roles.cache.get('BOOST')]]), set: async (ids) => { applied = ids; } }, voice: {} };
  const jailMod = require('../src/modules/jail');
  const c = await jailMod.jail(guild, target, { id: 'mod1', tag: 'mod#0' }, 'test', null);
  assert.deepEqual(applied.sort(), ['BOOST', 'JAIL'], 'only sticky + jail role remain');
  assert.deepEqual(JSON.parse(jailMod.getJail('g1', target.id).roles).sort(), ['R1', 'R2']);
  await assert.rejects(jailMod.jail(guild, target, { id: 'mod1' }, 'again', null), /already jailed/);
  guild.members.fetch = ((orig) => async (id) => (id === target.id ? Object.assign(target, { roles: { ...target.roles, cache: new Coll([['BOOST', guild.roles.cache.get('BOOST')], ['JAIL', jr]]) } }) : orig(id)))(guild.members.fetch);
  await jailMod.unjail(guild, target.id, { id: 'mod1', tag: 'mod#0' }, 'done', target.user);
  assert.deepEqual(applied.sort(), ['BOOST', 'R1', 'R2'], 'roles restored, jail role removed');
  assert.equal(jailMod.getJail('g1', target.id), null);


  // ---- automod ----
  const acfg = require('../src/modules/automod/config');
  const engine = require('../src/modules/automod/engine');
  guild.client = client;
  const CH = '555555555555555555';
  guild.channels.cache.set(CH, { id: CH, parentId: null, isTextBased: () => true, permissionsFor: () => ({ has: () => true }), name: 'trading' });
  const fm = (content, member = plain, extra = {}) => {
    const m = { id: 'm' + Math.random(), content, guild, member, author: { id: member.id, tag: 'x#0', bot: false, displayAvatarURL: () => '' }, channelId: CH, channel: { id: CH, parentId: null, send: async () => ({ delete: async () => {} }) },
      type: 0, webhookId: null, attachments: { size: 0 }, stickers: { size: 0 }, embeds: [], mentions: { users: { size: 0 }, roles: { size: 0 }, everyone: false }, deleted: false, delete: async () => { m.deleted = true; }, ...extra };
    return m;
  };
  const flagged = (content, member, extra) => { const m = fm(content, member, extra); return engine.check(m); };

  assert.equal(flagged('anything'), false, 'inactive config is a no-op');

  // channel rule: emoji only, set through the real command
  await handler.handle(client, msg(`!channelrule set <#${CH}> emojionly`, admin));
  assert.ok(acfg.listChannelRules('g1', CH).length === 1, 'channelrule set via command');
  for (const ok_ of ['🔥🔥', '🔥 🔥', '<:fruit:123456789012345678>', '1️⃣', '👍🏽', '🇺🇸', '❤️']) assert.equal(flagged(ok_), false, 'allowed: ' + ok_);
  for (const bad of ['hello', '🔥 hi', 'a', '🔥​x', '.', '🔥 https://x.com']) assert.equal(flagged(bad), true, 'blocked: ' + bad);
  assert.equal(flagged('🔥', plain, { attachments: { size: 1 } }), true, 'attachment in emoji-only channel is blocked');
  // staff exempt by default; strict when turned off
  assert.equal(flagged('hello', modMember), false, 'staff exempt');
  acfg.setStaffExempt('g1', false);
  assert.equal(flagged('hello', modMember), true, 'staff filtered when exemption is off');
  acfg.setStaffExempt('g1', true);
  // edit bypass
  const edited = fm('hello');
  engine.checkEdit({ content: '🔥' }, edited);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(edited.deleted, true, 'editing in disallowed text is caught');
  acfg.removeChannelRule('g1', CH);
  assert.equal(flagged('hello'), false);

  // other channel rules
  acfg.setChannelRule('g1', CH, 'mediaonly'); assert.equal(flagged('text only'), true); assert.equal(flagged('pic', plain, { attachments: { size: 1 } }), false);
  acfg.removeChannelRule('g1', CH);
  acfg.setChannelRule('g1', CH, 'minlength', '10'); assert.equal(flagged('short'), true); assert.equal(flagged('long enough message'), false);
  acfg.removeChannelRule('g1', CH);
  await handler.handle(client, msg(`!channelrule set <#${CH}> maxlines 3`, admin));
  assert.equal(flagged('a\nb\nc'), false, '3 lines ok'); assert.equal(flagged('a\nb\nc\nd'), true, '4 lines blocked'); assert.equal(flagged('one line\n\n'), false, 'trailing blank lines ignored');
  acfg.removeChannelRule('g1', CH);
  acfg.setChannelRule('g1', CH, 'regex', '^(wtt|lf)\\b'); assert.equal(flagged('WTT dragon for leopard'), false); assert.equal(flagged('hello'), true);
  acfg.removeChannelRule('g1', CH);

  // banned words incl. evasion
  acfg.setEnabled('g1', 'words', true);
  acfg.addWord('g1', 'fuck'); acfg.addWord('g1', 'kill yourself'); acfg.addWord('g1', '~nigg');
  for (const bad of ['FUCK', 'f u c k', 'fuuuuck', 'fvck'.replace('v', 'u'), 'ｆｕｃｋ', 'fúck', 'f​u​ck', 'what the fuck.', 'kill  yourself', 'k1ll y0urself', 'сuck'.replace('с', 'f')])
    assert.equal(flagged(bad), true, 'word bypass caught: ' + bad);
  for (const good of ['fantastic', 'class', 'truck', 'hello there', 'a funny duck']) assert.equal(flagged(good), false, 'false positive: ' + good);

  // invites incl. obfuscation
  acfg.setEnabled('g1', 'invites', true);
  for (const bad of ['discord.gg/abc123', 'discord . gg / abc123', 'discord(dot)gg/abc123', 'https://discord.com/invite/abc123', 'ｄｉｓｃｏｒｄ.gg/abc123', 'discord​.gg/abc123']) assert.equal(flagged(bad), true, 'invite caught: ' + bad);
  acfg.addList('g1', 'inviteallow', 'bloxfruity');
  assert.equal(flagged('join discord.gg/bloxfruity'), false, 'allowed invite passes');

  // links
  acfg.setEnabled('g1', 'links', true); acfg.addList('g1', 'linkblock', 'evil.com');
  assert.equal(flagged('see http://evil.com/x'), true); assert.equal(flagged('see sub.evil.com'), true); assert.equal(flagged('see good.com'), false);
  acfg.setParam('g1', 'links', 'mode', 'blockall'); acfg.addList('g1', 'linkallow', 'roblox.com');
  assert.equal(flagged('www.roblox.com/games'), false); assert.equal(flagged('good.com'), true);
  acfg.setEnabled('g1', 'links', false);

  // caps / emoji / zalgo / newlines / repeat / mentions
  acfg.setEnabled('g1', 'caps', true); assert.equal(flagged('THIS IS ALL CAPS MESSAGE'), true); assert.equal(flagged('This is fine'), false);
  acfg.setEnabled('g1', 'emoji', true); assert.equal(flagged('🔥'.repeat(11)), true); assert.equal(flagged('🔥'.repeat(3)), false);
  acfg.setEnabled('g1', 'zalgo', true); assert.equal(flagged('h̀́̂̃̄̅̆ello'), true); assert.equal(flagged('héllo'), false);
  acfg.setEnabled('g1', 'newlines', true); assert.equal(flagged('a\n'.repeat(15)), true);
  acfg.setEnabled('g1', 'repeat', true); assert.equal(flagged('a' + 'b'.repeat(20)), true);
  acfg.setEnabled('g1', 'mentions', true); assert.equal(flagged('hi', plain, { mentions: { users: { size: 6 }, roles: { size: 0 }, everyone: false } }), true);

  // spam + duplicates (per-user)
  acfg.setParam('g1', 'spam', 'max', 3); acfg.setEnabled('g1', 'spam', true);
  const spammer = { ...plain, id: 'spam1' };
  const r = [1, 2, 3, 4].map((i) => flagged('msg ' + i, spammer));
  assert.deepEqual(r, [false, false, false, true], 'spam triggers on 4th message in window');
  acfg.setParam('g1', 'duplicates', 'max', 2); acfg.setEnabled('g1', 'duplicates', true);
  const dupe = { ...plain, id: 'dupe1' };
  assert.deepEqual([flagged('same thing', dupe), flagged('Same  thing', dupe), flagged('same thing', dupe)], [false, false, true], 'duplicates (case/space-insensitive)');

  // webhooks/bots are ignored, DMs ignored
  assert.equal(flagged('discord.gg/zzz', plain, { webhookId: '1' }), false);
  assert.equal(engine.check({ ...fm('discord.gg/zzz'), guild: null }), false);

  // punishment: warn action creates a case; warn thresholds escalate
  acfg.setAction('g1', 'invites', 'warn');
  const th = require('../src/modules/thresholds');
  const victim = { ...plain, id: '444444444444444444', user: { id: '444444444444444444', tag: 'v#0', send: async () => {} } };
  const before = cases.countWarns('g1', victim.id);
  flagged('discord.gg/qqq1', victim);
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(cases.countWarns('g1', victim.id), before + 1, 'automod warn recorded as a case');
  th.set('g1', before + 2, 'ban', null);
  const bansBefore = bans.length;
  await require('../src/core/modkit').warn(guild, { id: victim.id, tag: 'v#0', send: async () => {} }, { id: 'mod1', tag: 'm#0' }, 'manual');
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(bans.length, bansBefore + 1, 'warn threshold triggered ban');

  // exempt role
  acfg.setExempt('g1', 'EXROLE', 'role', true);
  const exm = { ...plain, id: 'ex1', roles: { highest: plain.roles.highest, cache: { some: (fn) => fn({ id: 'EXROLE' }) } } };
  assert.equal(flagged('discord.gg/zzz9', exm), false, 'exempt role bypasses automod');
  // exempt channel (automod rules only)
  acfg.setExempt('g1', CH, 'channel', true);
  assert.equal(flagged('discord.gg/zzz9', { ...plain, id: 'ex2' }), false, 'exempt channel');


  // ---- DMs + channel notices ----
  {
    acfg.setExempt('g1', CH, 'channel', false);
    const dms = [];
    const notices = [];
    const dmUser = { id: '666666666666666666', tag: 'dm#0', username: 'dm', bot: false, displayAvatarURL: () => '', send: async (p) => { dms.push(p); } };
    const dmMember = { ...plain, id: dmUser.id, user: dmUser, roles: plain.roles };
    const mk = (content) => fm(content, dmMember, { author: dmUser, channel: { id: CH, name: 'trading', parentId: null, send: async (p) => { notices.push(p); return { delete: async () => {} }; } } });
    acfg.setAction('g1', 'invites', 'delete');
    const m1 = mk('discord.gg/dmtest1');
    assert.equal(engine.check(m1), true);
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(m1.deleted, true);
    assert.equal(dms.length, 1, 'delete-only automod DMs the user');
    assert.ok(dms[0].embeds, 'DM is an embed');
    assert.ok(notices.some((n) => /removed/.test(n.content) && n.content.includes('🚫')), 'channel notice sent');
    // warn action: one DM (from the case), with case number + reason; works even with the DM setting off
    settings.update('g1', 'dm_on_action', 0);
    acfg.setAction('g1', 'invites', 'warn');
    dms.length = 0; notices.length = 0;
    const m2 = mk('discord.gg/dmtest2');
    // bypass the 10s per-user punish cooldown by using a new user id
    dmMember.id = dmUser.id = '777777777777777777';
    const m3 = fm('discord.gg/dmtest3', dmMember, { author: dmUser, channel: { id: CH, name: 'trading', parentId: null, send: async (p) => { notices.push(p); return { delete: async () => {} }; } } });
    engine.check(m3);
    await new Promise((r) => setTimeout(r, 120));
    assert.equal(dms.length, 1, 'automod warn DMs even when DM-on-action is off');
    assert.ok(JSON.stringify(dms[0]).includes('invites are not allowed'), 'DM explains why in plain English');
    assert.ok(notices.some((n) => /warned/.test(n.content)), 'notice says the user was warned');
    // staff punishment via command DMs (setting back on)
    settings.update('g1', 'dm_on_action', 1);
    dms.length = 0;
    users['222222222222222222'].send = async (p) => { dms.push(p); };
    await handler.handle(client, msg('!warn 222222222222222222 breaking rules', modMember));
    assert.equal(dms.length, 1, 'manual warn DMs the user');
  }


  // ---- staff ranks ----
  {
    const ranks = require('../src/core/ranks');
    const perms = require('../src/core/permissions');
    const registry2 = require('../src/core/registry');
    const { GROUPS } = require('../src/core/permGroups');
    const all = new Set(registry2.all().map((c) => c.name));
    for (const [g, d] of Object.entries(GROUPS)) for (const c of d.commands) assert.ok(all.has(c), `group ${g} references real command ${c}`);
    const mkMember = (id, roleIds, native = []) => ({ id, guild, roles: { highest: { comparePositionTo: () => 1 }, cache: new Coll(roleIds.map((r) => [r, { id: r }])) }, permissions: { has: (f) => native.includes(f) } });
    const cmd = (n) => registry2.find(n);
    // build ranks through the real command (as an Administrator)
    const adminM = mkMember('adm', [], [P.Administrator]);
    await handler.handle(client, msg('!ranks create trialmod', adminM));
    await handler.handle(client, msg('!ranks create headmod', adminM));
    guild.roles.cache.set('222000000000000001', { id: '222000000000000001', name: 'Trial Mod' });
    guild.roles.cache.set('222000000000000002', { id: '222000000000000002', name: 'Head Mod' });
    await handler.handle(client, msg('!ranks addrole trialmod <@&222000000000000001>', adminM));
    await handler.handle(client, msg('!ranks addrole headmod <@&222000000000000002>', adminM));
    await handler.handle(client, msg('!ranks preset trialmod trial', adminM));
    await handler.handle(client, msg('!ranks preset headmod head', adminM));
    await handler.handle(client, msg('!ranks grant trialmod purge', adminM));
    assert.deepEqual(ranks.list('g1').map((r) => r.name), ['headmod', 'trialmod']);
    const trial = mkMember('t1', ['222000000000000001']);
    const head = mkMember('h1', ['222000000000000002']);
    assert.equal(perms.canUse(trial, cmd('warn')), true, 'trial can warn');
    assert.equal(perms.canUse(trial, cmd('purge')), true, 'trial granted purge directly');
    assert.equal(perms.canUse(trial, cmd('ban')), false, 'trial cannot ban');
    assert.equal(perms.canUse(trial, cmd('automod')), false, 'trial cannot touch automod');
    assert.equal(perms.canUse(head, cmd('ban')), true, 'head can ban');
    assert.equal(perms.canUse(head, cmd('automod')), true, 'head can configure automod');
    assert.equal(perms.canUse(head, cmd('ranks')), false, 'ranks command is owner/Administrator only');
    assert.equal(perms.canUse(adminM, cmd('ranks')), true);
    assert.equal(perms.canUse(trial, cmd('ping')), true, 'public commands unaffected');
    // a native "mod" (Ban Members) with no rank: allowed in legacy mode, denied in ranks mode
    const nativeMod = mkMember('n1', [], [P.BanMembers]);
    assert.equal(perms.canUse(nativeMod, cmd('ban')), true, 'legacy mode honours native perms');
    await handler.handle(client, msg('!ranks mode ranks', adminM));
    assert.equal(perms.canUse(nativeMod, cmd('ban')), false, 'ranks mode ignores native perms');
    assert.equal(perms.canUse(trial, cmd('warn')), true);
    assert.equal(perms.canUse(adminM, cmd('ban')), true, 'Administrator always allowed');
    assert.equal(perms.isStaff(trial), true); assert.equal(perms.isStaff(nativeMod), false);
    // end-to-end: trial mod's !ban is silently ignored, !warn works
    sent.length = 0;
    await handler.handle(client, msg('!ban 222222222222222222 nope', trial));
    assert.equal(sent.length, 0, 'unauthorised command gets no reply');
    // slash denial uses the same check
    replies.length = 0;
    await slash.handle(client, { ...inter, commandName: 'ban', member: trial, user: { id: 't1' }, options: { getSubcommand: () => null, get: () => null } });
    assert.ok(String(replies[0]?.content).includes("don't have permission"));
    await handler.handle(client, msg('!ranks revoke trialmod purge', adminM));
    assert.equal(perms.canUse(trial, cmd('purge')), false, 'revoke works');
    await handler.handle(client, msg('!ranks mode legacy', adminM));
  }

  // ---- configurable automod messages ----
  {
    const acfg2 = require('../src/modules/automod/config');
    const msgsM = require('../src/modules/automod/messages');
    const adminM = { id: 'adm', guild, roles: plain.roles, permissions: { has: () => true } };
    const mc = '999999999999999999';
    guild.channels.cache.set(mc, { id: mc, parentId: null, name: 'trade2', isTextBased: () => true, permissionsFor: () => ({ has: () => true }) });
    const cfgNow = () => acfg2.get('g1');
    const hitCh = { kind: 'channel', rule: 'emojionly', scope: mc, why: 'x', reason: 'r', duration: 1 };
    // built-in default is friendly, not an incident report
    assert.ok(!/Trigger|Rule:/.test(msgsM.DEFAULTS.dm), 'default DM is no incident report');
    await handler.handle(client, msg(`!automsg set notice channelrules {user} emojis only here!`, adminM));
    await handler.handle(client, msg(`!automsg set dm <#${mc}> Hi {username} — post emojis only in {channel}.\\n{outcome}`, adminM));
    await handler.handle(client, msg('!automsg set notice default Default notice {why}', adminM));
    assert.equal(msgsM.resolve(cfgNow(), 'notice', hitCh), '{user} emojis only here!', 'channelrules beats default');
    assert.ok(msgsM.resolve(cfgNow(), 'dm', hitCh).startsWith('Hi {username}'), 'channel-specific DM wins');
    assert.equal(msgsM.resolve(cfgNow(), 'notice', { kind: 'automod', rule: 'spam' }), 'Default notice {why}');
    await handler.handle(client, msg('!automsg off dm spam', adminM));
    assert.equal(msgsM.resolve(cfgNow(), 'dm', { kind: 'automod', rule: 'spam' }), null, 'off disables');
    await handler.handle(client, msg('!automsg set dm default bad {nonsense}', adminM));
    assert.notEqual(msgsM.resolve(cfgNow(), 'dm', { kind: 'automod', rule: 'invites' }), 'bad {nonsense}', 'unknown placeholder rejected');
    await handler.handle(client, msg('!automsg time 8', adminM));
    assert.equal(cfgNow().noticeSeconds, 8);
    // engine sends the customised texts
    acfg2.setExempt('g1', CH, 'channel', false);
    acfg2.setChannelRule('g1', CH, 'emojionly');
    acfg2.setMessage('g1', `ch:${CH}`, 'notice', '{user} this is the trading rule: emojis only.');
    acfg2.setMessage('g1', `ch:${CH}`, 'dm', 'Custom DM for {username}: {why}. {outcome}');
    const dms2 = []; const notices2 = [];
    const u = { id: '888888888888888888', tag: 'c#0', username: 'cust', bot: false, displayAvatarURL: () => '', send: async (p) => { dms2.push(p); } };
    const cm = fm('typed words', { ...plain, id: u.id, user: u }, { author: u, channel: { id: CH, name: 'trading', parentId: null, send: async (p) => { notices2.push(p); return { delete: async () => {} }; } } });
    assert.equal(engine.check(cm), true);
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(notices2.length, 1); assert.ok(notices2[0].content.includes('this is the trading rule'), 'custom channel notice used');
    assert.ok(JSON.stringify(dms2[0]).includes('Custom DM for cust'), 'custom DM used');
    acfg2.removeChannelRule('g1', CH);
    // preview via slash arg builder
    assert.equal(slash.argsFrom(fake('automsg', { type: 'dm', scope: 'default', text: 'hi {user}' }, 'set'), specs.automsg), 'set dm default hi {user}');
    assert.equal(slash.argsFrom(fake('ranks', { rank: 'trialmod', permissions: 'warns mutes' }, 'grant'), specs.ranks), 'grant trialmod warns mutes');
  }


  // per-mode messages: emojionly and maxlines in the same channel get different notice/DM
  {
    const acfg3 = require('../src/modules/automod/config');
    acfg3.removeMessage('g1', `ch:${CH}`, 'notice'); acfg3.removeMessage('g1', `ch:${CH}`, 'dm');
    const msgsM = require('../src/modules/automod/messages');
    const adminM = { id: 'adm', guild, roles: plain.roles, permissions: { has: () => true } };
    await handler.handle(client, msg(`!automsg set notice emojionly {user} emojis only in here`, adminM));
    await handler.handle(client, msg(`!automsg set notice maxlines {user} keep it under {limit} lines`, adminM));
    await handler.handle(client, msg(`!automsg set dm <#${CH}> maxlines Too long ({limit} lines max) in {channel}`, adminM));
    const c = acfg3.get('g1');
    const e1 = { kind: 'channel', rule: 'emojionly', scope: CH, channelId: CH };
    const e2 = { kind: 'channel', rule: 'maxlines', scope: CH, channelId: CH };
    assert.equal(msgsM.resolve(c, 'notice', e1), '{user} emojis only in here');
    assert.equal(msgsM.resolve(c, 'notice', e2), '{user} keep it under {limit} lines');
    assert.ok(msgsM.resolve(c, 'dm', e2).startsWith('Too long'), 'channel+mode dm');
    assert.ok(!msgsM.resolve(c, 'dm', e1).startsWith('Too long'), 'other mode unaffected');
    // channel + mode combined
    await handler.handle(client, msg(`!automsg set notice <#${CH}> emojionly TRADING emoji rule`, adminM));
    assert.equal(msgsM.resolve(acfg3.get('g1'), 'notice', e1), 'TRADING emoji rule', 'channel+mode beats mode');
    assert.equal(slash.argsFrom(fake('automsg', { type: 'notice', channel: CH, mode: 'maxlines', text: 'x' }, 'set'), specs.automsg), `set notice <#${CH}> maxlines x`);
    ['emojionly', 'maxlines'].forEach((m) => acfg3.removeMessage('g1', `mode:${m}`, 'notice'));
    acfg3.removeMessage('g1', `ch:${CH}:emojionly`, 'notice'); acfg3.removeMessage('g1', `ch:${CH}:maxlines`, 'dm');
  }


  // ---- message counter ----
  {
    const counter = require('../src/modules/messageCounter');
    const BASE = 1000000000000000000n;
    const idOf = (i) => (BASE + BigInt(i)).toString();
    const NOW = Date.now();
    const GC = 'G9';
    const store2 = [];
    const mk = (i, uid, extra = {}) => ({ id: idOf(i), channelId: 'CH-A', content: 'x', guild: { id: GC }, author: { id: uid, bot: false }, webhookId: null, type: 0, createdTimestamp: NOW - (1000 - i) * 1000, ...extra });
    // 250 historical messages from alice/bob/bot, ids 1..250
    for (let i = 1; i <= 250; i++) store2.push(mk(i, i % 5 === 0 ? 'bob' : i % 7 === 0 ? 'botty' : 'alice', i % 7 === 0 && i % 5 !== 0 ? { author: { id: 'botty', bot: true } } : {}));
    const histAlice = store2.filter((m) => m.author.id === 'alice').length;
    const histBob = store2.filter((m) => m.author.id === 'bob').length;
    const chA = {
      id: 'CH-A', lastMessageId: idOf(250), messages: {
        fetch: async ({ limit, before, after }) => {
          let list = store2.slice();
          if (before) list = list.filter((m) => BigInt(m.id) < BigInt(before)).sort((a, b) => (BigInt(b.id) > BigInt(a.id) ? 1 : -1)).slice(0, limit);
          else if (after) list = list.filter((m) => BigInt(m.id) > BigInt(after)).sort((a, b) => (BigInt(a.id) > BigInt(b.id) ? 1 : -1)).slice(0, limit);
          return new Map(list.map((m) => [m.id, m]));
        }
      },
      isTextBased: () => true, isThread: () => false, permissionsFor: () => ({ has: () => true }), guild: null
    };
    const g9 = { id: GC, channels: { cache: new Map([['CH-A', chA]]), fetchActiveThreads: async () => ({ threads: new Map() }) }, members: { me: {} } };
    chA.guild = g9;
    const c9 = { guilds: { cache: new Map([[GC, g9]]) }, channels: { cache: new Map([['CH-A', chA]]), fetch: async () => chA } };

    await counter.initChannels(c9);
    assert.equal(counter._states.get('CH-A').cursor.toString(), idOf(250), 'cursor starts at the newest message');
    // live messages after init
    counter.onMessage({ ...mk(251, 'alice'), channelId: 'CH-A' }); store2.push(mk(251, 'alice'));
    counter.onMessage({ ...mk(251, 'alice'), channelId: 'CH-A' }); // duplicate event for the same message
    assert.equal(counter.userStats(GC, 'alice').total, 1, 'live message counted once, duplicate ignored');
    // history backfill: counts old messages exactly, never the live one again
    await counter.startBackfill(c9, GC);
    for (let i = 0; i < 100 && counter.backfillStatus(GC).job.running; i++) await new Promise((r) => setTimeout(r, 50));
    assert.equal(counter.userStats(GC, 'alice').total, histAlice + 1, 'alice = history + live, no double count');
    assert.equal(counter.userStats(GC, 'bob').total, histBob, 'bob history only');
    assert.equal(counter.userStats(GC, 'botty').total, 0, 'bots are never counted');
    assert.equal(counter.backfillStatus(GC).completedAt !== null, true, 'backfill marked complete');
    // downtime: messages arrive while the bot is offline (no events), catch-up must find them exactly once
    for (let i = 252; i <= 400; i++) store2.push(mk(i, i % 2 ? 'alice' : 'bob'));
    await counter.catchUpAll(c9);
    const afterCatch = counter.userStats(GC, 'alice').total;
    assert.equal(afterCatch, histAlice + 1 + 74, 'downtime messages recovered');
    await counter.catchUpAll(c9); await counter.catchUpAll(c9);
    assert.equal(counter.userStats(GC, 'alice').total, afterCatch, 'repeated catch-up never double counts');
    // live message arriving DURING catch-up is queued and applied once
    store2.push(mk(401, 'bob'));
    const p = counter.catchUpAll(c9);
    counter.onMessage({ ...mk(402, 'bob'), channelId: 'CH-A' }); store2.push(mk(402, 'bob'));
    await p;
    counter.onMessage({ ...mk(402, 'bob'), channelId: 'CH-A' });
    const bobNow = counter.userStats(GC, 'bob').total;
    await counter.catchUpAll(c9);
    assert.equal(counter.userStats(GC, 'bob').total, bobNow, 'no duplicates around concurrent live + catch-up');
    assert.equal(bobNow, histBob + 75 + 2, 'bob exact');
    // totals consistent with per-period numbers and leaderboard
    const st = counter.userStats(GC, 'bob');
    assert.ok(st.week <= st.total && st.channels[0].channel_id === 'CH-A');
    assert.equal(counter.top(GC, 'all')[0].user_id, 'alice');
    // restart: cursors persisted with the counts (same transaction)
    counter.flush();
    const { get: dbget } = require('../src/db/database');
    assert.equal(dbget('SELECT live_cursor FROM msg_state WHERE channel_id = ?', 'CH-A').live_cursor, idOf(402));
    // commands
    sent.length = 0;
    guild.id = 'g1';
    await handler.handle(client, msg('!messages', modMember));
    assert.ok(sent.some((p2) => p2.embeds), '?messages replies with an embed');
    assert.equal(registry.find('m').name, 'messages');
  }

  // ---- modstats / userinfo alias ----
  {
    const reg = require('../src/core/registry');
    assert.equal(reg.find('w').name, 'userinfo', '?w is userinfo');
    assert.equal(reg.find('ms').name, 'modstats', '?ms is modstats');
    const MOD = '555500000000000001';
    users[MOD] = { id: MOD, tag: 'moddy#0', username: 'moddy', bot: false, send: async () => {}, displayAvatarURL: () => '' };
    const mkCase = (type, ageDays) => { const c = cases.createCase({ guildId: 'g1', type, user: { id: '222222222222222222', tag: 'v' }, moderator: { id: MOD, tag: 'moddy#0' } }); require('../src/db/database').run('UPDATE cases SET created_at = ? WHERE id = ?', Date.now() - ageDays * 864e5, c.id); };
    ['warn', 'warn', 'mute', 'ban'].forEach((t) => mkCase(t, 1));
    ['warn', 'kick'].forEach((t) => mkCase(t, 15));
    ['ban', 'warn'].forEach((t) => mkCase(t, 90));
    sent.length = 0;
    await handler.handle(client, msg(`!ms ${MOD}`, modMember));
    const out = JSON.stringify(sent.find((p2) => p2.embeds));
    // warns: 2 in 7d, 3 in 30d, 4 all; total 4 / 6 / 8
    assert.match(out, /Warns\s+2\s+3\s+4/, 'warns row');
    assert.match(out, /Bans\s+1\s+1\s+2/, 'bans row');
    assert.match(out, /Total\s+4\s+6\s+8/, 'total row');
    sent.length = 0;
    await handler.handle(client, msg('!modstats top week', modMember));
    assert.ok(JSON.stringify(sent.find((p2) => p2.embeds)).includes(MOD), 'leaderboard lists the moderator');
  }

  // slash + prefix config commands round-trip
  assert.equal(slash.argsFrom(fake('channelrule', { channel: CH, mode: 'emojionly' }, 'set'), specs.channelrule), `set <#${CH}> emojionly`);
  assert.equal(slash.argsFrom(fake('automod', { rule: 'spam', action: 'mute', duration: '10m' }, 'action'), specs.automod), 'action spam mute 10m');

  console.log('ALL TESTS PASSED');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

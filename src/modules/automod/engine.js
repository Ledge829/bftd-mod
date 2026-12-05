'use strict';

const config = require('./config');
const { RULES, MODES } = require('./definitions');
const { forWords, forLinks, base } = require('./normalize');
const { isStaff, botOutranks } = require('../../core/permissions');
const logger = require('../../core/logger');
const settings = require('../../core/settings');
const { base: embedBase, COLORS } = require('../../core/embeds');
const { truncate } = require('../../core/parse');
const msgs = require('./messages');
const { buildVars } = msgs;

// ---- patterns -----------------------------------------------------------------
const TLDS = 'com|net|org|gg|io|me|co|xyz|tv|ly|link|app|dev|info|biz|us|uk|ru|de|fr|gl|to|cc|ws|fun|site|online|store|shop|club|top|live|pro|ai|sh|vip|icu|cloud|page|tk|ml|ga|cf|gq|one|win|lol|wtf|click|zip|mov|day|gift|cash|ink|im|be|ch|nl|eu|ca|au|in|jp|br|es|it|pl|se|no|fi|dk|cz|tr|kr|cn|id|ph|vn|mx|ar|za|gay|rip|sex|xxx|porn|bet|casino|work|art|gold|money|games|game';
const LINK_RE = new RegExp(`(?:https?:\\/\\/)?(?:[a-z0-9-]+\\.)+(?:${TLDS})\\b(?:[\\/?#][^\\s]*)?`, 'g');
const INVITE_RE = /(?:discord(?:app)?\.com\/invite|discord\.gg|dsc\.gg|invite\.gg|discord\.me|discord\.io|discord\.link|disboard\.org\/server\/join)\/([a-z0-9-]{2,})/g;
const CUSTOM_EMOJI = /<a?:\w{1,32}:\d{15,22}>/g;
const UNI_EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}|[0-9#*]️?⃣/gu;
const EMOJI_ONLY_STRIP = /<a?:\w{1,32}:\d{15,22}>|\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{Regional_Indicator}|[0-9#*]️?⃣|[‍️\u{e0020}-\u{e007f}]|\s/gu;
const URL_STRIP = /https?:\/\/\S+/g;
const repeatCache = new Map();
const repeatRe = (n) => repeatCache.get(n) || (repeatCache.set(n, new RegExp(`(.)\\1{${n},}`, 'su')), repeatCache.get(n));

const domainsIn = (content) => [...forLinks(content).matchAll(LINK_RE)].map((m) => m[0].replace(/^https?:\/\//, '').split(/[/?#]/)[0]);
const invitesIn = (content) => [...forLinks(content).matchAll(INVITE_RE)].map((m) => m[1]);
const domainMatch = (domain, set) => {
  for (const d of set) if (domain === d || domain.endsWith('.' + d)) return true;
  return false;
};

// ---- per-user rate tracking (memory only, swept regularly) -----------------------
const trackers = new Map();
function track(message, now) {
  const key = `${message.guild.id}:${message.author.id}`;
  let t = trackers.get(key);
  if (!t) trackers.set(key, (t = { t: [], m: [], d: [], last: 0 }));
  t.last = now;
  return t;
}
setInterval(() => {
  const cutoff = Date.now() - 180000;
  for (const [k, v] of trackers) if (v.last < cutoff) trackers.delete(k);
}, 60000).unref();

// ---- rule checks: each returns a reason string on violation, or null -----------------
const CHECKS = {
  mentions: (m, c, p) => {
    const n = m.mentions.users.size + m.mentions.roles.size + (m.mentions.everyone ? 1 : 0);
    return n > p.max ? `${n} mentions` : null;
  },
  invites: (m, c, p, cfg) => {
    const codes = invitesIn(c).filter((x) => !cfg.inviteAllow.has(x));
    return codes.length ? `invite: ${codes[0]}` : null;
  },
  links: (m, c, p, cfg) => {
    for (const d of domainsIn(c)) {
      if (p.mode === 'blockall' ? !domainMatch(d, cfg.linkAllow) : domainMatch(d, cfg.linkBlock)) return `link: ${d}`;
    }
    return null;
  },
  words: (m, c, p, cfg) => {
    const w = cfg.words;
    if (!w.exact.size && !w.phrases.length && !w.subRe) return null;
    const f = forWords(c);
    for (const t of f.tokens) if (w.exact.has(t)) return 'banned word';
    for (const ph of w.phrases) for (const text of f.phrases) if (text.includes(ph)) return 'banned phrase';
    if (w.subRe) for (const s of f.squashes) if (w.subRe.test(s)) return 'banned word';
    return null;
  },
  caps: (m, c, p) => {
    const t = c.replace(URL_STRIP, '').replace(CUSTOM_EMOJI, '');
    const letters = t.match(/\p{L}/gu);
    if (!letters || letters.length < p.min) return null;
    const upper = t.match(/\p{Lu}/gu)?.length || 0;
    return (upper / letters.length) * 100 >= p.percent ? 'excessive caps' : null;
  },
  emoji: (m, c, p) => {
    const n = (c.match(UNI_EMOJI)?.length || 0) + (c.match(CUSTOM_EMOJI)?.length || 0);
    return n > p.max ? `${n} emojis` : null;
  },
  zalgo: (m, c, p) => (new RegExp(`[\\u0300-\\u036f\\u0483-\\u0489\\u0591-\\u05bd\\u0610-\\u061a\\u064b-\\u065f\\u1ab0-\\u1aff\\u1dc0-\\u1dff\\u20d0-\\u20ff\\ufe20-\\ufe2f]{${p.max},}`, 'u').test(c) ? 'zalgo text' : null),
  newlines: (m, c, p) => ((c.match(/\n/g)?.length || 0) > p.max ? 'too many lines' : null),
  repeat: (m, c, p) => (repeatRe(p.max).test(base(c)) ? 'repeated characters' : null)
};
const CONTENT_ORDER = ['mentions', 'invites', 'links', 'words', 'caps', 'emoji', 'zalgo', 'newlines', 'repeat'];

// ---- channel rule checks ---------------------------------------------------------------
const CHANNEL_CHECKS = {
  emojionly: (m, c) => m.attachments.size > 0 || m.stickers?.size > 0 || !c.trim() || c.replace(EMOJI_ONLY_STRIP, '') !== '',
  mediaonly: (m) => m.attachments.size === 0,
  textonly: (m) => m.attachments.size > 0 || (m.embeds?.some((e) => e.type !== 'link' && e.type !== 'rich') ?? false) || m.stickers?.size > 0,
  nolinks: (m, c) => domainsIn(c).length > 0,
  linksonly: (m, c) => domainsIn(c).length === 0,
  noinvites: (m, c) => invitesIn(c).length > 0,
  nomentions: (m) => m.mentions.users.size + m.mentions.roles.size > 0 || m.mentions.everyone,
  noemoji: (m, c) => Boolean(c.match(UNI_EMOJI) || c.match(CUSTOM_EMOJI)),
  nocaps: (m, c) => {
    const letters = c.replace(URL_STRIP, '').match(/\p{L}/gu);
    return Boolean(letters && letters.length >= 4 && letters.every((l) => l === l.toUpperCase() && l !== l.toLowerCase()));
  },
  minlength: (m, c, v) => c.trim().length < v,
  maxlength: (m, c, v) => c.length > v,
  maxlines: (m, c, v) => c.replace(/\n+$/g, '').split('\n').length > v,
  contains: (m, c, v) => !base(c).includes(base(v)),
  notcontains: (m, c, v) => base(c).includes(base(v)),
  regex: (m, c, v) => (v ? !v.test(c.slice(0, 1000)) : false),
  blockregex: (m, c, v) => (v ? v.test(c.slice(0, 1000)) : false)
};

function channelViolation(message, content, cfg) {
  if (!cfg.channelRules.size) return null;
  const ch = message.channel;
  const ids = [message.channelId];
  if (ch?.parentId) {
    ids.push(ch.parentId);
    const up = message.guild.channels.cache.get(ch.parentId)?.parentId;
    if (up) ids.push(up);
  }
  for (const id of ids) {
    const entry = cfg.channelRules.get(id);
    if (!entry) continue;
    for (const [mode, value] of Object.entries(entry.modes)) {
      const fn = CHANNEL_CHECKS[mode];
      if (fn && fn(message, content, value)) return { mode, why: MODES[mode].why, value, action: entry.action || 'delete', scope: id };
    }
  }
  return null;
}

// ---- exemption -------------------------------------------------------------------------
function userExempt(member, cfg) {
  if (!member) return false;
  if (cfg.exemptRoles.size && member.roles.cache.some((r) => cfg.exemptRoles.has(r.id))) return true;
  return cfg.staffExempt && isStaff(member);
}
function channelExempt(message, cfg) {
  if (!cfg.exemptChannels.size) return false;
  const ch = message.channel;
  return cfg.exemptChannels.has(message.channelId) || (ch?.parentId && (cfg.exemptChannels.has(ch.parentId) || cfg.exemptChannels.has(message.guild.channels.cache.get(ch.parentId)?.parentId)));
}

// ---- main entry --------------------------------------------------------------------------
/**
 * Synchronous, allocation-light. Returns true when the message violates a rule and was removed,
 * so the caller skips further processing (commands, AFK, etc).
 */
function check(message, { edit = false } = {}) {
  const guild = message.guild;
  if (!guild || !message.author || message.author.bot || message.webhookId) return false;
  if (message.type !== 0 && message.type !== 19) return false;
  const cfg = config.get(guild.id);
  if (!cfg.active) return false;

  const content = message.content || '';
  const now = Date.now();
  const R = cfg.rules;
  let hit = null; // { kind, rule|mode, reason, notice, action, duration }

  // 1) channel rules (these apply to everyone not exempt by role/staff setting)
  const cv = channelViolation(message, content, cfg);
  if (cv) hit = { kind: 'channel', rule: cv.mode, scope: cv.scope, channelId: message.channelId, limit: cv.value, reason: `channel rule: ${cv.mode}`, why: cv.why, action: cv.action, duration: 300000 };

  // 2) content rules
  if (!hit) {
    for (const name of CONTENT_ORDER) {
      const r = R[name];
      if (!r.enabled || (!content && name !== 'mentions')) continue;
      const reason = CHECKS[name](message, content, r.p, cfg);
      if (reason) {
        hit = { kind: 'automod', rule: name, reason, why: RULES[name].why, action: r.action, duration: r.duration };
        break;
      }
    }
  }

  // 3) rate rules (new messages only; edits must not count as extra messages)
  let tr = null;
  if (!edit && (R.spam.enabled || R.duplicates.enabled)) {
    tr = track(message, now);
    tr.m.push({ id: message.id, ch: message.channelId, t: now });
    if (tr.m.length > 60) tr.m.shift();
    if (!hit && R.spam.enabled) {
      const since = now - R.spam.p.seconds * 1000;
      const n = tr.m.reduce((a, x) => a + (x.t >= since ? 1 : 0), 0);
      if (n > R.spam.p.max) hit = { kind: 'automod', rule: 'spam', reason: `${n} messages in ${R.spam.p.seconds}s`, why: RULES.spam.why, action: R.spam.action, duration: R.spam.duration, sweep: since };
    }
    if (!hit && R.duplicates.enabled && content.length >= 3) {
      const h = base(content).replace(/\s+/g, ' ').trim();
      const since = now - R.duplicates.p.seconds * 1000;
      tr.d = tr.d.filter((x) => x.t >= since);
      tr.d.push({ h, t: now });
      const n = tr.d.reduce((a, x) => a + (x.h === h ? 1 : 0), 0);
      if (n > R.duplicates.p.max) hit = { kind: 'automod', rule: 'duplicates', reason: `same message ${n} times`, why: RULES.duplicates.why, action: R.duplicates.action, duration: R.duplicates.duration };
    }
  }
  if (!hit) return false;

  // exemptions are only evaluated once something was actually violated
  const member = message.member;
  if (userExempt(member, cfg)) return false;
  if (hit.kind === 'automod' && channelExempt(message, cfg)) return false;

  act(message, cfg, hit, tr).catch((e) => console.warn('[automod]', process.env.AM_DEBUG ? e.stack : e.message));
  return true;
}

const noticeAt = new Map();
const punishAt = new Map();
setInterval(() => {
  const c = Date.now() - 60000;
  for (const m of [noticeAt, punishAt]) for (const [k, v] of m) if (v < c) m.delete(k);
}, 60000).unref();
const warnedMissingPerm = new Set();

async function act(message, cfg, hit, tr) {
  const guild = message.guild;
  const client = guild.client;
  const now = Date.now();

  // delete first — everything else is secondary
  const del = message.delete().catch((e) => {
    if (e.code === 50013 && !warnedMissingPerm.has(guild.id)) {
      warnedMissingPerm.add(guild.id);
      console.warn(`[automod] Missing Manage Messages in ${guild.name}; cannot delete violating messages.`);
    }
  });
  if (hit.rule === 'spam' && tr) {
    const byChannel = new Map();
    for (const m of tr.m) if (m.t >= hit.sweep && m.id !== message.id) (byChannel.get(m.ch) || byChannel.set(m.ch, []).get(m.ch)).push(m.id);
    for (const [ch, ids] of byChannel) client.channels.cache.get(ch)?.bulkDelete?.(ids, true).catch(() => {});
    tr.m = [];
  }
  await del;

  const label = hit.kind === 'channel' ? `Channel rule: ${hit.rule}` : RULES[hit.rule].label;

  // work out what will really happen to the user (a burst only ever punishes/DMs once per 10s)
  const pk = `${guild.id}:${message.author.id}`;
  const first = (punishAt.get(pk) || 0) <= now - 10000;
  if (first) punishAt.set(pk, now);
  let action = hit.action;
  let member = null;
  if (action !== 'delete') {
    member = message.member || (await guild.members.fetch(message.author.id).catch(() => null));
    if (!first || !member || !botOutranks(member)) action = 'delete';
  }
  const vars = (kind) => buildVars({ kind, message, hit, label, action });

  // short notice in the channel, removed after the configured time (default 5s)
  const noticeTpl = msgs.resolve(cfg, 'notice', hit);
  const nk = `${message.author.id}:${message.channelId}`;
  if (noticeTpl && (noticeAt.get(nk) || 0) < now - 3000) {
    noticeAt.set(nk, now);
    message.channel.send({ content: msgs.render(noticeTpl, vars('notice')).slice(0, 1800), allowedMentions: { users: [message.author.id] } })
      .then((m) => setTimeout(() => m.delete().catch(() => {}), cfg.noticeSeconds * 1000)).catch(() => {});
  }

  // log for staff
  const e = embedBase(COLORS.warn).setAuthor({ name: `${message.author.tag}`, iconURL: message.author.displayAvatarURL() })
    .setTitle(`Automod • ${label}`)
    .setDescription(`**User:** ${message.author} • **Channel:** ${message.channel}\n**Trigger:** ${hit.reason}\n**Action:** ${action}\n\n${truncate(message.content || '*no text*', 900)}`)
    .setFooter({ text: `User ID: ${message.author.id}` });
  if (!logger.log(guild.id, 'automod', e)) logger.log(guild.id, 'moderation', e);

  if (!first) return;

  // DM (sent before any kick/ban so it can still be delivered)
  const dmTpl = msgs.resolve(cfg, 'dm', hit);
  if (dmTpl) {
    const dm = embedBase(COLORS.warn).setTitle(msgs.TITLES[action](guild.name)).setDescription(msgs.render(dmTpl, vars('dm')).slice(0, 4000));
    await Promise.race([Promise.resolve(message.author.send?.({ embeds: [dm] })).catch(() => {}), new Promise((r) => setTimeout(r, 2500))]);
  }

  if (action === 'delete') return;
  const modkit = require('../../core/modkit');
  const reason = `Automod: ${label} (${hit.reason})`;
  const opts = { dm: false };
  if (action === 'warn') await modkit.warn(guild, message.author, client.user, reason, opts);
  else if (action === 'mute') await modkit.mute(guild, member, client.user, reason, hit.duration, opts);
  else if (action === 'kick') await modkit.kick(guild, member, client.user, reason, opts);
  else if (action === 'ban') await modkit.ban(guild, message.author, client.user, reason, { deleteDays: 1, ...opts });
}

/** Edits go through the same filters, so "post clean, then edit in the bad stuff" doesn't work. */
function checkEdit(oldM, newM) {
  if (!newM.guild || newM.content == null) return;
  if (oldM.content != null && oldM.content === newM.content) return;
  const run = async (m) => {
    // roles must be known before deciding whether the editor is exempt
    if (!m.member && m.author) await m.guild.members.fetch(m.author.id).catch(() => null);
    check(m, { edit: true });
  };
  (newM.partial ? newM.fetch() : Promise.resolve(newM)).then(run).catch(() => {});
}

module.exports = { check, checkEdit, CHECKS, CHANNEL_CHECKS, domainsIn, invitesIn };

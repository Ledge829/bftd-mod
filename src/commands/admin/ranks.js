'use strict';

const { EmbedBuilder } = require('discord.js');
const ranks = require('../../core/ranks');
const settings = require('../../core/settings');
const registry = require('../../core/registry');
const { GROUPS, PRESETS } = require('../../core/permGroups');
const { ok, COLORS } = require('../../core/embeds');
const { shift, extractId, truncate } = require('../../core/parse');
const { UserError } = require('../../core/commandHandler');

const names = () => new Set(registry.all().filter((c) => c.level !== 'everyone').map((c) => c.name));

function rankArg(ctx, token) {
  const n = (token || '').toLowerCase();
  if (!ranks.exists(ctx.guild.id, n)) throw new UserError(`No rank called \`${n || '?'}\`. Create it with \`${ctx.prefix}ranks create <name>\`. See \`${ctx.prefix}ranks list\`.`);
  return n;
}
function roleArg(ctx, text) {
  const id = extractId(text);
  const role = (id && ctx.guild.roles.cache.get(id)) || ctx.guild.roles.cache.find((r) => r.name.toLowerCase() === (text || '').toLowerCase());
  if (!role || role.id === ctx.guild.id) throw new UserError('Mention the Discord role (or give its exact name).');
  return role;
}
const fmtPerms = (p) => (p.length ? p.map((x) => (x === '*' ? '**everything**' : `\`${x}\``)).join(' ') : '*nothing yet*');

module.exports = {
  name: 'ranks', aliases: ['rank', 'staffranks'], level: 'admin', strictAdmin: true, usage: 'ranks <list|create|delete|addrole|removerole|grant|revoke|preset|mode|perms> …',
  description: 'Custom staff ranks: make ranks like Trial Mod / Head Mod, attach your Discord roles, and pick exactly what each can do.',
  async run(ctx) {
    const [sub = 'list', rest] = shift(ctx.args);
    const gid = ctx.guild.id;
    switch (sub.toLowerCase()) {
      case 'list': case 'show': {
        const rows = ranks.list(gid);
        const mode = settings.getSettings(gid).perm_mode;
        const e = new EmbedBuilder().setColor(COLORS.info).setTitle('Staff ranks')
          .setDescription(rows.length ? rows.map((r) => `**${r.name}**\nRoles: ${r.roles.map((i) => `<@&${i}>`).join(' ') || '*none*'}\nCan: ${fmtPerms(r.perms)}`).join('\n\n') : `No ranks yet. Create one: \`${ctx.prefix}ranks create trialmod\``)
          .addFields({ name: 'Mode', value: mode === 'ranks' ? '**ranks only** — only ranks (and Discord Administrators / the owner) can use staff commands' : '**legacy** — ranks work on top of modrole/adminrole and native Discord permissions. Switch with `ranks mode ranks`.' });
        return ctx.reply({ embeds: [e] });
      }
      case 'perms': case 'groups': {
        const g = Object.entries(GROUPS).map(([k, v]) => `\`${k}\` — ${v.desc}\n↳ ${v.commands.map((c) => `\`${c}\``).join(' ')}`).join('\n');
        return ctx.reply({ embeds: [new EmbedBuilder().setColor(COLORS.info).setTitle('Permission groups').setDescription(truncate(g, 3900)).setFooter({ text: 'Grant a group, a single command name, or `all`. Presets: trial, mod, senior, head' })] });
      }
      case 'create': {
        const n = (rest || '').toLowerCase();
        if (!ranks.validName(n)) throw new UserError('Rank names are 1–24 characters: letters, numbers, `-` or `_` (no spaces), e.g. `trialmod`.');
        if (!ranks.create(gid, n)) throw new UserError('That rank already exists.');
        return ctx.reply(ok(`Rank ${n} created. Add roles with \`${ctx.prefix}ranks addrole ${n} @Role\`, then give it permissions with \`${ctx.prefix}ranks preset ${n} trial\` or \`${ctx.prefix}ranks grant ${n} warns mutes\`.`));
      }
      case 'delete': case 'remove': {
        const n = rankArg(ctx, rest);
        ranks.remove(gid, n);
        return ctx.reply(ok(`Rank ${n} deleted.`));
      }
      case 'addrole': {
        const [r, roleText] = shift(rest);
        const n = rankArg(ctx, r);
        const role = roleArg(ctx, roleText);
        ranks.addRole(gid, n, role.id);
        return ctx.reply(ok(`${role.name} now has the ${n} rank. Members with that Discord role get this rank's permissions.`));
      }
      case 'removerole': {
        const [r, roleText] = shift(rest);
        const n = rankArg(ctx, r);
        const role = roleArg(ctx, roleText);
        return ctx.reply(ranks.removeRole(gid, n, role.id) ? ok(`${role.name} removed from ${n}.`) : 'That role isn\'t part of this rank.');
      }
      case 'grant': case 'revoke': {
        const [r, permText] = shift(rest);
        const n = rankArg(ctx, r);
        const { ok: good, bad } = ranks.parsePerms(permText, names());
        if (bad.length || !good.length) throw new UserError(`${bad.length ? `Unknown: ${bad.map((b) => `\`${b}\``).join(', ')}. ` : ''}Use group names, command names or \`all\`. See \`${ctx.prefix}ranks perms\`.`);
        (sub.toLowerCase() === 'grant' ? ranks.grant : ranks.revoke)(gid, n, good);
        return ctx.reply(ok(`${n} ${sub.toLowerCase() === 'grant' ? 'can now use' : 'can no longer use'}: ${good.join(', ')}.`));
      }
      case 'preset': {
        const [r, p] = shift(rest);
        const n = rankArg(ctx, r);
        const set = PRESETS[(p || '').toLowerCase()];
        if (!set) throw new UserError(`Presets: ${Object.keys(PRESETS).map((k) => `\`${k}\``).join(', ')}.\n${Object.entries(PRESETS).map(([k, v]) => `**${k}:** ${v.join(', ')}`).join('\n')}`);
        ranks.grant(gid, n, set);
        return ctx.reply(ok(`${n} granted the ${p.toLowerCase()} preset (${set.join(', ')}). Adjust with grant/revoke.`));
      }
      case 'mode': {
        const m = (rest || '').toLowerCase();
        if (!['legacy', 'ranks'].includes(m)) throw new UserError(`Usage: \`${ctx.prefix}ranks mode <legacy|ranks>\`\n**legacy:** ranks add to modrole/adminrole and anyone with Ban/Kick/Manage Messages/Timeout counts as a mod.\n**ranks:** ONLY ranks decide who can use staff commands (Discord Administrators and the owner always can).`);
        settings.update(gid, 'perm_mode', m);
        return ctx.reply(ok(m === 'ranks' ? 'Ranks-only mode on. Make sure your staff roles are attached to ranks, or they will lose access.' : 'Legacy mode on.'));
      }
      default:
        throw new UserError(`Usage: \`${ctx.prefix}ranks <list|create|delete|addrole|removerole|grant|revoke|preset|mode|perms>\``);
    }
  }
};

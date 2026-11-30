'use strict';

const { PermissionFlagsBits: P } = require('discord.js');
const config = require('../config');
const settings = require('./settings');
const ranks = require('./ranks');

const LEVELS = { everyone: 0, mod: 1, admin: 2, owner: 3 };

/** Highest level a member holds. Native Discord permissions count too, so the bot works before roles are configured. */
function levelOf(member) {
  if (!member) return LEVELS.everyone;
  if (config.ownerIds.includes(member.id) || member.id === member.guild.ownerId) return LEVELS.owner;
  const perms = member.permissions;
  if (perms.has(P.Administrator)) return LEVELS.admin;
  const staff = settings.staffRoles(member.guild.id);
  const roles = member.roles.cache;
  if (roles.some((r) => staff.admin.has(r.id))) return LEVELS.admin;
  if (roles.some((r) => staff.mod.has(r.id)) || perms.has(P.ManageMessages) || perms.has(P.KickMembers) || perms.has(P.BanMembers) || perms.has(P.ModerateMembers)) return LEVELS.mod;
  return LEVELS.everyone;
}


const isOwnerish = (m) => config.ownerIds.includes(m.id) || m.id === m.guild.ownerId;
const permMode = (guildId) => settings.getSettings(guildId).perm_mode || 'legacy';

/**
 * Can this member run this command?
 * - server owner / OWNER_IDS / Discord Administrator: always
 * - staff ranks (custom roles with chosen permissions): additive in 'legacy' mode, the only route in 'ranks' mode
 * - legacy mode additionally honours modrole/adminrole and native Discord permissions
 */
function canUse(member, command) {
  if (command.level === 'everyone') return true;
  if (!member) return false;
  if (isOwnerish(member) || member.permissions.has(P.Administrator)) return true;
  if (command.strictAdmin) return false;
  if (ranks.allows(member, command)) return true;
  if (permMode(member.guild.id) === 'ranks') return false;
  return levelOf(member) >= LEVELS[command.level];
}

/** Is this person "staff" (for automod exemption etc.)? */
function isStaff(member) {
  if (!member) return false;
  if (isOwnerish(member) || member.permissions.has(P.Administrator)) return true;
  if (ranks.hasAnyRank(member)) return true;
  return permMode(member.guild.id) === 'ranks' ? false : levelOf(member) >= LEVELS.mod;
}

const hasLevel = (member, name) => levelOf(member) >= LEVELS[name];

/** Can `actor` act on `target`? (role hierarchy; owners always can, nobody touches the server owner) */
function outranks(actor, target) {
  if (!target) return true;
  if (target.id === target.guild.ownerId) return false;
  if (actor.id === actor.guild.ownerId || config.ownerIds.includes(actor.id)) return true;
  return actor.roles.highest.comparePositionTo(target.roles.highest) > 0;
}

function botOutranks(target) {
  const me = target.guild.members.me;
  if (target.id === target.guild.ownerId) return false;
  return me.roles.highest.comparePositionTo(target.roles.highest) > 0;
}

module.exports = { LEVELS, levelOf, hasLevel, canUse, isStaff, permMode, outranks, botOutranks };

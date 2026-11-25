'use strict';

const { PermissionFlagsBits: P } = require('discord.js');
const config = require('../config');
const settings = require('./settings');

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

module.exports = { LEVELS, levelOf, hasLevel, outranks, botOutranks };

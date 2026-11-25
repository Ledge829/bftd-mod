'use strict';

const afk = require('../../modules/afk');

module.exports = {
  name: 'afk', usage: 'afk [reason]',
  description: 'Mark yourself AFK. People who mention you are told, and you get a summary of pings when you return.',
  async run(ctx) {
    afk.set(ctx.guild.id, ctx.author.id, ctx.args);
    await ctx.reply(`💤 ${ctx.author}, I set your AFK: **${afk.clean(ctx.args) || 'AFK'}**`);
  }
};

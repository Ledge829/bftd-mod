'use strict';

const fs = require('fs');
const path = require('path');

const commands = new Map(); // name or alias -> command
const unique = [];

/** Loads every file under src/commands/<category>/. A file may export one command or an array. */
function load() {
  const root = path.join(__dirname, '..', 'commands');
  for (const category of fs.readdirSync(root)) {
    const dir = path.join(root, category);
    if (!fs.statSync(dir).isDirectory()) continue;
    for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.js'))) {
      const exp = require(path.join(dir, file));
      for (const cmd of Array.isArray(exp) ? exp : [exp]) {
        cmd.category = cmd.category || category;
        cmd.level = cmd.level || 'everyone';
        cmd.aliases = cmd.aliases || [];
        for (const n of [cmd.name, ...cmd.aliases]) {
          if (commands.has(n)) throw new Error(`Duplicate command name/alias "${n}" (${file})`);
          commands.set(n, cmd);
        }
        unique.push(cmd);
      }
    }
  }
  return unique.length;
}

module.exports = { load, commands, all: () => unique, find: (n) => commands.get(n.toLowerCase()) };

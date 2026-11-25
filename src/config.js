'use strict';

try {
  require('dotenv').config();
} catch {
  /* dotenv is optional; real env vars (Railway) work without it */
}
const path = require('path');

function intFrom(name, fallback, min, max) {
  const n = parseInt(process.env[name], 10);
  if (Number.isNaN(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

const dataDir = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
const onRailway = Boolean(process.env.RAILWAY_ENVIRONMENT || process.env.RAILWAY_PROJECT_ID);

// A database on Railway's ephemeral disk is wiped on every redeploy. Refuse
// to run that way instead of silently losing every case and setting.
if (onRailway && !process.env.DATA_DIR && process.env.ALLOW_EPHEMERAL_DATA !== '1') {
  console.error(
    '[config] DATA_DIR is not set. On Railway, add a Volume (mount path /data) to this service and set DATA_DIR=/data.\n' +
      'Without a volume, the database is deleted on every redeploy. (Set ALLOW_EPHEMERAL_DATA=1 to override for testing only.)'
  );
  process.exit(1);
}

module.exports = {
  token: process.env.DISCORD_TOKEN,
  defaultPrefix: process.env.DEFAULT_PREFIX || '?',
  dataDir,
  dbFile: process.env.DB_FILE || path.join(dataDir, 'bftd.db'),
  ownerIds: (process.env.OWNER_IDS || '').split(',').map((s) => s.trim()).filter(Boolean),
  messageCacheHours: intFrom('MESSAGE_CACHE_HOURS', 48, 1, 336),
  guildId: process.env.GUILD_ID || null
};

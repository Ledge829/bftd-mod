'use strict';

const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const config = require('../config');
const migrations = require('./migrations');

if (config.dbFile !== ':memory:') fs.mkdirSync(path.dirname(config.dbFile), { recursive: true });

const db = new DatabaseSync(config.dbFile);
db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');

const statementCache = new Map();
function prepare(sql) {
  let stmt = statementCache.get(sql);
  if (!stmt) {
    stmt = db.prepare(sql);
    statementCache.set(sql, stmt);
  }
  return stmt;
}

// node:sqlite rejects undefined and booleans; normalise so callers don't have to.
function clean(params) {
  return params.map((p) => (p === undefined ? null : typeof p === 'boolean' ? (p ? 1 : 0) : p));
}

const run = (sql, ...params) => prepare(sql).run(...clean(params));
const get = (sql, ...params) => prepare(sql).get(...clean(params)) ?? null;
const all = (sql, ...params) => prepare(sql).all(...clean(params));

let depth = 0;
/** Runs fn inside a transaction (re-entrant: nested calls join the outer one). */
function tx(fn) {
  if (depth > 0) return fn();
  db.exec('BEGIN IMMEDIATE');
  depth++;
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      /* already rolled back */
    }
    throw err;
  } finally {
    depth--;
  }
}

/** Creates anything missing. Safe to run on every start; never drops data. */
function migrate() {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (id INTEGER PRIMARY KEY, name TEXT, applied_at INTEGER NOT NULL)');
  const applied = new Set(all('SELECT id FROM schema_migrations').map((r) => r.id));
  for (const m of migrations) {
    if (applied.has(m.id)) continue;
    tx(() => {
      db.exec(m.sql);
      run('INSERT INTO schema_migrations (id, name, applied_at) VALUES (?, ?, ?)', m.id, m.name, Date.now());
    });
    console.log(`[database] Applied migration ${m.id}: ${m.name}`);
  }
}

/** Consistent snapshot of the live database (safe while the bot is running). */
function backupTo(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (fs.existsSync(file)) fs.unlinkSync(file);
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
}

function close() {
  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    db.close();
  } catch {
    /* already closed */
  }
}

migrate();

module.exports = { db, run, get, all, tx, backupTo, close, file: config.dbFile };

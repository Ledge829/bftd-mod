'use strict';

/**
 * Append-only list of schema migrations. NEVER edit or reorder an existing
 * entry once it has shipped — add a new one. Each runs once, inside a
 * transaction, and is recorded in schema_migrations. Startup only creates
 * what is missing; nothing here ever drops user data.
 */
module.exports = [
  {
    id: 1,
    name: 'initial schema',
    sql: `
      CREATE TABLE guild_settings (
        guild_id TEXT PRIMARY KEY,
        prefix TEXT,
        case_counter INTEGER NOT NULL DEFAULT 0,
        dm_on_action INTEGER NOT NULL DEFAULT 1,
        default_mute_ms INTEGER NOT NULL DEFAULT 3600000,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE staff_roles (
        guild_id TEXT NOT NULL,
        role_id TEXT NOT NULL,
        level TEXT NOT NULL CHECK (level IN ('mod', 'admin')),
        PRIMARY KEY (guild_id, role_id)
      );

      CREATE TABLE log_channels (
        guild_id TEXT NOT NULL,
        category TEXT NOT NULL,
        channel_id TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        PRIMARY KEY (guild_id, category)
      );

      CREATE TABLE log_ignores (
        guild_id TEXT NOT NULL,
        target_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        PRIMARY KEY (guild_id, target_id)
      );

      CREATE TABLE cases (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        case_number INTEGER NOT NULL,
        type TEXT NOT NULL,
        user_id TEXT NOT NULL,
        user_name TEXT,
        moderator_id TEXT,
        moderator_name TEXT,
        reason TEXT,
        duration_ms INTEGER,
        expires_at INTEGER,
        active INTEGER NOT NULL DEFAULT 1,
        log_channel_id TEXT,
        log_message_id TEXT,
        created_at INTEGER NOT NULL,
        UNIQUE (guild_id, case_number)
      );
      CREATE INDEX idx_cases_user ON cases (guild_id, user_id, created_at);
      CREATE INDEX idx_cases_mod ON cases (guild_id, moderator_id);

      CREATE TABLE timers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        user_id TEXT,
        channel_id TEXT,
        type TEXT NOT NULL,
        run_at INTEGER NOT NULL,
        payload TEXT,
        attempts INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX idx_timers_run ON timers (run_at);

      CREATE TABLE locks (
        guild_id TEXT NOT NULL,
        channel_id TEXT NOT NULL,
        previous TEXT,
        locked_by TEXT,
        locked_at INTEGER NOT NULL,
        PRIMARY KEY (guild_id, channel_id)
      );

      CREATE TABLE afk (
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        reason TEXT,
        since INTEGER NOT NULL,
        PRIMARY KEY (guild_id, user_id)
      );

      CREATE TABLE afk_mentions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        mentioner_id TEXT NOT NULL,
        channel_id TEXT NOT NULL,
        message_id TEXT NOT NULL,
        snippet TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX idx_afk_mentions_user ON afk_mentions (guild_id, user_id);

      CREATE TABLE messages (
        id TEXT PRIMARY KEY,
        guild_id TEXT NOT NULL,
        channel_id TEXT NOT NULL,
        author_id TEXT NOT NULL,
        author_name TEXT,
        content TEXT,
        attachments TEXT,
        created_at INTEGER NOT NULL
      ) WITHOUT ROWID;
      CREATE INDEX idx_messages_created ON messages (created_at);

      CREATE TABLE saved_embeds (
        guild_id TEXT NOT NULL,
        name TEXT NOT NULL,
        json TEXT NOT NULL,
        updated_by TEXT,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (guild_id, name)
      );
    `
  },
  {
    id: 2,
    name: 'jail + kv',
    sql: `
      CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT);
      ALTER TABLE guild_settings ADD COLUMN jail_role_id TEXT;
      ALTER TABLE guild_settings ADD COLUMN jail_channel_id TEXT;
      CREATE TABLE jailed (
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        roles TEXT NOT NULL,
        jailed_by TEXT,
        jailed_at INTEGER NOT NULL,
        expires_at INTEGER,
        case_number INTEGER,
        PRIMARY KEY (guild_id, user_id)
      );
    `
  },
  {
    id: 3,
    name: 'automod + channel rules + warn thresholds',
    sql: `
      ALTER TABLE guild_settings ADD COLUMN automod_staff_exempt INTEGER NOT NULL DEFAULT 1;
      CREATE TABLE automod_rules (
        guild_id TEXT NOT NULL,
        rule TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 0,
        action TEXT,
        duration_ms INTEGER,
        config TEXT,
        PRIMARY KEY (guild_id, rule)
      );
      CREATE TABLE automod_lists (
        guild_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        value TEXT NOT NULL,
        PRIMARY KEY (guild_id, kind, value)
      );
      CREATE TABLE automod_exempt (
        guild_id TEXT NOT NULL,
        target_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        PRIMARY KEY (guild_id, target_id)
      );
      CREATE TABLE channel_rules (
        guild_id TEXT NOT NULL,
        channel_id TEXT NOT NULL,
        mode TEXT NOT NULL,
        value TEXT,
        PRIMARY KEY (guild_id, channel_id, mode)
      );
      CREATE TABLE warn_thresholds (
        guild_id TEXT NOT NULL,
        count INTEGER NOT NULL,
        action TEXT NOT NULL,
        duration_ms INTEGER,
        PRIMARY KEY (guild_id, count)
      );
    `
  },
  {
    id: 4,
    name: 'staff ranks + automod messages',
    sql: `
      ALTER TABLE guild_settings ADD COLUMN perm_mode TEXT NOT NULL DEFAULT 'legacy';
      CREATE TABLE staff_ranks (
        guild_id TEXT NOT NULL,
        name TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (guild_id, name)
      );
      CREATE TABLE rank_roles (
        guild_id TEXT NOT NULL,
        rank TEXT NOT NULL,
        role_id TEXT NOT NULL,
        PRIMARY KEY (guild_id, role_id)
      );
      CREATE TABLE rank_perms (
        guild_id TEXT NOT NULL,
        rank TEXT NOT NULL,
        perm TEXT NOT NULL,
        PRIMARY KEY (guild_id, rank, perm)
      );
      CREATE TABLE automod_messages (
        guild_id TEXT NOT NULL,
        scope TEXT NOT NULL,
        kind TEXT NOT NULL,
        template TEXT NOT NULL,
        PRIMARY KEY (guild_id, scope, kind)
      );
    `
  },
  {
    id: 5,
    name: 'message counting',
    sql: `
      CREATE TABLE msg_counts (
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        total INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (guild_id, user_id)
      ) WITHOUT ROWID;
      CREATE INDEX idx_msg_counts_total ON msg_counts (guild_id, total DESC);
      CREATE TABLE msg_channel_counts (
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        channel_id TEXT NOT NULL,
        count INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (guild_id, user_id, channel_id)
      ) WITHOUT ROWID;
      CREATE TABLE msg_daily (
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        day INTEGER NOT NULL,
        count INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (guild_id, user_id, day)
      ) WITHOUT ROWID;
      CREATE INDEX idx_msg_daily_day ON msg_daily (guild_id, day);
      CREATE TABLE msg_state (
        guild_id TEXT NOT NULL,
        channel_id TEXT NOT NULL,
        live_cursor TEXT NOT NULL,
        bf_before TEXT,
        bf_done INTEGER NOT NULL DEFAULT 0,
        bf_count INTEGER NOT NULL DEFAULT 0,
        skipped INTEGER NOT NULL DEFAULT 0,
        skip_reason TEXT,
        PRIMARY KEY (guild_id, channel_id)
      ) WITHOUT ROWID;
    `
  }
];

'use strict';

const { database } = require('./connection');

async function init() {
  await database.init();

  database.exec(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      name TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tvs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      model TEXT,
      webos_version TEXT,
      mac_address TEXT,
      ip_address TEXT,
      tv_token TEXT UNIQUE NOT NULL,
      is_online INTEGER DEFAULT 0,
      last_seen_at INTEGER,
      registered_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_tvs_user_id ON tvs(user_id);
    CREATE INDEX IF NOT EXISTS idx_tvs_token ON tvs(tv_token);

    CREATE TABLE IF NOT EXISTS commands (
      id TEXT PRIMARY KEY,
      tv_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      action TEXT NOT NULL,
      params TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at INTEGER NOT NULL,
      delivered_at INTEGER,
      executed_at INTEGER,
      ack_status TEXT,
      ack_detail TEXT,
      FOREIGN KEY (tv_id) REFERENCES tvs(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_commands_tv_id ON commands(tv_id);
    CREATE INDEX IF NOT EXISTS idx_commands_status ON commands(status);
    CREATE INDEX IF NOT EXISTS idx_commands_created_at ON commands(created_at);

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      token_hash TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
  `);

  // Persiste o banco criado no arquivo
  database.save();

  console.log('[DB] Banco de dados inicializado com sucesso.');
}

module.exports = { init, database };

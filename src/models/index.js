'use strict';

const { database } = require('../db/connection');
const { generateId, now } = require('../utils/auth');

const db = database; // atalho apos inicializacao

function ensureDb() {
  if (!db || typeof db.run !== 'function') {
    throw new Error('Banco nao iniciado. Chame database.init() antes de usar os modelos.');
  }
  return db;
}

/**
 * Modelo de Usuario.
 */
const User = {
  create({ email, passwordHash, name }) {
    const sql = ensureDb();
    const id = generateId();
    const ts = now();
    sql.run(
      `INSERT INTO users (id, email, password_hash, name, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id, email, passwordHash, name, ts, ts]
    );
    return this.findById(id);
  },

  findByEmail(email) {
    const sql = ensureDb();
    const row = sql.get(`SELECT * FROM users WHERE email = ?`, [email]);
    return row ? mapUser(row) : null;
  },

  findById(id) {
    const sql = ensureDb();
    const row = sql.get(`SELECT id, email, name, created_at FROM users WHERE id = ?`, [id]);
    return row ? mapUser(row) : null;
  },
};

/**
 * Modelo de Televisao.
 */
const TV = {
  create({ userId, name, model, webosVersion, macAddress, ipAddress, tvToken }) {
    const sql = ensureDb();
    const id = generateId();
    const ts = now();
    sql.run(
      `INSERT INTO tvs (id, user_id, name, model, webos_version, mac_address, ip_address, tv_token, is_online, last_seen_at, registered_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
      [id, userId, name, model, webosVersion, macAddress, ipAddress, tvToken, ts, ts, ts]
    );
    return this.findById(id);
  },

  findById(id) {
    const sql = ensureDb();
    const row = sql.get(`SELECT * FROM tvs WHERE id = ?`, [id]);
    return row ? mapTV(row) : null;
  },

  findByToken(tvToken) {
    const sql = ensureDb();
    const row = sql.get(`SELECT * FROM tvs WHERE tv_token = ?`, [tvToken]);
    return row ? mapTV(row) : null;
  },

  findByUser(userId) {
    const sql = ensureDb();
    const rows = sql.all(`SELECT * FROM tvs WHERE user_id = ? ORDER BY registered_at DESC`, [userId]);
    return rows.map(mapTV);
  },

  setOnline(id, isOnline, ipAddress) {
    const sql = ensureDb();
    const ts = now();
    if (ipAddress) {
      sql.run(
        `UPDATE tvs SET is_online = ?, last_seen_at = ?, ip_address = ?, updated_at = ? WHERE id = ?`,
        [isOnline ? 1 : 0, ts, ipAddress, ts, id]
      );
    } else {
      sql.run(
        `UPDATE tvs SET is_online = ?, last_seen_at = ?, updated_at = ? WHERE id = ?`,
        [isOnline ? 1 : 0, ts, ts, id]
      );
    }
    database.save();
    return this.findById(id);
  },

  heartbeat(id, ipAddress) {
    return this.setOnline(id, 1, ipAddress);
  },

  remove(id) {
    const sql = ensureDb();
    sql.run(`DELETE FROM tvs WHERE id = ?`, [id]);
    database.save();
  },
};

/**
 * Modelo de Comando.
 */
const Command = {
  create({ tvId, userId, action, params }) {
    const sql = ensureDb();
    const id = generateId();
    const ts = now();
    const paramsJson = params ? JSON.stringify(params) : null;
    sql.run(
      `INSERT INTO commands (id, tv_id, user_id, action, params, status, created_at)
       VALUES (?, ?, ?, ?, ?, 'pending', ?)`,
      [id, tvId, userId, action, paramsJson, ts]
    );
    database.save();
    return this.findById(id);
  },

  findById(id) {
    const sql = ensureDb();
    const row = sql.get(`SELECT * FROM commands WHERE id = ?`, [id]);
    return row ? mapCommand(row) : null;
  },

  findByTv(tvId, limit = 50) {
    const sql = ensureDb();
    const rows = sql.all(
      `SELECT * FROM commands WHERE tv_id = ? ORDER BY created_at DESC LIMIT ?`,
      [tvId, limit]
    );
    return rows.map(mapCommand);
  },

  findPendingByTv(tvId) {
    const sql = ensureDb();
    const rows = sql.all(
      `SELECT * FROM commands WHERE tv_id = ? AND status = 'pending' ORDER BY created_at ASC`,
      [tvId]
    );
    return rows.map(mapCommand);
  },

  markDelivered(id) {
    const sql = ensureDb();
    const ts = now();
    sql.run(`UPDATE commands SET status = 'delivered', delivered_at = ? WHERE id = ?`, [ts, id]);
    database.save();
    return this.findById(id);
  },

  markExecuted(id, status, detail) {
    const sql = ensureDb();
    const ts = now();
    sql.run(
      `UPDATE commands SET status = 'executed', executed_at = ?, ack_status = ?, ack_detail = ? WHERE id = ?`,
      [ts, status, detail || null, id]
    );
    database.save();
    return this.findById(id);
  },
};

/**
 * Modelo de Sessao.
 */
const Session = {
  create({ userId, tokenHash, expiresAt }) {
    const sql = ensureDb();
    const id = generateId();
    const ts = now();
    sql.run(
      `INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)`,
      [id, userId, tokenHash, expiresAt, ts]
    );
    database.save();
    return id;
  },

  findByUser(userId) {
    const sql = ensureDb();
    return sql.all(`SELECT * FROM sessions WHERE user_id = ?`, [userId]);
  },

  remove(id) {
    const sql = ensureDb();
    sql.run(`DELETE FROM sessions WHERE id = ?`, [id]);
    database.save();
  },
};

function mapUser(row) {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    createdAt: row.created_at,
  };
}

function mapTV(row) {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    model: row.model,
    webosVersion: row.webos_version,
    macAddress: row.mac_address,
    ipAddress: row.ip_address,
    tvToken: row.tv_token,
    isOnline: row.is_online === 1,
    lastSeenAt: row.last_seen_at,
    registeredAt: row.registered_at,
    updatedAt: row.updated_at,
  };
}

function mapCommand(row) {
  return {
    id: row.id,
    tvId: row.tv_id,
    userId: row.user_id,
    action: row.action,
    params: row.params ? JSON.parse(row.params) : null,
    status: row.status,
    createdAt: row.created_at,
    deliveredAt: row.delivered_at,
    executedAt: row.executed_at,
    ackStatus: row.ack_status,
    ackDetail: row.ack_detail,
  };
}

module.exports = { User, TV, Command, Session, ensureDb };

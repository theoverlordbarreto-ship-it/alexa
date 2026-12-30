'use strict';

const fs = require('fs');
const path = require('path');

// sql.js e carregado de forma assincrona (precisa do binario WASM).
// Esta classe encapsula a inicializacao e fornece uma API sincrona (run/get/all/exec)
// apos a inicializacao, para manter os modelos simples.
class Database {
  constructor(dbPath) {
    this.dbPath = dbPath;
    this.db = null;
    this.SQL = null;
    this.initialized = false;
    this.initPromise = null;
  }

  async init() {
    if (this.initPromise) return this.initPromise;
    this.initPromise = this._init();
    return this.initPromise;
  }

  async _init() {
    const SQL = require('sql.js');

    // require('sql.js') retorna uma funcao que, ao ser chamada, devolve
    // uma Promise resolvendo no modulo SQL com o construtor Database.
    const SQLModule = typeof SQL === 'function' ? await SQL() : SQL;
    this.SQL = SQLModule;

    if (fs.existsSync(this.dbPath)) {
      const filebuf = fs.readFileSync(this.dbPath);
      this.db = new this.SQL.Database(filebuf);
    } else {
      this.db = new this.SQL.Database();
      // Garante que o diretorio exista
      const dir = path.dirname(this.dbPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
    }

    this.initialized = true;
    return this.db;
  }

  getDb() {
    if (!this.db) {
      throw new Error('Banco de dados nao inicializado. Chame db.init() primeiro.');
    }
    return this.db;
  }

  run(sql, params = []) {
    const stmt = this.getDb().prepare(sql);
    try {
      stmt.bind(params);
      const result = stmt.run();
      stmt.reset();
      return result;
    } finally {
      stmt.free();
    }
  }

  get(sql, params = []) {
    const stmt = this.getDb().prepare(sql);
    try {
      stmt.bind(params);
      let row = null;
      if (stmt.step()) {
        row = stmt.getAsObject();
      }
      stmt.reset();
      return row;
    } finally {
      stmt.free();
    }
  }

  all(sql, params = []) {
    const stmt = this.getDb().prepare(sql);
    try {
      stmt.bind(params);
      const rows = [];
      while (stmt.step()) {
        rows.push(stmt.getAsObject());
      }
      stmt.reset();
      return rows;
    } finally {
      stmt.free();
    }
  }

  exec(sql) {
    this.getDb().exec(sql);
  }

  save() {
    if (!this.db) return;
    const data = this.db.export();
    fs.writeFileSync(this.dbPath, Buffer.from(data));
  }

  close() {
    if (this.db) {
      this.save();
      this.db.close();
      this.db = null;
    }
  }
}

// Instancia unica (singleton). O caminho do banco vem do .env (DB_PATH).
const dbPath = process.env.DB_PATH || path.join(__dirname, '../../data/app.db');
const database = new Database(dbPath);

module.exports = { database };

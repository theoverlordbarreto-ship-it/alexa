'use strict';

const crypto = require('crypto');
const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  throw new Error('JWT_SECRET nao definido. Defina a variavel de ambiente JWT_SECRET.');
}

const SALT_ROUNDS = 12;

/**
 * Gera um hash de senha usando pbkdf2.
 * @param {string} password
 * @returns {string} hash no formato "salt:hash"
 */
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto
    .pbkdf2Sync(password, salt, SALT_ROUNDS, 64, 'sha512')
    .toString('hex');
  return `${salt}:${hash}`;
}

/**
 * Verifica uma senha contra um hash no formato "salt:hash".
 * @param {string} password
 * @param {string} stored
 * @returns {boolean}
 */
function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const verify = crypto
    .pbkdf2Sync(password, salt, SALT_ROUNDS, 64, 'sha512')
    .toString('hex');
  return verify === hash;
}

/**
 * Gera um token aleatório seguro (hex).
 * @param {number} bytes
 * @returns {string}
 */
function generateToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('hex');
}

/**
 * Gera um UUID v4 simples.
 * @returns {string}
 */
function generateId() {
  return crypto.randomBytes(16).toString('hex');
}

/**
 * Timestamp atual em segundos (Unix epoch).
 * @returns {number}
 */
function now() {
  return Math.floor(Date.now() / 1000);
}

/**
 * Assina um JWT.
 * @param {object} payload
 * @param {object} options
 * @returns {string}
 */
function signToken(payload, options = {}) {
  return jwt.sign(payload, JWT_SECRET, {
    expiresIn: options.expiresIn || process.env.JWT_EXPIRES_IN || '7d',
    issuer: 'alexa-lg-tv-server',
    ...options,
  });
}

/**
 * Verifica e decodifica um JWT.
 * @param {string} token
 * @returns {object|null}
 */
function verifyToken(token) {
  try {
    return jwt.verify(token, JWT_SECRET, { issuer: 'alexa-lg-tv-server' });
  } catch (err) {
    return null;
  }
}

/**
 * Mascara um token para logs (exibe apenas os primeiros e ultimos 4 caracteres).
 * @param {string|null} token
 * @returns {string}
 */
function maskToken(token) {
  if (!token) return '<vazio>';
  if (token.length <= 8) return '****';
  return `${token.slice(0, 4)}...${token.slice(-4)}`;
}

/**
 * Mascara um endereco de email para logs.
 * @param {string|null} email
 * @returns {string}
 */
function maskEmail(email) {
  if (!email) return '<vazio>';
  const at = email.indexOf('@');
  if (at <= 0) return '***@***';
  return `${email.slice(0, 2)}***@${email.slice(at)}`;
}

module.exports = {
  hashPassword,
  verifyPassword,
  generateToken,
  generateId,
  now,
  signToken,
  verifyToken,
  maskToken,
  maskEmail,
};

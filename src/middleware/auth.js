'use strict';

const { verifyToken, maskToken, maskEmail } = require('../utils/auth');

/**
 * Middleware de autenticacao de usuario via JWT.
 * Espera o token no header Authorization: Bearer <token>
 * Anexa req.user com os dados decodificados.
 */
function authenticateUser(req, res, next) {
  const authHeader = req.headers['authorization'];
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Token de autenticacao nao fornecido.' });
  }

  const token = authHeader.slice(7).trim();
  const payload = verifyToken(token);
  if (!payload) {
    // Log mascarado, sem expor o token
    console.warn('[AUTH] Token invalido ou expirado para requisicao');
    return res.status(401).json({ error: 'Token de autenticacao invalido ou expirado.' });
  }

  req.user = payload;
  next();
}

/**
 * Middleware opcional: anexa o usuario se houver token valido, nao falha se nao houver.
 */
function optionalAuth(req, res, next) {
  const authHeader = req.headers['authorization'];
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    const payload = verifyToken(token);
    if (payload) req.user = payload;
  }
  next();
}

module.exports = { authenticateUser, optionalAuth };

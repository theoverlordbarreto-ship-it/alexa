'use strict';

const express = require('express');
const router = express.Router();
const { authenticateUser } = require('../middleware/auth');
const { User } = require('../models/index');
const { hashPassword, verifyPassword, signToken, now, maskEmail } = require('../utils/auth');

// Middleware local de validacao simples (evita dependencia extra do express-validator se nao instalado)
function validate(req, res, next, rules) {
  const errors = [];
  for (const [field, checks] of Object.entries(rules)) {
    const value = req.body[field];
    for (const check of checks) {
      if (check.required && (value === undefined || value === null || value === '')) {
        errors.push(`O campo "${field}" e obrigatorio.`);
      }
      if (check.email && typeof value === 'string' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
        errors.push(`O campo "${field}" deve ser um email valido.`);
      }
      if (check.minLength && typeof value === 'string' && value.length < check.minLength) {
        errors.push(`O campo "${field}" deve ter pelo menos ${check.minLength} caracteres.`);
      }
    }
  }
  if (errors.length) {
    return res.status(400).json({ error: 'Validacao falhou', details: errors });
  }
  next();
}

// POST /auth/register
router.post('/register', (req, res) => {
  try {
    validate(req, res, () => {}, {
      email: [{ required: true, email: true }],
      password: [{ required: true, minLength: 6 }],
    });
    if (res.headersSent) return;

    const { email, password, name } = req.body;

    if (User.findByEmail(email)) {
      return res.status(409).json({ error: 'Email ja cadastrado.' });
    }

    const user = User.create({
      email,
      passwordHash: hashPassword(password),
      name: name || '',
    });

    console.log(`[AUTH] Usuario cadastrado: id=${user.id} email=${maskEmail(email)}`);
    const token = signToken({ userId: user.id, email: user.email });

    res.status(201).json({
      user: { id: user.id, email: user.email, name: user.name },
      token,
    });
  } catch (err) {
    console.error('[AUTH] Erro no registro:', err.message);
    res.status(500).json({ error: 'Erro interno ao cadastrar usuario.' });
  }
});

// POST /auth/login
router.post('/login', (req, res) => {
  try {
    validate(req, res, () => {}, {
      email: [{ required: true, email: true }],
      password: [{ required: true }],
    });
    if (res.headersSent) return;

    const { email, password } = req.body;
    const user = User.findByEmail(email);
    if (!user) {
      // Nao revelar se o email existe ou nao
      return res.status(401).json({ error: 'Credenciais invalidas.' });
    }

    // user do modelo nao traz password_hash; buscar linha completa (usa o wrapper do banco, com bind)
    const { database } = require('../db/connection');
    const row = database.get(`SELECT password_hash FROM users WHERE id = ?`, [user.id]);

    if (!row || !verifyPassword(password, row.password_hash)) {
      return res.status(401).json({ error: 'Credenciais invalidas.' });
    }

    const token = signToken({ userId: user.id, email: user.email });
    console.log(`[AUTH] Login: id=${user.id} email=${maskEmail(email)}`);
    res.json({
      user: { id: user.id, email: user.email, name: user.name },
      token,
    });
  } catch (err) {
    console.error('[AUTH] Erro no login:', err.message);
    res.status(500).json({ error: 'Erro interno ao fazer login.' });
  }
});

// GET /auth/me (requer autenticacao)
router.get('/me', authenticateUser, (req, res) => {
  const user = User.findById(req.user.userId);
  if (!user) {
    return res.status(404).json({ error: 'Usuario nao encontrado.' });
  }
  res.json({ user });
});

module.exports = router;

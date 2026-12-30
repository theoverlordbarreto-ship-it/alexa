'use strict';

const express = require('express');
const router = express.Router();
const { authenticateUser } = require('../middleware/auth');
const { TV, Command } = require('../models/index');
const { generateToken, now, maskToken } = require('../utils/auth');

function validate(req, res, next, rules) {
  const errors = [];
  for (const [field, checks] of Object.entries(rules)) {
    const value = req.body[field];
    for (const check of checks) {
      if (check.required && (value === undefined || value === null || value === '')) {
        errors.push(`O campo "${field}" e obrigatorio.`);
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

// GET /tv — listar TVs do usuario autenticado
router.get('/', authenticateUser, (req, res) => {
  const tvs = TV.findByUser(req.user.userId);
  res.json({ tvs });
});

// POST /tv — registrar uma nova TV (retorna deviceId e tvToken)
router.post('/', authenticateUser, (req, res) => {
  try {
    validate(req, res, () => {}, {
      name: [{ required: true, minLength: 1 }],
    });
    if (res.headersSent) return;

    const { name, model, webosVersion, macAddress, ipAddress } = req.body;
    const tvToken = generateToken(32);

    const tv = TV.create({
      userId: req.user.userId,
      name,
      model: model || null,
      webosVersion: webosVersion || null,
      macAddress: macAddress || null,
      ipAddress: ipAddress || null,
      tvToken,
    });

    console.log(`[TV] Registrada: deviceId=${tv.id} nome="${tv.name}" token=${maskToken(tvToken)}`);
    res.status(201).json({
      tv: {
        id: tv.id,
        name: tv.name,
        tvToken: tv.tvToken,
        isOnline: tv.isOnline,
      },
    });
  } catch (err) {
    console.error('[TV] Erro ao registrar TV:', err.message);
    res.status(500).json({ error: 'Erro interno ao registrar televisao.' });
  }
});

// GET /tv/:deviceId — dados de uma TV (pertencente ao usuario)
router.get('/:deviceId', authenticateUser, (req, res) => {
  const tv = TV.findById(req.params.deviceId);
  if (!tv) {
    return res.status(404).json({ error: 'Televisao nao encontrada.' });
  }
  if (tv.userId !== req.user.userId) {
    return res.status(403).json({ error: 'Acesso negado a esta televisao.' });
  }
  // Nao expor o tvToken na consulta de dados (sao usados apenas no registro e app)
  const { tvToken, ...tvSafe } = tv;
  res.json({ tv: tvSafe });
});

// DELETE /tv/:deviceId — remover uma TV
router.delete('/:deviceId', authenticateUser, (req, res) => {
  const tv = TV.findById(req.params.deviceId);
  if (!tv) {
    return res.status(404).json({ error: 'Televisao nao encontrada.' });
  }
  if (tv.userId !== req.user.userId) {
    return res.status(403).json({ error: 'Acesso negado a esta televisao.' });
  }
  TV.remove(req.params.deviceId);
  console.log(`[TV] Removida: deviceId=${req.params.deviceId} usuario=${req.user.userId}`);
  res.json({ message: 'Televisao removida com sucesso.' });
});

module.exports = router;

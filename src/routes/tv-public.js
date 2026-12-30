'use strict';

const express = require('express');
const router = express.Router();
const { TV, Command } = require('../models/index');
const commandQueue = require('../services/command-queue');
const wsService = require('../services/ws-service');
const { now, maskToken } = require('../utils/auth');

function validate(req, res, next, rules) {
  const errors = [];
  for (const [field, checks] of Object.entries(rules)) {
    const value = req.body[field];
    for (const check of checks) {
      if (check.required && (value === undefined || value === null || value === '')) {
        errors.push(`O campo "${field}" e obrigatorio.`);
      }
    }
  }
  if (errors.length) {
    return res.status(400).json({ error: 'Validacao falhou', details: errors });
  }
  next();
}

// POST /api/tv/register — registro da TV pelo app webOS (autenticacao por tvToken)
router.post('/register', (req, res) => {
  try {
    const { tvToken, name, model, webosVersion, macAddress, ipAddress } = req.body;

    if (!tvToken) {
      return res.status(401).json({ error: 'tvToken obrigatorio.' });
    }

    let tv = TV.findByToken(tvToken);
    if (!tv) {
      console.warn(`[TV-REGISTER] Tentativa com tvToken nao cadastrado: ${maskToken(tvToken)}`);
      return res.status(401).json({ error: 'Televisao nao cadastrada. Cadastre-a primeiro pelo usuario.' });
    }

    TV.setOnline(tv.id, 1, ipAddress || null);
    if (name) tv.name = name;
    if (model) tv.model = model;
    if (webosVersion) tv.webosVersion = webosVersion;
    if (macAddress) tv.macAddress = macAddress;

    console.log(`[TV-REGISTER] TV online: deviceId=${tv.id} nome="${tv.name}" ip=${ipAddress}`);
    res.json({
      deviceId: tv.id,
      tv: { id: tv.id, name: tv.name, isOnline: true },
    });
  } catch (err) {
    console.error('[TV-REGISTER] Erro no registro da TV:', err.message);
    res.status(500).json({ error: 'Erro interno no registro da televisao.' });
  }
});

// POST /api/tv/heartbeat — heartbeat da TV (mantem online)
router.post('/heartbeat', (req, res) => {
  try {
    const { tvToken, deviceId, ipAddress } = req.body;

    let tv;
    if (deviceId) {
      tv = TV.findById(deviceId);
    } else if (tvToken) {
      tv = TV.findByToken(tvToken);
    }

    if (!tv) {
      return res.status(401).json({ error: 'Televisao nao identificada.' });
    }

    TV.heartbeat(tv.id, ipAddress || null);
    res.json({ status: 'ok', deviceId: tv.id, isOnline: true, ts: now() });
  } catch (err) {
    console.error('[TV-HEARTBEAT] Erro:', err.message);
    res.status(500).json({ error: 'Erro interno no heartbeat.' });
  }
});

// POST /api/tv/command-ack — confirmacao de execucao de comando pela TV
router.post('/command-ack', (req, res) => {
  try {
    const { commandId, status, detail, tvToken } = req.body;

    if (!commandId) {
      return res.status(400).json({ error: 'commandId obrigatorio.' });
    }

    const command = Command.findById(commandId);
    if (!command) {
      return res.status(404).json({ error: 'Comando nao encontrado.' });
    }

    if (tvToken) {
      const tv = TV.findByToken(tvToken);
      if (!tv || tv.id !== command.tvId) {
        return res.status(403).json({ error: 'Token de TV nao corresponde ao comando.' });
      }
    }

    const updated = Command.markExecuted(commandId, status || 'executed', detail || null);
    console.log(`[CMD-ACK] Comando confirmado: commandId=${commandId} status=${status}`);

    res.json({
      commandId,
      status: updated ? updated.status : 'error',
      detail,
    });
  } catch (err) {
    console.error('[CMD-ACK] Erro:', err.message);
    res.status(500).json({ error: 'Erro interno ao processar confirmacao.' });
  }
});

module.exports = router;

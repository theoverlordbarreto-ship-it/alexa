'use strict';

const express = require('express');
const router = express.Router();
const { authenticateUser } = require('../middleware/auth');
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

// Acoes de comando permitidas
const ALLOWED_ACTIONS = new Set([
  'powerOn',
  'powerOff',
  'volumeUp',
  'volumeDown',
  'setVolume',
  'mute',
  'unmute',
  'launchApp',
  'goHome',
  'pause',
  'play',
  'back',
  'forward',
  'setInput',
  'inputTV',
]);

// POST /commands — enviar comando para uma TV
router.post('/', authenticateUser, (req, res) => {
  try {
    validate(req, res, () => {}, {
      tvId: [{ required: true }],
      action: [{ required: true }],
    });
    if (res.headersSent) return;

    const { tvId, action, params } = req.body;

    // Verifica pertinencia da TV ao usuario
    const tv = TV.findById(tvId);
    if (!tv) {
      return res.status(404).json({ error: 'Televisao nao encontrada.' });
    }
    if (tv.userId !== req.user.userId) {
      return res.status(403).json({ error: 'Acesso negado a esta televisao.' });
    }

    if (!ALLOWED_ACTIONS.has(action)) {
      return res.status(400).json({ error: `Acao nao suportada: ${action}` });
    }

    const command = commandQueue.enqueue({
      tvId,
      userId: req.user.userId,
      action,
      params,
    });

    // Tentar entrega em tempo real se a TV estiver online
    let delivered = false;
    if (tv.isOnline && wsService && wsService.isConnected(tvId)) {
      delivered = wsService.deliverCommand(command);
    }

    console.log(
      `[CMD] Comando enfileirado: commandId=${command.id} action=${action} tvId=${tvId} delivered=${delivered}`
    );

    res.status(201).json({
      command: {
        id: command.id,
        action: command.action,
        status: delivered ? 'delivered' : 'pending',
        delivered: delivered,
        tvOnline: tv.isOnline,
      },
    });
  } catch (err) {
    console.error('[CMD] Erro ao enviar comando:', err.message);
    res.status(500).json({ error: 'Erro interno ao enviar comando.' });
  }
});

// GET /commands/:deviceId — historico de comandos de uma TV
router.get('/:deviceId', authenticateUser, (req, res) => {
  const { deviceId } = req.params;
  const limit = parseInt(req.query.limit, 10) || 50;

  const tv = TV.findById(deviceId);
  if (!tv) {
    return res.status(404).json({ error: 'Televisao nao encontrada.' });
  }
  if (tv.userId !== req.user.userId) {
    return res.status(403).json({ error: 'Acesso negado a esta televisao.' });
  }

  const commands = commandQueue.history(deviceId, limit);
  res.json({ tvId: deviceId, commands });
});

// POST /tv/register — registro da TV pelo app webOS (autenticacao por tvToken)
router.post('/register', (req, res) => {
  try {
    const { tvToken, name, model, webosVersion, macAddress, ipAddress } = req.body;

    if (!tvToken) {
      return res.status(401).json({ error: 'tvToken obrigatorio.' });
    }

    let tv = TV.findByToken(tvToken);
    if (!tv) {
      // Auto-cadastro da TV na primeira conexao (opcional)
      // Para seguranca, exigimos que a TV ja tenha sido cadastrada pelo usuario via app/servidor.
      console.warn(`[TV-REGISTER] Tentativa com tvToken nao cadastrado: ${maskToken(tvToken)}`);
      return res.status(401).json({ error: 'Televisao nao cadastrada. Cadastre-a primeiro pelo usuario.' });
    }

    // Atualiza dados e marca online
    TV.setOnline(tv.id, 1, ipAddress || null);
    if (name) tv.name = name;
    if (model) tv.model = model;
    if (webosVersion) tv.webosVersion = webosVersion;
    if (macAddress) tv.macAddress = macAddress;

    console.log(`[TV-REGISTER] TV online: deviceId=${tv.id} nome="${tv.name}" ip=${ipAddress}`);
    res.json({
      deviceId: tv.id,
      tv: {
        id: tv.id,
        name: tv.name,
        isOnline: true,
      },
    });
  } catch (err) {
    console.error('[TV-REGISTER] Erro no registro da TV:', err.message);
    res.status(500).json({ error: 'Erro interno no registro da televisao.' });
  }
});

// POST /tv/heartbeat — heartbeat da TV (mantem online)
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

// POST /tv/command-ack — confirmacao de execucao de comando pela TV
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

    // Opcional: verificar se o tvToken pertence ao comando (seguranca)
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

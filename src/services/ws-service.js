'use strict';

const WebSocket = require('ws');
const { now, maskToken } = require('../utils/auth');
const { TV, Command } = require('../models/index');

/**
 * Servico WebSocket para a comunicacao persistente TV <-> Servidor.
 *
 * Cada televisao conectada eh armazenada em um Map indexado por deviceId.
 * O servidor consegue entregar comandos em tempo real quando a TV esta online.
 */
class WsService {
  constructor(options = {}) {
    this.pingIntervalMs =
      parseInt(process.env.WS_PING_INTERVAL_MS, 10) || options.pingIntervalMs || 30000;
    this.pongTimeoutMs =
      parseInt(process.env.WS_PONG_TIMEOUT_MS, 10) || options.pongTimeoutMs || 10000;

    // deviceId -> { ws, tv, lastPong, timer }
    this.clients = new Map();

    // Intervalo de heartbeat (ping)
    this._interval = null;
  }

  /**
   * Vincula o servidor WebSocket a uma instancia do servidor HTTP (Express).
   * @param {import('http').Server} server
   * @param {string} path
   */
  attach(server, path = '/ws') {
    this.wss = new WebSocket.Server({ server, path });

    this.wss.on('connection', (ws, req) => {
      console.log('[WS] Nova conexao WebSocket estabelecida');

      let deviceId = null;
      let pingTimer = null;
      let pongTimeoutTimer = null;

      const startHeartbeat = () => {
        clearInterval(pingTimer);
        clearTimeout(pongTimeoutTimer);
        pingTimer = setInterval(() => {
          if (ws.readyState !== WebSocket.OPEN) return;
          ws.send(JSON.stringify({ type: 'ping', ts: now() }));
          pongTimeoutTimer = setTimeout(() => {
            console.warn(`[WS] Timeout de pong para device ${deviceId || 'desconhecido'}`);
            try { ws.close(); } catch (_) {}
          }, this.pongTimeoutMs);
        }, this.pingIntervalMs);
      };

      const stopHeartbeat = () => {
        clearInterval(pingTimer);
        clearTimeout(pongTimeoutTimer);
      };

      ws.on('message', (raw) => {
        let message;
        try {
          message = JSON.parse(raw);
        } catch (err) {
          console.warn('[WS] Mensagem invalida recebida');
          return;
        }

        this._handleMessage(ws, message, (devId) => {
          deviceId = devId;
          if (deviceId) {
            this.clients.set(deviceId, { ws, tv: TV.findById(deviceId), lastPong: now() });
            startHeartbeat();
          }
        });
      });

      ws.on('pong', () => {
        if (deviceId) {
          const client = this.clients.get(deviceId);
          if (client) client.lastPong = now();
          clearTimeout(pongTimeoutTimer);
        }
      });

      ws.on('close', () => {
        stopHeartbeat();
        if (deviceId) {
          this.clients.delete(deviceId);
          TV.setOnline(deviceId, 0).catch(() => {});
          console.log(`[WS] Conexao encerrada para device ${deviceId}`);
        }
      });

      ws.on('error', (err) => {
        console.error('[WS] Erro no websocket:', err.message);
      });
    });

    console.log(`[WS] Servidor WebSocket escutando em ${path}`);
  }

  /**
   * Processa mensagens recebidas da TV.
   */
  _handleMessage(ws, message, onRegistered) {
    switch (message.type) {
      case 'register': {
        const tv = TV.findByToken(message.tvToken);
        if (!tv) {
          console.warn(`[WS] Tentativa de registro com tvToken invalido: ${maskToken(message.tvToken)}`);
          this._send(ws, { type: 'error', code: 'invalid_token', message: 'Token de TV invalido.' });
          return;
        }
        const deviceId = tv.id;
        console.log(`[WS] TV registrada: deviceId=${deviceId} nome="${tv.name}" online=${tv.isOnline}`);
        // Atualiza como online
        TV.setOnline(deviceId, 1);
        onRegistered(deviceId);
        // Envia acks e comandos pendentes
        this._send(ws, { type: 'registered', deviceId, tv });
        const pending = Command.findPendingByTv(deviceId);
        if (pending.length) {
          this._send(ws, { type: 'pendingCommands', commands: pending });
        }
        break;
      }

      case 'heartbeat': {
        if (message.deviceId) {
          TV.heartbeat(message.deviceId);
          const client = this.clients.get(message.deviceId);
          if (client) client.lastPong = now();
          this._send(ws, { type: 'heartbeatAck', ts: now() });
        }
        break;
      }

      case 'commandAck': {
        const { commandId, status, detail } = message;
        if (!commandId) return;
        const updated = Command.markExecuted(commandId, status, detail);
        console.log(
          `[WS] Ack de comando recebido: commandId=${commandId} status=${status} detail=${detail || '-'}`
        );
        // Notifica canal de resposta (HTTP long-poll ou WebSocket do cliente Alexa) pode ser adicionado aqui
        break;
      }

      default:
        console.warn(`[WS] Tipo de mensagem desconhecido: ${message.type}`);
    }
  }

  /**
   * Envia uma mensagem para uma TV especifica, se estiver conectada.
   * @param {string} deviceId
   * @param {object} message
   * @returns {boolean} true se enviado com sucesso
   */
  sendToTv(deviceId, message) {
    const client = this.clients.get(deviceId);
    if (!client || !client.ws || client.ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    return this._send(client.ws, message);
  }

  /**
   * Verifica se uma TV esta conectada via WebSocket.
   * @param {string} deviceId
   * @returns {boolean}
   */
  isConnected(deviceId) {
    const client = this.clients.get(deviceId);
    return !!client && client.ws.readyState === WebSocket.OPEN;
  }

  /**
   * Lista deviceIds conectados.
   * @returns {string[]}
   */
  connectedDeviceIds() {
    return Array.from(this.clients.keys()).filter((id) => this.isConnected(id));
  }

  /**
   * Envia comando para a TV e marca como entregue se conectada.
   * @param {object} command { id, tvId, action, params }
   * @returns {boolean} true se entregue em tempo real
   */
  deliverCommand(command) {
    const sent = this.sendToTv(command.tvId, {
      type: 'command',
      commandId: command.id,
      action: command.action,
      params: command.params || {},
    });
    if (sent) {
      Command.markDelivered(command.id);
      console.log(`[WS] Comando entregue em tempo real: commandId=${command.id} tvId=${command.tvId}`);
    }
    return sent;
  }

  _send(ws, message) {
    try {
      ws.send(JSON.stringify(message));
      return true;
    } catch (err) {
      console.error('[WS] Erro ao enviar mensagem:', err.message);
      return false;
    }
  }

  /**
   * Encerra todas as conexoes e para o heartbeat.
   */
  close() {
    if (this._interval) clearInterval(this._interval);
    if (this.wss) {
      this.clients.forEach((client) => {
        try { client.ws.close(); } catch (_) {}
      });
      this.clients.clear();
      this.wss.close();
    }
  }
}

const wsService = new WsService();
module.exports = wsService;
module.exports.WsService = WsService;

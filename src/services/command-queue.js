'use strict';

/**
 * Fila de comandos em memoria para entrega otimizada.
 *
 * Quando uma TV nao esta conectada via WebSocket, os comandos ficam no banco
 * com status 'pending'. Quando a TV se conecta (register/heartbeat), o WsService
 * consulta os comandos pendentes e os entrega.
 *
 * Este servico expoe metodos auxiliares para enfileirar e consultar comandos.
 */
const { Command } = require('../models/index');

class CommandQueue {
  /**
   * Enfileira um novo comando para uma TV.
   * @param {object} data { tvId, userId, action, params }
   * @returns {object} comando criado
   */
  enqueue(data) {
    return Command.create(data);
  }

  /**
   * Retorna comandos pendentes de uma TV.
   * @param {string} tvId
   * @returns {Array<object>}
   */
  pending(tvId) {
    return Command.findPendingByTv(tvId);
  }

  /**
   * Retorna o historico de comandos de uma TV.
   * @param {string} tvId
   * @param {number} limit
   * @returns {Array<object>}
   */
  history(tvId, limit = 50) {
    return Command.findByTv(tvId, limit);
  }

  /**
   * Marca um comando como entregue.
   * @param {string} commandId
   * @returns {object|null}
   */
  markDelivered(commandId) {
    return Command.markDelivered(commandId);
  }

  /**
   * Marca um comando como executado (com ou without erro).
   * @param {string} commandId
   * @param {string} status 'executed' | 'error'
   * @param {string|null} detail
   * @returns {object|null}
   */
  markExecuted(commandId, status, detail) {
    return Command.markExecuted(commandId, status, detail);
  }
}

module.exports = new CommandQueue();

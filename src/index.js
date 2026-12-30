'use strict';

require('dotenv').config({ path: require('path').join(__dirname, '../.env') });

const express = require('express');
const http = require('http');
const path = require('path');
const helmet = require('helmet');
const cors = require('cors');
const rateLimit = require('express-rate-limit');

const { init: initDb, database } = require('./db/init');
const WsService = require('./services/ws-service').WsService;
const { now } = require('./utils/auth');

// Rotas
const authRoutes = require('./routes/auth');
const tvRoutes = require('./routes/tv');
const tvPublicRoutes = require('./routes/tv-public');
const commandRoutes = require('./routes/commands');

const app = express();
const server = http.createServer(app);

const PORT = parseInt(process.env.PORT, 10) || 3000;
const NODE_ENV = process.env.NODE_ENV || 'development';

// Seguranca
app.use(helmet());
app.use(cors());
app.use(express.json({ limit: '100kb' }));

// Rate limiting geral
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Muitas requisicoes. Tente novamente mais tarde.' },
});
app.use('/api/', apiLimiter);

// Rate limit mais estrito para auth
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Muitas tentativas de autenticacao. Tente novamente mais tarde.' },
});
app.use('/api/auth/', authLimiter);

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', service: 'alexa-lg-tv-server', ts: now() });
});

// Montagem das rotas
app.use('/api/auth', authRoutes);
app.use('/api/tv', tvRoutes);          // autenticado por usuario (GET/POST/DELETE tvs)
app.use('/api/tv', tvPublicRoutes);    // publico da TV (register, heartbeat, command-ak)
app.use('/api/commands', commandRoutes); // autenticado por usuario (enviar/consultar comandos)

// 404
app.use((req, res) => {
  res.status(404).json({ error: 'Rota nao encontrada.' });
});

// Tratador de erros centralizado
app.use((err, req, res, next) => {
  console.error('[ERRO] ', err.message);
  if (NODE_ENV === 'development') {
    console.error(err.stack);
  }
  res.status(err.status || 500).json({
    error: err.message || 'Erro interno do servidor.',
    ...(NODE_ENV === 'development' ? { stack: err.stack } : {}),
  });
});

// Inicializacao
async function start() {
  try {
    // Inicializa banco de dados (carrega SQL.js WASM e cria schema)
    await initDb();

    // Anexa o servico WebSocket ao servidor HTTP
    const wsService = new WsService();
    wsService.attach(server, '/ws');

    server.listen(PORT, () => {
      console.log('================================================');
      console.log('  Servidor Alexa + LG webOS TV rodando');
      console.log(`  Porta: ${PORT}`);
      console.log(`  Ambiente: ${NODE_ENV}`);
      console.log(`  WebSocket: ws://localhost:${PORT}/ws`);
      console.log(`  API REST: http://localhost:${PORT}/api`);
      console.log('================================================');
    });
  } catch (err) {
    console.error('[FATAL] Nao foi possivel iniciar o servidor:', err.message);
    process.exit(1);
  }
}

// Encerramento graceful
process.on('SIGTERM', () => {
  console.log('[SIGTERM] Encerrando servidor...');
  server.close(() => {
    database.save();
    console.log('[SIGTERM] Servidor encerrado.');
    process.exit(0);
  });
});

process.on('unhandledRejection', (reason) => {
  console.error('[UNHANDLED]', reason);
});

start();

module.exports = { app, server, database };

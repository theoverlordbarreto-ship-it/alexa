'use strict';

/**
 * Teste automatizado de integracao do servidor.
 *
 * Roda o servidor em uma porta de teste, exercita o fluxo completo:
 * cadastro de usuario, login, registro de TV, envio de comandos e consulta
 * de historico. Nao depende de dependencias externas (usa http nativo).
 *
 * Uso: node tests/run.js
 */

const http = require('http');

process.env.PORT = '3999';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_secret_nao_usar_em_producao';

// Inicia o servidor (index.js chama start() ao ser carregado)
require('../src/index');

const BASE = 'http://localhost:3999/';
let token = '';
let deviceId = '';
let tvToken = '';
let passed = 0;
let failed = 0;

function req(method, path, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(path, BASE);
    const payload = body != null ? JSON.stringify(body) : null;
    const opts = {
      hostname: url.hostname,
      port: url.port,
      path: url.pathname + url.search,
      method,
      headers: { ...headers },
    };
    if (payload) {
      opts.headers['Content-Type'] = 'application/json';
      opts.headers['Content-Length'] = Buffer.byteLength(payload);
    }
    const r = http.request(opts, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => {
        console.log(`   [HTTP] ${method} ${path} -> ${res.statusCode} body=${data || '<vazio>'}`);
        resolve({ status: res.statusCode, body: data, headers: res.headers });
      });
    });
    r.on('error', reject);
    if (payload) r.write(payload);
    r.end();
  });
}

function json(body) {
  if (!body || body.trim() === '') return null;
  try { return JSON.parse(body); } catch { return null; }
}

async function assert(cond, msg) {
  if (cond) {
    passed++;
    console.log(`  OK: ${msg}`);
  } else {
    failed++;
    console.error(`  FALHA: ${msg}`);
  }
}

async function main() {
  try {
    // aguarda o servidor subir
    await new Promise((r) => setTimeout(r, 1500));

    // 1. Cadastro (409 = ja existe, segue para o login)
    const reg = await req('POST', '/api/auth/register', {
      email: 'teste@exemplo.com.br',
      password: 'senha123',
      name: 'Usuario Teste',
    });
    await assert(reg.status === 201 || reg.status === 409, 'cadastro de usuario (201 ou 409 se ja existir)');
    if (reg.status === 201) token = json(reg.body).token;

    // 2. Login
    const log = await req('POST', '/api/auth/login', {
      email: 'teste@exemplo.com.br',
      password: 'senha123',
    });
    await assert(log.status === 200, 'login retorna 200');
    if (log.status === 200) token = json(log.body).token;

    // 3. Login com senha errada deve falhar
    const bad = await req('POST', '/api/auth/login', {
      email: 'teste@exemplo.com.br',
      password: 'senhaerrada',
    });
    await assert(bad.status === 401, 'login com senha errada retorna 401');

    // 4. Registrar TV (autenticado)
    const h = { Authorization: `Bearer ${token}` };
    const tv = await req('POST', '/api/tv', {
      name: 'Sala',
      model: '32LJ600B-SA',
      webosVersion: '3.9.3',
    }, h);
    await assert(tv.status === 201, 'registro de TV retorna 201');
    if (tv.status === 201) {
      deviceId = json(tv.body).tv.id;
      tvToken = json(tv.body).tv.tvToken;
      await assert(!!deviceId && !!tvToken, 'TV tem deviceId e tvToken');
    }

    // 5. Listar TVs
    const list = await req('GET', '/api/tv', null, h);
    await assert(list.status === 200, 'listagem de TVs retorna 200');

    // 6. Enviar comando (TV offline -> pendente)
    const cmd = await req('POST', '/api/commands', {
      tvId: deviceId,
      action: 'volumeUp',
    }, h);
    await assert(cmd.status === 201, 'envio de comando retorna 201');
    const cmdJson = json(cmd.body);
    await assert(cmdJson.command.status === 'pending', 'comando fica pendente quando TV offline');
    await assert(!!cmdJson.command.id, 'comando tem id');

    // 7. Simular TV online (registro da TV via tvToken)
    const regTv = await req('POST', '/api/tv/register', { tvToken });
    await assert(regTv.status === 200, 'registro da TV (tvToken) retorna 200');

    // 8. Consultar comandos da TV
    const hist = await req('GET', `/api/commands/${deviceId}`, null, h);
    await assert(hist.status === 200, 'historico de comandos retorna 200');

    // 9. Enviar comando com TV online -> delivered em tempo real
    const cmd2 = await req('POST', '/api/commands', {
      tvId: deviceId,
      action: 'setVolume',
      params: { level: 15 },
    }, h);
    await assert(cmd2.status === 201, 'segundo comando retorna 201');
    const c2 = json(cmd2.body);
    await assert(c2.command.delivered === false, 'sem cliente WebSocket, comando nao entregue em tempo real (fica pendente)');

    // 10. Heartbeat mantem online
    const hb = await req('POST', '/api/tv/heartbeat', { tvToken });
    await assert(hb.status === 200, 'heartbeat retorna 200');

    // 11. Comando invalido
    const badCmd = await req('POST', '/api/commands', {
      tvId: deviceId,
      action: 'acaoInvalida',
    }, h);
    await assert(badCmd.status === 400, 'acao invalida retorna 400');

    console.log(`\nResultado: ${passed} passou, ${failed} falhou`);
    process.exit(failed === 0 ? 0 : 1);
  } catch (err) {
    console.error('ERRO NO TESTE:', err);
    process.exit(2);
  }
}

main();

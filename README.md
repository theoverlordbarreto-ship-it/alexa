# Servidor na Nuvem — Alexa + LG webOS TV

Backend Node.js (Express + WebSocket + SQLite) que faz a ponte entre a Alexa Skill e o aplicativo webOS na TV.

## Funcionalidades

- API REST segura (HTTPS em produção) com autenticação JWT
- Registro e autenticação individual de televisões
- WebSocket persistente para comunicação em tempo real TV <-> Servidor
- Fila de comandos: entrega quando a TV estiver online; armazena quando offline
- Heartbeat e monitoramento de conexão/disponibilidade
- Confirmação de execução de comandos
- Controle de sessões de usuário e de dispositivo
- Logs sem exposição de senhas/tokens
- Rate limiting e cabeçalhos de segurança (Helmet)

## Variáveis de ambiente

Copie `config/.env.example` para `.env` e ajuste os valores.

| Variável | Descrição | Padrão |
|---|---|---|
| `PORT` | Porta do servidor | `3000` |
| `NODE_ENV` | `development` ou `production` | `development` |
| `JWT_SECRET` | Chave secreta para assinar JWTs | (obrigatório) |
| `JWT_EXPIRES_IN` | Expiração do token de usuário | `7d` |
| `TV_TOKEN_EXPIRES_IN` | Expiração do token de registro da TV | `30d` |
| `DB_PATH` | Caminho do arquivo SQLite | `./data/app.db` |
| `WS_PING_INTERVAL_MS` | Intervalo de heartbeat WebSocket | `30000` |
| `WS_PONG_TIMEOUT_MS` | Timeout de resposta do heartbeat | `10000` |

## Instalação e execução local

```bash
cd server
npm install
cp config/.env.example .env
# edite .env com seus valores
npm run init-db
npm start
```

## Endpoints REST

### Autenticação de usuário
- `POST /auth/register` — cadastra usuário
- `POST /auth/login` — login, retorna JWT
- `GET /auth/me` — dados do usuário autenticado (requer JWT)

### Televisões (usuário autenticado)
- `GET /tv` — lista TVs do usuário
- `POST /tv` — registra uma nova TV (retorna deviceId e tvToken)
- `GET /tv/:deviceId` — dados de uma TV
- `DELETE /tv/:deviceId` — remove uma TV

### Comandos (usuário autenticado)
- `POST /commands` — envia comando para uma TV
- `GET /commands/:deviceId` — histórico de comandos de uma TV

### Registro da TV (chamado pelo app webOS com tvToken)
- `POST /tv/register` — registra a TV e retorna deviceId
- `POST /tv/heartbeat` — heartbeat da TV (atualiza status online)
- `POST /tv/command-ack` — confirmação de execução de comando

### WebSocket
- `WS /ws` — conexão persistente da TV (autenticada por tvToken)

## WebSocket (TV)

Mensagens enviadas pela TV (JSON):
- `{ type: "register", tvToken: "..." }`
- `{ type: "heartbeat" }`
- `{ type: "commandAck", commandId: "...", status: "executed|error", detail: "..." }`

Mensagens enviadas pelo servidor para a TV (JSON):
- `{ type: "command", commandId: "...", action: "...", params: {...} }`
- `{ type: "ping" }` (heartbeat)

## Segurança

- Senhas armazenadas com hash (bcrypt-like via crypto)
- JWT para sessões de usuário
- Token individual por televisão (tvToken)
- Rate limiting em rotas sensíveis
- Helmet para cabeçalhos de segurança
- Logs mascaram tokens e senhas

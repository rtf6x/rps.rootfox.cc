# Socket RPS (Go + templ + WebSocket)

Minimal Rock–Paper–Scissors with shareable rooms. No login, no database.

## Local run

```bash
go build -ldflags="-s -w" -o rps ./cmd/server
PORT=3803 ./rps
# open http://localhost:3803
```

If you changed `.templ` files:

```bash
go install github.com/a-h/templ/cmd/templ@latest
templ generate
```

Generated `*_templ.go` files are committed — `templ` is optional on the server.

## Deploy (Jenkins + PM2)

The Jenkins shell step must start with `#!/bin/bash` (otherwise `/bin/sh` = dash and `pipefail` fails):

```bash
#!/bin/bash
set -euo pipefail
export PATH=/usr/local/go/bin:$PATH
templ generate 2>/dev/null || true
go build -ldflags="-s -w" -o rps ./cmd/server
pm2 stop --silent rps.rootfox.cc || :
pm2 delete --silent rps.rootfox.cc || :
truncate -s 0 ~/.pm2/logs/rps.rootfox.cc-out.log
truncate -s 0 ~/.pm2/logs/rps.rootfox.cc-error.log
PORT=3803 pm2 start ./rps --name rps.rootfox.cc
```

Server Go version: **1.23+** from [go.dev/dl](https://go.dev/dl/), not the distro apt package.

PM2 runs a single instance — rooms are in-memory.

nginx must proxy WebSocket on `/ws` (not `/socket.io`):

```nginx
location /ws {
    proxy_pass http://127.0.0.1:3803;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection $connection_upgrade;
    proxy_set_header Host $host;
}
```

## Stack

- **Go** — HTTP, WebSocket, game logic
- **chi** — routing
- **templ** — HTML templates
- **gorilla/websocket** — real-time
- **public/** — CSS, JS, i18n (client)

## Routes

| URL | Description |
|---|---|
| `GET /` | Home |
| `GET /create` | Create a room |
| `GET /r/:roomId` | Room page |
| `GET /api/rooms` | Public rooms (JSON) |
| `GET /ws` | WebSocket |

# Socket RPS (Go + templ + WebSocket)

Минималистичная «Камень–Ножницы–Бумага» с комнатами по ссылке. Без логина, без базы данных.

## Локальный запуск

```bash
go build -ldflags="-s -w" -o rps ./cmd/server
PORT=3803 ./rps
# открой http://localhost:3803
```

Если меняли `.templ` файлы:

```bash
go install github.com/a-h/templ/cmd/templ@latest
templ generate
```

Сгенерированные `*_templ.go` лежат в репозитории — на сервере `templ` не обязателен.

## Деплой (Jenkins + PM2)

В шаге Jenkins первая строка — `#!/bin/bash` (иначе `/bin/sh` = dash, `pipefail` не работает):

```bash
#!/bin/bash
set -euo pipefail
export PATH=/usr/local/go/bin:$PATH
templ generate 2>/dev/null || true
go build -ldflags="-s -w" -o rps ./cmd/server
pm2 stop --silent rps || :
pm2 delete --silent rps || :
truncate -s 0 ~/.pm2/logs/rps-out.log
truncate -s 0 ~/.pm2/logs/rps-error.log
PORT=3803 pm2 start ./rps --name rps
```

Go на сервере: **1.23+** ([go.dev/dl](https://go.dev/dl/)), не пакет из apt.

PM2 запускает один инстанс — комнаты in-memory.

## Стек

- **Go** — HTTP + WebSocket + игровая логика
- **chi** — роутинг
- **templ** — HTML-шаблоны
- **gorilla/websocket** — real-time
- **public/** — CSS, JS, i18n (клиент)

## Маршруты

| URL | Описание |
|---|---|
| `GET /` | Главная |
| `GET /create` | Создать комнату |
| `GET /r/:roomId` | Комната |
| `GET /api/rooms` | Публичные комнаты (JSON) |
| `GET /ws` | WebSocket |

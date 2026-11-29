# Как открыть «Тайного Санту» из России без VPN

Коротко: домены `*.workers.dev` и `*.pages.dev` в России режутся на уровне провайдера (обрыв соединения по имени сайта), а Render — по IP-адресам. Никакая настройка приложения это не обходит: нужен адрес, который провайдер не режет, или сервер внутри России.

Ниже три варианта. Первый — самый надёжный и его можно сделать за 15 минут.

---

## Вариант 1 — свой домен на Cloudflare (тот же Worker, другое имя)

Что даёт: адрес вида `https://santa.ваш-домен.ru` открывается без VPN у所有人, код переписывать не нужно — Worker остаётся тем же, меняется только имя входа.

Нужно:
1. Любой домен (200–600 ₽/год: reg.ru, timeweb, beget). Зону **делегируем на Cloudflare**: в панели Cloudflare → Add site → ввести домен → сменить NS у регистратора на выданные Cloudflare.
2. Добавить кастомный домен к воркеру (или в дашборде: Workers → `ozon-santa` → Settings → Domains & Routes → Add → Custom domain):

```bash
ACC=21fbaf2f0e2ec720b311bfd94deef5fb
CF=<ваш Cloudflare API token>
ZONE=<zone_id домена из GET /client/v4/zones>

curl -X POST "https://api.cloudflare.com/client/v4/accounts/$ACC/workers/domains" \
  -H "Authorization: Bearer $CF" -H "Content-Type: application/json" \
  -d '{"environment":"production","hostname":"santa.ваш-домен.ru","service":"ozon-santa","zone_id":"'$ZONE'"}'
```

3. Проверить: `curl -I https://santa.ваш-домен.ru` → `200`.

Важно: домен должен быть «серым» (прокси включён, оранжевая тучка) — так подключение выглядит как обычный сайт на Cloudflare, а не как служебный поддомен.

---

## Вариант 2 — российский VPS (полностью без прокси, самый стабильный)

Что даёт: адрес `https://santa.ваш-домен.ru` живёт на сервере в РФ, трафик никуда не обходит. Идеально для «внутри компании, чтобы работало у всех и всегда».

Нужно: VPS в РФ (Timeweb / Selectel / Рег.ру), 2 ГБ RAM, ~250–400 ₽/мес; домен из варианта 1.

```bash
# на сервере (Ubuntu 22.04+), от root
apt update && apt install -y nginx certbot python3-certbot-nginx curl
curl -fsSL https://deb.nodesource.com/setup_20.x | bash - && apt install -y nodejs

# код проекта
mkdir -p /opt/santa && cd /opt/santa
# вариант A: из архива ozon-secret-santa.zip (приложен к проекту)
# вариант B: git clone https://github.com/thatsblake/ozon-secret-santa.git .
npm ci --omit=dev || true
```

Сервис systemd (`/etc/systemd/system/santa.service`):

```ini
[Unit]
Description=Ozon Secret Santa
After=network.target

[Service]
WorkingDirectory=/opt/santa
ExecStart=/usr/bin/node server.js
Environment=PORT=3000
Environment=HOST=127.0.0.1
Environment=DATA_DIR=/var/lib/santa
Environment=GITHUB_DB_TOKEN=<токен GitHub, права Contents: read/write>
Environment=GITHUB_DB_REPO=thatsblake/ozon-secret-santa-data
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
```

```bash
mkdir -p /var/lib/santa && systemctl enable --now santa

# nginx + бесплатный https
cat > /etc/nginx/sites-available/santa <<'NGINX'
server {
  listen 80;
  server_name santa.ваш-домен.ru;
  client_max_body_size 8m;
  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_buffering off;          # нужно для живого чата
    proxy_read_timeout 3600s;
  }
}
NGINX
ln -sf /etc/nginx/sites-available/santa /etc/nginx/sites-enabled/santa
nginx -t && systemctl reload nginx
certbot --nginx -d santa.ваш-домен.ru --agree-tos -m ваш@email --redirect
```

Проверка: `curl -I https://santa.ваш-домен.ru` → `200`, зайти с телефона по мобильному интернету без VPN.

Резервная копия БД — раз в сутки: `crontab -e` → `0 4 * * * cp /var/lib/santa/db.json /var/lib/santa/db-$(date +\%F).json`.

---

## Вариант 3 — временный вход на 5 минут (для проверки, не для команды)

Публичные туннели (`*.trycloudflare.com`, `*.lhr.life`) в РФ тоже часто недоступны, домен меняется при каждом запуске. Годится только чтобы «показать на созвоне»:

```bash
# на компьютере, где запущен проект
npx cloudflared tunnel --url http://localhost:3000
```

---

## Что уже сделано в коде под переезд

- Ссылки-приглашения строятся от текущего адреса (`location.origin`) — при смене домена ничего править не нужно.
- База: локальный `data/db.json` + синхронизация с приватным GitHub-репозиторием (переменные `GITHUB_DB_*`), поэтому переезд на VPS не теряет данные.
- Русские шрифты и картинки лежат локально — внешние CDN не нужны, сайт грузится даже если зарубежные сервисы недоступны.
- `realtime` (живой чат) работает через `nginx` с `proxy_buffering off` — конфиг выше это уже учитывает.

---

## Что нужно от вас, чтобы я доделал

| Что | Зачем |
|---|---|
| Домен (или согласие купить) | адрес вида `santa.ваш-домен.ru` |
| Доступ: Cloudflare API-токен **или** SSH к VPS | я сам настрою домен/сервер и проверю |
| Новый GitHub-токен (Contents: read/write) | текущий отозван, из-за этого последние правки (новый hero со снегоуборщиком) ещё не на проде |

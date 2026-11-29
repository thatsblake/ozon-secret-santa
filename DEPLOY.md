# 🚀 Деплой на GitHub + Render

Сайт уже готов к публикации: `render.yaml` (Blueprint с автодеплоем), `.github/workflows/ci.yml`, `/api/health`, поддержка `PORT` и `DATA_DIR`. Ни одного npm-пакета и внешнего сервиса.

> ⚠️ В этой сессии нет подключённого GitHub-аккаунта и ключа Render, поэтому **создать репозиторий/сервис за вас я не могу без ваших данных** — нужны либо ваши креды, либо один `git push` с вашей стороны. Всё остальное подготовлено и проверено. Варианты — в конце файла.

---

## Вариант А — вы запушите сами (2 минуты, самый быстрый)

Локально репозиторий уже проинициализирован и закоммичен (`git log` в `/home/user`).

### 1. Создайте репозиторий на GitHub

Зайдите на https://github.com/new → имя `ozon-secret-santa` → **Public** (или Private) → **не** ставьте галочки README/.gitignore → Create repository.

### 2. Запушьте

```bash
cd /home/user
git remote add origin https://github.com/<ВАШ_ЛОГИН>/ozon-secret-santa.git
git branch -M main
git push -u origin main
```

Если не хотите возиться с git — просто распакуйте `ozon-secret-santa.zip` (лежит рядом) и загрузите файлы через веб-интерфейс GitHub кнопкой «Add file → Upload files». `render.yaml`, `.github/` и `.gitignore` уже внутри архива.

### 3. Render → Blueprint

1. https://dashboard.render.com → **New → Blueprint**.
2. Подключите GitHub, выберите репозиторий `ozon-secret-santa`.
3. Render сам найдёт `render.yaml`, покажет сервис `ozon-secret-santa` (Node 20, free, health check `/api/health`) → **Apply**.
4. Через 1–2 минуты получите адрес вида `https://ozon-secret-santa.onrender.com`.

### 4. Обновления в реальном времени

`autoDeploy: true` в `render.yaml` — **каждый `git push` в `main` автоматически пересобирает и обновляет сайт**:

```bash
cd /home/user
# правим что угодно: server.js, public/app.js, public/styles.css, темы, тексты…
git add -A && git commit -m "поменял цвет кнопок" && git push
# → GitHub Actions прогонит 26 тестов → Render задеплоит новую версию
```

Для мгновенной перезагрузки при локальной разработке: `npm run dev` (`node --watch` перезапускает сервер при каждом сохранении файла).

**Правки без деплоя:** название игры, описание, бюджет, дата, место, правила, тема оформления, вопросы анкеты и рассылки меняются организатором прямо в интерфейсе и сразу видны всем участникам (SSE, без перезагрузки страницы).

---

## Вариант Б — деплой одной командой (со скриптами)

Самый быстрый путь — один скрипт: он сам создаст репозиторий, запушит код и (если дан ключ Render) поднимет сервис:

```bash
GITHUB_TOKEN=github_pat_xxx RENDER_API_KEY=rnd_xxx bash scripts/deploy.sh
```

Ниже — то же самое по шагам, если нужно управлять каждым этапом отдельно:

```bash
GITHUB_TOKEN=github_pat_xxx GITHUB_REPO=owner/repo bash scripts/push-github.sh
RENDER_API_KEY=rnd_xxx       GITHUB_REPO=owner/repo node scripts/create-render-service.js
```

- `scripts/push-github.sh` — пушит код, **не оставляет токен в `.git/config`** (сразу сбрасывает URL на обычный https) и проверяет результат через GitHub API.
- `scripts/create-render-service.js` — сам получает `ownerId` через `/v1/owners`, создаёт `web_service` (Node 20, free, `/api/health`, `autoDeployTrigger: commit`) и печатает URL и dashboard-ссылку. Схема взята из официальной документации Render API.

Можно запустить эти две строки у себя в терминале и **не передавать токены в чат** — это безопаснее. Если хотите, чтобы запустил я, пришлите в чат:

1. URL пустого репозитория (`https://github.com/…/…`) и **fine-grained PAT** с правом `Contents: read/write` только на него;
2. **Render API Key** из Dashboard → Account Settings → API Keys.

Оба секрета лучше с коротким сроком жизни и удалить сразу после деплоя. Важное условие для Render API: GitHub-аккаунт должен быть подключён к Render (иначе сервис не увидит репозиторий) — в этом случае надёжнее Вариант А с Blueprint, он подключит доступ сам.

Если не хотите передавать токены — достаточно варианта А, он занимает пару минут.

---

## Важное про бесплатный план Render

| | |
|---|---|
| Автодеплой при push | ✅ работает |
| Холодный старт | ⚠️ после 15 мин простоя первый запрос ~30–60 сек |
| `data/db.json` | ⚠️ эфемерная ФС: при редеплое база создаётся заново (демо поднимается автоматически). Для теста ок |

**Если нужна постоянная база:** в `render.yaml` раскомментируйте блок `disk` и переменную `DATA_DIR` (план Starter+, ~$7/мес). Код уже читает `DATA_DIR`, менять `server.js` не надо. Либо держите сервис у себя на VM — там данные просто лежат на диске.

**Безопасность:** ссылка организатора — секрет. Не публикуйте её в общем чате. Для боевого использования закройте сервис за VPN/SSO или Render Access Control.

---

## Что уже лежит в репозитории

```
server.js              API, движок жеребьёвки, SSE, /api/health, PORT + DATA_DIR
public/                SPA, 10 тем, локальные шрифты и графика
tests/smoke.js         26 API-тестов (запускаются в CI)
render.yaml            Blueprint: Node 20, free, autoDeploy, healthCheck
.github/workflows/ci.yml  check + smoke-тесты на каждый push
.gitignore             data/*.json НЕ коммитится (там токены!)
README.md              функции и локальный запуск
DEPLOY.md              этот файл
```

## Быстрая проверка после деплоя

```bash
curl https://<ваш-сервис>.onrender.com/api/health
# {"ok":true,"status":"ok","games":1,"version":"1.0.0"}
```

---

**Для теста прямо сейчас**, пока идёт деплой, уже доступна публичная ссылка на запущенный экземпляр:
`https://3000-isi1pni0y7s7stncnj6io.e2b.app` — её можно кинуть коллегам. Она живёт, пока открыта эта сессия, поэтому для постоянного теста всё равно нужен Render.

---

## Готовый деплой (уже сделан)

| Что | Значение |
| --- | --- |
| Сайт | **https://ozon-secret-santa.onrender.com** |
| Код | https://github.com/thatsblake/ozon-secret-santa |
| База данных | https://github.com/thatsblake/ozon-secret-santa-data (приватный) |
| Render Dashboard | https://dashboard.render.com/web/srv-dc6431t6e07s73cohek0 |
| Health | https://ozon-secret-santa.onrender.com/api/health |

Каждый `git push` в `main` → Render сам пересобирает и перезапускает сайт (autoDeploy `commit`).

## Бесплатное постоянное хранилище (важно)

На free-плане диск Render эфемерный: при редеплое и после засыпания файлы стираются.
Решение без оплаты и без сторонних сервисов — **приватный GitHub-репозиторий как база**:

- сервер при старте скачивает `data/db.json` из репозитория данных;
- все изменения (`save()`) складываются на локальный диск и раз в 15 секунд уезжают в GitHub;
- при остановке контейнера (SIGTERM) делается финальный flush;
- если GitHub недоступен — сервер продолжает работать на локальном диске, а `lastSyncError` виден в `/api/health`;
- конкурентная запись (файл изменили извне) обрабатывается повтором с новым `sha`.

Переменные в Dashboard → Environment:

```
GITHUB_DB_REPO   = thatsblake/ozon-secret-santa-data
GITHUB_DB_TOKEN  = github_pat_…   (права Contents: read/write только на этот репозиторий)
GITHUB_DB_PATH   = data/db.json
GITHUB_DB_BRANCH = main
DATA_SYNC_MS     = 15000
```

Статус хранилища: `GET /api/health` → `storage.mode` = `github|disk`, `pending`, `lastSyncAt`, `lastSyncError`.
Принудительная синхронизация: `POST /api/storage/sync`.

Проверено сквозным тестом: игра, созданная на проде, пережила полный редеплой Render
(диск стёрт) и вернулась из GitHub-хранилища.

Ограничения бесплатного варианта: сервис засыпает после ~15 минут простоя (первый заход
30–60 с); данные между сохранением и синхронизацией живут до 15 секунд — при жёстком
убийстве контейнера в это окно последние правки могут не уехать. Для игры на 10–30 человек
этого с запасом достаточно; если нужна гарантия «в ноль» — Render Disk (Starter+) или свой сервер.

## CI (GitHub Actions)

Готовый workflow лежит в `ci/github-workflows-ci.yml`. Чтобы включить, скопируйте его в
`.github/workflows/ci.yml` через веб-интерфейс GitHub (Add file → Create new file → вставьте путь).
Автоматическая заливка по токену без scope `workflow` GitHub-ом запрещена — поэтому файл
пока лежит вне `.github/`, на деплой это не влияет.

## Если onrender.com не открывается (РФ)

Render режется по IP — домен на Render не помогает. Прокси на Cloudflare:

| Вариант | Что загрузить | Адрес |
| --- | --- | --- |
| Cloudflare Pages | `edge/pages/_worker.js` в корень деплоя | `https://<проект>.pages.dev` |
| Cloudflare Worker | код из `edge/worker.js` | `https://<имя>.<поддомен>.workers.dev` |

Пустой Pages-проект без `_worker.js` отдаёт **404** — это не ошибка нашего приложения.
Backend (API) остаётся на Render и доступен через тот же домен: `/api/*`.
Сменить origin: переменная окружения `ORIGIN`.

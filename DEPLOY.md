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

## Вариант Б — я запушу за вас

Пришлите в чат **fine-grained Personal Access Token** с правами `Contents: read/write` на новый репозиторий (создайте его заранее пустым) и его URL — я сделаю `git remote add` + `git push` сам. Для создания сервиса на Render дополнительно нужен **Render API Key** (Dashboard → Account Settings → API Keys): через `POST /v1/services` я подниму сервис и привяжу репозиторий. Токены лучше с ограниченным сроком и удалить после деплоя.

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

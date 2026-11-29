#!/usr/bin/env node
'use strict';
/* Создаёт web-сервис на Render через Public API и привязывает GitHub-репозиторий.
   RENDER_API_KEY=rnd_xxx GITHUB_REPO=owner/repo node scripts/create-render-service.js
   Схема: https://api-docs.render.com/reference/create-service */
const KEY = process.env.RENDER_API_KEY;
const REPO = (process.env.GITHUB_REPO || '').replace(/^https:\/\/github\.com\//, '').replace(/\.git$/, '');
if (!KEY || !REPO) { console.error('Нужны RENDER_API_KEY и GITHUB_REPO (owner/repo)'); process.exit(1); }

const NAME = process.env.RENDER_SERVICE_NAME || 'ozon-secret-santa';
const PLAN = process.env.RENDER_PLAN || 'free';
const REGION = process.env.RENDER_REGION || 'oregon';
const REPO_URL = `https://github.com/${REPO}`;

async function call(path, opts = {}) {
  const r = await fetch('https://api.render.com/v1' + path, {
    ...opts,
    headers: { 'Authorization': `Bearer ${KEY}`, 'Accept': 'application/json', 'Content-Type': 'application/json', ...(opts.headers || {}) }
  });
  const text = await r.text();
  let body = {}; try { body = JSON.parse(text); } catch (_) { body = { raw: text }; }
  return { status: r.status, body };
}
function base(ownerId, runtimeField) {
  return {
    type: 'web_service',
    name: NAME,
    ownerId,
    repo: REPO_URL,
    branch: process.env.GITHUB_BRANCH || 'main',
    autoDeployTrigger: 'commit',               // каждый git push → автодеплой
    envVars: [
      { key: 'NODE_VERSION', value: '20' },
      { key: 'NODE_ENV', value: 'production' },
      // бесплатное постоянное хранилище: приватный GitHub-репозиторий
      ...(process.env.GITHUB_DB_TOKEN ? [
        { key: 'GITHUB_DB_REPO', value: process.env.GITHUB_DB_REPO || `${REPO}` },
        { key: 'GITHUB_DB_TOKEN', value: process.env.GITHUB_DB_TOKEN },
        { key: 'GITHUB_DB_PATH', value: 'data/db.json' },
        { key: 'GITHUB_DB_BRANCH', value: 'main' }
      ] : [])
    ],
    serviceDetails: {
      [runtimeField]: 'node',
      plan: PLAN,
      region: REGION,
      numInstances: 1,
      healthCheckPath: '/api/health',
      pullRequestPreviewsEnabled: 'no',
      envSpecificDetails: {
        buildCommand: 'npm install --no-audit --no-fund && npm run check',
        startCommand: 'node server.js'
      }
    }
  };
}

(async () => {
  console.log(`→ Render: создаю «${NAME}» из ${REPO_URL} (${PLAN}, ${REGION})`);
  const owners = await call('/owners');
  if (owners.status !== 200) { console.error('Не удалось получить ownerId:', owners.status, JSON.stringify(owners.body)); process.exit(1); }
  const list = (owners.body || []).map(o => o.owner || o).filter(Boolean);
  const owner = process.env.RENDER_OWNER_ID ? list.find(o => o.id === process.env.RENDER_OWNER_ID) : list[0];
  if (!owner) { console.error('Рабочая область (ownerId) не найдена. Укажите RENDER_OWNER_ID из Settings в Dashboard.'); process.exit(1); }
  console.log('  ownerId:', owner.id, '|', owner.name || '');

  // сначала по актуальной схеме (runtime), при отказе — legacy (env)
  let res = await call('/services', { method: 'POST', body: JSON.stringify(base(owner.id, 'runtime')) });
  if (res.status >= 400) {
    console.log('  повтор с legacy-полем env…');
    res = await call('/services', { method: 'POST', body: JSON.stringify(base(owner.id, 'env')) });
  }
  if (res.status >= 400) {
    console.error('✗ Render отклонил запрос:', res.status, JSON.stringify(res.body));
    console.error('  Частая причина: GitHub-аккаунт не подключён к Render. Тогда используйте Blueprint: Dashboard → New → Blueprint → выбрать репозиторий.');
    process.exit(1);
  }
  const s = res.body.service || {};
  console.log('✓ Сервис создан!');
  console.log('  id:       ', s.id);
  console.log('  dashboard:', s.dashboardUrl);
  console.log('  URL:      ', s.serviceDetails?.url || `https://${NAME}.onrender.com`);
  console.log('  deployId: ', res.body.deployId || '—');
  console.log('\n  Дальше каждый `git push` в main обновляет сайт автоматически.');
  console.log('  Проверка: curl https://' + (NAME) + '.onrender.com/api/health');
})().catch(e => { console.error('Ошибка:', e.message); process.exit(1); });

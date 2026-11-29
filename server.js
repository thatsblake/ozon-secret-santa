'use strict';
/* =========================================================================
   OZON · SECRET SANTA — внутренний сервис Тайного Санты
   Node.js только на встроенных модулях. Никаких npm-пакетов, CDN, БД и
   внешних API. Все данные лежат в data/db.json рядом с сервером.
   ========================================================================= */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
// На Render/VM можно смонтировать диск и указать DATA_DIR — код менять не надо
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const PORT = Number(process.env.PORT || 3000);
// Free-план Render засыпает после ~15 минут простоя. Встроенный «будильник»
// раз в KEEPALIVE_MIN минут дёргает собственный /api/health, чтобы сайт
// открывался мгновенно. Выключается переменной KEEPALIVE_MIN=0.
const KEEPALIVE_MIN = Number(process.env.KEEPALIVE_MIN ?? 10);
const SELF_URL = process.env.SELF_URL || (process.env.RENDER_EXTERNAL_URL || '').replace(/\/+$/, '');
const HOST = process.env.HOST || '0.0.0.0';

fs.mkdirSync(DATA_DIR, { recursive: true });

let DB = { games: {}, meta: { version: 1 } };
try {
  const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  if (parsed && parsed.games) DB = parsed;
} catch (_) { /* первый запуск */ }

/* -------------------------------------------------------------------------
   ХРАНИЛИЩЕ БЕЗ ОПЛАТЫ
   1. Локальный диск (data/db.json) — всегда источник правды в рантайме.
   2. Если задан GITHUB_DB_TOKEN (и GITHUB_DB_REPO), при старте БД подтягивается
      из приватного/публичного репозитория через GitHub Contents API, а изменения
      раз в DATA_SYNC_MS отправляются обратно. Так данные переживают редеплой и
      засыпание free-плана Render. Без токена сервер работает как обычно.
   ------------------------------------------------------------------------- */
const GH_TOKEN = process.env.GITHUB_DB_TOKEN || '';
const GH_REPO = process.env.GITHUB_DB_REPO || '';
const GH_BRANCH = process.env.GITHUB_DB_BRANCH || 'main';
const GH_PATH = process.env.GITHUB_DB_PATH || 'data/db.json';
const SYNC_MS = Math.max(3000, Number(process.env.DATA_SYNC_MS || 15000));
const REMOTE = !!(GH_TOKEN && GH_REPO);
let ghSha = null;
let dirty = false;
let syncing = false;
let lastSyncAt = 0;
let lastSyncError = '';

const b64 = s => Buffer.from(s, 'utf8').toString('base64');
const unb64 = s => Buffer.from(s, 'base64').toString('utf8');

async function ghFetch(method, body) {
  const url = `https://api.github.com/repos/${GH_REPO}/contents/${encodeURI(GH_PATH)}`;
  const r = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${GH_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'ozon-secret-santa',
      'Content-Type': 'application/json'
    },
    body: body ? JSON.stringify(body) : undefined
  });
  return r;
}

async function remotePull() {
  if (!REMOTE) return false;
  try {
    const r = await ghFetch('GET');
    if (r.status === 404) { ghSha = null; return false; }          // файла ещё нет — создадим при первом save
    if (!r.ok) { lastSyncError = `pull HTTP ${r.status}`; return false; }
    const j = await r.json();
    ghSha = j.sha || null;
    const parsed = JSON.parse(unb64(j.content || ''));
    if (parsed && parsed.games) {
      DB = parsed;
      try { fs.writeFileSync(DB_FILE, JSON.stringify(DB, null, 2)); } catch (_) {}
      lastSyncAt = now(); lastSyncError = '';
      return true;
    }
  } catch (e) { lastSyncError = String(e.message || e); }
  return false;
}

async function remotePush(reason = 'auto') {
  if (!REMOTE || syncing) return false;
  syncing = true;
  try {
    const content = JSON.stringify(DB, null, 2);
    let r = await ghFetch('PUT', {
      message: `db: ${reason} · ${new Date().toISOString()}`,
      content: b64(content),
      branch: GH_BRANCH,
      ...(ghSha ? { sha: ghSha } : {})
    });
    if (r.status === 409 || r.status === 422) {   // файл изменился извне — перечитываем sha и пробуем снова
      await remotePull();
      r = await ghFetch('PUT', {
        message: `db: ${reason} · ${new Date().toISOString()}`,
        content: b64(content), branch: GH_BRANCH, ...(ghSha ? { sha: ghSha } : {})
      });
    }
    if (!r.ok) { lastSyncError = `push HTTP ${r.status} ${(await r.text()).slice(0, 160)}`; return false; }
    const j = await r.json();
    ghSha = j.content?.sha || ghSha;
    dirty = false; lastSyncAt = now(); lastSyncError = '';
    return true;
  } catch (e) { lastSyncError = String(e.message || e); return false; }
  finally { syncing = false; }
}

function save() {
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(DB, null, 2));
  fs.renameSync(tmp, DB_FILE);
  dirty = true;
  scheduleSync();
}

let syncTimer = null;
function scheduleSync() {
  if (!REMOTE || syncTimer) return;
  syncTimer = setTimeout(() => { syncTimer = null; remotePush('auto'); }, SYNC_MS);
  if (syncTimer.unref) syncTimer.unref();
}

function storageInfo() {
  return {
    mode: REMOTE ? 'github' : 'disk',
    repo: REMOTE ? GH_REPO : null,
    path: REMOTE ? GH_PATH : null,
    branch: REMOTE ? GH_BRANCH : null,
    pending: dirty,
    lastSyncAt,
    lastSyncError,
    syncMs: REMOTE ? SYNC_MS : null
  };
}

/* ---------------------------------------------------------------- helpers */
const rid = (n = 9) => crypto.randomBytes(n).toString('base64url');
const token = () => crypto.randomBytes(24).toString('base64url');
const now = () => Date.now();
// сохраняем переводы строк и табы (письма, рассылки, правила), убираем только мусорные управляющие символы
const clean = (s, max = 2000) => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ').trim().slice(0, max);
const arr = v => Array.isArray(v) ? v : [];
const obj = v => (v && typeof v === 'object' && !Array.isArray(v)) ? v : {};
const uniq = a => [...new Set(a)];
const shuffle = a => { const b = a.slice(); for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
const slugify = s => clean(s, 60).toLowerCase().replace(/[^a-z0-9\-_ ]/g, '').trim().replace(/\s+/g, '-').replace(/-+/g, '-') || 'game-' + rid(3).toLowerCase();

function send(res, code, data, headers = {}) {
  const body = typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data);
  res.writeHead(code, {
    'Content-Type': typeof data === 'string' || Buffer.isBuffer(data) ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers
  });
  res.end(body);
}
const ok = (res, data) => send(res, 200, { ok: true, ...data });
const fail = (res, code, msg) => send(res, code, { ok: false, error: msg });

function readBody(req) {
  return new Promise((resolve, reject) => {
    let buf = '';
    req.on('data', c => {
      buf += c;
      if (buf.length > 2_000_000) { reject(new Error('Слишком большой запрос')); req.destroy(); }
    });
    req.on('end', () => {
      if (!buf) return resolve({});
      try { resolve(JSON.parse(buf)); } catch (_) { reject(new Error('Некорректный JSON')); }
    });
    req.on('error', reject);
  });
}

function logEvent(game, type, text, actor = 'Система', target = '', category = 'game') {
  game.history = game.history || [];
  game.history.unshift({ id: rid(6), ts: now(), type, text, actor, target, category });
  if (game.history.length > 800) game.history.length = 800;
}

/* ------------------------------------------------------------- facilites */
const DEFAULT_QUESTIONS = [
  { id: 'q_joy', title: 'Что вас всегда радует?', type: 'text', options: [], visibility: 'santa', required: false, placeholder: 'Например: кофе, настолки, тишина в офисе…' },
  { id: 'q_sweet', title: 'Какие у вас любимые сладости?', type: 'multi', options: ['Шоколад', 'Мармелад', 'Печенье', 'Ничего сладкого'], visibility: 'santa', required: false, placeholder: '' },
  { id: 'q_no', title: 'Что точно не хотели бы получить?', type: 'text', options: [], visibility: 'santa', required: false, placeholder: 'Чтобы подарок точно зашёл' }
];

const THEMES = ['polar', 'ozon', 'aurora', 'cosmos', 'cyber', 'sakura', 'frost', 'gold', 'halloween', 'tropic'];

function newGame(input = {}) {
  let slug = slugify(input.slug || input.title || 'santa');
  // Не блокируем создание из-за занятого адреса — аккуратно добавляем суффикс.
  // Иначе кнопка «Создать игру» кажется неработающей.
  if (DB.games[slug]) {
    const base = slug;
    let n = 2;
    while (DB.games[slug] && n < 100) slug = `${base}-${n++}`;
    if (DB.games[slug]) slug = `${base}-${rid(3).toLowerCase()}`;
  }
  const adminToken = token();
  const g = {
    id: rid(8),
    slug,
    title: clean(input.title, 120) || 'Тайный Санта',
    description: clean(input.description, 500) || 'Обмениваемся подарками и хорошим настроением ✨',
    theme: THEMES.includes(input.theme) ? input.theme : 'ozon',
    themeMode: input.themeMode === 'day' ? 'day' : 'night',
    createdAt: now(),
    adminToken,
    organizers: [],
    settings: {
      budget: Math.max(0, Number(input.budget) || 1500),
      currency: '₽',
      eventDate: clean(input.eventDate, 30) || '2026-12-25',
      eventTime: clean(input.eventTime, 20) || '18:00',
      place: clean(input.place, 160) || 'Офис · переговорная «Ёлка»',
      rules: clean(input.rules, 1000) || 'Подарок анонимный, вписывается в бюджет и вызывает улыбку. Упакуйте и подпишите только имя получателя 🎁',
      allowWishlist: input.allowWishlist !== false,
      allowChat: input.allowChat !== false,
      noMutual: input.noMutual !== false,
      avoidPast: input.avoidPast !== false,
      guessesEnabled: input.guessesEnabled !== false,
      showAvatarsOnly: !!input.showAvatarsOnly,
      questions: arr(input.questions).length ? arr(input.questions).slice(0, 10) : DEFAULT_QUESTIONS.map(q => ({ ...q })),
      exclusions: [],          // [[idA, idB]]
      pastExclusions: [],      // [[nameA, nameB]] —Internal, никогда не показывается участникам
      reveal: { enabled: false, all: false }
    },
    participants: {},
    manual: {},               // зафиксированные вручную пары santaId -> recipientId
    assignment: {},           // santaId -> recipientId
    draws: [],                // история жеребьёвок (для исключений прошлых лет)
    wishes: {},               // participantId -> [wish]
    messages: [],             // анонимные сообщения
    notices: [],              // рассылки организатора
    polls: [],
    guesses: {},
    history: [],
    demo: false
  };
  logEvent(g, 'created', 'Игра создана', 'Организатор');
  DB.games[slug] = g;
  save();
  return g;
}

function newParticipant(g, input = {}, opts = {}) {
  const id = rid(8);
  const p = {
    id,
    name: clean(input.name, 60) || 'Участник',
    email: clean(input.email, 120),
    telegram: clean(input.telegram, 80),
    avatar: clean(input.avatar, 8) || pickAvatar(g),
    token: token(),
    joinedAt: now(),
    lastSeen: now(),
    status: { joined: true, profileFilled: false, viewedAssignment: false, giftSent: false, giftReceived: false },
    readAt: { chat: 0, notices: 0 }
  };
  g.participants[id] = p;
  g.wishes[id] = [];
  g.answers = g.answers || {};
  g.answers[id] = obj(input.answers);
  g.letters = g.letters || {};
  g.letters[id] = clean(input.letter, 3000);
  logEvent(g, 'join', 'присоединился(ась) к игре', p.name, p.id, 'participant');
  if (!opts.silent && Object.keys(g.assignment || {}).length) insertNewcomer(g, id);
  return p;
}

const AVATARS = ['🎄', '⛄', '🦌', '🎁', '❄️', '🧦', '🕯️', '🍊', '🧸', '🌟', '🛷', '🔔', '🍪', '☃️', '🎅', '🤶'];
function pickAvatar(g) {
  const used = Object.values(g.participants).map(p => p.avatar);
  return AVATARS.find(a => !used.includes(a)) || AVATARS[Math.floor(Math.random() * AVATARS.length)];
}

/* ------------------------------------------------------- жеребьёвка (движок) */
function key(a, b) { return [a, b].sort().join('|'); }

function forbidden(g, santa, recipient) {
  if (santa === recipient) return true;
  const ex = new Set(arr(g.settings.exclusions).map(p => key(p[0], p[1])));
  if (ex.has(key(santa, recipient))) return true;
  if (g.settings.avoidPast) {
    const names = arr(g.settings.pastExclusions);
    const a = g.participants[santa]?.name?.toLowerCase();
    const b = g.participants[recipient]?.name?.toLowerCase();
    if (a && b && names.some(p => key(p[0], p[1]) === key(a, b))) return true;
  }
  return false;
}

/** Поиск идеального паросочетания: MRV + случайный порядок + бэктрекинг.
 *  fixed — уже занятые пары (ручные или сохранённые), их не трогаем. */
function solvePairs(g, fixed = {}, opts = {}) {
  const ids = Object.keys(g.participants);
  if (ids.length < 2) throw new Error('Нужно хотя бы два участника');
  const fixedS = new Set(Object.keys(fixed));
  const fixedR = new Set(Object.values(fixed));
  for (const [s, r] of Object.entries(fixed)) {
    if (!g.participants[s] || !g.participants[r]) throw new Error('В сохранённых парах есть удалённый участник');
    if (forbidden(g, s, r)) throw new Error('Одна из зафиксированных пар нарушает исключения');
  }
  if (uniq(Object.values(fixed)).length !== Object.values(fixed).length) throw new Error('Одному получателю назначены два Санты');

  const santas = ids.filter(i => !fixedS.has(i));
  const recipients = ids.filter(i => !fixedR.has(i));
  if (santas.length !== recipients.length) throw new Error('Несогласованность сохранённых пар');

  const current = { ...fixed };
  const attempts = opts.attempts || 260;
  let lastError = null;

  for (let attempt = 0; attempt < attempts; attempt++) {
    const assigned = { ...current };
    const receiverOf = new Map(Object.entries(assigned).map(([s, r]) => [r, s]));
    const freeRecipients = new Set(recipients);
    const pending = new Set(santas);
    let dead = false;

    while (pending.size) {
      // MRV: сначала Санты с наименьшим числом доступных получателей
      let best = null, bestOpts = null;
      for (const s of shuffle([...pending])) {
        const cand = recipients.filter(r => freeRecipients.has(r) && !forbidden(g, s, r)
          && !(g.settings.noMutual && assigned[r] === s));
        if (!bestOpts || cand.length < bestOpts.length) { best = s; bestOpts = shuffle(cand); }
        if (cand.length === 0) break;
      }
      if (!best || bestOpts.length === 0) { dead = true; break; }
      let placed = false;
      for (const r of bestOpts) {
        if (!freeRecipients.has(r)) continue;
        if (g.settings.noMutual && assigned[r] === best) continue;
        if (forbidden(g, best, r)) continue;
        // не создаём взаимную пару с уже назначенным получателем
        assigned[best] = r;
        freeRecipients.delete(r);
        pending.delete(best);
        placed = true;
        break;
      }
      if (!placed) { dead = true; break; }
    }
    if (!dead && freeRecipients.size === 0) return assigned;
    lastError = 'Не удалось подобрать пары без нарушений';
  }
  throw new Error(lastError || 'Не удалось подобрать пары. Попробуйте убрать часть исключений');
}

function commitDraw(g, pairs, note = 'Жеребьёвка проведена') {
  g.assignment = pairs;
  g.draws.unshift({ id: rid(6), ts: now(), pairs: { ...pairs }, note });
  if (g.draws.length > 30) g.draws.length = 30;
  logEvent(g, 'draw', note, 'Организатор');
}

function autoExclusionsFromPast(g, sources) {
  // sources: [{pairs:{santa:recipient}, participants:{id:name}}]
  let added = 0;
  const byName = new Map(Object.entries(g.participants).map(([id, p]) => [p.name.trim().toLowerCase(), id]));
  for (const src of sources) {
    for (const [sid, rid2] of Object.entries(src.pairs || {})) {
      const a = src.names?.[sid]?.trim().toLowerCase();
      const b = src.names?.[rid2]?.trim().toLowerCase();
      if (!a || !b) continue;
      const ia = byName.get(a), ib = byName.get(b);
      if (!ia || !ib || ia === ib) continue;
      const k = key(ia, ib);
      if (!arr(g.settings.exclusions).some(p => key(p[0], p[1]) === k)) {
        g.settings.exclusions.push([ia, ib]);
        added++;
      }
    }
  }
  return added;
}

/** Включить новичка в уже готовую цепочку, не перетасовывая остальных. */
function insertNewcomer(g, id) {
  try {
    const pairs = { ...g.assignment };
    const santas = Object.keys(pairs);
    if (!santas.length) return;
    const candidates = shuffle(santas.filter(s => !forbidden(g, s, id) && !forbidden(g, id, pairs[s])));
    for (const s of candidates) {
      const oldR = pairs[s];
      if (g.settings.noMutual && (pairs[id] === s || pairs[oldR] === id)) continue;
      pairs[s] = id;
      pairs[id] = oldR;
      g.assignment = pairs;
      logEvent(g, 'pairs', 'Новый участник встроен в пары без пережеребьёвки', 'Система', id);
      return;
    }
    const rebuilt = solvePairs(g, g.manual || {});
    commitDraw(g, rebuilt, 'Пары пересобраны после добавления участника');
  } catch (e) {
    logEvent(g, 'pairs', 'Не удалось встроить новичка: нужна жеребьёвка', 'Система', id);
  }
}

/** Удалить участника и аккуратно сомкнуть цепочку A → X → B  ⇒  A → B */
function repairAfterRemove(g, id) {
  const pairs = { ...g.assignment };
  if (!Object.keys(pairs).length) return;
  const giver = Object.keys(pairs).find(s => pairs[s] === id);
  const receiver = pairs[id];
  delete pairs[id];
  delete g.manual[id];
  for (const [s, r] of Object.entries(g.manual)) if (r === id) delete g.manual[s];
  if (giver && receiver && giver !== receiver && !forbidden(g, giver, receiver)) {
    pairs[giver] = receiver;
    g.assignment = pairs;
    logEvent(g, 'pairs', 'Цепочка пар сомкнулась автоматически', 'Система');
  } else {
    try { commitDraw(g, solvePairs(g, g.manual || {}), 'Пары пересобраны после удаления участника'); }
    catch (e) { g.assignment = {}; logEvent(g, 'pairs', 'Пары сброшены: нужна новая жеребьёвка', 'Система'); }
  }
}

/* --------------------------------------------------- доставка и анонимность */
// разрешаем только http(s), чтобы в href не попал javascript:
function safeLink(v) {
  const raw = clean(v, 500);
  if (!raw) return '';
  try {
    const u = new URL(/^https?:\/\//i.test(raw) ? raw : 'https://' + raw);
    return (u.protocol === 'http:' || u.protocol === 'https:') ? u.toString() : '';
  } catch (_) { return ''; }
}
// анонимные псевдонимы в общем чате: стабильны в рамках игры, не раскрывают имя
const NICK_ADJ = ['Снежный', 'Мандариновый', 'Пушистый', 'Полярный', 'Тёплый', 'Звёздный', 'Ледяной', 'Пряничный', 'Мятный', 'Сияющий'];
const NICK_NOUN = ['Олень', 'Снеговик', 'Эльф', 'Пингвин', 'Кот', 'Дед', 'Снегирь', 'Морж', 'Ёж', 'Тюлень'];
function anonNick(g, id) {
  g.nicks = g.nicks || {};
  if (!g.nicks[id]) {
    const h = crypto.createHash('sha1').update(g.id + ':' + id).digest();
    g.nicks[id] = `${NICK_ADJ[h[0] % NICK_ADJ.length]} ${NICK_NOUN[h[1] % NICK_NOUN.length]} · ${(h[2] % 90) + 10}`;
  }
  return g.nicks[id];
}

/* ----------------------------------------------------------- actor / auth */
function resolve(g, req, url) {
  const raw = clean(req.headers['x-auth-token'] || url.searchParams.get('token') || '', 2000);
  const tokens = raw.split(',').map(t => t.trim()).filter(Boolean);
  let admin = null, me = null;
  for (const t of tokens) {
    if (t === g.adminToken) admin = { role: 'owner', name: 'Организатор', token: t };
    else {
      const o = arr(g.organizers).find(x => x.token === t);
      if (o) admin = { role: 'organizer', name: o.name, token: t };
      else {
        const p = Object.values(g.participants).find(x => x.token === t);
        if (p) me = p;
      }
    }
  }
  return { admin, me, tokens };
}
const isAdmin = a => !!(a && a.admin);

/* -------------------------------------------------------------- state v1 */
function publicParticipant(g, p, viewer) {
  const answers = {};
  for (const q of arr(g.settings.questions)) {
    if (q.visibility === 'all' || viewer === 'admin' || viewer === 'self') {
      const v = g.answers?.[p.id]?.[q.id];
      if (v !== undefined && v !== '' && !(Array.isArray(v) && !v.length)) answers[q.id] = v;
    }
  }
  return {
    id: p.id, name: p.name, avatar: p.avatar, joinedAt: p.joinedAt,
    status: { ...p.status }, answers,
    letter: (viewer === 'admin' || viewer === 'self') ? (g.letters?.[p.id] || '') : (qVisibleLetter(g) ? g.letters?.[p.id] || '' : ''),
    wishCount: arr(g.wishes[p.id]).length
  };
}
function qVisibleLetter(g) { return true; } // письмо Санте — публичная часть анкеты

function wishForViewer(g, ownerId, viewerId, admin) {
  return arr(g.wishes[ownerId]).map(w => {
    const reserved = !!w.reservedBy;
    const byMe = w.reservedBy === viewerId;
    const out = {
      id: w.id, title: w.title, link: w.link, price: w.price, priority: w.priority, note: w.note,
      image: w.image || '', giftId: w.giftId || '', fromCatalog: !!w.fromCatalog,
      createdAt: w.createdAt,
      reserved: ownerId === viewerId ? undefined : reserved, // получатель не видит бронь — сохраняем интригу
      byMe: byMe,
      reservedBy: admin ? w.reservedBy : undefined
    };
    return out;
  });
}

function pairThread(g, p) {
  const recipient = g.assignment?.[p.id];
  const santa = Object.keys(g.assignment || {}).find(s => g.assignment[s] === p.id);
  if (!recipient && !santa) return null;
  return { recipient, santa };
}

function chatFor(g, p) {
  const th = pairThread(g, p);
  if (!th) return { messages: [], unread: 0, hasPair: false };
  const msgs = g.messages.filter(m => m.thread === 'pair' &&
    ((m.from === p.id && (m.to === th.recipient || m.to === th.santa)) ||
     (m.to === p.id && (m.from === th.recipient || m.from === th.santa))));
  const mapped = msgs.sort((a, b) => a.ts - b.ts).map(m => ({
    id: m.id, ts: m.ts, text: m.text, mine: m.from === p.id,
    author: m.from === p.id ? 'Вы' : (m.from === th.santa ? '🎅 Ваш Санта' : '🎁 Ваш подопечный'),
    read: !!m.read
  }));
  const support = g.messages.filter(m => m.thread === 'support' && (m.from === p.id || m.to === p.id))
    .sort((a, b) => a.ts - b.ts).map(m => ({
      id: m.id, ts: m.ts, text: m.text, mine: m.from === p.id,
      author: m.from === p.id ? 'Вы' : '💙 Организатор', read: !!m.read, support: true
    }));
  const all = [...mapped.map(m => ({ ...m, support: false })), ...support].sort((a, b) => a.ts - b.ts);
  const unread = g.messages.filter(m => m.to === p.id && !m.read).length;
  return { messages: all, unread, hasPair: true, santaId: th.santa, recipientId: th.recipient };
}

function buildState(g, act) {
  const { admin, me } = act;
  const allP = Object.values(g.participants);
  const participants = allP.map(p => publicParticipant(g, p, admin ? 'admin' : (me && me.id === p.id ? 'self' : 'public')));
  const counts = {
    participants: allP.length,
    joined: allP.filter(p => p.status.joined).length,
    filled: allP.filter(p => p.status.profileFilled).length,
    viewed: allP.filter(p => p.status.viewedAssignment).length,
    sent: allP.filter(p => p.status.giftSent).length,
    received: allP.filter(p => p.status.giftReceived).length
  };

  const reveal = obj(g.settings.reveal);
  const out = {
    ok: true,
    game: {
      id: g.id, slug: g.slug, title: g.title, description: g.description,
      theme: g.theme, themeMode: g.themeMode, createdAt: g.createdAt, demo: g.demo,
      settings: {
        budget: g.settings.budget, currency: g.settings.currency,
        eventDate: g.settings.eventDate, eventTime: g.settings.eventTime,
        place: g.settings.place, rules: g.settings.rules,
        allowWishlist: g.settings.allowWishlist, allowChat: g.settings.allowChat,
        noMutual: g.settings.noMutual, avoidPast: g.settings.avoidPast,
        guessesEnabled: g.settings.guessesEnabled, showAvatarsOnly: g.settings.showAvatarsOnly,
        questions: arr(g.settings.questions), reveal: { enabled: !!reveal.enabled, all: !!reveal.all },
        exclusionsCount: arr(g.settings.exclusions).length + arr(g.settings.pastExclusions).length
      },
      drawn: Object.keys(g.assignment || {}).length > 0,
      counts,
      participants,
      wishlists: Object.fromEntries(allP.map(p => [p.id, arr(g.wishes[p.id]).map(w => ({
        id: w.id, title: w.title, link: w.link, price: w.price, priority: w.priority, note: w.note,
        image: w.image || '', giftId: w.giftId || '', fromCatalog: !!w.fromCatalog, createdAt: w.createdAt,
        reserved: (me && p.id !== me.id && !!w.reservedBy) || undefined,
        byMe: !!me && w.reservedBy === me.id
      }))])),
      polls: arr(g.polls).map(p => ({
        id: p.id, question: p.question, multiple: !!p.multiple, closed: !!p.closed, ts: p.ts,
        options: arr(p.options).map(o => ({ id: o.id, text: o.text, votes: arr(o.votes).length,
          myVote: me ? arr(o.votes).includes(me.id) : false }))
      })),
      notices: [], themes: THEMES,
      games: Object.values(DB.games).map(x => ({ slug: x.slug, title: x.title, theme: x.theme, count: Object.keys(x.participants).length, draws: arr(x.draws).length }))
    },
    me: null,
    admin: null
  };

  // ---- уведомления / рассылки
  const notices = arr(g.notices).slice().sort((a, b) => b.ts - a.ts);
  if (admin) {
    out.game.notices = notices.map(n => ({ ...n, readCount: arr(n.readBy).length }));
  } else if (me) {
    out.game.notices = notices.filter(n => arr(n.targets).includes(me.id)).map(n => ({
      id: n.id, ts: n.ts, text: n.text, title: n.title, read: arr(n.readBy).includes(me.id)
    }));
  }

  // ---- вид участника
  if (me) {
    const recId = g.assignment?.[me.id];
    const santaId = Object.keys(g.assignment || {}).find(s => g.assignment[s] === me.id);
    const chat = chatFor(g, me);
    const recipientFull = recId ? {
      ...publicParticipant(g, g.participants[recId], 'admin'),
      wishes: wishForViewer(g, recId, me.id, false),
      answers: Object.fromEntries(arr(g.settings.questions).map(q => [q.id, g.answers?.[recId]?.[q.id]]).filter(([, v]) => v !== undefined && v !== '')),
      delivery: obj(g.delivery?.[recId])
    } : null;
    out.me = {
      id: me.id, name: me.name, email: me.email, telegram: me.telegram, avatar: me.avatar,
      token: me.token, joinedAt: me.joinedAt, status: { ...me.status },
      answers: obj(g.answers?.[me.id]), letter: g.letters?.[me.id] || '',
      delivery: obj(g.delivery?.[me.id]),
      wishes: wishForViewer(g, me.id, me.id, false),
      recipient: recipientFull,
      mySanta: reveal.enabled && santaId ? { id: santaId, name: g.participants[santaId].name, avatar: g.participants[santaId].avatar } : null,
      guess: g.guesses?.[me.id] || null,
      guessCorrect: reveal.enabled && g.guesses?.[me.id] ? g.guesses[me.id] === santaId : null,
      chat,
      lobby: {
        messages: arr(g.lobby).slice(-120).map(m => ({ id: m.id, ts: m.ts, nick: m.nick, text: m.text, mine: m.from === me.id })),
        myNick: anonNick(g, me.id)
      },
      unread: {
        chat: chat.unread,
        notices: arr(g.notices).filter(n => arr(n.targets).includes(me.id) && !arr(n.readBy).includes(me.id)).length
      },
      canReserveFor: recId || null
    };
    me.lastSeen = now();
  }

  // ---- вид организатора (все premium-данные)
  if (admin) {
    out.admin = {
      role: admin.role, name: admin.name,
      pairs: Object.entries(g.assignment || {}).map(([s, r]) => ({
        santaId: s, recipientId: r, locked: !!(g.manual && g.manual[s] === r)
      })),
      manual: { ...(g.manual || {}) },
      participants: allP.map(p => ({
        id: p.id, name: p.name, avatar: p.avatar, email: p.email, telegram: p.telegram,
        joinedAt: p.joinedAt, lastSeen: p.lastSeen, status: { ...p.status },
        answers: obj(g.answers?.[p.id]), letter: g.letters?.[p.id] || '',
        wishCount: arr(g.wishes[p.id]).length, token: p.token
      })),
      wishlists: Object.fromEntries(allP.map(p => [p.id, wishForViewer(g, p.id, me ? me.id : null, true)])),
      histories: arr(g.history),
      stats: counts,
      organizers: [{ name: 'Владелец', role: 'owner', token: admin.role === 'owner' ? g.adminToken : null }]
        .concat(arr(g.organizers).map(o => ({ name: o.name, role: 'organizer', token: o.token }))),
      draws: arr(g.draws).map(d => ({ id: d.id, ts: d.ts, note: d.note, count: Object.keys(d.pairs || {}).length })),
      exclusions: arr(g.settings.exclusions).map(p => ({ a: p[0], b: p[1], nameA: g.participants[p[0]]?.name || '?', nameB: g.participants[p[1]]?.name || '?' })),
      pastCount: arr(g.settings.pastExclusions).length,
      support: arr(g.messages).filter(m => m.thread === 'support').sort((a, b) => a.ts - b.ts).map(m => ({
        id: m.id, ts: m.ts, text: m.text, from: m.from, to: m.to,
        fromName: m.from === 'admin' ? 'Организатор' : (g.participants[m.from]?.name || '?'),
        toName: m.to === 'admin' ? 'Организатор' : (g.participants[m.to]?.name || '?'),
        mine: m.from === 'admin', read: !!m.read, unread: m.from !== 'admin' && !m.read
      })),
      reveal: { enabled: !!reveal.enabled, all: !!reveal.all },
      budget: g.settings.budget
    };
    out.game.history = arr(g.history).slice(0, 300);
    out.game.draws = out.admin.draws;
  }

  // ---- раскрытие имён для всех
  if (reveal.enabled && reveal.all) {
    out.game.revealedPairs = Object.entries(g.assignment || {}).map(([s, r]) => ({
      santa: { name: g.participants[s]?.name, avatar: g.participants[s]?.avatar },
      recipient: { name: g.participants[r]?.name, avatar: g.participants[r]?.avatar }
    }));
  }
  return out;
}

/* ------------------------------------------------------------------ демо */
function seedDemo() {
  if (DB.games.demo) return;
  const g = newGame({
    slug: 'demo', title: 'Тайный Санта · Демо-команда', theme: 'ozon',
    description: 'Демо-игра: можно потрогать все функции, а потом удалить',
    budget: 2000, eventDate: '2026-12-25', eventTime: '18:30',
    place: 'Ozon · этаж 4, кухня',
    questions: [
      ...DEFAULT_QUESTIONS,
      { id: 'q_size', title: 'Размер одежды', type: 'single', options: ['XS', 'S', 'M', 'L', 'XL', 'Не дарить одежду'], visibility: 'all', required: false, placeholder: '' },
      { id: 'q_coffee', title: 'Кофе или чай?', type: 'single', options: ['Кофе', 'Чай', 'Какао', 'Ни то, ни другое'], visibility: 'all', required: false, placeholder: '' },
      { id: 'q_budget', title: 'Любимый способ провести выходные', type: 'text', options: [], visibility: 'santa', required: false, placeholder: '' }
    ]
  });
  g.demo = true;
  const people = [
    ['Ольга', '🎄'], ['Михаил', '⛄'], ['Анна', '🦌'], ['Борис', '🎁'], ['Дарья', '❄️'], ['Егор', '🍊']
  ];
  const letters = [
    'Обожаю настолки, термокружки и всё, что пахнет мандаринами. Не дарите свечи — аллергия 🍊',
    'Кофе, механические клавиатуры и виниловые пластинки. Размер футболки — L.',
    'Книги, акварель и уютные носки. Очень радуюсь открыткам с добрыми словами ✨',
    'Гаджеты для кухни, острые соусы и билеты в кино. Сладости не ем.',
    'Йога, специи, красивые блокноты. Люблю сюрпризы, но боюсь щекотки 🎁',
    'Лыжи, пазлы и хороший чай. Мечтаю о шапке с помпоном.'
  ];
  const answers = [
    { q_joy: 'Настолки и мандарины', q_sweet: ['Мармелад'], q_no: 'Свечи и ароматизаторы', q_size: 'M', q_coffee: 'Какао', q_budget: 'Играем в настолки всей командой' },
    { q_joy: 'Хороший кофе и тишина', q_sweet: ['Шоколад'], q_no: 'Носки', q_size: 'L', q_coffee: 'Кофе', q_budget: 'Пластинки и гаражи' },
    { q_joy: 'Книги и акварель', q_sweet: ['Печенье'], q_no: 'Ничего громкого', q_size: 'S', q_coffee: 'Чай', q_budget: 'Рисую у окна' },
    { q_joy: 'Острые соусы и кино', q_sweet: ['Ничего сладкого'], q_no: 'Сладости', q_size: 'XL', q_coffee: 'Кофе', q_budget: 'Готовлю для друзей' },
    { q_joy: 'Йога и блокноты', q_sweet: ['Мармелад', 'Шоколад'], q_no: 'Пыльные сувениры', q_size: 'S', q_coffee: 'Чай', q_budget: 'Походы и бани' },
    { q_joy: 'Лыжи и пазлы', q_sweet: ['Печенье'], q_no: 'Кофе', q_size: 'L', q_coffee: 'Чай', q_budget: 'Зимний лес' }
  ];
  const wishTitles = [
    ['Настольная игра «Каркассон»', 'Термокружка с гравировкой', 'Коробка мандаринов'],
    ['Зерновой кофе 1 кг', 'Подставка под клавиатуру', 'Винил: джаз 60-х'],
    ['Набор акварели', 'Книжная карта Ozon', 'Уютные носки'],
    ['Набор острых соусов', 'Сертификат в кино', 'Кухонные весы'],
    ['Красивый блокнот', 'Коврик для йоги', 'Набор специй'],
    ['Шапка с помпоном', 'Пазл 1000 деталей', 'Хороший чай улун']
  ];
  const ids = [];
  people.forEach(([name, avatar], i) => {
    const p = newParticipant(g, { name, avatar, email: `${['olga','misha','anna','boris','dasha','egor'][i]}@team.local`, letter: letters[i] }, { silent: true });
    ids.push(p.id);
    g.answers[p.id] = answers[i];
    p.status.profileFilled = true;
    p.status.viewedAssignment = i < 5;
    p.status.giftSent = i < 3;
    p.status.giftReceived = i < 2;
    wishTitles[i].forEach((t, j) => {
      g.wishes[p.id].push({ id: rid(6), title: t, link: '', price: [1490, 890, 1990][j], priority: j === 0 ? 'high' : 'normal', note: '', createdAt: now() - 86400000 * (j + 1), reservedBy: null });
    });
  });
  g.settings.exclusions = [[ids[0], ids[1]]]; // Ольга и Михаил — пара, не дарят друг другу
  const pairs = solvePairs(g, {});
  commitDraw(g, pairs, 'Демо-жеребьёвка');
  const s0 = Object.keys(pairs)[0], r0 = pairs[s0];
  g.messages.push(
    { id: rid(6), ts: now() - 7200000, thread: 'pair', from: r0, to: s0, text: 'Привет, Санта! Подскажи, ты уже присмотрел что-нибудь? 🎄', read: true },
    { id: rid(6), ts: now() - 6900000, thread: 'pair', from: s0, to: r0, text: 'Привет! Уже всё придумал, будет кое-что тёплое и очень зимнее ❄️', read: false },
    { id: rid(6), ts: now() - 3600000, thread: 'support', from: ids[2], to: 'admin', text: 'А во сколько вручение и где собираемся?', read: false }
  );
  g.polls.push({
    id: rid(6), ts: now() - 86400000, question: 'Когда устраиваем вручение?', multiple: false, closed: false,
    options: [
      { id: rid(5), text: '25 декабря, 18:30', votes: [ids[0], ids[1], ids[2]] },
      { id: rid(5), text: '26 декабря, 13:00', votes: [ids[3]] },
      { id: rid(5), text: 'Корпоратив 19 декабря', votes: [ids[4], ids[5]] }
    ]
  });
  g.notices.push({ id: rid(6), ts: now() - 172800000, title: 'Старт игры 🎄', text: 'Привет! Заполните анкету и вишлист до 20 декабря. Бюджет — 2 000 ₽.', targets: ids, readBy: [ids[0], ids[1]] });
  logEvent(g, 'settings', 'Настроены вопросы анкеты', 'Организатор');
  logEvent(g, 'poll', 'Создан опрос «Когда устраиваем вручение?»', 'Организатор');
  logEvent(g, 'notice', 'Отправлено напоминание всем участникам', 'Организатор');
  save();
}

/* ------------------------------------------------------------------- SSE */
const sseClients = new Map();
function bump(slug, type = 'update') {
  const set = sseClients.get(slug);
  if (!set) return;
  const payload = `event: update\ndata: ${JSON.stringify({ type, ts: now() })}\n\n`;
  for (const res of set) { try { res.write(payload); } catch (_) { set.delete(res); } }
}

/* ------------------------------------------------------------------ API */
async function api(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean); // ['api', ...]
  const method = req.method.toUpperCase();
  const p = parts.slice(1);

  // --- публичное -------------------------------------------------------
  if (p[0] === 'health' && method === 'GET') {
    return ok(res, { status: 'ok', uptime: Math.round(process.uptime()), games: Object.keys(DB.games).length, version: '1.2.0', build: '2026-11-29-snow', storage: storageInfo() });
  }
  if (p[0] === 'storage' && method === 'GET') {
    return ok(res, { storage: storageInfo() });
  }
  if (p[0] === 'storage' && p[1] === 'sync' && method === 'POST') {
    if (!REMOTE) return fail(res, 400, 'Синхронизация не настроена (нет GITHUB_DB_TOKEN)');
    const done = await remotePush('manual');
    return done ? ok(res, { storage: storageInfo() }) : fail(res, 502, lastSyncError || 'Не удалось сохранить в GitHub');
  }
  if (p[0] === 'bootstrap' && method === 'GET') {
    return ok(res, {
      games: Object.values(DB.games).map(g => ({
        slug: g.slug, title: g.title, theme: g.theme, demo: g.demo,
        count: Object.keys(g.participants).length, drawn: !!Object.keys(g.assignment || {}).length,
        eventDate: g.settings.eventDate
      })),
      themes: THEMES,
      demoExists: !!DB.games.demo
    });
  }
  if (p[0] === 'demo' && method === 'GET') {
    if (!DB.games.demo) seedDemo();
    const g = DB.games.demo;
    return ok(res, {
      slug: g.slug, adminToken: g.adminToken,
      users: Object.values(g.participants).map(x => ({ id: x.id, name: x.name, avatar: x.avatar, token: x.token }))
    });
  }
  if (p[0] === 'games' && p.length === 1 && method === 'POST') {
    const b = await readBody(req);
    try {
      const g = newGame(b);
      bump('*');
      return ok(res, { slug: g.slug, adminToken: g.adminToken, game: { title: g.title, theme: g.theme } });
    } catch (e) { return fail(res, 400, e.message); }
  }

  // --- всё остальное требует игру ---------------------------------------
  if (p[0] !== 'games' || !p[1]) return fail(res, 404, 'Не найдено');
  const slug = decodeURIComponent(p[1]);
  const g = DB.games[slug];
  if (!g) return fail(res, 404, 'Игра не найдена');
  const act = resolve(g, req, url);
  const rest = p.slice(2);

  // SSE — живые обновления (чат, статусы, рассылки) без внешних сервисов
  if (!rest.length && method === 'GET' && url.searchParams.get('stream') === '1') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive', 'X-Accel-Buffering': 'no'
    });
    res.write(': connected\n\n');
    if (!sseClients.has(slug)) sseClients.set(slug, new Set());
    const set = sseClients.get(slug); set.add(res);
    const hb = setInterval(() => { try { res.write(': ping\n\n'); } catch (_) {} }, 20000);
    req.on('close', () => { clearInterval(hb); set.delete(res); });
    return;
  }

  if (!rest.length && method === 'GET') return send(res, 200, buildState(g, act));

  // --- вступление в игру (регистрация и email не нужны) ------------------
  if (rest[0] === 'join' && method === 'POST') {
    const b = await readBody(req);
    if (!clean(b.name)) return fail(res, 400, 'Введите имя');
    const p2 = newParticipant(g, b);
    p2.status.joined = true;
    save(); bump(slug, 'join');
    return ok(res, { id: p2.id, token: p2.token, name: p2.name, avatar: p2.avatar });
  }

  // --- экспорт / импорт (админ) ----------------------------------------
  if (rest[0] === 'export' && method === 'GET') {
    if (!isAdmin(act)) return fail(res, 403, 'Нужны права организатора');
    const format = url.searchParams.get('format') === 'csv' ? 'csv' : 'json';
    if (format === 'json') return send(res, 200, JSON.stringify(g, null, 2), { 'Content-Type': 'application/json; charset=utf-8' });
    const rows = [['Санта', 'Получатель', 'Email', 'Бюджет']];
    for (const [s, r] of Object.entries(g.assignment || {})) {
      const A = g.participants[s], B = g.participants[r];
      rows.push([A?.name || '', B?.name || '', A?.email || '', String(g.settings.budget)]);
    }
    const csv = '\uFEFF' + rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\r\n');
    return send(res, 200, csv, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${slug}-pairs.csv"` });
  }

  // --- участник: свои данные --------------------------------------------
  if (rest[0] === 'me') {
    if (!act.me) return fail(res, 401, 'Сначала присоединитесь к игре');
    const me = act.me;
    if (rest[1] === 'profile' && method === 'POST') {
      const b = await readBody(req);
      if (b.name !== undefined) me.name = clean(b.name, 60) || me.name;
      if (b.email !== undefined) me.email = clean(b.email, 120);
      if (b.telegram !== undefined) me.telegram = clean(b.telegram, 80);
      if (b.avatar !== undefined) me.avatar = clean(b.avatar, 8) || me.avatar;
      if (b.letter !== undefined) g.letters[me.id] = clean(b.letter, 3000);
      if (b.delivery !== undefined) {
        const d = obj(b.delivery);
        g.delivery = g.delivery || {};
        g.delivery[me.id] = {
          pvz: clean(d.pvz, 200),
          address: clean(d.address, 300),
          city: clean(d.city, 80),
          note: clean(d.note, 200),
          updatedAt: now()
        };
      }
      if (b.answers !== undefined) g.answers[me.id] = obj(b.answers);
      const meaningful = arr(g.settings.questions).some(q => {
        const v = g.answers[me.id]?.[q.id]; return v !== undefined && v !== '' && !(Array.isArray(v) && !v.length);
      }) || !!g.letters[me.id];
      me.status.profileFilled = meaningful;
      logEvent(g, 'profile', meaningful ? 'заполнил(а) анкету' : 'обновил(а) карточку', me.name, me.id, 'participant');
      save(); bump(slug, 'profile'); return ok(res, {});
    }
    if (rest[1] === 'status' && method === 'POST') {
      const b = await readBody(req);
      const allowed = ['profileFilled', 'viewedAssignment', 'giftSent', 'giftReceived'];
      for (const k of allowed) if (k in b) me.status[k] = !!b[k];
      const labels = { giftSent: 'отметил(а) подарок отправленным', giftReceived: 'получил(а) подарок 🎉', viewedAssignment: 'узнал(а) своего подопечного' };
      if (labels[b.changed]) logEvent(g, 'status', labels[b.changed], me.name, me.id, 'participant');
      save(); bump(slug, 'status'); return ok(res, {});
    }
    if (rest[1] === 'wishes' && method === 'POST') {
      const b = await readBody(req);
      if (!clean(b.title)) return fail(res, 400, 'Введите название');
      const w = {
        id: rid(6), title: clean(b.title, 160), link: safeLink(b.link), price: Math.max(0, Number(b.price) || 0),
        priority: clean(b.priority, 20) || 'normal', note: clean(b.note, 300), createdAt: now(), reservedBy: null,
        image: clean(b.image, 300),        // картинка из встроенного каталога
        giftId: clean(b.giftId, 40),       // id подарка каталога (если выбран из каталога)
        fromCatalog: !!b.giftId
      };
      g.wishes[me.id] = g.wishes[me.id] || []; g.wishes[me.id].push(w);
      logEvent(g, 'wish', 'добавил(а) желание в вишлист', me.name, me.id, 'participant');
      save(); bump(slug, 'wish'); return ok(res, { id: w.id });
    }
    if (rest[1] === 'wishes' && rest[2] && method === 'PATCH') {
      const w = arr(g.wishes[me.id]).find(x => x.id === rest[2]);
      if (!w) return fail(res, 404, 'Желание не найдено');
      const b = await readBody(req);
      if (b.title !== undefined) w.title = clean(b.title, 160);
      if (b.link !== undefined) w.link = safeLink(b.link);
      if (b.image !== undefined) w.image = clean(b.image, 300);
      if (b.note !== undefined) w.note = clean(b.note, 300);
      if (b.price !== undefined) w.price = Math.max(0, Number(b.price) || 0);
      if (b.priority !== undefined) w.priority = clean(b.priority, 20);
      if (b.note !== undefined) w.note = clean(b.note, 300);
      save(); bump(slug, 'wish'); return ok(res, {});
    }
    if (rest[1] === 'wishes' && rest[2] && method === 'DELETE') {
      g.wishes[me.id] = arr(g.wishes[me.id]).filter(x => x.id !== rest[2]);
      save(); bump(slug, 'wish'); return ok(res, {});
    }
    if (rest[1] === 'reserve' && method === 'POST') {
      const b = await readBody(req);
      const recId = g.assignment?.[me.id];
      if (!recId) return fail(res, 400, 'Жеребьёвка ещё не прошла');
      const w = arr(g.wishes[recId]).find(x => x.id === b.id);
      if (!w) return fail(res, 404, 'Желание не найдено');
      if (w.reservedBy && w.reservedBy !== me.id) return fail(res, 409, 'Это уже забронировал другой Санта');
      w.reservedBy = !!b.reserve ? me.id : null;
      w.reservedAt = now();
      logEvent(g, 'wish', !!b.reserve ? 'забронировал(а) подарок' : 'снял(а) бронь подарка', me.name, recId, 'participant');
      save(); bump(slug, 'wish'); return ok(res, {});
    }
    if (rest[1] === 'message' && method === 'POST') {
      const b = await readBody(req);
      const text = clean(b.text, 1500);
      if (!text) return fail(res, 400, 'Пустое сообщение');
      if (b.to === 'lobby') {
        if (!g.settings.allowChat) return fail(res, 400, 'Чат отключён организатором');
        g.lobby = arr(g.lobby);
        const nick = anonNick(g, me.id);
        g.lobby.push({ id: rid(6), ts: now(), from: me.id, nick, text });
        if (g.lobby.length > 500) g.lobby = g.lobby.slice(-500);
        logEvent(g, 'message', 'написал(а) в общий анонимный чат', nick, me.id, 'participant');
        save(); bump(slug, 'message'); return ok(res, {});
      }
      if (b.to === 'support') {
        g.messages.push({ id: rid(6), ts: now(), thread: 'support', from: me.id, to: 'admin', text, read: false });
      } else {
        const th = pairThread(g, me);
        if (!th) return fail(res, 400, 'Жеребьёвка ещё не прошла');
        const to = b.to === 'santa' ? th.santa : th.recipient;
        if (!to) return fail(res, 400, 'Собеседник не найден');
        g.messages.push({ id: rid(6), ts: now(), thread: 'pair', from: me.id, to, text, read: false });
        logEvent(g, 'message', 'отправил(а) анонимное сообщение', me.name, me.id, 'participant');
      }
      save(); bump(slug, 'message'); return ok(res, {});
    }
    if (rest[1] === 'read' && method === 'POST') {
      const b = await readBody(req);
      if (b.scope === 'chat' || b.scope === 'all') {
        for (const m of g.messages) if (m.to === me.id) m.read = true;
        me.readAt.chat = now();
      }
      if (b.scope === 'notices' || b.scope === 'all') {
        for (const n of arr(g.notices)) if (arr(n.targets).includes(me.id) && !arr(n.readBy).includes(me.id)) n.readBy.push(me.id);
        me.readAt.notices = now();
      }
      if (b.id) {
        const n = arr(g.notices).find(x => x.id === b.id);
        if (n && !arr(n.readBy).includes(me.id)) n.readBy.push(me.id);
      }
      save(); bump(slug, 'read'); return ok(res, {});
    }
    if (rest[1] === 'guess' && method === 'POST') {
      const b = await readBody(req);
      if (!g.settings.guessesEnabled) return fail(res, 400, 'Угадывание отключено');
      g.guesses = g.guesses || {};
      if (g.participants[b.santaId] && b.santaId !== me.id) g.guesses[me.id] = b.santaId;
      logEvent(g, 'guess', 'сделал(а) ставку, кто его Санта', me.name, me.id, 'participant');
      save(); bump(slug, 'guess'); return ok(res, {});
    }
    if (rest[1] === 'vote' && method === 'POST') {
      const b = await readBody(req);
      const poll = arr(g.polls).find(x => x.id === b.pollId);
      if (!poll || poll.closed) return fail(res, 400, 'Опрос недоступен');
      const chosen = arr(b.optionIds);
      for (const o of poll.options) {
        o.votes = arr(o.votes).filter(v => v !== me.id);
        if (chosen.includes(o.id)) o.votes.push(me.id);
      }
      save(); bump(slug, 'poll'); return ok(res, {});
    }
  }

  // --- админские действия -------------------------------------------------
  if (!isAdmin(act)) return fail(res, 403, 'Нужны права организатора');

  if (rest[0] === 'settings' && method === 'POST') {
    const b = await readBody(req);
    const s = g.settings;
    const strKeys = ['title', 'description', 'eventDate', 'eventTime', 'place', 'rules'];
    for (const k of strKeys) if (b[k] !== undefined) {
      if (k === 'title' || k === 'description') g[k] = clean(b[k], k === 'description' ? 500 : 120);
      else s[k] = clean(b[k], k === 'rules' ? 1000 : 160);
    }
    if (b.theme !== undefined && THEMES.includes(b.theme)) g.theme = b.theme;
    if (b.themeMode !== undefined) g.themeMode = b.themeMode === 'day' ? 'day' : 'night';
    if (b.budget !== undefined) s.budget = Math.max(0, Number(b.budget) || 0);
    const boolKeys = ['allowWishlist', 'allowChat', 'noMutual', 'avoidPast', 'guessesEnabled', 'showAvatarsOnly'];
    for (const k of boolKeys) if (b[k] !== undefined) s[k] = !!b[k];
    if (b.questions !== undefined) {
      const qs = arr(b.questions).slice(0, 10).map(q => ({
        id: clean(q.id, 40) || rid(6), title: clean(q.title, 180), type: ['text', 'number', 'boolean', 'single', 'multi'].includes(q.type) ? q.type : 'text',
        options: arr(q.options).slice(0, 20).map(o => clean(o, 80)).filter(Boolean),
        visibility: q.visibility === 'all' ? 'all' : 'santa', required: !!q.required,
        placeholder: clean(q.placeholder, 200)
      })).filter(q => q.title);
      s.questions = qs;
    }
    if (b.reveal !== undefined) s.reveal = { enabled: !!b.reveal.enabled, all: !!b.reveal.all };
    if (b.slug !== undefined) {
      const ns = slugify(b.slug);
      if (ns !== g.slug) {
        if (DB.games[ns]) return fail(res, 400, 'Адрес уже занят');
        delete DB.games[g.slug]; g.slug = ns; DB.games[ns] = g;
      }
    }
    logEvent(g, 'settings', 'изменил(а) настройки игры', act.admin.name);
    save(); bump(slug, 'settings'); bump(g.slug, 'settings');
    return ok(res, { slug: g.slug });
  }

  if (rest[0] === 'participants' && method === 'POST') {
    const b = await readBody(req);
    let added = [];
    if (arr(b.list).length) {
      for (const item of b.list.slice(0, 300)) {
        const name = clean(typeof item === 'string' ? item : item.name, 60);
        if (name) added.push(newParticipant(g, typeof item === 'string' ? { name } : item));
      }
    } else if (clean(b.name)) added.push(newParticipant(g, b));
    else return fail(res, 400, 'Введите имя или список');
    save(); bump(slug, 'participants');
    return ok(res, { added: added.length, ids: added.map(x => x.id) });
  }
  if (rest[0] === 'participants' && rest[1] && rest[2] === 'message' && method === 'POST') {
    const b = await readBody(req);
    const target = g.participants[rest[1]];
    if (!target) return fail(res, 404, 'Участник не найден');
    const text = clean(b.text, 1000);
    if (!text) return fail(res, 400, 'Пустое сообщение');
    g.notices.push({ id: rid(6), ts: now(), title: 'Сообщение от организатора', text, targets: [target.id], readBy: [], filter: 'custom' });
    logEvent(g, 'notice', 'написал(а) личное сообщение', act.admin.name, target.id, 'participant');
    save(); bump(slug, 'notice'); return ok(res, {});
  }
  if (rest[0] === 'participants' && rest[1] && method === 'DELETE') {
    const id = rest[1];
    if (!g.participants[id]) return fail(res, 404, 'Участник не найден');
    const name = g.participants[id].name;
    delete g.participants[id]; delete g.wishes[id]; delete g.answers?.[id]; delete g.letters?.[id];
    delete g.guesses?.[id];
    g.messages = g.messages.filter(m => m.from !== id && m.to !== id);
    g.settings.exclusions = arr(g.settings.exclusions).filter(p => p[0] !== id && p[1] !== id);
    for (const poll of arr(g.polls)) for (const o of poll.options) o.votes = arr(o.votes).filter(v => v !== id);
    repairAfterRemove(g, id);
    logEvent(g, 'remove', 'Удалён(а) участник(ца)', act.admin.name, name, 'participant');
    save(); bump(slug, 'participants'); return ok(res, {});
  }

  if (rest[0] === 'exclusions' && method === 'POST') {
    const b = await readBody(req);
    const a = b.a, c = b.b;
    if (!g.participants[a] || !g.participants[c] || a === c) return fail(res, 400, 'Некорректная пара');
    const k = key(a, c);
    if (b.remove) g.settings.exclusions = arr(g.settings.exclusions).filter(p => key(p[0], p[1]) !== k);
    else if (!arr(g.settings.exclusions).some(p => key(p[0], p[1]) === k)) g.settings.exclusions.push([a, c]);
    logEvent(g, 'exclusions', b.remove ? 'снял(а) исключение' : 'добавил(а) исключение для жеребьёвки', act.admin.name);
    save(); bump(slug, 'exclusions'); return ok(res, {});
  }
  if (rest[0] === 'past-exclusions' && method === 'POST') {
    const b = await readBody(req);
    const sources = [];
    for (const sel of arr(b.sources)) {
      const [gs, did] = String(sel).split(':');
      const src = DB.games[gs];
      if (!src) continue;
      const draw = arr(src.draws).find(d => d.id === did) || arr(src.draws)[0];
      if (!draw) continue;
      sources.push({ pairs: draw.pairs, names: Object.fromEntries(Object.entries(src.participants).map(([id, p]) => [id, p.name])) });
    }
    const added = autoExclusionsFromPast(g, sources);
    // конвертируем в «невидимые» прошлые пары, чтобы не раскрывать, кто кому дарил
    if (added > 0) {
      const namesFrom = arr(g.settings.exclusions).slice(-added)
        .map(([a, c]) => [g.participants[a]?.name?.toLowerCase(), g.participants[c]?.name?.toLowerCase()])
        .filter(([a, c]) => a && c);
      g.settings.exclusions = arr(g.settings.exclusions).slice(0, -added);
      for (const n of namesFrom) g.settings.pastExclusions.push(n);
    }
    logEvent(g, 'exclusions', `Добавлено ${added} исключений по играм прошлых лет (пары не раскрываются)`, act.admin.name);
    save(); bump(slug, 'exclusions'); return ok(res, { added });
  }

  if (rest[0] === 'draw' && method === 'POST') {
    const b = await readBody(req);
    const mode = ['full', 'shuffle', 'fill', 'clear'].includes(b.mode) ? b.mode : 'full';
    try {
      if (mode === 'clear') {
        g.assignment = {}; g.manual = {};
        logEvent(g, 'draw', 'Пары очищены для ручного назначения', act.admin.name);
      } else if (mode === 'full') {
        commitDraw(g, solvePairs(g, {}), 'Жеребьёвка проведена');
      } else if (mode === 'shuffle') {
        commitDraw(g, solvePairs(g, g.manual || {}), 'Пары перемешаны заново (ручные назначения сохранены)');
      } else if (mode === 'fill') {
        const keep = {};
        for (const [s, r] of Object.entries(g.assignment || {})) if (g.manual?.[s] === r || (g.participants[s] && g.participants[r] && !forbidden(g, s, r))) keep[s] = r;
        try { g.assignment = solvePairs(g, keep); logEvent(g, 'draw', 'Заполнены оставшиеся пары', act.admin.name); }
        catch (e) { commitDraw(g, solvePairs(g, g.manual || {}), 'Пары пересобраны с сохранением ручных назначений'); }
      }
      save(); bump(slug, 'draw');
      return ok(res, { pairs: Object.keys(g.assignment).length });
    } catch (e) { return fail(res, 409, e.message); }
  }

  if (rest[0] === 'assign' && method === 'POST') {
    const b = await readBody(req);
    const s = b.santaId, r = b.recipientId;
    if (!g.participants[s]) return fail(res, 400, 'Санта не найден');
    if (r === null || r === '' || r === undefined) {
      delete g.assignment[s]; delete g.manual[s];
      save(); bump(slug, 'draw'); return ok(res, {});
    }
    if (!g.participants[r]) return fail(res, 400, 'Получатель не найден');
    if (forbidden(g, s, r)) return fail(res, 409, 'Эта пара нарушает исключения или правила');
    for (const [k, v] of Object.entries(g.assignment || {})) if (v === r && k !== s && g.manual?.[k] === r) return fail(res, 409, 'Этот получатель закреплён за другим Сантой');
    for (const [k, v] of Object.entries(g.assignment || {})) if (v === r && k !== s) delete g.assignment[k];
    g.assignment[s] = r; g.manual[s] = r;
    logEvent(g, 'pairs', 'назначил(а) пару вручную', act.admin.name);
    save(); bump(slug, 'draw'); return ok(res, {});
  }

  if (rest[0] === 'broadcast' && method === 'POST') {
    const b = await readBody(req);
    const text = clean(b.text, 2000);
    if (!text) return fail(res, 400, 'Введите текст');
    const ids = Object.keys(g.participants);
    let targets = ids;
    const f = b.filter || 'all';
    if (f === 'noProfile') targets = ids.filter(i => !g.participants[i].status.profileFilled);
    if (f === 'notViewed') targets = ids.filter(i => !g.participants[i].status.viewedAssignment);
    if (f === 'notSent') targets = ids.filter(i => !g.participants[i].status.giftSent);
    if (f === 'notReceived') targets = ids.filter(i => !g.participants[i].status.giftReceived);
    if (f === 'selected') targets = arr(b.ids).filter(i => g.participants[i]);
    if (!targets.length) return fail(res, 400, 'Нет получателей по выбранному фильтру');
    const n = { id: rid(6), ts: now(), title: clean(b.title, 120) || 'Сообщение от организатора', text, targets, readBy: [], filter: f };
    g.notices.unshift(n);
    logEvent(g, 'notice', `Отправлена рассылка (${targets.length} чел.)`, act.admin.name);
    save(); bump(slug, 'notice'); return ok(res, { sent: targets.length });
  }

  if (rest[0] === 'support' && method === 'POST') {
    const b = await readBody(req);
    const to = b.to;
    if (!g.participants[to]) return fail(res, 404, 'Участник не найден');
    for (const m of g.messages) if (m.thread === 'support' && m.from === to) m.read = true;
    g.messages.push({ id: rid(6), ts: now(), thread: 'support', from: 'admin', to, text: clean(b.text, 1500), read: false });
    save(); bump(slug, 'message'); return ok(res, {});
  }
  if (rest[0] === 'support' && method === 'PATCH') {
    const b = await readBody(req);
    for (const m of g.messages) if (m.thread === 'support' && (b.all || m.id === b.id)) m.read = true;
    save(); bump(slug, 'read'); return ok(res, {});
  }

  if (rest[0] === 'polls' && method === 'POST') {
    const b = await readBody(req);
    const options = arr(b.options).map(o => clean(typeof o === 'string' ? o : o.text, 120)).filter(Boolean).slice(0, 10);
    if (!clean(b.question) || options.length < 2) return fail(res, 400, 'Нужен вопрос и минимум 2 варианта');
    const poll = { id: rid(6), ts: now(), question: clean(b.question, 200), multiple: !!b.multiple, closed: false, options: options.map(t => ({ id: rid(5), text: t, votes: [] })) };
    g.polls.unshift(poll);
    logEvent(g, 'poll', `Создан опрос «${poll.question}»`, act.admin.name);
    save(); bump(slug, 'poll'); return ok(res, { id: poll.id });
  }
  if (rest[0] === 'polls' && rest[1] && method === 'PATCH') {
    const poll = arr(g.polls).find(x => x.id === rest[1]);
    if (!poll) return fail(res, 404, 'Опрос не найден');
    const b = await readBody(req);
    if (b.closed !== undefined) poll.closed = !!b.closed;
    if (b.remove) g.polls = g.polls.filter(x => x.id !== poll.id);
    save(); bump(slug, 'poll'); return ok(res, {});
  }
  if (rest[0] === 'polls' && rest[1] && method === 'DELETE') {
    g.polls = arr(g.polls).filter(x => x.id !== rest[1]);
    save(); bump(slug, 'poll'); return ok(res, {});
  }

  if (rest[0] === 'organizers' && method === 'POST') {
    const b = await readBody(req);
    const action = b.action;
    if (action === 'add') {
      if (arr(g.organizers).length >= 2) return fail(res, 400, 'Максимум 3 организатора на игру (включая вас)');
      const t = token();
      g.organizers.push({ name: clean(b.name, 60) || 'Со-организатор', token: t });
      logEvent(g, 'organizers', 'Добавлен со-организатор', act.admin.name);
      save(); bump(slug, 'organizers'); return ok(res, { token: t });
    }
    if (action === 'remove' || action === 'removeSelf') {
      const t = action === 'removeSelf' ? act.admin.token : b.token;
      if (t === g.adminToken) return fail(res, 400, 'Сначала передайте владение игрой');
      g.organizers = arr(g.organizers).filter(o => o.token !== t);
      save(); bump(slug, 'organizers'); return ok(res, {});
    }
    if (action === 'transfer') {
      const o = arr(g.organizers).find(x => x.token === b.token);
      if (!o) return fail(res, 404, 'Организатор не найден');
      if (act.admin.role !== 'owner') return fail(res, 403, 'Передать игру может только владелец');
      g.organizers = arr(g.organizers).filter(x => x.token !== b.token);
      g.organizers.push({ name: 'Бывший владелец', token: g.adminToken });
      g.adminToken = o.token;
      logEvent(g, 'organizers', 'Владение игрой передано', act.admin.name);
      save(); bump(slug, 'organizers'); return ok(res, { token: g.adminToken });
    }
    return fail(res, 400, 'Неизвестное действие');
  }

  if (rest[0] === 'reveal' && method === 'POST') {
    const b = await readBody(req);
    g.settings.reveal = { enabled: !!b.enabled, all: !!b.all };
    logEvent(g, 'reveal', !!b.enabled ? 'Включено раскрытие имён 🎉' : 'Раскрытие имён выключено', act.admin.name);
    save(); bump(slug, 'reveal'); return ok(res, {});
  }
  if (rest[0] === 'reset' && method === 'POST') {
    const b = await readBody(req);
    if (b.type === 'draw') { g.assignment = {}; g.manual = {}; g.draws = []; logEvent(g, 'draw', 'Жеребьёвка сброшена', act.admin.name); }
    if (b.type === 'messages') { g.messages = []; g.notices = []; logEvent(g, 'settings', 'Сообщения и рассылки очищены', act.admin.name); }
    save(); bump(slug, 'reset'); return ok(res, {});
  }
  if (rest[0] === 'delete' && method === 'POST') {
    if (act.admin.role !== 'owner') return fail(res, 403, 'Удалить игру может только владелец');
    delete DB.games[slug]; save(); bump('*'); return ok(res, {});
  }

  return fail(res, 404, 'Неизвестный метод');
}

/* ---------------------------------------------------------- статика / SPA */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp',
  '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8'
};
function serveStatic(res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/' || rel === '') rel = '/index.html';
  const file = path.join(PUBLIC_DIR, path.normalize(rel).replace(/^(\.\.[\/\\])+/, ''));
  if (!file.startsWith(PUBLIC_DIR)) return fail(res, 403, 'Доступ запрещён');
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    // SPA fallback
    const idx = path.join(PUBLIC_DIR, 'index.html');
    if (fs.existsSync(idx)) return send(res, 200, fs.readFileSync(idx), { 'Content-Type': MIME['.html'] });
    return fail(res, 404, 'Файл не найден');
  }
  return send(res, 200, fs.readFileSync(file), { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    return serveStatic(res, url.pathname);
  } catch (e) {
    console.error('[error]', e);
    if (!res.headersSent) fail(res, 500, e.message || 'Внутренняя ошибка');
    else res.end();
  }
});

for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, async () => {
    if (REMOTE && dirty) { try { await remotePush('shutdown'); } catch (_) {} }
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 4000);
  });
}
(async () => {
  if (REMOTE) {
    const pulled = await remotePull();
    console.log(pulled ? `  ☁  БД загружена из ${GH_REPO}/${GH_PATH}` : '  ☁  GitHub-хранилище пустое — создам при первом сохранении');
  }
  seedDemo();
  server.listen(PORT, HOST, () => {
    console.log(`\n  🎄 OZON · SECRET SANTA`);
    console.log(`  ➜  http://localhost:${PORT}`);
    console.log(`  ➜  данные: ${DB_FILE}${REMOTE ? ' (+ синхронизация в GitHub каждые ' + Math.round(SYNC_MS / 1000) + ' с)' : ''}`);
    console.log(`  ➜  игр: ${Object.keys(DB.games).length}\n`);
    if (KEEPALIVE_MIN > 0 && SELF_URL) {
      const ms = KEEPALIVE_MIN * 60 * 1000;
      const ping = () => fetch(SELF_URL + '/api/health', { headers: { 'User-Agent': 'santa-keepalive' } })
        .then(r => console.log(`  ⏰ keepalive ${r.status} · ${new Date().toISOString()}`))
        .catch(e => console.log('  ⏰ keepalive ошибка:', e.message));
      setTimeout(ping, 60 * 1000).unref?.();
      setInterval(ping, ms).unref?.();
      console.log(`  ➜  keepalive: каждые ${KEEPALIVE_MIN} мин → ${SELF_URL}/api/health\n`);
    }
  });
})();

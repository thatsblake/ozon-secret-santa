'use strict';
/* Полный сценарий проверки API. Запуск: npm test (сервер должен быть запущен)
   либо node tests/smoke.js при работающем `npm start`. */
const assert = require('node:assert/strict');
const BASE = process.env.BASE || 'http://127.0.0.1:3000';
let passed = 0, failed = 0;

async function req(path, { method = 'GET', body, tokens = [], raw = false } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (tokens.length) headers['X-Auth-Token'] = tokens.join(',');
  const r = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  if (raw) return { status: r.status, text: await r.text(), headers: r.headers };
  const j = await r.json().catch(() => ({}));
  return { status: r.status, ...j };
}
function check(name, fn) {
  return Promise.resolve().then(fn).then(() => { passed++; console.log('  ✓ ' + name); })
    .catch(e => { failed++; console.log('  ✗ ' + name + ' → ' + e.message); });
}
const slug = 'test-' + Math.random().toString(36).slice(2, 8);

(async () => {
  console.log('\n🎄 SMOKE TEST · ' + BASE + '\n');
  let G, ADMIN, P = [], people = [];

  await check('GET /api/bootstrap', async () => {
    const r = await req('/api/bootstrap');
    assert.equal(r.ok, true); assert.ok(Array.isArray(r.games)); assert.equal(r.themes.length, 10);
  });

  await check('статические файлы отдаются локально', async () => {
    for (const f of ['/', '/app.js', '/styles.css', '/favicon.svg', '/fonts/manrope-cyr.woff2', '/fonts/unbounded-cyr.woff2']) {
      const r = await req(f, { raw: true });
      assert.equal(r.status, 200, f + ' → ' + r.status);
    }
  });

  await check('создание игры и выдача ключа организатора', async () => {
    G = await req('/api/games', { method: 'POST', body: {
      slug, title: 'Тестовая команда', theme: 'ozon', budget: 1500,
      eventDate: '2026-12-25', eventTime: '18:00', place: 'Офис'
    } });
    assert.equal(G.ok, true); ADMIN = G.adminToken; assert.ok(ADMIN.length > 20);
  });

  await check('6 участников присоединяются по ссылке без регистрации', async () => {
    const names = ['Ольга', 'Михаил', 'Анна', 'Борис', 'Дарья', 'Егор'];
    for (const n of names) {
      const r = await req(`/api/games/${slug}/join`, { method: 'POST', body: { name: n } });
      assert.equal(r.ok, true); P.push(r);
    }
    people = P.map(p => ({ id: p.id, name: p.name, token: p.token }));
    assert.equal(people.length, 6);
  });

  await check('гость и участник НЕ видят чужие пары и историю', async () => {
    const guest = await req(`/api/games/${slug}`);
    const part = await req(`/api/games/${slug}`, { tokens: [P[0].token] });
    for (const s of [guest, part]) {
      assert.equal(s.admin, null);
      assert.equal(s.game.pairs, undefined, 'утечка pairs');
      assert.ok(!('assignment' in s.game), 'утечка assignment');
      assert.equal((s.game.history || []).length, 0, 'утечка истории');
      assert.equal(s.game.draws, undefined, 'утечка истории жеребьёвок');
      assert.equal(s.game.participants.length, 6);
      assert.equal(Object.keys(s.game.wishlists).length, 6);
    }
    assert.equal(part.me.id, P[0].id);
    assert.equal(part.me.recipient, null, 'пара доступна до жеребьёвки');
  });

  await check('организатор видит полную статистику и журнал', async () => {
    const a = await req(`/api/games/${slug}`, { tokens: [ADMIN] });
    assert.equal(a.admin.role, 'owner');
    assert.equal(a.admin.participants.length, 6);
    assert.ok(a.admin.histories.length >= 6);
    assert.equal(a.admin.stats.participants, 6);
  });

  await check('исключения и запрет себе/взаимных пар', async () => {
    const r = await req(`/api/games/${slug}/exclusions`, { method: 'POST', tokens: [ADMIN], body: { a: people[0].id, b: people[1].id } });
    assert.equal(r.ok, true);
    const d = await req(`/api/games/${slug}/draw`, { method: 'POST', tokens: [ADMIN], body: { mode: 'full' } });
    assert.equal(d.ok, true); assert.equal(d.pairs, 6);
    const a = await req(`/api/games/${slug}`, { tokens: [ADMIN] });
    const pairs = Object.fromEntries(a.admin.pairs.map(x => [x.santaId, x.recipientId]));
    assert.equal(new Set(Object.values(pairs)).size, 6, 'получатели не уникальны');
    for (const [s, r2] of Object.entries(pairs)) {
      assert.notEqual(s, r2, 'Санта дарит себе');
      assert.ok(!(pairs[r2] === s), 'взаимная пара А↔Б');
      const pair = [s, r2].sort().join('|');
      assert.notEqual(pair, [people[0].id, people[1].id].sort().join('|'), 'нарушено исключение');
    }
  });

  await check('каждый участник видит ТОЛЬКО своего подопечного', async () => {
    for (const p of people) {
      const s = await req(`/api/games/${slug}`, { tokens: [p.token] });
      assert.equal(s.admin, null);
      assert.ok(s.me.recipient, 'нет подопечного у ' + p.name);
      assert.notEqual(s.me.recipient.id, p.id);
      assert.equal(s.me.mySanta, null, 'Санта раскрыт до reveal');
      assert.equal(s.game.revealedPairs, undefined);
    }
  });

  await check('жеребьёвка с жёсткими исключениями возвращает внятную ошибку, а не тихий сбой', async () => {
    // создаём отдельную игру с 2 участниками и исключением между ними → решения нет
    const s2 = 'impossible-' + Math.random().toString(36).slice(2, 6);
    const g2 = await req('/api/games', { method: 'POST', body: { slug: s2, title: 'Невозможная' } });
    const a = await req(`/api/games/${s2}/join`, { method: 'POST', body: { name: 'A' } });
    const b = await req(`/api/games/${s2}/join`, { method: 'POST', body: { name: 'B' } });
    await req(`/api/games/${s2}/exclusions`, { method: 'POST', tokens: [g2.adminToken], body: { a: a.id, b: b.id } });
    const r = await req(`/api/games/${s2}/draw`, { method: 'POST', tokens: [g2.adminToken], body: { mode: 'full' } });
    assert.equal(r.status, 409); assert.ok(r.error);
    await req(`/api/games/${s2}/delete`, { method: 'POST', tokens: [g2.adminToken], body: {} });
  });

  await check('ручное назначение + перемешивание сохраняет замок', async () => {
    const a = await req(`/api/games/${slug}`, { tokens: [ADMIN] });
    const santa = people[2].id;
    const recipient = people[4].id;
    const r = await req(`/api/games/${slug}/assign`, { method: 'POST', tokens: [ADMIN], body: { santaId: santa, recipientId: recipient } });
    assert.equal(r.ok, true);
    const sh = await req(`/api/games/${slug}/draw`, { method: 'POST', tokens: [ADMIN], body: { mode: 'shuffle' } });
    assert.equal(sh.ok, true);
    const b = await req(`/api/games/${slug}`, { tokens: [ADMIN] });
    const locked = b.admin.pairs.find(x => x.santaId === santa);
    assert.equal(locked.recipientId, recipient); assert.equal(locked.locked, true);
    assert.equal(new Set(b.admin.pairs.map(x => x.recipientId)).size, 6);
  });

  await check('режим «заполнить оставшиеся» не ломает существующие пары', async () => {
    const before = await req(`/api/games/${slug}`, { tokens: [ADMIN] });
    await req(`/api/games/${slug}/draw`, { method: 'POST', tokens: [ADMIN], body: { mode: 'clear' } });
    // назначаем две пары вручную, затем заполняем остальные
    await req(`/api/games/${slug}/assign`, { method: 'POST', tokens: [ADMIN], body: { santaId: people[0].id, recipientId: people[2].id } });
    const r = await req(`/api/games/${slug}/draw`, { method: 'POST', tokens: [ADMIN], body: { mode: 'fill' } });
    assert.equal(r.ok, true); assert.equal(r.pairs, 6);
    const after = await req(`/api/games/${slug}`, { tokens: [ADMIN] });
    assert.equal(after.admin.pairs.find(x => x.santaId === people[0].id).recipientId, people[2].id);
    assert.equal(new Set(after.admin.pairs.map(x => x.recipientId)).size, 6);
  });

  await check('новичок после жеребьёвки встраивается без полного сброса', async () => {
    const before = await req(`/api/games/${slug}`, { tokens: [ADMIN] });
    const beforeMap = Object.fromEntries(before.admin.pairs.map(x => [x.santaId, x.recipientId]));
    const n = await req(`/api/games/${slug}/join`, { method: 'POST', body: { name: 'Новичок' } });
    people.push({ id: n.id, name: n.name, token: n.token });
    const after = await req(`/api/games/${slug}`, { tokens: [ADMIN] });
    assert.equal(after.admin.pairs.length, 7);
    assert.equal(new Set(after.admin.pairs.map(x => x.recipientId)).size, 7);
    const afterMap = Object.fromEntries(after.admin.pairs.map(x => [x.santaId, x.recipientId]));
    let unchanged = 0;
    for (const [s, r] of Object.entries(beforeMap)) if (afterMap[s] === r) unchanged++;
    assert.ok(unchanged >= 5, 'при добавлении новичка перетасовалось слишком много пар: ' + unchanged);
  });

  await check('удаление участника смыкает цепочку и не ломает пары', async () => {
    const before = await req(`/api/games/${slug}`, { tokens: [ADMIN] });
    const victim = before.admin.pairs[3].santaId;
    const r = await req(`/api/games/${slug}/participants/${victim}`, { method: 'DELETE', tokens: [ADMIN], body: {} });
    assert.equal(r.ok, true);
    const after = await req(`/api/games/${slug}`, { tokens: [ADMIN] });
    assert.equal(after.admin.pairs.length, 6);
    assert.equal(new Set(after.admin.pairs.map(x => x.recipientId)).size, 6);
    assert.ok(!after.admin.pairs.some(x => x.santaId === victim || x.recipientId === victim));
    people = people.filter(p => p.id !== victim);
  });

  await check('вишлист: добавить, забронировать, скрыть бронь от получателя', async () => {
    const a = await req(`/api/games/${slug}`, { tokens: [ADMIN] });
    const santaId = a.admin.pairs[0].santaId, recId = a.admin.pairs[0].recipientId;
    const santa = (await req(`/api/games/${slug}`, { tokens: [ADMIN] })).admin.participants.find(p => p.id === santaId);
    const rec = (await req(`/api/games/${slug}`, { tokens: [ADMIN] })).admin.participants.find(p => p.id === recId);
    const w = await req(`/api/games/${slug}/me/wishes`, { method: 'POST', tokens: [rec.token], body: { title: 'Настолка', price: 1490, priority: 'high' } });
    assert.equal(w.ok, true);
    const rv = await req(`/api/games/${slug}/me/reserve`, { method: 'POST', tokens: [santa.token], body: { id: w.id, reserve: true } });
    assert.equal(rv.ok, true);
    const owner = await req(`/api/games/${slug}`, { tokens: [rec.token] });
    assert.equal(owner.me.wishes[0].reserved, undefined, 'получатель увидел бронь — спойлер!');
    const giftGiver = await req(`/api/games/${slug}`, { tokens: [santa.token] });
    assert.equal(giftGiver.me.recipient.wishes[0].reserved, true);
    assert.equal(giftGiver.me.recipient.wishes[0].byMe, true);
    const dup = await req(`/api/games/${slug}/me/reserve`, { method: 'POST', tokens: [P[1].token], body: { id: w.id, reserve: true } });
    assert.equal(dup.ok, false, 'чужой Санта смог забронировать чужой подарок');
  });

  await check('анонимный чат: имена не утекают, чужая переписка недоступна', async () => {
    const a = await req(`/api/games/${slug}`, { tokens: [ADMIN] });
    const santa = a.admin.participants.find(p => p.id === a.admin.pairs[0].santaId);
    const rec = a.admin.participants.find(p => p.id === a.admin.pairs[0].recipientId);
    await req(`/api/games/${slug}/me/message`, { method: 'POST', tokens: [rec.token], body: { text: 'Привет, Санта!', to: 'santa' } });
    const s = await req(`/api/games/${slug}`, { tokens: [santa.token] });
    const m = s.me.chat.messages.find(x => x.text === 'Привет, Санта!');
    assert.ok(m, 'Санта не получил сообщение');
    assert.equal(m.mine, false);
    assert.equal(m.author, '🎁 Ваш подопечный');
    assert.ok(!JSON.stringify(s.me.chat.messages).includes(rec.name), 'имя подопечного утекло в чат Санты');
    assert.ok(!('from' in m) && !('to' in m), 'в сообщении чата есть идентификаторы собеседника');
    const other = await req(`/api/games/${slug}`, { tokens: [P[1].token] });
    assert.ok(!other.me.chat.messages.some(x => x.text === 'Привет, Санта!'), 'чужая переписка видна третьему лицу');
    // канал поддержки
    await req(`/api/games/${slug}/me/message`, { method: 'POST', tokens: [rec.token], body: { text: 'Во сколько вручение?', to: 'support' } });
    const adm = await req(`/api/games/${slug}`, { tokens: [ADMIN] });
    assert.ok(adm.admin.support.some(x => x.text === 'Во сколько вручение?'));
    await req(`/api/games/${slug}/support`, { method: 'POST', tokens: [ADMIN], body: { to: rec.id, text: 'В 18:00 🎄' } });
    const rec2 = await req(`/api/games/${slug}`, { tokens: [rec.token] });
    assert.ok(rec2.me.chat.messages.some(x => x.text === 'В 18:00 🎄'));
  });

  await check('анкета: 10 своих вопросов с разными типами', async () => {
    const qs = Array.from({ length: 10 }, (_, i) => ({
      id: 'qq' + i, title: 'Вопрос ' + i, type: ['text', 'number', 'boolean', 'single', 'multi'][i % 5],
      options: i % 5 >= 3 ? ['A', 'B', 'C'] : [], visibility: i % 2 ? 'all' : 'santa', required: i === 0, placeholder: ''
    }));
    const r = await req(`/api/games/${slug}/settings`, { method: 'POST', tokens: [ADMIN], body: { questions: qs } });
    assert.equal(r.ok, true);
    const s = await req(`/api/games/${slug}`, { tokens: [P[0].token] });
    assert.equal(s.game.settings.questions.length, 10);
    assert.equal(s.game.settings.questions[3].type, 'single');
    const over = await req(`/api/games/${slug}/settings`, { method: 'POST', tokens: [ADMIN], body: { questions: [...qs, ...qs] } });
    assert.equal(over.ok, true);
    const s2 = await req(`/api/games/${slug}`, { tokens: [P[0].token] });
    assert.equal(s2.game.settings.questions.length, 10);
  });

  await check('профиль и авто-статус «анкета заполнена»', async () => {
    const r = await req(`/api/games/${slug}/me/profile`, { method: 'POST', tokens: [P[0].token], body: {
      letter: 'Люблю кофе\nи мандарины', answers: { qq0: 'Настолки', qq2: true }
    } });
    assert.equal(r.ok, true);
    const s = await req(`/api/games/${slug}`, { tokens: [P[0].token] });
    assert.equal(s.me.status.profileFilled, true);
    assert.ok(s.me.letter.includes('\n'), 'переводы строк потерялись');
  });

  await check('массовые рассылки по фильтрам + прочтение', async () => {
    const r = await req(`/api/games/${slug}/broadcast`, { method: 'POST', tokens: [ADMIN], body: { title: 'Напоминание', text: 'Заполните анкету', filter: 'noProfile' } });
    assert.equal(r.ok, true); assert.ok(r.sent >= 1);
    const s = await req(`/api/games/${slug}`, { tokens: [P[1].token] });
    assert.ok(s.game.notices.some(n => n.title === 'Напоминание'));
    assert.ok(s.me.unread.notices >= 1);
    await req(`/api/games/${slug}/me/read`, { method: 'POST', tokens: [P[1].token], body: { scope: 'all' } });
    const s2 = await req(`/api/games/${slug}`, { tokens: [P[1].token] });
    assert.equal(s2.me.unread.notices, 0);
    assert.equal(s2.me.unread.chat, 0);
  });

  await check('опросы: создание, анонимное голосование, закрытие', async () => {
    const c = await req(`/api/games/${slug}/polls`, { method: 'POST', tokens: [ADMIN], body: { question: 'Когда вручаем?', options: ['25.12', '26.12'] } });
    assert.equal(c.ok, true);
    const s = await req(`/api/games/${slug}`, { tokens: [P[0].token] });
    const poll = s.game.polls[0];
    await req(`/api/games/${slug}/me/vote`, { method: 'POST', tokens: [P[0].token], body: { pollId: poll.id, optionIds: [poll.options[0].id] } });
    const s2 = await req(`/api/games/${slug}`, { tokens: [P[1].token] });
    assert.equal(s2.game.polls[0].options[0].votes, 1);
    assert.ok(!JSON.stringify(s2.game.polls[0]).includes(P[0].id), 'голоса деанонимизированы');
    await req(`/api/games/${slug}/polls/${poll.id}`, { method: 'PATCH', tokens: [ADMIN], body: { closed: true } });
    const v = await req(`/api/games/${slug}/me/vote`, { method: 'POST', tokens: [P[2].token], body: { pollId: poll.id, optionIds: [poll.options[1].id] } });
    assert.equal(v.ok, false);
  });

  await check('до 3 организаторов, передача владения, удаление себя', async () => {
    const a = await req(`/api/games/${slug}/organizers`, { method: 'POST', tokens: [ADMIN], body: { action: 'add', name: 'Помощник 1' } });
    const b = await req(`/api/games/${slug}/organizers`, { method: 'POST', tokens: [ADMIN], body: { action: 'add', name: 'Помощник 2' } });
    assert.equal(a.ok, true); assert.equal(b.ok, true);
    const c = await req(`/api/games/${slug}/organizers`, { method: 'POST', tokens: [ADMIN], body: { action: 'add', name: 'Лишний' } });
    assert.equal(c.ok, false, 'превышен лимит 3 организатора');
    const s1 = await req(`/api/games/${slug}`, { tokens: [a.token] });
    assert.equal(s1.admin.role, 'organizer');
    const t = await req(`/api/games/${slug}/organizers`, { method: 'POST', tokens: [ADMIN], body: { action: 'transfer', token: a.token } });
    assert.equal(t.ok, true);
    const s2 = await req(`/api/games/${slug}`, { tokens: [ADMIN] });
    assert.equal(s2.admin.role, 'organizer', 'старый владелец остался со-организатором');
    const s3 = await req(`/api/games/${slug}`, { tokens: [t.token] });
    assert.equal(s3.admin.role, 'owner');
    const rm = await req(`/api/games/${slug}/organizers`, { method: 'POST', tokens: [ADMIN], body: { action: 'removeSelf' } });
    assert.equal(rm.ok, true);
    const s4 = await req(`/api/games/${slug}`, { tokens: [ADMIN] });
    assert.equal(s4.admin, null);
    ADMIN = t.token;
  });

  await check('авто-исключения по прошлым играм не раскрывают пары', async () => {
    const past = await req(`/api/games/${slug}/past-exclusions`, { method: 'POST', tokens: [ADMIN], body: { sources: [`${slug}:`] } });
    assert.equal(past.ok, true);
    const s = await req(`/api/games/${slug}`, { tokens: [P[0].token] });
    assert.ok(!JSON.stringify(s).includes('pastExclusions'), 'прошлые пары утекли участнику');
    assert.ok(s.game.settings.exclusionsCount >= 1);
  });

  await check('угадывание Санты и раскрытие имён', async () => {
    const s = await req(`/api/games/${slug}`, { tokens: [P[0].token] });
    const other = s.game.participants.find(x => x.id !== P[0].id);
    await req(`/api/games/${slug}/me/guess`, { method: 'POST', tokens: [P[0].token], body: { santaId: other.id } });
    let s2 = await req(`/api/games/${slug}`, { tokens: [P[0].token] });
    assert.equal(s2.me.guess, other.id);
    assert.equal(s2.me.mySanta, null);
    await req(`/api/games/${slug}/reveal`, { method: 'POST', tokens: [ADMIN], body: { enabled: true, all: true } });
    s2 = await req(`/api/games/${slug}`, { tokens: [P[0].token] });
    assert.ok(s2.me.mySanta, 'Санта не раскрыт');
    assert.equal(typeof s2.me.guessCorrect, 'boolean');
    assert.equal(s2.game.revealedPairs.length, 6);
    await req(`/api/games/${slug}/reveal`, { method: 'POST', tokens: [ADMIN], body: { enabled: false, all: false } });
  });

  await check('настройки, темы, смена адреса игры', async () => {
    const r = await req(`/api/games/${slug}/settings`, { method: 'POST', tokens: [ADMIN], body: {
      title: 'Переименованная игра', theme: 'cosmos', themeMode: 'day', budget: 2500,
      slug: slug + '-new', rules: 'Новые правила\nсо второй строкой'
    } });
    assert.equal(r.ok, true); assert.equal(r.slug, slug + '-new');
    const s = await req(`/api/games/${r.slug}`, { tokens: [ADMIN] });
    assert.equal(s.game.title, 'Переименованная игра');
    assert.equal(s.game.theme, 'cosmos');
    assert.equal(s.game.themeMode, 'day');
    assert.equal(s.game.settings.budget, 2500);
    assert.ok(s.game.settings.rules.includes('\n'));
    G.slug = r.slug;
  });

  await check('экспорт JSON и CSV (только для организатора)', async () => {
    const j = await req(`/api/games/${G.slug}/export?format=json`, { raw: true, tokens: [ADMIN] });
    assert.equal(j.status, 200); assert.ok(JSON.parse(j.text).assignment);
    const c = await req(`/api/games/${G.slug}/export?format=csv`, { raw: true, tokens: [ADMIN] });
    assert.equal(c.status, 200); assert.ok(c.text.includes('Санта'));
    const denied = await req(`/api/games/${G.slug}/export?format=json`, { raw: true, tokens: [P[0].token] });
    assert.equal(denied.status, 403);
  });

  await check('демо-игра: организатор и все 6 ролей доступны', async () => {
    const d = await req('/api/demo');
    assert.equal(d.ok, true); assert.equal(d.users.length, 6);
    const a = await req(`/api/games/${d.slug}`, { tokens: [d.adminToken] });
    assert.equal(a.admin.role, 'owner'); assert.equal(a.admin.pairs.length, 6);
    for (const u of d.users) {
      const s = await req(`/api/games/${d.slug}`, { tokens: [u.token] });
      assert.equal(s.me.name, u.name);
      assert.ok(s.me.recipient, u.name + ' без подопечного');
    }
  });

  await check('удаление тестовой игры', async () => {
    const r = await req(`/api/games/${G.slug}/delete`, { method: 'POST', tokens: [ADMIN], body: {} });
    assert.equal(r.ok, true);
    const s = await req(`/api/games/${G.slug}`);
    assert.equal(s.status, 404);
  });

  console.log(`\n${failed ? '❌' : '✅'} ИТОГ: ${passed} прошло, ${failed} упало\n`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('КРИТИЧЕСКАЯ ОШИБКА', e); process.exit(1); });

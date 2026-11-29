/* =====================================================================
   OZON · SECRET SANTA — frontend (vanilla JS, без сборки и зависимостей)
   ===================================================================== */
'use strict';

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const app = () => $('#app');
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const val = id => (document.getElementById(id)?.value ?? '').trim();
const chk = id => !!document.getElementById(id)?.checked;
const cleanNum = v => Math.max(0, Number(String(v).replace(/[^\d.,]/g, '').replace(',', '.')) || 0);
const fmtNum = n => new Intl.NumberFormat('ru-RU').format(n);
const money = n => fmtNum(n) + ' ₽';
const dt = (ts, opts = {}) => new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', ...opts }).format(new Date(ts));
const dtShort = ts => new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(ts));
const uid = () => Math.random().toString(36).slice(2, 10);
const EMOJI = ['🎄', '⛄', '🦌', '🎁', '❄️', '🧦', '🕯️', '🍊', '🧸', '🌟', '🛷', '🔔', '🍪', '☃️', '🎅', '🤶'];

/* Встроенный каталог идей подарков — картинки локальные (public/img/gifts) */
const GIFT_CATALOG = [
  ['board-game', 'Настольная игра', 1500, 'Универсальный подарок для любой компании'],
  ['headphones', 'Беспроводные наушники', 3000, 'Если любит музыку или подкасты'],
  ['mug', 'Кружка с зимним принтом', 800, 'Плюс какао и маршмеллоу'],
  ['tea', 'Чайный набор', 1200, 'Пряности, зимние сорта, красивая жестянка'],
  ['candle', 'Ароматическая свеча', 900, 'Хвоя, мандарин, ваниль — новогоднее настроение'],
  ['chocolate', 'Набор шоколада', 1100, 'Безопасный вариант, который точно зайдёт'],
  ['socks', 'Тёплые носки', 500, 'Классика Тайного Санты'],
  ['socks2', 'Шапка и шарф', 1400, 'Если хочется чего-то полезного']
];

const THEME_INFO = {
  ozon: ['💙', 'Ozon Blue', 'linear-gradient(135deg,#041033,#005BFF)'],
  polar: ['❄️', 'Полярная ночь', 'linear-gradient(135deg,#04101f,#2b6ea8)'],
  aurora: ['🌌', 'Сияние', 'linear-gradient(135deg,#04201d,#1b8f78)'],
  cosmos: ['🪐', 'Космос', 'linear-gradient(135deg,#0a0526,#5b3bd6)'],
  cyber: ['⚡', 'Киберпанк', 'linear-gradient(135deg,#180429,#ff2e88)'],
  sakura: ['🌸', 'Сакура', 'linear-gradient(135deg,#23102b,#ff77ae)'],
  frost: ['☃️', 'Зимний день', 'linear-gradient(135deg,#cfe6ff,#ffffff)'],
  gold: ['👑', 'Золотой век', 'linear-gradient(135deg,#1b1204,#a8782c)'],
  halloween: ['🎃', 'Хэллоуин', 'linear-gradient(135deg,#170a13,#ff8a2b)'],
  tropic: ['🌴', 'Тропики', 'linear-gradient(135deg,#04262a,#12c2b4)']
};
const QUESTION_TYPES = { text: 'Текст', number: 'Число', boolean: 'Да / Нет', single: 'Один вариант', multi: 'Несколько вариантов' };
const STATUS_LABELS = [
  ['joined', 'Присоединились'], ['filled', 'Заполнили анкету'], ['viewed', 'Узнали подопечного'],
  ['sent', 'Отправили подарок'], ['received', 'Получили подарок']
];

const S = {
  boot: null, state: null, slug: '', route: 'landing', view: 'home', adminTab: 'overview',
  wishTab: 'mine', broadcastFilter: 'all', historyFilter: 'all', guessOpen: false,
  tokens: {}, sound: localStorage.getItem('ss_sound') !== 'off',
  peeked: JSON.parse(localStorage.getItem('ss_peeked') || '{}'),
  rnd: { names: '', results: null, flipped: {} }, busy: false, es: null, pollTimer: null
};
try { S.tokens = JSON.parse(localStorage.getItem('ss_tokens') || '{}'); } catch (_) { S.tokens = {}; }
const saveTokens = () => localStorage.setItem('ss_tokens', JSON.stringify(S.tokens));
const T = (slug = S.slug) => S.tokens[slug] || (S.tokens[slug] = { admin: '', participant: '' });

/* ------------------------------------------------------------------ api */
async function api(path, opts = {}) {
  const headers = { 'Content-Type': 'application/json' };
  const t = T(opts.slug || S.slug);
  const toks = [t.admin, t.participant].filter(Boolean);
  if (toks.length) headers['X-Auth-Token'] = toks.join(',');
  let r;
  const ctrl = opts.timeout ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), opts.timeout) : null;
  try {
    r = await fetch(path, { method: opts.method || 'GET', headers, body: opts.body ? JSON.stringify(opts.body) : undefined, signal: ctrl ? ctrl.signal : undefined });
  } catch (e) {
    if (opts.noToast) throw e;
    toast(e && e.name === 'AbortError' ? 'Сервер просыпается слишком долго — попробуйте ещё раз' : 'Сервер недоступен', 'err');
    throw e;
  } finally { if (timer) clearTimeout(timer); }
  let j;
  try { j = await r.json(); } catch (_) { j = { ok: false, error: 'Некорректный ответ' }; }
  if (!r.ok || j.ok === false) { toast(j.error || 'Ошибка запроса', 'err'); throw new Error(j.error || 'Ошибка'); }
  return j;
}
async function raw(path) {
  const t = T(); const toks = [t.admin, t.participant].filter(Boolean);
  const r = await fetch(path, { headers: toks.length ? { 'X-Auth-Token': toks.join(',') } : {} });
  return r;
}

/* Демо на free-плане Render может «просыпаться» до минуты: сначала пингуем
   /api/health, при неудаче повторяем запрос — второй раз обычно мгновенно. */
async function fetchDemo() {
  const attempt = (timeout) => api('/api/demo', { slug: '__none__', timeout, noToast: true });
  try { return await attempt(60000); }
  catch (e) {
    // сервер, скорее всего, ещё поднимается — даём ему второй шанс
    await new Promise(r => setTimeout(r, 1500));
    return attempt(60000);
  }
}

/* ---------------------------------------------------------------- toast */
function toast(text, kind = 'ok', ttl = 3200) {
  const el = document.createElement('div');
  el.className = 'toast toast--' + (kind === 'err' ? 'err' : 'ok');
  el.innerHTML = `<span>${kind === 'err' ? '⚠️' : '✨'}</span><span>${esc(text)}</span>`;
  $('#toasts').appendChild(el);
  if (ttl > 0) setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 320); }, ttl);
  return el;
}
function copy(text, el) {
  const done = () => { toast('Скопировано'); if (el) { el.classList.add('copy-flash'); setTimeout(() => el.classList.remove('copy-flash'), 550); } sound(); };
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(done).catch(() => fallback());
  else fallback();
  function fallback() {
    const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); done(); } catch (_) { toast('Не удалось скопировать', 'err'); }
    ta.remove();
  }
}
const link = (path, tokenKey = 'u') => `${location.origin}${path}?${tokenKey}=`;

/* ---------------------------------------------------------------- sound */
let AC = null;
function sound(kind = 'click') {
  if (!S.sound) return;
  try {
    AC = AC || new (window.AudioContext || window.webkitAudioContext)();
    const notes = kind === 'win' ? [523.25, 659.25, 783.99, 1046.5] : kind === 'pop' ? [880, 1174.7] : [660, 880];
    notes.forEach((f, i) => {
      const o = AC.createOscillator(), g = AC.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0, AC.currentTime + i * .075);
      g.gain.linearRampToValueAtTime(.055, AC.currentTime + i * .075 + .012);
      g.gain.exponentialRampToValueAtTime(.0001, AC.currentTime + i * .075 + .30);
      o.connect(g); g.connect(AC.destination);
      o.start(AC.currentTime + i * .075); o.stop(AC.currentTime + i * .075 + .32);
    });
  } catch (_) {}
}

/* ------------------------------------------------- снег на буквах героя */
function initHeroSnow() {
  const stack = document.getElementById('hero-stack');
  if (!stack || stack.dataset.ready === '1') return;
  stack.dataset.ready = '1';
  const word = stack.querySelector('.hero__word');
  const cv = stack.querySelector('.snowfx');
  const ctx = cv.getContext('2d');
  const icBox = stack.querySelector('.icicles');
  const peng = stack.querySelector('.penguin');
  const ball = stack.querySelector('.snowball');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const mctx = document.createElement('canvas').getContext('2d');

  let W = 0, H = 0, dpr = Math.min(devicePixelRatio || 1, 2);
  let caps = [];          // сегменты сугробов: {x0,x1,top,bot}
  let snowLine = 40, wipe = 0;   // wipe: 0..1 — сколько снега уже счищено
  let state = 'idle', t0 = 0, raf = null;

  function measure() {
    const sr = stack.getBoundingClientRect();
    W = Math.max(1, Math.round(sr.width));
    H = Math.max(1, Math.round(sr.height));
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
    cv.style.width = W + 'px';
    cv.style.height = H + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    caps = [];
    const lines = [...word.querySelectorAll('[data-line]')];
    let minTop = Infinity;
    lines.forEach((line, li) => {
      const cs = getComputedStyle(line);
      const fs = parseFloat(cs.fontSize);
      const font = `${cs.fontStyle} ${cs.fontWeight} ${fs}px ${cs.fontFamily}`;
      mctx.font = font;
      const r = line.getBoundingClientRect();
      const lh = r.height;
      const base = mctx.measureText('НЙ');
      const A = base.fontBoundingBoxAscent || fs * .8, D = base.fontBoundingBoxDescent || fs * .2;
      const baseline = (lh - (A + D)) / 2 + A;
      const full = mctx.measureText(line.textContent).width;
      let x = r.left - sr.left + (r.width - full) / 2;
      const yLine = r.top - sr.top;
      for (const ch of line.textContent) {
        const m = mctx.measureText(ch);
        const w = m.width;
        if (ch.trim()) {
          const asc = m.actualBoundingBoxAscent || fs * .7;
          const inkTop = yLine + baseline - asc;
          const tall = asc > fs * .62;
          const thick = fs * (tall ? .165 : .135);
          const lift = 2.2;
          caps.push({
            li, ch, x0: x - w * .045, x1: x + w * 1.045,
            top: inkTop - lift, bot: inkTop + thick,
            fs, seed: Math.random() * 100
          });
          minTop = Math.min(minTop, inkTop - lift);
        }
        x += w;
      }
    });
    snowLine = minTop === Infinity ? 40 : minTop;
    buildIcicles();
    draw();
    placePeng(-999);
  }

  function capPath(c) {
    const { x0, x1, top, bot, seed } = c;
    const w = x1 - x0;
    const rTop = Math.min(w * .5, (bot - top) * .95);
    ctx.beginPath();
    ctx.moveTo(x0, bot);
    // волнистый низ
    const steps = Math.max(3, Math.round(w / 6));
    for (let i = 0; i <= steps; i++) {
      const px = x0 + (w * i) / steps;
      const wob = Math.sin(px * .16 + seed) * 1.6 + Math.sin(px * .43 + seed * 1.7) * .9;
      ctx.lineTo(px, bot + wob);
    }
    // правая «щека» вверх и купол
    ctx.quadraticCurveTo(x1 + 1, top + (bot - top) * .45, x1 - rTop * .35, top);
    ctx.quadraticCurveTo((x0 + x1) / 2, top - (bot - top) * .28, x0 + rTop * .35, top);
    ctx.quadraticCurveTo(x0 - 1, top + (bot - top) * .45, x0, bot);
    ctx.closePath();
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    const front = wipe * (W + 40) - 10;   // всё левее этой линии уже расчищено
    const keepFrom = Math.max(0, Math.min(W, front));
    // тень под сугробами
    ctx.save();
    ctx.shadowColor = 'rgba(5,18,46,.55)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 5;
    const grd = ctx.createLinearGradient(0, snowLine - 6, 0, snowLine + 34);
    grd.addColorStop(0, '#FFFFFF');
    grd.addColorStop(.45, '#F6FBFF');
    grd.addColorStop(.8, '#DFEEFF');
    grd.addColorStop(1, '#C9DFFA');
    for (const c of caps) {
      if (c.x1 < keepFrom) continue;
      ctx.save();
      ctx.beginPath();
      ctx.rect(keepFrom, 0, Math.max(0, W - keepFrom), H);
      ctx.clip();
      capPath(c);
      ctx.fillStyle = grd;
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
    // тонкая ледяная кромка + блик
    ctx.save();
    for (const c of caps) {
      if (c.x1 < keepFrom) continue;
      ctx.save();
      ctx.beginPath();
      ctx.rect(keepFrom, 0, Math.max(0, W - keepFrom), H);
      ctx.clip();
      capPath(c);
      ctx.strokeStyle = 'rgba(128,172,238,.45)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
    // снежная пыль на кромке
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,.9)';
    for (const c of caps) {
      if (c.x1 < keepFrom) continue;
      for (let i = 0; i < 3; i++) {
        const px = c.x0 + ((i + .5) / 3) * (c.x1 - c.x0);
        if (px < keepFrom) continue;
        const py = c.bot - 1 + Math.sin(px * .2 + c.seed) * 1.4;
        ctx.beginPath();
        ctx.arc(px, py, 1 + Math.random() * .6, 0, 6.2832);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  function buildIcicles() {
    icBox.innerHTML = '';
    const sr = stack.getBoundingClientRect();
    // сосульки свисают с нижней кромки снежных шапок
    const picks = caps.filter(c => c.x1 - c.x0 > 18);
    for (const c of picks) {
      const n = Math.random() < .55 ? 1 : 2;
      for (let i = 0; i < n; i++) {
        const el = document.createElement('i');
        const w = c.x1 - c.x0;
        const px = c.x0 + w * (.25 + Math.random() * .5);
        el.style.left = px.toFixed(1) + 'px';
        el.style.top = (c.bot + 1).toFixed(1) + 'px';
        el.style.height = (6 + Math.random() * 11).toFixed(1) + 'px';
        el.style.width = (2 + Math.random() * 1.8).toFixed(1) + 'px';
        el.style.animationDelay = (-Math.random() * 3).toFixed(1) + 's';
        icBox.appendChild(el);
      }
    }
  }

  function placePeng(x) {
    const ph = peng.offsetHeight || 56;
    peng.style.transform = `translate3d(${x.toFixed(1)}px, ${(snowLine + 12 - ph * .93).toFixed(1)}px, 0)`;
  }

  function step(ts) {
    if (!t0) t0 = ts;
    const sr = stack.getBoundingClientRect();
    const pw = peng.offsetWidth || 46;

    if (state === 'walk') {
      const p = Math.min(1, (ts - t0) / 4600);
      const x = -pw * .7 + p * (sr.width + pw * 1.4);
      placePeng(x);
      peng.style.opacity = '1';
      peng.classList.add('is-walking');
      wipe = Math.max(0, Math.min(1, (x + pw * .35) / (sr.width + 40)));
      draw();
      const rad = 5 + 9 * Math.min(1, p * 1.3);
      ball.style.opacity = p > .03 ? '1' : '0';
      ball.style.width = ball.style.height = (rad * 2.1) + 'px';
      ball.style.transform = `translate3d(${(x + pw * 1.0).toFixed(1)}px, ${(snowLine + 18 - rad).toFixed(1)}px, 0)`;
      if (p >= 1) { state = 'throw'; t0 = ts; }
    } else if (state === 'throw') {
      const p = Math.min(1, (ts - t0) / 650);
      peng.classList.remove('is-walking');
      peng.classList.add('is-throw');
      const x = sr.width + pw * .12;
      placePeng(x);
      ball.style.opacity = String(1 - p * .8);
      ball.style.transform = `translate3d(${(x - pw * .2 - p * pw * 1.5).toFixed(1)}px, ${(snowLine + 18 - Math.sin(p * Math.PI) * 42).toFixed(1)}px, 0)`;
      if (p >= 1) { state = 'done'; t0 = ts; peng.classList.remove('is-throw'); ball.style.opacity = '0'; }
    } else if (state === 'done') {
      wipe = 1; draw();
      if (ts - t0 > 2400) { state = 'regrow'; t0 = ts; }
    } else if (state === 'regrow') {
      const p = Math.min(1, (ts - t0) / 1000);
      wipe = 1 - p; draw();
      if (p >= 1) { state = 'idle'; wipe = 0; draw(); stack.classList.remove('is-swept'); }
    } else {
      peng.style.opacity = '0';
    }
    raf = requestAnimationFrame(step);
  }

  function sweep() {
    if (reduced || state === 'walk') return;
    peng.style.opacity = '1';
    stack.classList.add('is-swept');
    stack.classList.remove('is-cleared');
    state = 'walk';
    t0 = performance.now();
  }

  stack.addEventListener('click', () => { sweep(); if (typeof sound === 'function') sound('pop'); });
  stack.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); sweep(); } });
  let rt = null;
  addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(measure, 200); }, { passive: true });

  measure();
  if (document.fonts?.ready) document.fonts.ready.then(measure);
  if (!reduced) setTimeout(sweep, 3000);
  raf = requestAnimationFrame(step);
}

/* -------------------------------------------------------------- particles */
function initParticles() {
  const cv = $('#particles'), ctx = cv.getContext('2d');
  let W = 0, H = 0, ps = [], raf = null;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced) return;
  function resize() {
    W = cv.width = innerWidth * Math.min(devicePixelRatio, 2); H = cv.height = innerHeight * Math.min(devicePixelRatio, 2);
    cv.style.width = innerWidth + 'px'; cv.style.height = innerHeight + 'px';
    const n = Math.min(110, Math.floor(innerWidth / 14));
    ps = Array.from({ length: n }, () => spawn(true));
  }
  function spawn(init) {
    const s = Math.min(devicePixelRatio, 2);
    return { x: Math.random() * W, y: init ? Math.random() * H : -20 * s, r: (1 + Math.random() * 2.6) * s,
      vy: (.18 + Math.random() * .7) * s, vx: (-.25 + Math.random() * .5) * s, a: .25 + Math.random() * .6, ph: Math.random() * 6.28 };
  }
  function draw(t) {
    ctx.clearRect(0, 0, W, H);
    const theme = document.body.dataset.theme;
    const color = document.body.dataset.mode === 'day' ? '0,91,255' : (theme === 'halloween' ? '255,138,43' : theme === 'gold' ? '255,220,150' : '220,236,255');
    for (const p of ps) {
      p.y += p.vy; p.x += p.vx + Math.sin(t / 1700 + p.ph) * .22;
      if (p.y > H + 20) Object.assign(p, spawn(false));
      if (p.x > W + 20) p.x = -20; if (p.x < -20) p.x = W + 20;
      ctx.beginPath();
      if (theme === 'sakura' || theme === 'tropic') {
        ctx.ellipse(p.x, p.y, p.r * 1.7, p.r * .7, Math.sin(t / 900 + p.ph), 0, 6.28);
      } else ctx.arc(p.x, p.y, p.r, 0, 6.28);
      ctx.fillStyle = `rgba(${color},${p.a})`; ctx.fill();
    }
    raf = requestAnimationFrame(draw);
  }
  resize(); addEventListener('resize', resize); raf = requestAnimationFrame(draw);
}
function confetti(count = 140) {
  const cv = $('#fx'), ctx = cv.getContext('2d');
  let W = cv.width = innerWidth * Math.min(devicePixelRatio, 2), H = cv.height = innerHeight * Math.min(devicePixelRatio, 2);
  cv.style.width = innerWidth + 'px'; cv.style.height = innerHeight + 'px';
  const colors = ['#005BFF', '#FF2D72', '#FFD28A', '#38E8A0', '#8B6CFF', '#FFFFFF'];
  const bits = Array.from({ length: count }, () => ({
    x: W * (.15 + Math.random() * .7), y: -20 - Math.random() * H * .35,
    w: (5 + Math.random() * 8) * Math.min(devicePixelRatio, 2), h: (8 + Math.random() * 12) * Math.min(devicePixelRatio, 2),
    vx: (-3 + Math.random() * 6) * Math.min(devicePixelRatio, 2), vy: (2 + Math.random() * 5) * Math.min(devicePixelRatio, 2),
    rot: Math.random() * 6.28, vr: -.15 + Math.random() * .3, c: colors[Math.floor(Math.random() * colors.length)], life: 1
  }));
  let frame = 0;
  function step() {
    ctx.clearRect(0, 0, W, H); frame++;
    let alive = false;
    for (const b of bits) {
      b.x += b.vx; b.y += b.vy; b.vy += .075 * Math.min(devicePixelRatio, 2); b.rot += b.vr;
      if (b.y < H + 40) alive = true;
      ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.rot);
      ctx.globalAlpha = Math.max(0, 1 - frame / 190); ctx.fillStyle = b.c;
      ctx.fillRect(-b.w / 2, -b.h / 2, b.w, b.h); ctx.restore();
    }
    if (alive && frame < 190) requestAnimationFrame(step); else ctx.clearRect(0, 0, W, H);
  }
  step(); sound('win');
}
function sparkles(el, n = 8) {
  if (!el) return;
  const chars = ['✨', '❄️', '⭐', '🎄', '💫'];
  for (let i = 0; i < n; i++) {
    const s = document.createElement('span'); s.className = 'sparkle'; s.textContent = chars[i % chars.length];
    s.style.left = (20 + Math.random() * 60) + '%'; s.style.top = (20 + Math.random() * 60) + '%';
    s.style.setProperty('--dx', (-90 + Math.random() * 180) + 'px');
    s.style.setProperty('--dy', (-90 - Math.random() * 90) + 'px');
    s.style.animationDelay = (Math.random() * .25) + 's';
    el.appendChild(s); setTimeout(() => s.remove(), 2200);
  }
}

/* ---------------------------------------------------------------- modal */
function modal(title, body, footer = '', opts = {}) {
  $('#modal-root').innerHTML = `
    <div class="modal-backdrop" data-act="modal-backdrop">
      <div class="modal ${opts.wide ? 'modal--wide' : ''}" role="dialog" aria-modal="true">
        <div class="modal__head"><div><h2>${title}</h2>${opts.sub ? `<p class="small muted mt8">${opts.sub}</p>` : ''}</div>
          <button class="icon-btn" data-act="close-modal" aria-label="Закрыть">✕</button></div>
        <div class="modal__body">${body}</div>
        ${footer ? `<div class="modal__foot">${footer}</div>` : ''}
      </div></div>`;
  const f = $('#modal-root .input, #modal-root .textarea');
  if (f && opts.autofocus !== false) setTimeout(() => f.focus(), 120);
}
const closeModal = () => { $('#modal-root').innerHTML = ''; };
function confirmModal(title, text, act, payload = {}) {
  modal(title, `<p class="lead">${text}</p>`,
    `<button class="btn btn--glass" data-act="close-modal">Отмена</button>
     <button class="btn btn--danger" data-act="${act}" ${Object.entries(payload).map(([k, v]) => `data-${k}="${esc(v)}"`).join(' ')}>Да, уверен</button>`);
}

/* ---------------------------------------------------------------- router */
function parseRoute() {
  const h = location.hash.replace(/^#\/?/, '');
  const [path, query] = h.split('?');
  const parts = path.split('/').filter(Boolean);
  const qs = new URLSearchParams(location.search + (query ? '&' + query : ''));
  if (parts[0] === 'g' && parts[1]) {
    S.route = 'game'; S.slug = decodeURIComponent(parts[1]);
    const a = qs.get('admin'), u = qs.get('u');
    if (a) { T(S.slug).admin = a; saveTokens(); }
    if (u) { T(S.slug).participant = u; saveTokens(); }
    if (a || u) history.replaceState(null, '', location.pathname + '#/g/' + S.slug);
    if (parts[2]) S.view = parts[2];
    // переход по ссылке: мягко предупреждаем, если сервер ещё спит
    const w = setTimeout(() => { if (!S.state) toast('Сервер просыпается, это до минуты…', 'ok', 8000); }, 6000);
    S._wakeTimer = w;
    return;
  }
  if (S._wakeTimer) { clearTimeout(S._wakeTimer); S._wakeTimer = null; }
  if (parts[0] === 'randomizer') { S.route = 'randomizer'; return; }
  S.route = 'landing';
}
function go(to) {
  if (location.hash === '#/' + to.replace(/^\//, '')) { parseRoute(); render(); return; }
  location.hash = '#/' + to.replace(/^\//, '');
}
addEventListener('hashchange', () => { parseRoute(); bootRoute(); });

/* Прогрев: показываем кнопки сразу, а спящий free-сервер будим пингом. */
function warmUp() {
  fetch('/api/health', { cache: 'no-store' }).catch(() => {});
}

async function bootRoute() {
  closeModal();
  if (S.route === 'game') { await loadState(); }
  else { warmUp(); stopStream(); if (!S.boot) await loadBoot(); }
  render();
}
async function loadBoot() {
  try { S.boot = await api('/api/bootstrap', { slug: '__none__' }); } catch (_) { S.boot = { games: [], themes: [] }; }
}
async function loadState() {
  try {
    S.state = await api(`/api/games/${encodeURIComponent(S.slug)}`);
    applyTheme(S.state.game.theme, S.state.game.themeMode, false);
    startStream();
  } catch (e) { S.state = null; }
}
async function refresh() {
  if (S.route !== 'game' || S.busy) return;
  const ae = document.activeElement;
  const keep = ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA') && ae.dataset.key
    ? { key: ae.dataset.key, value: ae.value, start: ae.selectionStart, end: ae.selectionEnd } : null;
  const modalOpen = !!$('#modal-root .modal');
  try { S.state = await api(`/api/games/${encodeURIComponent(S.slug)}`); } catch (_) { return; }
  if (modalOpen) return; // не дёргаем форму под руками
  S.noAnim = true;       // живое обновление не должно мигать fade-анимацией
  render();
  S.noAnim = false;
  if (keep) {
    const el = document.querySelector(`[data-key="${keep.key}"]`);
    if (el) { el.value = keep.value; el.focus(); try { el.setSelectionRange(keep.start, keep.end); } catch (_) {} }
  }
}
function startStream() {
  stopStream();
  const t = T(); const toks = [t.admin, t.participant].filter(Boolean).join(',');
  try {
    const es = new EventSource(`/api/games/${encodeURIComponent(S.slug)}?stream=1&token=${encodeURIComponent(toks)}`);
    S.es = es;
    let timer = null;
    es.addEventListener('update', () => { clearTimeout(timer); timer = setTimeout(refresh, 400); });
    es.onerror = () => { es.close(); S.es = null; startPolling(); };
  } catch (_) { startPolling(); }
  startPolling(true);
}
function startPolling(slow) {
  clearInterval(S.pollTimer);
  S.pollTimer = setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, slow ? 20000 : 8000);
}
function stopStream() { if (S.es) { S.es.close(); S.es = null; } clearInterval(S.pollTimer); S.pollTimer = null; }

/* ---------------------------------------------------------------- theme */
function applyTheme(theme, mode, persist = true) {
  if (THEME_INFO[theme]) document.body.dataset.theme = theme;
  document.body.dataset.mode = mode === 'day' ? 'day' : 'night';
  if (persist) localStorage.setItem('ss_theme', JSON.stringify({ theme, mode }));
}
function initTheme() {
  try { const t = JSON.parse(localStorage.getItem('ss_theme') || '{}'); if (t.theme) applyTheme(t.theme, t.mode, false); } catch (_) {}
}

/* ------------------------------------------------------------- components */
const avatar = (p, cls = '') => `<div class="avatar ${cls}">${esc(p?.avatar || '🎁')}</div>`;
const ring = (pct, color) => {
  const c = 2 * Math.PI * 21, off = c * (1 - Math.min(1, pct / 100));
  return `<svg class="ring" viewBox="0 0 52 52"><circle class="track" cx="26" cy="26" r="21"/><circle class="bar" cx="26" cy="26" r="21" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}" ${color ? `stroke="${color}"` : ''}/></svg>`;
};
const tag = (text, kind = '') => `<span class="tag ${kind ? 'tag--' + kind : ''}">${text}</span>`;
const empty = (icon, title, text) => `<div class="empty"><span class="big">${icon}</span><h3>${title}</h3><p class="small muted mt8">${text}</p></div>`;
const field = (label, id, value = '', opts = {}) => `<div class="field"><label for="${id}">${label}</label>
  ${opts.textarea ? `<textarea class="textarea" id="${id}" data-key="${id}" rows="${opts.rows || 3}" placeholder="${esc(opts.ph || '')}">${esc(value)}</textarea>`
    : `<input class="input" id="${id}" data-key="${id}" type="${opts.type || 'text'}" value="${esc(value)}" placeholder="${esc(opts.ph || '')}" ${opts.min !== undefined ? `min="${opts.min}"` : ''}>`}
  ${opts.hint ? `<span class="hint">${opts.hint}</span>` : ''}</div>`;
const sw = (id, label, hint, on) => `<label class="switch"><span class="switch__text">${label}<small>${hint}</small></span>
  <input type="checkbox" id="${id}" ${on ? 'checked' : ''}><span class="switch__track"></span></label>`;
const themeGrid = (active) => `<div class="theme-grid">${Object.entries(THEME_INFO).map(([k, [ic, name, bg]]) => `
  <div class="theme-swatch ${k === active ? 'active' : ''}" data-act="pick-theme" data-theme="${k}">
    <div class="theme-swatch__bg" style="background:${bg}"><span style="position:relative;z-index:1">${ic}</span></div><span>${name}</span></div>`).join('')}</div>`;

function countdown(date, time) {
  const d = new Date(`${date}T${time || '12:00'}:00`);
  const diff = d - Date.now();
  if (diff <= 0) return 'Пора дарить! 🎉';
  const days = Math.floor(diff / 86400000), hrs = Math.floor(diff % 86400000 / 3600000), min = Math.floor(diff % 3600000 / 60000);
  if (days > 0) return `${days} дн. ${hrs} ч.`;
  return `${hrs} ч. ${min} мин.`;
}
function personName(st, id) { return st.game.participants?.find?.(p => p.id === id)?.name || st.admin?.participants?.find?.(p => p.id === id)?.name || '?'; }
function participants(st) {
  if (st.admin) return st.admin.participants.map(p => ({ id: p.id, name: p.name, avatar: p.avatar, status: p.status, answers: p.answers, joinedAt: p.joinedAt, letter: p.letter }));
  return st.game.participants || [];
}

/* ------------------------------------------------------------- topbar */
function topbar() {
  const st = S.route === 'game' ? S.state : null, me = st?.me, adm = st?.admin;
  const unread = me ? me.unread.chat + me.unread.notices : 0;
  return `<header class="topbar"><div class="topbar__inner">
    <div class="logo" data-act="nav" data-to="">
      <span class="logo__mark"><svg viewBox="0 0 24 24" fill="none"><path d="M3 10h18v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-9Z" fill="#fff" opacity=".92"/><path d="M2 6.5A1.5 1.5 0 0 1 3.5 5h17A1.5 1.5 0 0 1 22 6.5V10H2V6.5Z" fill="#FFD98A"/><path d="M10 5h4v16h-4z" fill="#FFD98A"/><path d="M12 5C9 5 7.5 3.5 7.5 2c0 3 1.8 3 4.5 3s4.5 0 4.5-3c0 1.5-1.5 3-4.5 3Z" fill="#FFE9BE"/></svg></span>
      <span>OZON<span class="logo__dot">·</span>SANTA</span>
      <span class="logo__sub">внутренний сервис</span>
    </div>
    <div class="nav-actions">
      <button class="icon-btn" data-act="theme-modal" title="Темы оформления">🎨</button>
      <button class="icon-btn" data-act="toggle-mode" title="День / Ночь">${document.body.dataset.mode === 'day' ? '☀️' : '🌙'}</button>
      <button class="icon-btn" data-act="toggle-sound" title="Звук">${S.sound ? '🔔' : '🔕'}</button>
      ${st ? `<button class="icon-btn ${unread ? 'active' : ''}" data-act="notices-modal" title="Уведомления">💌${unread ? '<span class="dot"></span>' : ''}</button>` : ''}
      ${me ? `<button class="nav-user nav-user--btn" data-act="mini-profile" title="Мини-профиль">${avatar(me, 'avatar--sm')}<span>${esc(me.name)}</span>${adm ? tag('организатор', 'gold') : ''}</button>` :
        adm ? `<div class="nav-user">${avatar({ avatar: '👑' }, 'avatar--sm')}<span>Организатор</span></div>` : ''}
      ${st ? `<button class="icon-btn" data-act="leave" title="Выйти из игры">↪</button>` : ''}
    </div></div></header>`;
}

/* ------------------------------------------------------------ landing */
function landingView() {
  const games = S.boot?.games || [];
  const worlds = [
    ['ozon', '💙', 'Ozon Blue', 'linear-gradient(140deg,#03102e,#0a3fa8 55%,#5b9cff)'],
    ['polar', '❄️', 'Полярная ночь', 'linear-gradient(140deg,#051428,#1b5e8f 60%,#8ed8ff)'],
    ['aurora', '🌌', 'Сияние', 'linear-gradient(140deg,#04201d,#127a6a 55%,#7b6cff)'],
    ['cosmos', '🪐', 'Космос', 'linear-gradient(140deg,#0a0526,#4a2fbe 60%,#ff6fd8)'],
    ['cyber', '⚡', 'Киберпанк', 'linear-gradient(140deg,#180429,#b8146a 60%,#00e5ff)'],
    ['sakura', '🌸', 'Сакура', 'linear-gradient(140deg,#23102b,#c94f86 60%,#ffb4d2)'],
    ['gold', '✨', 'Золото', 'linear-gradient(140deg,#0c0a06,#8a6420 60%,#ffe0a0)'],
    ['tropic', '🌴', 'Тропики', 'linear-gradient(140deg,#03191d,#0c7d77 60%,#6ee7d0)']
  ];
  const features = [
    ['🎲', 'Полный контроль жеребьёвки', 'Ручные пары, перемешивание, авто-дозаполнение, удаление участника без сброса игры и исправление пар на ходу.'],
    ['📝', 'Анкета со своим характером', 'До 10 своих вопросов: текст, число, да/нет, один или несколько вариантов. Ответы видны всем или только Санте.'],
    ['📊', 'Статистика и история игры', 'Прогресс по 5 этапам с кольцами и полный журнал событий с фильтрами по участникам и времени.'],
    ['📣', 'Массовые напоминания', 'Рассылки по фильтрам: не заполнили анкету, не открыли подопечного, не отправили подарок. Личные сообщения — тоже.'],
    ['👥', 'До 3 организаторов', 'Делите заботы с коллегами, добавляйте помощников, передавайте владение игрой и удаляйте себя.'],
    ['🎨', 'Все темы оформления', '10 атмосфер от «Ozon Blue» до «Космоса» и «Сакуры», дневной и ночной режим, живые частицы.'],
    ['🌐', 'Свой адрес игры', 'Читаемый slug вместо случайного набора букв — ссылку приятно отправить в рабочий чат.'],
    ['🚫', 'Умные исключения', 'Не дарить себе, супругам и коллегам из одного отдела, без взаимных пар и повторов прошлых лет.'],
    ['💬', 'Анонимный чат', 'Пишите своему Санте и подопечному, не раскрывая имён. Отдельный канал вопросов организатору.'],
    ['🛍', 'Вишлисты и бронь', 'Карточки желаний в стиле Ozon, цены, приоритеты, ссылки и бронирование без спойлеров для получателя.'],
    ['🎁', 'Статусы подарков', '«Отправил», «Получил», прогресс команды и красивое раскрытие имён с угадыванием Санты.'],
    ['🔒', 'Без рекламы и внешних сервисов', 'Никаких аккаунтов, писем, трекеров и внешних API. Данные не покидают ваш сервер.']
  ];
  const faq = [
    ['Что такое «Тайный Санта»?', 'Это игра с анонимным обменом подарками. Каждый участник случайно получает человека, для которого готовит подарок, а кто кому выпал — до жеребьёвки остаётся секретом. Здесь вся игра проходит онлайн: приглашения, пожелания, жеребьёвка и статусы подарков.'],
    ['Нужна ли регистрация и почта?', 'Нет. Вы создаёте игру и получаете ссылку — коллеги заходят по ней, вписывают имя и всё. Организатору выдаётся отдельная ссылка с доступом к панели, её стоит держать при себе.'],
    ['Сколько стоит участие?', 'Ничего. Все возможности, которые на других сервисах продают по подписке, здесь включены сразу и навсегда: темы, статистика, рассылки, несколько организаторов и свой адрес игры.'],
    ['Можно ли не дарить подарок начальнику?', 'Да. В исключениях задаются запрещённые пары: руководитель ↔ подчинённый, супруги, один отдел. Есть «без взаимных пар» и автоматические исключения по прошлым играм — старые пары не раскрываются.'],
    ['Что видят участники?', 'Свою анкету, карточку подопечного (если он её заполнил), вишлист, анонимный чат и общий прогресс. Чужие пары, ответы «только для Санты» и переписку других участников не видит никто, включая организатора.'],
    ['Как проходит жеребьёвка?', 'Когда все присоединились, организатор запускает розыгрыш. Учитываются исключения и прошлые годы, при невозможности составить пары сервер подскажет, что мешает, и предложит исправить.'],
    ['Можно ли провести игру в другой раз?', 'Да — игр может быть сколько угодно, каждая со своим адресом, датой и настройками. История и прогресс остаются в архиве.'],
    ['Где хранятся данные?', 'На вашем сервере (или в вашем же приватном хранилище), без внешних сервисов, аналитики и рекламы. Экспорт в CSV и JSON — в панели организатора.']
  ];
  const stats = [
    ['12/12', 'функций, которые обычно продают', '✦'],
    ['10', 'тем оформления и 2 режима', '🎨'],
    ['∞', 'участников в одной игре', '👥'],
    ['0 ₽', 'стоимость навсегда', '💎']
  ];
  return `<div class="hero"><div class="wrap">
    <div class="hero__badge reveal"><span class="pulse-dot"></span> внутренний сервис · Ozon Team</div>
    <div class="hero__stack reveal" id="hero-stack" data-act="hero-sweep" role="button" tabindex="0" aria-label="Расчистить снег с заголовка">
      <h1 class="hero__word"><span class="hw-line hw-line--plain" data-line>Тайный</span><span class="hw-line hw-line--grad" data-line>Санта</span></h1>
      <canvas class="snowfx" aria-hidden="true"></canvas>
      <span class="icicles" aria-hidden="true"></span>
      <div class="penguin" aria-hidden="true">
        <svg viewBox="0 0 72 84">
          <ellipse cx="30" cy="78" rx="20" ry="3.6" fill="rgba(4,16,44,.35)"/>
          <g class="pg-shovel">
            <rect x="50" y="24" width="3.6" height="30" rx="1.8" fill="#B4713A"/>
            <path d="M44 52h15l-2.6 15a4.4 4.4 0 0 1-4.4 3.8h-.2a4.4 4.4 0 0 1-4.4-3.8z" fill="#DCEBFF" stroke="#7FA4D8" stroke-width="2.2"/>
          </g>
          <ellipse cx="31" cy="50" rx="19.5" ry="23" fill="#1B2A46"/>
          <ellipse cx="31" cy="53" rx="14" ry="18.5" fill="#F8FBFF"/>
          <circle cx="31" cy="24" r="16" fill="#1B2A46"/>
          <ellipse cx="31" cy="28" rx="11.6" ry="10.4" fill="#F8FBFF"/>
          <circle cx="26" cy="23.4" r="2.4" fill="#12203F"/><circle cx="36.2" cy="23.4" r="2.4" fill="#12203F"/>
          <circle cx="26.8" cy="22.5" r=".8" fill="#fff"/><circle cx="37" cy="22.5" r=".8" fill="#fff"/>
          <path d="M28 29.6h6.2L31 34.4z" fill="#FF9F1C"/>
          <path d="M16.6 38.4c8 3.8 20.4 3.8 28.4 0" fill="none" stroke="#FF2D72" stroke-width="5.6" stroke-linecap="round"/>
          <path d="M41 40.4c3.8 1.4 4 6 1.6 9.6" fill="none" stroke="#FF2D72" stroke-width="5" stroke-linecap="round"/>
          <path class="pg-arm" d="M47 42c5 2.2 7.6 7.6 6.6 13" fill="none" stroke="#1B2A46" stroke-width="7" stroke-linecap="round"/>
          <g class="pg-foot pg-foot--l"><path d="M23 71l-7 4.6h15.5z" fill="#FF9F1C"/></g>
          <g class="pg-foot pg-foot--r"><path d="M36 71l-7 4.6h15.5z" fill="#FF9F1C"/></g>
        </svg>
      </div>
      <span class="snowball" aria-hidden="true"></span>
    </div>
    <span class="hero__hint">Клик по заголовку — <b>пингвин</b> сгребёт снег лопатой ❄️</span>
    <p class="hero__sub reveal">Соберите команду, проведите жеребьёвку и обменяйтесь подарками. Онлайн, без регистрации, без рекламы и без подписок — всё, что обычно продают, здесь уже включено.</p>
    <div class="hero__cta reveal">
      <button class="btn btn--primary btn--lg magnet" data-act="create-game"><span>Создать игру «Тайный Санта»</span></button>
      <button class="btn btn--soft btn--lg" data-act="nav" data-to="randomizer">или провести быструю жеребьёвку</button>
    </div>
    <div class="hero__quick reveal"><button class="linkish" data-act="demo-login">🪄 посмотреть демо без регистрации</button></div>

    <div class="worlds">
      <div class="worlds__title"><span class="spark">✨</span> Выберите свой мир</div>
      <div class="worlds__grid">
        ${worlds.map(([k, ic, name, bg], i) => `<button class="world tilt" data-tilt data-act="pick-landing-theme" data-theme="${k}" style="--bg:${bg};animation-delay:${i * 60}ms">
          <span class="world__art"><span class="world__glyph">${ic}</span><span class="world__glow"></span></span>
          <span class="world__name">${name}</span><span class="world__hint">применить</span>
        </button>`).join('')}
      </div>
      <div class="worlds__note">Тема применяется ко всему сайту — и к игре, которую вы создадите.</div>
    </div>
  </div></div>

  <div class="section"><div class="wrap">
    <div class="section__head center">
      <div class="eyebrow"><span class="spark">✦</span> КАК ЭТО РАБОТАЕТ</div>
      <h2>Три шага до <span class="gradient-text">обмена подарками</span></h2>
      <p class="lead mt12">Управляйте всей игрой из кабинета организатора: приглашайте участников, задавайте бюджет и исключения, распределяйте пары и следите за подготовкой подарков.</p>
    </div>
    <div class="steps steps--num">
      <div class="step reveal"><span class="step__num">1</span><div class="step__ic">🪄</div>
        <h3>Создайте свою игру</h3><p>Название, бюджет подарка, дата вручения, свои вопросы анкеты. Если планы поменяются — настройки можно изменить позже.</p></div>
      <div class="step reveal"><span class="step__num">2</span><div class="step__ic">🔗</div>
        <h3>Проведите жеребьёвку</h3><p>Пригласите участников по ссылке. Когда все заполнят карточки, настройте исключения и запустите розыгрыш — каждый лично узнает своего человека.</p></div>
      <div class="step reveal"><span class="step__num">3</span><div class="step__ic">🎁</div>
        <h3>Следите за игрой</h3><p>Статусы участников, напоминания, ответы в чате и финальное раскрытие имён — чтобы все успели подготовить и отправить подарки.</p></div>
    </div>
  </div></div>

  <div class="section section--stats"><div class="wrap">
    <div class="section__head center"><div class="eyebrow">ЦИФРЫ</div><h2>Всё серьёзно, <span class="gold-text">но бесплатно</span></h2></div>
    <div class="stat-strip stat-strip--big">
      ${stats.map(([b, t, i], n) => `<div class="stat tilt reveal" data-tilt style="animation-delay:${n * 80}ms"><b>${b}</b><span>${t}</span><i>${i}</i></div>`).join('')}
    </div>
  </div></div>

  <div class="section"><div class="wrap">
    <div class="section__head center">
      <div class="eyebrow"><span class="spark">✦</span> ВСЁ СРАЗУ</div>
      <h2>Всё, что нужно <span class="gradient-text">для идеального обмена</span></h2>
      <p class="lead mt12">Двенадцать возможностей, которые обычно продают по отдельности, — здесь просто работают.</p>
    </div>
    <div class="grid grid--4">${features.map(([ic, title, text]) => `<div class="feature tilt reveal" data-tilt><div class="feature__glow"></div>
      <span class="feature__tag">включено</span><div class="feature__icon">${ic}</div>
      <h3>${title}</h3><p>${text}</p></div>`).join('')}</div>
  </div></div>

  ${games.length ? `<div class="section"><div class="wrap"><div class="card reveal"><div class="between"><div><h3>Ваши игры</h3><p class="small muted mt8">Все игры живут на этом сервере</p></div>
      <button class="btn btn--glass btn--sm" data-act="create-game">＋ Новая игра</button></div>
      <div class="grid grid--3 mt16">${games.map(g => `<div class="person" data-act="open-game" data-slug="${esc(g.slug)}" style="cursor:pointer">
        <div class="avatar" style="font-size:22px">${THEME_INFO[g.theme]?.[0] || '🎁'}</div>
        <div style="min-width:0"><b>${esc(g.title)}</b><small>${g.count} участников · ${g.drawn ? 'пары распределены' : 'ждём жеребьёвку'}${g.demo ? ' · демо' : ''}</small></div></div>`).join('')}</div></div></div></div>` : ''}

  <div class="section"><div class="wrap">
    <div class="section__head center"><div class="eyebrow">ФОРМАТЫ</div><h2>Под любой <span class="gold-text">коллектив</span></h2>
      <p class="lead mt12">Один и тот же движок — разные правила и настроение.</p></div>
    <div class="grid grid--3">
      <div class="format tilt reveal" data-tilt><span class="format__ic">💼</span><h3>Для коллег</h3><p>Исключения по отделам и руководителям, бюджет в рублях, общий чат и напоминания в рабочий чат.</p><button class="linkish" data-act="create-game">Создать →</button></div>
      <div class="format tilt reveal" data-tilt><span class="format__ic">👨‍👩‍👧</span><h3>Для семьи</h3><p>Без взаимных пар, вишлисты с размерами и ссылками, роли Santa — для детей и взрослых.</p><button class="linkish" data-act="create-game">Создать →</button></div>
      <div class="format tilt reveal" data-tilt><span class="format__ic">🎓</span><h3>Для класса и друзей</h3><p>Быстрая жеребьёвка на 5–50 человек, простые карточки желаний и угадывание Санты.</p><button class="linkish" data-act="nav" data-to="randomizer">Быстрая жеребьёвка →</button></div>
    </div>
  </div></div>

  <div class="section section--scene"><div class="wrap">
    <div class="scene reveal"><img src="/img/xmas/snow-scene.webp" alt="Зимняя деревня" width="900" height="502" loading="lazy">
      <div class="scene__overlay"><h2>Снег уже идёт ⛄</h2><p>Осталось собрать команду и выбрать подарки — остальное сделает жеребьёвка.</p>
        <button class="btn btn--primary btn--lg magnet" data-act="create-game"><span>Создать игру</span></button></div></div>
  </div></div>

  <div class="section"><div class="wrap">
    <div class="section__head center"><div class="eyebrow">ВОПРОСЫ И ОТВЕТЫ</div><h2>Частые <span class="gradient-text">вопросы</span></h2></div>
    <div class="faq">
      ${faq.map(([q, a], i) => `<details class="faq__item reveal"${i === 0 ? ' open' : ''}><summary>${q}<span class="faq__chev">▾</span></summary><div class="faq__body">${a}</div></details>`).join('')}
    </div>
  </div></div>

  <div class="section"><div class="wrap">
    <div class="banner reveal"><div><h2>Готовы обменяться подарками?</h2><p class="lead mt8" style="max-width:620px">Создайте игру за минуту, отправьте одну ссылку команде — жеребьёвка, вишлисты и анонимный чат уже внутри.</p></div>
      <div class="row"><button class="btn btn--primary btn--lg magnet" data-act="create-game"><span>Начать ✨</span></button></div></div>
  </div></div>

  <div class="footer"><div class="wrap between">
    <div><b style="color:var(--text)">OZON · SANTA</b> — внутренний сервис обмена подарками. Сделано для своих, без слежки и рекламы.</div>
    <div>Сезон 2026 / 2027 · ${new Date().getFullYear()} · всё бесплатно</div>
  </div></div>`;
}

function randomizerView() {
  const r = S.rnd;
  let result = '';
  if (r.results) {
    result = `<div class="rnd-result mt16">${r.results.map(([s, t], i) => `
      <div class="rnd-card ${r.flipped[i] ? 'flipped' : ''}" data-act="rnd-flip" data-i="${i}">
        ${r.flipped[i] ? `<div><b>${esc(s)}</b><small>дарит → ${esc(t)}</small></div>` : `<div><div class="q">?</div><b>${esc(s)}</b><small>нажмите, чтобы открыть</small></div>`}
      </div>`).join('')}</div>
      <div class="row mt16"><button class="btn btn--glass btn--sm" data-act="rnd-all">Открыть все</button>
      <button class="btn btn--glass btn--sm" data-act="rnd-copy">📋 Скопировать пары</button>
      <button class="btn btn--primary btn--sm" data-act="rnd-shuffle">🔄 Перемешать</button></div>`;
  }
  return `<div class="wrap section"><div class="view-head"><div><div class="eyebrow">ЛОКАЛЬНО · БЕЗ СЕРВЕРА</div>
    <h2>Быстрая <span class="gradient-text">жеребьёвка</span></h2><p>Просто список имён и случайные пары. Ничего не сохраняется и никуда не отправляется.</p></div>
    <button class="btn btn--glass" data-act="nav" data-to="">← На главную</button></div>
    <div class="rnd-grid">
      <div class="panel"><div class="panel__head"><div class="panel__title">👥 Участники</div>${tag('минимум 2', 'brand')}</div>
        <div class="field"><label>Имена — по одному на строку</label>
          <textarea class="textarea" id="rnd-names" data-key="rnd-names" rows="11" placeholder="Ольга&#10;Михаил&#10;Анна&#10;Борис">${esc(r.names)}</textarea></div>
        <label class="check"><input type="checkbox" id="rnd-nomutual" checked> без взаимных пар «А ↔ Б»</label>
        <label class="check"><input type="checkbox" id="rnd-exclude"> не дарить соседей по списку</label>
        <button class="btn btn--primary btn--block mt16" data-act="rnd-shuffle">🎲 Распределить пары</button>
        <p class="tiny muted mt12">Исключения для пар супругов или отделов — в полной игре, там они настраиваются точечно.</p>
      </div>
      <div class="panel"><div class="panel__head"><div class="panel__title">🎁 Результат</div>${r.results ? tag(r.results.length + ' пар', 'good') : tag('ждём', '')}</div>
        ${r.results ? result : empty('🎲', 'Пока пусто', 'Введите имена слева и нажмите «Распределить пары». Карточки открываются по одной — можно передать телефон по кругу.')}
      </div>
    </div></div>`;
}
function rndShuffle() {
  const names = (val('rnd-names') || S.rnd.names).split('\n').map(s => s.trim()).filter(Boolean);
  S.rnd.names = names.join('\n');
  if (names.length < 2) return toast('Нужно минимум два имени', 'err');
  const noMutual = document.getElementById('rnd-nomutual')?.checked ?? true;
  const excludeNeighbours = document.getElementById('rnd-exclude')?.checked ?? false;
  let pairs = null;
  for (let attempt = 0; attempt < 500 && !pairs; attempt++) {
    const rec = [...names].sort(() => Math.random() - .5);
    const map = names.map((s, i) => [s, rec[i]]);
    if (map.some(([s, t]) => s === t)) continue;
    if (noMutual && map.some(([s, t]) => map.find(([s2, t2]) => s2 === t && t2 === s))) continue;
    if (excludeNeighbours && map.some(([s, t]) => Math.abs(names.indexOf(s) - names.indexOf(t)) === 1)) continue;
    pairs = map;
  }
  if (!pairs) return toast('Не удалось подобрать пары с такими ограничениями', 'err');
  S.rnd.results = pairs; S.rnd.flipped = {};
  confetti(90); render();
}

/* ----------------------------------------------------------- join screen */
function joinView() {
  const st = S.state, g = st.game;
  return `<div class="wrap" style="max-width:900px;padding-top:56px;padding-bottom:80px">
    <div class="view" style="text-align:center">
      <div class="eyebrow"><span class="spark">✦</span> ПРИГЛАШЕНИЕ В ИГРУ</div>
      <h1 style="font-size:clamp(30px,4.5vw,54px)">${esc(g.title)}</h1>
      <p class="lead mt16" style="max-width:620px;margin-inline:auto">${esc(g.description)}</p>
      <div class="row mt24" style="justify-content:center">${tag('🎁 ' + money(g.settings.budget), 'brand')}${tag('📅 ' + esc(g.settings.eventDate) + ' · ' + esc(g.settings.eventTime))}${tag('📍 ' + esc(g.settings.place))}${tag('👥 ' + g.counts.participants + ' участников')}</div>
    </div>
    <div class="grid grid--2 mt32">
      <div class="card tilt" data-tilt>
        <h3>Присоединиться 🎄</h3><p class="small muted mt8">Регистрация и почта не нужны — только имя.</p>
        <div class="mt16">${field('Ваше имя *', 'join-name', '', { ph: 'Как вас зовут в команде' })}</div>
        <div class="field"><label>Аватар</label><div class="row" id="avatars">${EMOJI.slice(0, 8).map((e, i) => `<button class="chip ${i === 0 ? 'active' : ''}" data-act="pick-avatar" data-emoji="${e}">${e}</button>`).join('')}</div></div>
        <div class="grid grid--2">${field('Почта (необязательно)', 'join-email', '', { ph: 'name@team', type: 'email' })}${field('Telegram (необязательно)', 'join-tg', '', { ph: '@name' })}</div>
        <button class="btn btn--primary btn--block mt8" data-act="join">Войти в игру ✨</button>
      </div>
      <div class="card">
        <h3>Уже есть доступ? 👑</h3><p class="small muted mt8">Вставьте персональную ссылку или ключ организатора.</p>
        <div class="mt16">${field('Ссылка или ключ', 'join-token', '', { ph: 'https://…?u=… или ключ' })}</div>
        <button class="btn btn--glass btn--block" data-act="restore-token">Войти по ключу</button>
        <div class="divider"></div>
        <div class="between"><h3 style="font-size:15px">🪄 Демо-доступ</h3>${tag('можно удалить', 'gold')}</div>
        <p class="small muted mt8">Готовая игра с 6 участниками, жеребьёвкой, вишлистами и чатом. Зайдите кем угодно и посмотрите все функции.</p>
        <div class="row mt12"><button class="btn btn--glass btn--sm" data-act="demo-login">Выбрать роль</button></div>
      </div>
    </div></div>`;
}

/* ----------------------------------------------------------- game shell */
function gameView() {
  const st = S.state;
  if (!st) return `<div class="wrap section">${empty('🎄', 'Игра не найдена', 'Проверьте ссылку или вернитесь на главную.')}</div>`;
  const t = T();
  if (!st.me && !st.admin) return topbar() + joinView();
  const g = st.game, me = st.me, adm = st.admin;
  const nav = [
    ['home', '🎁', 'Главная'], ['profile', '📝', 'Моя анкета'], ['wish', '🛍', 'Вишлисты'],
    ['chat', '💬', 'Анонимный чат'], ['people', '👥', 'Участники'], ['polls', '📊', 'Опросы'],
    ['reveal', '🎉', 'Раскрытие'], ['notices', '💌', 'Уведомления']
  ];
  if (adm) nav.push(['admin', '👑', 'Организатору']);
  const unread = me ? me.unread.chat + me.unread.notices : 0;
  return topbar() + `<div class="game-shell">
    <aside class="sidebar">
      <div class="side-brand"><div class="row">${tag('ИГРА', 'brand')}${g.demo ? tag('демо', 'gold') : ''}</div><b>${esc(g.title)}</b><small>${esc(g.settings.eventDate)} · ${g.counts.participants} участников</small></div>
      <div class="side-label">Участие</div>
      ${nav.slice(0, 8).map(([k, ic, label]) => `<button class="side-link ${S.view === k ? 'active' : ''}" data-act="view" data-view="${k}"><span class="ic">${ic}</span>${label}${k === 'chat' && me?.unread.chat ? `<span class="badge-num">${me.unread.chat}</span>` : ''}${k === 'notices' && me?.unread.notices ? `<span class="badge-num">${me.unread.notices}</span>` : ''}</button>`).join('')}
      ${adm ? `<div class="side-label">Управление</div><button class="side-link ${S.view === 'admin' ? 'active' : ''}" data-act="view" data-view="admin"><span class="ic">👑</span>Организатору</button>` : ''}
      <div class="side-foot"><button class="btn btn--glass btn--sm btn--block" data-act="invite-modal">🔗 Пригласить</button>
        <p class="tiny muted mt8" style="text-align:center">${unread ? `${unread} новых сообщений` : 'Всё спокойно ❄️'}</p></div>
    </aside>
    <main class="main-panel">
      <div class="topstrip">
        <div class="strip-item"><span class="ic">🎁</span><div><span class="muted">Бюджет</span><br><b>${money(g.settings.budget)}</b></div></div>
        <div class="strip-item"><span class="ic">⏳</span><div><span class="muted">До вручения</span><br><b class="countdown">${countdown(g.settings.eventDate, g.settings.eventTime)}</b></div></div>
        <div class="strip-item"><span class="ic">📍</span><div><span class="muted">Место</span><br><b>${esc(g.settings.place)}</b></div></div>
        <div class="strip-item"><span class="ic">👥</span><div><span class="muted">Команда</span><br><b>${g.counts.participants} чел.</b></div></div>
        <button class="strip-item" data-act="invite-modal" style="cursor:pointer"><span class="ic">🔗</span><div><span class="muted">Приглашение</span><br><b>Скопировать ссылку</b></div></button>
      </div>
      <div class="view ${S.noAnim ? 'view--noanim' : ''}" id="view-root">${viewContent()}</div>
    </main></div>`;
}

function viewContent() {
  switch (S.view) {
    case 'profile': return viewProfile();
    case 'wish': return viewWish();
    case 'chat': return viewChat();
    case 'people': return viewPeople();
    case 'polls': return viewPolls();
    case 'reveal': return viewReveal();
    case 'notices': return viewNotices();
    case 'admin': return viewAdmin();
    default: return viewHome();
  }
}

/* --------------------------------------------------------------- home */
function viewHome() {
  const st = S.state, g = st.game, me = st.me, adm = st.admin;
  if (!me && adm) return `<div class="view-head"><div><h2>Панель организатора</h2><p>Вы вошли как организатор. Управляйте игрой в разделе «Организатору».</p></div></div>
    ${overviewPanel()}<div class="mt16"><button class="btn btn--primary" data-act="view" data-view="admin">Открыть панель →</button></div>`;
  if (!me) return '';
  const peekKey = `${g.slug}:${me.id}`;
  let hero = '';
  if (!g.drawn) {
    hero = `<div class="banner-mini"><div><h3>⏳ Жеребьёвка ещё не прошла</h3><p>Пока заполните анкету и вишлист — организатор всё видит и подскажет, когда пора.</p></div>
      ${adm ? `<button class="btn btn--primary btn--sm" data-act="view" data-view="admin">Провести жеребьёвку</button>` : tag('ожидаем', 'warn')}</div>`;
  } else if (!me.recipient) {
    hero = `<div class="banner-mini"><div><h3>🎉 Пары распределены</h3><p>Обновите страницу или зайдите по своей ссылке ещё раз.</p></div></div>`;
  } else if (!S.peeked[peekKey]) {
    hero = `<div class="reveal-card" id="peek-card"><div class="reveal-card__glow"></div>
      <div style="font-size:64px;animation:float 3s ease-in-out infinite">🎁</div>
      <div class="reveal-name" style="font-size:26px">Вам выпал подопечный!</div>
      <p class="lead" style="max-width:430px;margin:0 auto">Никто, кроме вас, не знает кому вы дарите. Готовы узнать?</p>
      <button class="btn btn--primary mt24" data-act="peek">✨ Открыть карточку</button></div>`;
  } else {
    const r = me.recipient;
    hero = `<div class="reveal-card giftbox-open" id="recipient-card"><div class="reveal-card__glow"></div>
      <div class="row" style="justify-content:center">${avatar(r, 'avatar--lg')}</div>
      <div class="reveal-name">${esc(r.name)}</div>
      <p class="lead" style="max-width:520px;margin:0 auto">${esc(r.letter || 'Пожелания пока в секрете — загляните в анкету и вишлист ниже ✨')}</p>
      <div class="row mt24" style="justify-content:center">
        <button class="btn btn--glass btn--sm" data-act="view" data-view="wish">🛍 Вишлист подопечного</button>
        <button class="btn btn--glass btn--sm" data-act="view" data-view="chat">💬 Написать анонимно</button>
        <button class="btn btn--glass btn--sm" data-act="peek-hide">🙈 Спрятать</button>
      </div></div>`;
  }
  const qa = g.settings.questions.filter(q => q.visibility === 'santa' || q.visibility === 'all');
  const statuses = [
    ['profileFilled', 'Анкета заполнена'], ['viewedAssignment', 'Подопечный открыт'],
    ['giftSent', 'Подарок отправлен'], ['giftReceived', 'Подарок получен']
  ];
  return `<div class="view-head"><div><h2>Привет, ${esc(me.name)}! <span class="gradient-text">${esc(me.avatar)}</span></h2>
    <p>${g.drawn ? 'Пары распределены. Всё, что нужно для идеального подарка, — на этой странице.' : 'Пока готовимся: анкета, вишлист и немного зимнего настроения.'}</p></div>
    ${tag(g.drawn ? 'жеребьёвка пройдена' : 'готовимся', g.drawn ? 'good' : 'warn')}</div>
    ${hero}
    ${me.recipient && S.peeked[peekKey] ? `<div class="grid grid--2 mt16">
      <div class="panel"><div class="panel__head"><div class="panel__title">📝 Что любит ${esc(me.recipient.name)}</div>
        <button class="btn btn--ghost btn--xs" data-act="view" data-view="wish">Все желания →</button></div>
        ${qa.length ? qa.map(q => {
          const v = me.recipient.answers?.[q.id];
          return `<div class="between" style="padding:8px 0;border-bottom:1px dashed var(--line)"><span class="small muted">${esc(q.title)}</span>
            <b class="small" style="text-align:right;max-width:60%">${v === undefined || v === '' || (Array.isArray(v) && !v.length) ? '<span class="muted">пока нет ответа</span>' : esc(Array.isArray(v) ? v.join(', ') : v === true ? 'Да' : v === false ? 'Нет' : v)}</b></div>`;
        }).join('') : '<p class="small muted">Организатор ещё не добавил вопросы</p>'}
      </div>
      <div class="panel"><div class="panel__head"><div class="panel__title">🛍 Вишлист</div>${tag('бронь без спойлеров', 'good')}</div>
        ${me.recipient.wishes?.length ? me.recipient.wishes.slice(0, 4).map(w => `<div class="between" style="padding:9px 0;border-bottom:1px dashed var(--line)">
          <span class="small">${w.priority === 'high' ? '🔥 ' : '· '}${esc(w.title)}</span><b class="small">${w.price ? money(w.price) : '—'}</b></div>`).join('') : '<p class="small muted">Список желаний пока пуст</p>'}
        <button class="btn btn--glass btn--sm mt12" data-act="view" data-view="wish">Открыть вишлист →</button>
      </div></div>` : ''}
    <div class="grid grid--2 mt16">
      <div class="panel"><div class="panel__head"><div class="panel__title">✅ Мой прогресс</div>${tag(`${statuses.filter(([k]) => me.status[k]).length}/4`, 'brand')}</div>
        ${statuses.map(([k, label]) => `<label class="check"><input type="checkbox" data-change="my-status" data-field="${k}" ${me.status[k] ? 'checked' : ''} ${k === 'profileFilled' || k === 'viewedAssignment' ? 'disabled' : ''}>
          <span>${label} ${k === 'profileFilled' || k === 'viewedAssignment' ? '<span class="tiny muted">(ставится автоматически)</span>' : ''}</span></label>`).join('')}
        <div class="progress mt12"><i style="width:${statuses.filter(([k]) => me.status[k]).length * 25}%"></i></div>
      </div>
      <div class="panel"><div class="panel__head"><div class="panel__title">💌 Последние новости</div>
        <button class="btn btn--ghost btn--xs" data-act="view" data-view="notices">Все →</button></div>
        ${g.notices.length ? g.notices.slice(0, 3).map(n => `<div class="notice ${n.read === false ? 'unread' : ''}" style="padding:10px 12px">
          <div><b>${esc(n.title)}</b><p>${esc(n.text.slice(0, 110))}${n.text.length > 110 ? '…' : ''}</p>
          <span class="tiny muted">${dt(n.ts)}</span></div></div>`).join('') : '<p class="small muted">Пока нет сообщений от организатора</p>'}
      </div></div>
    <div class="panel mt16"><div class="panel__head"><div class="panel__title">📜 Правила игры</div>${tag(money(g.settings.budget), 'gold')}</div>
      <p class="small soft">${esc(g.settings.rules)}</p></div>`;
}

/* ------------------------------------------------------------ profile */
function questionInput(q, value, adminMode) {
  const v = value === undefined || value === null ? '' : value;
  const id = `q-${q.id}`;
  if (q.type === 'boolean') return `<select class="select" id="${id}" data-q="${esc(q.id)}"><option value="">— не отвечали —</option><option value="true" ${v === true || v === 'true' ? 'selected' : ''}>Да</option><option value="false" ${v === false || v === 'false' ? 'selected' : ''}>Нет</option></select>`;
  if (q.type === 'single') return `<select class="select" id="${id}" data-q="${esc(q.id)}"><option value="">— выберите —</option>${q.options.map(o => `<option value="${esc(o)}" ${v === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
  if (q.type === 'multi') return `<div class="row">${q.options.map(o => `<label class="chip ${Array.isArray(v) && v.includes(o) ? 'active' : ''}" data-q="${esc(q.id)}" data-opt="${esc(o)}" data-act="toggle-multi"><input type="checkbox" style="display:none" ${Array.isArray(v) && v.includes(o) ? 'checked' : ''}>${esc(o)}</label>`).join('')}</div>`;
  if (q.type === 'number') return `<input class="input" id="${id}" data-q="${esc(q.id)}" type="number" value="${esc(v)}" placeholder="${esc(q.placeholder || 'Число')}">`;
  return `<textarea class="textarea" id="${id}" data-q="${esc(q.id)}" rows="2" placeholder="${esc(q.placeholder || 'Ваш ответ…')}">${esc(v)}</textarea>`;
}
function collectAnswers() {
  const out = {};
  for (const q of S.state.game.settings.questions) {
    if (q.type === 'multi') {
      out[q.id] = $$(`[data-q="${q.id}"][data-act="toggle-multi"].active`).map(el => el.dataset.opt);
    } else {
      const el = document.getElementById(`q-${q.id}`);
      if (!el) continue;
      let v = el.value;
      if (q.type === 'boolean') v = v === 'true' ? true : v === 'false' ? false : '';
      if (q.type === 'number') v = v === '' ? '' : Number(v);
      out[q.id] = v;
    }
  }
  return out;
}
function viewProfile() {
  const st = S.state, me = st.me;
  if (!me) return empty('📝', 'Нужно войти участником', 'Присоединитесь к игре, чтобы заполнить анкету.');
  const qs = st.game.settings.questions;
  return `<div class="view-head"><div><h2>Моя <span class="gradient-text">анкета</span></h2><p>Чем больше деталей — тем точнее подарок. Ответы увидят те, кому указано.</p></div>
    ${tag('до 10 своих вопросов', 'brand')}</div>
    <div class="grid grid--2">
      <div class="panel"><div class="panel__head"><div class="panel__title">👤 Карточка</div>${tag('видна всем', 'good')}</div>
        ${field('Имя', 'prof-name', me.name)}${field('Почта (необязательно)', 'prof-email', me.email, { type: 'email' })}${field('Telegram (необязательно)', 'prof-tg', me.telegram)}
        <div class="field"><label>Аватар</label><div class="row">${EMOJI.slice(0, 12).map(e => `<button class="chip ${e === me.avatar ? 'active' : ''}" data-act="pick-profile-avatar" data-emoji="${e}">${e}</button>`).join('')}</div></div>
      </div>
      <div class="panel"><div class="panel__head"><div class="panel__title">📦 Куда доставлять подарок</div>${tag('видит только Санта и организатор', 'gold')}</div>
        <p class="small muted">Пункт выдачи Ozon или адрес — чтобы подарок точно дошёл. Получатель свои данные не видит.</p>
        <div class="grid grid--2 mt12">${field('Город', 'prof-city', me.delivery?.city || '', { ph: 'Самара' })}
        ${field('Пункт выдачи Ozon', 'prof-pvz', me.delivery?.pvz || '', { ph: 'ПВЗ на Ново-Садовой, 20' })}</div>
        ${field('Адрес или ориентир', 'prof-address', me.delivery?.address || '', { ph: 'ул. Ленинская, 100, офис 402' })}
        ${field('Комментарий курьеру', 'prof-dl-note', me.delivery?.note || '', { ph: 'Позвонить за час' })}</div>
      <div class="panel"><div class="panel__head"><div class="panel__title">✉️ Письмо Санте</div>${tag('видно всем', 'good')}</div>
        <p class="small muted">Расскажите, что вас радует, а чего лучше не дарить. Это увидит и ваш Санта, и вся команда.</p>
        <textarea class="textarea mt12" id="prof-letter" data-key="prof-letter" rows="7" placeholder="Обожаю настолки, кофе и всё, что пахнет мандаринами…">${esc(me.letter)}</textarea>
      </div></div>
    <div class="panel mt16"><div class="panel__head"><div class="panel__title">📝 Вопросы организатора</div>${tag(qs.length + ' вопросов', 'gold')}</div>
      ${qs.length ? `<div class="grid grid--2">${qs.map(q => `<div class="field"><label>${esc(q.title)} ${q.required ? '<span style="color:var(--accent)">*</span>' : ''}</label>
        ${questionInput(q, me.answers[q.id])}
        <span class="hint">${q.visibility === 'all' ? '👥 Ответ виден всем участникам' : '🎅 Ответ виден только вашему Санте и организатору'}</span></div>`).join('')}</div>` : empty('📝', 'Вопросов пока нет', 'Организатор может добавить до 10 своих вопросов в панели управления.')}
      <div class="row mt16"><button class="btn btn--primary" data-act="save-profile">💾 Сохранить анкету</button>
        <span class="small muted">Статус «Анкета заполнена» поставится автоматически</span></div>
    </div>`;
}

/* ------------------------------------------------------------- wishlist */
function wishCard(w, opts = {}) {
  const reserved = w.reserved === true;
  // ссылка вынесена на всю карточку: клик по любому месту = переход (если ссылка есть)
  const linkable = !!w.link;
  const tag = linkable ? 'a' : 'div';
  const attrs = linkable ? ` href="${esc(w.link)}" target="_blank" rel="noopener noreferrer"` : '';
  const thumb = w.image
    ? `<img class="wish__img" src="${esc(w.image)}" alt="${esc(w.title)}" loading="lazy" decoding="async">`
    : `<div class="wish__thumb">${w.priority === 'high' ? '🔥' : '🎁'}</div>`;
  return `<${tag} class="wish ${reserved && !opts.mine ? 'wish__reserved' : ''} ${linkable ? 'wish--link' : ''}"${attrs}>
    <div class="wish__top"><div class="row" style="align-items:flex-start">${thumb}
      <div style="min-width:0"><div class="wish__title">${esc(w.title)}</div><div class="row mt8" style="gap:6px"><span class="wish__ozon">${w.fromCatalog ? 'ozon · идея из каталога' : 'ozon · доставка до 25.12'}</span></div></div></div>
      ${linkable ? '<span class="wish__go" aria-hidden="true">↗</span>' : ''}</div>
    ${w.note ? `<p class="tiny muted">${esc(w.note)}</p>` : ''}
    <div class="between mt8"><div class="wish__price">${w.price ? money(w.price) : '<span class="small muted">цена не указана</span>'}</div>
      <div class="row" style="gap:6px">
        ${opts.canReserve ? `<button class="btn ${w.byMe ? 'btn--glass' : 'btn--primary'} btn--xs" data-act="reserve" data-id="${w.id}" data-reserve="${w.byMe ? '0' : '1'}" onclick="event.preventDefault();event.stopPropagation()">${w.byMe ? '✓ Снять бронь' : reserved ? 'Уже забронировано' : 'Забронировать'}</button>` : ''}
        ${opts.editable ? `<button class="btn btn--ghost btn--xs" data-act="wish-edit" data-id="${w.id}" onclick="event.preventDefault();event.stopPropagation()">✎</button><button class="btn btn--ghost btn--xs" data-act="wish-del" data-id="${w.id}" onclick="event.preventDefault();event.stopPropagation()">✕</button>` : ''}
      </div></div></${tag}>`;
}
function viewWish() {
  const st = S.state, g = st.game, me = st.me, adm = st.admin;
  const tabs = [['mine', '🎁 Мой вишлист'], ['recipient', '🎅 Подопечного'], ['all', '👥 Все желания']];
  let body = '';
  const all = participants(st);
  if (S.wishTab === 'mine') {
    if (!me) body = empty('🛍', 'Нужно войти участником', 'Присоединитесь к игре, чтобы составить вишлист.');
    else body = `<div class="panel"><div class="panel__head"><div class="panel__title">＋ Добавить желание</div>${tag('в стиле карточек Ozon', 'brand')}</div>
      <div class="panel__title" style="font-size:12px;color:var(--muted);margin-bottom:10px">Идеи из каталога — клик подставит название и цену</div>
      <div class="gift-catalog">${GIFT_CATALOG.map(([id, title, price, hint]) => `<button class="gift-idea" data-act="pick-gift" data-id="${id}" data-title="${esc(title)}" data-price="${price}" title="${esc(hint)}">
        <img src="/img/gifts/${id}.webp" alt="${esc(title)}" loading="lazy"><span>${esc(title)}</span></button>`).join('')}</div>
      <div class="grid grid--3 mt16">${field('Что хотите *', 'wish-title', '', { ph: 'Например: настольная игра' })}${field('Цена, ₽', 'wish-price', '', { type: 'number', min: '0' })}${field('Ссылка на товар', 'wish-link', '', { ph: 'https://ozon.ru/…', hint: 'Необязательно. Вся карточка станет кликабельной' })}</div>
      <div class="grid grid--2">${field('Комментарий', 'wish-note', '', { ph: 'Цвет, размер, подсказка…' })}
        <div class="field"><label>Приоритет</label><select class="select" id="wish-priority"><option value="normal">Обычный</option><option value="high">🔥 Очень хочу</option><option value="low">Можно потом</option></select></div></div>
      <button class="btn btn--primary" data-act="wish-add">＋ Добавить в вишлист</button></div>
      <div class="wish-grid mt16">${me.wishes.length ? me.wishes.map(w => wishCard(w, { editable: true, mine: true })).join('') : ''}</div>
      ${!me.wishes.length ? empty('🛍', 'Пока пусто', 'Добавьте пару идей — Санте будет намного проще выбрать подарок.') : ''}`;
  } else if (S.wishTab === 'recipient') {
    if (!me?.recipient) body = empty('🎅', 'Подопечный ещё не назначен', 'После жеребьёвки здесь появится его вишлист.');
    else body = `<div class="banner-mini mb16"><div><h3>Вишлист ${esc(me.recipient.name)} ${esc(me.recipient.avatar)}</h3>
      <p>Бронь видна другим Сантам, но не самому получателю — интрига сохраняется.</p></div>${tag(me.recipient.wishes.length + ' идей', 'good')}</div>
      <div class="wish-grid">${me.recipient.wishes.length ? me.recipient.wishes.map(w => wishCard(w, { canReserve: g.settings.allowWishlist })).join('') : ''}</div>
      ${!me.recipient.wishes.length ? empty('🎁', 'Список пока пуст', 'Можно написать подопечному в анонимном чате и уточнить пожелания.') : ''}`;
  } else {
    const lists = adm ? adm.wishlists : (g.wishlists || {});
    body = `<p class="small muted" style="margin-bottom:16px">Все списки желаний команды. Бронь подарков не раскрывает, кто именно её поставил.</p>` +
      all.map(p => `<div class="panel" style="margin-bottom:16px"><div class="panel__head"><div class="panel__title">${esc(p.avatar)} ${esc(p.name)}</div>${tag((lists[p.id] || []).length + ' желаний')}</div>
        <div class="wish-grid">${(lists[p.id] || []).map(w => wishCard(w, { canReserve: !!me && me.canReserveFor === p.id })).join('') || '<p class="small muted">Пусто — можно подсказать идею в анонимном чате</p>'}</div></div>`).join('');
  }
  return `<div class="view-head"><div><h2>Вишлисты <span class="gradient-text">🛍</span></h2><p>Идеи подарков, цены и бронирование без спойлеров для получателя.</p></div>
    ${g.settings.allowWishlist ? tag('вишлисты включены', 'good') : tag('отключены организатором', 'warn')}</div>
    <div class="segmented">${tabs.map(([k, l]) => `<button class="${S.wishTab === k ? 'active' : ''}" data-act="wish-tab" data-tab="${k}">${l}</button>`).join('')}</div>
    ${body}`;
}

/* ---------------------------------------------------------------- chat */
function viewLobby() {
  const st = S.state, me = st.me;
  if (!me) return empty('💬', 'Нужно войти участником', 'Общий чат доступен после присоединения к игре.');
  const lobby = me.lobby || { messages: [], myNick: '—' };
  return `<div class="panel"><div class="panel__head"><div class="panel__title">❄️ Общая анонимная комната</div>${tag('вы — ' + esc(lobby.myNick), 'brand')}</div>
    <p class="small muted">Общий чат игры: имена скрыты, у каждого постоянный псевдоним. Организатор видит только факт сообщения.</p>
    <div class="chat__body lobby" id="lobby-body">
      ${lobby.messages.length ? lobby.messages.map(m => `<div class="bubble ${m.mine ? 'mine' : 'theirs'}"><small>${esc(m.nick)}</small>${esc(m.text)}<time>${dt(m.ts, { day: 'numeric', month: 'short' })}</time></div>`).join('')
        : `<div class="empty" style="border:0;background:transparent"><span class="big">❄️</span><h3>Пока тихо</h3><p class="small muted">Поздоровайтесь с командой — вас никто не узнает.</p></div>`}
    </div>
    <div class="chat__composer mt12">
      <input class="input" id="lobby-text" data-key="lobby-text" placeholder="Сообщение в общую комнату…" maxlength="1000">
      <button class="btn btn--primary btn--icon" data-act="send-lobby" title="Отправить">➤</button>
    </div></div>`;
}

function viewChat() {
  const st = S.state, me = st.me, g = st.game;
  if (!me) return empty('💬', 'Нужно войти участником', 'Анонимный чат доступен после присоединения к игре.');
  const msgs = me.chat.messages;
  const tab = S.chatTab || 'pair';
  const tabs = `<div class="segmented"><button class="${tab === 'pair' ? 'active' : ''}" data-act="chat-tab" data-tab="pair">🎅 Санта ↔ подопечный</button>
    <button class="${tab === 'lobby' ? 'active' : ''}" data-act="chat-tab" data-tab="lobby">❄️ Общая комната</button></div>`;
  if (tab === 'lobby') {
    return `<div class="view-head"><div><h2>Анонимный <span class="gradient-text">чат</span> 💬</h2><p>Общайтесь со своей парой лично или со всей командой в общей комнате — имена скрыты.</p></div>
      ${tag(g.settings.allowChat ? 'включён' : 'отключён', g.settings.allowChat ? 'good' : 'warn')}</div>${tabs}${viewLobby()}`;
  }
  return `<div class="view-head"><div><h2>Анонимный <span class="gradient-text">чат</span> 💬</h2><p>Имён не видно никому — даже собеседнику. Организатор видит только вопросы в канале поддержки.</p></div>
    ${tag(g.settings.allowChat ? 'включён' : 'отключён', g.settings.allowChat ? 'good' : 'warn')}</div>${tabs}
  <div class="grid chat-layout">
    <div class="chat"><div class="chat__head"><div class="row">${tag('🎅 Санта ↔ Получатель', 'brand')}${tag('💙 Организатор', 'gold')}</div>
        <span class="tiny muted">${me.chat.hasPair ? 'пары распределены' : 'ждём жеребьёвку'}</span></div>
      <div class="chat__body" id="chat-body">
        ${msgs.length ? msgs.map(m => `<div class="bubble ${m.mine ? 'mine' : 'theirs'}"><small>${esc(m.author)}</small>${esc(m.text)}<time>${dt(m.ts, { day: 'numeric', month: 'short' })}</time></div>`).join('')
          : `<div class="empty" style="border:0;background:transparent"><span class="big">💌</span><h3>Пока тихо</h3><p class="small muted">Напишите первым — спросите про размер, цвет или просто поздравьте с зимой.</p></div>`}
      </div>
      <div class="chat__composer">
        <select id="chat-to" class="select" style="width:auto;flex:none">
          <option value="recipient">🎁 Подопечному</option><option value="santa">🎅 Своему Санте</option><option value="support">💙 Организатору</option></select>
        <input class="input" id="chat-text" data-key="chat-text" placeholder="Написать анонимное сообщение…" maxlength="1500">
        <button class="btn btn--primary btn--icon" data-act="send-message" title="Отправить">➤</button>
      </div></div>
    <div class="panel"><div class="panel__head"><div class="panel__title">🔒 Как это работает</div></div>
      <p class="small muted">Вы и ваш собеседник видите только подписи «Ваш Санта» / «Ваш подопечный». Настоящие имена не передаются в браузер участников.</p>
      <div class="divider"></div>
      <div class="small soft">💡 Идеи для первого сообщения:</div>
      <div class="mt8">${['«Привет! Есть аллергии или табу на подарки?»', '«Какой у тебя размер футболки?»', '«Ты больше любишь сюрпризы или конкретику?»', '«Уже придумал, что дарить 😉»'].map(t => `<button class="chip mt8" data-act="chat-hint" data-text="${esc(t)}">${esc(t)}</button>`).join('')}</div>
      <div class="divider"></div><p class="tiny muted">Канал «Организатору» — не анонимный: помощник видит имя и может ответить.</p>
    </div></div>`;
}

/* -------------------------------------------------------------- people */
function viewPeople() {
  const st = S.state, g = st.game;
  const list = participants(st);
  return `<div class="view-head"><div><h2>Участники <span class="gradient-text">👥</span></h2><p>${list.length} человек в игре · прогресс по этапам подготовки</p></div>
    ${tag(`${g.counts.filled}/${list.length} заполнили анкету`, 'brand')}</div>
    <div class="people-grid">${list.map(p => {
      const dots = ['profileFilled', 'viewedAssignment', 'giftSent', 'giftReceived'].map(k => `<i class="${p.status?.[k] ? 'on' : ''}"></i>`).join('');
      const hidden = g.settings.showAvatarsOnly && (!st.me || st.me.id !== p.id) && !st.admin;
      const isMe = st.me && st.me.id === p.id;
      const letter = (p.letter || '').trim();
      return `<div class="person person--card ${isMe ? 'person--me' : ''}" ${hidden ? '' : `data-act="open-anketa" data-id="${p.id}"`} title="${hidden ? '' : 'Открыть анкету'}">
        ${avatar(p)}<div style="min-width:0;flex:1"><b>${hidden ? '🎭 Секретный участник' : esc(p.name)}${isMe ? ' <span class="tiny muted">(вы)</span>' : ''}</b>
        <small>${hidden ? 'организатор скрыл имена' : 'в игре с ' + dtShort(p.joinedAt)}</small>
        ${!hidden && letter ? `<p class="person__letter">${esc(letter.length > 96 ? letter.slice(0, 96) + '…' : letter)}</p>` : ''}
        <div class="status-dots" title="Анкета / Подопечный / Отправлен / Получен">${dots}</div></div>
        ${hidden ? '' : '<span class="person__go">→</span>'}</div>`;
    }).join('')}</div>
    <div class="panel mt16"><div class="panel__head"><div class="panel__title">📊 Прогресс команды</div></div>
      ${STATUS_LABELS.map(([k, label]) => { const v = g.counts[k], pct = list.length ? Math.round(v / list.length * 100) : 0;
        return `<div class="row mt8"><span class="small" style="width:190px">${label}</span><div class="progress" style="flex:1"><i style="width:${pct}%"></i></div><b class="small" style="width:56px;text-align:right">${pct}%</b></div>`; }).join('')}</div>`;
}

/* --------------------------------------------------------------- polls */
function viewPolls() {
  const st = S.state, adm = st.admin, polls = st.game.polls;
  return `<div class="view-head"><div><h2>Опросы <span class="gradient-text">📊</span></h2><p>Выбираем дату, место и формат вручения вместе</p></div>
    ${adm ? `<button class="btn btn--primary btn--sm" data-act="poll-modal">＋ Новый опрос</button>` : ''}</div>
    ${polls.length ? polls.map(p => {
      const total = p.options.reduce((a, o) => a + o.votes, 0);
      return `<div class="panel poll"><div class="between"><div><div class="panel__title">${esc(p.question)}</div>
        <span class="tiny muted">${dtShort(p.ts)} · ${total} голосов · ${p.closed ? 'закрыт' : 'идёт'}</span></div>
        <div class="row">${p.closed ? tag('закрыт') : tag('активен', 'good')}${adm ? `<button class="btn btn--ghost btn--xs" data-act="poll-toggle" data-id="${p.id}">${p.closed ? 'Открыть' : 'Закрыть'}</button><button class="btn btn--danger btn--xs" data-act="poll-del" data-id="${p.id}">✕</button>` : ''}</div></div>
        ${p.options.map(o => { const pct = total ? Math.round(o.votes / total * 100) : 0;
          return `<div class="poll__option ${o.myVote ? 'mine' : ''}" data-act="vote" data-poll="${p.id}" data-opt="${o.id}" data-multi="${p.multiple ? 1 : 0}">
            <div class="fill" style="width:${pct}%"></div><span>${o.myVote ? '✅ ' : ''}${esc(o.text)}</span><b>${pct}% · ${o.votes}</b></div>`; }).join('')}
        ${p.multiple ? tag('можно выбрать несколько', 'brand') : ''}</div>`;
    }).join('') : empty('📊', 'Опросов пока нет', adm ? 'Создайте первый опрос — например, про дату вручения.' : 'Организатор ещё не создал ни одного опроса.')}`;
}

/* -------------------------------------------------------------- reveal */
function viewReveal() {
  const st = S.state, g = st.game, me = st.me, adm = st.admin;
  const r = g.settings.reveal;
  const list = participants(st);
  return `<div class="view-head"><div><h2>Раскрытие <span class="gradient-text">имён</span> 🎉</h2><p>Финал игры: угадайте своего Санту и узнайте, кто готовил для вас подарок.</p></div>
    ${tag(r.enabled ? 'имена раскрыты' : 'имена в секрете', r.enabled ? 'good' : 'warn')}</div>
  ${!me ? `<div class="panel"><h3>Панель организатора</h3><p class="small muted mt8">Управляйте раскрытием в разделе «Организатору → Настройки».</p></div>` : `
  ${r.enabled ? `<div class="reveal-card"><div class="reveal-card__glow"></div><div style="font-size:46px">🎅</div>
    <p class="small muted mt16">Вашим тайным Сантой был(а)</p>
    <div class="reveal-name">${esc(me.mySanta?.name || '?')} ${esc(me.mySanta?.avatar || '')}</div>
    ${me.guess !== null && me.guess !== undefined ? `<div class="mt16">${me.guessCorrect ? tag('🎯 Вы угадали!', 'good') : tag('Не угадали — но подарок всё равно от души', 'pink')}</div>` : ''}
    <p class="lead mt16">Спасибо за игру! Пусть каждый следующий декабрь будет таким же тёплым ❄️</p></div>`
    : `<div class="reveal-card"><div class="reveal-card__glow"></div><div style="font-size:54px;animation:float 3s infinite">🤫</div>
      <div class="reveal-name" style="font-size:28px">Имена пока в секрете</div>
      <p class="lead" style="max-width:480px;margin:0 auto">Организатор включит раскрытие после вручения. А пока можно сделать ставку — кто ваш Санта?</p></div>`}
  ${g.settings.guessesEnabled && !r.enabled ? `<div class="panel mt16"><div class="panel__head"><div class="panel__title">🎯 Угадай своего Санту</div>${me.guess ? tag('догадка записана', 'good') : ''}</div>
    <div class="row"><select class="select" id="guess-select" style="max-width:320px"><option value="">Выберите участника…</option>
      ${list.filter(p => p.id !== me.id).map(p => `<option value="${p.id}" ${me.guess === p.id ? 'selected' : ''}>${esc(p.avatar)} ${esc(p.name)}</option>`).join('')}</select>
      <button class="btn btn--primary" data-act="save-guess">Записать догадку</button></div>
    <p class="tiny muted mt12">Никто не увидит ваш выбор до раскрытия имён. Можно менять сколько угодно раз.</p></div>` : ''}`}
  ${r.enabled && r.all && g.revealedPairs?.length ? `<div class="panel mt16"><div class="panel__head"><div class="panel__title">🎁 Все пары игры</div>${tag(g.revealedPairs.length + ' пар', 'gold')}</div>
    <div class="grid grid--3">${g.revealedPairs.map(p => `<div class="person">${avatar({ avatar: p.santa.avatar })}<div><b>${esc(p.santa.name)}</b><small>→ ${esc(p.recipient.avatar)} ${esc(p.recipient.name)}</small></div></div>`).join('')}</div></div>` : ''}
  ${adm ? `<div class="panel mt16"><div class="panel__head"><div class="panel__title">👑 Управление раскрытием</div></div>
    <div class="row"><button class="btn ${r.enabled ? 'btn--danger' : 'btn--primary'}" data-act="toggle-reveal">${r.enabled ? 'Снова скрыть имена' : '🎉 Раскрыть имена'}</button>
      <button class="btn btn--glass" data-act="toggle-reveal-all">${r.all ? 'Скрыть все пары' : 'Показать все пары всем'}</button></div></div>` : ''}`;
}

/* ------------------------------------------------------------- notices */
function viewNotices() {
  const st = S.state, list = st.game.notices;
  return `<div class="view-head"><div><h2>Уведомления <span class="gradient-text">💌</span></h2><p>Сообщения и напоминания от организатора</p></div>
    ${st.me ? `<button class="btn btn--glass btn--sm" data-act="read-all">✓ Прочитать все</button>` : ''}</div>
    ${list.length ? list.map(n => `<div class="notice ${n.read === false || n.unread ? 'unread' : ''}" data-act="read-notice" data-id="${n.id}">
      <div style="font-size:22px">${n.read === false ? '💙' : '✉️'}</div>
      <div style="flex:1"><div class="between"><b>${esc(n.title)}</b><span class="tiny muted">${dt(n.ts)}</span></div>
        <p>${esc(n.text)}</p>${st.admin ? `<span class="tiny muted mt8">получили: ${n.targets?.length ?? n.readCount ?? '—'}</span>` : ''}</div></div>`).join('')
      : empty('💌', 'Пока нет сообщений', 'Организатор может отправить напоминание всей команде или отдельным участникам.')}`;
}

/* --------------------------------------------------------------- admin */
function viewAdmin() {
  const adm = S.state.admin;
  if (!adm) return empty('👑', 'Доступ только для организатора', 'Войдите по ссылке организатора.');
  const tabs = [
    ['overview', '📊 Обзор'], ['people', '👥 Участники'], ['draw', '🎲 Жеребьёвка'], ['questions', '📝 Анкета'],
    ['broadcast', '📣 Рассылки'], ['support', '💬 Вопросы'], ['history', '🕘 История'], ['settings', '⚙️ Настройки']
  ];
  let body = '';
  switch (S.adminTab) {
    case 'people': body = adminPeople(); break;
    case 'draw': body = adminDraw(); break;
    case 'questions': body = adminQuestions(); break;
    case 'broadcast': body = adminBroadcast(); break;
    case 'support': body = adminSupport(); break;
    case 'history': body = adminHistory(); break;
    case 'settings': body = adminSettings(); break;
    default: body = overviewPanel();
  }
  return `<div class="view-head"><div><h2>Панель <span class="gradient-text">организатора</span> 👑</h2>
    <p>${adm.role === 'owner' ? 'Вы — владелец игры' : 'Вы — со-организатор'} · полный набор premium-инструментов</p></div>
    <div class="row">${tag('до 3 организаторов', 'gold')}<button class="btn btn--glass btn--sm" data-act="export-json">⬇ JSON</button><button class="btn btn--glass btn--sm" data-act="export-csv">⬇ Пары CSV</button></div></div>
    <div class="tabs">${tabs.map(([k, l]) => `<button class="tab ${S.adminTab === k ? 'active' : ''}" data-act="admin-tab" data-tab="${k}">${l}</button>`).join('')}</div>
    ${body}`;
}
function overviewPanel() {
  const st = S.state, adm = st.admin, g = st.game, total = adm.stats.participants || 1;
  const unreadSupport = adm.support.filter(m => m.unread).length;
  return `<div class="kpi-grid">${STATUS_LABELS.map(([k, label], i) => {
    const v = adm.stats[k] || 0, pct = Math.round(v / total * 100);
    return `<div class="kpi">${ring(pct, i === 4 ? 'var(--gold)' : '')}<div><div class="kpi__num">${v}/${total}</div><div class="kpi__label">${label}<br><span style="color:var(--brand2)">${pct}%</span></div></div></div>`;
  }).join('')}</div>
  <div class="grid grid--2 mt16">
    <div class="panel"><div class="panel__head"><div class="panel__title">⚡ Быстрые действия</div></div>
      <div class="row"><button class="btn btn--primary btn--sm" data-act="draw" data-mode="full">🎲 Провести жеребьёвку</button>
        <button class="btn btn--glass btn--sm" data-act="invite-modal">🔗 Пригласить</button>
        <button class="btn btn--glass btn--sm" data-act="broadcast-modal">📣 Напомнить всем</button>
        <button class="btn btn--glass btn--sm" data-act="admin-tab" data-tab="questions">📝 Вопросы анкеты</button></div>
      <div class="divider"></div>
      <div class="between"><span class="small muted">Статус жеребьёвки</span>${g.drawn ? tag(`${adm.pairs.length} пар`, 'good') : tag('не проводилась', 'warn')}</div>
      <div class="between mt8"><span class="small muted">Исключений</span><b class="small">${g.settings.exclusionsCount}</b></div>
      <div class="between mt8"><span class="small muted">Организаторов</span><b class="small">${adm.organizers.length} / 3</b></div>
      <div class="between mt8"><span class="small muted">Вопросы организатору</span><b class="small">${unreadSupport ? tag(unreadSupport + ' новых', 'pink') : 'нет новых'}</b></div>
    </div>
    <div class="panel"><div class="panel__head"><div class="panel__title">🕘 Последние события</div>
      <button class="btn btn--ghost btn--xs" data-act="admin-tab" data-tab="history">Вся история →</button></div>
      <div class="timeline" style="max-height:250px">${adm.histories.slice(0, 8).map(h => `<div class="timeline__item"><div class="timeline__dot"></div>
        <div><b>${esc(h.actor)}</b> ${esc(h.text)} <time>${dt(h.ts)}</time></div></div>`).join('') || '<p class="small muted">Событий пока нет</p>'}</div>
    </div></div>
    <div class="panel mt16"><div class="panel__head"><div class="panel__title">🎁 Готовность команды</div>${tag(`${adm.stats.received}/${total} получили подарки`, 'gold')}</div>
      ${adm.participants.map(p => `<div class="row mt8"><span style="width:150px" class="small">${esc(p.avatar)} ${esc(p.name)}</span>
        <div class="progress" style="flex:1"><i style="width:${['profileFilled', 'viewedAssignment', 'giftSent', 'giftReceived'].filter(k => p.status[k]).length * 25}%"></i></div>
        <span class="tiny muted" style="width:90px;text-align:right">${['profileFilled', 'viewedAssignment', 'giftSent', 'giftReceived'].filter(k => p.status[k]).length}/4</span></div>`).join('')}</div>`;
}
function adminPeople() {
  const adm = S.state.admin;
  return `<div class="grid grid--2">
    <div class="panel"><div class="panel__head"><div class="panel__title">＋ Добавить участников</div></div>
      ${field('Имя', 'add-name', '', { ph: 'Например: Ольга' })}
      <div class="divider"></div><p class="small muted">Или вставьте список — по одному имени на строку (можно с почтой через ;):</p>
      <textarea class="textarea mt8" id="bulk-list" data-key="bulk-list" rows="5" placeholder="Ольга;olga@team&#10;Михаил&#10;Анна;anna@team"></textarea>
      <div class="row mt12"><button class="btn btn--primary btn--sm" data-act="add-person">＋ Добавить одного</button>
        <button class="btn btn--glass btn--sm" data-act="bulk-add">📥 Импортировать список</button></div>
      <p class="tiny muted mt12">Новички после жеребьёвки встраиваются в цепочку автоматически — остальные пары не трогаются.</p></div>
    <div class="panel"><div class="panel__head"><div class="panel__title">🔗 Персональные ссылки</div>
      <button class="btn btn--ghost btn--xs" data-act="copy-personal">📋 Скопировать все</button></div>
      <p class="small muted">Если человек потерял доступ, отправьте его личную ссылку — она восстановит сессию на любом устройстве.</p>
      <div class="timeline mt12" style="max-height:260px">${adm.participants.map(p => `<div class="timeline__item"><div class="timeline__dot"></div>
        <div style="flex:1"><b>${esc(p.avatar)} ${esc(p.name)}</b><time>${esc(p.email || 'без почты')}</time></div>
        <button class="btn btn--ghost btn--xs" data-act="copy-person" data-token="${esc(p.token)}">📋</button></div>`).join('')}</div></div></div>
  <div class="panel mt16"><div class="panel__head"><div class="panel__title">👥 Таблица участников (${adm.participants.length})</div>${tag('клик по ✕ удалит и пересоберёт пары', 'warn')}</div>
    <div class="table--scroll"><table class="table"><thead><tr><th>Участник</th><th>Анкета</th><th>Подопечный</th><th>Отправлен</th><th>Получен</th><th>Желаний</th><th>Действия</th></tr></thead><tbody>
      ${adm.participants.map(p => `<tr><td><div class="row" style="gap:8px">${avatar(p, 'avatar--sm')}<b>${esc(p.name)}</b></div>
        <span class="tiny muted">${esc(p.email || p.telegram || 'без контактов')}</span></td>
        ${['profileFilled', 'viewedAssignment', 'giftSent', 'giftReceived'].map(k => `<td><span class="pill ${p.status[k] ? 'pill--on' : ''}">${p.status[k] ? '✓' : '—'}</span></td>`).join('')}
        <td>${p.wishCount}</td><td><div class="row" style="gap:5px">
          <button class="btn btn--ghost btn--xs" data-act="person-message" data-id="${p.id}">💌</button>
          <button class="btn btn--ghost btn--xs" data-act="person-link" data-token="${esc(p.token)}">🔗</button>
          <button class="btn btn--danger btn--xs" data-act="person-del" data-id="${p.id}">✕</button></div></td></tr>`).join('')}
    </tbody></table></div></div>`;
}
function adminDraw() {
  const adm = S.state.admin, st = S.state;
  const opts = (selected) => `<option value="">— не назначен —</option>` + adm.participants.map(p => `<option value="${p.id}" ${selected === p.id ? 'selected' : ''}>${esc(p.avatar + ' ' + p.name)}</option>`).join('');
  const draws = st.game.draws;
  return `<div class="panel"><div class="panel__head"><div class="panel__title">🎲 Управление парами</div>${tag(adm.pairs.length + ' пар', adm.pairs.length ? 'good' : 'warn')}</div>
    <div class="row">
      <button class="btn btn--primary btn--sm" data-act="draw" data-mode="full">🎲 Провести жеребьёвку</button>
      <button class="btn btn--glass btn--sm" data-act="draw" data-mode="shuffle">🔄 Перемешать заново</button>
      <button class="btn btn--glass btn--sm" data-act="draw" data-mode="fill">🧩 Заполнить оставшиеся</button>
      <button class="btn btn--ghost btn--sm" data-act="draw" data-mode="clear">🧹 Очистить пары</button>
      <span class="spacer"></span>${tag('ручные пары сохраняются', 'gold')}</div>
    <p class="tiny muted mt12">Движок учитывает исключения, запрет взаимных пар и повторы прошлых лет. Ручные назначения закреплены замком.</p></div>
  <div class="panel mt16"><div class="panel__head"><div class="panel__title">🔗 Пары (ручное назначение)</div>${tag('видно только организатору', 'pink')}</div>
    ${adm.participants.length < 2 ? empty('👥', 'Мало участников', 'Добавьте хотя бы двух людей.') : `<div class="table--scroll"><table class="table"><thead><tr><th>Санта</th><th>→</th><th>Получатель</th><th>Статус</th></tr></thead><tbody>
      ${adm.participants.map(p => `<tr><td><div class="row" style="gap:8px">${avatar(p, 'avatar--sm')}<b>${esc(p.name)}</b></div></td><td>🎁 →</td>
        <td><select class="select-mini" data-change="assign" data-santa="${p.id}">${opts(adm.pairs.find(x => x.santaId === p.id)?.recipientId)}</select></td>
        <td>${adm.pairs.find(x => x.santaId === p.id)?.locked ? tag('🔒 вручную', 'gold') : adm.pairs.find(x => x.santaId === p.id) ? tag('авто', 'good') : tag('нет пары', 'warn')}</td></tr>`).join('')}
      </tbody></table></div>`}</div>
  <div class="grid grid--2 mt16">
    <div class="panel"><div class="panel__head"><div class="panel__title">🚫 Исключения</div>${tag(adm.exclusions.length + adm.pastCount, 'warn')}</div>
      <div class="row"><select class="select" id="excl-a" style="max-width:180px">${adm.participants.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select>
        <span>🤝</span><select class="select" id="excl-b" style="max-width:180px">${adm.participants.map((p, i) => `<option value="${p.id}" ${i === 1 ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
        <button class="btn btn--primary btn--sm" data-act="add-exclusion">＋</button></div>
      <div class="mt12">${adm.exclusions.length ? adm.exclusions.map(e => `<div class="between" style="padding:7px 0;border-bottom:1px dashed var(--line)"><span class="small">${esc(e.nameA)} ✋ ${esc(e.nameB)}</span>
        <button class="btn btn--danger btn--xs" data-act="del-exclusion" data-a="${e.a}" data-b="${e.b}">✕</button></div>`).join('') : '<p class="small muted">Исключений нет — например, добавьте супругов или пару из одного отдела.</p>'}</div>
      ${adm.pastCount ? tag(`+ ${adm.pastCount} скрытых исключений по прошлым годам`, 'gold') : ''}</div>
    <div class="panel"><div class="panel__head"><div class="panel__title">📜 Прошлые игры</div>${tag('пары не раскрываются', 'good')}</div>
      <p class="small muted">Отметьте прошлые жеребьёвки — добавим исключения, чтобы никто не дарил два года подряд одному человеку. Совпадение по именам.</p>
      <div class="mt12">${st.game.games.filter(x => x.draws > 0 && x.slug !== st.game.slug).length ? st.game.games.filter(x => x.draws > 0 && x.slug !== st.game.slug).map(x => `<label class="check"><input type="checkbox" data-past="${esc(x.slug)}" checked>${esc(x.title)} · ${x.draws} жеребьёвок</label>`).join('') : ''}
        ${draws.length ? `<div class="divider"></div><p class="tiny muted">Жеребьёвки этой игры: ${draws.map(d => dtShort(d.ts)).join(' · ')}</p>` : ''}</div>
      <button class="btn btn--glass btn--sm mt12" data-act="past-exclusions">✨ Добавить авто-исключения</button>
    </div></div>`;
}
function questionRow(q, i) {
  return `<div class="panel" data-qrow="${i}" data-qid="${esc(q.id || uid())}" style="margin-bottom:10px;padding:14px">
    <div class="grid grid--3">
      <div class="field" style="margin:0"><label>Вопрос</label><input class="input" data-f="title" value="${esc(q.title)}" placeholder="Что вас радует?"></div>
      <div class="field" style="margin:0"><label>Тип ответа</label><select class="select" data-f="type">${Object.entries(QUESTION_TYPES).map(([k, l]) => `<option value="${k}" ${q.type === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="field" style="margin:0"><label>Видимость</label><select class="select" data-f="visibility"><option value="santa" ${q.visibility !== 'all' ? 'selected' : ''}>Санте и организатору</option><option value="all" ${q.visibility === 'all' ? 'selected' : ''}>Всем участникам</option></select></div>
    </div>
    <div class="grid grid--2 mt8">
      <div class="field" style="margin:0"><label>Варианты (через запятую)</label><input class="input" data-f="options" value="${esc((q.options || []).join(', '))}" placeholder="Шоколад, Мармелад, Печенье"></div>
      <div class="field" style="margin:0"><label>Подсказка</label><input class="input" data-f="placeholder" value="${esc(q.placeholder || '')}" placeholder="Необязательно"></div></div>
    <div class="row mt8"><label class="check"><input type="checkbox" data-f="required" ${q.required ? 'checked' : ''}> обязательный</label>
      <span class="spacer"></span><button class="btn btn--danger btn--xs" data-act="q-remove" data-i="${i}">✕ Удалить</button></div></div>`;
}
function adminQuestions() {
  const qs = S.state.game.settings.questions;
  return `<div class="panel"><div class="panel__head"><div class="panel__title">📝 Конструктор анкеты</div>${tag(`${qs.length} / 10 вопросов`, 'brand')}</div>
    <p class="small muted">Свои вопросы помогают подобрать подарки точнее. Типы: текст, число, да/нет, один или несколько вариантов. Участник видит, кому достанется ответ.</p>
    <div class="mt16" id="q-rows">${qs.map((q, i) => questionRow(q, i)).join('')}</div>
    <div class="row"><button class="btn btn--glass btn--sm" data-act="q-add">＋ Добавить вопрос</button><span class="spacer"></span>
      <button class="btn btn--primary" data-act="q-save">💾 Сохранить анкету</button></div></div>
  <div class="panel mt16"><div class="panel__head"><div class="panel__title">👀 Предпросмотр</div>${tag('как видят участники', 'good')}</div>
    <div class="grid grid--2">${qs.map(q => `<div class="field"><label>${esc(q.title)}</label>${questionInput(q, '')}
      <span class="hint">${q.visibility === 'all' ? '👥 виден всем' : '🎅 виден Санте'}</span></div>`).join('')}</div></div>`;
}
function adminBroadcast() {
  const adm = S.state.admin, st = S.state;
  const filters = [['all', 'Все'], ['noProfile', 'Не заполнили анкету'], ['notViewed', 'Не открыли подопечного'], ['notSent', 'Не отправили подарок'], ['notReceived', 'Не получили подарок'], ['selected', 'Выбранные вручную']];
  return `<div class="grid grid--2">
    <div class="panel"><div class="panel__head"><div class="panel__title">📣 Новая рассылка</div>${tag('без почты и внешних сервисов', 'good')}</div>
      ${field('Заголовок', 'bc-title', 'Напоминание от организатора')}
      <div class="field"><label>Кому</label><div class="segmented">${filters.map(([k, l]) => `<button class="${S.broadcastFilter === k ? 'active' : ''}" data-act="bc-filter" data-f="${k}">${l}</button>`).join('')}</div></div>
      <div class="field"><label>Текст сообщения</label><textarea class="textarea" id="bc-text" data-key="bc-text" rows="5" maxlength="2000" placeholder="Коллеги, не забудьте заполнить вишлист до 20 декабря 🎄"></textarea></div>
      <button class="btn btn--primary btn--block" data-act="send-broadcast">📨 Отправить</button>
      <p class="tiny muted mt12">Уведомление появится у адресатов в разделе «Уведомления» и на колокольчике. Для почты используйте экспорт контактов ниже.</p></div>
    <div class="panel"><div class="panel__head"><div class="panel__title">🎯 Получатели</div>${tag(adm.participants.length + ' чел.', 'brand')}</div>
      <div class="timeline" style="max-height:330px">${adm.participants.map(p => {
        const f = S.broadcastFilter;
        const match = f === 'all' || (f === 'noProfile' && !p.status.profileFilled) || (f === 'notViewed' && !p.status.viewedAssignment) || (f === 'notSent' && !p.status.giftSent) || (f === 'notReceived' && !p.status.giftReceived) || f === 'selected';
        return `<label class="check" style="opacity:${match ? 1 : .4}"><input type="checkbox" data-target="${p.id}" ${f === 'selected' ? '' : 'checked disabled'}>
          ${esc(p.avatar)} ${esc(p.name)} <span class="tiny muted">${p.email || ''}</span></label>`;
      }).join('')}</div>
      <div class="divider"></div><button class="btn btn--ghost btn--sm" data-act="copy-emails">📋 Скопировать почты</button></div></div>
  <div class="panel mt16"><div class="panel__head"><div class="panel__title">🕘 История рассылок</div>${tag(st.game.notices.length, 'gold')}</div>
    ${st.game.notices.length ? st.game.notices.slice(0, 8).map(n => `<div class="notice"><div style="font-size:20px">📨</div><div><b>${esc(n.title)}</b>
      <p>${esc(n.text)}</p><span class="tiny muted">${dt(n.ts)} · получателей: ${n.targets?.length ?? n.readCount ?? 0} · прочитали: ${n.readCount ?? '—'}</span></div></div>`).join('') : '<p class="small muted">Рассылок ещё не было</p>'}</div>`;
}
function adminSupport() {
  const adm = S.state.admin;
  const byPerson = {};
  for (const m of adm.support) { const k = m.from === 'admin' ? m.to : m.from; (byPerson[k] = byPerson[k] || []).push(m); }
  const keys = Object.keys(byPerson);
  return `<div class="grid grid--2"><div class="panel"><div class="panel__head"><div class="panel__title">💬 Вопросы организатору</div>${tag(keys.length + ' диалогов', 'brand')}</div>
    ${keys.length ? keys.map(k => {
      const p = adm.participants.find(x => x.id === k); const msgs = byPerson[k];
      const unread = msgs.some(m => m.unread);
      return `<div class="notice ${unread ? 'unread' : ''}" data-act="support-open" data-id="${k}" style="cursor:pointer">
        ${avatar(p || { avatar: '❔' })}<div style="flex:1"><b>${esc(p?.name || 'Участник')} ${unread ? tag('новое', 'pink') : ''}</b>
        <p>${esc(msgs[msgs.length - 1].text.slice(0, 90))}</p><span class="tiny muted">${dt(msgs[msgs.length - 1].ts)} · ${msgs.length} сообщений</span></div></div>`;
    }).join('') : empty('💬', 'Вопросов нет', 'Участники могут написать в чате, выбрав «Организатору».')}
    ${keys.length ? `<button class="btn btn--ghost btn--sm mt8" data-act="support-read-all">✓ Отметить прочитанным</button>` : ''}</div>
    <div class="panel"><div class="panel__head"><div class="panel__title">🔒 Приватность</div></div>
      <p class="small muted">Организатор видит <b>только</b> сообщения из канала поддержки. Переписка «Санта ↔ получатель» остаётся приватной: сервер не отдаёт её contents никому, кроме пары.</p>
      <div class="divider"></div><p class="tiny muted">Это осознанно строже, чем у большинства онлайн-сервисов: даже администратор сервера не может подсмотреть анонимный чат через интерфейс.</p></div></div>`;
}
function adminHistory() {
  const adm = S.state.admin;
  const filters = [['all', 'Все'], ['participant', 'Участники'], ['game', 'Игра']];
  const list = adm.histories.filter(h => S.historyFilter === 'all' || h.category === S.historyFilter);
  return `<div class="panel"><div class="panel__head"><div class="panel__title">🕘 Полная история игры</div>
    <div class="row"><div class="segmented">${filters.map(([k, l]) => `<button class="${S.historyFilter === k ? 'active' : ''}" data-act="history-filter" data-f="${k}">${l}</button>`).join('')}</div>
      ${tag(list.length + ' событий', 'brand')}</div></div>
    <div class="timeline">${list.length ? list.map(h => `<div class="timeline__item"><div class="timeline__dot" style="background:${h.category === 'participant' ? 'var(--accent)' : 'var(--brand)'}"></div>
      <div><b>${esc(h.actor)}</b> ${esc(h.text)} ${h.target && !['participant'].includes(h.category) ? '' : ''}<time>${dt(h.ts, { year: 'numeric' })} · ${esc(h.type)}</time></div></div>`).join('')
      : '<p class="small muted">Событий нет</p>'}</div></div>
  <div class="panel mt16"><div class="panel__head"><div class="panel__title">⬇ Экспорт данных</div></div>
    <div class="row"><button class="btn btn--glass btn--sm" data-act="export-json">Полный JSON игры</button>
      <button class="btn btn--glass btn--sm" data-act="export-csv">Пары в CSV</button>
      <button class="btn btn--ghost btn--sm" data-act="copy-emails">Почты участников</button></div></div>`;
}
function adminSettings() {
  const st = S.state, g = st.game, adm = st.admin;
  const s = g.settings;
  return `<div class="grid grid--2">
    <div class="panel"><div class="panel__head"><div class="panel__title">⚙️ Основное</div></div>
      ${field('Название игры', 'set-title', g.title)}${field('Описание', 'set-desc', g.description, { textarea: true, rows: 2 })}
      ${field('Свой адрес игры', 'set-slug', g.slug, { hint: `Адрес: ${location.origin}/#/g/${esc(g.slug)} · поддомен настраивается на вашем reverse-proxy` })}
      <div class="grid grid--2">${field('Бюджет, ₽', 'set-budget', String(s.budget), { type: 'number', min: '0' })}${field('Дата вручения', 'set-date', s.eventDate, { type: 'date' })}</div>
      <div class="grid grid--2">${field('Время', 'set-time', s.eventTime, { type: 'time' })}${field('Место', 'set-place', s.place)}</div>
      ${field('Правила игры', 'set-rules', s.rules, { textarea: true, rows: 3 })}
      <button class="btn btn--primary" data-act="save-settings">💾 Сохранить</button></div>
    <div>
      <div class="panel"><div class="panel__head"><div class="panel__title">🎨 Оформление</div>${tag('все темы включены', 'gold')}</div>
        ${themeGrid(g.theme)}<div class="row mt12"><button class="btn btn--glass btn--sm" data-act="toggle-mode">${document.body.dataset.mode === 'day' ? '🌙 Ночной режим' : '☀️ Дневной режим'}</button></div></div>
      <div class="panel mt16"><div class="panel__head"><div class="panel__title">🔧 Правила и приватность</div></div>
        ${sw('set-wishlist', 'Вишлисты', 'Карточки желаний и бронирование', s.allowWishlist)}
        ${sw('set-chat', 'Анонимный чат', 'Сообщения Санте и подопечному', s.allowChat)}
        ${sw('set-nomutual', 'Без взаимных пар', 'А не дарит Б, если Б дарит А', s.noMutual)}
        ${sw('set-avoidpast', 'Учитывать прошлые игры', 'Не повторять пары прошлых лет', s.avoidPast)}
        ${sw('set-guesses', 'Угадай своего Санту', 'Мини-игра до раскрытия имён', s.guessesEnabled)}
        ${sw('set-avatars', 'Только аватары', 'Скрыть имена в списке участников', s.showAvatarsOnly)}
        <button class="btn btn--glass btn--sm mt12 btn--block" data-act="save-switches">💾 Сохранить переключатели</button></div>
    </div></div>
  <div class="grid grid--2 mt16">
    <div class="panel"><div class="panel__head"><div class="panel__title">👑 Со-организаторы</div>${tag(`${adm.organizers.length} / 3`, 'brand')}</div>
      ${adm.organizers.map((o, i) => `<div class="between" style="padding:8px 0;border-bottom:1px dashed var(--line)">
        <span class="small">${i === 0 ? '👑' : '🤝'} <b>${esc(o.name)}</b> <span class="tiny muted">${o.role === 'owner' ? 'владелец' : 'помощник'}</span></span>
        <div class="row" style="gap:5px">${o.token ? `<button class="btn btn--ghost btn--xs" data-act="copy-organizer" data-token="${esc(o.token)}">🔗 Ссылка</button>` : ''}
        ${o.role !== 'owner' && adm.role === 'owner' ? `<button class="btn btn--ghost btn--xs" data-act="organizer-transfer" data-token="${esc(o.token)}">Передать игру</button><button class="btn btn--danger btn--xs" data-act="organizer-remove" data-token="${esc(o.token)}">✕</button>` : ''}
        ${o.role === 'owner' && adm.role === 'organizer' ? '' : ''}</div></div>`).join('')}
      ${adm.organizers.length < 3 ? `<div class="row mt12"><input class="input" id="org-name" placeholder="Имя помощника" style="flex:1"><button class="btn btn--primary btn--sm" data-act="organizer-add">＋ Добавить</button></div>` : '<p class="tiny muted mt12">Достигнут лимит: 3 организатора на игру</p>'}
      ${adm.role === 'organizer' ? `<button class="btn btn--ghost btn--sm mt12" data-act="organizer-remove-self">Удалить себя из организаторов</button>` : ''}
      <p class="tiny muted mt12">Ссылка помощника даёт доступ ко всем premium-инструментам, но не к удалению игры.</p></div>
    <div class="panel"><div class="panel__head"><div class="panel__title">🎉 Раскрытие имён</div>${tag(s.reveal.enabled ? 'включено' : 'выключено', s.reveal.enabled ? 'good' : 'warn')}</div>
      ${sw('set-reveal', 'Раскрыть своего Санту', 'Каждый узнает, кто ему дарил', s.reveal.enabled)}
      ${sw('set-reveal-all', 'Показать все пары', 'Вся таблица пар станет публичной', s.reveal.all)}
      <button class="btn btn--glass btn--sm mt12 btn--block" data-act="save-reveal">💾 Сохранить</button>
      <div class="divider"></div><div class="panel__title">🧹 Опасная зона</div>
      <div class="row mt12"><button class="btn btn--ghost btn--sm" data-act="reset-draw">Сбросить жеребьёвку</button>
        <button class="btn btn--ghost btn--sm" data-act="reset-messages">Очистить сообщения</button>
        ${adm.role === 'owner' ? `<button class="btn btn--danger btn--sm" data-act="delete-game">Удалить игру</button>` : ''}</div></div></div>`;
}

/* --------------------------------------------------------------- render */
function miniProfile() {
  const st = S.state; if (!st || !st.me) return;
  const me = st.me, g = st.game, dl = me.delivery || {};
  const existing = document.getElementById('mini-profile');
  if (existing) { existing.remove(); return; }
  const unread = me.unread.chat + me.unread.notices;
  const el = document.createElement('div');
  el.id = 'mini-profile';
  el.className = 'mini-profile';
  el.innerHTML = `<div class="mini-profile__head">${avatar(me, 'avatar--md')}
      <div style="min-width:0"><b>${esc(me.name)}</b><small>${esc(g.title)}</small></div>
      <button class="icon-btn" data-act="mini-close" aria-label="Закрыть">✕</button></div>
    <div class="mini-profile__letter">${me.letter ? esc(me.letter.slice(0, 140)) + (me.letter.length > 140 ? '…' : '') : '<span class="muted">Письмо Санте пока пустое — расскажите о себе</span>'}</div>
    <div class="mini-profile__dl">${(dl.pvz || dl.address) ? '📦 ' + esc([dl.city, dl.pvz, dl.address].filter(Boolean).join(' · ')) : '<span class="muted">📦 Пункт выдачи не указан</span>'}</div>
    <div class="mini-profile__actions">
      <button class="btn btn--glass btn--sm" data-act="view" data-view="profile">📝 Анкета</button>
      <button class="btn btn--glass btn--sm" data-act="view" data-view="wish">🛍 Вишлист</button>
      <button class="btn btn--glass btn--sm" data-act="view" data-view="chat">💬 Чат${unread ? ' · ' + unread : ''}</button>
    </div>
    ${me.lobby ? `<div class="mini-profile__nick">Анонимно в комнате вы — <b>${esc(me.lobby.myNick)}</b></div>` : ''}`;
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add('is-open'));
  setTimeout(() => {
    document.addEventListener('click', function close(e) {
      if (!el.contains(e.target) && !e.target.closest('[data-act="mini-profile"]')) { el.remove(); document.removeEventListener('click', close); }
    });
  }, 60);
}

function observeReveals() {
  const els = $$('.reveal');
  if (!els.length) return;
  if (!('IntersectionObserver' in window)) { els.forEach(e => e.classList.add('is-in')); return; }
  const io = new IntersectionObserver((entries) => {
    entries.forEach(en => { if (en.isIntersecting) { en.target.classList.add('is-in'); io.unobserve(en.target); } });
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.06 });
  els.forEach((el, i) => { el.style.transitionDelay = Math.min(i * 45, 400) + 'ms'; io.observe(el); });
}

function render() {
  let html = '';
  if (S.route === 'landing') html = topbar() + landingView();
  else if (S.route === 'randomizer') html = topbar() + randomizerView();
  else html = gameView();
  app().innerHTML = html;
  observeReveals();
  if (S.route === 'landing') initHeroSnow();
  if (S.view === 'chat') {
    const b = document.getElementById('chat-body'); if (b) b.scrollTop = b.scrollHeight;
  }
}

/* --------------------------------------------------------------- actions */
const ACT = {
  'nav': el => { S.view = 'home'; go(el.dataset.to); },
  'pick-landing-theme': el => {
    const theme = el.dataset.theme;
    applyTheme(theme, document.body.dataset.mode);
    $$('.world').forEach(x => x.classList.toggle('world--active', x.dataset.theme === theme));
    sparkles(el, 14); sound();
    toast(`Тема «${THEME_INFO[theme]?.[1] || theme}» включена ✨`);
  },
  'open-game': el => go('g/' + el.dataset.slug),
  'view': el => { S.view = el.dataset.view; render(); },
  'admin-tab': el => { S.adminTab = el.dataset.tab; S.view = 'admin'; render(); },
  'wish-tab': el => { S.wishTab = el.dataset.tab; render(); },
  'bc-filter': el => { S.broadcastFilter = el.dataset.f; render(); },
  'history-filter': el => { S.historyFilter = el.dataset.f; render(); },
  'close-modal': closeModal,
  'modal-backdrop': (el, e) => { if (e.target === el) closeModal(); },
  'theme-modal': () => {
    modal('🎨 Оформление', `<p class="small muted">Все темы доступны сразу — без Premium. Частицы на фоне меняются вместе с темой.</p>
      <div class="mt16">${themeGrid(document.body.dataset.theme)}</div>
      <div class="row mt16"><button class="btn btn--glass btn--sm" data-act="toggle-mode">${document.body.dataset.mode === 'day' ? '🌙 Ночь' : '☀️ День'}</button>
        <span class="small muted">Дневной режим работает с любой темой</span></div>`, '', { wide: true });
  },
  'pick-theme': async el => {
    const theme = el.dataset.theme; applyTheme(theme, document.body.dataset.mode);
    $$('.theme-swatch').forEach(x => x.classList.toggle('active', x.dataset.theme === theme));
    if (S.route === 'game' && S.state?.admin) {
      try { await api(`/api/games/${encodeURIComponent(S.slug)}/settings`, { method: 'POST', body: { theme } }); toast('Тема сохранена для всей игры'); } catch (_) {}
    }
  },
  'toggle-mode': () => {
    const mode = document.body.dataset.mode === 'day' ? 'night' : 'day';
    applyTheme(document.body.dataset.theme, mode);
    // сохраняем режим для всей игры только если у нас есть права организатора
    if (S.route === 'game' && S.state?.admin) {
      api(`/api/games/${encodeURIComponent(S.slug)}/settings`, { method: 'POST', body: { themeMode: mode } }).catch(() => {});
    }
    render();
  },
  'toggle-sound': () => { S.sound = !S.sound; localStorage.setItem('ss_sound', S.sound ? 'on' : 'off'); if (S.sound) sound('pop'); render(); },
  'leave': () => confirmModal('Выйти из игры?', 'Токены доступа будут удалены с этого устройства. Вы сможете вернуться по своей персональной ссылке.', 'leave-yes'),
  'leave-yes': () => { delete S.tokens[S.slug]; saveTokens(); S.state = null; closeModal(); go(''); },

  /* --- создание / вход --- */
  'create-game': () => openCreateGame(),
  'do-create': async () => {
    const title = val('cg-title'); if (!title) return toast('Введите название', 'err');
    const body = {
      title, slug: val('cg-slug'), theme: document.querySelector('#cg-themes .theme-swatch.active')?.dataset.theme || 'ozon',
      budget: cleanNum(val('cg-budget')), eventDate: val('cg-date'), eventTime: val('cg-time'),
      place: val('cg-place'), description: val('cg-desc'),
      allowWishlist: chk('cg-wish'), allowChat: chk('cg-chat'), noMutual: chk('cg-nomutual'),
      avoidPast: chk('cg-avoid'), guessesEnabled: chk('cg-guess')
    };
    try {
      const r = await api('/api/games', { method: 'POST', body, slug: '__new__' });
      T(r.slug).admin = r.adminToken; saveTokens();
      S.slug = r.slug; S.route = 'game'; S.view = 'admin'; S.adminTab = 'draw';
      closeModal(); confetti(110); toast('Игра создана! Вы — организатор 👑');
      location.hash = '#/g/' + r.slug; await loadState(); render(); openInvite(true);
    } catch (_) {}
  },
  'pick-avatar': el => { $$('#avatars .chip').forEach(x => x.classList.remove('active')); el.classList.add('active'); },
  'pick-profile-avatar': el => {
    $$('[data-act="pick-profile-avatar"]').forEach(x => x.classList.remove('active')); el.classList.add('active');
    S._avatar = el.dataset.emoji;
  },
  'join': async () => {
    const name = val('join-name'); if (!name) return toast('Введите имя', 'err');
    const emoji = document.querySelector('#avatars .chip.active')?.dataset.emoji || '🎄';
    try {
      const r = await api(`/api/games/${encodeURIComponent(S.slug)}/join`, {
        method: 'POST', body: { name, email: val('join-email'), telegram: val('join-tg'), avatar: emoji }
      });
      T(S.slug).participant = r.token; saveTokens(); await loadState(); render();
      confetti(80); toast(`С возвращением, ${r.name}! 🎄`);
    } catch (_) {}
  },
  'restore-token': async () => {
    let t = val('join-token');
    const m = t.match(/[?&](?:u|admin)=([^&#\s]+)/); if (m) t = decodeURIComponent(m[1]);
    if (!t) return toast('Вставьте ссылку или ключ', 'err');
    const key = /admin=/.test(val('join-token')) || t.length > 30 && !S.state.me ? 'admin' : 'participant';
    // пробуем оба варианта: сервер сам определит роль
    T(S.slug)[key] = t; saveTokens();
    let s = await api(`/api/games/${encodeURIComponent(S.slug)}`);
    if (!s.admin && !s.me) { T(S.slug)[key === 'admin' ? 'participant' : 'admin'] = t; saveTokens(); s = await api(`/api/games/${encodeURIComponent(S.slug)}`); }
    if (!s.admin && !s.me) { S.tokens[S.slug] = { admin: '', participant: '' }; saveTokens(); return toast('Ключ не подошёл', 'err'); }
    S.state = s; startStream(); render(); toast('Доступ восстановлен ✨');
  },
  'demo-login': async el => {
    const btn = el && el.closest ? el.closest('button') : null;
    const label = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.textContent = '⏳ Открываю демо…'; }
    const note = toast('Загружаю демо…', 'ok', 0);
    try {
      const d = await fetchDemo();
      if (note) note.remove();
      modal('🪄 Демо-доступ', `<p class="small muted">Готовая игра «${esc(d.slug)}» с шестью участниками, проведённой жеребьёвкой, вишлистами, опросом и анонимным чатом. Выберите, кем зайти — можно переключаться сколько угодно.</p>
        <div class="mt16"><div class="panel__title">👑 Организатор</div>
        <button class="btn btn--primary btn--block mt8" data-act="demo-as" data-kind="admin" data-token="${esc(d.adminToken)}">Войти как организатор (все premium-функции)</button></div>
        <div class="mt16"><div class="panel__title">👥 Участники</div><div class="row mt8">${d.users.map(u => `<button class="chip" data-act="demo-as" data-kind="user" data-token="${esc(u.token)}">${esc(u.avatar)} ${esc(u.name)}</button>`).join('')}</div></div>`,
        '', { wide: false });
    } catch (e) {
      if (note) note.remove();
      toast(e && e.name === 'AbortError'
        ? 'Free-сервер Render просыпается до минуты. Нажмите ещё раз — второй раз откроется мгновенно'
        : 'Не удалось загрузить демо: ' + (e && e.message ? e.message : 'ошибка сети'), 'err');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = label; }
    }
  },
  'demo-as': async el => {
    const d = await fetchDemo();
    S.slug = d.slug;
    T(d.slug)[el.dataset.kind === 'admin' ? 'admin' : 'participant'] = el.dataset.token;
    saveTokens(); closeModal(); S.view = el.dataset.kind === 'admin' ? 'admin' : 'home';
    S.adminTab = 'overview'; S.route = 'game';
    location.hash = '#/g/' + d.slug; await loadState(); render();
    confetti(70); toast('Добро пожаловать в демо ✨');
  },
  'invite-modal': () => openInvite(false),
  'copy-invite': el => copy(`${location.origin}/#/g/${S.slug}`, el),
  'copy-organizer': el => copy(`${location.origin}/#/g/${S.slug}?admin=${encodeURIComponent(el.dataset.token)}`, el),
  'copy-person': el => copy(`${location.origin}/#/g/${S.slug}?u=${encodeURIComponent(el.dataset.token)}`, el),
  'copy-personal': () => copy(S.state.admin.participants.map(p => `${p.name}: ${location.origin}/#/g/${S.slug}?u=${encodeURIComponent(p.token)}`).join('\n')),
  'person-link': el => copy(`${location.origin}/#/g/${S.slug}?u=${encodeURIComponent(el.dataset.token)}`, el),
  'notices-modal': () => {
    const list = S.state?.game.notices || [];
    modal('💌 Уведомления', list.length ? list.map(n => `<div class="notice ${n.read === false ? 'unread' : ''}"><div style="font-size:20px">💙</div>
      <div><b>${esc(n.title)}</b><p>${esc(n.text)}</p><span class="tiny muted">${dt(n.ts)}</span></div></div>`).join('') : '<p class="small muted">Пока нет новых сообщений.</p>',
      `<button class="btn btn--glass" data-act="close-modal">Закрыть</button>${S.state?.me ? '<button class="btn btn--primary" data-act="read-all">Прочитать все</button>' : ''}`);
  },
  'read-all': async () => { try { await api(`/api/games/${encodeURIComponent(S.slug)}/me/read`, { method: 'POST', body: { scope: 'all' } }); closeModal(); await refresh(); toast('Отмечено прочитанным'); } catch (_) {} },
  'read-notice': async el => { if (S.state.me) { await api(`/api/games/${encodeURIComponent(S.slug)}/me/read`, { method: 'POST', body: { id: el.dataset.id } }).catch(() => {}); el.classList.remove('unread'); } },

  /* --- участник --- */
  'peek': () => {
    const me = S.state.me; S.peeked[`${S.slug}:${me.id}`] = true; localStorage.setItem('ss_peeked', JSON.stringify(S.peeked));
    api(`/api/games/${encodeURIComponent(S.slug)}/me/status`, { method: 'POST', body: { viewedAssignment: true, changed: 'viewedAssignment' } }).catch(() => {});
    render(); confetti(160); setTimeout(() => sparkles($('#recipient-card')), 250);
  },
  'peek-hide': () => { const me = S.state.me; delete S.peeked[`${S.slug}:${me.id}`]; localStorage.setItem('ss_peeked', JSON.stringify(S.peeked)); render(); },
  'toggle-multi': el => el.classList.toggle('active'),
  'save-profile': async () => {
    const body = {
      name: val('prof-name'), email: val('prof-email'), telegram: val('prof-tg'),
      letter: val('prof-letter'), answers: collectAnswers(),
      delivery: { city: val('prof-city'), pvz: val('prof-pvz'), address: val('prof-address'), note: val('prof-dl-note') }
    };
    if (S._avatar) body.avatar = S._avatar;
    try { await api(`/api/games/${encodeURIComponent(S.slug)}/me/profile`, { method: 'POST', body }); toast('Анкета сохранена ✨'); sound('pop'); await refresh(); } catch (_) {}
  },
  'pick-gift': el => {
    const t = $('#wish-title'), p = $('#wish-price'), n = $('#wish-note');
    if (t) { t.value = el.dataset.title; t.focus(); }
    if (p) p.value = el.dataset.price;
    if (n && !n.value) n.value = el.title || '';
    S._giftId = el.dataset.id;
    $$('.gift-idea').forEach(x => x.classList.toggle('gift-idea--active', x === el));
    sparkles(el, 8); toast('Подставлено в форму ✨');
  },
  'wish-add': async () => {
    const title = val('wish-title'); if (!title) return toast('Введите название', 'err');
    const giftId = S._giftId && GIFT_CATALOG.some(g => g[0] === S._giftId) ? S._giftId : '';
    try { await api(`/api/games/${encodeURIComponent(S.slug)}/me/wishes`, { method: 'POST', body: {
      title, price: cleanNum(val('wish-price')), link: val('wish-link'), note: val('wish-note'), priority: val('wish-priority'),
      giftId, image: giftId ? `/img/gifts/${giftId}.webp` : '' } });
      S._giftId = ''; toast('Желание добавлено 🎁'); await refresh(); } catch (_) {}
  },
  'wish-edit': el => {
    const w = S.state.me.wishes.find(x => x.id === el.dataset.id); if (!w) return;
    modal('✎ Редактировать желание', `${field('Название', 'ew-title', w.title)}${field('Цена, ₽', 'ew-price', String(w.price || ''), { type: 'number' })}${field('Ссылка', 'ew-link', w.link)}${field('Комментарий', 'ew-note', w.note)}`,
      `<button class="btn btn--glass" data-act="close-modal">Отмена</button><button class="btn btn--primary" data-act="wish-save" data-id="${w.id}">Сохранить</button>`);
  },
  'wish-save': async el => {
    try { await api(`/api/games/${encodeURIComponent(S.slug)}/me/wishes/${el.dataset.id}`, { method: 'PATCH', body: {
      title: val('ew-title'), price: cleanNum(val('ew-price')), link: val('ew-link'), note: val('ew-note') } });
      closeModal(); toast('Обновлено'); await refresh(); } catch (_) {}
  },
  'wish-del': el => confirmModal('Удалить желание?', 'Карточка исчезнет из вашего вишлиста.', 'wish-del-yes', { id: el.dataset.id }),
  'wish-del-yes': async el => { try { await api(`/api/games/${encodeURIComponent(S.slug)}/me/wishes/${el.dataset.id}`, { method: 'DELETE' }); closeModal(); await refresh(); } catch (_) {} },
  'reserve': async el => {
    try { await api(`/api/games/${encodeURIComponent(S.slug)}/me/reserve`, { method: 'POST', body: { id: el.dataset.id, reserve: el.dataset.reserve === '1' } });
      toast(el.dataset.reserve === '1' ? 'Подарок забронирован 🎁' : 'Бронь снята'); sound('pop'); await refresh(); } catch (_) {}
  },
  'send-message': async () => {
    const text = val('chat-text'); if (!text) return;
    try { await api(`/api/games/${encodeURIComponent(S.slug)}/me/message`, { method: 'POST', body: { text, to: val('chat-to') } });
      await refresh(); sound('pop'); } catch (_) {}
  },
  'chat-tab': el => { S.chatTab = el.dataset.tab; render(); },
  'mini-profile': () => miniProfile(),
  'hero-sweep': () => document.getElementById('hero-stack')?.click(),
  'mini-close': () => { const el = document.getElementById('mini-profile'); if (el) el.remove(); },
  'open-anketa': el => {
    const st = S.state; if (!st) return;
    const id = el.dataset.id;
    const list = participants(st);
    const p = list.find(x => x.id === id); if (!p) return;
    const isMe = st.me && st.me.id === id;
    const qs = st.game.settings.questions || [];
    const ans = p.answers || {};
    const dl = p.delivery || {};
    const isSantaOfThem = st.me && st.me.recipient && st.me.recipient.id === id;
    const rows = qs.filter(q => ans[q.id] !== undefined && ans[q.id] !== '').map(q => {
      const v = ans[q.id];
      return `<div class="anketa__row"><span>${esc(q.title)}</span><b>${esc(Array.isArray(v) ? v.join(', ') : v === true ? 'Да' : v === false ? 'Нет' : v)}</b></div>`;
    }).join('');
    const dlBlock = (dl.pvz || dl.address) ? `<div class="anketa__dl">📦 ${esc(dl.city || '')} ${dl.pvz ? '· ' + esc(dl.pvz) : ''}${dl.address ? ' · ' + esc(dl.address) : ''}</div>` : '';
    modal(`${esc(p.avatar)} ${esc(p.name)}`,
      `<div class="anketa">
        ${p.letter ? `<div class="anketa__letter"><span class="tiny muted">✉️ Письмо Санте</span><p>${esc(p.letter)}</p></div>` : '<p class="small muted">Письмо Санте пока не написано.</p>'}
        ${rows ? `<div class="anketa__qs">${rows}</div>` : ''}
        ${isSantaOfThem || (st.admin) ? dlBlock : ''}
        ${isMe ? '<p class="tiny muted mt12">Это ваша анкета — изменить её можно в разделе «Моя анкета».</p>' : ''}
      </div>`,
      `<button class="btn btn--glass" data-act="close-modal">Закрыть</button>
       ${!isMe ? `<button class="btn btn--primary" data-act="anketa-chat" data-id="${id}">💬 Написать анонимно</button>` : ''}`);
  },
  'anketa-chat': el => {
    S._chatTo = el.dataset.id; closeModal();
    S.view = 'chat'; S.chatTab = 'pair'; render();
    toast('Напишите сообщение — имя скроется автоматически');
  },
  'send-lobby': async () => {
    const t = val('lobby-text'); if (!t) return;
    const box = $('#lobby-text'); if (box) box.value = '';
    try { await api(`/api/games/${encodeURIComponent(S.slug)}/me/message`, { method: 'POST', body: { to: 'lobby', text: t } });
      sound('pop'); await refresh(); const b = $('#lobby-body'); if (b) b.scrollTop = b.scrollHeight;
    } catch (_) {}
  },
  'chat-hint': el => { const i = document.getElementById('chat-text'); if (i) { i.value = el.dataset.text.replace(/[«»]/g, ''); i.focus(); } },
  'vote': async el => {
    const poll = S.state.game.polls.find(p => p.id === el.dataset.poll); if (!poll || poll.closed) return;
    let chosen = [el.dataset.opt];
    if (el.dataset.multi === '1') {
      const cur = poll.options.filter(o => o.myVote).map(o => o.id);
      chosen = cur.includes(el.dataset.opt) ? cur.filter(x => x !== el.dataset.opt) : [...cur, el.dataset.opt];
    }
    try { await api(`/api/games/${encodeURIComponent(S.slug)}/me/vote`, { method: 'POST', body: { pollId: el.dataset.poll, optionIds: chosen } });
      await refresh(); sound('pop'); } catch (_) {}
  },
  'save-guess': async () => {
    const id = val('guess-select'); if (!id) return toast('Выберите участника', 'err');
    try { await api(`/api/games/${encodeURIComponent(S.slug)}/me/guess`, { method: 'POST', body: { santaId: id } }); toast('Догадка записана 🤫'); await refresh(); } catch (_) {}
  },

  /* --- админ: участники --- */
  'add-person': async () => {
    const name = val('add-name'); if (!name) return toast('Введите имя', 'err');
    try { await api(`/api/games/${encodeURIComponent(S.slug)}/participants`, { method: 'POST', body: { name } }); toast('Участник добавлен'); await refresh(); } catch (_) {}
  },
  'bulk-add': async () => {
    const lines = val('bulk-list').split('\n').map(l => l.trim()).filter(Boolean);
    if (!lines.length) return toast('Список пуст', 'err');
    const list = lines.map(l => { const [name, email] = l.split(';').map(x => x.trim()); return { name, email: email || '' }; });
    try { const r = await api(`/api/games/${encodeURIComponent(S.slug)}/participants`, { method: 'POST', body: { list } });
      toast(`Добавлено: ${r.added}`); await refresh(); } catch (_) {}
  },
  'person-del': el => confirmModal('Удалить участника?', 'Пары перестроятся автоматически, остальные назначения сохранятся по возможности.', 'person-del-yes', { id: el.dataset.id }),
  'person-del-yes': async el => { try { await api(`/api/games/${encodeURIComponent(S.slug)}/participants/${el.dataset.id}`, { method: 'DELETE' }); closeModal(); await refresh(); } catch (_) {} },
  'person-message': el => {
    const p = S.state.admin.participants.find(x => x.id === el.dataset.id);
    modal(`💌 Сообщение: ${esc(p.name)}`, field('Текст', 'pm-text', '', { textarea: true, rows: 4, ph: 'Напоминание только для этого участника' }),
      `<button class="btn btn--glass" data-act="close-modal">Отмена</button><button class="btn btn--primary" data-act="person-message-send" data-id="${p.id}">Отправить</button>`);
  },
  'person-message-send': async el => {
    try { await api(`/api/games/${encodeURIComponent(S.slug)}/participants/${el.dataset.id}/message`, { method: 'POST', body: { text: val('pm-text') } });
      closeModal(); toast('Сообщение отправлено'); await refresh(); } catch (_) {}
  },

  /* --- админ: жеребьёвка --- */
  'draw': async el => {
    const mode = el.dataset.mode;
    if (mode === 'clear') return confirmModal('Очистить все пары?', 'Ручные назначения тоже удалятся. Участники перестанут видеть своих подопечных.', 'draw-yes', { mode });
    try { const r = await api(`/api/games/${encodeURIComponent(S.slug)}/draw`, { method: 'POST', body: { mode } });
      confetti(mode === 'clear' ? 40 : 150); toast(mode === 'fill' ? `Заполнено пар: ${r.pairs}` : 'Пары готовы ✨'); await refresh(); } catch (_) {}
  },
  'draw-yes': async el => { try { await api(`/api/games/${encodeURIComponent(S.slug)}/draw`, { method: 'POST', body: { mode: el.dataset.mode } }); closeModal(); await refresh(); } catch (_) {} },
  'add-exclusion': async () => {
    const a = val('excl-a'), b = val('excl-b');
    if (a === b) return toast('Выберите двух разных людей', 'err');
    try { await api(`/api/games/${encodeURIComponent(S.slug)}/exclusions`, { method: 'POST', body: { a, b } }); toast('Исключение добавлено'); await refresh(); } catch (_) {}
  },
  'del-exclusion': async el => { try { await api(`/api/games/${encodeURIComponent(S.slug)}/exclusions`, { method: 'POST', body: { a: el.dataset.a, b: el.dataset.b, remove: true } }); await refresh(); } catch (_) {} },
  'past-exclusions': async () => {
    const sources = $$('[data-past]').map(x => `${x.dataset.past}:`);
    if (!sources.length) { // используем прошлые жеребьёвки этой игры по их id
      const ids = S.state.game.draws.slice(1).map(d => `${S.slug}:${d.id}`);
      if (!ids.length) return toast('Нет прошлых жеребьёвок для сравнения', 'err');
      sources.push(...ids);
    }
    try { const r = await api(`/api/games/${encodeURIComponent(S.slug)}/past-exclusions`, { method: 'POST', body: { sources } });
      toast(`Добавлено скрытых исключений: ${r.added}`); await refresh(); } catch (_) {}
  },
  'assign': async (el) => {},

  /* --- админ: анкета --- */
  'q-add': () => {
    const qs = collectQuestionRows(); if (qs.length >= 10) return toast('Лимит — 10 вопросов', 'err');
    qs.push({ id: uid(), title: '', type: 'text', options: [], visibility: 'santa', required: false, placeholder: '' });
    $('#q-rows').innerHTML = qs.map((q, i) => questionRow(q, i)).join('');
  },
  'q-remove': el => {
    const qs = collectQuestionRows(); qs.splice(Number(el.dataset.i), 1);
    $('#q-rows').innerHTML = qs.map((q, i) => questionRow(q, i)).join('');
  },
  'q-save': async () => {
    const questions = collectQuestionRows().filter(q => q.title.trim());
    try { await api(`/api/games/${encodeURIComponent(S.slug)}/settings`, { method: 'POST', body: { questions } }); toast('Анкета сохранена 📝'); await refresh(); } catch (_) {}
  },

  /* --- админ: рассылки, опросы --- */
  'broadcast-modal': () => { S.view = 'admin'; S.adminTab = 'broadcast'; render(); },
  'send-broadcast': async () => {
    const text = val('bc-text'); if (!text) return toast('Введите текст', 'err');
    const ids = S.broadcastFilter === 'selected' ? $$('[data-target]:checked').map(x => x.dataset.target) : [];
    try { const r = await api(`/api/games/${encodeURIComponent(S.slug)}/broadcast`, { method: 'POST', body: { text, title: val('bc-title'), filter: S.broadcastFilter, ids } });
      toast(`Отправлено ${r.sent} участникам 📣`); sound('win'); await refresh(); } catch (_) {}
  },
  'copy-emails': () => copy(S.state.admin.participants.map(p => p.email).filter(Boolean).join(', ')),
  'poll-modal': () => {
    modal('📊 Новый опрос', `${field('Вопрос', 'poll-q', '', { ph: 'Когда устраиваем вручение?' })}
      ${field('Варианты (по одному на строку)', 'poll-opts', '', { textarea: true, rows: 5, ph: '25 декабря, 18:30\n26 декабря, 13:00' })}
      <label class="check"><input type="checkbox" id="poll-multi"> можно выбрать несколько вариантов</label>`,
      `<button class="btn btn--glass" data-act="close-modal">Отмена</button><button class="btn btn--primary" data-act="poll-create">Создать опрос</button>`);
  },
  'poll-create': async () => {
    const options = val('poll-opts').split('\n').map(x => x.trim()).filter(Boolean);
    try { await api(`/api/games/${encodeURIComponent(S.slug)}/polls`, { method: 'POST', body: { question: val('poll-q'), options, multiple: chk('poll-multi') } });
      closeModal(); toast('Опрос создан'); await refresh(); } catch (_) {}
  },
  'poll-toggle': async el => { const p = S.state.game.polls.find(x => x.id === el.dataset.id); await api(`/api/games/${encodeURIComponent(S.slug)}/polls/${p.id}`, { method: 'PATCH', body: { closed: !p.closed } }).catch(() => {}); await refresh(); },
  'poll-del': el => confirmModal('Удалить опрос?', 'Все голоса будут утеряны.', 'poll-del-yes', { id: el.dataset.id }),
  'poll-del-yes': async el => { await api(`/api/games/${encodeURIComponent(S.slug)}/polls/${el.dataset.id}`, { method: 'DELETE' }).catch(() => {}); closeModal(); await refresh(); },

  /* --- админ: поддержка, настройки --- */
  'support-open': el => {
    const id = el.dataset.id, p = S.state.admin.participants.find(x => x.id === id);
    const msgs = S.state.admin.support.filter(m => m.from === id || m.to === id);
    modal(`💬 ${esc(p?.name || 'Участник')}`, `<div class="chat" style="height:320px"><div class="chat__body">${msgs.map(m => `<div class="bubble ${m.mine ? 'mine' : 'theirs'}"><small>${esc(m.fromName)}</small>${esc(m.text)}<time>${dt(m.ts)}</time></div>`).join('')}</div></div>
      ${field('Ответ', 'support-text', '', { textarea: true, rows: 3 })}`,
      `<button class="btn btn--glass" data-act="close-modal">Закрыть</button><button class="btn btn--primary" data-act="support-reply" data-id="${id}">Ответить</button>`);
  },
  'support-reply': async el => {
    try { await api(`/api/games/${encodeURIComponent(S.slug)}/support`, { method: 'POST', body: { to: el.dataset.id, text: val('support-text') } });
      closeModal(); toast('Ответ отправлен'); await refresh(); } catch (_) {}
  },
  'support-read-all': async () => { await api(`/api/games/${encodeURIComponent(S.slug)}/support`, { method: 'PATCH', body: { all: true } }).catch(() => {}); await refresh(); },
  'save-settings': async () => {
    try { const r = await api(`/api/games/${encodeURIComponent(S.slug)}/settings`, { method: 'POST', body: {
      title: val('set-title'), description: val('set-desc'), slug: val('set-slug'),
      budget: cleanNum(val('set-budget')), eventDate: val('set-date'), eventTime: val('set-time'),
      place: val('set-place'), rules: val('set-rules') } });
      if (r.slug !== S.slug) { const t = S.tokens[S.slug]; delete S.tokens[S.slug]; S.tokens[r.slug] = t; saveTokens(); S.slug = r.slug; location.hash = '#/g/' + r.slug; }
      toast('Настройки сохранены'); await loadState(); render(); } catch (_) {}
  },
  'save-switches': async () => {
    try { await api(`/api/games/${encodeURIComponent(S.slug)}/settings`, { method: 'POST', body: {
      allowWishlist: chk('set-wishlist'), allowChat: chk('set-chat'), noMutual: chk('set-nomutual'),
      avoidPast: chk('set-avoidpast'), guessesEnabled: chk('set-guesses'), showAvatarsOnly: chk('set-avatars') } });
      toast('Правила обновлены'); await refresh(); } catch (_) {}
  },
  'save-reveal': async () => {
    try { await api(`/api/games/${encodeURIComponent(S.slug)}/reveal`, { method: 'POST', body: { enabled: chk('set-reveal'), all: chk('set-reveal-all') } });
      toast(chk('set-reveal') ? 'Имена раскрыты 🎉' : 'Имена снова в секрете'); if (chk('set-reveal')) confetti(180); await refresh(); } catch (_) {}
  },
  'toggle-reveal': async () => {
    const r = S.state.game.settings.reveal;
    try { await api(`/api/games/${encodeURIComponent(S.slug)}/reveal`, { method: 'POST', body: { enabled: !r.enabled, all: r.all } });
      if (!r.enabled) confetti(180); toast(!r.enabled ? 'Имена раскрыты 🎉' : 'Имена скрыты'); await refresh(); } catch (_) {}
  },
  'toggle-reveal-all': async () => {
    const r = S.state.game.settings.reveal;
    try { await api(`/api/games/${encodeURIComponent(S.slug)}/reveal`, { method: 'POST', body: { enabled: r.enabled, all: !r.all } }); await refresh(); } catch (_) {}
  },
  'organizer-add': async () => {
    try { const r = await api(`/api/games/${encodeURIComponent(S.slug)}/organizers`, { method: 'POST', body: { action: 'add', name: val('org-name') } });
      copy(`${location.origin}/#/g/${S.slug}?admin=${encodeURIComponent(r.token)}`); toast('Ссылка помощника скопирована'); await refresh(); } catch (_) {}
  },
  'organizer-remove': async el => { await api(`/api/games/${encodeURIComponent(S.slug)}/organizers`, { method: 'POST', body: { action: 'remove', token: el.dataset.token } }).catch(() => {}); await refresh(); },
  'organizer-remove-self': async () => { await api(`/api/games/${encodeURIComponent(S.slug)}/organizers`, { method: 'POST', body: { action: 'removeSelf' } }).catch(() => {}); T().admin = ''; saveTokens(); toast('Вы вышли из организаторов'); go(''); },
  'organizer-transfer': el => confirmModal('Передать владение игрой?', 'Помощник станет владельцем, вы останетесь со-организатором и сможете удалить себя.', 'organizer-transfer-yes', { token: el.dataset.token }),
  'organizer-transfer-yes': async el => {
    try { const r = await api(`/api/games/${encodeURIComponent(S.slug)}/organizers`, { method: 'POST', body: { action: 'transfer', token: el.dataset.token } });
      T().admin = r.token; saveTokens(); closeModal(); toast('Владение передано 👑'); await refresh(); } catch (_) {}
  },
  'reset-draw': () => confirmModal('Сбросить жеребьёвку?', 'Все пары и история жеребьёвок удалятся. Анкеты и вишлисты останутся.', 'reset-yes', { type: 'draw' }),
  'reset-messages': () => confirmModal('Очистить сообщения?', 'Анонимный чат и все рассылки будут удалены безвозвратно.', 'reset-yes', { type: 'messages' }),
  'reset-yes': async el => { await api(`/api/games/${encodeURIComponent(S.slug)}/reset`, { method: 'POST', body: { type: el.dataset.type } }).catch(() => {}); closeModal(); await refresh(); },
  'delete-game': () => confirmModal('Удалить игру целиком?', 'Все участники, пары, анкеты и сообщения будут удалены. Отменить нельзя.', 'delete-game-yes'),
  'delete-game-yes': async () => { try { await api(`/api/games/${encodeURIComponent(S.slug)}/delete`, { method: 'POST', body: {} }); delete S.tokens[S.slug]; saveTokens(); closeModal(); go(''); toast('Игра удалена'); } catch (_) {} },
  'export-json': () => window.open(`/api/games/${encodeURIComponent(S.slug)}/export?format=json&token=${encodeURIComponent(T().admin)}`, '_blank'),
  'export-csv': () => window.open(`/api/games/${encodeURIComponent(S.slug)}/export?format=csv&token=${encodeURIComponent(T().admin)}`, '_blank'),

  /* --- рандомайзер --- */
  'rnd-shuffle': rndShuffle,
  'rnd-flip': el => { S.rnd.flipped[el.dataset.i] = true; render(); sound('pop'); },
  'rnd-all': () => { S.rnd.results?.forEach((_, i) => S.rnd.flipped[i] = true); render(); confetti(90); },
  'rnd-copy': () => copy(S.rnd.results.map(([a, b]) => `${a} → ${b}`).join('\n'))
};

function collectQuestionRows() {
  return $$('#q-rows [data-qrow]').map(row => {
    const f = k => row.querySelector(`[data-f="${k}"]`);
    return {
      id: row.dataset.qid || uid(),
      title: f('title')?.value.trim() || '', type: f('type')?.value || 'text',
      options: (f('options')?.value || '').split(',').map(x => x.trim()).filter(Boolean),
      visibility: f('visibility')?.value || 'santa', required: !!f('required')?.checked,
      placeholder: f('placeholder')?.value || ''
    };
  });
}

/* --------------------------------------------------------------specific modals */
function openCreateGame() {
  const today = new Date(); const def = '2026-12-25';
  modal('✨ Новая игра', `
    <div class="grid grid--2">${field('Название *', 'cg-title', 'Тайный Санта · Команда Ozon', { ph: 'Например: Тайный Санта · Analytics' })}
      ${field('Свой адрес (необязательно)', 'cg-slug', '', { ph: 'ozon-analytics', hint: 'Ссылка вида /#/g/ozon-analytics' })}</div>
    ${field('Описание', 'cg-desc', 'Обмениваемся подарками и хорошим настроением ✨', { textarea: true, rows: 2 })}
    <div class="field"><label>Тема оформления — все 10 доступны сразу</label><div id="cg-themes">${themeGrid('ozon')}</div></div>
    <div class="grid grid--3">${field('Бюджет, ₽', 'cg-budget', '1500', { type: 'number', min: '0' })}
      ${field('Дата вручения', 'cg-date', def, { type: 'date' })}${field('Время', 'cg-time', '18:00', { type: 'time' })}</div>
    ${field('Место', 'cg-place', 'Офис · кухня на 4 этаже')}
    <div class="divider"></div><div class="panel__title">Правила по умолчанию (поменять можно позже)</div>
    <div class="grid grid--2 mt8">
      ${sw('cg-wish', 'Вишлисты и бронь', 'Карточки желаний в стиле Ozon', true)}
      ${sw('cg-chat', 'Анонимный чат', 'Санта ↔ получатель + поддержка', true)}
      ${sw('cg-nomutual', 'Без взаимных пар', 'А ↔ Б не дарят друг другу', true)}
      ${sw('cg-avoid', 'Учитывать прошлые игры', 'Авто-исключения по прошлым парам', true)}
      ${sw('cg-guess', 'Угадай Санту', 'Мини-игра до раскрытия имён', true)}
    </div>`, `<button class="btn btn--glass" data-act="close-modal">Отмена</button><button class="btn btn--primary" data-act="do-create">Создать игру ✨</button>`, { wide: true });
}
function openInvite(auto) {
  const t = T();
  const base = `${location.origin}/#/g/${S.slug}`;
  modal('🔗 Пригласить команду', `
    <p class="small muted">Одна ссылка на всех. Регистрация, почта и пароли не нужны — человек просто впишет имя.</p>
    <div class="panel mt16"><div class="field" style="margin:0"><label>Общая ссылка на игру</label>
      <div class="row"><input class="input" id="invite-link" value="${esc(base)}" readonly style="flex:1">
        <button class="btn btn--primary btn--sm" data-act="copy-invite">📋 Копировать</button></div></div></div>
    ${t.admin ? `<div class="panel mt12"><div class="field" style="margin:0"><label>Ссылка организатора (держите в секрете)</label>
      <div class="row"><input class="input" value="${esc(base + '?admin=' + encodeURIComponent(t.admin))}" readonly style="flex:1">
        <button class="btn btn--glass btn--sm" data-act="copy-organizer" data-token="${esc(t.admin)}">📋</button></div></div></div>` : ''}
    ${t.participant ? `<div class="panel mt12"><div class="field" style="margin:0"><label>Ваша личная ссылка</label>
      <div class="row"><input class="input" value="${esc(base + '?u=' + encodeURIComponent(t.participant))}" readonly style="flex:1">
        <button class="btn btn--glass btn--sm" data-act="copy-person" data-token="${esc(t.participant)}">📋</button></div></div></div>` : ''}
    ${S.state?.admin ? `<div class="panel mt12"><div class="between"><div><b>Персональные приглашения</b><p class="tiny muted">Каждому — своя ссылка, если потеряет доступ</p></div>
      <button class="btn btn--glass btn--sm" data-act="copy-personal">📋 Скопировать все</button></div>
      <div class="row mt8">${S.state.admin.participants.map(p => `<button class="chip" data-act="copy-person" data-token="${esc(p.token)}">${esc(p.avatar)} ${esc(p.name)}</button>`).join('') || '<span class="small muted">Участников пока нет</span>'}</div></div>` : ''}
    ${auto ? `<div class="banner-mini mt16"><div><h3>Игра готова 🎄</h3><p>Добавьте участников во вкладке «Участники» или просто отправьте ссылку в рабочий чат.</p></div></div>` : ''}`,
    `<button class="btn btn--glass" data-act="close-modal">Готово</button>`, { wide: true, autofocus: false });
}
/* ------------------------------------------------------------- listeners */
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const fn = ACT[el.dataset.act];
  if (!fn) return;
  // ВАЖНО: не вызываем preventDefault для кликов внутри модалки — иначе
  // ломаются нативные <label>/<input> (переключатели, фокус, чекбоксы),
  // т.к. ближайшим [data-act] для них является сам backdrop.
  // Предотвращаем стандартное действие только для ссылок.
  if (el.tagName === 'A') e.preventDefault();
  fn(el, e);
});
document.addEventListener('change', async e => {
  const el = e.target;
  if (el.dataset.change === 'my-status') {
    const body = { [el.dataset.field]: el.checked, changed: el.dataset.field };
    try { await api(`/api/games/${encodeURIComponent(S.slug)}/me/status`, { method: 'POST', body }); if (el.checked && el.dataset.field === 'giftReceived') confetti(90); await refresh(); } catch (_) {}
  }
  if (el.dataset.change === 'assign') {
    const santaId = el.dataset.santa, recipientId = el.value || null;
    try { await api(`/api/games/${encodeURIComponent(S.slug)}/assign`, { method: 'POST', body: { santaId, recipientId } }); toast('Пара обновлена'); await refresh(); } catch (_) { await refresh(); }
  }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') closeModal();
  if (e.key === 'Enter' && !e.shiftKey) {
    const id = document.activeElement?.id;
    if (id === 'chat-text') { e.preventDefault(); ACT['send-message'](); }
    if (id === 'join-name') { e.preventDefault(); ACT['join'](); }
    if (id === 'rnd-names' && e.ctrlKey) { e.preventDefault(); rndShuffle(); }
  }
});
document.addEventListener('mousemove', e => {
  const el = e.target.closest?.('[data-tilt]');
  if (!el) return;
  const r = el.getBoundingClientRect();
  const x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5;
  el.style.transform = `perspective(900px) rotateX(${-y * 5}deg) rotateY(${x * 6}deg) translateY(-4px)`;
});
document.addEventListener('mouseout', e => {
  const el = e.target.closest?.('[data-tilt]'); if (el) el.style.transform = '';
});

/* ----------------------------------------------------------------- boot */
(async function init() {
  initTheme(); initParticles(); parseRoute();
  if (S.route !== 'game') await loadBoot();
  else await loadState();
  render();
  // Кнопка «Посмотреть демо» на главной сразу открывает выбор роли
  if (S.route === 'landing' && location.hash.includes('demo')) ACT['demo-login']();
})();

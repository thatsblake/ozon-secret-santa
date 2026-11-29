/*  Cloudflare PAGES — «продвинутый режим» (_worker.js).
    Кладётся в корень загружаемых файлов Pages: тогда Pages перестаёт быть
    статикой и начинает проксировать запросы на Render (он в РФ заблокирован,
    Cloudflare — нет). Адрес остаётся ваш: https://<проект>.pages.dev

    Загрузить: dash.cloudflare.com → Workers & Pages → ваш Pages-проект →
    Create new deployment / Upload assets → перетащить этот файл (или папку с ним)
    → Deploy. Backend API живёт на Render и доступен как /api/* через этот прокси.
*/
/*  Cloudflare Worker — публичный «вход» для приложения на Render.
    Render в России недоступен по IP (216.24.57.0/24), а Cloudflare работает.
    Worker просто проксирует все запросы на Render, сохраняя методы, тело,
    заголовки и потоковые ответы (SSE для живых обновлений).

    Переменные окружения воркера:
      ORIGIN — адрес приложения, по умолчанию https://ozon-secret-santa.onrender.com
*/
const DEFAULT_ORIGIN = 'https://ozon-secret-santa.onrender.com';

/* Адрес backend'а можно поменять без правки кода: переменная окружения ORIGIN
   в настройках Pages (Settings → Environment variables) или ?__origin= в URL. */

export default {
  async fetch(request, env) {
    const origin = (env.ORIGIN || DEFAULT_ORIGIN).replace(/\/+$/, '');
    const url = new URL(request.url);
    const target = origin + url.pathname + url.search;

    const headers = new Headers(request.headers);
    headers.set('host', new URL(origin).host);
    headers.delete('cf-connecting-ip');
    headers.delete('cf-ipcountry');
    headers.delete('cf-ray');
    headers.delete('cf-visitor');
    headers.set('x-forwarded-host', url.host);

    const init = {
      method: request.method,
      headers,
      redirect: 'manual',
      // тело буферизуем (JSON небольшой): так воркер одинаково работает
      // и на Cloudflare, и при локальном тесте в Node
      body: ['GET', 'HEAD'].includes(request.method) ? undefined : await request.arrayBuffer()
    };

    let res;
    try {
      res = await fetch(target, init);
    } catch (e) {
      return new Response(
        '<!doctype html><meta charset="utf-8"><title>Сервер просыпается</title>' +
        '<body style="font:16px/1.6 system-ui;background:#050A1E;color:#EAF1FF;display:grid;place-items:center;height:100vh;margin:0;text-align:center">' +
        '<div><div style="font-size:46px">🎄</div><h1 style="font-size:22px">Сервер просыпается</h1>' +
        '<p style="color:#93A5C9;max-width:340px">Это занимает до минуты. Обновите страницу через 20–30 секунд.</p>' +
        '<p><a href="" style="color:#5B9CFF">Обновить</a></p></div></body>' +
        '<script>setTimeout(()=>location.reload(),15000)</script>',
        { status: 503, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } }
      );
    }

    const out = new Headers(res.headers);
    out.delete('content-security-policy');       // иначе браузер ругается на вложенные ресурсы
    out.delete('content-encoding');              // Worker сам разжимает ответ
    out.delete('transfer-encoding');
    out.set('x-edge', 'cloudflare-worker');
    // html не кэшируем, чтобы деплой на Render сразу был виден
    if ((out.get('content-type') || '').includes('text/html')) out.set('cache-control', 'no-store');

    return new Response(res.body, { status: res.status, statusText: res.statusText, headers: out });
  }
};

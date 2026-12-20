// Забирает накладные из DocsInBox (dxbx.ru) и кладёт их в data/deliveries.json.
// v2: список читаем только из #listTable (раньше цеплялись и за календарь), у каждой накладной берём
// id из атрибута строки и открываем её ПРЯМОЙ ссылкой (index#app/edit/invoice/<id>), а не кликом по строке.
// Позиции ищем по заголовкам колонок, а не по номерам; параллельно сохраняем диагностику (скриншот, html, JSON-ответы).
const { chromium } = require('playwright');
const fs = require('fs');

const DAYS_BACK = +process.env.DAYS_BACK || 21;
const MAX_INVOICES = +process.env.MAX_INVOICES || 60;
const DIAG_FIRST = 3;                       // у скольких накладных сохранять полную диагностику
const OUT = 'data/deliveries.json';
const BASE = 'https://dxbx.ru/';

const num = s => {
  if (s == null) return null;
  const t = String(s).replace(/[\s\u00a0]/g, '').replace(',', '.').replace(/[^\d.\-]/g, '');
  const v = parseFloat(t);
  return isFinite(v) ? v : null;
};
const parseDate = s => { const m = String(s).match(/(\d{2})\.(\d{2})\.(\d{4})/); return m ? new Date(+m[3], +m[2] - 1, +m[1]) : null; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---- выполняется внутри страницы: ищет таблицу позиций по заголовкам ----
function extractInPage() {
  const T = el => (el.value !== undefined && el.tagName === 'INPUT' ? el.value : (el.innerText || el.textContent || '')).replace(/\s+/g, ' ').trim();
  const cellText = td => { const inp = td.querySelector('input:not([type=hidden]),textarea,select'); return inp ? (inp.tagName === 'SELECT' ? T(inp.options[inp.selectedIndex] || inp) : inp.value.trim()) || T(td) : T(td); };
  const COLS = [
    ['code', /^(код|артикул|код товара|арт)/i],
    ['name', /(номенклатур|наименован|товар|продукц)/i],
    ['unit', /^(ед|единиц)/i],
    ['qtyDoc', /(кол.*пост|по документ|отгруз)/i],
    ['qtyPre', /(до\s*прием|заказ|ожид)/i],
    ['qtyActual', /(факт|принят|кол-?во|количеств)/i],
    ['price', /(цена)/i],
    ['total', /(сумма|стоимост)/i]
  ];
  const tables = Array.from(document.querySelectorAll('table'));
  let best = null;
  for (const tb of tables) {
    if (tb.closest('.datepicker, .ui-datepicker, .daterangepicker')) continue;
    let hs = Array.from(tb.querySelectorAll('thead th, tr:first-child th'));
    if (!hs.length) { const w = tb.closest('.dataTables_wrapper'); const hd = w && w.querySelector('.dataTables_scrollHead table'); if (hd) hs = Array.from(hd.querySelectorAll('th')); }
    const heads = hs.map(h => T(h));
    if (!heads.some(h => /(номенклатур|наименован|товар)/i.test(h))) continue;
    const map = {}; const used = new Set();
    heads.forEach((h, i) => {
      for (const [k, re] of COLS) {
        if (map[k] !== undefined) continue;
        if (re.test(h)) { map[k] = i; used.add(i); break; }
      }
    });
    if (map.name === undefined) continue;
    const rows = Array.from(tb.querySelectorAll('tbody tr')).map(tr => {
      const tds = Array.from(tr.querySelectorAll('td'));
      if (tds.length < 2) return null;
      const o = { raw: tds.map(cellText) };
      for (const k in map) o[k] = o.raw[map[k]] != null ? o.raw[map[k]] : '';
      return o;
    }).filter(o => o && o.name && !/^(итого|всего)/i.test(o.name));
    if (!best || rows.length > best.rows.length) best = { heads, map, rows };
  }
  const body = (document.querySelector('#main-content, .main-content, .page-content') || document.body).innerText || '';
  const number = (body.match(/(?:накладная|документ)[^\n№]{0,30}№\s*([^\s,;]+)/i) || [])[1] || '';
  const inputs = Array.from(document.querySelectorAll('input[type=text],input:not([type])')).map(i => (i.name || i.id || '') + '=' + i.value).filter(s => /=\S/.test(s)).slice(0, 40);
  const ver = (body.match(/\(\s*вер\.?\s*(\d+)\s*\)/i) || [])[1] || '';
  return { best, number, ver, text: body.slice(0, 700), inputs, tables: tables.length };
}

(async () => {
  fs.mkdirSync('debug', { recursive: true }); fs.mkdirSync('data', { recursive: true });
  for (const f of fs.readdirSync('debug')) if (/^(invoice|xhr|detail)-/.test(f)) fs.unlinkSync('debug/' + f);
  let prev = [];
  try { const p = JSON.parse(fs.readFileSync(OUT, 'utf8')); prev = Array.isArray(p) ? p : []; } catch (e) {}
  const prevById = new Map(prev.filter(x => x.id).map(x => [String(x.id), x]));

  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 }, locale: 'ru-RU' });
  const page = await ctx.newPage();
  let xhr = [];                                         // JSON/текстовые ответы текущей накладной
  page.on('response', async r => {
    try {
      const ct = (r.headers()['content-type'] || '');
      if (!/json|text\/plain|html/.test(ct) || /\.(js|css)(\?|$)/.test(r.url()) || /metrika|gstatic|google/.test(r.url())) return;
      const body = await r.text();
      if (body && body.length < 400000) xhr.push({ url: r.url(), status: r.status(), len: body.length, body });
    } catch (e) {}
  });

  let listOk = false;
  const result = [];
  try {
    await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForSelector('#loginForm_login', { timeout: 20000 });
    await page.fill('#loginForm_login', process.env.DXBX_LOGIN || '');
    await page.fill('#loginForm_password', process.env.DXBX_PASSWORD || '');
    await page.click('[data-testid="page-login--btn-submit"]');
    await page.waitForLoadState('domcontentloaded');
    await sleep(6000);
    console.log('🔐 Вошли, адрес:', page.url());

    await page.goto(BASE + 'index#app/list/invoice', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForSelector('#listTable tbody tr[id]', { timeout: 40000 });
    await sleep(2000);
    const list = await page.evaluate(() => Array.from(document.querySelectorAll('#listTable tbody tr[id]')).map(tr => {
      const td = Array.from(tr.querySelectorAll('td')).map(x => (x.innerText || '').trim());
      return { id: tr.id, date: td[1] || '', supplier: td[2] || '', status: td[3] || '' };
    }).filter(r => /^\d+$/.test(r.id) && /\d{2}\.\d{2}\.\d{4}/.test(r.date)));
    listOk = list.length > 0;
    console.log('📋 В списке накладных:', list.length);

    const cutoff = new Date(Date.now() - DAYS_BACK * 864e5);
    const todo = list.filter(r => { const d = parseDate(r.date); return d && d >= cutoff; }).slice(0, MAX_INVOICES);
    console.log('К обработке (за ' + DAYS_BACK + ' дн.):', todo.length);

    let diag = 0;
    for (let i = 0; i < todo.length; i++) {
      const inv = todo[i], old = prevById.get(inv.id);
      // принятую накладную с уже найденными позициями второй раз не открываем
      if (old && old.items && old.items.length && old.v === 3 && /принято/i.test(inv.status) && old.status === inv.status) { result.push({ ...old, date: inv.date, supplier: inv.supplier }); continue; }
      console.log(`🔍 ${i + 1}/${todo.length}: ${inv.id} ${inv.date} ${inv.supplier}`);
      xhr = [];
      let ex = null;
      try {
        await page.goto(BASE + 'index#app/edit/invoice/' + inv.id, { waitUntil: 'domcontentloaded', timeout: 40000 });
        await page.waitForFunction(() => /(номенклатур|наименован)/i.test(document.body.innerText) && document.querySelectorAll('table tbody tr').length > 0, null, { timeout: 25000 }).catch(() => {});
        await sleep(2500);
        ex = await page.evaluate(extractInPage);
      } catch (e) { console.log('  ❌', e.message); }
      const items = ((ex && ex.best && ex.best.rows) || []).map(r => ({
        code: r.code || '', name: r.name, unit: r.unit || '',
        qtyDoc: r.qtyDoc || '', qtyActual: r.qtyActual || '', price: r.price || '', total: r.total || '',
        qty: num(r.qtyActual != null && r.qtyActual !== '' ? r.qtyActual : r.qtyDoc), qtyDocNum: num(r.qtyDoc), sum: num(r.total)
      }));
      console.log('  позиций:', items.length, ex && ex.best ? '· колонки: ' + JSON.stringify(ex.best.heads) : '· таблица не найдена (таблиц на странице: ' + (ex && ex.tables) + ')');
      result.push({ id: inv.id, date: inv.date, supplier: inv.supplier, status: inv.status, invoiceNumber: (ex && ex.number) || '', ver: (ex && ex.ver) || '', v: 3, items,
        ...(items.length ? {} : { diag: ex ? ex.text : 'страница не открылась' }) });
      if (diag < DIAG_FIRST || !items.length && diag < DIAG_FIRST + 3) {
        diag++;
        await page.screenshot({ path: `debug/invoice-${inv.id}.png`, fullPage: true }).catch(() => {});
        fs.writeFileSync(`debug/detail-${inv.id}.html`, (await page.content()).slice(0, 600000));
        fs.writeFileSync(`debug/xhr-${inv.id}.json`, JSON.stringify(xhr.map(x => ({ url: x.url, status: x.status, len: x.len, body: x.body.slice(0, 6000) })), null, 1));
        if (ex) fs.writeFileSync(`debug/invoice-${inv.id}.json`, JSON.stringify({ heads: ex.best && ex.best.heads, map: ex.best && ex.best.map, inputs: ex.inputs, text: ex.text }, null, 1));
      }
    }
  } catch (e) {
    console.error('❌', e.message);
    await page.screenshot({ path: 'debug/error.png', fullPage: true }).catch(() => {});
  } finally {
    await browser.close();
  }
  if (!listOk) { console.log('Список не прочитан — старые данные не трогаем.'); process.exit(0); }
  // накладные старше окна и не попавшие в обработку остаются как были
  const seen = new Set(result.map(x => String(x.id)));
  const merged = result.concat(prev.filter(x => x.id && !seen.has(String(x.id))));
  merged.sort((a, b) => (parseDate(b.date) || 0) - (parseDate(a.date) || 0));
  fs.writeFileSync(OUT, JSON.stringify(merged, null, 1));
  console.log('💾 Сохранено накладных:', merged.length, '· с позициями:', merged.filter(x => x.items && x.items.length).length);
})();

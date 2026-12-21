// РАЗВЕДКА (только чтение): ищет в DocsInBox, где хранятся акцизные марки / ТТН ЕГАИС.
// Ничего не нажимает, кроме вкладок накладной и ссылок на разделы; ничего не принимает и не меняет.
// Результаты кладёт в debug/recon/ — по ним решим, можно ли сверять марки на нашем сайте.
const { chromium } = require('playwright');
const fs = require('fs');
const BASE = 'https://dxbx.ru/';
const OUT = 'debug/recon';
const INVOICE_ID = process.env.RECON_INVOICE || '83717440';     // принятая алкогольная накладная Ладоги (ЛД-262635)
const sleep = ms => new Promise(r => setTimeout(r, ms));
const KEY = /(егаис|egais|марк|mark|alc|алк|ттн|ttn|fsrar|фср|справк|акциз|excise|bottle|amc|barcode)/i;

(async () => {
  fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 }, locale: 'ru-RU' });
  const page = await ctx.newPage();
  let xhr = [];
  page.on('response', async r => {
    try {
      const ct = r.headers()['content-type'] || '';
      if (!/json|text|html|xml/.test(ct) || /\.(js|css)(\?|$)|metrika|google|gstatic/.test(r.url())) return;
      const b = await r.text(); if (b && b.length < 600000) xhr.push({ url: r.url(), status: r.status(), len: b.length, body: b });
    } catch (e) {}
  });
  const slug = s => s.replace(/[^a-z0-9]+/gi, '_').slice(0, 60);
  async function snap(name, extra) {
    const text = await page.evaluate(() => (document.querySelector('#main-content, .main-content, .page-content') || document.body).innerText).catch(() => '');
    const links = await page.evaluate(() => [...document.querySelectorAll('a[href],[data-url],button[onclick]')].map(e => ({ t: (e.innerText || e.title || '').trim().slice(0, 60), href: e.getAttribute('href') || e.getAttribute('data-url') || e.getAttribute('onclick') || '' })).filter(x => x.href && x.href !== '#' && !/^javascript/.test(x.href))).catch(() => []);
    fs.writeFileSync(`${OUT}/${name}.json`, JSON.stringify({ url: page.url(), text: text.slice(0, 12000), links, hits: (text.match(new RegExp(KEY.source, 'gi')) || []).slice(0, 50),
      xhr: xhr.map(x => ({ url: x.url, status: x.status, len: x.len, keyHits: (x.body.match(new RegExp(KEY.source, 'gi')) || []).length, body: x.body.slice(0, 5000) })), ...extra }, null, 1));
    await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true }).catch(() => {});
    return { text, links };
  }
  async function visit(name, url, wait) {
    xhr = [];
    try { await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 }); } catch (e) { console.log('  ! goto', e.message); }
    await sleep(wait || 7000);
    console.log('→', name, page.url());
    return snap(name);
  }
  try {
    await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForSelector('#loginForm_login', { timeout: 20000 });
    await page.fill('#loginForm_login', process.env.DXBX_LOGIN || ''); await page.fill('#loginForm_password', process.env.DXBX_PASSWORD || '');
    await page.click('[data-testid="page-login--btn-submit"]'); await page.waitForLoadState('domcontentloaded'); await sleep(6000);

    // 1) шапка и меню: что за значки (бутылка, QR) и куда ведут
    xhr = []; await page.goto(BASE + 'index#app/list/invoice', { waitUntil: 'domcontentloaded' }); await sleep(7000);
    const head = await page.evaluate(() => [...document.querySelectorAll('.navbar a, .navbar button, #sidebar a, .nav-list a')].map(a => ({ cls: (a.querySelector('i') || {}).className || '', t: (a.innerText || a.title || a.getAttribute('data-original-title') || '').trim().slice(0, 60), href: a.getAttribute('href') || a.getAttribute('data-url') || '', onclick: a.getAttribute('onclick') || '' })));
    fs.writeFileSync(`${OUT}/00-menu.json`, JSON.stringify(head, null, 1));

    // 2) принятая алкогольная накладная: полные данные и все вкладки
    xhr = [];
    await page.goto(BASE + 'index#app/edit/invoice/' + INVOICE_ID, { waitUntil: 'domcontentloaded' }); await sleep(9000);
    const main = xhr.find(x => /app\/edit\/invoice\/\d+/.test(x.url));
    if (main) { fs.writeFileSync(`${OUT}/invoice-${INVOICE_ID}-main.html`, main.body);
      const kw = []; main.body.replace(new RegExp('.{0,80}(' + KEY.source + ').{0,120}', 'gi'), m => { kw.push(m.replace(/\s+/g, ' ')); return m; });
      fs.writeFileSync(`${OUT}/invoice-${INVOICE_ID}-keywords.json`, JSON.stringify(kw.slice(0, 80), null, 1)); }
    await snap('invoice-' + INVOICE_ID + '-tab-priemka');
    for (const tab of ['Реквизиты', 'История', 'Дубликаты', 'Заказ', 'Список ВСД', 'Системное']) {
      xhr = [];
      try { await page.locator('a:has-text("' + tab + '"), li:has-text("' + tab + '")').first().click({ timeout: 4000 }); await sleep(3500); await snap('invoice-' + INVOICE_ID + '-tab-' + slug(tab)); console.log('  вкладка', tab); }
      catch (e) { console.log('  нет вкладки', tab); }
    }
    // 3) разделы ЕГАИС / поставки
    const seen = new Set(); const targets = ['fe/egais/dashboard', 'fe/supplies', 'fe/status-center'];
    head.forEach(h => { const u = h.href || ''; if (/egais|supplies|alcohol|alko/i.test(u) && /^fe\//.test(u)) targets.push(u.split('?')[0]); });
    for (const t of [...new Set(targets)]) {
      if (seen.has(t)) continue; seen.add(t);
      const r = await visit('page-' + slug(t), BASE + t, 9000);
      // вложенные ссылки раздела ЕГАИС (максимум 8)
      if (/egais/.test(t)) for (const l of r.links.filter(l => /egais|marks?|ttn/i.test(l.href) && /^(fe|app)\//.test(l.href)).slice(0, 8)) {
        const u = l.href.split('?')[0]; if (seen.has(u)) continue; seen.add(u); await visit('page-' + slug(u), BASE + u, 9000);
      }
    }

  } catch (e) { console.error('❌', e.message); await page.screenshot({ path: OUT + '/error.png', fullPage: true }).catch(() => {}); }
  await browser.close();
  console.log('Готово. Файлы в', OUT);
})();

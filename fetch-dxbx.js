const { chromium } = require('playwright');
const fs = require('fs');

(async () => {
  console.log('🚀 Запуск скрипта...');
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  try {
    await page.goto('https://dxbx.ru/', { waitUntil: 'networkidle', timeout: 60000 });
    await page.waitForSelector('#loginForm_login', { timeout: 15000 });
    console.log('✅ Форма логина найдена');

    await page.fill('#loginForm_login', process.env.DXBX_LOGIN);
    await page.fill('#loginForm_password', process.env.DXBX_PASSWORD);
    await page.click('[data-testid="page-login--btn-submit"]');
    console.log('🔐 Отправлен логин');

    await page.waitForTimeout(8000);
    await page.goto('https://dxbx.ru/index#app/list/invoice', { waitUntil: 'networkidle', timeout: 60000 });
    await page.waitForTimeout(10000);
    console.log('📋 Страница накладных открыта:', page.url());

    await page.screenshot({ path: 'debug/03-invoices-page.png', fullPage: true });

    const deliveries = await page.evaluate(() => {
      const rows = Array.from(document.querySelectorAll('table tbody tr, .ant-table-tbody tr, [role="row"]'));
      const all = rows.map(row => {
        const cells = Array.from(row.querySelectorAll('td, [role="cell"]'));
        return cells.map(c => c.innerText.trim());
      });

      // Сохраняем первые непустые строки для точной настройки колонок
      const sample = all.filter(r => r.some(c => c)).slice(0, 5);
      window.__sample = JSON.stringify(sample);

      // Маппинг по реальной структуре: [чекбокс | дата | поставщик | номер | ... | статус]
      return all
        .map(c => ({
          date: c[1] || '',
          supplier: c[2] || '',
          number: c[3] || '',
          status: c[c.length - 1] || ''
        }))
        .filter(d => d.date && d.supplier); // убираем мусор/заголовки
    });

    // Сохраняем sample для диагностики структуры колонок
    const sample = await page.evaluate(() => window.__sample || '[]');
    fs.writeFileSync('debug/sample-rows.json', sample);

    console.log(`📊 Чистых поставок: ${deliveries.length}`);
    fs.writeFileSync('data/deliveries.json', JSON.stringify(deliveries, null, 2));
    console.log('💾 Сохранено');

  } catch (error) {
    console.error('❌ Ошибка:', error.message);
    await page.screenshot({ path: 'debug/error.png', fullPage: true }).catch(() => {});
  } finally {
    await browser.close();
  }
})();

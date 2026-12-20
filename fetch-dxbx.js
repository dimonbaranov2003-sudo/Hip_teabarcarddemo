const { chromium } = require('playwright');
const fs = require('fs');

(async () => {
  console.log('🚀 Запуск...');
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  try {
    // 1. Логин
    await page.goto('https://dxbx.ru/', { waitUntil: 'networkidle', timeout: 60000 });
    await page.waitForSelector('#loginForm_login', { timeout: 15000 });
    await page.fill('#loginForm_login', process.env.DXBX_LOGIN);
    await page.fill('#loginForm_password', process.env.DXBX_PASSWORD);
    await page.click('[data-testid="page-login--btn-submit"]');
    console.log('🔐 Логин отправлен');
    await page.waitForTimeout(8000);

    // 2. Переход на страницу накладных
    await page.goto('https://dxbx.ru/index#app/list/invoice', { waitUntil: 'networkidle', timeout: 60000 });
    await page.waitForTimeout(10000);
    console.log('📋 Страница накладных открыта');

    // 3. Собираем ссылки на все накладные
    const invoices = await page.evaluate(() => {
      const rows = Array.from(document.querySelectorAll('table tbody tr, .ant-table-tbody tr, [role="row"]'));
      return rows.map(row => {
        const cells = Array.from(row.querySelectorAll('td, [role="cell"]'));
        const link = row.querySelector('a[href*="invoice"]');
        return {
          date: (cells[1]?.innerText || '').trim(),
          supplier: (cells[2]?.innerText || '').trim(),
          status: (cells[3]?.innerText || '').trim(),
          url: link?.href || null
        };
      }).filter(d => d.date && d.supplier && d.date !== 'Дата');
    });

    console.log(`📊 Найдено накладных: ${invoices.length}`);

    // 4. Проходим по каждой накладной и собираем детали
    const deliveries = [];
    for (let i = 0; i < invoices.length; i++) {
      const inv = invoices[i];
      console.log(`🔍 Обработка ${i + 1}/${invoices.length}: ${inv.supplier}`);

      if (!inv.url) {
        deliveries.push({ ...inv, items: [] });
        continue;
      }

      try {
        // Переходим на страницу накладной
        await page.goto(inv.url, { waitUntil: 'networkidle', timeout: 30000 });
        await page.waitForTimeout(5000);

        // Собираем позиции (товары)
        const items = await page.evaluate(() => {
          const rows = Array.from(document.querySelectorAll('table tbody tr, .ant-table-tbody tr, [role="row"]'));
          return rows.map(row => {
            const cells = Array.from(row.querySelectorAll('td, [role="cell"]'));
            return {
              name: (cells[0]?.innerText || '').trim(),
              quantity: (cells[1]?.innerText || '').trim(),
              unit: (cells[2]?.innerText || '').trim(),
              price: (cells[3]?.innerText || '').trim(),
              total: (cells[4]?.innerText || '').trim()
            };
          }).filter(item => item.name);
        });

        deliveries.push({ ...inv, items });
        console.log(`  ✅ Позиций: ${items.length}`);

        // Возвращаемся к списку
        await page.goto('https://dxbx.ru/index#app/list/invoice', { waitUntil: 'networkidle', timeout: 30000 });
        await page.waitForTimeout(5000);
      } catch (err) {
        console.error(`  ❌ Ошибка: ${err.message}`);
        deliveries.push({ ...inv, items: [] });
      }
    }

    // 5. Сохраняем результат
    fs.writeFileSync('data/deliveries.json', JSON.stringify(deliveries, null, 2));
    console.log(`💾 Сохранено ${deliveries.length} накладных`);

  } catch (error) {
    console.error('❌ Ошибка:', error.message);
    await page.screenshot({ path: 'debug/error.png', fullPage: true }).catch(() => {});
  } finally {
    await browser.close();
  }
})();

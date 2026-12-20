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

    // 3. Собираем список накладных
    const invoices = await page.evaluate(() => {
      const rows = Array.from(document.querySelectorAll('table tbody tr, .ant-table-tbody tr, [role="row"]'));
      return rows.map(row => {
        const cells = Array.from(row.querySelectorAll('td, [role="cell"]'));
        return {
          date: (cells[1]?.innerText || '').trim(),
          supplier: (cells[2]?.innerText || '').trim(),
          status: (cells[3]?.innerText || '').trim()
        };
      }).filter(d => d.date && d.supplier && d.date !== 'Дата');
    });

    console.log(`📊 Найдено накладных: ${invoices.length}`);

    // 4. Проходим по каждой накладной
    const deliveries = [];
    for (let i = 0; i < invoices.length; i++) {
      const inv = invoices[i];
      console.log(`🔍 Обработка ${i + 1}/${invoices.length}: ${inv.supplier}`);

      try {
        // Возвращаемся к списку и кликаем на накладную
        await page.goto('https://dxbx.ru/index#app/list/invoice', { waitUntil: 'networkidle', timeout: 30000 });
        await page.waitForTimeout(5000);

        // Находим строку с этой накладной и кликаем
        const rows = await page.$$('table tbody tr, .ant-table-tbody tr, [role="row"]');
        let clicked = false;
        for (const row of rows) {
          const text = await row.innerText();
          if (text.includes(inv.supplier) && text.includes(inv.date)) {
            await row.click();
            clicked = true;
            break;
          }
        }

        if (!clicked) {
          console.log(`  ⚠️ Не нашёл строку, пропускаем`);
          deliveries.push({ ...inv, items: [], invoiceNumber: '' });
          continue;
        }

        // Ждём перехода на страницу накладной
        await page.waitForTimeout(5000);
        await page.screenshot({ path: `debug/invoice-${i}.png`, fullPage: true });
        console.log(`  📸 Скриншот сохранён: invoice-${i}.png`);

        // Сохраняем HTML для анализа
        const html = await page.content();
        fs.writeFileSync(`debug/invoice-${i}.html`, html);

        // Собираем номер накладной из заголовка
        const invoiceNumber = await page.evaluate(() => {
          const h1 = document.querySelector('h1, h2, .invoice-title, [class*="title"]');
          return h1?.innerText?.match(/№\s*([\d\/]+)/)?.[1] || '';
        });

        // Собираем позиции (7 колонок: Номер, Номенклатура, Ед. изм., Кол. до, Кол. факт, Цена, Сумма)
        const items = await page.evaluate(() => {
          const rows = Array.from(document.querySelectorAll('table tbody tr, .ant-table-tbody tr, [role="row"]'));
          return rows.map(row => {
            const cells = Array.from(row.querySelectorAll('td, [role="cell"]'));
            return {
              number: (cells[0]?.innerText || '').trim(),
              name: (cells[1]?.innerText || '').trim(),
              unit: (cells[2]?.innerText || '').trim(),
              qtyExpected: (cells[3]?.innerText || '').trim(),
              qtyActual: (cells[4]?.innerText || '').trim(),
              price: (cells[5]?.innerText || '').trim(),
              total: (cells[6]?.innerText || '').trim()
            };
          }).filter(item => item.name);
        });

        deliveries.push({ ...inv, invoiceNumber, items });
        console.log(`  ✅ Позиций: ${items.length}, № ${invoiceNumber}`);

      } catch (err) {
        console.error(`  ❌ Ошибка: ${err.message}`);
        deliveries.push({ ...inv, items: [], invoiceNumber: '' });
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

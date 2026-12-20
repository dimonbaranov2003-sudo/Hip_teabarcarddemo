const { chromium } = require('playwright');
const fs = require('fs');

const MAX_INVOICES = 20;
const DAYS_BACK = 21;

function parseDate(s) {
  const m = s.match(/(\d{2})\.(\d{2})\.(\d{4})/);
  return m ? new Date(+m[3], +m[2] - 1, +m[1]) : null;
}

(async () => {
  console.log('🚀 Запуск...');
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });

  try {
    // Логин
    await page.goto('https://dxbx.ru/', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForSelector('#loginForm_login', { timeout: 20000 });
    await page.fill('#loginForm_login', process.env.DXBX_LOGIN);
    await page.fill('#loginForm_password', process.env.DXBX_PASSWORD);
    await page.click('[data-testid="page-login--btn-submit"]');
    await page.waitForTimeout(10000);
    console.log('🔐 Вошли');

    // Список
    await page.goto('https://dxbx.ru/index#app/list/invoice', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForTimeout(8000);
    console.log('📋 Список открыт');

    const invoices = await page.evaluate(() => {
      const rows = Array.from(document.querySelectorAll('table tbody tr, .ant-table-tbody tr'));
      return rows.map(row => {
        const cells = Array.from(row.querySelectorAll('td'));
        return {
          date: (cells[1]?.innerText || '').trim(),
          supplier: (cells[2]?.innerText || '').trim(),
          status: (cells[3]?.innerText || '').trim()
        };
      }).filter(d => d.date && d.supplier && d.date !== 'Дата');
    });
    console.log(`Всего: ${invoices.length}`);

    const cutoff = new Date(Date.now() - DAYS_BACK * 864e5);
    const toProcess = invoices
      .filter(inv => { const d = parseDate(inv.date); return d && d >= cutoff; })
      .slice(0, MAX_INVOICES);
    console.log(`К обработке: ${toProcess.length}`);

    const deliveries = [];
    for (let i = 0; i < toProcess.length; i++) {
      const inv = toProcess[i];
      console.log(`\n🔍 ${i + 1}/${toProcess.length}: ${inv.supplier} (${inv.date})`);

      try {
        // Клик по строке
        const clicked = await page.evaluate((target) => {
          const rows = Array.from(document.querySelectorAll('table tbody tr, .ant-table-tbody tr'));
          for (const row of rows) {
            const cells = Array.from(row.querySelectorAll('td'));
            if ((cells[1]?.innerText || '').trim() === target.date &&
                (cells[2]?.innerText || '').trim() === target.supplier) {
              row.click();
              return true;
            }
          }
          return false;
        }, inv);

        if (!clicked) { console.log('  ⚠️ строка не найдена'); continue; }

        // Ждём загрузки страницы накладной
        await page.waitForTimeout(8000);

        // Скриншот для диагностики
        await page.screenshot({ path: `debug/invoice-${i}.png`, fullPage: true });
        console.log(`  📸 Скриншот: invoice-${i}.png`);

        // Ищем номер накладной
        const invoiceNumber = await page.evaluate(() => {
          const m = document.body.innerText.match(/Накладная\s*№\s*([\d\/\-\.]+)/i);
          return m ? m[1] : '';
        });
        console.log(`  📄 № ${invoiceNumber || 'не найден'}`);

        // Ищем таблицу с позициями (по заголовку "Номенклатура")
        const items = await page.evaluate(() => {
          // Находим все таблицы
          const allTables = Array.from(document.querySelectorAll('table'));
          
          // Ищем таблицу где есть th с текстом "Номенклатура"
          let targetTable = null;
          for (const table of allTables) {
            const headers = Array.from(table.querySelectorAll('th'));
            if (headers.some(th => th.innerText.includes('Номенклатура'))) {
              targetTable = table;
              break;
            }
          }
          
          if (!targetTable) {
            console.log('Таблица с Номенклатурой не найдена');
            return [];
          }
          
          // Берём строки из tbody
          const rows = Array.from(targetTable.querySelectorAll('tbody tr'));
          console.log(`Найдено строк в таблице: ${rows.length}`);
          
          return rows.map(row => {
            const cells = Array.from(row.querySelectorAll('td'));
            return {
              number: (cells[0]?.innerText || '').trim(),
              name: (cells[1]?.innerText || '').trim(),
              unit: (cells[2]?.innerText || '').trim(),
              qtyExpected: (cells[3]?.innerText || '').trim(),
              qtyActual: (cells[4]?.innerText || '').trim(),
              price: (cells[5]?.innerText || '').trim(),
              total: (cells[6]?.innerText || '').trim()
            };
          }).filter(item => item.name && item.name !== 'Номенклатура');
        });

        console.log(`  ✅ Позиций: ${items.length}`);
        
        if (items.length > 0) {
          console.log(`  Пример: ${items[0].name} | ${items[0].unit} | ${items[0].qtyActual} | ${items[0].price} | ${items[0].total}`);
        }

        deliveries.push({ ...inv, invoiceNumber, items });

        // Возврат к списку
        await page.goBack({ waitUntil: 'domcontentloaded', timeout: 20000 }).catch(() => {});
        let ok = await page.$('table tbody tr, .ant-table-tbody tr');
        if (!ok) {
          await page.goto('https://dxbx.ru/index#app/list/invoice', { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
        }
        await page.waitForSelector('table tbody tr, .ant-table-tbody tr', { timeout: 15000 }).catch(() => {});
        await page.waitForTimeout(3000);

      } catch (err) {
        console.error(`  ❌ ${err.message}`);
        await page.goto('https://dxbx.ru/index#app/list/invoice', { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
        await page.waitForTimeout(5000);
      }
    }

    fs.writeFileSync('data/deliveries.json', JSON.stringify(deliveries, null, 2));
    console.log(`\n💾 Итого сохранено: ${deliveries.length} накладных`);

  } catch (e) {
    console.error('❌', e.message);
    await page.screenshot({ path: 'debug/error.png', fullPage: true }).catch(() => {});
  } finally {
    await browser.close();
  }
})();

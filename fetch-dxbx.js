const { chromium } = require('playwright');
const fs = require('fs');

const MAX_INVOICES = 50;   // не больше 50 за запуск
const DAYS_BACK = 21;      // только накладные за последние 3 недели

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
    console.log('🔐 Входим...');

    // Список накладных
    await page.goto('https://dxbx.ru/index#app/list/invoice', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForSelector('table tbody tr, .ant-table-tbody tr', { timeout: 30000 }).catch(() => {});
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
    console.log(`Всего в списке: ${invoices.length}`);

    const cutoff = new Date(Date.now() - DAYS_BACK * 864e5);
    const toProcess = invoices
      .filter(inv => { const d = parseDate(inv.date); return d && d >= cutoff; })
      .slice(0, MAX_INVOICES);
    console.log(`К обработке: ${toProcess.length}`);

    const deliveries = [];
    for (let i = 0; i < toProcess.length; i++) {
      const inv = toProcess[i];
      console.log(`🔍 ${i + 1}/${toProcess.length}: ${inv.supplier} (${inv.date})`);

      try {
        // Клик по нужной строке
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

        // Ждём таблицу позиций (по заголовку "Номенклатура")
        await page.waitForSelector('th:has-text("Номенклатура")', { timeout: 20000 }).catch(() => {});
        await page.waitForTimeout(4000);

        const invoiceNumber = await page.evaluate(() => {
          const m = document.body.innerText.match(/Накладная\s*№\s*([\d\/\-\.]+)/i);
          return m ? m[1] : '';
        });

        const items = await page.evaluate(() => {
          const tables = Array.from(document.querySelectorAll('table'));
          const target = tables.find(tb =>
            Array.from(tb.querySelectorAll('th')).some(th => th.innerText.includes('Номенклатура'))
          );
          if (!target) return [];
          return Array.from(target.querySelectorAll('tbody tr')).map(row => {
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
          }).filter(it => it.name && it.name !== 'Номенклатура');
        });

        deliveries.push({ ...inv, invoiceNumber, items });
        console.log(`  ✅ №${invoiceNumber}, позиций: ${items.length}`);

        // Возврат к списку: goBack, а если не помогло — полный goto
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
    console.log(`💾 Итого сохранено: ${deliveries.length} накладных`);

  } catch (e) {
    console.error('❌', e.message);
    await page.screenshot({ path: 'debug/error.png', fullPage: true }).catch(() => {});
  } finally {
    await browser.close();
  }
})();

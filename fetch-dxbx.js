const { chromium } = require('playwright');
const fs = require('fs');

(async () => {
  console.log('🚀 Запуск скрипта...');
  
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  
  try {
    // 1. Заходим на сайт
    console.log('📱 Открываем dxbx.ru...');
    await page.goto('https://dxbx.ru/', { waitUntil: 'networkidle', timeout: 60000 });
    
    // 2. Ждём появления формы логина
    console.log('🔐 Ищем форму логина...');
    await page.waitForSelector('#loginForm_login', { timeout: 15000 });
    console.log('✅ Форма найдена');
    
    // 3. Вводим логин
    console.log('⌨️ Вводим логин...');
    await page.fill('#loginForm_login', process.env.DXBX_LOGIN);
    
    // 4. Вводим пароль
    console.log('⌨️ Вводим пароль...');
    await page.fill('#loginForm_password', process.env.DXBX_PASSWORD);
    
    // 5. Кликаем кнопку входа
    console.log('🖱️ Нажимаем "Log in"...');
    await page.click('[data-testid="page-login--btn-submit"]');
    
    // 6. Ждём перехода (после логина URL меняется)
    console.log('⏳ Ожидаем загрузку после логина...');
    await page.waitForTimeout(8000);
    
    // 7. Переходим на страницу накладных
    console.log('📋 Переходим на накладные...');
    await page.goto('https://dxbx.ru/index#app/list/invoice', { waitUntil: 'networkidle', timeout: 60000 });
    await page.waitForTimeout(10000);
    
    // 8. Сохраняем скриншот для диагностики
    await page.screenshot({ path: 'debug/03-invoices-page.png', fullPage: true });
    console.log('📸 Скриншот накладных сохранён');
    
    // 9. Сохраняем HTML для анализа
    const html = await page.content();
    fs.writeFileSync('debug/invoices-page.html', html);
    console.log('💾 HTML накладных сохранён');
    
    // 10. Пробуем разные селекторы для таблицы
    console.log('🔍 Ищем таблицу с накладными...');
    const testSelectors = [
      'table tbody tr',
      '.ant-table-tbody tr',
      '[role="row"]',
      '.invoice-row',
      '.table-row',
      'div[class*="row"]',
      'tr'
    ];
    
    for (const sel of testSelectors) {
      const count = await page.$$eval(sel, els => els.length).catch(() => 0);
      console.log(`🔍 "${sel}" → ${count} элементов`);
    }
    
    // 11. Собираем данные
    const deliveries = await page.evaluate(() => {
      const rows = Array.from(document.querySelectorAll('table tbody tr, .ant-table-tbody tr, [role="row"]'));
      return rows.map(row => {
        const cells = row.querySelectorAll('td, [role="cell"]');
        return {
          date: cells[0]?.innerText.trim() || 'Не указано',
          supplier: cells[1]?.innerText.trim() || 'Не указано',
          number: cells[2]?.innerText.trim() || 'Не указано',
          status: cells[cells.length - 1]?.innerText.trim() || 'В обработке'
        };
      });
    });
    
    console.log(`📊 Найдено поставок: ${deliveries.length}`);
    
    // 12. Сохраняем результат
    fs.writeFileSync('data/deliveries.json', JSON.stringify(deliveries, null, 2));
    console.log('💾 Данные сохранены в data/deliveries.json');
    
  } catch (error) {
    console.error('❌ Ошибка:', error.message);
    await page.screenshot({ path: 'debug/error.png', fullPage: true }).catch(() => {});
  } finally {
    await browser.close();
    console.log('🏁 Скрипт завершён');
  }
})();

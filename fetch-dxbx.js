const { chromium } = require('playwright');
const fs = require('fs');

(async () => {
  console.log('🚀 Запуск диагностики...');
  
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  
  try {
    // 1. Заходим на сайт
    console.log('📱 Открываем dxbx.ru...');
    await page.goto('https://dxbx.ru/', { waitUntil: 'networkidle', timeout: 60000 });
    
    // Сохраняем скриншот страницы логина
    await page.screenshot({ path: 'debug/01-login-page.png', fullPage: true });
    console.log('📸 Скриншот логина сохранён');
    
    // 2. Логируемся (пробуем разные селекторы)
    console.log('🔐 Ищем поля ввода...');
    const loginSelectors = [
      'input[name="login"]', 'input[type="email"]', 
      'input[placeholder*="логин" i]', 'input[placeholder*="email" i]',
      'input[placeholder*="почт" i]', '.login-form input:first-of-type'
    ];
    
    let loginFilled = false;
    for (const sel of loginSelectors) {
      const el = await page.$(sel);
      if (el) {
        await el.fill(process.env.DXBX_LOGIN);
        console.log(`✅ Логин введён через селектор: ${sel}`);
        loginFilled = true;
        break;
      }
    }
    
    const passSelectors = ['input[type="password"]', 'input[name="password"]'];
    let passFilled = false;
    for (const sel of passSelectors) {
      const el = await page.$(sel);
      if (el) {
        await el.fill(process.env.DXBX_PASSWORD);
        console.log(`✅ Пароль введён через селектор: ${sel}`);
        passFilled = true;
        break;
      }
    }
    
    if (!loginFilled || !passFilled) {
      console.log('❌ Не нашёл поля логина/пароля!');
      // Сохраняем HTML для анализа
      const html = await page.content();
      fs.writeFileSync('debug/login-page.html', html);
      return;
    }
    
    // 3. Кликаем кнопку входа
    const submitSelectors = [
      'button[type="submit"]', 
      'button:has-text("Войти")', 
      'button:has-text("Вход")',
      'button:has-text("Sign in")'
    ];
    for (const sel of submitSelectors) {
      const el = await page.$(sel);
      if (el) {
        await el.click();
        console.log(`✅ Клик по кнопке: ${sel}`);
        break;
      }
    }
    
    await page.waitForTimeout(8000);
    await page.screenshot({ path: 'debug/02-after-login.png', fullPage: true });
    console.log('📸 Скриншот после логина сохранён');
    console.log('🔗 Текущий URL:', page.url());
    
    // 4. Идём на страницу накладных
    console.log('📋 Переходим на накладные...');
    await page.goto('https://dxbx.ru/index#app/list/invoice', { waitUntil: 'networkidle', timeout: 60000 });
    await page.waitForTimeout(10000);
    
    await page.screenshot({ path: 'debug/03-invoices-page.png', fullPage: true });
    console.log('📸 Скриншот накладных сохранён');
    
    // 5. Сохраняем HTML страницы для анализа
    const html = await page.content();
    fs.writeFileSync('debug/invoices-page.html', html);
    console.log('💾 HTML накладных сохранён');
    
    // 6. Пробуем собрать данные разными селекторами
    const testSelectors = [
      'table tbody tr',
      '.ant-table-tbody tr',
      '[role="row"]',
      '.invoice-row',
      '.table-row',
      'div[class*="row"]'
    ];
    
    for (const sel of testSelectors) {
      const count = await page.$$eval(sel, els => els.length).catch(() => 0);
      console.log(`🔍 Селектор "${sel}" нашёл ${count} элементов`);
    }
    
    // 7. Сохраняем результат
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
    
    console.log(`📊 Итого найдено: ${deliveries.length} строк`);
    fs.writeFileSync('data/deliveries.json', JSON.stringify(deliveries, null, 2));
    
  } catch (error) {
    console.error('❌ Ошибка:', error.message);
    await page.screenshot({ path: 'debug/error.png', fullPage: true }).catch(() => {});
  } finally {
    await browser.close();
  }
})();

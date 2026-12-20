const { chromium } = require('playwright');
const fs = require('fs');

(async () => {
  console.log('🚀 Запуск скрипта получения данных из DocsInBox...');
  
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  
  try {
    // Заходим на сайт
    console.log('📱 Открываем dxbx.ru...');
    await page.goto('https://dxbx.ru/', { waitUntil: 'networkidle' });
    
    // Вводим логин и пароль
    console.log('🔐 Вводим учетные данные...');
    await page.fill('input[name="login"], input[type="email"], input[placeholder*="логин" i], input[placeholder*="email" i]', process.env.DXBX_LOGIN);
    await page.fill('input[name="password"], input[type="password"]', process.env.DXBX_PASSWORD);
    
    // Нажимаем кнопку входа
    await page.click('button[type="submit"], button:has-text("Войти"), button:has-text("Вход")');
    
    // Ждем загрузки
    console.log('⏳ Ожидаем загрузку...');
    await page.waitForTimeout(5000);
    
    // Переходим на страницу накладных
    console.log('📋 Переходим на страницу накладных...');
    await page.goto('https://dxbx.ru/index#app/list/invoice', { waitUntil: 'networkidle' });
    await page.waitForTimeout(5000);
    
    // Собираем данные из таблицы
    console.log('🔍 Собираем данные...');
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
    
    console.log(`✅ Найдено ${deliveries.length} поставок`);
    
    // Сохраняем в JSON
    fs.writeFileSync('data/deliveries.json', JSON.stringify(deliveries, null, 2));
    console.log('💾 Данные сохранены в data/deliveries.json');
    
  } catch (error) {
    console.error('❌ Ошибка:', error.message);
    // Создаем пустой файл, чтобы сайт не падал
    fs.writeFileSync('data/deliveries.json', JSON.stringify([], null, 2));
  } finally {
    await browser.close();
    console.log('🏁 Скрипт завершен');
  }
})();

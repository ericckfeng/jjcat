// 報告的鈉和糖：新記的存在記錄上；以前的記錄從原本的食物回頭算；每日總表每一列格子數一樣（欄位不錯位）
import { test, expect } from '@playwright/test';
import { openApp, appState, closeScreens } from './helpers.mjs';

test('報告列平均鈉、糖和每天的欄位；超過 2400 mg 標紅；以前沒存的從衛福部資料回頭算', async ({ page }) => {
  await page.addInitScript(() => {
    if (localStorage.getItem('diet_tracker_v2')) return;
    const iso = (n) => { const d = new Date(); d.setHours(12); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
    localStorage.setItem('diet_tracker_v2', JSON.stringify({
      targets: { kcal: 1600, p: 80, c: 200, f: 53, ex: {} }, targetsAt: 1,
      logs: {
        // 新的記錄：存了鈉、糖
        [iso(-1)]: [{ id: 'n1', name: '泡麵', kcal: 450, meal: 'lunch', p: 9, c: 60, f: 19, na: 2600, sugar: 4, multiplier: 1, updatedAt: 1 }],
        // 以前的記錄：衛福部的開心果 30 克，沒存鈉、糖 → 回頭算 139 mg、1.9 g
        [iso(-2)]: [{ id: 'o1', name: '開心果 30g', kcal: 172, meal: 'snack', p: 6.7, c: 6, f: 15.8, foodId: 'C0710101', grams: 30, multiplier: 1, updatedAt: 1 },
          { id: 'o2', name: '拍照待查', kcal: 0, meal: 'lunch', pending: true, multiplier: 1, updatedAt: 1 }]
      },
      meta: { welcomed: true }
    }));
  });
  await openApp(page);
  await page.click('.mobile-nav-tab[data-tab=report]');
  await page.click('[data-days="7"]');
  await page.click('#genReportBtn');
  const rpt = page.locator('#reportArea');
  await expect(rpt).toContainText('平均鈉');
  await expect(rpt).toContainText('1,370 mg');   // (2600 + 139) / 2 天
  await expect(rpt).toContainText('建議不超過 2,400 mg');
  await expect(rpt).toContainText('平均糖');
  await expect(rpt.locator('th', { hasText: '鈉(mg)' })).toHaveCount(1);
  await expect(rpt.locator('td.over', { hasText: '2,600' })).toHaveCount(1);
  await expect(rpt.locator('td', { hasText: /^139$/ })).toHaveCount(1);
  // 每一列的格子數都和標題一樣
  const counts = await rpt.locator('table').first().evaluate(t => [...t.rows].map(r => [...r.cells].length));
  expect(new Set(counts).size).toBe(1);
  // 以前的記錄沒有被改（讀的時候算）
  const old = (await appState(page)).logs;
  expect(Object.values(old).flat().find(x => x.id === 'o1').na).toBeUndefined();
});

test('營養標示填了糖、鈉：記下來存在記錄上', async ({ page }) => {
  await openApp(page);
  await page.click('[data-screen=scr-manual]');
  await page.fill('#foodNameInput', '洋芋片');
  await page.click('#add-lb summary');
  await page.fill('#add-lb-g', '30');
  await page.fill('#add-lb-kcal', '160');
  await page.fill('#add-lb-sugar', '1');
  await page.fill('#add-lb-na', '150');
  await page.fill('#add-lb-eat', '45');
  await expect(page.locator('#add-lb-out')).toContainText('鈉 225 毫克');
  await page.click('#scr-manual .scr-foot button');
  const d = await page.evaluate(() => window.__dietApp.ui.date);
  const it = (await appState(page)).logs[d][0];
  expect([it.kcal, it.sugar, it.na]).toEqual([240, 1.5, 225]);
});

test('每日餐點明細：每一筆和每天的 P／C／F 佔比；有鈉、糖資料的前面標 ◆；每天的鈉、糖合計', async ({ page }) => {
  await page.addInitScript(() => {
    if (localStorage.getItem('diet_tracker_v2')) return;
    const iso = (n) => { const d = new Date(); d.setHours(12); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
    localStorage.setItem('diet_tracker_v2', JSON.stringify({
      logs: { [iso(-1)]: [
        { id: 'n1', name: '泡麵', kcal: 450, meal: 'lunch', p: 9, c: 60, f: 19, na: 2600, sugar: 4, multiplier: 1, updatedAt: 1 },
        { id: 'n2', name: '茶葉蛋', kcal: 75, meal: 'lunch', p: 7, c: 0, f: 5, ex: { prot: 1 }, exRule: true, multiplier: 1, updatedAt: 1 }
      ] },
      meta: { welcomed: true }
    }));
  });
  await openApp(page);
  await page.click('.mobile-nav-tab[data-tab=report]');
  await page.click('[data-days="7"]');
  await page.click('#genReportBtn');
  const rpt = page.locator('#reportArea');
  await expect(rpt).toContainText('◆＝有鈉、糖的資料');
  // 泡麵：P 9×4=36、C 240、F 171 → 8%／54%／38%
  const noodle = rpt.locator('.item', { hasText: '泡麵' });
  await expect(noodle).toContainText('◆');
  await expect(noodle).toContainText('P9(8%) C60(54%) F19(38%)');
  await expect(noodle).toContainText('鈉2,600mg 糖4g');
  await expect(rpt.locator('.item', { hasText: '茶葉蛋' })).not.toContainText('◆');
  await expect(rpt.locator('.item', { hasText: '茶葉蛋' })).toContainText('豆魚蛋肉1（換算）');
  await expect(rpt.locator('.day')).toContainText('◆ 鈉 2,600 mg・糖 4 g');
  await expect(rpt.locator('.day')).toContainText('鈉超過 2,400');
  await expect(rpt).toContainText('1 筆是依蛋白質、碳水、脂肪換算的');
});

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAAMBgEB1JqCEwAAAABJRU5ErkJggg==', 'base64');
const gem = (obj) => ({ status: 200, contentType: 'application/json', body: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] }) });
const withKey = (page) => page.addInitScript(() => { if (!localStorage.getItem('diet_tracker_v2')) localStorage.setItem('diet_tracker_v2', JSON.stringify({ meta: { welcomed: true, ai: { key: 'k' } } })); });
for (const serving of [30, null]) {
  test('AI 讀營養標示（' + (serving ? '有每份克數：照克數算，吃 60 克' : '沒寫克數：只能照份數，吃 2 份') + '）：糖、鈉填進營養素欄位、看得到，跟著換算', async ({ page }) => {
    await page.route('https://generativelanguage.googleapis.com/**', (r) => r.fulfill(gem({ found: true, name: '餅乾', serving_g: serving, kcal: 132, protein: 2.7, fat: 4.8, carbs: 19.6, sugar: 1.2, sodium_mg: 150 })));
    await withKey(page);
    await openApp(page);
    await page.click('[data-screen=scr-manual]');
    await page.click('#add-lb summary');
    await page.setInputFiles('#add-lb-file', { name: 'l.png', mimeType: 'image/png', buffer: PNG });
    await expect(page.locator('#add-sugar')).toHaveValue('1.2');
    await expect(page.locator('#add-na')).toHaveValue('150');
    await expect(page.locator('#add-sugar')).toBeVisible();
    if (serving) {
      await expect(page.locator('#portionWrap')).toBeHidden();   // 有克數：不用選份數
      await page.fill('#add-lb-eat', '60');
    } else {
      await expect(page.locator('#portionWrap')).toBeVisible();   // 標示沒有克數：只能照份數
      await page.click('[data-portion="2"]');
    }
    await page.click('[form=addFoodForm][type=submit]');
    await expect(page.locator('#scr-manual')).toBeHidden();
    const d = await page.evaluate(() => window.__dietApp.ui.date);
    const it = (await appState(page)).logs[d][0];
    expect([it.kcal, it.sugar, it.na]).toEqual([264, 2.4, 300]);
  });
}

test('拍照記 → AI 幫我算：拍到包裝的營養標示，糖、鈉也記下來；改份量跟著換算', async ({ page }) => {
  await page.route('https://generativelanguage.googleapis.com/**', (r) => r.fulfill(gem({ items: [{ name: '洋芋片', grams: 45, kcal: 240, protein: 3, carbs: 25, fat: 14, sugar: 1.5, sodium_mg: 225 }], note: '' })));
  await withKey(page);
  await openApp(page);
  await page.click('[data-screen=scr-photo]');
  await page.click('[data-snap=ai]');
  await page.fill('#photoQuickName', '洋芋片');
  await page.click('#photoQuickSave');
  await expect(page.locator('#aiResults .pick-row')).toHaveCount(1);
  await page.click('#aiAddBtn');
  await page.click('#foodCartSaveBtn');
  const d = await page.evaluate(() => window.__dietApp.ui.date);
  const it = (await appState(page)).logs[d][0];
  expect([it.name, it.sugar, it.na]).toEqual(['洋芋片 45g', 1.5, 225]);
  // 修改記錄：欄位看得到；改成 90 克，糖、鈉加倍
  await page.click(`[data-edit-id="${it.id}"]`);
  await expect(page.locator('#edit-na')).toHaveValue('225');
  await page.fill('#editPortionInput', '90');
  await expect(page.locator('#edit-na')).toHaveValue('450');
  await page.click('#editLogForm [type=submit]');
  const after = (await appState(page)).logs[d][0];
  expect([after.sugar, after.na]).toEqual([3, 450]);
});

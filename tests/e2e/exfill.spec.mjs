// 用 AI 補六大類份數：記錄、我的食物（貼回答／Gemini）；拍營養標示時 AI 順便估份數
import { test, expect } from '@playwright/test';
import { openApp, appState } from './helpers.mjs';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAAMBgEB1JqCEwAAAABJRU5ErkJggg==', 'base64');
const HEAD = '編號,全穀雜糧(份),豆魚蛋肉(份),蔬菜(份),水果(份),乳品(份),油脂與堅果種子(份)';
const reply = (obj) => ({ status: 200, contentType: 'application/json', body: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] }) });

function seed(page, meta = {}) {
  return page.addInitScript((meta) => {
    if (localStorage.getItem('diet_tracker_v2')) return;
    const iso = (n) => { const d = new Date(); d.setHours(12); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
    localStorage.setItem('diet_tracker_v2', JSON.stringify({
      logs: { [iso(-1)]: [
        { id: 'a', name: '洋芋片 45g', kcal: 240, grams: 45, p: 3, c: 25, f: 14, multiplier: 1, updatedAt: 1 },
        { id: 'b', name: '白飯', kcal: 280, ex: { grain: 4 }, multiplier: 1, updatedAt: 1 },
        { id: 'c', name: '某便當', kcal: 700, multiplier: 1, updatedAt: 1 }
      ] },
      customFoods: [{ id: 'cf1', name: '蘇打餅', serving: { g: 30 }, per100g: { kcal: 440, p: 9, f: 16, c: 65 }, updatedAt: 1 }],
      meta: { welcomed: true, ...meta }
    }));
  }, meta);
}
async function openExfill(page) {
  await page.click('.mobile-nav-tab[data-tab=report]');
  await page.click('[data-screen=scr-exfill]');
  await expect(page.locator('#scr-exfill')).toBeVisible();
}
const entry = async (page, id) => Object.values((await appState(page)).logs).flat().find(x => x.id === id);

test('沒有 Key：清單複製給自己的 AI → 貼回答 → 看過、勾選才套用；份數和熱量差很多的預設不勾；套用過的不再列', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await seed(page);
  await openApp(page);
  await openExfill(page);
  await expect(page.locator('[data-exfill-src=log]')).toHaveText('最近 30 天的記錄（2）');
  await expect(page.locator('#exfillList .pick-row')).toHaveCount(2);
  await expect(page.locator('#exfillGoBtn')).toHaveText('📤 傳給我的 AI App（2 筆）');
  await page.click('#exfillGoBtn');
  await expect(page.locator('#exfillPaste')).toBeVisible();
  const prompt = await page.evaluate(() => navigator.clipboard.readText());
  expect(prompt).toContain('1,洋芋片 45g,45 g,240,3,25,14');
  expect(prompt).toContain('2,某便當,,700');
  // 第 2 筆 AI 只給 1 份全穀（70 大卡）：和 700 大卡差很多 → 預設不勾
  await page.fill('#exfillPasteText', '```csv\n' + HEAD + '\n1,1.5,0,0,0,0,2\n2,1,0,0,0,0,0\n```');
  await page.click('#exfillReadBtn');
  await expect(page.locator('[data-exfill-no="1"]')).toBeChecked();
  await expect(page.locator('[data-exfill-no="2"]')).not.toBeChecked();
  await expect(page.locator('#exfillList')).toContainText('全穀 1.5・油脂 2');
  await expect(page.locator('#exfillList')).toContainText('差很多');
  await page.click('#exfillApplyBtn');
  await expect(page.locator('#exfillNote')).toContainText('已補上 1 筆');
  expect(await entry(page, 'a')).toMatchObject({ ex: { grain: 1.5, oil: 2 }, exAi: true });
  expect((await entry(page, 'c')).ex).toBeUndefined();
  await expect(page.locator('#exfillList .pick-row')).toHaveCount(1);   // 剩便當
  // 報告註明有幾筆是 AI 估的
  await page.click('#scr-exfill [data-back]');
  await page.click('[data-days="7"]');
  await page.click('#genReportBtn');
  await expect(page.locator('#reportArea')).toContainText('六大類份數有 1 筆是 AI 依食物代換表估的');
});

test('有 Key：直接問 Gemini；我的食物補的份數換成每 100 克', async ({ page }) => {
  const calls = [];
  await page.route('https://generativelanguage.googleapis.com/**', (route) => {
    calls.push(JSON.parse(route.request().postData()));
    return route.fulfill(reply({ items: [{ no: 1, grain: 1.5, protein: 0, oil: 1 }] }));
  });
  await seed(page, { ai: { key: 'AIzaTEST' } });
  await openApp(page);
  await openExfill(page);
  await page.click('[data-exfill-src=mine]');
  await expect(page.locator('#exfillGoBtn')).toHaveText('請 AI 估（1 筆）');
  await page.click('#exfillGoBtn');
  await expect(page.locator('[data-exfill-no="1"]')).toBeChecked();
  expect(calls[0].generationConfig.responseSchema.properties.items).toBeTruthy();
  expect(calls[0].contents[0].parts[0].text).toContain('1,蘇打餅,30 g,132');
  await page.click('#exfillApplyBtn');
  const f = (await appState(page)).customFoods.find(x => x.id === 'cf1');
  expect(f).toMatchObject({ exPer100g: { grain: 5, oil: 3.3 }, exAi: true });   // 一份 30 克 → 每 100 克
});

test('拍營養標示：AI 順便估一份的六大類份數，照吃的量換算填進去，記錄標 AI 估', async ({ page }) => {
  await page.route('https://generativelanguage.googleapis.com/**', (route) => route.fulfill(reply({
    found: true, name: '高纖蘇打餅', serving_g: 30, kcal: 132, protein: 2.7, fat: 4.8, carbs: 19.6, exchanges: { grain: 1.5, oil: 1 }
  })));
  await seed(page, { ai: { key: 'AIzaTEST' } });
  await openApp(page);
  const today = await page.evaluate(() => window.__dietApp.ui.date);
  await page.click('[data-screen=scr-manual]');
  await page.click('#add-lb summary');
  await page.setInputFiles('#add-lb-file', { name: 'l.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.locator('#add-ex-grain')).toHaveValue('1.5');
  await expect(page.locator('#add-lb-out')).toContainText('六大類（AI 估）全穀 1.5・油脂 1');
  await page.fill('#add-lb-eat', '45');
  await expect(page.locator('#add-ex-grain')).toHaveValue('2.3');
  await page.click('[form=addFoodForm][type=submit]');
  await expect(page.locator('#scr-manual')).toBeHidden();
  const it = (await appState(page)).logs[today].find(x => x.name === '高纖蘇打餅');
  expect(it).toMatchObject({ ex: { grain: 2.3, oil: 1.5 }, exAi: true, grams: 45, label: { g: 100, servingG: 30, ex: { grain: 5, oil: 3.3 } } });   // 標示存成每 100 克
});

test('不用 AI：依營養素換算；類別照名稱猜、可以改，份數跟著重算；沒有營養素的算不出來；標「換算」', async ({ page }) => {
  await seed(page);
  await openApp(page);
  await openExfill(page);
  await page.click('#exfillRuleBtn');
  // 洋芋片（P3 C25 F14）照名稱猜「主食・點心」：全穀 1.5、油脂 3
  await expect(page.locator('[data-exfill-cat="1"]')).toHaveValue('grain');
  await expect(page.locator('#exfillList .pick-row').first()).toContainText('全穀 1.5・油脂 3');
  await expect(page.locator('#exfillList')).toContainText('沒有蛋白質、碳水、脂肪，算不出來');
  await expect(page.locator('[data-exfill-no="2"]')).toBeDisabled();
  // 改成「油脂・堅果」：只有油脂 3
  await page.selectOption('[data-exfill-cat="1"]', 'oil');
  await expect(page.locator('#exfillList .pick-row').first()).toContainText('油脂 3');
  await expect(page.locator('#exfillList .pick-row').first()).not.toContainText('全穀');
  await page.click('#exfillApplyBtn');
  await expect(page.locator('#exfillNote')).toContainText('依營養素換算');
  expect(await entry(page, 'a')).toMatchObject({ ex: { oil: 3 }, exRule: true });
});

test('自己輸入：填了蛋白質、碳水、脂肪，按「依營養素估份數」（類別照名稱猜）', async ({ page }) => {
  await openApp(page);
  await page.click('[data-screen=scr-manual]');
  await page.fill('#foodNameInput', '鮮奶 240ml');
  await page.click('#addMore > summary');
  await page.click('#addNutrDetails > summary');
  await page.fill('#add-p', '8');
  await page.fill('#add-c', '12');
  await page.fill('#add-f', '8');
  await page.click('[data-ex-rule=add]');
  await expect(page.locator('#add-excat')).toHaveValue('dairy');
  await expect(page.locator('#add-ex-dairy')).toHaveValue('1');
  await expect(page.locator('#add-ex-oil')).toHaveValue('1');
});

test('我的資料庫：沒份數的依營養素換算 → 存成自己的版本（原本的藏起來、資料庫不改）；沒有資料庫就不出現', async ({ page }) => {
  await page.addInitScript(() => {
    if (localStorage.getItem('diet_tracker_v2')) return;
    localStorage.setItem('diet_tracker_v2', JSON.stringify({
      foodPacks: [{ id: 'pk1', name: '三總外食', updatedAt: 1, foods: [
        { id: 'f1', name: '肉圓', brand: '彰化', serving: { g: 150 }, per100g: { kcal: 180, p: 5, c: 25, f: 7 } },
        { id: 'f2', name: '白飯', serving: { g: 200 }, per100g: { kcal: 183, p: 3.1, c: 41, f: 0.3 }, exPer100g: { grain: 2 } }
      ] }],
      meta: { welcomed: true }
    }));
  });
  await openApp(page);
  await openExfill(page);
  await expect(page.locator('[data-exfill-src=pack]')).toHaveText('我的資料庫（1）');
  await page.click('[data-exfill-src=pack]');
  await expect(page.locator('#exfillList')).toContainText('彰化 肉圓');
  await page.click('#exfillRuleBtn');
  // 一份 150 克：P 7.5、C 37.5、F 10.5 → 主食：全穀 2.5、豆魚蛋肉 0.5、油脂 1.5
  await expect(page.locator('#exfillList')).toContainText('全穀 2.5・豆魚蛋肉 0.5・油脂 1.5');
  await page.click('#exfillApplyBtn');
  await expect(page.locator('#exfillNote')).toContainText('存成你自己的版本');
  const st = await appState(page);
  expect(st.foodPacks[0].foods[0].exPer100g).toBeUndefined();   // 資料庫原本的不改
  const mine = st.customFoods.find(f => f.replaces === 'f1');
  expect(mine).toMatchObject({ packId: 'pk1', name: '肉圓', brand: '彰化', exRule: true, exPer100g: { grain: 1.7, prot: 0.3, oil: 1 } });
  await expect(page.locator('[data-exfill-src=pack]')).toHaveText('我的資料庫（0）');
});

test('沒有自己匯入的資料庫：「我的資料庫」不出現', async ({ page }) => {
  await seed(page);
  await openApp(page);
  await openExfill(page);
  await expect(page.locator('[data-exfill-src=pack]')).toBeHidden();
});

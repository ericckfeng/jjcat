// AI 辨識：Gemini API 用假的回應（不連真的網路、不用真的 Key）
import { test, expect } from '@playwright/test';
import { openApp, appState, closeScreens, openSettings } from './helpers.mjs';

// 2×2 的 PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAAMBgEB1JqCEwAAAABJRU5ErkJggg==', 'base64');
const photo = { name: 'meal.png', mimeType: 'image/png', buffer: PNG };
const KEY = 'AIzaTEST-KEY-123';

const reply = (obj) => ({ status: 200, contentType: 'application/json', body: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] }) });
const MEAL = { items: [
  { name: '白飯', grams: 200, kcal: 364, protein: 6.2, carbs: 80.1, fat: 0.6, exchanges: { grain: 4 } },
  { name: '滷雞腿', grams: 150, kcal: 330, protein: 30, carbs: 2, fat: 22, exchanges: { protein: 3.5, oil: 1 } },
  { name: '炒高麗菜', grams: 100, kcal: 60, protein: 1.3, carbs: 5, fat: 4, exchanges: { vegetable: 1, oil: 0.8 } }
], note: '' };

async function mockGemini(page, handler) {
  const calls = [];
  await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
    const req = route.request();
    const body = JSON.parse(req.postData() || '{}');
    calls.push({ url: req.url(), headers: req.headers(), body });
    await route.fulfill(handler(body, calls.length));
  });
  return calls;
}
// 拍照記：拍照／寫一句 → 存起來（待查）→ 這一筆怎麼算 →「AI 幫我算」
async function photoToAi(page, { meal, file, text } = {}) {
  await page.click('[data-screen=scr-photo]');
  if (meal) await page.click(`#scr-photo [data-meal=${meal}]`);
  await page.click('[data-snap=ai]');
  await expect(page.locator('#scr-snap')).toBeVisible();
  await expect(page.locator('#photoQuickSave')).toHaveText('交給 AI 算');
  if (file) { await page.setInputFiles('#photoQuickInput', file); await expect(page.locator('#pq-photos img')).toHaveCount(1); }
  if (text) await page.fill('#photoQuickName', text);
  await page.click('#photoQuickSave');
  await expect(page.locator('#scr-ai')).toBeVisible();
}
// 拍照記「這一餐怎麼記」的「AI 幫我算」有沒有出現（看完關掉）
async function aiChoiceShown(page) {
  await page.click('[data-screen=scr-photo]');
  await expect(page.locator('#scr-photo')).toBeVisible();
  const shown = await page.locator('#snapAiBtn').isVisible();
  await closeScreens(page);
  return shown;
}
async function enableAi(page) {
  await openSettings(page, '#aiSetupBtn');
  await page.fill('#aiKeyInput', KEY);
  await page.click('#aiKeySaveBtn');
  await expect(page.locator('#aiKeyStatus')).toContainText('成功');
  await closeScreens(page);
}

test('預設關閉：首頁沒有 AI，拍營養標示只存照片、不會連到 Gemini', async ({ page }) => {
  const calls = await mockGemini(page, () => reply({}));
  await openApp(page);
  await expect(page.locator('#aiTile')).toHaveCount(0);   // 首頁沒有 AI 格子了（併進拍照記）
  expect(await aiChoiceShown(page)).toBe(false);
  await page.click('[data-screen=scr-manual]');
  await page.click('#add-lb summary');
  await expect(page.locator('[data-lb-photo-text=add]')).not.toContainText('AI');
  await page.setInputFiles('#add-lb-file', photo);
  await expect(page.locator('#add-photos .ph')).toHaveCount(1);
  expect(calls).toHaveLength(0);
});

test('設定：Key 不對會說明；對的 Key 開啟，只存在本機，不進備份／同步檔；可以關閉刪除', async ({ page }) => {
  const calls = await mockGemini(page, (body, n) => n === 1
    ? { status: 400, contentType: 'application/json', body: JSON.stringify([{ error: { code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT', details: [{ reason: 'API_KEY_INVALID' }] } }]) }
    : reply({ ok: true }));
  await openApp(page);
  await openSettings(page, '#aiSetupBtn');
  await page.fill('#aiKeyInput', 'wrong');
  await page.click('#aiKeySaveBtn');
  await expect(page.locator('#aiKeyStatus')).toContainText('這把 Key 不能用');
  await page.fill('#aiKeyInput', KEY);
  await page.click('#aiKeySaveBtn');
  await expect(page.locator('#aiKeyStatus')).toContainText('成功');
  expect(calls[1].headers['x-goog-api-key']).toBe(KEY);
  expect(calls[1].url).toMatch(/gemini-flash-latest:generateContent$/);
  // Key 在本機 meta，不在要同步／備份的資料裡
  expect((await appState(page)).meta.ai.key).toBe(KEY);
  const payload = await page.evaluate(() => JSON.stringify(window.__dietApp.exportPayload()));
  expect(payload).not.toContain(KEY);
  expect(payload).not.toContain('"meta"');
  await closeScreens(page);
  expect(await aiChoiceShown(page)).toBe(true);
  // 關閉
  await openSettings(page, '#aiSetupBtn');
  await page.click('#aiOffBtn');
  expect((await appState(page)).meta.ai).toBeUndefined();
  await closeScreens(page);
  expect(await aiChoiceShown(page)).toBe(false);
});

test('拍一餐：拍照記先存成待查 → AI 幫我算（有 Key 自動開始）→ 取消一樣 → 購物車改克數 → 記到午餐，換掉那一筆待查（照片留在第一樣）', async ({ page }) => {
  const errors = [];
  const calls = await mockGemini(page, (body) => body.contents[0].parts[0].text.includes('{"ok": true}') ? reply({ ok: true }) : reply(MEAL));
  await openApp(page, { errors });
  const today = await page.evaluate(() => window.__dietApp.ui.date);
  await enableAi(page);
  await photoToAi(page, { meal: 'lunch', file: photo });
  const pendingId = (await appState(page)).logs[today][0].id;
  await expect(page.locator('#aiPhotoWrap')).toBeVisible();
  await expect(page.locator('#aiResults .pick-row')).toHaveCount(3);   // 不用再按，直接認
  const req = calls[calls.length - 1].body;
  expect(req.contents[0].parts[1].inline_data.mime_type).toBe('image/jpeg');
  expect(req.generationConfig.responseMimeType).toBe('application/json');
  await expect(page.locator('#aiAddBtn')).toHaveText('加入這一餐（3 樣）');
  await page.locator('[data-ai-item="2"]').uncheck();
  await expect(page.locator('#aiAddBtn')).toHaveText('加入這一餐（2 樣）');
  await page.click('#aiAddBtn');
  await expect(page.locator('#scr-food')).toBeVisible();
  await expect(page.locator('#scr-ai')).toBeHidden();
  await expect(page.locator('#foodCart li')).toHaveCount(2);
  await expect(page.locator('#foodCartSaveBtn')).toHaveText('記到午餐（2 樣）');
  // 白飯改成 150 g：營養素和六大類等比例
  await page.locator('#foodCart li', { hasText: '白飯' }).locator('[data-cart-edit]').click();
  await page.fill('#gramsInput', '150');
  await expect(page.locator('#gramsResult')).toContainText('273');
  await page.click('#gramsSaveBtn');
  await page.click('#foodCartSaveBtn');
  await expect(page.locator('#scr-food')).toBeHidden();
  const list = (await appState(page)).logs[today];
  expect(list).toHaveLength(2);   // 待查那一筆被換掉，不會多一筆 0 大卡的
  const rice = list.find(x => x.name.startsWith('白飯'));
  expect(rice).toMatchObject({ id: pendingId, name: '白飯 150g', kcal: 273, grams: 150, ai: 'photo', meal: 'lunch', ex: { grain: 3 }, exAi: true, pending: false, hasPhoto: true });   // 份數是 AI 估的
  expect(rice.foodId).toBeUndefined();
  const chicken = list.find(x => x.name.startsWith('滷雞腿'));
  expect(chicken).toMatchObject({ kcal: 330, ex: { prot: 3.5, oil: 1 } });
  expect(list.filter(x => x.hasPhoto)).toHaveLength(1);
  expect(list[0].groupId).toBe(list[1].groupId);
  // 復原：放回待查那一筆
  await page.click('#toastAction');
  const back = (await appState(page)).logs[today];
  expect(back.map(x => [x.id, x.pending])).toEqual([[pendingId, true]]);
  expect(errors).toEqual([]);
});

test('用打字：沒有照片也可以；額度用完時說明這一筆已經存成待查', async ({ page }) => {
  let quota = false;
  const calls = await mockGemini(page, (body) => {
    if (body.contents[0].parts[0].text.includes('{"ok": true}')) return reply({ ok: true });
    return quota ? { status: 429, contentType: 'application/json', body: JSON.stringify({ error: { code: 429, status: 'RESOURCE_EXHAUSTED' } }) } : reply({ items: [MEAL.items[0]], note: '' });
  });
  await openApp(page);
  await enableAi(page);
  // 什麼都沒拍、沒寫不能存
  await page.click('[data-screen=scr-photo]');
  await page.click('[data-snap=ai]');
  await page.click('#photoQuickSave');
  await expect(page.locator('#toast')).toContainText('請先拍照，或寫下吃了什麼');
  await expect(page.locator('#scr-pendcalc')).toBeHidden();
  await page.click('#toastAction');
  await closeScreens(page);
  await photoToAi(page, { text: '一碗白飯' });
  await expect(page.locator('#aiResults .pick-row')).toHaveCount(1);
  const last = calls[calls.length - 1].body.contents[0].parts;
  expect(last).toHaveLength(1);
  expect(last[0].text).toContain('使用者的描述：一碗白飯');
  quota = true;
  await page.fill('#aiText', '一碗白飯和一顆蛋');
  await expect(page.locator('#aiResults .pick-row')).toHaveCount(0); // 改了描述，舊結果清掉
  await page.click('#aiGoBtn');
  await expect(page.locator('#aiStatus')).toContainText('今天的免費次數可能用完了');
  await expect(page.locator('#aiStatus')).toContainText('已經存成待查');
  await expect(page.locator('#aiFallbackBtn')).toBeHidden();   // 已經存了，不用再帶去拍照記
  const date = await page.evaluate(() => window.__dietApp.ui.date);
  expect((await appState(page)).logs[date]).toMatchObject([{ name: '一碗白飯', pending: true }]);
});

test('拍營養標示：填進自己輸入的名稱、熱量、營養素', async ({ page }) => {
  await mockGemini(page, (body) => body.contents[0].parts[0].text.includes('{"ok": true}')
    ? reply({ ok: true })
    : reply({ found: true, name: '高纖蘇打餅', serving_g: 30, servings_per_package: 6, kcal: 132, protein: 2.7, fat: 4.8, carbs: 19.6, sugar: 1.2, sodium_mg: 150 }));
  await openApp(page);
  const today = await page.evaluate(() => window.__dietApp.ui.date);
  await enableAi(page);
  await page.click('[data-screen=scr-manual]');
  await page.click('#add-lb summary');
  await expect(page.locator('[data-lb-photo-text=add]')).toContainText('AI 幫我填');
  await page.setInputFiles('#add-lb-file', photo);
  await expect(page.locator('#add-lb-note')).toContainText('每份 30 公克、這包有 6 份');
  // 一律照克數算：標示換成每 100 克，先填 1 份（30 克）
  await expect(page.locator('#add-lb-g')).toHaveValue('100');
  await expect(page.locator('#add-lb-eat')).toHaveValue('30');
  await expect(page.locator('#add-lb-chips')).toContainText('1 份 30 克');
  await expect(page.locator('#add-lb-chips')).toContainText('整包 180 克');
  await expect(page.locator('#foodNameInput')).toHaveValue('高纖蘇打餅');
  await expect(page.locator('#foodKcalInput')).toHaveValue('132');
  await expect(page.locator('#add-p')).toHaveValue('2.7');
  await expect(page.locator('#saveMineCheck')).toBeChecked();   // 拍了標示的，預設也存到我的食物
  // 「半份／1 份／2 份」收起來，吃了幾克就填幾克
  await expect(page.locator('#portionWrap')).toBeHidden();
  await expect(page.locator('#portionGramNote')).toBeVisible();
  await page.fill('#add-lb-eat', '60');
  await page.click('[form=addFoodForm][type=submit]');
  await expect(page.locator('#scr-manual')).toBeHidden();   // 存照片要一點時間，關掉才算存好
  const it = (await appState(page)).logs[today].find(x => x.name === '高纖蘇打餅');
  expect(it).toMatchObject({ kcal: 264, p: 5.4, c: 39.2, f: 9.6, hasPhoto: true, grams: 60, label: { g: 100, kcal: 440, p: 9, c: 65.3, f: 16, servingG: 30, servings: 6 } });
  const mine = (await appState(page)).customFoods.find(f => f.name === '高纖蘇打餅');
  expect(mine).toMatchObject({ source: 'ai-label', serving: { g: 30 }, per100g: { kcal: 440, p: 9, f: 16, c: 65.33 } });   // 一份＝標示的 30 克
  await expect(page.locator('#toast')).toContainText('也存到我的食物了');
});

test('拍營養標示：只有千焦耳的，換成大卡', async ({ page }) => {
  await mockGemini(page, () => reply({ found: true, name: '進口餅乾', serving_g: 100, kj: 1650, protein: 8, fat: 15, carbs: 60 }));
  await openApp(page);
  await enableAi(page);
  await page.click('[data-screen=scr-manual]');
  await page.click('#add-lb summary');
  await page.setInputFiles('#add-lb-file', photo);
  await expect(page.locator('#add-lb-note')).toContainText('1650 千焦耳');
  await expect(page.locator('#foodKcalInput')).toHaveValue('394');
});

test('設定：檢查 AI 能不能用（文字＋照片），失敗時列出代碼，可以複製結果', async ({ page }) => {
  let busy = false;
  const calls = await mockGemini(page, (body) => {
    if (busy) return { status: 503, contentType: 'application/json', body: JSON.stringify({ error: { code: 503, status: 'UNAVAILABLE', message: 'The model is overloaded.' } }) };
    const hasImage = body.contents[0].parts.some(p => p.inline_data);
    return reply(hasImage ? { found: true, serving_g: 30, kcal: 123, protein: 3, fat: 4.5, carbs: 18 } : { ok: true });
  });
  await openApp(page);
  await enableAi(page);
  await openSettings(page, '#aiSetupBtn');
  const n0 = calls.length;
  await page.click('#aiCheckBtn');
  await expect(page.locator('#aiCheckResult')).toContainText('AI 可以正常使用');
  await expect(page.locator('#aiCheckResult')).toContainText('✓ 照片：正常');
  await expect(page.locator('#aiCheckResult')).toContainText('gemini-flash-latest');
  expect(calls.length - n0).toBe(2);
  expect(calls[calls.length - 1].body.contents[0].parts[1].inline_data.mime_type).toBe('image/jpeg');
  await expect(page.locator('#aiCheckCopy')).toBeVisible();
  // 兩個模型都太忙
  busy = true;
  await page.click('#aiCheckBtn');
  await expect(page.locator('#aiCheckResult')).toContainText('AI 目前不能正常使用');
  await expect(page.locator('#aiCheckResult')).toContainText('太多人用');
  await expect(page.locator('#aiCheckResult')).toContainText('代碼：busy gemini-3.5-flash-lite 503 UNAVAILABLE');
});

test('AI 太忙或次數用完：照片已經存成待查，不會白拍；待查清單點那一筆可以再選怎麼算', async ({ page }) => {
  await mockGemini(page, (body) => {
    if (body.contents[0].parts[0].text.includes('{"ok": true}')) return reply({ ok: true });
    return { status: 429, contentType: 'application/json', body: JSON.stringify({ error: { code: 429, status: 'RESOURCE_EXHAUSTED' } }) };
  });
  await openApp(page);
  await enableAi(page);
  await photoToAi(page, { file: photo });
  await expect(page.locator('#aiStatus')).toContainText('已經存成待查');
  await expect(page.locator('#aiFallbackBtn')).toBeHidden();
  const date = await page.evaluate(() => window.__dietApp.ui.date);
  expect((await appState(page)).logs[date]).toMatchObject([{ pending: true, hasPhoto: true }]);
  await closeScreens(page);
  await page.click('#lookupTile');
  await page.click('[data-lookup-edit]');
  await expect(page.locator('#scr-pendcalc')).toBeVisible();
  await expect(page.locator('#pcEntry img')).toHaveCount(1);
});

/* ---------------- 用自己的 AI App（不用 Key） ---------------- */
// 假的分享選單：記下傳了什麼，馬上成功
async function fakeShare(page, { canShareFiles = true } = {}) {
  await page.addInitScript((can) => {
    window.__shared = [];
    navigator.share = async (d) => { window.__shared.push({ text: d.text, files: (d.files || []).map(f => f.name + ':' + f.type) }); };
    navigator.canShare = (d) => can || !(d && d.files);
  }, canShareFiles);
}
async function enablePaste(page) {
  await openSettings(page, '#aiSetupBtn');
  await page.click('#aiPasteToggle');
  await closeScreens(page);
}
const MEAL_ANSWER = '以下是結果：\n```csv\n名稱,克數,熱量(kcal),蛋白質(g),碳水(g),脂肪(g),全穀雜糧(份),豆魚蛋肉(份),蔬菜(份),水果(份),乳品(份),油脂與堅果種子(份)\n白飯,200,280,5,62,0.5,4,0,0,0,0,0\n滷排骨,120,330,22,8,23,0,3,0,0,0,2\n```';

test('沒有 Key：設定開「用自己的 AI App」→ 拍一餐 → 分享給 AI App（照片＋說明）→ 貼回答 → 拆成一樣一樣記下來', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await fakeShare(page);
  const calls = await mockGemini(page, () => ({ status: 500, body: '' }));
  await openApp(page);
  expect(await aiChoiceShown(page)).toBe(false);
  await openSettings(page, '#aiSetupBtn');
  await page.click('#aiPasteToggle');
  await expect(page.locator('#aiPasteState')).toContainText('已開啟');
  await closeScreens(page);
  await page.evaluate(() => { const d = window.__dietApp.ui.date; window.__dietApp.state.logs[d] = []; });   // 清掉剛才看按鈕存的那一筆
  await photoToAi(page, { file: photo });
  await expect(page.locator('#aiGoBtn')).toHaveText('📤 傳給我的 AI App');
  await expect(page.locator('#aiPrivacyNote')).toContainText('由你自己傳給你選的 AI App');
  await expect(page.locator('#aiPhotoWrap')).toBeVisible();
  await page.click('#aiGoBtn');   // 沒有 Key：要自己按（iPhone 分享要一按就叫出來）
  await expect(page.locator('#aiPasteWrap')).toBeVisible();
  const shared = await page.evaluate(() => window.__shared);
  expect(shared).toHaveLength(1);
  expect(shared[0].files[0]).toMatch(/^照片\.jpg:image\//);
  expect(shared[0].text).toContain('名稱,克數,熱量(kcal)');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('名稱,克數,熱量(kcal)');
  await expect(page.locator('#aiPhotoSaveBtn')).toBeHidden();
  await page.fill('#aiPasteText', '我沒辦法看');
  await page.click('#aiPasteReadBtn');
  await expect(page.locator('#aiStatus')).toContainText('讀不到 AI 的回答');
  await page.fill('#aiPasteText', MEAL_ANSWER);
  await page.click('#aiPasteReadBtn');
  await expect(page.locator('#aiResults .pick-row')).toHaveCount(2);
  await page.click('#aiAddBtn');
  await page.click('#foodCartSaveBtn');
  const day = (await appState(page)).logs[await page.evaluate(() => window.__dietApp.ui.date)];
  expect(day.map(e => [e.name, e.kcal, e.ai, e.pending])).toEqual([['白飯 200g', 280, 'photo', false], ['滷排骨 120g', 330, 'photo', false]]);
  expect(calls).toHaveLength(0);   // 沒有 Key：App 不會自己連 Gemini
  expect((await appState(page)).meta.aiPaste).toBe(true);
});

test('不能分享的裝置（電腦）：說明複製好，提示自己打開 AI 網站，可以下載照片', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await fakeShare(page, { canShareFiles: false });
  await openApp(page);
  await enablePaste(page);
  await photoToAi(page, { file: photo });
  await page.click('#aiGoBtn');
  await expect(page.locator('#aiPasteHint')).toContainText('說明已經複製好了');
  await expect(page.locator('#aiPhotoSaveBtn')).toBeVisible();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#aiPhotoSaveBtn')]);
  expect(dl.suggestedFilename()).toMatch(/^照片_.*\.jpg$/);
});

test('拍營養標示：傳給自己的 AI App → 貼回答 → 填好標示和熱量', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await fakeShare(page);
  await openApp(page);
  await enablePaste(page);
  await page.click('[data-screen=scr-manual]');
  await page.click('#add-lb summary');
  await expect(page.locator('[data-lb-photo-text=add]')).toContainText('可以傳給你的 AI App 讀');
  await page.setInputFiles('#add-lb-file', photo);
  await expect(page.locator('#add-lb-paste')).toBeVisible();
  await page.click('[data-lb-share=add]');
  await expect.poll(() => page.evaluate(() => window.__shared.length)).toBe(1);
  expect((await page.evaluate(() => window.__shared[0].text))).toContain('名稱,每份克數,本包裝份數');
  await page.fill('#add-lb-pastetext', '```csv\n名稱,每份克數,本包裝份數,熱量(kcal),千焦耳(kJ),蛋白質(g),脂肪(g),碳水(g),糖(g),鈉(mg)\n燕麥片,30,10,115,,3.5,2,20,1,45\n```');
  await page.click('[data-lb-pasteread=add]');
  await expect(page.locator('#add-lb-g')).toHaveValue('100');   // 換成每 100 克，吃了幾克就照比例
  await expect(page.locator('#add-lb-eat')).toHaveValue('30');
  await expect(page.locator('#foodKcalInput')).toHaveValue('115');
  await expect(page.locator('#foodNameInput')).toHaveValue('燕麥片');
  await expect(page.locator('#add-lb-paste')).toBeHidden();
});

test('有 Key 但次數用完：可以改用自己的 AI App', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await fakeShare(page);
  await mockGemini(page, (body) => body.contents[0].parts[0].text.includes('{"ok": true}') ? reply({ ok: true })
    : { status: 429, contentType: 'application/json', body: JSON.stringify({ error: { code: 429, status: 'RESOURCE_EXHAUSTED' } }) });
  await openApp(page);
  await enableAi(page);
  await photoToAi(page, { text: '一碗白飯、一塊滷排骨' });   // 有 Key 自動開始 → 次數用完
  await expect(page.locator('#aiGoBtn')).toHaveText('請 AI 幫我認');
  await page.click('#aiPasteFallbackBtn');
  await expect.poll(() => page.evaluate(() => window.__shared.length)).toBe(1);
  expect(await page.evaluate(() => window.__shared[0].text)).toContain('我的描述：一碗白飯、一塊滷排骨');
  await page.fill('#aiPasteText', MEAL_ANSWER);
  await page.click('#aiPasteReadBtn');
  await expect(page.locator('#aiResults .pick-row')).toHaveCount(2);
});

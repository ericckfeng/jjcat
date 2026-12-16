// 拍照記・待查：拍照＋用手比大小＋數量（＋類別粗估）；待查清單一筆一筆補，或匯出待查表、填好再回填
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { openApp, appState, photoBytes, closeScreens } from './helpers.mjs';
const closeAll = (page) => closeScreens(page);

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAAMBgEB1JqCEwAAAABJRU5ErkJggg==', 'base64');
const pic = (name) => ({ name, mimeType: 'image/png', buffer: PNG });
const todayOf = (page) => page.evaluate(() => window.__dietApp.ui.date);

// 拍照記：先選怎麼記 → 拍照頁
async function openSnap(page, mode) {
  await page.click('[data-screen=scr-photo]');
  await page.click(`[data-snap=${mode}]`);
  await expect(page.locator('#scr-snap')).toBeVisible();
  await expect(page.locator('#scr-photo')).toBeHidden();
}

test('拍照記：先選「我用手估」→ 從相簿一次選 2 張先存成待查 → 拳頭 1/2 × 2、飯麵類 → 粗估 280 大卡，還是待查', async ({ page }) => {
  await openApp(page);
  await expect(page.locator('#lookupTile')).toBeHidden();
  await openSnap(page, 'hand');
  // 拍照、選照片分兩個按鈕：拍照開相機（加 capture），選照片開相簿（可以多選）
  const chooser = async (mode) => {
    const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click(`#photoQuickShoot [data-pick-mode=${mode}]`)]);
    return fc;
  };
  await chooser('camera').then(fc => fc.setFiles([]));
  await expect(page.locator('#photoQuickInput')).toHaveAttribute('capture', 'environment');
  await expect(page.locator('#photoQuickInput')).not.toHaveAttribute('multiple', /.*/);
  const lib = await chooser('library');
  await expect(page.locator('#photoQuickInput')).not.toHaveAttribute('capture', /.*/);
  expect(lib.isMultiple()).toBe(true);
  await lib.setFiles([pic('a.png'), pic('b.png')]);   // 一次選 2 張
  await expect(page.locator('#pq-photos .ph')).toHaveCount(2);
  await expect(page.locator('#photoQuickShoot')).toBeHidden();
  await expect(page.locator('#pqMoreHint')).toBeVisible();
  await expect(page.locator('#photoQuickSave')).toHaveText('下一步：比大小');
  await page.click('#photoQuickSave');
  // 存起來了：照片不會不見；直接到用手估
  await expect(page.locator('#scr-pendcalc')).toBeVisible();
  await expect(page.locator('#pcHand')).toBeVisible();
  let [it] = (await appState(page)).logs[await todayOf(page)];
  expect(it).toMatchObject({ kcal: 0, pending: true, hasPhoto: true });
  expect(it.morePhotos).toHaveLength(1);
  await page.click('[data-pq-ref=fist]');
  await page.click('[data-pq-amt="0.5"]');
  await page.click('#pqPlus');
  await expect(page.locator('#pqN')).toHaveText('2');
  await page.click('[data-pq-cat=grain]');
  await expect(page.locator('#pqEst')).toContainText('粗估約 280 大卡（拳頭 1/2 × 2）');
  await page.click('#pcHandSave');
  await expect(page.locator('#scr-pendcalc')).toBeHidden();
  [it] = (await appState(page)).logs[await todayOf(page)];
  expect(it).toMatchObject({ name: '待查・飯麵・包子糕點', kcal: 280, pending: true, hasPhoto: true, ex: { grain: 4 }, lookup: { ref: 'fist', amt: 0.5, n: 2, cat: 'grain' } });
  await expect(page.locator('#lookupTileT')).toHaveText('還有 1 筆待查');
  // 下次打開是空的
  await openSnap(page, 'later');
  await expect(page.locator('#photoQuickShoot')).toBeVisible();
  await expect(page.locator('#photoQuickName')).toHaveValue('');
});

test('拍照記：選 4 張只收 3 張；先拍起來＝待查；看營養標示、我知道熱量 → 自己輸入；數幾份 → 換掉這一筆', async ({ page }) => {
  await openApp(page);
  await openSnap(page, 'later');
  await page.click('#photoQuickSave');
  await expect(page.locator('#toastMsg')).toContainText('請先拍照');
  await page.click('#toastAction');
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('#photoQuickShoot [data-pick-mode=library]')]);
  await fc.setFiles([pic('a.png'), pic('b.png'), pic('c.png'), pic('d.png')]);
  await expect(page.locator('#pq-photos .ph')).toHaveCount(3);
  await expect(page.locator('#toastMsg')).toContainText('最多 3 張');
  await page.click('#toastAction');
  await page.click('#photoQuickSave');
  await expect(page.locator('#scr-snap')).toBeHidden();
  // 看營養標示：自己輸入、標示那一段打開
  await page.click('[data-screen=scr-photo]');
  await page.click('[data-snap=label]');
  await expect(page.locator('#scr-manual')).toBeVisible();
  await expect(page.locator('#add-lb')).toHaveAttribute('open', '');
  await closeAll(page);
  await page.click('[data-screen=scr-photo]');
  await page.click('[data-snap=know]');
  await expect(page.locator('#scr-manual')).toBeVisible();
  await closeAll(page);
  // 自助餐：數幾份
  await openSnap(page, 'hand');
  await page.fill('#photoQuickName', '自助餐');
  await page.click('#photoQuickSave');
  await page.click('#pcEstBtn');
  await expect(page.locator('#scr-est')).toBeVisible();
  await expect(page.locator('#estName')).toHaveValue('自助餐');
  for (const id of ['grain', 'grain', 'veg']) await page.click(`[data-est=${id}]`);
  await page.click('#applyEstimateBtn');
  const list = (await appState(page)).logs[await todayOf(page)];
  expect(list).toHaveLength(2);   // 數幾份是改同一筆，不會多一筆
  expect(list[0]).toMatchObject({ kcal: 0, pending: true, hasPhoto: true });
  expect(list[0].morePhotos).toHaveLength(2);
  expect(list[1]).toMatchObject({ name: '自助餐', pending: false });
  expect(list[1].kcal).toBeGreaterThan(0);
});

// 兩天各一筆待查＋一筆已經查好的
async function seed(page) {
  await page.addInitScript(() => {
    if (localStorage.getItem('diet_tracker_v2')) return;
    const d = new Date(); d.setHours(12);
    const iso = (x) => x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
    const today = iso(d); d.setDate(d.getDate() - 1); const yday = iso(d);
    localStorage.setItem('diet_tracker_v2', JSON.stringify({
      meta: { welcomed: true },
      logs: {
        [yday]: [{ id: 'item_y', name: '待查・炸物・酥皮・肥肉', kcal: 360, meal: 'dinner', multiplier: 1, pending: true, ex: null, lookup: { ref: 'fist', amt: 1 / 3, n: 2, cat: 'fried' }, updatedAt: 1 }],
        [today]: [
          { id: 'item_t', name: '午餐拍照待查', kcal: 0, meal: 'lunch', multiplier: 1, pending: true, updatedAt: 1 },
          { id: 'item_ok', name: '白飯', kcal: 280, meal: 'lunch', multiplier: 1, updatedAt: 1 }
        ]
      }
    }));
  });
}

test('待查清單：列出每天的待查，點一筆就能改；填了熱量自動取消「暫估待修」，存了就從清單消失', async ({ page }) => {
  await seed(page);
  await openApp(page);
  await expect(page.locator('#lookupTileT')).toHaveText('還有 2 筆待查');
  await page.click('#lookupTile');
  await expect(page.locator('[data-lookup-edit]')).toHaveCount(2);
  await expect(page.locator('#lookupList')).toContainText('拳頭 1/3 × 2');
  await page.click('[data-lookup-edit$="|item_y"]');
  await expect(page.locator('#scr-pendcalc')).toBeVisible();
  await page.click('#pcKnowBtn');
  await expect(page.locator('#editLogModal')).toBeVisible();
  await expect(page.locator('#editLookupInfo')).toHaveText('記的時候用手比：拳頭 1/3 × 2・炸物・酥皮・肥肉');
  await page.fill('#editLogNameInput', '春捲');
  await expect(page.locator('#editLogPendingCheck')).toBeChecked();
  await page.fill('#editLogKcalInput', '300');
  await expect(page.locator('#editLogPendingCheck')).not.toBeChecked();   // 以前要自己取消，常忘了
  await page.click('#editLogForm [type=submit]');
  await expect(page.locator('[data-lookup-edit]')).toHaveCount(1);
  await expect(page.locator('#lookupTileT')).toHaveText('還有 1 筆待查');
});

test('待查表：匯出表格＋照片；AI 填好的整段貼回來，確認後回填，對不到的略過', async ({ page }) => {
  await page.addInitScript(() => { delete Navigator.prototype.canShare; });   // 測電腦的下載
  await seed(page);
  await openApp(page);
  // 先給今天那筆一張照片
  await page.click('.edit-entry-btn >> nth=0');
  await page.setInputFiles('#editLogPhotoInput', pic('a.png'));
  await page.click('#editLogForm [type=submit]');
  await expect(page.locator('#editLogModal')).toBeHidden();
  expect(await photoBytes(page, 'item_t')).toBeGreaterThan(0);

  await page.click('#lookupTile');
  const downloads = [];
  page.on('download', d => downloads.push(d));
  await page.click('#lookupExportBtn');
  await expect.poll(() => downloads.length).toBe(2);
  const csv = downloads.find(d => d.suggestedFilename().endsWith('.csv'));
  expect(downloads.find(d => d.suggestedFilename() === 'item_t_1.jpg')).toBeTruthy();
  const text = readFileSync(await csv.path(), 'utf8');
  expect(text.startsWith('﻿編號,日期,餐別,名稱,大小')).toBe(true);
  expect(text).toContain('item_y,');
  expect(text).toContain('拳頭 1/3 × 2,炸物・酥皮・肥肉,360');
  expect(text).toContain('item_t_1.jpg');
  expect(text).not.toContain('item_ok');
  expect(text).toContain('碳水(克),全穀雜糧(份),豆魚蛋肉(份)');   // AI 查熱量時順便估份數

  await page.fill('#lookupPaste', [
    '這是填好的：', '```csv',
    '編號,日期,餐別,名稱,大小,類別,目前粗估(大卡),照片,查到的名稱,熱量(大卡),蛋白質(克),脂肪(克),碳水(克),全穀雜糧(份),豆魚蛋肉(份),蔬菜(份),水果(份),乳品(份),油脂與堅果種子(份),備註',
    'item_y,,,,,,,,炸春捲,320,6,18,33,,,,,,,兩條',
    'item_t,,,,,,,,滷肉飯,520,15,20,70,4.5,1.5,0,0,0,2,',
    'item_gone,,,,,,,,不見的,100,,,,,,,,,,', '```'
  ].join('\n'));
  await page.click('#lookupImportBtn');
  await expect(page.locator('#confirmModal')).toContainText('回填 2 筆');
  await expect(page.locator('#confirmModal')).toContainText('另外 1 筆對不到記錄');
  await expect(page.locator('#confirmModal')).toContainText('也存到我的食物（2 樣）：炸春捲、滷肉飯');
  await page.click('#confirmOkBtn');
  await expect(page.locator('#lookupNote')).toContainText('已回填 2 筆');
  await expect(page.locator('#lookupNote')).toContainText('也存了 2 樣到我的食物');
  await expect(page.locator('#lookupList')).toContainText('沒有待查的記錄了');
  const s = await appState(page);
  const all = Object.values(s.logs).flat();
  expect(all.find(i => i.id === 'item_y')).toMatchObject({ name: '炸春捲', kcal: 320, p: 6, f: 18, c: 33, pending: false, ex: null, lookup: { cat: 'fried' } });
  expect(all.find(i => i.id === 'item_t')).toMatchObject({ name: '滷肉飯', kcal: 520, pending: false, hasPhoto: true, ex: { grain: 4.5, prot: 1.5, oil: 2 }, exAi: true });
  // 查到的也存成我的食物：以份計，一份＝那一筆吃的量
  expect(s.customFoods.find(f => f.name === '炸春捲')).toMatchObject({ serving: { label: '拳頭 1/3 × 2' }, perServing: { kcal: 320, p: 6, f: 18, c: 33 }, source: 'lookup' });
  expect(s.customFoods.find(f => f.name === '滷肉飯')).toMatchObject({ perServing: { kcal: 520 }, exPerServing: { grain: 4.5, prot: 1.5, oil: 2 }, source: 'lookup' });
  await page.goBack();
  await expect(page.locator('#lookupTile')).toBeHidden();
});

test('待查表回填：取消勾「也存到我的食物」就不存；我的食物已經有同名的不重複存', async ({ page }) => {
  await seed(page);
  await openApp(page);
  await page.click('#lookupTile');
  const head = '編號,日期,餐別,名稱,大小,類別,目前粗估(大卡),照片,查到的名稱,熱量(大卡),蛋白質(克),脂肪(克),碳水(克),備註';
  await page.uncheck('#lookupSaveMineCheck');
  await page.fill('#lookupPaste', [head, 'item_y,,,,,,,,炸春捲,320,,,,'].join('\n'));
  await page.click('#lookupImportBtn');
  await expect(page.locator('#confirmModal')).toContainText('320');
  await expect(page.locator('#confirmModal')).not.toContainText('也存到我的食物');
  await page.click('#confirmOkBtn');
  await expect(page.locator('#confirmModal')).toBeHidden();
  expect((await appState(page)).customFoods || []).toEqual([]);
  await page.check('#lookupSaveMineCheck');
  await page.fill('#lookupPaste', [head, 'item_y,,,,,,,,炸春捲,300,,,,', 'item_t,,,,,,,,炸春捲,310,,,,'].join('\n'));
  await page.click('#lookupImportBtn');
  await expect(page.locator('#confirmModal')).toContainText('也存到我的食物（1 樣）：炸春捲');
  await page.click('#confirmOkBtn');
  await expect(page.locator('#confirmModal')).toBeHidden();
  await page.fill('#lookupPaste', [head, 'item_y,,,,,,,,炸春捲,290,,,,'].join('\n'));
  await page.click('#lookupImportBtn');
  await expect(page.locator('#confirmModal')).toContainText('290');
  await expect(page.locator('#confirmModal')).not.toContainText('也存到我的食物');
  await page.click('#confirmOkBtn');
  expect((await appState(page)).customFoods.map(f => f.name)).toEqual(['炸春捲']);
});

test('待查表：不是待查表的內容會說明原因', async ({ page }) => {
  await seed(page);
  await openApp(page);
  await page.click('#lookupTile');
  await page.fill('#lookupPaste', '名稱,熱量\n白飯,280');
  await page.click('#lookupImportBtn');
  await expect(page.locator('#lookupNote')).toContainText('找不到「編號」');
});

test('拍照記兩步的畫面：手機寬 375、特大字不會橫向捲動', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await openApp(page);
  await page.evaluate(() => { document.documentElement.style.fontSize = '20px'; });
  const noScroll = (sel) => page.locator(sel).evaluate(el => el.scrollWidth - el.clientWidth);
  await page.click('[data-screen=scr-photo]');
  expect(await noScroll('#scr-photo .scr-body')).toBeLessThanOrEqual(0);
  await page.click('[data-snap=hand]');
  await page.fill('#photoQuickName', '雞腿便當加一碗很長很長的貢丸湯和燙青菜');
  expect(await noScroll('#scr-snap .scr-body')).toBeLessThanOrEqual(0);
  await page.click('#photoQuickSave');
  await expect(page.locator('#pcHand')).toBeVisible();
  expect(await noScroll('#scr-pendcalc .scr-body')).toBeLessThanOrEqual(0);
});

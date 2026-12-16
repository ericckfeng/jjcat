// AI 收件匣：App 在雲端硬碟建試算表 → AI 代理人加列 → App 讀回來、確認後才記（Google 雲端硬碟用假的）
import { test, expect } from '@playwright/test';
import { openApp, appState, openSettings, closeScreens } from './helpers.mjs';

const HEAD = '編號,時間,日期,餐別,名稱,克數,熱量(kcal),蛋白質(g),碳水(g),脂肪(g),寫入者,狀態';
const PRACTICE_HEAD = '編號,時間,日期,餐別,餐前飢餓度(0-10),進食原因,餐後飽足度(0-10),做到的步驟,筆記,寫入者,狀態';

// 假的雲端硬碟：記下建了哪些檔案；收件匣的內容由測試決定
async function mockDrive(page, box) {
  box.created = [];
  box.csv = HEAD + '\r\n';
  await page.route('https://www.googleapis.com/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const json = (o) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(o) });
    if (url.pathname.endsWith('/export')) return route.fulfill({ contentType: 'text/csv', body: url.pathname.includes('/prac1/') ? (box.practice || PRACTICE_HEAD + '\r\n') : box.csv });
    if (url.pathname.endsWith('/about')) return json({ user: { emailAddress: 'me@example.com' } });
    if (req.method() === 'GET' && url.pathname.endsWith('/files')) {
      const q = url.searchParams.get('q') || '';
      if (q.includes("name='飲控隨身記'")) return json({ files: [{ id: 'root' }] });
      if (q.includes("name='照片'")) return json({ files: [{ id: 'photos' }] });
      return json({ files: [] });
    }
    if (url.pathname.includes('/upload/') && req.method() === 'POST') {
      const body = req.postData() || '';
      const id = body.includes('"name":"JJCAT 給AI的說明.txt"') ? 'guide1' : body.includes('"name":"JJCAT 收件匣"') ? 'inbox1' : body.includes('"name":"JJCAT 正念練習"') ? 'prac1' : 'data';
      box.created.push({ id, body });
      return json({ id, modifiedTime: new Date().toISOString() });
    }
    return json({ id: 'x', modifiedTime: new Date().toISOString() });
  });
}
async function linked(page) {
  await page.addInitScript(() => {
    if (localStorage.getItem('diet_tracker_v2')) return;
    localStorage.setItem('diet_gdrive_token', JSON.stringify({ token: 'ok', exp: Date.now() + 3600e3 }));
    localStorage.setItem('diet_tracker_v2', JSON.stringify({ customFoods: [{ id: 'cf1', name: '無糖豆漿', serving: { g: 400, label: '一杯' }, per100g: { kcal: 30 }, updatedAt: 1 }], meta: { welcomed: true, cloud: { linked: true, auto: false, email: 'me@example.com' } } }));
  });
}
const today = (page) => page.evaluate(() => window.__dietApp.ui.date);

test('開啟收件匣：建試算表和給 AI 的說明；AI 寫的列確認後才記，有問題的不能記、可以不要；記過的不再出現', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const box = {};
  await mockDrive(page, box);
  await linked(page);
  await openApp(page);
  const d = await today(page);
  await openSettings(page, '#setDataRow');
  await expect(page.locator('#inboxSection')).toBeVisible();
  await page.click('#inboxOnBtn');
  await expect(page.locator('#inboxStatus')).toContainText('收件匣建好了');
  // 試算表：從只有欄位名稱的 CSV 轉成 Google 試算表，放在「飲控隨身記」資料夾
  const sheet = box.created.find(c => c.id === 'inbox1').body;
  expect(sheet).toContain('application/vnd.google-apps.spreadsheet');
  expect(sheet).toContain('"parents":["root"]');
  expect(sheet).toContain(HEAD);
  // 說明：欄位、我的食物
  const guide = box.created.find(c => c.id === 'guide1').body;
  expect(guide).toContain('JJCAT 收件匣');
  expect(guide).toContain('無糖豆漿：120 大卡');
  // 複製給 AI 的一句話
  await page.click('#inboxCopyBtn');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('JJCAT 給AI的說明.txt');

  // AI 寫了 3 列：一列沒熱量
  box.csv = [HEAD,
    `t1,${d} 12:30,${d},午餐,滷肉飯,250,475,12,62,18,Claude,new`,
    `t2,${d} 12:30,${d},午餐,燙青菜,100,約 50 大卡,1.5,5,2.5,Claude,new`,
    `t3,${d} 15:00,${d},點心,珍奶,,,,,,Claude,new`].join('\r\n');
  await page.click('#inboxCheckBtn');
  await expect(page.locator('#inboxStatus')).toContainText('收件匣有 3 筆');
  await closeScreens(page);
  await expect(page.locator('#inboxTileT')).toHaveText('AI 幫你記了 3 筆');
  await page.click('#inboxTile');
  await expect(page.locator('#inboxList .pick-row')).toHaveCount(3);
  await expect(page.locator('[data-inbox-key=t3]')).toBeDisabled();
  await expect(page.locator('#inboxList')).toContainText('不能記：沒有熱量');
  await expect(page.locator('#inboxSaveBtn')).toHaveText('記下來（2 筆）');
  await page.click('#inboxSaveBtn');
  const st = await appState(page);
  const list = st.logs[d];
  expect(list.map(x => [x.name, x.kcal, x.meal, x.time, x.inbox, x.pending])).toEqual([
    ['滷肉飯 250g', 475, 'lunch', '12:30', 'Claude', false], ['燙青菜 100g', 50, 'lunch', '12:30', 'Claude', false]]);
  expect(list[0].groupId).toBeTruthy();
  expect(list[0].groupId).toBe(list[1].groupId);
  expect(st.inboxDone.map(x => [x.id, x.action])).toEqual([['t1', 'logged'], ['t2', 'logged']]);
  // 剩下沒熱量的那一筆：不要了
  await expect(page.locator('#scr-inbox')).toBeVisible();
  await page.click('#inboxSkipBtn');
  await page.click('#confirmOkBtn');
  await expect(page.locator('#scr-inbox')).toBeHidden();
  await expect(page.locator('#inboxTile')).toBeHidden();
  expect((await appState(page)).inboxDone.map(x => x.action)).toEqual(['logged', 'logged', 'skipped']);
  // 再檢查一次：都處理過了；記過的會同步（在同步資料裡，不在 meta）
  await openSettings(page, '#setDataRow');
  await page.click('#inboxCheckBtn');
  await expect(page.locator('#inboxStatus')).toContainText('收件匣沒有新的');
  const payload = await page.evaluate(() => window.__dietApp.exportPayload());
  expect(payload.inboxDone).toHaveLength(3);
});

test('沒連雲端：看不到收件匣設定', async ({ page }) => {
  await openApp(page);
  await openSettings(page, '#setDataRow');
  await expect(page.locator('#inboxSection')).toBeHidden();
});

test('試算表被刪掉：檢查時說明、自動關閉', async ({ page }) => {
  const box = {};
  await mockDrive(page, box);
  await linked(page);
  await openApp(page);
  await openSettings(page, '#setDataRow');
  await page.click('#inboxOnBtn');
  await expect(page.locator('#inboxOnBox')).toBeVisible();
  await page.unroute('https://www.googleapis.com/**');
  await page.route('https://www.googleapis.com/**', (route) => route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: { message: 'File not found: inbox1.' } }) }));
  await page.click('#inboxCheckBtn');
  await expect(page.locator('#inboxStatus')).toContainText('找不到收件匣');
  await expect(page.locator('#inboxOnBtn')).toBeVisible();
  expect((await appState(page)).meta.inbox.on).toBe(false);
});

test('正念飲食練習也收：開啟時多建「JJCAT 正念練習」試算表；AI 寫的練習確認後記進那一天', async ({ page }) => {
  const box = {};
  await mockDrive(page, box);
  await linked(page);
  await openApp(page);
  const d = await today(page);
  await openSettings(page, '#setDataRow');
  await page.click('#inboxOnBtn');
  await expect(page.locator('#inboxStatus')).toContainText('收件匣建好了');
  const prac = box.created.find(c => c.id === 'prac1').body;
  expect(prac).toContain(PRACTICE_HEAD);
  expect(box.created.find(c => c.id === 'guide1').body).toContain('JJCAT 正念練習');
  box.practice = PRACTICE_HEAD + `\r\np1,${d} 12:30,${d},午餐,7,身體餓,7,"1、4",前幾口慢慢咬發現青菜很甜,Claude,new`;
  await page.click('#inboxCheckBtn');
  await expect(page.locator('#inboxStatus')).toContainText('收件匣有 1 筆');
  await closeScreens(page);
  await page.click('#inboxTile');
  await expect(page.locator('#inboxList')).toContainText('🧘 正念飲食練習');
  await expect(page.locator('#inboxList')).toContainText('餐前 7・身體餓・餐後 7（剛好）・做到 2 步');
  await page.click('#inboxSaveBtn');
  const st = await appState(page);
  expect(st.days[d].mindful).toMatchObject([{ meal: 'lunch', hunger: 7, reason: 'body', full: 7, steps: ['pause', 'slow'], note: '前幾口慢慢咬發現青菜很甜', src: 'Claude' }]);
  expect(st.inboxDone.map(x => x.id)).toEqual(['m:p1']);
});

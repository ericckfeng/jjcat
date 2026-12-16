// 正念飲食練習（營養師的作業）：功能開關預設關；記一餐的練習、修改、刪除；首頁那一餐下面有摘要；報告列出來
import { test, expect } from '@playwright/test';
import { openApp, appState, openSettings, closeScreens } from './helpers.mjs';

test('預設關；打開後記一次練習（飢餓度、原因、飽足度、步驟、筆記）；首頁那一餐下面看得到；可以修改、刪除；報告列出來', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.addInitScript(() => {
    if (localStorage.getItem('diet_tracker_v2')) return;
    const d = new Date(); d.setHours(12);
    const today = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    localStorage.setItem('diet_tracker_v2', JSON.stringify({
      logs: { [today]: [{ id: 'a', name: '雞腿便當', kcal: 750, meal: 'lunch', multiplier: 1, updatedAt: 1 }] },
      meta: { welcomed: true, fontSize: 'xl' }
    }));
  });
  await openApp(page);
  const d = await page.evaluate(() => window.__dietApp.ui.date);
  await expect(page.locator('[data-screen=scr-mindful]')).toBeHidden();
  await expect(page.locator('[data-mindful-open]')).toHaveCount(0);
  // 功能開關打開
  await openSettings(page, '[data-screen=scr-features]');
  await page.check('[data-feature-toggle=mindful]');
  await closeScreens(page);
  await expect(page.locator('[data-screen=scr-mindful]')).toBeVisible();
  // 從午餐下面的連結進去：餐別帶好
  await page.click('[data-mindful-open=lunch]');
  await expect(page.locator('#scr-mindful')).toBeVisible();
  await expect(page.locator('#scr-mindful [data-meal=lunch]')).toHaveClass(/is-active/);
  await page.click('#mpGuide summary');
  await expect(page.locator('#mpGuideList li')).toHaveCount(6);
  await page.click('[data-mp-hunger="7"]');
  await expect(page.locator('#mpHunger')).toContainText('7 分：餓');
  await page.click('[data-mp-reason=other]');
  await page.fill('#mpReasonNote', '應酬');
  await page.click('[data-mp-full="9"]');
  await expect(page.locator('#mpFull')).toContainText('9 分：太撐');
  await page.check('[data-mp-step=pause]');
  await page.check('[data-mp-step=slow]');
  await page.fill('#mpNote', '前幾口慢慢咬，發現青菜很甜');
  expect(await page.locator('#scr-mindful .scr-body').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  await page.click('#mpSaveBtn');
  let p = (await appState(page)).days[d].mindful;
  expect(p).toMatchObject([{ meal: 'lunch', hunger: 7, reason: 'other', reasonNote: '應酬', full: 9, steps: ['pause', 'slow'], note: '前幾口慢慢咬，發現青菜很甜' }]);
  await expect(page.locator('#mpList')).toContainText('餐前 7・其他（應酬）・餐後 9（太撐）・做到 2 步');
  // 修改：飽足度改 7
  await page.click('[data-mp-edit]');
  await expect(page.locator('#mpSaveBtn')).toHaveText('儲存修改');
  await page.click('[data-mp-full="7"]');
  await page.click('#mpSaveBtn');
  p = (await appState(page)).days[d].mindful;
  expect(p.length).toBe(1);
  expect(p[0].full).toBe(7);
  // 首頁午餐下面有摘要；格子顯示今天練習幾次
  await closeScreens(page);
  await expect(page.locator('[data-mindful-open=lunch]')).toContainText('餐前 7・其他（應酬）・餐後 7（剛好）');
  await expect(page.locator('#tileMindful')).toHaveText('今天練習了 1 次');
  // 報告
  await page.click('.mobile-nav-tab[data-tab=report]');
  await page.click('[data-days="7"]');
  await page.click('#genReportBtn');
  const rpt = page.locator('#reportArea');
  await expect(rpt).toContainText('正念飲食練習（營養師的作業）');
  await expect(rpt).toContainText('練習 1 次（1 天），平均餐前飢餓度 7、餐後飽足度 7');
  await expect(rpt).toContainText('雞腿便當（750 kcal）');
  await expect(rpt.locator('.item').first()).toBeVisible();
  await expect(rpt).toContainText('🧘 正念練習：餐前飢餓度 7・其他（應酬）・餐後飽足度 7（剛好）');
  // 刪除
  await closeScreens(page);
  await page.click('.mobile-nav-tab[data-tab=log]');
  await page.click('[data-mindful-open=lunch]');
  await page.click('[data-mp-del]');
  await page.click('#confirmOkBtn');
  expect((await appState(page)).days[d].mindful).toBeUndefined();
});

test('什麼都沒填不能存', async ({ page }) => {
  await page.addInitScript(() => { if (!localStorage.getItem('diet_tracker_v2')) localStorage.setItem('diet_tracker_v2', JSON.stringify({ profile: { features: { mindful: true } }, meta: { welcomed: true } })); });
  await openApp(page);
  await page.click('[data-screen=scr-mindful]');
  await page.click('#mpSaveBtn');
  await expect(page.locator('#toast')).toContainText('至少選一個');
});

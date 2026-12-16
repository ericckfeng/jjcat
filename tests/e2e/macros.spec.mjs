// 三大營養素配比：每日目標百分比、克數都可以改，調一項由選的那一項補；防呆；首頁和報告顯示配比
import { test, expect } from '@playwright/test';
import { openApp, appState, openSettings, closeScreens } from './helpers.mjs';

function seed(page, extra = {}) {
  return page.addInitScript((extra) => {
    if (localStorage.getItem('diet_tracker_v2')) return;
    const d = new Date(); d.setHours(12);
    const today = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    localStorage.setItem('diet_tracker_v2', JSON.stringify({
      targets: { kcal: 1600, p: 80, c: 200, f: 53, ex: {} },
      profile: { name: '', height: 170, sex: 'm' },
      logs: { [today]: [{ id: 'a', name: '白飯', kcal: 560, meal: 'lunch', p: 10, c: 120, f: 2, multiplier: 1, updatedAt: 1 }, { id: 'b', name: '炸雞', kcal: 400, meal: 'lunch', p: 20, c: 10, f: 30, multiplier: 1, updatedAt: 1 }] },
      meta: { welcomed: true }, ...extra
    }));
  }, extra);
}
const val = (page, id) => page.locator('#' + id).inputValue();

test('每日目標：配比從克數算；調碳水由脂肪補；直接改克數也連動；改熱量比例不變；儲存百分比和克數', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await seed(page);
  await openApp(page);
  await openSettings(page, '[data-screen=scr-targets]');
  await expect(page.locator('#macroIbw')).toContainText('63.6 kg');
  await expect(page.locator('#macroIbw')).toContainText('蛋白質至少 76 克');
  expect([await val(page, 'tgt-pp'), await val(page, 'tgt-cp'), await val(page, 'tgt-fp')]).toEqual(['20', '50.2', '29.8']);   // 加起來 100，差的算在碳水
  await expect(page.locator('#macroPerKg-p')).toContainText('每公斤標準體重 1.3 克');
  // 碳水 +1，選「脂肪」補
  await page.click('[data-macro-balance=f]');
  await page.click('[data-macro-step="c:1"]');
  expect([await val(page, 'tgt-cp'), await val(page, 'tgt-fp')]).toEqual(['51', '29']);
  expect(await val(page, 'tgt-c')).toBe('204');
  // 直接打碳水克數 220 → 55%，脂肪跟著少
  await page.fill('#tgt-c', '220');
  await page.locator('#tgt-c').blur();
  expect([await val(page, 'tgt-cp'), await val(page, 'tgt-fp'), await val(page, 'tgt-pp')]).toEqual(['55', '25', '20']);
  // 改熱量：比例不變，克數跟著變
  await page.fill('#tgt-kcal', '2000');
  expect([await val(page, 'tgt-p'), await val(page, 'tgt-c'), await val(page, 'tgt-f')]).toEqual(['100', '275', '56']);
  expect(await page.locator('#scr-targets .scr-body').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  await page.click('#saveTargetBtn');
  const t = (await appState(page)).targets;
  expect([t.kcal, t.p, t.c, t.f]).toEqual([2000, 100, 275, 56]);
  expect(t.macroPct).toEqual({ p: 20, c: 55, f: 25 });
  // 再打開：用存的百分比
  await openSettings(page, '[data-screen=scr-targets]');
  expect(await val(page, 'tgt-cp')).toBe('55');
});

test('防呆：蛋白質不能低於標準體重 × 1.2；超出範圍停在能調到的值；換標準體重算法會同步', async ({ page }) => {
  await seed(page);
  await openApp(page);
  await openSettings(page, '[data-screen=scr-targets]');
  await page.click('[data-macro-balance=c]');
  await page.fill('#tgt-pp', '12');
  await page.locator('#tgt-pp').blur();
  expect(await val(page, 'tgt-pp')).toBe('19.1');   // 76 克＝19.1%
  await expect(page.locator('#macroNote')).toContainText('蛋白質不能低於標準體重 × 1.2 克');
  await page.fill('#tgt-fp', '45');
  await page.locator('#tgt-fp').blur();
  expect(await val(page, 'tgt-fp')).toBe('40');
  await expect(page.locator('#macroNote')).toContainText('脂肪只能在 15～40% 之間');
  // 蛋白質已經在下限：由蛋白質補就調不動
  const c = await val(page, 'tgt-cp');
  await page.click('[data-macro-balance=p]');
  await page.click('[data-macro-step="c:1"]');
  expect(await val(page, 'tgt-cp')).toBe(c);
  await expect(page.locator('#macroNote')).toContainText('只能調到這裡');
  // 換成 Devine：標準體重 65.9
  await page.click('#macroIbwToggle');
  await page.click('[data-ibw-method=devine]');
  await expect(page.locator('#macroIbw')).toContainText('65.9 kg');
  // 用建議值
  await page.click('#macroSuggestBtn');
  expect([await val(page, 'tgt-pp'), await val(page, 'tgt-fp')]).toEqual(['19.8', '30']);
  await page.click('#saveTargetBtn');
  const st = await appState(page);
  expect(st.profile.ibwMethod).toBe('devine');
  expect(st.targets.p).toBe(79);
});

test('只改喝水：以前的克數加起來不是 100% 也照原本的存，不會被擋', async ({ page }) => {
  await seed(page, { targets: { kcal: 1500, p: 100, c: 150, f: 50, ex: {} } });   // 26.7+40+30＝96.7%
  await openApp(page);
  await openSettings(page, '[data-screen=scr-targets]');
  await page.fill('#tgt-water', '2000');
  await page.click('#saveTargetBtn');
  const t = (await appState(page)).targets;
  expect([t.p, t.c, t.f, t.water, t.macroPct]).toEqual([100, 150, 50, 2000, undefined]);
});

test('首頁：吃了／目標的達成率、吃的熱量各佔幾 %，比目標少的提示可以補什麼；報告列配比', async ({ page }) => {
  await seed(page);
  await openApp(page);
  // 今天：P 30、C 130、F 32 → 熱量 P 120、C 520、F 288＝928：13%／56%／31%；目標 80/200/53＝20%／50%／30%
  await expect(page.locator('#summaryNutr')).toContainText('蛋白質 38%');   // 30 / 80
  const share = page.locator('[data-macro-share]');
  await expect(share).toContainText('蛋白質 13%／20%');
  await expect(share).toContainText('蛋白質比例偏少，可以補：蛋、豆腐');
  await closeScreens(page);
  await page.click('.mobile-nav-tab[data-tab=report]');
  await page.click('#genReportBtn');
  await expect(page.locator('#reportArea')).toContainText('熱量配比（實際）');
  await expect(page.locator('#reportArea')).toContainText('P 13%・C 56%・F 31%');
  await expect(page.locator('#reportArea th', { hasText: '配比%' })).toHaveCount(1);
  await expect(page.locator('#reportArea')).toContainText('達成 38%');
});

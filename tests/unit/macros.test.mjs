// 三大營養素配比（js/macros.js）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { idealWeight, pctFromGrams, gramsFromPct, adjustPct, suggestPct, checkPct, intakeShare, achieved, proteinFloorPct } from '../../js/macros.js';

test('標準體重：國健署 BMI 22（不用性別）、Devine、Robinson', () => {
  assert.equal(idealWeight('bmi22', 170), 63.6);
  assert.equal(idealWeight('bmi22', 160, 'f'), 56.3);
  assert.equal(idealWeight('devine', 170, 'm'), 65.9);
  assert.equal(idealWeight('devine', 160, 'f'), 52.4);
  assert.equal(idealWeight('robinson', 170, 'm'), 65.2);
  assert.equal(idealWeight('devine', 170), null);   // 要性別
  assert.equal(idealWeight('bmi22', null), null);
});
test('克數 ↔ 百分比', () => {
  assert.deepEqual(pctFromGrams(1600, { p: 80, c: 200, f: 53 }), { p: 20, c: 50, f: 29.8 });
  assert.deepEqual(gramsFromPct(1600, { p: 20, c: 50, f: 30 }), { p: 80, c: 200, f: 53 });
  assert.equal(pctFromGrams(0, { p: 1 }), null);
});
test('調一項，選的那一項補，第三項不動，總和 100', () => {
  const base = { p: 20, c: 50, f: 30 };
  assert.deepEqual(adjustPct(base, 'c', 55, 'f', { kcal: 1600 }).pct, { p: 20, c: 55, f: 25 });   // 碳水往上、脂肪往下
  assert.deepEqual(adjustPct(base, 'f', 33, 'p', { kcal: 1600 }).pct, { p: 17, c: 50, f: 33 });   // 脂肪往上、蛋白質往下
  assert.equal(adjustPct(base, 'c', 55, 'c').note, '請選另一項來補');
});
test('防呆：蛋白質不能低於標準體重 × 1.2 克；補的那一項超出範圍就少調一點；碳水至少 100 克', () => {
  // 1600 大卡、標準體重 63.6 → 蛋白質至少 76 克＝19.1%
  assert.equal(proteinFloorPct(1600, 63.6), 19.1);
  let r = adjustPct({ p: 20, c: 50, f: 30 }, 'p', 15, 'c', { kcal: 1600, ibw: 63.6 });
  assert.deepEqual(r.pct, { p: 19.1, c: 50.9, f: 30 });
  assert.match(r.note, /標準體重 × 1.2/);
  r = adjustPct({ p: 20, c: 50, f: 30 }, 'f', 35, 'p', { kcal: 1600, ibw: 63.6 });   // 由蛋白質補，蛋白質最多讓到 19.1
  assert.deepEqual(r.pct, { p: 19.1, c: 50, f: 30.9 });
  assert.match(r.note, /只能調到這裡/);
  r = adjustPct({ p: 20, c: 50, f: 30 }, 'c', 80, 'f', { kcal: 1600 });   // 碳水最多 70，脂肪最少 15
  assert.deepEqual(r.pct, { p: 20, c: 65, f: 15 });
  r = adjustPct({ p: 20, c: 50, f: 30 }, 'c', 30, 'p', { kcal: 1200 });   // 1200 大卡碳水至少 100 克＝33.3%
  assert.deepEqual(r.pct, { p: 36.7, c: 33.3, f: 30 });
  assert.match(r.note, /至少要 100 克/);
});
test('建議值：蛋白質＝標準體重 × 1.2（至少 15%）、脂肪 30%、碳水剩下的', () => {
  assert.deepEqual(suggestPct(1600, 63.6), { p: 19.1, c: 50.9, f: 30 });
  assert.deepEqual(suggestPct(2000, 50), { p: 15, c: 55, f: 30 });
  // 熱量低、標準體重高：碳水少於 45% 先少給脂肪
  assert.deepEqual(suggestPct(1200, 80), { p: 32, c: 45, f: 23 });
});
test('檢查：不能存的、只提醒的', () => {
  assert.deepEqual(checkPct({ p: 20, c: 50, f: 30 }, { kcal: 1600, ibw: 63.6 }), { errors: [], warns: [] });
  const w = checkPct({ p: 25, c: 45, f: 30 }, { kcal: 1600, ibw: 63.6 });
  assert.deepEqual(w.errors, []);
  assert.equal(w.warns.length, 2);   // 蛋白質 25 > 20、碳水 45 < 50
  const e = checkPct({ p: 10, c: 50, f: 30 }, { kcal: 1600, ibw: 63.6 });
  assert.ok(e.errors.some(x => x.includes('加起來')));
  assert.ok(e.errors.some(x => x.includes('低於標準體重')));
});
test('吃進去的熱量各佔幾 %；達成率', () => {
  assert.deepEqual(intakeShare({ p: 50, c: 150, f: 40 }), { p: 17, c: 52, f: 31 });
  assert.equal(intakeShare({}), null);
  assert.equal(achieved(60, 80), 75);
  assert.equal(achieved(60, null), null);
});

import { PRESETS, planFor, upsertPlan, targetsOn, plansInRange, bodyCompChange } from '../../js/macros.js';
test('建議組合：一般、減重保肌、常做重訓', () => {
  assert.equal(PRESETS.length, 3);
  assert.deepEqual(suggestPct(1600, 63.6, 'keepMuscle'), { p: 25.4, c: 49.6, f: 25 });   // 63.6 × 1.6 = 102 克
  assert.deepEqual(suggestPct(1600, 63.6, 'training'), { p: 31.8, c: 45, f: 23.2 });   // 碳水至少 45%，先少給脂肪
});
test('處方歷史：從改的那天開始；同一天只留最後一次；沒變不新增', () => {
  let plans = upsertPlan([], { kcal: 1600, p: 80, c: 200, f: 53, ex: {} }, '2026-12-16', 1);
  assert.deepEqual(plans, [{ id: 'plan_2026-12-16', from: '2026-12-16', kcal: 1600, p: 80, c: 200, f: 53, updatedAt: 1 }]);
  assert.equal(upsertPlan(plans, { kcal: 1600, p: 80, c: 200, f: 53 }, '2026-12-20', 2), null);   // 沒變
  plans = upsertPlan(plans, { kcal: 1600, p: 80, c: 220, f: 44, macroPct: { p: 20, c: 55, f: 25 } }, '2026-12-20', 3);
  plans = upsertPlan(plans, { kcal: 1600, p: 85, c: 215, f: 44, macroPct: { p: 21, c: 54, f: 25 } }, '2026-12-20', 4);
  assert.equal(plans.length, 2);
  assert.equal(planFor(plans, '2026-12-19').c, 200);
  assert.equal(planFor(plans, '2026-12-20').p, 85);
  assert.equal(planFor(plans, '2026-12-15'), null);
  const tg = { kcal: 1600, p: 85, c: 215, f: 44, water: 2000 };
  assert.deepEqual(targetsOn(tg, plans, '2026-12-18'), { ...tg, kcal: 1600, p: 80, c: 200, f: 53, ex: {}, macroPct: undefined });
  assert.equal(targetsOn(tg, plans, '2026-12-01'), tg);   // 還沒開始記處方：照現在的
  assert.deepEqual(plansInRange(plans, '2026-12-17', '2026-12-23').map(x => x.from), ['2026-12-16', '2026-12-20']);
  assert.deepEqual(plansInRange(plans, '2026-12-21', '2026-12-23').map(x => x.from), ['2026-12-20']);
});
test('體組成跟一個月前比：骨骼肌、四肢肌肉、體脂', () => {
  const days = {
    '2026-11-10': { smm: 25.0, asm: 18.2, bodyFat: 32, weight: 80 },
    '2026-11-30': { smm: 24.8, bodyFat: 31.5, weight: 79 },
    '2026-12-12': { smm: 24.4, asm: 17.8, bodyFat: 30.9, weight: 78, bmr: 1500 }
  };
  const r = bodyCompChange(days, '2026-12-16');
  assert.deepEqual([r.last, r.prev], ['2026-12-12', '2026-11-10']);   // 21 天以前最近的一次
  assert.deepEqual(r.rows.map(x => [x.key, x.diff]), [['smm', -0.6], ['asm', -0.4], ['bodyFat', -1.1], ['weight', -2], ['bmr', null]]);
  assert.equal(bodyCompChange({}, '2026-12-16'), null);
});

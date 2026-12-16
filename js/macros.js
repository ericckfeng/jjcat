// 三大營養素配比（純函式，有單元測試）
// 每日目標的蛋白質 P、碳水 C、脂肪 F：百分比和克數都可以調，調一項由使用者選的另一項補，總和永遠 100%。
// 防呆：蛋白質不低於「標準體重 × 1.2 克」（營養師：減重時要保住肌肉）；超出合理範圍不能存；偏離國健署建議提醒。
// 標準體重可以選算法：國健署 BMI 22（預設，台灣營養師常用）、Devine、Robinson（國際臨床常用）。

export const MACROS = ['p', 'c', 'f'];
export const KCAL_PER_G = { p: 4, c: 4, f: 9 };
export const LABEL = { p: '蛋白質', c: '碳水', f: '脂肪' };
export const PROTEIN_FLOOR = 1.2;    // 每公斤標準體重至少幾克蛋白質
export const MIN_CARB_G = 100;
// 不能存的範圍（佔熱量 %）：超出就是過度失衡
export const HARD = { p: [10, 40], c: [30, 70], f: [15, 40] };
// 國健署（國人膳食營養素參考攝取量）建議的範圍：超出只提醒
export const SOFT = { p: [10, 20], c: [50, 60], f: [20, 30] };

export const IBW_METHODS = [
  { key: 'bmi22', label: '國健署 BMI 22', sub: '身高²（公尺）× 22，台灣常用' },
  { key: 'devine', label: 'Devine 公式', sub: '國際臨床常用' },
  { key: 'robinson', label: 'Robinson 公式', sub: '國際臨床常用' }
];

const r1 = (n) => Math.round(n * 10) / 10;

// 標準體重（公斤）：Devine、Robinson 要性別；沒有身高（或要性別卻沒有）回 null
export function idealWeight(method, heightCm, sex) {
  const h = Number(heightCm);
  if (!(h >= 100 && h <= 250)) return null;
  if (method !== 'devine' && method !== 'robinson') return r1(22 * (h / 100) ** 2);
  if (sex !== 'm' && sex !== 'f') return null;
  const over = h / 2.54 - 60;   // 超過 5 呎幾吋
  const [base, per] = method === 'devine' ? (sex === 'm' ? [50, 2.3] : [45.5, 2.3]) : (sex === 'm' ? [52, 1.9] : [49, 1.7]);
  return r1(base + per * over);
}

// 克數 → 佔熱量 %（以目標熱量為分母）
export function pctFromGrams(kcal, g) {
  const k = Number(kcal);
  if (!(k > 0)) return null;
  const out = {};
  MACROS.forEach(m => { out[m] = r1((Number(g[m]) || 0) * KCAL_PER_G[m] / k * 100); });
  return out;
}
// 佔熱量 % → 克數
export function gramsFromPct(kcal, pct) {
  const out = {};
  MACROS.forEach(m => { out[m] = Math.round(Number(kcal) * (Number(pct[m]) || 0) / 100 / KCAL_PER_G[m]); });
  return out;
}
// 蛋白質下限換成 %（這個熱量下）
export function proteinFloorPct(kcal, ibw) {
  return ibw > 0 && kcal > 0 ? r1(ibw * PROTEIN_FLOOR * 4 / kcal * 100) : 0;
}

// 調一項：key 改成 value（%），差的由 balance 補。回傳 { pct, note }；note 有字＝被防呆擋住、改成能調到的最接近值
export function adjustPct(pct, key, value, balance, { kcal, ibw } = {}) {
  if (key === balance) return { pct: { ...pct }, note: '請選另一項來補' };
  const lo = { ...Object.fromEntries(MACROS.map(m => [m, HARD[m][0]])) };
  const hi = { ...Object.fromEntries(MACROS.map(m => [m, HARD[m][1]])) };
  const floor = proteinFloorPct(kcal, ibw);
  if (floor > lo.p) lo.p = Math.min(floor, hi.p);
  if (kcal > 0) lo.c = Math.max(lo.c, r1(MIN_CARB_G * 4 / kcal * 100));
  let want = r1(Number(value));
  let note = '';
  const clampKey = Math.min(hi[key], Math.max(lo[key], want));
  if (clampKey !== want) note = key === 'p' && want < lo.p && lo.p === floor ? '蛋白質不能低於標準體重 × ' + PROTEIN_FLOOR + ' 克' : key === 'c' && want < lo.c && lo.c > HARD.c[0] ? '碳水至少要 ' + MIN_CARB_G + ' 克' : LABEL[key] + '只能在 ' + lo[key] + '～' + hi[key] + '% 之間';
  want = clampKey;
  // 補的那一項也不能超出範圍：超出就少調一點
  const delta = want - pct[key];
  const nb = r1(pct[balance] - delta);
  const nbc = Math.min(hi[balance], Math.max(lo[balance], nb));
  if (nbc !== nb) {
    note = note || (balance === 'p' && nb < lo.p && lo.p === floor ? '蛋白質不能低於標準體重 × ' + PROTEIN_FLOOR + ' 克，只能調到這裡' : LABEL[balance] + '只能在 ' + lo[balance] + '～' + hi[balance] + '% 之間，只能調到這裡');
    want = r1(pct[key] + (pct[balance] - nbc));
  }
  const out = { ...pct, [key]: want, [balance]: r1(pct[balance] - (want - pct[key])) };
  // 第三項不動；四捨五入的誤差補在 balance
  const third = MACROS.find(m => m !== key && m !== balance);
  out[balance] = r1(100 - out[key] - out[third]);
  return { pct: out, note };
}

// 建議值：蛋白質＝標準體重 × 1.2 克（至少 15%），脂肪 30%，碳水是剩下的（碳水少於 45% 時先少給脂肪，最少 20%）
export function suggestPct(kcal, ibw) {
  const k = Number(kcal);
  if (!(k > 0)) return null;
  let p = Math.max(15, proteinFloorPct(k, ibw));
  p = Math.min(p, HARD.p[1]);
  let f = 30;
  let c = 100 - p - f;
  if (c < 45) { f = Math.max(20, f - (45 - c)); c = 100 - p - f; }
  return { p: r1(p), c: r1(c), f: r1(f) };
}

// 檢查一組配比：errors 不能存，warns 只提醒
export function checkPct(pct, { kcal, ibw } = {}) {
  const errors = [];
  const warns = [];
  const sum = r1(MACROS.reduce((s, m) => s + (Number(pct[m]) || 0), 0));
  if (Math.abs(sum - 100) > 0.5) errors.push('加起來要是 100%（現在 ' + sum + '%）');
  MACROS.forEach(m => {
    const v = Number(pct[m]) || 0;
    if (v < HARD[m][0] || v > HARD[m][1]) errors.push(LABEL[m] + ' ' + v + '% 太' + (v < HARD[m][0] ? '少' : '多') + '（' + HARD[m][0] + '～' + HARD[m][1] + '%）');
    else if (v < SOFT[m][0] || v > SOFT[m][1]) warns.push(LABEL[m] + ' ' + v + '%，國健署建議 ' + SOFT[m][0] + '～' + SOFT[m][1] + '%');
  });
  const g = kcal > 0 ? gramsFromPct(kcal, pct) : null;
  if (g && ibw > 0 && g.p < Math.round(ibw * PROTEIN_FLOOR)) errors.push('蛋白質 ' + g.p + ' 克，低於標準體重 × ' + PROTEIN_FLOOR + '＝' + Math.round(ibw * PROTEIN_FLOOR) + ' 克');
  if (g && g.c < MIN_CARB_G) errors.push('碳水 ' + g.c + ' 克，至少要 ' + MIN_CARB_G + ' 克');
  return { errors, warns };
}

// 吃進去的熱量裡，三大營養素各佔幾 %（以三大營養素的熱量加總為分母；都沒有回 null）
export function intakeShare(g) {
  const k = MACROS.reduce((s, m) => s + (Number(g[m]) || 0) * KCAL_PER_G[m], 0);
  if (!(k > 0)) return null;
  const out = {};
  MACROS.forEach(m => { out[m] = Math.round((Number(g[m]) || 0) * KCAL_PER_G[m] / k * 100); });
  return out;
}
// 達成率 %：吃了 / 目標
export function achieved(val, target) {
  return target > 0 ? Math.round((Number(val) || 0) / target * 100) : null;
}

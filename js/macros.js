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

// 給沒有營養師的人選的建議組合：蛋白質＝標準體重 × 幾克，脂肪佔幾 %，碳水是剩下的
export const PRESETS = [
  { key: 'general', label: '一般', perKg: 1.2, f: 30, sub: '蛋白質每公斤標準體重 1.2 克、脂肪 30%' },
  { key: 'keepMuscle', label: '減重保肌', perKg: 1.6, f: 25, sub: '蛋白質 1.6 克、脂肪 25%，減重時保住肌肉' },
  { key: 'training', label: '常做重訓', perKg: 2.0, f: 25, sub: '蛋白質 2.0 克、脂肪 25%' }
];
// 建議值：蛋白質＝標準體重 × 組合的克數（至少 15%、至少下限），脂肪照組合，碳水是剩下的（碳水少於 45% 時先少給脂肪，最少 20%）
export function suggestPct(kcal, ibw, preset = 'general') {
  const k = Number(kcal);
  if (!(k > 0)) return null;
  const ps = PRESETS.find(x => x.key === preset) || PRESETS[0];
  const want = ibw > 0 ? r1(ibw * ps.perKg * 4 / k * 100) : 0;
  let p = Math.max(15, proteinFloorPct(k, ibw), want);
  p = Math.min(p, HARD.p[1]);
  let f = ps.f;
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

/* ---------- 處方歷史（最上層 targetPlans，清單：[{ id: 'plan_<日期>', from, kcal, p, c, f, macroPct?, ex?, updatedAt }]） ---------- */
// 改處方從改的那天開始算；同一天改好幾次只留最後一次。報告每天對照當天的處方，舊的日子不會被新處方誤判
const PLAN_KEYS = ['kcal', 'p', 'c', 'f'];
const sameNum = (a, b) => (Number(a) || 0) === (Number(b) || 0);
export function planFor(plans, date) {
  return (plans || []).filter(x => x && x.from && x.from <= date).sort((a, b) => a.from.localeCompare(b.from)).pop() || null;
}
// 目標有變（或還沒有處方）：回傳新的清單；沒變回 null
export function upsertPlan(plans, targets, today, at) {
  const t = targets || {};
  if (!(Number(t.kcal) > 0)) return null;
  const cur = planFor(plans, today);
  const exSame = JSON.stringify(cur && cur.ex || {}) === JSON.stringify(t.ex || {});
  if (cur && PLAN_KEYS.every(k => sameNum(cur[k], t[k])) && exSame) return null;
  const plan = { id: 'plan_' + today, from: today, kcal: t.kcal, p: t.p ?? null, c: t.c ?? null, f: t.f ?? null, updatedAt: at };
  if (t.macroPct) plan.macroPct = { ...t.macroPct };
  if (t.ex && Object.keys(t.ex).length) plan.ex = { ...t.ex };
  return [...(plans || []).filter(x => x.id !== plan.id), plan];
}
// 那一天的目標：有處方用處方的熱量、三大營養素、份數；其他（喝水、步數…）照現在的目標
export function targetsOn(targets, plans, date) {
  const pl = planFor(plans, date);
  if (!pl) return targets;
  return { ...targets, kcal: pl.kcal, p: pl.p, c: pl.c, f: pl.f, ex: pl.ex || targets.ex || {}, macroPct: pl.macroPct };
}
// 一段期間用過的處方（期間開始那天有效的，加上期間內改的）
export function plansInRange(plans, from, to) {
  const first = planFor(plans, from);
  const inside = (plans || []).filter(x => x.from > from && x.from <= to).sort((a, b) => a.from.localeCompare(b.from));
  return [...(first ? [first] : []), ...inside];
}

/* ---------- 給營養師的調整參考：體組成跟一個月前比 ---------- */
// days：每日資料；找最近一次有骨骼肌或體脂的，再找 21 天以前最近的一次比
export const BC_KEYS = [['smm', '骨骼肌', 'kg'], ['asm', '四肢肌肉', 'kg'], ['bodyFat', '體脂率', '%'], ['weight', '體重', 'kg'], ['bmr', '基礎代謝', 'kcal']];
export function bodyCompChange(days, today, gapDays = 21) {
  const has = (d) => d && (Number(d.smm) > 0 || Number(d.bodyFat) > 0);
  const dates = Object.keys(days || {}).filter(k => k <= today && has(days[k])).sort();
  if (!dates.length) return null;
  const last = dates[dates.length - 1];
  const t = new Date(last + 'T12:00:00');
  t.setDate(t.getDate() - gapDays);
  const limit = t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0');
  const prev = dates.filter(k => k <= limit).pop() || null;
  const rows = BC_KEYS.map(([k, label, unit]) => {
    const a = Number((days[last] || {})[k]) || null;
    const b = prev ? Number((days[prev] || {})[k]) || null : null;
    return { key: k, label, unit, now: a, before: b, diff: a != null && b != null ? r1(a - b) : null };
  }).filter(x => x.now != null);
  return { last, prev, rows };
}

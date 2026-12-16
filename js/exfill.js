// 六大類份數的 AI 推估（純函式，有單元測試）
// 營養標示、自己輸入、我的食物常常沒有份數，營養師的報告六大類就是空的。
// 拍營養標示時順便估（ai.js 的 LABEL_PROMPT）；以前記的、我的食物，一次列給 AI 估（「第 1 筆、第 2 筆」編號，
// 對照記在 App 裡，不要 AI 抄 id），使用者看過、勾選才寫進去，標 exAi（AI 估的）。
import { EX_KEYS, EX_META, EX_DEFAULT_NUTR } from './nutrition.js';
import { parsePastedTable } from './packs.js';
import { readNumber } from './numtext.js';

// AI 回答用的名字 → App 的 key
export const AI_EX = { grain: 'grain', protein: 'prot', vegetable: 'veg', fruit: 'fruit', dairy: 'dairy', oil: 'oil' };
export const EX_COLS = [['grain', '全穀雜糧'], ['prot', '豆魚蛋肉'], ['veg', '蔬菜'], ['fruit', '水果'], ['dairy', '乳品'], ['oil', '油脂與堅果種子']];
export const EX_HEAD = ['編號', ...EX_COLS.map(([, t]) => t + '(份)')];
export const MAX_ROWS = 40;   // 一次最多幾筆（AI 回答太長會被截斷）

const r1 = (n) => Math.round(n * 10) / 10;

// AI 的 { grain, protein, vegetable, fruit, dairy, oil } → App 的 ex；全部是 0 回 null
export function normalizeEx(obj) {
  if (!obj || typeof obj !== 'object') return null;
  const ex = {};
  Object.entries(AI_EX).forEach(([ai, k]) => {
    const v = readNumber(obj[ai] ?? obj[k]);
    if (v != null && v > 0 && v < 30) ex[k] = r1(v);
  });
  return Object.keys(ex).length ? ex : null;
}
// 份數換算回熱量（國健署代換表每份的熱量）
export function exKcal(ex) {
  return Math.round(EX_KEYS.reduce((s, k) => s + (Number(ex && ex[k]) || 0) * EX_DEFAULT_NUTR[k].kcal, 0));
}
// 份數算出來的熱量和這一筆差很多：提醒（還是可以用，由使用者決定）
export function exWarn(ex, kcal) {
  if (!ex || !(kcal > 0)) return '';
  const k = exKcal(ex);
  return Math.abs(k - kcal) > Math.max(60, kcal * 0.35) ? '份數換算約 ' + k + ' 大卡，和這一筆的 ' + Math.round(kcal) + ' 大卡差很多' : '';
}
export function exText(ex) {
  return ex ? EX_KEYS.filter(k => ex[k]).map(k => EX_META[k].short + ' ' + ex[k]).join('・') : '';
}
export function scaleEx(ex, k) {
  if (!ex || !(k > 0)) return null;
  const out = {};
  EX_KEYS.forEach(x => { const v = r1((Number(ex[x]) || 0) * k); if (v > 0) out[x] = v; });
  return Object.keys(out).length ? out : null;
}

// 要估的清單 → 給自己的 AI App 的說明（rows：[{ no, name, amount, kcal, p, c, f }]）
const csvCell = (v) => { const s = String(v == null ? '' : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
export function exListCsv(rows) {
  return ['編號,名稱,份量,熱量(kcal),蛋白質(g),碳水(g),脂肪(g)']
    .concat(rows.map(r => [r.no, r.name, r.amount || '', r.kcal, r.p ?? '', r.c ?? '', r.f ?? ''].map(csvCell).join(','))).join('\n');
}
export function exPrompt(rows) {
  return [
    '你是台灣的營養師助理。下面是我吃的東西（每一列是「這個份量」的熱量和營養素），請依台灣國民健康署「食物代換表」估每一列的六大類份數。',
    '份數是這一列整個份量的總份數，可以有小數（到 0.5 就好）；沒有的填 0。混合的食物（例如便當、麵包、飲料）要拆到各類。',
    '請只回一個 CSV 表格，放在 ```csv 程式碼區塊裡，不要其他說明。第一列是欄位名稱，固定是：',
    EX_HEAD.join(','),
    '「編號」照我給的寫，每一列都要有。只寫數字，不加單位。',
    '',
    '```csv',
    exListCsv(rows),
    '```'
  ].join('\n');
}
// Gemini（有 Key 的）用的結構化回答
export const EX_SCHEMA = {
  type: 'OBJECT',
  properties: {
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: { no: { type: 'INTEGER' }, grain: { type: 'NUMBER' }, protein: { type: 'NUMBER' }, vegetable: { type: 'NUMBER' }, fruit: { type: 'NUMBER' }, dairy: { type: 'NUMBER' }, oil: { type: 'NUMBER' } },
        required: ['no']
      }
    }
  },
  required: ['items']
};
export function exGeminiPrompt(rows) {
  return [
    '你是台灣的營養師助理。下面每一列是一樣食物「這個份量」的熱量和營養素，請依台灣國民健康署「食物代換表」估每一列的六大類份數（全穀雜糧 grain、豆魚蛋肉 protein、蔬菜 vegetable、水果 fruit、乳品 dairy、油脂與堅果種子 oil）。',
    '份數是這一列整個份量的總份數，可以有小數；沒有的填 0。混合的食物要拆到各類。no 照我給的編號。',
    exListCsv(rows)
  ].join('\n');
}
// Gemini 的回答 → Map(編號 → ex)
export function exFromGemini(obj) {
  const out = new Map();
  ((obj && obj.items) || []).forEach(it => { const no = Number(it && it.no); const ex = normalizeEx(it); if (no > 0 && ex) out.set(no, ex); });
  return out;
}
// 貼回來的回答 → Map(編號 → ex)；讀不到表格回空的 Map
export function exFromPaste(text) {
  const rows = parsePastedTable(text);
  const out = new Map();
  const headAt = rows.findIndex(r => r.some(c => String(c).includes('編號')));
  if (headAt < 0) return out;
  const head = rows[headAt].map(h => String(h || '').replace(/\s/g, ''));
  const col = (word) => head.findIndex(h => h.includes(word));
  const ci = { no: col('編號'), grain: col('全穀'), prot: col('豆魚蛋肉'), veg: col('蔬菜'), fruit: col('水果'), dairy: col('乳品'), oil: col('油脂') };
  if (ci.no < 0) return out;
  rows.slice(headAt + 1).forEach(r => {
    const no = readNumber(r[ci.no]);
    if (!(no > 0)) return;
    const raw = {};
    EX_KEYS.forEach(k => { if (ci[k] >= 0) raw[k] = r[ci[k]]; });
    const ex = normalizeEx(raw);
    out.set(Math.round(no), ex);   // 全部 0 的也記（null）：AI 說這一筆沒有份數
  });
  return out;
}

// 一段期間裡沒有份數的記錄（待查、沒熱量的不算；AI 估過的不再問，包括 AI 說沒有份數的，例如黑咖啡）
export function logCandidates(logs, dates) {
  const out = [];
  dates.forEach(date => (logs[date] || []).forEach(it => {
    if (!it || it.pending || !(Number(it.kcal) > 0) || it.exAi || it.exRule) return;
    if (it.ex && Object.values(it.ex).some(v => Number(v) > 0)) return;
    out.push({ kind: 'log', date, id: it.id, name: it.name, amount: it.grams ? Math.round(it.grams) + ' g' : it.servings ? it.servings + ' 份' : '', kcal: Math.round(it.kcal), p: it.p, c: it.c, f: it.f });
  }));
  return out;
}
// 編上「第幾筆」（給 AI 的編號），最多 MAX_ROWS 筆
export function numberRows(rows) {
  return rows.slice(0, MAX_ROWS).map((r, i) => ({ ...r, no: i + 1 }));
}

/* ---------- (A) 不用 AI：依營養素換算份數（國健署食物代換表每份的營養素反推） ---------- */
// 碳水、蛋白質、脂肪分不出來自哪一類（飯、水果、牛奶的碳水都一樣），所以要選「這是什麼類的食物」，名稱看得出來的先猜好
export const RULE_CATS = [
  { key: 'grain', label: '主食・便當・小吃・點心', icon: '🍚' },
  { key: 'prot', label: '肉魚蛋豆', icon: '🥚' },
  { key: 'dairy', label: '奶類', icon: '🥛' },
  { key: 'fruit', label: '水果・果汁', icon: '🍎' },
  { key: 'veg', label: '蔬菜', icon: '🥬' },
  { key: 'oil', label: '油脂・堅果', icon: '🥜' }
];
const CAT_WORDS = [
  ['grain', /便當|飯|麵|粥|餃|包子|饅頭|吐司|麵包|三明治|漢堡|披薩|粽|米糕|蛋餅|餅乾|蛋糕/],   // 混合的餐點先算主食
  ['dairy', /牛奶|鮮奶|奶粉|優格|優酪|起司|乳酪|拿鐵|奶茶(?!.*珍珠)/],
  ['oil', /堅果|花生|腰果|杏仁|核桃|開心果|芝麻|瓜子|酪梨|奶油|美乃滋/],
  ['fruit', /[蘋芭香木鳳葡奇番]果|香蕉|橘|柳丁|橙|葡萄|西瓜|木瓜|芒果|鳳梨|奇異果|草莓|蓮霧|芭樂|水梨|柿|果汁/],
  ['veg', /青菜|高麗菜|菠菜|地瓜葉|空心菜|花椰菜|沙拉(?!.*(雞|蛋|鮪))|燙.*菜|炒.*菜|蔬菜|菇/],
  ['prot', /雞胸|雞腿|雞肉|豬|牛排|牛肉|魚|蝦|蛋(?!糕|餅|捲)|豆腐|豆干|豆漿|毛豆|鮪魚|鮭魚|滷味/]
];
export function guessCat(name) {
  const s = String(name || '');
  const hit = CAT_WORDS.find(([, re]) => re.test(s));
  return hit ? hit[0] : 'grain';
}
// 份數到 0.5（營養師慣用），太少的不列；p／c／f 都沒有回 null
export function exFromMacros(n, cat) {
  const p = Number(n && n.p) || 0, c = Number(n && n.c) || 0, f = Number(n && n.f) || 0;
  if (!(n && (n.p != null || n.c != null || n.f != null)) || !(p + c + f > 0)) return null;
  const half = (x) => Math.round(Math.max(0, x) * 2) / 2;
  let ex = {};
  if (cat === 'prot') {
    const pr = p / 7;
    ex = { prot: pr, grain: c / 15, oil: (f - pr * 5) / 5 };
  } else if (cat === 'dairy') {
    const d = p / 8;
    ex = { dairy: d, grain: (c - d * 12) / 15, oil: (f - d * 4) / 5 };   // 多的碳水（加糖）算全穀、多的脂肪算油脂
  } else if (cat === 'fruit') {
    ex = { fruit: c / 15 };
  } else if (cat === 'veg') {
    ex = { veg: c / 5, oil: f / 5 };   // 炒的、拌的青菜：油算油脂
  } else if (cat === 'oil') {
    ex = { oil: f / 5 };
  } else {   // 主食、便當、小吃、點心：碳水→全穀，扣掉全穀的蛋白質→豆魚蛋肉，扣掉豆魚蛋肉的脂肪→油脂
    const g = c / 15;
    const pr = (p - g * 2) / 7;
    ex = { grain: g, prot: pr, oil: (f - Math.max(0, pr) * 5) / 5 };
  }
  const out = {};
  Object.entries(ex).forEach(([k, v]) => { const x = half(v); if (x > 0) out[k] = x; });
  return Object.keys(out).length ? out : null;
}

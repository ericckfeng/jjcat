// AI 辨識（使用者自己的 Gemini API Key；預設關閉）
//   (A) 拍餐點或用一句話 → 拆成品項（名稱、估計克數、熱量、三大營養素、六大類份數）
//   (B) 拍包裝營養標示 → 每份的熱量與營養素
// Key 只存在這台裝置（state.meta.ai），不進同步檔、不進備份檔。
// 這個檔案不碰畫面：組請求、呼叫 API、整理回傳的資料（整理的部分是純函式，有單元測試）。
//
// 用 generateContent 端點：瀏覽器的 CORS 只允許 content-type、x-goog-api-key 兩個標頭
// （新的 interactions API 要求的 Api-Revision 標頭會被 CORS 擋掉，網頁無法使用）。
// 模型用 -latest 別名，舊版下架時不必改程式；找不到模型（404）才換下一個。

import { kjToKcal } from './foods.js';
import { parsePastedTable } from './packs.js';
import { readNumber } from './numtext.js';
import { normalizeEx, EX_COLS } from './exfill.js';

export const AI_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models/';
export const AI_MODELS = ['gemini-flash-latest', 'gemini-3.5-flash-lite'];

const EX_KEYS = ['grain', 'prot', 'veg', 'fruit', 'dairy', 'oil'];
const r1 = (v) => Math.round(v * 10) / 10;
const numOr = (v, d = null) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : d; };

/* ---------------- 提示詞與回傳格式 ---------------- */

const EX_SCHEMA = {
  type: 'OBJECT',
  properties: { grain: { type: 'NUMBER' }, protein: { type: 'NUMBER' }, vegetable: { type: 'NUMBER' }, fruit: { type: 'NUMBER' }, dairy: { type: 'NUMBER' }, oil: { type: 'NUMBER' } }
};
export const MEAL_SCHEMA = {
  type: 'OBJECT',
  properties: {
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          name: { type: 'STRING' }, grams: { type: 'NUMBER' }, kcal: { type: 'NUMBER' },
          protein: { type: 'NUMBER' }, carbs: { type: 'NUMBER' }, fat: { type: 'NUMBER' }, sugar: { type: 'NUMBER' }, sodium_mg: { type: 'NUMBER' }, exchanges: EX_SCHEMA
        },
        required: ['name', 'grams', 'kcal']
      }
    },
    note: { type: 'STRING' }
  },
  required: ['items']
};
export const LABEL_SCHEMA = {
  type: 'OBJECT',
  properties: {
    found: { type: 'BOOLEAN' },
    name: { type: 'STRING' },
    serving_g: { type: 'NUMBER' },
    servings_per_package: { type: 'NUMBER' },
    kcal: { type: 'NUMBER' }, kj: { type: 'NUMBER' }, protein: { type: 'NUMBER' }, fat: { type: 'NUMBER' }, carbs: { type: 'NUMBER' },
    sugar: { type: 'NUMBER' }, sodium_mg: { type: 'NUMBER' },
    exchanges: { type: 'OBJECT', properties: { grain: { type: 'NUMBER' }, protein: { type: 'NUMBER' }, vegetable: { type: 'NUMBER' }, fruit: { type: 'NUMBER' }, dairy: { type: 'NUMBER' }, oil: { type: 'NUMBER' } } },
    per_100g: { type: 'OBJECT', properties: { kcal: { type: 'NUMBER' }, protein: { type: 'NUMBER' }, fat: { type: 'NUMBER' }, carbs: { type: 'NUMBER' }, sugar: { type: 'NUMBER' }, sodium_mg: { type: 'NUMBER' } } }
  },
  required: ['found']
};

export function mealPrompt(text) {
  return [
    '你是台灣的營養師助理。請辨識這一餐吃了哪些食物，每一樣分開列出（例如便當要拆成飯、主菜、各樣配菜）。',
    '名稱用台灣常用的繁體中文。grams 是估計的可食重量（公克；飲料用毫升當公克）。',
    'kcal、protein、carbs、fat 是這個份量的總量。exchanges 依台灣國民健康署「食物代換表」估六大類份數（全穀雜糧 grain、豆魚蛋肉 protein、蔬菜 vegetable、水果 fruit、乳品 dairy、油脂與堅果種子 oil），沒有就填 0。',
    '份量依台灣常見的份量估計。不確定的也列出最可能的食物，在 note 用一句話說明不確定的地方。',
    '照片裡看得到包裝上的營養標示的，熱量和營養素照標示換算成吃的量，sugar（糖，公克）、sodium_mg（鈉，毫克）也照標示填；看不到標示的 sugar、sodium_mg 不要填。',
    '如果不是食物，items 回傳空陣列，note 說明原因。',
    text ? '使用者的描述：' + text : '請看照片。'
  ].join('\n');
}
export const LABEL_PROMPT = [
  '這是台灣食品包裝上的「營養標示」。請讀出每一份的數值。',
  'serving_g 是「每一份量」幾公克（毫升），servings_per_package 是「本包裝含」幾份。',
  '標示有「每 100 公克（毫升）」那一欄的，per_100g 照那一欄填（kcal、protein、fat、carbs、sugar、sodium_mg）；沒有那一欄就不要填 per_100g。',
  '如果標示只有「每 100 公克（毫升）」，serving_g 填 100，數值照每 100 公克填。',
  'name 填產品名稱（看不到就留空）。kcal 是熱量（大卡、kcal）。標示上有千焦耳（kJ）的，照原數字填在 kj，不要自己換算；只有千焦耳、沒有大卡時 kcal 留空。',
  'protein 蛋白質、fat 脂肪、carbs 碳水化合物、sugar 糖（公克），sodium_mg 鈉（毫克）。',
  'exchanges：依產品是什麼、和上面一份的營養素，照台灣國民健康署「食物代換表」估「一份」的六大類份數（全穀雜糧 grain、豆魚蛋肉 protein、蔬菜 vegetable、水果 fruit、乳品 dairy、油脂與堅果種子 oil），可以有小數，沒有的填 0。這是估的，標示上沒有。',
  '照片裡找不到營養標示，found 回傳 false。'
].join('\n');

/* ---------------- 呼叫 API ---------------- */

export function buildRequest({ prompt, imageDataUrl = null, schema }) {
  const parts = [{ text: prompt }];
  if (imageDataUrl) {
    const m = /^data:([^;]+);base64,(.+)$/.exec(imageDataUrl);
    if (m) parts.push({ inline_data: { mime_type: m[1], data: m[2] } });
  }
  return {
    contents: [{ role: 'user', parts }],
    generationConfig: { responseMimeType: 'application/json', responseSchema: schema, temperature: 0.2 }
  };
}

// 把 API 的錯誤分成幾種，畫面依種類給長輩看得懂的說明
// detail：給使用者截圖用的原始原因（HTTP 狀態碼＋Google 的英文訊息），方便查問題
export class AiError extends Error {
  constructor(kind, message, detail = '') { super(message || kind); this.kind = kind; this.detail = detail; }
}
export function errorDetail(status, body) {
  const err = (Array.isArray(body) ? body[0] : body) || {};
  const e = err.error || {};
  return [status, e.status, String(e.message || '').slice(0, 160)].filter(Boolean).join(' ');
}
export function classifyError(status, body) {
  const err = (Array.isArray(body) ? body[0] : body) || {};
  const e = err.error || {};
  const reason = ((e.details || []).find(d => d.reason) || {}).reason || '';
  const msg = String(e.message || '');
  if (reason === 'API_KEY_INVALID' || /API key not valid/i.test(msg)) return 'key';
  if (status === 429 || e.status === 'RESOURCE_EXHAUSTED') return 'quota';
  if (status === 403) return /referer|referrer/i.test(msg) || reason === 'API_KEY_HTTP_REFERRER_BLOCKED' ? 'referrer' : 'forbidden';
  if (status === 404) return 'model';
  if (status === 503 || /overloaded|high demand/i.test(msg)) return 'busy';
  if (status >= 500) return 'server';
  return 'other';
}

// 從回應取出模型產生的文字（generateContent；也容許 interactions 的形狀）
export function responseText(json) {
  const j = Array.isArray(json) ? json[0] : json;
  if (!j) return '';
  const cand = j.candidates && j.candidates[0];
  if (cand && cand.content && Array.isArray(cand.content.parts)) return cand.content.parts.map(p => p.text || '').join('');
  if (Array.isArray(j.steps)) {
    return j.steps.filter(s => s.type === 'model_output').flatMap(s => s.content || []).map(c => c.text || '').join('');
  }
  return j.output_text || j.text || '';
}
export function parseJsonText(text) {
  const t = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '').trim();
  try { return JSON.parse(t); } catch (e) { throw new AiError('parse', '', t ? 'JSON: ' + t.slice(0, 80) : ''); }
}
// 回應成功但沒有內容：被安全過濾擋掉、或字數用完被截斷
export function emptyReason(json) {
  const j = (Array.isArray(json) ? json[0] : json) || {};
  const block = j.promptFeedback && j.promptFeedback.blockReason;
  if (block) return 'blocked ' + block;
  const cand = j.candidates && j.candidates[0];
  return cand && cand.finishReason && cand.finishReason !== 'STOP' ? 'finish ' + cand.finishReason : '';
}

// 模型找不到（404）或太忙（503）就換下一個；每個模型最多等 timeoutMs，不讓畫面一直卡住
// info（可不給）：成功時寫入實際回答的模型 info.model，給「檢查 AI」顯示
export async function callGemini({ key, request, fetchFn = fetch, models = AI_MODELS, timeoutMs = 60000, info = null }) {
  if (!key) throw new AiError('key');
  let last = new AiError('other');
  for (const model of models) {
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    let res, body = null;
    try {
      res = await fetchFn(AI_ENDPOINT + encodeURIComponent(model) + ':generateContent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify(request),
        signal: ctrl ? ctrl.signal : undefined
      });
      try { body = await res.json(); } catch (e) { body = null; }
    } catch (e) {
      if (ctrl && ctrl.signal.aborted) { last = new AiError('timeout', '', model); continue; }
      throw new AiError('network', '', String((e && e.message) || ''));
    } finally {
      if (timer) clearTimeout(timer);
    }
    if (res.ok) {
      const text = responseText(body);
      if (!text.trim()) throw new AiError('empty', '', model + ' ' + emptyReason(body));
      if (info) info.model = model;
      return parseJsonText(text);
    }
    const kind = classifyError(res.status, body);
    last = new AiError(kind, '', model + ' ' + errorDetail(res.status, body));
    if (kind !== 'model' && kind !== 'busy') throw last;
  }
  throw last;
}

/* ---------------- 整理回傳的資料（純函式） ---------------- */

// (A) → { items: [{ name, grams, kcal, p, c, f, ex }], note, skipped }
// 不合理的品項不收，但名字記在 skipped（畫面要告訴使用者，不能悄悄不見）
export function normalizeMeal(obj) {
  const skipped = [];
  const items = (obj && Array.isArray(obj.items) ? obj.items : []).map(it => {
    const name = String((it && it.name) || '').trim().slice(0, 40);
    const grams = Math.round(numOr(it.grams, 0));
    const kcal = Math.round(numOr(it.kcal, 0));
    if (!name) return null;
    if (!(grams > 0) || grams > 3000 || kcal > 5000) { skipped.push(name); return null; }
    const e = it.exchanges || {};
    const raw = { grain: e.grain, prot: e.protein, veg: e.vegetable, fruit: e.fruit, dairy: e.dairy, oil: e.oil };
    const ex = {};
    EX_KEYS.forEach(k => { const v = numOr(raw[k], 0); if (v > 0 && v < 30) ex[k] = r1(v); });
    const m = (v) => { const n = numOr(v); return n == null ? null : r1(n); };
    const na = numOr(it.sodium_mg);
    const item = { name, grams, kcal, p: m(it.protein), c: m(it.carbs), f: m(it.fat), ex: Object.keys(ex).length ? ex : null };
    // 糖、鈉：照片看得到營養標示才有（沒有就不寫，報告才知道這筆沒有資料）
    if (m(it.sugar) != null) item.sugar = m(it.sugar);
    if (na != null) item.na = Math.round(na);
    return item;
  }).filter(Boolean);
  return { items: items.slice(0, 15), note: String((obj && obj.note) || '').trim().slice(0, 200), skipped };
}

// AI 的品項 → 「食物」形狀（每 100 g），可以直接用查食物的克數換算、改克數
// 每 100 g 的值不四捨五入：換回原本的克數時要剛好等於 AI 給的數字
export function aiItemToFood(item, source) {
  const k = 100 / item.grams;
  const per = (v) => (v == null ? null : v * k);
  const exPer100g = item.ex ? Object.fromEntries(Object.entries(item.ex).map(([key, v]) => [key, v * k])) : null;
  return {
    id: null, name: item.name, ai: source,
    note: 'AI 估算',
    per100g: { kcal: item.kcal * k, p: per(item.p), c: per(item.c), f: per(item.f), sugar: per(item.sugar), na: per(item.na) },
    exPer100g
  };
}

// (B) → { name, servingG, servings, kcal, p, c, f, sugar, na } 或 null（找不到標示）
// 只有千焦耳（kJ）的標示由程式換成大卡（不讓 AI 自己算）；kj 有值＝標示上有千焦耳
// 每 100 克的數字：標示有「每 100 公克」那一欄用那一欄；沒有就用每份÷每份克數換算；都沒有回 null
function per100Of(obj, kcal) {
  const p1 = obj.per_100g || {};
  const r = (v) => (v == null ? null : Math.round(v * 10) / 10);
  const k100 = numOr(p1.kcal);
  if (k100 != null && k100 > 0 && k100 < 1000) {
    return { kcal: Math.round(k100), p: r(numOr(p1.protein)), f: r(numOr(p1.fat)), c: r(numOr(p1.carbs)), sugar: r(numOr(p1.sugar)), na: numOr(p1.sodium_mg) == null ? null : Math.round(numOr(p1.sodium_mg)) };
  }
  const g = numOr(obj.serving_g);
  if (!(g > 0) || kcal == null) return null;
  const k = 100 / g;
  const by = (v) => { const n = numOr(v); return n == null ? null : r(n * k); };
  const na = numOr(obj.sodium_mg);
  return { kcal: Math.round(kcal * k), p: by(obj.protein), f: by(obj.fat), c: by(obj.carbs), sugar: by(obj.sugar), na: na == null ? null : Math.round(na * k) };
}
export function normalizeLabel(obj) {
  if (!obj || obj.found === false) return null;
  const kj = numOr(obj.kj);
  let kcal = numOr(obj.kcal);
  // 沒有大卡，或 AI 把千焦耳的數字也填進大卡（兩個一樣）→ 用千焦耳換算
  if (kj != null && kj > 0 && (kcal == null || Math.abs(kcal - kj) < 1)) kcal = kjToKcal(kj);
  if (kcal == null || kcal > 5000) return null;
  const m = (v) => { const n = numOr(v); return n == null ? null : r1(n); };
  return {
    name: String(obj.name || '').trim().slice(0, 40),
    servingG: m(obj.serving_g), servings: m(obj.servings_per_package),
    kcal: Math.round(kcal), kj: kj == null ? null : Math.round(kj), p: m(obj.protein), c: m(obj.carbs), f: m(obj.fat), sugar: m(obj.sugar),
    na: numOr(obj.sodium_mg) == null ? null : Math.round(obj.sodium_mg),
    ex: normalizeEx(obj.exchanges),   // 一份的六大類份數（AI 估的，標示上沒有）
    per100: per100Of(obj, kcal)       // 每 100 克（毫升）：吃了幾克就能算，不用「幾份」
  };
}

// 測試 Key 用的最小請求
export const PING_REQUEST = {
  contents: [{ role: 'user', parts: [{ text: '回傳 {"ok": true}' }] }],
  generationConfig: { responseMimeType: 'application/json', responseSchema: { type: 'OBJECT', properties: { ok: { type: 'BOOLEAN' } } } }
};

/* ---------------- 檢查 AI 能不能用（設定頁） ---------------- */

// 依序檢查：(1) 文字回答 (2) 讀照片（App 自己畫的一張營養標示，答案已知）。
// 每一步回傳 { name, ok, ms, model, kind, detail, note }，畫面照著列出來，使用者截圖就能查。
export const CHECK_KCAL = 123;
export async function runAiCheck({ key, labelImage, fetchFn = fetch, clock = () => Date.now(), timeoutMs = 60000 }) {
  const steps = [];
  const step = async (name, request, verify) => {
    const info = {};
    const t0 = clock();
    try {
      const out = await callGemini({ key, request, fetchFn, timeoutMs, info });
      const note = verify(out);
      steps.push({ name, ok: !note, ms: clock() - t0, model: info.model || '', kind: note ? 'wrong' : '', detail: '', note: note || '' });
    } catch (e) {
      steps.push({ name, ok: false, ms: clock() - t0, model: '', kind: e.kind || 'other', detail: e.detail || String(e.message || ''), note: '' });
    }
    return steps[steps.length - 1].ok;
  };
  const textOk = await step('文字', PING_REQUEST, (o) => (o && o.ok === true ? '' : 'AI 回答的內容不對：' + JSON.stringify(o).slice(0, 60)));
  // 文字都不行（Key、網路、額度），照片一定也不行，不必再等
  if (textOk && labelImage) {
    await step('照片', buildRequest({ prompt: LABEL_PROMPT, imageDataUrl: labelImage, schema: LABEL_SCHEMA }), (o) => {
      const lb = normalizeLabel(o);
      if (!lb) return 'AI 看不到測試圖上的營養標示';
      return lb.kcal === CHECK_KCAL ? '' : 'AI 讀到 ' + lb.kcal + ' 大卡（應該是 ' + CHECK_KCAL + '）';
    });
  }
  return steps;
}

// 檢查結果 → 給使用者看／複製傳給開發者的文字
export function checkReport(steps) {
  return steps.map(s => (s.ok ? '✓ ' : '✗ ') + s.name + '：' + (s.ok ? '正常' : '失敗') + '（' + (s.ms / 1000).toFixed(1) + ' 秒' +
    (s.model ? '，' + s.model : '') + '）' + (s.note ? '\n  ' + s.note : '') + (s.kind && s.kind !== 'wrong' ? '\n  代碼：' + [s.kind, s.detail].filter(Boolean).join(' ') : '')).join('\n');
}

/* ---------------- 用自己的 AI App（不用 Key：複製提示詞 → 傳照片 → 貼回答） ---------------- */
// 回答一律請 AI 用表格（```csv）；貼回來時 Markdown 表格、「名稱：xx」一行一行也讀得懂。
// 讀回來後整理成和 Gemini 回傳一樣的形狀，再走同一個 normalizeMeal／normalizeLabel。
export const MEAL_PASTE_HEAD = ['名稱', '克數', '熱量(kcal)', '蛋白質(g)', '碳水(g)', '脂肪(g)', '糖(g)', '鈉(mg)', '全穀雜糧(份)', '豆魚蛋肉(份)', '蔬菜(份)', '水果(份)', '乳品(份)', '油脂與堅果種子(份)'];
export function mealPastePrompt(text) {
  return [
    '你是台灣的營養師助理。請看我傳的照片（或我的描述），辨識這一餐吃了哪些食物，每一樣分開列出（例如便當要拆成飯、主菜、各樣配菜）。',
    '請只回一個 CSV 表格，放在 ```csv 程式碼區塊裡，不要其他說明。第一列是欄位名稱，固定是：',
    MEAL_PASTE_HEAD.join(','),
    '名稱用台灣常用的繁體中文；克數是估計的可食重量（飲料用毫升當克）；熱量、蛋白質、碳水、脂肪是這個份量的總量；照片看得到營養標示的，照標示換算、糖和鈉也照標示填，看不到標示的糖、鈉留空；六大類份數依台灣國民健康署「食物代換表」估，沒有就填 0。只寫數字，不加單位。',
    '不確定的也列出最可能的食物。不是食物的話，回答「沒有食物」。',
    text ? '我的描述：' + text : ''
  ].filter(Boolean).join('\n');
}
export const LABEL_PASTE_HEAD = ['名稱', '每份克數', '本包裝份數', '熱量(kcal)', '千焦耳(kJ)', '蛋白質(g)', '脂肪(g)', '碳水(g)', '糖(g)', '鈉(mg)', ...EX_COLS.map(([, t]) => t + '(份)'), '每100克熱量(kcal)', '每100克蛋白質(g)', '每100克脂肪(g)', '每100克碳水(g)', '每100克糖(g)', '每100克鈉(mg)'];
export const LABEL_PASTE_PROMPT = [
  '這是台灣食品包裝上的「營養標示」照片。請讀出每一份的數值。',
  '請只回一個 CSV 表格，放在 ```csv 程式碼區塊裡，不要其他說明。第一列是欄位名稱，固定是：',
  LABEL_PASTE_HEAD.join(','),
  '第二列是數值，只寫數字、不加單位。標示只有「每 100 公克（毫升）」的，每份克數填 100、數值照每 100 公克填。標示上只有千焦耳的，填在千焦耳、熱量留空，不要自己換算。名稱是產品名稱，看不到就留空。',
  '「每100克」那六欄照標示上「每 100 公克（毫升）」那一欄填（台灣的標示大多有），沒有那一欄就留空。',
  '「全穀雜糧」到「油脂與堅果種子」六欄是六大類份數：依產品是什麼和一份的營養素，照台灣國民健康署「食物代換表」估「一份」的份數（標示上沒有，是估的），可以有小數，沒有的填 0。',
  '照片裡找不到營養標示的話，回答「找不到營養標示」。'
].join('\n');

// 貼上的回答 → 表格。表格讀不到時，試試「名稱：xx」一行一行的寫法
function pastedTable(text) {
  const rows = parsePastedTable(text);
  if (rows.length >= 2 && rows[0].length >= 2) return rows;   // 只有一欄的不是表格（例如一行一行寫的）
  const kv = String(text || '').split(/\r?\n/).map(l => l.match(/^\s*[-*•]?\s*([^:：|]{1,20})[:：]\s*(.+?)\s*$/)).filter(Boolean);
  return kv.length >= 2 ? [kv.map(m => m[1].trim()), kv.map(m => m[2].trim())] : [];
}
// 空白＝不知道：回傳 undefined（和 Gemini 沒給的欄位一樣；null 會被 numOr 當成 0）
const num = readNumber;   // 「約 450」「450-500」「1.2k」都讀得懂（numtext.js）
function colFinder(head) {
  const h = head.map(x => String(x || '').replace(/\s/g, ''));
  return (words, not = null) => h.findIndex(x => words.some(w => x.includes(w)) && !(not && not.test(x)));
}

// AI 沒照表格回答、一行寫一樣的：「1. 白飯 1 碗（約 200 克）：約 280 大卡，蛋白質 5 克」
// 有寫大卡的行才算一樣食物；合計、總熱量那行不算
function proseItems(text) {
  const NUM = '(\\d[\\d.,]*(?:\\s*[-~～到至]\\s*\\d[\\d.,]*)?)';
  const kcalRe = new RegExp(NUM + '\\s*(?:大卡|千卡|kcal|卡路里|卡)', 'i');
  const gramRe = new RegExp(NUM + '\\s*(?:公克|克|毫升|(?<![mk])g(?![a-z])|ml|c\\.?c\\.?)', 'i');
  const after = (word) => new RegExp(word + '[^\\d\\n]{0,4}' + NUM);
  return String(text || '').split(/\r?\n/).map(raw => {
    const l = raw.replace(/\*\*/g, '').replace(/^\s*(?:[-*•・]|\d+[.、)）])\s*/, '').trim();
    const k = l.match(kcalRe);
    if (!k || /合計|總計|總共|總熱量|一共|加起來/.test(l)) return null;
    const name = l.split(/[：:（(，,｜|]|\s*約?\s*\d/)[0].trim();
    if (!name) return null;
    const pick = (re) => { const m = l.match(re); return m ? num(m[1]) : undefined; };
    return { name, grams: pick(gramRe), kcal: num(k[1]), protein: pick(after('蛋白質')), carbs: pick(after('(?:碳水|醣類)')), fat: pick(after('脂肪')), sugar: pick(after('(?<!醣)糖')), sodium_mg: pick(after('鈉')), exchanges: {} };
  }).filter(Boolean);
}

// 一餐 → 和 normalizeMeal 一樣的 { items, note, skipped }（讀不到：items 空的）
export function mealFromPaste(text) {
  const rows = pastedTable(text);
  if (rows.length < 2) return normalizeMeal({ items: proseItems(text), note: '' });
  const col = colFinder(rows[0]);
  const c = {
    name: col(['名稱', '食物', '品項']), grams: col(['克數', '重量', '份量']), kcal: col(['熱量', '大卡']),
    p: col(['蛋白質']), carb: col(['碳水', '醣類']), fat: col(['脂肪'], /油脂與堅果|油脂\(份|份/),
    sugar: col(['糖']), na: col(['鈉']),
    grain: col(['全穀', '主食']), prot: col(['豆魚蛋肉', '蛋白質類']), veg: col(['蔬菜']), fruit: col(['水果']), dairy: col(['乳品', '奶']), oil: col(['油脂與堅果', '油脂(份'])
  };
  if (c.name < 0) return normalizeMeal({ items: proseItems(text), note: '' });
  const at = (r, i) => (i >= 0 ? r[i] : '');
  const items = rows.slice(1).map(r => ({
    name: at(r, c.name), grams: num(at(r, c.grams)), kcal: num(at(r, c.kcal)),
    protein: num(at(r, c.p)), carbs: num(at(r, c.carb)), fat: num(at(r, c.fat)), sugar: num(at(r, c.sugar)), sodium_mg: num(at(r, c.na)),
    exchanges: { grain: num(at(r, c.grain)), protein: num(at(r, c.prot)), vegetable: num(at(r, c.veg)), fruit: num(at(r, c.fruit)), dairy: num(at(r, c.dairy)), oil: num(at(r, c.oil)) }
  }));
  return normalizeMeal({ items, note: '' });
}

// 營養標示 → 和 normalizeLabel 一樣（讀不到是 null）
export function labelFromPaste(text) {
  const rows = pastedTable(text);
  if (rows.length < 2) return null;
  const col = colFinder(rows[0]);
  const r = rows[1];
  const at = (i) => (i >= 0 ? r[i] : '');
  return normalizeLabel({
    name: at(col(['名稱', '品名', '產品'])), serving_g: num(at(col(['每份克數', '每一份量', '每份', '克數']))), servings_per_package: num(at(col(['包裝份數', '本包裝']))),
    kcal: num(at(col(['熱量', '大卡'], /千焦/))), kj: num(at(col(['千焦', 'kJ', 'kj']))), protein: num(at(col(['蛋白質']))), fat: num(at(col(['脂肪'], /飽和|反式/))),
    carbs: num(at(col(['碳水', '醣類']))), sugar: num(at(col(['糖'], /醣/))), sodium_mg: num(at(col(['鈉']))),
    exchanges: { grain: at(col(['全穀'])), protein: at(col(['豆魚蛋肉'])), vegetable: at(col(['蔬菜'])), fruit: at(col(['水果'])), dairy: at(col(['乳品'])), oil: at(col(['油脂與堅果', '油脂(份'])) },
    per_100g: { kcal: num(at(col(['每100克熱量']))), protein: num(at(col(['每100克蛋白質']))), fat: num(at(col(['每100克脂肪']))), carbs: num(at(col(['每100克碳水']))), sugar: num(at(col(['每100克糖']))), sodium_mg: num(at(col(['每100克鈉']))) }
  });
}

/* ---------- 一週回顧：給自己的 AI App 看（不用 Key，使用者自己分享出去） ---------- */
// 每天吃了什麼，一天一行：「11/18（一）早餐 燕麥 300、豆漿 120｜午餐 …｜共 1650 kcal」
// logs: state.logs；meals: [[key, 名稱]]（照餐別順序）；dayLabel(date) → 「11/18（一）」
export function foodDiaryLines(logs, dates, { meals, dayLabel }) {
  return dates.map(d => {
    const list = (logs && logs[d]) || [];
    if (!list.length) return dayLabel(d) + ' 沒有記錄';
    const parts = meals.map(([key, label]) => {
      const xs = list.filter(i => i.meal === key);
      return xs.length ? label + ' ' + xs.map(i => i.name + ' ' + Math.round(Number(i.kcal) || 0) + (i.pending ? '（暫估）' : '')).join('、') : null;
    }).filter(Boolean);
    const total = Math.round(list.reduce((a, i) => a + (Number(i.kcal) || 0), 0));
    return dayLabel(d) + ' ' + parts.join('｜') + '｜共 ' + total + ' kcal';
  });
}
// summary：給營養師的文字摘要（report.js 的 buildReportText）；diary：foodDiaryLines
export function weekReviewPrompt(summary, diary) {
  return [
    '你是台灣的營養師助理，個性溫和、會鼓勵人。下面是我上週的飲食記錄，請幫我看看。',
    '請用繁體中文（台灣）、簡單好懂的話回答，給長輩看也懂，全部不超過 300 字：',
    '1. 這週做得好的 2～3 件事（要具體，說到我吃的東西）。',
    '2. 下週可以試的 1～2 件小事（具體、做得到，例如「午餐便當多一份青菜」，不要一次改很多）。',
    '3. 我常吃的外食，有沒有比較好的點法或換法。',
    '注意：每日目標是營養師訂的，不要叫我改目標；不要診斷疾病；有吃藥或身體狀況的問題，請提醒我問營養師或醫生。標「暫估」的熱量還不準。',
    '',
    summary,
    '',
    '【每天吃了什麼】（數字是熱量 kcal）',
    ...diary
  ].join('\n');
}

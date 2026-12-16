// 用 AI 補六大類份數：最近 30 天沒份數的記錄、我的食物 → 有 Key 的直接問 Gemini，沒有的複製給自己的 AI App、貼回答
// → 看過、勾選才寫進去（記錄 ex＋exAi，我的食物 exPerServing／exPer100g＋exAi）。純函式在 js/exfill.js
import { callGemini, buildRequest } from '../ai.js';
import { isPerServing, servingKcal, servingText, servingNutrients } from '../myfoods.js';
import { nutrientsFor } from '../foods.js';
import { EX_SCHEMA, exGeminiPrompt, exPrompt, exFromGemini, exFromPaste, exText, exWarn, scaleEx, logCandidates, numberRows, RULE_CATS, guessCat, exFromMacros } from '../exfill.js';
import { $, addDays, datesBetween, esc, fmtMD, now, persist, state, todayStr, uid } from './core.js';
import { renderAll } from './today.js';
import { customFoods, foodPacks } from './my-foods.js';
import { packsWithMine, splitVariant } from '../packs.js';
import { aiErrorText, aiKey, setBox, shareToAi } from './ai-scan.js';

// mode：'ai'（AI 估）或 'rule'（依營養素換算，cats＝每一筆選的類別）
export const exfill = { src: 'log', rows: [], results: null, picked: new Set(), mode: 'ai', cats: new Map() };

function mineCandidates() {
  return customFoods().filter(f => !f.exAi && !f.exRule && !(f.exPerServing && Object.keys(f.exPerServing).length) && !(f.exPer100g && Object.keys(f.exPer100g).length))
    .map(f => {
      const n = isPerServing(f) ? servingNutrients(f, 1) : nutrientsFor(f, (f.serving && f.serving.g) || 100);
      return { kind: 'mine', id: f.id, name: f.name, amount: servingText(f), kcal: servingKcal(f), p: n.p, c: n.c, f: n.f };
    }).filter(r => r.kcal > 0);
}
// 自己匯入的資料庫（不含外食圖書館）裡沒份數的：資料庫本身不改，補了份數存成「自己的版本」（customFoods 標 packId＋replaces，原本的藏起來）
const hasEx = (f) => (f.exPerServing && Object.keys(f.exPerServing).length) || (f.exPer100g && Object.keys(f.exPer100g).length);
function packCandidates() {
  const out = [];
  packsWithMine(foodPacks(), customFoods()).forEach(pk => (pk.foods || []).forEach(f => {
    if (f.exAi || f.exRule || hasEx(f) || f.removed) return;
    const n = isPerServing(f) ? servingNutrients(f, 1) : nutrientsFor(f, (f.serving && f.serving.g) || 100);
    const kcal = servingKcal(f);
    if (kcal > 0) out.push({ kind: 'pack', id: f.id, packId: pk.id, own: Boolean(f.packId), name: (f.brand ? f.brand + ' ' : '') + f.name, amount: servingText(f), kcal, p: n.p, c: n.c, f: n.f });
  }));
  return out;
}
function candidates(src) {
  return src === 'mine' ? mineCandidates() : src === 'pack' ? packCandidates() : logCandidates(state.logs, datesBetween(addDays(todayStr(), -29), todayStr()));
}
// 補了份數的資料庫食物：已經是自己的版本就直接改；原本的就複製一份成自己的版本
function packFoodFor(r) {
  if (r.own) return customFoods().find(x => x.id === r.id) || null;
  const pk = foodPacks().find(p => p.id === r.packId);
  const orig = pk && (pk.foods || []).find(x => x.id === r.id);
  if (!orig) return null;
  const { base, variant } = splitVariant(orig.name);
  const copy = { ...JSON.parse(JSON.stringify(orig)), id: uid('cf'), packId: pk.id, replaces: orig.id, base: orig.base || base, variant: orig.variant || variant || null, brand: orig.brand || null };
  customFoods().push(copy);
  return copy;
}

export function openExfill() {
  exfill.results = null;
  exfill.picked = new Set();
  setBox('exfillNote', null, '');
  $('exfillPaste').classList.add('hidden');
  $('exfillPasteText').value = '';
  pickSrc(exfill.src);
}
function pickSrc(src) {
  exfill.src = src;
  exfill.rows = numberRows(candidates(src));
  exfill.results = null;
  $('exfillPaste').classList.add('hidden');
  renderExfill();
}
export function renderExfill() {
  document.querySelectorAll('[data-exfill-src]').forEach(b => {
    const src = b.getAttribute('data-exfill-src');
    const n = candidates(src).length;
    b.classList.toggle('is-active', src === exfill.src);
    b.textContent = { mine: '我的食物', pack: '我的資料庫', log: '最近 30 天的記錄' }[src] + '（' + n + '）';
    if (src === 'pack') b.classList.toggle('hidden', !foodPacks().length);   // 沒有自己匯入的資料庫就不出現
  });
  const rows = exfill.rows;
  const res = exfill.results;
  $('exfillList').innerHTML = rows.length ? rows.map(r => {
    const got = res && res.has(r.no);
    const ex = got ? res.get(r.no) : null;
    const warn = ex ? exWarn(ex, r.kcal) : '';
    const sub = [r.date ? fmtMD(r.date) : '', r.amount, r.kcal + ' 大卡'].filter(Boolean).join('・');
    return `<label class="pick-row ${got ? 'cursor-pointer' : ''}">
      ${res ? `<input type="checkbox" data-exfill-no="${r.no}" class="big-check" ${exfill.picked.has(r.no) ? 'checked' : ''} ${got ? '' : 'disabled'} />` : `<span class="text-base text-stone-400 tabular-nums w-6 shrink-0">${r.no}</span>`}
      <span class="min-w-0 flex-1"><span class="block text-lg font-semibold text-stone-900 break-words">${esc(r.name)}</span>
      <span class="block text-base text-stone-500">${esc(sub)}</span>
      ${res && exfill.mode === 'rule' ? `<select data-exfill-cat="${r.no}" class="field text-base mt-1" aria-label="這是什麼類的食物">${RULE_CATS.map(c => `<option value="${c.key}"${exfill.cats.get(r.no) === c.key ? ' selected' : ''}>${c.icon} ${c.label}</option>`).join('')}</select>` : ''}
      ${res ? `<span class="block text-base ${got ? 'text-emerald-800' : 'text-rose-700'}">${got ? (ex ? exText(ex) : '沒有六大類份數（例如黑咖啡、茶）') : exfill.mode === 'rule' ? '沒有蛋白質、碳水、脂肪，算不出來' : 'AI 沒有回這一筆'}</span>` : ''}
      ${warn ? `<span class="block text-base text-amber-800">⚠ ${esc(warn)}</span>` : ''}</span></label>`;
  }).join('') : '<p class="rounded-2xl bg-emerald-50 text-emerald-900 p-4 text-lg">👍 都有六大類份數了</p>';
  $('exfillGoBtn').classList.toggle('hidden', Boolean(res) || !rows.length);
  $('exfillRuleBtn').classList.toggle('hidden', Boolean(res) || !rows.length);
  $('exfillGoBtn').textContent = (aiKey() ? '請 AI 估（' : '📤 傳給我的 AI App（') + rows.length + ' 筆）';
  $('exfillApplyBtn').classList.toggle('hidden', !res);
  $('exfillApplyBtn').textContent = '套用勾選的（' + exfill.picked.size + ' 筆）';
  $('exfillApplyBtn').disabled = !exfill.picked.size;
}
function gotResults(map, mode = 'ai') {
  exfill.mode = mode;
  exfill.results = map;
  // 預設勾：有回答、和熱量對得上的；差很多的不勾（使用者自己看）
  exfill.picked = new Set(exfill.rows.filter(r => map.has(r.no) && !(map.get(r.no) && exWarn(map.get(r.no), r.kcal))).map(r => r.no));
  const missing = exfill.rows.filter(r => !map.has(r.no)).length;
  setBox('exfillNote', missing ? 'err' : 'info', mode === 'rule'
    ? (missing ? missing + ' 筆沒有蛋白質、碳水、脂肪，算不出來。' : '') + '依營養素換算：類別是照名稱猜的，不對的請改，份數會重算；混合的食物（便當、小吃）請選「主食・便當・小吃・點心」。'
    : (missing ? 'AI 沒有回 ' + missing + ' 筆（可以之後再補一次）。' : '') + '看一下對不對，不對的取消勾選；⚠ 的是份數換算的熱量和這一筆差很多，預設沒勾。');
  $('exfillPaste').classList.add('hidden');
  renderExfill();
}
async function goAi() {
  const rows = exfill.rows;
  if (!rows.length) return;
  if (!aiKey()) {
    const how = await shareToAi(exPrompt(rows), null);
    if (how === 'aborted') return;
    $('exfillPaste').classList.remove('hidden');
    setBox('exfillNote', 'info', how === 'failed' ? '這台裝置沒辦法自動複製：請改用有 AI App 的手機，或到設定開啟 Gemini。' : how === 'shared' ? '已經傳給 AI App。AI 回答後複製，回來貼在下面。' : '清單和說明已經複製好了：打開你的 AI App（或 chatgpt.com、gemini.google.com）貼上。');
    $('exfillPasteText').focus({ preventScroll: true });
    return;
  }
  const btn = $('exfillGoBtn');
  btn.disabled = true; btn.textContent = 'AI 估算中…';
  try {
    gotResults(exFromGemini(await callGemini({ key: aiKey(), request: buildRequest({ prompt: exGeminiPrompt(rows), schema: EX_SCHEMA }) })));
  } catch (e) {
    setBox('exfillNote', 'err', aiErrorText(e));
  } finally {
    btn.disabled = false;
    renderExfill();
  }
}
function applyExfill() {
  const at = now();
  let n = 0;
  exfill.rows.filter(r => exfill.picked.has(r.no) && exfill.results.has(r.no)).forEach(r => {
    const ex = exfill.results.get(r.no);
    if (r.kind === 'log') {
      const it = (state.logs[r.date] || []).find(x => x.id === r.id);
      if (!it) return;
      if (ex) it.ex = ex; else delete it.ex;
      if (exfill.mode === 'rule') it.exRule = true; else it.exAi = true;
      it.updatedAt = at;
    } else {
      const f = r.kind === 'pack' ? packFoodFor(r) : customFoods().find(x => x.id === r.id);
      if (!f) return;
      if (ex) {
        if (isPerServing(f)) f.exPerServing = ex;
        else f.exPer100g = scaleEx(ex, 100 / ((f.serving && f.serving.g) || 100));
      }
      if (exfill.mode === 'rule') f.exRule = true; else f.exAi = true;
      f.updatedAt = at;
    }
    n++;
  });
  persist();
  renderAll();
  setBox('exfillNote', 'ok', '已補上 ' + n + ' ' + (exfill.src === 'log' ? '筆' : '樣') + '的六大類份數（標「' + (exfill.mode === 'rule' ? '依營養素換算' : 'AI 估') + '」）。'
    + (exfill.src === 'pack' ? '\n資料庫原本的不會改，補上的存成你自己的版本（標「改過」）；之後換新版資料庫也不會蓋掉。' : ''));
  exfill.results = null;
  exfill.rows = numberRows(candidates(exfill.src));
  renderExfill();
}

// 依營養素換算：有 P／C／F 的才算得出來
function ruleResults() {
  const out = new Map();
  exfill.rows.forEach(r => {
    if (r.p == null && r.c == null && r.f == null) return;
    out.set(r.no, exFromMacros(r, exfill.cats.get(r.no) || guessCat(r.name)));
  });
  return out;
}

export function setup() {
  $('scr-exfill').addEventListener('click', (e) => {
    const b = e.target.closest('[data-exfill-src]');
    if (b) pickSrc(b.getAttribute('data-exfill-src'));
  });
  $('exfillList').addEventListener('change', (e) => {
    const cb = e.target.closest('[data-exfill-no]');
    if (!cb) return;
    const no = Number(cb.getAttribute('data-exfill-no'));
    if (cb.checked) exfill.picked.add(no); else exfill.picked.delete(no);
    renderExfill();
  });
  $('exfillGoBtn').addEventListener('click', goAi);
  // 不用 AI：類別照名稱猜，依營養素換算
  $('exfillRuleBtn').addEventListener('click', () => {
    exfill.cats = new Map(exfill.rows.map(r => [r.no, guessCat(r.name)]));
    gotResults(ruleResults(), 'rule');
  });
  $('exfillList').addEventListener('change', (e) => {
    const sel = e.target.closest('[data-exfill-cat]');
    if (!sel) return;
    const no = Number(sel.getAttribute('data-exfill-cat'));
    exfill.cats.set(no, sel.value);
    exfill.results = ruleResults();
    const r = exfill.rows.find(x => x.no === no);
    const ex = exfill.results.get(no);
    if (ex && !exWarn(ex, r.kcal)) exfill.picked.add(no);
    renderExfill();
  });
  $('exfillReadBtn').addEventListener('click', () => {
    const map = exFromPaste($('exfillPasteText').value);
    if (!map.size) { setBox('exfillNote', 'err', '讀不到 AI 的回答：請把 AI 回答的整段（表格）複製、貼上。'); return; }
    gotResults(map);
  });
  $('exfillApplyBtn').addEventListener('click', applyExfill);
}

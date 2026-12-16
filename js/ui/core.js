// 共用的小工具、狀態與儲存、照片快取、提示訊息／確認視窗、營養欄位元件、新增／刪除記錄
// （從 js/app.js 拆出來；app.js 只負責依序啟動）
import { RULE_CATS, exFromMacros, exText, guessCat } from '../exfill.js';
import { EX_KEYS, EX_DEFAULT_NUTR, MEAL_KEYS, MACRO_KEYS, MACRO_META, EX_META } from '../nutrition.js';
import { photoDB } from '../db.js';
import { pickExtras, mergeExtras } from '../sync.js';
import { formFromManual } from '../myfoods.js';
import { renderTiles } from './screens.js';
import { askWhen, deleteEntryPhotos, morePhotoKeys, newPhotoKey, renderAll } from './today.js';
import { renderMascot } from './buddy.js';
import { gapHint } from './settings.js';
import { saveAsMyFood } from './label-calc.js';
import { scheduleSync, setLocalPhotoKey } from './cloud-sync.js';
export const STORAGE_KEY = 'diet_tracker_v2';
export const LEGACY_KEY = 'daily_calorie_tracker_v1';
export const $ = (id) => document.getElementById(id);
/* ---------------- 工具 ---------------- */
export function toDateStr(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
export function todayStr() { return toDateStr(new Date()); }
export function parseDate(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
export function addDays(s, n) { const d = parseDate(s); d.setDate(d.getDate() + n); return toDateStr(d); }
export function datesBetween(from, to) {
  const out = [];
  let cur = from;
  while (cur <= to && out.length < 400) { out.push(cur); cur = addDays(cur, 1); }
  return out;
}
export function fmtMD(s) { const d = parseDate(s); return (d.getMonth() + 1) + '/' + d.getDate(); }
export function esc(str) {
  return String(str ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
export function num(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
export function r1(n) { return Math.round(n * 10) / 10; }
export function fmt(n, digits = 0) {
  if (n === null || n === undefined || !Number.isFinite(n)) return '–';
  return digits ? r1(n).toLocaleString(undefined, { maximumFractionDigits: 1 }) : Math.round(n).toLocaleString();
}
export function uid(prefix) { return prefix + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
export function nowTime() { const d = new Date(); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }
export function inferMeal() {
  const h = new Date().getHours();
  if (h < 10) return 'breakfast';
  if (h < 14) return 'lunch';
  if (h < 17) return 'snack';
  return 'dinner';
}
export function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}
/* ---------------- 營養計算 ---------------- */
export function cleanEx(ex) {
  if (!ex || typeof ex !== 'object') return null;
  const out = {};
  EX_KEYS.forEach(k => { const v = num(ex[k]); if (v) out[k] = r1(v); });
  return Object.keys(out).length ? out : null;
}
export function scaleNutr(src, mult) {
  const m = (v) => (v === null || v === undefined ? null : r1(v * mult));
  let ex = null;
  if (src.ex) {
    ex = {};
    EX_KEYS.forEach(k => { if (src.ex[k]) ex[k] = src.ex[k] * mult; });
    ex = cleanEx(ex);
  }
  const na = num(src.na);
  return { kcal: Math.max(0, Math.round((num(src.kcal) || 0) * mult)), p: m(num(src.p)), c: m(num(src.c)), f: m(num(src.f)), sugar: m(num(src.sugar)), na: na == null ? null : Math.round(na * mult), ex };
}
export function deriveFromEx(ex) {
  const t = { kcal: 0, p: 0, c: 0, f: 0 };
  EX_KEYS.forEach(k => {
    const n = num(ex && ex[k]) || 0;
    const d = EX_DEFAULT_NUTR[k];
    t.kcal += n * d.kcal; t.p += n * d.p; t.c += n * d.c; t.f += n * d.f;
  });
  return { kcal: Math.round(t.kcal), p: r1(t.p), c: r1(t.c), f: r1(t.f) };
}
// 一筆記錄的鈉、糖：有存就用存的；以前沒存的（Rev. 84 以前）交給 food-pick.js 註冊的函式從原本的食物回頭算
export let sodiumSugarDeriver = null;
export function setSodiumSugarDeriver(fn) { sodiumSugarDeriver = fn; }
export function itemSodiumSugar(it) {
  if (it.na != null || it.sugar != null) return { na: it.na ?? null, sugar: it.sugar ?? null };
  return sodiumSugarDeriver ? sodiumSugarDeriver(it) : null;
}
export function dayTotals(date) {
  const list = state.logs[date] || [];
  const t = { kcal: 0, p: 0, c: 0, f: 0, fiber: 0, fiberItems: 0, na: 0, naItems: 0, sugar: 0, sugarItems: 0, ex: {}, macroItems: 0, exItems: 0, pending: 0, count: list.length, meals: {} };
  EX_KEYS.forEach(k => { t.ex[k] = 0; });
  MEAL_KEYS.forEach(k => { t.meals[k] = 0; });
  list.forEach(it => {
    t.kcal += it.kcal || 0;
    if (t.meals[it.meal] !== undefined) t.meals[it.meal] += it.kcal || 0;
    if (it.p != null || it.c != null || it.f != null) {
      t.macroItems++;
      t.p += it.p || 0; t.c += it.c || 0; t.f += it.f || 0;
    }
    if (it.ex) { t.exItems++; EX_KEYS.forEach(k => { t.ex[k] += it.ex[k] || 0; }); }
    // 膳食纖維：只有衛福部資料、我的食物有填的記錄才有（fiber），其他記錄不知道
    if (it.fiber != null) { t.fiberItems++; t.fiber += it.fiber || 0; }
    // 鈉、糖：一樣只算有資料的記錄（查食物、我的食物、資料庫、營養標示）
    const ns = itemSodiumSugar(it);
    if (ns && ns.na != null) { t.naItems++; t.na += Number(ns.na) || 0; }
    if (ns && ns.sugar != null) { t.sugarItems++; t.sugar += Number(ns.sugar) || 0; }
    if (it.pending) t.pending++;
  });
  t.p = r1(t.p); t.c = r1(t.c); t.f = r1(t.f); t.fiber = r1(t.fiber); t.na = Math.round(t.na); t.sugar = r1(t.sugar);
  EX_KEYS.forEach(k => { t.ex[k] = r1(t.ex[k]); });
  return t;
}
/* ---------------- 狀態與儲存 ---------------- */
export const DEFAULT_TARGETS = { kcal: 1800, p: null, c: null, f: null, ex: {}, weight: null };
export const state = {
  targets: { ...DEFAULT_TARGETS, ex: {} },
  logs: {},
  days: {},
  quickItems: [],   // 舊版「常吃的」：不再顯示、不再新增，但要原樣保留、照常同步（見 DATA_FORMAT.md）
  customFoods: [],
  profile: { name: '' },
  targetsAt: 0,
  profileAt: 0,
  tomb: {},
  meta: { lastBackup: null, installHintDismissed: false, deviceId: null, cloud: { linked: false, email: '', auto: true, lastBackup: null, knownModified: null, dirty: false, needAuth: false } }
};
export const ui = {
  date: todayStr(),
  meal: inferMeal(),
  tab: 'log',
  trendRange: 7,
  bodyMetric: 'weight'
};
// 只存在這支手機（設定、狀態），不需要同步
export function persistLocal() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (e) {
    showError('⚠ 無法儲存，請先下載備份');
  }
}
// 資料有變：存起來並安排同步
export function persist() {
  state.meta.cloud.dirty = true;
  persistLocal();
  scheduleSync();
}
export const now = () => Date.now();
export function touch(obj) { obj.updatedAt = now(); return obj; }
export function tombstone(key) { state.tomb[key] = now(); }
export let persistTimer = null;
export function persistSoon() {
  clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    persistTimer = null;
    persist();
    renderTiles();
    renderMascot();
  }, 400);
}
// 匯入時保留看不懂的欄位（新版 App 加的，例如 grams、foodId），只去掉 v1 的照片與舊欄位
export const LEGACY_ONLY = ['photo', 'baseKcal'];
export function extraFields(raw) {
  const out = { ...raw };
  LEGACY_ONLY.forEach(k => delete out[k]);
  return out;
}
export function normalizeEntry(raw) {
  return {
    ...extraFields(raw),
    id: String(raw.id || uid('item')),
    name: String(raw.name || '未命名'),
    kcal: Math.max(0, Math.round(num(raw.kcal) || 0)),
    multiplier: num(raw.multiplier) || 1,
    meal: MEAL_KEYS.includes(raw.meal) ? raw.meal : 'snack',
    time: typeof raw.time === 'string' ? raw.time : '',
    pending: Boolean(raw.pending),
    hasPhoto: false,
    p: num(raw.p), c: num(raw.c), f: num(raw.f),
    ex: cleanEx(raw.ex)
  };
}
export function normalizeQuick(q) {
  return {
    ...extraFields(q),
    id: String(q.id || uid('qi')), name: String(q.name), kcal: Math.max(0, Math.round(num(q.kcal) || 0)),
    cat: ['fav', 'breakfast', 'meal', 'drink'].includes(q.cat) ? q.cat : 'fav',
    isFav: Boolean(q.isFav || q.cat === 'fav'),
    p: num(q.p), c: num(q.c), f: num(q.f), ex: cleanEx(q.ex)
  };
}
export function applyLoaded(p) {
  if (p.targets) state.targets = { ...DEFAULT_TARGETS, ...p.targets, ex: { ...(p.targets.ex || {}) } };
  if (p.logs && typeof p.logs === 'object') state.logs = p.logs;
  if (p.days && typeof p.days === 'object') state.days = p.days;
  if (Array.isArray(p.quickItems)) state.quickItems = p.quickItems;
  if (p.profile) state.profile = { ...state.profile, ...p.profile };
  if (p.meta) state.meta = { ...state.meta, ...p.meta, cloud: { ...state.meta.cloud, ...(p.meta.cloud || {}) } };
  if (p.tomb && typeof p.tomb === 'object') state.tomb = p.tomb;
  state.targetsAt = Number(p.targetsAt) || 0;
  state.profileAt = Number(p.profileAt) || 0;
  Object.assign(state, pickExtras(p)); // 新版才有的資料（舊版也要原樣保留）
}
// 合併匯入（相容舊版 v1：targetKcal + 照片直接放在記錄裡）
export async function mergeImport(data) {
  if (!data || typeof data !== 'object' || (!data.logs && !data.quickItems && !data.days)) {
    throw new Error('檔案格式不符');
  }
  let added = 0;
  let photos = 0;
  if (data.targets && typeof data.targets === 'object') {
    state.targets = { ...DEFAULT_TARGETS, ...data.targets, ex: { ...(data.targets.ex || {}) } };
    state.targetsAt = now();
  } else if (typeof data.targetKcal === 'number' && data.targetKcal >= 800) {
    state.targets.kcal = data.targetKcal;
    state.targetsAt = now();
  }
  if (data.profile && typeof data.profile === 'object') { state.profile = { ...state.profile, ...data.profile }; state.profileAt = now(); }
  const photoMap = data.photos && typeof data.photos === 'object' ? data.photos : {};

  if (data.logs && typeof data.logs === 'object') {
    for (const [date, list] of Object.entries(data.logs)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Array.isArray(list)) continue;
      const cur = state.logs[date] || (state.logs[date] = []);
      for (const raw of list) {
        if (!raw || typeof raw !== 'object') continue;
        const it = normalizeEntry(raw);
        if (cur.some(x => x.id === it.id)) continue;
        it.updatedAt = num(raw.updatedAt) || now();
        if (raw.photoKey) it.photoKey = String(raw.photoKey);
        delete state.tomb['e:' + it.id];
        const dataUrl = raw.photo || photoMap[it.id];
        if (typeof dataUrl === 'string' && dataUrl.startsWith('data:image')) {
          await savePhoto(it.id, dataUrl);
          setLocalPhotoKey(it.id, it.photoKey || it.id);
          it.hasPhoto = true;
          photos++;
          for (const k of morePhotoKeys(it)) {
            const src = photoMap[k];
            if (typeof src === 'string' && src.startsWith('data:image')) { await savePhoto(k, src); photos++; }
          }
        }
        cur.push(it);
        added++;
      }
    }
  }
  if (data.days && typeof data.days === 'object') {
    for (const [date, val] of Object.entries(data.days)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !val || typeof val !== 'object') continue;
      const merged = { ...(state.days[date] || {}), ...val };
      merged._t = { ...((state.days[date] || {})._t || {}) };
      Object.keys(val).forEach(k => { if (k !== '_t') merged._t[k] = now(); });
      state.days[date] = merged;
    }
  }
  if (Array.isArray(data.quickItems)) {
    data.quickItems.forEach(q => {
      if (q && q.id && q.name && !state.quickItems.some(x => x.id === q.id)) state.quickItems.push(normalizeQuick(q));
    });
  }
  // 新版才有的資料：照同步規則合併（只認本 App 的備份檔，最早的 v1 檔沒有這類資料）
  if (data.app === 'diet-tracker') Object.assign(state, mergeExtras(pickExtras(state), pickExtras(data), state.tomb));
  return { added, photos };
}
export async function loadState() {
  let raw = null;
  try { raw = localStorage.getItem(STORAGE_KEY); } catch (e) { /* blocked */ }
  if (raw) {
    try { applyLoaded(JSON.parse(raw)); } catch (e) { /* corrupted */ }
    return;
  }
  let legacy = null;
  try { legacy = localStorage.getItem(LEGACY_KEY); } catch (e) { /* blocked */ }
  if (legacy) {
    try { await mergeImport(JSON.parse(legacy)); persist(); } catch (e) { /* ignore */ }
  }
}
/* ---------------- 照片 ---------------- */
export const photoCache = new Map();
export async function savePhoto(id, dataUrl) { photoCache.set(id, dataUrl); await photoDB.put(id, dataUrl); }
export async function getPhoto(id) {
  if (photoCache.has(id)) return photoCache.get(id);
  const v = await photoDB.get(id);
  if (v) photoCache.set(id, v);
  return v;
}
export async function deletePhoto(id) { photoCache.delete(id); await photoDB.del(id); }
export function hydratePhotos(root) {
  root.querySelectorAll('img[data-photo-id]').forEach(async (img) => {
    const src = await getPhoto(img.getAttribute('data-photo-id'));
    if (src) img.src = src;
  });
}
export function compressImage(file, maxDim = 900) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = (e) => {
      const img = new Image();
      img.onerror = reject;
      img.onload = () => {
        let w = img.width;
        let h = img.height;
        if (w > maxDim || h > maxDim) {
          if (w > h) { h = Math.round(h * maxDim / w); w = maxDim; } else { w = Math.round(w * maxDim / h); h = maxDim; }
        }
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        canvas.getContext('2d').drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.7));
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}
/* ---------------- Toast / Confirm / Modal ---------------- */
// 畫面下方的提示：字和一般內文一樣大，停 5 秒（有「復原」這類按鈕 7 秒），點一下就關。
// 錯誤（showError）不會自己消失，要按「知道了」，長輩才不會漏看。
export let toastTimer = null;
export let toastActionFn = null;
export function showToast(msg, actionLabel, actionFn, ms, sticky = false) {
  $('toastMsg').textContent = msg;
  $('toast').classList.toggle('toast-err', sticky);
  const btn = $('toastAction');
  if (actionLabel && actionFn) {
    btn.textContent = actionLabel; btn.classList.remove('hidden'); toastActionFn = actionFn;
  } else {
    btn.classList.add('hidden'); toastActionFn = null;
  }
  $('toast').classList.remove('hidden');
  clearTimeout(toastTimer);
  if (!sticky) toastTimer = setTimeout(() => $('toast').classList.add('hidden'), ms || (actionFn ? 7000 : 5000));
}
export function showError(msg) { showToast(msg, '知道了', () => {}, 0, true); }
export let pendingConfirm = null;
export let pendingCancel = null;
export function openConfirm(title, message, onOk, okLabel = '確定', onCancel = null, cancelLabel = '取消') {
  if (typeof pendingCancel === 'function') pendingCancel();
  $('confirmTitle').textContent = title;
  $('confirmMessage').textContent = message;
  $('confirmOkBtn').textContent = okLabel;
  // 刪除、清空這類才用紅色；「加入」「匯入」用綠色，不要嚇到人
  $('confirmOkBtn').classList.toggle('btn-danger', /刪除|清空|移除|中斷|不要了|換掉/.test(okLabel + title));
  $('confirmCancelBtn').textContent = cancelLabel;
  pendingConfirm = onOk;
  pendingCancel = onCancel;
  openModal('confirmModal');
}
export function confirmAsync(title, message, okLabel) {
  return new Promise(resolve => openConfirm(title, message, () => resolve(true), okLabel, () => resolve(false)));
}
export function cancelConfirm() {
  const fn = pendingCancel;
  pendingConfirm = null; pendingCancel = null;
  closeModal('confirmModal');
  if (typeof fn === 'function') fn();
}
export function openModal(id) { $(id).classList.remove('hidden'); }
export function closeModal(id) { $(id).classList.add('hidden'); }
/* ---------------- 營養欄位元件 ---------------- */
export const KCAL_FIELD = { add: 'foodKcalInput', edit: 'editLogKcalInput' };
// step 一律用 any：份數、公克都可能有小數（例如自動算出的 0.7 份），
// 設成 0.5／0.1 的話，瀏覽器會擋下表單，連改名稱都存不了。
export function nutrFieldsHTML(prefix) {
  const inp = (id, ph, step) =>
    `<input id="${id}" type="number" inputmode="decimal" min="0" step="${step}" placeholder="${ph}" class="field px-2 py-1.5 min-h-[38px] text-center tabular-nums bg-white" />`;
  return `
    <div class="space-y-2 pt-1">
      <div class="grid grid-cols-3 gap-1.5">
        ${MACRO_KEYS.map(k => `<label class="block"><span class="block text-xs text-stone-600 mb-0.5">${MACRO_META[k].label} (g)</span>${inp(prefix + '-' + k, 'g', 'any')}</label>`).join('')}
      </div>
      <div class="grid grid-cols-2 gap-1.5">
        <label class="block"><span class="block text-xs text-stone-600 mb-0.5">糖 (g)</span>${inp(prefix + '-sugar', 'g', 'any')}</label>
        <label class="block"><span class="block text-xs text-stone-600 mb-0.5">鈉 (mg)</span>${inp(prefix + '-na', 'mg', '1')}</label>
      </div>
      <div class="flex items-center justify-between pt-1">
        <span class="text-sm font-semibold text-stone-700">六大類份數</span>
        <button type="button" data-derive="${prefix}" class="derive-btn text-sm font-semibold text-emerald-700 underline py-1">依份數推算熱量／營養素</button>
      </div>
      <div class="grid grid-cols-3 gap-1.5">
        ${EX_KEYS.map(k => `<label class="block"><span class="block text-xs text-stone-600 mb-0.5">${EX_META[k].emoji} ${EX_META[k].short}</span>${inp(prefix + '-ex-' + k, '份', 'any')}</label>`).join('')}
      </div>
      <div class="flex flex-wrap items-center gap-2 pt-1">
        <select id="${prefix}-excat" class="field text-base flex-1 min-w-0" aria-label="這是什麼類的食物">${RULE_CATS.map(c => `<option value="${c.key}">${c.icon} ${c.label}</option>`).join('')}</select>
        <button type="button" data-ex-rule="${prefix}" class="btn-secondary text-base">📐 依營養素估份數</button>
      </div>
    </div>`;
}
// 依營養素估份數（不用 AI）：選的類別＋上面的蛋白質、碳水、脂肪 → 六大類份數
export function fillExByRule(prefix) {
  // 類別沒自己選過：照名稱猜（便當、飯麵算主食；雞腿、豆腐算肉魚蛋豆…）
  const sel = $(prefix + '-excat');
  if (!sel.dataset.touched) sel.value = guessCat($(prefix === 'add' ? 'foodNameInput' : 'editLogNameInput').value);
  const n = readNutrFields(prefix);
  const ex = exFromMacros(n, $(prefix + '-excat').value);
  if (!ex) { showError('先填蛋白質、碳水、脂肪，才能估份數'); return; }
  EX_KEYS.forEach(k => { $(prefix + '-ex-' + k).value = ex[k] || ''; });
  showToast('已依營養素估六大類份數：' + exText(ex) + '（可以再改）');
}
export function readNutrFields(prefix) {
  const o = {};
  MACRO_KEYS.forEach(k => { o[k] = num($(prefix + '-' + k).value); });
  o.sugar = num($(prefix + '-sugar').value);
  o.na = num($(prefix + '-na').value);
  const ex = {};
  EX_KEYS.forEach(k => { ex[k] = num($(prefix + '-ex-' + k).value); });
  o.ex = cleanEx(ex);
  return o;
}
export function writeNutrFields(prefix, src) {
  MACRO_KEYS.forEach(k => { $(prefix + '-' + k).value = src && src[k] != null ? src[k] : ''; });
  ['sugar', 'na'].forEach(k => { $(prefix + '-' + k).value = src && src[k] != null ? src[k] : ''; });
  EX_KEYS.forEach(k => { $(prefix + '-ex-' + k).value = src && src.ex && src.ex[k] ? src.ex[k] : ''; });
}
// 拍照／選照片：同一個 <input type=file>，按「拍照」直接開相機，按「選照片」開相簿。
// 只用一個按鈕不行：加了 capture 就不能選相簿；不加的話新版 Android 只開相簿、沒有相機（Rev. 80 使用者回報）。
// 可以放好幾張的 input 加 data-multi：選照片時可以一次選多張（開相機時拿掉，有些手機加了 multiple 就不開相機）
export function pickPhoto(input, mode) {
  if (!input) return;
  if (mode === 'camera') { input.setAttribute('capture', 'environment'); input.removeAttribute('multiple'); } else {
    input.removeAttribute('capture');
    if (input.hasAttribute('data-multi')) input.setAttribute('multiple', ''); else input.removeAttribute('multiple');
  }
  input.click();
}
/* ---------------- 新增／刪除記錄 ---------------- */
// quiet：不顯示「已加入」（拍照記先存成待查，馬上接著選怎麼算）；回傳新的記錄
export async function addEntry({ name, nutr, mult = 1, meal, photo = null, morePhotos = [], pending = false, saveMine = false, extra = null, quiet = false }) {
  const s = scaleNutr(nutr, mult);
  const it = {
    id: uid('item'), name: name.trim(), kcal: s.kcal, multiplier: mult, meal, time: nowTime(),
    pending: Boolean(pending), hasPhoto: Boolean(photo), p: s.p, c: s.c, f: s.f, ex: s.ex, updatedAt: now(),
    ...(s.sugar != null ? { sugar: s.sugar } : {}), ...(s.na != null ? { na: s.na } : {}),
    ...(extra || {})
  };
  if (ui.date !== todayStr()) it.backfill = true;   // 記在過去的日期：時間是記錄的時間，不是吃的時間
  if (photo) await savePhoto(it.id, photo);
  if (photo && morePhotos.length) {
    it.morePhotos = [];
    for (const src of morePhotos) { const k = newPhotoKey(it.id); await savePhoto(k, src); it.morePhotos.push(k); }
  }
  (state.logs[ui.date] || (state.logs[ui.date] = [])).push(it);
  // saveMine：true 或來源字串（'ai-label'＝AI 讀營養標示）
  let mineNote = '';
  if (saveMine) mineNote = saveAsMyFood(formFromManual({ name: it.name, nutr, label: it.label, grams: it.grams, mult }), saveMine);
  persist();
  renderAll();
  const hint = gapHint(it.meal);
  if (!quiet) showToast('已加入「' + it.name + '」(' + it.kcal + ' kcal)' + mineNote + hint, null, null, hint || mineNote ? 6000 : 0);
  askWhen([it]);
  return it;
}
export async function deleteEntry(id) {
  const list = state.logs[ui.date] || [];
  const idx = list.findIndex(i => i.id === id);
  if (idx === -1) return;
  const [item] = list.splice(idx, 1);
  const date = ui.date;
  const photo = item.hasPhoto ? await getPhoto(item.id) : null;
  const more = [];
  for (const k of morePhotoKeys(item)) more.push([k, await getPhoto(k)]);
  await deleteEntryPhotos(item);
  tombstone('e:' + item.id);
  persist();
  renderAll();
  showToast('已刪除「' + item.name + '」', '復原', async () => {
    if (photo) await savePhoto(item.id, photo);
    for (const [k, src] of more) if (src) await savePhoto(k, src);
    delete state.tomb['e:' + item.id];
    touch(item);
    (state.logs[date] || (state.logs[date] = [])).splice(idx, 0, item);
    persist();
    renderAll();
  });
}

// 別的檔案要改這些變數時用（ES module 只能在宣告的檔案裡重新指定）
export function setPersistTimer(v) { persistTimer = v; return v; }

// 綁定事件、填入固定的畫面內容（app.js 啟動時依序呼叫）
export function setup() {
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-ex-rule]');
    if (b) fillExByRule(b.getAttribute('data-ex-rule'));
  });
  document.addEventListener('change', (e) => { if (e.target.id && /-excat$/.test(e.target.id)) e.target.dataset.touched = '1'; });
  // 拍照／選照片按鈕：data-pick＝input 的 id，data-pick-mode＝camera｜library
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pick]');
    if (b) pickPhoto($(b.getAttribute('data-pick')), b.getAttribute('data-pick-mode'));
  });
  $('toastAction').addEventListener('click', (e) => {
    e.stopPropagation();
    if (toastActionFn) toastActionFn();
    toastActionFn = null;
    $('toast').classList.add('hidden');
  });
  $('toast').addEventListener('click', () => { clearTimeout(toastTimer); toastActionFn = null; $('toast').classList.add('hidden'); });
  $('confirmCancelBtn').addEventListener('click', cancelConfirm);
  $('confirmOkBtn').addEventListener('click', () => {
    const fn = pendingConfirm;
    pendingConfirm = null; pendingCancel = null;
    closeModal('confirmModal');
    if (typeof fn === 'function') fn();
  });
  document.addEventListener('click', (e) => {
    const closer = e.target.closest('[data-close]');
    if (closer) { closeModal(closer.getAttribute('data-close')); return; }
    if (e.target.classList && e.target.classList.contains('modal')) {
      if (e.target.id === 'confirmModal') cancelConfirm(); else e.target.classList.add('hidden');
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!$('confirmModal').classList.contains('hidden')) cancelConfirm();
    document.querySelectorAll('.modal:not(.hidden)').forEach(m => m.classList.add('hidden'));
  });
  $('addNutrFields').innerHTML = nutrFieldsHTML('add');
  $('editNutrFields').innerHTML = nutrFieldsHTML('edit');
  $('tgtExFields').innerHTML = EX_KEYS.map(k =>
    `<label class="block"><span class="block text-sm text-stone-600">${EX_META[k].emoji} ${EX_META[k].short}</span><input id="tgt-ex-${k}" type="number" inputmode="decimal" min="0" step="any" placeholder="份" class="field text-center tabular-nums" /></label>`
  ).join('');
  document.addEventListener('click', (e) => {
    const b = e.target.closest('.derive-btn');
    if (!b) return;
    const prefix = b.getAttribute('data-derive');
    const n = readNutrFields(prefix);
    if (!n.ex) { showError('請先填六大類份數'); return; }
    const d = deriveFromEx(n.ex);
    const filled = [];
    const kEl = $(KCAL_FIELD[prefix]);
    if (!kEl.value) { kEl.value = d.kcal; filled.push('熱量'); }
    MACRO_KEYS.forEach(k => {
      const el = $(prefix + '-' + k);
      if (!el.value) { el.value = d[k]; filled.push(MACRO_META[k].label); }
    });
    showToast(filled.length ? '已推算' + filled.join('、') + '（豆魚蛋肉以中脂、乳品以低脂計）' : '欄位都已有數值，沒有覆蓋');
  });
}

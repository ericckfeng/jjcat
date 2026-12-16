// 查食物・秤克數、購物車、套餐、外食點餐小幫手、掃商品條碼
// （從 js/app.js 拆出來；app.js 只負責依序啟動）
import { EX_META, MACRO_KEYS, MACRO_META, MEAL_META } from '../nutrition.js';
import { isGlutinous, energyDensity, searchFoods, cookConversion, GRAM_PRESETS, nutrientsFor, baseGrams } from '../foods.js';
import { sumNutr, sodiumSugarFrom } from '../meals.js';
import { searchMine, isPerServing, servingText, servingKcal, servingNutrients } from '../myfoods.js';
import { normalizeBarcode, checkDigitOk, findByBarcode, offUrl, offToForm } from '../barcode.js';
import { comboSummary, comboTotals, sortCombos, resolveCombo, comboFromCart } from '../combos.js';
import { bankMacros } from '../bank.js';
import { macroOutlook, brandsOf, mealBudget, suggestMeals } from '../eatout.js';
import { $, cleanEx, dayTotals, setSodiumSugarDeriver, esc, fmt, now, nowTime, openConfirm, persist, persistLocal, savePhoto, showError, showToast, state, todayStr, tombstone, touch, ui, uid } from './core.js';
import { closeScreen, openScreen, screenStack } from './screens.js';
import { askWhen, bankFor, entrySourceFood, renderAll } from './today.js';
import { allPacks, customFoods, foodFilter, foodMode, foodPack, isMine, myLoose, openMyFood, pickedPacks, renderFoodFilter, renderFoodMine, renderFoodPacks, setFoodMode } from './my-foods.js';
import { aiKey, setBox } from './ai-scan.js';
import { gapHint } from './settings.js';
/* ---------------- 查食物・秤克數（衛福部食品營養成分資料庫） ---------------- */
export let foodDB = null;
      // { source, foods }
export let foodDBLoading = null;
export function loadFoodDB() {
  if (foodDB) return Promise.resolve(foodDB);
  if (!foodDBLoading) {
    foodDBLoading = fetch('tfda_foods.json')
      .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(d => { foodDB = d; return d; })
      .catch(err => { foodDBLoading = null; throw err; });
  }
  return foodDBLoading;
}
// 糯米類提醒（設定「我在控制血糖」才顯示）
export const sugarCare = () => Boolean(state.profile.sugarCare);
export function glutinousBadge(food) {
  return sugarCare() && isGlutinous(food) ? '<span data-glutinous class="inline-block mt-1 mr-1 px-2 py-0.5 rounded-md bg-sky-100 text-sky-900 text-sm font-semibold">糯米類・升糖較快</span>' : '';
}
// 熱量密度高的小標籤（每公克 3 大卡以上）
export function densityBadge(d) {
  return d && d.high ? `<span data-density class="inline-block mt-1 px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 text-sm font-semibold">熱量密度高・每公克 ${d.perG} 大卡</span>` : '';
}
export function foodRowHTML(food) {
  const kcal = Math.round(food.per100g.kcal);
  return `<button type="button" data-food-id="${esc(food.id)}" class="pick-row">
    <span class="min-w-0 flex-1 text-left"><span class="block text-lg font-semibold text-stone-900 leading-snug break-words">${esc(food.name)}</span>
    ${food.note ? `<span class="block text-sm text-stone-500 break-words">${esc(food.note)}</span>` : ''}
    <span class="block text-base text-emerald-700 font-bold tabular-nums">每 100 g　${kcal} kcal</span>
    ${glutinousBadge(food)}${densityBadge(energyDensity(food))}</span>
    <span class="pick-add">選擇 ›</span>
  </button>`;
}
export async function renderFoodResults() {
  const box = $('foodResults');
  const q = $('foodSearch').value.trim();
  renderFoodFilter();
  if (foodFilter === '' || foodFilter === 'mine') renderFoodMine(q); else $('foodMine').innerHTML = '';
  renderFoodPacks(q);
  if (foodFilter !== '' && foodFilter !== 'tfda') {
    // 只查我的食物或某個資料庫：不列衛福部資料
    $('foodSource').textContent = '';
    const none = q && !$('foodMine').innerHTML && !$('foodPacks').innerHTML;
    box.innerHTML = none ? `<div class="rounded-2xl border border-dashed border-stone-300 p-6 text-center text-base text-stone-500">找不到「${esc(q)}」，可以按上面的「全部」再找一次</div>` : '';
    return;
  }
  if (!foodDB) {
    box.innerHTML = '<div class="text-base text-stone-500 py-2">載入食物資料中…</div>';
    try { await loadFoodDB(); } catch (e) {
      box.innerHTML = '<div class="rounded-2xl bg-rose-50 text-rose-800 p-4 text-base">食物資料載入失敗。請確認有連上網路再試一次（連網開過一次之後，離線也能查）。</div>';
      return;
    }
    if ($('foodSearch').value.trim() !== q) return; // 載入期間又打了字，交給下一次
  }
  $('foodSource').textContent = '資料來源：衛生福利部食品藥物管理署「食品營養成分資料庫」（' + foodDB.source.version + '）。數值為每 100 公克可食部分。';
  if (!q) {
    box.innerHTML = foodMode === 'mine' ? '' : '<div class="text-base text-stone-500 leading-relaxed py-2">輸入食物名稱就會列出來。<br>這裡是生鮮食材和常見食品；便當、小吃可以存成「我的食物」，或用「自己輸入」。</div>';
    return;
  }
  const results = searchFoods(foodDB.foods, q, { limit: 30, now: new Date() });
  if (results.length) box.innerHTML = '<div class="sec-title px-1 pt-2">衛福部食品資料庫</div>' + results.map(r => foodRowHTML(r.food)).join('');
  else if (searchMine(myLoose(), q).length || $('foodPacks').innerHTML) box.innerHTML = '';
  else {
    box.innerHTML = `<div class="rounded-2xl border border-dashed border-stone-300 p-6 text-center text-base text-stone-500 space-y-3">
      <div>資料庫裡找不到「${esc(q)}」</div>
      <div class="text-sm">換個說法試試（例如「雞胸」「甘藷」），<br>或用「自己輸入」記錄。</div>
      <button type="button" data-screen="scr-manual" class="btn-secondary w-full">✏️ 自己輸入</button>
      <button type="button" data-mf-new class="btn-secondary w-full">⭐ 新增成我的食物</button></div>`;
  }
}
export const gramsDraft = { food: null, weighed: 'asis', cartKey: null };
// cartKey：修改購物車裡的某一樣時才有
export function openGrams(food, cartItem = null) {
  gramsDraft.food = food;
  gramsDraft.weighed = cartItem ? cartItem.weighed : 'asis';
  gramsDraft.cartKey = cartItem ? cartItem.key : null;
  const first = isPerServing(food) ? 1 : (food.serving && food.serving.g) || 100;
  $('gramsInput').value = String(cartItem ? cartItem.grams : first);
  openScreen('scr-grams');
}
export function gramsValue() {
  const g = Number($('gramsInput').value);
  return Number.isFinite(g) && g > 0 && g <= 5000 ? Math.round(g * 10) / 10 : 0;
}
export function renderGrams() {
  const food = gramsDraft.food;
  if (!food) return;
  const conv = cookConversion(food);
  const byServing = isPerServing(food);
  const mine = isMine(food);
  const pk = foodPack.get(food);
  $('gramsFoodName').textContent = (food.brand ? food.brand + ' ' : '') + food.name;
  $('gramsFoodNote').textContent = [food.note, mine ? '我的食物・一份 ' + servingText(food) + ' ' + servingKcal(food) + ' kcal' : '',
    pk ? '一份 ' + servingText(food) + ' ' + servingKcal(food) + ' kcal' : '',
    byServing ? '' : '每 100 g ' + Math.round(food.per100g.kcal) + ' kcal',
    pk ? '資料來源：' + (food.source || pk.name) : ''].filter(Boolean).join('・');
  $('gramsLabel').textContent = byServing ? '吃了幾份' : '幾公克（g）';
  $('gramsCookWrap').classList.toggle('hidden', !conv);
  if (conv) {
    const rice = conv.factor > 1;
    $('gramsRawBtn').textContent = rice ? '生米' : '生的';
    $('gramsCookedBtn').textContent = rice ? '煮好的飯' : '煮熟的';
    $('gramsRawBtn').classList.toggle('is-active', gramsDraft.weighed !== 'cooked');
    $('gramsCookedBtn').classList.toggle('is-active', gramsDraft.weighed === 'cooked');
  }
  const sg = !byServing && food.serving && food.serving.g;
  $('gramsPresets').innerHTML = (byServing
    ? [0.5, 1, 1.5, 2, 3].map(v => `<button type="button" data-grams-set="${v}" class="chip-btn chip-lg">${v} 份</button>`)
    : [
      ...(sg ? [0.5, 1, 2].map(m => `<button type="button" data-grams-set="${Math.round(sg * m * 10) / 10}" class="chip-btn chip-lg">${m === 0.5 ? '半' : m} 份 ${Math.round(sg * m * 10) / 10}g</button>`) : []),
      ...GRAM_PRESETS.map(p => `<button type="button" data-grams-set="${p.g}" class="chip-btn chip-lg">${p.label} ${p.g}g</button>`),
      '<button type="button" data-grams-add="10" class="chip-btn chip-lg">+10g</button>',
      '<button type="button" data-grams-add="-10" class="chip-btn chip-lg">−10g</button>'
    ]).join('');
  $('gramsSaveBtn').textContent = gramsDraft.cartKey ? '改好了' : '加入這一餐';
  const g = gramsValue();
  const box = $('gramsResult');
  if (!g) { box.innerHTML = '<div class="text-base text-stone-500">' + (byServing ? '請輸入幾份' : '請輸入公克數') + '</div>'; $('gramsSaveBtn').disabled = true; return; }
  $('gramsSaveBtn').disabled = false;
  const n = byServing ? servingNutrients(food, g) : nutrientsFor(food, g, gramsDraft.weighed);
  const cooked = conv && gramsDraft.weighed === 'cooked';
  const macro = (k, label) => `<div class="bg-stone-50 rounded-xl p-2 text-center"><div class="text-sm text-stone-500">${label}</div><div class="text-lg font-bold text-stone-800 tabular-nums">${n[k] == null ? '—' : n[k] + ' g'}</div></div>`;
  const ex = n.ex ? Object.entries(n.ex).map(([k, v]) => `${EX_META[k].emoji} ${EX_META[k].short} ${v} 份`).join('、') : '';
  box.innerHTML = `
    <div class="text-center"><span class="text-4xl font-bold text-emerald-700 tabular-nums">${n.kcal}</span> <span class="text-lg text-stone-600">kcal</span></div>
    ${cooked ? `<div class="text-sm text-stone-500 text-center">熟重 ${g} g ≈ ${conv.factor > 1 ? '生米' : '生重'} ${Math.round(baseGrams(food, g, 'cooked'))} g（${esc(conv.label)}）</div>` : ''}
    <div class="grid grid-cols-3 gap-2">${macro('p', '蛋白質')}${macro('f', '脂肪')}${macro('c', '碳水')}</div>
    ${n.fiber != null ? `<div class="text-base text-stone-700">膳食纖維 ${n.fiber} g</div>` : ''}
    <div class="text-base text-stone-700">${ex ? '六大類：' + ex : '<span class="text-stone-500">' + (mine || pk ? '沒有填六大類份數' : '這類食物無法換算六大類份數') + '</span>'}</div>
    ${sugarCare() && isGlutinous(food) ? '<div data-glutinous class="rounded-xl bg-sky-50 text-sky-900 p-2 text-base leading-relaxed">糯米類：支鏈澱粉多，血糖上升比較快。份量少一點，搭配青菜和蛋白質一起吃。</div>' : ''}
    ${byServing ? '' : (() => { const d = energyDensity(food, n.kcal / g); return d && d.high ? `<div data-density class="rounded-xl bg-amber-50 text-amber-900 p-2 text-base leading-relaxed">熱量密度高：每公克 ${d.perG} 大卡，一小份熱量就很多，份量要留意。</div>` : ''; })()}`;
}
// 購物車：連續選好幾樣，一次記到同一餐。每一樣各存一筆記錄，用 groupId 標成同一組。
// 只放在記憶體；離開查食物頁時還有東西，會問要不要記。
export let foodCart = [];
   // [{ key, food, grams, weighed, entry, comboId }]
export let cartCombo = null;
 // 最後放進購物車的套餐（存成套餐時預填名稱，同名就是更新它）
// 食物資料庫的食物：記下是哪個資料庫的哪一樣，和資料庫名稱（快照，資料庫刪掉也還在）
export function packLink(food, pk) {
  return { src: pk.id, srcName: pk.name + (food.source && food.source !== pk.name ? '・' + food.source : ''), packFoodId: food.id };
}
// 我的食物：記 customFoodId；自己加到資料庫的，也記是哪個資料庫（報告的「資料來源」）
export function mineLink(food, entry) {
  entry.customFoodId = food.id;
  const pk = food.packId && allPacks().find(p => p.id === food.packId);
  if (pk) Object.assign(entry, { src: pk.id, srcName: pk.name });
}
export function cartEntryFor(food, g, weighed) {
  const pk = foodPack.get(food);
  const label = food.brand ? food.brand + ' ' + food.name : food.name;
  if (isPerServing(food)) {
    const n = servingNutrients(food, g);
    const entry = { name: label + ' ' + fmt(g, 1) + ' 份', kcal: n.kcal, p: n.p, c: n.c, f: n.f, ex: n.ex, servings: g };
    if (isMine(food)) mineLink(food, entry);
    else if (pk) Object.assign(entry, packLink(food, pk));
    else if (food.id) entry.customFoodId = food.id;
    if (n.fiber != null) entry.fiber = n.fiber;
    if (n.sugar != null) entry.sugar = n.sugar;
    if (n.na != null) entry.na = n.na;
    return { weighed: 'asis', entry };
  }
  const cooked = Boolean(cookConversion(food)) && weighed === 'cooked';
  const n = nutrientsFor(food, g, cooked ? 'cooked' : 'asis');
  const entry = {
    name: label + ' ' + g + 'g' + (cooked ? '（熟重）' : ''),
    kcal: n.kcal, p: n.p, c: n.c, f: n.f, ex: n.ex, grams: g
  };
  if (isMine(food)) mineLink(food, entry);
  else if (pk) Object.assign(entry, packLink(food, pk));
  else if (food.id) entry.foodId = food.id;
  if (n.fiber != null) entry.fiber = n.fiber;
  if (n.sugar != null) entry.sugar = n.sugar;
  if (n.na != null) entry.na = n.na;
  if (food.ai) entry.ai = food.ai;   // AI 估算的（'photo' 拍照／'text' 用說的）
  if (food.ai && entry.ex) entry.exAi = true;   // 份數也是 AI 估的（報告註明）
  if (cooked) entry.weighed = 'cooked';
  return { weighed: cooked ? 'cooked' : 'asis', entry };
}
export function macroText(t) {
  return MACRO_KEYS.filter(k => t[k] != null).map(k => MACRO_META[k].label + ' ' + fmt(t[k], 1) + 'g').join('・');
}
// 今天的三大營養素目標（熱量銀行調過今天的熱量時跟著調，和首頁一樣）
export function macroTargetsFor(date) {
  const bank = bankFor(date);
  return bank ? { ...state.targets, ...bankMacros(state.targets, bank.todayTarget) } : state.targets;
}
// 吃了 add 之後今天還差多少（js/eatout.js 的 macroOutlook）；沒有目標就是空字串
export function macroOutlookHTML(eaten, add, lead) {
  const list = macroOutlook({ targets: macroTargetsFor(ui.date), eaten, add });
  if (!list.length) return '';
  const cls = { short: 'text-amber-800', over: 'text-rose-700', room: 'text-stone-700', ok: 'text-emerald-800' };
  return `<div class="text-base leading-relaxed"><span class="text-stone-600">${esc(lead)}</span>${list.map(x =>
    `<span class="font-semibold ${cls[x.state]}">${x.state === 'ok' ? '✓ ' : ''}${esc(x.text)}</span>`).join('、')}</div>`;
}
export function renderFoodCart() {
  const box = $('foodCart');
  const has = foodCart.length > 0;
  box.classList.toggle('hidden', !has);
  $('foodDoneBtn').classList.toggle('hidden', has);
  $('foodCartSaveBtn').classList.toggle('hidden', !has);
  if (!has) { box.innerHTML = ''; cartCombo = null; return; }
  const t = sumNutr(foodCart.map(c => c.entry));
  box.innerHTML = `<div class="text-base font-bold text-emerald-900">這一餐已選 ${foodCart.length} 樣</div>
    <ul class="space-y-2">${foodCart.map(c => `<li class="flex items-center gap-2 bg-white rounded-xl border border-emerald-100 p-2">
      <span class="min-w-0 flex-1"><span class="block text-base font-semibold text-stone-900 leading-snug break-words">${esc(c.entry.name)}</span>
      <span class="block text-sm text-emerald-700 font-bold tabular-nums">${c.entry.kcal} kcal</span></span>
      <button type="button" data-cart-edit="${c.key}" class="chip-btn chip-lg shrink-0">改</button>
      <button type="button" data-cart-del="${c.key}" class="chip-btn chip-lg shrink-0" aria-label="拿掉">✕</button>
    </li>`).join('')}</ul>
    <div class="text-base text-stone-800"><span class="font-bold tabular-nums">合計 ${t.kcal} kcal</span>${macroText(t) ? '<br><span class="text-sm text-stone-600">' + esc(macroText(t)) + '</span>' : ''}</div>
    ${macroOutlookHTML(dayTotals(ui.date), t, '記下這些之後，今天：')}
    ${foodCart.length > 1 ? '<button type="button" data-cart-combo class="btn-secondary w-full">🍱 這幾樣存成套餐</button>' : ''}`;
  $('foodCartSaveBtn').textContent = '記到' + MEAL_META[ui.meal].label + '（' + foodCart.length + ' 樣）';
}
// 拍照記的待查交給 AI 算、放進購物車的：{ date, id, keys }。記下來時第一樣換掉那一筆待查（保留照片），
// 其他的加在後面；購物車裡已經沒有這幾樣（拿掉、不要了）就照一般的記法，待查留著
export let cartReplace = null;
export function setCartReplace(v) { cartReplace = v; return v; }
export function saveFoodCart() {
  if (!foodCart.length) return;
  const items = foodCart;
  const replace = cartReplace && items.some(c => cartReplace.keys.includes(c.key)) ? cartReplace : null;
  foodCart = [];
  cartReplace = null;
  saveGroup(items, replace);
  renderFoodCart();
}
// 一次記好幾樣到目前這一餐（查食物的購物車、舊的吃到飽速記）：每樣一筆，2 樣以上用 groupId 標成同一組
export function saveGroup(items, replace = null) {
  const meal = ui.meal;
  const date = ui.date;
  const groupId = items.length > 1 ? uid('grp') : null;
  const time = nowTime();
  const photos = [];
  const added = items.map(c => {
    const it = {
      id: uid('item'), multiplier: 1, meal, time, pending: false, hasPhoto: Boolean(c.photo),
      ...c.entry, ex: cleanEx(c.entry.ex), updatedAt: now()
    };
    if (groupId) it.groupId = groupId;
    if (c.comboId) it.comboId = c.comboId;   // 從哪個套餐放進來的（套餐依最近用的排序）
    if (date !== todayStr()) it.backfill = true;
    if (c.photo) photos.push([it.id, c.photo]);
    return it;
  });
  photos.forEach(([id, photo]) => savePhoto(id, photo));
  const list = state.logs[date] || (state.logs[date] = []);
  // 換掉待查的那一筆：沿用它的 id、照片、時間（吃的時間），其他的加在後面
  const at = replace && replace.date === date ? list.findIndex(it => it.id === replace.id) : -1;
  const orig = at >= 0 ? list[at] : null;
  if (orig) {
    const keep = { id: orig.id, hasPhoto: orig.hasPhoto, time: orig.time };
    if (orig.photoKey) keep.photoKey = orig.photoKey;
    if (orig.morePhotos) keep.morePhotos = orig.morePhotos;
    if (orig.backfill) keep.backfill = true;
    Object.assign(added[0], keep);
    added.forEach(a => { a.time = orig.time; });
    list.splice(at, 1, added[0], ...added.slice(1));
  } else list.push(...added);
  persist();
  renderAll();
  const total = sumNutr(added).kcal;
  const hint = gapHint(meal);
  showToast('已記到' + MEAL_META[meal].label + '：' + added.length + ' 樣、' + total + ' kcal' + hint, '復原', () => {
    const ids = new Set(added.map(a => a.id));
    const rest = (state.logs[date] || []).filter(it => !ids.has(it.id));
    added.forEach(a => { if (!orig || a.id !== orig.id) tombstone('e:' + a.id); });
    if (orig) { const i = Math.min(at, rest.length); rest.splice(i, 0, { ...orig, updatedAt: now() }); }   // 待查的那一筆放回去
    state.logs[date] = rest;
    persist();
    renderAll();
  }, hint ? 8000 : 0);
  askWhen(added);
}
// 還有沒記的就離開查食物頁（返回鍵、‹ 返回）：問一下，不要默默丟掉
export function askUnsavedCart() {
  if (!foodCart.length) return;
  const label = MEAL_META[ui.meal].label;
  openConfirm('還有 ' + foodCart.length + ' 樣還沒記', foodCart.map(c => c.entry.name).join('、') + '。要記到' + label + '嗎？',
    saveFoodCart, '記到' + label, () => { foodCart = []; cartReplace = null; renderFoodCart(); }, '不要了');
}
/* ---------------- 掃商品條碼 ---------------- */
// 查的順序：我的食物 → 食物資料庫 → Open Food Facts（只送條碼號碼）→ 查不到：照包裝填，存成我的食物並記下條碼
// 拍一張照片再辨識（和拍營養標示一樣），iPhone 也能用：有 BarcodeDetector（Android Chrome）就用，沒有才載入 ZXing
export let manualBarcode = '';
   // 從掃條碼去「自己輸入」拍營養標示：存成我的食物時記下這個條碼
export const ZXING_URL = 'https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js';
// 檔案內容的檢查碼：CDN 上的檔案被改過就不執行（換版本要重算，見 sw.js 開頭說明）
export const ZXING_SRI = 'sha384-BzBxP10ZE72aitqj5UMmUsbKFliP/DZqA8Wq+BNNhlIJDGoEd1tpkMYXOg9+n6sB';
export let zxingLoading = null;
export function loadZxing() {
  if (window.ZXing) return Promise.resolve(window.ZXing);
  if (!zxingLoading) {
    zxingLoading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = ZXING_URL;
      s.integrity = ZXING_SRI;
      s.crossOrigin = 'anonymous';
      s.referrerPolicy = 'no-referrer';
      s.onload = () => (window.ZXing ? resolve(window.ZXing) : reject(new Error('ZXing')));
      s.onerror = () => { zxingLoading = null; reject(new Error('ZXing')); };
      document.head.appendChild(s);
    });
  }
  return zxingLoading;
}
// 照片太大時 ZXing 很慢：先縮到長邊 1600
export async function scaledImageUrl(file) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.9);
}
// 回傳條碼號碼，認不出來是 ''；辨識程式載入失敗會丟錯
export async function decodeBarcode(file) {
  if ('BarcodeDetector' in window) {
    try {
      const det = new window.BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e'] });
      const found = await det.detect(await createImageBitmap(file));
      if (found && found.length) return found[0].rawValue;
    } catch (e) { /* 這台不支援這些格式：改用 ZXing */ }
  }
  const ZX = await loadZxing();
  try { return (await new ZX.BrowserMultiFormatReader().decodeFromImageUrl(await scaledImageUrl(file))).getText(); } catch (e) { return ''; }
}
export function afterClose(fn) {
  const once = () => { window.removeEventListener('popstate', once); setTimeout(fn, 0); };
  window.addEventListener('popstate', once);
  closeScreen();
}
export let scanForm = null;
   // 查到（或查不到）時要帶去新增頁的表單
export function scanBox(tone, html) {
  const el = $('scanResult');
  el.classList.toggle('hidden', !html);
  el.className = el.className.replace(/\b(bg|text)-(sky|rose|emerald|amber|stone)-\d+\b/g, '').trim();
  if (html) el.classList.add(...({ info: ['bg-sky-50', 'text-sky-900'], err: ['bg-rose-50', 'text-rose-800'], ok: ['bg-emerald-50', 'text-emerald-900'], plain: ['bg-stone-50', 'text-stone-800'] }[tone]));
  el.innerHTML = html || '';
}
export function scanButtons(code) {
  return `<button type="button" data-scan-fill class="btn-primary w-full">⭐ 照包裝填，存成我的食物</button>` +
    (aiKey() ? `<button type="button" data-scan-ai class="btn-secondary w-full">📷 拍營養標示，AI 幫我填</button>` : '');
}
export async function lookupBarcode(raw) {
  const code = normalizeBarcode(raw);
  if (!code) { scanBox('err', '條碼是 8～13 位數字（在黑白直線下面），請再確認一次。'); return; }
  $('scanInput').value = code;
  if (!checkDigitOk(code)) { scanBox('err', '「' + code + '」好像少了或打錯一個數字，請對照包裝再輸入一次。'); return; }
  const hit = findByBarcode(code, { mine: customFoods(), packs: allPacks() });
  if (hit) {
    if (hit.pack) foodPack.set(hit.food, hit.pack);
    showToast('找到了：' + (hit.food.brand ? hit.food.brand + ' ' : '') + hit.food.name);
    afterClose(() => openGrams(hit.food));
    return;
  }
  scanForm = { name: '', ex: {}, barcode: code };
  if (!navigator.onLine) {
    scanBox('plain', '<p>你的食物裡沒有這個條碼，現在沒有網路，查不了國際資料庫。可以照包裝上的營養標示填一次，下次掃就有了。</p>' + scanButtons(code));
    return;
  }
  scanBox('info', '查詢中…');
  let json = null;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 10000);
    const r = await fetch(offUrl(code), { signal: ctrl.signal });
    clearTimeout(timer);
    json = await r.json();
  } catch (e) {
    scanBox('plain', '<p>連不上國際資料庫（Open Food Facts）。可以照包裝上的營養標示填一次，下次掃就有了。</p>' + scanButtons(code));
    return;
  }
  const off = offToForm(json, code);
  if (off && off.hasNutrition) {
    scanForm = off.form;
    const f = off.form;
    const parts = [['蛋白質', f.p, 'g'], ['脂肪', f.f, 'g'], ['碳水', f.c, 'g'], ['糖', f.sugar, 'g'], ['鈉', f.na, 'mg']].filter(x => x[1] !== '').map(x => x[0] + ' ' + x[1] + ' ' + x[2]);
    scanBox('ok', `<p class="text-lg font-bold break-words">${esc(f.name)}</p>
      <p>一份 ${esc(f.servingLabel || f.servingG + ' g')}：<b class="tabular-nums">${f.kcal} kcal</b>${parts.length ? '<br><span class="text-sm">' + esc(parts.join('・')) + '</span>' : ''}</p>
      <p class="text-sm">資料來自 Open Food Facts（大家一起建的國際資料庫），可能和包裝不一樣，存之前請對照一下。</p>
      <button type="button" data-scan-fill class="btn-primary w-full">⭐ 看一下數字，存成我的食物</button>`);
    return;
  }
  if (off) scanForm = off.form;   // 有商品名稱、沒有營養資料：至少帶名稱
  scanBox('plain', `<p>${off ? '查到「' + esc(off.form.name) + '」，但沒有營養資料。' : '查不到這個條碼。台灣的商品在國際資料庫比較少。'}照包裝上的營養標示填一次，下次掃就有了。</p>` + scanButtons(code));
}
/* ---------------- 套餐（combos） ---------------- */
// 購物車「存成套餐」；選套餐＝整組放進購物車（可以再改克數、拿掉）→ 記到某餐。格式見 js/combos.js
export function combos() {
  if (!Array.isArray(state.combos)) state.combos = [];
  return state.combos;
}
export function comboRowHTML(c, action) {
  const attr = action === 'edit' ? `data-combo-edit="${esc(c.id)}"` : `data-combo-pick="${esc(c.id)}"`;
  const row = `<button type="button" ${attr} class="pick-row${action === 'edit' ? '' : ' min-w-0 flex-1'}">
    <span class="min-w-0 flex-1 text-left"><span class="block text-lg font-semibold text-stone-900 leading-snug break-words">${action === 'edit' ? '' : '<span class="mr-1 px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 text-sm font-bold align-middle">套餐</span>'}${esc(c.name)}</span>
    <span class="block text-sm text-stone-500 break-words">${esc(comboSummary(c))}</span>
    <span class="block text-base text-emerald-700 font-bold tabular-nums">${(c.items || []).length} 樣　${comboTotals(c).kcal} kcal</span></span>
    <span class="pick-add">${action === 'edit' ? '修改' : '選擇 ›'}</span>
  </button>`;
  // 和我的食物一樣，選套餐的地方也能直接改名、拿掉裡面的東西、刪除
  return action === 'edit' ? row : `<div class="flex gap-2 items-stretch">${row}<button type="button" data-combo-edit="${esc(c.id)}" class="mine-edit" aria-label="修改${esc(c.name)}">✏️<span>修改</span></button></div>`;
}
export function renderComboList() {
  const list = sortCombos(combos(), state.logs);
  $('comboList').innerHTML = list.length ? list.map(c => comboRowHTML(c, 'edit')).join('')
    : '<p class="rounded-2xl bg-stone-50 text-stone-600 p-4 text-base leading-relaxed">還沒有套餐。</p>';
}
// 選套餐：整組放進購物車（加在已經選的後面）
export async function pickCombo(combo) {
  let tfda = null;
  try { tfda = (await loadFoodDB()).foods; } catch (e) { /* 離線又沒快取：用存套餐時的數字 */ }
  const items = resolveCombo(combo, { tfda, mine: customFoods(), packs: allPacks() });
  // 資料庫裡找得到的，登記它在哪個資料庫（記錄要帶 src）
  const where = new Map();
  allPacks().forEach(p => (p.foods || []).forEach(f => where.set(f, p)));
  items.forEach(({ food }) => { if (where.has(food)) foodPack.set(food, where.get(food)); });
  items.forEach(({ food, grams, weighed: w }) => {
    const { weighed, entry } = cartEntryFor(food, grams, w);
    foodCart.push({ key: uid('c'), food, grams, weighed, entry, comboId: combo.id });
  });
  cartCombo = { id: combo.id, name: combo.name };
  $('foodSearch').value = '';
  renderFoodResults();
  renderFoodCart();
  showToast('已放入「' + combo.name + '」' + items.length + ' 樣，可以改克數或拿掉');
}
/* ---------------- 外食點餐小幫手（js/eatout.js） ---------------- */
// 從查食物頁點進來：選店家 → 這一餐還能吃多少 → 3 組點法 → 「就點這個」放進購物車，回查食物頁記到這一餐
export const eo = { brand: '', adj: 0, list: [] };
export function openEatout() {
  eo.adj = 0;
  $('eoSearch').value = '';
  showEatoutPick(!eo.brand || !brandsOf(pickedPacks()).some(b => b.brand === eo.brand));
}
export function showEatoutPick(pick) {
  $('eoPick').classList.toggle('hidden', !pick);
  $('eoPlan').classList.toggle('hidden', pick);
  if (pick) renderEatoutBrands(); else renderEatoutPlan();
}
export function renderEatoutBrands() {
  const q = $('eoSearch').value.trim().toLowerCase();
  const recent = state.meta.eatoutRecent || [];
  let list = brandsOf(pickedPacks());
  if (q) list = list.filter(b => b.brand.toLowerCase().includes(q));
  // 最近去過的排前面
  list.sort((a, b) => (recent.includes(a.brand) ? recent.indexOf(a.brand) : 99) - (recent.includes(b.brand) ? recent.indexOf(b.brand) : 99));
  $('eoBrands').innerHTML = list.length ? list.map(b => `<button type="button" data-eo-brand="${esc(b.brand)}" class="pick-row">
    <span class="min-w-0 flex-1 text-left"><span class="block text-lg font-semibold text-stone-900 break-words">${esc(b.brand)}</span>
    <span class="block text-base text-stone-500">${b.count} 樣${recent.includes(b.brand) ? '・最近去過' : ''}</span></span>
    <span class="pick-add">選擇 ›</span></button>`).join('')
    : '<p class="text-base text-stone-500">找不到這家店。店家要先整理進食物資料庫（我的食物 → 匯入食物資料庫）。</p>';
}
export function eatoutFoods() {
  const out = [];
  pickedPacks().forEach(pk => (pk.foods || []).forEach(f => { if (f.brand === eo.brand) { foodPack.set(f, pk); out.push(f); } }));
  return out;
}
export function eatoutBudget() {
  const bank = bankFor(ui.date);
  const target = bank ? bank.todayTarget : state.targets.kcal > 0 ? state.targets.kcal : 1800;
  // 已經記的＋購物車裡還沒記的
  const eaten = dayTotals(ui.date).kcal + foodCart.reduce((a, c) => a + (c.entry.kcal || 0), 0);
  const b = mealBudget({ target, eaten, meal: ui.meal });
  return { ...b, target, eaten: Math.round(eaten), budget: Math.max(0, b.budget + eo.adj) };
}
export function renderEatoutPlan() {
  const b = eatoutBudget();
  const label = MEAL_META[ui.meal].label;
  $('eoBrand').textContent = eo.brand;
  $('eoBudgetText').textContent = b.budget > 0
    ? label + '建議 ' + b.budget + ' 大卡以內（今天目標 ' + b.target + '，已經吃了 ' + b.eaten + '）'
    : '今天的熱量差不多用完了（目標 ' + b.target + '，已經吃了 ' + b.eaten + '）。真的餓，選無糖飲料或清淡的，也可以按「多 50 大卡」看看。';
  eo.list = suggestMeals(eatoutFoods(), b.budget);   // 吃完了也算：飲料店還有無糖茶
  // 已經記的＋購物車裡還沒記的，加上這一組，今天三大營養素還差多少（只提示，不限制選哪一組）
  const day = dayTotals(ui.date);
  const cart = sumNutr(foodCart.map(x => x.entry));
  const eaten = { p: day.p + (cart.p || 0), c: day.c + (cart.c || 0), f: day.f + (cart.f || 0) };
  const hasMacroT = MACRO_KEYS.some(k => macroTargetsFor(ui.date)[k] > 0);
  const line = (t) => [['蛋白質', t.p], ['碳水', t.c], ['脂肪', t.f]].filter(x => x[1] != null).map(x => x[0] + ' ' + x[1] + ' 克').join('・');
  $('eoList').innerHTML = eo.list.length ? eo.list.map((c, i) => `<div class="rounded-2xl border border-stone-200 bg-white p-3 space-y-2">
      <div class="text-lg font-bold text-stone-900">第 ${i + 1} 組・<span class="tabular-nums">${c.total.kcal}</span> 大卡</div>
      <ul class="space-y-1">${c.items.map(it => `<li class="text-lg text-stone-800 leading-snug break-words">・${esc(it.food.name)}${it.byServing ? '' : ' ' + it.amount + 'g'}</li>`).join('')}</ul>
      <div class="text-sm text-stone-600">${line(c.total)}</div>
      ${macroOutlookHTML(eaten, c.total, '點這組之後，今天：')}
      ${c.notes.map(n => `<div class="text-base ${/偏/.test(n) ? 'text-amber-800' : 'text-emerald-800'}">${/偏/.test(n) ? '！' : '✓'} ${esc(n)}</div>`).join('')}
      <button type="button" data-eo-use="${i}" class="btn-primary w-full">就點這個，放進${label}</button>
    </div>`).join('')
    : (b.budget > 0 ? '<p class="text-base text-stone-600 leading-relaxed">這家店的東西都超過 ' + b.budget + ' 大卡。可以按「多 50 大卡」，或點一份、和別人分著吃。</p>' : '');
  if (eo.list.length && !hasMacroT) $('eoList').insertAdjacentHTML('beforeend', '<p class="text-sm text-stone-500 leading-relaxed">在右上 ⚙️ 設定 → 每日目標填上蛋白質、碳水、脂肪，這裡會告訴你點了之後今天還差多少。</p>');
}
// 存成套餐（editId＝null，從購物車）或修改套餐（從我的食物分頁）
export const comboDraft = { editId: null, items: [] };
export function openCombo(editId) {
  comboDraft.editId = editId;
  const old = editId ? combos().find(c => c.id === editId) : null;
  if (editId && !old) return;
  // 修改：可以改名字、拿掉某一樣；要改克數或加東西，就選這個套餐、在購物車改好再存一次
  comboDraft.items = old ? old.items.map(it => ({ ...it })) : null;
  $('comboTitle').textContent = old ? '🍱 修改套餐' : '🍱 存成套餐';
  $('comboName').value = old ? old.name : (cartCombo ? cartCombo.name : '');
  $('comboHint').textContent = old ? '要改克數或加東西：在「我的食物」選這個套餐，在「這一餐已選」改好，再按「存成套餐」、用同一個名字存。'
    : '只存食物和克數，不會記到哪一餐。用同一個名字存，就會更新那個套餐。';
  $('comboDelete').classList.toggle('hidden', !old);
  setBox('comboNote', null, '');
  renderComboItems();
  openScreen('scr-combo');
}
export function renderComboItems() {
  const rows = comboDraft.items
    ? comboDraft.items.map((it, i) => ({ name: (it.snapshot && it.snapshot.name) || '', kcal: comboTotals({ items: [it] }).kcal, amount: it.snapshot && it.snapshot.perServing && !it.snapshot.per100g ? fmt(it.grams, 1) + ' 份' : it.grams + 'g' + (it.weighed === 'cooked' ? '（熟重）' : ''), del: i }))
    : foodCart.map(c => ({ name: c.entry.name, kcal: c.entry.kcal, amount: '', del: null }));
  $('comboItems').innerHTML = rows.map(r => `<li class="flex items-center gap-2 bg-stone-50 rounded-xl p-2">
    <span class="min-w-0 flex-1"><span class="block text-base font-semibold text-stone-900 leading-snug break-words">${esc(r.name)}${r.amount ? ' ' + esc(r.amount) : ''}</span>
    <span class="block text-sm text-emerald-700 font-bold tabular-nums">${r.kcal} kcal</span></span>
    ${r.del != null && rows.length > 1 ? `<button type="button" data-combo-del="${r.del}" class="chip-btn chip-lg shrink-0" aria-label="拿掉">✕</button>` : ''}
  </li>`).join('');
  const t = comboDraft.items ? comboTotals({ items: comboDraft.items }) : sumNutr(foodCart.map(c => c.entry));
  $('comboTotal').innerHTML = `<span class="font-bold tabular-nums">合計 ${t.kcal} kcal</span>${macroText(t) ? '<br><span class="text-sm text-stone-600">' + esc(macroText(t)) + '</span>' : ''}`;
}
export function afterComboChange() {
  persist();
  renderAll();
  if (screenStack.includes('scr-food')) renderFoodMine($('foodSearch').value.trim());
}
export function storeCombo(combo, old) {
  const list = combos();
  if (old) list[list.indexOf(old)] = combo; else list.unshift(combo);
  cartCombo = { id: combo.id, name: combo.name };
  afterComboChange();
  closeScreen();
  showToast((old ? '已更新套餐「' : '已存成套餐「') + combo.name + '」');
}

// 別的檔案要改這些變數時用（ES module 只能在宣告的檔案裡重新指定）
export function setManualBarcode(v) { manualBarcode = v; return v; }

// 綁定事件、填入固定的畫面內容（app.js 啟動時依序呼叫）
// 記錄原本的食物：衛福部（要先載入 tfda_foods.json）、我的食物、資料庫
let tfdaById = null;
export function sourceFoodOf(it) {
  if (it.foodId) {
    if (!foodDB) return null;
    if (!tfdaById) tfdaById = new Map(foodDB.foods.map(f => [f.id, f]));
    return tfdaById.get(it.foodId) || null;
  }
  return entrySourceFood(it);
}

export function setup() {
  // 以前沒存鈉、糖的記錄：從原本的食物回頭算（報告產生前會先載入衛福部資料）
  setSodiumSugarDeriver((it) => sodiumSugarFrom(it, sourceFoodOf(it), { nutrientsFor, servingNutrients }));
  $('foodSearch').addEventListener('input', renderFoodResults);
  $('foodResults').addEventListener('click', (e) => {
    const row = e.target.closest('[data-food-id]');
    if (!row || !foodDB) return;
    const food = foodDB.foods.find(f => f.id === row.getAttribute('data-food-id'));
    if (food) openGrams(food);
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-food-query]');
    if (!b) return;
    // 疊在目前的畫面上打開（「完成」會回到原本的畫面）
    setFoodMode('all');
    openScreen('scr-food');
    $('foodSearch').value = b.getAttribute('data-food-query');
    renderFoodResults();
  });
  $('gramsInput').addEventListener('input', renderGrams);
  $('scr-grams').addEventListener('click', (e) => {
    const set = e.target.closest('[data-grams-set]');
    const add = e.target.closest('[data-grams-add]');
    const w = e.target.closest('[data-weighed]');
    if (set) $('gramsInput').value = set.getAttribute('data-grams-set');
    else if (add) $('gramsInput').value = String(Math.max(0, (gramsValue() || 0) + Number(add.getAttribute('data-grams-add'))));
    else if (w) gramsDraft.weighed = w.getAttribute('data-weighed');
    else return;
    renderGrams();
  });
  $('foodCart').addEventListener('click', (e) => {
    const ed = e.target.closest('[data-cart-edit]');
    const del = e.target.closest('[data-cart-del]');
    if (ed) {
      const c = foodCart.find(x => x.key === ed.getAttribute('data-cart-edit'));
      if (c) openGrams(c.food, c);
    } else if (del) {
      foodCart = foodCart.filter(x => x.key !== del.getAttribute('data-cart-del'));
      renderFoodCart();
    } else if (e.target.closest('[data-cart-combo]')) openCombo(null);
  });
  $('gramsSaveBtn').addEventListener('click', () => {
    const food = gramsDraft.food;
    const g = gramsValue();
    if (!food || !g) { showError(isPerServing(food) ? '請輸入幾份' : '請輸入公克數'); return; }
    const { weighed, entry } = cartEntryFor(food, g, gramsDraft.weighed);
    const editing = foodCart.find(x => x.key === gramsDraft.cartKey);
    if (editing) Object.assign(editing, { grams: g, weighed, entry });
    else foodCart.push({ key: uid('c'), food, grams: g, weighed, entry });
    closeScreen(); // 回到搜尋頁，可以接著選下一樣
    $('foodSearch').value = '';
    renderFoodResults();
    renderFoodCart();
    if (!editing) showToast('已加入「' + entry.name + '」，可以再選下一樣');
  });
  $('foodCartSaveBtn').addEventListener('click', () => {
    saveFoodCart();
    closeScreen();
  });
  $('scanOpenBtn').addEventListener('click', () => {
    $('scanInput').value = '';
    scanBox(null, '');
    openScreen('scr-scan');
  });
  $('scanFile').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    scanBox('info', '辨識條碼中…');
    let code = '';
    try { code = await decodeBarcode(file); } catch (err) {
      scanBox('err', '條碼辨識程式載入失敗（要連網）。請直接輸入條碼下面的數字。');
      return;
    }
    if (!code) { scanBox('err', '看不清楚條碼。靠近一點、對準黑白直線、不要反光再拍一次，或直接輸入條碼下面的數字。'); return; }
    lookupBarcode(code);
  });
  $('scanLookupBtn').addEventListener('click', () => lookupBarcode($('scanInput').value));
  $('scanInput').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    // 注音、倉頡選字時按的 Enter 不算查詢（Safari 要另外看 keyCode 229）
    if (e.isComposing || e.keyCode === 229) return;
    lookupBarcode($('scanInput').value);
  });
  $('scanResult').addEventListener('click', (e) => {
    if (!scanForm) return;
    const form = scanForm;
    if (e.target.closest('[data-scan-fill]')) afterClose(() => openMyFood(null, '', form));
    else if (e.target.closest('[data-scan-ai]')) {
      afterClose(() => {
        openScreen('scr-manual');
        manualBarcode = form.barcode;
        $('saveMineCheck').checked = true;
        setBox('add-lb-note', 'info', '條碼 ' + form.barcode + '：拍營養標示讓 AI 填好、記下來，會一起存成我的食物，下次掃就有了。');
      });
    }
  });
  $('eoSearch').addEventListener('input', renderEatoutBrands);
  // 這家有新菜：存進有這家店的資料庫（品項最多的那個），店家先填好
  $('eoAddBtn').addEventListener('click', () => {
    const pk = pickedPacks().map(p => [p, p.foods.filter(f => f.brand === eo.brand).length]).filter(x => x[1]).sort((a, b) => b[1] - a[1])[0];
    if (pk) openMyFood(null, '', null, { packId: pk[0].id, brand: eo.brand });
  });
  $('eoChange').addEventListener('click', () => { $('eoSearch').value = ''; showEatoutPick(true); });
  $('scr-eatout').addEventListener('click', (e) => {
    const br = e.target.closest('[data-eo-brand]');
    if (br) {
      eo.brand = br.getAttribute('data-eo-brand');
      eo.adj = 0;
      state.meta.eatoutRecent = [eo.brand, ...(state.meta.eatoutRecent || []).filter(x => x !== eo.brand)].slice(0, 5);
      persistLocal();
      showEatoutPick(false);
      return;
    }
    const adj = e.target.closest('[data-eo-adj]');
    if (adj) { eo.adj += Number(adj.getAttribute('data-eo-adj')); renderEatoutPlan(); return; }
    const use = e.target.closest('[data-eo-use]');
    if (use) {
      const c = eo.list[Number(use.getAttribute('data-eo-use'))];
      if (!c) return;
      c.items.forEach(({ food, amount }) => {
        const { weighed, entry } = cartEntryFor(food, amount, 'asis');
        foodCart.push({ key: uid('c'), food, grams: amount, weighed, entry });
      });
      renderFoodCart();
      closeScreen();
      showToast('已放進 ' + c.items.length + ' 樣。可以改份數或拿掉，再按「記到' + MEAL_META[ui.meal].label + '」');
    }
  });
  $('comboItems').addEventListener('click', (e) => {
    const d = e.target.closest('[data-combo-del]');
    if (!d || !comboDraft.items || comboDraft.items.length < 2) return;
    comboDraft.items.splice(Number(d.getAttribute('data-combo-del')), 1);
    renderComboItems();
  });
  $('comboSaveBtn').addEventListener('click', () => {
    const name = $('comboName').value.trim();
    const list = combos();
    if (comboDraft.editId) {
      const old = list.find(c => c.id === comboDraft.editId);
      if (!old) return;
      if (!name) { setBox('comboNote', 'err', '請幫套餐取個名字'); return; }
      if (list.some(c => c !== old && c.name === name)) { setBox('comboNote', 'err', '已經有「' + name + '」了，請換個名稱'); return; }
      storeCombo({ ...old, name, items: comboDraft.items, updatedAt: now() }, old);
      return;
    }
    const same = list.find(c => c.name === name);
    const { combo, error } = comboFromCart(foodCart, { id: same ? same.id : uid('cb'), name, now: now(), mine: isMine, packOf: (f) => (foodPack.get(f) || {}).id || null });
    if (error) { setBox('comboNote', 'err', error); return; }
    if (!same) { storeCombo(combo, null); return; }
    openConfirm('已經有「' + name + '」', '要把這個套餐換成現在這 ' + combo.items.length + ' 樣嗎？', () => storeCombo({ ...same, ...combo }, same), '換成這幾樣');
  });
  $('comboDelete').addEventListener('click', () => {
    const list = combos();
    const combo = list.find(c => c.id === comboDraft.editId);
    if (!combo) return;
    openConfirm('刪除套餐「' + combo.name + '」', '只會刪掉這個套餐，裡面的食物和已經記的飲食記錄都不會改變。', () => {
      const idx = list.indexOf(combo);
      list.splice(idx, 1);
      tombstone('combos:' + combo.id);
      afterComboChange();
      closeScreen();
      showToast('已刪除套餐「' + combo.name + '」', '復原', () => {
        delete state.tomb['combos:' + combo.id];
        touch(combo);
        combos().splice(idx, 0, combo);
        afterComboChange();
      });
    }, '刪除');
  });
  document.addEventListener('click', (e) => {
    const pick = e.target.closest('[data-combo-pick]');
    if (pick) { const c = combos().find(x => x.id === pick.getAttribute('data-combo-pick')); if (c) pickCombo(c); return; }
    const edit = e.target.closest('[data-combo-edit]');
    if (edit) openCombo(edit.getAttribute('data-combo-edit'));
  });
}

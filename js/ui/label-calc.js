// 照營養標示算（自己輸入、修改記錄都有）
// （從 js/app.js 拆出來；app.js 只負責依序啟動）
import { exText } from '../exfill.js';
import { MACRO_KEYS, MACRO_META, MEAL_META, EX_KEYS } from '../nutrition.js';
import { scaleLabel } from '../foods.js';
import { customFoodFromForm, formFromManual } from '../myfoods.js';
import { LABEL_PASTE_PROMPT, labelFromPaste } from '../ai.js';
import { $, KCAL_FIELD, addEntry, now, persist, pickPhoto, readNutrFields, showError, showToast, touch, ui, uid, writeNutrFields } from './core.js';
import { closeScreen } from './screens.js';
import { addFormPhoto, editPortion, formPhotos, rebaseEditPortion, renderAll, renderPhotoStrip } from './today.js';
import { manualBarcode } from './food-pick.js';
import { customFoods } from './my-foods.js';
import { aiKey, aiPasteOn, applyLabelResult, readLabelByAi, savePhotoFile, setBox, shareToAi } from './ai-scan.js';
/* ---------------- 照營養標示算（自己輸入、修改記錄都有） ---------------- */
// 標示寫「每 35 克 100 大卡」、吃了 7 克 → 自動算好填進熱量和營養素，不用拿計算機
export const LB_FIELDS = [['kcal', '熱量（大卡）'], ['p', '蛋白質（克）'], ['f', '脂肪（克）'], ['c', '碳水（克）'], ['sugar', '糖（克）'], ['na', '鈉（毫克）']];
export function labelPhotoText() { return aiKey() ? '📷 拍營養標示，AI 幫我填（照片會一起存）' : aiPasteOn() ? '📷 拍營養標示（可以傳給你的 AI App 讀）' : '📷 拍營養標示（照片會跟這筆一起存）'; }
export let addLabelByAi = false;
   // 這次「自己輸入」有用 AI 讀營養標示（存成我的食物時記來源）
// 存一樣我的食物（form＝customFoodFromForm 的表單）；同名的不重複存。回傳要接在提示後面的說明
export function saveAsMyFood(form, source) {
  const name = String(form.name || '').trim();
  if (manualBarcode) form.barcode = manualBarcode;
  const same = customFoods().find(f => f.name === name);
  if (same) {
    // 從掃條碼來的：同名的還沒有條碼就補上，下次掃得到
    if (form.barcode && !same.barcode) { same.barcode = form.barcode; touch(same); return '。我的食物已經有「' + name + '」，幫它記下條碼了'; }
    return '。我的食物已經有「' + name + '」，沒有重複存';
  }
  if (typeof source === 'string') form.source = source;
  const { food } = customFoodFromForm(form, { id: uid('cf'), now: now() });
  if (!food) return '';
  customFoods().unshift(food);
  return '，也存到我的食物了';
}
export function labelCalcHTML(prefix) {
  const inp = (k, ph) => `<input id="${prefix}-lb-${k}" data-lb="${prefix}" type="number" inputmode="decimal" min="0" step="any" placeholder="${ph}" class="field tabular-nums" />`;
  return `<details id="${prefix}-lb" class="lb-calc">
    <summary>🧮 照營養標示算（不用拿計算機）</summary>
    <div class="lb-body">
      <p class="text-base text-stone-600 leading-relaxed">例如標示寫「每 35 克 100 大卡、脂肪 10 克」，你吃了 7 克，會自動算出 20 大卡、脂肪 2 克，填進${prefix === 'add' ? '下面的欄位' : '這筆記錄'}。</p>
      <input id="${prefix}-lb-file" type="file" accept="image/*" class="hidden" />
      <p data-lb-photo-text="${prefix}" class="text-base font-semibold text-stone-700">${labelPhotoText()}</p>
      <div class="grid grid-cols-2 gap-2">
        <button type="button" data-lb-photo="${prefix}" data-pick-mode="camera" class="btn-secondary bg-white">📷 拍照</button>
        <button type="button" data-lb-photo="${prefix}" data-pick-mode="library" class="btn-secondary bg-white">🖼 選照片</button>
      </div>
      <p id="${prefix}-lb-note" class="hidden rounded-2xl whitespace-pre-line break-words p-3 text-base leading-relaxed"></p>
      <div id="${prefix}-lb-paste" class="hidden rounded-xl bg-white border border-stone-200 p-3 space-y-2">
        <button type="button" data-lb-share="${prefix}" class="btn-primary w-full">📤 把標示照片傳給我的 AI App</button>
        <p class="text-base text-stone-700 leading-relaxed">在 AI App 長按輸入框 →「貼上」說明（已複製）、送出；AI 回答後長按 →「複製」，貼在下面。</p>
        <textarea id="${prefix}-lb-pastetext" rows="3" class="field text-base" placeholder="把 AI 的回答貼在這裡"></textarea>
        <button type="button" data-lb-pasteread="${prefix}" class="btn-secondary w-full">讀入 AI 的回答</button>
      </div>
      <div class="lb-line">標示上寫：每 ${inp('g', '克')} 克</div>
      <div class="lb-grid">${LB_FIELDS.map(([k, t]) => `<label><span>${t}</span>${inp(k, '')}</label>`).join('')}</div>
      <div class="lb-line">我吃了 ${inp('eat', '克')} 克
        <span id="${prefix}-lb-chips" class="inline-flex flex-wrap gap-2"><button type="button" data-lb-one="${prefix}" class="chip-btn chip-lg">吃了 1 份</button></span></div>
      <div id="${prefix}-lb-out" class="lb-out" aria-live="polite"></div>
      ${prefix === 'edit' ? `<button type="button" id="edit-lb-mine" class="btn-secondary w-full bg-white">⭐ 照這個標示存成「我的食物」</button>` : ''}
    </div>
  </details>`;
}
// AI 讀標示時估的「一份」六大類份數（標示上沒有，所以不是輸入欄位；fillLabelCalc 時設定）
export const labelEx = { add: null, edit: null };
export function readLabel(prefix) {
  const v = (k) => $(prefix + '-lb-' + k).value.trim();
  return { g: v('g'), kcal: v('kcal'), p: v('p'), c: v('c'), f: v('f'), sugar: v('sugar'), na: v('na'), eat: v('eat'), ex: labelEx[prefix] };
}
export function applyLabelCalc(prefix) {
  const l = readLabel(prefix);
  const r = scaleLabel(l, l.eat);
  const out = $(prefix + '-lb-out');
  if (!r) { out.textContent = ''; if (prefix === 'add') showPortionByGrams(false); return; }
  $(KCAL_FIELD[prefix]).value = r.kcal;
  MACRO_KEYS.forEach(k => { if (r[k] != null) $(prefix + '-' + k).value = r[k]; });
  if (r.ex) EX_KEYS.forEach(k => { $(prefix + '-ex-' + k).value = r.ex[k] || ''; });
  if (r.sugar != null) $(prefix + '-sugar').value = r.sugar;
  if (r.na != null) $(prefix + '-na').value = Math.round(r.na);
  if (prefix === 'add') { setPortion(1); showPortionByGrams(true); $('addMore').open = true; $('addNutrDetails').open = true; }   // 算出來的就是吃的量（照克數，不用選份數）
  if (prefix === 'edit' && editPortion && editPortion.field === 'grams') { $('editPortionInput').value = l.eat; rebaseEditPortion(); }
  const parts = [r.kcal + ' 大卡'].concat(['p', 'f', 'c'].filter(k => r[k] != null).map(k => MACRO_META[k].label + ' ' + r[k] + ' 克'))
    .concat(r.sugar != null ? ['糖 ' + r.sugar + ' 克'] : []).concat(r.na != null ? ['鈉 ' + Math.round(r.na) + ' 毫克'] : [])
    .concat(r.ex ? ['六大類（AI 估）' + exText(r.ex)] : []);
  out.textContent = '＝ ' + parts.join('、') + (prefix === 'add' ? '（已填進下面）' : '（已填好）');
}
// 這筆要存的標示資料：算得出來才存（之後可以再改、也能變成「我的食物」）
export function labelExtra(prefix, mult) {
  const l = readLabel(prefix);
  if (!scaleLabel(l, l.eat)) return null;
  const label = { g: Number(l.g), kcal: Number(l.kcal) };
  ['p', 'c', 'f', 'sugar', 'na'].forEach(k => { if (l[k] !== '') label[k] = Number(l[k]); });
  if (l.ex) label.ex = { ...l.ex };
  if (labelMeta[prefix]) Object.assign(label, labelMeta[prefix]);   // 每份幾克、本包裝幾份（之後修改時克數按鈕還在）
  // 糖、鈉已經填在營養素欄位上（照吃的量和份數換算），這裡不重複算
  const r = scaleLabel(l, l.eat);
  const out = { label, grams: Math.round(Number(l.eat) * mult * 10) / 10 };
  if (r.ex) out.exAi = true;   // 這筆的六大類份數是 AI 估的
  return out;
}
export function renderLabelChips(prefix) {
  const lb = labelMeta[prefix] || {};
  const chips = [];
  if (lb.servingG) chips.push([lb.servingG, '1 份 ' + lb.servingG + ' 克']);
  if (lb.servingG && lb.servings > 1) chips.push([Math.round(lb.servingG * lb.servings * 10) / 10, '整包 ' + Math.round(lb.servingG * lb.servings * 10) / 10 + ' 克']);
  $(prefix + '-lb-chips').innerHTML = chips.length
    ? chips.map(([g, t]) => `<button type="button" data-lb-eatset="${prefix}:${g}" class="chip-btn chip-lg">${t}</button>`).join('')
    : `<button type="button" data-lb-one="${prefix}" class="chip-btn chip-lg">吃了 1 份</button>`;
}
// 標示上的「每一份量幾克、本包裝幾份」（AI 讀到的；畫面的克數按鈕用）
export const labelMeta = { add: null, edit: null };
export function fillLabelCalc(prefix, item) {
  const lb = item && item.label;
  ['g', 'kcal', 'p', 'c', 'f', 'sugar', 'na'].forEach(k => { $(prefix + '-lb-' + k).value = lb && lb[k] != null ? lb[k] : ''; });
  labelEx[prefix] = lb && lb.ex ? { ...lb.ex } : null;
  labelMeta[prefix] = lb && (lb.servingG || lb.servings) ? { servingG: lb.servingG, servings: lb.servings } : null;
  renderLabelChips(prefix);
  if (prefix === 'add') showPortionByGrams(false);
  $(prefix + '-lb-eat').value = lb && item.grams != null ? item.grams : '';
  $(prefix + '-lb-out').textContent = '';
  setBox(prefix + '-lb-note', null, '');
  $(prefix + '-lb').open = Boolean(lb);
}
export function resetLabelCalc(prefix) {
  fillLabelCalc(prefix, null);
  if (prefix === 'add') addLabelByAi = false;
  $(prefix + '-lb-paste').classList.add('hidden');
  $(prefix + '-lb-pastetext').value = '';
  labelPhoto[prefix] = null;
}
// 照營養標示算出來的：吃的量看克數，「半份／1 份／2 份」收起來（不然會再乘一次）
export function showPortionByGrams(on) {
  $('portionWrap').classList.toggle('hidden', on);
  $('portionGramNote').classList.toggle('hidden', !on);
}
export function setPortion(v) {
  $('portionSelect').value = String(v);
  document.querySelectorAll('#portionGroup [data-portion]').forEach(x => x.classList.toggle('is-active', x.getAttribute('data-portion') === String(v)));
}
export const labelPhoto = { add: null, edit: null };

// 別的檔案要改這些變數時用（ES module 只能在宣告的檔案裡重新指定）
export function setAddLabelByAi(v) { addLabelByAi = v; return v; }

// 綁定事件、填入固定的畫面內容（app.js 啟動時依序呼叫）
export function setup() {
  document.querySelectorAll('[data-label-calc]').forEach(el => { el.innerHTML = labelCalcHTML(el.getAttribute('data-label-calc')); });
  // 修改記錄時：以前照標示算過的（記錄有 label），一鍵存成我的食物（一份＝這次吃的克數）
  $('edit-lb-mine').addEventListener('click', () => {
    const lx = labelExtra('edit', 1);
    const name = $('editLogNameInput').value.trim();
    if (!lx) { showToast('先填好標示上的克數、熱量和「我吃了幾克」'); return; }
    if (!name) { showError('請先填食物名稱'); return; }
    const note = saveAsMyFood(formFromManual({ name, nutr: { kcal: lx.label.kcal }, label: lx.label, grams: lx.grams }), 'label');
    if (note.startsWith('，')) { persist(); renderAll(); showToast('已存到我的食物：「' + name + '」，一份 ' + lx.grams + ' 克'); }
    else showToast(note.slice(1));
  });
  document.addEventListener('input', (e) => {
    const prefix = e.target.getAttribute && e.target.getAttribute('data-lb');
    if (prefix) applyLabelCalc(prefix);
  });
  document.addEventListener('click', (e) => {
    const one = e.target.closest('[data-lb-one]');
    if (one) {
      const prefix = one.getAttribute('data-lb-one');
      const g = $(prefix + '-lb-g').value;
      if (!g) { showToast('先填標示上「每幾克」'); return; }
      $(prefix + '-lb-eat').value = g;
      applyLabelCalc(prefix);
      return;
    }
    const eatset = e.target.closest('[data-lb-eatset]');
    if (eatset) {
      const [prefix, g] = eatset.getAttribute('data-lb-eatset').split(':');
      $(prefix + '-lb-eat').value = g;
      applyLabelCalc(prefix);
      return;
    }
    const ph = e.target.closest('[data-lb-photo]');
    if (ph) pickPhoto($(ph.getAttribute('data-lb-photo') + '-lb-file'), ph.getAttribute('data-pick-mode'));
  });
     // 這次拍的營養標示（傳給 AI App 用）
  document.addEventListener('click', async (e) => {
    const share = e.target.closest('[data-lb-share]');
    const read = e.target.closest('[data-lb-pasteread]');
    if (share) {
      const prefix = share.getAttribute('data-lb-share');
      const how = await shareToAi(LABEL_PASTE_PROMPT, labelPhoto[prefix]);
      if (how === 'copied') { setBox(prefix + '-lb-note', 'info', '說明已經複製好了。請打開你的 AI App，貼上說明，再附上營養標示的照片。'); savePhotoFile(labelPhoto[prefix]); }
      else if (how === 'failed') setBox(prefix + '-lb-note', 'err', '這台裝置沒辦法自動複製和分享。請對照照片自己填下面的數字。');
    } else if (read) {
      const prefix = read.getAttribute('data-lb-pasteread');
      const lb = labelFromPaste($(prefix + '-lb-pastetext').value);
      if (!lb) { setBox(prefix + '-lb-note', 'err', '讀不到 AI 的回答：請把 AI 回答的整段（表格）複製、貼上。AI 說找不到營養標示的話，拍清楚一點再試。'); return; }
      applyLabelResult(prefix, lb);
      $(prefix + '-lb-pastetext').value = '';
      $(prefix + '-lb-paste').classList.add('hidden');
    }
  });
  ['add', 'edit'].forEach(prefix => $(prefix + '-lb-file').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    let src = null;
    try { src = await addFormPhoto(prefix, file, 1280); } catch (err) { showError('照片讀取失敗'); return; }   // 標示的字小，解析度高一點
    if (!src) return;
    labelPhoto[prefix] = src;
    if (aiKey()) readLabelByAi(prefix, src);
    else if (aiPasteOn()) { $(prefix + '-lb-paste').classList.remove('hidden'); setBox(prefix + '-lb-note', 'info', '照片存好了。可以按下面的按鈕傳給你的 AI App 讀，或對照著自己填。'); }
    else showToast('已附上營養標示照片，對照著填下面的數字');
  }));
  renderPhotoStrip('add');
  $('addFoodForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const kcalRaw = $('foodKcalInput').value.trim();
    const hasKcal = kcalRaw !== '';
    const kcal = hasKcal ? Number(kcalRaw) : 0;
    const pendingChecked = $('pendingVerifyCheck').checked;
    const nutr = readNutrFields('add');
    const photos = formPhotos.add.map(p => p.src);
    if (!hasKcal && !photos.length && !pendingChecked) {
      showError('請輸入熱量，或先拍照／勾選「暫估待修」');
      return;
    }
    if (!Number.isFinite(kcal) || kcal < 0) return;
    const rawName = $('foodNameInput').value.trim();
    // 沒填名稱會自動叫「午餐拍照待查」：這種名字存進我的食物，之後就認不出是什麼
    if (!rawName && $('saveMineCheck').checked) {
      showError('要存到「我的食物」，請先在最上面填名稱，例如「全聯雞胸肉」。\n不想存的話，把「也存到我的食物」取消勾選。');
      $('foodNameInput').focus();
      return;
    }
    const mealLabel = MEAL_META[ui.meal].label;
    const name = rawName || (photos.length ? mealLabel + '拍照待查' : mealLabel + '快記');
    const mult = Number($('portionSelect').value) || 1;
    await addEntry({
      name, nutr: { kcal, ...nutr }, mult, meal: ui.meal,
      photo: photos[0] || null, morePhotos: photos.slice(1),
      pending: pendingChecked || (!hasKcal && photos.length > 0), saveMine: $('saveMineCheck').checked && (addLabelByAi ? 'ai-label' : true),
      extra: labelExtra('add', mult)
    });
    $('addFoodForm').reset();
    setPortion(1);
    writeNutrFields('add', null);
    resetLabelCalc('add');
    $('addNutrDetails').open = false;
    $('kjDetails').open = false;
    $('addMore').open = false;
    $('kjResult').textContent = '';
    formPhotos.add = [];
    renderPhotoStrip('add');
    closeScreen();
  });
}

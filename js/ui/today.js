// 首頁（記錄分頁）：今天的記錄、分頁切換與總渲染、日期與餐別、修改記錄、記錄的照片、晚上記的問時間
// （從 js/app.js 拆出來；app.js 只負責依序啟動）
import { intakeShare, achieved } from '../macros.js';
import * as cloud from '../cloud.js';
import { MEAL_KEYS, MACRO_KEYS, EX_KEYS, MACRO_META, EX_META, MEAL_META } from '../nutrition.js';
import { kjToKcal } from '../foods.js';
import { entryPortion, scaleEntry, renamePortion, shouldAskWhen, MEAL_TIME_CHIPS, eatenAt } from '../meals.js';
import { isPerServing, servingText } from '../myfoods.js';
import { sizeText, lookupCat } from '../lookup.js';
import { latestInbodyBmr, latestBodyComp, katchBmr, calcBmr, ageFrom } from '../targets.js';
import { calorieBank, bankMacros } from '../bank.js';
import { backupReminder, backupText, SNOOZE_DAYS } from '../backup.js';
import { $, addDays, closeModal, compressImage, dayTotals, deleteEntry, deletePhoto, esc, fmt, fmtMD, getPhoto, isStandalone, now, openModal, parseDate, persist, persistLocal, r1, readNutrFields, savePhoto, showError, showToast, state, toastTimer, todayStr, touch, ui, writeNutrFields } from './core.js';
import { goToCloudSection, openScreen, renderTiles, screenStack } from './screens.js';
import { afterClose, renderComboList, renderFoodCart } from './food-pick.js';
import { renderDayPanel, renderExercisePresets } from './body-log.js';
import { openSnap, renderLogs, renderLookup, renderLookupTile, renderPhotoQuick } from './photo-log.js';
import { allPacks, customFoods, renderMyFoods, renderPackList } from './my-foods.js';
import { renderTrends } from './trends.js';
import { renderMascot, renderWeeklyCard } from './buddy.js';
import { renderAiUi } from './ai-scan.js';
import { currentWeight, renderUpdateBanner, syncBlocked, updateApp } from './settings.js';
import { fillLabelCalc, labelExtra, setPortion } from './label-calc.js';
import { renderAdviceCard, renderBackupInfo } from './report-page.js';
import { cloudBusy, cloudRun, renderCloud, renderSyncChip, setLocalPhotoKey, startSignIn } from './cloud-sync.js';
/* ---------------- Render：今日 ---------------- */
// 熱量銀行（targets.bank 開啟才有）：這天的建議熱量與本週進度
export function bankFor(date) {
  if (!state.targets.bank) return null;
  const pr = state.profile;
  const cw = currentWeight();
  const inbody = latestInbodyBmr(state.days, date);
  const comp = latestBodyComp(state.days, date);
  const bmr = (inbody && inbody.value) || (comp && katchBmr(comp.ffm)) || calcBmr({ sex: pr.sex, weight: cw && cw.w, height: pr.height, age: ageFrom(pr.birthYear) });
  return calorieBank({ base: state.targets.kcal > 0 ? state.targets.kcal : 1800, date, dayKcal: dayTotals, bmr });
}
export function renderBank(bank, todayKcal) {
  $('bankBox').classList.toggle('hidden', !bank);
  if (!bank) return;
  const used = bank.usedBefore + todayKcal;
  const isToday = ui.date === todayStr();
  $('bankWeek').textContent = '已吃 ' + used.toLocaleString() + ' / ' + bank.budget.toLocaleString() + ' kcal';
  $('bankBar').style.width = Math.min(100, Math.round(used / bank.budget * 100)) + '%';
  const day = isToday ? '今天' : '這天';
  const bal = bank.balance;
  let msg;
  if (bank.daysLeft === 7) msg = '這週剛開始，' + day + '照平常的量吃就好。';
  else if (Math.abs(bal) < 50) msg = '這週到目前都剛剛好，' + day + '照平常的量吃就好 👍';
  else if (bal < 0) msg = '這週前幾天多吃了 ' + (-bal).toLocaleString() + ' kcal，平均分到剩下的 ' + bank.daysLeft + ' 天，' + day + '建議吃 ' + bank.todayTarget.toLocaleString() + ' kcal。';
  else msg = '這週前幾天少吃了 ' + bal.toLocaleString() + ' kcal，' + day + '可以吃到 ' + bank.todayTarget.toLocaleString() + ' kcal。';
  if (bank.floored) msg += '為了安全，一天不會低於 ' + bank.todayTarget.toLocaleString() + ' kcal，多走路、多活動也有幫助。';
  if (bank.capped) msg += '少吃的不用一次補回來，一天最多多 300 kcal。';
  $('bankText').textContent = msg;
}
export function renderSummary() {
  const t = dayTotals(ui.date);
  const bank = bankFor(ui.date);
  renderBank(bank, t.kcal);
  const target = bank ? bank.todayTarget : state.targets.kcal > 0 ? state.targets.kcal : 1800;
  const remaining = target - t.kcal;
  const pct = Math.round(t.kcal / target * 100);
  const clamped = Math.min(100, Math.max(0, pct));
  $('summaryDateLabel').textContent = ui.date === todayStr() ? '今日' : fmtMD(ui.date) + ' ';
  $('totalConsumed').textContent = t.kcal.toLocaleString();
  $('summaryTarget').textContent = target.toLocaleString();
  $('headerTargetVal').textContent = (state.targets.kcal > 0 ? state.targets.kcal : 1800).toLocaleString();
  $('datePicker').value = ui.date;
  const dd = parseDate(ui.date);
  $('dateLabel').textContent = (dd.getMonth() + 1) + '月' + dd.getDate() + '日（' + '日一二三四五六'[dd.getDay()] + '）';

  const remEl = $('remainingText');
  const ring = $('progressRing');
  const C = 263.89;
  ring.style.strokeDashoffset = String(C - C * clamped / 100);
  if (remaining >= 0) {
    remEl.textContent = '還可以攝取 ' + remaining.toLocaleString() + ' kcal';
    const warn = pct >= 85;
    remEl.className = 'text-sm font-medium ' + (warn ? 'text-amber-600' : 'text-emerald-700');
    ring.setAttribute('stroke', warn ? '#d97706' : '#059669');
  } else {
    remEl.textContent = '已超出目標 ' + Math.abs(remaining).toLocaleString() + ' kcal';
    remEl.className = 'text-sm font-medium text-rose-600';
    ring.setAttribute('stroke', '#e11d48');
  }
  $('progressPctText').textContent = pct + '%';
  MEAL_KEYS.forEach(k => { $('mealSum-' + k).textContent = t.meals[k].toLocaleString(); });

  // 熱量銀行調整過今天的熱量時，營養素目標跟著調（蛋白質不變）
  const tg = bank ? { ...state.targets, ...bankMacros(state.targets, bank.todayTarget) } : state.targets;
  const hasMacroT = MACRO_KEYS.some(k => tg[k]);
  const hasExT = EX_KEYS.some(k => tg.ex && tg.ex[k]);
  let html = '';
  if (hasMacroT || t.macroItems) {
    // 每項顯示「吃了／目標」和達成率；下面一行是今天吃的熱量裡三大營養素各佔幾 %，和目標配比比，少的提示可以補什麼
    html += '<div class="grid grid-cols-3 gap-2">' +
      MACRO_KEYS.map(k => meterHTML(MACRO_META[k].label + (tg[k] && t.macroItems ? ' ' + achieved(t[k], tg[k]) + '%' : ''), t[k], tg[k], 'g', MACRO_META[k].bar)).join('') + '</div>';
    html += macroShareHTML(t, tg);
  }
  if (hasExT || t.exItems) {
    html += '<div class="grid grid-cols-3 sm:grid-cols-6 gap-2">' +
      EX_KEYS.map(k => meterHTML(EX_META[k].emoji + ' ' + EX_META[k].short, t.ex[k], tg.ex && tg.ex[k], '份', 'bg-emerald-500')).join('') + '</div>';
  }
  if (!html) {
    html = '<p class="text-sm text-stone-500">提示：在右上「目標」填入營養師給的三大營養素／六大類份數，這裡會顯示每日進度。</p>';
  }
  if (t.macroItems && t.macroItems < t.count) {
    html += `<p class="text-sm text-stone-500">營養素只計入有填的 ${t.macroItems}/${t.count} 筆</p>`;
  }
  if (t.pending) {
    html += `<p class="text-base font-semibold text-amber-800">⚠ 有 ${t.pending} 筆「暫估待修」，記得對照照片修正</p>`;
  }
  $('summaryNutr').innerHTML = html;
}
// 今天吃的熱量裡 P／C／F 各佔幾 %（以三大營養素的熱量為分母），和目標配比比較；比目標少 3% 以上提示可以補什麼
export const MACRO_FOODS = { p: '蛋、豆腐、無糖豆漿、魚、雞胸肉', c: '糙米飯、地瓜、燕麥、水果', f: '堅果、酪梨、橄欖油' };
export function macroShareHTML(t, tg) {
  const share = t.macroItems ? intakeShare(t) : null;
  if (!share) return '';
  // 目標配比也用三大營養素熱量為分母（熱量銀行調過克數時也對得上）
  const goal = MACRO_KEYS.every(k => tg[k] > 0) ? intakeShare(tg) : null;
  const parts = MACRO_KEYS.map(k => MACRO_META[k].label + ' <b class="tabular-nums">' + share[k] + '%</b>' + (goal ? '<span class="text-stone-400">／' + goal[k] + '%</span>' : ''));
  const low = goal ? MACRO_KEYS.filter(k => share[k] < goal[k] - 3) : [];
  return `<div data-macro-share class="text-base text-stone-700 leading-relaxed"><span class="text-stone-500">吃的熱量來源${goal ? '（實際／目標）' : ''}：</span>${parts.join('・')}`
    + (low.length ? `<div class="text-amber-800">${low.map(k => MACRO_META[k].label + '比例偏少，可以補：' + MACRO_FOODS[k]).join('；')}</div>` : '') + '</div>';
}
export function meterHTML(label, val, target, unit, bar) {
  const v = r1(val || 0);
  const pct = target ? Math.min(100, v / target * 100) : 0;
  const over = target && v > target * 1.1;
  return `<div class="bg-stone-50 rounded-xl p-2">
    <div class="text-xs text-stone-600 leading-tight">${label}</div>
    <div class="text-sm font-bold tabular-nums ${over ? 'text-rose-600' : 'text-stone-800'}">${fmt(v, 1)}${target ? `<span class="font-normal text-stone-400"> / ${fmt(target, 1)}</span>` : ''}<span class="font-normal text-stone-400 text-[0.625rem]"> ${unit}</span></div>
    ${target ? `<div class="mt-1 h-1.5 rounded-full bg-stone-200 overflow-hidden"><div class="h-full rounded-full ${over ? 'bg-rose-500' : bar}" style="width:${pct}%"></div></div>` : ''}
  </div>`;
}
export function renderMealSelector() {
  document.querySelectorAll('.meal-btn').forEach(btn => {
    btn.classList.toggle('is-active', btn.getAttribute('data-meal') === ui.meal);
  });
}
/* ---------------- 分頁與總渲染 ---------------- */
export function switchTab(tab) {
  ui.tab = tab;
  document.querySelectorAll('.tab-panel').forEach(p => p.classList.add('hidden'));
  $('tab-' + tab).classList.remove('hidden');
  document.querySelectorAll('.nav-tab, .mobile-nav-tab').forEach(btn => btn.classList.toggle('is-active', btn.getAttribute('data-tab') === tab));
  $('dateBar').classList.toggle('hidden', tab === 'report');
  if (tab === 'trends') renderTrends();
  if (tab === 'report') { renderBackupInfo(); renderCloud(); }
  window.scrollTo({ top: 0 });
}
export function renderBanners() {
  renderUpdateBanner();
  const show = !isStandalone() && !state.meta.installHintDismissed;
  $('installBanner').classList.toggle('hidden', !show);
  // 備份提醒（js/backup.js）：沒連雲端 7 天沒備份；連了雲端但 7 天沒同步成功；登入過期；要先更新
  const c = state.meta.cloud;
  const linked = cloud.isConfigured() && c.linked;
  const r = cloudBusy ? null : backupReminder({
    hasData: Object.values(state.logs).some(l => l && l.length), logDays: Object.keys(state.logs).length,
    linked, needAuth: Boolean(c.needAuth), blocked: syncBlocked(), lastSync: c.lastSync, lastBackup: state.meta.lastBackup,
    snoozeUntil: state.meta.backupSnoozeUntil, now: Date.now()
  });
  const banner = $('backupBanner');
  banner.classList.toggle('hidden', !r);
  if (!r) return;
  banner.dataset.mode = r.mode;
  $('goBackupBtn').textContent = { reauth: '重新連結', update: '更新', sync: '立即同步', goto: '去備份' }[r.mode];
  $('snoozeBackupBtn').classList.toggle('hidden', r.mode === 'reauth');
  $('backupBannerText').textContent = backupText(r, { cloudReady: cloud.isConfigured() });
}
export function renderAll() {
  renderSummary();
  renderLookupTile();
  if (screenStack.includes('scr-lookup')) renderLookup();
  renderAiUi();
  renderWeeklyCard();
  renderAdviceCard();
  renderMealSelector();
  renderLogs();
  renderDayPanel();
  renderTiles();
  renderMascot();
  renderSyncChip();
  renderExercisePresets();
  renderMyFoods();
  renderComboList();
  renderPackList();
  renderBanners();
  if (ui.tab === 'trends') renderTrends();
}
/* ---------------- 一筆記錄的照片（最多 3 張） ---------------- */
// 第 1 張是原本就有的照片（IndexedDB key＝記錄 id，雲端用 photoKey）；第 2、3 張的 key 存在 morePhotos，
// 格式 x_<記錄id>_<時間>，IndexedDB 和雲端都用這個 key。key 裡不能有「-」：舊版 App 清雲端照片時，
// 把「-」前面那段當記錄 id，那筆記錄還在就刪掉；x_ 開頭的對不到記錄，舊版不會誤刪。
export const MAX_PHOTOS = 3;
export const PHOTO_INPUT = { add: 'foodPhotoInput', edit: 'editLogPhotoInput', pq: 'photoQuickInput' };
// [{ src, key }]：key＝'@main' 原本的第 1 張、'x_…' 原本的第 2、3 張、null 新拍的
export const formPhotos = { add: [], edit: [], pq: [] };
export function newPhotoKey(id) { return 'x_' + id + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5); }
export function morePhotoKeys(it) {
  return it && it.hasPhoto && Array.isArray(it.morePhotos) ? it.morePhotos.filter(k => typeof k === 'string' && k.startsWith('x_')) : [];
}
export async function entryPhotos(it) {
  const out = [];
  if (it.hasPhoto) { const src = await getPhoto(it.id); if (src) out.push(src); }
  for (const k of morePhotoKeys(it)) { const src = await getPhoto(k); if (src) out.push(src); }
  return out;
}
export async function deleteEntryPhotos(it) {
  for (const k of morePhotoKeys(it)) await deletePhoto(k);
  if (it.hasPhoto) await deletePhoto(it.id);
}
export function renderPhotoStrip(prefix) {
  const list = formPhotos[prefix];
  $(prefix + '-photos').innerHTML = list.map((ph, i) =>
    `<div class="ph"><img src="${ph.src}" alt="照片 ${i + 1}" /><button type="button" class="ph-x" data-ph-del="${prefix}:${i}" aria-label="移除第 ${i + 1} 張照片">✕</button></div>`).join('')
    + (list.length < MAX_PHOTOS ? `<button type="button" class="ph-add" data-pick="${PHOTO_INPUT[prefix]}" data-pick-mode="camera">📷<br>拍照</button><button type="button" class="ph-add" data-pick="${PHOTO_INPUT[prefix]}" data-pick-mode="library">🖼<br>選照片</button>` : '');
}
export async function addFormPhoto(prefix, file, maxDim) {
  if (formPhotos[prefix].length >= MAX_PHOTOS) { showError('最多 3 張照片，請先移除一張'); return null; }
  const src = await compressImage(file, maxDim);
  formPhotos[prefix].push({ src, key: null });
  if (prefix === 'pq') renderPhotoQuick(); else renderPhotoStrip(prefix);
  return src;
}
// 修改記錄存檔時：依畫面上的照片更新這筆的第 1 張和 morePhotos，拿掉的照片從這台刪除
export async function saveEditPhotos(item) {
  const list = formPhotos.edit;
  const out = { hasPhoto: item.hasPhoto, photoKey: item.photoKey };
  const first = list[0];
  if (!first) {
    if (item.hasPhoto) { await deletePhoto(item.id); setLocalPhotoKey(item.id, null); }
    out.hasPhoto = false;
  } else if (first.key !== '@main') {
    out.photoKey = item.id + '-' + now();
    await savePhoto(item.id, first.src);
    setLocalPhotoKey(item.id, out.photoKey);
    out.hasPhoto = true;
  }
  const more = [];
  for (const ph of list.slice(1)) {
    if (ph.key && ph.key.startsWith('x_')) more.push(ph.key);
    else { const k = newPhotoKey(item.id); await savePhoto(k, ph.src); more.push(k); }
  }
  for (const k of morePhotoKeys(item)) if (!more.includes(k)) await deletePhoto(k);
  out.morePhotos = more;
  return out;
}
/* ---------------- 事件：明細（看照片／修改／刪除） ---------------- */
export let lightboxItemId = null;
export let editingId = null;
export async function openEditModal(id) {
  const item = (state.logs[ui.date] || []).find(i => i.id === id);
  if (!item) return;
  editingId = id;
  $('editLogNameInput').value = item.name;
  $('editLogKcalInput').value = item.kcal;
  $('editLogMealSelect').value = item.meal;
  $('editLogTimeInput').value = item.time || '';
  $('editLogPendingCheck').checked = Boolean(item.pending);
  writeNutrFields('edit', item);
  setupEditPortion(item);
  formPhotos.edit = [];
  if (item.hasPhoto) { const src = await getPhoto(item.id); if (src) formPhotos.edit.push({ src, key: '@main' }); }
  for (const k of morePhotoKeys(item)) { const src = await getPhoto(k); if (src) formPhotos.edit.push({ src, key: k }); }
  renderPhotoStrip('edit');
  fillLabelCalc('edit', item);
  const lk = item.lookup;
  const lkText = lk ? [sizeText(lk), (lookupCat(lk.cat) || {}).label].filter(Boolean).join('・') : '';
  $('editLookupInfo').classList.toggle('hidden', !lkText);
  $('editLookupInfo').textContent = '記的時候用手比：' + lkText;
  openModal('editLogModal');
}
// 修改記錄的份量：改幾克／幾份，熱量和營養素照比例換算（基準＝畫面上現在的數字和份量）
export let editPortion = null;
   // { field, unit, orig, base, baseAmount, fiber }
// 這筆是從哪一樣我的食物／資料庫的食物來的（拿來顯示一份多少；找不到就算了）
export function entrySourceFood(item) {
  if (item.customFoodId) return customFoods().find(f => f.id === item.customFoodId) || null;
  if (item.src && item.packFoodId) {
    const pk = allPacks().find(p => p.id === item.src);
    return (pk && (pk.foods || []).find(f => f.id === item.packFoodId)) || null;
  }
  return null;
}
export function editPortionAmount() {
  const v = Number($('editPortionInput').value);
  return Number.isFinite(v) && v > 0 && v <= 5000 ? Math.round(v * 10) / 10 : 0;
}
export function setupEditPortion(item) {
  const pt = entryPortion(item);
  // 自己輸入、還沒有熱量的（拍照待查）：沒有東西可以換算
  if (pt.field === 'multiplier' && !(Number(item.kcal) > 0)) { editPortion = null; $('editPortion').classList.add('hidden'); return; }
  editPortion = { ...pt, orig: pt.amount, base: { kcal: item.kcal, p: item.p, c: item.c, f: item.f, ex: item.ex }, baseAmount: pt.amount, fiber: item.fiber, sugar: item.sugar, na: item.na };
  const g = pt.unit === 'g';
  $('editPortionLabel').textContent = g ? '吃了幾克' : '吃了幾份';
  $('editPortionUnit').textContent = g ? 'g' : '份';
  $('editPortionInput').value = String(pt.amount);
  const food = entrySourceFood(item);
  const per = Math.round(item.kcal / pt.amount * (g ? 100 : 1));
  const ref = ['原本記 ' + fmt(pt.amount, 1) + (g ? ' g' : ' 份') + '・' + item.kcal + ' kcal'];
  let chips;
  if (g) {
    const sg = food && !isPerServing(food) && food.serving && food.serving.g;
    if (sg) ref.push('一份 ' + servingText(food) + '，約 ' + Math.round(per * sg / 100) + ' kcal');
    ref.push('每 100 g 約 ' + per + ' kcal');
    chips = [
      ...(sg ? [0.5, 1, 1.5, 2].map(m => [Math.round(sg * m * 10) / 10, (m === 0.5 ? '半' : m) + ' 份 ' + Math.round(sg * m * 10) / 10 + 'g']) : []),
    ];
    if (!chips.some(([v]) => v === pt.amount)) chips.push([pt.amount, '原本 ' + fmt(pt.amount, 1) + 'g']);
  } else {
    ref.push('一份' + (food && isPerServing(food) ? ' ' + servingText(food) : '') + '約 ' + per + ' kcal');
    chips = [0.5, 1, 1.5, 2, 3].map(v => [v, v + ' 份']);
  }
  $('editPortionRef').textContent = ref.join('\n');
  $('editPortionChips').innerHTML = chips.map(([v, t]) => `<button type="button" data-portion-set="${v}" class="chip-btn chip-lg">${esc(t)}</button>`).join('')
    + (g ? '<button type="button" data-portion-add="10" class="chip-btn chip-lg">+10g</button><button type="button" data-portion-add="-10" class="chip-btn chip-lg">−10g</button>' : '');
  $('editPortion').classList.remove('hidden');
}
export function applyEditPortion() {
  const a = editPortionAmount();
  if (!editPortion || !a) return;
  const s = scaleEntry(editPortion.base, editPortion.baseAmount, a);
  $('editLogKcalInput').value = s.kcal;
  writeNutrFields('edit', s);
  $('editLogNameInput').value = renamePortion($('editLogNameInput').value, editPortion.field, a);
  // 照營養標示算過的：「我吃了幾克」跟著改，存檔時才不會被蓋回去
  if (editPortion.field === 'grams' && $('edit-lb-eat').value !== '') $('edit-lb-eat').value = a;
}
// 自己改了熱量或營養素：之後改份量就照新的數字換算
export function rebaseEditPortion() {
  if (!editPortion) return;
  const a = editPortionAmount();
  if (!a) return;
  editPortion.base = { kcal: Number($('editLogKcalInput').value) || 0, ...readNutrFields('edit') };
  editPortion.baseAmount = a;
}
// 存檔時：記下新的份量，纖維也照比例
export function editPortionFields(item) {
  const a = editPortionAmount();
  if (!editPortion || !a || a === editPortion.orig) return {};
  const out = { [editPortion.field]: a };
  const sc = scaleEntry({ kcal: 0, fiber: editPortion.fiber, sugar: editPortion.sugar, na: editPortion.na }, editPortion.orig, a);
  ['fiber', 'sugar', 'na'].forEach(k => { if (editPortion[k] != null) out[k] = sc[k]; });
  return out;
}
// 看大圖（首頁的記錄、照片牆共用）；date＝記錄在哪一天
export let lightboxDate = null;
export async function openLightbox(date, id) {
  const item = (state.logs[date] || []).find(i => i.id === id);
  if (!item) return;
  lightboxItemId = item.id;
  lightboxDate = date;
  $('lightboxFoodTitle').textContent = item.name + (item.pending ? '（暫估待修）' : '');
  $('lightboxFoodSub').textContent = (date === ui.date ? '' : fmtMD(date) + ' ') + MEAL_META[item.meal].label + '・目前 ' + item.kcal + ' kcal';
  $('lightboxImgs').innerHTML = (await entryPhotos(item)).map((src, i) =>
    `<img src="${src}" alt="照片 ${i + 1}" class="max-h-[60vh] w-auto object-contain" />`).join('');
  openModal('photoLightboxModal');
}
/* ---------------- 晚上記的：是現在吃的嗎？不是就問大約幾點吃的 ---------------- */
// 晚上 10 點到清晨 5 點記的（任何一餐）。選了時間就把記錄的時間改成吃的時間；
// 過了午夜補記前一天的晚餐，搬回前一天。這樣報告的夜間進食才準。
export let whenEntries = null;
export function askWhen(entries) {
  const first = entries && entries[0];
  if (!first || ui.date !== todayStr() || !shouldAskWhen(first.time)) return;
  // 剛才的提示會擋到按鈕：先收起來，選「現在吃的」後再顯示一次
  whenEntries = { ids: entries.map(e => e.id), date: ui.date, meal: first.meal, saved: first.time, toast: $('toastMsg').textContent };
  clearTimeout(toastTimer);
  $('toast').classList.add('hidden');
  $('whenMsg').textContent = MEAL_META[first.meal].label + '・' + (entries.length > 1 ? entries.length + ' 樣' : first.name) + '（現在 ' + first.time + '）';
  $('whenAsk').classList.remove('hidden');
  $('whenPick').classList.add('hidden');
  openModal('whenModal');
}
export function closeWhen() { whenEntries = null; closeModal('whenModal'); }
export function markWhenChip() {
  document.querySelectorAll('#whenChips [data-when]').forEach(b => b.classList.toggle('is-active', b.getAttribute('data-when') === $('whenTime').value));
}

// 綁定事件、填入固定的畫面內容（app.js 啟動時依序呼叫）
export function setup() {
  /* ---------------- 事件：導覽／日期 ---------------- */
  document.querySelectorAll('.nav-tab, .mobile-nav-tab').forEach(btn => btn.addEventListener('click', () => switchTab(btn.getAttribute('data-tab'))));
  $('prevDayBtn').addEventListener('click', () => { ui.date = addDays(ui.date, -1); renderAll(); });
  $('nextDayBtn').addEventListener('click', () => { ui.date = addDays(ui.date, 1); renderAll(); });
  $('todayBtn').addEventListener('click', () => { ui.date = todayStr(); renderAll(); });
  $('datePicker').addEventListener('click', (e) => { try { e.target.showPicker(); } catch (err) { /* 不支援時用原生行為 */ } });
  $('datePicker').addEventListener('change', (e) => { if (e.target.value) { ui.date = e.target.value; renderAll(); } });
  document.querySelectorAll('.meal-picker').forEach(el => {
    el.innerHTML = MEAL_KEYS.map(k => `<button type="button" data-meal="${k}" class="meal-btn">${MEAL_META[k].label}</button>`).join('');
  });
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('.meal-btn');
    if (!btn) return;
    ui.meal = btn.getAttribute('data-meal');
    renderMealSelector();
    if (btn.closest('#copyMealBox')) renderLogs();
    if (screenStack.includes('scr-food')) renderFoodCart();
  });
  $('portionGroup').addEventListener('click', (e) => {
    const b = e.target.closest('[data-portion]');
    if (!b) return;
    setPortion(b.getAttribute('data-portion'));
  });
  $('dismissInstallBtn').addEventListener('click', () => { state.meta.installHintDismissed = true; persistLocal(); renderBanners(); });
  $('goBackupBtn').addEventListener('click', () => {
    const mode = $('backupBanner').dataset.mode;
    if (mode === 'reauth') { startSignIn('sync'); return; }
    if (mode === 'update') { updateApp(); return; }
    if (mode === 'sync') { goToCloudSection(); cloudRun('sync'); return; }   // 打開資料與備份頁，看得到同步的結果
    goToCloudSection();
  });
  // 晚點：3 天內不再提醒（只存這台裝置）
  $('snoozeBackupBtn').addEventListener('click', () => {
    state.meta.backupSnoozeUntil = Date.now() + SNOOZE_DAYS * 86400000;
    persistLocal();
    renderBanners();
    showToast(SNOOZE_DAYS + ' 天後再提醒你');
  });
  /* ---------------- 事件：新增表單 ---------------- */
  $('kcalStepperGroup').addEventListener('click', (e) => {
    const btn = e.target.closest('.kcal-step-btn');
    if (!btn) return;
    const el = $('foodKcalInput');
    el.value = Math.min(5000, (Number(el.value) || 0) + Number(btn.getAttribute('data-kcal-add')));
  });
  $('kcalResetStepBtn').addEventListener('click', () => { $('foodKcalInput').value = ''; });
  // 「自己輸入」不知道熱量 → 換到「拍照記」（帶著已經填的名稱）
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-screen-swap]');
    if (!b) return;
    const name = $('foodNameInput').value.trim();
    afterClose(() => openSnap('later', name));   // 帶著已經填的名稱，先拍起來、之後再查
  });
  // 千焦耳 → 大卡：一邊打一邊換算，填到熱量欄
  $('foodKjInput').addEventListener('input', (e) => {
    const kj = Number(e.target.value);
    const ok = e.target.value.trim() !== '' && Number.isFinite(kj) && kj >= 0 && kj <= 20000;
    $('kjResult').textContent = ok ? '＝ ' + kjToKcal(kj) + ' 大卡' : '';
    if (ok) $('foodKcalInput').value = kjToKcal(kj);
  });
  document.addEventListener('click', (e) => {
    const del = e.target.closest('[data-ph-del]');
    if (del) {
      const [prefix, i] = del.getAttribute('data-ph-del').split(':');
      formPhotos[prefix].splice(Number(i), 1);
      if (prefix === 'pq') renderPhotoQuick(); else renderPhotoStrip(prefix);
    }
  });
  // 可以拍照，也可以從相簿一次選好幾張（最多 3 張，多的不收）
  Object.entries(PHOTO_INPUT).forEach(([prefix, id]) => $(id).addEventListener('change', async (e) => {
    const files = Array.from((e.target.files) || []);
    e.target.value = '';
    if (!files.length) return;
    let added = 0;
    try {
      for (const file of files) {
        if (formPhotos[prefix].length >= MAX_PHOTOS) break;
        if (await addFormPhoto(prefix, file)) added++;
      }
    } catch (err) { showError('照片讀取失敗'); return; }
    if (added) showToast(added > 1 ? '已附上 ' + added + ' 張照片' : '已附上照片');
    if (files.length > added && formPhotos[prefix].length >= MAX_PHOTOS) showError('一筆最多 3 張照片，只收了前面幾張');
  }));
  $('editPortionInput').addEventListener('input', applyEditPortion);
  $('editPortionChips').addEventListener('click', (e) => {
    const set = e.target.closest('[data-portion-set]');
    const add = e.target.closest('[data-portion-add]');
    if (set) $('editPortionInput').value = set.getAttribute('data-portion-set');
    else if (add) $('editPortionInput').value = String(Math.max(1, (editPortionAmount() || 0) + Number(add.getAttribute('data-portion-add'))));
    else return;
    applyEditPortion();
  });
  $('editLogForm').addEventListener('input', (e) => {
    const id = e.target.id || '';
    if (id === 'editLogKcalInput' || /^edit-(p|c|f|ex-\w+)$/.test(id)) {
      rebaseEditPortion();
      // 待查的記錄填了熱量＝查到了：不再標「暫估待修」（以前要自己取消小勾勾，常忘了，一直留在待查清單）
      $('editLogPendingCheck').checked = false;
    }
  });
  $('editLogForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const list = state.logs[ui.date] || [];
    const idx = list.findIndex(i => i.id === editingId);
    const name = $('editLogNameInput').value.trim();
    const kcal = Math.round(Number($('editLogKcalInput').value));
    if (idx === -1 || !name || !Number.isFinite(kcal) || kcal < 0) return;
    const n = readNutrFields('edit');
    const item = list[idx];
    const photoFields = await saveEditPhotos(item);
    list[idx] = {
      ...item, name, kcal, meal: $('editLogMealSelect').value, time: $('editLogTimeInput').value || item.time,
      pending: $('editLogPendingCheck').checked, p: n.p, c: n.c, f: n.f, ex: n.ex,
      ...photoFields,
      ...editPortionFields(item),
      ...(labelExtra('edit', 1) || {}),
      updatedAt: now()
    };
    if (!list[idx].morePhotos || !list[idx].morePhotos.length) delete list[idx].morePhotos;
    persist();
    renderAll();
    closeModal('editLogModal');
    showToast('已更新記錄');
  });
  $('mealLogContainer').addEventListener('click', async (e) => {
    const view = e.target.closest('.view-photo-btn');
    if (view) { openLightbox(ui.date, view.getAttribute('data-view-photo')); return; }
    const edit = e.target.closest('.edit-entry-btn');
    if (edit) { openEditModal(edit.getAttribute('data-edit-id')); return; }
    const del = e.target.closest('.del-entry-btn');
    if (del) deleteEntry(del.getAttribute('data-del-id'));
  });
  $('lightboxEditEntryBtn').addEventListener('click', () => {
    closeModal('photoLightboxModal');
    if (!lightboxItemId) return;
    // 從照片牆看別天的：修改頁只看「現在顯示的那天」，先切過去
    if (lightboxDate && lightboxDate !== ui.date) { ui.date = lightboxDate; renderAll(); }
    openEditModal(lightboxItemId);
  });
  $('whenNowBtn').addEventListener('click', () => {
    const msg = whenEntries && whenEntries.toast;
    closeWhen();
    if (msg) showToast(msg);
  });
  $('whenEarlierBtn').addEventListener('click', () => {
    if (!whenEntries) return;
    const chips = MEAL_TIME_CHIPS[whenEntries.meal] || MEAL_TIME_CHIPS.snack;
    $('whenChips').innerHTML = chips.map(t => `<button type="button" data-when="${t}" class="toggle-btn tabular-nums text-lg">${t}</button>`).join('');
    $('whenTime').value = chips[2];
    $('whenAsk').classList.add('hidden');
    $('whenPick').classList.remove('hidden');
    markWhenChip();
  });
  $('whenChips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-when]');
    if (!b) return;
    $('whenTime').value = b.getAttribute('data-when');
    markWhenChip();
  });
  $('whenTime').addEventListener('input', markWhenChip);
  $('whenOkBtn').addEventListener('click', () => {
    const w = whenEntries;
    const picked = $('whenTime').value;
    if (!w || !/^\d{2}:\d{2}$/.test(picked)) return;
    const { time, dayShift } = eatenAt(w.saved, picked);
    const to = dayShift ? addDays(w.date, dayShift) : w.date;
    const ids = new Set(w.ids);
    const from = state.logs[w.date] || [];
    const moving = from.filter(e => ids.has(e.id));
    moving.forEach(e => { e.time = time; delete e.backfill; touch(e); });
    if (to !== w.date) {
      state.logs[w.date] = from.filter(e => !ids.has(e.id));
      if (!state.logs[w.date].length) delete state.logs[w.date];
      (state.logs[to] || (state.logs[to] = [])).push(...moving);
    }
    persist();
    renderAll();
    closeWhen();
    showToast(to !== w.date ? '已記到 ' + fmtMD(to) + ' ' + MEAL_META[w.meal].label + '（' + time + '）' : '時間改成 ' + time);
  });
}

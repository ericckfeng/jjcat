// 拍照記・待查、待查清單、估份量、吃到飽速記（舊資料）
// （從 js/app.js 拆出來；app.js 只負責依序啟動）
import { featureOn } from '../features.js';
import { mealPracticeHTML } from './mindful-log.js';
import { MEAL_META, MACRO_KEYS, MACRO_META, EX_KEYS, EX_META, MEAL_KEYS, EST_PARTS } from '../nutrition.js';
import { mealEntries, sumNutr, copyEntries } from '../meals.js';
import { customFoodFromForm } from '../myfoods.js';
import { HAND_REFS, AMOUNTS, amountText, LOOKUP_CATS, estimateLookup, sizeText, cleanAmount, lookupCat, buildLookupCsv, AI_LOOKUP_PROMPT, readFilledCsv, lookupMyFoodForm } from '../lookup.js';
import { partyTemplate, partyEntries, startCounts, partyTotals } from '../party.js';
import { $, addDays, addEntry, cleanEx, deletePhoto, esc, fmt, fmtMD, getPhoto, hydratePhotos, now, num, openConfirm, persist, persistLocal, r1, showError, showToast, state, toDateStr, todayStr, tombstone, ui, uid } from './core.js';
import { closeScreen, openScreen } from './screens.js';
import { MAX_PHOTOS, entryPhotos, formPhotos, morePhotoKeys, openEditModal, renderAll, renderPhotoStrip } from './today.js';
import { afterClose, saveGroup } from './food-pick.js';
import { customFoods } from './my-foods.js';
import { SpeechRec, aiKey, aiPasteOn, setBox, startAiFor } from './ai-scan.js';
import { mealGapHTML } from './settings.js';
/* 拍照記 */
/* ---------------- 拍照記・待查 ---------------- */
// 拍照（最多 3 張）＋用手比大小＋數量；選了類別就先粗估，記成「待查」（pending）。之後在待查清單補。
export const pq = { ref: null, amt: null, n: 1, cat: null };
export function resetPhotoQuick() {
  formPhotos.pq = [];
  $('photoQuickName').value = '';
  renderPhotoQuick();
}
export function pqLookup() {
  const lk = {};
  if (pq.ref) lk.ref = pq.ref;
  if (pq.amt) lk.amt = pq.amt;
  if (pq.n !== 1) lk.n = pq.n;
  if (pq.cat) lk.cat = pq.cat;
  return Object.keys(lk).length ? lk : null;
}
export function renderPhotoQuick() {
  renderPhotoStrip('pq');
  const has = formPhotos.pq.length > 0;
  $('pq-photos').classList.toggle('hidden', !has);
  $('photoQuickShoot').classList.toggle('hidden', has);
  $('pqMoreHint').classList.toggle('hidden', !has || formPhotos.pq.length >= MAX_PHOTOS);
}
/* ---------------- 拍照記：先選怎麼記，再拍 ---------------- */
// 看營養標示、我知道熱量 → 「自己輸入」（食物和成分表都能拍）；AI、用手估、之後再查 → 拍照頁，先存成待查再接下去
export const SNAP = {
  ai: { title: '🤖 AI 幫我算', save: '交給 AI 算', note: '會先存成待查，AI 算好再換掉；AI 今天不能用也沒關係，照片不會不見。' },
  hand: { title: '✋ 我用手估', save: '下一步：比大小', note: '會先存成待查，下一步用手比大小，或數幾份。' },
  later: { title: '📷 先拍起來', save: '存起來，之後再查', note: '會記成待查，首頁會提醒還有幾筆待查。' }
};
export let snapMode = 'later';
export function renderSnapChooser() {
  const ai = Boolean(aiKey()) || aiPasteOn();
  $('snapAiBtn').classList.toggle('hidden', !ai);
  $('snapAiHint').classList.toggle('hidden', ai);
}
export function openSnap(mode, name = '') {
  snapMode = mode;
  openScreen('scr-snap');
  renderSnap();
  if (name) $('photoQuickName').value = name;
}
export function renderSnap() {
  const m = SNAP[snapMode];
  $('snapTitle').textContent = m.title;
  $('photoQuickSave').textContent = m.save;
  $('snapNote').textContent = m.note;
}
// 我用手估：用手比大小＋數量＋類別 → 粗估
export function renderHand() {
  $('pqRefs').innerHTML = HAND_REFS.map(r => `<button type="button" data-pq-ref="${r.id}" class="toggle-btn ref-btn${pq.ref === r.id ? ' is-active' : ''}"><span class="ref-ic">${r.icon}</span><span>${r.label}</span><span class="ref-hint">${r.hint}</span></button>`).join('');
  $('pqAmts').innerHTML = AMOUNTS.map(a => `<button type="button" data-pq-amt="${a.v}" class="toggle-btn${pq.amt && Math.abs(pq.amt - a.v) < 0.001 ? ' is-active' : ''}">${a.t}</button>`).join('');
  $('pqN').textContent = amountText(pq.n);
  $('pqCats').innerHTML = LOOKUP_CATS.map(c => `<button type="button" data-pq-cat="${c.id}" class="toggle-btn justify-start text-left${pq.cat === c.id ? ' is-active' : ''}">${c.icon} ${c.label}</button>`).join('')
    + `<button type="button" data-pq-cat="" class="toggle-btn${pq.cat ? '' : ' is-active'}">不確定</button>`;
  const est = estimateLookup(pqLookup());
  const box = $('pqEst');
  box.classList.toggle('hidden', !est && !pq.cat);
  box.textContent = est
    ? '粗估約 ' + est.kcal + ' 大卡（' + sizeText(pqLookup()) + '）。還是會標成「待查」，之後可以再查正確的。'
    : pq.cat ? '再選「多大」，就能先粗估熱量。' : '';
}
/* ---------------- 這一筆怎麼算（拍照記第 2 步、待查清單點一筆） ---------------- */
// 記錄已經存成待查了（照片不會不見），這裡只是選怎麼把熱量補上：AI 算、用手估、我知道熱量、之後再查
export let calcTarget = null;   // { date, id }
export let estTarget = null;    // 從這裡去「數幾份」：存的時候改這一筆，不另外新增
export const AUTO_NAME = /拍照待查$|^待查・/;   // 自動取的名字（不是使用者寫的）
export const calcEntry = () => (calcTarget ? findEntry(calcTarget.id) : null);
export function openPendCalc(date, id) {
  calcTarget = { date, id };
  openScreen('scr-pendcalc');
  renderPendCalc();
}
export function renderPendCalc() {
  const hit = calcEntry();
  if (!hit) return;
  const { date, it } = hit;
  const status = it.pending ? (it.kcal ? '目前估 ' + it.kcal + ' 大卡・待查' : '待查') : it.kcal + ' 大卡';
  $('pcEntry').innerHTML = `${it.hasPhoto ? `<img data-photo-id="${esc(it.id)}" alt="" class="w-16 h-16 rounded-xl object-cover border border-stone-200 bg-stone-100 shrink-0" />` : ''}
    <span class="min-w-0 flex-1 text-left"><span class="block text-lg font-semibold text-stone-900 break-words">${esc(it.name)}</span>
    <span class="block text-base text-stone-500">${esc(fmtMD(date))} ${MEAL_META[it.meal].label}・${status}</span></span>`;
  hydratePhotos($('pcEntry'));
  const ai = Boolean(aiKey()) || aiPasteOn();
  $('pcAiBtn').classList.toggle('hidden', !ai);
  $('pcAiHint').classList.toggle('hidden', ai);
  showHand(false);
}
export function startHand() {
  const hit = calcEntry();
  Object.assign(pq, { ref: null, amt: null, n: 1, cat: null }, (hit && hit.it.lookup) || {});
  $('pqAmtOther').value = '';
  renderHand();
  showHand(true);
}
export function showHand(on) {
  $('pcChoices').classList.toggle('hidden', on);
  $('pcHand').classList.toggle('hidden', !on);
}
// 從這一筆換到別的畫面：切到那一天、那一餐
export function goFromCalc(fn) {
  const hit = calcEntry();
  if (!hit) return;
  ui.date = hit.date;
  ui.meal = hit.it.meal;
  afterClose(() => { renderAll(); fn(hit); });
}
/* ---------------- 待查清單 ---------------- */
export function pendingRows() {
  const rows = [];
  Object.keys(state.logs).sort().forEach(date => (state.logs[date] || []).forEach(it => { if (it.pending) rows.push({ date, it }); }));
  return rows;
}
export function renderLookupTile() {
  const n = pendingRows().length;
  $('lookupTile').classList.toggle('hidden', !n);
  $('lookupTileT').textContent = '還有 ' + n + ' 筆待查';
}
export function renderLookup() {
  const rows = pendingRows();
  $('lookupList').innerHTML = rows.length ? rows.map(({ date, it }) => {
    const size = sizeText(it.lookup);
    return `<button type="button" data-lookup-edit="${esc(date)}|${esc(it.id)}" class="pick-row">
      ${it.hasPhoto ? `<img data-photo-id="${esc(it.id)}" alt="" class="w-16 h-16 rounded-xl object-cover border border-stone-200 bg-stone-100 shrink-0" />` : ''}
      <span class="min-w-0 flex-1 text-left">
        <span class="block text-lg font-semibold text-stone-900 break-words">${esc(it.name)}</span>
        <span class="block text-base text-stone-500">${esc(fmtMD(date))} ${MEAL_META[it.meal].label}${size ? '・' + esc(size) : ''}</span>
        <span class="block text-base text-amber-800 tabular-nums">${it.kcal ? '目前估 ' + it.kcal + ' 大卡' : '還沒有熱量'}</span>
      </span>
      <span class="pick-add">修改</span></button>`;
  }).join('') : '<p class="rounded-2xl bg-emerald-50 text-emerald-900 p-4 text-lg">👍 沒有待查的記錄了</p>';
  hydratePhotos($('lookupList'));
  $('lookupExportBtn').disabled = !rows.length;
}
// 照片檔名：編號_第幾張.jpg（AI、營養師對照表格用）
export async function lookupFiles() {
  const rows = pendingRows();
  const files = [];
  const csvRows = [];
  for (const { date, it } of rows) {
    const names = [];
    const srcs = await entryPhotos(it);
    srcs.forEach((src, i) => {
      const name = it.id + '_' + (i + 1) + '.jpg';
      names.push(name);
      files.push(new File([dataUrlToBlob(src)], name, { type: 'image/jpeg' }));
    });
    csvRows.push({ id: it.id, date, meal: MEAL_META[it.meal].label, name: it.name, lookup: it.lookup, kcal: it.kcal, photos: names });
  }
  const csvName = '待查表_' + todayStr() + '.csv';
  files.unshift(new File([buildLookupCsv(csvRows)], csvName, { type: 'text/csv' }));
  return files;
}
export function dataUrlToBlob(dataUrl) {
  const [head, b64] = dataUrl.split(',');
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: (head.match(/data:([^;]+)/) || [])[1] || 'image/jpeg' });
}
export function findEntry(id) {
  for (const [date, list] of Object.entries(state.logs)) {
    const it = (list || []).find(x => x.id === id);
    if (it) return { date, it };
  }
  return null;
}
export function importLookup() {
  const { items, error } = readFilledCsv($('lookupPaste').value);
  if (error) { setBox('lookupNote', 'err', error); return; }
  const found = [];
  const missing = [];
  items.forEach(row => { const hit = findEntry(row.id); if (hit) found.push({ row, ...hit }); else missing.push(row.id); });
  if (!found.length) { setBox('lookupNote', 'err', '表格裡的編號都對不到這台的記錄（可能已經刪掉了）。'); return; }
  const list = found.map(({ row, it }) => '・' + (row.name || it.name) + '：' + (it.pending ? '' : '（已經查過）') + it.kcal + ' → ' + row.kcal + ' 大卡').join('\n');
  // 也存到我的食物：要有「查到的名稱」，我的食物裡已經有同名的就不存
  const mine = [];
  if ($('lookupSaveMineCheck').checked) {
    found.forEach(({ row, it }) => {
      const form = lookupMyFoodForm(row, it.lookup);
      if (form && !customFoods().some(f => f.name === form.name) && !mine.some(m => m.name === form.name)) mine.push(form);
    });
  }
  const mineText = mine.length ? '\n\n也存到我的食物（' + mine.length + ' 樣）：' + mine.map(m => m.name).join('、') : '';
  openConfirm('回填 ' + found.length + ' 筆', list + mineText + (missing.length ? '\n\n另外 ' + missing.length + ' 筆對不到記錄，會略過。' : ''), () => {
    mine.forEach(form => {
      const { food } = customFoodFromForm({ ...form, source: 'lookup' }, { id: uid('cf'), now: now() });
      if (food) customFoods().unshift(food);
    });
    found.forEach(({ row, it }) => {
      Object.assign(it, { kcal: row.kcal, multiplier: 1, pending: false, updatedAt: now() });
      if (row.name) it.name = row.name;
      ['p', 'c', 'f'].forEach(k => { it[k] = row[k] != null ? row[k] : null; });
      it.ex = row.ex || null;   // AI 一起估的份數；沒有就清掉（粗估的不準）
      if (row.ex) it.exAi = true; else delete it.exAi;
    });
    persist();
    renderAll();
    renderLookup();
    $('lookupPaste').value = '';
    setBox('lookupNote', 'ok', '已回填 ' + found.length + ' 筆' + (missing.length ? '，' + missing.length + ' 筆對不到記錄' : '') + '。' + (mine.length ? '\n也存了 ' + mine.length + ' 樣到我的食物，下次吃一樣的直接選。' : ''));
  }, '回填');
}
export function nutrLine(it) {
  const parts = [];
  if (it.p != null || it.c != null || it.f != null) {
    parts.push(MACRO_KEYS.map(k => MACRO_META[k].short + fmt(it[k] || 0, 1)).join(' '));
  }
  if (it.ex) parts.push(EX_KEYS.filter(k => it.ex[k]).map(k => EX_META[k].short + fmt(it.ex[k], 1)).join(' '));
  return parts.join('・');
}
// 「吃的和前幾天一樣？」：上面選餐別（預設是現在該記的那一餐，可以改），
// 下面左右滑前 7 天同一餐的卡片（昨天在最前面）；按一下整餐放進來，多的少的再到記錄區改
export const WEEKDAY = ['日', '一', '二', '三', '四', '五', '六'];
export function copyDayLabel(date) {
  const d = new Date(date + 'T12:00:00');
  const wd = '星期' + WEEKDAY[d.getDay()];
  const back = Math.round((new Date(ui.date + 'T12:00:00') - d) / 86400000);
  return (back === 1 ? (ui.date === todayStr() ? '昨天' : '前一天') + '・' + wd : wd) + '　' + (d.getMonth() + 1) + '/' + d.getDate();
}
export function copyMealHTML(list) {
  const meal = ui.meal;
  const days = Array.from({ length: 7 }, (_, i) => addDays(ui.date, -(i + 1)));
  if (!days.some(d => (state.logs[d] || []).length)) return '';   // 前 7 天都沒記錄就不顯示
  const tabs = MEAL_KEYS.map(k => `<button type="button" data-meal="${k}" class="meal-btn${k === meal ? ' is-active' : ''}">${MEAL_META[k].label}</button>`).join('');
  const cards = days.map(date => {
    const items = mealEntries(state.logs, date, meal);
    if (!items.length) return '';
    const shown = items.slice(0, 4).map(i => `<li class="truncate">${esc(i.name)}</li>`).join('');
    const more = items.length > 4 ? `<li class="text-stone-400">…還有 ${items.length - 4} 樣</li>` : '';
    return `<button type="button" data-copy-from="${date}" class="copy-card">
      <span class="block text-lg font-bold text-stone-900">${copyDayLabel(date)}</span>
      <ul class="copy-items">${shown}${more}</ul>
      <span class="block text-base text-emerald-700 font-bold tabular-nums">${items.length} 樣・${sumNutr(items).kcal} kcal</span>
      <span class="copy-go">放入${MEAL_META[meal].label}</span></button>`;
  }).filter(Boolean);
  const has = list.some(i => i.meal === meal);
  const body = cards.length
    ? `<div class="copy-strip">${cards.join('')}</div>
       <p class="text-sm text-stone-500 px-1">${cards.length > 1 ? '左右滑看前幾天。' : ''}按一下整餐放進來，多的或少的再到上面的記錄增加或刪除。${has ? '這一餐已經有記錄，放入的會加在後面。' : ''}</p>`
    : `<p class="text-base text-stone-500 px-1">前 7 天沒有記${MEAL_META[meal].label}。</p>`;
  return `<div id="copyMealBox" class="space-y-2"><div class="sec-title px-1">吃的和前幾天一樣？</div>
    <div class="meal-picker copy-meals">${tabs}</div>${body}</div>`;
}
export function copyMeal(from) {
  const meal = ui.meal;
  const date = ui.date;
  const added = copyEntries(mealEntries(state.logs, from, meal), { makeId: uid, at: now() });
  if (!added.length) return;
  (state.logs[date] || (state.logs[date] = [])).push(...added);
  persist();
  renderAll();
  showToast('已放入' + MEAL_META[meal].label + ' ' + added.length + ' 樣（不含照片）。多的或少的請到記錄區增加或刪除', '復原', () => {
    const ids = new Set(added.map(a => a.id));
    state.logs[date] = (state.logs[date] || []).filter(it => !ids.has(it.id));
    added.forEach(a => tombstone('e:' + a.id));
    persist();
    renderAll();
  });
}
export function renderLogs() {
  const container = $('mealLogContainer');
  const list = state.logs[ui.date] || [];
  $('clearDayBtn').classList.toggle('hidden', !list.length);
  if (!list.length) {
    container.innerHTML = `<div class="bg-white rounded-2xl border border-dashed border-stone-300 p-8 text-center space-y-2">
      <p class="text-base font-medium text-stone-600">這天還沒有記錄</p>
      <p class="text-sm text-stone-400">點上面的「我的食物」「拍照記」開始</p></div>` + copyMealHTML(list);
    return;
  }
  let html = '';
  MEAL_KEYS.forEach(mealKey => {
    const items = list.filter(i => i.meal === mealKey).sort((a, b) => (a.time || '').localeCompare(b.time || ''));
    if (!items.length) return;
    const sub = items.reduce((s, i) => s + i.kcal, 0);
    const meta = MEAL_META[mealKey];
    html += `<div class="bg-white rounded-2xl border border-stone-200 overflow-hidden">
      <div class="px-4 py-2.5 bg-stone-50/80 border-b border-stone-100 flex items-center justify-between">
        <span class="px-2.5 py-0.5 rounded-md text-sm font-bold ${meta.badge}">${meta.label}</span>
        <span class="text-sm font-bold text-stone-700 tabular-nums">${sub.toLocaleString()} kcal</span>
      </div>${mealGapHTML(mealKey)}<ul class="divide-y divide-stone-100">`;
    items.forEach(item => {
      const mult = item.multiplier && item.multiplier !== 1 ? ' × ' + item.multiplier + '份' : '';
      const pending = item.pending ? '<span class="ml-1.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-xs font-bold">暫估待修</span>' : '';
      const thumb = item.hasPhoto
        ? `<button type="button" data-view-photo="${esc(item.id)}" class="view-photo-btn relative shrink-0" title="放大照片">
             <img data-photo-id="${esc(item.id)}" alt="餐點照片" class="w-14 h-14 rounded-xl object-cover border border-stone-200 bg-stone-100" />
             ${morePhotoKeys(item).length ? `<span class="absolute -bottom-1 -right-1 px-1.5 rounded-full bg-stone-800 text-white text-xs font-bold">+${morePhotoKeys(item).length}</span>` : ''}
           </button>`
        : '';
      const nl = nutrLine(item);
      html += `<li class="px-4 py-3 flex items-start gap-3">${thumb}
        <div class="min-w-0 flex-1">
          <div class="text-base font-semibold text-stone-900 leading-snug break-words">${esc(item.name)}${pending}</div>
          <div class="text-sm text-stone-500 leading-snug">${esc(item.time || '')}${esc(mult)}${nl ? '・' + esc(nl) : ''}</div>
          ${item.srcName ? `<div class="text-sm text-stone-400 leading-snug break-words">資料來源：${esc(item.srcName)}</div>` : ''}
        </div>
        <div class="shrink-0 flex flex-col items-end gap-1">
          <span class="text-lg font-bold text-stone-900 tabular-nums leading-none mt-0.5">${item.kcal.toLocaleString()} <span class="text-xs font-normal text-stone-500">kcal</span></span>
          <div class="flex items-center gap-1">
            <button type="button" data-edit-id="${esc(item.id)}" class="edit-entry-btn p-2.5 rounded-xl text-stone-500 bg-stone-50 hover:text-emerald-700 hover:bg-emerald-50" aria-label="修改">
              <svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"></path></svg>
            </button>
            <button type="button" data-del-id="${esc(item.id)}" class="del-entry-btn p-2.5 rounded-xl text-stone-500 bg-stone-50 hover:text-rose-600 hover:bg-rose-50" aria-label="刪除">
              <svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path></svg>
            </button>
          </div>
        </div></li>`;
    });
    html += '</ul>' + (featureOn(state.profile, 'mindful') ? mealPracticeHTML(mealKey) : '') + '</div>';   // 正念飲食練習（功能開關打開才有）
  });
  container.innerHTML = html + copyMealHTML(list);
  hydratePhotos(container);
}
/* ---------------- 份量估算器 ---------------- */
export let estCounts = {};
export function estTotals() {
  const t = { kcal: 0, p: 0, c: 0, f: 0, ex: {} };
  EST_PARTS.forEach(part => {
    const n = estCounts[part.id] || 0;
    if (!n) return;
    t.kcal += part.kcal * n; t.p += part.p * n; t.c += part.c * n; t.f += part.f * n;
    Object.entries(part.ex).forEach(([k, v]) => { t.ex[k] = (t.ex[k] || 0) + v * n; });
  });
  t.p = r1(t.p); t.c = r1(t.c); t.f = r1(t.f); t.ex = cleanEx(t.ex);
  return t;
}
export function renderEst() {
  const picked = EST_PARTS.filter(p => estCounts[p.id]);
  $('estPicked').innerHTML = picked.length
    ? picked.map(p => `<button type="button" data-est-remove="${p.id}" class="px-3 py-1.5 rounded-full bg-white border border-emerald-200 hover:border-rose-300">${p.title.replace(/^\S+\s/, '')} ×${estCounts[p.id]} <span class="text-rose-500">−</span></button>`).join('')
    : '尚未點選';
  const t = estTotals();
  $('estTotalVal').textContent = t.kcal;
  $('estMacroText').textContent = t.kcal ? `蛋白質 ${t.p}g・碳水 ${t.c}g・脂肪 ${t.f}g` : '';
}
/* ---------------- 吃到飽速記（Rev. 43 移除） ---------------- */
// 舊版留在這台裝置、還沒記下來的速記（meta.party）：開 App 時問一次，記到開始那天，不會默默丟掉
export const partyPhotoKey = (code) => 'party_' + code;
export async function clearPartyPhotos(d) {
  await Promise.all(Object.keys((d && d.photos) || {}).map(code => deletePhoto(partyPhotoKey(code)).catch(() => {})));
}
export function rescuePartyDraft() {
  const d = state.meta.party;
  if (!d) return;
  const tpl = partyTemplate(d.tpl);
  const list = partyEntries(tpl, d.counts, d.grams);
  const base = startCounts(tpl);
  const touched = Object.keys(d.counts || {}).some(k => d.counts[k] !== (base[k] || 0));
  const drop = () => { clearPartyPhotos(d); delete state.meta.party; persistLocal(); };
  if (!touched || !list.length) { drop(); return; }
  const at = new Date(d.at || now());
  const date = toDateStr(at);
  const h = at.getHours();
  const meal = h < 10 ? 'breakfast' : h < 15 ? 'lunch' : 'dinner';
  const label = (at.getMonth() + 1) + '/' + at.getDate() + ' ' + MEAL_META[meal].label;
  const save = async () => {
    const items = await Promise.all(list.map(async entry => ({
      entry, photo: d.photos && d.photos[entry.party.code] ? await getPhoto(partyPhotoKey(entry.party.code)) : null
    })));
    const keep = { date: ui.date, meal: ui.meal };
    ui.date = date; ui.meal = meal;
    saveGroup(items);
    ui.date = keep.date; ui.meal = keep.meal;
    drop();
    renderAll();
    showToast('已記到 ' + label);
  };
  openConfirm('上次的吃到飽速記還沒記下來',
    '共 ' + partyTotals(tpl, d.counts).kcal + ' 大卡（' + list.length + ' 樣）。吃到飽速記已經拿掉了，要把這份記到 ' + label + ' 嗎？之後可以再改。',
    save, '記下來', () => openConfirm('不要這份速記？', '刪掉就找不回來了。', drop, '刪掉', null, '留著'), '不要了');
}

// 綁定事件、填入固定的畫面內容（app.js 啟動時依序呼叫）
export function setup() {
  $('pcHand').addEventListener('click', (e) => {
    const ref = e.target.closest('[data-pq-ref]');
    if (ref) { const id = ref.getAttribute('data-pq-ref'); pq.ref = pq.ref === id ? null : id; if (pq.ref && !pq.amt) pq.amt = 1; renderHand(); return; }
    const amt = e.target.closest('[data-pq-amt]');
    if (amt) { pq.amt = Number(amt.getAttribute('data-pq-amt')); $('pqAmtOther').value = ''; if (!pq.ref) pq.ref = 'fist'; renderHand(); return; }
    const cat = e.target.closest('[data-pq-cat]');
    if (cat) { pq.cat = cat.getAttribute('data-pq-cat') || null; renderHand(); }
  });
  $('pqAmtOther').addEventListener('input', (e) => {
    const v = cleanAmount(e.target.value);
    if (v) { pq.amt = v; if (!pq.ref) pq.ref = 'fist'; }
    renderHand();
  });
  $('pqMinus').addEventListener('click', () => { pq.n = Math.max(1, pq.n - 1); renderHand(); });
  $('pqPlus').addEventListener('click', () => { pq.n = Math.min(20, pq.n + 1); renderHand(); });
  $('photoQuickSave').addEventListener('click', async () => {
    const name = $('photoQuickName').value.trim().replace(/\s+/g, ' ').slice(0, 40);
    const photos = formPhotos.pq.map(p => p.src);
    if (!photos.length && !name) { showError('請先拍照，或寫下吃了什麼'); return; }
    const date = ui.date;
    const it = await addEntry({
      name: name || MEAL_META[ui.meal].label + '拍照待查', nutr: { kcal: 0 }, meal: ui.meal,
      photo: photos[0] || null, morePhotos: photos.slice(1), pending: true, quiet: true
    });
    const mode = snapMode;
    resetPhotoQuick();
    if (mode === 'ai') afterClose(() => { openScreen('scr-ai'); startAiFor({ date, id: it.id }, photos[0] || null, name); });
    else if (mode === 'hand') afterClose(() => { openPendCalc(date, it.id); startHand(); });
    else { closeScreen(); showToast('已存成待查，之後可以一次給 AI 或營養師補'); }
  });
  // 先選怎麼記
  $('scr-photo').addEventListener('click', (e) => {
    const b = e.target.closest('[data-snap]');
    if (!b) return;
    const m = b.getAttribute('data-snap');
    if (m === 'label') { afterClose(() => { openScreen('scr-manual'); $('add-lb').open = true; }); return; }
    if (m === 'know') { afterClose(() => openScreen('scr-manual')); return; }
    afterClose(() => openSnap(m));
  });
  if (SpeechRec) {
    $('pqMicBtn').classList.remove('hidden');
    let rec = null;
    $('pqMicBtn').addEventListener('click', () => {
      if (rec) { rec.stop(); return; }
      rec = new SpeechRec();
      rec.lang = 'zh-TW';
      rec.interimResults = false;
      rec.onresult = (ev) => {
        const said = Array.from(ev.results).map(r => r[0].transcript).join('');
        $('photoQuickName').value = ($('photoQuickName').value ? $('photoQuickName').value + '、' : '') + said;
      };
      rec.onend = () => { rec = null; $('pqMicBtn').textContent = '🎤 按一下開始說話'; };
      rec.onerror = () => { rec = null; $('pqMicBtn').textContent = '🎤 按一下開始說話'; };
      $('pqMicBtn').textContent = '⏹ 說完了，按這裡';
      rec.start();
    });
  }
  // 這一筆怎麼算
  $('pcAiBtn').addEventListener('click', async () => {
    const hit = calcEntry();
    if (!hit) return;
    const photo = hit.it.hasPhoto ? await getPhoto(hit.it.id) : null;
    const text = AUTO_NAME.test(hit.it.name) ? '' : hit.it.name;
    goFromCalc(() => { openScreen('scr-ai'); startAiFor({ date: hit.date, id: hit.it.id }, photo, text); });
  });
  $('pcHandBtn').addEventListener('click', startHand);
  $('pcBackBtn').addEventListener('click', () => showHand(false));
  $('pcHandSave').addEventListener('click', () => {
    const hit = calcEntry();
    if (!hit) return;
    const lk = pqLookup();
    const est = estimateLookup(lk);
    if (!est) { showError('請選「多大」和「是哪一類」，才能粗估'); return; }
    const { it } = hit;
    Object.assign(it, { kcal: est.kcal, p: est.p, c: est.c, f: est.f, ex: cleanEx(est.ex), lookup: lk, multiplier: 1, pending: true, updatedAt: now() });
    if (AUTO_NAME.test(it.name)) it.name = '待查・' + lookupCat(lk.cat).label;
    persist();
    renderAll();
    closeScreen();
    showToast('已粗估約 ' + est.kcal + ' 大卡，還是標成「待查」，之後可以再修正');
  });
  $('pcEstBtn').addEventListener('click', () => {
    estTarget = calcTarget;
    goFromCalc(({ it }) => {
      estCounts = {};
      openScreen('scr-est');
      $('estName').value = AUTO_NAME.test(it.name) ? '' : it.name;
    });
  });
  $('pcKnowBtn').addEventListener('click', () => goFromCalc(({ it }) => openEditModal(it.id)));
  $('pcLaterBtn').addEventListener('click', () => {
    closeScreen();
    showToast('留在待查清單了，之後可以一次給 AI 或營養師補');
  });
  $('lookupList').addEventListener('click', (e) => {
    const b = e.target.closest('[data-lookup-edit]');
    if (!b) return;
    const [date, id] = b.getAttribute('data-lookup-edit').split('|');
    openPendCalc(date, id);
  });
  $('lookupExportBtn').addEventListener('click', async () => {
    const files = await lookupFiles();
    // 手機：用分享（可以直接傳到 LINE、Email、ChatGPT）；電腦：一個一個下載
    try {
      if (navigator.canShare && navigator.canShare({ files })) {
        await navigator.share({ files, title: '待查表' });
        return;
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }
    for (const f of files) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(f);
      a.download = f.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      await new Promise(r => setTimeout(r, 300));   // 連續下載太快，瀏覽器會擋
    }
    showToast('已下載待查表和 ' + (files.length - 1) + ' 張照片');
  });
  $('lookupPromptBtn').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(AI_LOOKUP_PROMPT); showToast('已複製，貼給 AI 時連同表格和照片一起傳'); }
    catch (e) { $('lookupPaste').value = AI_LOOKUP_PROMPT; showError('無法自動複製，說明放在下面的框框裡，請自己複製'); }
  });
  $('lookupFileBtn').addEventListener('click', () => $('lookupFileInput').click());
  $('lookupFileInput').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const buf = await file.arrayBuffer();
    let text = new TextDecoder('utf-8').decode(buf);
    // Excel 另存的 CSV 可能是 Big5
    if (text.includes('�')) { try { text = new TextDecoder('big5').decode(buf); } catch (err) { /* 不支援就用原本的 */ } }
    $('lookupPaste').value = text;
    importLookup();
  });
  $('lookupImportBtn').addEventListener('click', importLookup);
  $('mealLogContainer').addEventListener('click', (e) => {
    const b = e.target.closest('[data-copy-from]');
    if (b) copyMeal(b.getAttribute('data-copy-from'));
  });
  $('estButtonsGrid').innerHTML = EST_PARTS.map(p =>
    `<button type="button" data-est="${p.id}" class="est-part-btn p-3 rounded-2xl border border-stone-200 hover:border-emerald-500 active:bg-emerald-100 bg-white text-left transition min-h-[76px]">
    <div class="text-base font-bold text-stone-900">${p.title}</div>
    <div class="text-sm text-stone-500 leading-snug">${p.sub}</div>
    <div class="text-sm text-emerald-700 font-bold">+${p.kcal} kcal</div>
  </button>`).join('');
  $('estButtonsGrid').addEventListener('click', (e) => {
    const btn = e.target.closest('.est-part-btn');
    if (!btn) return;
    const id = btn.getAttribute('data-est');
    estCounts[id] = (estCounts[id] || 0) + 1;
    renderEst();
  });
  $('estPicked').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-est-remove]');
    if (!btn) return;
    const id = btn.getAttribute('data-est-remove');
    estCounts[id] = Math.max(0, (estCounts[id] || 0) - 1);
    if (!estCounts[id]) delete estCounts[id];
    renderEst();
  });
  $('resetEstPartsBtn').addEventListener('click', () => { estCounts = {}; renderEst(); });
  $('extGoogleSearchBtn').addEventListener('click', () => {
    const q = $('extSearchInput').value.trim() || '台灣外食';
    window.open('https://www.google.com/search?q=' + encodeURIComponent(q + ' 熱量 大卡'), '_blank', 'noopener,noreferrer');
  });
  $('applyEstimateBtn').addEventListener('click', async () => {
    const t = estTotals();
    if (!t.kcal) { showError('請先按上面的份量按鈕'); return; }
    let name = $('estName').value.trim();
    if (!name) {
      const names = EST_PARTS.filter(p => estCounts[p.id]).map(p => p.title.replace(/^\S+\s/, '') + (estCounts[p.id] > 1 ? '×' + estCounts[p.id] : ''));
      name = '自選組合（' + names.slice(0, 3).join('、') + (names.length > 3 ? '…' : '') + '）';
    }
    const hit = estTarget && findEntry(estTarget.id);
    estTarget = null;
    if (hit) {
      Object.assign(hit.it, { name: $('estName').value.trim() ? name : AUTO_NAME.test(hit.it.name) ? name : hit.it.name,
        kcal: t.kcal, p: t.p, c: t.c, f: t.f, ex: t.ex, multiplier: 1, pending: false, updatedAt: now() });
      delete hit.it.lookup;
      persist();
      renderAll();
      showToast('已更新「' + hit.it.name + '」' + t.kcal + ' 大卡');
    } else await addEntry({ name, nutr: t, meal: ui.meal });
    estCounts = {};
    $('estName').value = '';
    renderEst();
    closeScreen();
  });
}

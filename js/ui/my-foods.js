// 我的食物分頁、我的食物新增／修改／刪除、食物資料庫
// （從 js/app.js 拆出來；app.js 只負責依序啟動）
import { EX_KEYS, EX_META } from '../nutrition.js';
import { searchMine, sortByUse, servingText, servingKcal, formFromCustomFood, customFoodFromForm } from '../myfoods.js';
import { looseMine, packsWithMine, myFoodsFile, packFields, withShared, pickShared, searchPacks, groupHits, libraryShops, packFromFile, isMyFoodsFile, packRows, packFileWithMine, planMyFoodsImport } from '../packs.js';
import { toCsv } from '../lookup.js';
import { normalizeBarcode, findByBarcode } from '../barcode.js';
import { searchCombos, sortCombos } from '../combos.js';
import { brandsOf } from '../eatout.js';
import { canSendFeedback } from '../invite.js';
import { INVITE_URL } from '../config.js';
import { $, esc, now, openConfirm, persist, showError, showToast, state, todayStr, tombstone, touch, uid } from './core.js';
import { closeScreen, openScreen, screenStack } from './screens.js';
import { renderAll } from './today.js';
import { afterClose, comboRowHTML, combos, openGrams, renderEatoutPlan, renderFoodResults } from './food-pick.js';
import { setBox } from './ai-scan.js';
import { downloadBlob } from './report-page.js';
import { fmtTime } from './cloud-sync.js';
import { openInviteJoin } from './beta.js';
import { checkSharedPacks, libraryCount } from './library.js';
/* ---------------- Render：我的食物（下方分頁，管理用） ---------------- */
// 選取模式（mfSelected 不是 null）：點一下勾選，可以移到資料庫、分享選的
export let mfSelected = null;
export function renderMyFoods() {
  const q = $('myFoodSearch').value.trim();
  const all = myLoose();
  const list = q ? searchMine(all, q) : sortByUse(all, state.logs);
  const sel = mfSelected;
  $('myFoodSelectBtn').classList.toggle('hidden', Boolean(sel) || !all.length);
  $('myFoodSelectBar').classList.toggle('hidden', !sel);
  if (sel) $('myFoodSelectText').textContent = sel.size ? '已選 ' + sel.size + ' 樣' : '點食物勾選';
  const row = (f) => sel ? `<button type="button" data-mf-sel="${esc(f.id)}" class="pick-row${sel.has(f.id) ? ' pick-done' : ''}" aria-pressed="${sel.has(f.id)}">
      <span class="text-2xl shrink-0">${sel.has(f.id) ? '☑️' : '⬜'}</span>
      <span class="min-w-0 flex-1 text-left"><span class="block text-lg font-semibold text-stone-900 leading-snug break-words">${esc(f.name)}</span>
      <span class="block text-base text-emerald-700 font-bold tabular-nums">一份 ${esc(servingText(f))}　${servingKcal(f)} kcal</span></span></button>`
    : myFoodRowHTML(f, 'edit');
  $('myFoodList').innerHTML = list.length ? list.map(row).join('')
    : all.length ? `<p class="text-base text-stone-500 py-2">找不到「${esc(q)}」</p>`
      : '<p class="rounded-2xl bg-stone-50 text-stone-600 p-4 text-base leading-relaxed">還沒有我的食物。按上面的「＋ 新增我的食物」，照包裝上的營養標示填一次就好；「自己輸入」時也可以勾「也存到我的食物」。</p>';
}
/* ---------------- 我的食物（customFoods）：新增／修改／刪除 ---------------- */
// 取代原本的「常吃的」。記的時候和查食物同一套流程：選食物 → 填幾克（或幾份）→ 加入這一餐 → 記到午餐
export function customFoods() {
  if (!Array.isArray(state.customFoods)) state.customFoods = [];
  return state.customFoods;
}
export function isMine(food) { return Boolean(food && customFoods().includes(food)); }
// 我的食物清單要列的：歸到資料庫的（packId）在資料庫裡找，不放這裡，清單才不會越來越長
export function myLoose() { return looseMine(customFoods(), allPacks()); }
// 畫面用的資料庫：原本匯入的＋自己加、改過的（js/packs.js 的 packsWithMine）
export function packsView() { return packsWithMine(allPacks(), customFoods()); }
export function myFoodRowHTML(f, action) {
  const attr = action === 'edit' ? `data-mf-edit="${esc(f.id)}"` : `data-cf-id="${esc(f.id)}"`;
  const row = `<button type="button" ${attr} class="pick-row${action === 'edit' ? '' : ' min-w-0 flex-1'}">
    <span class="min-w-0 flex-1 text-left"><span class="block text-lg font-semibold text-stone-900 leading-snug break-words">${action === 'edit' ? '' : '<span class="mr-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-sm font-bold align-middle">我的</span>'}${esc(f.name)}</span>
    <span class="block text-base text-emerald-700 font-bold tabular-nums">一份 ${esc(servingText(f))}　${servingKcal(f)} kcal</span></span>
    <span class="pick-add">${action === 'edit' ? '修改' : '選擇 ›'}</span>
  </button>`;
  // 選食物的地方也能直接修改（名字、數字錯了不用再去找下方分頁）
  return action === 'edit' ? row : `<div class="flex gap-2 items-stretch">${row}<button type="button" data-mf-edit="${esc(f.id)}" class="mine-edit" aria-label="修改${esc(f.name)}">✏️<span>修改</span></button></div>`;
}
// 查食物頁上方：我的食物（「⭐ 我的食物」打開時沒打字就列全部，最常記的在前）
export let foodMode = 'all';
export function renderFoodMine(q) {
  const all = myLoose();
  const list = q ? searchMine(all, q) : foodMode === 'mine' ? sortByUse(all, state.logs) : [];
  const add = '<button type="button" data-mf-new class="btn-secondary w-full">＋ 新增我的食物</button>';
  let html = '';
  const cbs = q ? searchCombos(combos(), q) : foodMode === 'mine' ? sortCombos(combos(), state.logs) : [];
  if (cbs.length) html += '<div class="sec-title px-1">🍱 我的套餐</div>' + cbs.map(c => comboRowHTML(c, 'pick')).join('');
  if (list.length) html += '<div class="sec-title px-1">⭐ 我的食物</div>' + list.map(f => myFoodRowHTML(f, 'pick')).join('');
  if (!q && foodMode === 'mine') {
    html += all.length ? add : `<div class="rounded-2xl bg-stone-50 p-4 space-y-3 text-base text-stone-600 leading-relaxed">
      <p>還沒有我的食物。常吃的東西照包裝上的營養標示存一次，之後點一下、填吃了多少就記好。</p>${add}
      <p class="text-sm">也可以直接在上面打字，查衛福部的食品資料庫。</p></div>`;
  }
  $('foodMine').innerHTML = html;
}
export const selectedFoods = () => customFoods().filter(f => mfSelected && mfSelected.has(f.id));
export const MF_FIELDS = ['name', 'servingG', 'servingLabel', 'kcal', 'p', 'f', 'c', 'sugar', 'na', 'fiber'];
export let mfEditing = null;
export let mfThenRecord = false;
   // 從掃條碼來的：存好直接進「吃了多少」
export let mfSource = null;
        // 新增時記的來源（'off'＝Open Food Facts）
export let mfPack = null;
          // 存到資料庫：{ packId, brand, replaces }（replaces＝改資料庫原本的哪一樣）
// prefill：掃條碼查到的表單（Open Food Facts 的數字，或只有條碼）
// pack：新增到資料庫、或改資料庫原本的一樣（{ packId, brand, replaces, from＝原本那一樣 }）
export function openMyFood(food, name = '', prefill = null, pack = null) {
  mfEditing = food ? food.id : null;
  mfThenRecord = Boolean(prefill);
  mfSource = (prefill && prefill.source) || null;
  const inPack = food && food.packId && allPacks().find(p => p.id === food.packId);
  mfPack = inPack ? { packId: food.packId, brand: food.brand || '', replaces: food.replaces || null } : pack;
  const form = food ? formFromCustomFood(food) : pack && pack.from ? formFromCustomFood(pack.from) : prefill ? { ...prefill } : { name, ex: {} };
  MF_FIELDS.forEach(k => { $('mf-' + k).value = form[k] == null ? '' : form[k]; });
  EX_KEYS.forEach(k => { $('mf-ex-' + k).value = form.ex && form.ex[k] ? form.ex[k] : ''; });
  const barcode = (food && food.barcode) || (prefill && prefill.barcode) || '';
  $('mf-barcode').value = barcode;
  $('mf-more').open = Boolean((food || prefill) && (form.sugar !== '' || form.na !== '' || form.fiber !== '' || Object.keys(form.ex || {}).length || barcode));
  const pk = mfPack && allPacks().find(p => p.id === mfPack.packId);
  $('mf-packBox').classList.toggle('hidden', !pk);
  $('mf-unpack').classList.toggle('hidden', !(food && pk));
  if (pk) {
    $('mf-brand').value = mfPack.brand || '';
    $('mf-brandList').innerHTML = brandsOf(packsView().filter(p => p.id === pk.id)).map(b => `<option value="${esc(b.brand)}"></option>`).join('');
    $('mf-packText').textContent = mfPack.replaces ? '這是「' + pk.name + '」原本的一樣。存了之後，查到的會是你改過的數字（原本的藏起來；刪掉你改的就恢復）。' : '存在「' + pk.name + '」資料庫裡：查食物、外食怎麼點都找得到，不會讓我的食物清單變長。';
  }
  $('myFoodTitle').textContent = pk ? (food || mfPack.replaces ? '🏪 修改資料庫的食物' : '🏪 新增到「' + pk.name + '」') : food ? '⭐ 修改我的食物' : '⭐ 新增我的食物';
  $('mf-delete').classList.toggle('hidden', !food);
  $('mf-contrib').classList.toggle('hidden', !(food && !food.replaces && INVITE_URL && canSendFeedback(state.meta.invite)));
  const sent = food && state.meta.contribs && state.meta.contribs[food.id];
  $('mf-contrib').textContent = sent ? '📮 已推薦過（' + fmtTime(sent) + '），再推薦一次' : '📮 推薦給外食圖書館（讓大家都查得到）';
  $('mf-delete').textContent = food && food.replaces && pk ? '不要我改的，恢復原本的' : '刪除這樣食物';
  setBox('mf-note', prefill ? 'info' : null, prefill ? (prefill.source === 'off' ? '數字來自 Open Food Facts（大家一起建的國際資料庫），請對照包裝上的營養標示，不對就改掉再存。' : '照包裝上的營養標示填，存好之後下次掃這個條碼就找得到。') : '');
  openScreen('scr-myfood');
}
export function afterMyFoodChange() {
  persist();
  renderAll();
  if (screenStack.includes('scr-food')) renderFoodResults();
  if (screenStack.includes('scr-pack')) renderPackScreen();
  if (screenStack.includes('scr-eatout') && !$('eoPlan').classList.contains('hidden')) renderEatoutPlan();
}
/* ---------------- 食物資料庫（foodPacks） ---------------- */
// 使用者／營養師用整理工具（tools/foodpack.html）做的資料庫檔，匯入後同步到自己的其他裝置。格式見 js/packs.js
export function foodPacks() {
  if (!Array.isArray(state.foodPacks)) state.foodPacks = [];
  return state.foodPacks;
}
// 共用資料庫（管理者發佈、自動更新）：存在這台的 IndexedDB（js/db.js 的 sharedDB），不同步；meta.shared 記著哪幾份、哪一版
export let sharedPacks = [];
// 讀資料庫一律用這個（自己匯入的＋共用的）；要改、要同步的才用 foodPacks()
export function allPacks() { return withShared(sharedPacks, foodPacks()); }
// 查食物、外食小幫手用：外食圖書館只列勾選的店（找記錄來源、套餐、條碼還是用全部的）
export const libraryOff = () => (state.libraryOff && Array.isArray(state.libraryOff.brands) ? state.libraryOff.brands : []);
export function pickedPacks() { return packsWithMine(withShared(pickShared(sharedPacks, libraryOff()), foodPacks()), customFoods()); }
// 交給畫面的資料庫食物 → 它在哪個資料庫（記錄要記 src／srcName）。同步會換掉物件，所以每次查到時重新登記
export const foodPack = new WeakMap();
// 查食物上方：只查某一個（全部／我的／衛福部／各資料庫）。沒有資料庫時不顯示，和以前一樣
export let foodFilter = '';
export function renderFoodFilter() {
  const packs = allPacks();
  const box = $('foodFilter');
  if (!packs.length) { box.innerHTML = ''; foodFilter = ''; return; }
  if (foodFilter && !['mine', 'tfda'].includes(foodFilter) && !packs.some(p => p.id === foodFilter)) foodFilter = '';
  const chips = [['', '全部'], ['mine', '我的'], ...packs.map(p => [p.id, p.name]), ['tfda', '衛福部']];
  box.innerHTML = chips.map(([k, l]) => `<button type="button" data-food-filter="${esc(k)}" class="toggle-btn chip-lg ${foodFilter === k ? 'is-active' : ''}">${esc(l)}</button>`).join('');
}
export const kcalRange = (foods) => {
  const ks = foods.map(servingKcal);
  const lo = Math.min(...ks), hi = Math.max(...ks);
  return lo === hi ? lo + ' kcal' : lo + '～' + hi + ' kcal';
};
export let packGroups = [];
export function renderFoodPacks(q) {
  const box = $('foodPacks');
  const packs = pickedPacks();
  const only = packs.find(p => p.id === foodFilter);
  if (!q || !packs.length || !(foodFilter === '' || only)) { box.innerHTML = ''; packGroups = []; return; }
  const hits = searchPacks(packs, q, { packId: only ? only.id : null });
  hits.forEach(h => foodPack.set(h.food, h.pack));
  packGroups = groupHits(hits).slice(0, 30);
  if (!packGroups.length) { box.innerHTML = ''; return; }
  const title = only ? only.name : packs.length === 1 ? packs[0].name : '食物資料庫';
  box.innerHTML = '<div class="sec-title px-1 pt-2">🏪 ' + esc(title) + '</div>' + packGroups.map((g, i) => {
    const foods = g.hits.map(h => h.food);
    if (foods.length === 1) {
      const f = foods[0];
      return `<button type="button" data-pack-group="${i}" class="pick-row">
        <span class="min-w-0 flex-1 text-left"><span class="block text-lg font-semibold text-stone-900 leading-snug break-words">${esc(f.name)}</span>
        ${f.brand ? `<span class="block text-sm text-stone-500 break-words">${esc(f.brand)}</span>` : ''}
        <span class="block text-base text-emerald-700 font-bold tabular-nums">一份 ${esc(servingText(f))}　${servingKcal(f)} kcal</span></span>
        <span class="pick-add">選擇 ›</span></button>`;
    }
    const brands = g.brands.filter(Boolean);
    const sub = brands.length > 1 ? brands.length + ' 家：' + brands.slice(0, 3).join('、') + (brands.length > 3 ? '…' : '')
      : (brands[0] ? brands[0] + '・' : '') + foods.length + ' 種';
    return `<button type="button" data-pack-group="${i}" class="pick-row">
      <span class="min-w-0 flex-1 text-left"><span class="block text-lg font-semibold text-stone-900 leading-snug break-words">${esc(g.base)}</span>
      <span class="block text-sm text-stone-500 break-words">${esc(sub)}</span>
      <span class="block text-base text-emerald-700 font-bold tabular-nums">${kcalRange(foods)}</span></span>
      <span class="pick-add">選擇 ›</span></button>`;
  }).join('');
}
// 同一個品項好幾家、好幾種（大杯／甜度）：另一頁依店家分開列，選一個再填幾份
export let pickGroup = null;
// 我的食物分頁：資料庫清單、匯入、刪除
export const minePacked = (packId) => customFoods().filter(f => f.packId === packId);
export function libraryJoinCard() {
  if (!INVITE_URL || sharedPacks.length) return '';
  const member = canSendFeedback(state.meta.invite);
  return `<div class="bg-emerald-50 rounded-xl p-3 space-y-2">
    <span class="block text-lg font-semibold text-stone-900">🌐 外食圖書館（大家共用、自動更新）</span>
    <span class="block text-base text-stone-700 leading-relaxed">${member ? '連上網路後會自動下載。等不及可以按下面的按鈕。' : '這台是公測之前就在用的，還沒有邀請碼。輸入邀請碼就能下載。'}</span>
    <button type="button" ${member ? 'data-library-now' : 'data-invite-join'} class="btn-primary w-full">${member ? '現在下載' : '我有邀請碼'}</button></div>`;
}
export function renderPackList() {
  const packs = allPacks();
  if (!packs.length && libraryJoinCard()) { $('packList').innerHTML = libraryJoinCard(); return; }
  $('packList').innerHTML = libraryJoinCard() + (packs.length ? packs.map(p => {
    const mine = minePacked(p.id);
    const fixed = mine.filter(f => f.replaces).length;
    const info = [p.shared ? '共用・會自動更新' : p.org, p.edition, (p.foods || []).length + ' 樣', mine.length - fixed ? '我加了 ' + (mine.length - fixed) + ' 樣' : '', fixed ? '改過 ' + fixed + ' 樣' : ''].filter(Boolean).join('・');
    if (p.shared) {
      return `<div class="bg-emerald-50 rounded-xl p-3">
        <span class="block text-lg font-semibold text-stone-900 leading-snug break-words">🌐 ${esc(p.name)}</span>
        <span class="block text-sm text-stone-600 break-words">${esc(info)}</span>
        ${libraryShops([p]).length ? `<button type="button" data-screen="scr-library" class="btn-primary w-full mt-2">📚 選我會去的店（${esc(libraryCount())}）</button>` : ''}
        <button type="button" data-pack-open="${esc(p.id)}" class="btn-secondary w-full mt-2">打開：找、新增、修改</button></div>`;
    }
    return `<div class="flex items-center gap-2 bg-stone-50 rounded-xl p-3">
      <span class="min-w-0 flex-1"><span class="block text-lg font-semibold text-stone-900 leading-snug break-words">${esc(p.name)}</span>
      <span class="block text-sm text-stone-500 break-words">${esc(info)}</span>
      <button type="button" data-pack-open="${esc(p.id)}" class="btn-secondary w-full mt-2">打開：找、新增、修改</button></span>
      <span class="shrink-0 flex flex-col gap-1"><button type="button" data-pack-share="${esc(p.id)}" class="chip-btn chip-lg">分享</button>
      <button type="button" data-pack-del="${esc(p.id)}" class="chip-btn chip-lg">刪除</button></span></div>`;
  }).join('')
    : '<p class="rounded-2xl bg-stone-50 text-stone-600 p-4 text-base leading-relaxed">還沒有。用「整理工具」把試算表（例如連鎖店外食營養表）做成資料庫檔，再按「匯入」。</p>');
}
export function afterPackChange() {
  persist();
  renderAll();
  if (screenStack.includes('scr-food')) renderFoodResults();
}
export function importPack(data) {
  const { pack, error } = packFromFile(data, { now: now() });
  if (error) { showError(error); return; }
  const list = foodPacks();
  const old = list.find(p => p.id === pack.id);
  const add = () => {
    delete state.tomb['foodPacks:' + pack.id];
    if (old) list[list.indexOf(old)] = pack; else list.push(pack);
    afterPackChange();
    showToast((old ? '已換成新版：' : '已加入：') + pack.name + '（' + pack.foods.length + ' 樣）');
  };
  const info = [pack.org, pack.edition].filter(Boolean).join('・');
  if (old) {
    openConfirm('已經有「' + old.name + '」', '目前的：' + [old.edition, (old.foods || []).length + ' 樣'].filter(Boolean).join('・') + '；新的：' + [pack.edition, pack.foods.length + ' 樣'].filter(Boolean).join('・') + '。換成新版後，已經記的飲食記錄不會改變。', add, '換成新版', null, '保留舊版');
  } else {
    openConfirm('加入食物資料庫', '「' + pack.name + '」' + (info ? '（' + info + '）' : '') + '，共 ' + pack.foods.length + ' 樣。加入後在「查食物」找得到，也會同步到你的其他裝置。', add, '加入');
  }
}
// 分享檔案：手機可以直接傳 LINE（分享選單），不行就下載
export async function shareFile(fileName, content, mime, downloadedMsg) {
  const file = new File([content], fileName, { type: mime });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: fileName }); return; }
  } catch (err) {
    if (err && err.name === 'AbortError') return;
  }
  downloadBlob(fileName, content, mime);
  showToast(downloadedMsg);
}
export const fileSafe = (s) => String(s).replace(/[\\/:*?"<>|\s]+/g, '_');
// 別人分享的我的食物：新的先問要不要加；同名但數字不同的再問一次要不要換（預設留自己的）
export function importMyFoods(data) {
  // 只和我的食物清單比：資料庫裡自己加的同名食物不要被蓋掉（會掉了 packId）
  const plan = planMyFoodsImport(myLoose(), data.foods, { makeId: uid, now: now() });
  const names = (list) => list.slice(0, 5).map(f => '「' + f.name + '」').join('') + (list.length > 5 ? '等' : '');
  if (!plan.add.length && !plan.update.length) { showToast(plan.same ? '這些食物你都有了（' + plan.same + ' 樣）' : '檔案裡沒有可以加的食物'); return; }
  const askUpdate = () => {
    if (!plan.update.length) return;
    const olds = plan.update.map(u => u.old);
    openConfirm('有 ' + olds.length + ' 樣和你的同名', names(olds) + '的數字和你存的不一樣。要換成檔案裡的數字嗎？已經記的飲食記錄不會改變。', () => {
      const list = customFoods();
      plan.update.forEach(({ old, food }) => { const i = list.indexOf(old); if (i >= 0) list[i] = food; });
      afterMyFoodChange();
      showToast('已更新 ' + plan.update.length + ' 樣');
    }, '換成檔案裡的', null, '保留我的');
  };
  if (!plan.add.length) { askUpdate(); return; }
  openConfirm('加入我的食物', '共 ' + plan.add.length + ' 樣新的：' + names(plan.add) + '。' + (plan.same ? '另外 ' + plan.same + ' 樣你已經有了。' : ''), () => {
    customFoods().push(...plan.add);
    afterMyFoodChange();
    showToast('已加入 ' + plan.add.length + ' 樣到我的食物');
    askUpdate();
  }, '加入');
}
// 資料庫的內容：搜尋、新增到這個資料庫、修改（自己加的直接改；原本的改成自己的版本）
export let packOpenId = null;
export function renderPackScreen() {
  const view = packsView().find(p => p.id === packOpenId);
  if (!view) { $('packFoods').innerHTML = ''; return; }
  const mine = minePacked(view.id);
  const fixed = mine.filter(f => f.replaces).length;
  $('packTitle').textContent = '📚 ' + view.name;
  $('packInfo').textContent = '共 ' + view.foods.length + ' 樣' + (mine.length - fixed ? '，你加了 ' + (mine.length - fixed) + ' 樣' : '') + (fixed ? '，改過 ' + fixed + ' 樣' : '') + '。數字不對可以點那一樣修改。';
  const q = $('packSearch').value.trim();
  let list;
  if (q) {
    const hits = searchPacks([view], q, { limit: 60 }).map(h => h.food);
    // 打店名：列這家全部
    const byBrand = view.foods.filter(f => f.brand && f.brand.includes(q));
    list = [...new Set([...byBrand, ...hits])].slice(0, 80);
  } else list = [...view.foods.filter(f => f.packId), ...view.foods.filter(f => !f.packId).slice(0, 30)];
  const tag = (f) => f.replaces ? '<span class="ml-1 px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 text-sm font-bold align-middle">改過</span>'
    : f.packId ? '<span class="ml-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-sm font-bold align-middle">我加的</span>' : '';
  $('packFoods').innerHTML = (list.length ? list.map(f => `<button type="button" data-pf="${esc(f.id)}" class="pick-row">
      <span class="min-w-0 flex-1 text-left"><span class="block text-lg font-semibold text-stone-900 leading-snug break-words">${esc(f.name)}${tag(f)}</span>
      ${f.brand ? `<span class="block text-sm text-stone-500 break-words">${esc(f.brand)}</span>` : ''}
      <span class="block text-base text-emerald-700 font-bold tabular-nums">一份 ${esc(servingText(f))}　${servingKcal(f)} kcal</span></span>
      <span class="pick-add">修改</span></button>`).join('') : `<p class="text-base text-stone-500 py-2">找不到「${esc(q)}」，可以按上面的「＋ 新增到這個資料庫」。</p>`)
    + (!q && view.foods.length > list.length ? '<p class="text-base text-stone-500 py-2">只列前面幾樣，打字找其他的。</p>' : '');
}
// 我的食物 → 移到資料庫（packId＋店家；同一個物件，id 不變：記錄、套餐都不受影響）
export let moveTarget = null;
export function renderMove() {
  const packs = allPacks();
  const n = selectedFoods().length;
  $('moveWhat').textContent = '要移的：' + selectedFoods().slice(0, 5).map(f => '「' + f.name + '」').join('') + (n > 5 ? '等 ' + n + ' 樣' : '');
  if (!moveTarget) moveTarget = packs.length ? packs[0].id : 'new';
  $('movePacks').innerHTML = [...packs.map(p => [p.id, p.name]), ['new', '＋ 新建一個資料庫']].map(([id, name]) =>
    `<button type="button" data-move-to="${esc(id)}" class="pick-row${moveTarget === id ? ' pick-done' : ''}" aria-pressed="${moveTarget === id}">
      <span class="text-2xl shrink-0">${moveTarget === id ? '🔘' : '⚪'}</span>
      <span class="min-w-0 flex-1 text-left text-lg font-semibold text-stone-900 break-words">${esc(name)}</span></button>`).join('');
  $('moveNewBox').classList.toggle('hidden', moveTarget !== 'new');
  const view = packsView().find(p => p.id === moveTarget);
  $('moveBrandList').innerHTML = view ? brandsOf([view]).map(b => `<option value="${esc(b.brand)}"></option>`).join('') : '';
  setBox('moveNote', null, '');
}

// 別的檔案要改這些變數時用（ES module 只能在宣告的檔案裡重新指定）
export function setFoodMode(v) { foodMode = v; return v; }
export function setFoodFilter(v) { foodFilter = v; return v; }
export function setMoveTarget(v) { moveTarget = v; return v; }
export function setSharedPacks(v) { sharedPacks = v; return v; }

// 綁定事件、填入固定的畫面內容（app.js 啟動時依序呼叫）
export function setup() {
  document.addEventListener('click', (e) => {
    const open = e.target.closest('[data-food-open]');
    if (open) { foodMode = open.getAttribute('data-food-open'); openScreen('scr-food'); return; }
    const pick = e.target.closest('[data-cf-id]');
    if (pick) { const f = customFoods().find(x => x.id === pick.getAttribute('data-cf-id')); if (f) openGrams(f); return; }
    const edit = e.target.closest('[data-mf-edit]');
    if (edit) { const f = customFoods().find(x => x.id === edit.getAttribute('data-mf-edit')); if (f) openMyFood(f); return; }
    if (e.target.closest('[data-mf-new]')) openMyFood(null, $('foodSearch').value.trim() && screenStack.includes('scr-food') ? $('foodSearch').value.trim() : '');
  });
  $('myFoodAddBtn').addEventListener('click', () => openMyFood(null));
  $('myFoodSelectBtn').addEventListener('click', () => { mfSelected = new Set(); renderMyFoods(); });
  $('myFoodSelectDone').addEventListener('click', () => { mfSelected = null; renderMyFoods(); });
  $('myFoodList').addEventListener('click', (e) => {
    const b = e.target.closest('[data-mf-sel]');
    if (!b || !mfSelected) return;
    const id = b.getAttribute('data-mf-sel');
    if (mfSelected.has(id)) mfSelected.delete(id); else mfSelected.add(id);
    renderMyFoods();
  });
  $('myFoodShareSelBtn').addEventListener('click', () => {
    const foods = selectedFoods();
    if (!foods.length) { showToast('先點食物勾選'); return; }
    shareFile('我的食物_' + todayStr() + '.json', JSON.stringify(myFoodsFile(foods)), 'application/json',
      '已下載。對方在「我的食物 → 匯入別人分享的食物」選這個檔案');
  });
  $('myFoodMoveBtn').addEventListener('click', () => {
    if (!selectedFoods().length) { showToast('先點食物勾選'); return; }
    openScreen('scr-move');
  });
  $('myFoodSearch').addEventListener('input', renderMyFoods);
  $('mf-ex').innerHTML = EX_KEYS.map(k => `<label class="block"><span class="block text-sm text-stone-600 mb-1">${EX_META[k].emoji} ${EX_META[k].short}（份）</span><input id="mf-ex-${k}" type="number" inputmode="decimal" min="0" step="any" class="field tabular-nums text-center" /></label>`).join('');
  $('mf-save').addEventListener('click', () => {
    const form = { ex: {} };
    MF_FIELDS.forEach(k => { form[k] = $('mf-' + k).value.trim(); });
    EX_KEYS.forEach(k => { form.ex[k] = $('mf-ex-' + k).value; });
    const old = mfEditing ? customFoods().find(f => f.id === mfEditing) : null;
    // 以後才有的欄位（別名、來源…）保留
    ['aliases', 'category', 'source', 'note'].forEach(k => { if (old && old[k] != null) form[k] = old[k]; });
    const bcRaw = $('mf-barcode').value.trim();
    form.barcode = normalizeBarcode(bcRaw);
    if (bcRaw && !form.barcode) { setBox('mf-note', 'err', '條碼是 8～14 位數字，請再確認一次'); return; }
    const bcOwner = form.barcode && customFoods().find(f => f !== old && f.barcode && findByBarcode(form.barcode, { mine: [f] }));
    if (bcOwner) { setBox('mf-note', 'err', '「' + bcOwner.name + '」已經用這個條碼了'); return; }
    if (!old && mfSource) form.source = mfSource;
    const { food, error } = customFoodFromForm(form, { id: old ? old.id : uid('cf'), now: now() });
    if (error) { setBox('mf-note', 'err', error); return; }
    if (mfPack) Object.assign(food, packFields(food, { packId: mfPack.packId, brand: $('mf-brand').value }), mfPack.replaces ? { replaces: mfPack.replaces } : {});
    // 同名：我的食物裡不能重複；資料庫裡同一家店不能重複（不同店可以都有「鍋貼」）
    const sameName = (f) => f !== old && f.name === food.name && (mfPack ? f.packId === food.packId && (f.brand || '') === (food.brand || '') : !myLoose().every(x => x !== f));
    if (customFoods().some(sameName)) { setBox('mf-note', 'err', '已經有「' + food.name + '」了，請換個名稱' + (mfPack ? '' : '（例如加上店名）')); return; }
    const list = customFoods();
    if (old) list[list.indexOf(old)] = food; else list.unshift(food);
    const pkName = mfPack && (allPacks().find(p => p.id === mfPack.packId) || {}).name;
    afterMyFoodChange();
    if (mfThenRecord && !old) afterClose(() => openGrams(food)); else closeScreen();
    showToast((old ? '已更新' : pkName ? '已存到「' + pkName + '」：' : '已存到我的食物：') + '「' + food.name + '」');
  });
  $('mf-delete').addEventListener('click', () => {
    const list = customFoods();
    const food = list.find(f => f.id === mfEditing);
    if (!food) return;
    const msg = food.replaces && food.packId ? '會恢復資料庫原本的數字，已經記的飲食記錄不會改變。' : food.packId ? '只會從資料庫拿掉你加的這一樣，已經記的飲食記錄不會改變。' : '只會從我的食物拿掉，已經記的飲食記錄不會改變。';
    openConfirm(food.replaces && food.packId ? '恢復原本的「' + food.name + '」' : '刪除「' + food.name + '」', msg, () => {
      const idx = list.indexOf(food);
      list.splice(idx, 1);
      tombstone('customFoods:' + food.id);
      afterMyFoodChange();
      closeScreen();
      showToast('已刪除「' + food.name + '」', '復原', () => {
        delete state.tomb['customFoods:' + food.id];
        touch(food);
        customFoods().splice(idx, 0, food);
        afterMyFoodChange();
      });
    }, '刪除');
  });
  // 資料庫裡自己加的 → 移回我的食物（改過原本那一樣的：原本的會回來，這一樣變成我的食物）
  $('mf-unpack').addEventListener('click', () => {
    const food = customFoods().find(f => f.id === mfEditing);
    if (!food) return;
    ['packId', 'replaces', 'base', 'variant'].forEach(k => { delete food[k]; });
    touch(food);
    afterMyFoodChange();
    closeScreen();
    showToast('已移回我的食物：「' + food.name + '」');
  });
  $('foodFilter').addEventListener('click', (e) => {
    const b = e.target.closest('[data-food-filter]');
    if (!b) return;
    foodFilter = b.getAttribute('data-food-filter');
    renderFoodResults();
  });
  $('foodPacks').addEventListener('click', (e) => {
    const row = e.target.closest('[data-pack-group]');
    const g = row && packGroups[Number(row.getAttribute('data-pack-group'))];
    if (!g) return;
    if (g.hits.length === 1) { openGrams(g.hits[0].food); return; }
    pickGroup = g;
    $('pickTitle').textContent = g.base;
    const byBrand = new Map();
    g.hits.forEach((h, i) => { const b = h.food.brand || ''; (byBrand.get(b) || byBrand.set(b, []).get(b)).push([h, i]); });
    $('pickList').innerHTML = [...byBrand.entries()].map(([brand, list]) =>
      (byBrand.size > 1 || brand ? `<div class="sec-title px-1 pt-2">${esc(brand || '其他')}</div>` : '') + list.map(([h, i]) => `
      <button type="button" data-pick-hit="${i}" class="pick-row">
        <span class="min-w-0 flex-1 text-left"><span class="block text-lg font-semibold text-stone-900 leading-snug break-words">${esc(h.food.variant || h.food.name)}</span>
        <span class="block text-base text-emerald-700 font-bold tabular-nums">一份 ${esc(servingText(h.food))}　${servingKcal(h.food)} kcal</span></span>
        <span class="pick-add">選擇 ›</span></button>`).join('')).join('');
    openScreen('scr-pick');
  });
  $('pickList').addEventListener('click', (e) => {
    const b = e.target.closest('[data-pick-hit]');
    const h = b && pickGroup && pickGroup.hits[Number(b.getAttribute('data-pick-hit'))];
    if (!h) return;
    // 關掉這一頁再打開克數頁：記好回到查食物頁
    const once = () => { window.removeEventListener('popstate', once); setTimeout(() => openGrams(h.food), 0); };
    window.addEventListener('popstate', once);
    closeScreen();
  });
  $('packList').addEventListener('click', async (e) => {
    if (e.target.closest('[data-invite-join]')) { openInviteJoin(); return; }
    const b = e.target.closest('[data-library-now]');
    if (!b) return;
    b.disabled = true; b.textContent = '下載中…';
    await checkSharedPacks(true);
    if (!sharedPacks.length) { showError('現在下載不到外食圖書館。請確認有網路，稍後再試；一直不行的話，用「設定 → 關於 → 意見回饋」告訴我們。'); renderPackList(); }
  });
  $('packImportBtn').addEventListener('click', () => $('packImportInput').click());
  $('packImportInput').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    let data;
    try { data = JSON.parse(await file.text()); } catch (err) { showError('檔案無法讀取，請選食物檔（.json）'); return; }
    if (isMyFoodsFile(data)) importMyFoods(data); else importPack(data);
  });
  $('myFoodImportBtn').addEventListener('click', () => $('packImportInput').click());
  $('myFoodShareBtn').addEventListener('click', () => {
    const foods = customFoods();
    if (!foods.length) { showToast('還沒有我的食物可以分享'); return; }
    shareFile('我的食物_' + todayStr() + '.json', JSON.stringify(myFoodsFile(foods)), 'application/json',
      '已下載。對方在「我的食物 → 匯入別人分享的食物」選這個檔案');
  });
  $('myFoodCsvBtn').addEventListener('click', () => {
    const foods = customFoods();
    if (!foods.length) { showToast('還沒有我的食物'); return; }
    shareFile('我的食物_' + todayStr() + '.csv', '\ufeff' + toCsv(packRows({ pack: { name: '我的食物' }, foods })), 'text/csv', '已下載表格（CSV）');
  });
  $('packList').addEventListener('click', (e) => {
    const b = e.target.closest('[data-pack-share]');
    const pack = b && foodPacks().find(p => p.id === b.getAttribute('data-pack-share'));
    if (!pack) return;
    // 原本的＋自己加、改過的一起分享
    shareFile(fileSafe('食物資料_' + pack.name + (pack.edition ? '_' + pack.edition : '')) + '.json', JSON.stringify(packFileWithMine(pack, customFoods(), { now: now() })), 'application/json',
      '已下載。對方在「我的食物 → 匯入食物資料庫」選這個檔案');
  });
  $('packList').addEventListener('click', (e) => {
    const b = e.target.closest('[data-pack-del]');
    if (!b) return;
    const list = foodPacks();
    const pack = list.find(p => p.id === b.getAttribute('data-pack-del'));
    if (!pack) return;
    const mine = minePacked(pack.id).filter(f => !f.replaces).length;
    openConfirm('刪除「' + pack.name + '」', '只會刪掉這個資料庫，已經記的飲食記錄不會改變；用到它的套餐會用存套餐時的數字。' + (mine ? '你加的 ' + mine + ' 樣會回到我的食物。' : ''), () => {
      const idx = list.indexOf(pack);
      list.splice(idx, 1);
      tombstone('foodPacks:' + pack.id);
      afterPackChange();
      showToast('已刪除「' + pack.name + '」', '復原', () => {
        delete state.tomb['foodPacks:' + pack.id];
        touch(pack);
        foodPacks().splice(idx, 0, pack);
        afterPackChange();
      });
    }, '刪除');
  });
  $('packList').addEventListener('click', (e) => {
    const b = e.target.closest('[data-pack-open]');
    if (!b) return;
    packOpenId = b.getAttribute('data-pack-open');
    $('packSearch').value = '';
    openScreen('scr-pack');
    renderPackScreen();
  });
  $('packSearch').addEventListener('input', renderPackScreen);
  $('packAddBtn').addEventListener('click', () => {
    const q = $('packSearch').value.trim();
    const view = packsView().find(p => p.id === packOpenId);
    const brand = view && q && view.foods.some(f => f.brand === q) ? q : '';   // 正在看某一家：店家先填好
    openMyFood(null, '', null, { packId: packOpenId, brand });
  });
  $('packFoods').addEventListener('click', (e) => {
    const b = e.target.closest('[data-pf]');
    if (!b) return;
    const view = packsView().find(p => p.id === packOpenId);
    const f = view && view.foods.find(x => x.id === b.getAttribute('data-pf'));
    if (!f) return;
    if (isMine(f)) openMyFood(f);
    else openMyFood(null, '', null, { packId: packOpenId, brand: f.brand || '', replaces: f.id, from: f });
  });
  $('movePacks').addEventListener('click', (e) => {
    const b = e.target.closest('[data-move-to]');
    if (!b) return;
    moveTarget = b.getAttribute('data-move-to');
    renderMove();
    if (moveTarget === 'new') $('moveNewName').focus();
  });
  $('moveSaveBtn').addEventListener('click', () => {
    const foods = selectedFoods();
    if (!foods.length) { closeScreen(); return; }
    let pack = allPacks().find(p => p.id === moveTarget);
    let created = null;
    if (!pack) {
      const name = $('moveNewName').value.trim();
      if (!name) { setBox('moveNote', 'err', '請填新資料庫的名稱，例如「常吃的外食」'); $('moveNewName').focus(); return; }
      if (allPacks().some(p => p.name === name)) { setBox('moveNote', 'err', '已經有「' + name + '」了，請在上面選它'); return; }
      created = pack = { id: uid('pk'), name, org: '自己建的', foods: [], updatedAt: now() };
      foodPacks().push(pack);
    }
    const before = foods.map(f => [f, { packId: f.packId, brand: f.brand, base: f.base, variant: f.variant, updatedAt: f.updatedAt }]);
    foods.forEach(f => { Object.assign(f, packFields(f, { packId: pack.id, brand: $('moveBrand').value })); touch(f); });
    mfSelected = null;
    afterMyFoodChange();
    closeScreen();
    showToast('已把 ' + foods.length + ' 樣移到「' + pack.name + '」', '復原', () => {
      before.forEach(([f, old]) => { Object.keys(old).forEach(k => { if (old[k] == null) delete f[k]; else f[k] = old[k]; }); touch(f); });
      if (created) { foodPacks().splice(foodPacks().indexOf(created), 1); tombstone('foodPacks:' + created.id); }
      afterMyFoodChange();
    });
  });
}

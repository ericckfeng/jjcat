// 共用資料庫自動更新、外食圖書館、投稿
// （從 js/app.js 拆出來；app.js 只負責依序啟動）
import { sharedDB } from '../db.js';
import { APP_LABEL } from '../version.js';
import { sharedPlan, packFromFile, libraryShops, LIBRARY_GROUPS, OTHER_GROUP, libraryThanks, toggleShops } from '../packs.js';
import { canSendFeedback, FEEDBACK_MAX, feedbackMessage, feedbackInfo } from '../invite.js';
import { INVITE_URL } from '../config.js';
import { contribFood, CONTRIB_PHOTOS, contribProblem, looksLikeRealName, ANON, contribMessage } from '../contrib.js';
import { $, compressImage, esc, now, persist, persistLocal, showError, showToast, state } from './core.js';
import { closeScreen, openScreen, screenStack } from './screens.js';
import { renderAll } from './today.js';
import { renderFoodResults } from './food-pick.js';
import { customFoods, libraryOff, mfEditing, renderPackList, setSharedPacks, sharedPacks } from './my-foods.js';
import { renderMascot } from './buddy.js';
import { setBox } from './ai-scan.js';
import { myDeviceName } from './settings.js';
import { fmtTime } from './cloud-sync.js';
import { callInvite, upgradeLegacy } from './beta.js';
/* ---------------- 共用資料庫：管理者發佈（tools/invite/Code.gs 的 packs、pack），App 自動更新 ---------------- */
// 只給用邀請碼登記過的裝置；大約每 12 小時問一次有沒有新版，有就下載換掉（不用使用者按）
export const SHARED_EVERY = 12 * 3600 * 1000;
export function sharedMeta() {
  if (!state.meta.shared || typeof state.meta.shared !== 'object') state.meta.shared = { files: {}, checkedAt: 0 };
  if (!state.meta.shared.files) state.meta.shared.files = {};
  return state.meta.shared;
}
export async function loadSharedPacks() {
  const m = sharedMeta();
  const out = [];
  for (const key of Object.keys(m.files)) {
    const pack = await sharedDB.get(key);
    if (pack && pack.id) out.push(pack); else delete m.files[key];   // 讀不到：下次檢查重新下載
  }
  setSharedPacks(out);
}
// 我推薦的有幾樣被採用（同一組邀請碼的所有裝置一起算）：熱心貢獻者小成就、「謝謝你」提示。只存這台
export async function checkContribStats(who) {
  const r = await callInvite({ action: 'myContribs', ...who });
  if (!r.ok || !Array.isArray(r.approved)) return;
  const before = state.meta.contribStats ? state.meta.contribStats.approved.length : null;
  state.meta.contribStats = { sent: Number(r.sent) || 0, approved: r.approved.map(String).sort(), at: now() };
  persistLocal();
  const more = before == null ? 0 : state.meta.contribStats.approved.length - before;
  if (more > 0) showToast('你推薦的食物有 ' + more + ' 樣被加進外食圖書館了，謝謝你！🙌');
  renderMascot();
}
export let sharedBusy = false;
export let lastSharedResult = null;
   // 最近一次檢查：{ ok, changed, failed }（「立刻檢查」按鈕顯示結果用）
export async function checkSharedPacks(force = false) {
  if (INVITE_URL && state.meta.invite && state.meta.invite.legacy) {
    if (!(await upgradeLegacy())) return;
    force = true;
  }
  if (sharedBusy || !INVITE_URL || !canSendFeedback(state.meta.invite) || navigator.onLine === false) return;
  const m = sharedMeta();
  if (!force && now() - (m.checkedAt || 0) < SHARED_EVERY) return;
  sharedBusy = true;
  try {
    const who = { code: state.meta.invite.code, deviceId: state.meta.deviceId };
    const r = await callInvite({ action: 'packs', ...who });
    if (!r.ok || !Array.isArray(r.packs)) return;
    checkContribStats(who);
    const plan = sharedPlan(m.files, r.packs);
    const versions = new Map(r.packs.map(x => [String(x.key), Number(x.version) || 0]));
    const done = [];
    let failed = false;
    for (const key of plan.fetch) {
      const d = await callInvite({ action: 'pack', key, ...who });
      const { pack, error } = d.ok ? packFromFile(d.file, { now: now() }) : { error: d.reason };
      if (error) { failed = true; continue; }
      const sp = { ...pack, shared: true };
      done.push((m.files[key] ? '已更新' : '已加入') + '「' + sp.name + '」（' + sp.foods.length + ' 樣）');
      await sharedDB.put(key, sp);
      m.files[key] = { version: versions.get(key), id: sp.id, name: sp.name, n: sp.foods.length };
    }
    for (const key of plan.drop) { await sharedDB.del(key); delete m.files[key]; }
    if (!failed) m.checkedAt = now();   // 有沒下載成功的：下次打開再試
    persistLocal();
    lastSharedResult = { ok: true, changed: done.length + plan.drop.length, failed };
    if (done.length || plan.drop.length) {
      await loadSharedPacks();
      renderAll();
      if (screenStack.includes('scr-food')) renderFoodResults();
      if (done.length) showToast('共用資料庫' + done.join('、'));
    }
  } finally {
    sharedBusy = false;
  }
}
/* ---------------- 📮 投稿：我的食物推薦給外食圖書館（js/contrib.js；試算表「投稿」分頁，管理者人工審核） ---------------- */
export let ctFood = null;
export let ctPhotos = [];
export function renderCtPhotos() {
  $('ctPhotos').innerHTML = ctPhotos.map((src, i) => `<div class="relative"><img src="${src}" alt="照片 ${i + 1}" class="w-full aspect-square object-cover rounded-xl border border-stone-200" />
    <button type="button" data-ct-del="${i}" class="absolute top-1 right-1 bg-white/90 rounded-full w-9 h-9 text-lg" aria-label="拿掉照片 ${i + 1}">✕</button></div>`).join('');
  $('ctAddPhoto').classList.toggle('hidden', ctPhotos.length >= CONTRIB_PHOTOS);
}
/* ---------------- 📚 外食圖書館：勾自己會去的店 ---------------- */
export function libraryCount() {
  const shops = libraryShops(sharedPacks).flatMap(g => g.shops);
  const off = new Set(libraryOff());
  return '已選 ' + shops.filter(x => !off.has(x.brand)).length + '／' + shops.length + ' 家';
}
export function renderLibrary() {
  const groups = libraryShops(sharedPacks);
  const off = new Set(libraryOff());
  if (!groups.length) {
    $('libSummary').textContent = '';
    $('libList').innerHTML = '<p class="rounded-2xl bg-stone-50 text-stone-700 p-4 text-lg leading-relaxed">還沒有下載外食圖書館。用邀請碼加入公測、連上網路，打開 App 後會自動下載。</p>';
    return;
  }
  $('libSummary').textContent = libraryCount();
  const thanks = libraryThanks(sharedPacks);
  $('libThanks').classList.toggle('hidden', !thanks.length);
  $('libThanks').innerHTML = thanks.length ? '<div class="text-lg font-bold text-stone-900">🙏 感謝提供資料的朋友</div><p class="text-base text-stone-700 leading-relaxed">' +
    thanks.map(t => esc(t.name) + '（' + t.n + ' 樣）').join('、') + '</p><p class="text-sm text-stone-500">在「我的食物」按「📮 推薦給外食圖書館」，被採用就會列在這裡。</p>' : '';
  $('libList').innerHTML = groups.map((g, gi) => {
    const onN = g.shops.filter(x => !off.has(x.brand)).length;
    const all = onN === g.shops.length;
    return `<div class="rounded-2xl bg-white border border-stone-200 p-3 space-y-2">
      <div class="flex items-center gap-2"><span class="min-w-0 flex-1 text-xl font-bold text-stone-900 break-words">${esc(g.group)}</span>
      <button type="button" data-lib-group="${gi}" data-on="${all ? '0' : '1'}" class="chip-btn chip-lg shrink-0">${all ? '全不選' : '全選'}</button></div>
      ${g.shops.map(x => {
        const on = !off.has(x.brand);
        return `<button type="button" data-lib-shop="${esc(x.brand)}" aria-pressed="${on}" class="pick-row${on ? ' pick-done' : ''}">
          <span class="text-2xl shrink-0" aria-hidden="true">${on ? '☑️' : '⬜'}</span>
          <span class="min-w-0 flex-1 text-left"><span class="block text-lg font-semibold text-stone-900 break-words">${esc(x.brand)}</span>
          <span class="block text-sm text-stone-500">${x.n} 樣</span></span></button>`;
      }).join('')}</div>`;
  }).join('');
}
export function setLibraryOff(brands) {
  state.libraryOff = { updatedAt: now(), brands };
  persist();
  renderLibrary();
  renderPackList();
}
/* ---------------- 💬 意見回饋（設定 → 關於）---------------- */
export let fbKind = '';
export function renderFeedback() {
  const inv = state.meta.invite;
  const can = Boolean(INVITE_URL) && canSendFeedback(inv);
  $('fbForm').classList.toggle('hidden', !can);
  $('fbChatTitle').textContent = can ? '有截圖要給我們？' : '用聊天 App 告訴我們';
  if (can) {
    $('fbWhat').textContent = '按「送出」會把你寫的內容，和版本（' + APP_LABEL + '）、裝置名稱（' + myDeviceName() + '）、邀請碼和姓名，送到公測管理者的 Google 試算表。不會送出你的飲食記錄。請不要寫身分證字號、電話、地址。';
  }
  setBox('fbNote', null, '');
  renderFbKind();
  renderFbCount();
}
export function renderFbKind() {
  document.querySelectorAll('[data-fb-kind]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.fbKind === fbKind)));
}
export function renderFbCount() {
  $('fbCount').textContent = $('fbText').value.length + '／' + FEEDBACK_MAX + ' 字';
}

// 綁定事件、填入固定的畫面內容（app.js 啟動時依序呼叫）
export function setup() {
     // JPEG data URL
  $('mf-contrib').addEventListener('click', () => {
    const food = customFoods().find(f => f.id === mfEditing);
    if (!food) return;
    ctFood = food;
    ctPhotos = [];
    const row = contribFood(food);
    const nutr = [['熱量', row.kcal, '大卡'], ['蛋白質', row.p, '克'], ['脂肪', row.f, '克'], ['碳水', row.c, '克'], ['糖', row.sugar, '克'], ['鈉', row.na, '毫克']]
      .filter(x => x[1] != null).map(x => x[0] + ' ' + x[1] + ' ' + x[2]).join('・');
    $('ctSummary').innerHTML = `<div class="text-xl font-bold text-stone-900 break-words">${esc(row.name)}</div>
    <div class="text-base text-stone-600">一份：${esc(row.serving)}</div>
    <div class="text-lg text-emerald-800 font-semibold tabular-nums">${esc(nutr)}</div>
    <div class="text-sm text-stone-500">數字不對的話，先回上一頁改好、儲存，再推薦。</div>`;
    $('ctBrand').value = food.brand || '';
    const groups = libraryShops(sharedPacks);
    $('ctBrandList').innerHTML = groups.flatMap(g => g.shops).map(x => `<option value="${esc(x.brand)}"></option>`).join('');
    const myGroup = (groups.find(g => g.shops.some(x => x.brand === food.brand)) || {}).group || '';
    $('ctGroup').innerHTML = ['', ...new Set([...LIBRARY_GROUPS, ...groups.map(g => g.group)].filter(g => g !== OTHER_GROUP))].map(g => `<option value="${esc(g)}"${g === myGroup ? ' selected' : ''}>${esc(g || '不知道（讓管理者分）')}</option>`).join('');
    $('ctWhere').value = '';
    $('ctCredit').value = state.meta.creditName || '';
    $('ctWhat').textContent = '按「送出推薦」會把這樣食物的名稱和數字、店家、照片、在哪裡看到的，連同版本、裝置名稱、邀請碼和姓名，送到公測管理者的 Google 試算表和雲端硬碟。不會送出你的飲食記錄。照片裡請不要拍到人臉或個人資料。';
    setBox('ctNote', null, '');
    renderCtPhotos();
    openScreen('scr-contrib');
  });
  $('ctAddPhoto').addEventListener('click', () => $('ctPhotoInput').click());
  $('ctPhotoInput').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try { ctPhotos.push(await compressImage(file, 1600)); } catch (err) { setBox('ctNote', 'err', '這張照片讀不到，請換一張'); return; }
    setBox('ctNote', null, '');
    renderCtPhotos();
  });
  $('ctPhotos').addEventListener('click', (e) => {
    const b = e.target.closest('[data-ct-del]');
    if (!b) return;
    ctPhotos.splice(Number(b.getAttribute('data-ct-del')), 1);
    renderCtPhotos();
  });
  $('ctSendBtn').addEventListener('click', async () => {
    if (!ctFood) return;
    const food = contribFood(ctFood);
    const brand = $('ctBrand').value.trim();
    const problem = contribProblem({ food, brand, photos: ctPhotos });
    if (problem) { setBox('ctNote', 'err', problem); return; }
    if (looksLikeRealName($('ctCredit').value, state.meta.invite && state.meta.invite.name)) {
      setBox('ctNote', 'err', '「' + $('ctCredit').value.trim() + '」是你登記的姓名。感謝名單大家都看得到，請換成暱稱（例如：愛吃鍋貼的阿美），或留空。');
      $('ctCredit').focus();
      return;
    }
    const btn = $('ctSendBtn');
    btn.disabled = true; btn.textContent = '送出中，照片比較久…';
    const r = await callInvite({ action: 'contrib', code: state.meta.invite.code, deviceId: state.meta.deviceId, deviceName: myDeviceName(), ver: APP_LABEL,
      brand, group: $('ctGroup').value, where: $('ctWhere').value.trim(), credit: $('ctCredit').value.trim() || ANON, food, photos: ctPhotos }, 90000);
    btn.disabled = false; btn.textContent = '送出推薦';
    if (!r.ok) { setBox('ctNote', 'err', contribMessage(r.reason)); return; }
    state.meta.creditName = $('ctCredit').value.trim();   // 下次預填一樣的名字
    if (!state.meta.contribs) state.meta.contribs = {};
    state.meta.contribs[ctFood.id] = now();
    persistLocal();
    $('mf-contrib').textContent = '📮 已推薦過（' + fmtTime(now()) + '），再推薦一次';
    ctPhotos = [];
    closeScreen();
    showToast('謝謝你！已經送給管理者，看過照片就會加進外食圖書館');
  });
  $('libCheckBtn').addEventListener('click', async () => {
    const btn = $('libCheckBtn');
    btn.disabled = true; btn.textContent = '檢查中…';
    lastSharedResult = null;
    await checkSharedPacks(true);
    btn.disabled = false; btn.textContent = '🔄 立刻檢查外食圖書館有沒有新版';
    const r = lastSharedResult;
    setBox('libCheckNote', r && r.ok && !r.failed ? 'ok' : 'err',
      !r ? '連不上，請確認有網路再試一次。' : r.failed ? '有新版但沒下載完，請稍後再試一次。' : r.changed ? '已經更新到最新版了。' : '已經是最新版了。');
    renderLibrary();
  });
  $('libList').addEventListener('click', (e) => {
    const shop = e.target.closest('[data-lib-shop]');
    if (shop) { const b = shop.getAttribute('data-lib-shop'); setLibraryOff(toggleShops(libraryOff(), [b], libraryOff().includes(b))); return; }
    const grp = e.target.closest('[data-lib-group]');
    if (!grp) return;
    const g = libraryShops(sharedPacks)[Number(grp.getAttribute('data-lib-group'))];
    if (g) setLibraryOff(toggleShops(libraryOff(), g.shops.map(x => x.brand), grp.getAttribute('data-on') === '1'));
  });
  document.querySelectorAll('[data-fb-kind]').forEach(b => b.addEventListener('click', () => { fbKind = b.dataset.fbKind; renderFbKind(); }));
  $('fbText').addEventListener('input', renderFbCount);
  $('fbSendBtn').addEventListener('click', async () => {
    const text = $('fbText').value.trim();
    if (!text) { setBox('fbNote', 'err', feedbackMessage('empty')); $('fbText').focus(); return; }
    if (text.length > FEEDBACK_MAX) { setBox('fbNote', 'err', feedbackMessage('long')); return; }
    const inv = state.meta.invite;
    const btn = $('fbSendBtn');
    btn.disabled = true; btn.textContent = '送出中…';
    const r = await callInvite({ action: 'feedback', code: inv.code, deviceId: state.meta.deviceId, deviceName: myDeviceName(), ver: APP_LABEL, kind: fbKind || 'other', text });
    btn.disabled = false; btn.textContent = '送出';
    if (!r.ok) { setBox('fbNote', 'err', feedbackMessage(r.reason)); return; }
    $('fbText').value = '';
    fbKind = '';
    renderFbKind();
    renderFbCount();
    setBox('fbNote', 'ok', '謝謝你！已經送給公測管理者了。');
  });
  // 分享選單（手機）：列出這台有的 App，選常用的那個；不能分享的（電腦）複製起來，貼到任何聊天 App
  $('fbShareBtn').addEventListener('click', async () => {
    const typed = $('fbText').value.trim();
    const text = feedbackInfo({ label: APP_LABEL, device: myDeviceName(), invite: state.meta.invite }) + (typed ? '\n' + typed : '\n');
    if (navigator.share) {
      try { await navigator.share({ text }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
    }
    try {
      await navigator.clipboard.writeText(text);
      showToast('已複製版本資訊，貼到 LINE、Messenger、Teams 或 Email 都可以');
    } catch (e) {
      showError('沒辦法自動複製。請直接用你常用的聊天 App 告訴邀請你的人，並說明版本是「' + APP_LABEL + '」。');
    }
  });
}

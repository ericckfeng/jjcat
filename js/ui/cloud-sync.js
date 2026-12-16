// Google 雲端同步
// （從 js/app.js 拆出來；app.js 只負責依序啟動）
import { checkInbox } from './ai-inbox.js';
import { recordPlan } from './macro-plan.js';
import * as cloud from '../cloud.js';
import { pickExtras, syncShape, stableStringify, mergeData, SYNC_VERSION } from '../sync.js';
import { requiredRev } from '../version.js';
import { $, DEFAULT_TARGETS, deletePhoto, getPhoto, now, openConfirm, persist, persistLocal, persistTimer, savePhoto, setPersistTimer, showError, showToast, state } from './core.js';
import { goToCloudSection, screenStack } from './screens.js';
import { morePhotoKeys, renderAll, renderBanners, switchTab } from './today.js';
import { foodCart } from './food-pick.js';
import { refreshDevice } from './settings.js';
import { hasLocalData, renderBackupInfo, syncData } from './report-page.js';
import { checkSharedPacks } from './library.js';
/* ---------------- Google 雲端同步 ---------------- */
export let cloudBusy = false;
export let syncTimer = null;
export let syncAgain = false;
// 本機每張照片是哪個版本（編輯換照片時版本會變）
export function localPhotoKey(id) { return (state.meta.photoVer || {})[id] || id; }
export function setLocalPhotoKey(id, key) {
  const m = state.meta.photoVer || (state.meta.photoVer = {});
  if (!key || key === id) delete m[id]; else m[id] = key;
}
export function fmtTime(ms) { return new Date(ms).toLocaleString('zh-TW', { hour12: false, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }); }
export function fmtClock(ms) { const d = new Date(ms); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }
export function setCloudStatus(msg, tone = 'ok') {
  const el = $('cloudStatus');
  if (!msg) { el.classList.add('hidden'); return; }
  const tones = { ok: 'bg-emerald-50 text-emerald-800', busy: 'bg-stone-100 text-stone-700', warn: 'bg-amber-50 text-amber-800', err: 'bg-rose-50 text-rose-700' };
  el.className = 'text-sm font-medium rounded-xl px-3 py-2 ' + (tones[tone] || tones.ok);
  el.textContent = msg;
}
export function renderCloud() {
  const sec = $('cloudSection');
  renderSyncChip();
  if (!cloud.isConfigured()) { sec.classList.add('hidden'); return; }
  sec.classList.remove('hidden');
  const c = state.meta.cloud;
  $('cloudInAppWarn').classList.toggle('hidden', !cloud.isBlockedInAppBrowser());
  $('cloudSignedOut').classList.toggle('hidden', c.linked);
  $('cloudSignedIn').classList.toggle('hidden', !c.linked);
  $('cloudEmail').textContent = c.email || 'Google 帳號';
  $('cloudLastText').textContent = c.lastSync ? '上次同步：' + fmtTime(c.lastSync) : '還沒有同步過';
  $('cloudAutoCheck').checked = c.auto !== false;
  ['cloudConnectBtn', 'cloudSyncBtn', 'cloudDisconnectBtn'].forEach(id => { $(id).disabled = cloudBusy; });
  $('cloudSyncBtn').textContent = cloudBusy ? '同步中…' : '立即同步';
}
export function renderSyncChip() {
  const chip = $('syncChip');
  const c = state.meta.cloud;
  if (!cloud.isConfigured() || !c.linked) { chip.classList.add('hidden'); return; }
  chip.classList.remove('hidden');
  let icon = '☁️';
  let label = '已同步';
  let tone = 'ok';
  if (cloudBusy) { label = '同步中'; tone = 'busy'; }
  else if (c.needAuth) { label = '需登入'; tone = 'warn'; }
  else if (c.dirty) { label = '待同步'; tone = 'idle'; }
  else if (c.lastSync) { label = fmtClock(c.lastSync); }
  chip.dataset.tone = tone;
  $('syncChipIcon').textContent = icon;
  $('syncChipLabel').textContent = label;
  chip.setAttribute('aria-label', '雲端同步：' + label);
}
export function startSignIn(action, silent = false) {
  // 避免授權後馬上又失效時無限跳轉
  const last = Number(sessionStorage.getItem('diet_reauth_at') || 0);
  if (!silent && Date.now() - last < 30000) {
    setCloudStatus('Google 登入沒有成功，請稍後再試一次', 'err');
    return;
  }
  try { if (!silent) sessionStorage.setItem('diet_reauth_at', String(Date.now())); } catch (e) { /* ignore */ }
  if (!silent) setCloudStatus('前往 Google 登入…', 'busy');
  cloud.signIn(action, state.meta.cloud.email, silent);
}
export function scheduleSync(delay = 8000) {
  const c = state.meta.cloud;
  renderSyncChip();
  if (!cloud.isConfigured() || !c.linked || c.auto === false) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => cloudRun('sync', { auto: true }), delay);
}
export async function cloudRun(action, { auto = false } = {}) {
  if (!cloud.isConfigured()) return;
  if (cloudBusy) { syncAgain = true; return; }
  const c = state.meta.cloud;
  if (cloud.isBlockedInAppBrowser()) {
    if (!auto) { goToCloudSection(); showError('請改用 Safari／Chrome 開啟後再登入 Google'); }
    return;
  }
  if (!cloud.getToken()) {
    if (!auto) startSignIn(action);
    else if (c.linked && !c.needAuth) { c.needAuth = true; persistLocal(); renderBanners(); renderSyncChip(); }
    return;
  }
  clearTimeout(syncTimer);
  cloudBusy = true;
  renderCloud();
  try {
    if (!c.linked || !c.email) {
      const u = await cloud.getUser();
      c.email = u.emailAddress || '';
      c.linked = true;
      persistLocal();
    }
    c.needAuth = false;
    await doSync({ auto, first: action === 'connect' });
    recordPlan();         // 同步帶來別台改的目標：處方從今天記
    checkInbox();         // AI 收件匣（開了才讀，最多 2 分鐘一次）
    checkSharedPacks();   // 同步帶來別台的邀請碼（舊用戶裝置可以升級）、或該檢查外食圖書館新版了
    try { sessionStorage.removeItem('diet_reauth_at'); localStorage.removeItem(SILENT_FAIL); } catch (e) { /* ignore */ }
  } catch (err) {
    if (err && err.auth) {
      c.needAuth = true;
      persistLocal();
      if (auto) setCloudStatus('Google 登入過期了，按「立即同步」重新登入', 'warn');
      else { cloudBusy = false; startSignIn(action); }
    } else {
      setCloudStatus((err && err.message) || '同步失敗', 'err');
      if (!auto) showError('同步失敗，請稍後再試');
    }
  } finally {
    cloudBusy = false;
    renderCloud();
    renderBanners();
    renderBackupInfo();
    if (syncAgain) { syncAgain = false; scheduleSync(1500); }
  }
}
export function applySyncData(d) {
  state.targets = { ...DEFAULT_TARGETS, ...(d.targets || {}), ex: { ...((d.targets && d.targets.ex) || {}) } };
  state.targetsAt = d.targetsAt;
  state.profile = { name: '', ...(d.profile || {}) };
  state.profileAt = d.profileAt;
  state.logs = d.logs;
  state.days = d.days;
  state.quickItems = d.quickItems;
  state.tomb = d.tomb;
  Object.assign(state, pickExtras(d));
}
export function photoKeyOf(it) { return it.photoKey || it.id; }
export async function doSync({ auto, first }) {
  const c = state.meta.cloud;
  if (refreshDevice()) { c.dirty = true; persistLocal(); }
  if (!auto) setCloudStatus('同步中…', 'busy');
  const info = await cloud.getInfo();
  const remoteChanged = info.exists && info.modifiedTime !== c.knownModified;
  if (info.exists && !c.dirty && !remoteChanged) {
    c.lastSync = now();
    persistLocal();
    if (!auto) setCloudStatus('✓ 已經是最新的了（' + fmtTime(c.lastSync) + '）', 'ok');
    return;
  }
  const wasEmpty = !hasLocalData();
  const local = syncShape(syncData());
  const localStr = stableStringify(local);
  const remote = info.exists ? syncShape(await cloud.downloadData(info.fileId)) : null;
  // 雲端資料是更新版的 App 寫的、這一版看不懂：先暫停同步（不合併、不上傳），提示更新；兩邊資料都不動
  const need = Math.max(requiredRev(remote), requiredRev(local));
  if (need) {
    c.blockedRev = need;
    persistLocal();
    setCloudStatus('雲端的資料需要較新版的 App（Rev. ' + need + ' 以上）。更新前先暫停同步，這台的資料都還在。', 'warn');
    return;
  }
  if (c.blockedRev) { delete c.blockedRev; persistLocal(); }
  const merged = mergeData(local, remote);

  // 照片：本機是最新版本、雲端沒有 → 上傳；本機沒有或是舊版本、雲端有 → 下載
  const cloudPhotoMap = await cloud.listPhotos();
  const keyToId = new Map();
  const moreKeys = new Set();   // 第 2、3 張：IndexedDB 和雲端都用同一個 key，內容不會改（換照片＝換 key）
  Object.values(merged.logs).forEach(list => (list || []).forEach(it => {
    if (it.hasPhoto) keyToId.set(photoKeyOf(it), it.id);
    morePhotoKeys(it).forEach(k => moreKeys.add(k));
  }));
  const toUpload = [];
  const toDownload = [];
  for (const [key, id] of keyToId) {
    const haveCurrent = localPhotoKey(id) === key && Boolean(await getPhoto(id));
    if (haveCurrent && !cloudPhotoMap.has(key)) toUpload.push(key);
    else if (!haveCurrent && cloudPhotoMap.has(key)) toDownload.push([key, cloudPhotoMap.get(key)]);
  }
  for (const key of moreKeys) {
    const have = Boolean(await getPhoto(key));
    if (have && !cloudPhotoMap.has(key)) toUpload.push(key);
    else if (!have && cloudPhotoMap.has(key)) toDownload.push([key, cloudPhotoMap.get(key)]);
  }
  if (toUpload.length) {
    await cloud.uploadPhotos(toUpload, (key) => getPhoto(keyToId.has(key) ? keyToId.get(key) : key), (n, total) => setCloudStatus(`上傳照片 ${n}/${total}…`, 'busy'));
  }
  if (toDownload.length) {
    const got = await cloud.downloadPhotos(toDownload, (n, total) => setCloudStatus(`下載照片 ${n}/${total}…`, 'busy'));
    for (const [key, dataUrl] of Object.entries(got)) {
      if (moreKeys.has(key) && !keyToId.has(key)) { await savePhoto(key, dataUrl); continue; }
      const id = keyToId.get(key);
      await savePhoto(id, dataUrl);
      setLocalPhotoKey(id, key);
    }
  }
  // 清掉雲端上已刪除記錄或舊版本的照片
  {
    for (const [key, fileId] of cloudPhotoMap) {
      if (keyToId.has(key) || moreKeys.has(key)) continue;
      // 第 2、3 張（x_<記錄id>_<時間>）：記錄已刪除，或記錄還在但不用這張了 → 刪掉（這台也一起刪）。
      // 記錄還沒同步到雲端的（別台剛拍、資料還沒上傳）先不動
      const entryId = key.startsWith('x_') ? key.slice(2, key.lastIndexOf('_')) : key.split('-')[0];
      if (merged.tomb['e:' + entryId] || Object.values(merged.logs).some(l => (l || []).some(it => it.id === entryId))) {
        await cloud.deleteFile(fileId);
        if (key.startsWith('x_')) await deletePhoto(key);
      }
    }
  }

  const mergedStr = stableStringify(merged);
  let modifiedTime = info.modifiedTime;
  if (!remote || mergedStr !== stableStringify(remote)) {
    const r = await cloud.uploadData({ app: 'diet-tracker', version: SYNC_VERSION, ...merged }, info, state.meta.deviceId);
    modifiedTime = r.modifiedTime;
  }
  // 同步期間使用者若又改了東西，以最新的本機資料再合併一次
  const nowLocal = syncShape(syncData());
  let finalData = merged;
  if (stableStringify(nowLocal) !== localStr) { finalData = mergeData(nowLocal, merged); syncAgain = true; }
  const changedLocally = stableStringify(finalData) !== stableStringify(nowLocal);
  if (changedLocally) {
    // 別台拿掉或刪掉的第 2、3 張照片，這台也刪
    const usedKeys = (d) => new Set(Object.values(d.logs || {}).flatMap(l => (l || []).flatMap(morePhotoKeys)));
    const keep = usedKeys(finalData);
    for (const k of usedKeys(nowLocal)) if (!keep.has(k)) await deletePhoto(k);
    applySyncData(finalData);
  }
  c.knownModified = modifiedTime;
  c.lastSync = now();
  c.lastBackup = c.lastSync;
  state.meta.lastBackup = c.lastSync;
  c.dirty = syncAgain;
  persistLocal();
  if (changedLocally) renderAll();
  const extra = [];
  if (toUpload.length) extra.push('上傳 ' + toUpload.length + ' 張照片');
  if (toDownload.length) extra.push('下載 ' + toDownload.length + ' 張照片');
  if (first) {
    const days = Object.values(state.logs).filter(l => l && l.length).length;
    if (wasEmpty && remote && days) {
      setCloudStatus('✓ 已取回 ' + days + ' 天的記錄，之後會自動同步' + (extra.length ? '（' + extra.join('、') + '）' : ''), 'ok');
      showToast('已取回 ' + days + ' 天的記錄 ✓');
      switchTab('log');
      return;
    }
    setCloudStatus('✓ 已連結並同步' + (remote ? '：這台裝置和雲端的資料已合併' : '') + (extra.length ? '（' + extra.join('、') + '）' : ''), 'ok');
    showToast('已連結 Google 雲端，之後會自動同步');
  } else {
    setCloudStatus('✓ 已同步（' + fmtTime(c.lastSync) + '）' + (extra.length ? '，' + extra.join('、') : ''), 'ok');
    if (!auto) showToast(changedLocally ? '已同步，資料已更新' : '已同步');
  }
}
// Google 的登入只有 1 小時。過期後在「沒有正在輸入的東西」時，自動跳去 Google 換新的再跳回來（不用按）。
// iPad、手機的 App 常常一直開在背景，所以切回來時也要試，不能只在打開 App 時試。
export const SILENT_AT = 'diet_silent_at';
       // 上次自動換登入的時間
export const SILENT_FAIL = 'diet_silent_fail';
   // 上次自動換失敗（Google 要你自己登入）的時間
export function canSilentRenew() {
  const c = state.meta.cloud;
  if (!cloud.isConfigured() || !c.linked || c.auto === false) return false;
  if (cloud.isBlockedInAppBrowser()) return false;
  // 跳轉會清掉還沒存的輸入：有打開的畫面、對話框、購物車，或正在打字，就不跳
  if (screenStack.length || foodCart.length || document.querySelector('.modal:not(.hidden)')) return false;
  const a = document.activeElement;
  if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return false;
  let last = 0;
  try { last = Number(localStorage.getItem(SILENT_AT) || 0); } catch (e) { /* ignore */ }
  return Date.now() - last > 10 * 60000 && !silentFailedRecently();
}
export function silentFailedRecently() {
  let t = 0;
  try { t = Number(localStorage.getItem(SILENT_FAIL) || 0); } catch (e) { /* ignore */ }
  return Date.now() - t < 6 * 3600000;
}
export function markNeedAuth() {
  const c = state.meta.cloud;
  if (c.needAuth) return;
  c.needAuth = true; persistLocal(); renderBanners(); renderSyncChip();
}
export function renewOrMarkNeedAuth() {
  if (!canSilentRenew()) { markNeedAuth(); return; }
  try { localStorage.setItem(SILENT_AT, String(Date.now())); } catch (e) { /* ignore */ }
  if (persistTimer) { clearTimeout(persistTimer); setPersistTimer(null); persist(); }
  startSignIn('sync', true);
}
export function autoSyncOnOpen() {
  const c = state.meta.cloud;
  if (!cloud.isConfigured() || !c.linked || c.auto === false) return;
  if (cloud.getToken()) { cloudRun('sync', { auto: true }); return; }
  renewOrMarkNeedAuth();
}

// 綁定事件、填入固定的畫面內容（app.js 啟動時依序呼叫）
export function setup() {
  $('cloudConnectBtn').addEventListener('click', () => cloudRun('connect'));
  $('cloudSyncBtn').addEventListener('click', () => cloudRun('sync'));
  $('syncChip').addEventListener('click', () => cloudRun('sync'));
  $('cloudAutoCheck').addEventListener('change', (e) => { state.meta.cloud.auto = e.target.checked; persistLocal(); renderBanners(); if (e.target.checked) scheduleSync(500); });
  $('cloudDisconnectBtn').addEventListener('click', () => {
    openConfirm('中斷 Google 連結', '這台裝置會停止同步。雲端硬碟裡的資料不會刪除，之後重新連結就能繼續使用。', async () => {
      await cloud.revoke();
      cloud.resetCache();
      state.meta.cloud = { linked: false, email: '', auto: true, lastBackup: null, knownModified: null, dirty: false, needAuth: false };
      persistLocal();
      setCloudStatus('');
      renderCloud();
      renderBanners();
      showToast('已中斷 Google 連結');
    }, '中斷連結');
  });
  setInterval(() => {
    if (document.visibilityState === 'visible' && state.meta.cloud.linked && state.meta.cloud.auto !== false && cloud.getToken()) cloudRun('sync', { auto: true });
  }, 60000);
}

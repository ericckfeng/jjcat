// 公測邀請碼、意見回饋
// （從 js/app.js 拆出來；app.js 只負責依序啟動）
import * as cloud from '../cloud.js';
import { APP_REV } from '../version.js';
import { inviteMessage, gateState, cloudInviteFor, needCheck, waitSeconds, normalizeInvite, addFail } from '../invite.js';
import { INVITE_URL } from '../config.js';
import { $, now, persist, persistLocal, showToast, state } from './core.js';
import { screenStack } from './screens.js';
import { setBox } from './ai-scan.js';
import { myDeviceName } from './settings.js';
import { hasLocalData } from './report-page.js';
import { cloudRun, startSignIn } from './cloud-sync.js';
import { SHARED_EVERY, checkSharedPacks } from './library.js';
/* ---------------- 公測邀請碼（js/invite.js；管理者的試算表 tools/invite/Code.gs） ---------------- */
// 送到管理者的 Apps Script：只送邀請碼、姓名、這台的裝置 ID 和名稱（不送飲食記錄）
export async function callInvite(payload, timeout = 15000) {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    const r = await fetch(INVITE_URL, { method: 'POST', body: JSON.stringify(payload), signal: ctrl.signal });   // text/plain：不用預檢
    clearTimeout(timer);
    return await r.json();
  } catch (e) {
    return { ok: false, reason: 'network' };
  }
}
export let invitePending = null;
   // 號碼對了、等填姓名：{ code }
export const canGoogle = () => cloud.isConfigured();
export function showInviteStep(step) {
  ['Choice', 'Code', 'Name'].forEach(k => $('inviteStep' + k).classList.toggle('hidden', k !== step));
  $('inviteToChoiceBtn').classList.toggle('hidden', !canGoogle() || Boolean(state.meta.cloud.linked));
}
// reason：號碼被停用等原因要重新輸入；lead：換掉上面的說明（例如已連好 Google、雲端沒有邀請碼）
export let inviteVoluntary = false;
   // 舊用戶自己要加入（可以關掉）；一般的邀請碼畫面不能關
export function showInviteGate(reason, lead) {
  $('inviteCloseBtn').classList.toggle('hidden', !inviteVoluntary);
  $('inviteGate').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  invitePending = null;
  // 第一次：先選用 Google 帳號或只用這台；要重新確認、或已經連好 Google 的，直接輸入邀請碼
  showInviteStep(!reason && !lead && canGoogle() && !state.meta.cloud.linked ? 'Choice' : 'Code');
  $('inviteLead').textContent = lead || (reason ? '你的邀請碼要重新確認。' : '現在是公測期間，請選一種方式開始。');
  if (!canGoogle() && !reason && !lead) $('inviteLead').textContent = '現在是公測期間，請輸入邀請你的人給你的邀請碼。';
  setBox('inviteNote', reason ? 'err' : null, reason ? inviteMessage(reason) : '');
}
export function hideInviteGate() {
  inviteVoluntary = false;
  $('inviteGate').classList.add('hidden');
  if (!screenStack.length) document.body.style.overflow = '';
}
export const inviteNow = () => gateState({ url: INVITE_URL, invite: state.meta.invite, hasData: hasLocalData(), cloudInvite: state.betaInvite });
// 這台的邀請碼也存進同步資料（連了雲端才會上傳），重裝後用 Google 登入就能取回
export function saveCloudInvite() {
  const v = cloudInviteFor(state.meta.invite, state.betaInvite, now());
  if (!v) return;
  state.betaInvite = v;
  persist();
}
// 開 App 時：沒設網址就不管；舊用戶記成放行；雲端有邀請碼的用它登記；新裝置、被停用的要輸入；其他的每天問一次有沒有被停用
export function initInviteGate() {
  const g = inviteNow();
  if (g === 'off') return;
  if (g === 'legacy') { state.meta.invite = { legacy: true, at: now(), rev: APP_REV }; persistLocal(); saveCloudInvite(); return; }
  if (g === 'restore') { restoreInvite(); return; }
  if (g === 'new' || g === 'locked') { showInviteGate(g === 'locked' ? state.meta.invite.reason : null); return; }
  saveCloudInvite();
  if (needCheck(state.meta.invite, now()) && navigator.onLine !== false) checkInviteAgain();
  setTimeout(() => checkSharedPacks(), 3000);
}
// 雲端記著的邀請碼：用它登記這台（同號碼＋同裝置名稱＋同姓名，試算表不會多算一台）
export async function restoreInvite() {
  const ci = state.betaInvite;
  $('inviteGate').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  ['Choice', 'Code', 'Name'].forEach(k => $('inviteStep' + k).classList.add('hidden'));
  $('inviteLead').textContent = '找到你的邀請碼了，確認中…';
  setBox('inviteNote', null, '');
  const r = await callInvite({ action: 'register', code: ci.code, deviceId: state.meta.deviceId, deviceName: myDeviceName(), name: ci.name || '' });
  // 連不上：先讓他用，下次打開再確認（lastCheck 0）
  if (!r.ok && r.reason !== 'network' && r.reason !== 'busy') {
    showInviteGate(r.reason === 'unknown' ? 'disabled' : r.reason);
    return;
  }
  state.meta.invite = { code: ci.code, name: ci.name || r.name || '', at: now(), rev: APP_REV, lastCheck: r.ok ? now() : 0 };
  persistLocal();
  hideInviteGate();
  showToast('歡迎回來' + (state.meta.invite.name ? '，' + state.meta.invite.name : '') + '！');
  setTimeout(() => checkSharedPacks(true), 3000);
}
// 在邀請碼畫面按「用 Google 帳號登入」：登入回來（或本來就有登入）→ 連好雲端、取回記錄 → 看雲端有沒有邀請碼
export async function inviteGoogle() {
  if (cloud.isBlockedInAppBrowser()) {
    setBox('inviteNote', 'err', '你現在是用 LINE／Facebook 等 App 裡的瀏覽器開啟，Google 不允許在這裡登入。請點右上角選單，選「用 Safari／Chrome 開啟」，再按一次。');
    return;
  }
  state.meta.welcomed = true;
  persistLocal();
  if (!cloud.getToken()) { setBox('inviteNote', 'info', '前往 Google 登入…'); startSignIn('gate'); return; }
  await afterInviteGoogle();
}
export async function afterInviteGoogle() {
  $('inviteGate').classList.remove('hidden');
  ['Choice', 'Code', 'Name'].forEach(k => $('inviteStep' + k).classList.add('hidden'));
  $('inviteLead').textContent = '已登入 Google，正在讀取雲端的記錄…';
  setBox('inviteNote', null, '');
  const before = state.meta.cloud.lastSync || 0;
  await cloudRun('connect');
  if (!state.meta.cloud.linked || (state.meta.cloud.lastSync || 0) === before) {
    showInviteGate(null);
    setBox('inviteNote', 'err', '沒有連上 Google 雲端，請再試一次；或選「只用這台裝置」輸入邀請碼。');
    return;
  }
  const g = inviteNow();
  if (g === 'restore') { restoreInvite(); return; }
  if (g === 'legacy') {
    state.meta.invite = { legacy: true, at: now(), rev: APP_REV };
    persistLocal();
    saveCloudInvite();
    hideInviteGate();
    showToast('歡迎回來！記錄已經取回');
    return;
  }
  if (g === 'open') { hideInviteGate(); return; }
  showInviteGate(null, '已連好 Google 雲端。第一次使用，請輸入邀請你的人給你的邀請碼（只要輸入這一次）。');
}
// 公測之前就在用的（沒有邀請碼）：自己輸入邀請碼，才下載得到外食圖書館、能用意見回饋和推薦食物
export function openInviteJoin() {
  inviteVoluntary = true;
  showInviteGate(null, '輸入邀請碼，就能下載大家共用的外食圖書館，也能送意見回饋、推薦食物。你的記錄都不會變。');
}
// 舊用戶裝置：雲端（同一個 Google 帳號）已經有邀請碼（例如另一台登記過）→ 用它登記這台，不用輸入
export let upgrading = false;
export async function upgradeLegacy() {
  const inv = state.meta.invite;
  const ci = state.betaInvite;
  if (upgrading || !INVITE_URL || !inv || !inv.legacy || !ci || !ci.code || navigator.onLine === false) return false;
  if (inv.upgradeTried && now() - inv.upgradeTried < SHARED_EVERY) return false;
  upgrading = true;
  try {
    const r = await callInvite({ action: 'register', code: ci.code, deviceId: state.meta.deviceId, deviceName: myDeviceName(), name: ci.name || '' });
    if (!r.ok) { inv.upgradeTried = now(); inv.upgradeReason = r.reason; persistLocal(); return false; }
    state.meta.invite = { code: ci.code, name: ci.name || r.name || '', at: now(), rev: APP_REV, lastCheck: now(), from: 'legacy' };
    persistLocal();
    return true;
  } finally {
    upgrading = false;
  }
}
export async function checkInviteAgain() {
  const inv = state.meta.invite;
  const r = await callInvite({ action: 'ping', code: inv.code, deviceId: state.meta.deviceId, deviceName: myDeviceName() });
  if (r.ok) { inv.lastCheck = now(); persistLocal(); return; }
  // 連不上、太忙：下次再問，不擋人
  if (!['unknown', 'disabled', 'full'].includes(r.reason)) return;
  Object.assign(inv, { locked: true, reason: r.reason });
  persistLocal();
  showInviteGate(r.reason);
}

// 綁定事件、填入固定的畫面內容（app.js 啟動時依序呼叫）
export function setup() {
  $('inviteGoogleBtn').addEventListener('click', inviteGoogle);
  $('inviteCloseBtn').addEventListener('click', hideInviteGate);
  $('inviteLocalBtn').addEventListener('click', () => { showInviteStep('Code'); setBox('inviteNote', null, ''); $('inviteCode').focus(); });
  $('inviteToChoiceBtn').addEventListener('click', () => showInviteGate(null));
  $('inviteCode').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
    $('inviteCodeBtn').click();
  });
  $('inviteCodeBtn').addEventListener('click', async () => {
    const wait = waitSeconds(state.meta.inviteFails, now());
    if (wait) { setBox('inviteNote', 'err', '輸錯太多次了，請 ' + wait + ' 秒後再試。'); return; }
    const code = normalizeInvite($('inviteCode').value);
    if (!code) { setBox('inviteNote', 'err', '邀請碼是 4 個數字，例如 JJ-4821 就填 4821。'); return; }
    const btn = $('inviteCodeBtn');
    btn.disabled = true; btn.textContent = '確認中…';
    const r = await callInvite({ action: 'check', code, deviceId: state.meta.deviceId, deviceName: myDeviceName() });
    btn.disabled = false; btn.textContent = '確認';
    if (!r.ok) {
      if (r.reason === 'unknown') { state.meta.inviteFails = addFail(state.meta.inviteFails, now()); persistLocal(); }
      setBox('inviteNote', 'err', inviteMessage(r.reason));
      return;
    }
    delete state.meta.inviteFails;
    invitePending = { code };
    // 這組碼已經有人登記過姓名（同一個人的第二台）：直接用那個姓名
    if (r.name) { $('inviteName').value = r.name; }
    $('inviteStepCode').classList.add('hidden');
    $('inviteStepName').classList.remove('hidden');
    setBox('inviteNote', 'ok', r.name ? '邀請碼正確。這組邀請碼登記的是「' + r.name + '」，是你的話直接按「開始使用」。' : '邀請碼正確！請填你的姓名。');
  });
  $('inviteBackBtn').addEventListener('click', () => { invitePending = null; showInviteStep('Code'); setBox('inviteNote', null, ''); });
  $('inviteNameBtn').addEventListener('click', async () => {
    if (!invitePending) return;
    const name = $('inviteName').value.trim();
    if (!name) { setBox('inviteNote', 'err', inviteMessage('name')); $('inviteName').focus(); return; }
    const btn = $('inviteNameBtn');
    btn.disabled = true; btn.textContent = '送出中…';
    const r = await callInvite({ action: 'register', code: invitePending.code, deviceId: state.meta.deviceId, deviceName: myDeviceName(), name });
    btn.disabled = false; btn.textContent = '開始使用';
    if (!r.ok) { setBox('inviteNote', 'err', inviteMessage(r.reason)); return; }
    state.meta.invite = { code: invitePending.code, name, at: now(), rev: APP_REV, lastCheck: now() };
    invitePending = null;
    persistLocal();
    saveCloudInvite();
    hideInviteGate();
    showToast('歡迎加入公測，' + name + '！');
    setTimeout(() => checkSharedPacks(true), 3000);
  });
}

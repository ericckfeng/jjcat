// 飲控隨身記：程式進入點
// 畫面和事件分在 js/ui/*.js（各檔案開頭有說明）；這裡依原本的順序綁定事件，再啟動。
import { setup as setupCore, dayTotals, inferMeal, loadState, now, persistLocal, state, todayStr, ui, uid } from './ui/core.js';
import { setup as setupScreens, goToCloudSection, openFromUrl, openScreen, shouldWelcome } from './ui/screens.js';
import { setup as setupToday, renderAll, renderBanners, switchTab } from './ui/today.js';
import { setup as setupFoodPick } from './ui/food-pick.js';
import { setup as setupBodyLog } from './ui/body-log.js';
import { setup as setupPhotoLog, rescuePartyDraft } from './ui/photo-log.js';
import { setup as setupMyFoods } from './ui/my-foods.js';
import { setup as setupTrends } from './ui/trends.js';
import { setup as setupBuddy } from './ui/buddy.js';
import { setup as setupAiScan, setBox } from './ui/ai-scan.js';
import { setup as setupSettings, applyFontSize, checkLatest } from './ui/settings.js';
import { setup as setupLabelCalc } from './ui/label-calc.js';
import { setup as setupReportPage, buildPayload, lastReport } from './ui/report-page.js';
import { setup as setupCloudSync, SILENT_FAIL, autoSyncOnOpen, cloudRun, renderSyncChip, renewOrMarkNeedAuth, setCloudStatus } from './ui/cloud-sync.js';
import { setup as setupBeta, afterInviteGoogle, initInviteGate } from './ui/beta.js';
import { setup as setupAiInbox } from './ui/ai-inbox.js';
import { setup as setupMacroPlan, recordPlan } from './ui/macro-plan.js';
import { setup as setupExFill } from './ui/ex-fill.js';
import { setup as setupMindful } from './ui/mindful-log.js';
import { setup as setupLibrary, loadSharedPacks } from './ui/library.js';
import * as cloud from './cloud.js';

setupCore();
setupFoodPick();
setupScreens();
setupBodyLog();
setupPhotoLog();
setupTrends();
setupAiScan();
setupSettings();
setupBuddy();
setupToday();
setupLabelCalc();
setupReportPage();
setupMyFoods();
setupCloudSync();
setupBeta();
setupLibrary();
setupAiInbox();
setupMacroPlan();
setupExFill();
setupMindful();

(async function init() {
  await loadState();
  await loadSharedPacks();
  if (!state.meta.deviceId) { state.meta.deviceId = uid('dev'); persistLocal(); }
  applyFontSize();
  recordPlan();   // 處方從今天開始記（已經記過、目標沒變就不動）
  renderAll();
  switchTab('log');
  initInviteGate();
  const redirect = cloud.isConfigured() ? cloud.consumeRedirect() : null;
  if (redirect) {
    if (redirect.silent && redirect.error) {
      try { localStorage.setItem(SILENT_FAIL, String(Date.now())); } catch (e) { /* ignore */ }
      state.meta.cloud.needAuth = true; persistLocal(); renderBanners(); renderSyncChip();
    } else if (redirect.action === 'gate') {
      // 從邀請碼畫面去登入 Google 回來
      if (redirect.error) setBox('inviteNote', 'err', redirect.error + '。也可以選「只用這台裝置」輸入邀請碼。');
      else afterInviteGoogle();
    } else if (redirect.error) {
      goToCloudSection(); setCloudStatus(redirect.error, 'err');
    } else {
      if (redirect.action === 'connect') goToCloudSection();
      cloudRun(redirect.action === 'connect' ? 'connect' : 'sync', { auto: Boolean(redirect.silent) });
    }
  } else {
    autoSyncOnOpen();
    if (shouldWelcome()) openScreen('scr-welcome');
    else { openFromUrl(); rescuePartyDraft(); }
  }
  if (navigator.storage && navigator.storage.persist) {
    try { await navigator.storage.persist(); } catch (e) { /* ignore */ }
  }
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
  setTimeout(() => checkLatest(), 2000);
  // 跨日後回到 App 時自動跳到今天
  let lastToday = todayStr();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      if (state.meta.cloud.dirty && cloud.getToken()) cloudRun('sync', { auto: true });
      return;
    }
    checkLatest();
    if (state.meta.cloud.linked && state.meta.cloud.auto !== false) {
      if (cloud.getToken()) cloudRun('sync', { auto: true });
      else renewOrMarkNeedAuth();
    }
    const now = todayStr();
    if (now !== lastToday) {
      if (ui.date === lastToday) ui.date = now;
      lastToday = now;
      ui.meal = inferMeal();
      renderAll();
    }
  });
})();
// 方便除錯
window.__dietApp = { state, ui, dayTotals, lastReportText: () => lastReport && lastReport.text, exportPayload: () => buildPayload() };

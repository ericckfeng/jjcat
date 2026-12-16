// 全螢幕輸入頁（openScreen／返回鍵）與新裝置的歡迎頁
// （從 js/app.js 拆出來；app.js 只負責依序啟動）
import * as cloud from '../cloud.js';
import { MOOD_OPTIONS } from '../nutrition.js';
import { daySleep, fmtDuration, sleepQualityLabel, calcBmi, calcSmi, smiLow, SMI_CUTOFF, sumLimbs } from '../body.js';
import { latestInbodyBmr, latestBodyComp } from '../targets.js';
import { weekOf } from '../bank.js';
import { brandsOf } from '../eatout.js';
import { featureOn } from '../features.js';
import { glucoseKindLabel } from '../vitals.js';
import { $, fmt, fmtMD, nowTime, num, persist, persistLocal, persistTimer, r1, showToast, state, todayStr, ui } from './core.js';
import { renderAll, renderMealSelector } from './today.js';
import { askUnsavedCart, manualBarcode, openEatout, renderFoodCart, renderFoodResults, renderGrams, setManualBarcode } from './food-pick.js';
import { bcDate, dayWaterGoal, getDay, lastBodyCompDate, renderBcInfo, renderBmiCard, renderBodyComp, renderBp, renderDayPanel, renderGlucose, renderSleepScreen, renderStepsGoal, renderWaterBig, setBcDate, setDayField } from './body-log.js';
import { renderEst, renderLookup, renderSnapChooser, resetPhotoQuick } from './photo-log.js';
import { foodFilter, foodMode, moveTarget, pickedPacks, renderMove, setFoodFilter, setFoodMode, setMoveTarget } from './my-foods.js';
import { renderPhotoWall, renderTrends, setWallMonday, wallMonday } from './trends.js';
import { renderBadges, renderWeekly } from './buddy.js';
import { renderAiKey, resetAi, setBox, swapScreen } from './ai-scan.js';
import { calcDraft, checkLatest, fillTargetFields, initCalc, renderAbout, renderCalc, renderFeatures, renderMealEx, renderProfileScreen, renderSettings } from './settings.js';
import { adviceDraft, hasLocalData, renderAdviceDraft, renderAdviceScreen, renderBackupInfo, setAdviceDraft } from './report-page.js';
import { cloudRun, renderCloud } from './cloud-sync.js';
import { openInbox, renderInboxSettings } from './ai-inbox.js';
import { openExfill } from './ex-fill.js';
import { openMindful, dayPractices } from './mindful-log.js';
import { renderFeedback, renderLibrary } from './library.js';
/* ---------------- 全螢幕輸入頁 ---------------- */
export const screenStack = [];
export function openScreen(id) {
  const el = $(id);
  if (!el) return;
  if (screenStack.includes(id)) return;
  el.classList.remove('hidden');
  screenStack.push(id);
  el.style.zIndex = String(45 + screenStack.length);   // 後打開的疊在上面（不看 HTML 裡的順序）
  history.pushState({ screen: id }, '');
  document.body.style.overflow = 'hidden';
  el.querySelector('.scr-body').scrollTop = 0;
  renderMealSelector();
  renderDayPanel();
  if (id === 'scr-food') { setFoodFilter(''); $('foodSearch').value = ''; $('foodTitle').textContent = foodMode === 'mine' ? '⭐ 我的食物' : '🔍 查食物'; $('eatoutOpenBtn').classList.toggle('hidden', !brandsOf(pickedPacks()).length); renderFoodResults(); renderFoodCart(); }
  if (id === 'scr-eatout') openEatout();
  if (id === 'scr-move') { setMoveTarget(null); $('moveNewName').value = ''; $('moveBrand').value = ''; renderMove(); }
  if (id === 'scr-grams') renderGrams();
  if (id === 'scr-est') renderEst();
  if (id === 'scr-weight') renderWeightHint();
  if (id === 'scr-bodycomp') { setBcDate(ui.date); renderBodyComp(); }
  if (id === 'scr-water') renderWaterBig();
  if (id === 'scr-calc') { initCalc(); renderCalc(); }
  if (id === 'scr-mealex') renderMealEx();
  if (id === 'scr-settings') renderSettings();
  if (id === 'scr-profile') renderProfileScreen();
  if (id === 'scr-targets') fillTargetFields();
  if (id === 'scr-features') renderFeatures();
  if (id === 'scr-about') { renderAbout(); checkLatest(true); }
  if (id === 'scr-feedback') renderFeedback();
  if (id === 'scr-library') { setBox('libCheckNote', null, ''); renderLibrary(); }
  if (id === 'scr-data') { renderCloud(); renderBackupInfo(); renderInboxSettings(); setBox('inboxStatus', null, ''); }
  if (id === 'scr-inbox') openInbox();
  if (id === 'scr-exfill') openExfill();
  if (id === 'scr-mindful') openMindful();   // 關掉自動同步的人也要看得到雲端區塊
  if (id === 'scr-weekly') renderWeekly();
  if (id === 'scr-badges') renderBadges();
  if (id === 'scr-bp') { ['bpSys', 'bpDia', 'bpPulse'].forEach(x => { $(x).value = ''; }); $('bpTime').value = ui.date === todayStr() ? nowTime() : ''; setBox('bpNote', null, ''); renderBp(); }
  if (id === 'scr-glucose') { $('glValue').value = ''; $('glTime').value = ui.date === todayStr() ? nowTime() : ''; setBox('glNote', null, ''); renderGlucose(); }
  if (id === 'scr-advice') { $('advicePaste').value = ''; $('adviceDate').value = todayStr(); $('adviceFrom').value = state.meta.adviceFrom || ''; setAdviceDraft([]); renderAdviceDraft(); setBox('adviceNote', null, ''); renderAdviceScreen(); }
  if (id === 'scr-photowall') { setWallMonday(weekOf(ui.date)[0]); renderPhotoWall(); }
  if (id === 'scr-exercise') renderStepsGoal();
  if (id === 'scr-ai') { resetAi(); ['aiFallbackBtn', 'aiPasteFallbackBtn', 'aiPasteWrap'].forEach(x => $(x).classList.add('hidden')); $('aiPasteText').value = ''; }
  if (id === 'scr-manual') { setBox('add-lb-note', null, ''); setManualBarcode(''); }
  if (id === 'scr-aikey') renderAiKey();
  if (id === 'scr-sleep') renderSleepScreen();
  if (id === 'scr-photo') renderSnapChooser();
  if (id === 'scr-snap') resetPhotoQuick();
  if (id === 'scr-lookup') { renderLookup(); setBox('lookupNote', null, ''); }
}
export function hideTopScreen() {
  const id = screenStack.pop();
  if (id) $(id).classList.add('hidden');
  if (!screenStack.length) document.body.style.overflow = '';
  if (id === 'scr-food') askUnsavedCart();
  // 從體重頁去填體脂機報告：回來時更新體重和 BMI（同一天的體重可能改了）
  if (id === 'scr-bodycomp' && screenStack[screenStack.length - 1] === 'scr-weight') { renderDayPanel(); renderBmiCard(); }
  // 從試算頁去填體脂機報告，回來時更新基礎代謝的選項
  if (id === 'scr-bodycomp' && screenStack[screenStack.length - 1] === 'scr-calc') {
    calcDraft.inbody = latestInbodyBmr(state.days, todayStr());
    calcDraft.comp = latestBodyComp(state.days, todayStr());
    if (calcDraft.bmrSrc === 'formula') calcDraft.bmrSrc = calcDraft.inbody ? 'inbody' : calcDraft.comp ? 'ffm' : 'formula';
    renderCalc();
  }
}
export function closeScreen() { if (screenStack.length) history.back(); }
export function closeAllScreens() { while (screenStack.length) { hideTopScreen(); history.back(); } }
// 功能開關：關掉的格子不顯示；「記錄身體」全部關掉就整區不出現
export function renderFeatureTiles() {
  let any = false;
  document.querySelectorAll('[data-feature]').forEach(el => {
    const on = featureOn(state.profile, el.getAttribute('data-feature'));
    el.classList.toggle('hidden', !on);
    if (on && el.closest('#bodySection')) any = true;   // 「記錄身體」整區：裡面的都關了才收起來（正念練習在「記錄吃的」）
  });
  $('bodySection').classList.toggle('hidden', !any);
  const mpn = dayPractices().length;
  $('tileMindful').textContent = mpn ? (ui.date === todayStr() ? '今天' : '這天') + '練習了 ' + mpn + ' 次' : '記餐前飢餓度、為什麼吃、餐後飽足度';
  const d = getDay(ui.date, false);
  const bp = Array.isArray(d.bp) ? d.bp : [];
  const gl = Array.isArray(d.glucose) ? d.glucose : [];
  const lastBp = bp[bp.length - 1], lastGl = gl[gl.length - 1];
  $('tileBp').textContent = lastBp ? lastBp.sys + '/' + lastBp.dia + (bp.length > 1 ? '（量了 ' + bp.length + ' 次）' : '') : '還沒量';
  $('tileGlucose').textContent = lastGl ? glucoseKindLabel(lastGl.kind) + ' ' + lastGl.v + (gl.length > 1 ? '（' + gl.length + ' 次）' : '') : '還沒量';
}
export function renderTiles() {
  renderFeatureTiles();
  const d = getDay(ui.date, false);
  const ts = daySleep(d);
  const parts = [];
  if (ts.night) parts.push('昨晚 ' + fmtDuration(ts.night) + (ts.quality ? '・' + sleepQualityLabel(ts.quality) : ''));
  if (ts.nap) parts.push('補眠 ' + fmtDuration(ts.nap));
  $('tileSleep').textContent = parts.length ? parts.join('　') : '記一下昨晚睡多久';
  const b = calcBmi(d.weight, state.profile.height);
  $('tileWeight').textContent = d.weight != null ? d.weight + ' 公斤' + (b ? '・BMI ' + b : '') : '還沒量';
  const wg = dayWaterGoal(ui.date);
  const lbc = lastBodyCompDate();
  $('tileBodyComp').textContent = lbc ? '上次 ' + fmtMD(lbc) + ' 量的' : 'InBody、健身房或家用體脂機';
  $('tileWater').textContent = wg
    ? (d.water || 0) + ' / ' + wg + ' ml' + ((d.water || 0) >= wg ? ' ✓' : '')
    : (d.water || 0) + ' ml' + (d.water ? '（約 ' + r1(d.water / 250) + ' 杯）' : '');
  const exTxt = d.exercise || d.exMin ? (d.exercise || '運動') + (d.exMin ? ' ' + d.exMin + ' 分' : '') : '';
  const stepTxt = num(d.steps) ? fmt(num(d.steps)) + ' 步' + (state.targets.steps ? (num(d.steps) >= state.targets.steps ? ' ✓' : ' / ' + fmt(state.targets.steps)) : '') : '';
  $('tileExercise').textContent = [stepTxt, exTxt].filter(Boolean).join('・') || (state.targets.steps ? '目標 ' + fmt(state.targets.steps) + ' 步' : '還沒記');
  const bits = [];
  if (d.mood != null) bits.push(MOOD_OPTIONS[d.mood]);
  if (d.question) bits.push('有問題要問');
  else if (d.note) bits.push('有備註');
  $('tileNote').textContent = bits.length ? bits.join(' ') : '想問營養師也寫這';
}
export function renderWeightHint() {
  let last = null;
  Object.keys(state.days).filter(k => k < ui.date && state.days[k].weight != null).sort().forEach(k => { last = k; });
  $('lastWeightHint').textContent = last ? '上次：' + state.days[last].weight + ' 公斤（' + fmtMD(last) + '）' : '';
  if ($('profHeight') !== document.activeElement) $('profHeight').value = state.profile.height || '';
  document.querySelectorAll('#sexGroup [data-sex]').forEach(b => b.classList.toggle('is-active', state.profile.sex === b.getAttribute('data-sex')));
  renderBmiCard();
}
// 四肢骨骼肌指數 SMI（肌少症篩檢）：在體脂機報告頁顯示
export function renderSmi() {
  const asm = num(getDay(bcDate, false).asm);
  const h = state.profile.height;
  const smi = calcSmi(asm, h);
  const sex = state.profile.sex;
  let msg = '';
  if (asm && !h) msg = '填上身高，就會算四肢骨骼肌指數（SMI）。';
  else if (smi != null) {
    const low = smiLow(smi, sex);
    msg = '四肢骨骼肌指數 SMI ' + smi + ' kg/m²'
      + (low == null ? '（選了性別就會判斷）'
        : low ? '：比參考值（' + (sex === 'm' ? '男性' : '女性') + ' ' + SMI_CUTOFF[sex].toFixed(1) + '）低，肌肉偏少。減重前請先和營養師、醫師討論，蛋白質要吃夠。'
          : '：在參考值（' + (sex === 'm' ? '男性' : '女性') + ' ' + SMI_CUTOFF[sex].toFixed(1) + '）以上 👍');
  }
  $('smiText').textContent = msg;
  $('smiText').classList.toggle('hidden', !msg);
}
/* ---------------- 歡迎（新裝置第一次打開） ---------------- */
// 只在這台裝置沒有任何資料、也沒連結雲端時出現；選過一次就不再出現（meta.welcomed 只存本機）
export function shouldWelcome() {
  return !state.meta.welcomed && !state.meta.cloud.linked && !hasLocalData();
}
export function finishWelcome() {
  state.meta.welcomed = true;
  persistLocal();
  closeScreen();
}
// 設定 → 資料與備份（雲端同步、備份）；已經開著別的頁面時直接疊上去
export function goToCloudSection() {
  openScreen('scr-data');
  const target = cloud.isConfigured() ? $('cloudSection') : $('backupSection');
  setTimeout(() => target.scrollIntoView({ behavior: 'smooth' }), 50);
}
// 桌面捷徑（manifest 的 shortcuts，Android 長按 App 圖示）與網址參數 ?go=water：直接打開那一頁
export const GO_SCREENS = {
  quick: 'scr-food', photo: 'scr-photo', water: 'scr-water', weight: 'scr-weight', sleep: 'scr-sleep',
  food: 'scr-food', manual: 'scr-manual', est: 'scr-photo', exercise: 'scr-exercise', note: 'scr-note',
  ai: 'scr-photo', weekly: 'scr-weekly', bodycomp: 'scr-bodycomp'
};
export function openFromUrl() {
  const params = new URLSearchParams(location.search);
  const go = params.get('go');
  if (!go) return;
  // 拿掉參數：重新整理不會又打開，返回鍵回到首頁
  params.delete('go');
  history.replaceState(null, '', location.pathname + (params.toString() ? '?' + params : '') + location.hash);
  const id = GO_SCREENS[go];
  if (!id) return;
  ui.date = todayStr();
  renderAll();
  if (id === 'scr-food') setFoodMode(go === 'quick' ? 'mine' : 'all');   // 舊捷徑「常吃的」＝我的食物
  openScreen(id);
}

// 綁定事件、填入固定的畫面內容（app.js 啟動時依序呼叫）
export function setup() {
  window.addEventListener('popstate', () => { if (screenStack.length) hideTopScreen(); });
  document.addEventListener('click', (e) => {
    const opener = e.target.closest('[data-screen]');
    if (opener) { openScreen(opener.getAttribute('data-screen')); return; }
    const back = e.target.closest('[data-back]');
    if (back) {
      if (back.hasAttribute('data-saved')) { clearTimeout(persistTimer); persist(); showToast('已儲存 ✓'); }
      closeScreen();
    }
  });
  document.querySelectorAll('[data-limb]').forEach(el => el.addEventListener('input', () => {
    const sum = sumLimbs([...document.querySelectorAll('[data-limb]')].map(x => x.value));
    if (sum == null) return;
    $('bcAsm').value = sum;
    setDayField('asm', sum, bcDate);
    renderBcInfo();
  }));
  $('welcomeCloudBtn').classList.toggle('hidden', !cloud.isConfigured());
  $('welcomeCloudBtn').addEventListener('click', () => {
    if (cloud.isBlockedInAppBrowser()) { $('welcomeInAppWarn').classList.remove('hidden'); return; }
    // 先到雲端區塊再登入，登入失敗的訊息才看得到
    state.meta.welcomed = true;
    persistLocal();
    swapScreen('scr-data');
    setTimeout(() => cloudRun('connect'), 300);
  });
  $('welcomeImportBtn').addEventListener('click', () => {
    $('importJsonInput').click();
    state.meta.welcomed = true;
    persistLocal();
    swapScreen('scr-data');
    setTimeout(() => $('backupSection').scrollIntoView({ behavior: 'smooth' }), 400);
  });
  $('welcomeStartBtn').addEventListener('click', finishWelcome);
  /* ---------------- 啟動 ---------------- */
  document.querySelectorAll('.range-btn').forEach(b => b.addEventListener('click', () => { ui.trendRange = Number(b.getAttribute('data-range')); renderTrends(); }));
}

// 體脂機報告、身體與備註、喝水、運動、步數、睡眠、血壓血糖
// （從 js/app.js 拆出來；app.js 只負責依序啟動）
import { HUNGER_LABELS, MOOD_OPTIONS, BOWEL_LABELS } from '../nutrition.js';
import { calcBmi, healthyWeightRange, bmiCategory, bmiScalePct, waistRisk, waistHipRatio, SLEEP_QUALITY, fmtDuration, daySleep, sleepMinutes } from '../body.js';
import { katchBmr, waterGoal } from '../targets.js';
import { bpText, bpReading, bpAlert, GLUCOSE_KINDS, glucoseText, glucoseReading, glucoseAlert, glucoseKindLabel } from '../vitals.js';
import { $, addDays, esc, fmt, fmtMD, now, num, parseDate, persistSoon, r1, showError, showToast, state, todayStr, ui, uid } from './core.js';
import { renderFeatureTiles, renderSmi, renderTiles, renderWeightHint } from './screens.js';
import { renderMascot } from './buddy.js';
import { setBox } from './ai-scan.js';
/* ---------------- 📊 體脂機報告（一頁填完一張報表；可以選量的日期） ---------------- */
export const BC_FIELDS = ['bodyFat', 'smm', 'bmr', 'asm', 'vfl', 'vfa', 'pa', 'ecw'];
export let bcDate = todayStr();
// 最近一次量體脂機的日期（首頁按鈕的副標題）
export function lastBodyCompDate() {
  return Object.keys(state.days).filter(d => d <= todayStr() && BC_FIELDS.some(f => num(state.days[d][f]) != null)).sort().pop() || null;
}
export function renderBodyComp() {
  $('bcDate').value = bcDate;
  $('bcDate').max = todayStr();
  const d = getDay(bcDate, false);
  document.querySelectorAll('[data-bc]').forEach(el => {
    if (el === document.activeElement) return;
    const v = d[el.getAttribute('data-bc')];
    el.value = v == null ? '' : v;
  });
  document.querySelectorAll('[data-limb]').forEach(x => { x.value = ''; });
  renderBcInfo();
}
// 有體重＋體脂率就算去脂體重和估計的基礎代謝；四肢肌肉量算 SMI
export function renderBcInfo() {
  const d = getDay(bcDate, false);
  const w = num(d.weight), bf = num(d.bodyFat);
  const info = $('bcInfo');
  if (w && bf && bf < 70) {
    const ffm = r1(w * (1 - bf / 100));
    info.textContent = '去脂體重（肌肉、骨骼、水分）約 ' + ffm + ' 公斤，依此估計基礎代謝約 ' + katchBmr(ffm).toLocaleString() + ' kcal' + (num(d.bmr) ? '（報表上是 ' + num(d.bmr).toLocaleString() + '）' : '') + '。';
    info.classList.remove('hidden');
  } else info.classList.add('hidden');
  renderSmi();
}
export function renderBmiCard() {
  const d = getDay(ui.date, false);
  const h = state.profile.height;
  const b = calcBmi(d.weight, h);
  const card = $('bmiCard');
  if (!h) {
    card.innerHTML = '<div class="rounded-2xl bg-sky-50 border border-sky-200 p-3 text-base text-sky-900">填上身高，就會幫你算 BMI 👆</div>';
  } else if (b == null) {
    const r = healthyWeightRange(h);
    card.innerHTML = `<div class="rounded-2xl bg-white border border-stone-200 p-3 text-base text-stone-600">輸入體重後會顯示 BMI。<br><span class="text-sm">身高 ${h} 公分的健康體重：${r.min}–${r.max} 公斤</span></div>`;
  } else {
    const cat = bmiCategory(b);
    const r = healthyWeightRange(h);
    card.innerHTML = `<div class="rounded-2xl bg-white border border-stone-200 p-4 space-y-2">
      <div class="flex items-baseline justify-between gap-2">
        <span class="text-base text-stone-600">BMI</span>
        <span><span class="text-4xl font-bold tabular-nums" style="color:${cat.color}">${b}</span>
        <span class="ml-1.5 px-2.5 py-1 rounded-full text-base font-bold text-white" style="background:${cat.color}">${cat.label}</span></span>
      </div>
      <div class="bmi-scale"><span class="bmi-marker" style="left:${bmiScalePct(b)}%"></span></div>
      <div class="relative h-4 text-xs text-stone-500 tabular-nums">${[[17.5, '18.5'], [45, '24'], [60, '27']].map(([p, t]) => `<span class="absolute -translate-x-1/2" style="left:${p}%">${t}</span>`).join('')}</div>
      <p class="text-sm text-stone-600">健康體重：<b>${r.min}–${r.max} 公斤</b>（BMI 18.5–24）</p>
    </div>`;
  }
  const wr = waistRisk(num(d.waist), state.profile.sex);
  const wt = $('waistRiskText');
  if (wr) {
    wt.textContent = wr.high ? `⚠ 腰圍 ≥ ${wr.limit} 公分，屬於腹部肥胖，要多留意` : `✓ 腰圍在標準內（小於 ${wr.limit} 公分）`;
    wt.className = 'text-sm mt-1.5 font-semibold ' + (wr.high ? 'text-amber-700' : 'text-emerald-700');
  } else {
    wt.textContent = d.waist && !state.profile.sex ? '選了性別，就能判斷腰圍是否超標' : '';
    wt.className = 'text-sm mt-1.5 text-stone-500';
  }
  const whr = waistHipRatio(num(d.waist), num(d.hip), state.profile.sex);
  $('whrText').textContent = whr ? `腰臀比 ${whr.ratio}` + (whr.limit ? (whr.high ? `（偏高，標準 ≤ ${whr.limit}）` : `（標準內，≤ ${whr.limit}）`) : '') : '';
}
// 這天的喝水目標（有設目標才有；有運動會加碼）
export function dayWaterGoal(date) { return waterGoal(state.targets.water, getDay(date, false).exMin); }
export function renderWaterBig() {
  const w = num(getDay(ui.date, false).water) || 0;
  const goal = dayWaterGoal(ui.date);
  $('waterBig').textContent = w.toLocaleString();
  const extra = goal && goal > state.targets.water ? '（含運動 +' + (goal - state.targets.water) + '）' : '';
  $('waterCups').textContent = (w ? '約 ' + r1(w / 250) + ' 杯' : '還沒喝')
    + (goal ? '・目標 ' + goal.toLocaleString() + ' ml' + extra + (w >= goal ? ' ✓ 達成了' : '，還差 ' + (goal - w).toLocaleString() + ' ml') : '');
}
export function renderExercisePresets() {
  const d = getDay(ui.date, false);
  document.querySelectorAll('[data-ex-preset]').forEach(b => b.classList.toggle('is-active', d.exercise === b.getAttribute('data-ex-preset')));
  document.querySelectorAll('[data-exmin]').forEach(b => b.classList.toggle('is-active', String(d.exMin) === b.getAttribute('data-exmin')));
}
// 步數：和醫生、營養師給的下限比
export function renderStepsGoal() {
  const steps = num(getDay(ui.date, false).steps);
  const goal = state.targets.steps;
  const el = $('stepsGoalText');
  if (!goal) { el.className = 'text-base leading-relaxed text-stone-600'; el.textContent = '醫生或營養師有給「每天至少走幾步」的話，可以填在右上 ⚙️ 設定 → 每日目標。'; return; }
  el.className = 'text-base leading-relaxed font-semibold ' + (steps >= goal ? 'text-emerald-700' : 'text-stone-700');
  el.textContent = steps == null ? '每天至少走 ' + fmt(goal) + ' 步' : steps >= goal ? '✓ 達到每天 ' + fmt(goal) + ' 步了，很棒！' : '每天至少 ' + fmt(goal) + ' 步，還差 ' + fmt(goal - steps) + ' 步，飯後散步一下 🚶';
}
/* ---------------- Render：身體與備註 ---------------- */
export function getDay(date, create) {
  if (!state.days[date] && create) state.days[date] = {};
  return state.days[date] || {};
}
export function toggleGroupHTML(map, field, extraClass = '') {
  return Object.entries(map).map(([v, label]) =>
    `<button type="button" data-field="${field}" data-val="${v}" class="toggle-btn ${extraClass}">${label}</button>`).join('');
}
export function renderDayPanel() {
  const d = getDay(ui.date, false);
  document.querySelectorAll('[data-day-num]').forEach(el => {
    if (el === document.activeElement) return;
    const v = d[el.getAttribute('data-day-num')];
    el.value = v == null ? '' : v;
  });
  document.querySelectorAll('[data-day-text]').forEach(el => {
    if (el === document.activeElement) return;
    el.value = d[el.getAttribute('data-day-text')] || '';
  });
  document.querySelectorAll('.toggle-btn[data-field]').forEach(btn => {
    const f = btn.getAttribute('data-field');
    btn.classList.toggle('is-active', d[f] != null && String(d[f]) === btn.getAttribute('data-val'));
  });
}
export function setDayField(field, value, date = ui.date) {
  setTimeout(() => { renderTiles(); renderMascot(); }, 0);
  const d = getDay(date, true);
  if (value === null || value === '' || value === undefined) delete d[field]; else d[field] = value;
  (d._t || (d._t = {}))[field] = now();
  persistSoon();
}
// 昨晚的睡眠記在起床那天（就是目前選的日期），才能和這天吃多少直接比較
export function nightDate() { return ui.date; }
export function lastSleepPattern(before) {
  const k = Object.keys(state.days).filter(x => x < before && state.days[x].sleepBed && state.days[x].sleepWake).sort().pop();
  return k ? { bed: state.days[k].sleepBed, wake: state.days[k].sleepWake } : null;
}
export function renderSleepScreen() {
  const nd = nightDate();
  const night = getDay(nd, false);
  const wd = (s) => fmtMD(s) + '（' + '日一二三四五六'[parseDate(s).getDay()] + '）';
  $('sleepNightLabel').textContent = wd(addDays(nd, -1)) + ' 晚上 → ' + wd(nd) + ' 早上・記在起床這天 ' + fmtMD(nd);
  if ($('sleepBed') !== document.activeElement) $('sleepBed').value = night.sleepBed || '';
  if ($('sleepWake') !== document.activeElement) $('sleepWake').value = night.sleepWake || '';
  const min = num(night.sleepMin);
  $('sleepDur').textContent = min ? fmtDuration(min) : '–';
  const hint = $('sleepHint');
  if (!min) { hint.textContent = '填上床和起床時間，會自動算出時數'; hint.className = 'text-sm mt-1 text-stone-500'; }
  else if (min > 16 * 60) { hint.textContent = '時間好像不太對，確認一下上床／起床時間'; hint.className = 'text-sm mt-1 font-semibold text-rose-600'; }
  else if (min >= 420 && min <= 540) { hint.textContent = '✓ 睡眠充足（建議 7–9 小時）'; hint.className = 'text-sm mt-1 font-semibold text-emerald-700'; }
  else if (min < 360) { hint.textContent = '睡得比較少，今晚早點休息喔'; hint.className = 'text-sm mt-1 font-semibold text-amber-700'; }
  else { hint.textContent = '建議每晚睡 7–9 小時'; hint.className = 'text-sm mt-1 text-stone-500'; }
  document.querySelectorAll('#sleepQGroup [data-sleepq]').forEach(b => b.classList.toggle('is-active', String(night.sleepQ) === b.getAttribute('data-sleepq')));
  $('sleepClearBtn').classList.toggle('hidden', !(night.sleepBed || night.sleepWake || night.sleepQ != null));
  const pat = lastSleepPattern(nd);
  const same = $('sleepSameBtn');
  same.classList.toggle('hidden', !pat || Boolean(night.sleepBed || night.sleepWake));
  if (pat) same.textContent = '跟上次一樣：' + pat.bed + ' 睡、' + pat.wake + ' 起床';
  // 補眠
  const d = getDay(ui.date, false);
  const naps = d.naps || [];
  $('napDateLabel').textContent = '記在 ' + wd(ui.date) + '，可以加好幾次';
  $('napList').innerHTML = naps.length
    ? naps.map(n => `<div class="flex items-center justify-between rounded-xl bg-white border border-stone-200 px-3 py-2">
        <span class="text-base font-semibold text-stone-800">💤 ${fmtDuration(n.min)}</span>
        <button type="button" data-nap-del="${esc(n.id)}" class="px-3 py-1.5 rounded-lg text-sm text-rose-600 hover:bg-rose-50">刪除</button></div>`).join('')
    : '<div class="text-sm text-stone-400">今天還沒有補眠記錄</div>';
  const ts = daySleep(d);
  $('sleepTotalLine').innerHTML = ts.total
    ? fmtMD(ui.date) + ' 共睡 <b>' + fmtDuration(ts.total) + '</b>' + (ts.night && ts.nap ? '（昨晚 ' + fmtDuration(ts.night) + '＋補眠 ' + fmtDuration(ts.nap) + '）' : '')
    : '昨晚的睡眠記在起床這天，補眠也記在當天，兩個加起來就是這天的總睡眠。';
  $('sleepTotalLine').classList.toggle('hidden', false);
}
export function saveNightTimes() {
  const nd = nightDate();
  const bed = $('sleepBed').value;
  const wake = $('sleepWake').value;
  setDayField('sleepBed', bed || null, nd);
  setDayField('sleepWake', wake || null, nd);
  setDayField('sleepMin', sleepMinutes(bed, wake), nd);
  renderSleepScreen();
}
export function addNap(min) {
  if (!min || min <= 0 || min > 600) { showError('請輸入 1–600 分鐘'); return; }
  const naps = [...(getDay(ui.date, false).naps || []), { id: uid('nap'), min: Math.round(min) }];
  setDayField('naps', naps);
  renderSleepScreen();
  showToast('已加入補眠 ' + fmtDuration(min));
}
/* ---------------- 血壓、血糖（js/vitals.js；⚙️ 功能開關打開才出現） ---------------- */
// 每日欄位 bp、glucose：一天好幾次，整個陣列一起換（setDayField 記修改時間）
export const dayLabelText = () => (ui.date === todayStr() ? '今天' : fmtMD(ui.date));
export function readingRows(list, text, attr) {
  return list.length ? list.map(r => `<div class="flex items-center gap-2 bg-white rounded-xl border border-stone-200 p-3">
      <span class="min-w-0 flex-1 text-lg font-semibold text-stone-900 tabular-nums">${esc(text(r))}</span>
      <button type="button" ${attr}="${esc(r.id)}" class="chip-btn chip-lg shrink-0" aria-label="刪除這次">✕</button></div>`).join('')
    : '<p class="text-base text-stone-500">還沒有</p>';
}
export function renderBp() {
  $('bpDayLabel').textContent = dayLabelText();
  const list = getDay(ui.date).bp || [];
  $('bpList').innerHTML = readingRows(list, r => bpText([r]), 'data-bp-del');
}
export let glKind = 'fasting';
export function renderGlucose() {
  $('glKinds').innerHTML = GLUCOSE_KINDS.map(([k, l]) => `<button type="button" data-gl-kind="${k}" class="toggle-btn ${k === glKind ? 'is-active' : ''}">${l}</button>`).join('');
  $('glDayLabel').textContent = dayLabelText();
  const list = getDay(ui.date).glucose || [];
  $('glList').innerHTML = readingRows(list, r => glucoseText([r]), 'data-gl-del');
}

// 別的檔案要改這些變數時用（ES module 只能在宣告的檔案裡重新指定）
export function setBcDate(v) { bcDate = v; return v; }

// 綁定事件、填入固定的畫面內容（app.js 啟動時依序呼叫）
export function setup() {
  document.querySelectorAll('[data-bc]').forEach(el => el.addEventListener('input', () => {
    setDayField(el.getAttribute('data-bc'), num(el.value), bcDate);
    renderBcInfo();
  }));
  $('bcDate').addEventListener('change', () => {
    const v = $('bcDate').value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || v > todayStr()) { $('bcDate').value = bcDate; return; }
    bcDate = v;
    renderBodyComp();
  });
  $('profHeight').addEventListener('input', () => {
    const h = num($('profHeight').value);
    state.profile.height = h && h >= 100 && h <= 230 ? h : null;
    state.profileAt = now();
    persistSoon();
    renderBmiCard();
  });
  $('sexGroup').addEventListener('click', (e) => {
    const b = e.target.closest('[data-sex]');
    if (!b) return;
    const v = b.getAttribute('data-sex');
    state.profile.sex = state.profile.sex === v ? null : v;
    state.profileAt = now();
    persistSoon();
    renderWeightHint();
  });
  ['dayWeight', 'dayWaist'].forEach(id => $(id).addEventListener('input', () => setTimeout(renderBmiCard, 0)));
  document.querySelectorAll('#moreMeasures [data-day-num]').forEach(el => el.addEventListener('input', () => setTimeout(renderBmiCard, 0)));
  $('dayWater').addEventListener('input', renderWaterBig);
  $('exercisePresets').addEventListener('click', (e) => {
    const b = e.target.closest('[data-ex-preset]');
    if (!b) return;
    $('dayExercise').value = b.getAttribute('data-ex-preset');
    setDayField('exercise', $('dayExercise').value);
    renderExercisePresets();
  });
  $('exMinPresets').addEventListener('click', (e) => {
    const b = e.target.closest('[data-exmin]');
    if (!b) return;
    $('dayExMin').value = b.getAttribute('data-exmin');
    setDayField('exMin', Number(b.getAttribute('data-exmin')));
    renderExercisePresets();
  });
  $('dayExercise').addEventListener('input', () => setTimeout(renderExercisePresets, 0));
  $('dayExMin').addEventListener('input', () => setTimeout(renderExercisePresets, 0));
  $('daySteps').addEventListener('input', () => setTimeout(renderStepsGoal, 0));
  $('hungerGroup').innerHTML = toggleGroupHTML(HUNGER_LABELS, 'hunger');
  $('moodGroup').innerHTML = toggleGroupHTML(MOOD_OPTIONS, 'mood', 'mood');
  $('bowelGroup').innerHTML = toggleGroupHTML(BOWEL_LABELS, 'bowel');
  document.querySelectorAll('[data-day-num]').forEach(el => {
    el.addEventListener('input', () => setDayField(el.getAttribute('data-day-num'), num(el.value)));
  });
  document.querySelectorAll('[data-day-text]').forEach(el => {
    el.addEventListener('input', () => setDayField(el.getAttribute('data-day-text'), el.value.trim() ? el.value : null));
  });
  ['hungerGroup', 'moodGroup', 'bowelGroup'].forEach(gid => {
    $(gid).addEventListener('click', (e) => {
      const btn = e.target.closest('.toggle-btn');
      if (!btn) return;
      const f = btn.getAttribute('data-field');
      const v = Number(btn.getAttribute('data-val'));
      const cur = getDay(ui.date, false)[f];
      setDayField(f, cur === v ? null : v);
      renderDayPanel();
    });
  });
  document.querySelectorAll('.water-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const cur = num($('dayWater').value) || 0;
      const v = Math.max(0, Math.min(8000, cur + Number(btn.getAttribute('data-water-add'))));
      $('dayWater').value = v || '';
      setDayField('water', v || null);
      renderWaterBig();
    });
  });
  /* ---------------- 睡眠 ---------------- */
  $('sleepQGroup').innerHTML = Object.entries(SLEEP_QUALITY).map(([v, t]) => {
    const [emo, label] = t.split('|');
    return `<button type="button" data-sleepq="${v}" class="toggle-btn flex flex-col items-center gap-0.5 py-2"><span class="text-2xl leading-none">${emo}</span><span class="text-xs">${label}</span></button>`;
  }).join('');
  ['sleepBed', 'sleepWake'].forEach(id => {
    $(id).addEventListener('change', saveNightTimes);
    $(id).addEventListener('blur', saveNightTimes);
  });
  $('sleepSameBtn').addEventListener('click', () => {
    const pat = lastSleepPattern(nightDate());
    if (!pat) return;
    $('sleepBed').value = pat.bed;
    $('sleepWake').value = pat.wake;
    saveNightTimes();
  });
  $('sleepQGroup').addEventListener('click', (e) => {
    const b = e.target.closest('[data-sleepq]');
    if (!b) return;
    const v = Number(b.getAttribute('data-sleepq'));
    const cur = getDay(nightDate(), false).sleepQ;
    setDayField('sleepQ', cur === v ? null : v, nightDate());
    renderSleepScreen();
  });
  $('sleepClearBtn').addEventListener('click', () => {
    const nd = nightDate();
    ['sleepBed', 'sleepWake', 'sleepMin', 'sleepQ'].forEach(f => setDayField(f, null, nd));
    $('sleepBed').value = '';
    $('sleepWake').value = '';
    renderSleepScreen();
  });
  document.querySelectorAll('[data-nap]').forEach(b => b.addEventListener('click', () => addNap(Number(b.getAttribute('data-nap')))));
  $('napAddBtn').addEventListener('click', () => { addNap(num($('napCustom').value)); $('napCustom').value = ''; });
  $('napList').addEventListener('click', (e) => {
    const b = e.target.closest('[data-nap-del]');
    if (!b) return;
    const naps = (getDay(ui.date, false).naps || []).filter(n => n.id !== b.getAttribute('data-nap-del'));
    setDayField('naps', naps.length ? naps : null);
    renderSleepScreen();
  });
  $('bpAddBtn').addEventListener('click', () => {
    const { reading, error } = bpReading({ sys: $('bpSys').value, dia: $('bpDia').value, pulse: $('bpPulse').value, t: $('bpTime').value }, uid('bp'));
    if (error) { setBox('bpNote', 'err', error); return; }
    setDayField('bp', [...(getDay(ui.date).bp || []), reading].sort((a, b) => String(a.t).localeCompare(String(b.t))));
    const alert = bpAlert(reading);
    setBox('bpNote', alert ? (alert.level === 'urgent' ? 'err' : 'info') : 'ok', '記下來了：' + reading.sys + '/' + reading.dia + (alert ? '\n' + alert.text : ''));
    ['bpSys', 'bpDia', 'bpPulse'].forEach(x => { $(x).value = ''; });
    renderBp();
    renderFeatureTiles();
  });
  $('bpList').addEventListener('click', (e) => {
    const b = e.target.closest('[data-bp-del]');
    if (!b) return;
    const next = (getDay(ui.date).bp || []).filter(r => r.id !== b.getAttribute('data-bp-del'));
    setDayField('bp', next.length ? next : null);
    renderBp();
    renderFeatureTiles();
  });
  $('glKinds').addEventListener('click', (e) => {
    const b = e.target.closest('[data-gl-kind]');
    if (!b) return;
    glKind = b.getAttribute('data-gl-kind');
    renderGlucose();
  });
  $('glAddBtn').addEventListener('click', () => {
    const { reading, error } = glucoseReading({ kind: glKind, v: $('glValue').value, t: $('glTime').value }, uid('gl'));
    if (error) { setBox('glNote', 'err', error); return; }
    setDayField('glucose', [...(getDay(ui.date).glucose || []), reading].sort((a, b) => String(a.t).localeCompare(String(b.t))));
    const alert = glucoseAlert(reading);
    setBox('glNote', alert ? 'err' : 'ok', '記下來了：' + glucoseKindLabel(reading.kind) + ' ' + reading.v + (alert ? '\n' + alert.text : ''));
    $('glValue').value = '';
    renderGlucose();
    renderFeatureTiles();
  });
  $('glList').addEventListener('click', (e) => {
    const b = e.target.closest('[data-gl-del]');
    if (!b) return;
    const next = (getDay(ui.date).glucose || []).filter(r => r.id !== b.getAttribute('data-gl-del'));
    setDayField('glucose', next.length ? next : null);
    renderGlucose();
    renderFeatureTiles();
  });
}

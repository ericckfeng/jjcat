// ⚙️ 設定、每日目標、每餐份數分配、依體重試算、字體、版本與我的裝置
// （從 js/app.js 拆出來；app.js 只負責依序啟動）
import { initMacroDraft, renderMacroPlan, macroFromGrams, macroToSave, macroDraft, recordPlan } from './macro-plan.js';
import * as cloud from '../cloud.js';
import { MEAL_META, EX_META, EX_KEYS, MACRO_KEYS } from '../nutrition.js';
import { rollingAverage, latestSmi, smiLow } from '../body.js';
import { mealGap, gapMessage, splitDaily } from '../meals.js';
import { parseLatest, APP_REV, deviceName, deviceRecord, upsertDevice, minRevToWrite, deviceRows, APP_LABEL } from '../version.js';
import { ageFrom, ACTIVITY, latestInbodyBmr, latestBodyComp, katchBmr, GOALS, PROTEIN, calcBmr, calcTargets, targetWeightFromBodyFat, BODY_FAT_LIMIT } from '../targets.js';
import { FEATURES, featureOn } from '../features.js';
import { $, cleanEx, deriveFromEx, esc, fmt, fmtMD, now, num, openConfirm, openModal, persist, persistLocal, r1, showError, showToast, state, todayStr, tombstone, ui } from './core.js';
import { closeScreen, openScreen, screenStack } from './screens.js';
import { renderAll } from './today.js';
import { kcalChart, renderTrends, weightChart } from './trends.js';
import { palsOn } from './buddy.js';
/* ---------------- 版本：有沒有新版、我的裝置 ---------------- */
// 網站上的 version.json 是目前最新版；比這一版新就在首頁提示更新
export let latest = null;
export let latestCheckedAt = 0;
export async function checkLatest(force = false) {
  if (location.protocol === 'file:') return;
  if (!force && Date.now() - latestCheckedAt < 30 * 60 * 1000) return;
  latestCheckedAt = Date.now();
  try {
    const res = await fetch('version.json', { cache: 'no-store' });
    if (res.ok) latest = parseLatest(await res.json());
  } catch (e) { /* 離線：當作沒檢查到 */ }
  renderUpdateBanner();
  if (screenStack.includes('scr-about')) renderAbout();
}
export const hasNewer = () => Boolean(latest && latest.rev > APP_REV);
export const syncBlocked = () => (Number(state.meta.cloud.blockedRev) || 0) > APP_REV;
export function renderUpdateBanner() {
  const show = hasNewer() || syncBlocked();
  $('updateBanner').classList.toggle('hidden', !show);
  if (!show) return;
  $('updateBannerText').textContent = syncBlocked()
    ? '雲端的資料是新版 App 存的，這台要更新才能繼續同步（資料都還在）。'
    : '有新版本（' + (latest.ver || 'Rev. ' + latest.rev) + '），按「更新」就好，記的資料不會不見。';
}
export async function updateApp() {
  try {
    const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration();
    if (reg) await reg.update();
  } catch (e) { /* ignore */ }
  location.reload();
}
export const myDeviceName = () => state.meta.deviceName || deviceName(navigator.userAgent, navigator.maxTouchPoints || 0);
// 雲端記錄這台的版本（同步時順便更新；版本、名字沒變就一天最多一次）
export function refreshDevice() {
  let changed = false;
  const rec = deviceRecord(state.devices, { id: state.meta.deviceId, name: myDeviceName() });
  if (rec) { state.devices = upsertDevice(state.devices, rec); changed = true; }
  const mr = minRevToWrite(state.minRev);
  if (mr) { state.minRev = mr; changed = true; }
  return changed;
}
export function renderAbout() {
  $('appVersionText').textContent = '版本 ' + APP_VERSION;
  const el = $('appLatestText');
  el.className = 'text-lg font-semibold ' + (hasNewer() || syncBlocked() ? 'text-amber-700' : latest ? 'text-emerald-700' : 'text-stone-500');
  el.textContent = syncBlocked() ? '⚠ 雲端資料需要 Rev. ' + state.meta.cloud.blockedRev + ' 以上，請更新'
    : hasNewer() ? '⚠ 有新版本：' + (latest.ver ? latest.ver + '（Rev. ' + latest.rev + '）' : 'Rev. ' + latest.rev)
    : latest ? '✓ 已經是最新版'
    : navigator.onLine === false ? '沒有網路，等連上網再檢查有沒有新版' : '正在檢查有沒有新版…';
  $('aboutUpdateBtn').classList.toggle('hidden', !(hasNewer() || syncBlocked()));
  const linked = cloud.isConfigured() && state.meta.cloud.linked;
  const rows = linked ? deviceRows(state.devices, { myId: state.meta.deviceId, latestRev: latest && latest.rev, now: now() }) : [];
  rows.forEach(r => { if (r.mine) r.name = myDeviceName(); });   // 剛改的名字馬上顯示（雲端下次同步才更新）
  $('devicesNote').textContent = linked
    ? '每一台同步時會記下自己的版本。沒出現在這裡的裝置，代表還沒更新到 Rev. 39 以後的版本，或還沒同步過：請在那台連網打開 App。'
    : '連結 Google 雲端同步後，這裡會列出每一台手機、電腦用的版本。';
  $('devicesList').innerHTML = rows.map(r => {
    const when = r.mine ? '這台' : r.days === 0 ? '今天同步' : r.days + ' 天前同步';
    const st = r.state === 'ok' ? '<span class="text-emerald-700 font-bold">✓ 最新</span>'
      : r.state === 'old' ? '<span class="text-amber-700 font-bold">⚠ 要更新</span>' : '';
    return `<div class="rounded-xl border ${r.state === 'old' ? 'border-amber-300 bg-amber-50' : 'border-stone-200'} p-3">
      <div class="flex items-center gap-2 flex-wrap"><span class="text-lg font-bold text-stone-900 break-all">${esc(r.name)}</span><span class="text-base text-stone-500">${when}</span><span class="ml-auto">${st}</span></div>
      <div class="flex items-center gap-2"><span class="text-base text-stone-700 tabular-nums">${esc(r.ver ? r.ver + '（Rev. ' + r.rev + '）' : 'Rev. ' + r.rev)}</span>${r.mine ? '' : `<button type="button" data-remove-device="${esc(r.id)}" class="ml-auto px-3 py-1 rounded-lg text-base text-stone-500 underline">移除</button>`}</div>
    </div>`;
  }).join('');
  $('deviceNameInput').value = state.meta.deviceName || '';
  $('deviceNameInput').placeholder = deviceName(navigator.userAgent);
}
/* ---------------- ⚙️ 設定 ---------------- */
// 版本號取自 index.html 載入 app.js 的 ?v=N（發佈時本來就要加 1，不用另外改）
export const APP_VERSION = APP_LABEL;
export function renderSettings() {
  const pr = state.profile;
  const age = ageFrom(pr.birthYear);
  $('setProfileSub').textContent = [pr.name, pr.sex === 'm' ? '男' : pr.sex === 'f' ? '女' : '', age ? age + ' 歲' : '', pr.height ? pr.height + ' 公分' : '']
    .filter(Boolean).join('・') || '名字、性別、出生年、身高';
  const t = state.targets;
  $('setTargetsSub').textContent = '每天 ' + (t.kcal || 1800).toLocaleString() + ' kcal' + (t.steps ? '・走 ' + t.steps.toLocaleString() + ' 步' : '') + (t.mealEx ? '・有每餐份數' : '') + (t.calc ? '・依體重試算' : '');
  $('setFeaturesSub').textContent = '字體 ' + FONT_SIZES[FONT_SIZES[state.meta.fontSize] ? state.meta.fontSize : 'l'].label
    + '・角色 ' + (Object.entries({ sprout: '小芽', cat: '小貓', doc: '營養師' }).filter(([k]) => palsOn()[k]).map(([, v]) => v).join('、') || '關') + '・熱量銀行 ' + (t.bank ? '開' : '關')
    + (() => { const on = FEATURES.filter(f => featureOn(state.profile, f.key)).length; return '・首頁記錄 ' + on + '/' + FEATURES.length + ' 項'; })();
  const c = state.meta.cloud;
  $('setDataSub').textContent = cloud.isConfigured() && c.linked ? '雲端同步：已連結' + (c.email ? '（' + c.email + '）' : '') : '雲端同步、下載備份、匯入、匯出 CSV';
  $('setAboutSub').textContent = '版本 ' + APP_VERSION + '・隱私權政策・資料來源';
}
// 我的基本資料
export const pfDraft = { sex: null, activity: 'low' };
export function renderProfileScreen() {
  const pr = state.profile;
  pfDraft.sex = pr.sex || null;
  pfDraft.activity = pr.activity || 'low';
  $('profileName').value = pr.name || '';
  $('pfBirthYear').value = pr.birthYear || '';
  $('pfHeight').value = pr.height || '';
  $('sugarCareToggle').checked = Boolean(pr.sugarCare);
  renderProfileChoices();
}
export function renderProfileChoices() {
  document.querySelectorAll('[data-pf-sex]').forEach(b => b.classList.toggle('is-active', b.getAttribute('data-pf-sex') === pfDraft.sex));
  $('pfActivity').innerHTML = choiceHTML('data-pf-act', ACTIVITY, pfDraft.activity);
}
// 功能開關與字體：按下去就生效
export function renderFeatures() {
  const cur = FONT_SIZES[state.meta.fontSize] ? state.meta.fontSize : 'l';
  $('fontSizeGroup').innerHTML = Object.entries(FONT_SIZES).map(([k, f]) =>
    `<button type="button" data-font="${k}" class="toggle-btn ${k === cur ? 'is-active' : ''}" style="font-size:${f.px}px">${f.label}</button>`).join('');
  const pals = palsOn();
  $('mascotToggle').checked = pals.sprout;
  $('catToggle').checked = pals.cat;
  $('docToggle').checked = pals.doc;
  $('bankToggle').checked = Boolean(state.targets.bank);
  $('featureToggles').innerHTML = FEATURES.map(f => `<label class="flex items-start gap-3 py-1"><input type="checkbox" data-feature-toggle="${f.key}" class="big-check mt-1" ${featureOn(state.profile, f.key) ? 'checked' : ''} /><span>${esc(f.label)}</span></label>`).join('');
}
/* ---------------- 每餐份數分配／這一餐還差什麼 ---------------- */
export const MEALEX_MEALS = ['breakfast', 'lunch', 'dinner', 'snack'];
export function mealTarget(meal) { return (state.targets.mealEx || {})[meal] || null; }
export function mealGapFor(date, meal) {
  return mealGap((state.logs[date] || []).filter(i => i.meal === meal), mealTarget(meal));
}
// 記完一餐時附在提示後面的一句（有設目標、還有缺才有）
export function gapHint(meal) {
  const m = gapMessage(mealGapFor(ui.date, meal), MEAL_META[meal].label);
  return m && !mealGapFor(ui.date, meal).done ? '。' + m.short : '';
}
// 首頁每一餐標題下面那一行
export function mealGapHTML(meal) {
  const g = mealGapFor(ui.date, meal);
  if (!g) return '';
  const overKeys = new Set(g.over.map(o => o.k));
  const chips = Object.keys(g.target).map(k => {
    const over = overKeys.has(k);   // 全穀、豆魚蛋肉、油脂吃多了：不打勾，用黃色
    const ok = !over && g.have[k] >= g.target[k] - 0.25;
    return `<span class="inline-block mr-2 whitespace-nowrap ${over ? 'text-amber-700' : ok ? 'text-emerald-700' : 'text-stone-700'}">${EX_META[k].short} ${fmt(g.have[k], 1)}/${fmt(g.target[k], 1)}${ok ? ' ✓' : ''}</span>`;
  }).join('');
  const m = gapMessage(g, MEAL_META[meal].label);
  return `<div data-meal-gap="${meal}" class="px-4 py-2.5 bg-sky-50 border-b border-sky-100 text-base leading-relaxed space-y-1">
    <div class="font-semibold tabular-nums">${chips}</div>
    <div class="text-sky-900">${esc(m.short)}</div>
    ${m.over ? `<div class="text-amber-800">${esc(m.over)}</div>` : ''}
    ${m.unknown ? `<div class="text-sm text-stone-500">${esc(m.unknown)}</div>` : ''}
  </div>`;
}
// 設定頁
export function renderMealEx() {
  const me = state.targets.mealEx || {};
  $('mealExCards').innerHTML = MEALEX_MEALS.map(meal => `<div class="rounded-2xl bg-white border border-stone-200 p-3 space-y-2">
      <div class="text-lg font-bold text-stone-800">${MEAL_META[meal].label}</div>
      <div class="grid grid-cols-3 gap-2 items-end">${EX_KEYS.map(k => `<label class="block"><span class="block text-sm text-stone-600">${EX_META[k].emoji} ${EX_META[k].short}</span>
        <input data-mealex="${meal}:${k}" type="number" inputmode="decimal" step="any" min="0" max="20" class="field text-center tabular-nums" placeholder="份" value="${me[meal] && me[meal][k] ? me[meal][k] : ''}" /></label>`).join('')}</div>
    </div>`).join('');
  $('mealExSplitBtn').classList.toggle('hidden', !EX_KEYS.some(k => state.targets.ex && state.targets.ex[k]));
  renderMealExSum();
}
export function readMealEx() {
  const out = {};
  document.querySelectorAll('[data-mealex]').forEach(el => {
    const [meal, k] = el.getAttribute('data-mealex').split(':');
    const v = num(el.value);
    if (v > 0) (out[meal] || (out[meal] = {}))[k] = r1(v);
  });
  return out;
}
export function renderMealExSum() {
  const me = readMealEx();
  const daily = state.targets.ex || {};
  const rows = EX_KEYS.map(k => {
    const sum = r1(MEALEX_MEALS.reduce((s, meal) => s + ((me[meal] && me[meal][k]) || 0), 0));
    const d = daily[k] || 0;
    if (!sum && !d) return '';
    const diff = d && Math.abs(sum - d) >= 0.3;
    return `<div class="${diff ? 'text-amber-800' : ''}">${EX_META[k].emoji} ${EX_META[k].short}：各餐加起來 ${fmt(sum, 1)} 份${d ? '，每日目標 ' + fmt(d, 1) + ' 份' + (diff ? '（不一樣）' : ' ✓') : ''}</div>`;
  }).join('');
  $('mealExSum').innerHTML = rows || '<div class="text-stone-500">還沒有填</div>';
}
/* ---------------- 依體重試算目標 ---------------- */
export const calcDraft = { sex: null, activity: 'low', goal: 'slow', protein: 1.2, inbody: null, comp: null, bmrSrc: 'formula' };
// 試算用的體重：最近 7 天平均；7 天內沒量就用最後一次
export function currentWeight() {
  const avg = rollingAverage(state.days, 'weight', [todayStr()])[0];
  if (avg != null) return { w: avg, note: '最近 7 天平均' };
  const k = Object.keys(state.days).filter(d => num(state.days[d].weight) != null).sort().pop();
  return k ? { w: num(state.days[k].weight), note: fmtMD(k) + ' 量的' } : null;
}
export function choiceHTML(attr, items, active) {
  return items.map(i => `<button type="button" ${attr}="${i.key}" class="choice-btn ${String(i.key) === String(active) ? 'is-active' : ''}"><span class="c-t">${esc(i.label)}</span><span class="c-s">${esc(i.sub || i.steps)}</span></button>`).join('');
}
export function initCalc() {
  const pr = state.profile;
  const c = state.targets.calc || {};
  calcDraft.sex = pr.sex || null;
  calcDraft.activity = pr.activity || c.activity || 'low';
  calcDraft.goal = c.goal || 'slow';
  calcDraft.protein = c.protein || 1.2;
  // 基礎代謝來源：體脂機顯示的 > 用去脂體重算的 > 公式（上次選過的優先）
  calcDraft.inbody = latestInbodyBmr(state.days, todayStr());
  calcDraft.comp = latestBodyComp(state.days, todayStr());
  const avail = [calcDraft.inbody && 'inbody', calcDraft.comp && 'ffm', 'formula'].filter(Boolean);
  calcDraft.bmrSrc = avail.includes(c.bmrSource) ? c.bmrSource : avail[0];
  $('calcTargetFat').value = state.targets.bodyFat || '';
  $('calcBirthYear').value = pr.birthYear || '';
  $('calcHeight').value = pr.height || '';
  const cw = currentWeight();
  $('calcWeight').value = cw ? cw.w : '';
  $('calcWeightNote').textContent = cw ? '體重用' + cw.note + '，可以改' : '還沒量過體重，請填目前體重';
}
export function calcInput() {
  return {
    sex: calcDraft.sex, weight: num($('calcWeight').value), height: num($('calcHeight').value),
    age: ageFrom(num($('calcBirthYear').value)),
    activity: calcDraft.activity, goal: calcDraft.goal, protein: calcDraft.protein,
    measuredBmr: calcDraft.bmrSrc === 'inbody' && calcDraft.inbody ? calcDraft.inbody.value
      : calcDraft.bmrSrc === 'ffm' && calcDraft.comp ? katchBmr(calcDraft.comp.ffm) : null,
    measuredSource: calcDraft.bmrSrc
  };
}
export function renderCalc() {
  document.querySelectorAll('[data-calc-sex]').forEach(b => b.classList.toggle('is-active', b.getAttribute('data-calc-sex') === calcDraft.sex));
  $('calcActivity').innerHTML = choiceHTML('data-calc-act', ACTIVITY, calcDraft.activity);
  $('calcGoal').innerHTML = choiceHTML('data-calc-goal', GOALS, calcDraft.goal);
  $('calcProtein').innerHTML = choiceHTML('data-calc-prot', PROTEIN, calcDraft.protein);
  const inp = calcInput();
  const ib = calcDraft.inbody;
  const comp = calcDraft.comp;
  $('calcBmrWrap').classList.toggle('hidden', !ib && !comp);
  $('calcBcLink').classList.toggle('hidden', Boolean(ib || comp));
  if (ib || comp) {
    const fb = calcBmr({ ...inp, measuredBmr: null });
    $('calcBmrSrc').innerHTML = choiceHTML('data-calc-bmr', [
      ib && { key: 'inbody', label: '用體脂機量的 ' + ib.value.toLocaleString() + ' kcal', sub: fmtMD(ib.date) + ' 量的，依肌肉量計算，最準' },
      comp && { key: 'ffm', label: '用體脂率算 ' + katchBmr(comp.ffm).toLocaleString() + ' kcal', sub: fmtMD(comp.date) + ' 體重 ' + comp.weight + ' kg、體脂 ' + comp.bodyFat + '%，去脂體重 ' + comp.ffm + ' kg' },
      { key: 'formula', label: '用公式估算' + (fb ? ' ' + fb.toLocaleString() + ' kcal' : ''), sub: '依體重、身高、年齡、性別估算' }
    ].filter(Boolean), calcDraft.bmrSrc);
  }
  renderCalcFat();
  const t = calcTargets(inp);
  $('calcApplyBtn').disabled = !t;
  if (!t) {
    const miss = (inp.measuredBmr ? [!inp.weight && '體重'] : [!inp.sex && '性別', !inp.age && '出生年', !inp.height && '身高', !inp.weight && '體重']).filter(Boolean);
    $('calcResult').innerHTML = `<div class="text-base text-stone-500">請填${miss.join('、')}，就會算出建議</div>`;
    return;
  }
  const g = GOALS.find(x => x.key === inp.goal);
  const row = (label, v, unit) => `<div class="flex justify-between items-baseline text-lg"><span class="text-stone-600">${label}</span><span class="font-bold text-stone-900 tabular-nums">${v.toLocaleString()} ${unit}</span></div>`;
  $('calcResult').innerHTML = `
    <div class="text-center"><div class="text-base text-stone-500">每天建議吃</div><span class="text-4xl font-bold text-emerald-700 tabular-nums">${t.kcal.toLocaleString()}</span> <span class="text-lg text-stone-600">kcal</span></div>
    <div class="text-sm text-stone-500 text-center">基礎代謝 ${t.bmr.toLocaleString()}${{ inbody: '（體脂機）', ffm: '（依體脂率）' }[t.bmrSource] || ''}・每天約消耗 ${t.tdee.toLocaleString()}${g.deficit ? '・少吃 ' + g.deficit : ''}</div>
    ${t.floored ? `<div class="rounded-xl bg-sky-50 text-sky-900 p-2 text-sm leading-relaxed">為了安全，熱量不會低於基礎代謝和 1,200 kcal，所以用 ${t.kcal.toLocaleString()} kcal。想減得更快，可以多走路、多活動。</div>` : ''}
    ${row('蛋白質', t.p, 'g')}${row('脂肪', t.f, 'g')}${row('碳水', t.c, 'g')}${row('喝水', t.water, 'ml')}
    ${t.adjusted ? '<div class="text-sm text-stone-500">熱量不多，蛋白質和脂肪已調低一點，留一些碳水。</div>' : ''}
    ${(() => {
      const sm = latestSmi(state.days, todayStr(), num($('calcHeight').value) || state.profile.height);
      if (!sm || !smiLow(sm.smi, inp.sex || state.profile.sex) || inp.goal === 'keep') return '';
      return `<div class="rounded-xl bg-amber-50 text-amber-900 p-2 text-sm leading-relaxed">${fmtMD(sm.date)} 的四肢骨骼肌指數 ${sm.smi} kg/m² 偏低（肌肉偏少）。不建議積極減重，可以先選「維持體重」、蛋白質選高一點，並和營養師、醫師討論。</div>`;
    })()}
    <div class="text-sm text-stone-500 leading-relaxed">有運動的那天，喝水每 30 分鐘多 250 ml。心臟、腎臟需要限水的人，請照醫師說的量。</div>`;
}
// 用目標體脂率訂目標體重（有體重＋體脂率才顯示）
export function calcFatTarget() {
  const comp = calcDraft.comp;
  return comp ? targetWeightFromBodyFat(comp.ffm, num($('calcTargetFat').value)) : null;
}
export function renderCalcFat() {
  const comp = calcDraft.comp;
  $('calcFatWrap').classList.toggle('hidden', !comp);
  if (!comp) return;
  const lim = BODY_FAT_LIMIT[calcDraft.sex];
  $('calcFatInfo').textContent = fmtMD(comp.date) + ' 體脂率 ' + comp.bodyFat + '%，去脂體重（肌肉、骨骼、水分）' + comp.ffm + ' kg。'
    + (lim ? '一般建議' + (calcDraft.sex === 'm' ? '男性' : '女性') + '體脂率低於 ' + lim + '%。' : '');
  const tw = calcFatTarget();
  $('calcFatResult').textContent = tw
    ? '肌肉維持不變的話，目標體重約 ' + tw + ' kg（比現在' + (tw < comp.weight ? '少 ' : '多 ') + r1(Math.abs(comp.weight - tw)) + ' kg）。按下面的按鈕會一起存成目標體重。'
    : '填了就會算出目標體重。';
}
export function applyCalc() {
  const inp = calcInput();
  const t = calcTargets(inp);
  if (!t) return;
  // 性別、出生年、身高、活動量存進個人資料（BMI 等也會用到）；用 InBody 時沒填的就保留原本的
  const keep = (v, old) => (v == null || v === '' ? (old ?? null) : v);
  const pr = { ...state.profile, sex: keep(inp.sex, state.profile.sex), height: keep(inp.height, state.profile.height), birthYear: keep(num($('calcBirthYear').value), state.profile.birthYear), activity: inp.activity };
  if (['sex', 'height', 'birthYear', 'activity'].some(k => pr[k] !== state.profile[k])) { state.profile = pr; state.profileAt = now(); }
  state.targets = {
    ...state.targets, kcal: t.kcal, p: t.p, c: t.c, f: t.f, water: t.water,
    calc: { at: now(), weight: inp.weight, activity: inp.activity, goal: inp.goal, protein: inp.protein, bmrSource: t.bmrSource, bmr: t.bmr }
  };
  delete state.targets.macroPct;   // 試算的克數是另外算的：配比從克數重新算
  const tw = calcFatTarget();
  if (tw) { state.targets.weight = tw; state.targets.bodyFat = num($('calcTargetFat').value); }
  state.targetsAt = now();
  recordPlan();
  persist();
  renderAll();
  fillTargetFields();   // 底下的每日目標頁換成新的數字
  closeScreen();
  showToast('已設定目標：每天 ' + t.kcal.toLocaleString() + ' kcal');
}
/* ---------------- 事件：目標設定 ---------------- */
// 每日目標頁（右上「目標」或設定 → 每日目標）
export function fillTargetFields() {
  const t = state.targets;
  $('tgt-kcal').value = t.kcal;
  MACRO_KEYS.forEach(k => { $('tgt-' + k).value = t[k] ?? ''; });
  EX_KEYS.forEach(k => { $('tgt-ex-' + k).value = (t.ex && t.ex[k]) ?? ''; });
  initMacroDraft();
  $('tgt-weight').value = t.weight ?? '';
  $('tgt-water').value = t.water ?? '';
  $('tgt-steps').value = t.steps ?? '';
}
/* ---------------- 字體大小 ---------------- */
export const FONT_SIZES = { m: { px: 16, label: '標準' }, l: { px: 18, label: '大' }, xl: { px: 20, label: '特大' } };
export function applyFontSize() {
  const key = FONT_SIZES[state.meta.fontSize] ? state.meta.fontSize : 'l';
  document.documentElement.style.fontSize = FONT_SIZES[key].px + 'px';
  $('fontSizeLabel').textContent = FONT_SIZES[key].label;
  if (kcalChart || weightChart) { if (ui.tab === 'trends') renderTrends(); }
}

// 綁定事件、填入固定的畫面內容（app.js 啟動時依序呼叫）
export function setup() {
  document.addEventListener('click', (e) => { if (e.target.closest('[data-update-app]')) updateApp(); });
  $('deviceNameInput').addEventListener('change', (e) => {
    const v = e.target.value.trim().slice(0, 20);
    if (v) state.meta.deviceName = v; else delete state.meta.deviceName;
    persist();   // 下次同步時更新雲端上這台的名字
    renderAbout();
  });
  $('devicesList').addEventListener('click', (e) => {
    const b = e.target.closest('[data-remove-device]');
    if (!b) return;
    const id = b.getAttribute('data-remove-device');
    const d = (state.devices || []).find(x => x.id === id);
    openConfirm('移除這台裝置', '「' + (d ? d.name : '裝置') + '」不再用了才移除（例如換手機）。那台如果之後又同步，會自動回到清單。不會刪除任何飲食記錄。', () => {
      state.devices = (state.devices || []).filter(x => x.id !== id);
      tombstone('devices:' + id);
      persist();
      renderAbout();
    }, '移除');
  });
  $('scr-profile').addEventListener('click', (e) => {
    const sx = e.target.closest('[data-pf-sex]');
    const act = e.target.closest('[data-pf-act]');
    if (sx) pfDraft.sex = pfDraft.sex === sx.getAttribute('data-pf-sex') ? null : sx.getAttribute('data-pf-sex');
    else if (act) pfDraft.activity = act.getAttribute('data-pf-act');
    else return;
    renderProfileChoices();
  });
  $('profileSaveBtn').addEventListener('click', () => {
    const h = num($('pfHeight').value);
    const by = num($('pfBirthYear').value);
    if (h && (h < 100 || h > 230)) { showError('身高請填 100～230 公分'); return; }
    if (by && !ageFrom(by)) { showError('出生年好像不對，請再看一下'); return; }
    const next = { ...state.profile, name: $('profileName').value.trim(), sex: pfDraft.sex, height: h || null, birthYear: by || null, activity: pfDraft.activity };
    if ($('sugarCareToggle').checked) next.sugarCare = true; else delete next.sugarCare;
    const changed = ['name', 'sex', 'height', 'birthYear', 'activity', 'sugarCare'].some(k => (next[k] ?? null) !== (state.profile[k] ?? null));
    if (changed) { state.profile = next; state.profileAt = now(); persist(); }
    renderAll();
    closeScreen();
    showToast(changed ? '已儲存基本資料' : '沒有變更');
  });
  // 功能開關存在基本資料（profile.features），跟著同步到自己的其他裝置
  $('featureToggles').addEventListener('change', (e) => {
    const c = e.target.closest('[data-feature-toggle]');
    if (!c) return;
    state.profile = { ...state.profile, features: { ...(state.profile.features || {}), [c.getAttribute('data-feature-toggle')]: c.checked } };
    state.profileAt = now();
    persist();
    renderAll();
  });
  $('fontSizeGroup').addEventListener('click', (e) => {
    const b = e.target.closest('[data-font]');
    if (!b) return;
    state.meta.fontSize = b.getAttribute('data-font');
    persistLocal();
    applyFontSize();
    renderFeatures();
  });
  // 三個角色各自勾選；小貓、營養師一旦動過就各自記住，不再跟著小芽
  [['mascotToggle', 'mascot'], ['catToggle', 'cat'], ['docToggle', 'doc']].forEach(([id, key]) => $(id).addEventListener('change', () => {
    const cur = palsOn();
    state.meta.cat = cur.cat;
    state.meta.doc = cur.doc;
    state.meta[key] = $(id).checked;
    persistLocal();
    renderAll();
  }));
  $('bankToggle').addEventListener('change', () => {
    const next = { ...state.targets };
    if ($('bankToggle').checked) next.bank = true; else delete next.bank;
    state.targets = next;
    state.targetsAt = now();
    persist();
    renderAll();
    showToast($('bankToggle').checked ? '已開啟熱量銀行' : '已關閉熱量銀行');
  });
  $('mealExCards').addEventListener('input', renderMealExSum);
  $('mealExSplitBtn').addEventListener('click', () => {
    const daily = state.targets.ex || {};
    EX_KEYS.forEach(k => {
      const parts = splitDaily(daily[k] || 0);
      ['breakfast', 'lunch', 'dinner'].forEach((meal, i) => {
        document.querySelector(`[data-mealex="${meal}:${k}"]`).value = parts[i] || '';
      });
    });
    renderMealExSum();
    showToast('已平均分到三餐，可以再照營養師的單子調整');
  });
  $('mealExSaveBtn').addEventListener('click', () => {
    const me = readMealEx();
    const next = { ...state.targets };
    if (Object.keys(me).length) next.mealEx = me; else delete next.mealEx;
    state.targets = next;
    state.targetsAt = now();
    persist();
    renderAll();
    closeScreen();
    showToast(Object.keys(me).length ? '已儲存每餐份數，記完一餐就會告訴你還差什麼' : '已清除每餐份數');
  });
  $('openMealExBtn').addEventListener('click', () => openScreen('scr-mealex'));
  $('calcTargetFat').addEventListener('input', renderCalcFat);
  $('openCalcBtn').addEventListener('click', () => openScreen('scr-calc'));
  $('scr-calc').addEventListener('click', (e) => {
    const sex = e.target.closest('[data-calc-sex]');
    const act = e.target.closest('[data-calc-act]');
    const goal = e.target.closest('[data-calc-goal]');
    const prot = e.target.closest('[data-calc-prot]');
    const bmr = e.target.closest('[data-calc-bmr]');
    if (bmr) calcDraft.bmrSrc = bmr.getAttribute('data-calc-bmr');
    else if (sex) calcDraft.sex = sex.getAttribute('data-calc-sex');
    else if (act) calcDraft.activity = act.getAttribute('data-calc-act');
    else if (goal) calcDraft.goal = goal.getAttribute('data-calc-goal');
    else if (prot) calcDraft.protein = Number(prot.getAttribute('data-calc-prot'));
    else return;
    renderCalc();
  });
  ['calcBirthYear', 'calcHeight', 'calcWeight'].forEach(id => $(id).addEventListener('input', renderCalc));
  $('calcApplyBtn').addEventListener('click', () => {
    const t = calcTargets(calcInput());
    if (!t) return;
    const cur = state.targets;
    // 原本已經有目標（可能是營養師給的）：先確認
    if (state.targetsAt && cur.kcal && cur.kcal !== t.kcal && !cur.calc) {
      openConfirm('換成試算的目標？', '目前的目標是每天 ' + cur.kcal.toLocaleString() + ' kcal。如果這是營養師給的數字，建議保留。', applyCalc, '換成 ' + t.kcal.toLocaleString() + ' kcal', null, '保留原本的');
      return;
    }
    applyCalc();
  });
  $('openTargetBtn').addEventListener('click', () => openScreen('scr-targets'));
  document.querySelectorAll('.preset-btn').forEach(btn => btn.addEventListener('click', () => { $('tgt-kcal').value = btn.getAttribute('data-preset'); $('tgt-kcal').dispatchEvent(new Event('input')); }));
  $('deriveTargetBtn').addEventListener('click', () => {
    const ex = {};
    EX_KEYS.forEach(k => { ex[k] = num($('tgt-ex-' + k).value); });
    if (!cleanEx(ex)) { showError('請先填六大類份數'); return; }
    const d = deriveFromEx(ex);
    $('tgt-kcal').value = d.kcal;
    MACRO_KEYS.forEach(k => { $('tgt-' + k).value = d[k]; });
    macroFromGrams(d);
    showToast('已依份數試算：' + d.kcal + ' kcal（可再依營養師建議調整）');
  });
  $('saveTargetBtn').addEventListener('click', () => {
    const kcal = Number($('tgt-kcal').value);
    if (!Number.isFinite(kcal) || kcal < 800 || kcal > 6000) { showError('熱量目標請填 800–6000'); return; }
    const ex = {};
    EX_KEYS.forEach(k => { const v = num($('tgt-ex-' + k).value); if (v) ex[k] = v; });
    const water = num($('tgt-water').value);
    const steps = num($('tgt-steps').value);
    if (steps != null && (steps < 500 || steps > 50000)) { showError('步數下限請填 500～50000，或留空'); return; }
    const mp = macroToSave();
    if (mp.errors.length) { showError('三大營養素配比要先調整：\n' + mp.errors.join('\n')); return; }
    const next = {
      ...state.targets,   // 保留新版 App 加的欄位（例如試算記錄 calc）
      kcal: Math.round(kcal),
      p: mp.p, c: mp.c, f: mp.f,
      ex, weight: num($('tgt-weight').value), water: water > 0 ? Math.round(water) : null,
      steps: steps > 0 ? Math.round(steps) : null
    };
    // 手動改過熱量、營養素或喝水，就不再是試算的數字：拿掉試算記錄（之後不會提醒重算）
    if (['kcal', 'p', 'c', 'f', 'water'].some(k => (next[k] ?? null) !== (state.targets[k] ?? null))) delete next.calc;
    // 手動改目標體重：不再是用體脂率算的
    if ((next.weight ?? null) !== (state.targets.weight ?? null)) delete next.bodyFat;
    if (mp.macroPct) next.macroPct = mp.macroPct; else delete next.macroPct;
    state.targets = next;
    // 標準體重的算法（蛋白質下限用）：存在基本資料，會同步
    if ((state.profile.ibwMethod || 'bmi22') !== macroDraft.method) { state.profile.ibwMethod = macroDraft.method; state.profileAt = now(); }
    state.targetsAt = now();
    recordPlan();   // 處方從今天開始算
    persist();
    renderAll();
    closeScreen();
    showToast('已更新目標');
  });
  document.addEventListener('click', (e) => { if (e.target.closest('[data-open-sources]')) openModal('sourceModal'); });
  $('fontSizeBtn').addEventListener('click', () => {
    const order = ['m', 'l', 'xl'];
    const cur = FONT_SIZES[state.meta.fontSize] ? state.meta.fontSize : 'l';
    state.meta.fontSize = order[(order.indexOf(cur) + 1) % order.length];
    persistLocal();
    applyFontSize();
    showToast('字體：' + FONT_SIZES[state.meta.fontSize].label);
  });
}

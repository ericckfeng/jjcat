// 每日目標的「三大營養素配比」：百分比、克數都可以改，調一項由選的那一項補（純函式在 js/macros.js）。
// 標準體重的算法存 profile.ibwMethod（同步）；配比存 targets.macroPct，克數照舊存 targets.p／c／f。
import { MACROS, LABEL, IBW_METHODS, PROTEIN_FLOOR, idealWeight, pctFromGrams, gramsFromPct, adjustPct, suggestPct, checkPct } from '../macros.js';
import { latestBodyComp } from '../targets.js';
import { $, num, state, todayStr } from './core.js';

export const DEFAULT_BALANCE = { p: 'c', c: 'f', f: 'c' };   // 沒選的話：調碳水由脂肪補，調脂肪、蛋白質由碳水補
// touched：這次有動到配比（調了、改了熱量、用建議值…）。沒動到就照原本的克數存、不檢查（只改喝水的人不會被擋）
export const macroDraft = { pct: null, balance: null, method: 'bmi22', note: '', touched: false };

export function ibwNow() {
  return idealWeight(macroDraft.method, state.profile.height, state.profile.sex);
}
const kcalNow = () => num($('tgt-kcal').value) || 0;

// 打開每日目標頁：目前的配比（存的百分比和克數對得上就用它，不然從克數算）
export function initMacroDraft() {
  const t = state.targets;
  macroDraft.method = state.profile.ibwMethod || 'bmi22';
  macroDraft.balance = null;
  macroDraft.note = '';
  macroDraft.touched = false;
  const g = { p: t.p, c: t.c, f: t.f };
  const has = MACROS.every(m => Number(g[m]) > 0);
  const saved = t.macroPct && MACROS.every(m => Number(t.macroPct[m]) >= 0) ? t.macroPct : null;
  if (saved && has && MACROS.every(m => Math.abs(gramsFromPct(t.kcal, saved)[m] - g[m]) <= 1)) macroDraft.pct = { ...saved };
  else macroDraft.pct = has ? pctFromGrams(t.kcal, g) : null;
  // 克數換算的百分比加起來不一定剛好 100（四捨五入、以前的克數和熱量對不上）：差的算在碳水
  if (macroDraft.pct) macroDraft.pct.c = Math.round((100 - macroDraft.pct.p - macroDraft.pct.f) * 10) / 10;
  renderMacroPlan();
}

export function renderMacroPlan({ keepGrams = false } = {}) {
  const kcal = kcalNow();
  const ibw = ibwNow();
  const m = IBW_METHODS.find(x => x.key === macroDraft.method) || IBW_METHODS[0];
  const comp = latestBodyComp(state.days, todayStr());
  $('macroIbw').innerHTML = ibw
    ? `標準體重 <b>${ibw} kg</b>（${m.label}，<button type="button" id="macroIbwToggle" class="text-emerald-700 underline font-semibold">換算法</button>）・蛋白質至少 <b>${Math.round(ibw * PROTEIN_FLOOR)} 克</b>`
    : (state.profile.height ? '選了性別才能用這個算法算標準體重（' : '在「體重・尺寸」填身高') + (state.profile.height ? '<button type="button" id="macroIbwToggle" class="text-emerald-700 underline font-semibold">換算法</button>）' : '，就會算標準體重和蛋白質下限');
  $('macroIbwMethods').innerHTML = IBW_METHODS.map(x => `<button type="button" data-ibw-method="${x.key}" class="toggle-btn justify-start text-left${x.key === macroDraft.method ? ' is-active' : ''}"><span><b>${x.label}</b>　<span class="text-sm">${x.sub}${x.key !== 'bmi22' ? '・要選性別' : ''}</span></span></button>`).join('');
  const pct = macroDraft.pct;
  const g = pct && kcal > 0 ? gramsFromPct(kcal, pct) : null;
  const chk = pct ? checkPct(pct, { kcal, ibw }) : { errors: [], warns: [] };
  MACROS.forEach(k => {
    const pIn = $('tgt-' + k + 'p');
    const gIn = $('tgt-' + k);
    if (document.activeElement !== pIn) pIn.value = pct ? pct[k] : '';
    if (!keepGrams && macroDraft.touched && document.activeElement !== gIn) gIn.value = g ? g[k] : (pct ? '' : gIn.value);
    const grams = g ? g[k] : num(gIn.value);
    const perKg = [];
    if (grams && ibw) perKg.push('每公斤標準體重 ' + (Math.round(grams / ibw * 10) / 10) + ' 克');
    if (grams && comp && comp.ffm) perKg.push('去脂體重 ' + (Math.round(grams / comp.ffm * 10) / 10) + ' 克');
    $('macroPerKg-' + k).textContent = perKg.join('・');
    document.querySelector(`[data-macro-row="${k}"]`).classList.toggle('is-warn', chk.warns.some(w => w.startsWith(LABEL[k])));
  });
  $('macroBalance').innerHTML = MACROS.map(k => `<button type="button" data-macro-balance="${k}" class="toggle-btn${macroDraft.balance === k ? ' is-active' : ''}">${LABEL[k]}</button>`).join('');
  const lines = [];
  if (macroDraft.note) lines.push('⚠ ' + macroDraft.note);
  chk.errors.forEach(e => lines.push('✕ ' + e));
  chk.warns.forEach(w => lines.push('・' + w));
  if (!pct) lines.push('還沒設定配比：按「用建議值」開始，或直接填三個克數。');
  const box = $('macroNote');
  box.classList.toggle('hidden', !lines.length);
  box.className = box.className.replace(/\b(bg|text)-(rose|amber|stone)-\d+\b/g, '').trim();
  box.classList.add(...(chk.errors.length || macroDraft.note ? ['bg-rose-50', 'text-rose-800'] : chk.warns.length ? ['bg-amber-50', 'text-amber-900'] : ['bg-stone-50', 'text-stone-600']));
  box.textContent = lines.join('\n');
}

// 調一項（百分比）
function setPct(key, value) {
  const kcal = kcalNow();
  if (!(kcal > 0)) return;
  if (!macroDraft.pct) macroDraft.pct = suggestPct(kcal, ibwNow());
  macroDraft.touched = true;
  const balance = macroDraft.balance && macroDraft.balance !== key ? macroDraft.balance : DEFAULT_BALANCE[key];
  const r = adjustPct(macroDraft.pct, key, value, balance, { kcal, ibw: ibwNow() });
  macroDraft.pct = r.pct;
  macroDraft.note = r.note ? r.note + '（由' + LABEL[balance] + '補）' : '';
  renderMacroPlan();
}
// 還沒設定配比時直接填克數：三個都填了才換成配比
function gramsTyped(key) {
  const kcal = kcalNow();
  const v = num($('tgt-' + key).value);
  if (macroDraft.pct && kcal > 0 && v != null) { setPct(key, Math.round(v * (key === 'f' ? 9 : 4) / kcal * 1000) / 10); return; }
  const g = Object.fromEntries(MACROS.map(k => [k, num($('tgt-' + k).value)]));
  if (kcal > 0 && MACROS.every(k => g[k] > 0)) { macroDraft.pct = pctFromGrams(kcal, g); macroDraft.touched = true; }
  renderMacroPlan({ keepGrams: !macroDraft.pct });
}

// 儲存時用：{ p, c, f, macroPct, errors }（沒設定配比：都是 null）
export function macroToSave() {
  const kcal = kcalNow();
  if (!macroDraft.touched) {
    const g = Object.fromEntries(MACROS.map(k => [k, num($('tgt-' + k).value)]));
    return { ...g, macroPct: state.targets.macroPct || null, errors: [] };
  }
  if (!macroDraft.pct) {
    const g = Object.fromEntries(MACROS.map(k => [k, num($('tgt-' + k).value)]));
    return { ...g, macroPct: null, errors: [] };
  }
  const { errors } = checkPct(macroDraft.pct, { kcal, ibw: ibwNow() });
  return { ...gramsFromPct(kcal, macroDraft.pct), macroPct: { ...macroDraft.pct }, errors };
}
// 依份數試算帶進來的克數：換成配比
export function macroFromGrams(g) {
  const kcal = kcalNow();
  macroDraft.pct = kcal > 0 && MACROS.every(k => g[k] > 0) ? pctFromGrams(kcal, g) : null;
  macroDraft.note = '';
  macroDraft.touched = true;
  renderMacroPlan();
}

export function setup() {
  $('macroPanel').addEventListener('click', (e) => {
    const step = e.target.closest('[data-macro-step]');
    if (step) {
      const [k, d] = step.getAttribute('data-macro-step').split(':');
      const cur = macroDraft.pct ? macroDraft.pct[k] : (suggestPct(kcalNow(), ibwNow()) || {})[k];
      if (cur != null) setPct(k, Math.round(cur + Number(d)));
      return;
    }
    const bal = e.target.closest('[data-macro-balance]');
    if (bal) { macroDraft.balance = bal.getAttribute('data-macro-balance'); renderMacroPlan(); return; }
    if (e.target.closest('#macroIbwToggle')) { $('macroIbwMethods').classList.toggle('hidden'); return; }
    const mth = e.target.closest('[data-ibw-method]');
    if (mth) { macroDraft.method = mth.getAttribute('data-ibw-method'); $('macroIbwMethods').classList.add('hidden'); renderMacroPlan(); }
  });
  MACROS.forEach(k => {
    $('tgt-' + k + 'p').addEventListener('change', (e) => { const v = num(e.target.value); if (v != null) setPct(k, v); });
    $('tgt-' + k).addEventListener('change', () => gramsTyped(k));
  });
  // 改熱量：比例不變，克數跟著變（下限也跟著變）
  $('tgt-kcal').addEventListener('input', () => { macroDraft.note = ''; if (macroDraft.pct) macroDraft.touched = true; renderMacroPlan(); });
  $('macroSuggestBtn').addEventListener('click', () => {
    const s = suggestPct(kcalNow(), ibwNow());
    if (!s) return;
    macroDraft.pct = s;
    macroDraft.note = '';
    macroDraft.touched = true;
    renderMacroPlan();
  });
  $('macroClearBtn').addEventListener('click', () => {
    macroDraft.pct = null;
    macroDraft.note = '';
    macroDraft.touched = true;
    MACROS.forEach(k => { $('tgt-' + k).value = ''; });
    renderMacroPlan();
  });
}

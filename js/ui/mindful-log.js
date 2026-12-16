// 正念飲食練習（營養師的作業）：每次選一餐，記餐前飢餓度、為什麼吃、餐後飽足度、做到哪幾步、五感筆記。
// 存在 days[日期].mindful（一天可以好幾筆，用 setDayField，會同步）。純函式在 js/mindful.js
import { MEAL_META } from '../nutrition.js';
import { REASONS, STEPS, cleanPractice, practiceEmpty, practiceLine, fullLabel, hungerLabel } from '../mindful.js';
import { $, esc, nowTime, openConfirm, showError, showToast, state, todayStr, ui, uid } from './core.js';
import { getDay, setDayField } from './body-log.js';
import { renderAll } from './today.js';
import { openScreen } from './screens.js';
import { SpeechRec } from './ai-scan.js';

// 這次在填的：editing＝正在修改哪一筆（null＝新的一筆）
export const mp = { hunger: null, full: null, reason: null, steps: new Set(), editing: null };

export function dayPractices(date = ui.date) {
  const d = getDay(date, false);
  return Array.isArray(d.mindful) ? d.mindful : [];
}
// 首頁每一餐下面的一行：記過了顯示摘要，沒記顯示「記這餐的正念練習」
export function mealPracticeHTML(meal) {
  const p = dayPractices().filter(x => x.meal === meal);
  return `<button type="button" data-mindful-open="${meal}" class="w-full text-left px-4 py-2.5 border-t border-stone-100 text-base ${p.length ? 'text-violet-800' : 'text-stone-500'}">🧘 ${p.length ? esc(practiceLine(p[p.length - 1]) || '記了正念練習') : '記這餐的正念練習'}</button>`;
}

export function openMindful(meal = null, id = null) {
  if (meal) ui.meal = meal;
  resetForm();
  if (id) loadPractice(id);
  renderMindful();
}
function resetForm() {
  Object.assign(mp, { hunger: null, full: null, reason: null, steps: new Set(), editing: null });
  $('mpNote').value = '';
  $('mpReasonNote').value = '';
}
function loadPractice(id) {
  const p = dayPractices().find(x => x.id === id);
  if (!p) return;
  Object.assign(mp, { hunger: p.hunger, full: p.full, reason: p.reason, steps: new Set(p.steps || []), editing: id });
  ui.meal = p.meal;
  $('mpNote').value = p.note || '';
  $('mpReasonNote').value = p.reasonNote || '';
}
const scaleHTML = (attr, val) => Array.from({ length: 11 }, (_, n) => `<button type="button" ${attr}="${n}" class="toggle-btn${val === n ? ' is-active' : ''}">${n}</button>`).join('');
export function renderMindful() {
  $('mpGuideList').innerHTML = STEPS.map(s => `<li><b>${s.label}</b>：${esc(s.hint)}</li>`).join('');
  $('mpHunger').innerHTML = scaleHTML('data-mp-hunger', mp.hunger) + (mp.hunger != null ? `<span class="col-span-6 text-base text-stone-600">${mp.hunger} 分：${hungerLabel(mp.hunger)}</span>` : '');
  $('mpFull').innerHTML = scaleHTML('data-mp-full', mp.full) + (mp.full != null ? `<span class="col-span-6 text-base text-stone-600">${mp.full} 分：${fullLabel(mp.full)}</span>` : '');
  $('mpReason').innerHTML = REASONS.map(r => `<button type="button" data-mp-reason="${r.key}" class="toggle-btn${mp.reason === r.key ? ' is-active' : ''}">${r.label}</button>`).join('');
  $('mpReasonNote').classList.toggle('hidden', mp.reason !== 'other');
  $('mpSteps').innerHTML = STEPS.map((s, i) => `<label class="flex items-start gap-3 text-base text-stone-700 cursor-pointer"><input type="checkbox" data-mp-step="${s.key}" class="big-check mt-0.5" ${mp.steps.has(s.key) ? 'checked' : ''} /><span>${i + 1}. ${s.label}</span></label>`).join('');
  $('mpSaveBtn').textContent = mp.editing ? '儲存修改' : '記下來';
  const list = dayPractices();
  $('mpList').innerHTML = list.length ? `<div class="sec-title px-1">${ui.date === todayStr() ? '今天' : '這天'}記的練習</div>` + list.map(p => `<div class="pick-row">
      <span class="min-w-0 flex-1"><span class="block text-lg font-semibold text-stone-900">${MEAL_META[p.meal] ? MEAL_META[p.meal].label : ''}${p.time ? ' ' + esc(p.time) : ''}${p.src ? '<span class="text-sm text-stone-500">（' + esc(p.src) + '）</span>' : ''}</span>
      <span class="block text-base text-stone-600">${esc(practiceLine(p))}</span>${p.note ? `<span class="block text-base text-stone-500 break-words">${esc(p.note)}</span>` : ''}</span>
      <span class="flex flex-col gap-1 shrink-0"><button type="button" data-mp-edit="${esc(p.id)}" class="chip-btn">修改</button><button type="button" data-mp-del="${esc(p.id)}" class="chip-btn text-rose-700">刪除</button></span></div>`).join('') : '';
}
function savePractice() {
  const p = cleanPractice({
    id: mp.editing || uid('mp'), meal: ui.meal, time: mp.editing ? (dayPractices().find(x => x.id === mp.editing) || {}).time || nowTime() : nowTime(),
    hunger: mp.hunger, full: mp.full, reason: mp.reason, reasonNote: $('mpReasonNote').value, steps: [...mp.steps], note: $('mpNote').value
  });
  if (practiceEmpty(p)) { showError('至少選一個：飢餓度、為什麼吃、飽足度，或寫一句筆記'); return; }
  const list = dayPractices().filter(x => x.id !== p.id);
  setDayField('mindful', [...list, p].sort((a, b) => String(a.time || '').localeCompare(String(b.time || ''))));
  showToast(mp.editing ? '已修改這次的練習' : '記下來了：' + (practiceLine(p) || MEAL_META[p.meal].label + '的練習'));
  resetForm();
  renderMindful();
  renderAll();
}

export function setup() {
  $('scr-mindful').addEventListener('click', (e) => {
    const h = e.target.closest('[data-mp-hunger]');
    if (h) { const n = Number(h.getAttribute('data-mp-hunger')); mp.hunger = mp.hunger === n ? null : n; renderMindful(); return; }
    const f = e.target.closest('[data-mp-full]');
    if (f) { const n = Number(f.getAttribute('data-mp-full')); mp.full = mp.full === n ? null : n; renderMindful(); return; }
    const r = e.target.closest('[data-mp-reason]');
    if (r) { const k = r.getAttribute('data-mp-reason'); mp.reason = mp.reason === k ? null : k; renderMindful(); return; }
    const ed = e.target.closest('[data-mp-edit]');
    if (ed) { loadPractice(ed.getAttribute('data-mp-edit')); renderMindful(); $('scr-mindful').querySelector('.scr-body').scrollTop = 0; return; }
    const del = e.target.closest('[data-mp-del]');
    if (del) {
      const id = del.getAttribute('data-mp-del');
      openConfirm('刪除這次的練習？', '刪掉就找不回來了。', () => {
        const rest = dayPractices().filter(x => x.id !== id);
        setDayField('mindful', rest.length ? rest : null);   // 刪光就拿掉這個欄位
        if (mp.editing === id) resetForm();
        renderMindful();
        renderAll();
      }, '刪除');
    }
  });
  $('mpSteps').addEventListener('change', (e) => {
    const cb = e.target.closest('[data-mp-step]');
    if (!cb) return;
    const k = cb.getAttribute('data-mp-step');
    if (cb.checked) mp.steps.add(k); else mp.steps.delete(k);
  });
  $('mpSaveBtn').addEventListener('click', savePractice);
  // 首頁每一餐下面的「記這餐的正念練習」
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-mindful-open]');
    if (!b) return;
    openScreen('scr-mindful');
    openMindful(b.getAttribute('data-mindful-open'));
  });
  if (SpeechRec) {
    $('mpMicBtn').classList.remove('hidden');
    let rec = null;
    $('mpMicBtn').addEventListener('click', () => {
      if (rec) { rec.stop(); return; }
      rec = new SpeechRec();
      rec.lang = 'zh-TW';
      rec.interimResults = false;
      rec.onresult = (ev) => {
        const said = Array.from(ev.results).map(x => x[0].transcript).join('');
        $('mpNote').value = ($('mpNote').value ? $('mpNote').value + '，' : '') + said;
      };
      rec.onend = () => { rec = null; $('mpMicBtn').textContent = '🎤 按一下開始說話'; };
      rec.onerror = () => { rec = null; $('mpMicBtn').textContent = '🎤 按一下開始說話'; };
      $('mpMicBtn').textContent = '⏹ 說完了，按這裡';
      rec.start();
    });
  }
}

// 給營養師的報告、營養師的叮嚀、備份／匯出／匯入
// （從 js/app.js 拆出來；app.js 只負責依序啟動）
import { loadFoodDB } from './food-pick.js';
import { EX_KEYS, EX_META, MEAL_KEYS, MEAL_META, BOWEL_LABELS } from '../nutrition.js';
import { photoDB } from '../db.js';
import { buildReportHTML, buildReportText, REPORT_CSS } from '../report.js';
import { SYNC_VERSION, pickExtras } from '../sync.js';
import { calcBmi, daySleep, calcSmi } from '../body.js';
import { requiredRev } from '../version.js';
import { isMyFoodsFile } from '../packs.js';
import { todaysAdvice, activeAdvice, toggleDone, splitAdvice } from '../advice.js';
import { bpText, glucoseText } from '../vitals.js';
import { $, addDays, datesBetween, dayTotals, esc, fmt, fmtMD, getPhoto, itemSodiumSugar, mergeImport, now, num, openConfirm, parseDate, persist, persistLocal, r1, showError, showToast, state, todayStr, tombstone, touch, ui, uid } from './core.js';
import { morePhotoKeys, renderAll, renderBanners } from './today.js';
import { getDay, setDayField } from './body-log.js';
import { importMyFoods, importPack } from './my-foods.js';
import { rangeStats } from './trends.js';
import { setBox } from './ai-scan.js';
/* ---------------- 營養師的叮嚀（js/advice.js） ---------------- */
// 最上層 advice：[{ id, text, from, date, active, updatedAt }]，一條一條同步（tomb 'advice:<id>'）
export function adviceList() {
  if (!Array.isArray(state.advice)) state.advice = [];
  return state.advice;
}
// 首頁卡片：有叮嚀才出現；未來的日子不出現。做到了記在那天的 adviceDone
export function renderAdviceCard() {
  const today = todaysAdvice(adviceList(), ui.date);
  const show = today.length > 0 && ui.date <= todayStr();
  $('adviceCard').classList.toggle('hidden', !show);
  const n = activeAdvice(adviceList()).length;
  $('adviceTileSub').textContent = n ? '現在有 ' + n + ' 條，首頁每天輪流提醒' : '把營養師在 LINE、門診說的話存進來，每天提醒';
  if (!show) return;
  const done = (getDay(ui.date) || {}).adviceDone || [];
  $('adviceToday').innerHTML = today.map(a => {
    const ok = done.includes(a.id);
    return `<li class="flex items-center gap-2 bg-white rounded-xl border border-sky-100 p-2">
      <span class="min-w-0 flex-1 text-lg text-stone-900 leading-snug break-words">${esc(a.text)}</span>
      <button type="button" data-advice-done="${esc(a.id)}" class="shrink-0 ${ok ? 'btn-primary' : 'btn-secondary'} px-3" aria-pressed="${ok}">${ok ? '✓ 做到了' : '今天做到了'}</button></li>`;
  }).join('');
}
export function renderAdviceScreen() {
  const on = activeAdvice(adviceList());
  const off = adviceList().filter(a => a.active === false);
  const sub = (a) => [a.from, a.date ? fmtMD(a.date) + ' 說的' : ''].filter(Boolean).join('・');
  $('adviceList').innerHTML = on.length ? on.map(a => `<div class="rounded-2xl bg-sky-50 border border-sky-200 p-3 space-y-2">
      <div class="text-lg font-semibold text-stone-900 leading-snug break-words">${esc(a.text)}</div>
      ${sub(a) ? `<div class="text-sm text-stone-500">${esc(sub(a))}</div>` : ''}
      <button type="button" data-advice-off="${esc(a.id)}" class="chip-btn chip-lg">不用再提醒</button></div>`).join('')
    : '<p class="rounded-2xl bg-stone-50 text-stone-600 p-4 text-base leading-relaxed">還沒有。把營養師說的話貼在下面，存起來之後，首頁每天會輪流提醒 2 條，可以按「今天做到了」；給營養師的報告會列出每一條做到幾天。</p>';
  $('adviceOff').classList.toggle('hidden', !off.length);
  $('adviceOffList').innerHTML = off.map(a => `<div class="flex items-center gap-2">
      <span class="min-w-0 flex-1 text-base text-stone-600 break-words">${esc(a.text)}</span>
      <button type="button" data-advice-on="${esc(a.id)}" class="chip-btn chip-lg shrink-0">再提醒</button>
      <button type="button" data-advice-del="${esc(a.id)}" class="chip-btn chip-lg shrink-0">刪除</button></div>`).join('');
}
// 貼上的話 → 一條一條（可以改字、拿掉）→ 存起來
export let adviceDraft = [];
export function renderAdviceDraft() {
  $('advicePreview').classList.toggle('hidden', !adviceDraft.length);
  $('adviceSaveBtn').classList.toggle('hidden', !adviceDraft.length);
  $('adviceSaveBtn').textContent = '存起來（' + adviceDraft.length + ' 條）';
  $('advicePreview').innerHTML = '<div class="text-base text-stone-600">看一下對不對，可以改字、拿掉不要的：</div>' + adviceDraft.map((t, i) => `<div class="flex items-center gap-2">
      <input type="text" data-advice-edit="${i}" value="${esc(t)}" class="field text-lg min-w-0 flex-1" />
      <button type="button" data-advice-drop="${i}" class="chip-btn chip-lg shrink-0" aria-label="拿掉">✕</button></div>`).join('');
}
/* ---------------- 報告 ---------------- */
export let lastReport = null;
export function setReportRange(days) {
  $('rptTo').value = ui.date;
  $('rptFrom').value = addDays(ui.date, -(days - 1));
}
export function reportContext() {
  return { state, dayTotals, rangeStats, datesBetween, esc, fmt, r1, num, fmtMD, parseDate, getPhoto, calcBmi, addDays, itemSodiumSugar };
}
/* ---------------- 備份 / 匯出 ---------------- */
export function downloadBlob(filename, content, mime) {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
export function renderBackupInfo() {
  const last = state.meta.lastBackup;
  $('lastBackupText').textContent = last ? '上次備份：' + new Date(last).toLocaleString('zh-TW', { hour12: false }) : '尚未備份過';
  if (!$('rptFrom').value) setReportRange(7);
}
export function photoIdList() {
  const ids = [];
  Object.values(state.logs).forEach(list => (list || []).forEach(it => { if (it.hasPhoto) ids.push(it.id, ...morePhotoKeys(it)); }));
  return ids;
}
export function buildPayload() {
  return { app: 'diet-tracker', version: SYNC_VERSION, exportedAt: new Date().toISOString(), ...syncData() };
}
export function syncData() {
  return {
    ...pickExtras(state),
    targets: state.targets, targetsAt: state.targetsAt, profile: state.profile, profileAt: state.profileAt,
    logs: state.logs, days: state.days, quickItems: state.quickItems, tomb: state.tomb
  };
}
export function hasLocalData() {
  return Object.values(state.logs).some(l => l && l.length) || Object.keys(state.days).length > 0;
}
export function csvCell(v) {
  if (v === null || v === undefined) return '';
  const s = String(v);
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
export function toCSV(rows) { return '﻿' + rows.map(r => r.map(csvCell).join(',')).join('\r\n'); }

// 別的檔案要改這些變數時用（ES module 只能在宣告的檔案裡重新指定）
export function setAdviceDraft(v) { adviceDraft = v; return v; }

// 綁定事件、填入固定的畫面內容（app.js 啟動時依序呼叫）
export function setup() {
  $('adviceToday').addEventListener('click', (e) => {
    const b = e.target.closest('[data-advice-done]');
    if (!b) return;
    const id = b.getAttribute('data-advice-done');
    const next = toggleDone((getDay(ui.date) || {}).adviceDone, id);
    setDayField('adviceDone', next.length ? next : null);
    renderAdviceCard();
    if (next.includes(id)) showToast('很好！營養師看報告時會看到 👍');
  });
  $('scr-advice').addEventListener('click', (e) => {
    const off = e.target.closest('[data-advice-off]');
    const on = e.target.closest('[data-advice-on]');
    const del = e.target.closest('[data-advice-del]');
    const id = (off || on || del) && (off || on || del).getAttribute(off ? 'data-advice-off' : on ? 'data-advice-on' : 'data-advice-del');
    const a = id && adviceList().find(x => x.id === id);
    if (!a) return;
    if (del) {
      openConfirm('刪除這條叮嚀', '「' + a.text + '」。以前按過的「做到了」會留在記錄裡，但報告不會再列這一條。', () => {
        adviceList().splice(adviceList().indexOf(a), 1);
        tombstone('advice:' + a.id);
        persist(); renderAll(); renderAdviceScreen();
      }, '刪除');
      return;
    }
    a.active = Boolean(on);
    touch(a);
    persist(); renderAll(); renderAdviceScreen();
    if (off) showToast('這條不會再出現在首頁，在「不用再提醒的」可以恢復');
  });
  $('adviceSplitBtn').addEventListener('click', () => {
    adviceDraft = splitAdvice($('advicePaste').value);
    renderAdviceDraft();
    setBox('adviceNote', adviceDraft.length ? null : 'err', adviceDraft.length ? '' : '沒有讀到叮嚀。請貼上營養師說的話，一行一條。');
  });
  $('advicePreview').addEventListener('input', (e) => {
    const inp = e.target.closest('[data-advice-edit]');
    if (inp) adviceDraft[Number(inp.getAttribute('data-advice-edit'))] = inp.value;
  });
  $('advicePreview').addEventListener('click', (e) => {
    const b = e.target.closest('[data-advice-drop]');
    if (!b) return;
    adviceDraft.splice(Number(b.getAttribute('data-advice-drop')), 1);
    renderAdviceDraft();
  });
  $('adviceSaveBtn').addEventListener('click', () => {
    const texts = adviceDraft.map(t => t.trim()).filter(Boolean);
    if (!texts.length) return;
    const from = $('adviceFrom').value.trim();
    const date = $('adviceDate').value || todayStr();
    const have = new Set(activeAdvice(adviceList()).map(a => a.text));
    const add = texts.filter(t => !have.has(t)).map(text => ({ id: uid('ad'), text, from: from || null, date, active: true, updatedAt: now() }));
    adviceList().push(...add);
    state.meta.adviceFrom = from;   // 下次預填（只存本機）
    persist();
    renderAll();
    adviceDraft = [];
    $('advicePaste').value = '';
    renderAdviceDraft();
    renderAdviceScreen();
    setBox('adviceNote', 'ok', '存好了 ' + add.length + ' 條' + (texts.length > add.length ? '（' + (texts.length - add.length) + ' 條已經有了）' : '') + '。首頁每天會輪流提醒 2 條。');
  });
  $('rptQuickRange').addEventListener('click', (e) => {
    const b = e.target.closest('[data-days]');
    if (b) setReportRange(Number(b.getAttribute('data-days')));
  });
  $('genReportBtn').addEventListener('click', async () => {
    let from = $('rptFrom').value;
    let to = $('rptTo').value;
    if (!from || !to) { showError('請選擇期間'); return; }
    if (from > to) [from, to] = [to, from];
    if (datesBetween(from, to).length > 92) { showToast('期間最多 92 天'); return; }
    const btn = $('genReportBtn');
    btn.disabled = true;
    btn.textContent = '產生中…';
    try {
      const opts = { from, to, withDetails: $('rptDetails').checked, withPhotos: $('rptPhotos').checked };
      // 以前的記錄沒存鈉、糖：要衛福部資料才能回頭算（沒網路、載入失敗就只算有存的）
      await loadFoodDB().catch(() => {});
      const html = await buildReportHTML(reportContext(), opts);
      lastReport = { ...opts, html, text: buildReportText(reportContext(), opts) };
      $('reportArea').innerHTML = html;
      $('reportArea').classList.remove('hidden');
      $('reportActions').classList.remove('hidden');
      $('reportPrintHint').classList.remove('hidden');
      $('reportActions').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (err) {
      showError('產生報告失敗：' + err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = '產生報告';
    }
  });
  $('printReportBtn').addEventListener('click', () => window.print());
  $('shareReportFileBtn').addEventListener('click', async () => {
    if (!lastReport) return;
    const title = '飲食記錄報告 ' + lastReport.from + '_' + lastReport.to;
    const doc = `<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>body{margin:0;padding:16px;background:#fff;max-width:900px;margin:0 auto}${REPORT_CSS}</style></head><body>${lastReport.html}</body></html>`;
    const fileName = title.replace(/\s/g, '_') + '.html';
    const file = new File([doc], fileName, { type: 'text/html' });
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title });
        return;
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }
    downloadBlob(fileName, doc, 'text/html');
    showToast('已下載報告檔，可用 LINE 傳給營養師');
  });
  $('shareReportTextBtn').addEventListener('click', async () => {
    if (!lastReport) return;
    const text = lastReport.text;
    try {
      if (navigator.share) { await navigator.share({ text }); return; }
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }
    try { await navigator.clipboard.writeText(text); showToast('已複製文字摘要，貼到 LINE 即可'); } catch (e) { showError('無法複製，請改用列印／存 PDF'); }
  });
  // 列印前確保報告已產生並顯示
  window.addEventListener('beforeprint', () => {
    if (ui.tab !== 'report' || !lastReport) return;
    $('reportArea').classList.remove('hidden');
  });
  $('exportJsonBtn').addEventListener('click', async () => {
    const photos = await photoDB.getMany(photoIdList());
    const payload = { ...buildPayload(), photos };
    const fileName = '飲控備份_' + todayStr() + '.json';
    const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
    const file = new File([blob], fileName, { type: 'application/json' });
    let done = false;
    try {
      if (/iPhone|iPad|iPod/.test(navigator.userAgent) && navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: fileName });
        done = true;
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }
    if (!done) downloadBlob(fileName, blob);
    state.meta.lastBackup = Date.now();
    persistLocal();
    renderBackupInfo();
    renderBanners();
    showToast('已產生備份（' + Object.keys(photos).length + ' 張照片）');
  });
  $('importJsonBtn').addEventListener('click', () => $('importJsonInput').click());
  $('importJsonInput').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    let data;
    try { data = JSON.parse(await file.text()); } catch (err) { showError('檔案無法讀取，請確認是 JSON 備份檔'); return; }
    if (data && data.app === 'diet-tracker-foods') { if (isMyFoodsFile(data)) importMyFoods(data); else importPack(data); return; }   // 選到食物檔也可以
    if (requiredRev(data)) { showError('這個備份檔是較新版的 App 做的，請先更新 App（設定 → 關於）再匯入'); return; }
    openConfirm('匯入備份', '會把「' + file.name + '」合併到目前資料，相同的記錄不會重複；目標設定會改成備份檔裡的設定。', async () => {
      try {
        const r = await mergeImport(data);
        persist();
        renderAll();
        showToast('匯入完成：新增 ' + r.added + ' 筆記錄、' + r.photos + ' 張照片');
      } catch (err) {
        showError('匯入失敗：' + err.message);
      }
    }, '匯入');
  });
  $('exportCsvBtn').addEventListener('click', () => {
    const rows = [['日期', '時間', '餐別', '食物', '份數', '熱量(kcal)', '蛋白質(g)', '碳水(g)', '脂肪(g)', ...EX_KEYS.map(k => EX_META[k].short + '(份)'), '暫估待修', '有照片', '事後補記']];
    Object.keys(state.logs).sort().forEach(date => {
      (state.logs[date] || []).slice().sort((a, b) => MEAL_KEYS.indexOf(a.meal) - MEAL_KEYS.indexOf(b.meal) || (a.time || '').localeCompare(b.time || '')).forEach(it => {
        rows.push([date, it.time, MEAL_META[it.meal].label, it.name, it.multiplier || 1, it.kcal, it.p, it.c, it.f, ...EX_KEYS.map(k => (it.ex && it.ex[k]) || ''), it.pending ? '是' : '', it.hasPhoto ? '是' : '', it.backfill ? '是' : '']);
      });
    });
    downloadBlob('飲食明細_' + todayStr() + '.csv', toCSV(rows), 'text/csv;charset=utf-8');
    showToast('已匯出飲食明細 CSV');
  });
  $('exportDaysCsvBtn').addEventListener('click', () => {
    const dates = Array.from(new Set([...Object.keys(state.logs), ...Object.keys(state.days)])).sort();
    const rows = [['日期', '總熱量', '蛋白質(g)', '碳水(g)', '脂肪(g)', ...EX_KEYS.map(k => EX_META[k].short + '(份)'), '體重(kg)', 'BMI', '腰圍(cm)', '臀圍(cm)', '上臂圍(cm)', '大腿圍(cm)', '胸圍(cm)', '體脂率(%)', '喝水(ml)', '運動', '運動分鐘', '上床', '起床', '夜間睡眠(分)', '補眠(分)', '總睡眠(小時)', '睡眠品質(1-5)', '飢餓感(1-5)', '心情(1-5)', '排便', '備註', '想問營養師', '體脂機基礎代謝(kcal)', '骨骼肌(kg)', '內臟脂肪等級', '相位角(°)', '細胞外水分比', '內臟脂肪面積(cm²)', '四肢肌肉量(kg)', 'SMI(kg/m²)', '步數', '血壓', '血糖']];
    dates.forEach(date => {
      const t = dayTotals(date);
      const d = state.days[date] || {};
      rows.push([date, t.kcal, t.macroItems ? t.p : '', t.macroItems ? t.c : '', t.macroItems ? t.f : '', ...EX_KEYS.map(k => (t.exItems ? t.ex[k] : '')),
        d.weight, calcBmi(d.weight, state.profile.height), d.waist, d.hip, d.arm, d.thigh, d.chest, d.bodyFat, d.water, d.exercise, d.exMin, d.sleepBed, d.sleepWake, d.sleepMin, daySleep(d).nap || '', daySleep(d).total ? r1(daySleep(d).total / 60) : '', d.sleepQ, d.hunger, d.mood, d.bowel != null ? BOWEL_LABELS[d.bowel] : '', d.note, d.question, d.bmr, d.smm, d.vfl, d.pa, d.ecw, d.vfa, d.asm, calcSmi(d.asm, state.profile.height), d.steps, bpText(d.bp), glucoseText(d.glucose)]);
    });
    downloadBlob('每日身體與備註_' + todayStr() + '.csv', toCSV(rows), 'text/csv;charset=utf-8');
    showToast('已匯出每日 CSV');
  });
}

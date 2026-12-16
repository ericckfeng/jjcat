// 趨勢分頁、餐點照片牆
// （從 js/app.js 拆出來；app.js 只負責依序啟動）
import { MACRO_KEYS, EX_KEYS, MACRO_META, EX_META, MEAL_KEYS, MEAL_META } from '../nutrition.js';
import { weightAvgChange, daySleep, sleepQualityLabel, fmtDuration, calcBmi, MEASURES, MEASURE_META, rollingAverage, waistRisk } from '../body.js';
import { copyEntries } from '../meals.js';
import { weekOf } from '../bank.js';
import { wallDays, wallPhotoCount } from '../photowall.js';
import { featureOn } from '../features.js';
import { targetsOn } from '../macros.js';
import { dailyVitals, vitalsSummary, glucoseKindLabel } from '../vitals.js';
import { $, addDays, datesBetween, dayTotals, esc, fmt, fmtMD, hydratePhotos, now, num, openConfirm, parseDate, persist, r1, showToast, state, todayStr, tombstone, ui, uid } from './core.js';
import { deleteEntryPhotos, meterHTML, openLightbox, renderAll } from './today.js';
import { WEEKDAY } from './photo-log.js';
/* ---------------- Render：趨勢 ---------------- */
export let kcalChart = null;
export let weightChart = null;
export function rangeStats(dates) {
  const totals = dates.map(dayTotals);
  const logged = totals.filter(t => t.count > 0);
  const macroDays = totals.filter(t => t.macroItems > 0);
  const exDays = totals.filter(t => t.exItems > 0);
  const avg = (arr, fn) => (arr.length ? arr.reduce((s, x) => s + fn(x), 0) / arr.length : null);
  const weights = dates.map(d => ({ d, w: num((state.days[d] || {}).weight) })).filter(x => x.w != null);
  const waters = dates.map(d => num((state.days[d] || {}).water)).filter(v => v != null);
  const exMins = dates.map(d => num((state.days[d] || {}).exMin) || 0);
  const stepsList = dates.map(d => num((state.days[d] || {}).steps)).filter(v => v != null && v > 0);
  // 超標看那一天的處方（處方從改的那天開始算）
  const over = (t, i) => t.count > 0 && t.kcal > targetsOn(state.targets, state.targetPlans, dates[i]).kcal;
  return {
    totals,
    loggedDays: logged.length,
    avgKcal: avg(logged, t => t.kcal),
    overDays: totals.filter(over).length,
    avgMacro: Object.fromEntries(MACRO_KEYS.map(k => [k, avg(macroDays, t => t[k])])),
    macroDays: macroDays.length,
    avgEx: Object.fromEntries(EX_KEYS.map(k => [k, avg(exDays, t => t.ex[k])])),
    exDays: exDays.length,
    // 膳食纖維：有纖維資料的天數平均；fiberShare＝有纖維資料的記錄佔幾成（少的話實際吃的會比平均多）
    avgFiber: avg(totals.filter(t => t.fiberItems > 0), t => t.fiber),
    fiberDays: totals.filter(t => t.fiberItems > 0).length,
    fiberShare: logged.length ? totals.reduce((a, t) => a + t.fiberItems, 0) / logged.reduce((a, t) => a + t.count, 0) : 0,
    // 鈉、糖：和纖維一樣，只算有資料的記錄
    avgNa: avg(totals.filter(t => t.naItems > 0), t => t.na),
    naDays: totals.filter(t => t.naItems > 0).length,
    naShare: logged.length ? totals.reduce((a, t) => a + t.naItems, 0) / logged.reduce((a, t) => a + t.count, 0) : 0,
    avgSugar: avg(totals.filter(t => t.sugarItems > 0), t => t.sugar),
    sugarDays: totals.filter(t => t.sugarItems > 0).length,
    sugarShare: logged.length ? totals.reduce((a, t) => a + t.sugarItems, 0) / logged.reduce((a, t) => a + t.count, 0) : 0,
    weights,
    avgWater: waters.length ? waters.reduce((a, b) => a + b, 0) / waters.length : null,
    exMinTotal: exMins.reduce((a, b) => a + b, 0),
    // 步數：有記的天數平均；達到下限（醫生、營養師給的）的天數
    avgSteps: stepsList.length ? stepsList.reduce((a, b) => a + b, 0) / stepsList.length : null,
    stepsDays: stepsList.length,
    stepsMetDays: state.targets.steps ? stepsList.filter(v => v >= state.targets.steps).length : null,
    pending: totals.reduce((s, t) => s + t.pending, 0)
  };
}
export function statTile(label, value, sub = '') {
  return `<div class="bg-stone-50 rounded-xl p-2.5"><div class="text-xs text-stone-600">${label}</div><div class="text-base font-bold text-stone-900 tabular-nums">${value}</div>${sub ? `<div class="text-[0.625rem] text-stone-400">${sub}</div>` : ''}</div>`;
}
export function renderTrends() {
  document.querySelectorAll('.range-btn').forEach(b => b.classList.toggle('is-active', Number(b.getAttribute('data-range')) === ui.trendRange));
  const n = ui.trendRange;
  const from = addDays(ui.date, -(n - 1));
  const dates = datesBetween(from, ui.date);
  $('trendRangeLabel').textContent = fmtMD(from) + ' – ' + fmtMD(ui.date);
  const s = rangeStats(dates);
  const target = state.targets.kcal;

  const w1 = s.weights[s.weights.length - 1];
  // 體重變化看 7 天平均的變化，不受某一天水腫影響
  const wc = weightAvgChange(state.days, dates);
  const wDelta = wc ? wc.delta : null;
  $('trendStats').innerHTML = [
    statTile('平均攝取', s.avgKcal != null ? fmt(s.avgKcal) + ' kcal' : '–', '目標 ' + fmt(target)),
    statTile('記錄天數', s.loggedDays + ' / ' + n, '超標 ' + s.overDays + ' 天'),
    statTile('體重變化（平均）', wDelta != null ? (wDelta > 0 ? '+' : '') + wDelta + ' kg' : (w1 ? w1.w + ' kg' : '–'), w1 ? '最新 ' + w1.w + ' kg' : ''),
    statTile('平均喝水', s.avgWater != null ? fmt(s.avgWater) + ' ml' : '–', '運動共 ' + s.exMinTotal + ' 分'),
    ...(s.stepsDays || state.targets.steps ? [statTile('平均步數', s.avgSteps != null ? fmt(s.avgSteps) + ' 步' : '–', state.targets.steps ? '達到 ' + fmt(state.targets.steps) + ' 步：' + (s.stepsMetDays || 0) + ' 天' : s.stepsDays + ' 天有記')] : [])
  ].join('');

  // 身體數據、睡眠的文字摘要不靠 Chart.js；圖表函式自己會檢查 Chart 在不在
  const labels = dates.map(fmtMD);
  renderBodyChart(dates, labels);
  // 功能開關關掉體重、這段期間也沒量：身體數據卡片不出現
  $('weightCard').classList.toggle('hidden', !featureOn(state.profile, 'weight') && !dates.some(d => num((state.days[d] || {}).weight) != null));
  renderSleepChart(dates, labels);
  renderVitalsCharts(dates, labels);
  if (typeof Chart !== 'undefined') {
    const values = s.totals.map(t => t.kcal);
    if (kcalChart) kcalChart.destroy();
    kcalChart = new Chart($('trendChart').getContext('2d'), {
      type: 'bar',
      data: {
        labels,
        datasets: [
          { label: '每日攝取 (kcal)', data: values, backgroundColor: values.map(v => v > target ? '#f43f5e' : '#059669'), borderRadius: 5, barPercentage: 0.6 },
          { label: '目標', data: Array(dates.length).fill(target), type: 'line', borderColor: '#78716c', borderDash: [5, 5], borderWidth: 2, pointRadius: 0, fill: false }
        ]
      },
      options: {
        responsive: true, maintainAspectRatio: false, animation: false,
        plugins: { legend: { display: true, position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } } },
        scales: { y: { beginAtZero: true, grid: { color: '#f5f5f4' } }, x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true } } }
      }
    });

  }

  const tg = state.targets;
  let nh = '';
  if (s.macroDays) {
    const kc = MACRO_KEYS.reduce((sum, k) => sum + (s.avgMacro[k] || 0) * MACRO_META[k].kcalPerG, 0);
    nh += `<div><div class="text-sm text-stone-600 mb-1.5">三大營養素（${s.macroDays} 天有填）</div><div class="grid grid-cols-3 gap-2">` +
      MACRO_KEYS.map(k => meterHTML(MACRO_META[k].label + (kc ? ' ' + Math.round((s.avgMacro[k] || 0) * MACRO_META[k].kcalPerG / kc * 100) + '%' : ''), s.avgMacro[k], tg[k], 'g', MACRO_META[k].bar)).join('') + '</div></div>';
  }
  if (s.exDays) {
    nh += `<div><div class="text-sm text-stone-600 mb-1.5">六大類份數（${s.exDays} 天有填）</div><div class="grid grid-cols-3 sm:grid-cols-6 gap-2">` +
      EX_KEYS.map(k => meterHTML(EX_META[k].emoji + ' ' + EX_META[k].short, s.avgEx[k], tg.ex && tg.ex[k], '份', 'bg-emerald-500')).join('') + '</div></div>';
  }
  if (!nh) nh = '<p class="text-sm text-stone-500">這段期間還沒有填營養素或六大類份數。用「份量估算」或在記錄時展開「營養素／六大類份數」就會出現在這裡。</p>';
  if (s.pending) nh += `<p class="text-base font-semibold text-amber-800">⚠ 這段期間有 ${s.pending} 筆暫估待修</p>`;
  $('trendNutr').innerHTML = nh;
}
// 血壓、血糖：功能開關有打開、或這段期間有記錄才出現（關掉的人看不到空的圖）
export let bpChart = null, glChart = null;
export const GL_COLORS = { fasting: '#0ea5e9', before: '#14b8a6', after: '#f97316', bedtime: '#8b5cf6', other: '#78716c' };
export function renderVitalsCharts(dates, labels) {
  const v = dailyVitals(state.days, dates);
  const bpOn = featureOn(state.profile, 'bp') || v.hasBp;
  const glOn = featureOn(state.profile, 'glucose') || v.hasGlucose;
  $('vitalsCard').classList.toggle('hidden', !bpOn && !glOn);
  $('bpBlock').classList.toggle('hidden', !bpOn);
  $('glBlock').classList.toggle('hidden', !glOn);
  $('bpEmpty').classList.toggle('hidden', v.hasBp);
  $('bpChartWrap').classList.toggle('hidden', !v.hasBp);
  $('glEmpty').classList.toggle('hidden', v.hasGlucose);
  $('glChartWrap').classList.toggle('hidden', !v.hasGlucose);
  const sum = vitalsSummary(state.days, dates);
  const bpDays = v.bp.sys.filter(x => x != null).length;
  $('bpStats').innerHTML = sum.bp ? [
    statTile('平均', sum.bp.sys + '/' + sum.bp.dia, '量了 ' + sum.bp.n + ' 次（' + bpDays + ' 天）'),
    statTile('最高', sum.bp.max.sys + '/' + sum.bp.max.dia, '')
  ].join('') : '';
  $('glStats').innerHTML = sum.glucose.map(g => statTile(g.label + '平均', String(g.avg), g.n + ' 次' + (g.min !== g.max ? '・' + g.min + '～' + g.max : ''))).join('');
  if (bpChart) { bpChart.destroy(); bpChart = null; }
  if (glChart) { glChart.destroy(); glChart = null; }
  if (typeof Chart === 'undefined') return;
  const opts = (y) => ({
    responsive: true, maintainAspectRatio: false, animation: false, spanGaps: true,
    plugins: { legend: { display: true, position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } } },
    scales: { y: { ...y, grid: { color: '#f5f5f4' } }, x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true } } }
  });
  const ref = (label, value) => ({ label, data: Array(dates.length).fill(value), borderColor: '#a8a29e', borderDash: [5, 5], borderWidth: 1.5, pointRadius: 0 });
  if (bpOn && v.hasBp) {
    bpChart = new Chart($('bpChart').getContext('2d'), {
      type: 'line',
      data: { labels, datasets: [
        { label: '上面（收縮壓）', data: v.bp.sys, borderColor: '#e11d48', backgroundColor: '#e11d48', borderWidth: 2.5, pointRadius: 3 },
        { label: '下面（舒張壓）', data: v.bp.dia, borderColor: '#2563eb', backgroundColor: '#2563eb', borderWidth: 2.5, pointRadius: 3 },
        ref('130/80', 130), { ...ref('', 80) }
      ] },
      options: { ...opts({ suggestedMin: 60, suggestedMax: 160, title: { display: true, text: 'mmHg' } }), plugins: { legend: { display: true, position: 'bottom', labels: { boxWidth: 12, font: { size: 11 }, filter: (it) => it.text } } } }
    });
  }
  if (glOn && v.hasGlucose) {
    glChart = new Chart($('glChart').getContext('2d'), {
      type: 'line',
      data: { labels, datasets: Object.entries(v.glucose).map(([k, data]) => ({ label: glucoseKindLabel(k), data, borderColor: GL_COLORS[k], backgroundColor: GL_COLORS[k], borderWidth: 2.5, pointRadius: 3 })) },
      options: opts({ suggestedMin: 60, suggestedMax: 200 })
    });
  }
}
export let sleepChart = null;
export function renderSleepChart(dates, labels) {
  const rows = dates.map(d => daySleep(state.days[d] || {}));
  const has = rows.some(r => r.total > 0);
  // 功能開關關掉睡眠、這段期間也沒記：整張卡片不出現
  $('sleepCard').classList.toggle('hidden', !has && !featureOn(state.profile, 'sleep'));
  $('sleepEmpty').classList.toggle('hidden', has);
  $('sleepChartWrap').classList.toggle('hidden', !has);
  if (sleepChart) { sleepChart.destroy(); sleepChart = null; }
  const withSleep = rows.filter(r => r.total > 0);
  const qs = rows.filter(r => r.quality != null);
  const avg = withSleep.length ? withSleep.reduce((a, r) => a + r.total, 0) / withSleep.length : null;
  const short = withSleep.filter(r => r.total < 360).length;
  const napTotal = rows.reduce((a, r) => a + r.nap, 0);
  $('sleepStats').innerHTML = has ? [
    statTile('平均睡眠', avg != null ? r1(avg / 60) + ' 小時' : '–', withSleep.length + ' 天有記錄'),
    statTile('平均品質', qs.length ? sleepQualityLabel(Math.round(qs.reduce((a, r) => a + r.quality, 0) / qs.length)) : '–', qs.length ? '1–5 分：' + r1(qs.reduce((a, r) => a + r.quality, 0) / qs.length) : ''),
    statTile('睡不到 6 小時', short + ' 天', ''),
    statTile('補眠合計', napTotal ? fmtDuration(napTotal) : '–', '')
  ].join('') : '';
  // 睡眠和當天飲食的關係（今天還沒吃完不算；各組至少 2 天才顯示）
  const good = [];
  const bad = [];
  dates.forEach((d, i) => {
    const r = rows[i];
    if (!r.night || d >= todayStr()) return;
    const t = dayTotals(d);
    if (!t.count) return;
    if (r.night >= 420) good.push(t.kcal); else if (r.night < 360) bad.push(t.kcal);
  });
  const mean = (a) => Math.round(a.reduce((x, y) => x + y, 0) / a.length);
  let insight = '';
  if (good.length >= 2 && bad.length >= 2) {
    const g = mean(good);
    const b = mean(bad);
    insight = `💡 前一晚睡滿 7 小時的日子，平均吃 <b>${g.toLocaleString()}</b> kcal；睡不到 6 小時的日子，平均吃 <b>${b.toLocaleString()}</b> kcal` +
      (b - g >= 100 ? `，多了 ${(b - g).toLocaleString()} kcal。睡飽真的有幫助！` : '。');
  } else if (has) {
    insight = '💡 多記幾天，這裡會比較「睡飽」和「沒睡飽」的那天各吃了多少。';
  }
  $('sleepInsight').innerHTML = insight;
  if (!has || typeof Chart === 'undefined') return;
  sleepChart = new Chart($('sleepChart').getContext('2d'), {
    type: 'bar',
    data: {
      labels,
      datasets: [
        { label: '夜間睡眠', data: rows.map(r => r.night ? r1(r.night / 60) : null), backgroundColor: '#6366f1', borderRadius: 4, stack: 's', barPercentage: 0.6 },
        { label: '補眠', data: rows.map(r => r.nap ? r1(r.nap / 60) : null), backgroundColor: '#c4b5fd', borderRadius: 4, stack: 's', barPercentage: 0.6 },
        { label: '7 小時', data: Array(dates.length).fill(7), type: 'line', borderColor: '#a8a29e', borderDash: [5, 5], borderWidth: 1.5, pointRadius: 0 }
      ]
    },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      plugins: { legend: { display: true, position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } } },
      scales: { y: { stacked: true, beginAtZero: true, suggestedMax: 10, title: { display: true, text: '小時' }, grid: { color: '#f5f5f4' } }, x: { stacked: true, grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true } } }
    }
  });
}
export function metricSeries(dates, key) {
  if (key === 'bmi') return dates.map(d => calcBmi(num((state.days[d] || {}).weight), state.profile.height));
  return dates.map(d => num((state.days[d] || {})[key]));
}
export function renderBodyChart(dates, labels) {
  const options = [{ key: 'weight', label: '體重' }];
  if (state.profile.height) options.push({ key: 'bmi', label: 'BMI' });
  MEASURES.slice(1).forEach(m => { if (metricSeries(dates, m.key).some(v => v != null)) options.push({ key: m.key, label: m.label }); });
  if (!options.some(o => o.key === ui.bodyMetric)) ui.bodyMetric = 'weight';
  $('bodyMetricGroup').innerHTML = options.length > 1
    ? options.map(o => `<button type="button" data-metric="${o.key}" class="range-btn ${o.key === ui.bodyMetric ? 'is-active' : ''}">${o.label}</button>`).join('')
    : '';
  const key = ui.bodyMetric;
  const meta = key === 'bmi' ? { label: 'BMI', unit: '' } : MEASURE_META[key];
  const data = metricSeries(dates, key);
  const pts = data.filter(v => v != null);
  const has = pts.length > 0;
  // 體重：每天的點之外，加 7 天平均線（每天會因水分、鹽分上下跳，看平均比較準）
  const avg = key === 'weight' ? rollingAverage(state.days, 'weight', dates) : null;
  const avgPts = avg ? avg.filter(v => v != null) : [];
  $('weightEmpty').classList.toggle('hidden', has);
  $('weightChartWrap').classList.toggle('hidden', !has);
  $('weightAvgNote').classList.toggle('hidden', !(has && avg));
  const signed = (d) => (d > 0 ? '+' : '') + r1(d);
  $('bodyMetricSummary').textContent = !has ? ''
    : avg
      ? '最新 ' + pts[pts.length - 1] + ' kg・7 天平均 ' + avgPts[avgPts.length - 1] + ' kg' + (avgPts.length > 1 ? '（期間 ' + signed(avgPts[avgPts.length - 1] - avgPts[0]) + '）' : '')
      : '最新 ' + pts[pts.length - 1] + (meta.unit ? ' ' + meta.unit : '') + (pts.length > 1 ? '・期間 ' + signed(pts[pts.length - 1] - pts[0]) : '');
  if (weightChart) { weightChart.destroy(); weightChart = null; }
  if (!has || typeof Chart === 'undefined') return;
  const ds = avg
    ? [
        { label: '7 天平均', data: avg, borderColor: '#0369a1', backgroundColor: '#0369a1', spanGaps: true, tension: 0.3, pointRadius: 0, borderWidth: 3 },
        { label: '每天體重', data, borderColor: '#bae6fd', backgroundColor: '#0ea5e9', spanGaps: true, tension: 0.25, pointRadius: 3.5, borderWidth: 1 }
      ]
    : [{ label: meta.label + (meta.unit ? '（' + meta.unit + '）' : ''), data, borderColor: '#0ea5e9', backgroundColor: '#0ea5e9', spanGaps: true, tension: 0.25, pointRadius: 3 }];
  const line = (label, v, color) => ds.push({ label, data: Array(dates.length).fill(v), borderColor: color, borderDash: [5, 5], pointRadius: 0, borderWidth: 1.5 });
  if (key === 'weight' && state.targets.weight) line('目標體重', state.targets.weight, '#a8a29e');
  if (key === 'bmi') { line('健康上限 24', 24, '#f59e0b'); line('過輕 18.5', 18.5, '#7dd3fc'); }
  if (key === 'waist' && waistRisk(1, state.profile.sex)) line('腹部肥胖標準', waistRisk(1, state.profile.sex).limit, '#f59e0b');
  weightChart = new Chart($('weightChart').getContext('2d'), {
    type: 'line',
    data: { labels, datasets: ds },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      plugins: { legend: { display: ds.length > 1, position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } } },
      scales: { y: { grace: '8%', grid: { color: '#f5f5f4' } }, x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true } } }
    }
  });
}
/* ---------------- 餐點照片牆（js/photowall.js） ---------------- */
export let wallMonday = null;
export function renderPhotoWall() {
  const dates = weekOf(wallMonday);
  const today = todayStr();
  const shown = dates.filter(d => d <= today);   // 還沒到的日子不列
  const days = wallDays(state.logs, shown, MEAL_KEYS).reverse();   // 最近的在上面
  $('wallRange').textContent = fmtMD(dates[0]) + '～' + fmtMD(dates[6]);
  $('wallNext').disabled = dates[6] >= today;
  const n = wallPhotoCount(days);
  $('wallSummary').textContent = n ? '這週有 ' + n + ' 筆附照片的記錄。' : '這週還沒有附照片的記錄。記的時候拍一張，回頭看很有感覺，給營養師看也比較清楚。';
  $('wallDays').innerHTML = days.map(d => `<section class="space-y-2">
      <div class="flex items-baseline gap-2 flex-wrap">
        <span class="text-lg font-bold text-stone-900">${esc(fmtMD(d.date))}（${WEEKDAY[parseDate(d.date).getDay()]}）</span>
        <span class="text-base text-stone-500 tabular-nums">${d.count ? '共 ' + d.kcal + ' 大卡・記了 ' + d.count + ' 筆' : '沒有記錄'}</span>
      </div>
      ${d.items.length ? `<div class="grid grid-cols-3 gap-2">${d.items.map(it => `<button type="button" data-wall="${esc(d.date)}|${esc(it.id)}" class="wall-cell" aria-label="${esc(MEAL_META[it.meal].label + ' ' + it.name)}">
          <img data-photo-id="${esc(it.id)}" alt="" class="wall-img" />
          <span class="block text-sm font-semibold text-stone-800 leading-tight">${MEAL_META[it.meal].label}${it.pending ? '<span class="text-amber-700">・待查</span>' : ''}</span>
          <span class="block text-sm text-stone-500 tabular-nums">${it.kcal} 大卡</span>
        </button>`).join('')}</div>` : (d.count ? '<p class="text-base text-stone-400">這天的記錄沒有照片</p>' : '')}
    </section>`).join('');
  hydratePhotos($('wallDays'));
}

// 別的檔案要改這些變數時用（ES module 只能在宣告的檔案裡重新指定）
export function setWallMonday(v) { wallMonday = v; return v; }

// 綁定事件、填入固定的畫面內容（app.js 啟動時依序呼叫）
export function setup() {
  $('bodyMetricGroup').addEventListener('click', (e) => {
    const b = e.target.closest('[data-metric]');
    if (!b) return;
    ui.bodyMetric = b.getAttribute('data-metric');
    renderTrends();
  });
  $('wallPrev').addEventListener('click', () => { wallMonday = addDays(wallMonday, -7); renderPhotoWall(); $('scr-photowall').querySelector('.scr-body').scrollTop = 0; });
  $('wallNext').addEventListener('click', () => { wallMonday = addDays(wallMonday, 7); renderPhotoWall(); $('scr-photowall').querySelector('.scr-body').scrollTop = 0; });
  $('wallDays').addEventListener('click', (e) => {
    const c = e.target.closest('[data-wall]');
    if (!c) return;
    const [date, id] = c.getAttribute('data-wall').split('|');
    openLightbox(date, id);
  });
  $('copyYesterdayBtn').addEventListener('click', () => {
    const prev = state.logs[addDays(ui.date, -1)] || [];
    if (!prev.length) { showToast('前一天沒有記錄'); return; }
    const cur = state.logs[ui.date] || (state.logs[ui.date] = []);
    cur.push(...copyEntries(prev, { makeId: uid, at: now() }));
    persist();
    renderAll();
    showToast('已複製前一天 ' + prev.length + ' 筆（不含照片）');
  });
  $('clearDayBtn').addEventListener('click', () => {
    const list = state.logs[ui.date] || [];
    if (!list.length) { showToast('本日沒有記錄'); return; }
    openConfirm('清空本日記錄', '確定要刪除 ' + ui.date + ' 的 ' + list.length + ' 筆飲食記錄嗎？（身體數據與備註會保留）', async () => {
      for (const it of list) { await deleteEntryPhotos(it); tombstone('e:' + it.id); }
      delete state.logs[ui.date];
      persist();
      renderAll();
      showToast('已清空本日記錄');
    }, '刪除');
  });
}

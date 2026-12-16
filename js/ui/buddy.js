// 小芽、小成就、小芽週報
// （從 js/app.js 拆出來；app.js 只負責依序啟動）
import { MEAL_KEYS, MEAL_META } from '../nutrition.js';
import { periodSummary, buildReportText } from '../report.js';
import { lastWeek, buildWeekly, weeklyText } from '../highlights.js';
import { calcBmi, daySleep, rollingAverage, muscleChange } from '../body.js';
import { mascotSVG, castMessages, buildMascotMessages } from '../mascot.js';
import { catSVG, docSVG } from '../characters.js';
import { buildInsights } from '../insights.js';
import { computeBadges, newBadges, badgesToShow, remainText } from '../achievements.js';
import { recalcHint } from '../targets.js';
import { foodDiaryLines, weekReviewPrompt } from '../ai.js';
import { featuresOff, BADGE_FEATURE } from '../features.js';
import { canSendFeedback } from '../invite.js';
import { INVITE_URL } from '../config.js';
import { $, addDays, datesBetween, dayTotals, esc, fmtMD, num, parseDate, persistLocal, r1, showError, showToast, state, todayStr, ui } from './core.js';
import { openScreen } from './screens.js';
import { dayWaterGoal, getDay } from './body-log.js';
import { WEEKDAY } from './photo-log.js';
import { aiKey, aiPasteOn, setBox, shareToAi } from './ai-scan.js';
import { reportContext } from './report-page.js';
/* ---------------- 小芽 ---------------- */
export let mascotIdx = 0;
export let mascotMsgs = [];
export function computeStreak(date) {
  const has = (d) => (state.logs[d] || []).length > 0;
  const todayLogged = has(date);
  let d = todayLogged ? date : addDays(date, -1);
  let n = 0;
  while (has(d) && n < 2000) { n++; d = addDays(d, -1); }
  return { n, todayLogged };
}
/* ---------------- 小成就（js/achievements.js；全部從記錄算） ---------------- */
// 體重前進的方向：有目標體重看目標，沒有就看 BMI（過重想減、過輕想增、正常不算）
export function weightDir() {
  const w = weightInfo(todayStr());
  if (!w) return 0;
  const tw = num(state.targets.weight);
  if (tw) return Math.abs(w.now - tw) < 0.05 ? 0 : Math.sign(tw - w.now);
  const bmi = calcBmi(w.now, state.profile.height);
  return bmi == null ? -1 : bmi >= 24 ? -1 : bmi < 18.5 ? 1 : 0;
}
export function currentBadges() {
  const today = todayStr();
  const dates = [...new Set([...Object.keys(state.logs), ...Object.keys(state.days)])].filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= today).sort();
  const facts = dates.map(date => {
    const d = state.days[date] || {};
    const water = num(d.water) || 0;
    return { date, food: (state.logs[date] || []).length > 0, water: water > 0 && water >= (dayWaterGoal(date) || 1500),
      weigh: num(d.weight) != null, sleep: daySleep(d).night > 0, move: Boolean(num(d.exMin) > 0 || String(d.exercise || '').trim() || num(d.steps) > 0),
      walk: num(d.steps) > 0 && num(d.steps) >= (state.targets.steps || 1) };
  });
  const weights = dates.filter(date => num((state.days[date] || {}).weight) != null).map(date => ({ date, kg: num(state.days[date].weight) }));
  const helper = INVITE_URL && canSendFeedback(state.meta.invite) ? ((state.meta.contribStats && state.meta.contribStats.approved) || []) : null;
  const res = computeBadges({ facts, weights, dir: weightDir(), today, helper });
  // 關掉的功能（喝水、睡眠…）不列那一組
  const off = new Set(featuresOff(state.profile));
  return { ...res, badges: res.badges.filter(b => !off.has(BADGE_FEATURE[b.group])) };
}
// 這台裝置還沒慶祝過的新成就；第一次用這個功能時，以前得到的全部當成看過（不要一次放一堆彩帶）
export function freshBadges(badges) {
  if (!Array.isArray(state.meta.badgesSeen)) {
    state.meta.badgesSeen = badges.filter(b => b.earnedOn).map(b => b.id);
    persistLocal();
    return [];
  }
  return newBadges(badges, state.meta.badgesSeen);
}
export function markBadgesSeen(list) {
  if (!list.length) return;
  state.meta.badgesSeen = [...new Set([...(state.meta.badgesSeen || []), ...list.map(b => b.id)])];
  persistLocal();
}
export function renderBadges() {
  const { stats, badges } = currentBadges();
  const got = badges.filter(b => b.earnedOn);
  $('badgeSummary').innerHTML = `<div class="text-xl font-bold">已經得到 ${got.length} 個小成就</div>
    <div>🔥 ${stats.streak ? '現在連續記錄 ' + stats.streak + ' 天' : '今天記一筆，就開始連續'}${stats.longest > stats.streak ? '（最長 ' + stats.longest + ' 天）' : ''}</div>
    <div>📒 累計記錄 ${stats.days} 天</div>`;
  $('badgeList').innerHTML = badgesToShow(badges).map(({ group, earned, next }) => `<section class="space-y-2">
    <h3 class="text-lg font-bold text-stone-900">${group.emoji} ${esc(group.name)}<span class="text-sm font-normal text-stone-500">　${esc(group.hint)}</span></h3>
    <div class="badge-grid">${earned.map(b => `<div class="badge" data-badge="${b.id}"><span class="b-ic">${b.emoji}</span><span class="b-t">${esc(b.title)}</span>${b.life ? `<span class="b-s">${esc(b.life)}</span>` : ''}<span class="b-s">${fmtMD(b.earnedOn)} 得到</span></div>`).join('')}
      ${next ? `<div class="badge next" data-badge-next="${next.id}"><span class="b-ic">${next.emoji}</span><span class="b-t">${esc(next.title)}</span><span class="b-s">${esc(remainText(next))}</span>
        <span class="b-bar"><span style="width:${Math.min(100, Math.round((next.have || 0) / next.need * 100))}%"></span></span></div>` : ''}</div>
  </section>`).join('');
}
export function renderBadgeTile(badges) {
  const n = badges.filter(b => b.earnedOn).length;
  $('badgeTileSub').textContent = n ? '已經得到 ' + n + ' 個：連續記錄、喝水、量體重…' : '連續記錄、喝水、量體重…';
}
export function weightInfo(date) {
  const keys = Object.keys(state.days).filter(k => k <= date && num(state.days[k].weight) != null).sort();
  if (!keys.length) return null;
  const last = keys[keys.length - 1];
  if (last < addDays(date, -45)) return null;
  const weekRef = keys.filter(k => k <= addDays(date, -7)).pop() || (keys.length > 1 && keys[0] >= addDays(date, -7) ? keys[0] : null);
  return {
    now: num(state.days[last].weight),
    week: weekRef && weekRef !== last ? num(state.days[weekRef].weight) : null,
    first: num(state.days[keys[0]].weight),
    measuredToday: last === date
  };
}
// 跨模組提醒要的資料：這天、前一天、前兩天
export function insightDay(date) {
  const d = getDay(date, false);
  const t = dayTotals(date);
  return {
    weight: num(d.weight), bowel: d.bowel == null ? null : Number(d.bowel), water: num(d.water),
    kcal: t.kcal, count: t.count, veg: t.ex.veg, exItems: t.exItems
  };
}
export function dayInsights(date) {
  return buildInsights({
    isToday: date === todayStr(), targetKcal: state.targets.kcal,
    d: [0, -1, -2].map(n => insightDay(addDays(date, n))),
    lastNightMin: daySleep(getDay(date, false)).night || null,
    recalcKg: date === todayStr() ? recalcHint(state.targets.calc, rollingAverage(state.days, 'weight', [date])[0]) : null,
    muscle: (() => { const m = muscleChange(state.days, date); return m && m.to >= addDays(date, -14) ? m : null; })()
  }).sort((a, b) => b.pri - a.pri);
}
// 小芽關掉時，提醒改用首頁的小卡片列出來（沒有提醒就不顯示）
export function renderTips(insights) {
  $('tipsCard').classList.toggle('hidden', !insights.length);
  if (!insights.length) return;
  $('tipsTitle').textContent = ui.date === todayStr() ? '今天的小提醒' : fmtMD(ui.date) + ' 的小提醒';
  $('tipsList').innerHTML = insights.map(m => `<li>${esc(m.text)}</li>`).join('');
}
/* ---------------- 小芽週報 ---------------- */
export function weeklyData() {
  const wk = lastWeek(todayStr());
  const sum = periodSummary(reportContext(), datesBetween(wk.from, wk.to));
  return { ...wk, sum, ...buildWeekly(sum) };
}
// 首頁卡片：週一起出現，上週有記 3 天以上、還沒看過才顯示
export function renderWeeklyCard() {
  const wk = lastWeek(todayStr());
  const logged = datesBetween(wk.from, wk.to).filter(d => (state.logs[d] || []).length).length;
  const show = ui.date === todayStr() && logged >= 3 && state.meta.weeklySeen !== wk.from;
  $('weeklyCard').classList.toggle('hidden', !show);
  if (show) $('weeklyCardSub').textContent = fmtMD(wk.from) + '～' + fmtMD(wk.to) + ' 出來了，點這裡看';
}
export let lastWeekly = null;
export function renderWeekly() {
  const w = weeklyData();
  lastWeekly = w;
  if (state.meta.weeklySeen !== w.from) { state.meta.weeklySeen = w.from; persistLocal(); renderWeeklyCard(); }
  const empty = w.sum.loggedDays === 0;
  $('weeklyMascot').innerHTML = state.meta.mascot === false && palsOn().cat ? catSVG(empty ? 'calm' : 'cheer') : mascotSVG(empty ? 'calm' : 'cheer');
  $('weeklyRange').textContent = fmtMD(w.from) + '～' + fmtMD(w.to);
  $('weeklyEmpty').classList.toggle('hidden', !empty);
  $('weeklyGood').parentElement.classList.toggle('hidden', empty);
  $('weeklyTry').parentElement.classList.toggle('hidden', empty);
  $('weeklyShareBtn').classList.toggle('hidden', empty);
  // 有開「用自己的 AI App」或 Gemini Key 的人才出現（沒在用 AI 的人不會多一顆看不懂的按鈕）
  $('weeklyAiBtn').classList.toggle('hidden', empty || !(aiPasteOn() || aiKey()));
  setBox('weeklyAiNote', null, '');
  $('weeklyGood').innerHTML = w.good.map(g => `<li class="rounded-2xl bg-emerald-50 border border-emerald-200 p-3 text-lg font-semibold text-emerald-900 leading-relaxed">✓ ${esc(g)}</li>`).join('');
  $('weeklyTry').textContent = '👉 ' + w.tryNext;
}
// 設定裡勾了誰：小芽 meta.mascot、小貓 meta.cat、營養師 meta.doc。
// 小貓、營養師沒設過的話跟著小芽（以前關掉小芽的人，不會突然冒出新角色）
export function palsOn() {
  const sprout = state.meta.mascot !== false;
  const on = (k) => state.meta[k] != null ? state.meta[k] !== false : sprout;
  return { sprout, cat: on('cat'), doc: on('doc') };
}
export function docSeenToday() {
  const d = state.meta.docSeen;
  return d && d.date === todayStr() ? d.keys || [] : [];
}
export function renderMascot() {
  const card = $('mascotCard');
  const insights = dayInsights(ui.date);
  const pals = palsOn();
  const isToday = ui.date === todayStr();
  const { badges } = currentBadges();
  renderBadgeTile(badges);
  const fresh = isToday ? freshBadges(badges) : [];
  if (!pals.sprout && !pals.cat && !pals.doc) {
    card.classList.add('hidden'); renderTips(insights);
    if (fresh.length) { markBadgesSeen(fresh); showToast('🏅 得到新的小成就：' + fresh[0].title, '看看', () => openScreen('scr-badges'), 8000); }
    return;
  }
  const t = dayTotals(ui.date);
  const d = getDay(ui.date, false);
  const w = weightInfo(ui.date);
  const bmi = w ? calcBmi(w.now, state.profile.height) : null;
  const streak = computeStreak(ui.date);
  mascotMsgs = castMessages(buildMascotMessages({
    isToday, hour: new Date().getHours(), count: t.count, kcal: t.kcal, targetKcal: state.targets.kcal,
    meals: MEAL_KEYS.filter(k => t.meals[k] > 0).length, streak, weight: w, newBadge: fresh[0] || null,
    steps: num(d.steps), stepsTarget: state.targets.steps || null,
    targetWeight: num(state.targets.weight), bmi, water: num(d.water) || 0, waterGoal: dayWaterGoal(ui.date),
    protein: t.macroItems ? t.p : 0, proteinTarget: num(state.targets.p),
    lastNight: daySleep(getDay(ui.date, false)),
    exercise: d.exercise || (d.exMin ? d.exMin + ' 分鐘' : ''),
    insights, off: featuresOff(state.profile)
  }), { ...pals, isToday, docSeen: docSeenToday() });
  // 只勾營養師時，營養師沒說到的提醒照樣放在「小提醒」卡片
  const said = new Set(mascotMsgs.map(m => m.key));
  renderTips(pals.sprout || pals.cat ? [] : insights.filter(m => !said.has(m.key)));
  if (!mascotMsgs.length) { card.classList.add('hidden'); return; }
  card.classList.remove('hidden');
  mascotIdx = 0;
  showMascotMsg();
  markBadgesSeen(fresh);
  const chips = [];
  // 連續天數和小成就可以點，打開「我的小成就」
  if (streak.n >= 1) chips.push(`<button type="button" data-screen="scr-badges" class="mascot-chip">🔥 連續 ${streak.n} 天 ›</button>`);
  const nBadges = badges.filter(b => b.earnedOn).length;
  if (nBadges) chips.push(`<button type="button" data-screen="scr-badges" class="mascot-chip">🏅 小成就 ${nBadges} ›</button>`);
  if (w && w.week != null) { const dl = r1(w.now - w.week); chips.push('⚖️ 這週 ' + (dl > 0 ? '+' : dl < 0 ? '−' : '±') + Math.abs(dl) + ' kg'); }
  if (bmi) chips.push('BMI ' + bmi);
  $('mascotChips').innerHTML = chips.map(c => c.startsWith('<button') ? c : `<span class="mascot-chip">${c}</span>`).join('');
  const top = mascotMsgs[0];
  if (top && top.mood === 'cheer' && state.meta.lastCheer !== top.key) {
    state.meta.lastCheer = top.key;
    persistLocal();
    burstConfetti();
  }
}
// 這一句的角色：營養師說的時候她站前面，小芽、小貓縮小在旁邊加油；其他時候小芽和小貓一起
export const SPROUT_MOODS = ['cheer', 'happy', 'encourage', 'calm', 'hello'];
export function mascotArt(m) {
  const pals = palsOn();
  const pal = (svg, sm) => `<span class="pal${sm ? ' pal-sm' : ''}">${svg}</span>`;
  const sproutMood = SPROUT_MOODS.includes(m.mood) ? m.mood : 'happy';
  if (m.who === 'doc') {
    return pal(docSVG('calm')) +
      (pals.sprout ? pal(mascotSVG('encourage'), true) : '') +
      (pals.cat ? pal(catSVG(m.pose === 'sleepy' ? 'sleepy' : 'encourage'), true) : '');
  }
  return (pals.sprout ? pal(mascotSVG(sproutMood)) : '') + (pals.cat ? pal(catSVG(m.pose || m.mood)) : '');
}
export function showMascotMsg() {
  const m = mascotMsgs[mascotIdx % mascotMsgs.length];
  if (!m) return;
  const doc = m.who === 'doc';
  const btn = $('mascotBtn');
  btn.innerHTML = mascotArt(m);
  const n = btn.querySelectorAll('.pal').length;
  $('mascotCard').classList.toggle('mascot-multi', n > 1);
  $('mascotCard').classList.toggle('mascot-doc', doc);
  btn.setAttribute('aria-label', (doc ? '營養師' : '小芽') + '，點一下看下一句');
  $('mascotWho').textContent = doc ? '營養師：' : '';
  $('mascotMsg').textContent = m.text;
  // 營養師一天最多出來 DOC_PER_DAY 次：說過的 key 記在這台裝置
  if (doc && ui.date === todayStr()) {
    const keys = docSeenToday();
    if (!keys.includes(m.key)) { state.meta.docSeen = { date: todayStr(), keys: [...keys, m.key] }; persistLocal(); }
  }
}
export function burstConfetti() {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const box = $('confetti');
  const colors = ['#facc15', '#34d399', '#60a5fa', '#f472b6', '#fb923c'];
  box.innerHTML = Array.from({ length: 26 }, (_, i) =>
    `<span style="left:${Math.random() * 100}%;background:${colors[i % colors.length]};animation-delay:${Math.random() * 0.5}s"></span>`).join('');
  setTimeout(() => { box.innerHTML = ''; }, 2600);
}

// 綁定事件、填入固定的畫面內容（app.js 啟動時依序呼叫）
export function setup() {
  // 一週回顧：摘要＋每天吃了什麼＋請 AI 怎麼回答，用分享選單傳給自己的 AI App（App 不另外傳送）
  $('weeklyAiBtn').addEventListener('click', async () => {
    if (!lastWeekly) return;
    const dates = datesBetween(lastWeekly.from, lastWeekly.to);
    const diary = foodDiaryLines(state.logs, dates, {
      meals: MEAL_KEYS.map(k => [k, MEAL_META[k].label]),
      dayLabel: (d) => fmtMD(d) + '（' + WEEKDAY[parseDate(d).getDay()] + '）'
    });
    const text = weekReviewPrompt(buildReportText(reportContext(), { from: lastWeekly.from, to: lastWeekly.to }), diary);
    const how = await shareToAi(text, null);
    if (how === 'shared') setBox('weeklyAiNote', 'ok', '傳好了。AI 回答後，挑一件做得到的試試看；有吃藥或身體的問題，還是要問營養師。');
    else if (how === 'copied') setBox('weeklyAiNote', 'info', '已經複製好了。打開你的 AI App（ChatGPT、Gemini…），長按輸入框 →「貼上」，再送出。');
    else if (how === 'failed') showError('沒辦法分享，也沒辦法複製。請改用「傳到 LINE／分享」，把週報傳給營養師。');
  });
  $('weeklyShareBtn').addEventListener('click', async () => {
    if (!lastWeekly) return;
    const text = weeklyText({ ...lastWeekly, name: state.profile.name }, fmtMD);
    try {
      if (navigator.share) { await navigator.share({ text }); return; }
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }
    try { await navigator.clipboard.writeText(text); showToast('已複製週報，貼到 LINE 即可'); } catch (e) { showError('無法複製'); }
  });
  // 點角色：跳一下、冒個愛心，再換下一句
  $('mascotBtn').addEventListener('click', () => {
    if (mascotMsgs.length > 1) {
      mascotIdx = (mascotIdx + 1) % mascotMsgs.length;
      showMascotMsg();
    }
    const btn = $('mascotBtn');
    btn.classList.remove('pal-tap'); void btn.offsetWidth; btn.classList.add('pal-tap');
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const pop = document.createElement('span');
    pop.className = 'pal-pop';
    pop.textContent = ['💕', '✨', '🌱', '😺'][Math.floor(Math.random() * 4)];
    $('mascotCard').appendChild(pop);
    setTimeout(() => pop.remove(), 900);
  });
}

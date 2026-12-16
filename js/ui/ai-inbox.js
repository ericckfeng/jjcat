// AI 收件匣：設定 → 資料與備份開啟（App 在雲端硬碟建「JJCAT 收件匣」試算表和「給 AI 的說明」），
// 同步完、按「立刻檢查」時讀回來，首頁出現「AI 幫你記了 N 筆」，確認後才記下來。（純函式在 js/inbox.js）
import * as cloud from '../cloud.js';
import { MEAL_META } from '../nutrition.js';
import { activeAdvice } from '../advice.js';
import { servingKcal, servingText } from '../myfoods.js';
import { INBOX_NAME, GUIDE_NAME, inboxCsvHead, parseInbox, inboxEntry, guideText, agentPrompt, practiceCsvHead, parsePracticeInbox } from '../inbox.js';
import { PRACTICE_SHEET, cleanPractice, practiceLine } from '../mindful.js';
import { getDay, setDayField } from './body-log.js';
import { $, esc, fmtMD, inferMeal, now, nowTime, openConfirm, persist, persistLocal, showError, showToast, state, todayStr, uid } from './core.js';
import { closeScreen } from './screens.js';
import { renderAll } from './today.js';
import { customFoods } from './my-foods.js';
import { setBox } from './ai-scan.js';

const CHECK_EVERY = 2 * 60 * 1000;      // 自動檢查最多 2 分鐘一次（每次同步完都會叫）
const GUIDE_EVERY = 24 * 3600 * 1000;   // 說明一天更新一次（目標、我的食物、叮嚀可能改了）

export let inboxRows = [];       // 還沒處理的列（parseInbox 的結果）
export let inboxPicked = new Set();
let checking = false;

export const inboxMeta = () => state.meta.inbox || {};
export const inboxOn = () => Boolean(inboxMeta().on && inboxMeta().id);
// 記過、略過的列（同步資料，清單形狀：兩台裝置聯集，不會重複記）
export function inboxDone() {
  if (!Array.isArray(state.inboxDone)) state.inboxDone = [];
  return state.inboxDone;
}
function markDone(keys, action) {
  const list = inboxDone();
  const at = now();
  keys.forEach(id => { if (!list.some(x => x.id === id)) list.push({ id, action, updatedAt: at }); });
}

// 正念飲食練習的試算表（Rev. 88）：開過收件匣的舊用戶，下次檢查時補建；找得到原本那一份就用它
async function ensurePracticeSheet() {
  const m = state.meta.inbox;
  if (m.practiceId) return m.practiceId;
  const found = await cloud.findInbox(PRACTICE_SHEET);
  const sheet = found || await cloud.createInbox(PRACTICE_SHEET, practiceCsvHead());
  m.practiceId = sheet.id;
  m.guideAt = 0;   // 說明檔多了練習的寫法，馬上更新
  persistLocal();
  return m.practiceId;
}
// 沒寫時間或餐別：照吃的時間猜餐別
function guessMeal(time) {
  if (!time) return inferMeal();
  const h = Number(time.slice(0, 2));
  return h < 10 ? 'breakfast' : h < 14 ? 'lunch' : h < 17 ? 'snack' : 'dinner';
}
function guideNow() {
  const t = state.targets || {};
  const mine = customFoods().map(f => ({ name: f.name, kcal: servingKcal(f), unit: servingText(f) }));
  const advice = activeAdvice(state.advice).map(a => a.text);
  return guideText({ targets: { kcal: t.kcal, p: t.p, c: t.c, f: t.f }, mine, advice, updated: todayStr() });
}
async function writeGuide() {
  const m = state.meta.inbox;
  const file = await cloud.writeGuide(GUIDE_NAME, guideNow(), m.guideId || null);
  m.guideId = file.id;
  m.guideAt = Date.now();
  persistLocal();
}

/* ---------- 設定 → 資料與備份 ---------- */
export function renderInboxSettings() {
  const c = state.meta.cloud;
  const show = cloud.isConfigured() && c.linked;
  $('inboxSection').classList.toggle('hidden', !show);
  if (!show) return;
  const on = inboxOn();
  $('inboxOnBtn').classList.toggle('hidden', on);
  $('inboxOnBox').classList.toggle('hidden', !on);
  if (on) {
    const m = inboxMeta();
    $('inboxInfo').textContent = '已開啟：雲端硬碟「飲控隨身記」資料夾裡的「' + INBOX_NAME + '」「' + PRACTICE_SHEET + '」試算表和「' + GUIDE_NAME + '」。'
      + (m.checkedAt ? '上次檢查：' + new Date(m.checkedAt).toLocaleString() + '。' : '');
  }
}
async function turnOn() {
  if (!cloud.getToken()) { showError('Google 登入過期了：請先按上面的「立即同步」重新登入，再開啟收件匣'); return; }
  const btn = $('inboxOnBtn');
  btn.disabled = true; btn.textContent = '建立中…';
  try {
    // 這台關掉過、或別台開過：用原本那一份，不要再建一份
    const found = await cloud.findInbox(INBOX_NAME);
    const sheet = found || await cloud.createInbox(INBOX_NAME, inboxCsvHead());
    state.meta.inbox = { ...inboxMeta(), on: true, id: sheet.id };
    await ensurePracticeSheet();
    persistLocal();
    await writeGuide();
    renderInboxSettings();
    setBox('inboxStatus', 'ok', (found ? '找到原本的收件匣，已經開啟。' : '收件匣建好了。') + '\n下一步：按「📋 複製給 AI 的一句話」，貼給你的 AI（Claude Duet、ChatGPT…）。');
    checkInbox({ force: true, report: false });
  } catch (e) {
    setBox('inboxStatus', 'err', '沒辦法建立收件匣：' + ((e && e.message) || '請稍後再試'));
  } finally {
    btn.disabled = false; btn.textContent = '開啟收件匣';
  }
}

/* ---------- 讀收件匣 ---------- */
// 同步完會叫（auto），「立刻檢查」用 force；report：結果寫在設定頁（剛開啟時不要蓋掉下一步的說明）
export async function checkInbox({ force = false, report = force } = {}) {
  if (!inboxOn() || checking || !cloud.getToken()) return;
  const m = state.meta.inbox;
  if (!force && m.checkedAt && Date.now() - m.checkedAt < CHECK_EVERY) return;
  checking = true;
  try {
    const csv = await cloud.readInbox(m.id);
    m.checkedAt = Date.now();
    persistLocal();
    if (csv == null) {   // 使用者把試算表刪了
      state.meta.inbox = { ...m, on: false, id: null };
      persistLocal();
      inboxRows = [];
      if (report) setBox('inboxStatus', 'err', '找不到收件匣（可能被刪掉了）。要用的話再按一次「開啟收件匣」。');
    } else {
      const done = new Set(inboxDone().map(x => x.id));
      inboxRows = parseInbox(csv, { done, today: todayStr(), guessMeal });
      // 正念飲食練習：另一個試算表（被刪掉就重建，下次再讀）
      const pid = await ensurePracticeSheet();
      const pcsv = await cloud.readInbox(pid);
      if (pcsv == null) { m.practiceId = null; persistLocal(); } else inboxRows = inboxRows.concat(parsePracticeInbox(pcsv, { done, today: todayStr(), guessMeal }));
      if (report) setBox('inboxStatus', inboxRows.length ? 'info' : 'ok', inboxRows.length ? '收件匣有 ' + inboxRows.length + ' 筆還沒記，首頁會出現「AI 幫你記了」。' : '收件匣沒有新的。');
      if (!m.guideAt || Date.now() - m.guideAt > GUIDE_EVERY) await writeGuide();
    }
  } catch (e) {
    if (report) setBox('inboxStatus', 'err', '讀不到收件匣：' + ((e && e.message) || '請稍後再試'));
  } finally {
    checking = false;
    renderInboxTile();
    renderInboxSettings();
  }
}

export function renderInboxTile() {
  const n = inboxOn() ? inboxRows.length : 0;
  $('inboxTile').classList.toggle('hidden', !n);
  $('inboxTileT').textContent = 'AI 幫你記了 ' + n + ' 筆';
}

/* ---------- 確認頁 ---------- */
export function openInbox() {
  inboxPicked = new Set(inboxRows.filter(r => !r.problem).map(r => r.key));
  setBox('inboxNote', null, '');
  renderInbox();
}
export function renderInbox() {
  $('inboxList').innerHTML = inboxRows.length ? inboxRows.map(r => {
    const practice = r.kind === 'practice';
    const sub = [fmtMD(r.date) + ' ' + MEAL_META[r.meal].label + (r.time ? ' ' + r.time : ''), practice ? practiceLine(r) : r.grams ? Math.round(r.grams) + ' g' : '', r.by ? '來自 ' + r.by : ''].filter(Boolean).join('・');
    return `<label class="pick-row ${r.problem ? 'opacity-70' : 'cursor-pointer'}">
      <input type="checkbox" data-inbox-key="${esc(r.key)}" class="big-check" ${inboxPicked.has(r.key) ? 'checked' : ''} ${r.problem ? 'disabled' : ''} />
      <span class="min-w-0 flex-1"><span class="block text-lg font-semibold text-stone-900 break-words">${practice ? '🧘 正念飲食練習' : esc(r.name || '（沒有名稱）')}</span>
      <span class="block text-base text-stone-500">${esc(sub)}</span>${practice && r.note ? `<span class="block text-base text-stone-600 break-words">${esc(r.note)}</span>` : ''}
      ${r.problem ? `<span class="block text-base text-rose-700">不能記：${esc(r.problem)}</span>` : ''}</span>
      ${practice ? '' : `<span class="text-lg font-bold text-emerald-700 tabular-nums shrink-0">${r.kcal != null ? r.kcal + ' kcal' : '–'}</span>`}</label>`;
  }).join('') : '<p class="rounded-2xl bg-emerald-50 text-emerald-900 p-4 text-lg">👍 收件匣沒有新的</p>';
  const n = inboxPicked.size;
  $('inboxSaveBtn').textContent = n ? '記下來（' + n + ' 筆）' : '記下來';
  $('inboxSaveBtn').disabled = !n;
  $('inboxSkipBtn').classList.toggle('hidden', inboxRows.length === n);
}
function saveInbox() {
  const all = inboxRows.filter(r => inboxPicked.has(r.key) && !r.problem);
  if (!all.length) return;
  // 正念練習：加進那一天的 mindful
  const practices = all.filter(r => r.kind === 'practice');
  practices.forEach(r => {
    const p = cleanPractice({ ...r, id: uid('mp'), src: r.by || 'AI' });
    const list = Array.isArray(getDay(r.date, false).mindful) ? getDay(r.date, false).mindful : [];
    setDayField('mindful', [...list, p].sort((a, b) => String(a.time || '').localeCompare(String(b.time || ''))), r.date);
  });
  const picked = all.filter(r => r.kind !== 'practice');
  // 同一天同一餐、2 樣以上：標成同一組（和購物車記的一樣）
  const groups = new Map();
  picked.forEach(r => { const g = r.date + '|' + r.meal; groups.set(g, (groups.get(g) || 0) + 1); });
  const groupIds = new Map([...groups].filter(([, n]) => n > 1).map(([g]) => [g, uid('grp')]));
  const at = now();
  picked.forEach(r => {
    const it = { id: uid('item'), time: nowTime(), ...inboxEntry(r), updatedAt: at };
    const gid = groupIds.get(r.date + '|' + r.meal);
    if (gid) it.groupId = gid;
    if (r.date !== todayStr()) it.backfill = true;
    (state.logs[r.date] || (state.logs[r.date] = [])).push(it);
  });
  markDone(all.map(r => r.key), 'logged');
  persist();
  inboxRows = inboxRows.filter(r => !inboxPicked.has(r.key));
  renderAll();
  renderInboxTile();
  const kcal = picked.reduce((s, r) => s + r.kcal, 0);
  showToast('已記下' + (picked.length ? ' ' + picked.length + ' 筆、' + kcal + ' 大卡' : '') + (practices.length ? (picked.length ? '，' : ' ') + practices.length + ' 次正念練習' : '') + (inboxRows.length ? '；還有 ' + inboxRows.length + ' 筆沒記' : ''));
  if (!inboxRows.length) closeScreen(); else { openInbox(); }
}
function skipRest() {
  const rest = inboxRows.filter(r => !inboxPicked.has(r.key));
  if (!rest.length) return;
  openConfirm('不要這 ' + rest.length + ' 筆？', rest.map(r => r.name || '（沒有名稱）').join('、') + '\n\n不會記下來，收件匣裡也不會再出現（試算表的內容不會改）。', () => {
    markDone(rest.map(r => r.key), 'skipped');
    persist();
    inboxRows = inboxRows.filter(r => inboxPicked.has(r.key));
    renderInboxTile();
    if (!inboxRows.length) closeScreen(); else renderInbox();
  }, '不要了');
}

// 綁定事件（app.js 啟動時依序呼叫）
export function setup() {
  $('inboxOnBtn').addEventListener('click', turnOn);
  $('inboxOffBtn').addEventListener('click', () => {
    openConfirm('關閉收件匣', '這台不會再去讀收件匣。雲端硬碟裡的試算表和說明不會刪掉，之後再開啟會繼續用同一份。', () => {
      state.meta.inbox = { ...inboxMeta(), on: false };
      persistLocal();
      inboxRows = [];
      renderInboxTile();
      renderInboxSettings();
      setBox('inboxStatus', null, '');
    }, '關閉');
  });
  $('inboxCopyBtn').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(agentPrompt()); setBox('inboxStatus', 'ok', '已複製。貼給你的 AI：\n' + agentPrompt()); } catch (e) { setBox('inboxStatus', 'info', '請自己複製這段，貼給你的 AI：\n' + agentPrompt()); }
  });
  $('inboxCheckBtn').addEventListener('click', () => checkInbox({ force: true }));
  $('inboxList').addEventListener('change', (e) => {
    const cb = e.target.closest('[data-inbox-key]');
    if (!cb) return;
    const k = cb.getAttribute('data-inbox-key');
    if (cb.checked) inboxPicked.add(k); else inboxPicked.delete(k);
    renderInbox();
  });
  $('inboxSaveBtn').addEventListener('click', saveInbox);
  $('inboxSkipBtn').addEventListener('click', skipRest);
}

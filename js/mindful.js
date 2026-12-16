// 正念飲食練習（純函式，有單元測試）
// 營養師的作業「正念飲食（Mindful Eating）練習」：每次選一餐，記餐前飢餓度、進食原因、餐後飽足度、
// 做到哪幾步、五感發現與身體感受筆記。存在每日資料 days[日期].mindful（一天可以好幾筆），給營養師的報告一起看。

export const REASONS = [
  { key: 'body', label: '身體餓' },
  { key: 'emotion', label: '情緒' },
  { key: 'habit', label: '習慣' },
  { key: 'other', label: '其他' }
];
// 講義的六步驟（「正念飲食六步驟」）
export const STEPS = [
  { key: 'pause', label: '吃前停頓與覺察', hint: '深呼吸 1～2 次，問自己：是肚子真的餓，還是壓力、無聊、焦慮想吃？' },
  { key: 'focus', label: '減少環境分心', hint: '放下手機、關掉電視，專心坐下來吃。' },
  { key: 'senses', label: '五感觀察食物', hint: '看、聞、摸、聽：顏色、形狀、香氣、溫度、咀嚼的聲音。' },
  { key: 'slow', label: '小口細嚼慢嚥', hint: '一小口、多咬幾下再吞，吞完再夾下一口；中途放下餐具休息幾秒。' },
  { key: 'check', label: '中途確認飽足', hint: '吃到一半停一下，飽足程度幾分？夠了就停，不用清盤。' },
  { key: 'accept', label: '溫和接納狀態', hint: '走神、吃太快、想吃甜食都很正常，溫和地把注意力拉回來，不責備自己。' }
];
export const FIRST_BITES = '每次練習不用六步都做到，可以先從一餐的「前三口」開始。';

const score = (v) => { const n = Number(v); return v === '' || v == null || !Number.isFinite(n) || n < 0 || n > 10 ? null : Math.round(n); };
export const reasonLabel = (k) => (REASONS.find(r => r.key === k) || {}).label || '';
export function reasonOf(text) {
  const s = String(text || '').trim();
  const hit = REASONS.find(r => r.key === s || r.label === s || (r.key === 'body' && /身體|肚子|生理|真的餓/.test(s)) || (r.key === 'emotion' && /情緒|壓力|無聊|焦慮|心情|難過|開心/.test(s)) || (r.key === 'habit' && /習慣|時間到|順手/.test(s)));
  return hit ? hit.key : (s ? 'other' : null);
}
// 0～10 的飽足度說明（講義範例：7 分剛好）
export function fullLabel(n) {
  if (n == null) return '';
  return n <= 3 ? '還不飽' : n <= 6 ? '有點飽' : n <= 8 ? '剛好' : '太撐';
}
export function hungerLabel(n) {
  if (n == null) return '';
  return n <= 2 ? '不太餓' : n <= 5 ? '有點餓' : n <= 8 ? '餓' : '非常餓';
}

// 一筆練習（存之前整理）：{ id, meal, time?, hunger, reason, reasonNote?, full, steps: [key], note, src? }
export function cleanPractice(p) {
  const out = {
    id: String(p.id || ''), meal: p.meal || 'lunch',
    hunger: score(p.hunger), full: score(p.full),
    reason: REASONS.some(r => r.key === p.reason) ? p.reason : null,
    steps: (Array.isArray(p.steps) ? p.steps : []).filter(k => STEPS.some(s => s.key === k)),
    note: String(p.note || '').trim().slice(0, 500)
  };
  if (p.time) out.time = String(p.time).slice(0, 5);
  if (out.reason === 'other' && p.reasonNote) out.reasonNote = String(p.reasonNote).trim().slice(0, 40);
  if (p.src) out.src = String(p.src).slice(0, 20);
  return out;
}
export function practiceEmpty(p) {
  return p.hunger == null && p.full == null && !p.reason && !p.steps.length && !p.note;
}

// 一段期間的練習：[{ date, ...練習 }]（照日期、時間排）和摘要
export function practiceRows(days, dates) {
  const rows = [];
  dates.forEach(d => ((days[d] && Array.isArray(days[d].mindful)) ? days[d].mindful : []).forEach(p => rows.push({ date: d, ...p })));
  return rows.sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
}
export function practiceSummary(rows) {
  const avg = (k) => { const v = rows.map(r => r[k]).filter(x => x != null); return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length * 10) / 10 : null; };
  const reasons = Object.fromEntries(REASONS.map(r => [r.key, rows.filter(x => x.reason === r.key).length]));
  const stepCount = Object.fromEntries(STEPS.map(s => [s.key, rows.filter(x => (x.steps || []).includes(s.key)).length]));
  return {
    count: rows.length, days: new Set(rows.map(r => r.date)).size,
    avgHunger: avg('hunger'), avgFull: avg('full'), reasons, stepCount,
    overFull: rows.filter(r => r.full != null && r.full >= 9).length,   // 9 分以上＝太撐
    lowHunger: rows.filter(r => r.hunger != null && r.hunger <= 2).length   // 不太餓還是吃了
  };
}
// 報告、首頁用的一行：餐前 7・身體餓・餐後 7（剛好）・做到 3 步
export function practiceLine(p) {
  return [
    p.hunger != null ? '餐前 ' + p.hunger : '',
    p.reason ? reasonLabel(p.reason) + (p.reasonNote ? '（' + p.reasonNote + '）' : '') : '',
    p.full != null ? '餐後 ' + p.full + '（' + fullLabel(p.full) + '）' : '',
    p.steps && p.steps.length ? '做到 ' + p.steps.length + ' 步' : ''
  ].filter(Boolean).join('・');
}
export function summaryText(s) {
  if (!s.count) return '';
  const rs = REASONS.filter(r => s.reasons[r.key]).map(r => r.label + ' ' + s.reasons[r.key]).join('、');
  return '練習 ' + s.count + ' 次（' + s.days + ' 天）' + (s.avgHunger != null ? '，平均餐前飢餓度 ' + s.avgHunger : '') + (s.avgFull != null ? '、餐後飽足度 ' + s.avgFull : '')
    + (rs ? '；進食原因：' + rs : '') + (s.overFull ? '；吃到太撐（9 分以上）' + s.overFull + ' 次' : '');
}

/* ---------- AI 收件匣：代理人寫進「JJCAT 正念練習」試算表 ---------- */
export const PRACTICE_SHEET = 'JJCAT 正念練習';
export const PRACTICE_HEAD = ['編號', '時間', '日期', '餐別', '餐前飢餓度(0-10)', '進食原因', '餐後飽足度(0-10)', '做到的步驟', '筆記', '寫入者', '狀態'];
// 「做到的步驟」寫法很多（1,3,4／吃前停頓、小口慢嚥）：照編號或關鍵字對回六步
export function stepsOf(text) {
  const s = String(text || '');
  const out = new Set();
  (s.match(/[1-6]/g) || []).forEach(n => out.add(STEPS[Number(n) - 1].key));
  const words = { pause: /停頓|深呼吸|覺察/, focus: /分心|手機|電視/, senses: /五感|觀察|看|聞/, slow: /細嚼|慢嚥|小口|慢/, check: /飽足|暫停|中途/, accept: /接納|不責備|溫和/ };
  Object.entries(words).forEach(([k, re]) => { if (re.test(s)) out.add(k); });
  return STEPS.map(x => x.key).filter(k => out.has(k));
}

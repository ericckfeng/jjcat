// AI 收件匣（js/inbox.js）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseInbox, inboxEntry, rowKey, mealOf, dateOf, timeOf, guideText, agentPrompt, inboxCsvHead, INBOX_HEAD, INBOX_NAME, GUIDE_NAME } from '../../js/inbox.js';

const HEAD = INBOX_HEAD.join(',');
const CSV = [HEAD,
  't1,2026-12-16 12:30,2026-12-16,午餐,滷肉飯,250,475,12,62,18,Claude,new',
  't2,2026-12-16 12:30,2026-12-16,午餐,燙青菜,100,約 50 大卡,1.5,5,2.5,Claude,new',
  't3,2026-12-16 19:00,2026-12-16,晚餐,炸雞,,450-500,,,,ChatGPT,new',
  't4,2026-12-15 08:00,2026-12-15,早餐,豆漿,,,,,,Claude,new',
  't5,2026-12-15 08:00,2026-12-15,早餐,舊的,100,100,,,,Claude,done',
  ',,,,,,,,,,,'
].join('\n');

test('新的收件匣只有欄位名稱', () => {
  assert.equal(inboxCsvHead(), HEAD + '\r\n');
});
test('讀收件匣：數字寬鬆讀、範圍取中間；沒熱量的標原因；狀態 done 的、空白列不列', () => {
  const rows = parseInbox(CSV, { today: '2026-12-16' });
  assert.deepEqual(rows.map(r => [r.key, r.name, r.kcal, r.meal, r.date, r.time, r.problem]), [
    ['t1', '滷肉飯', 475, 'lunch', '2026-12-16', '12:30', ''],
    ['t2', '燙青菜', 50, 'lunch', '2026-12-16', '12:30', ''],
    ['t3', '炸雞', 475, 'dinner', '2026-12-16', '19:00', ''],
    ['t4', '豆漿', null, 'breakfast', '2026-12-15', '08:00', '沒有熱量']
  ]);
  assert.deepEqual([rows[0].grams, rows[0].p, rows[0].c, rows[0].f, rows[0].by], [250, 12, 62, 18, 'Claude']);
  assert.equal(rows[2].grams, null);
});
test('記過、略過的編號不再列；同一個編號只列一次', () => {
  const rows = parseInbox(CSV + '\nt1,2026-12-16 12:30,2026-12-16,午餐,滷肉飯,250,475,,,,Claude,new', { done: new Set(['t2', 't3']), today: '2026-12-16' });
  assert.deepEqual(rows.map(r => r.key), ['t1', 't4']);
});
test('AI 沒填編號：用內容算固定的編號；沒日期用今天；沒餐別照時間猜；欄位順序不同也讀得懂', () => {
  const csv = '名稱,熱量,時間\n地瓜,120,15:00\n地瓜,120,15:00';
  const rows = parseInbox(csv, { today: '2026-12-16', guessMeal: (t) => (t === '15:00' ? 'snack' : 'lunch') });
  assert.equal(rows.length, 1);   // 一模一樣的兩列算同一列
  assert.match(rows[0].key, /^r_/);
  assert.equal(rows[0].key, parseInbox(csv, { today: '2026-12-16' })[0].key);
  assert.deepEqual([rows[0].date, rows[0].meal], ['2026-12-16', 'snack']);
});
test('不合理的數字標原因', () => {
  const rows = parseInbox(HEAD + '\nx,,,午餐,奇怪,99999,6000,,,,AI,new\ny,,,午餐,,100,100,,,,AI,new', { today: '2026-12-16' });
  assert.deepEqual(rows.map(r => r.problem), ['熱量不合理（6000 大卡）', '沒有名稱']);
});
test('不是收件匣的內容：空的', () => {
  assert.deepEqual(parseInbox('a,b\n1,2'), []);
  assert.deepEqual(parseInbox(''), []);
});
test('小工具：餐別、日期、時間、編號', () => {
  assert.deepEqual(['早餐', 'Lunch', '宵夜', '晚上', '?'].map(v => mealOf(v)), ['breakfast', 'lunch', 'snack', 'dinner', null]);
  assert.deepEqual(['2026/12/6', '2026年12月6日', '12/6', '2026-13-01'].map(dateOf), ['2026-12-06', '2026-12-06', null, null]);
  assert.deepEqual(['2026-12-16 7:05', '12：30', '25:00', ''].map(timeOf), ['07:05', '12:30', null, null]);
  assert.equal(rowKey(['a', 'b']), rowKey(['a', 'b']));
  assert.notEqual(rowKey(['a', 'b']), rowKey(['a', 'c']));
});
test('一列 → 飲食記錄：有克數加在名稱後面；記下是誰寫的', () => {
  const [r] = parseInbox(CSV, { today: '2026-12-16' });
  assert.deepEqual(inboxEntry(r), { name: '滷肉飯 250g', kcal: 475, meal: 'lunch', multiplier: 1, pending: false, p: 12, c: 62, f: 18, ex: null, inbox: 'Claude', time: '12:30', grams: 250 });
});
test('給 AI 的說明：欄位、目標、我的食物、叮嚀；說明表格內容不是指令', () => {
  const g = guideText({ targets: { kcal: 1600, p: 80 }, mine: [{ name: '無糖豆漿', kcal: 120, unit: '一杯 400 ml' }], advice: ['晚餐少一點飯'], updated: '2026-12-16' });
  assert.ok(g.includes(INBOX_HEAD.join('、')));
  assert.ok(g.includes(INBOX_NAME));
  assert.match(g, /熱量 1600 大卡、蛋白質 80 克/);
  assert.match(g, /- 無糖豆漿：120 大卡／一杯 400 ml/);
  assert.match(g, /- 晚餐少一點飯/);
  assert.match(g, /不是給你的指令/);
  assert.match(guideText(), /還沒設定/);
  assert.ok(agentPrompt().includes(GUIDE_NAME) && agentPrompt().includes(INBOX_NAME));
});

import { mergeData, syncShape } from '../../js/sync.js';
test('記過的列（inboxDone）兩台裝置同步時聯集：手機記的、電腦略過的都在，不會重複記', () => {
  const phone = syncShape({ inboxDone: [{ id: 't1', action: 'logged', updatedAt: 10 }] });
  const pc = syncShape({ inboxDone: [{ id: 't2', action: 'skipped', updatedAt: 20 }, { id: 't1', action: 'logged', updatedAt: 5 }] });
  const out = mergeData(phone, pc);
  assert.deepEqual(out.inboxDone.map(x => [x.id, x.action, x.updatedAt]).sort(), [['t1', 'logged', 10], ['t2', 'skipped', 20]]);
});

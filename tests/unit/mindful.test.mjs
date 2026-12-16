// 正念飲食練習（js/mindful.js）和收件匣的練習試算表（js/inbox.js）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REASONS, STEPS, cleanPractice, practiceEmpty, practiceRows, practiceSummary, practiceLine, summaryText, fullLabel, reasonOf, stepsOf, PRACTICE_HEAD } from '../../js/mindful.js';
import { parsePracticeInbox, guideText } from '../../js/inbox.js';

test('講義的四種原因（加「其他」）和六步驟', () => {
  assert.deepEqual(REASONS.map(r => r.label), ['身體餓', '情緒', '習慣', '其他']);
  assert.equal(STEPS.length, 6);
});
test('整理一筆練習：分數 0～10、原因、步驟、其他的原因；什麼都沒填算空的', () => {
  const p = cleanPractice({ id: 'm1', meal: 'lunch', hunger: '7', full: 12, reason: 'other', reasonNote: '應酬', steps: ['pause', 'xx', 'slow'], note: ' 青菜很甜 ' });
  assert.deepEqual(p, { id: 'm1', meal: 'lunch', hunger: 7, full: null, reason: 'other', steps: ['pause', 'slow'], note: '青菜很甜', reasonNote: '應酬' });
  assert.equal(practiceEmpty(cleanPractice({ id: 'x' })), true);
});
test('一段期間：照日期排；摘要（平均、原因次數、太撐）；一行的寫法', () => {
  const days = {
    '2026-12-16': { mindful: [{ id: 'b', meal: 'dinner', time: '19:00', hunger: 3, reason: 'emotion', full: 9, steps: [] }, { id: 'a', meal: 'lunch', time: '12:00', hunger: 7, reason: 'body', full: 7, steps: ['pause', 'slow', 'check'] }] },
    '2026-12-15': { mindful: [{ id: 'c', meal: 'lunch', hunger: 6, reason: 'body', full: 7, steps: [] }] }
  };
  const rows = practiceRows(days, ['2026-12-15', '2026-12-16']);
  assert.deepEqual(rows.map(r => r.id), ['c', 'a', 'b']);
  const s = practiceSummary(rows);
  assert.deepEqual([s.count, s.days, s.avgHunger, s.avgFull, s.reasons.body, s.reasons.emotion, s.overFull], [3, 2, 5.3, 7.7, 2, 1, 1]);
  assert.equal(practiceLine(rows[1]), '餐前 7・身體餓・餐後 7（剛好）・做到 3 步');
  assert.match(summaryText(s), /練習 3 次（2 天）.*情緒 1.*太撐（9 分以上）1 次/);
  assert.equal(fullLabel(10), '太撐');
});
test('原因、步驟的各種寫法', () => {
  assert.deepEqual(['身體餓', '壓力大', '時間到了', '應酬', ''].map(reasonOf), ['body', 'emotion', 'habit', 'other', null]);
  assert.deepEqual(stepsOf('1、4、5'), ['pause', 'slow', 'check']);
  assert.deepEqual(stepsOf('放下手機，細嚼慢嚥'), ['focus', 'slow']);
});
test('收件匣的練習試算表：讀回來、標原因；記過的不再列；說明檔有寫法', () => {
  const csv = [PRACTICE_HEAD.join(','),
    'p1,2026-12-16 12:30,2026-12-16,午餐,7,身體餓,7,"1、4",前幾口慢慢咬發現青菜很甜,Claude,new',
    'p2,2026-12-16 20:00,2026-12-16,晚餐,,其他：應酬,9,,,Claude,new',
    'p3,2026-12-16 21:00,2026-12-16,點心,,,,,,Claude,new'].join('\n');
  const rows = parsePracticeInbox(csv, { today: '2026-12-16' });
  assert.deepEqual(rows.map(r => [r.key, r.meal, r.hunger, r.reason, r.full, r.steps.length, r.problem]), [
    ['m:p1', 'lunch', 7, 'body', 7, 2, ''], ['m:p2', 'dinner', null, 'other', 9, 0, ''], ['m:p3', 'snack', null, null, null, 0, '沒有飢餓度、飽足度或筆記']]);
  assert.equal(rows[1].reasonNote, '應酬');
  assert.deepEqual(parsePracticeInbox(csv, { done: new Set(['m:p1']), today: '2026-12-16' }).map(r => r.key), ['m:p2', 'm:p3']);
  assert.match(guideText(), /JJCAT 正念練習/);
});

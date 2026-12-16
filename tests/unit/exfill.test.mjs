// 六大類份數的 AI 推估（js/exfill.js）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeEx, exKcal, exWarn, exText, scaleEx, exPrompt, exFromPaste, exFromGemini, EX_HEAD } from '../../js/exfill.js';

test('AI 的份數 → App 的 key；0 和不合理的不收；全部 0 是 null', () => {
  assert.deepEqual(normalizeEx({ grain: 2, protein: 1.04, vegetable: 0, oil: '1.5' }), { grain: 2, prot: 1, oil: 1.5 });
  assert.equal(normalizeEx({ grain: 0, protein: 0 }), null);
  assert.equal(normalizeEx({ grain: 99 }), null);
});
test('份數換算熱量、差很多提醒、寫法、換算', () => {
  assert.equal(exKcal({ grain: 2, prot: 1, oil: 1 }), 260);
  assert.equal(exWarn({ grain: 2, prot: 1, oil: 1 }, 280), '');
  assert.match(exWarn({ grain: 1 }, 500), /差很多/);
  assert.equal(exText({ grain: 2, oil: 1.5 }), '全穀 2・油脂 1.5');
  assert.deepEqual(scaleEx({ grain: 2, oil: 1 }, 1.5), { grain: 3, oil: 1.5 });
});
test('給 AI 的說明：清單用第幾筆編號，名稱有逗號加引號', () => {
  const p = exPrompt([{ no: 1, name: '滷肉飯', amount: '1 碗', kcal: 520, p: 15, c: 70, f: 20 }, { no: 2, name: '餅乾, 巧克力', amount: '30 g', kcal: 150 }]);
  assert.ok(p.includes(EX_HEAD.join(',')));
  assert.ok(p.includes('1,滷肉飯,1 碗,520,15,70,20'));
  assert.ok(p.includes('2,"餅乾, 巧克力",30 g,150,,,'));
});
test('讀 AI 的回答：照編號；欄名稍微不同、Markdown 表格也可以；全部 0 的記成 null', () => {
  const m = exFromPaste('好的：\n```csv\n' + EX_HEAD.join(',') + '\n1,3.5,1,0.5,0,0,2\n2,1,0,0,0,0,1.5\n3,0,0,0,0,0,0\n```');
  assert.deepEqual(m.get(1), { grain: 3.5, prot: 1, veg: 0.5, oil: 2 });
  assert.deepEqual(m.get(2), { grain: 1, oil: 1.5 });
  assert.ok(m.has(3) && m.get(3) === null);
  const md = exFromPaste('| 編號 | 全穀雜糧 | 豆魚蛋肉 | 蔬菜 | 水果 | 乳品 | 油脂 |\n|---|---|---|---|---|---|---|\n| 1 | 2 | 約 1 | 0 | 0 | 0 | 1 |');
  assert.deepEqual(md.get(1), { grain: 2, prot: 1, oil: 1 });
  assert.equal(exFromPaste('我不知道').size, 0);
});
test('Gemini 的結構化回答', () => {
  const m = exFromGemini({ items: [{ no: 1, grain: 2, protein: 1 }, { no: 0, grain: 1 }, { no: 2 }] });
  assert.deepEqual([...m.entries()], [[1, { grain: 2, prot: 1 }]]);
});

import { logCandidates, numberRows, MAX_ROWS } from '../../js/exfill.js';
test('要補份數的記錄：沒份數、有熱量、不是待查、AI 沒估過的；編號從 1 開始，最多 40 筆', () => {
  const logs = {
    '2026-12-15': [
      { id: 'a', name: '洋芋片 45g', kcal: 240, grams: 45, p: 3, c: 25, f: 14 },
      { id: 'b', name: '白飯', kcal: 280, ex: { grain: 4 } },
      { id: 'c', name: '拍照待查', kcal: 0, pending: true },
      { id: 'd', name: '黑咖啡', kcal: 5, exAi: true }
    ],
    '2026-12-16': [{ id: 'e', name: '茶葉蛋 2 份', kcal: 150, servings: 2, ex: { grain: 0 } }]
  };
  const rows = logCandidates(logs, ['2026-12-15', '2026-12-16']);
  assert.deepEqual(rows.map(r => [r.id, r.amount]), [['a', '45 g'], ['e', '2 份']]);
  assert.deepEqual(numberRows(rows).map(r => r.no), [1, 2]);
  assert.equal(numberRows(Array.from({ length: 50 }, () => ({}))).length, MAX_ROWS);
});

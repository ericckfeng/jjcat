// 讀 AI／營養師回來的數字（js/numtext.js）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readNumber } from '../../js/numtext.js';
import { mealFromPaste } from '../../js/ai.js';
import { readFilledCsv } from '../../js/lookup.js';

test('一般寫法：約、單位、千分位、全形', () => {
  assert.equal(readNumber('約 450 大卡'), 450);
  assert.equal(readNumber('1,234.5'), 1234.5);
  assert.equal(readNumber('１，２００'), 1200);
  assert.equal(readNumber('0.5'), 0.5);
  assert.equal(readNumber(12), 12);
});
test('範圍取中間；k／千乘 1000', () => {
  assert.equal(readNumber('450-500'), 475);
  assert.equal(readNumber('450～500 大卡'), 475);
  assert.equal(readNumber('450 到 500'), 475);
  assert.equal(readNumber('1.2k'), 1200);
  assert.equal(readNumber('1-1.5k'), 1250);
});
test('kcal、千卡、千焦是單位，不乘 1000', () => {
  assert.equal(readNumber('75 kcal'), 75);
  assert.equal(readNumber('360kcal'), 360);
  assert.equal(readNumber('300 千卡'), 300);
  assert.equal(readNumber('1200 千焦'), 1200);
});
test('讀不到就是 undefined，不猜成 0', () => {
  assert.equal(readNumber(''), undefined);
  assert.equal(readNumber('不知道'), undefined);
  assert.equal(readNumber(null), undefined);
});
test('AI 貼回的一餐：範圍照樣收；缺克數的不收，但列在 skipped', () => {
  const out = mealFromPaste('```csv\n名稱,克數,熱量(kcal),蛋白質(g)\n滷肉飯,250,450-500,12\n燙青菜,100,約 50 大卡,1.5\n味噌湯,一碗,60,2\n```');
  assert.deepEqual(out.items.map(i => [i.name, i.kcal, i.p]), [['滷肉飯', 475, 12], ['燙青菜', 50, 1.5]]);
  assert.deepEqual(out.skipped, ['味噌湯']);
});
test('待查表回填：「1.2k」是 1200，不是 1', () => {
  assert.deepEqual(readFilledCsv('編號,熱量\ne_ab12,1.2k').items, [{ id: 'e_ab12', kcal: 1200 }]);
});

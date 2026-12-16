// 讀 AI、營養師、Excel 回來的數字（純函式，有單元測試）
// AI 常寫成「約 450 大卡」「450-500」「1.2k」「１，２００」：一律讀得懂；讀不懂回 undefined（不要猜成 0）。

const FULL = { '０': '0', '１': '1', '２': '2', '３': '3', '４': '4', '５': '5', '６': '6', '７': '7', '８': '8', '９': '9', '．': '.', '，': ',', '～': '~', '－': '-', '–': '-', '—': '-' };

// 一段文字 → 數字。範圍（450-500、450~500、450 到 500）取中間；k／千＝×1000
export function readNumber(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  let s = String(v == null ? '' : v).replace(/[０-９．，～－–—]/g, (c) => FULL[c]);
  s = s.replace(/(\d),(?=\d{3}(\D|$))/g, '$1');   // 千分位
  // k／千 後面接 cal、卡、焦（kcal、千卡、千焦）是單位，不是乘 1000
  const one = '(\\d+(?:\\.\\d+)?)\\s*([kK](?![a-zA-Z])|千(?![卡焦]))?';
  const range = s.match(new RegExp(one + '\\s*(?:-|~|到|至)\\s*' + one));
  const val = (n, k) => Number(n) * (k ? 1000 : 1);
  if (range) return (val(range[1], range[2] || range[4]) + val(range[3], range[4])) / 2;
  const m = s.match(new RegExp(one));
  return m ? val(m[1], m[2]) : undefined;
}

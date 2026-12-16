// AI 辨識（Gemini Key、用自己的 AI App）
// （從 js/app.js 拆出來；app.js 只負責依序啟動）
import { scaleEx } from '../exfill.js';
import { MEAL_META } from '../nutrition.js';
import { energyDensity } from '../foods.js';
import { callGemini, PING_REQUEST, CHECK_KCAL, runAiCheck, checkReport, normalizeMeal, buildRequest, mealPrompt, MEAL_SCHEMA, mealPastePrompt, mealFromPaste, aiItemToFood, normalizeLabel, LABEL_PROMPT, LABEL_SCHEMA } from '../ai.js';
import { $, KCAL_FIELD, compressImage, esc, now, persistLocal, showError, showToast, state, todayStr, ui, uid, writeNutrFields } from './core.js';
import { closeScreen, openScreen } from './screens.js';
import { formPhotos, renderAll } from './today.js';
import { afterClose, cartEntryFor, densityBadge, foodCart, glutinousBadge, setCartReplace } from './food-pick.js';
import { renderPhotoQuick } from './photo-log.js';
import { APP_VERSION } from './settings.js';
import { addLabelByAi, applyLabelCalc, fillLabelCalc, labelPhotoText, setAddLabelByAi } from './label-calc.js';
import { downloadBlob } from './report-page.js';
/* ---------------- AI 辨識（使用者自己的 Gemini API Key，預設關閉） ---------------- */
export const aiKey = () => (state.meta.ai && state.meta.ai.key) || '';
export const AI_ERRORS = {
  key: 'API Key 不對或已經失效，請到右上 ⚙️ 設定的「AI 辨識」重新設定。',
  quota: '今天的免費次數可能用完了（Google 免費方案一天只能用幾十次），明天再用。現在可以先用「拍照記」存起來，之後再查。',
  referrer: '這把 Key 限制了可以使用的網站，請確認有加上 https://ericckfeng.github.io/*',
  forbidden: 'Google 拒絕了這個請求，請確認這把 Key 是 Gemini API 用的。',
  network: '連不上網路，請確認網路後再試一次。',
  busy: 'Google 的 AI 現在太多人用，請過一兩分鐘再試。',
  timeout: 'AI 等太久沒有回應（超過 1 分鐘），請再試一次；照片可以拍近一點。',
  empty: 'AI 這次沒有給答案（可能被 Google 的安全過濾擋下），請換張照片或用說的。',
  model: '找不到可以用的 AI 模型，請截圖這個畫面給開發者。'
};
// 後面附上原始原因（代碼），截圖給開發者就能查
export const aiErrorText = (e) => (AI_ERRORS[e && e.kind] || 'AI 這次沒有回答好，請再試一次。') +
  (e && (e.kind || e.detail) ? '\n（代碼：' + [e.kind, e.detail].filter(Boolean).join(' ') + '）' : '');
export function setBox(id, tone, text) {
  const el = $(id);
  el.classList.toggle('hidden', !text);
  el.className = el.className.replace(/\b(bg|text)-(sky|rose|emerald|amber)-\d+\b/g, '').trim();
  if (text) el.classList.add(...({ info: ['bg-sky-50', 'text-sky-900'], err: ['bg-rose-50', 'text-rose-800'], ok: ['bg-emerald-50', 'text-emerald-900'] }[tone]));
  el.textContent = text || '';
}
// 用自己的 AI App（複製貼上，不用 Key）：只存這台裝置的開關
export const aiPasteOn = () => Boolean(state.meta.aiPaste);
export function renderAiUi() {
  const on = Boolean(aiKey());
  document.querySelectorAll('[data-lb-photo-text]').forEach(b => { b.textContent = labelPhotoText(); });
  $('aiStatusText').textContent = on ? '已開啟（Key 只存在這支手機）' : aiPasteOn() ? '用自己的 AI App（複製貼上）' : '關閉・用自己的免費 Google API Key';
  $('aiGoBtn').textContent = on ? '請 AI 幫我認' : '📤 傳給我的 AI App';
  $('aiPrivacyNote').textContent = (on ? '照片和文字會傳到 Google 的 Gemini 辨識。' : '照片和說明由你自己傳給你選的 AI App，這個 App 不會另外傳送。') + 'AI 估的份量和熱量可能有誤差，加入後還可以改克數。';
}
// 照片（data URL）→ 檔案：同步轉，按下按鈕後馬上叫出分享選單（iPhone 要求不能先等別的事）
export function dataUrlToFile(dataUrl, name) {
  const m = /^data:([^;]+);base64,(.*)$/.exec(dataUrl || '');
  if (!m) return null;
  const bin = atob(m[2]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new File([bytes], name, { type: m[1] });
}
// 把說明複製好、照片用分享選單傳給 AI App。回傳 'shared'｜'copied'（不能分享，只複製了）｜'aborted'｜'failed'
export async function shareToAi(prompt, photo) {
  let copied = Promise.resolve(false);
  try { copied = navigator.clipboard.writeText(prompt).then(() => true, () => false); } catch (e) { /* 不能複製 */ }
  const file = photo ? dataUrlToFile(photo, '照片.jpg') : null;
  const data = file ? { files: [file], text: prompt } : { text: prompt };
  try {
    if (navigator.share && (!file || (navigator.canShare && navigator.canShare({ files: [file] })))) {
      await navigator.share(data);
      return 'shared';
    }
  } catch (e) {
    if (e && e.name === 'AbortError') return 'aborted';
  }
  return (await copied) ? 'copied' : 'failed';
}
export function savePhotoFile(photo) {
  const file = dataUrlToFile(photo, '照片_' + todayStr() + '.jpg');
  if (file) downloadBlob(file.name, file);
}
// 設定頁
export function renderAiKey() {
  $('aiPasteState').textContent = aiPasteOn() ? '✓ 已開啟：首頁有「AI 幫我認」' : '目前沒有開啟';
  $('aiPasteToggle').textContent = aiPasteOn() ? '關閉「用自己的 AI App」' : '開啟「用自己的 AI App」';
  const on = Boolean(aiKey());
  $('aiKeyOn').classList.toggle('hidden', !on);
  $('aiKeyInput').value = '';
  $('aiKeySaveBtn').textContent = on ? '換一把 Key' : '測試並開啟';
  $('aiCheckResult').classList.add('hidden');
  $('aiCheckCopy').classList.add('hidden');
  setBox('aiKeyStatus', null, '');
}
// 檢查 AI：畫一張答案已知的營養標示，請 AI 讀；每一步列出成功／失敗、秒數、模型、錯誤代碼
export function checkLabelImage() {
  const cv = document.createElement('canvas');
  cv.width = 480; cv.height = 360;
  const g = cv.getContext('2d');
  if (!g) return null;
  g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
  g.strokeStyle = '#000'; g.lineWidth = 3; g.strokeRect(10, 10, 460, 340);
  g.fillStyle = '#000'; g.font = 'bold 34px sans-serif';
  g.fillText('營養標示', 30, 60);
  g.font = '26px sans-serif';
  [['每一份量', '30 公克'], ['本包裝含', '5 份'], ['熱量', CHECK_KCAL + ' 大卡'], ['蛋白質', '3.0 公克'], ['脂肪', '4.5 公克'], ['碳水化合物', '18.0 公克'], ['鈉', '95 毫克']]
    .forEach(([a, b], i) => { g.fillText(a, 30, 110 + i * 34); g.fillText(b, 280, 110 + i * 34); });
  return cv.toDataURL('image/jpeg', 0.9);
}
export let aiCheckText = '';
// AI 幫我認：拍照或一句話 → 品項清單 → 勾選 → 放進購物車
export const aiDraft = { photo: null, items: null, checked: new Set(), source: null };
// 從拍照記（這一筆怎麼算）來的：{ date, id }，AI 的結果記下來時換掉那一筆待查
export let aiReplace = null;
export function resetAi() {
  aiDraft.photo = null; aiDraft.items = null; aiDraft.checked = new Set();
  aiReplace = null;
  $('aiText').value = '';
  $('aiPhotoInput').value = '';
  renderAiPhoto();
  renderAiResults();
  setBox('aiStatus', null, '');
}
// 拍照記存好的那一筆：帶照片和描述過來；有 Key 就直接開始認
export function startAiFor(target, photo, text) {
  aiReplace = target;
  aiDraft.photo = photo;
  $('aiText').value = text || '';
  renderAiPhoto();
  if (aiKey() && (photo || text)) $('aiGoBtn').click();
}
export function renderAiPhoto() {
  $('aiPhotoWrap').classList.toggle('hidden', !aiDraft.photo);
  $('aiPhotoBtn').classList.toggle('hidden', Boolean(aiDraft.photo));
  if (aiDraft.photo) $('aiPhotoPreview').src = aiDraft.photo;
}
// AI 有列、但缺克數或數字不合理而沒收的：說出來，不要悄悄不見
export function skippedText(out) {
  return out.skipped && out.skipped.length ? '\n\n⚠ 這幾樣 AI 沒給克數（或數字不合理），沒有放進來，請自己用「查食物」或「自己輸入」補：' + out.skipped.join('、') : '';
}
export function clearAiResults() { if (aiDraft.items) { aiDraft.items = null; renderAiResults(); setBox('aiStatus', null, ''); } }
export function renderAiResults() {
  const items = aiDraft.items;
  const has = Boolean(items && items.length);
  $('aiGoBtn').classList.toggle('hidden', has);
  $('aiAddBtn').classList.toggle('hidden', !has);
  if (!items) { $('aiResults').innerHTML = ''; return; }
  $('aiResults').innerHTML = items.map((it, i) => `<label class="pick-row cursor-pointer">
      <input type="checkbox" data-ai-item="${i}" class="big-check" ${aiDraft.checked.has(i) ? 'checked' : ''} />
      <span class="min-w-0 flex-1"><span class="block text-lg font-semibold text-stone-900 break-words">${esc(it.name)}</span>
      <span class="block text-base text-stone-500 tabular-nums">約 ${it.grams} g</span>${glutinousBadge({ name: it.name })}${densityBadge(energyDensity({ name: it.name }, it.kcal / it.grams))}</span>
      <span class="text-lg font-bold text-emerald-700 tabular-nums shrink-0">${it.kcal} kcal</span></label>`).join('');
  const n = aiDraft.checked.size;
  $('aiAddBtn').textContent = '加入這一餐（' + n + ' 樣）';
  $('aiAddBtn').disabled = !n;
}
// 用自己的 AI App：傳照片＋說明 → 貼回答 → 和 Gemini 一樣拆成一樣一樣
export async function sendMealToAiApp() {
  const text = $('aiText').value.trim();
  const how = await shareToAi(mealPastePrompt(text), aiDraft.photo);
  if (how === 'aborted') return;
  $('aiPasteWrap').classList.remove('hidden');
  $('aiPasteFallbackBtn').classList.add('hidden');
  const noShare = how !== 'shared';
  $('aiPhotoSaveBtn').classList.toggle('hidden', !(noShare && aiDraft.photo));
  setBox('aiPasteHint', noShare ? 'info' : null, how === 'failed' ? '這台裝置沒辦法自動複製。請打開 AI App，自己描述「把這餐拆成一樣一樣，列出克數和熱量」，再把回答貼回來。'
    : noShare ? '說明已經複製好了。請打開你的 AI App（或 chatgpt.com、gemini.google.com），貼上說明' + (aiDraft.photo ? '，再附上這張照片（可以先按下面的「下載這張照片」）' : '') + '。' : '');
  $('aiPasteText').focus({ preventScroll: true });
}
// 從目前的畫面換到另一個畫面（返回鍵直接回到首頁）
export function swapScreen(id) {
  const once = () => { window.removeEventListener('popstate', once); setTimeout(() => openScreen(id), 0); };
  window.addEventListener('popstate', once);
  closeScreen();
}
// 語音輸入（瀏覽器支援才顯示）
export const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
// 拍營養標示 → 填進「自己輸入」
// 拍營養標示（自己輸入、修改記錄）：有開 AI 就順便讀出數字，填進「照營養標示算」
export async function readLabelByAi(prefix, photo) {
  const btns = document.querySelectorAll(`[data-lb-photo="${prefix}"]`);
  const text = document.querySelector(`[data-lb-photo-text="${prefix}"]`);
  const note = prefix + '-lb-note';
  btns.forEach(b => { b.disabled = true; });
  text.textContent = 'AI 讀取中…';
  try {
    const lb = normalizeLabel(await callGemini({ key: aiKey(), request: buildRequest({ prompt: LABEL_PROMPT, imageDataUrl: photo, schema: LABEL_SCHEMA }) }));
    if (!lb) { setBox(note, 'err', '找不到營養標示。照片已經存了，可以對照照片自己填；或把表格拍清楚、拍正一點再試。'); return; }
    applyLabelResult(prefix, lb);
  } catch (err) {
    setBox(note, 'err', aiErrorText(err) + '\n照片已經存了，可以對照照片自己填，或改傳給你的 AI App。');
    $(prefix + '-lb-paste').classList.remove('hidden');
  } finally {
    btns.forEach(b => { b.disabled = false; });
    text.textContent = labelPhotoText();
  }
}
// AI（Gemini 或自己的 AI App）讀到的標示 → 填進「照營養標示算」和熱量
export function applyLabelResult(prefix, lb) {
  const note = prefix + '-lb-note';
  {
    const nameEl = $(prefix === 'add' ? 'foodNameInput' : 'editLogNameInput');
    if (!nameEl.value.trim() && lb.name) nameEl.value = lb.name;
    // 拍了營養標示的多半會再吃：「也存到我的食物」預設勾起來（可以取消）
    if (prefix === 'add') { $('saveMineCheck').checked = true; setAddLabelByAi(true); }
    const per = lb.servingG ? '每份 ' + lb.servingG + ' 公克' + (lb.servings ? '、這包有 ' + lb.servings + ' 份' : '') + '。' : '';
    const kj = lb.kj ? '（標示是 ' + lb.kj + ' 千焦耳，已換成大卡）' : '';
    if (lb.per100) {
      // 一律用克數算：標示換成「每 100 克」，吃了幾克就照比例；預設吃 1 份的克數（不知道每份幾克就請使用者填）
      const ex100 = lb.ex && lb.servingG ? scaleEx(lb.ex, 100 / lb.servingG) : null;
      fillLabelCalc(prefix, { label: { g: 100, ...lb.per100, ex: ex100, servingG: lb.servingG, servings: lb.servings } });
      if (lb.servingG) $(prefix + '-lb-eat').value = lb.servingG;
      applyLabelCalc(prefix);
      setBox(note, 'info', 'AI 讀到：每 100 克 ' + lb.per100.kcal + ' 大卡' + kj + '。' + per
        + (lb.servingG ? '先填了 1 份（' + lb.servingG + ' 克），吃的不一樣就改「我吃了幾克」。' : '請在「我吃了幾克」填你吃了幾克。') + '請對照包裝確認。');
    } else if (lb.servingG) {
      fillLabelCalc(prefix, { label: { g: lb.servingG, kcal: lb.kcal, p: lb.p, c: lb.c, f: lb.f, sugar: lb.sugar, na: lb.na, ex: lb.ex } });
      if (!$(prefix + '-lb-eat').value) $(prefix + '-lb-eat').value = lb.servingG;
      applyLabelCalc(prefix);
      setBox(note, 'info', 'AI 讀到：' + per + '每份 ' + lb.kcal + ' 大卡' + kj + '。請對照包裝確認；吃的不是 1 份就改「我吃了幾克」。');
    } else {
      // 標示沒寫每份幾克：直接填一份的數字
      $(KCAL_FIELD[prefix]).value = lb.kcal;
      writeNutrFields(prefix, { p: lb.p, c: lb.c, f: lb.f, sugar: lb.sugar, na: lb.na, ex: lb.ex });   // 標示沒寫每份幾克：糖、鈉也直接填
      if (prefix === 'add') { $('addMore').open = true; $('addNutrDetails').open = true; }
      setBox(note, 'info', 'AI 讀到：每份 ' + lb.kcal + ' 大卡' + kj + '，已填好。標示上沒有克數，只能照「一份」算；有克數的話可以在「標示上寫：每幾克」自己填，就能照克數算。');
    }
  }
}

// 綁定事件、填入固定的畫面內容（app.js 啟動時依序呼叫）
export function setup() {
  $('aiPasteToggle').addEventListener('click', () => {
    state.meta.aiPaste = !aiPasteOn();
    persistLocal();
    renderAll();
    renderAiKey();
    if (aiPasteOn()) showToast('已開啟。首頁多了「AI 幫我認」');
  });
  $('aiKeySaveBtn').addEventListener('click', async () => {
    const key = $('aiKeyInput').value.trim();
    if (!key) { setBox('aiKeyStatus', 'err', '請先貼上 API Key'); return; }
    const btn = $('aiKeySaveBtn');
    btn.disabled = true; btn.textContent = '測試中…';
    try {
      await callGemini({ key, request: PING_REQUEST });
      state.meta.ai = { key, at: now() };
      persistLocal();
      renderAll();
      renderAiKey();
      setBox('aiKeyStatus', 'ok', '成功！AI 辨識已開啟。首頁多了「AI 幫我認」。');
    } catch (e) {
      setBox('aiKeyStatus', 'err', e.kind === 'key' ? '這把 Key 不能用，請確認有完整複製（通常是 AIza 開頭）。' : aiErrorText(e));
    } finally {
      btn.disabled = false;
      if (!aiKey()) btn.textContent = '測試並開啟';
    }
  });
  $('aiCheckBtn').addEventListener('click', async () => {
    const btn = $('aiCheckBtn');
    btn.disabled = true; btn.textContent = '檢查中…（最多 2 分鐘）';
    $('aiCheckCopy').classList.add('hidden');
    $('aiCheckResult').classList.remove('hidden');
    $('aiCheckResult').textContent = '檢查中，請稍等…';
    try {
      const steps = await runAiCheck({ key: aiKey(), labelImage: checkLabelImage() });
      const bad = steps.find(st => !st.ok);
      const head = !bad ? (steps.length > 1 ? '✅ AI 可以正常使用（文字和照片都沒問題）' : '✅ 文字正常（這台裝置無法產生測試照片）')
        : '❌ AI 目前不能正常使用\n' + (bad.kind === 'wrong' ? 'AI 有回答，但內容不對。' : aiErrorText({ kind: bad.kind }).split('\n')[0]);
      aiCheckText = head + '\n\n' + checkReport(steps) + '\n\n飲控隨身記 版本 ' + APP_VERSION + '・' + new Date().toLocaleString('zh-TW') + '\n' + navigator.userAgent;
      $('aiCheckResult').textContent = head + '\n\n' + checkReport(steps);
      $('aiCheckCopy').classList.remove('hidden');
    } finally {
      btn.disabled = false; btn.textContent = '🔍 檢查 AI 能不能用';
    }
  });
  $('aiCheckCopy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(aiCheckText); showToast('已複製，可以貼到 LINE 傳給開發者'); }
    catch (e) { showError('這台裝置不能自動複製，請截圖'); }
  });
  $('aiOffBtn').addEventListener('click', () => {
    delete state.meta.ai;
    persistLocal();
    renderAll();
    renderAiKey();
    showToast('已關閉 AI，這支手機上的 Key 已刪除');
  });
  $('aiPhotoInput').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try { aiDraft.photo = await compressImage(file, 1024); } catch (err) { showError('照片讀不到，請再試一次'); return; }
    clearAiResults();
    renderAiPhoto();
  });
  $('aiPhotoClear').addEventListener('click', () => { aiDraft.photo = null; $('aiPhotoInput').value = ''; clearAiResults(); renderAiPhoto(); });
  $('aiText').addEventListener('input', clearAiResults);
  $('aiResults').addEventListener('change', (e) => {
    const cb = e.target.closest('[data-ai-item]');
    if (!cb) return;
    const i = Number(cb.getAttribute('data-ai-item'));
    if (cb.checked) aiDraft.checked.add(i); else aiDraft.checked.delete(i);
    renderAiResults();
  });
  $('aiGoBtn').addEventListener('click', async () => {
    const text = $('aiText').value.trim();
    if (!aiDraft.photo && !text) { setBox('aiStatus', 'err', '請先拍照，或用說的、打字描述吃了什麼'); return; }
    if (!aiKey()) { sendMealToAiApp(); return; }
    const btn = $('aiGoBtn');
    btn.disabled = true; btn.textContent = 'AI 辨識中…（大約 5～15 秒）';
    setBox('aiStatus', 'info', 'AI 辨識中，請稍等…');
    try {
      const out = normalizeMeal(await callGemini({ key: aiKey(), request: buildRequest({ prompt: mealPrompt(text), imageDataUrl: aiDraft.photo, schema: MEAL_SCHEMA }) }));
      aiDraft.items = out.items;
      aiDraft.source = aiDraft.photo ? 'photo' : 'text';
      aiDraft.checked = new Set(out.items.map((_, i) => i));
      renderAiResults();
      if (!out.items.length) setBox('aiStatus', 'err', 'AI 沒有認出食物。' + (out.note ? out.note : '請換個角度再拍，或用說的。'));
      else setBox('aiStatus', 'info', '不對的可以取消打勾。' + (out.note ? out.note : '') + skippedText(out));
    } catch (e) {
      setBox('aiStatus', 'err', aiErrorText(e) + (aiReplace ? '\n這一筆已經存成待查了，可以之後再查。' : ''));
      // AI 不能用（次數用完、太忙、網路）：照片和描述不要白拍，直接帶到「拍照記」存成待查（從拍照記來的已經存了）
      if (['quota', 'busy', 'timeout', 'network', 'server'].includes(e && e.kind)) {
        if (!aiReplace) $('aiFallbackBtn').classList.remove('hidden');
        if (e.kind !== 'network') $('aiPasteFallbackBtn').classList.remove('hidden');
      }
    } finally {
      btn.disabled = false; btn.textContent = '請 AI 幫我認';
    }
  });
  $('aiPasteFallbackBtn').addEventListener('click', sendMealToAiApp);
  $('aiPhotoSaveBtn').addEventListener('click', () => savePhotoFile(aiDraft.photo));
  $('aiPasteReadBtn').addEventListener('click', () => {
    const out = mealFromPaste($('aiPasteText').value);
    if (!out.items.length) { setBox('aiStatus', 'err', '讀不到 AI 的回答：請把 AI 回答的整段（表格）複製、貼上。AI 說「沒有食物」的話，換張照片或用說的再試。' + skippedText(out)); return; }
    aiDraft.items = out.items;
    aiDraft.source = aiDraft.photo ? 'photo' : 'text';
    aiDraft.checked = new Set(out.items.map((_, i) => i));
    renderAiResults();
    $('aiPasteText').value = '';
    $('aiPasteWrap').classList.add('hidden');
    setBox('aiStatus', 'info', '不對的可以取消打勾，加入後還可以改克數。' + skippedText(out));
  });
  $('aiFallbackBtn').addEventListener('click', () => {
    const photo = aiDraft.photo;
    const text = $('aiText').value.trim();
    afterClose(() => {
      openScreen('scr-photo');
      if (photo) formPhotos.pq = [{ src: photo, key: null }];
      if (text) $('photoQuickName').value = text.slice(0, 40);
      renderPhotoQuick();
    });
  });
  $('aiAddBtn').addEventListener('click', () => {
    const picked = (aiDraft.items || []).filter((_, i) => aiDraft.checked.has(i));
    if (!picked.length) return;
    const keys = [];
    picked.forEach((it, i) => {
      const food = aiItemToFood(it, aiDraft.source);
      const { weighed, entry } = cartEntryFor(food, it.grams, 'asis');
      const key = uid('c');
      keys.push(key);
      // 照片跟著第一樣存（營養師看得到這一餐的照片）；換掉待查的那一筆時，照片本來就在那一筆
      foodCart.push({ key, food, grams: it.grams, weighed, entry, photo: i === 0 && !aiReplace ? aiDraft.photo : null });
    });
    if (aiReplace) setCartReplace({ ...aiReplace, keys });
    showToast('已加入 ' + picked.length + ' 樣，可以改克數，再按「記到' + MEAL_META[ui.meal].label + '」');
    swapScreen('scr-food');
  });
  if (SpeechRec) {
    $('aiMicBtn').classList.remove('hidden');
    let rec = null;
    $('aiMicBtn').addEventListener('click', () => {
      if (rec) { rec.stop(); return; }
      rec = new SpeechRec();
      rec.lang = 'zh-TW';
      rec.interimResults = false;
      rec.onresult = (ev) => {
        const said = Array.from(ev.results).map(r => r[0].transcript).join('');
        $('aiText').value = ($('aiText').value ? $('aiText').value + '、' : '') + said;
        clearAiResults();
      };
      rec.onend = () => { rec = null; $('aiMicBtn').textContent = '🎤 按一下開始說話'; };
      rec.onerror = () => showError('沒聽清楚，請再說一次，或直接打字');
      $('aiMicBtn').textContent = '⏹ 說完了，按這裡';
      rec.start();
    });
  }
}

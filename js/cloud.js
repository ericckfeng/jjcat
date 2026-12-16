// Google 雲端硬碟備份：每位使用者備份到自己的雲端硬碟
// 權限只用 drive.file（只能存取這個 App 自己建立的檔案）
// 登入用整頁跳轉（OAuth 2.0 用戶端流程），iPhone 加入主畫面後也能用
import { GOOGLE_CLIENT_ID } from './config.js';

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const TOKEN_KEY = 'diet_gdrive_token';
const PENDING_KEY = 'diet_gdrive_pending';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const ROOT_NAME = '飲控隨身記';
const PHOTO_FOLDER_NAME = '照片';
const DATA_NAME = '飲控隨身記備份.json';

export class AuthError extends Error {
  constructor() { super('需要重新登入 Google'); this.auth = true; }
}

export function isConfigured() { return Boolean(GOOGLE_CLIENT_ID); }

// LINE、Facebook 等 App 內建瀏覽器會被 Google 擋下登入
export function isBlockedInAppBrowser() {
  return /\bLine\/|FBAN|FBAV|Instagram|MicroMessenger/i.test(navigator.userAgent);
}

function redirectUri() {
  return location.origin + location.pathname.replace(/index\.html$/, '');
}

export function getToken() {
  try {
    const t = JSON.parse(localStorage.getItem(TOKEN_KEY) || 'null');
    if (t && t.token && t.exp > Date.now() + 60000) return t.token;
  } catch (e) { /* ignore */ }
  return null;
}
export function clearToken() {
  try { localStorage.removeItem(TOKEN_KEY); } catch (e) { /* ignore */ }
}

// 跳轉到 Google 登入；回來後由 consumeRedirect() 接手繼續執行 action
export function signIn(action, loginHint, silent = false) {
  const state = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
  localStorage.setItem(PENDING_KEY, JSON.stringify({ state, action, silent, at: Date.now() }));
  const p = new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID,
    redirect_uri: redirectUri(),
    response_type: 'token',
    scope: SCOPE,
    include_granted_scopes: 'true',
    state
  });
  if (loginHint) p.set('login_hint', loginHint);
  if (silent) p.set('prompt', 'none');
  location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + p.toString());
}

// 頁面載入時呼叫：若網址帶有 Google 回傳的 token，存起來並回傳原本要做的動作
export function consumeRedirect() {
  const hash = location.hash || '';
  if (!/access_token=|error=/.test(hash)) return null;
  const h = new URLSearchParams(hash.slice(1));
  history.replaceState(null, '', location.pathname + location.search);
  let pending = null;
  try { pending = JSON.parse(localStorage.getItem(PENDING_KEY) || 'null'); } catch (e) { /* ignore */ }
  localStorage.removeItem(PENDING_KEY);
  if (!pending || h.get('state') !== pending.state) return { error: '登入狀態不符，請再試一次', action: pending && pending.action };
  if (h.get('error')) {
    if (pending.silent) return { error: 'need_interactive', silent: true, action: pending.action };
    return { error: h.get('error') === 'access_denied' ? '已取消 Google 授權' : 'Google 授權失敗：' + h.get('error'), action: pending.action };
  }
  const granted = h.get('scope') || '';
  if (!granted.includes('drive.file')) {
    return { error: '需要勾選「Google 雲端硬碟」權限才能備份，請再試一次', action: pending.action };
  }
  localStorage.setItem(TOKEN_KEY, JSON.stringify({
    token: h.get('access_token'),
    exp: Date.now() + (Number(h.get('expires_in')) || 3600) * 1000
  }));
  return { action: pending.action, silent: Boolean(pending.silent) };
}

export async function revoke() {
  const t = getToken();
  clearToken();
  if (!t) return;
  try {
    await fetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(t), {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
    });
  } catch (e) { /* ignore */ }
}

/* ---------- Drive API ---------- */
async function api(url, opts = {}) {
  const token = getToken();
  if (!token) throw new AuthError();
  const res = await fetch(url, { ...opts, headers: { ...(opts.headers || {}), Authorization: 'Bearer ' + token } });
  if (res.status === 401) { clearToken(); throw new AuthError(); }
  if (!res.ok) {
    let msg = String(res.status);
    try { const j = await res.json(); msg = (j.error && j.error.message) || msg; } catch (e) { /* ignore */ }
    if (res.status === 403 && /quota|storage/i.test(msg)) msg = 'Google 雲端硬碟空間不足';
    throw new Error('Google 雲端硬碟：' + msg);
  }
  return res;
}
function qs(s) { return "'" + String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'"; }

async function listFiles(q, fields = 'id,name,modifiedTime,appProperties') {
  const out = [];
  let pageToken = '';
  do {
    const p = new URLSearchParams({ q, fields: 'nextPageToken,files(' + fields + ')', pageSize: '1000', spaces: 'drive' });
    if (pageToken) p.set('pageToken', pageToken);
    const r = await (await api(API + '/files?' + p.toString())).json();
    out.push(...(r.files || []));
    pageToken = r.nextPageToken || '';
  } while (pageToken);
  return out;
}

function multipart(meta, blob) {
  const boundary = 'diet' + Math.random().toString(36).slice(2);
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n`,
    `--${boundary}\r\nContent-Type: ${blob.type || 'application/octet-stream'}\r\n\r\n`,
    blob,
    `\r\n--${boundary}--`
  ]);
  return { body, headers: { 'Content-Type': 'multipart/related; boundary=' + boundary } };
}

async function createFile(meta, blob) {
  const m = multipart(meta, blob);
  return (await api(UPLOAD + '/files?uploadType=multipart&fields=id,modifiedTime,appProperties', { method: 'POST', ...m })).json();
}
async function updateFile(id, meta, blob) {
  const m = multipart(meta, blob);
  return (await api(UPLOAD + '/files/' + id + '?uploadType=multipart&fields=id,modifiedTime,appProperties', { method: 'PATCH', ...m })).json();
}
async function createFolder(name, parent) {
  const meta = { name, mimeType: FOLDER_MIME };
  if (parent) meta.parents = [parent];
  return (await api(API + '/files?fields=id', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(meta)
  })).json();
}

let folderCache = null;
async function folders(create) {
  if (folderCache) return folderCache;
  let root = (await listFiles(`name=${qs(ROOT_NAME)} and mimeType=${qs(FOLDER_MIME)} and trashed=false`, 'id'))[0];
  if (!root) {
    if (!create) return null;
    root = await createFolder(ROOT_NAME);
  }
  let photos = (await listFiles(`name=${qs(PHOTO_FOLDER_NAME)} and mimeType=${qs(FOLDER_MIME)} and ${qs(root.id)} in parents and trashed=false`, 'id'))[0];
  if (!photos) {
    if (!create) return { root: root.id, photos: null };
    photos = await createFolder(PHOTO_FOLDER_NAME, root.id);
  }
  folderCache = { root: root.id, photos: photos.id };
  return folderCache;
}
export function resetCache() { folderCache = null; }

export async function getUser() {
  const r = await (await api(API + '/about?fields=user(emailAddress,displayName)')).json();
  return r.user || {};
}

// 雲端目前的備份狀態
export async function getInfo() {
  const f = await folders(false);
  if (!f) return { exists: false };
  const file = (await listFiles(`name=${qs(DATA_NAME)} and ${qs(f.root)} in parents and trashed=false`))[0];
  if (!file) return { exists: false };
  const ap = file.appProperties || {};
  return {
    exists: true, fileId: file.id, modifiedTime: file.modifiedTime,
    deviceId: ap.deviceId || '', savedAt: Number(ap.savedAt) || Date.parse(file.modifiedTime),
    entries: Number(ap.entries) || 0, photos: Number(ap.photos) || 0
  };
}

async function runPool(items, limit, fn) {
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) { const idx = i++; await fn(items[idx], idx); }
  });
  await Promise.all(workers);
}
function dataUrlToBlob(dataUrl) {
  const [head, b64] = dataUrl.split(',');
  const mime = (head.match(/data:([^;]+)/) || [])[1] || 'image/jpeg';
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: mime });
}
function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = reject;
    r.readAsDataURL(blob);
  });
}

/* ---------- 同步用的基本動作 ---------- */
export async function downloadData(fileId) {
  return (await api(API + '/files/' + fileId + '?alt=media')).json();
}

export async function uploadData(data, info, deviceId) {
  const f = await folders(true);
  const entries = Object.values(data.logs || {}).reduce((s, l) => s + (l ? l.length : 0), 0);
  const savedAt = Date.now();
  const appProperties = { deviceId, savedAt: String(savedAt), entries: String(entries) };
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  const file = info && info.exists
    ? await updateFile(info.fileId, { appProperties }, blob)
    : await createFile({ name: DATA_NAME, parents: [f.root], appProperties }, blob);
  return { modifiedTime: file.modifiedTime, savedAt, fileId: file.id };
}

// 雲端已有的照片：itemId -> 檔案 id
export async function listPhotos() {
  const f = await folders(true);
  const files = await listFiles(`${qs(f.photos)} in parents and trashed=false`, 'id,name,appProperties');
  const map = new Map();
  files.forEach(x => map.set((x.appProperties && x.appProperties.itemId) || x.name.replace(/\.jpg$/, ''), x.id));
  return map;
}

export async function uploadPhotos(ids, getPhoto, onProgress = () => {}) {
  const f = await folders(true);
  let done = 0;
  const uploaded = [];
  await runPool(ids, 3, async (id) => {
    const src = await getPhoto(id);
    if (src) {
      await createFile({ name: id + '.jpg', parents: [f.photos], appProperties: { itemId: id } }, dataUrlToBlob(src));
      uploaded.push(id);
    }
    done++;
    onProgress(done, ids.length);
  });
  return uploaded;
}

export async function downloadPhotos(pairs, onProgress = () => {}) {
  const out = {};
  let done = 0;
  await runPool(pairs, 4, async ([itemId, fileId]) => {
    const blob = await (await api(API + '/files/' + fileId + '?alt=media')).blob();
    out[itemId] = await blobToDataUrl(blob);
    done++;
    onProgress(done, pairs.length);
  });
  return out;
}

export async function deleteFile(fileId) {
  try { await api(API + '/files/' + fileId, { method: 'DELETE' }); } catch (e) { if (e.auth) throw e; }
}

/* ---------- AI 收件匣（js/inbox.js）：App 自己建的試算表，代理人用「試算表」連接器加列 ---------- */
const SHEET_MIME = 'application/vnd.google-apps.spreadsheet';
// 找 App 建的收件匣（drive.file 只看得到 App 自己建的；使用者自己建的同名檔案不會被找到）
export async function findInbox(name) {
  const f = await folders(false);
  if (!f) return null;
  return (await listFiles(`name=${qs(name)} and mimeType=${qs(SHEET_MIME)} and ${qs(f.root)} in parents and trashed=false`, 'id,name'))[0] || null;
}
// 上傳只有欄位名稱的 CSV，Google 轉成試算表
export async function createInbox(name, csv) {
  const f = await folders(true);
  return createFile({ name, mimeType: SHEET_MIME, parents: [f.root] }, new Blob([csv], { type: 'text/csv' }));
}
// 第一個工作表 → CSV 文字；檔案被刪了回 null
export async function readInbox(id) {
  try {
    return await (await api(API + '/files/' + id + '/export?mimeType=text%2Fcsv')).text();
  } catch (e) {
    if (/404|not found/i.test(String(e && e.message))) return null;
    throw e;
  }
}
// 給 AI 的說明（純文字檔，代理人的雲端硬碟連接器讀得到）：有就更新，沒有就建
export async function writeGuide(name, text, fileId = null) {
  const f = await folders(true);
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  let id = fileId;
  if (!id) id = ((await listFiles(`name=${qs(name)} and ${qs(f.root)} in parents and trashed=false`, 'id'))[0] || {}).id;
  if (id) {
    try { return await updateFile(id, {}, blob); } catch (e) { if (!/404|not found/i.test(String(e && e.message))) throw e; }
  }
  return createFile({ name, mimeType: 'text/plain', parents: [f.root] }, blob);
}

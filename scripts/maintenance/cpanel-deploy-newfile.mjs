// Thêm 1 mu-plugin MỚI (chưa tồn tại) lên hosting web Lock, hoặc gỡ nó (MODE=rollback). FILE và SRC lấy từ biến môi trường.
// MODE=dry-run: chỉ kiểm tra. MODE=apply: ghi file, kiểm tra web, lỗi thì tự gỡ. MODE=rollback: gỡ file.
// Khóa cứng: chỉ ghi/xóa đúng 1 file <docroot>/wp-content/mu-plugins/$FILE. Không in token/tên đăng nhập/máy chủ.
import { readFileSync } from 'node:fs';

const MODE = ['apply', 'rollback'].includes(process.env.MODE) ? process.env.MODE : 'dry-run';
const rawBase = (process.env.CPANEL_BASE_URL || '').trim(), user = (process.env.CPANEL_USERNAME || '').trim(), token = (process.env.CPANEL_API_TOKEN || '').trim();
const docroot = (process.env.LOCKNLOCK_DOCROOT || '').trim().replace(/\/+$/, '');
const SITE = (process.env.HEALTH_BASE || 'https://locknlockonline.com').replace(/\/+$/, '');
const FILE = (process.env.FILE || '').trim(), SRC = process.env.SRC || `web-lock/mu-plugins/${FILE}`;
if (!/^[a-z0-9-]+\.php$/.test(FILE)) throw new Error('FILE không hợp lệ');
if (!rawBase || !user || !token || !docroot) throw new Error('Thiếu biến môi trường');
if (!docroot.startsWith('/') || docroot.includes('..') || docroot.split('/').filter(Boolean).length < 3) throw new Error('LOCKNLOCK_DOCROOT không hợp lệ');
const baseUrl = new URL(/^https?:\/\//i.test(rawBase) ? rawBase : `https://${rawBase}`); if (!baseUrl.port) baseUrl.port = '2083';
const origin = baseUrl.origin, DIR = `${docroot}/wp-content/mu-plugins`;
const secrets = [token, user, baseUrl.hostname, baseUrl.host].filter(s => s && s.length >= 3);
const redact = t => { let o = String(t); for (const s of secrets) o = o.split(s).join('<che>'); return o.replace(/((?:pass(?:word|wd)?|token|secret|key|auth)[=:\s]+)[^\s"',;\\]+/gi, '$1<che>'); };
const log = (...a) => console.log(redact(a.join(' ')));
const headers = { Authorization: `cpanel ${user}:${token}`, Accept: 'application/json', 'User-Agent': 'cpanel-deploy-mu-plugin' };

const newSrc = readFileSync(SRC, 'utf8');
// MAX_BYTES / ALLOW_UTF8 chỉ nới cho workflow tự khai báo; mặc định giữ nguyên 9000 byte, chỉ ASCII.
const MAX_BYTES = Math.min(Number(process.env.MAX_BYTES) || 9000, 20000), ALLOW_UTF8 = process.env.ALLOW_UTF8 === '1';
if (!newSrc.startsWith('<?php') || Buffer.byteLength(newSrc, 'utf8') > MAX_BYTES || (!ALLOW_UTF8 && /[^\x00-\x7f]/.test(newSrc)) || /\beval\s*\(|base64_decode|shell_exec|passthru|\bexec\s*\(|system\s*\(/i.test(newSrc)) throw new Error('Bản mới không đạt kiểm tra nội dung');

async function listMu() {
  const url = new URL(`${origin}/execute/Fileman/list_files`); url.searchParams.set('dir', DIR);
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(60_000) }); const b = await r.json().catch(() => null);
  return b && b.status !== 0 ? (b.data || []).map(f => f.file) : null;
}
async function readFile() {
  const url = new URL(`${origin}/execute/Fileman/get_file_content`); url.searchParams.set('dir', DIR); url.searchParams.set('file', FILE);
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(60_000) }); const b = await r.json().catch(() => null);
  return b && b.status !== 0 ? String(b.data?.content ?? '') : null;
}
async function writeNew() {
  const r = await fetch(`${origin}/execute/Fileman/save_file_content`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ dir: DIR, file: FILE, content: newSrc, from_charset: 'UTF-8', to_charset: 'UTF-8', fallback: '0' }), signal: AbortSignal.timeout(60_000) });
  const b = await r.json().catch(() => null); return r.ok && b && b.status !== 0;
}
async function removeFile() {
  const url = new URL(`${origin}/json-api/cpanel`);
  for (const [k, v] of Object.entries({ cpanel_jsonapi_user: user, cpanel_jsonapi_apiversion: 2, cpanel_jsonapi_module: 'Fileman', cpanel_jsonapi_func: 'fileop', op: 'unlink', sourcefiles: `${DIR}/${FILE}`, doubledecode: 0 })) url.searchParams.set(k, String(v));
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(60_000) }); const b = await r.json().catch(() => null);
  return r.ok && b?.cpanelresult?.event?.result === 1;
}
// EXTRA_PAGES="ten=/duong-dan/,ten2=/duong-dan-2/": thêm trang công khai vào kiểm tra sức khoẻ.
let found = Object.fromEntries((process.env.EXTRA_PAGES || '').split(',').map(x => x.trim().split('=')).filter(([k, v]) => /^[a-z0-9_]+$/.test(k || '') && /^\/[a-z0-9\-\/]*$/.test(v || '')));
async function health() {
  const out = {}; const bad = /Fatal error|critical error|Parse error|There has been a critical/i;
  const pages = [['home', '/'], ['product', '/san-pham/binh-giu-nhiet-locknlock-lhc6150ivy/'], ['cart', '/gio-hang/']];
  for (const [k, v] of Object.entries(found)) pages.push([`p_${k}`, v]);
  for (const [name, path] of pages) {
    const t0 = performance.now();
    try {
      const r = await fetch(`${SITE}${path}?hc=${Date.now()}`, { redirect: 'follow', headers: { 'User-Agent': 'cpanel-deploy-health' }, signal: AbortSignal.timeout(30_000) });
      const text = (await r.text()).slice(0, 8_000_000);
      out[name] = { status: r.status, ms: Math.round(performance.now() - t0), phpError: bad.test(text) };
    } catch { out[name] = { status: 0, ms: Math.round(performance.now() - t0), phpError: false }; }
  }
  out.ok = pages.every(([k]) => out[k].status === 200 && !out[k].phpError);
  return out;
}

const files = await listMu();
if (!files) { log('LỖI: không đọc được thư mục mu-plugins'); process.exit(3); }
const exists = files.includes(FILE);
log(`File ${FILE} đã có trên hosting: ${exists}`);

if (MODE === 'rollback') {
  if (!exists) { log('Không có gì để gỡ.'); process.exit(0); }
  const rm = await removeFile(); const gone = !(await listMu() || []).includes(FILE); const h = await health();
  log(`Gỡ file: ${rm && gone ? 'đạt' : 'LỖI'}; web: ${JSON.stringify(h)}`); process.exit(rm && gone && h.ok ? 0 : 2);
}
if (exists) { log('DỪNG: file đã tồn tại (không ghi đè). Dùng MODE=rollback để gỡ.'); process.exit(3); }
const before = await health(); log('Web trước khi thêm:', JSON.stringify(before));
if (!before.ok) { log('DỪNG: web đang lỗi, không thêm file.'); process.exit(3); }
log('KẾT LUẬN KIỂM TRA TRƯỚC: AN TOÀN ĐỂ THÊM');

if (MODE === 'apply') {
  const w = await writeNew(); const same = w && (await readFile()) === newSrc;
  log(`Ghi file mới: ${same ? 'đạt (đọc lại khớp)' : 'LỖI'}`);
  let after = null;
  if (same) { await new Promise(r => setTimeout(r, 3000)); after = await health(); log('Web sau khi thêm:', JSON.stringify(after)); }
  if (!same || !after.ok) {
    log('GỠ LẠI do web bất thường hoặc ghi lỗi');
    const rm = await removeFile(); const gone = !(await listMu() || []).includes(FILE); const h2 = await health();
    log(`Gỡ lại: ${rm && gone ? 'đạt' : 'LỖI'}; web: ${JSON.stringify(h2)}`); process.exit(2);
  }
  // VERIFY_PATH + VERIFY_MARKER: xác nhận mã mới đã chạy trên một trang không cache (chỉ báo, không tự gỡ).
  const vPath = process.env.VERIFY_PATH || '', vMark = process.env.VERIFY_MARKER || '';
  if (/^\/[a-z0-9\-\/]*$/.test(vPath) && vMark) {
    const html = await fetch(`${SITE}${vPath}?hc=${Date.now()}`, { headers: { 'User-Agent': 'cpanel-deploy-health' }, signal: AbortSignal.timeout(30_000) }).then(r => r.text()).catch(() => '');
    log(`Mã mới có trên ${vPath}: ${html.includes(vMark) ? 'có' : 'CHƯA THẤY (có thể do cache)'}`);
  }
  log(`KẾT QUẢ: ĐÃ THÊM ${FILE}, WEB BÌNH THƯỜNG`);
}

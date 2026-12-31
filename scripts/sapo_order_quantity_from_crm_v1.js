#!/usr/bin/env node
'use strict';

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

const SAPO_ROOT = 'https://bachngankiengiang.mysapogo.com/admin';
const CRM_PATH = '/api/staff/integrations/sapo/order-quantity';
const TIMEOUT = 15000;

class SafeError extends Error {}
const fail = message => { throw new SafeError(message); };
const cleanMessage = e => e instanceof SafeError ? e.message : 'Lỗi kỹ thuật; không tự gửi lại yêu cầu.';
const validId = v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,160}$/.test(v);
const orderId = v => /^(?:[1-9]\d{0,15})$/.test(String(v ?? '')) &&
  Number.isSafeInteger(Number(v)) ? String(v) : '';

async function request(fetchFn, url, options, label) {
  let response;
  try {
    response = await fetchFn(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT) });
  } catch {
    fail(label + ': lỗi kết nối; không tự thử lại.');
  }
  if (response.status !== 200) {
    const error = new SafeError(label + ': HTTP ' + response.status + '.');
    error.httpStatus = response.status;
    throw error;
  }
  try { return await response.json(); }
  catch { fail(label + ': dữ liệu trả về không hợp lệ.'); }
}

function indexed(rows, existing = false) {
  if (!Array.isArray(rows) || !rows.length) fail('Danh sách sản phẩm rỗng hoặc không hợp lệ.');
  const m = new Map();
  for (const row of rows) {
    if (!row || typeof row.sku !== 'string' || !row.sku.trim() ||
        typeof row.quantity !== 'number' || !Number.isFinite(row.quantity) || row.quantity <= 0 ||
        (existing && (!Number.isSafeInteger(Number(row.id)) || !Number(row.id) || !row.variant_id))) {
      fail('Dòng SKU hoặc số lượng không hợp lệ.');
    }
    const sku = row.sku.trim();
    if (m.has(sku)) fail('Có SKU trùng dòng; không sửa.');
    m.set(sku, row);
  }
  if (existing && new Set(rows.map(row => String(row.id))).size !== rows.length) fail('Trùng ID dòng Sapo.');
  return m;
}

function editable(order) {
  if (order.status !== 'draft' || order.cancelled_on || order.completed_on || order.finalized_on ||
      order.fulfillment_status !== 'unshipped' || order.ship_on ||
      order.create_invoice || (order.einvoice_status && !['uncreated','none','unissued','not_issued'].includes(order.einvoice_status)) ||
      !Array.isArray(order.fulfillments) || order.fulfillments.length ||
      !Array.isArray(order.invoices) || order.invoices.length) {
    fail('Đơn không phải nháp an toàn chưa xuất kho, chưa giao và chưa có hóa đơn.');
  }
}

const ORDER_KEEP = [
  'customer_id','customer_data','contact_id','location_id','status','payment_status',
  'fulfillment_status','packed_status','received_status','einvoice_status','create_invoice',
  'code','reference_number','reference_url','price_list_id','tax_treatment',
  'order_discount_rate','order_discount_value','discount_reason','order_coupon_code',
  'delivery_fee','assignee_id','account_id','source_id','channel','note','tags',
  'billing_address','shipping_address','phone_number','email',
  'expected_delivery_provider_id','expected_delivery_type','expected_payment_method_id',
  'invoices','fulfillments','prepayments','order_returns',
];
const LINE_KEEP = [
  'id','variant_id','product_id','sku','price','discount_rate','discount_value',
  'discount_reason','tax_type_id','tax_included','tax_rate_override','tax_rate',
  'invoice_tax_name','note','serials','lots_dates','unit','line_promotion_type',
];
const pick = (obj, keys) => Object.fromEntries(keys.map(k => [k, obj[k]]));
const discountRules = entries => (entries || []).map(({amount, ...rule}) => rule);
function invariant(order, lines) {
  return {
    fields: pick(order, ORDER_KEEP),
    discounts: discountRules(order.discount_items),
    lines: [...lines].sort(([a], [b]) => a.localeCompare(b)).map(([, r]) =>
      ({ ...pick(r, LINE_KEEP), discounts: discountRules(r.discount_items) })),
  };
}

const fingerprint = value => crypto.createHash('sha256').update(JSON.stringify(value, (_, v) =>
  v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v
)).digest('hex');

// Store only identifiers, quantities and a hash, not the order body, credentials or customer data.
function openJournal(dir, key) {
  fs.mkdirSync(dir, {mode:0o700, recursive:true});
  if (fs.statSync(dir).mode & 0o077) fail('Thư mục nhật ký phải có quyền riêng tư.');
  const file = path.join(dir, key + '.json'), lock = file + '.lock';
  try { fs.mkdirSync(lock, {mode:0o700}); }
  catch { fail('Yêu cầu đang chạy hoặc còn khóa sau sự cố; kiểm tra trước khi gỡ khóa.'); }
  const syncDir = () => { const fd=fs.openSync(dir,'r'); try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); } };
  return {
    load() {
      try { return JSON.parse(fs.readFileSync(file,'utf8')); }
      catch (e) { if (e.code !== 'ENOENT') throw e; return null; }
    },
    save(value) {
      const tmp = file + '.' + crypto.randomUUID() + '.tmp';
      const fd = fs.openSync(tmp,'wx',0o600);
      try { fs.writeFileSync(fd, JSON.stringify(value)); fs.fsyncSync(fd); }
      finally { fs.closeSync(fd); }
      fs.renameSync(tmp,file); syncDir();
    },
    close() { fs.rmdirSync(lock); },
  };
}

async function run(input, { fetchFn = fetch, crmOrigin, crmToken, readCookie, sapoRoot = SAPO_ROOT,
  stateDir = path.join(os.homedir(), '.openclaw', 'credentials', 'sapo-quantity-journal-v1') }) {
  if (!input || !validId(input.request_id) || !validId(input.crm_order_id)) fail('Thiếu hai mã yêu cầu hợp lệ.');
  if (typeof crmToken !== 'string' || crmToken.length < 32) fail('Chưa cấp SAPO_SYNC_TOKEN từ kho secret.');
  if (typeof readCookie !== 'function') fail('Chưa cấu hình nguồn cookie Sapo.');
  const ids = { request_id: input.request_id, crm_order_id: input.crm_order_id };
  const journal = openJournal(stateDir, fingerprint([crmOrigin, ids.request_id]));
  try {
    const prev = journal.load();
    if (prev && prev.crm_order_id !== ids.crm_order_id) fail('request_id đã dùng cho đơn CRM khác.');
    const post = (p, b) => request(fetchFn, crmOrigin + CRM_PATH + p, {
      method: 'POST', headers: { authorization: 'Bearer ' + crmToken, 'content-type': 'application/json' },
      body: JSON.stringify(b),
    }, 'CRM ' + p);
    async function report(result) {
      journal.save({ ...ids, phase:'result', result });
      try {
        const ack = await post('/result', result);
        if (ack?.ok !== true || (ack.status && ack.status !== result.status)) fail('CRM không xác nhận kết quả.');
      } catch (e) {
        const outcome = { ...result, result_reported:false, result_error:cleanMessage(e) };
        if (e.httpStatus === 409) journal.save({ ...ids, phase:'done', outcome });
        return outcome;
      }
      const outcome = { ...result, result_reported:true };
      journal.save({ ...ids, phase:'done', outcome });
      return outcome;
    }
    if (prev?.phase === 'done') return prev.outcome;
    if (prev?.phase === 'result') return await report(prev.result);
    const read = async (id, method = 'GET', payload) => {
      const url = sapoRoot + '/orders/' + id + '.json';
      const headers = { cookie:readCookie(), accept:'application/json', 'content-type':'application/json',
        'x-sapo-client':'sapo-frontend-v3', 'x-sapo-serviceid':'sapo-frontend-v3' };
      const body = await request(fetchFn, url, {method, headers, ...(payload ? {body:JSON.stringify(payload)} : {})},
        method === 'GET' ? 'Đọc đơn Sapo' : 'Sửa số lượng Sapo');
      if (method === 'PUT') return;
      if (!body?.order || orderId(body.order.id) !== id) fail('Không tìm thấy đúng sapo_order_id.');
      return body.order;
    };
    const failed = e => ({ ...ids, status:'failed', message:cleanMessage(e) });
    async function verify(intent) {
      let after;
      try { after = await read(intent.id); }
      catch {
        // Không kết luận hoặc ghi lần hai nếu chưa đọc lại được sau PUT.
        return {...ids,status:'verification_pending',result_reported:false,message:'Chưa đọc lại được đơn Sapo; chạy cùng request_id để chỉ xác minh.'};
      }
      let result;
      try {
        const actual = indexed(after.order_line_items, true);
        const wanted = indexed(intent.items);
        if (intent.hash !== fingerprint(invariant(after, actual)))
          fail('Đọc lại thấy trường ngoài số lượng thay đổi; cần đối soát thủ công.');
        if (actual.size !== wanted.size || [...actual].some(([sku,line]) => line.quantity !== wanted.get(sku)?.quantity))
          fail('Số lượng đọc lại không khớp; không tự thử ghi lại.');
        result = { ...ids,status:'updated',sapo_order_id:intent.id,
          items:[...actual].map(([sku,line]) => ({sku,quantity:line.quantity})) };
      } catch(e) { result = failed(e); }
      return await report(result);
    }
    if (prev?.phase === 'verify') return await verify(prev);
    if (prev) fail('Nhật ký yêu cầu không hợp lệ; dừng an toàn.');
    const claim = await post('/claim', ids);
    if (claim?.ok !== true || claim.request_id !== ids.request_id || claim.crm_order_id !== ids.crm_order_id)
      fail('CRM không xác nhận yêu cầu; chưa truy cập Sapo.');
    let intent, update;
    try {
      const id = orderId(claim.sapo_order_id);
      if (!id) fail('Claim thiếu sapo_order_id hợp lệ.');
      const wanted = indexed(claim.items);
      const before = await read(id);
      editable(before);
      const current = indexed(before.order_line_items,true);
      if (current.size !== wanted.size || [...current.keys()].some(sku => !wanted.has(sku)))
        fail('Danh sách SKU CRM không trùng đơn Sapo; chưa sửa.');
      intent = { ...ids,phase:'verify',id,hash:fingerprint(invariant(before,current)),
        items:[...wanted].map(([sku,l]) => ({sku,quantity:l.quantity})) };
      if ([...current].some(([sku,line]) => line.quantity !== wanted.get(sku).quantity)) {
        const lines = [...current].map(([sku,line]) => {
          const {line_amount, tax_amount, discount_amount, distributed_discount_amount, ...fields} = line;
          return {...fields,discount_items:discountRules(line.discount_items),quantity:wanted.get(sku).quantity};
        });
        update = {order:{id:before.id,business_version:before.business_version,order_line_items:lines}};
      }
    } catch(e) { return await report(failed(e)); }
    journal.save(intent);
    if (update) {
      // PUT chỉ trên ID đã xác minh. Kể cả timeout, chỉ đọc lại; không lặp PUT.
      try { await read(intent.id,'PUT',update); } catch {}
    }
    return await verify(intent);
  } finally { journal.close(); }
}

function loadCookie() {
  const file = path.join(os.homedir(), '.openclaw', 'credentials', 'sapo-bachngan.cookies');
  let values;
  try {
    if (fs.statSync(file).mode & 0o077) fail('Tệp cookie Sapo có quyền truy cập quá rộng.');
    values = fs.readFileSync(file,'utf8').split(/\r?\n/).map(s => s.replace(/^#HttpOnly_/, '').split('\t'))
      .filter(a => a.length === 7 && a[0].replace(/^\./,'') === 'bachngankiengiang.mysapogo.com')
      .map(a => a[5] + '=' + a[6]);
  } catch (e) { if (e instanceof SafeError) throw e; fail('Không đọc được cookie Sapo từ kho credentials.'); }
  if (!values.some(x => x.startsWith('sapo-admin='))) fail('Thiếu phiên Sapo trong kho credentials.');
  return values.join('; ');
}

// API CRM chạy trên Supabase Edge Function nên địa chỉ gốc có thêm đường dẫn này.
const CRM_BASE_PATHS = ['', '/functions/v1/baogia-v2-api'];
function crmBase(value) {
  let url;
  try { url = new URL(value || ''); }
  catch { fail('Thiếu CRM_API_ORIGIN.'); }
  const base = url.pathname.replace(/\/+$/, '');
  if (url.username || url.password || url.search || url.hash || !CRM_BASE_PATHS.includes(base) ||
      (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['127.0.0.1','[::1]'].includes(url.hostname))))
    fail('CRM_API_ORIGIN phải là HTTPS hoặc HTTP loopback cho CRM giả lập, không kèm /api/staff.');
  return url.origin + base;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  (async () => {
    let raw = '';
    for await (const chunk of process.stdin.setEncoding('utf8')) {
      raw += chunk;
      if (raw.length > 8192) fail('Dữ liệu đầu vào vượt giới hạn.');
    }
    let input;
    try { input = JSON.parse(raw); } catch { fail('JSON stdin không hợp lệ.'); }
    const result = await run(input, { crmOrigin: crmBase(process.env.CRM_API_ORIGIN), crmToken: process.env.SAPO_SYNC_TOKEN, readCookie: loadCookie });
    console.log(JSON.stringify(result));
    if (result.status !== 'updated' || !result.result_reported) process.exitCode = 1;
  })().catch(e => {
    console.log(JSON.stringify({status:'failed', message:cleanMessage(e)}));
    process.exitCode = 1;
  });
}

export { run, crmBase };

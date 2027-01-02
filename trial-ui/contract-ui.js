import {customerProvince} from './customer-province.js';
import {MAX_TEMPLATE_BYTES} from './contract-source-policy.js';
import {after,money2,printingInfo,quoteStockSku} from './quote-math.js';
import {initContractFormatting,paragraphRuns} from './contract-format.js';
// HĐKT theo mẫu Word của web báo giá cũ: xem trước + chỉnh sửa rồi tải.
// Bộ tải về là 1 file .zip gồm 3 file Word: HDKT.docx (hợp đồng), TAM_UNG.docx (đề nghị tạm ứng), BBNT.docx (biên bản nghiệm thu).
// Dựng file: contract-document.js (chép web cũ, mẫu .docx + thay <<[Trường]>>). Chỉnh trực tiếp: contract-word-edit.js (lưu theo đoạn văn).
// Xem trước: docx-preview (+ jszip) chạy trong khung iframe cùng nguồn. Thông tin điền mẫu và các đoạn đã sửa lưu vào HĐKT (`data`).
const esc = v => String(v ?? '').normalize('NFC').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const loaded = new Map();
const script = (src, refresh = false) => {
  if (!refresh && loaded.has(src)) return loaded.get(src);
  const task = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src + (refresh ? (src.includes('?') ? '&' : '?') + '_reload=' + Date.now() : '');
    const failed=()=>{clearTimeout(timer);if(loaded.get(src)===task)loaded.delete(src);s.remove();reject(Error('Không tải được '+src+'. Vui lòng thử Cập nhật bản xem.'));};
    const timer=setTimeout(failed,30000);s.onload=()=>{clearTimeout(timer);resolve();};s.onerror=failed;
    document.head.append(s);
  });
  loaded.set(src, task); return task;
};
const builderReady = () => globalThis.ContractDocument?.outputQualityVersion===1 && globalThis.ContractDocument?.printingClauseVersion===1 && globalThis.ContractWordEdit?.formatVersion===1 && typeof globalThis.fflate?.unzipSync === 'function'
  && ['prepare', 'apply'].every(k => typeof globalThis.ContractWordEdit?.[k] === 'function')
  && ['prepareDocument', 'build', 'buildPack', 'templatesFor', 'formatProductTable'].every(k => typeof globalThis.ContractDocument?.[k] === 'function');
let builderTask;
const loadBuilder = () => builderTask ||= (async () => {
  await script('fflate.min.js'); await script('contract-word-edit.js'); await script('contract-document.js');
  if (!builderReady()) {
    // One bounded recovery for a stale cached global. All preview/download paths
    // share this promise so switching tabs cannot trigger duplicate reloads.
    await script('fflate.min.js', true); await script('contract-word-edit.js', true); await script('contract-document.js', true);
    if (!builderReady()) throw Error('Bộ dựng hồ sơ HĐKT chưa cập nhật đầy đủ. Vui lòng tải lại trang rồi mở hồ sơ.');
  }
})().catch(e => { builderTask = null; throw e; });
const loadPreview = async () => { await script('jszip.min.js'); await script('docx-preview.min.js'); };

export const DOCS = [['HDKT', 'Hợp đồng kinh tế'], ['TAM_UNG', 'Đề nghị tạm ứng'], ['BBNT', 'Biên bản bàn giao & nghiệm thu']];
const FIELDS = [['documentQualityVersion', 'Phiên bản trình bày hồ sơ', 'quality'], ['representativeHonorific', 'Danh xưng người đại diện bên A', 'honorific'], ['representativeName', 'Người đại diện bên A'], ['representativeTitle', 'Chức vụ'], ['signedDate', 'Ngày ký', 'date'], ['depositRate', 'Tỷ lệ tạm ứng / đặt cọc (%)', 'number'],
  ['advanceRequestDate', 'Ngày lập đề nghị tạm ứng', 'date'], ['issuePlace', 'Nơi lập đề nghị tạm ứng'], ['handoverYear', 'Năm lập biên bản bàn giao (lưu cùng hồ sơ)', 'number'], ['paymentDays', 'Số ngày thanh toán phần còn lại', 'number'], ['deliveryTime', 'Thời gian giao hàng', 'area'], ['deliveryAddress', 'Địa điểm giao hàng', 'area'], ['paymentMethod', 'Phương thức thanh toán', 'area']];

const dmy = iso => iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '';
const todayIso = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };

// Tách dữ liệu cũ có Ông/Bà trong tên; lưu hai trường riêng và không đoán danh xưng từ tên.
function representativeDetails(details) {
  const raw = String(details.representativeName || '').trim();
  const prefix = /^(ông|bà)\s+/i.exec(raw);
  const chosen = ['', 'Ông', 'Bà'].includes(details.representativeHonorific) ? details.representativeHonorific : undefined;
  return { ...details, representativeName: prefix ? raw.slice(prefix[0].length).trim() : raw,
    representativeHonorific: chosen ?? (prefix ? (/^ông$/i.test(prefix[1]) ? 'Ông' : 'Bà') : '') };
}

function planConflict(k) {
  return k?.status==='draft' && !k.signedDate && !k.data?.packageIssue &&
    (k.dateConflict===true || (k.data?.plannedSigningDate!=null && k.data.details?.signedDate!=null &&
      k.data.plannedSigningDate!==k.data.details.signedDate));
}
function contractPrintDate(k) {
  if (planConflict(k)) return '';
  // Only an archived document may use a quote-only date for historical reprints.
  const stored = k && Object.hasOwn(k,'calendarDate') ? k.calendarDate :
    k?.signedDate ?? k?.data?.plannedSigningDate ?? k?.data?.details?.signedDate;
  if (stored != null) return stored;
  if (['signed','completed'].includes(k?.status) && !k.data?.confirmedTermsVersion &&
      k.signedDate == null && k.data?.plannedSigningDate == null && k.data?.details?.signedDate == null)
    return k.sourceTerms?.signedDate ?? '';
  return '';
}
/** Thông tin điền mẫu mặc định: lấy từ HĐKT + đơn; phần đã lưu trước (data.details) được giữ. */
export function contractDetails(detail) {
  const o = detail.order, k = detail.contract, saved = k?.data?.details || {};
  const issued = k?.status !== 'draft' && k?.data?.collectionChanges?.[0]?.before || k;
  const contact = k?.data?.buyerSnapshot?.contact ?? o.contact;
  const name = saved.representativeName ?? contact ?? '';
  const normalize = v => String(v || '').replace(/^(ông|bà)\s+/i, '').normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi');
  const matches = k?.status === 'draft' && !k.signedDate && name ? (k?.representativeContacts || []).filter(c => normalize(c.name) === normalize(name)) : [];
  return representativeDetails({
    representativeName: contact || '', representativeTitle: matches.length === 1 ? matches[0].title : '', depositRate: issued?.depositRate ?? 0, paymentDays: issued?.paymentDays ?? 0,
    deliveryTime: o.expectedDeliveryDate ? 'Giao hàng ngày ' + dmy(o.expectedDeliveryDate) : 'Theo thỏa thuận của hai bên.', deliveryAddress: k?.deliveryAddress || o.address || '',
    documentQualityVersion:0, issuePlace:'Cần Thơ', handoverYear:new Intl.DateTimeFormat('en',{year:'numeric',timeZone:'Asia/Ho_Chi_Minh'}).format(new Date()),
    paymentMethod: k?.paymentMethod || 'Chuyển khoản.', ...saved,
    // Báo giá nguồn ưu tiên; HĐKT là giá trị dự phòng cho hồ sơ cũ không có điều khoản nguồn.
    depositRate: issued?.depositRate ?? 0, paymentDays: issued?.paymentDays ?? 0,
    ...Object.fromEntries(Object.entries(k?.sourceTerms || {}).filter(([key, value]) => value !== undefined && (key !== 'paymentMethod' || (k.status === 'draft' && !k.signedDate)))),
    ...(k?.data?.confirmedTermsVersion === 1 ? {depositRate:issued.depositRate,paymentDays:issued.paymentDays,deliveryAddress:k.deliveryAddress,paymentMethod:k.paymentMethod || 'Chuyển khoản.'} : {}),
    signedDate: contractPrintDate(k),
  });
}

export const contractPrinting = (detail,rows=[]) => typeof detail.submissionReview?.printing==='boolean'?detail.submissionReview.printing:printingInfo({type:detail.order.quoteType,rows}).enabled;

/** Legacy orders have no persisted quote-row ID. Only unambiguous identity may supply notes. */
export function contractProductDescriptions(lines, rows, draft = false, choices = new Map(), signing = false, quoteType, resolved = new Map()) {
  const text = v => String(v ?? '').trim();
  const label = v => !draft ? text(v) : text(v).normalize('NFC').replace(/\s+/gu, ' ');
  const identity = r => JSON.stringify([quoteStockSku(r), label(r.name), label(r.unit)]);
  const group = r => JSON.stringify([quoteStockSku(r), label(r.unit)]);
  const notes = r => ({ description: text(r.manualDescription), bundle_contents: text(r.bundleContents), print_description: text(r.printDescription), packaging_description: text(r.packagingDescription) });
  const hasNotes = rows.some(r => Object.values(notes(r)).some(Boolean));
  const matched = new Map();
  return lines.map(line => {
    if (matched.has(line)) return notes(matched.get(line));
    let matches = rows.filter(r => identity(r) === identity(line));
    if (draft && (signing || (quoteStockSku(line) && hasNotes))) {
      const candidates = rows.filter(r => group(r) === group(line) && (quoteStockSku(line) || identity(r)===identity(line)));
      const peers = lines.filter(l => group(l) === group(line) && (quoteStockSku(line) || identity(l)===identity(line)));
      const needsChoice = peers.some(l => {
        const exact = candidates.filter(r => identity(r) === identity(l));
        return (signing && exact.length!==1) || !exact.length || new Set(exact.map(r => JSON.stringify(notes(r)))).size > 1 ||
          peers.filter(p => identity(p) === identity(l)).length > exact.length;
      });
      if (signing && !candidates.length) throw Error('Thiếu dòng báo giá đúng mã và đơn vị cho '+line.name);
      if (needsChoice && candidates.length) {
        if (peers.length !== candidates.length)
          throw Error('Cần đối chiếu số dòng giữa đơn và báo giá cho mã ' + quoteStockSku(line) + '.');
        // Match in both directions. Never use row order, list price or quantity alone.
        const agrees = (l,r) => quoteStockSku(l) && !l.inventoryManual && label(l.unit) && label(l.name) &&
          identity(l) === identity(r) && Number(l.qty) > 0 && Number(l.qty) === Number(r.qty) &&
          ['HRC','B2B','VIGIFTS','SALE'].includes(quoteType) && Number(r.price) > 0 &&
          Number.isFinite(l.unitPrice) && money2(l.unitPrice) === after(r,{type:quoteType});
        const automatic = new Map();
        for (const l of peers) {
          const options = candidates.filter(r => agrees(l,r));
          if (options.length === 1 && peers.filter(p => agrees(p,options[0])).length === 1)
            automatic.set(l,options[0]);
        }
        const remaining = peers.filter(l => !automatic.has(l));
        const used = new Set(automatic.values());
        const available = candidates.filter(r => !used.has(r));
        const selected = remaining.map(l => choices.get(l));
        if (!selected.every(r => available.includes(r)) || new Set(selected).size !== remaining.length) {
          const error = Error('Cần đối chiếu ghi chú cho ' + (quoteStockSku(line) || line.name) + '. Chọn riêng từng dòng báo giá rồi cập nhật bản xem.');
          error.noteConflict = {peers:remaining, candidates:available, notes};
          throw error;
        }
        for (const peer of peers) {
          const row = automatic.get(peer) || choices.get(peer);
          matched.set(peer,row);
          resolved.set(peer,row);
        }
        matches = [matched.get(line)];
      }
    }
    const variants = new Map(matches.map(r => { const value = notes(r); return [JSON.stringify(value), value]; }));
    // Multiple indistinguishable rows are safe only when their descriptions are identical.
    if (variants.size > 1 || (!matches.length && hasNotes))
      throw Error('Chưa xác định được ghi chú sản phẩm cho dòng ' + line.name + '. Dữ liệu nguồn thiếu định danh hoặc có dòng trùng với ghi chú khác nhau. Cần đối chiếu trước khi xem hoặc xuất hồ sơ.');
    return variants.values().next().value || notes({});
  });
}

/** Đổi đơn + HĐKT (+ dòng báo giá để lấy Bộ gồm / In ấn / Đóng gói) sang dạng báo giá mà bộ dựng của web cũ dùng. */
export function legacyQuote(detail, quoteRows, edits, clauseState, choices, signing=false, resolved) {
  const o = detail.order, k = detail.contract;
  if (!Array.isArray(detail.lines)) throw Error('Chưa tải được chi tiết sản phẩm của đơn. Tải lại trước khi xem hoặc xuất hồ sơ.');
  if (!detail.lines.length) throw Error('Đơn chưa có dòng sản phẩm. Không thể xuất hợp đồng chỉ có tổng tiền.');
  const rows = (quoteRows || []).filter(r => String(r.name || '').trim() && Number(r.qty) > 0);
  const snapshot=k?.data?.signedSource;
  if(signing && rows.length!==detail.lines.length)throw Error('Cần đối chiếu đủ dòng báo giá trước khi ký.');
  const descriptions = snapshot ? detail.lines.map(line=>{
    const saved=snapshot.mapped.find(m=>m.lineId===line.id);
    if(!saved)throw Error('Thiếu dòng trong hồ sơ đã ký. Cần đối chiếu bản gốc.');
    return contractProductDescriptions([line],[{...line,...saved.notes}])[0];
  }) : contractProductDescriptions(detail.lines, rows, signing || (k?.status === 'draft' && !k.signedDate), signing || k?.canEdit === true ? choices : undefined,signing,o.quoteType,resolved);
  return {
    confirmedContractTerms: k?.data?.confirmedTermsVersion === 1,
    // Only reprint an archived date. Never promote it to the signing event.
    archivedSigningLabel: ['signed','completed'].includes(k?.status) && !k.signedDate && !k.data?.confirmedTermsVersion
      ? k.data?.details?.signedDate || k.sourceTerms?.signedDate : undefined,
    // V1 used the persisted signing date as its printed header. Reproduce that
    // historical rendering only, without promoting the date to a request field.
    historicalRequestHeader: ['signed','completed'].includes(k?.status) && !snapshot && !k.data?.packageIssue
      ? k.signedDate || k.data?.details?.signedDate ||
        (Number(k.data?.details?.documentQualityVersion)===1 && !k.data?.confirmedTermsVersion ? k.sourceTerms?.signedDate : undefined)
      : undefined,
    dateConflict:planConflict(k),contractStatus:k?.status, actualSignedDate:k?.status==='draft'?null:k?.signedDate,
    quote_type: k?.legalEntity === 'VG' ? 'VIGIFTS' : o.quoteType === 'VIGIFTS' ? 'B2B' : o.quoteType, quote_number: o.quoteNo, quote_date: contractPrintDate(k), notes: '',
    printing_enabled: contractPrinting(detail,snapshot?snapshot.mapped.map(m=>({...m.notes,qty:1,printFee:m.printing?1:0})):quoteRows||[]),
    contract_print_clause: clauseState,
    subtotal: o.subtotal, vat_amount: o.tax, total: o.total, delivery_address:o.address,
    customer: k?.data?.buyerSnapshot ? { name:k.data.buyerSnapshot.name,address:k.data.buyerSnapshot.address,tax_code:k.data.buyerSnapshot.taxCode,contact_name:k.data.buyerSnapshot.contact,customer_code:k.data.buyerSnapshot.code } : { name: o.customerName, address: o.address, tax_code: o.taxCode, contact_name: o.contact, customer_code: o.customerCode },
    items: detail.lines.map((l, i) => ({ name: l.name, unit: l.unit, quantity: l.qty, price_after_discount: l.unitPrice, line_total: l.amount, tax_percent: l.taxRate,
      ...descriptions[i] })),
    contract_word_edits: edits.HDKT || [], contract_document_edits: { TAM_UNG: edits.TAM_UNG || [], BBNT: edits.BBNT || [] },
  };
}

async function templateEdits(bytes,edits){
  const prepared=await globalThis.ContractWordEdit.prepare(bytes);
  return edits.map(edit=>{
    const original=prepared.paragraphs.find(p=>p.index===edit.index);
    if(!original)throw Error('Đoạn chỉnh sửa không còn thuộc mẫu gốc.');
    return {...edit,hash:original.hash};
  });
}
const templateBytes = new Map();
// Bản gốc ngay trước #1118 (2cd3f29a). Không thay mẫu đã gắn với hồ sơ bằng mẫu mới.
const archivedContracts = {
  BN: ['25e8cf496ecdcf38d9520f65ff1ec79d9e4c274e402aed6f075c9a85bc9fbb97', 'hdkt-bn-25e8cf496ecd.docx'],
  VG: ['7f8a068b54efb7bfc1ae62b38b90d5c430b53532146cf6a40e86ddfded5e4707', 'hdkt-vg-7f8a068b54ef.docx']
};
async function readTemplate(path, expected, source) {
  let bytes = source ? source.bytes : templateBytes.get(path);
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!bytes) {
      const res = await fetch(path, {signal:AbortSignal.timeout(30000), cache:attempt ? 'reload' : 'default'});
      if (!res.ok) throw Error(source ? 'Không tải được đúng file mẫu đã gắn với hồ sơ. Mở lại bảng và thử lại.' : 'Không tải được mẫu biểu HĐKT.');
      bytes = await res.arrayBuffer();
    }
    if (bytes.byteLength > MAX_TEMPLATE_BYTES) throw Error('File mẫu vượt giới hạn.');
    if (expected) {
      const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join('');
      if (digest !== expected) {
        bytes = null;
        if (source) delete source.bytes; else templateBytes.delete(path);
        continue;
      }
    }
    if (source) source.bytes = bytes; else templateBytes.set(path,bytes);
    return bytes;
  }
  throw Error('File mẫu không khớp phiên bản của hồ sơ. Liên hệ Manager.');
}
async function templatesFor(quote, snapshot, sources = {}, type) {
  const brand = quote.quote_type === 'VIGIFTS' ? 'VG' : 'BN';
  if (snapshot && snapshot.brand !== brand) throw Error('File mẫu không khớp phiên bản của hồ sơ. Liên hệ Manager.');
  return Promise.all(globalThis.ContractDocument.templatesFor(quote).filter(t=>!type || t.file===type || (type==='BBNT' && t.file==='HDKT')).map(async t => {
    const source = sources[t.file];
    const ref = snapshot?.sources?.[t.file];
    if (ref && (!source || source.sourceHash !== ref.sourceHash || source.revision !== ref.revision)) {
      throw Error('File mẫu không khớp phiên bản của hồ sơ. Liên hệ Manager.');
    }
    const pinned = t.file === 'HDKT' && snapshot && !source;
    const expected = source ? source.sourceHash : pinned ? snapshot.baseSourceHash || snapshot.sourceHash : null;
    if ((source || pinned) && !expected) throw Error('Thiếu mã phiên bản file mẫu của hồ sơ.');
    const [oldHash, oldPath] = archivedContracts[brand];
    const path = source ? source.url : pinned && expected === oldHash ? oldPath : t.path;
    let bytes = await readTemplate(path, expected, source);
    if (pinned) {
      bytes=await globalThis.ContractWordEdit.apply(bytes,await templateEdits(bytes,snapshot.edits));
    }
    return { ...t, templateBytes: bytes };
  }));
}
const saveBlob = (bytes, name, type) => {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes], { type })); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
};
const cleanDetails = d => representativeDetails({ ...d, documentQualityVersion:Number(d.documentQualityVersion)===1?1:0, depositRate: Number(d.depositRate), paymentDays: Number(d.paymentDays) });

// Đọc lại giá trị thật khi thao tác: select/autofill có thể chỉ phát change, không phát input.
export function validContractDate(value) {
  if (typeof value !== 'string' || !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(value+'T00:00:00Z');
  return Number.isFinite(time) && new Date(time).toISOString().slice(0,10) === value;
}
function readContractForm(form, details) {
  for (const el of form.querySelectorAll('[data-d]')) {
    if (!el.disabled && !el.readOnly) details[el.dataset.d] = el.value;
  }
  return cleanDetails(details);
}

/**
 * Mở hộp xem / sửa / tải HĐKT. `api(path, method, body)` gọi máy chủ; `onSaved()` tải lại đơn sau khi lưu.
 */
export async function openContractDocs({ detail, api, toast, onSaved, signing=false }) {
  const k = detail.contract; if (!k) return;
  if (signing) return openSigning({detail,api,toast,onSaved});
  const canEdit = k.canEdit === true && k.status === 'draft' && !k.signedDate && !k.data?.packageIssue, canEditFinancial = k.canEditFinancial === true;
  const conflict=planConflict(k);
  const dateLabel=value=>validContractDate(value)?dmy(value):'Không hợp lệ';
  const dlg = document.createElement('dialog'); dlg.className = 'modal xwide contract-docs';
  dlg.innerHTML = `<div class="modal-head"><div><span class="eyebrow">HĐKT ${esc(k.contractNo)}</span><h2>${canEdit ? 'Xem, chỉnh sửa và tải hồ sơ HĐKT' : 'Xem và tải hồ sơ HĐKT'}</h2></div><button type="button" class="icon-btn" data-x aria-label="Đóng">×</button></div>
    <div class="modal-body cd-body">
      <aside class="cd-form">
        ${canEditFinancial && k.status==='signed' ? `<fieldset data-collection>
          <legend>Điều chỉnh lịch thu</legend>
          <p class="small">Chỉ cập nhật công nợ. Hồ sơ Word đã ký giữ nguyên.</p>
          <label>Cọc (%)<input type="number" min="0" max="100" step="any" required data-rate value="${esc(k.depositRate)}"></label>
          <label>Hạn thanh toán (ngày)<input type="number" min="0" max="3650" required data-days value="${esc(k.paymentDays)}"></label>
          <button type="button" class="btn secondary small" data-update-collection>Lưu lịch thu</button>
        </fieldset>` : ''}
        ${conflict?`<fieldset data-plan-conflict>
          <legend>Ngày dự kiến ký không khớp</legend>
          <p role="alert">Hồ sơ cũ ghi ${dateLabel(k.data.details.signedDate)}. Ngày dự kiến hiện tại là ${dateLabel(k.data.plannedSigningDate)}.</p>
          ${canEdit && canEditFinancial?`<label>Ngày đúng theo thỏa thuận<input type="date" data-plan-choice></label>
            <button type="button" class="btn secondary small" data-plan-confirm>Xác nhận ngày và tính lại lịch thu</button>`:
            '<p>Nhờ Manager mở bản nháp và xác nhận ngày đúng trước khi phát hành.</p>'}
        </fieldset>`:''}
        <h3>Thông tin điền mẫu</h3>
        ${k.data?.packageIssue ? '<p>Đã ghi nhận phát hành · chỉ xem</p>' : canEdit && k.canChangeDocumentVersion ? '<button type="button" class="btn secondary small" data-issued>Ghi nhận đã phát hành và khóa hồ sơ</button>' : ''}
        ${k.status === 'draft' && !k.signedDate && canEdit && k.representativeContacts?.length ? `<label><span>Chọn người đại diện bên A từ danh bạ</span><select data-contact><option value="">Chọn người liên hệ</option>${k.representativeContacts.map(c => `<option value="${esc(c.id)}">${esc(c.name)}${c.title ? ' · ' + esc(c.title) : ''}</option>`).join('')}</select></label>` : ''}
        ${FIELDS.map(([f, label, type]) => `<label><span>${f==='signedDate' && !k.signedDate?'Ngày dự kiến ký':label}</span>${type === 'quality' ? `<select data-d="${f}"><option value="0">Giữ bản cũ</option><option value="1">Áp dụng bản chuẩn hóa 12/2026</option></select>` : type === 'honorific' ? `<select data-d="${f}"><option value="">Chọn danh xưng</option><option value="Ông">Ông</option><option value="Bà">Bà</option></select>` : type === 'area' ? `<textarea rows="2" data-d="${f}"></textarea>` : `<input data-d="${f}" type="${type || 'text'}" ${type === 'number' ? 'min="0"' : ''}>`}</label>`).join('')}
        <div data-notes></div><button type="button" class="btn secondary small" data-refresh>Cập nhật bản xem</button></aside>
      <section class="cd-preview"><div class="cd-tabs chips" role="tablist">${DOCS.map(([t, label], i) => `<button type="button" class="chip" role="tab" data-doc="${t}" aria-selected="${i === 0}">${label}</button>`).join('')}</div>
        <p class="muted small" data-printing hidden></p><p class="muted small" data-status role="status" aria-live="polite">Đang dựng bản xem…</p>
        <div class="cd-tools" role="group" aria-label="Thao tác với hồ sơ đang xem"><span class="small cd-current" data-current></span><div class="row-gap"><button type="button" class="btn secondary" data-template hidden>Mẫu HĐKT gốc</button><button type="button" class="btn secondary" data-source-download hidden>Tải file mẫu gốc</button><button type="button" class="btn secondary" data-source-upload hidden>Upload file mẫu (.docx)</button><input type="file" data-source-file accept=".docx" hidden><button type="button" class="btn secondary" data-format-toggle aria-expanded="false" aria-controls="contract-format-panel">Định dạng văn bản</button><button type="button" class="btn secondary" data-print>In / Lưu PDF</button><button type="button" class="btn primary" data-one>Tải Word (.docx)</button><button type="button" class="btn ghost small" data-rebuild title="Bỏ các chỗ sửa trực tiếp của hồ sơ này, dựng lại từ thông tin điền mẫu">Đặt lại theo mẫu</button></div></div><div class="cd-format" id="contract-format-panel" data-format hidden></div>
        <iframe class="cd-frame" title="Bản xem HĐKT"></iframe></section>
    </div>
    <div class="modal-foot"><span class="muted small" data-dirty></span><button type="button" class="btn secondary" data-x>Đóng</button><button type="button" class="btn secondary" data-save>Lưu chỉnh sửa</button><button type="button" class="btn primary" data-zip>Tải 3 file Word (.zip)</button></div>`;
  document.body.append(dlg); dlg.showModal();
  const $d = s => dlg.querySelector(s), status = t => { $d('[data-status]').textContent = t; $d('[data-status]').hidden = !t; };
  const details = contractDetails(detail), edits = { HDKT: [], TAM_UNG: [], BBNT: [], ...(k.data?.edits || {}) };
  let initialPaymentMethod=details.paymentMethod, initialDate=details.signedDate, initialAddress=details.deliveryAddress;
  let busy=false,previewReady=false,disposeFormat=null,formatExpanded=false;
  let master=null,pendingSource=null,sourceUncertain=false,templateMode=false,templateDirty=false,clauseState=k.data?.printingClause||null;
  const canManageTemplates=k.canManageTemplates===true;
  $d('[data-template]').hidden=!canManageTemplates;
  $d('[data-source-download]').hidden=!canManageTemplates;
  const masters=new Map();let contractSourcesPromise;
  const contractSources=()=>contractSourcesPromise||=(k.data?.templateSnapshot?.sources?api('/contracts/'+encodeURIComponent(k.id)+'/template-sources').then(r=>r.sources):Promise.resolve({}));
  const inlineMaster=()=>canManageTemplates&&current==='HDKT'&&!master?.source&&!pendingSource;
  const docLabel=()=>DOCS.find(([type])=>type===current)[1];
  const sourceBrand=k.legalEntity==='VG'?'VG':'BN';
  async function loadMaster(){const meta=await api('/contract-template-sources/'+sourceBrand+'/'+current);const legacy=current==='HDKT'&&!meta.source?await api('/contract-templates/'+sourceBrand):{edits:[],locked:[]};return {...meta,edits:legacy.edits,locked:legacy.locked,legacy};}
  let current = 'HDKT', dirty = false, quoteRows = null, quoteRowsPromise = null, renderSeq = 0;

  const ensureQuoteRows = () => quoteRowsPromise ||= (!k.data?.signedSource && detail.order.quoteId ? contractRows(api, detail.order.quoteId).catch(e=>{quoteRowsPromise=null;throw Error('Chưa tải được báo giá nguồn để xác định điều khoản có in/không in. '+e.message);}) : Promise.resolve(null)).then(result => { const fresh = result?.data?.rows || [];
    if (quoteRows && choices.size && JSON.stringify(quoteRows) !== JSON.stringify(fresh))
      throw Error('Báo giá nguồn đã thay đổi. Mở lại hồ sơ để đối chiếu ghi chú.');
    if (!choices.size) quoteRows = fresh; });
  const toggleRequestDate = () => {
    $d('[data-d="advanceRequestDate"]').closest('label').hidden = Number(details.documentQualityVersion)!==1;
  };
  toggleRequestDate();
  let automaticTitle = k.status === 'draft' && !k.signedDate && !Object.hasOwn(k.data?.details || {}, 'representativeTitle');
  for (const el of dlg.querySelectorAll('[data-d]')) {
    el.value = details[el.dataset.d] ?? '';
    if (conflict && ['signedDate','depositRate','paymentDays','documentQualityVersion'].includes(el.dataset.d)) {
      el.closest('label').hidden=el.dataset.d==='signedDate';
      el.readOnly=true;el.disabled=true;continue;
    }
    if (!canEdit || (['depositRate', 'paymentDays'].includes(el.dataset.d) && !canEditFinancial) || (el.dataset.d==='documentQualityVersion'&&k.canChangeDocumentVersion!==true)) { el.readOnly = true; if (el.tagName === 'SELECT') el.disabled = true; el.title = el.dataset.d==='documentQualityVersion'?'Chỉ Manager được đổi phiên bản trình bày hồ sơ.':'Theo HĐKT đã lập (khớp kỳ công nợ)'; continue; }
    const changed = () => {
      details[el.dataset.d] = el.value;
      if (el.type === 'date') {
        previewReady = false;
        $d('[data-print]').disabled = true;
        status(el.validity.badInput || (el.dataset.d === 'signedDate' && !validContractDate(el.value))
          ? 'Ngày không hợp lệ. Vui lòng kiểm tra lại.' : 'Cập nhật bản xem để in theo ngày mới.');
      }
      if(el.dataset.d==='documentQualityVersion')toggleRequestDate();
      if (el.dataset.d === 'representativeTitle') automaticTitle = false;
      if (el.dataset.d === 'representativeName' && automaticTitle) {
        const next = contractDetails({ ...detail, contract: { ...k, data: { ...k.data, details: { representativeName: el.value } } } });
        details.representativeTitle = next.representativeTitle;
        $d('[data-d="representativeTitle"]').value = next.representativeTitle;
      }
      markDirty();
    };
    el.addEventListener('input', changed);
    el.addEventListener('change', changed);
  }
  for (const selector of ['[data-save]', '[data-refresh]', '[data-rebuild]', '[data-format-toggle]']) $d(selector).hidden = !canEdit;

  const markDirty = () => { if(templateMode)templateDirty=true;else dirty=true; $d('[data-dirty]').textContent = 'Có thay đổi chưa lưu'; };
  const close = () => { if(busy)return; if ((dirty||templateDirty) && !confirm('Đóng mà không lưu các chỉnh sửa?')) return; disposeFormat?.(); dlg.close(); dlg.remove(); };
  dlg.querySelectorAll('[data-x]').forEach(b => b.addEventListener('click', close)); dlg.addEventListener('cancel', e => { e.preventDefault(); close(); });

  $d('[data-contact]')?.addEventListener('change', e => {
    const contact = k.representativeContacts.find(c => c.id === e.target.value);
    if (!contact) return;
    const chosen = representativeDetails({ representativeName: contact.name, representativeTitle: contact.title });
    for (const [field, value] of Object.entries(chosen)) {
      details[field] = value; $d(`[data-d="${field}"]`).value = value;
    }
    automaticTitle = true;
    markDirty();
  });
  const currentDetails = (saving=false) => {
    if(conflict && !saving) throw Error('Ngày dự kiến ký không khớp. Cần Manager xác nhận ngày đúng trước khi xuất hồ sơ.');
    // Date inputs turn an invalid saved value into an empty string. Check before reading the form.
    for (const key of ['signedDate','advanceRequestDate']) {
      if (conflict && key==='signedDate') continue;
      const input = $d('[data-d="'+key+'"]');
      const value = canEdit ? input.value : details[key];
      if (input.validity.badInput || (!!details[key] && !value) ||
          ((key === 'signedDate' || value) && !validContractDate(value)))
        throw Error((key === 'signedDate' ? 'Ngày ký' : 'Ngày lập đề nghị tạm ứng')+' không hợp lệ. Vui lòng kiểm tra lại hồ sơ.');
    }
    const d=canEdit?readContractForm(dlg,details):cleanDetails(details);
    return {...d,deliveryProvince:customerProvince(/^theo th[oỏ][aả] thu[aậ]n/i.test(d.deliveryAddress||'')?detail.order.address:d.deliveryAddress||detail.order.address)?.name||''};};
  // Old orders carry no stable source row ID. Bind choices to the objects in this
  // loaded snapshot only. Reopening must not reuse a mapping from a different revision.
  const choices = new Map();
  const resolved = new Map();
  const quote = () => {
    resolved.clear();
    return legacyQuote(detail, quoteRows, edits, clauseState, choices, signing, resolved);
  };
  function previewHelp(message, allowChoice) {
    const doc = $d('.cd-frame').contentDocument;
    doc.body.replaceChildren();
    doc.body.style.cssText='margin:0;display:grid;place-items:center;min-height:100vh;background:#edf0f5;font:15px/1.55 system-ui;color:#203454';
    const card=doc.createElement('section');
    card.style.cssText='max-width:420px;margin:16px;padding:22px;background:white;border-radius:10px;text-align:center;overflow-wrap:anywhere';
    card.setAttribute('role','status');
    const title=doc.createElement('strong'), detailText=doc.createElement('p');
    title.textContent=allowChoice?'Đối chiếu ghi chú sản phẩm':'Chưa thể hiển thị hợp đồng';
    detailText.textContent=message;
    card.append(title,detailText);
    if(allowChoice){
      const fields=[...dlg.querySelectorAll('[data-notes] select')];
      const target=fields.find(s=>!s.value || fields.some(other=>other!==s && choices.get(detail.lines[other.dataset.line])===choices.get(detail.lines[s.dataset.line])));
      const button=doc.createElement('button');
      button.style.cssText='border:0;background:#065dc4;color:white;border-radius:6px;padding:12px 16px;font:inherit;cursor:pointer';
      button.textContent=target?'Chọn dòng báo giá':'Cập nhật bản xem';
      button.onclick=()=>{if(busy)return;if(target){target.scrollIntoView({block:'center'});target.focus();}else render();};
      card.append(button);
    }
    doc.body.append(card);
  }
  function showNoteConflict({peers, candidates, notes}) {
    const panel = $d('[data-notes]');
    if (panel.querySelector('[data-line="'+detail.lines.indexOf(peers[0])+'"]')) return;
    if (!panel.childElementCount) panel.innerHTML = '<strong>Đối chiếu ghi chú</strong><p class="small">Chọn mỗi dòng báo giá một lần. Lựa chọn chỉ lưu khi xác nhận ký trong màn hình đánh dấu đã ký.</p>';
    for (const line of peers) {
      const label = document.createElement('label'), select = document.createElement('select');
      select.dataset.line = detail.lines.indexOf(line);
      label.textContent = 'Đơn #' + (detail.lines.indexOf(line)+1) + ' · ' + line.name + ' · SL ' + line.qty + ' · Đơn giá ' + line.unitPrice;
      select.add(new Option('Chọn dòng báo giá…',''));
      candidates.forEach((r,i) => {
        const description = Object.values(notes(r)).filter(Boolean).join(' · ') || 'Không ghi chú';
        select.add(new Option('BG #' + (quoteRows.indexOf(r)+1) + ' · ' + r.name + ' · SL ' + r.qty + ' · Giá gốc ' + (r.price ?? '—') + ' · ' + description, String(i)));
      });
      const summary = document.createElement('small');
      select.onchange = () => {
        choices.delete(line);
        if (select.value !== '') choices.set(line, candidates[Number(select.value)]);
        summary.textContent = select.value === '' ? '' : select.selectedOptions[0].textContent;
        previewReady = false;
        $d('[data-print]').disabled = true;
        previewHelp('Mỗi dòng báo giá chỉ được chọn một lần. Chọn đúng ghi chú rồi cập nhật bản xem.',true);
        status('Bấm Cập nhật bản xem để kiểm tra ghi chú.');
      };
      label.append(select,summary); panel.append(label);
    }
    if (!panel.closest('[hidden]')) panel.scrollIntoView({block:'nearest'});
  }
  async function prepareDoc(type){
    if(templateMode){
      const templates=await templatesFor(quote(),null,master.source?{[current]:master.source}:{});
      const base=pendingSource?.bytes||templates.find(t=>t.file===current).templateBytes;
      const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',base))].map(n=>n.toString(16).padStart(2,'0')).join('');
      if(hash!==(pendingSource?.sourceHash||master.sourceHash))throw Error('Mẫu gốc đã thay đổi. Tải lại trang trước khi chỉnh sửa.');
      return {base,edits:inlineMaster()?await templateEdits(base,master.edits):[],locked:master.locked};
    }
    await ensureQuoteRows();
    const selectedDetails=currentDetails(),q=quote(),templates=await templatesFor(q,k.data?.templateSnapshot,await contractSources(),type);
    const hdkt=templates.find(t=>t.file==='HDKT'),t=templates.find(t=>t.file===type);
    const contractBytes=type==='BBNT'?await globalThis.ContractDocument.build({quote:q,contractNumber:k.contractNo,details:selectedDetails,templateBytes:hdkt.templateBytes}):undefined;
    const prepared=await globalThis.ContractDocument.prepareDocument({quote:q,contractNumber:k.contractNo,details:selectedDetails,templateBytes:t.templateBytes,documentType:type,contractBytes,allowPaymentEdit:canEditFinancial});
    if(type==='HDKT'){edits.HDKT=prepared.edits;clauseState={version:1,printing:q.printing_enabled};$d('[data-printing]').textContent='Điều 2.1 tự điền theo đơn '+(q.printing_enabled?'có in.':'không in.');}
    $d('[data-printing]').hidden=type!=='HDKT'||templateMode;
    return prepared;
  }
  async function buildDoc(type){
    const {base,edits:normalized}=await prepareDoc(type);
    const bytes=await globalThis.ContractWordEdit.apply(base,normalized);
    return templateMode?globalThis.ContractDocument.formatProductTable(bytes,[]):globalThis.ContractDocument.finishDocument(bytes,{quote:quote(),details:currentDetails(),documentType:type,edits:normalized});
  }
  function lockUi(on,button,label){
    busy=on;dlg.setAttribute('aria-busy',String(on));$d('.cd-body').inert=on;
    for(const b of dlg.querySelectorAll('button')){if(on){b.dataset.wasDisabled=String(b.disabled);b.disabled=true;}else{b.disabled=b.dataset.wasDisabled==='true';delete b.dataset.wasDisabled;}}
    $d('[data-print]').disabled=on||!previewReady;
    if(button){if(on){button.dataset.idleLabel=button.textContent;button.textContent=label;}else{button.textContent=button.dataset.idleLabel;delete button.dataset.idleLabel;}}
  }
  async function action(button,label,run){
    if(busy)return;lockUi(true,button,label);try{await run();}catch(e){toast(e.message,'err');}finally{lockUi(false,button);}
  }
  $d('[data-plan-confirm]')?.addEventListener('click',e=>{
    if (dirty || templateDirty || templateMode) return toast('Lưu hoặc bỏ các thay đổi khác trước khi xác nhận ngày.','err');
    const date=$d('[data-plan-choice]').value;
    if (!validContractDate(date)) return toast('Chọn ngày dự kiến ký hợp lệ.','err');
    if (!confirm('Xác nhận ngày dự kiến ký '+dmy(date)+' cho '+k.contractNo+' và tính lại lịch thu? Thao tác này không xác nhận đã ký.')) return;
    action(e.currentTarget,'Đang xác nhận…',async()=>{
      const result=await api('/contracts/'+encodeURIComponent(k.id),'PUT',{
        revision:k.revision,confirmPlannedDate:true,plannedSigningDate:date,returnDetail:true
      });
      disposeFormat?.();dlg.close();dlg.remove();toast('Đã xác nhận ngày dự kiến ký.');onSaved?.(result.detail);
    });
  });
  $d('[data-issued]')?.addEventListener('click',e=>{
    if(templateMode || templateDirty || dirty || !previewReady || choices.size)return toast('Cần lưu hồ sơ và đối chiếu nguồn trước khi khóa.','err');
    if(!confirm('Xác nhận bộ hồ sơ đã phát hành? Sau khi khóa sẽ không đổi nội dung hoặc phiên bản mẫu được nữa.'))return;
    action(e.currentTarget,'Đang khóa…',async()=>{
      await api('/contracts/'+encodeURIComponent(k.id),'PUT',{revision:k.revision,markPackageIssued:true});
      disposeFormat?.();dlg.close();dlg.remove();toast('Đã khóa hồ sơ phát hành.');onSaved?.();
    });
  });
  $d('[data-update-collection]')?.addEventListener('click',e=>action(e.currentTarget,'Đang lưu…',async()=>{
    const rate=$d('[data-rate]'), days=$d('[data-days]');
    if (!rate.reportValidity() || !days.reportValidity()) return;
    const depositRate=rate.valueAsNumber, paymentDays=days.valueAsNumber;
    if (depositRate===k.depositRate && paymentDays===k.paymentDays) return;
    const saved=await api('/contracts/'+encodeURIComponent(k.id),'PUT',{revision:k.revision,depositRate,paymentDays,returnDetail:true});
    const updated=saved.detail?.contract;
    if (!updated || updated.id!==k.id) throw Error('Mở lại hồ sơ để kiểm tra lịch thu.');
    Object.assign(k,updated);
    toast('Đã cập nhật lịch thu. Hồ sơ đã ký giữ nguyên.');
    onSaved?.();
  }));
  function recordParagraph(p){
    const index=Number(p.dataset.wordIndex),info=p._wordInfo;if(!(templateMode?inlineMaster():canEdit)||!info)return;
    const runs=paragraphRuns(p),text=runs.map(r=>r.text).join('');
    const format={};for(const key of ['align','list','lineSpacing','indent'])if(p.dataset[key]!==undefined)format[key]=['lineSpacing','indent'].includes(key)?Number(p.dataset[key]):p.dataset[key];
    const changed=[...(templateMode?master.edits:edits[current]).filter(e=>e.index!==index),{index,hash:info.hash,text,runs,...format}].sort((a,b)=>a.index-b.index);
    if(templateMode)master.edits=changed;else edits[current]=changed;
    p.classList.add('edited');markDirty();
  }
  async function render() {
    if(busy)return;const seq = ++renderSeq;previewReady=false;disposeFormat?.();disposeFormat=null;lockUi(true);status('Đang dựng bản xem từ file Word…');$d('[data-template]').textContent=templateMode?'Quay lại hồ sơ':'Mẫu '+docLabel()+' gốc';$d('[data-current]').textContent=templateMode?'Mẫu '+docLabel()+' · '+(k.legalEntity==='VG'?'Vigifts':'Bách Ngân')+' · Áp dụng cho HĐKT tạo mới':'Đang xem: '+DOCS.find(([type])=>type===current)[1];
    const empty=$d('.cd-frame').contentDocument;empty.open();empty.write('<!doctype html><html><body></body></html>');empty.close();
    try {
      await Promise.all([loadBuilder(), loadPreview(), ensureQuoteRows(), templateMode ? null : contractSources()]);
      const type=current,{base,edits:normalized,locked}=await prepareDoc(type),prepared=await globalThis.ContractWordEdit.prepare(base,normalized);
      if (seq !== renderSeq) return;
      if(templateMode)master.edits=normalized;else edits[type]=normalized;
      const frame = $d('.cd-frame'), doc = frame.contentDocument;
      doc.open(); doc.write('<!doctype html><html lang="vi"><head><meta charset="utf-8"><style>body{margin:0;background:#edf0f5}.docx-wrapper{padding:16px!important}[data-word-index]{outline:1px dashed transparent;outline-offset:3px;cursor:text}[data-word-index]:hover{outline-color:#9db8e0}[data-word-index]:focus{outline-color:#2459a9;background:#f3f7fd}[data-word-index].edited{background:#fff8e6}body{counter-reset:bn-editor}[data-list="none"]::before{content:none!important}.cd-list-bullet::before{content:"• "!important;white-space:pre}.cd-list-decimal{counter-increment:bn-editor}.cd-list-decimal::before{content:counter(bn-editor) ". "!important;white-space:pre}@media print{[data-word-index].edited,[data-word-index]:focus{background:transparent!important;outline:none!important}@page{size:A4;margin:0}body{background:#fff}.docx-wrapper{padding:0!important;background:#fff!important;zoom:1!important}section.docx{box-shadow:none!important;margin:0!important;break-after:page}section.docx:last-child{break-after:auto}}</style></head><body><main></main></body></html>'); doc.close();
      const preview=await (templateMode?globalThis.ContractDocument.formatProductTable(prepared.preview,[]):globalThis.ContractDocument.finishDocument(prepared.preview,{quote:quote(),details:currentDetails(),documentType:type,edits:normalized}));
      if(seq!==renderSeq)return;
      await globalThis.docx.renderAsync(preview, doc.querySelector('main'), undefined, { inWrapper: true, hideWrapperOnPrint: true, breakPages: true, ignoreLastRenderedPageBreak: false, renderAltChunks: false, useBase64URL: true });
      if (seq !== renderSeq) return;
      const wrapper = doc.querySelector('.docx-wrapper'); if (wrapper) wrapper.style.zoom = String(Math.min(1, Math.max(0.35, (frame.clientWidth - 32) / 794)));
      for (const info of prepared.paragraphs) {
        const p = doc.getElementById('bnword_' + info.index)?.closest('p'); if (!p) continue;
        if(templateMode&&locked.includes(info.index))p.title='Phần tự điền từ dữ liệu HĐKT; chỉnh tại thông tin hồ sơ.';
        if (!(templateMode?inlineMaster():canEdit) || locked.includes(info.index)) continue;
        p.contentEditable = 'true'; p.dataset.wordIndex = String(info.index);p._wordInfo=info;
        const saved=(templateMode?master.edits:edits[type]).find(e=>e.index===info.index);for(const key of ['align','list','lineSpacing','indent'])if(saved?.[key]!==undefined)p.dataset[key]=String(saved[key]);
        p.classList.toggle('cd-list-bullet',saved?.list==='bullet');p.classList.toggle('cd-list-decimal',saved?.list==='decimal');
        if ((templateMode?master.edits:edits[current]).some(e => e.index === info.index)) p.classList.add('edited');
        const record = () => recordParagraph(p);
        p.addEventListener('input', record);
        // Xoá hết chữ của một dòng (không nằm trong ô bảng) = xoá hẳn dòng đó: ẩn ngay, file Word bỏ đoạn này (ContractWordEdit).
        const dropIfEmpty = () => { if (p.innerText.trim() || p.closest('td')) return false; p.textContent = ''; record(); p.style.display = 'none'; return true; };
        p.addEventListener('keydown', e => {
          if ((e.key === 'Backspace' || e.key === 'Delete') && !p.innerText.trim() && dropIfEmpty()) e.preventDefault();
          // Mỗi đoạn Word là một dòng: Enter không tạo dòng mới (tránh dòng trắng trong file tải về) mà chuyển sang đoạn kế tiếp.
          if (e.key === 'Enter') { e.preventDefault(); const all = [...doc.querySelectorAll('[data-word-index]')].filter(x => x.style.display !== 'none'); all[all.indexOf(p) + 1]?.focus(); }
        });
        p.addEventListener('blur', () => { if (p.classList.contains('edited')) dropIfEmpty(); });
        if (!p.innerText.trim() && p.classList.contains('edited') && !p.closest('td')) p.style.display = 'none';
      }
      previewReady=true;
      if(templateMode?inlineMaster():canEdit){$d('[data-format]').hidden=!formatExpanded;disposeFormat=initContractFormatting({host:$d('[data-format]'),doc,record:recordParagraph,onError:m=>toast(m,'err')});}
      status('');
    } catch (e) { if (seq === renderSeq) { status(e.message);
      const canChoose = (canEdit || signing) && e.noteConflict;
      if (canChoose) showNoteConflict(e.noteConflict);
      previewHelp(e.noteConflict && !canChoose ? 'Cần người có quyền chỉnh sửa đối chiếu ghi chú sản phẩm trước khi xem.' : e.message,canChoose); } }finally{if(seq===renderSeq)lockUi(false);}
  }
  dlg.querySelectorAll('[data-doc]').forEach(b => b.addEventListener('click', () => {
    if(busy)return;current = b.dataset.doc; dlg.querySelectorAll('[data-doc]').forEach(x => x.setAttribute('aria-selected', String(x === b))); render();
  }));
  $d('[data-format-toggle]').addEventListener('click', () => {
    if (!(templateMode?inlineMaster():canEdit) || busy) return;
    formatExpanded = !formatExpanded;
    $d('[data-format]').hidden = !formatExpanded;
    $d('[data-format-toggle]').setAttribute('aria-expanded', String(formatExpanded));
  });
  function masterControls(){
    $d('[data-source-upload]').hidden=!templateMode||!canManageTemplates;
    $d('[data-save]').hidden=templateMode?!(inlineMaster()||pendingSource):!canEdit;
    $d('[data-format-toggle]').hidden=templateMode?!inlineMaster():!canEdit;
    $d('[data-rebuild]').hidden=templateMode?!(inlineMaster()||pendingSource):!canEdit;
    $d('[data-rebuild]').textContent=pendingSource?'Bỏ file vừa chọn':'Đặt lại theo mẫu';
  }
  $d('[data-template]').addEventListener('click',async()=>{
    if(busy||!canManageTemplates)return;
    if(templateMode&&templateDirty){if(!confirm('Bỏ thay đổi mẫu chưa lưu?'))return;masters.delete(current);master=null;pendingSource=null;templateDirty=false;sourceUncertain=false;}
    if(!templateMode){let opened=false;await action($d('[data-template]'),'Đang mở mẫu…',async()=>{master=masters.get(current)||await loadMaster();masters.set(current,master);opened=true;});if(!opened)return;}
    templateMode=!templateMode;
    $d('[data-template]').textContent=templateMode?'Quay lại hồ sơ':'Mẫu '+docLabel()+' gốc';
    for(const selector of ['.cd-form','.cd-tabs','[data-zip]'])$d(selector).hidden=templateMode;
    $d('.cd-body').classList.toggle('cd-template-mode',templateMode);masterControls();
    $d('[data-save]').textContent=templateMode?'Lưu mẫu chung':'Lưu chỉnh sửa';
    $d('[data-dirty]').textContent=(templateMode?templateDirty:dirty)?'Có thay đổi chưa lưu':'';
    formatExpanded=false;$d('[data-format-toggle]').setAttribute('aria-expanded','false');await render();
  });
  $d('[data-source-download]').addEventListener('click',e=>action(e.currentTarget,'Đang tải mẫu…',async()=>{
    const m=templateMode?master:await loadMaster(),templates=await templatesFor(quote(),null,m.source?{[current]:m.source}:{});
    saveBlob(pendingSource?.bytes||templates.find(t=>t.file===current).templateBytes,'Mau_'+current+'_'+sourceBrand+'.docx','application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  }));
  $d('[data-source-upload]').addEventListener('click',()=>{if(busy)return;if(sourceUncertain){toast('Chưa rõ kết quả lưu. Bấm Lưu mẫu chung để kiểm tra lại cùng file trước.','err');return;}$d('[data-source-file]').click();});
  $d('[data-source-file]').addEventListener('change',async e=>{
    const file=e.target.files?.[0];e.target.value='';if(!file||busy||!templateMode||!canManageTemplates||sourceUncertain)return;
    await action($d('[data-source-upload]'),'Đang kiểm tra file…',async()=>{
      if(!/\.docx$/i.test(file.name)||file.name.length>160||file.size>MAX_TEMPLATE_BYTES)throw Error('Chọn file .docx tối đa 3 MB, tên tối đa 160 ký tự.');
      const bytes=new Uint8Array(await file.arrayBuffer());const {validateTemplateSource}=await import('./contract-source-file.js');validateTemplateSource(bytes,master.requiredFields,master.requiresGoodsTable);
      const sourceHash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join('');
      pendingSource={bytes,fileName:file.name,sourceHash,clientKey:crypto.randomUUID(),beforeDirty:pendingSource?.beforeDirty??templateDirty};templateDirty=true;$d('[data-dirty]').textContent='Đang xem file '+file.name+' · Bấm Lưu mẫu chung để áp dụng cho hồ sơ tạo mới.';masterControls();
    });await render();
  });
  $d('[data-refresh]').addEventListener('click', render);
  $d('[data-rebuild]').addEventListener('click', () => { if (templateMode) { if(pendingSource){if(confirm('Bỏ file vừa chọn? Mẫu đã lưu vẫn giữ nguyên.')){templateDirty=pendingSource.beforeDirty;pendingSource=null;masterControls();$d('[data-dirty]').textContent=templateDirty?'Có thay đổi chưa lưu':'';render();}return;}if(confirm('Đặt lại mẫu chung về file gốc? Thay đổi chỉ có hiệu lực sau khi lưu mẫu.')){master.edits=[];markDirty();render();}return; } if (!edits[current].length || confirm('Đặt lại hồ sơ đang xem theo mẫu? Các thay đổi chữ và định dạng trong tab này sẽ bị bỏ. Hai hồ sơ còn lại được giữ nguyên.')) { edits[current] = []; markDirty(); render(); } });
  $d('[data-print]').addEventListener('click', () => $d('.cd-frame').contentWindow.print());
  $d('[data-save]').addEventListener('click', e => {
    if(templateMode){
      if(!canManageTemplates)return;
      return action(e.currentTarget,'Đang lưu mẫu…',async()=>{
        if(pendingSource){
          let binary='';for(let i=0;i<pendingSource.bytes.length;i+=8192)binary+=String.fromCharCode(...pendingSource.bytes.subarray(i,i+8192));
          try{await api('/contract-template-sources/'+sourceBrand+'/'+current,'POST',{revision:master.revision,clientKey:pendingSource.clientKey,fileName:pendingSource.fileName,base64:btoa(binary)});}catch(error){sourceUncertain=!error.status||error.status>=500;throw error;}
          sourceUncertain=true;master=await loadMaster();sourceUncertain=false;masters.set(current,master);pendingSource=null;
        }else{
          await buildDoc(current);
          const saved=await api('/contract-templates/'+master.brand,'PUT',{revision:master.legacy.revision,sourceHash:master.legacy.sourceHash,edits:master.edits});master.legacy={...master.legacy,...saved};
        }
        templateDirty=false;$d('[data-dirty]').textContent='Đã lưu mẫu '+docLabel()+' cho hồ sơ tạo mới';toast('Đã lưu mẫu chung. Hồ sơ đã tạo vẫn giữ mẫu cũ.');masterControls();
      });
    }
    if (!canEdit) return;
    return action(e.currentTarget,'Đang lưu chỉnh sửa…',async()=>{
      const selectedDetails = currentDetails(true);
      if(conflict) delete selectedDetails.signedDate;
      if(Number(k.data?.details?.documentQualityVersion)!==1&&selectedDetails.documentQualityVersion===1){
        // Validate all three outputs without saving or discarding any draft edits.
        await loadBuilder();quoteRowsPromise=null;await ensureQuoteRows();
        const q=quote();
        await globalThis.ContractDocument.buildPack({quote:q,contractNumber:k.contractNo,details:selectedDetails,templateFiles:await templatesFor(q,k.data?.templateSnapshot,await contractSources())});
      }
      const changingVersion=Number(k.data?.details?.documentQualityVersion||0)!==selectedDetails.documentQualityVersion;
      if(changingVersion && !confirm('Xác nhận bộ hồ sơ này chưa phát hành và chưa ký để đổi phiên bản mẫu?'))return;
      const saved = await api('/contracts/' + encodeURIComponent(k.id), 'PUT', {
        revision: k.revision, syncQuoteTerms: !!detail.order.quoteId, quoteRevision: k.quoteRevision,
        deliveryTime: selectedDetails.deliveryTime, ...(changingVersion?{confirmUnissued:true}:{}),
        ...(!conflict && selectedDetails.signedDate!==initialDate?{plannedSigningDate:selectedDetails.signedDate}:{}),
        ...(selectedDetails.paymentMethod!==initialPaymentMethod?{paymentMethod:selectedDetails.paymentMethod}:{}), ...(selectedDetails.deliveryAddress!==initialAddress?{deliveryAddress:selectedDetails.deliveryAddress}:{}),
        // Do not convert a quotation's free-text deadline to zero days when editing another field.
        ...(!conflict && canEditFinancial && selectedDetails.depositRate !== k.depositRate ? { depositRate: selectedDetails.depositRate } : {}),
        ...(!conflict && canEditFinancial && selectedDetails.paymentDays !== k.paymentDays ? { paymentDays: selectedDetails.paymentDays } : {}),
        details: { ...(k.data || {}), details: selectedDetails, edits, printingClause:clauseState },
      });
      if(!conflict && selectedDetails.signedDate!==initialDate){
        k.calendarDate=selectedDetails.signedDate;
        k.data={...k.data,plannedSigningDate:selectedDetails.signedDate};
      }
      if(selectedDetails.deliveryAddress!==initialAddress)k.deliveryAddress=selectedDetails.deliveryAddress;
      if(selectedDetails.paymentMethod!==initialPaymentMethod)k.paymentMethod=selectedDetails.paymentMethod;
      initialPaymentMethod=selectedDetails.paymentMethod;initialDate=selectedDetails.signedDate;initialAddress=selectedDetails.deliveryAddress;
      k.revision += 1;
      if (saved.quoteRevision != null) k.quoteRevision = saved.quoteRevision;
      if(conflict) selectedDetails.signedDate=k.data.details.signedDate;
      k.data = { ...(k.data || {}), details: selectedDetails, edits };
      k.depositRate = selectedDetails.depositRate; k.paymentDays = selectedDetails.paymentDays;
      dirty = false; $d('[data-dirty]').textContent = 'Đã lưu'; toast('Đã lưu hồ sơ HĐKT.'); onSaved?.();
    });
  });
  const wordName = type => `${type}_${String(k.contractNo).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[^a-zA-Z0-9]+/g, '-')}.docx`;
  $d('[data-one]').addEventListener('click', e => action(e.currentTarget,'Đang tạo Word (.docx)…',async()=>{
    await loadBuilder();saveBlob(await buildDoc(current),templateMode?'Mau_'+current+'_'+master.brand+'.docx':wordName(current),'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  }));
  $d('[data-zip]').addEventListener('click', e => action(e.currentTarget,'Đang tạo bộ 3 file Word…',async()=>{
    const selectedDetails=currentDetails();await Promise.all([loadBuilder(),ensureQuoteRows()]);const q=quote();
    const pack=await globalThis.ContractDocument.buildPack({quote:q,contractNumber:k.contractNo,details:selectedDetails,templateFiles:await templatesFor(q,k.data?.templateSnapshot,await contractSources())});
    saveBlob(pack.bytes,`${pack.folder}.zip`,'application/zip');
  }));
  render();
}

function contractRows(api,id) {
  return api('/quotes/'+encodeURIComponent(id)+'?view=contract-lines');
}

// Signing only needs the original row order, descriptions and optimistic revisions.
async function openSigning({detail,api,toast,onSaved}) {
  const k=detail.contract, date=todayIso(), choices=new Map(), resolved=new Map();
  const dlg=document.createElement('dialog');
  dlg.className='modal contract-sign';
  dlg.innerHTML=`<div class="modal-head"><h2>Đánh dấu đã ký</h2><button type="button" class="icon-btn" data-x aria-label="Đóng">×</button></div>
    <div class="modal-body"><strong>${esc(k.contractNo)}</strong><p>${esc(detail.order.customerName)} · Ngày ký ${dmy(date)}</p>
    <div data-notes></div><p role="status">Đang đối chiếu báo giá…</p><div data-summary></div></div>
    <div class="modal-foot"><button class="btn secondary" data-x>Hủy</button><button class="btn primary" data-confirm-sign disabled>Xác nhận đã ký</button></div>`;
  const find=q=>dlg.querySelector(q), sign=find('[data-confirm-sign]'), status=find('[role=status]');
  let saving=false;
  dlg.oncancel=e=>{if(saving)e.preventDefault();};
  dlg.onclose=()=>dlg.remove();
  for(const b of dlg.querySelectorAll('[data-x]')) b.onclick=()=>{if(!saving)dlg.close();};
  document.body.append(dlg);dlg.showModal();
  try {
    const result=await contractRows(api,detail.order.quoteId);
    if(!dlg.open)return;
    if(!Number.isSafeInteger(result.revision)||result.revision!==k.quoteRevision)throw Error('Báo giá đã thay đổi. Tải lại HĐKT trước khi ký.');
    const rows=result.data.rows;
    function check(){
      sign.disabled=true;resolved.clear();
      const summary=find('[data-summary]');summary.replaceChildren();
      try {
        const q=legacyQuote(detail,rows,{},null,choices,true,resolved);
        for(const item of q.items){
          const p=document.createElement('p');
          p.textContent=[item.name+' × '+item.quantity,item.description,item.bundle_contents,item.print_description,item.packaging_description].filter(Boolean).join(' · ');
          summary.append(p);
        }
        status.textContent='Kiểm tra các dòng hàng trước khi xác nhận. Sau khi ký, hồ sơ sẽ bị khóa.';
        sign.disabled=false;
      } catch(e){
        status.textContent=e.message;
        if(!e.noteConflict)return;
        status.textContent='Chọn đúng ghi chú cho từng dòng. Mỗi dòng báo giá chỉ được chọn một lần.';
        const {peers,candidates,notes}=e.noteConflict;
        for(const line of peers){
          const n=detail.lines.indexOf(line);
          if(find('[data-line="'+n+'"]'))continue;
          const label=document.createElement('label'), select=document.createElement('select');
          label.textContent='Dòng '+(n+1)+' · '+line.name+' × '+line.qty+' · '+line.unitPrice+' đ';
          select.dataset.line=n;select.add(new Option('Chọn dòng báo giá…',''));
          candidates.forEach((r,i)=>select.add(new Option(['BG #'+(rows.indexOf(r)+1),r.name,'SL '+r.qty,r.price,...Object.values(notes(r))].filter(Boolean).join(' · '),String(i))));
          select.onchange=()=>{if(select.value==='')choices.delete(line);else choices.set(line,candidates[Number(select.value)]);check();};
          label.append(select);find('[data-notes]').append(label);
        }
      }
    }
    check();
    sign.onclick=async()=>{
      if(saving||sign.disabled)return;
      saving=true;sign.disabled=true;find('[data-notes]').inert=true;
      status.textContent='Đang ghi nhận ngày ký…';
      try {
        const sourceChoices=detail.lines.filter(line=>resolved.has(line)).map(line=>({lineId:line.id,index:rows.indexOf(resolved.get(line))}));
        const saved=await api('/contracts/'+encodeURIComponent(k.id),'PUT',{status:'signed',signedDate:date,revision:k.revision,quoteRevision:result.revision,sourceChoices,returnDetail:true});
        dlg.close();toast('Đã đánh dấu HĐKT đã ký.');onSaved?.(saved.detail);
      }catch(e){status.textContent=e.message;saving=false;}
    };
  }catch(e){status.textContent=e.message;}
}

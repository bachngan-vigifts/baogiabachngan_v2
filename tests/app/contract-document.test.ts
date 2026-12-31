import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInThisContext } from 'node:vm';

// Bộ dựng HĐKT của giao diện (trial-ui/contract-document.js) chạy thẳng trên mẫu .docx thật.
const ui = join(import.meta.dirname, '../../trial-ui');
runInThisContext(readFileSync(join(ui, 'fflate.min.js'), 'utf8'));
runInThisContext(readFileSync(process.env.CONTRACT_DOCUMENT_SOURCE||join(ui, 'contract-document.js'), 'utf8'));
const g = globalThis as unknown as { fflate: { unzipSync(b: Uint8Array): Record<string, Uint8Array>; strFromU8(b: Uint8Array): string }; ContractDocument: { build(o: unknown): Promise<Uint8Array> } };

async function signature(set: 'bach-ngan' | 'vigifts', file: 'hdkt' | 'bien-ban', documentType: string) {
  const out = await g.ContractDocument.build({
    quote: { quote_type: set === 'vigifts' ? 'VIGIFTS' : 'B2B', quote_date: '2026-10-07', items: [], customer: { name: 'Công ty thử' } },
    contractNumber: 'X', templateBytes: readFileSync(join(ui, `mau-hop-dong-${set}-${file}.docx`)), documentType,
    details: { representativeName: 'Nguyễn Văn Ánh', depositRate: 30, paymentDays: 7 },
  });
  const xml = g.fflate.strFromU8(g.fflate.unzipSync(out)['word/document.xml']!);
  const table = (xml.match(/<w:tbl>(?:(?!<w:tbl>)[\s\S])*?<\/w:tbl>/g) ?? []).find(t => /ĐẠI DIỆN BÊN (A|NHẬN)/.test(t));
  assert.ok(table, `${set}-${file}: có khối chữ ký`);
  const text = (table.match(/<w:t\b[^>]*>[^<]*<\/w:t>/g) ?? []).map(t => t.replace(/<[^>]+>/g, '')).join('|');
  return { table, text };
}

test('HĐKT / biên bản: tên đại diện bên A in hoa ở khối chữ ký; bảng chữ ký 2 cột bằng nhau, căn giữa, không trôi', async () => {
  for (const [set, file, type] of [['bach-ngan', 'hdkt', 'HDKT'], ['bach-ngan', 'bien-ban', 'BBNT'], ['vigifts', 'hdkt', 'HDKT'], ['vigifts', 'bien-ban', 'BBNT']] as const) {
    const { table, text } = await signature(set, file, type);
    assert.match(text, /NGUYỄN VĂN ÁNH/, `${set}-${file}: ${text}`);
    assert.doesNotMatch(table, /<w:tblpPr/, `${set}-${file}: bảng không trôi`);
    assert.match(table, /<w:tblPr>[\s\S]*<w:jc w:val="center"\/>[\s\S]*<\/w:tblPr>/);
    const cols = [...table.matchAll(/<w:gridCol w:w="(\d+)"\/>/g)].map(m => m[1]);
    assert.equal(new Set(cols).size, 1, `${set}-${file}: cột bằng nhau ${cols}`);
  }
});

test('đề nghị tạm ứng Vigifts: khối ký bên B không trôi, nằm bên phải (như cột bên B của HĐKT); biên bản Vigifts: ô "Đóng gói" không có dòng trống phía trên', async () => {
  const build = (file: string, documentType: string) => g.ContractDocument.build({
    quote: { quote_type: 'VIGIFTS', quote_date: '2026-10-07', customer: { name: 'Công ty thử' }, items: [{ name: 'Ấm đun', quantity: 250, unit: 'Bộ', price_after_discount: 307593, line_total: 76898250, tax_percent: 8, packaging_description: 'theo tiêu chuẩn nhà sản xuất' }] },
    contractNumber: 'X', templateBytes: readFileSync(join(ui, `mau-hop-dong-vigifts-${file}.docx`)), documentType, details: { representativeName: 'Nguyễn Văn Ánh', depositRate: 30, paymentDays: 7 },
  }).then(out => g.fflate.strFromU8(g.fflate.unzipSync(out)['word/document.xml']!));
  const tu = await build('tam-ung', 'TAM_UNG');
  const sign = (tu.match(/<w:tbl>(?:(?!<w:tbl>)[\s\S])*?<\/w:tbl>/g) ?? []).find(t => /ĐẠI DIỆN BÊN B/.test(t))!;
  assert.doesNotMatch(sign, /<w:tblpPr/); assert.match(sign, /<w:tblPr>[\s\S]*<w:jc w:val="right"\/>[\s\S]*<\/w:tblPr>/);
  const bb = await build('bien-ban', 'BBNT');
  const cell = (bb.match(/<w:tc>(?:(?!<w:tc>)[\s\S])*?<\/w:tc>/g) ?? []).find(c => c.includes('theo tiêu chuẩn nhà sản xuất') && !c.includes('Ấm đun'))!;
  assert.ok(cell, 'có ô đóng gói');
  assert.equal(cell.match(/<w:p\b/g)!.length, 1, 'chỉ còn một đoạn (không có dòng trống phía trên)');
});


test('HĐKT và biên bản hiển thị đơn giá 2 số lẻ, không làm tròn, giữ nguyên tổng tiền', async () => {
  for (const [file, documentType] of [['hdkt', 'HDKT'], ['bien-ban', 'BBNT']]) {
    const bytes = await g.ContractDocument.build({
      quote: { quote_type: 'VIGIFTS', quote_date: '2026-10-19', customer: { name: 'Khách thử' }, subtotal: 28143680, vat_amount: 2251495, total: 30395175,
        items: [{ name: 'Bình', quantity: 110, price_after_discount: 255851.64, line_total: 28143680.4, tax_percent: 8 }] },
      contractNumber: 'TEST', templateBytes: readFileSync(join(ui, `mau-hop-dong-vigifts-${file}.docx`)), documentType,
      details: { documentQualityVersion:1, depositRate: 30, paymentDays: 5 },
    });
    const xml = g.fflate.strFromU8(g.fflate.unzipSync(bytes)['word/document.xml']!);
    assert.match(xml, /255\.851,64/);
    assert.doesNotMatch(xml, /255\.852(?!,)/);
    if(documentType==='HDKT')assert.match(xml, /28\.143\.680/);
  }
});

test('both HĐKT templates use the form signing date and section 5.2 delivery address, including XML-sensitive text', async () => {
  for (const set of ['bach-ngan', 'vigifts']) {
    const out = await g.ContractDocument.build({
      quote: { quote_type: set === 'vigifts' ? 'VIGIFTS' : 'B2B', quote_date: '2026-10-05', items: [], customer: {} },
      contractNumber: 'TEST', templateBytes: readFileSync(join(ui, `mau-hop-dong-${set}-hdkt.docx`)),
      details: { signedDate: '2026-10-20', deliveryAddress: 'Kho <A> & B', depositRate: 30, paymentDays: 7 },
    });
    const xml = g.fflate.strFromU8(g.fflate.unzipSync(out)['word/document.xml']!);
    const paragraphs = (xml.match(/<w:p\b[\s\S]*?<\/w:p>/g) || []).map(p => [...p.matchAll(/<w:t\b[^>]*>([^<]*)<\/w:t>/g)].map(m => m[1]).join(''));
    assert.equal(paragraphs.find(p => /^Hôm nay/.test(p)), 'Hôm nay, ngày 20 tháng 10 năm 2026, chúng tôi gồm:');
    assert.equal(paragraphs.find(p => /^5\.2\s*Địa điểm giao hàng/.test(p)), '5.2   Địa điểm giao hàng: Kho &lt;A&gt; &amp; B');
    assert.doesNotMatch(xml, /bắt buộc sửa lại/);
  }
});

test('Điều 2.1 uses the requested printing/nonprinting terms for both legal entities without changing section 2.2 or amounts',async()=>{
 for(const set of ['bach-ngan','vigifts'])for(const printing of [true,false]){
  const options={quote:{quote_type:set==='vigifts'?'VIGIFTS':'B2B',printing_enabled:printing,quote_date:'2026-11-18',subtotal:1000000,vat_amount:80000,total:1080000,items:[{name:'Sản phẩm thử',quantity:10,price_after_discount:100000,line_total:1000000,tax_percent:8}],customer:{name:'Khách thử'}},contractNumber:'TEST-CLAUSE',templateBytes:readFileSync(join(ui,`mau-hop-dong-${set}-hdkt.docx`)),details:{depositRate:30,paymentDays:7}};
  const out=await g.ContractDocument.build(options),source=g.fflate.strFromU8(g.fflate.unzipSync(out)['word/document.xml']!);
  const paragraphs=[...source.matchAll(/<w:p\b[\s\S]*?<\/w:p>/g)].map(p=>[...p[0].matchAll(/<w:t\b[^>]*>([^<]*)<\/w:t>/g)].map(t=>t[1]).join(''));
  const start=paragraphs.findIndex(p=>/^2\.1/.test(p)),end=paragraphs.findIndex((p,i)=>i>start&&/^\s*2\.2/.test(p)),clause=paragraphs.slice(start,end).join('\n');
  assert.equal(end-start,printing?4:2);assert.match(clause,/Chất lượng hàng hóa theo tiêu chuẩn NSX/);
  if(printing){assert.match(clause,/2\.1 Kiểu dáng và chất lượng sản phẩm/);assert.match(clause,/80% trở lên/);assert.match(clause,/2-3mm/);assert.match(clause,/chi phí phát sinh/);}else{assert.match(clause,/2\.1 Quy cách sản phẩm/);assert.doesNotMatch(clause,/logo|80%|chi phí phát sinh|may mặc/);}
  assert.match(paragraphs[end]!,/nhà cung cấp/);assert.match(source,/1\.080\.000/);assert.match(source,/ĐIỀU III/);
 }
});


test('contract printing uses confirmed order facts first and quote printing rules for legacy records',async()=>{
 const {contractPrinting}=await import(new URL('../../trial-ui/contract-ui.js',import.meta.url).href);
 const detail={order:{quoteType:'B2B'}},paid=[{name:'SP',qty:1,printFee:100}],none=[{name:'SP',qty:1,printDescription:'Không in',printFee:0}];
 assert.equal(contractPrinting({...detail,submissionReview:{printing:false}},paid),false);
 assert.equal(contractPrinting({...detail,submissionReview:{printing:true}},none),true);
 assert.equal(contractPrinting(detail,paid),true);assert.equal(contractPrinting(detail,none),false);
 assert.equal(contractPrinting({order:{quoteType:'HRC'}},[{qty:1,printFee:0,printDescription:'In logo theo mẫu'}]),true);
 assert.equal(contractPrinting(detail,[{qty:0,printFee:100}]),false);
});


import {customerProvince} from '../../src/modules/customers/domain/province.ts';
test('địa danh biên bản lấy tỉnh giao hàng: Đồng Tháp, tên cũ, tên đường và địa chỉ không rõ',async()=>{
 for(const [address,expected] of [['Ấp Đông Hòa, Xã Kim Sơn, Đồng Tháp','Đồng Tháp'],['Phường 1, tỉnh Tiền Giang','Đồng Tháp'],['12 đường Đồng Tháp, Phường 1',''],['Theo thỏa thuận.',''],['Hà Nội, Cần Thơ','']] as const){
  const province=customerProvince(address)?.name||'';assert.equal(province,expected);
  for(const quote_type of ['B2B','VIGIFTS']){
   const out=await g.ContractDocument.build({quote:{quote_type,quote_date:'2026-11-24',customer:{name:'Khách'},items:[]},contractNumber:'TEST',documentType:'BBNT',templateBytes:readFileSync(join(ui,'mau-bien-ban-ban-giao-nghiem-thu.docx')),details:{deliveryAddress:address,deliveryProvince:province,depositRate:30,paymentDays:5}});
   const source=g.fflate.strFromU8(g.fflate.unzipSync(out)['word/document.xml']!);
   const p=[...source.matchAll(/<w:p\b[\s\S]*?<\/w:p>/g)].map(p=>[...p[0].matchAll(/<w:t\b[^>]*>([^<]*)<\/w:t>/g)].map(t=>t[1]).join('')).find(p=>/ngày\s*\.{2,}\s*tháng/.test(p));assert.ok(p);
   if(expected)assert.ok(p!.startsWith(expected+', ngày'),p);else assert.ok(!p!.includes('Đồng Tháp'),p);
  }
 }
});

test('VG draft: require explicit choices for repeated SKU even with unique quantities and render notes in Word', async () => {
  const {legacyQuote} = await import(new URL('../../trial-ui/contract-ui.js', import.meta.url).href);
  const rows = [1,2].map(qty => ({sku:'LHC4274NVY', name:'Bình giữ nhiệt', unit:'Cái', qty, price:qty*100, printDescription:'Logo số '+qty}));
  const lines = rows.map(({sku,name,unit,qty}) => ({sku,name:name.normalize('NFD').replace(' ','  '),unit,qty:String(qty),unitPrice:(3-qty)*100,amount:(3-qty)*100*qty,taxRate:8})).reverse();
  const detail = {contract:{legalEntity:'VG',status:'draft',canEdit:true},order:{customerName:'Khách thử',subtotal:400,tax:32,total:432},lines};
  assert.throws(()=>legacyQuote({...detail,contract:{...detail.contract,status:'signed'}},rows,{}),/Cần đối chiếu/);
  assert.throws(()=>legacyQuote(detail,rows,{}),/Cần đối chiếu/);
  const duplicate = new Map(lines.map(line=>[line,rows[0]] as const));
  assert.throws(()=>legacyQuote(detail,rows,{},undefined,duplicate),/Cần đối chiếu/);
  const choices = new Map(lines.map((line,i)=>[line,rows[i]] as const));
  const quote = legacyQuote(detail,rows,{},undefined,choices);
  assert.throws(()=>legacyQuote(detail,structuredClone(rows),{},undefined,choices),/Cần đối chiếu/);
  assert.throws(()=>legacyQuote({...detail,contract:{...detail.contract,canEdit:false}},rows,{},undefined,choices),/Cần đối chiếu/);
  const renamed = {...lines[0],name:'Bình tên khác'};
  assert.throws(()=>legacyQuote({...detail,lines:[renamed]},[rows[0]],{}),/Cần đối chiếu/);
  assert.equal(legacyQuote({...detail,lines:[renamed]},[rows[0]],{},undefined,new Map([[renamed,rows[0]]])).items[0].print_description,'Logo số 1');
  assert.deepEqual(quote.items.map((i:{print_description:string})=>i.print_description),['Logo số 1','Logo số 2']);
  const options = {quote,contractNumber:'TEST',details:{depositRate:30,paymentDays:5},
    templateBytes:readFileSync(join(ui,'mau-hop-dong-vigifts-hdkt.docx'))};
  await assert.rejects(g.ContractDocument.build(options),/ngày dự kiến ký/);
  const bytes = await g.ContractDocument.build({...options,details:{...options.details,signedDate:'2028-02-29'}});
  const xml = g.fflate.strFromU8(g.fflate.unzipSync(bytes)['word/document.xml']!);
  assert.match(xml,/Logo số 1[\s\S]*Logo số 2/);
  for (const changed of [[lines[0]], [lines[0],lines[0]], [lines[0],{...lines[1],qty:'3'}]]) {
    assert.throws(()=>legacyQuote({...detail,lines:changed},rows,{}),/Cần đối chiếu/);
  }
});

test('HĐKT keeps two half-đồng rows without inflating the displayed subtotal', async () => {
  const bytes = await g.ContractDocument.build({
    quote: {quote_type:'VIGIFTS', quote_date:'2026-12-31', customer:{name:'Khách thử'},
      subtotal:75775065, vat_amount:7577507, total:83352572,
      items:['Đỏ','Trắng'].map(name=>({name,quantity:150,unit:'cái',price_after_discount:252583.55,line_total:37887532.5,tax_percent:10}))},
    contractNumber:'TEST',templateBytes:readFileSync(join(ui,'mau-hop-dong-vigifts-hdkt.docx')),documentType:'HDKT',
    details:{documentQualityVersion:1,depositRate:50,paymentDays:10}
  });
  const xml=g.fflate.strFromU8(g.fflate.unzipSync(bytes)['word/document.xml']!);
  assert.equal(xml.match(/37\.887\.532,50/g)?.length,2);
  assert.doesNotMatch(xml,/37\.887\.533/);
  assert.match(xml,/75\.775\.065/);
  assert.match(xml,/83\.352\.572/);
});

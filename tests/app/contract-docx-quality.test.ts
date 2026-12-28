import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInThisContext} from 'node:vm';
import {SaxesParser} from 'saxes';
const ui=new URL('../../trial-ui/',import.meta.url);
for(const f of ['fflate.min.js','hrc-pdf.js','contract-document.js'])runInThisContext(readFileSync(new URL(f,ui),'utf8'));
const g=globalThis as any;
const xmlOf=(b:Uint8Array)=>g.fflate.strFromU8(g.fflate.unzipSync(b)['word/document.xml']);
const paragraphs=(s:string)=>[...s.matchAll(/<w:p\b[\s\S]*?<\/w:p>/g)].map(m=>m[0]);
const text=(s:string)=>[...s.matchAll(/<w:t\b[^>]*>([^<]*)<\/w:t>/g)].map(m=>m[1]).join('');
const quote=(brand:string)=>({quote_type:brand==='vigifts'?'VIGIFTS':'B2B',quote_date:'2026-12-01',customer:{name:'CÔNG TY THỬ'},subtotal:2775000,vat_amount:222000,total:2997000,items:[{name:'Bộ thử',unit:'Bộ',quantity:2.5,price_after_discount:1110000,line_total:2775000,tax_percent:8,bundle_contents:'Tô 20 cm 01 Cái',print_description:'Logo A & B',packaging_description:'Hộp giấy'}]});
const details={documentQualityVersion:1,signedDate:'2026-12-09',advanceRequestDate:'2026-12-13',issuePlace:'Cần Thơ',handoverYear:2026,deliveryProvince:'Đồng Tháp',deliveryAddress:'Theo thoả thuận.',depositRate:50};
for(const brand of ['bach-ngan','vigifts'])for(const type of ['HDKT','TAM_UNG','BBNT'])test(`${brand}/${type}: valid Word XML, dates, whitespace, descriptions and VND`,async()=>{
 const file=type==='BBNT'?(brand==='vigifts'?'mau-bien-ban-vigifts-ban-giao-nghiem-thu.docx':'mau-bien-ban-ban-giao-nghiem-thu.docx'):`mau-hop-dong-${brand}-${type==='HDKT'?'hdkt':'tam-ung'}.docx`;
 const output=await g.ContractDocument.build({quote:quote(brand),details,contractNumber:'FIXTURE',documentType:type,templateBytes:readFileSync(new URL(file,ui))});
 const xml=xmlOf(output),t=text(xml);new SaxesParser({xmlns:true}).write(xml).close();
 for(const node of xml.matchAll(/<w:t\b([^>]*)>([^<]*)<\/w:t>/g))if(/^\s|\s$/.test(node[2]!))assert.match(node[1]!,/xml:space="preserve"/);
 if(type==='HDKT'){
  assert.match(t,/91\/2015\/QH13/);assert.match(t,/36\/2005\/QH11/);assert.doesNotMatch(t,/Tòa kinh tế/);
  assert.match(t,/1\.110\.000/);assert.doesNotMatch(t,/1\.110\.000,00/);assert.match(t,/2,5 Bộ/);assert.match(t,/2\.997\.000/);
  const p=paragraphs(xml).find(p=>p.includes('Bộ gồm:'))!;assert.equal((p.match(/<w:br/g)||[]).length,2);
 }else if(type==='TAM_UNG'){
  assert.match(t,/giữa CÔNG TY THỬ/);assert.doesNotMatch(t,/hợp đồng số này/);
  const date=paragraphs(xml).find(p=>text(p)==='Cần Thơ, ngày 13 tháng 12 năm 2026');assert.ok(date);assert.match(date,/<w:jc w:val="right"/);
 }else{
  assert.match(t,/giao cho Bên A theo thỏa thuận trong hợp đồng\./);assert.doesNotMatch(t,/02 bản bản|tại Theo/);assert.match(t,/Đồng Tháp, ngày .... tháng .... năm 2026/);
 }
});
test('handover uses the reviewed delivery address and XML-escapes it, not customer billing address',async()=>{
 const options={quote:{...quote('vigifts'),delivery_address:'Kho <A> & B, Cần Thơ',customer:{address:'Địa chỉ hóa đơn khác'}},details,documentType:'BBNT',contractNumber:'TEST',templateBytes:readFileSync(new URL('mau-bien-ban-ban-giao-nghiem-thu.docx',ui))};
 const xml=xmlOf(await g.ContractDocument.build(options));new SaxesParser({xmlns:true}).write(xml).close();assert.match(text(xml),/giao cho Bên A tại Kho &lt;A&gt; &amp; B, Cần Thơ\./);
});
test('output corrections respect explicitly edited clauses and keep canonical bytes unchanged',async()=>{
 const options={quote:quote('bach-ngan'),details,contractNumber:'TEST',templateBytes:readFileSync(new URL('mau-hop-dong-bach-ngan-hdkt.docx',ui))};
 const {base}=await g.ContractDocument.prepareDocument(options),before=xmlOf(base),ps=paragraphs(before),index=ps.findIndex(p=>text(p).includes('91/2015/QH11'));assert.ok(index>=0);
 const output=await g.ContractDocument.finishDocument(base,{...options,edits:[{index}]});
 assert.equal(xmlOf(base),before);assert.match(text(xmlOf(output)),/91\/2015\/QH11/);assert.doesNotMatch(text(xmlOf(output)),/36\/2005\/QH11/);
});
test('source descriptions follow matching products after reorder and reject ambiguous duplicate descriptions',async()=>{
 const {contractProductDescriptions,contractDetails}=await import('../../trial-ui/contract-ui.js' as string);
 const rows=[{sku:'A',name:'A',unit:'Cái',printDescription:'In A'},{sku:'B',name:'B',unit:'Bộ',printDescription:'In B'}];
 assert.equal(contractProductDescriptions([{sku:'B',name:'B',unit:'Bộ'}],rows)[0].print_description,'In B');
 assert.throws(()=>contractProductDescriptions([{sku:'A',name:'A',unit:'Cái'}],[...rows,{...rows[0],printDescription:'In khác'}]),/đối chiếu/);
 assert.equal(contractDetails({order:{},contract:{data:{details:{handoverYear:2025,issuePlace:'Đồng Tháp'}}}}).handoverYear,2025);
});

test('legacy documents require explicit opt-in; source bytes and legacy unit-price precision stay unchanged',async()=>{
 const options={quote:quote('bach-ngan'),details:{...details,documentQualityVersion:0},contractNumber:'LEGACY',templateBytes:readFileSync(new URL('mau-hop-dong-bach-ngan-hdkt.docx',ui))};
 const output=xmlOf(await g.ContractDocument.build(options));assert.match(text(output),/91\/2015\/QH11/);assert.doesNotMatch(text(output),/36\/2005\/QH11/);assert.match(text(output),/1\.110\.000,00/);
});

test('duplicate products with different descriptions are rejected in every document version (identity mapping from main)',async()=>{
 const {legacyQuote}=await import('../../trial-ui/contract-ui.js' as string);
 const rows=[{sku:'A',name:'Trùng',unit:'Bộ',qty:1,printDescription:'Logo thứ nhất'},{sku:'A',name:'Trùng',unit:'Bộ',qty:1,printDescription:'Logo thứ hai'}];
 const detail={order:{quoteType:'B2B'},contract:{data:{}},lines:rows};
 for(const version of [undefined,0,'0',1])assert.throws(()=>legacyQuote({...detail,contract:{data:{details:{documentQualityVersion:version}}}},rows,{},null),/đối chiếu/);
 const same=rows.map(r=>({...r,printDescription:'Logo chung'}));
 assert.deepEqual(legacyQuote({...detail,lines:same},same,{},null).items.map((i:any)=>i.print_description),['Logo chung','Logo chung']);
});

for (const brand of ['bach-ngan','vigifts']) test(brand+' request date never inherits planned, actual or quotation date',async()=>{
 const templateBytes=readFileSync(new URL('mau-hop-dong-'+brand+'-tam-ung.docx',ui));
 for (const contractStatus of ['draft','signed']) {
  const actualSignedDate=contractStatus==='signed'?'2026-12-11':null;
  const output=await g.ContractDocument.build({quote:{...quote(brand),contractStatus,actualSignedDate},details:{...details,advanceRequestDate:''},contractNumber:'FIXTURE',documentType:'TAM_UNG',templateBytes});
  const t=text(xmlOf(output));
  assert.doesNotMatch(t,/Cần Thơ, ngày/);
  if(actualSignedDate)assert.match(t,/ký ngày\s+11(?:\/12\/| tháng 12 năm )2026/);
  else {assert.match(t,/dự thảo chưa ký/);assert.doesNotMatch(t,/ký ngày/);}
 }
});

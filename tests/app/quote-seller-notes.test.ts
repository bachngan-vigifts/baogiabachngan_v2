import test from 'node:test';
// @ts-ignore shared browser fixture
import {paymentCases} from '../helpers/quote-payment-cases.mjs';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const helper=readFileSync('trial-ui/quote-seller-notes.js','utf8').replace(/^import .*;\n/gm,'').replace('export function','function');
const context:any={};runInNewContext(readFileSync('trial-ui/quote-seller-identity.js','utf8')+helper+';globalThis.fix=quoteSellerNotes;',context);
const fix=context.fix;
const bn='- Đơn vị bán hàng: CÔNG TY TNHH SẢN XUẤT THƯƠNG MẠI BÁCH NGÂN\n- Mã số thuế: 1801686576\n- Số tài khoản: 579268 tại Ngân hàng TMCP Á Châu - Chi Nhánh Cần Thơ';
test('VIGIFTS repairs stale generated BN identity without resetting negotiated notes; Sale returns to BN',()=>{
 const custom='Giao ngày 18/12/2026\n- Thanh toán: 50% đã thoả thuận\nGhi chú riêng của khách';
 const vg=fix(bn+'\n'+custom,'VIGIFTS');assert.match(vg,/QUẢNG CÁO VIGIFTS/);assert.match(vg,/1801291722/);assert.match(vg,/579268/);assert.ok(vg.endsWith(custom));assert.doesNotMatch(vg,/1801686576/);
 for(const type of ['SALE','B2B','HRC']){const back=fix(vg,type);assert.match(back,/BÁCH NGÂN/);assert.match(back,/1801686576/);assert.match(back,/579268/);assert.ok(back.endsWith(custom));}
 assert.equal(fix(vg,'VIGIFTS'),vg);
});
test('preserves custom accounts and identity text, adds missing tax only to recognized generated seller',()=>{
 const old='Tài khoản: CÔNG TY TNHH SẢN XUẤT THƯƠNG MẠI QUẢNG CÁO VIGIFTS.\nSố tài khoản: 123456 tại ngân hàng riêng';
 const result=fix(old,'VIGIFTS');assert.match(result,/1801291722/);assert.match(result,/123456 tại ngân hàng riêng/);
 const custom='- Đơn vị bán hàng: Đơn vị khác\n- Mã số thuế: 123\nGhi chú VIGIFTS';assert.equal(fix(custom,'B2B'),custom);
});
test('actual setType repairs saved and switched quotes, including Sale, without replacing other notes',()=>{
 const app=readFileSync('trial-ui/app.js','utf8');const fn=app.slice(app.indexOf('function setType('),app.indexOf("$('#type-seg').addEventListener"));
 for(const choice of ['VIGIFTS','SALE'])for(const dirty of [true,false]){
  const note={value:choice==='VIGIFTS'?bn+'\nRiêng khách':fix(bn,'VIGIFTS')+'\nRiêng khách'};
  const c:any={bankPolicy:context.QuoteSellerIdentity,updateBankWarning(){},toast(){},quoteSellerNotes:fix,editor:{id:'existing',type:'B2B',base:{},rows:[]},editorQuoteChoice:()=> 'B2B',isSaleEditor:()=>false,field:(name:string)=>name==='notes'?note:{value:''},notesWithDeliveryDate:(s:string)=>s,defaultNotes:()=>note.value,syncDeliveryNotes(){},qf:{classList:{toggle(){}}},$$:()=>[],$:()=>({textContent:''}),markDirty(){},renderLines(){}};
  runInNewContext(fn+';setType('+JSON.stringify(choice)+','+dirty+');',c);
  assert.match(note.value,choice==='VIGIFTS'?/1801291722/:/1801686576/);assert.ok(note.value.endsWith('Riêng khách'));assert.match(note.value,/579268/,'matching old default is not provenance for replacing bank number');
 }
});

test('manual payment owner is never rewritten to silently authorize another entity',()=>{
 const manual='Tài khoản: CÔNG TY TNHH SẢN XUẤT THƯƠNG MẠI BÁCH NGÂN\nSố tài khoản: 123456 tại ngân hàng riêng';
 assert.equal(fix(manual,'VIGIFTS'),manual);
 for(const notes of [manual,'Chủ tài khoản: CÔNG TY KHÁC','Số tài khoản: 123456; Chủ tài khoản: CÔNG TY KHÁC'])assert.throws(()=>context.QuoteSellerIdentity.assertPaymentOwner({type:'VIGIFTS',notes}),/chủ tài khoản/);
});

test('unknown provenance always preserves account numbers including exact template values',()=>{
 for(const type of ['B2B','VIGIFTS'])for(const bank of ['579268 tại Ngân hàng TMCP Á Châu - Chi Nhánh Cần Thơ','159063909 tại Ngân Hàng TMCP Á Châu, CN Cần Thơ.']){
  const notes='Ghi chú riêng\n- Số tài khoản: '+bank;
  assert.equal(fix(notes,type),notes);assert.equal(fix(JSON.parse(JSON.stringify(notes)),type),notes);
  const wrong=type==='B2B'?bank.startsWith('159'):bank.startsWith('579');
  if(wrong)assert.throws(()=>context.QuoteSellerIdentity.assertPaymentOwner({type,notes}),(error:any)=>{assert.match(error.message,/số tài khoản/);assert.doesNotMatch(error.message,/579268|159063909/);return true;});
  else context.QuoteSellerIdentity.assertPaymentOwner({type,notes});
  context.QuoteSellerIdentity.assertPaymentOwner({type,notes:'Khách hàng hỏi về '+bank});
 }
});

test('labelled payment owner separators reject foreign owners without scanning customer prose',()=>{
 const policy=context.QuoteSellerIdentity,vg=policy.sellerFor('VIGIFTS').name,bn=policy.sellerFor('B2B').name;
 for(const separator of [',',';','|','\n']){
  const prefix='Số tài khoản: 123456'+separator+' ';
  assert.throws(()=>policy.assertPaymentOwner({type:'VIGIFTS',notes:prefix+'Chủ tài khoản: '+bn}),/chủ tài khoản/);
  policy.assertPaymentOwner({type:'VIGIFTS',notes:prefix+'Chủ tài khoản: '+vg});
  assert.throws(()=>policy.assertPaymentOwner({type:'VIGIFTS',notes:'Số tài khoản: 579268'+separator+' Chủ tài khoản: '+vg}),/số tài khoản/);
  if(separator!=='\n')policy.assertPaymentOwner({type:'VIGIFTS',notes:'Ghi chú khách hàng: giao cho khách'+separator+' Chủ tài khoản: '+bn});
 }
 policy.assertPaymentOwner({type:'VIGIFTS',notes:'Khách hàng: '+bn+'\nSố tài khoản: 123456, tham chiếu khách hàng '+bn});
});

test('all payment account aliases use the same owner parser and separator matrix',()=>{
 const policy=context.QuoteSellerIdentity,vg=policy.sellerFor('VIGIFTS').name,bn=policy.sellerFor('B2B').name;
 for(const sample of paymentCases)for(const label of ['Chủ tài khoản','Tên chủ tài khoản','Tên tài khoản','Người thụ hưởng']){
  const notes=(owner:string)=>sample.notes(owner).replace('Chủ tài khoản',label);
  assert.throws(()=>policy.assertPaymentOwner({type:'VIGIFTS',notes:notes(bn)}),/chủ tài khoản/);
  policy.assertPaymentOwner({type:'VIGIFTS',notes:notes(vg)+'\n'+sample.customer(bn)});
  assert.throws(()=>policy.assertPaymentOwner({type:'VIGIFTS',notes:notes(vg).replace('123456','579268')}),/số tài khoản/);
 }
});

test('switch only the unique marked template account, leave arbitrary and ambiguous notes alone',()=>{
 const policy=context.QuoteSellerIdentity;
 const original='Ghi chú riêng\n- Số tài khoản: '+policy.sellers.BN.bank;
 const changed=policy.switchBank(original,'BN','VIGIFTS');
 assert.equal(changed,'Ghi chú riêng\n- Số tài khoản: '+policy.sellers.VG.bank);
 assert.equal(policy.switchBank(changed,'VG','B2B'),original);
 for(const other of [undefined,'VG','invalid'])assert.equal(policy.switchBank(original,other,'VIGIFTS'),original);
 for(const custom of [original+'\nSTK: 123456',original+'\nChủ tài khoản: Công ty riêng',original+' (đã xác nhận)',original.replace('579268','456789')])
  assert.equal(policy.switchBank(custom,'BN','VIGIFTS'),custom);
});

test('legacy corrections require one recognized account and leave other notes intact',()=>{
 const policy=context.QuoteSellerIdentity;
 for(const label of ['STK','Tài khoản','Số tài khoản']){
  const original='Gói riêng\n'+label+': 579268\nCọc 50%';
  assert.equal(policy.switchBank(original,'BN','VIGIFTS'),original);
  assert.equal(policy.bankCorrection(original,'VIGIFTS').after,'Gói riêng\n- Số tài khoản: '+policy.sellers.VG.bank+'\nCọc 50%');
 }
 for(const note of ['STK: 579268\nSTK: 123456','STK: 579268, Chủ tài khoản: Khác','STK: 579268\nChủ tài khoản: Khác','STK: 123456','STK: 579268 (riêng)'])
  assert.equal(policy.bankCorrection(note,'VIGIFTS'),undefined);
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assignedNext,validSchedule,verifiedDelivery} from '../../src/modules/sales/domain/assigned-next.ts';
import {receivable} from '../../src/modules/sales/domain/sales.ts';

type Input=Parameters<typeof assignedNext>[0];
const balance=(paid:number,kind='balance')=>receivable([{amount:100,dueDate:null,kind}],[{amount:paid}],'2026-12-22');
const next=(changes:Partial<Input>)=>assignedNext({status:'confirmed',submittedAt:null,contractStatus:null,
  progress:{current:'delivered',done:false,reconciliationRequired:false},debt:balance(0),openReturn:false,invalidDelivery:false,invalidReturn:false,invalidInvoice:false,
  invoiceStatus:'none',liquidation:null,held:false,trips:[],slips:[],...changes});
const exporting={current:'export',done:false,reconciliationRequired:false} as const;
const delivered={progress:{current:null,done:true,reconciliationRequired:false},status:'delivered',debt:balance(100)} as const;
const cases:[Partial<Input>,RegExp][]=[
  [{status:'draft'},/trình duyệt/],
  [{status:'draft',submittedAt:'2026-12-22'},/Theo dõi duyệt/],
  [{status:'cancelled'},/Không cần/],
  [{contractStatus:'draft'},/In HĐKT/],
  [{progress:exporting},/tồn và đơn mua/],
  [{contractStatus:'signed',debt:balance(30,'deposit')},/cọc/],
  [{progress:exporting,slips:[{status:'draft',source:'warehouse',planSource:'purchase'}]},/đơn mua NCC/],
  [{slips:[{status:'packed',source:'warehouse',planSource:'stock'}],trips:['cancelled']},/Lên lịch/],
  [{trips:['delivered','planned']},/theo lịch/],
  [{trips:['delivered','in_transit']},/đang giao/],
  [{trips:['failed','delivered']},/thất bại/],
  [{trips:['delivered']},/số lượng/],
  [{...delivered,held:true,debt:balance(50)},/đang giữ/],
  [{...delivered,debt:balance(30)},/phần còn lại/],
  [{...delivered,debt:balance(0)},/thu tiền/],
  [{...delivered,debt:undefined},/kiểm tra dữ liệu/],
  [{...delivered,debt:balance(120)},/kiểm tra dữ liệu/],
  [{...delivered,invoiceStatus:'requested'},/hoá đơn/],
  [{progress:{...exporting,current:'sample'},trips:['planned']},/in mẫu/],
  [{progress:{...exporting,current:'production'},trips:['planned']},/sản xuất/],
  [{progress:exporting,slips:[{source:'warehouse',status:'draft',planSource:'incoming'}]},/đang về/],
  [{progress:exporting,slips:[{source:'warehouse',status:'packed',planSource:'stock'}],trips:['planned']},/kiểm tra dữ liệu/],
  [{progress:undefined,trips:['planned']},/kiểm tra dữ liệu/],
  [{...delivered,invalidDelivery:true,debt:balance(30)},/kiểm tra dữ liệu/],
  [{...delivered,invalidReturn:true,debt:balance(30)},/kiểm tra dữ liệu/],
  [{...delivered,openReturn:true},/đổi trả/],
  [{...delivered,invalidInvoice:true},/kiểm tra dữ liệu/],
  [{...delivered,liquidation:'approved',debt:balance(10)},/kiểm tra dữ liệu/],
  [{...delivered,trips:['planned']},/kiểm tra dữ liệu/],
  [delivered,/điều kiện thanh lý/],
  [{...delivered,liquidation:'pending'},/Theo dõi duyệt thanh lý/],
  [{...delivered,liquidation:'approved'},/Đã duyệt thanh lý/],
];
for (const [i,[input,expected]] of cases.entries())
  test('Gợi ý '+(i+1)+' '+expected.source,()=>assert.match(next(input).action,expected));

test('Đổi trả đã tất toán phải khớp công nợ sau điều chỉnh',()=>{
  const terms={total:100,contractStatus:null,rate:null,amount:null,value:null,signedDate:null};
  const net=receivable([{amount:80,dueDate:null}],[{amount:80}],'2026-12-22');
  assert.equal(validSchedule(terms,balance(100),net,0,{credit:20,settled:20}),true);
  assert.equal(validSchedule(terms,balance(100),net,-20,{credit:20,settled:20}),false);
});

test('Đối chiếu từng dòng dù cùng SKU, không dùng tổng của dòng khác',()=>{
  const lines=['a','b'].map(id=>({id,qty:100,deliveredQty:100}));
  const proof=[{lineId:'a',qty:60},{lineId:'a',qty:40},{lineId:'b',qty:100}];
  assert.ok(verifiedDelivery(lines,proof,new Map()));
  assert.equal(verifiedDelivery(lines,[],new Map()),false);
  assert.equal(verifiedDelivery(lines,[...proof,{lineId:null,qty:null}],new Map()),false);
  assert.equal(verifiedDelivery(lines,[{lineId:'a',qty:99},{lineId:'b',qty:101}],new Map()),false);
  assert.equal(verifiedDelivery(lines,[...proof,{lineId:'other',qty:1}],new Map()),false);
  const repeat=[...proof,{lineId:'a',qty:40}];
  assert.equal(verifiedDelivery(lines,repeat,new Map()),false);
  assert.ok(verifiedDelivery(lines,repeat,new Map([['a',{qty:40}]])));
});

test('Giảm toàn bộ 6.852.600đ chỉ hợp lệ khi có chứng từ và cả hai vế khớp',()=>{
  const total=6852600, paid=2000000;
  const terms={total,contractStatus:null,rate:null,amount:null,value:null,signedDate:null};
  const account=(due:number,amount:number)=>receivable([{amount:due,dueDate:null}],[{amount}],'2026-12-22');
  const zero=account(0,0),gross=account(total,paid);
  assert.ok(validSchedule(terms,account(total,0),zero,0,{credit:total,settled:0}));
  assert.ok(validSchedule(terms,gross,zero,0,{credit:total,settled:paid}));
  assert.ok(validSchedule(terms,gross,account(0,paid),-paid,{credit:total,settled:0}));
  assert.equal(validSchedule(terms,gross,zero,0),false);
  assert.equal(validSchedule(terms,gross,zero,0,{credit:total+100,settled:paid+100}),false);
  assert.equal(validSchedule(terms,gross,zero,0,{credit:total,settled:paid-100}),false);
  assert.equal(validSchedule(terms,zero,zero,0,{credit:total,settled:0}),false);
  assert.match(next({...delivered,credited:true,debt:zero}).detail,/Không còn phải thu/);
  assert.match(next({...delivered,credited:true,debt:zero,invoiceStatus:'requested'}).action,/hoá đơn/);
  assert.match(next({...delivered,credited:true,debt:zero,liquidation:'pending'}).action,/Theo dõi duyệt/);
  assert.match(next({...delivered,credited:true,debt:zero,liquidation:'approved'}).action,/Đã duyệt/);
  assert.match(next({...delivered,credited:true,debt:account(0,paid),openReturn:true}).action,/cần hoàn/);
  assert.match(next({...delivered,credited:true,debt:account(0,paid),liquidation:'approved'}).action,/kiểm tra dữ liệu/);
});

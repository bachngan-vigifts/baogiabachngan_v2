import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assignedNext} from '../../src/modules/sales/domain/assigned-next.ts';
import {receivable} from '../../src/modules/sales/domain/sales.ts';

type Input=Parameters<typeof assignedNext>[0];
const balance=(paid:number,kind='balance')=>receivable([{amount:100,dueDate:null,kind}],[{amount:paid}],'2026-12-22');
const next=(changes:Partial<Input>)=>assignedNext({status:'confirmed',submittedAt:null,contractStatus:null,
  invoiceStatus:'none',liquidation:null,held:false,trips:[],slips:[],...changes});
const delivered={status:'delivered',debt:balance(100)} as const;
const cases:[Partial<Input>,RegExp][]=[
  [{status:'draft'},/trình duyệt/],
  [{status:'draft',submittedAt:'2026-12-22'},/Theo dõi duyệt/],
  [{status:'cancelled'},/Không cần/],
  [{contractStatus:'draft'},/In HĐKT/],
  [{},/In đơn hàng/],
  [{contractStatus:'signed',debt:balance(30,'deposit')},/cọc/],
  [{slips:[{status:'draft',source:'warehouse',planSource:'purchase'}]},/đơn mua NCC/],
  [{slips:[{status:'packed',source:'warehouse',planSource:'stock'}],trips:['cancelled']},/Lên lịch/],
  [{trips:['delivered','planned']},/theo lịch/],
  [{trips:['delivered','in_transit']},/đang giao/],
  [{trips:['failed','delivered']},/thất bại/],
  [{trips:['delivered']},/số lượng/],
  [{...delivered,held:true,debt:balance(50)},/đang giữ/],
  [{...delivered,debt:balance(30)},/phần còn lại/],
  [{...delivered,debt:balance(0)},/thu tiền/],
  [{...delivered,debt:undefined},/công nợ/],
  [{...delivered,debt:balance(120)},/công nợ/],
  [{...delivered,invoiceStatus:'requested'},/hoá đơn/],
  [delivered,/điều kiện thanh lý/],
  [{...delivered,liquidation:'pending'},/Theo dõi duyệt thanh lý/],
  [{...delivered,liquidation:'approved'},/Đã duyệt thanh lý/],
];
for (const [i,[input,expected]] of cases.entries())
  test('Gợi ý '+(i+1)+' '+expected.source,()=>assert.match(next(input).action,expected));

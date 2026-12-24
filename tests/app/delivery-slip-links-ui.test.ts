import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
const source = readFileSync(new URL('../../trial-ui/app.js', import.meta.url), 'utf8');
const printSource = source.slice(source.indexOf('async function printDeliveryForOrder('), source.indexOf('/** Trang phiếu đóng gói (nhóm Kho'));
function fixture(deliveryPrintData = (v: any) => v) {
  let opened: any;
  const data = { order: {}, contract: null, lines: [{ id: 'line', qty: 10, deliveredQty: 2 }], deliveries: [
    { id: 'next', deliveryNo: 'GH-1', status: 'planned', lines: [{ orderLineId: 'line', qty: 3 }] },
    { id: 'done', deliveryNo: 'GH-2', status: 'delivered', lines: [{ orderLineId: 'line', qty: 2 }] },
    { id: 'cancelled', deliveryNo: 'GH-3', status: 'cancelled', lines: [{ orderLineId: 'line', qty: 5 }] },
  ] };
  const print = runInNewContext(printSource + ';printDeliveryForOrder', {
    api: async () => data, deliveryProductImages: async () => {}, openSlipPrint: (v: any) => { opened = v; },
    fmtDate: () => '', DELIVERY_STATUS: {}, NO_SCHEDULE: 'Lên lịch trước', sellerName: () => '', state: {},
    deliveryPrintData,
  });
  return { print, data, opened: () => opened };
}
test('lịch mở đúng chuyến đã chọn và số lượng chuyến, không lấy chuyến đang chờ đầu tiên', async () => {
  const f = fixture(); await f.print('order', 'done');
  assert.equal(f.opened().initial, 'done');
  const sheet = f.opened().build(f.opened().initial);
  assert.equal(sheet.delivery.deliveryNo, 'GH-2'); assert.equal(sheet.lines[0].qty, 2);
  assert.equal(sheet.lines[0].ordered, 10);
});
test('chặn chuyến hủy, không đổi sang chuyến khác; in từ đơn giữ mặc định chuyến chưa giao', async () => {
  const f = fixture(); await assert.rejects(f.print('order', 'cancelled'), /GH-3 đã hủy/);
  assert.equal(f.opened(), undefined);
  await f.print('order'); assert.equal(f.opened().initial, 'next');
  assert.throws(() => f.opened().build('cancelled'), /GH-3 đã hủy/);
  await assert.rejects(f.opened().verifyTrip('cancelled'), /GH-3 đã hủy/);
  assert.equal(f.opened().choices.some((x: any) => x.value === 'cancelled'), false);
});
test('chuyến không còn tồn tại báo lỗi, không mở phiếu khác', async () => {
  const f = fixture(); await assert.rejects(f.print('order', 'missing'), /Không tìm thấy chuyến giao/);
  assert.equal(f.opened(), undefined);
});
test('nút lịch dùng đúng mã đơn/chuyến và không mời truy cập API đơn khi thiếu quyền', () => {
  let warehouse = false, allowed = true;
  const render = runInNewContext(source.slice(source.indexOf('function deliverySlipButtons('), source.indexOf('/** Người nhận của chuyến giao')) + ';deliverySlipButtons', {
    isWarehouse: () => warehouse, canPage: () => allowed, esc: (s: string) => s.replaceAll('"', '&quot;'),
  });
  const row = { orderId: 'order-1', id: 'trip-2', deliveryNo: 'GH-2' };
  assert.match(render(row), /data-ship-print-for="order-1" data-delivery-id="trip-2"/);
  assert.match(render(row), /data-pack-print-for="order-1"/);
  warehouse = true; assert.equal(render(row), '');
  warehouse = false; allowed = false; assert.equal(render(row), '');
});

test('split trip print preserves 170/80 independently and never substitutes the 250 ordered quantity',async()=>{
 let opened:any;const data={order:{},contract:null,lines:[{id:'line',qty:250,deliveredQty:0}],deliveries:[{id:'one',deliveryNo:'GH-16',status:'planned',lines:[{orderLineId:'line',qty:170}]},{id:'two',deliveryNo:'GH-19',status:'planned',lines:[{orderLineId:'line',qty:80}]}]};
 const print=runInNewContext(printSource+';printDeliveryForOrder',{api:async()=>data,deliveryProductImages:async()=>{},openSlipPrint:(v:any)=>{opened=v;},fmtDate:()=>'',DELIVERY_STATUS:{},NO_SCHEDULE:'Lên lịch trước',sellerName:()=>'',state:{},deliveryPrintData:(v:any)=>v});
 await print('order');assert.equal(opened.build('one').lines[0].qty,170);assert.equal(opened.build('two').lines[0].qty,80);assert.equal(opened.build('two').lines[0].ordered,250);
 assert.throws(()=>opened.build('stale-trip'),/Không tìm thấy chuyến/);
 data.lines[0]!.deliveredQty=250;assert.equal(opened.build('').lines.length,0,'all remaining never reprints the entire delivered order');
 data.deliveries[1]!.lines[0]!.qty=999;assert.throws(()=>opened.build('two'),/không khớp/);
});

test('phiếu gộp phân biệt chưa có lịch và toàn bộ lịch bị hủy', async () => {
  const f = fixture();
  for (const trip of f.data.deliveries) trip.status = 'cancelled';
  await assert.rejects(f.print('order'), /Tất cả chuyến giao đã hủy/);
  f.data.deliveries.length = 0;
  await assert.rejects(f.print('order'), /Lên lịch trước/);
  assert.equal(f.opened(), undefined);
});

test('kiểm lại riêng từng chuyến và hàng còn lại theo dữ liệu lúc mở phiếu', async () => {
  const { deliveryPrintData } = await import(new URL('../../trial-ui/order-print.js', import.meta.url).href);
  const f = fixture(deliveryPrintData);
  await f.print('order', 'done');
  const verify = f.opened().verifyTrip;
  await verify('');
  await verify('done');
  f.data.lines[0]!.deliveredQty = 4;
  await assert.rejects(verify(''), /mở lại bản xem trước/);
  await verify('done');
  f.data.lines[0]!.deliveredQty = 2;
  f.data.deliveries[0]!.status = 'cancelled';
  await assert.rejects(verify(''), /mở lại bản xem trước/);
  await verify('done');
  f.data.deliveries[1]!.status = 'cancelled';
  await assert.rejects(verify(''), /Tất cả chuyến giao đã hủy/);
  await assert.rejects(verify('done'), /GH-2 đã hủy/);
});

test('phiếu giao từ kho xác minh đúng nguồn bằng quyền phiếu, độc lập bộ giải mã QR', async () => {
  const ui = source.slice(source.indexOf('async function printFromSlip('), source.indexOf('async function deliveryProductImages('));
  const print = await import(new URL('../../trial-ui/order-print.js', import.meta.url).href);
  const packingView = {
    slip:{id:'s1', orderId:'o', slipNo:'DG-1', status:'sent', revision:1},
    order:{id:'o', orderNo:'DH-1'}, lines:[{id:'l1', orderLineId:'l', qty:3, name:'Ly'}],
  };
  const saved = structuredClone(packingView);
  const show = runInNewContext(ui+';printFromSlip', {
    packingView, state:{packingSession:new AbortController()}, location:{hash:'#/packing/s1'},
    SELLERS:{BN:{short:'BN'}}, $:()=>null, orderRecipient:()=>({}),
    deliveryPrintData:print.deliveryPrintData, packingPrintData:()=> 'packing',
    deliveryProductImages: async (lines:any[]) => { lines[0].imageUrl = 'https://example.test/ly.png'; },
    api:async (path:string, method:string, _:unknown, options:any) => {
      assert.equal(path,'/packing/s1'); assert.equal(method,'GET'); assert.equal(options.fresh,true);
      return saved;
    },
    openSlipPrint: async (config:any) => { await config.verifyTrip?.(); return config; },
  });
  const dialog = await show('delivery');
  assert.equal(dialog.build().slipId,'s1');
  assert.equal(dialog.build().lines[0].imageUrl,'https://example.test/ly.png');
  await dialog.verifyTrip();
  saved.slip.revision++;
  await assert.rejects(dialog.verifyTrip(), /đã thay đổi/);
  saved.slip.revision--;
  saved.slip.id='s2';
  await assert.rejects(dialog.verifyTrip(), /Không xác minh/);
  saved.slip.id='s1';
  saved.slip.status='cancelled';
  await assert.rejects(dialog.verifyTrip(), /DG-1 đã hủy/);
  await assert.rejects(show('delivery'), /DG-1 đã hủy/);
  packingView.slip.status='cancelled';
  await assert.rejects(show('delivery'), /DG-1 đã hủy/);
  assert.equal((await show('packing')).build(),'packing');
});

test('gộp toàn đơn đã giao 1 + 59, giữ riêng từng dòng cùng mã và đủ bốn ô ký', async () => {
  const {deliveryPrintData, slipSheetHtml} = await import(new URL('../../trial-ui/order-print.js', import.meta.url).href);
  const f = fixture(deliveryPrintData);
  const [first,second] = f.data.deliveries;
  f.data.lines = [{id:'a',qty:60,deliveredQty:60},{id:'b',qty:5,deliveredQty:5}]
    .map(l=>({...l,sku:'LY',name:'Ly '+l.id}));
  first!.status='delivered';
  first!.lines=[{orderLineId:'a',qty:1},{orderLineId:'b',qty:5}];
  second!.lines=[{orderLineId:'a',qty:59}];
  await f.print('order');
  const {choices,build,verifyTrip}=f.opened();
  assert.ok(choices.some((c:any)=>c.value==='@whole-order'));
  assert.ok(!choices.some((c:any)=>c.value===''));
  assert.equal(build('done').lines[0].qty,59);
  const full=build('@whole-order');
  assert.deepEqual(full.lines.map((l:any)=>l.qty).join(','),'60,5');
  for(const edit of [true,false]){
    const html=slipSheetHtml(full,{edit});
    assert.match(html,/SL đã giao/);
    assert.match(html,/Ly a[\s\S]*Ly b[\s\S]*Tổng cộng[\s\S]*>65<[\s\S]*>65</);
    assert.match(html,/NHÂN VIÊN PHỤ TRÁCH[\s\S]*NHÂN VIÊN XUẤT KHO/);
    assert.doesNotMatch(html,/packing-code/);
  }
  await verifyTrip('@whole-order');
  f.data.lines[0]!.deliveredQty=59;
  await assert.rejects(verifyTrip('@whole-order'),/đã thay đổi/);
  f.data.lines[0]!.deliveredQty=61;
  await assert.rejects(verifyTrip('@whole-order'),/số lượng/);
});

test('gộp toàn đơn vẫn hiện hàng chưa giao với SL đã giao bằng 0, tách phần còn lại',async()=>{
  const {deliveryPrintData,slipSheetHtml}=await import(new URL('../../trial-ui/order-print.js',import.meta.url).href);
  const f=fixture(deliveryPrintData);
  f.data.lines.push({id:'new',qty:4,deliveredQty:0});
  await f.print('order');
  const {build,verifyTrip}=f.opened();
  assert.equal(build('').lines.map((l:any)=>l.qty).join(','),'8,4');
  const full=build('@whole-order');
  assert.equal(full.lines.map((l:any)=>l.qty).join(','),'2,0');
  assert.match(slipSheetHtml(full),/>0<\/td>/);
  for(const trip of f.data.deliveries)trip.status='cancelled';
  await assert.rejects(verifyTrip('@whole-order'),/đã hủy/);
});

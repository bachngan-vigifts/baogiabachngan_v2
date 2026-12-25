import { and, eq, inArray, like, or, sql } from 'drizzle-orm';
import type { Router, RouteContext } from '../../../core/http/router.ts';
import { json, readJson } from '../../../core/http/router.ts';
import { AppError } from '../../../core/errors.ts';
import { auditLogs } from '../../../core/db/schema.ts';
import type { StaffEnv, SessionState } from '../../staff/api/auth-routes.ts';
import { stockMoves } from '../../inventory/schema.ts';
import { quotations } from '../../quotes/schema.ts';
import { isSaleTemplate } from '../../quotes/domain/sale-template.ts';
import {orderLineSources} from '../source-allocation-schema.ts';
import {checkManualCodes,saleTransaction,sameSaleUnit,classifySaleBrand} from './sale-inventory.ts';
import {salesLineCosts} from '../line-cost-schema.ts';
import {lockLedger} from '../../inventory/api/ledger.ts';
import {hiddenStockWarehouses} from '../../catalog/api/stock-source.ts';
import {products,warehouses} from '../../catalog/schema.ts';
import {salesOrderLines,salesContracts, salesOrders, packingSlips, deliveries, stockHolds, orderStockHolds } from '../schema.ts';
import { posReturns } from '../return-schema.ts';
import { lockHolds } from './order-hold-store.ts';

type Ctx = RouteContext<StaffEnv>;
type Tx = Parameters<Parameters<StaffEnv['db']['transaction']>[0]>[0];
type Order = typeof salesOrders.$inferSelect;
type LoadOrder = (c: Ctx, id: string, db?: StaffEnv['db'] | Tx) => Promise<Order>;
const who = (c: Ctx) => (c.state.session as SessionState).member;
const MODES = ['managed', 'untracked'] as const;

/** Bút toán kho thật đã ghi cho đơn (xuất theo phiếu, trừ kiểu cũ, nhập trả hàng). */
async function hasStockMoves(tx: Db, orderId: string) {
  const [slip] = await tx.select({ id: stockMoves.id }).from(stockMoves).innerJoin(packingSlips, sql`${packingSlips.id}=split_part(${stockMoves.refId},'#',1)`)
    .where(and(eq(stockMoves.refType, 'packing_slip'), eq(packingSlips.orderId, orderId))).limit(1);
  if (slip) return true;
  const [legacy] = await tx.select({ id: stockMoves.id }).from(stockMoves)
    .where(and(eq(stockMoves.refType, 'sales_order'), or(eq(stockMoves.refId, orderId), like(stockMoves.refId, orderId + '#%')))).limit(1);
  if (legacy) return true;
  const [ret] = await tx.select({ id: stockMoves.id }).from(stockMoves).innerJoin(posReturns, eq(posReturns.id, stockMoves.refId))
    .where(and(eq(stockMoves.refType, 'pos_return'), eq(posReturns.orderId, orderId))).limit(1);
  return !!ret;
}

type Db=StaffEnv['db']|Tx;
export const legacyMessage='Đơn Sale cũ có sản phẩm bắt buộc quản lý tồn. Manager cần kiểm tra từng dòng trong Đóng gói trước khi lập lịch hoặc xuất kho.';
const manualMessage='Hồ sơ đã có hoạt động, liên kết hoặc không đủ điều kiện chuyển. Dừng xuất và nhờ Manager đối chiếu thủ công.';
const conflict=(message=manualMessage)=>new AppError(409,message,'LEGACY_STOCK_REVIEW');

async function legacyRows(db:Db,o:Order){
  if(o.channel!=='crm'||o.quoteType!=='B2B'||!o.quoteId||o.lineInventory||o.stockMode!=='untracked')return;
  const [q]=await db.select({data:quotations.data}).from(quotations).where(eq(quotations.id,o.quoteId));
  if(!q||!isSaleTemplate(JSON.parse(q.data)))return;
  const rows=await db.select({id:salesOrderLines.id,sku:salesOrderLines.sku,name:salesOrderLines.name,
    qty:salesOrderLines.qty,unit:salesOrderLines.unit,lineNo:salesOrderLines.lineNo,
    brand:products.brand,active:products.active,approval:products.approvalStatus,catalogUnit:products.unit})
    .from(salesOrderLines).leftJoin(products,eq(products.sku,salesOrderLines.sku))
    .where(eq(salesOrderLines.orderId,o.id)).orderBy(salesOrderLines.lineNo,salesOrderLines.id);
  if(!rows.some(r=>classifySaleBrand(r.brand)==='managed'))return;
  return rows.map(r=>({...r,policy:classifySaleBrand(r.brand)}));
}
export async function guardLegacy(db:Db,o:Order){
  if(await legacyRows(db,o))throw conflict(legacyMessage);
}
async function hasHistory(db:Db,o:Order){
  if(o.status!=='confirmed'||o.sapoOrderId!==null||o.sapoOrderCode!==null||o.sapoPushedAt||o.saleSapoChoice!=null||o.invoiceIssuedAt)return true;
  if(o.quoteId&&(await db.select({id:stockHolds.id}).from(stockHolds).where(eq(stockHolds.quoteId,o.quoteId)).limit(1)).length)return true;
  const contracts=await db.select().from(salesContracts).where(eq(salesContracts.orderId,o.id));
  if(contracts.some(c=>c.status!=='draft'||c.signedDate||JSON.parse(c.data).packageIssue))return true;
  for(const table of [orderStockHolds,orderLineSources,packingSlips,deliveries,posReturns]){
    if((await db.select({id:table.id}).from(table).where(eq(table.orderId,o.id)).limit(1)).length)return true;
  }
  const lines=await db.select().from(salesOrderLines).where(eq(salesOrderLines.orderId,o.id));
  return lines.some(l=>l.deliveredQty!==0||l.inventoryPolicy!=null||l.inventoryManual)||await hasStockMoves(db,o.id);
}
export async function legacyPreview(db:Db,o:Order){
  const rows=await legacyRows(db,o);
  if(!rows)return null;
  const blocked=await hasHistory(db,o);
  return {blocked,message:blocked?manualMessage:legacyMessage,rows};
}

/**
 * Manager đổi chế độ kho của đơn / HĐKT sinh từ báo giá Sale (docs/SALE-KHONG-QUAN-LY-TON.md).
 * Chỉ đổi khi chưa có bút toán kho thật (sang untracked) hoặc chưa đóng / giao hàng (về managed) để sổ kho không bao giờ nửa ghi nửa không.
 */
export function registerStockModeRoutes(router: Router<StaffEnv>, loadOrder: LoadOrder, pick:typeof import("./routes.ts").pickSaleWarehouse) {
  router.post('/orders/:id/legacy-line-stock',async c=>{
    const m=who(c);
    if(m.role!=='manager')throw new AppError(403,'Chỉ Manager được chuyển chế độ kho.');
    const body=await readJson(c.req,150000),reason=typeof body.reason==='string'?body.reason.trim():'';
    const choices=body.choices,warehouseId=body.warehouseId;
    if(body.confirm!==true||!Number.isSafeInteger(body.revision)||!Array.isArray(choices)||!choices.length||
      typeof warehouseId!=='string'||!warehouseId.trim()||reason.length<5||reason.length>500)
      throw new AppError(400,'Chọn kho, xác nhận từng dòng và ghi lý do (5–500 ký tự).');
    await saleTransaction(c.env.db,true,async(tx,check)=>{
      await lockHolds(tx);
      const id=c.params.id!;
      // Re-read scope, revision and every business dependency under the same locks as packing.
      await loadOrder(c,id,tx);
      await tx.select({id:salesOrders.id}).from(salesOrders).where(eq(salesOrders.id,id)).for('update');
      const o=await loadOrder(c,id,tx);
      if(o.revision!==body.revision||o.lineInventory||!o.quoteId||o.stockMode!=='untracked')throw conflict('Đơn vừa thay đổi. Mở lại để kiểm tra.');
      await tx.select({id:salesContracts.id}).from(salesContracts).where(eq(salesContracts.orderId,id)).for('update');
      const lines=await tx.select().from(salesOrderLines).where(eq(salesOrderLines.orderId,id)).orderBy(salesOrderLines.id).for('update');
      await lockLedger(tx);
      if(await hasHistory(tx,o))throw conflict();
      await tx.select({id:quotations.id}).from(quotations).where(eq(quotations.id,o.quoteId)).for('share',{noWait:true});
      const rows=await legacyRows(tx,o);
      if(!rows||choices.length!==rows.length)throw conflict('Kiểm tra lại các dòng Sale.');
      const [wh]=await tx.select().from(warehouses).where(eq(warehouses.id,warehouseId)).for('share',{noWait:true});
      if(!wh?.active||wh.kind!=='stock'||(await hiddenStockWarehouses(tx,m)).has(warehouseId)||
        await pick(tx,o.ownerId,m,warehouseId)!==warehouseId)throw conflict('Chọn kho bán hợp lệ.');
      const updated=lines.map(l=>{
        const row=rows.find(r=>r.id===l.id),choice=choices.find(x=>x?.id===l.id);
        if(!row||!choice||choice.sku!==l.sku||choice.brand!==row.brand||choice.qty!==l.qty||choice.unit!==l.unit||
          choice.name!==l.name||!['managed','untracked'].includes(choice.policy)||
          (row.policy==='managed'&&choice.policy!=='managed')||(!l.sku&&choice.policy!=='untracked')||
          (l.sku&&(!row.active||row.approval!=='approved'||(choice.policy==='managed'&&!sameSaleUnit(row.catalogUnit||'',l.unit)))))
          throw conflict('Dòng '+l.lineNo+': kiểm tra lại mã, hãng, đơn vị và chế độ kho. Tải lại hồ sơ.');
        return {...l,inventoryManual:!l.sku,inventoryBrand:row.brand,inventoryPolicy:choice.policy};
      });
      await check(updated,o.quoteId);
      for(const l of updated){
        await tx.update(salesOrderLines).set({inventoryManual:l.inventoryManual,inventoryBrand:l.inventoryBrand,inventoryPolicy:l.inventoryPolicy})
          .where(and(eq(salesOrderLines.id,l.id),eq(salesOrderLines.orderId,id)));
      }
      const at=new Date().toISOString();
      await tx.update(salesOrders).set({lineInventory:true,stockMode:'managed',holdsStock:true,holdMode:'capped',warehouseId,revision:o.revision+1,updatedAt:at}).where(eq(salesOrders.id,id));
      await tx.insert(auditLogs).values({id:crypto.randomUUID(),actorId:m.id,module:'sales',action:'legacy-line-stock',entityType:'sales_orders',entityId:id,
        data:JSON.stringify({reason,from:o.stockMode,previousHoldMode:o.holdMode,previousWarehouse:o.warehouseId,warehouseId,revision:o.revision+1,
          lines:updated.map(l=>({id:l.id,sku:l.sku,qty:l.qty,brand:l.inventoryBrand,policy:l.inventoryPolicy}))}),createdAt:at});
    });
    return json({ok:true});
  },'business');

  const decide = (exempt:boolean) => async (c:Ctx) => {
    const m=who(c);
    if(m.role!=='manager')throw new AppError(403,'Chỉ Manager được chọn chế độ kho từng dòng.');
    const body=await readJson(c.req,4000),reason=typeof body.reason==='string'?body.reason.trim():'';
    if(reason.length<5||reason.length>500||typeof body.lineId!=='string'||!Number.isSafeInteger(body.revision))
      throw new AppError(400,'Chọn dòng và ghi lý do từ 5 đến 500 ký tự.');
    const lineId=body.lineId;
    await saleTransaction(c.env.db,true,async (tx,check)=>{
      await lockHolds(tx);
      const [locked]=await tx.select({id:salesOrders.id}).from(salesOrders).where(eq(salesOrders.id,c.params.id!)).for('update');
      const o=await loadOrder(c,c.params.id!,tx);
      if(!locked||o.channel!=='crm'||!o.lineInventory||o.status!=='draft'||o.approvedAt||o.revision!==body.revision||!o.warehouseId||o.sapoOrderId||o.sapoOrderCode||o.sapoPushedAt)
        throw new AppError(409,'Chỉ chọn trên bản nháp mới có kho bán. Tải lại để kiểm tra.');
      const [l]=await tx.select().from(salesOrderLines).where(and(eq(salesOrderLines.orderId,o.id),eq(salesOrderLines.id,lineId))).for('update');
      const relink=l?.inventoryManual&&l.inventoryPolicy==='managed'&&!exempt;
      if(!l || (!relink&&!['untracked','review'].includes(l.inventoryPolicy??'')) || l.deliveredQty)
        throw new AppError(409,'Kiểm tra mã hàng và trạng thái dòng.');
      const manual=l.inventoryManual;
      const link=manual && !exempt;
      const sku=link && typeof body.catalogSku==='string'?body.catalogSku.trim():l.sku;
      if((!link && body.catalogSku!==undefined) || (link && (typeof body.catalogSku!=='string'||!sku || body.confirmLink!==true)))
        throw new AppError(409,'Nhập và xác nhận mã danh mục cho đúng dòng hàng.','LINE_REVIEW');
      const [contract]=await tx.select().from(salesContracts).where(eq(salesContracts.orderId,o.id)).for('update');
      if((contract&&(contract.status!=='draft'||contract.signedDate||JSON.parse(contract.data).packageIssue))||
        (await tx.select({id:orderStockHolds.id}).from(orderStockHolds).where(eq(orderStockHolds.orderLineId,lineId)).limit(1)).length||
        (await tx.select({id:orderLineSources.id}).from(orderLineSources).where(eq(orderLineSources.orderLineId,lineId)).limit(1)).length||
        (await tx.select({id:packingSlips.id}).from(packingSlips).where(eq(packingSlips.orderId,o.id)).limit(1)).length||
        (await tx.select({id:deliveries.id}).from(deliveries).where(eq(deliveries.orderId,o.id)).limit(1)).length||await hasStockMoves(tx,o.id))
        throw new AppError(409,'Hồ sơ đã phát sinh chứng từ hoặc giữ hàng.');
      if(manual)await checkManualCodes(tx,o.quoteId,[{...l,sku}],false);
      let brand:string|null=null;
      if(manual && exempt){
        if(l.inventoryPolicy!=='review'||body.confirmManual!==true||body.confirmOutsideBrands!==true)
          throw new AppError(409,'Xác nhận dòng nhập tay không quản lý tồn.','LINE_REVIEW');
      }else{
        const [product]=await tx.select({brand:products.brand,unit:products.unit}).from(products)
          .where(and(eq(products.sku,sku),eq(products.active,true),eq(products.approvalStatus,'approved')));
        if(!sku||!product)throw new AppError(409,'Chọn mã danh mục đang hoạt động và đã duyệt.','LINE_REVIEW');
        brand=product.brand;
        if(link && !sameSaleUnit(product.unit,l.unit))
          throw new AppError(409,'Đơn vị tính của mã kho phải khớp với dòng nhập tay.','LINE_REVIEW');
        if(exempt && (l.inventoryPolicy!=='review'||body.confirmOutsideBrands!==true||
          brand!==l.inventoryBrand||classifySaleBrand(brand)==='managed'))
          throw new AppError(409,'Cần xác minh hãng ngoài nhóm quản lý tồn và đúng dữ liệu danh mục ban đầu.','LINE_REVIEW');
      }
      const at=new Date().toISOString();
      const policy=exempt?'untracked':'managed';
      await check([{...l,sku,inventoryPolicy:policy,inventoryBrand:brand}],o.quoteId);
      await tx.update(salesOrderLines).set({sku,inventoryPolicy:policy,inventoryBrand:brand}).where(eq(salesOrderLines.id,lineId));
      if(link)await tx.update(salesLineCosts).set({sku,revision:sql`${salesLineCosts.revision}+1`})
        .where(and(eq(salesLineCosts.orderLineId,l.id),eq(salesLineCosts.sku,l.sku)));
      const lines=await tx.select({policy:salesOrderLines.inventoryPolicy}).from(salesOrderLines).where(eq(salesOrderLines.orderId,o.id));
      const tracked=lines.some(row=>row.policy!=='untracked');
      await tx.update(salesOrders).set({stockMode:tracked?'managed':'untracked',holdsStock:tracked,updatedAt:at,revision:o.revision+1}).where(eq(salesOrders.id,o.id));
      await tx.insert(auditLogs).values({id:crypto.randomUUID(),actorId:m.id,module:'sales',action:exempt?'line-stock-exempt':'line-stock-enable',entityType:'sales_orders',entityId:o.id,
        data:JSON.stringify({lineId,sku,skuBefore:l.sku,manual,link,brandBefore:l.inventoryBrand,brand,from:l.inventoryPolicy,to:policy,confirmOutsideBrands:exempt,reason,revision:o.revision+1}),createdAt:at});
      if(relink){
        const [old]=await tx.select().from(products).where(eq(products.sku,l.sku)).for('share',{noWait:true});
        if(old?.active&&old.approvalStatus==='approved'&&old.brand===l.inventoryBrand&&sameSaleUnit(old.unit,l.unit))
          throw new AppError(409,'Mã đang gắn vẫn hợp lệ. Không đổi mã của dòng này.','LINE_REVIEW');
      }
    });
    return json({ok:true});
  };
  router.post('/orders/:id/enable-line-stock',decide(false),'business');
  router.post('/orders/:id/exempt-line-stock',decide(true),'business');
  router.post('/orders/:id/stock-mode', async c => {
    const m = who(c);
    if (m.role !== 'manager') throw new AppError(403, 'Chỉ Manager đổi chế độ quản lý tồn của đơn.');
    const body = await readJson(c.req, 4000), mode = body.mode as (typeof MODES)[number], reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 1000) : '';
    if (!MODES.includes(mode)) throw new AppError(400, 'Chế độ kho không hợp lệ.');
    if (reason.length < 5) throw new AppError(400, 'Ghi lý do đổi chế độ kho (ít nhất 5 ký tự).');
    const order = await loadOrder(c, c.params.id!);
    if (order.channel !== 'crm') throw new AppError(409, 'Chỉ áp dụng cho đơn hàng / HĐKT CRM.');
    if(order.lineInventory)throw new AppError(409,'Chọn đúng dòng cần bật quản lý tồn.');
    if (order.stockMode === mode) return json({ ok: true, stockMode: mode, unchanged: true });
    const [quote] = order.quoteId ? await c.env.db.select({ data: quotations.data }).from(quotations).where(eq(quotations.id, order.quoteId)) : [];
    if (mode === 'untracked' && !(quote && isSaleTemplate(JSON.parse(quote.data))))
      throw new AppError(409, 'Chỉ đơn / HĐKT sinh từ báo giá Sale được bỏ quản lý tồn.', 'STOCK_MODE_NOT_SALE');
    const at = new Date().toISOString();
    let released = 0;
    await c.env.db.transaction(async tx => {
      await lockHolds(tx);
      const [locked] = await tx.select().from(salesOrders).where(eq(salesOrders.id, order.id)).for('update');
      if (!locked || locked.revision !== order.revision) throw new AppError(409, 'Đơn hàng / HĐKT vừa thay đổi. Tải lại trang.', 'ORDER_CHANGED');
      if (locked.status === 'cancelled') throw new AppError(409, 'Chứng từ đã huỷ.');
      if(locked.stockMode==='untracked')await guardLegacy(tx,locked);
      if (mode === 'untracked') {
        if (await hasStockMoves(tx, order.id)) throw new AppError(409, 'Đơn đã có bút toán kho thật (xuất / nhập trả). Giữ chế độ quản lý tồn để sổ kho không lệch.', 'STOCK_MODE_HAS_MOVES');
        await guardLegacy(tx,{...locked,stockMode:'untracked'});
        released = (await tx.update(orderStockHolds).set({ status: 'released', closedAt: at, closedBy: m.id })
          .where(and(eq(orderStockHolds.orderId, order.id), eq(orderStockHolds.status, 'active'))).returning({ id: orderStockHolds.id })).length;
      } else {
        const [packed] = await tx.select({ id: packingSlips.id }).from(packingSlips).where(and(eq(packingSlips.orderId, order.id), eq(packingSlips.status, 'packed'))).limit(1);
        const [shipped] = await tx.select({ id: deliveries.id }).from(deliveries).where(and(eq(deliveries.orderId, order.id), inArray(deliveries.status, ['in_transit', 'delivered']))).limit(1);
        if (packed || shipped) throw new AppError(409, 'Đơn đã xác nhận đóng hàng hoặc đã giao khi không quản lý tồn; không chuyển lại quản lý tồn được.', 'STOCK_MODE_ALREADY_FULFILLED');
      }
      await tx.update(salesOrders).set({ stockMode: mode, holdsStock: mode === 'managed', updatedAt: at, revision: sql`${salesOrders.revision} + 1` }).where(eq(salesOrders.id, order.id));
      await tx.insert(auditLogs).values({ id: crypto.randomUUID(), actorId: m.id, module: 'sales', action: 'stock-mode-' + mode, entityType: 'sales_orders', entityId: order.id,
        data: JSON.stringify({ from: order.stockMode, to: mode, reason, releasedHolds: released }), createdAt: at });
    });
    return json({ ok: true, stockMode: mode, releasedHolds: released });
  }, 'business');
}

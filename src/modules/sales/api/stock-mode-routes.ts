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
import {classifySaleBrand} from './sale-inventory.ts';
import {salesLineCosts} from '../line-cost-schema.ts';
import {products} from '../../catalog/schema.ts';
import {salesOrderLines,salesContracts, salesOrders, packingSlips, deliveries, orderStockHolds } from '../schema.ts';
import { posReturns } from '../return-schema.ts';
import { lockHolds } from './order-hold-store.ts';

type Ctx = RouteContext<StaffEnv>;
type Tx = Parameters<Parameters<StaffEnv['db']['transaction']>[0]>[0];
type Order = typeof salesOrders.$inferSelect;
type LoadOrder = (c: Ctx, id: string, db?: StaffEnv['db'] | Tx) => Promise<Order>;
const who = (c: Ctx) => (c.state.session as SessionState).member;
const MODES = ['managed', 'untracked'] as const;

/** Bút toán kho thật đã ghi cho đơn (xuất theo phiếu, trừ kiểu cũ, nhập trả hàng). */
async function hasStockMoves(tx: Tx, orderId: string) {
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

/**
 * Manager đổi chế độ kho của đơn / HĐKT sinh từ báo giá Sale (docs/SALE-KHONG-QUAN-LY-TON.md).
 * Chỉ đổi khi chưa có bút toán kho thật (sang untracked) hoặc chưa đóng / giao hàng (về managed) để sổ kho không bao giờ nửa ghi nửa không.
 */
export function registerStockModeRoutes(router: Router<StaffEnv>, loadOrder: LoadOrder) {
  const decide = (exempt:boolean) => async (c:Ctx) => {
    const m=who(c);
    if(m.role!=='manager')throw new AppError(403,'Chỉ Manager được chọn chế độ kho từng dòng.');
    const body=await readJson(c.req,4000),reason=typeof body.reason==='string'?body.reason.trim():'';
    if(reason.length<5||reason.length>500||typeof body.lineId!=='string'||!Number.isSafeInteger(body.revision))
      throw new AppError(400,'Chọn dòng và ghi lý do từ 5 đến 500 ký tự.');
    const lineId=body.lineId;
    await c.env.db.transaction(async tx=>{
      await lockHolds(tx);
      const [locked]=await tx.select({id:salesOrders.id}).from(salesOrders).where(eq(salesOrders.id,c.params.id!)).for('update');
      const o=await loadOrder(c,c.params.id!,tx);
      if(!locked||o.channel!=='crm'||!o.lineInventory||o.status!=='draft'||o.approvedAt||o.revision!==body.revision||!o.warehouseId||o.sapoOrderId||o.sapoOrderCode||o.sapoPushedAt)
        throw new AppError(409,'Chỉ chọn trên bản nháp mới có kho bán. Tải lại để kiểm tra.');
      const [l]=await tx.select().from(salesOrderLines).where(and(eq(salesOrderLines.orderId,o.id),eq(salesOrderLines.id,lineId))).for('update');
      if(!l || !['untracked','review'].includes(l.inventoryPolicy??'') || l.deliveredQty)
        throw new AppError(409,'Kiểm tra mã hàng và trạng thái dòng.');
      const manual=l.inventoryManual && !l.sku;
      const link=manual && !exempt;
      const sku=link && typeof body.catalogSku==='string'?body.catalogSku.trim():l.sku;
      if((!link && body.catalogSku!==undefined) || (link && (!sku || body.confirmLink!==true)))
        throw new AppError(409,'Nhập và xác nhận mã danh mục cho đúng dòng hàng.','LINE_REVIEW');
      if(manual){
        // A display code on a manual quote row is not automatically a stock SKU.
        // If it does identify a catalog item, do not bypass its controls.
        const [source]=await tx.select({data:quotations.data}).from(quotations)
          .where(eq(quotations.id,o.quoteId!)).for('share');
        const rows=source && JSON.parse(source.data).rows;
        const raw=Array.isArray(rows) && rows.filter(r=>String(r.name??'').trim()&&Number(r.qty)>0)[l.lineNo-1];
        if(!raw || String(raw.name).trim()!==l.name || Number(raw.qty)!==l.qty)
          throw new AppError(409,'Dòng báo giá đã thay đổi. Mở lại hồ sơ.','LINE_REVIEW');
        const code=String(raw.sku??'').trim();
        if(code && code!==sku){
          const [known]=await tx.select({sku:products.sku}).from(products).where(eq(products.sku,code)).for('share');
          if(known)throw new AppError(409,'Mã '+code+' có trong danh mục. Gắn đúng mã này để quản lý tồn.','LINE_REVIEW');
        }
      }
      let brand:string|null=null;
      if(manual && exempt){
        if(l.inventoryPolicy!=='review'||body.confirmManual!==true||body.confirmOutsideBrands!==true)
          throw new AppError(409,'Xác nhận dòng nhập tay không quản lý tồn.','LINE_REVIEW');
      }else{
        const [product]=await tx.select({brand:products.brand,unit:products.unit}).from(products)
          .where(and(eq(products.sku,sku),eq(products.active,true),eq(products.approvalStatus,'approved'))).for('share');
        if(!sku||!product)throw new AppError(409,'Chọn mã danh mục đang hoạt động và đã duyệt.','LINE_REVIEW');
        brand=product.brand;
        if(link && (!product.unit.trim()||product.unit.trim().toLowerCase()!==l.unit.trim().toLowerCase()))
          throw new AppError(409,'Đơn vị tính của mã kho phải khớp với dòng nhập tay.','LINE_REVIEW');
        if(exempt && (l.inventoryPolicy!=='review'||body.confirmOutsideBrands!==true||
          brand!==l.inventoryBrand||classifySaleBrand(brand)==='managed'))
          throw new AppError(409,'Cần xác minh hãng ngoài nhóm quản lý tồn và đúng dữ liệu danh mục ban đầu.','LINE_REVIEW');
      }
      const [contract]=await tx.select().from(salesContracts).where(eq(salesContracts.orderId,o.id)).for('update');
      if((contract&&(contract.status!=='draft'||contract.signedDate||JSON.parse(contract.data).packageIssue))||
        (await tx.select({id:orderStockHolds.id}).from(orderStockHolds).where(eq(orderStockHolds.orderLineId,lineId)).limit(1)).length||
        (await tx.select({id:orderLineSources.id}).from(orderLineSources).where(eq(orderLineSources.orderLineId,lineId)).limit(1)).length||
        (await tx.select({id:packingSlips.id}).from(packingSlips).where(eq(packingSlips.orderId,o.id)).limit(1)).length||
        (await tx.select({id:deliveries.id}).from(deliveries).where(eq(deliveries.orderId,o.id)).limit(1)).length||await hasStockMoves(tx,o.id))
        throw new AppError(409,'Hồ sơ đã phát sinh chứng từ hoặc giữ hàng.');
      const at=new Date().toISOString();
      const policy=exempt?'untracked':'managed';
      await tx.update(salesOrderLines).set({sku,inventoryPolicy:policy,inventoryBrand:brand}).where(eq(salesOrderLines.id,lineId));
      if(link)await tx.update(salesLineCosts).set({sku,revision:sql`${salesLineCosts.revision}+1`})
        .where(and(eq(salesLineCosts.orderLineId,l.id),eq(salesLineCosts.sku,'')));
      const lines=await tx.select({policy:salesOrderLines.inventoryPolicy}).from(salesOrderLines).where(eq(salesOrderLines.orderId,o.id));
      const tracked=lines.some(row=>row.policy!=='untracked');
      await tx.update(salesOrders).set({stockMode:tracked?'managed':'untracked',holdsStock:tracked,updatedAt:at,revision:o.revision+1}).where(eq(salesOrders.id,o.id));
      await tx.insert(auditLogs).values({id:crypto.randomUUID(),actorId:m.id,module:'sales',action:exempt?'line-stock-exempt':'line-stock-enable',entityType:'sales_orders',entityId:o.id,
        data:JSON.stringify({lineId,sku,skuBefore:l.sku,manual,link,brandBefore:l.inventoryBrand,brand,from:l.inventoryPolicy,to:policy,confirmOutsideBrands:exempt,reason,revision:o.revision+1}),createdAt:at});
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
      if (mode === 'untracked') {
        if (await hasStockMoves(tx, order.id)) throw new AppError(409, 'Đơn đã có bút toán kho thật (xuất / nhập trả). Giữ chế độ quản lý tồn để sổ kho không lệch.', 'STOCK_MODE_HAS_MOVES');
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

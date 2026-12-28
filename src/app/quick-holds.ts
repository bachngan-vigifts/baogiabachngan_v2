import { and, eq, gt, inArray, ne } from 'drizzle-orm';
import type { Router } from '../core/http/router.ts';
import { json } from '../core/http/router.ts';
import { AppError } from '../core/errors.ts';
import type { SessionState, StaffEnv } from '../modules/staff/api/auth-routes.ts';
import { can } from '../modules/staff/domain/permissions.ts';
import { warehouses } from '../modules/catalog/schema.ts';
import { hiddenStockWarehouses, readCatalogStock } from '../modules/catalog/api/stock-source.ts';
import { quotations } from '../modules/quotes/schema.ts';
import { quotationPredicate } from '../modules/quotes/api/department-access.ts';
import { salesContracts, salesOrders, stockHolds } from '../modules/sales/schema.ts';
import { orderScopeFor } from '../modules/sales/api/routes.ts';
import { orderHolds } from '../modules/sales/api/hold-routes.ts';
import { packingCommitments, type LineHold } from '../modules/sales/api/packing-commitments.ts';
import { visibleHeld } from './product-stock-detail.ts';

// One read-only snapshot per search page. Aggregate stock visibility does not grant document access.
export function registerQuickHolds(router: Router<StaffEnv>) {
  router.get('/inventory/lookup/holds', async c => {
    const skus = [...new Set(c.url.searchParams.getAll('sku'))];
    if (!skus.length || skus.length > 30 || skus.some(s => !s || s.length > 160))
      throw new AppError(400, 'Cần từ 1 đến 30 mã hàng.');
    const m = (c.state.session as SessionState).member;
    const detail = skus.length === 1 && c.url.searchParams.get('docs') === '1';
    const items = await c.env.db.transaction(async tx => {
      const lineHolds: LineHold[] = [];
      const all = await tx.select({id:warehouses.id,name:warehouses.name}).from(warehouses)
        .where(and(eq(warehouses.kind,'stock'),eq(warehouses.active,true)));
      const hidden = await hiddenStockWarehouses(tx,m);
      const names = new Map(all.filter(w=>!hidden.has(w.id)).map(w=>[w.id,w.name]));
      const visible = new Set(names.keys());
      const stock = visible.size === all.length ? [] : await readCatalogStock(tx,skus,m);
      const quotes = await tx.select({sku:stockHolds.sku,qty:stockHolds.qty,id:stockHolds.quoteId,expiresAt:stockHolds.expiresAt})
        .from(stockHolds).where(and(inArray(stockHolds.sku,skus),eq(stockHolds.status,'active'),gt(stockHolds.expiresAt,new Date().toISOString())));
      const orders = await orderHolds(tx,skus,undefined,undefined,true,lineHolds);
      const plans = await packingCommitments(tx,skus,orders,lineHolds);
      const ids = [...new Set([...orders,...plans].map(x=>x.orderId))];
      const allowed = new Map(detail && ids.length && (can(m,'page.orders') || can(m,'page.contracts'))
        ? (await tx.select({id:salesOrders.id,no:salesOrders.orderNo,contractNo:salesContracts.contractNo}).from(salesOrders)
          .leftJoin(salesContracts,and(eq(salesContracts.orderId,salesOrders.id),ne(salesContracts.status,'cancelled')))
          .where(and(inArray(salesOrders.id,ids),orderScopeFor(m)))).map(o=>[o.id,o]) : []);
      const readable = new Map(detail && quotes.length && can(m,'page.quotes')
        ? (await tx.select({id:quotations.id,no:quotations.quoteNo}).from(quotations)
          .where(and(inArray(quotations.id,quotes.map(q=>q.id)),quotationPredicate(m)))).map(q=>[q.id,q.no]) : []);
      return skus.map(sku=>{
        const q = quotes.filter(x=>x.sku===sku), o = orders.filter(x=>x.sku===sku), p = plans.filter(x=>x.sku===sku);
        const held = visibleHeld(all,visible,stock.filter(x=>x.sku===sku),q,o,p);
        const docs: {kind:string;id:string;no:string;qty:number;warehouseId:string|null;warehouse?:string;expiresAt?:string}[] = [];
        // A shared reservation can be only partly attributable to the visible warehouses.
        const shared = visible.size > 0 && visible.size === all.length;
        if(shared) for(const x of q) {
          const no=readable.get(x.id);
          if(no) docs.push({kind:'quotes',id:x.id,no,qty:x.qty,warehouseId:null,expiresAt:x.expiresAt});
        }
        function add(id:string,warehouseId:string|null,qty:number) {
          const order=allowed.get(id);
          if(!order)return;
          const {no,contractNo}=order, kind=contractNo?'contracts':'orders';
          if(!no || !can(m,'page.'+kind) || !(qty>0) || (warehouseId ? !visible.has(warehouseId) : !shared)) return;
          const prior=docs.find(d=>d.id===id && d.kind===kind && d.warehouseId===warehouseId);
          if(prior) prior.qty+=qty;
          else docs.push({kind,id,no:contractNo||no,qty,warehouseId,warehouse:warehouseId?names.get(warehouseId):undefined});
        }
        for(const x of o) add(x.orderId,x.unassigned?null:x.warehouseId,x.qty);
        for(const x of p) add(x.orderId,x.warehouseId,x.extra);
        return {sku,held:Math.round(held*1000)/1000,docs};
      });
    },{isolationLevel:'repeatable read',accessMode:'read only'});
    return json({items});
  },'business');
}

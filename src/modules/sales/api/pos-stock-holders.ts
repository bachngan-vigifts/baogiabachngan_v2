import { and, asc, eq, gt } from 'drizzle-orm';
import { json, type Router, type RouteContext } from '../../../core/http/router.ts';
import { AppError } from '../../../core/errors.ts';
import type { StaffEnv, SessionState } from '../../staff/api/auth-routes.ts';
import { quotations } from '../../quotes/schema.ts';
import { stockHolds } from '../schema.ts';
import { orderHolds } from './hold-routes.ts';
import { posPermission, posText, quoteHoldShare, type PosDb } from './pos-store.ts';
import { sellRegister } from './pos-register-scope.ts';

export type PosStockHolder = { kind: 'quote' | 'order' | 'pos'; ref: string; customer: string; qty: number; expiresAt: string | null };

/**
 * Ai đang giữ một mã tại kho bán của quầy – cùng cách tính với reservedBySku (POS trừ "đang giữ" theo đúng số này).
 * `here`: đơn / bill giữ thẳng tại kho này. `shared`: báo giá treo tồn và đơn chưa gắn kho – giữ trên tổng tồn mọi kho;
 * kho quầy chỉ gánh `sharedHere` = phần các kho khác không còn chỗ trống để che. Chỉ đọc.
 */
export async function posStockHolders(db: PosDb, sku: string, warehouseId: string) {
  const now = new Date().toISOString();
  const [quotes, orders] = await Promise.all([
    db.select({ qty: stockHolds.qty, expiresAt: stockHolds.expiresAt, quoteNo: quotations.quoteNo, customer: quotations.customer })
      .from(stockHolds).innerJoin(quotations, eq(quotations.id, stockHolds.quoteId))
      .where(and(eq(stockHolds.sku, sku), eq(stockHolds.status, 'active'), gt(stockHolds.expiresAt, now)))
      .orderBy(asc(stockHolds.expiresAt)).limit(200),
    orderHolds(db, [sku], warehouseId, undefined, true),
  ]);
  const orderRow = (o: (typeof orders)[number]): PosStockHolder => ({
    kind: o.timed ? 'pos' : 'order', ref: o.contractNo || o.orderNo, customer: o.customer || '', qty: Number(o.qty) || 0, expiresAt: null,
  });
  const here = orders.filter(o => !o.unassigned && Number(o.qty) > 0).map(orderRow);
  const shared: PosStockHolder[] = [
    ...quotes.filter(q => Number(q.qty) > 0).map(q => ({ kind: 'quote' as const, ref: q.quoteNo, customer: q.customer || '', qty: Number(q.qty), expiresAt: q.expiresAt })),
    ...orders.filter(o => o.unassigned && Number(o.qty) > 0).map(orderRow),
  ];
  const sharedTotal = shared.reduce((t, h) => t + h.qty, 0);
  const sharedHere = sharedTotal > 0 ? (await quoteHoldShare(db, [{ sku, qty: sharedTotal }], warehouseId, orders)).get(sku) ?? 0 : 0;
  const total = here.reduce((t, h) => t + h.qty, 0) + Math.max(0, sharedHere);
  return { sku, here, shared, sharedTotal, sharedHere: Math.max(0, sharedHere), total };
}

export function registerPosStockHolderRoutes(router: Router<StaffEnv>) {
  router.get('/pos/stock-holders', async (c: RouteContext<StaffEnv>) => {
    posPermission((c.state.session as SessionState).member);
    const sku = posText(c.url.searchParams.get('sku'), 120);
    if (!sku) throw new AppError(400, 'Thiếu mã hàng.');
    const register = await sellRegister(c, posText(c.url.searchParams.get('registerId')));
    if (!register.warehouseId) throw new AppError(409, 'Quầy chưa gắn kho bán.');
    return json(await posStockHolders(c.env.db, sku, register.warehouseId));
  }, 'business');
}

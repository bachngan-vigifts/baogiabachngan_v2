import { and, eq, gt, inArray } from 'drizzle-orm';
import type { AnyDb } from '../../../core/db/client.ts';
import { quotations, quoteLines } from '../../quotes/schema.ts';
import { salesOrders } from '../../sales/schema.ts';

type Db = AnyDb | Parameters<Parameters<AnyDb['transaction']>[0]>[0];
interface Line { sku: string; price: number | null; sources: { type: string; id: string }[] }

/**
 * Giá mua lấy từ báo giá đã duyệt: dòng đơn mua chưa có giá mà có nguồn là báo giá (hoặc đơn hàng / HĐKT sinh từ báo giá)
 * → điền giá nhập (giá vốn, sau CK mua vào, chưa VAT) đã nhập trên báo giá.
 * Chỉ điền khi mọi nguồn của dòng cho cùng một giá > 0; giá lệch nhau hoặc thiếu thì để trống cho Manager nhập khi duyệt.
 * Không bao giờ ghi đè giá đã có. Giá này ẩn với người không xem được giá mua (lọc ở phần hiển thị đơn mua).
 * Trả về các mã đã điền để ghi lịch sử đơn.
 */
export async function fillPricesFromQuotes(db: Db, lines: Line[]): Promise<string[]> {
  const pending = lines.filter(l => l.price === null && l.sources.some(s => s.type === 'quote' || s.type === 'order'));
  if (!pending.length) return [];
  const orderIds = [...new Set(pending.flatMap(l => l.sources.filter(s => s.type === 'order').map(s => s.id)))];
  const orderQuote = new Map((orderIds.length ? await db.select({ id: salesOrders.id, quoteId: salesOrders.quoteId }).from(salesOrders).where(inArray(salesOrders.id, orderIds)) : [])
    .map(o => [o.id, o.quoteId]));
  const quoteOf = (s: { type: string; id: string }) => s.type === 'quote' ? s.id : s.type === 'order' ? orderQuote.get(s.id) ?? null : null;
  const quoteIds = [...new Set(pending.flatMap(l => l.sources.map(quoteOf)).filter((id): id is string => !!id))];
  if (!quoteIds.length) return [];
  const rows = await db.select({ quoteId: quoteLines.quoteId, sku: quoteLines.sku, cost: quoteLines.costPrice }).from(quoteLines)
    .innerJoin(quotations, eq(quotations.id, quoteLines.quoteId))
    .where(and(inArray(quoteLines.quoteId, quoteIds), eq(quotations.approvalStatus, 'approved'), gt(quoteLines.costPrice, 0)));
  // Một báo giá có thể có nhiều dòng cùng mã: chỉ dùng khi các dòng cùng giá.
  const costs = new Map<string, Set<number>>();
  for (const r of rows) { const k = r.quoteId + ':' + r.sku.toLowerCase(); costs.set(k, (costs.get(k) ?? new Set()).add(r.cost)); }
  const filled: string[] = [];
  for (const l of pending) {
    const found = new Set<number>(); let missing = false;
    for (const s of l.sources) {
      if (s.type !== 'quote' && s.type !== 'order') continue;
      const q = quoteOf(s), set = q ? costs.get(q + ':' + l.sku.toLowerCase()) : undefined;
      if (!set) { missing = true; break; }
      for (const v of set) found.add(v);
    }
    if (missing || found.size !== 1) continue;
    l.price = [...found][0]!;
    filled.push(l.sku);
  }
  return filled;
}

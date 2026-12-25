import type { AnyDb } from '../core/db/client.ts';
import type { Router } from '../core/http/router.ts';
import { json } from '../core/http/router.ts';
import type { StaffEnv } from '../modules/staff/api/auth-routes.ts';
import { salesSapoFallbackItems } from '../modules/sales/api/sapo-push-tracking.ts';
import { receiptSapoFallbackItems } from '../modules/suppliers/api/receipt-sapo-fallback.ts';

/**
 * LUỒNG DỰ PHÒNG khi Madam Sen (n8n → OpenClaw) không tạo được đơn / phiếu Sapo (docs/DONG-BO-SAPO.md mục 4).
 * Chỉ đọc, xác thực bằng token `sapo-sync`: trả các chứng từ cần người / trợ lý tạo thay trên Sapo, kèm đúng payload đã giao Madam Sen.
 * Tạo xong báo về bằng các callback sẵn có (`/integrations/sapo/order-status`, `/integrations/sapo/goods-receipt-result`).
 */
export const FALLBACK_STALE_MINUTES = 30;

export async function sapoFallbackQueue(db: AnyDb, now = Date.now(), staleMinutes = FALLBACK_STALE_MINUTES) {
  const cutoff = new Date(now - staleMinutes * 60_000).toISOString();
  const [sales, receipts] = await Promise.all([salesSapoFallbackItems(db, cutoff), receiptSapoFallbackItems(db, cutoff)]);
  const items = [...sales, ...receipts].sort((a, b) => a.since.localeCompare(b.since));
  return { generatedAt: new Date(now).toISOString(), staleMinutes, count: items.length, items };
}

export function registerSapoFallbackQueue(router: Router<StaffEnv>) {
  router.get('/integrations/sapo/fallback-queue', async c => {
    const raw = Number(c.url.searchParams.get('staleMinutes'));
    const stale = Number.isFinite(raw) && raw >= 5 && raw <= 24 * 60 ? Math.floor(raw) : FALLBACK_STALE_MINUTES;
    return json(await sapoFallbackQueue(c.env.db as AnyDb, Date.now(), stale));
  }, 'sapo-sync');
}

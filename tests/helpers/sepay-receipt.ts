import { customerPayments, salesOrders } from '../../src/modules/sales/schema.ts';
import { eq } from 'drizzle-orm';

/**
 * Phiếu thu chuyển khoản như đối soát SePay tạo ra. API ghi thu tay không còn nhận chuyển khoản,
 * nên test cần khoản CK làm dữ liệu nền thì ghi thẳng phiếu thu nguồn SePay.
 */
export async function sepayReceipt(
  db: any,
  orderId: string,
  amount: number,
  opts: { paidAt?: string; createdBy?: string; reference?: string; id?: string; voidedAt?: string | null } = {},
) {
  const [o] = await db.select({ customerId: salesOrders.customerId, createdBy: salesOrders.createdBy }).from(salesOrders).where(eq(salesOrders.id, orderId));
  const id = opts.id ?? crypto.randomUUID();
  await db.insert(customerPayments).values({
    id,
    orderId,
    customerId: o?.customerId ?? null,
    amount,
    paidAt: opts.paidAt ?? new Date().toISOString().slice(0, 10),
    method: 'transfer',
    reference: opts.reference ?? 'SePay test',
    paymentSource: 'sepay_auto',
    createdBy: opts.createdBy ?? o?.createdBy,
    createdAt: new Date().toISOString(),
  });
  return id;
}

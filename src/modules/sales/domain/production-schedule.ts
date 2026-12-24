/**
 * Hạn từng bước trước ngày giao dự kiến (đề xuất "Tinh gọn quy trình đơn hàng và HĐKT" › mục 2, lịch mẫu giao 30/12):
 * nguồn hàng về trước 2 ngày (kịp hạn), duyệt mẫu xong trước 6 ngày, sản xuất / gia công xong trước 3 ngày.
 * Hàm thuần; không có ngày giao thì không có hạn (không đoán).
 */
export const LEAD_DAYS = { source: 2, sample: 6, production: 3 } as const;
export type LeadStep = keyof typeof LEAD_DAYS;

export function stepDue(step: LeadStep, deliveryDate: string | null | undefined): string | null {
  if (!deliveryDate || !/^\d{4}-\d{2}-\d{2}$/.test(deliveryDate)) return null;
  return new Date(Date.parse(deliveryDate + 'T00:00:00Z') - LEAD_DAYS[step] * 86_400_000).toISOString().slice(0, 10);
}

/** Trễ: đã qua hạn mà bước chưa xong. */
export const isLate = (due: string | null, today: string) => !!due && due < today;

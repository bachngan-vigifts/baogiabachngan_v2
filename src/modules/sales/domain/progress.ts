import { stepDue, validDeliveryDay } from './production-schedule.ts';
import { PROGRESS_STAGES } from './statuses.ts';

/**
 * TIẾN TRÌNH SẢN PHẨM của đơn / HĐKT – hàm thuần. Mỗi bước tự xong theo chứng từ / công việc, hoặc Manager bấm xong nhanh:
 *  - Duyệt:      đơn / HĐKT đã được Manager duyệt (không còn nháp);
 *  - Xuất kho:   kho xác nhận phiếu đóng gói, hoặc POS tại quầy đã giao và có xuất trực tiếp đủ từng mã;
 *  - In mẫu:     (chỉ đơn có phí in) việc "In mẫu" được hoàn thành;
 *  - Sản xuất:   (chỉ đơn có phí in) việc "Sản xuất" được hoàn thành;
 *  - Giao hàng:  đơn đã giao đủ.
 * Bước hiện tại = bước đầu tiên chưa xong.
 */
export type ProgressStage = typeof PROGRESS_STAGES[number];
export type MarkSource = 'task' | 'manual';
export interface ProgressMark { source: MarkSource; at: string; byName?: string | null }

const STEP: Record<ProgressStage, { label: string; doing: string }> = {
  approve: { label: 'Duyệt', doing: 'Đợi duyệt' },
  export: { label: 'Xuất kho', doing: 'Chờ xuất kho' },
  sample: { label: 'In mẫu', doing: 'Đang in mẫu' },
  production: { label: 'Sản xuất', doing: 'Đang sản xuất' },
  delivered: { label: 'Giao hàng', doing: 'Đang giao hàng' },
};

export const UNTRACKED_LABEL = 'Không quản lý tồn';

/** Các bước áp dụng cho đơn: đơn không có phí in thì bỏ In mẫu / Sản xuất. */
export const stagesFor = (printing: boolean): ProgressStage[] => PROGRESS_STAGES.filter(s => printing || (s !== 'sample' && s !== 'production'));

export function orderProgress(i: { status: string; packed: boolean; directExported?: boolean; physicalExportRequired?: boolean; untracked?: boolean; expectedDeliveryDate?: string | null; printing: boolean; marks: Partial<Record<ProgressStage, ProgressMark>> }) {
  // Đơn Sale không quản lý tồn: bước kho tự xong, không bao giờ chặn giao (docs/SALE-KHONG-QUAN-LY-TON.md).
  const exportReady = !!(i.untracked || i.packed || i.directExported);
  const deliveryBlocked = !i.untracked && !!i.physicalExportRequired && !exportReady;
  const reconciliationRequired = i.status !== 'cancelled' && deliveryBlocked && (i.status === 'delivered' || !!i.marks.delivered);
  const auto: Partial<Record<ProgressStage, boolean>> = {
    approve: i.status !== 'draft' && i.status !== 'cancelled',
    export: exportReady,
    delivered: i.status === 'delivered' && !deliveryBlocked,
  };
  const stages = stagesFor(i.printing).map(key => {
    const mark = ((key==='export'||key==='approve')&&i.physicalExportRequired&&!i.untracked)||(key==='delivered'&&deliveryBlocked)?null:i.marks[key] ?? null, byDoc = !!auto[key];
    // Hạn bước (production-schedule.ts): duyệt mẫu / sản xuất trước ngày giao; giao hàng = ngày giao dự kiến. Không có ngày giao thì không có hạn.
    const due = key==='sample' ? stepDue('sample',i.expectedDeliveryDate) : key==='production' ? stepDue('production',i.expectedDeliveryDate) : key==='delivered' ? validDeliveryDay(i.expectedDeliveryDate) : null;
    return { key, due, label: key==='export'&&i.untracked ? UNTRACKED_LABEL : STEP[key].label, done: byDoc || !!mark, by: byDoc ? 'auto' as const : mark?.source ?? null, at: byDoc ? null : mark?.at ?? null, byName: byDoc ? null : mark?.byName ?? null };
  });
  const current = i.status === 'cancelled' ? null : stages.find(s => !s.done)?.key ?? null;
  const label = i.status === 'cancelled' ? 'Đã huỷ' : current ? STEP[current].doing : 'Đã giao hàng';
  // Nhắc song song, giữ nguyên bước hiện tại và điều kiện xuất kho.
  const sampleReminder = current === 'export' && ['confirmed','delivering'].includes(i.status)
    && i.printing && !i.marks.sample && !reconciliationRequired
    ? {due:stepDue('sample',i.expectedDeliveryDate), message:'Phối hợp với Kho hoặc Mua hàng để chuẩn bị mẫu hoặc đối chiếu bằng chứng duyệt mẫu. Không cần xuất cả đơn để lấy mẫu.'}
    : null;
  return { sampleReminder, physicalExportRequired:!i.untracked&&!!i.physicalExportRequired, untracked:!!i.untracked, reconciliationRequired, stages, current, label, printing: i.printing, done: !current && i.status !== 'cancelled' };
}
export type OrderProgress = ReturnType<typeof orderProgress>;

/** Bấm "xong đến bước X": X và mọi bước áp dụng đứng trước X (chưa xong) – lối tắt của Manager. */
export function stagesUpTo(printing: boolean, stage: ProgressStage | 'all'): ProgressStage[] {
  const list = stagesFor(printing);
  return stage === 'all' ? list : list.slice(0, list.indexOf(stage) + 1);
}

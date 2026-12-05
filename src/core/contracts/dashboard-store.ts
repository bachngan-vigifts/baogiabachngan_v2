import type { AnyDb } from '../db/client.ts';

/** Một mốc thưởng DS chung cửa hàng: đạt `at` đồng (DS CRM + POS; `strict` = phải vượt) thì quỹ thưởng chung bằng `rate` × DS. */
export interface DashboardStoreTier { at: number; rate: number; strict: boolean }
export interface DashboardStoreMember {
  id: string; name: string; active: boolean;
  /** Cửa hàng trưởng của cửa hàng này. */
  storeManager: boolean;
  /** DS CRM net (đơn đã duyệt, cùng cách tính bảng lương) và DS POS các ca người này mở. */
  crm: number; pos: number; total: number;
  bonusWeight:number; bonusAmount:number;
}
export interface DashboardStore {
  key: 'bn' | 'lock'; registerId: string; name: string;
  target: number; revenue: number; crm: number; pos: number;
  reconciled?: { revenue: number; source: string; recordedAt: string | null };
  /** Số đơn chưa đối chiếu được (DS có thể còn thay đổi). */
  issues: number;
  bonusMode: 'threshold' | 'tiers'; tiers: DashboardStoreTier[];
  /** Tỷ lệ và quỹ thưởng CHUNG; mỗi người nhận phần phân bổ theo hệ số vị trí. */
  rate: number;
  bonusFund:number; totalWeight:number;
  members: DashboardStoreMember[];
  /** Đối chiếu DS theo ngày giao thành công (chưa áp vào thưởng); null khi tháng chưa áp dụng. */
  delivered?: { revenue: number; crm: number; pos: number; from: string } | null;
}
export interface DashboardStoreBoard { month: string; policyMonth: string; stores: DashboardStore[] }
/** App lắp từ HR + bán hàng: cùng công thức thưởng DS cửa hàng của bảng lương; dashboard không import HR. */
export type DashboardStoreOf = (db: AnyDb, month: string) => Promise<DashboardStoreBoard | null>;

type StoreIdentity = Pick<DashboardStore, 'key' | 'registerId'>;
export type StoreScopeOf = (db: AnyDb, month: string, memberId: string | null) => Promise<StoreIdentity[]>;
export type StoreReconciliationsOf = (db: AnyDb, month: string, stores: StoreIdentity[]) =>
  Promise<Partial<Record<DashboardStore['key'], NonNullable<DashboardStore['reconciled']>>>>;

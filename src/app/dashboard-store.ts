import { and, desc, lte, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import type { DashboardStore, DashboardStoreOf, StoreScopeOf, StoreReconciliationsOf } from '../core/contracts/dashboard-store.ts';
import { teamPayrollBreakdown } from './team-payroll-revenues.ts';
import { deliveredRevenue } from './delivered-revenue.ts';
import { auditLogs } from '../core/db/schema.ts';
import { salesPayrollTeamSources } from '../modules/sales/team-payroll-schema.ts';
import { hrSalaryProfiles } from '../modules/hr/schema.ts';
import { defaultProfileFor } from '../modules/hr/domain/payroll.ts';
import { groupMonthOf, paramsFor } from '../modules/hr/api/payroll-data.ts';
import { monthRange, storeBonusRate, storeBonusTiers } from '../modules/hr/domain/payroll.ts';
import { salesOrders } from '../modules/sales/schema.ts';
import { posRegisters, posShifts } from '../modules/sales/pos-schema.ts';
import { employees } from '../modules/staff/schema.ts';
import { storeManagers } from '../modules/store/schema.ts';

/**
 * Doanh số chung từng cửa hàng cho Tổng quan: tổng lấy đúng nguồn bảng lương (CRM của nhóm lương + POS của quầy), mốc và
 * tỷ lệ thưởng theo tham số lương của tháng. Chi tiết từng người: DS CRM của người đó + DS POS các ca người đó mở.
 * Không trả lương; thưởng tạm tính theo cùng phân bổ hệ số vị trí với bảng lương.
 */
export const dashboardStoreOf: DashboardStoreOf = async (db, month) => {
  const team = await teamPayrollBreakdown(db, month);
  if (!team) return null;
  const { facts } = team, from = monthRange(month).from;
  const next = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 1)).toISOString().slice(0, 10);
  const registerIds = [facts.bn.registerId, facts.lock.registerId];
  const [{ params }, registers, pos, managers, delivered] = await Promise.all([
    paramsFor(db, month),
    db.select({ id: posRegisters.id, name: posRegisters.name }).from(posRegisters).where(inArray(posRegisters.id, registerIds)),
    // Cùng điều kiện đơn POS với DS cửa hàng của bảng lương, chia theo người mở ca.
    db.select({ registerId: posShifts.registerId, memberId: posShifts.memberId, revenue: sql<number>`coalesce(sum(${salesOrders.subtotal}),0)`.mapWith(Number) })
      .from(salesOrders).innerJoin(posShifts, eq(posShifts.id, salesOrders.shiftId))
      .where(and(eq(salesOrders.channel, 'pos'), inArray(salesOrders.status, ['confirmed', 'delivering', 'delivered']), gte(salesOrders.orderDate, from), lt(salesOrders.orderDate, next), inArray(posShifts.registerId, registerIds)))
      .groupBy(posShifts.registerId, posShifts.memberId),
    db.select({ registerId: storeManagers.registerId, memberId: storeManagers.memberId }).from(storeManagers).where(inArray(storeManagers.registerId, registerIds)),
    deliveredRevenue(db, month),
  ]);
  const ids = [...new Set([...team.members.map(m => m.id), ...pos.map(p => p.memberId), ...managers.map(m => m.memberId)])];
  const people = ids.length ? await db.select({ id: employees.id, name: employees.name, active: employees.active, deletedAt: employees.deletedAt }).from(employees).where(inArray(employees.id, ids)) : [];
  const person = new Map(people.map(p => [p.id, p]));
  const stores: DashboardStore[] = [];
  for (const key of ['bn', 'lock'] as const) {
    const t = facts[key], reg = registers.find(r => r.id === t.registerId);
    if (!reg) continue;
    const manager = managers.find(m => m.registerId === t.registerId)?.memberId;
    const rows = new Map<string, { crm: number; pos: number }>();
    for (const m of team.members) if (m.group === key) rows.set(m.id, { crm: m.crm, pos: 0 });
    for (const p of pos) if (p.registerId === t.registerId) { const r = rows.get(p.memberId) ?? { crm: 0, pos: 0 }; r.pos += p.revenue; rows.set(p.memberId, r); }
    if (manager && !rows.has(manager)) rows.set(manager, { crm: 0, pos: 0 });
    const members = [...rows].flatMap(([id, r]) => {
      const e = person.get(id);
      // Tài khoản đã xoá chỉ hiện khi có doanh số trong tháng.
      if (!e || (e.deletedAt && !r.crm && !r.pos)) return [];
      return [{ id, name: e.name, active: e.active && !e.deletedAt, storeManager: id === manager, crm: r.crm, pos: r.pos, total: r.crm + r.pos }];
    }).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'vi'));
    const bonus=facts.bonuses[key];
    const { tiers } = storeBonusTiers(params, key, facts.bonusMode, facts.target);
    const rate = storeBonusRate(params, t.revenue, facts.target);
    stores.push({ key, registerId: t.registerId, name: reg.name, target: facts.target, revenue: t.revenue, crm: t.crm, pos: t.pos, issues: t.issues,
      bonusMode: facts.bonusMode, tiers, rate, bonusFund:bonus.fund,totalWeight:bonus.totalWeight, members:members.map(m=>{const s=bonus.shares.find(s=>s.id===m.id);return {...m,bonusWeight:s?.weight??0,bonusAmount:s?.amount??0};}),
      delivered: delivered.active && delivered.stores ? { revenue: delivered.stores[key].delivered, crm: delivered.stores[key].crm, pos: delivered.stores[key].pos, from: delivered.fromMonth! } : null });
  }
  return { month, policyMonth: facts.policyMonth, stores };
};

// Restrict even a warm order snapshot to the current registers and viewer assignments.
export const storeScopeOf: StoreScopeOf = async (db, month, memberId) => {
  const [config] = await db.select().from(salesPayrollTeamSources).where(lte(salesPayrollTeamSources.effectiveMonth, month))
    .orderBy(desc(salesPayrollTeamSources.effectiveMonth)).limit(1);
  if (!config || config.bnRegisterId === config.lockRegisterId) return [];
  const stores = [{ key: 'bn' as const, registerId: config.bnRegisterId }, { key: 'lock' as const, registerId: config.lockRegisterId }];
  if (!memberId) return stores;
  const from = monthRange(month).from, next = new Date(Date.UTC(+month.slice(0,4), +month.slice(5), 1)).toISOString().slice(0,10);
  const [[member], [profile], managed, sold] = await Promise.all([
    db.select({ positionId: employees.positionId }).from(employees).where(eq(employees.id, memberId)),
    db.select({ group: hrSalaryProfiles.payrollGroup }).from(hrSalaryProfiles)
      .where(and(eq(hrSalaryProfiles.memberId, memberId), lte(hrSalaryProfiles.effectiveMonth, month))).orderBy(desc(hrSalaryProfiles.effectiveMonth)).limit(1),
    db.select({ id: storeManagers.registerId }).from(storeManagers).where(eq(storeManagers.memberId, memberId)),
    db.selectDistinct({ id: posShifts.registerId }).from(posShifts).innerJoin(salesOrders, eq(salesOrders.shiftId, posShifts.id))
      .where(and(eq(posShifts.memberId, memberId), eq(salesOrders.channel, 'pos'), inArray(salesOrders.status, ['confirmed','delivering','delivered']),
        gte(salesOrders.orderDate, from), lt(salesOrders.orderDate, next))),
  ]);
  if (!member) return [];
  const group = profile?.group ?? defaultProfileFor(member.positionId).payrollGroup;
  return stores.filter(s => s.key === group || [...managed,...sold].some(r => r.id === s.registerId));
};

export const storeReconciliationsOf: StoreReconciliationsOf = async (db, month, stores) => {
  const saved = await groupMonthOf(db, month);
  const result: Awaited<ReturnType<StoreReconciliationsOf>> = {};
  for (const {key, registerId} of stores) {
    if (!(key === 'lock' ? saved.lockReconciled : saved.bnReconciled)) continue;
    const revenue = key === 'lock' ? saved.lockRevenue : saved.bnRevenue;
    const [last, previous] = await db.select({ at: auditLogs.createdAt,
      register: sql<string>`(${auditLogs.data}::jsonb)->>'registerId'`,
      amount: sql<string>`(${auditLogs.data}::jsonb)->>'amount'` }).from(auditLogs)
      .where(and(eq(auditLogs.module,'hr'), eq(auditLogs.action,'hr-store-revenue-reconcile'), eq(auditLogs.entityType,'hr-payroll-month'),
        eq(auditLogs.entityId,month), sql`(${auditLogs.data}::jsonb)->>'group' = ${key}`))
      .orderBy(desc(auditLogs.createdAt)).limit(2);
    if (last && last.at !== previous?.at && last.register === registerId && last.amount === String(revenue)) {
      result[key] = { revenue, source: 'Đối soát doanh số tại tab Lương', recordedAt: last.at };
    }
  }
  return result;
};

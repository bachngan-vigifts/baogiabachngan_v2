import type {StoreManagerPayrollOf} from '../../../core/contracts/store-manager-payroll.ts';
import type {WarehouseBonusOf} from '../../../core/contracts/warehouse-bonus.ts';
import { lastStoreWrite, verifiedStoreEntry } from './store-reconciliation.ts';
import {payrollReportScores} from './payroll-data.ts';
import type { WeeklyReportPointsOf } from '../../../core/contracts/weekly-report.ts';
import { payrollEntry, registerQuickPayroll } from './quick-entry.ts';
import {registerRevenueTargets} from './revenue-target-routes.ts';
import {registerRevenueTargetRequests} from './revenue-target-request-routes.ts';
import {hasRevenueTargetHistory} from './revenue-target-data.ts';
import type {TeamRevenueOf,CrmFactsOf} from '../../../core/contracts/sales-payroll.ts';
import {payrollLock} from '../../../core/db/payroll-lock.ts';
import {reserveAwards,releaseAwards,payAwards} from './contract-bonuses.ts';
import { and, desc, eq, inArray, isNull,lt,lte,sql } from 'drizzle-orm';
import type { Router, RouteContext } from '../../../core/http/router.ts';
import { json, readJson } from '../../../core/http/router.ts';
import { AppError } from '../../../core/errors.ts';
import type { AnyDb } from '../../../core/db/client.ts';
import type { SessionState, StaffEnv } from '../../staff/api/auth-routes.ts';
import { employees } from '../../staff/schema.ts';
import { auditLogs } from '../../../core/db/schema.ts';
import { hrAdjustments, hrAttendance, hrPayrollInputs, hrPayrollMonths, hrPayrollSettings, hrPayslips, hrSalaryProfiles } from '../schema.ts';
import { PARAM_FIELDS, validateParams } from '../domain/params.ts';
import {
  ADJUSTMENT_KINDS, ATTENDANCE_STATUSES, DATE_RE, GROUP_DEDUCTION, GROUP_INCOME, GROUP_LABEL, HR_LIMITS, LINE_LABEL, PAYROLL_GROUPS,
  RESPONSIBILITY_MODES,isProbation,salaryKpiEligible, isMonth, monthRange, payrollPeriod,daysInMonth, vietQrUrl, normalizeBank,
} from '../domain/payroll.ts';
import { buildPayroll, groupMonthOf, paramsFor, payslipView, slipBank, type PayrollRow, type RevenueOf } from './payroll-data.ts';

export { payrollOf, type RevenueOf } from './payroll-data.ts';

type Ctx = RouteContext<StaffEnv>;
const actor = (c: Ctx) => (c.state.session as SessionState).member;
const nowIso = () => new Date().toISOString();

async function requireStoreSchema(db:AnyDb) {
    const [schema] = await db.select({columns:sql<number>`count(*)`.mapWith(Number)})
      .from(sql`pg_catalog.pg_attribute`)
      .where(sql`attrelid='hr_payroll_months'::regclass and not attisdropped and attname in ('bn_reconciled','lock_reconciled')`);
    if (schema?.columns !== 2) throw new AppError(503,'Chưa cập nhật cấu trúc dữ liệu đối soát doanh số cửa hàng.','STORE_RECONCILIATION_SCHEMA_PENDING');
}

// ---------------- Kiểm tra đầu vào
async function staffMember(db: AnyDb, id: string) {
  const [m] = await db.select({ id: employees.id, role: employees.role }).from(employees).where(and(eq(employees.id, id), isNull(employees.deletedAt))).limit(1);
  if (!m || m.role === 'customer' || m.role === 'supplier') throw new AppError(404, 'Không tìm thấy nhân viên.');
  return m.id;
}
const num = (v: unknown, label: string, max: number = HR_LIMITS.maxSalary) => {
  const n = v === '' || v === undefined || v === null ? 0 : Number(v);
  if (!Number.isFinite(n) || n < 0 || n > max) throw new AppError(400, `${label} không hợp lệ.`);
  return n;
};
/** Số tuỳ chọn: trống → null (lấy tự động). */
const optNum = (v: unknown, label: string, max: number = HR_LIMITS.maxSalary) => v === '' || v === undefined || v === null ? null : num(v, label, max);
/** Chỉ tiêu KPI riêng: trống → null (theo mức chung); không gửi → giữ giá trị cũ; số 0 / âm / quá lớn → lỗi (không coi là "đạt"). */
const kpiTarget = (v: unknown, prior: number | null | undefined, label: string) => {
  if (v === undefined) return prior ?? null;
  if (v === '' || v === null) return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0 || n > 1_000_000) throw new AppError(400, `${label} phải lớn hơn 0 (để trống nếu theo mức chung).`);
  return n;
};
/** Trường hồ sơ lương ghi vào nhật ký (trước → sau); tài khoản ngân hàng chỉ ghi "đã đổi", không ghi số. */
const SALARY_AUDIT_FIELDS = ['payrollGroup', 'positionLabel', 'baseSalary', 'capacityCoef', 'responsibilityMode', 'responsibility', 'mealAllowance', 'phoneAllowance', 'attendanceBonus',
  'kpiEnabled', 'fixedKpi', 'contractBonusEnabled', 'teamBonus', 'outputRate', 'revenueTarget', 'kpiNewCustomersTarget', 'kpiTransactionsTarget', 'kpiContractsTarget', 'insurance', 'note'] as const;
const KPI_TARGET_FIELDS = ['revenueTarget', 'kpiNewCustomersTarget', 'kpiTransactionsTarget', 'kpiContractsTarget'] as const;
const month = (v: unknown) => { if (!isMonth(v)) throw new AppError(400, 'Tháng không hợp lệ (YYYY-MM).'); return v; };
const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
const oneOf = <T extends string>(v: unknown, list: readonly T[], label: string, fallback: T): T => {
  if (v === undefined || v === null || v === '') return fallback;
  if (!(list as readonly unknown[]).includes(v)) throw new AppError(400, `${label} không hợp lệ.`);
  return v as T;
};
async function assertOpen(db: AnyDb, memberId: string, m: string) {
  const [slip] = await db.select({ status: hrPayslips.status }).from(hrPayslips).where(and(eq(hrPayslips.memberId, memberId), eq(hrPayslips.month, m))).limit(1);
  if (slip) throw new AppError(409, `Lương tháng ${m.slice(5)}/${m.slice(0, 4)} đã chốt. Mở lại phiếu lương trước khi sửa.`);
}
/** Lưu phiếu lương đã chốt: tổng + toàn bộ chi tiết (JSON). */
const slipValues = (row: PayrollRow, me: string, note: string) => ({
  memberId: row.member.id, status: 'confirmed' as const, payrollGroup: row.calc.group, workDays: row.calc.workDays,
  gross: row.calc.gross, deductionTotal: row.calc.deductionTotal, net: row.calc.net,
  data: JSON.stringify({ ...row.calc,snapshotVersion:2,calculationContext:row.context, bank: { code: row.profile.bankCode, account: row.profile.bankAccount, holder: row.profile.bankHolder } }),
  note, confirmedBy: me, confirmedAt: nowIso(),
});

/**
 * Lương – chỉ Manager (khu vực 'admin'). Nhân viên xem lương của chính mình ở trang chi tiết nhân viên.
 *  GET/PUT /hr/settings                          tham số lương công ty (áp dụng từ tháng)
 *  PUT     /hr/months/:month                     số liệu chung của nhóm: DS Bách Ngân, DS TB 6 tháng, DS team Lock, chi thưởng quý
 *  GET     /hr/payroll/:month                    bảng lương công ty (3 bảng + tổng hợp + chuyển khoản)
 *  POST    /hr/payroll/:month/confirm            chốt lương mọi người chưa chốt trong tháng
 *  PUT     /hr/members/:id/salary                hồ sơ lương áp dụng từ một tháng
 *  PUT     /hr/members/:id/inputs/:month         số liệu tháng (ngày công, tăng ca, DS, sản lượng, KPI CV, BHYT, TNCN, thưởng quý)
 *  PUT     /hr/members/:id/attendance/:month     chấm công nhiều ngày: { days: { 'YYYY-MM-DD': status | '' } }
 *  POST    /hr/members/:id/adjustments · DELETE /hr/adjustments/:adjId   thưởng khác, công tác, vi phạm, tạm ứng, tạm ứng điện thoại
 *  POST    /hr/members/:id/payslips/:month       chốt · POST …/paid đã trả · DELETE mở lại (chưa trả)
 */
export function registerHrRoutes(router: Router<StaffEnv>, deps: { revenueOf: RevenueOf;crmFactsOf?:CrmFactsOf;teamRevenueOf?:TeamRevenueOf;warehouseBonusOf?:WarehouseBonusOf;storeManagerPayrollOf?:StoreManagerPayrollOf;weeklyReportOf?:WeeklyReportPointsOf;
  /** Báo Manager khi nhân viên tự đổi tài khoản nhận lương (bơm từ app/router.ts – hr không phụ thuộc module thông báo). */
  onSelfBankChange?:(env:StaffEnv,member:{id:string;name:string})=>Promise<unknown> }) {
  registerQuickPayroll(router, deps);
  registerRevenueTargets(router);
  registerRevenueTargetRequests(router);
  const write=(fn:(c:Ctx)=>Promise<Response>)=>async(c:Ctx)=>c.env.db.transaction(async tx=>{await payrollLock(tx as any);return fn({...c,env:{...c.env,db:tx as any}});});
  router.get('/hr/settings', async c => {
    const m = c.url.searchParams.get('month'), db = c.env.db;
    const cur = await paramsFor(db, isMonth(m) ? m : new Date().toISOString().slice(0, 7));
    const versions = await db.select({ effectiveMonth: hrPayrollSettings.effectiveMonth, updatedAt: hrPayrollSettings.updatedAt }).from(hrPayrollSettings).orderBy(desc(hrPayrollSettings.effectiveMonth)).limit(36);
    return json({ ...cur, fields: PARAM_FIELDS, versions });
  }, 'admin');

  router.put('/hr/settings', write(async c => {
    const b = await readJson(c.req, 20_000), m = month(b.effectiveMonth), err = validateParams(b.params);
    if (err) throw new AppError(400, err);
    const previous=(await paramsFor(c.env.db,m)).params;
    const params = Object.fromEntries(PARAM_FIELDS.map(f => [f.key, Number((b.params as Record<string, unknown>)[f.key] ?? (/^(salesAutomation|saleKpiNet|contractBonus|contractStar|contractLiquidation)/.test(f.key)?previous[f.key]:f.value))]));
    const policyError=validateParams(params);if(policyError)throw new AppError(400,policyError);
    const row = { effectiveMonth: m, params: JSON.stringify(params), updatedBy: actor(c).id, updatedAt: nowIso() };
    await c.env.db.insert(hrPayrollSettings).values(row).onConflictDoUpdate({ target: hrPayrollSettings.effectiveMonth, set: { params: row.params, updatedBy: row.updatedBy, updatedAt: row.updatedAt } });
    return json({ ok: true });
  }), 'admin');

  router.put('/hr/months/:month/store-revenue/:group', write(async c => {
    const m = month(c.params.month), group = c.params.group;
    if (group !== 'lock' && group !== 'bn') throw new AppError(400, 'Cửa hàng hoặc kỳ chưa được mở đối soát.');
    const b = await readJson(c.req, 4000), amount = b.amount;
    if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount < 0 || amount > 1e13) throw new AppError(400, 'Doanh số không hợp lệ.');
    const reason = text(b.reason, HR_LIMITS.note);
    if (reason.length < 3) throw new AppError(400, 'Cần ghi lý do đối soát.');
    const db = c.env.db;
    await requireStoreSchema(db);
    const [locked] = await db.select({id:hrPayslips.memberId}).from(hrPayslips).where(and(eq(hrPayslips.month,m),eq(hrPayslips.payrollGroup,group))).limit(1);
    if (locked) throw new AppError(409, 'Cửa hàng đã có phiếu chốt. Nếu lần nhập cũ thiếu ID quầy, Manager cần đối chiếu hai nhật ký gốc để xác minh quầy.');
    const [prior] = await db.select().from(hrPayrollMonths).where(eq(hrPayrollMonths.month,m));
    const automatic = await deps.teamRevenueOf?.(db,m);
    const registerId=automatic?.[group].registerId;
    if(!registerId || registerId!==b.registerId) throw new AppError(409,'Quầy đã đổi hoặc chưa được cấu hình. Tải lại trước khi đối soát.','STORE_REGISTER_CHANGED');
    const field = group === 'lock' ? 'lockRevenue' : 'bnRevenue';
    const flag = group === 'lock' ? 'lockReconciled' : 'bnReconciled';
    const before = automatic?.[group].revenue ?? prior?.[field] ?? 0;
    if (before !== b.expected) throw new AppError(409, 'Doanh số đã đổi. Tải lại phiếu trước khi lưu.');
    const set = {[field]:amount,[flag]:true,updatedBy:actor(c).id,updatedAt:nowIso()};
    await db.insert(hrPayrollMonths).values({month:m,...set}).onConflictDoUpdate({target:hrPayrollMonths.month,set});
    await db.insert(auditLogs).values({id:crypto.randomUUID(),actorId:actor(c).id,module:'hr',action:'hr-store-revenue-reconcile',entityType:'hr-payroll-month',entityId:m,data:JSON.stringify({group,registerId,before,previousSaved:prior?.[flag]?prior[field]:null,amount,reason}),createdAt:set.updatedAt});
    return json({ok:true});
  }), 'admin');

  router.put('/hr/months/:month/store-revenue/:group/verify-register', write(async c => {
    if(actor(c).role!=='manager') throw new AppError(403,'Chỉ Manager được xác minh quầy.');
    const m=month(c.params.month), group=c.params.group, db=c.env.db;
    if(group!=='bn' && group!=='lock') throw new AppError(400,'Nhóm cửa hàng không hợp lệ.');
    await requireStoreSchema(db);
    const b=await readJson(c.req,4000);
    const conflict=()=>new AppError(409,'Manager cần đối chiếu nhật ký nhập doanh số và nhật ký cấu hình quầy gốc của kỳ. Nếu thiếu chứng cứ, chuyển quản trị rà soát.','STORE_REGISTER_PROOF_REQUIRED');
    const saved=await groupMonthOf(db,m), amount=group==='bn'?saved.bnRevenue:saved.lockRevenue;
    if(!(group==='bn'?saved.bnReconciled:saved.lockReconciled) || b.amount!==amount) throw conflict();
    const last=await lastStoreWrite(db,m,group);
    if(!last || last.id!==b.writeId || last.register!=null || last.amount!==String(amount)) throw conflict();
    const live=await deps.teamRevenueOf?.(db,m);
    if(!live || live[group].registerId!==b.registerId) throw conflict();
    // Only a same-period configuration has unambiguous precedence without replaying inherited configurations.
    // Select the latest event at the write instant, including ties, before comparing the supplied evidence.
    const [mapping,prior]=await db.select({id:auditLogs.id,at:auditLogs.createdAt,
      register:sql<string>`(${auditLogs.data}::jsonb)->'to'->>${group==='lock'?'lockRegisterId':'bnRegisterId'}`,
      period:sql<string>`(${auditLogs.data}::jsonb)->'to'->>'effectiveMonth'`
    }).from(auditLogs).where(and(eq(auditLogs.module,'hr'),eq(auditLogs.action,'hr-team-revenue-source-update'),
      eq(auditLogs.entityType,'hr-team-revenue-source'),eq(auditLogs.entityId,m),lte(auditLogs.createdAt,last.at)))
      .orderBy(desc(auditLogs.createdAt)).limit(2);
    if(!mapping || live.policyMonth!==m || mapping.id!==b.mappingId || mapping.at===last.at ||
       mapping.at===prior?.at || mapping.period!==m || mapping.register!==b.registerId) throw conflict();
    if(await verifiedStoreEntry(db,m,group,live[group].registerId,amount)) return json({ok:true,created:false});
    await db.insert(auditLogs).values({id:crypto.randomUUID(),actorId:actor(c).id,module:'hr',action:'hr-store-register-verified',
      entityType:'hr-payroll-month',entityId:m,data:JSON.stringify({group,registerId:b.registerId,amount,writeId:last.id,mappingId:mapping.id}),createdAt:nowIso()});
    return json({ok:true,created:true});
  }), 'admin');

  router.put('/hr/months/:month', write(async c => {
    const m = month(c.params.month), b = await readJson(c.req, 4_000);
    const prior=await groupMonthOf(c.env.db,m),automatic=deps.teamRevenueOf?await deps.teamRevenueOf(c.env.db,m):null;
    if((prior?.bnReconciled && b.bnRevenue!==undefined)||(prior?.lockReconciled && b.lockRevenue!==undefined))throw new AppError(409,'Dùng đối soát doanh số từng cửa hàng.');
    if(automatic&&(b.bnRevenue!==undefined||b.lockRevenue!==undefined||b.bnAvgRevenue!==undefined))throw new AppError(409,'Doanh số cửa hàng được tự tính từ CRM và POS. Tải lại trang.','TEAM_REVENUE_AUTOMATIC');
    for (const group of ['bn','lock'] as const) {
      const field = group==='bn'?'bnRevenue':'lockRevenue';
      if (b[field]===undefined || Number(b[field])===(prior?.[field]??0)) continue;
      const [locked]=await c.env.db.select({id:hrPayslips.memberId}).from(hrPayslips).where(and(eq(hrPayslips.month,m),eq(hrPayslips.payrollGroup,group))).limit(1);
      if(locked) throw new AppError(409,'Cửa hàng đã có phiếu lương chốt trong kỳ.');
    }
    const row = { month: m, bnRevenue: prior.bnReconciled?prior.bnRevenue:automatic?automatic.bn.revenue:num(b.bnRevenue??prior?.bnRevenue??0, 'DS Bách Ngân', 1e13), bnAvgRevenue: num(b.bnAvgRevenue??prior?.bnAvgRevenue??0, 'DS TB 6 tháng', 1e13), lockRevenue: prior.lockReconciled?prior.lockRevenue:automatic?automatic.lock.revenue:num(b.lockRevenue??prior?.lockRevenue??0, 'DS team Lock', 1e13),
      payQuarterBonus: b.payQuarterBonus === true, note: text(b.note, HR_LIMITS.note), updatedBy: actor(c).id, updatedAt: nowIso() };
    // Drizzle insert includes DEFAULT for all mapped columns, including flags absent before rollout.
    await c.env.db.execute(sql`insert into ${hrPayrollMonths}
      (month,bn_revenue,bn_avg_revenue,lock_revenue,pay_quarter_bonus,note,updated_by,updated_at)
      values (${m},${row.bnRevenue},${row.bnAvgRevenue},${row.lockRevenue},${row.payQuarterBonus},${row.note},${row.updatedBy},${row.updatedAt})
      on conflict (month) do update set bn_revenue=excluded.bn_revenue,bn_avg_revenue=excluded.bn_avg_revenue,
      lock_revenue=excluded.lock_revenue,pay_quarter_bonus=excluded.pay_quarter_bonus,note=excluded.note,
      updated_by=excluded.updated_by,updated_at=excluded.updated_at`);
    return json({ ok: true });
  }), 'admin');

  router.get('/hr/payroll/:month', async c => {
    const b = await buildPayroll(c.env.db, month(c.params.month), deps.revenueOf,undefined,deps.crmFactsOf,false,deps.teamRevenueOf,deps.weeklyReportOf,deps.warehouseBonusOf,deps.storeManagerPayrollOf);
    const history = b.rows.length ? await c.env.db.select({memberId:hrSalaryProfiles.memberId,capacityCoef:hrSalaryProfiles.capacityCoef})
      .from(hrSalaryProfiles).where(and(inArray(hrSalaryProfiles.memberId,b.rows.map(r=>r.member.id)),lt(hrSalaryProfiles.effectiveMonth,b.month)))
      .orderBy(desc(hrSalaryProfiles.effectiveMonth)) : [];
    const previous = new Map<string,number>(); for(const h of history)if(!previous.has(h.memberId))previous.set(h.memberId,h.capacityCoef);
    const rows = b.rows.map(r => {
      const slip = payslipView(r);
      const { fromSnapshot: _f, ...bank } = slipBank(slip, r.profile); // phiếu chốt khi chưa có tài khoản → tài khoản hiện tại
      return { member: r.member, previousCapacityCoef: previous.get(r.member.id) ?? null, entry: payrollEntry(r, b.month), profile: { payrollGroup: r.profile.payrollGroup, positionLabel: r.profile.positionLabel, hasProfile: r.profile.effectiveMonth !== null,
          bankCode: r.profile.bankCode, bankAccount: r.profile.bankAccount, bankHolder: r.profile.bankHolder },
        reportScores:payrollReportScores(r,b.month,slip),payslip: { ...slip, bank }, qr: vietQrUrl(bank.code, bank.account, slip.net, b.month, bank.holder) };
    });
    // Tổng chỉ tính người đã có hồ sơ lương / phiếu đã chốt (người chưa có hồ sơ hiện riêng để Manager thiết lập).
    const counted = rows.filter(r => r.profile.hasProfile || r.payslip.status !== 'estimate');
    const totals = PAYROLL_GROUPS.map(g => { const list = counted.filter(r => r.payslip.group === g);
      return { group: g, label: GROUP_LABEL[g], people: list.length, gross: list.reduce((s, r) => s + r.payslip.gross, 0), deductions: list.reduce((s, r) => s + r.payslip.deductionTotal, 0), net: list.reduce((s, r) => s + r.payslip.net, 0) }; });
    return json({ period:payrollPeriod(b.month), month: b.month, params: b.params, paramsMonth: b.paramsMonth, groupMonth: b.groupMonth, quarter: b.quarter,confirmationHash:b.confirmationHash, rows, totals,
      columns: { income: Object.fromEntries(PAYROLL_GROUPS.map(g=>[g,rows.some(r=>r.payslip.group===g&&r.payslip.income.some(l=>l.key==='warehouseBonus'))?[...GROUP_INCOME[g],'warehouseBonus']:GROUP_INCOME[g]])), deductions: GROUP_DEDUCTION, labels: LINE_LABEL, groups: GROUP_LABEL } });
  }, 'admin');

  router.post('/hr/payroll/:month/confirm', write(async c => {
    const m=month(c.params.month),me=actor(c).id,body=await readJson(c.req,2000),db=c.env.db,b=await buildPayroll(db,m,deps.revenueOf,undefined,deps.crmFactsOf,true,deps.teamRevenueOf,deps.weeklyReportOf,deps.warehouseBonusOf,deps.storeManagerPayrollOf);
    const open=b.rows.filter(r=>!r.slip&&r.profile.effectiveMonth!==null);
    if(open.some(r=>r.calc.storeManagerBasis?.saleInPending))throw new AppError(409,'Còn CHT chưa duyệt căn cứ Sale-in / H_QL.','STORE_MANAGER_PENDING');
    if(open.some(r=>r.calc.storeManagerBasis?.responsibility.parts.some(p=>p.pending)))throw new AppError(409,'Cần đối chiếu phạm vi kiểm kho của quầy trước khi chốt lương.','STOCKTAKE_COVERAGE_PENDING');
    if(open.some(r=>r.calc.storeReconciliationPending))throw new AppError(409,'Manager cần kiểm tra nhật ký gốc để xác minh quầy của lần nhập trước khi chốt.','STORE_RECONCILIATION_PENDING');
    if(open.some(r=>r.calc.teamRevenueBasis?.issues))throw new AppError(409,'Doanh số team còn đơn chưa đối chiếu hoa hồng. Kiểm tra nguồn trước khi chốt.','TEAM_REVENUE_UNVERIFIED');
    if(open.some(r=>r.calc.kpiNetBasis?.issues&&(r.calc.kpi?.policy==='appsheet'||r.calc.kpiNetBasis.rate>0)))throw new AppError(409,'Có đơn chưa đối chiếu được hoa hồng khách hàng. Kiểm tra báo giá nguồn trước khi chốt lương.','KPI_NET_UNVERIFIED');
    if((body.confirmationHash!==undefined||open.some(r=>r.calc.salesCrm?.apply||r.calc.kpiNetBasis||r.calc.teamRevenueBasis||r.calc.warehouseBonusBasis||r.calc.storeManagerBasis||r.profile.registeredRevenueTarget!=null))&&body.confirmationHash!==b.confirmationHash)throw new AppError(409,'Số liệu lương đã đổi. Xem lại rồi chốt.','PAYROLL_CHANGED');
    for(const row of open){const runId=crypto.randomUUID();await db.insert(hrPayslips).values({...slipValues(row,me,''),data:JSON.stringify({...JSON.parse(slipValues(row,me,'').data),runId}),month:m});if(row.calc.salesCrm?.bonusApply??row.calc.salesCrm?.apply)await reserveAwards(db,row.member.id,m,runId,row.calc.salesCrm.awards);}
    return json({ok:true,confirmed:open.length});
  }), 'admin');

  /** Nhật ký sửa hồ sơ lương (Manager): trước → sau, người sửa, lý do. Không trả số tài khoản ngân hàng. */
  router.get('/hr/members/:id/salary-history', async c => {
    const db = c.env.db, id = await staffMember(db, c.params.id!);
    const rows = await db.select({ id: auditLogs.id, data: auditLogs.data, createdAt: auditLogs.createdAt, actorName: employees.name }).from(auditLogs)
      .leftJoin(employees, eq(employees.id, auditLogs.actorId))
      .where(and(eq(auditLogs.entityType, 'hr-salary-profile'), eq(auditLogs.entityId, id), eq(auditLogs.action, 'hr-salary-profile-update')))
      .orderBy(desc(auditLogs.createdAt)).limit(30);
    return json({ items: rows.map(r => { let d: any = {}; try { d = JSON.parse(r.data); } catch { /* bản ghi hỏng → bỏ chi tiết */ }
      return { id: r.id, at: r.createdAt, by: r.actorName ?? '', effectiveMonth: d.effectiveMonth ?? '', created: !!d.created, changes: d.changes ?? {}, bankChanged: !!d.bankChanged, selfService: !!d.selfService, reason: d.reason ?? '' }; }) });
  }, 'admin');

  router.put('/hr/members/:id/salary', write(async c => {
    const db = c.env.db, id = await staffMember(db, c.params.id!), b = await readJson(c.req, 6_000);
    const [person]=await db.select({positionId:employees.positionId}).from(employees).where(eq(employees.id,id));const eligible=salaryKpiEligible(person?.positionId);
    if(!eligible&&(b.kpiEnabled===true||b.fixedKpi!==undefined&&b.fixedKpi!==null&&b.fixedKpi!==''))throw new AppError(400,'Sale Admin chỉ theo dõi KPI trên Tổng quan, không áp dụng KPI vào lương; chỉ bật thưởng sao HĐKT và thưởng thanh lý.');
    const [prior]=await db.select().from(hrSalaryProfiles).where(and(eq(hrSalaryProfiles.memberId,id),lte(hrSalaryProfiles.effectiveMonth,month(b.effectiveMonth)))).orderBy(desc(hrSalaryProfiles.effectiveMonth)).limit(1);
    const legacyTarget=b.revenueTarget===undefined?prior?.revenueTarget??0:Math.round(num(b.revenueTarget,'Chỉ tiêu DS',1e13));
    if(legacyTarget!==(prior?.revenueTarget??0)&&await hasRevenueTargetHistory(db,id))throw new AppError(409,'Chỉ tiêu doanh số được quản lý ở bảng Đăng ký doanh số năm. Tải lại giao diện và sửa chỉ tiêu ở bảng năm.','REVENUE_TARGET_REGISTERED');
    const row = {
      memberId: id, effectiveMonth: month(b.effectiveMonth),
      payrollGroup: oneOf(b.payrollGroup, PAYROLL_GROUPS, 'Bảng lương', 'sale'), positionLabel: text(b.positionLabel, 60).toUpperCase(),
      baseSalary: Math.round(num(b.baseSalary, 'Lương cơ bản')), capacityCoef: num(b.capacityCoef, 'Hệ số năng lực', 100),
      responsibilityMode: oneOf(b.responsibilityMode, RESPONSIBILITY_MODES, 'Cách tính trách nhiệm', 'fixed'), responsibility: Math.round(num(b.responsibility, 'Trách nhiệm')),
      mealAllowance: b.mealAllowance !== false, phoneAllowance: Math.round(num(b.phoneAllowance, 'Phụ cấp điện thoại')), attendanceBonus: Math.round(num(b.attendanceBonus, 'Chuyên cần')),
      kpiEnabled: eligible&&b.kpiEnabled === true,fixedKpi:!eligible?null:b.fixedKpi===undefined?prior?.fixedKpi??null:optNum(b.fixedKpi,'KPI cố định',10),contractBonusEnabled:b.contractBonusEnabled===undefined?prior?.contractBonusEnabled??false:b.contractBonusEnabled===true, teamBonus: b.teamBonus === true, outputRate: num(b.outputRate, 'Đơn giá sản lượng'),
      revenueTarget: legacyTarget,
      kpiNewCustomersTarget: kpiTarget(b.kpiNewCustomersTarget, prior?.kpiNewCustomersTarget, 'Chỉ tiêu KH mới'),
      kpiTransactionsTarget: kpiTarget(b.kpiTransactionsTarget, prior?.kpiTransactionsTarget, 'Chỉ tiêu giao dịch'),
      kpiContractsTarget: kpiTarget(b.kpiContractsTarget, prior?.kpiContractsTarget, 'Chỉ tiêu số đơn hàng / HĐKT'),
      insurance: Math.round(num(b.insurance, 'BHXH')),
      ...normalizeBank(b),
      note: text(b.note, HR_LIMITS.note), updatedBy: actor(c).id, updatedAt: nowIso(),
    };
    if(row.payrollGroup!=='sale'&&(row.contractBonusEnabled||row.fixedKpi!==null))throw new AppError(400,'KPI cố định và thưởng HĐKT chỉ áp dụng bảng Sale & Văn phòng.');
    if((row.payrollGroup!=='sale'||!eligible)&&(row.kpiNewCustomersTarget!==null||row.kpiTransactionsTarget!==null||row.kpiContractsTarget!==null))throw new AppError(400,'Chỉ tiêu KPI riêng chỉ áp dụng Sale tính KPI ở bảng Sale & Văn phòng.');
    // So với hồ sơ đang áp dụng tại tháng này (cùng tháng hoặc tháng trước gần nhất): chỉ tiêu ảnh hưởng tiền thưởng → bắt buộc lý do.
    const before=prior?Object.fromEntries(SALARY_AUDIT_FIELDS.map(k=>[k,(prior as any)[k]??null])):null;
    // Hồ sơ đầu tiên: chỉ ghi các ô có giá trị (không liệt kê ô trống / 0).
    const changes=Object.fromEntries(SALARY_AUDIT_FIELDS.filter(k=>before?before[k]!==((row as any)[k]??null):![null,'',0,false].includes((row as any)[k]??null)).map(k=>[k,{from:before?.[k]??null,to:(row as any)[k]??null}]));
    const targetsChanged=KPI_TARGET_FIELDS.some(k=>k in changes&&(before!==null||(row as any)[k]));
    const reason=text(b.changeReason,HR_LIMITS.reason);
    if(targetsChanged&&reason.length<3)throw new AppError(400,'Nhập lý do đổi chỉ tiêu (ảnh hưởng tiền thưởng KPI).');
    const bankChanged=!!prior&&(prior.bankCode!==row.bankCode||prior.bankAccount!==row.bankAccount||prior.bankHolder!==row.bankHolder);
    const { memberId: _m, effectiveMonth: _e, ...set } = row;
    await db.insert(hrSalaryProfiles).values(row).onConflictDoUpdate({ target: [hrSalaryProfiles.memberId, hrSalaryProfiles.effectiveMonth], set });
    if(Object.keys(changes).length||bankChanged)await db.insert(auditLogs).values({id:crypto.randomUUID(),actorId:actor(c).id,module:'hr',action:'hr-salary-profile-update',entityType:'hr-salary-profile',entityId:id,
      data:JSON.stringify({effectiveMonth:row.effectiveMonth,basedOn:prior?.effectiveMonth??null,created:!prior,changes,bankChanged,reason}),createdAt:row.updatedAt});
    return json({ ok: true });
  }), 'admin');

  /**
   * Nhân viên tự điền tài khoản nhận lương ("Hồ sơ của tôi"). Chỉ sửa 3 ô ngân hàng của chính mình, trên mọi bản hồ sơ lương
   * (tài khoản là nơi nhận tiền hiện tại, không theo tháng); phiếu đã chốt giữ tài khoản lúc chốt. Ghi nhật ký + báo Manager.
   */
  router.put('/hr/me/bank', async c => {
    let changed = false;
    const me = actor(c), body = normalizeBank(await readJson(c.req, 2_000));
    if (body.bankCode.length < 2) throw new AppError(400, 'Chọn ngân hàng nhận lương.');
    if (!/^\d{6,19}$/.test(body.bankAccount)) throw new AppError(400, 'Số tài khoản phải gồm 6–19 chữ số.');
    if (body.bankHolder.length < 3) throw new AppError(400, 'Nhập tên chủ tài khoản.');
    await write(async t => {
      const db = t.env.db, id = await staffMember(db, me.id);
      const rows = await db.select({ effectiveMonth: hrSalaryProfiles.effectiveMonth, bankCode: hrSalaryProfiles.bankCode, bankAccount: hrSalaryProfiles.bankAccount, bankHolder: hrSalaryProfiles.bankHolder })
        .from(hrSalaryProfiles).where(eq(hrSalaryProfiles.memberId, id)).orderBy(desc(hrSalaryProfiles.effectiveMonth));
      if (!rows.length) throw new AppError(409, 'Bạn chưa có hồ sơ lương. Nhờ quản lý đặt hồ sơ lương trước, rồi điền tài khoản.');
      if (rows.every(r => r.bankCode === body.bankCode && r.bankAccount === body.bankAccount && r.bankHolder === body.bankHolder)) return json({});
      const at = nowIso();
      await db.update(hrSalaryProfiles).set({ ...body, updatedBy: id, updatedAt: at }).where(eq(hrSalaryProfiles.memberId, id));
      await db.insert(auditLogs).values({ id: crypto.randomUUID(), actorId: id, module: 'hr', action: 'hr-salary-profile-update', entityType: 'hr-salary-profile', entityId: id,
        data: JSON.stringify({ effectiveMonth: rows[0]!.effectiveMonth, basedOn: rows[0]!.effectiveMonth, created: false, changes: {}, bankChanged: true, selfService: true, reason: 'Nhân viên tự cập nhật tài khoản nhận lương' }), createdAt: at });
      changed = true;
      return json({});
    })(c);
    // Báo sau khi đã ghi xong (ngoài transaction); lỗi gửi thông báo không làm hỏng việc lưu.
    if (changed && deps.onSelfBankChange) await deps.onSelfBankChange(c.env, { id: me.id, name: me.name }).catch(() => undefined);
    return json({ ok: true, changed });
  }, 'business');

  // A dedicated edit preserves attendance/KPI inputs and shares the payroll confirmation lock.
  router.put('/hr/members/:id/sales-bonus/:month', write(async c => {
    const db=c.env.db,id=await staffMember(db,c.params.id!),m=month(c.params.month),b=await readJson(c.req,4000);
    await assertOpen(db,id,m);
    const [profile]=await db.select().from(hrSalaryProfiles).where(and(eq(hrSalaryProfiles.memberId,id),lte(hrSalaryProfiles.effectiveMonth,m))).orderBy(desc(hrSalaryProfiles.effectiveMonth)).limit(1);
    if(!profile||isProbation(profile.positionLabel)||!['bn','lock'].includes(profile.payrollGroup)||!profile.teamBonus)throw new AppError(400,'Nhân viên chưa áp dụng thưởng DS cửa hàng trong tháng này.');
    const amount=b.amount;
    if(amount!==null&&(typeof amount!=='number'||!Number.isSafeInteger(amount)||amount<0||amount>HR_LIMITS.maxSalary))throw new AppError(400,'Nhập thưởng bằng số đồng nguyên, không âm, trong giới hạn lương.');
    const reason=text(b.reason,HR_LIMITS.reason);
    if(reason.length<3)throw new AppError(400,'Nhập lý do đối soát (ít nhất 3 ký tự).');
    const [prior]=await db.select().from(hrPayrollInputs).where(and(eq(hrPayrollInputs.memberId,id),eq(hrPayrollInputs.month,m))).limit(1);
    if(b.expectedAmount!==(prior?.salesBonusOverride??null)||b.expectedReason!==(prior?.salesBonusReason??''))throw new AppError(409,'Thưởng vừa được sửa; tải lại phiếu lương trước khi lưu.');
    const set={salesBonusOverride:amount,salesBonusReason:reason,updatedBy:actor(c).id,updatedAt:nowIso()};
    await db.insert(hrPayrollInputs).values({memberId:id,month:m,...set}).onConflictDoUpdate({target:[hrPayrollInputs.memberId,hrPayrollInputs.month],set});
    await db.insert(auditLogs).values({id:crypto.randomUUID(),actorId:actor(c).id,module:'hr',action:'hr-sales-bonus-update',entityType:'hr-payroll-input',entityId:id,data:JSON.stringify({month:m,from:prior?.salesBonusOverride??null,to:amount,reason}),createdAt:set.updatedAt});
    return json({ok:true});
  }), 'admin');

  router.put('/hr/members/:id/inputs/:month', write(async c => {
    const db = c.env.db, id = await staffMember(db, c.params.id!), m = month(c.params.month), b = await readJson(c.req, 6_000);
    await assertOpen(db, id, m);
    const [priorInput] = await db.select().from(hrPayrollInputs).where(and(eq(hrPayrollInputs.memberId,id),eq(hrPayrollInputs.month,m))).limit(1);
    const lateCount=b.lateCount===undefined?priorInput?.lateCount??0:num(b.lateCount,'Số lần đi trễ',1000);
    if(!Number.isInteger(lateCount))throw new AppError(400,'Số lần đi trễ phải là số nguyên.');
    const kpiOverride = optNum(b.kpiOverride, 'KPI chốt', 10);
    const row = {
      lateCount, leaveHours:b.leaveHours===undefined?priorInput?.leaveHours??0:num(b.leaveHours,'Giờ nghỉ trong ngày',744),
      memberId: id, month: m, workDays: optNum(b.workDays, 'Ngày làm việc', 31), overtimeHours: num(b.overtimeHours, 'Giờ tăng ca', 400),
      revenue: optNum(b.revenue, 'DS tháng', 1e13), outputQty: num(b.outputQty, 'Sản lượng', 1e13),
      kpiNewCustomers: optNum(b.kpiNewCustomers, 'KH mới', 1e6), kpiTransactions: optNum(b.kpiTransactions, 'Giao dịch', 1e6), kpiContracts: optNum(b.kpiContracts, 'Số đơn hàng / HĐKT', 1e6),
      kpiRevenue: optNum(b.kpiRevenue, 'DS cá nhân', 1e13), kpiMerchDays: num(b.kpiMerchDays, 'Ngày làm hàng', 31), kpiTripDays: num(b.kpiTripDays, 'Ngày công tác', 31), kpiOverride,
      healthInsurance: Math.round(num(b.healthInsurance, 'BHYT')), incomeTax: Math.round(num(b.incomeTax, 'Thuế TNCN')),
      quarterBonus: optNum(b.quarterBonus, 'Thưởng quý'), note: text(b.note, HR_LIMITS.note), updatedBy: actor(c).id, updatedAt: nowIso(),
    };
    if(row.kpiMerchDays+row.kpiTripDays>daysInMonth(m))throw new AppError(400,'Tổng ngày làm hàng và công tác vượt số ngày trong tháng.');
    const { memberId: _m, month: _mo, ...set } = row;
    await db.insert(hrPayrollInputs).values(row).onConflictDoUpdate({ target: [hrPayrollInputs.memberId, hrPayrollInputs.month], set });
    return json({ ok: true });
  }), 'admin');

  router.put('/hr/members/:id/attendance/:month', write(async c => {
    const db = c.env.db, id = await staffMember(db, c.params.id!), m = month(c.params.month), b = await readJson(c.req, 20_000);
    await assertOpen(db, id, m);
    const days = b.days && typeof b.days === 'object' ? Object.entries(b.days as Record<string, unknown>) : [];
    if (!days.length || days.length > 31) throw new AppError(400, 'Chọn ngày cần chấm công.');
    const set: { date: string; status: typeof ATTENDANCE_STATUSES[number] }[] = [], clear: string[] = [];
    for (const [date, st] of days) {
      if (!DATE_RE.test(date) || date.slice(0, 7) !== m || Number(date.slice(8)) > monthRange(m).days) throw new AppError(400, `Ngày ${date} không thuộc tháng ${m}.`);
      if (st === '' || st === null) clear.push(date);
      else if ((ATTENDANCE_STATUSES as readonly unknown[]).includes(st)) set.push({ date, status: st as typeof ATTENDANCE_STATUSES[number] });
      else throw new AppError(400, 'Trạng thái chấm công không hợp lệ.');
    }
    const now = nowIso(), me = actor(c).id;
    await db.transaction(async tx => {
      if (clear.length) await tx.delete(hrAttendance).where(and(eq(hrAttendance.memberId, id), inArray(hrAttendance.workDate, clear)));
      for (const s of set) await tx.insert(hrAttendance).values({ memberId: id, workDate: s.date, status: s.status, recordedBy: me, updatedAt: now })
        .onConflictDoUpdate({ target: [hrAttendance.memberId, hrAttendance.workDate], set: { status: s.status, recordedBy: me, updatedAt: now } });
    });
    return json({ ok: true });
  }), 'admin');

  router.post('/hr/members/:id/adjustments', write(async c => {
    const db = c.env.db, id = await staffMember(db, c.params.id!), b = await readJson(c.req, 4_000), m = month(b.month);
    if (!(ADJUSTMENT_KINDS as readonly unknown[]).includes(b.kind)) throw new AppError(400, 'Chọn loại khoản (thưởng, công tác, vi phạm, tạm ứng…).');
    const amount = Math.round(num(b.amount, 'Số tiền', HR_LIMITS.maxAmount));
    if (amount <= 0) throw new AppError(400, 'Nhập số tiền lớn hơn 0.');
    await assertOpen(db, id, m);
    const adj = { id: crypto.randomUUID(), memberId: id, month: m, kind: b.kind as typeof ADJUSTMENT_KINDS[number], amount, reason: text(b.reason, HR_LIMITS.reason), createdBy: actor(c).id, createdAt: nowIso() };
    await db.insert(hrAdjustments).values(adj);
    return json({ id: adj.id }, 201);
  }), 'admin');

  router.delete('/hr/adjustments/:adjId', write(async c => {
    const db = c.env.db, [a] = await db.select().from(hrAdjustments).where(eq(hrAdjustments.id, c.params.adjId!)).limit(1);
    if (!a) throw new AppError(404, 'Không tìm thấy khoản này.');
    await assertOpen(db, a.memberId, a.month);
    await db.delete(hrAdjustments).where(eq(hrAdjustments.id, a.id));
    return json({ ok: true });
  }), 'admin');

  router.post('/hr/members/:id/payslips/:month', write(async c => {
    const db = c.env.db, id = await staffMember(db, c.params.id!), m = month(c.params.month), b = await readJson(c.req, 2_000);
    await assertOpen(db, id, m);
    const board=await buildPayroll(db,m,deps.revenueOf,[id],deps.crmFactsOf,true,deps.teamRevenueOf,deps.weeklyReportOf,deps.warehouseBonusOf,deps.storeManagerPayrollOf),[row]=board.rows;
    if(row?.calc.storeManagerBasis?.saleInPending)throw new AppError(409,'Chưa duyệt căn cứ Sale-in / H_QL CHT.','STORE_MANAGER_PENDING');
    if(row?.calc.storeManagerBasis?.responsibility.parts.some(p=>p.pending))throw new AppError(409,'Cần đối chiếu phạm vi kiểm kho của quầy trước khi chốt lương.','STOCKTAKE_COVERAGE_PENDING');
    if(row?.calc.storeReconciliationPending)throw new AppError(409,'Manager cần kiểm tra nhật ký gốc để xác minh quầy của lần nhập trước khi chốt.','STORE_RECONCILIATION_PENDING');
    if(row?.calc.teamRevenueBasis?.issues)throw new AppError(409,'Doanh số team còn đơn chưa đối chiếu hoa hồng.','TEAM_REVENUE_UNVERIFIED');
    if(row?.calc.kpiNetBasis?.issues&&(row.calc.kpi?.policy==='appsheet'||row.calc.kpiNetBasis.rate>0))throw new AppError(409,'Có đơn chưa đối chiếu được hoa hồng khách hàng. Kiểm tra báo giá nguồn trước khi chốt lương.','KPI_NET_UNVERIFIED');
    if (!row || row.profile.effectiveMonth === null) throw new AppError(400, 'Chưa đặt hồ sơ lương cho nhân viên này.');
    if((b.confirmationHash!==undefined||row.calc.salesCrm?.apply||row.calc.kpiNetBasis||row.calc.teamRevenueBasis||row.calc.warehouseBonusBasis||row.calc.storeManagerBasis||row.profile.registeredRevenueTarget!=null)&&b.confirmationHash!==board.confirmationHash)throw new AppError(409,'Số liệu lương đã đổi. Xem lại rồi chốt.','PAYROLL_CHANGED');
    const runId=crypto.randomUUID(),values=slipValues(row,actor(c).id,text(b.note,HR_LIMITS.note));
    await db.insert(hrPayslips).values({...values,data:JSON.stringify({...JSON.parse(values.data),runId}),month:m});
    if(row.calc.salesCrm?.bonusApply??row.calc.salesCrm?.apply)await reserveAwards(db,id,m,runId,row.calc.salesCrm.awards);
    return json({ ok: true, net: row.calc.net }, 201);
  }), 'admin');

  router.post('/hr/members/:id/payslips/:month/paid', write(async c => {
    const [slip]=await c.env.db.select({net:hrPayslips.net}).from(hrPayslips).where(and(eq(hrPayslips.memberId,c.params.id!),eq(hrPayslips.month,month(c.params.month))));if(slip&&slip.net<0)throw new AppError(409,'Phiếu lương âm cần đối soát khoản phải thu; không đánh dấu đã trả.');
    const done = await c.env.db.update(hrPayslips).set({ status: 'paid', paidAt: nowIso() })
      .where(and(eq(hrPayslips.memberId, c.params.id!), eq(hrPayslips.month, month(c.params.month)), eq(hrPayslips.status, 'confirmed'))).returning({ m: hrPayslips.month });
    if (!done.length) throw new AppError(404, 'Chưa chốt lương tháng này (hoặc đã trả).');
    await payAwards(c.env.db,c.params.id!,month(c.params.month));
    return json({ ok: true });
  }), 'admin');

  router.delete('/hr/members/:id/payslips/:month', write(async c => {
    await releaseAwards(c.env.db,c.params.id!,month(c.params.month));
    const done = await c.env.db.delete(hrPayslips)
      .where(and(eq(hrPayslips.memberId, c.params.id!), eq(hrPayslips.month, month(c.params.month)), eq(hrPayslips.status, 'confirmed'))).returning({ m: hrPayslips.month });
    if (!done.length) throw new AppError(409, 'Chỉ mở lại được phiếu lương đã chốt mà chưa trả.');
    return json({ ok: true });
  }), 'admin');
}

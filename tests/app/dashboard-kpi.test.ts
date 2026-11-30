import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupSalesPayroll} from '../helpers/sales-payroll-fixture.ts';
import {eq} from 'drizzle-orm';
import {employees} from '../../src/modules/staff/schema.ts';

/** Tổng quan doanh số › Điểm KPI Sale: đúng số của phiếu lương, đúng quyền, không trả tiền lương. */
// refresh=1: test đọc lại ngay sau khi sửa dữ liệu (bỏ bản tính sẵn 30 phút – xem tests/core/report-cache.test.ts).
const kpi=(f:any,who:string,q='')=>f.call('/dashboard/kpi?from=2026-10&to=2026-10&refresh=1'+q,who);
async function sale(){const f=await setupSalesPayroll();await f.setPolicy(1);await f.salary();assert.equal((await f.care()).status,201);return f;}

test('KPI trên tổng quan bằng KPI phiếu lương; từng phần có thực tế, chỉ tiêu, điểm; không có số tiền lương',async()=>{
 const f=await sale(),r=await kpi(f,f.mgr),slip=(await f.overview()).data.payroll.payslip.kpi;
 assert.equal(r.status,200,JSON.stringify(r.data));assert.equal(r.data.month,'2026-10');assert.equal(r.data.scope,'company');
 const [m]=r.data.members;assert.equal(r.data.members.length,1,'chỉ người bật KPI Sale');
 assert.equal(m.id,'emp');assert.equal(m.used,slip.used);assert.equal(m.total,slip.total);assert.equal(m.source,'crm');assert.equal(m.status,'estimate');
 assert.deepEqual(m.parts.map((p:any)=>[p.key,p.actual,p.target,p.points]),[
  ['newCustomers',1,96,slip.points.newCustomers],['transactions',1,260,slip.points.transactions],['contracts',1,8,slip.points.contracts],['revenue',21_600_000,415_000_000,slip.points.revenue]]);
 assert.equal(m.parts.reduce((s:number,p:any)=>s+p.points,0).toFixed(12),m.total.toFixed(12));
 assert.doesNotMatch(JSON.stringify(r.data),/baseSalary|gross|net"|"income|bank/i);
});

test('quyền: nhân viên chỉ xem KPI của mình; Manager lọc theo người; tháng phải nằm trong kỳ',async()=>{
 const f=await sale();
 const own=await kpi(f,f.emp);assert.equal(own.status,200);assert.equal(own.data.scope,'self');assert.deepEqual(own.data.members.map((m:any)=>m.id),['emp']);
 assert.equal((await kpi(f,f.emp,'&owner=emp')).status,200);
 assert.equal((await kpi(f,f.emp,'&owner=mgr')).status,403);
 assert.equal((await kpi(f,f.mgr,'&owner=emp')).data.scope,'self');
 assert.equal((await kpi(f,f.mgr,'&owner=mgr')).data.members.length,0,'Manager không bật KPI Sale');
 assert.equal((await f.call('/dashboard/kpi?from=2026-09&to=2026-10&month=2026-11',f.mgr)).status,400);
 assert.equal((await f.call('/dashboard/kpi?from=2026-09&to=2026-10&month=2026-09',f.mgr)).data.month,'2026-09');
 assert.equal((await f.call('/dashboard/kpi?from=2026-10&to=2026-10','')).status,401);
});

test('KPI chốt tay hiện rõ là điều chỉnh; phiếu đã chốt dùng bản chụp lúc chốt',async()=>{
 const f=await sale();
 assert.equal((await f.call('/hr/members/emp/inputs/2026-10',f.mgr,'PUT',{kpiOverride:0.95})).status,200);
 const [m]=(await kpi(f,f.mgr)).data.members;assert.equal(m.used,0.95);assert.equal(m.adjustedBy,'override');assert.ok(m.total<0.95);assert.ok(m.bonusRate>0);
 const done=await f.confirm();assert.equal(done.status,201,JSON.stringify(done.data));
 assert.equal((await f.call('/hr/members/emp/inputs/2026-10',f.mgr,'PUT',{kpiOverride:0.5})).status,409,'phiếu đã chốt không sửa số liệu');
 const [after]=(await kpi(f,f.mgr)).data.members;assert.equal(after.status,'confirmed');assert.equal(after.used,0.95);
});

test('Manager có KPI cố định vẫn có tổng điểm thực tế bằng các phần, tách biệt KPI tính lương',async()=>{
 const f=await sale();
 await f.db.update(employees).set({role:'manager'}).where(eq(employees.id,'emp'));
 assert.equal((await f.salary({fixedKpi:1})).status,200);
 const [member]=(await kpi(f,f.mgr)).data.members;
 assert.equal(member.used,1);assert.equal(member.adjustedBy,'fixed');assert.ok(member.total<1);
 assert.equal(Number(member.parts.reduce((sum:number,p:any)=>sum+p.points,0).toFixed(12)),Number(member.total.toFixed(12)));
 const total=member.total;
 assert.equal((await f.salary({fixedKpi:0})).status,200);
 const [zero]=(await kpi(f,f.mgr)).data.members;
 assert.equal(zero.used,0);assert.equal(zero.total,total,'KPI cố định không thay đổi điểm thực tế');
});

test('biểu đồ tròn: lát theo điểm từng phần; dưới 100% thêm phần "Chưa đạt"; vượt 100% chia theo tổng; UI không dùng innerHTML',async()=>{
 const ui:any=await import(new URL('../../trial-ui/dashboard.js',import.meta.url).href);
 const parts=(a:number,b:number,c:number,d:number)=>[['newCustomers',a],['transactions',b],['contracts',c],['revenue',d]].map(([key,points])=>({key,label:key,points}));
 const low=ui.kpiSlices({parts:parts(0.05,0.15,0,0.2)});
 assert.deepEqual(low.map((s:any)=>s.key),['newCustomers','transactions','revenue','missing'],'phần 0 điểm không vẽ');
 assert.equal(low.at(-1).value.toFixed(6),'0.600000');assert.equal(low.at(-1).to,1);assert.equal(low[0].from,0);
 const high=ui.kpiSlices({parts:parts(0.1,0.3,0.1,0.7)});
 assert.equal(high.some((s:any)=>s.key==='missing'),false);assert.equal(high.at(-1).to,1);assert.equal(Number((high[3].to-high[3].from).toFixed(6)),Number((0.7/1.2).toFixed(6)));
 assert.equal(ui.kpiPercent(1.048),'104,8%');
 const {readFileSync}=await import('node:fs');assert.doesNotMatch(readFileSync(new URL('../../trial-ui/dashboard.js',import.meta.url),'utf8'),/innerHTML/);
});

test('Sale Admin registers and approves targets, gets CRM KPI without KPI pay, and cannot see peers',async()=>{
 const f=await sale();
 await f.db.update(employees).set({positionId:'sale-admin'}).where(eq(employees.id,'emp'));
 const before=(await f.overview()).data.payroll.payslip;
 const root='/hr/revenue-target-requests',url=root+'/me/2026';
 const state=await f.call(url,f.emp);assert.equal(state.status,200,JSON.stringify(state.data));
 const request=await f.call(url,f.emp,'PUT',{version:state.data.version,values:{...state.data.values,'2026-10':10_000_000},reason:'Kế hoạch Sale Admin'});
 assert.equal(request.status,200,JSON.stringify(request.data));
 const detail=await f.call(root+'/'+request.data.id,f.mgr);assert.equal(detail.data.canApprove,true);
 const approved=await f.call(root+'/'+request.data.id+'/review',f.mgr,'POST',{revision:request.data.revision,decision:'approved',reason:'Duyệt chỉ tiêu theo dõi'});
 assert.equal(approved.status,200,JSON.stringify(approved.data));
 const targets=await f.call('/hr/revenue-targets/2026',f.mgr);
 assert.equal(targets.data.rows.find((r:any)=>r.member.id==='emp').values['2026-10'],10_000_000);
 const [member]=(await kpi(f,f.emp)).data.members;
 assert.equal(member.id,'emp');assert.equal(member.trackingOnly,true);assert.equal(member.source,'crm');assert.equal(member.bonusRate,0);assert.ok(member.total>0);
 assert.equal(member.parts.find((p:any)=>p.key==='revenue').target,10_000_000);
 assert.deepEqual(member.parts.slice(0,3).map((p:any)=>p.actual),[1,1,1]);
 assert.equal((await kpi(f,f.emp,'&owner=mgr')).status,403);
 const after=(await f.overview()).data.payroll.payslip;
 assert.equal(after.net,before.net);assert.equal(after.kpi,null);assert.equal(after.salesCrm.previewKpi,null);assert.equal(after.salesCrm.kpiBonusPreview,0);
 assert.equal(after.income.find((p:any)=>p.key==='kpiBonus')?.amount??0,0);
 assert.equal((await f.confirm()).status,201);
 const closed=(await f.overview()).data.payroll.payslip;
 const tracking=(await kpi(f,f.emp)).data.members[0];
 assert.equal(tracking.status,'estimate','tracking does not borrow a settled payslip');assert.equal(tracking.bonusRate,0);assert.ok(tracking.total>0);
 assert.deepEqual((await f.overview()).data.payroll.payslip,closed,'reading tracking KPI never changes salary snapshots');
});

test('cached KPI uses current staff names and excludes an accounting transfer without refreshing or changing a closed payslip',async()=>{
 const f=await sale();assert.equal((await f.confirm()).status,201);
 const salary=(await f.overview()).data.payroll.payslip;
 const url='/dashboard/kpi?from=2026-10&to=2026-10';
 assert.ok((await f.call(url,f.mgr)).data.members.some((p:any)=>p.id==='emp'));
 assert.equal((await f.call(url,f.mgr)).data.cache.hit,true);
 await f.db.update(employees).set({name:'Tên mới kiểm thử'}).where(eq(employees.id,'emp'));
 const renamed=await f.call(url,f.mgr);assert.equal(renamed.data.cache.hit,false);assert.equal(renamed.data.members.find((p:any)=>p.id==='emp').name,'Tên mới kiểm thử');
 await f.db.update(employees).set({positionId:'accounting'}).where(eq(employees.id,'emp'));
 assert.equal((await f.call(url,f.mgr)).data.members.some((p:any)=>p.id==='emp'),false);
 assert.deepEqual((await f.overview()).data.payroll.payslip,salary,'historical salary remains available unchanged');
});


test('Sale Admin exposes incomplete net revenue instead of silently treating missing commissions as no sales',async()=>{
 const f=await sale();await f.db.update(employees).set({positionId:'sale-admin'}).where(eq(employees.id,'emp'));
 await f.setPolicy(1,'2026-10',{saleKpiNetFrom:202610});
 const before=(await f.overview()).data.payroll.payslip;
 const member=(await kpi(f,f.emp)).data.members[0];
 assert.equal(member.trackingOnly,true);assert.equal(member.revenueIssues,1);
 assert.equal(member.parts.find((p:any)=>p.key==='revenue').actual,0);
 assert.equal(member.bonusRate,0);
 assert.deepEqual((await f.overview()).data.payroll.payslip,before);
});

test('Admin revenue is assigned OR self-created, never merely owner; details agree and no duplicate credit',async()=>{
 const f=await sale();await f.db.update(employees).set({positionId:'sale-admin'}).where(eq(employees.id,'emp'));
 const {salesOrders}=await import('../../src/modules/sales/schema.ts');
 const {quotations}=await import('../../src/modules/quotes/schema.ts');
 await f.db.insert(quotations).values({id:'attribution-q',creatorId:'mgr',quoteNo:'ATTR',quoteType:'HRC',customer:'Test',data:'{}',createdAt:f.stamp,updatedAt:f.stamp});
 await f.db.update(salesOrders).set({quoteId:'attribution-q',createdBy:'mgr'}).where(eq(salesOrders.id,'liq-order'));
 const revenue=async()=>{const r=await kpi(f,f.emp);assert.equal(r.status,200);return r.data.members[0].parts.find((p:any)=>p.key==='revenue').actual;};
 assert.equal(await revenue(),0,'owner-only Admin is excluded');
 const slip=(await f.overview()).data.payroll.payslip;assert.equal(slip.salesCrm.awards.length,0,'no contract award from owner-only Admin');
 await f.db.update(quotations).set({supportAssigneeId:'emp'}).where(eq(quotations.id,'attribution-q'));
 assert.equal(await revenue(),21_600_000,'assigned Admin qualifies');
 await f.db.update(salesOrders).set({createdBy:'emp'}).where(eq(salesOrders.id,'liq-order'));
 assert.equal(await revenue(),21_600_000,'both conditions count once');
 await f.db.update(quotations).set({supportAssigneeId:null}).where(eq(quotations.id,'attribution-q'));
 assert.equal(await revenue(),21_600_000,'self-created survives no assignment');
 await f.db.update(salesOrders).set({ownerId:'mgr'}).where(eq(salesOrders.id,'liq-order'));
 assert.equal(await revenue(),21_600_000,'creator Admin does not require sales ownership');
 const detail=await f.call('/dashboard/kpi/detail?from=2026-10&to=2026-10&month=2026-10&member=emp&metric=revenue',f.mgr);
 assert.equal(detail.data.total,21_600_000);assert.equal(detail.data.sourceCount,1);
 await f.db.update(quotations).set({data:JSON.stringify({rows:[{name:'Dịch vụ hoàn tất',qty:1,price:20_000_000}]})}).where(eq(quotations.id,'attribution-q'));
 await f.setPolicy(1,'2026-10',{saleKpiNetFrom:202610});assert.equal(await revenue(),20_000_000,'net revenue uses the same attribution');

});

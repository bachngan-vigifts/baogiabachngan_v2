import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq, like, or} from 'drizzle-orm';
import {setupEarly} from '../helpers/purchase-early-fixture.ts';
import {reconcileTaskSet, type AutoTask} from '../../src/modules/tasks/api/auto-tasks.ts';
import {tasks} from '../../src/modules/tasks/schema.ts';

const scope=or(like(tasks.autoKey,'print-sample:%'),like(tasks.autoKey,'production:%'),like(tasks.autoKey,'debt-overdue:%'));
const task=(autoKey:string,priority:AutoTask['priority'],description='')=>({autoKey,source:'order' as const,sourceId:autoKey.split(':')[1]!,title:'Việc '+autoKey,description,link:'#/orders/x',assigneeId:'emp',priority,dueDate:'2026-12-20'});
const sync=(db:any,list:ReturnType<typeof task>[])=>reconcileTaskSet(db,new Map(list.map(t=>[t.autoKey,t as AutoTask])),new Date('2026-12-24T01:00:00Z'),scope);
const pri=async(db:any,key:string)=>(await db.select().from(tasks).where(eq(tasks.autoKey,key)))[0]!.priority;

test('việc In mẫu / Sản xuất trở nên trễ: nâng high → urgent; không hạ, không đè mức người dùng tự đổi, không đụng việc khác',async()=>{
 const s=await setupEarly();
 await sync(s.db,[task('print-sample:a','high'),task('production:b','high'),task('production:c','high'),task('debt-overdue:d','high')]);
 await s.db.update(tasks).set({priority:'normal'}).where(eq(tasks.autoKey,'production:c'));
 await sync(s.db,[task('print-sample:a','urgent','Đã trễ hạn'),task('production:b','high'),task('production:c','urgent','Đã trễ hạn'),task('debt-overdue:d','urgent')]);
 assert.equal(await pri(s.db,'print-sample:a'),'urgent','trễ hạn: nâng lên khẩn');
 assert.equal(await pri(s.db,'production:b'),'high','chưa trễ: giữ nguyên');
 assert.equal(await pri(s.db,'production:c'),'normal','người dùng đã tự hạ: không đè');
 assert.equal(await pri(s.db,'debt-overdue:d'),'high','quy tắc khác: giữ cách cũ (ưu tiên chỉ đặt lúc tạo)');
 await sync(s.db,[task('print-sample:a','high'),task('production:b','high'),task('production:c','high'),task('debt-overdue:d','high')]);
 assert.equal(await pri(s.db,'print-sample:a'),'urgent','không tự hạ lại');
});

test('giữ mức high đã chọn tay khi trễ, vẫn cập nhật cảnh báo',async()=>{
 const s=await setupEarly(),key='print-sample:manual';
 await sync(s.db,[task(key,'high')]);
 await s.db.update(tasks).set({priority:'high',revision:2}).where(eq(tasks.autoKey,key));
 await sync(s.db,[task(key,'urgent','Đã trễ hạn')]);
 const [row]=await s.db.select().from(tasks).where(eq(tasks.autoKey,key));
 assert.equal(row!.priority,'high');
 assert.equal(row!.description,'Đã trễ hạn');
});

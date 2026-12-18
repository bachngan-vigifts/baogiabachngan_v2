import type { Router } from '../../../core/http/router.ts';
import { json, readJson } from '../../../core/http/router.ts';
import type { StaffEnv, SessionState } from '../../staff/api/auth-routes.ts';
import { AppError } from '../../../core/errors.ts';
import { readCatalogStock } from '../../catalog/api/stock-source.ts';

export function totalLockStock(rows: readonly {sku:string;warehouseId:string;quantity:number}[], ids: readonly string[]) {
  const active = new Set(ids);
  const totals = new Map<string,number>();
  const seen = new Set<string>();
  for (const {sku,warehouseId,quantity} of rows) {
    if (!active.has(warehouseId)) continue;
    const key = JSON.stringify([sku, warehouseId]);
    const sum = (totals.get(sku) ?? 0) + quantity;
    if (seen.has(key) || !Number.isSafeInteger(quantity) || !Number.isSafeInteger(sum)) {
      throw Error('Dữ liệu tồn trùng hoặc không nguyên, dừng cập nhật.');
    }
    seen.add(key);
    totals.set(sku,sum);
  }
  return totals;
}

type Item = {sku:string;qty:number;id:number;old:number};
type Snapshot = {rows:{id:string;sku:string;qty:string|null;copies:string}[];writable:boolean};
async function lock<T>(token:string, payload:unknown): Promise<T> {
  const res = await fetch('https://locknlockonline.com/wp-json/bn-lock/v1/stock',{
    method:'POST', redirect:'error', signal:AbortSignal.timeout(15000),
    headers:{'Content-Type':'application/json','X-BN-Stock':token},body:JSON.stringify(payload)
  });
  if (!res.ok) throw new AppError(502,'Lock không xác nhận yêu cầu. Kiểm tra lại tồn trước khi thử tiếp.');
  return await res.json() as T;
}

export function registerLockStock(router:Router<StaffEnv>, warehouses:(db:StaffEnv['db'])=>PromiseLike<{id:string}[]>) {
  router.post('/inventory/lock-stock', async c=>{
    const member=(c.state.session as SessionState).member;
    if(member.role!=='manager') throw new AppError(403,'Chỉ quản lý được cập nhật tồn Lock.');
    const token=c.env.lockStockToken || '';
    if(token.length<32) throw new AppError(503,'Chưa kết nối tồn kho Lock.');
    const body=await readJson(c.req,100000);
    const ids=(await warehouses(c.env.db)).map(w=>w.id);
    if(!ids.length) throw new AppError(409,'Không có kho hoạt động.');
    if(body.mode==='apply'){
      const changes=body.changes as Item[];
      if(body.confirm!==true || !Array.isArray(changes) || !changes.length || changes.length>50 ||
        changes.some(x=>!x || typeof x.sku!=='string' || !x.sku.trim() || !Number.isSafeInteger(x.id) || x.id<1 ||
          !Number.isSafeInteger(x.old) || !Number.isSafeInteger(x.qty) || x.qty<0 || x.qty>9999999) ||
        new Set(changes.map(x=>x.id)).size!==changes.length || new Set(changes.map(x=>x.sku)).size!==changes.length)
        throw new AppError(400,'Lô cập nhật không hợp lệ.');
      if(body.source==='crm'){
        const sums=totalLockStock(await readCatalogStock(c.env.db,changes.map(x=>x.sku)),ids);
        if(changes.some(x=>sums.get(x.sku)!==x.qty)) throw new AppError(409,'Tồn CRM đã đổi. Vui lòng xem lại.');
      } else if(body.source!=='excel') throw new AppError(400,'Thiếu nguồn tồn.');
      return json(await lock<{results:{id:number;ok:boolean}[]}>(token,{changes}));
    }
    const cursor=Number(body.cursor);
    if(!Number.isSafeInteger(cursor)||cursor<0) throw new AppError(400,'Trang không hợp lệ.');
    const page=await lock<Snapshot>(token,{cursor});
    if(!Array.isArray(page.rows)||page.rows.length>200) throw new AppError(502,'Không đọc được tồn Lock.');
    const sums=totalLockStock(await readCatalogStock(c.env.db,page.rows.map(x=>x.sku)),ids);
    return json({writable:page.writable===true, warehouses:ids.length,
      next:page.rows.length===200?Number(page.rows[199]!.id):0,
      rows:page.rows.map(x=>({id:Number(x.id),sku:x.sku,old:x.qty===null?null:Number(x.qty),
        unique:Number(x.copies)===1,crm:sums.get(x.sku)??null}))});
  }, 'business');
}

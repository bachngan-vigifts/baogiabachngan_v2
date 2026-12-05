import {and,asc,eq,or,sql} from 'drizzle-orm';
import type {AnyDb} from '../../../core/db/client.ts';
import {warehouses} from '../schema.ts';
/**
 * Chứng từ Sapo / phiếu cũ lưu kho bằng TÊN. Sau khi kho CRM đổi tên hoặc tách, tên Sapo nằm ở `sapo_location`.
 * Thứ tự: id → đúng tên CRM → tên Sapo (nhiều kho dùng chung một tên Sapo: lấy kho xếp trước).
 */
export async function warehouseIdByNameOrSapo(db:AnyDb,value:string,opts:{stockOnly?:boolean;activeOnly?:boolean}={}){
 const v=value.trim();if(!v)return null;
 const scope=and(opts.activeOnly===false?undefined:eq(warehouses.active,true),opts.stockOnly===false?undefined:eq(warehouses.kind,'stock'));
 const rows=await db.select({id:warehouses.id,name:warehouses.name,sapo:warehouses.sapoLocation}).from(warehouses)
  .where(and(scope,or(eq(warehouses.id,v),sql`lower(trim(${warehouses.name}))=${v.toLowerCase()}`,sql`lower(trim(${warehouses.sapoLocation}))=${v.toLowerCase()}`)))
  .orderBy(asc(warehouses.sortOrder),asc(warehouses.name));
 return (rows.find(r=>r.id===v)??rows.find(r=>r.name.trim().toLowerCase()===v.toLowerCase())??rows[0])?.id??null;
}
/** Tên kho gửi sang Sapo cho một kho CRM (theo tên CRM đã lưu trên phiếu). Không tìm thấy → giữ nguyên tên. */
export async function sapoLocationName(db:AnyDb,crmName:string){
 const [w]=await db.select({name:warehouses.name,sapo:warehouses.sapoLocation}).from(warehouses).where(sql`lower(trim(${warehouses.name}))=${crmName.trim().toLowerCase()}`).limit(1);
 return w?.sapo.trim()||crmName;
}

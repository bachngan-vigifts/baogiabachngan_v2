import {eq} from 'drizzle-orm';
import {cashDrawers} from '../../src/modules/sales/cash-schema.ts';
import {posReturns,posRefunds} from '../../src/modules/sales/return-schema.ts';
import type {setupWarehouseOps} from './warehouse-approval-fixture.ts';

export async function assignedReturns(db:Awaited<ReturnType<typeof setupWarehouseOps>>['db'],orderId:string,createdBy:string) {
  const now=new Date().toISOString();
  const [drawer]=await db.select({id:cashDrawers.id}).from(cashDrawers).limit(1);
  const credit=async(id:string,total:number,shipping=0,cancelled=false)=>{
    await db.insert(posReturns).values({id,orderId,returnNo:id,warehouseId:'pos-wh',source:'crm',kind:'return',
      reason:'Hàng thử nghiệm',status:cancelled?'cancelled':'completed',createdBy,createdAt:now,updatedAt:now,
      approvedShippingFee:shipping,requestedShippingFee:shipping,sourceSnapshot:'{}',requestKey:id,
      subtotal:total,total,receivedAt:cancelled?null:now,creditEffectiveAt:cancelled?null:now});
  };
  const refund=async(id:string,returnId:string,amount:number)=>{
    await db.insert(posRefunds).values({id,refundNo:id,returnId,amount,method:'transfer',drawerId:drawer!.id,
      reference:id,requestKey:id,confirmedBy:createdBy,createdAt:now,confirmedAt:now});
  };
  const voidRefund=async(id:string)=>{
    await db.update(posRefunds).set({voidedBy:createdBy,voidedAt:now,voidReason:'Điều chỉnh phiếu thử'}).where(eq(posRefunds.id,id));
  };
  return {credit,refund,voidRefund};
}

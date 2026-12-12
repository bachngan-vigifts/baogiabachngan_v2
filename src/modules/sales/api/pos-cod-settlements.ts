import {and,eq,inArray,isNull,sql} from 'drizzle-orm';
import type {StaffEnv,SessionState} from '../../staff/api/auth-routes.ts';
import {customerPayments,deliveries} from '../schema.ts';
import {posShifts} from '../pos-schema.ts';
import {sepayPaymentAllocations as allocations,sepayAllocationBatches as batches} from '../sepay-allocation-schema.ts';
import {posStoreScopeFor} from './pos-access.ts';

/** Monetary rows are informational here. Never add these amounts to receipts or receivables. */
export async function posCodSettlements(db:StaffEnv['db'],member:SessionState['member'],orderId:string,shiftId:string){
  const scope=await posStoreScopeFor(db,member);
  const code=sql`upper(trim(${deliveries.trackingCode}))`;
  const rows=await db.select({tripId:deliveries.id,id:allocations.id,net:allocations.amount,fee:allocations.ghnFee})
    .from(allocations)
    .innerJoin(batches,eq(batches.id,allocations.batchId))
    .innerJoin(customerPayments,and(eq(customerPayments.id,allocations.paymentId),eq(customerPayments.orderId,orderId),isNull(customerPayments.voidedAt)))
    .innerJoin(deliveries,and(eq(deliveries.orderId,orderId),sql`upper(trim(${deliveries.carrier}))='GHN' and ${code}<>'' and ${deliveries.status}<>'cancelled'`))
    .innerJoin(posShifts,eq(posShifts.id,shiftId))
    .where(and(eq(allocations.orderId,orderId),isNull(allocations.voidedAt),
      scope?inArray(posShifts.registerId,scope.scope.registers):undefined,
      sql`(${customerPayments.deliveryId} is null or ${customerPayments.deliveryId}=${deliveries.id})`,
      sql`(${allocations.feePaymentId} is null or exists(select 1 from customer_payments fp where fp.id=${allocations.feePaymentId} and fp.order_id=${allocations.orderId} and fp.voided_at is null))`,
      sql`(exists(select 1 from jsonb_array_elements(coalesce(nullif(${batches.result},'')::jsonb->'comparisons','[]')) item
        where item->>'allocationId'=${allocations.id} and item->>'settlementKind'='ghn_cod' and upper(trim(item->>'ghnCode'))=${code})
        or (${customerPayments.paymentSource}='ghn_cod' and upper(trim(${customerPayments.reference}))=${code}))`));
  const settlements=new Map<string,{net:number;fee:number}>();
  // Inconsistent historical evidence (multiple allocations per trip or multiple trips per allocation) needs review.
  for(const row of rows){
    if(rows.filter(other=>other.id===row.id||other.tripId===row.tripId).length===1)
      settlements.set(row.tripId,{net:row.net,fee:row.fee});
  }
  return settlements;
}

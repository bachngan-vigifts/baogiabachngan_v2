import {setup} from './pos-fixture.ts';
import {salesOrders,paymentSchedules} from '../../src/modules/sales/schema.ts';
export async function qrFixture(){
 const f=await setup(),now=new Date().toISOString(),id='qr-crm-order';
 await f.db.insert(salesOrders).values({id,orderNo:'DH_004_07122026',ownerId:'emp',createdBy:'emp',quoteType:'HRC',channel:'crm',status:'confirmed',customerName:'Khách fixture',orderDate:'2026-12-07',subtotal:6036768,total:6036768,createdAt:now,updatedAt:now});
 await f.db.insert(paymentSchedules).values({id:'qr-schedule',orderId:id,kind:'balance',amount:6036768,createdAt:now});
 return {...f,id,now};
}

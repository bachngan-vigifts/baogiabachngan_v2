import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {setup} from './pos-fixture.ts';
import {productPrices} from '../../src/modules/catalog/schema.ts';
import {positionPermissions} from '../../src/modules/staff/schema.ts';

export async function confirmedFixture(){
 const f=await setup(), shift=await f.open();
 await f.db.update(productPrices).set({price:522000}).where(eq(productPrices.policyId,'retail-vat'));
 const body=f.cart(shift.id,{method:'transfer',confirmed:true,rows:[{sku:'00123',qty:3,discountType:'percent',discountValue:40}],
   serviceFees:[{name:'túi quà',quantity:3,unitPrice:20000}]});
 const res=await f.call('/pos/qr',f.emp,'POST',body);
 assert.equal(res.status,200,JSON.stringify(res.data));
 assert.equal(res.data.amount,999600);
 const grant=()=>f.db.insert(positionPermissions).values(['page.sepay','sepay.reconcile-incoming'].map(permission=>({positionId:'sales-lock',permission}))).onConflictDoNothing();
 return {...f,shift,body,grant,issued:res.data};
}

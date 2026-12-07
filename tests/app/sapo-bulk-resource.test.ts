import {test} from 'node:test';
import assert from 'node:assert/strict';
import {drizzle} from 'drizzle-orm/pglite';
import {eq} from 'drizzle-orm';
import {createTestDb} from '../helpers/postgres.ts';
import * as schema from '../../src/db/schema.ts';
import {syncProducts} from '../../src/modules/integrations/api/sapo-sync-routes.ts';
import type {AnyDb} from '../../src/core/db/client.ts';
const {pricePolicies,warehouses,products,productPrices,productStock}=schema;
test('50 Sapo variants / 6 policies / 2 warehouses stay within 60 queries; repeated SKU uses last supplied price/stock',async()=>{
 const {client}=await createTestDb();let queries=0;
 const db=drizzle(client,{schema,logger:{logQuery:()=>queries++}}) as unknown as AnyDb;
 await db.insert(pricePolicies).values(Array.from({length:6},(_,i)=>({id:'p'+i,name:'Policy '+i,sortOrder:i})));
 await db.insert(warehouses).values([{id:'w1',name:'Warehouse 1'},{id:'w2',name:'Warehouse 2'}]);
 const input={products:Array.from({length:50},(_,i)=>({id:i+1,name:'Synthetic '+i,variants:[{sku:'B'+i,price:100,variant_prices:Array.from({length:6},(_,p)=>({price_list_name:'Policy '+p,value:100+p})),inventories:[{location_name:'Warehouse 1',available:i},{location_name:'Warehouse 2',available:i+1}]}]}))};
 queries=0;const result=await syncProducts(db,input);assert('created' in result);assert.equal(result.created,50);assert(queries<=60,`used ${queries} queries`);
 assert.equal((await db.select().from(productPrices)).length,300);assert.equal((await db.select().from(productStock)).length,100);
 await syncProducts(db,{products:[{id:1,name:'First',variants:[{sku:'B0',price:120,inventories:[{location_name:'Warehouse 1',available:8}]}]},{id:1,name:'Last',variants:[{sku:'B0',price:150,inventories:[{location_name:'Warehouse 1',available:9}]}]}]});
 assert.equal((await db.select().from(products).where(eq(products.sku,'B0')))[0]!.name,'Last (B0)');
 assert.equal((await db.select().from(productPrices).where(eq(productPrices.sku,'B0'))).find(p=>p.policyId==='p0')!.price,150);
 assert.equal((await db.select().from(productStock).where(eq(productStock.sku,'B0'))).find(p=>p.warehouseId==='w1')!.quantity,9);
});
test('re-syncing unchanged Sapo products keeps updated_at, prices and stock timestamps (catalog version stays the same)',async()=>{
 const {client}=await createTestDb();const db=drizzle(client,{schema}) as unknown as AnyDb;
 await db.insert(pricePolicies).values({id:'p0',name:'Policy 0',sortOrder:0});
 await db.insert(warehouses).values({id:'w1',name:'Warehouse 1'});
 const item=(name:string,price:number,qty:number)=>({products:[{id:7,name,variants:[{sku:'U1',price,variant_prices:[{price_list_name:'Policy 0',value:price}],inventories:[{location_name:'Warehouse 1',available:qty}]}]}]});
 await syncProducts(db,item('Same',100,5));
 const old='2000-01-01T00:00:00.000Z';
 await db.update(products).set({updatedAt:old});await db.update(productStock).set({updatedAt:old});
 await syncProducts(db,item('Same',100,5));
 assert.equal((await db.select().from(products))[0]!.updatedAt,old);
 assert.equal((await db.select().from(productStock))[0]!.updatedAt,old);
 // Chỉ tồn đổi: tồn ghi lại, sản phẩm giữ nguyên.
 await syncProducts(db,item('Same',100,6));
 assert.equal((await db.select().from(products))[0]!.updatedAt,old);
 const [s]=await db.select().from(productStock);assert.equal(s!.quantity,6);assert.notEqual(s!.updatedAt,old);
 // Giá đổi: giá ghi lại; tên đổi: sản phẩm ghi lại.
 await syncProducts(db,item('Same',120,6));
 assert.equal((await db.select().from(productPrices))[0]!.price,120);
 await syncProducts(db,item('Renamed',120,6));
 const [p]=await db.select().from(products);assert.match(p!.name,/Renamed/);assert.notEqual(p!.updatedAt,old);
});

import {setupLiquidation,proofPhoto} from './liquidation-fixture.ts';
export async function setupOrderLiquidation(){
 const f=await setupLiquidation();
 await f.client.query("delete from sales_contracts where id='liq-contract'");
 const path='/orders/liq-order/liquidation';
 const request=async(key=crypto.randomUUID(),who=f.emp,overrides:Record<string,unknown>={})=>{const view=await f.call(path,who);return f.call(path,who,'POST',{clientKey:key,originalsReceived:true,servicesCompleted:true,photos:[proofPhoto],expectedHash:view.data.proof?.hash,...overrides});};
 return {...f,path,request};
}

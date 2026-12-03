import {test} from 'node:test';import assert from 'node:assert/strict';
import {storeManagerBonus,type StoreManagerAssessment} from './store-manager-bonus.ts';
const base:StoreManagerAssessment={saleInAmount:180000000,scores:[.25,.25,.25,.25],variance:0,fraudConfirmed:false,reconciliationConfirmed:true,evidence:'PNH-TEST / biên bản đối soát giả'};
test('CHT Sale-in example and variance ceilings including exact one million',()=>{
 for(const [variance,amount] of [[0,900000],[1,450000],[1000000,450000],[1000001,0]])assert.equal(storeManagerBonus({...base,variance:variance!}).amount,amount);
 assert.equal(storeManagerBonus({...base,scores:[.1,.1,.1,.1],variance:1}).amount,360000);
 assert.equal(storeManagerBonus({...base,fraudConfirmed:true}).amount,0);
 assert.equal(storeManagerBonus({...base,saleInAmount:0}).amount,0);
});
test('missing or invalid assessment never defaults to a full management score',()=>{
 for(const patch of [{scores:[]},{scores:[.25,.25,.25]},{scores:[.3,0,0,0]},{scores:[null,0,0,0]},{saleInAmount:-1},{variance:-1},{variance:NaN},{reconciliationConfirmed:false},{evidence:''},{scores:[NaN,0,0,0]}])assert.throws(()=>storeManagerBonus({...base,...patch} as StoreManagerAssessment));
});

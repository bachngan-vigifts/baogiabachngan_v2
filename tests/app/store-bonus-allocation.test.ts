import {contractTest as test,assert} from '../TEST_TEMPLATE.ts';
import {allocateStoreBonus} from '../../src/modules/hr/domain/store-bonus.ts';
import {mergeParams} from '../../src/modules/hr/domain/params.ts';
const p=mergeParams({}),people=[{id:'cht',manager:true},...['a','b','c'].map(id=>({id,manager:false}))];
test('store fund follows final policy boundaries and weights conserve every VND',()=>{
 for(const [revenue,rate] of [[254999999,0],[255000000,.005],[299999999,.005],[300000000,.01],[360000000,.01],[360000001,.015]]){
  const a=allocateStoreBonus(p,revenue!,300000000,people);assert.equal(a.rate,rate);assert.equal(a.fund,Math.round(revenue!*rate!));assert.equal(a.shares.reduce((n,s)=>n+s.amount,0),a.fund);
 }
 const a=allocateStoreBonus(p,310252962,300000000,people);
 assert.equal(a.fund,3102530);assert.equal(a.totalWeight,4.5);
 assert.equal(a.shares.find(s=>s.id==='cht')!.amount,1034177);
 assert.deepEqual(a.shares.filter(s=>s.id!=='cht').map(s=>s.amount),[689451,689451,689451]);
 assert.deepEqual(allocateStoreBonus(p,310252962,300000000,[...people].reverse()),a);
});
test('monthly target is honored; no roster is never replaced by a made-up equal split',()=>{
 assert.equal(allocateStoreBonus(p,340000000,400000000,people).rate,.005);
 const empty=allocateStoreBonus(p,300000000,300000000,[]);assert.equal(empty.fund,3000000);assert.equal(empty.totalWeight,0);assert.deepEqual(empty.shares,[]);
 const a=allocateStoreBonus(p,300000100,300000000,[...people,people[0]!]);assert.equal(a.totalWeight,4.5);assert.equal(a.shares.reduce((n,s)=>n+s.amount,0),a.fund);
});

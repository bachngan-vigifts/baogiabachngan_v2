import {storeBonusRate} from './payroll.ts';
import type {PayrollParams} from './params.ts';

export interface StoreBonusAllocation {
 fund:number; rate:number; totalWeight:number;
 shares:{id:string;weight:number;amount:number}[];
}
/** Whole-VND fund; largest remainders, then stable member ID, conserve the fund exactly. */
export function allocateStoreBonus(params:PayrollParams,revenue:number,target:number,people:readonly {id:string;manager:boolean}[]):StoreBonusAllocation {
 if(!Number.isFinite(revenue)||!Number.isFinite(target)||Math.abs(revenue)>Number.MAX_SAFE_INTEGER)throw new Error('Invalid store bonus basis');
 const rate=storeBonusRate(params,revenue,target),fund=Math.round(Math.max(0,revenue)*rate);
 if(!Number.isSafeInteger(fund))throw new Error('Invalid store bonus fund');
 const rows=[...new Map(people.map(p=>[p.id,p])).values()].map(p=>({id:p.id,weight:p.manager?1.5:1})).sort((a,b)=>a.id.localeCompare(b.id,'en'));
 const totalWeight=rows.reduce((n,p)=>n+p.weight,0),units=totalWeight*2;
 // BigInt prevents large VND amounts losing precision during weighted multiplication.
 const parts=rows.map(p=>{const n=BigInt(fund)*BigInt(p.weight*2);return {...p,amount:Number(n/BigInt(units)),remainder:Number(n%BigInt(units))};});
 let remaining=fund-parts.reduce((n,p)=>n+p.amount,0);
 for(const p of [...parts].sort((a,b)=>b.remainder-a.remainder||a.id.localeCompare(b.id,'en')))if(remaining>0){p.amount++;remaining--;}
 return {fund,rate,totalWeight,shares:parts.map(({remainder,...p})=>p)};
}

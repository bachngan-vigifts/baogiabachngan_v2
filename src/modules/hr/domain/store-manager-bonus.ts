/** Approved CHT inputs. Missing scores/stock reconciliation must never become 100%. */
export interface StoreManagerAssessment {
 saleInAmount:number;scores:[number,number,number,number];variance:number;
 fraudConfirmed:boolean;reconciliationConfirmed:boolean;evidence:string;
}
export function storeManagerBonus(a:StoreManagerAssessment){
 if(!a||!Number.isSafeInteger(a.saleInAmount)||a.saleInAmount<0||a.saleInAmount>100_000_000_000||!Number.isSafeInteger(a.variance)||a.variance<0||!Array.isArray(a.scores)||a.scores.length!==4||a.scores.some(n=>typeof n!=='number'||!Number.isFinite(n)||n<0||n>.25)||typeof a.fraudConfirmed!=='boolean'||a.reconciliationConfirmed!==true||typeof a.evidence!=='string'||a.evidence.trim().length<3||a.evidence.length>2000)throw new Error('Nhập đủ giá trị hàng đã nhận, 4 điểm từ 0 đến 0,25, lệch kho đã đối soát và căn cứ chứng từ.');
 const score=Number(a.scores.reduce((s,n)=>s+n,0).toFixed(8));
 const cap=a.fraudConfirmed?0:a.variance===0?1:a.variance<=1_000_000?.5:0;
 const factor=Math.min(score,cap),amount=Math.round(a.saleInAmount*.005*factor);
 return {score,cap,factor,amount,rate:.005};
}

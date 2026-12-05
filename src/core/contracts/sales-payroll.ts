import type {AnyDb} from '../db/client.ts';
/** Nguồn thưởng sao: HĐKT, hoặc đơn hàng CRM không có HĐKT (`docType:'order'`, `contractId` = 'order:'+id). Thưởng thanh lý chỉ có ở HĐKT. */
export interface ContractFact{rewardEligible?:boolean;docType?:'contract'|'order';contractId:string;contractNo:string;customerName:string;ownerId:string;signedDate:string|null;subtotal:number;status:string;orderStatus:string;liquidatedAt:string|null;liquidationValid:boolean;revision:number;}
/** members.contracts = approved CRM orders once per order/date/owner, with or without HĐKT; contracts[] is the separate reward source. */
export interface SalesFacts{members:Map<string,{newCustomers:number;transactions:number;contracts:number;netRevenue?:number;netRevenueIssues?:number}>;contracts:ContractFact[];}
export type CrmFactsOf=(db:AnyDb,month:string,previousContractIds?:readonly string[],lock?:boolean,options?:{approvedOnly?:boolean})=>Promise<SalesFacts>;
/** Approved customer profiles, counted once per customer and credited to the creator. */
export type NewCustomerFactsOf=(db:AnyDb,from:string,next:string)=>Promise<Map<string,number>>;

export interface TeamRevenueFacts {
 bonuses?:Record<'bn'|'lock',{fund:number;rate:number;totalWeight:number;shares:{id:string;weight:number;amount:number}[]}>;
 policyMonth:string;bonusMode:'threshold'|'tiers';target:number;
 bn:{crm:number;pos:number;revenue:number;issues:number;reconciliationPending?:boolean;registerId:string};
 lock:{crm:number;pos:number;revenue:number;issues:number;reconciliationPending?:boolean;registerId:string};
}
export type TeamRevenueOf=(db:AnyDb,month:string)=>Promise<TeamRevenueFacts|null>;

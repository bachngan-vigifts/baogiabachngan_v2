import type {AnyDb} from '../db/client.ts';
/** Source basis is saved with the payslip; never added again as an adjustment. */
export interface StoreManagerPayroll {
 registerId:string;month:string;
 saleIn?:{amount:number;factor:number;score:number;cap:number;basis:number;approvedAt:string;approvedBy:string;revision:number;criteria:number[];variance:number;fraudConfirmed:boolean;evidence:string};
 saleInPending?:boolean;
 responsibility:{total:number;parts:{pending?:boolean;reason?:string;slot:string;amount:number;fails:number}[]};
}
export type StoreManagerPayrollOf=(db:AnyDb,month:string,ids:readonly string[])=>Promise<Map<string,StoreManagerPayroll>>;

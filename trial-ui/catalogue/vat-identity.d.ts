export function normalizeVatSku(value:unknown):string;
export function vatIdentity(item:{sku?:string;crmSku?:string;sharedId?:string;url?:string;name?:string;brand?:string;listVat?:{policyId:string;sku:string;basis:string|null;rate:number|null;needsConfirmation?:boolean}}):string;

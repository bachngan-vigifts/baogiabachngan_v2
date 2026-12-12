export const normalizeVatSku=value=>String(value??'').trim().toUpperCase();

export function vatIdentity(item){
 const vat=item.listVat,sku=normalizeVatSku(item.sku);
 let sourceUrl='';
 if(item.url){
  const url=new URL(item.url);
  sourceUrl=url.origin.replace('://www.','://')+url.pathname.replace(/\/$/,'');
 }
 return JSON.stringify([sku,normalizeVatSku(item.crmSku),item.sharedId||'',sourceUrl,
  sku?'':String(item.name||'').trim(),item.brand||'',vat?.policyId||'',
  normalizeVatSku(vat?.sku),vat?.basis??null,vat?.rate??null,vat?.needsConfirmation===true]);
}

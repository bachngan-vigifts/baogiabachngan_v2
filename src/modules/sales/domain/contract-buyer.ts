// The contract's registered buyer address and the order's delivery address are distinct.
export function contractBuyer(source:Record<string,unknown>){
 const field=(key:string)=>typeof source[key]==='string'?source[key].trim():'';
 if(!field('customer'))return null;
 return {id:field('customerId'),name:field('customer'),address:field('customerAddress'),
  taxCode:field('customerTaxCode'),contact:field('contact'),code:field('customerCode')};
}

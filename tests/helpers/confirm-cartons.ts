/** Provide explicit synthetic carton checks for existing fulfilment fixtures only. */
export async function confirmCartons<C extends string|undefined>(
  call:(path:string,cookie:C,method:string,body?:any)=>Promise<any>,
  path:string,cookie:C,method:'POST',body:Record<string,unknown>
){
  const view=await call(path.slice(0,-'/confirm'.length),cookie,'GET');
  const lines:{id:string}[]=view.data?.lines??[];
  return call(path,cookie,method,{
    cartonCheck:{total:1,packingDate:'2025-01-02',countConfirmed:true,dateConfirmed:true,
      printedDates:Object.fromEntries(lines.map(l=>[l.id,'2025-01-01']))},
    ...body,
  });
}

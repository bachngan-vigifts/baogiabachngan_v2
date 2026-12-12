// Owned by the GHN delivery transition. Legacy and manually entered dates have no marker.
export interface GhnDeliveryTime {
  code: string;
  at: string;
  source: 'estimate' | 'callback';
}

export function ghnDeliveryTimeSource(marker:GhnDeliveryTime|undefined,code:string|null,at:string|null){
  return marker && marker.code===code && marker.at===at ? marker.source : undefined;
}

// Once a full delivery has been observed, its physical delivery cannot have occurred later.
export function confirmsGhnDelivery(marker:GhnDeliveryTime|undefined,currentAt:string|null,stamp:GhnDeliveryTime){
  return stamp.source==='callback' && ghnDeliveryTimeSource(marker,stamp.code,currentAt)==='estimate'
    && Date.parse(stamp.at)<=Date.parse(marker!.at);
}

export function deliveryTime(code:string,observedAt:string,reportedAt:string|null,callback:boolean):GhnDeliveryTime {
  const dated=reportedAt && /(?:Z|[+-]\d\d:\d\d)$/i.test(reportedAt) && Date.parse(reportedAt)<=Date.parse(observedAt);
  // Detail.updated_date is a carrier update time. Only the authenticated delivery event confirms it.
  return {code,source:callback && dated?'callback':'estimate',at:dated?new Date(reportedAt).toISOString():observedAt};
}

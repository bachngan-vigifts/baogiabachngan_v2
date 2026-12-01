/** Business buckets shared by task lists; no extra worker or recurring task copies. */
export function dailyTaskKind(key: string | null) {
 if(!key)return null;
 if(key.startsWith('order-due:'))return 'prepare';
 if(key.startsWith('delivery-confirm:'))return 'delivery';
 if(key.startsWith('liquidation:'))return 'liquidation';
 if(key.startsWith('debt-overdue:')||key.startsWith('debt-overdue-acc:'))return 'debt';
 if(key.startsWith('invoice:')||key.startsWith('invoice-web:'))return 'invoice';
 return null;
}
export const DAILY_PREFIXES=['order-due:','delivery-confirm:','liquidation:','debt-overdue:','debt-overdue-acc:','invoice:','invoice-web:'];

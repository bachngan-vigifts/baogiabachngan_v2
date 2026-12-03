import {admsDate,type AdmsLog} from './adms.ts';
export const SYNCTIME_START='2026-12-01';
/** Only the observed SyncTime envelope; unknown/unsafe fields stay in the inbox. */
export function parseSynctime(payload:string):{logs:AdmsLog[];rejected:number;beforeStart:number}{
 let p:any;try{p=JSON.parse(payload);}catch{return {logs:[],rejected:1,beforeStart:0};}
 if(p?.source!=='synctime'||!Number.isSafeInteger(p.company_id)||p.company_id<=0||!Array.isArray(p.logs))return {logs:[],rejected:1,beforeStart:0};
 const logs:AdmsLog[]=[];let rejected=0,beforeStart=0;
 for(const r of p.logs){
  if(!r||!((typeof r.id==='number'&&Number.isSafeInteger(r.id)&&r.id>=0)||(typeof r.id==='string'&&/^\d{1,64}$/.test(r.id)))||typeof r.emp_code!=='string'||!r.emp_code.trim()||r.emp_code.length>100||typeof r.check_time!=='string'||!/^20\d{2}-\d{2}-\d{2} (?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(r.check_time)||!admsDate(r.check_time.slice(0,10))||r.check_time_iso!==r.check_time.replace(' ','T')+'+07:00'||![0,1,4,5,255].includes(r.punch_state)||typeof r.sn!=='string'||r.sn.length>100||!['device','api','usb'].includes(r.source)){rejected++;continue;}
  if(r.check_time.slice(0,10)<SYNCTIME_START){beforeStart++;continue;}
  logs.push({companyId:p.company_id,logId:String(r.id),empCode:r.emp_code.trim(),fullName:'',checkTime:r.check_time,punchState:r.punch_state,deviceSerial:r.sn,source:'synctime:'+r.source});
 }
 return {logs,rejected,beforeStart};
}
/** Unknown direction/OT/missing punches are review-only; elapsed span is never paid time. */
export function workedMinutes(logs:AdmsLog[]):number|null{
 const rows=[...new Map(logs.map(l=>[l.checkTime+'|'+l.punchState,l])).values()].sort((a,b)=>a.checkTime.localeCompare(b.checkTime));
 if(!rows.length||rows.length%2)return null;
 let minutes=0;for(let i=0;i<rows.length;i+=2){const a=rows[i]!,b=rows[i+1]!;if(a.punchState!==0||b.punchState!==1||a.deviceSerial!==b.deviceSerial)return null;const n=(Date.parse(b.checkTime.replace(' ','T')+'+07:00')-Date.parse(a.checkTime.replace(' ','T')+'+07:00'))/60000;if(n<=0)return null;minutes+=n;}
 return minutes;
}

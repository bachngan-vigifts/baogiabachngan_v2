import {AppError} from '../../../core/errors.ts';
/** Same company receiving accounts as quotation payment terms. No receipt is created. */
export function orderPaymentQr(input:{channel:string;status:string;quoteType:string;orderNo:string;contract?:{legalEntity:string;contractNo:string}|null;balance:number;held:number}){
 if(input.channel!=='crm'||input.status==='cancelled')throw new AppError(409,'Chỉ tạo QR cho đơn CRM chưa hủy.');
 const amount=Math.max(0,input.balance-input.held);
 if(!Number.isSafeInteger(amount)||amount<=0)throw new AppError(409,'Không còn số tiền có thể thu bằng QR.');
 const entity=input.contract?.legalEntity||(input.quoteType==='VIGIFTS'?'VG':['HRC','B2B'].includes(input.quoteType)?'BN':'');
 if(!['VG','BN'].includes(entity))throw new AppError(409,'Chưa xác định được pháp nhân nhận tiền.');
 const account=entity==='VG'?'159063909':'579268',bank='ACB';
 const holder=entity==='VG'?'CONG TY TNHH SAN XUAT THUONG MAI QUANG CAO VIGIFTS':'CONG TY TNHH SAN XUAT THUONG MAI BACH NGAN';
 const reference=input.contract?.contractNo||input.orderNo;
 const content='Thanh toan '+reference;
 return {amount,entity,bank,account,holder,reference,content,url:`https://img.vietqr.io/image/${bank}-${account}-compact2.png?amount=${amount}&addInfo=${encodeURIComponent(content)}&accountName=${encodeURIComponent(holder)}`};
}

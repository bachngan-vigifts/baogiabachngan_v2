import {AppError} from '../core/errors.ts';
import {json,type Router} from '../core/http/router.ts';
import type {StaffEnv} from '../modules/staff/api/auth-routes.ts';
import {isMonth} from '../modules/hr/domain/payroll.ts';
import {deliveredRevenue} from './delivered-revenue.ts';
/** Đối chiếu DS theo ngày giao (chỉ đọc, chỉ Manager). Không ghi dữ liệu, không đổi phiếu lương. */
export function registerDeliveredRevenueRoutes(router:Router<StaffEnv>){
 router.get('/hr/delivered-revenue/:month',async c=>{
  const month=c.params.month;if(!isMonth(month))throw new AppError(400,'Tháng không hợp lệ.');
  return json(await deliveredRevenue(c.env.db,month));
 },'admin');
}

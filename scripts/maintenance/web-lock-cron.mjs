// Cron hosting chạy hàng đợi WordPress (WP-Cron / Action Scheduler) của web Lock. MODE=list|add.
// add: thêm đúng 1 dòng chạy wp-cron.php bằng PHP trên chính máy chủ mỗi 5 phút (không đi qua Cloudflare);
// không thêm nếu đã có dòng chạy wp-cron mỗi phút / 5 phút. Không xoá dòng nào. Gỡ tay trong cPanel → Cron Jobs nếu cần.
import { cron, cronJobs, describeCron, docroot, redact } from './web-lock-woo.mjs';
const MODE = process.env.MODE === 'add' ? 'add' : 'list';
let jobs = await cronJobs();
console.log(`Cron hiện có: ${jobs.length} dòng`); for (const x of jobs) console.log('  ' + describeCron(x));
const frequent = jobs.filter(x => /wp-cron\.php/.test(x.command) && (x.minute === '*' || x.minute === '*/1' || x.minute === '*/5') && x.hour === '*');
console.log(frequent.length ? `Đã có ${frequent.length} dòng chạy wp-cron mỗi 1–5 phút.` : 'CHƯA có dòng chạy wp-cron mỗi 1–5 phút.');
if (MODE === 'add') {
  if (frequent.length) { console.log('Không thêm.'); process.exit(0); }
  if (!docroot) throw new Error('Thiếu LOCKNLOCK_DOCROOT');
  const command = `cd ${docroot} && php -q wp-cron.php >/dev/null 2>&1`;
  const r = await cron('add_line', { minute: '*/5', hour: '*', day: '*', month: '*', weekday: '*', command });
  jobs = await cronJobs();
  const ok = jobs.some(x => x.minute === '*/5' && x.command === command);
  console.log(ok ? 'Đã thêm cron mỗi 5 phút.' : 'LỖI thêm cron: ' + redact(JSON.stringify(r?.error || r?.data || r)).slice(0, 200));
  process.exit(ok ? 0 : 1);
}

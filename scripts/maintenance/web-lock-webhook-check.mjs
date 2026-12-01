// Chẩn đoán webhook đơn web Lock → CRM (CHỈ ĐỌC): đơn trên web từ FROM, webhook, cron hosting.
// Không in thông tin khách, không in URL nhận webhook (có token), không in khoá.
import { writeFileSync } from 'node:fs';
import { woo, wooAll, cronJobs, describeCron, redact } from './web-lock-woo.mjs';
const from = /^\d{4}-\d{2}-\d{2}$/.test(process.env.FROM || '') ? process.env.FROM : '2026-11-25';
const report = { readAt: new Date().toISOString(), from };
const orders = await wooAll('/orders', { after: `${from}T00:00:00`, orderby: 'date', order: 'asc', status: 'any', _fields: 'id,number,status,date_created_gmt,date_modified_gmt,created_via' });
report.orders = orders.map(o => ({ id: o.id, number: o.number, status: o.status, created: o.date_created_gmt, modified: o.date_modified_gmt, via: o.created_via }));
const hooks = await woo('/webhooks', { per_page: 100 });
report.webhooks = hooks.ok ? hooks.body.map(h => ({ id: h.id, name: h.name, status: h.status, topic: h.topic, apiVersion: h.api_version ?? null, failures: h.failure_count ?? null, created: h.date_created_gmt, modified: h.date_modified_gmt, deliversToCrm: /\/integrations\/woocommerce\/lock\/order/.test(h.delivery_url || '') })) : hooks;
try { const jobs = await cronJobs(); report.cron = { count: jobs.length, jobs: jobs.map(describeCron) }; } catch (e) { report.cron = { error: redact(e.message) }; }
const json = redact(JSON.stringify(report, null, 1));
writeFileSync('web-lock-webhook-check.json', json);
console.log(json);

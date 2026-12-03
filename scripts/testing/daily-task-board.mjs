import {sql} from 'drizzle-orm';
import {tasks} from '../../src/modules/tasks/schema.ts';
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { setupSepay } from "../../tests/helpers/sepay-fixture.ts";
import { customerPayments, deliveries } from "../../src/modules/sales/schema.ts";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const f = await setupSepay(), root = fileURLToPath(new URL("../../trial-ui/", import.meta.url)), out = process.env.BROWSER_EVIDENCE_DIR || "/tmp/daily-task-board";
await mkdir(out, { recursive: true });
const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const in3=new Date(Date.parse(today+'T00:00:00Z')+3*86400000).toISOString().slice(0,10);
const a=await f.order('DAILY-PREPARE',{expectedDeliveryDate:in3});
await f.order('DAILY-LIQUIDATION',{status:'delivered',invoiceStatus:'requested',invoiceRequestedAt:f.stamp});
await f.db.insert(deliveries).values({id:'daily-delivery',orderId:a.id,deliveryNo:'GIAO-DAILY',plannedDate:today,status:'in_transit',createdBy:'mgr',createdAt:f.stamp,updatedAt:f.stamp});
await f.db.execute(sql`drop table if exists order_liquidation_requests cascade`);
await f.db.execute(sql`create table order_liquidation_requests(order_id text,status text)`);
await f.call('/tasks?refresh=1&view=all',f.mgr);
await f.db.insert(tasks).values(Array.from({length:501},(_,i)=>({id:'page-fixture-'+i,autoKey:'invoice:page-fixture-'+i,source:'invoice',title:i===0?'OLD-URGENT-2020':'PAGE-FIXTURE-'+i,assigneeId:'emp',priority:i===0?'urgent':'normal',dueDate:i===0?'2020-01-01':'2030-01-01',createdAt:i===0?'2020-01-01T00:00:00Z':f.stamp,updatedAt:f.stamp})));
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url, "http://local");
    if (u.pathname.startsWith("/api/staff/")) {
      const chunks = [];
      for await (const x of req) chunks.push(x);
      const token = req.headers.authorization?.replace(/^Bearer /, "");
      const r = await f.call(u.pathname.slice(10) + u.search, token ? "__Host-bn-session=" + token : "", req.method, chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : void 0);
      res.writeHead(r.status, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify(r.data));
      return;
    }
    const path = u.pathname === "/" ? "/index.html" : u.pathname;
    let data = await readFile(root + path);
    if (path === "/index.html") data = Buffer.from(data.toString().replace("<head>", '<head><meta name="bn-api" content="/api/staff">'));
    res.writeHead(200, { "content-type": path.endsWith(".js") ? "text/javascript" : path.endsWith(".css") ? "text/css" : path.endsWith(".ttf") ? "font/ttf" : "text/html" }).end(data);
  } catch (e) {
    res.writeHead(500).end(e.message);
  }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const origin = "http://127.0.0.1:" + server.address().port, browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium", args: ["--no-sandbox"] }), results = [];
try {
 const user=(await f.call('/me',f.mgr)).data.user;
 for(const width of [390,1280]) {
  const context=await browser.newContext({viewport:{width,height:1000},locale:'vi-VN'});
  await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
  await context.addInitScript(({token,user})=>{localStorage.setItem('bn-v2-session',token);localStorage.setItem('bn-v2-session-profile',JSON.stringify({session:token,user}));},{token:f.mgr.split('=')[1],user});
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/#/tasks');
  await page.locator('#tasks-view [data-v="all"]').click();
  await page.locator('[data-group="daily"]').click();
  await page.locator('[data-cat="liquidation"]').waitFor();
  assert.equal(await page.locator('#tasks-list [data-cat]').count(),5);
  const text=await page.locator('#tasks-list').innerText();
  assert.match(text,/DAILY-PREPARE/);assert.match(text,/GIAO-DAILY/);assert.match(text,/OLD-URGENT-2020/);
  await page.locator('[data-daily-page="500"]').click();
  await page.getByText('Trang 2',{exact:true}).waitFor();
  assert.match(await page.locator('#tasks-list').innerText(),/DAILY-LIQUIDATION/);
  await page.locator('[data-daily-page="0"]').click();
  await page.getByText('Trang 1',{exact:true}).waitFor();
  assert.match(await page.locator('#tasks-list').innerText(),/OLD-URGENT-2020/);
  assert.match(text,/Kế toán/);assert.match(text,/trước 3 ngày/);
  await page.screenshot({path:out+'/'+width+'.png',fullPage:true});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);assert.deepEqual(errors,[]);
  await context.close();
 }
 console.log('PASS daily board 390/1280px: five groups, real fixture API, responsibilities and source tasks; no production writes');
} finally {await browser.close();await new Promise(r=>server.close(r));await f.client.close();}

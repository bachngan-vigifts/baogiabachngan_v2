import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { setupSepay } from "../../tests/helpers/sepay-fixture.ts";
import { eq } from "drizzle-orm";
import { posRegisters, webStoreOrders } from "../../src/modules/sales/pos-schema.ts";
import { sepayTransactions } from "../../src/modules/integrations/schema.ts";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const f = await setupSepay(), root = fileURLToPath(new URL("../../trial-ui/", import.meta.url));
  await f.client.exec('UPDATE refund_evidence_rollout SET active=true WHERE version=1');

await f.db.update(posRegisters).set({bankAccount:"579268",bankAccountName:"Bách Ngân"}).where(eq(posRegisters.id,f.registerId));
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
const origin = "http://127.0.0.1:" + server.address().port, browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium", args: ["--no-sandbox"] });
try {
  const user = (await f.call("/me", f.mgr)).data.user;
  for (const width of [390, 1280]) {
    const e = {id:"fixture-in-"+width}, debit = "fixture-out-"+width, order = "fixture-web-"+width;
    await f.db.insert(webStoreOrders).values({id:order,source:"minhlong",externalId:order,orderNo:order,registerId:f.registerId,status:"refunded",currency:"VND",total:75000,orderedAt:f.stamp,updatedAt:f.stamp});
    const evidence = {amount:75000,accountNumber:"579268",transactionAt:f.stamp,receivedAt:f.stamp,payload:"{}"};
    await f.db.insert(sepayTransactions).values([
      {...evidence,id:e.id,providerId:e.id,transferType:"in",content:"Thanh toán mẫu",status:"matched",webOrderId:order},
      {...evidence,id:debit,providerId:debit,transferType:"out",content:"Trả lại khách mẫu",status:"review"},
    ]);
    const context = await browser.newContext({ viewport: { width, height: 1e3 }, locale: "vi-VN" });
    await context.route("**/*", (r) => r.request().url().startsWith(origin + "/") ? r.continue() : r.abort());
    await context.addInitScript(({ token, user: user2 }) => {
      localStorage.setItem("bn-v2-session", token);
      localStorage.setItem("bn-v2-session-profile", JSON.stringify({ session: token, user: user2 }));
    }, { token: f.mgr.split("=")[1], user });
    const page = await context.newPage(), errors = [];
    page.on("pageerror", (x) => errors.push(x.message));
    await page.goto(origin + "/#/sepay?from=2026-11-08&to=2026-11-08");
    await page.locator(`[data-open="${e.id}"]`).click();
    const panel = page.locator("[data-refund-panel]");
    await panel.getByRole("button",{name:"Đối soát khoản hoàn",exact:true}).click();
    await panel.locator("[name=provider]").fill(debit);
    await panel.getByRole("button",{name:"Kiểm tra khoản hoàn"}).click();
    await panel.locator("[name=reason]").fill("Hết hàng, đã kiểm tra sao kê mẫu");
    await panel.getByRole("checkbox").check();
    await panel.getByRole("button",{name:"Xác nhận đối soát khoản hoàn"}).click();
    const saved = panel.locator("[data-refund-body] > p").filter({hasText:"SePay "+debit}).filter({hasText:"Hết hàng, đã kiểm tra sao kê mẫu"});
    await saved.waitFor();
    assert.equal(await panel.locator("[data-refund-body] > p").first().locator("b").last().textContent(),"0 ₫");
    assert.equal(await panel.locator("[name=provider]").count(),0);
    assert.deepEqual(errors,[]);
    await context.close();
    console.log("Đối soát hoàn đủ qua API giả lập cục bộ:",width);
  }
} finally { await browser.close(); server.close(); await f.client.close(); }

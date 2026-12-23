/** Two fresh CRM processes sharing one temporary Postgres DB. The only sender is a local counter. */
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import * as schema from '../../src/db/schema.ts';
import { createAppRouter } from '../../src/app/router.ts';

if (process.send) {
  const router = createAppRouter();
  process.send('ready');
  const [{ url, cookie, requestId }] = await once(process,'message');
  const client = postgres(url,{max:2});
  try {
    let sends = 0;
    const response = await router.handle(new Request('https://trial.test/api/staff/purchase-orders/a1/send-email',{
      method:'POST',headers:{cookie,origin:'https://trial.test','content-type':'application/json'},
      body:JSON.stringify({revision:1,clientKey:requestId,pdf:Buffer.from('%PDF-1.4 example').toString('base64')})
    }),{db:drizzle(client,{schema}),passwordIterations:1000,sapoOrderPush:'off',mailer:{
      apiKey:'re_test_key_123456',from:'CRM <crm@example.test>',
      fetch:async()=>{sends++;await delay(150);return Response.json({id:'fake'});}
    }});
    process.send({status:response.status,sends});
  } finally {await client.end();process.disconnect();}
} else {
  const target = new URL(process.env.TEST_PG_URL);
  assert.ok(['localhost','127.0.0.1'].includes(target.hostname));
  const {setupEarly} = await import('../../tests/helpers/purchase-early-fixture.ts');
  const f = await setupEarly();
  try {
    const {rows:[{name}]} = await f.client.query('select current_database() as name');
    assert.match(name,/^t_[a-f0-9]{32}$/);
    target.pathname = '/'+name;
    await f.db.update(schema.incomingShipments).set({supplierEmail:'orders@example.test'});
    await f.db.update(schema.incomingShipmentLines).set({price:100});
    const workers = ['mgr','kt'].map(()=>fork(new URL(import.meta.url),[],{execArgv:['--import','tsx']}));
    const wait = child=>Promise.race([once(child,'message').then(([m])=>m),once(child,'exit').then(()=>{throw Error('worker exited early')})]);
    assert.deepEqual(await Promise.all(workers.map(wait)),['ready','ready']);
    const results=await Promise.all(workers.map((child,i)=>{
      const result=wait(child);
      child.send({url:target.href,cookie:i?f.cookies.kt:f.cookies.mgr,requestId:'session-'+i});
      return result;
    }));
    assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
    assert.equal(results.reduce((n,r)=>n+r.sends,0),1);
    const {call,cookies,env}=f;
    let repeats=0;
    env.mailer={apiKey:'re_test_key_123456',from:'CRM <crm@example.test>',fetch:async()=>{repeats++;return Response.json({id:'fake'});}};
    const retry=await call('/purchase-orders/a1/send-email',cookies.mgr,'POST',
      {revision:1,clientKey:'third-session',pdf:Buffer.from('%PDF-1.4 example').toString('base64')});
    assert.equal(retry.status,409);
    assert.equal(repeats,0);
    console.log('PASS two processes and a fresh retry, one fake email');
  } finally {await f.client.close();}
}

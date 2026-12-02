import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {setup} from '../helpers/pos-fixture.ts';
import {syncJobs} from '../../src/core/db/schema.ts';
import {enqueueSyncJob, type SyncStep} from '../../src/core/jobs/sync-jobs.ts';
import {runSyncTickBatch} from '../../src/app/sync-job-worker.ts';

// A fake job: each step advances a counter in the saved state; done after `total` steps.
const counter=(total:number,onStep?:(n:number)=>void)=>async(_kind:string,state:Record<string,unknown>):Promise<SyncStep>=>{
  const n=Number(state.n??0)+1;onStep?.(n);
  return{state:{n},result:{n},done:n>=total};
};
const saved=async(db:Awaited<ReturnType<typeof setup>>['db'],key='warehouse')=>{
  const [row]=await db.select().from(syncJobs).where(eq(syncJobs.key,key));
  return{n:JSON.parse(row!.state).n as number|undefined,status:row!.status};
};

test('one call runs up to maxSteps and checkpoints every step',async()=>{
  const {db}=await setup();
  await enqueueSyncJob(db,'warehouse');
  const r=await runSyncTickBatch(db,counter(100),{maxSteps:20,budgetMs:60_000});
  assert.equal(r.steps,20);assert.equal(r.worked,true);
  assert.deepEqual(await saved(db),{n:20,status:'queued'},'stops at the step limit with progress saved, job still queued');
  const next=await runSyncTickBatch(db,counter(100),{maxSteps:20,budgetMs:60_000});
  assert.equal(next.steps,20);assert.equal((await saved(db)).n,40,'next call resumes from the saved cursor');
});

test('default is one step per call (legacy behaviour)',async()=>{
  const {db}=await setup();
  await enqueueSyncJob(db,'warehouse');
  assert.equal((await runSyncTickBatch(db,counter(100))).steps,1);
  assert.equal((await saved(db)).n,1);
});

test('stops once the time budget is spent; the step in progress still finishes and is saved',async()=>{
  const {db}=await setup();
  await enqueueSyncJob(db,'warehouse');
  let now=0;
  const r=await runSyncTickBatch(db,counter(100,()=>{now+=8_000;}),{maxSteps:20,budgetMs:20_000},()=>now);
  // 0s start → step1 (8s) → step2 (16s) → step3 (24s) → 24s ≥ 20s: no step 4.
  assert.equal(r.steps,3);
  assert.deepEqual(await saved(db),{n:3,status:'queued'});
});

test('stops when the queue is empty and reports idle when nothing ran',async()=>{
  const {db}=await setup();
  assert.deepEqual(await runSyncTickBatch(db,counter(5),{maxSteps:20}),{worked:false,steps:0});
  await enqueueSyncJob(db,'warehouse');
  const r=await runSyncTickBatch(db,counter(5),{maxSteps:20});
  assert.equal(r.steps,5);assert.equal(r.worked,true);assert.equal((r as {done?:boolean}).done,true);
  assert.deepEqual(await saved(db),{n:5,status:'completed'});
});

test('a failing step ends the batch without losing the steps already saved',async()=>{
  const {db}=await setup();
  await enqueueSyncJob(db,'warehouse');
  const r=await runSyncTickBatch(db,counter(100,n=>{if(n===4)throw new Error('provider down');}),{maxSteps:20});
  assert.equal(r.steps,4);assert.equal((r as {failed?:boolean}).failed,true);
  const s=await saved(db);
  assert.equal(s.n,3,'steps 1–3 stay checkpointed; the failed step is retried later');
  assert.equal(s.status,'queued');
});

test('several jobs share one call and each keeps its own cursor',async()=>{
  const {db}=await setup();
  await enqueueSyncJob(db,'warehouse');await enqueueSyncJob(db,'ghn');
  const r=await runSyncTickBatch(db,counter(3),{maxSteps:20});
  assert.equal(r.steps,6);
  assert.deepEqual(await saved(db,'warehouse'),{n:3,status:'completed'});
  assert.deepEqual(await saved(db,'ghn'),{n:3,status:'completed'});
});

test('a call that cannot get the dispatcher lease does no work',async()=>{
  const {db}=await setup();
  await enqueueSyncJob(db,'warehouse');
  // Another call holds the dispatcher lease.
  await db.insert(syncJobs).values({key:'__dispatcher',kind:'__dispatcher',status:'idle',token:'other-call',leaseUntil:new Date(Date.now()+60_000).toISOString(),availableAt:'1970-01-01T00:00:00.000Z',updatedAt:'1970-01-01T00:00:00.000Z'});
  assert.deepEqual(await runSyncTickBatch(db,counter(5),{maxSteps:20}),{worked:false,steps:0});
  assert.equal((await saved(db)).n,undefined);
});

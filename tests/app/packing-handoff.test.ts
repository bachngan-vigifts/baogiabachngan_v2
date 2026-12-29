import postgres from 'postgres';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const url=process.env.TEST_PG_URL;
const migration=readFileSync('migrations/postgres/20261230090200_packing_links.sql','utf8');
const acl=readFileSync('scripts/sql/assert-packing-writer.sql','utf8');
const gate=readFileSync('scripts/sql/assert-packing-links.sql','utf8');
test('handoff: pending old writer, rollback, replay, conflicts and missing links',{skip:!url},async()=>{
 const db=postgres(url!,{max:3,onnotice:()=>{}});
 const ns='handoff_'+crypto.randomUUID().replaceAll('-','');
 const role='w_'+ns;
 const fixture=`
 create table audit_logs(id text primary key,action text,entity_id text,data text,actor_id text,created_at text default 't');
 create table sales_order_lines(id text primary key,order_id text);
 create table purchase_early_request_lines(id text primary key,request_id text,sku text);
 create unique index idx_purchase_early_lines_sku on purchase_early_request_lines(request_id,sku);
 create table packing_slips(id text primary key,order_id text);
 create table incoming_shipment_lines(id text primary key);
 create table purchase_early_request_allocations(id text primary key,purchase_line_id text);
 create table deliveries(id text primary key,order_id text);
 create table purchase_early_requests(id text primary key);
 insert into sales_order_lines values ('L','O');
 insert into incoming_shipment_lines values ('P');
 insert into deliveries values ('D','O'),('D2','O');
 insert into purchase_early_request_allocations values ('A','P');
 insert into packing_slips select 's'||n,'O' from generate_series(0,4)n;
 insert into purchase_early_requests select k||n from generate_series(0,4)n,unnest(array['p','c']) k;`;
 const txn=async(fn:(q:postgres.TransactionSql)=>Promise<void>)=>db.begin(async q=>{
   await q`set local search_path to ${q(ns)}`;await fn(q);
 });
 const trip=(q:postgres.TransactionSql,i:number,d='D')=>q`insert into audit_logs(id,action,entity_id,data) values(${crypto.randomUUID()},'packing-trip',${'s'+i},${JSON.stringify({deliveryId:d})})`;
 const old=async(q:postgres.TransactionSql,i:number)=>{
   await q`insert into audit_logs(id,action,entity_id,data) values
    (${'s'+i},'packing-early-plan','A','{"poLine":"P","orderLineId":"L","receivedBefore":0,"qty":1300}'),
    (${'child'+i},'early-request-split-child',${'c'+i},${JSON.stringify({parentId:'p'+i,key:'k'})}),
    (${'parent'+i},'early-request-split',${'p'+i},${JSON.stringify({childIds:['c'+i]})})`;
   await trip(q,i);
 };
 try{
  await db`create schema ${db(ns)}`;
  await txn(async q=>{await q.unsafe(fixture);await old(q,0);await trip(q,0);});
  await assert.rejects(txn(async q=>{await trip(q,0,'D2');await q.unsafe(migration);}),/Unmatched packing evidence|duplicate key/);
  let pending:Promise<unknown>|undefined;
  await txn(async q=>{
    await q.unsafe(migration);
    pending=txn(async w=>{await old(w,1);});
    await q`select pg_sleep(0.1)`;
  });
  await pending;
  await assert.rejects(txn(async q=>{await q.unsafe(gate);}),/Missing early ownership schema/);
  await txn(async q=>{await q.unsafe(readFileSync('migrations/postgres/20261230090100_early_order_line.sql','utf8'));});
  for(const [bad,reason] of [
    ['alter table purchase_early_request_lines drop column owner_snapshot',/Missing early ownership schema/],
    ['alter table purchase_early_request_lines drop constraint purchase_early_request_lines_order_line_id_fkey',/Missing early ownership schema/],
    ['alter table packing_slip_trips drop constraint packing_slip_trips_delivery_id_fkey',/Missing packing foreign keys/],
    ["drop trigger packing_writer on audit_logs;create trigger packing_writer after insert on audit_logs for each row when(new.action='packing-early-plan') execute function bridge_packing_writer()",/Unexpected packing bridge behavior/],
    ['create or replace function bridge_packing_writer() returns trigger language plpgsql as $$begin return null; end$$',/Unexpected packing bridge behavior/],
  ] as const)await assert.rejects(txn(async q=>{await q.unsafe(bad);await q.unsafe(gate);}),reason);
  // Each mutation runs in its own rolled-back schema transaction.
  for(const bad of [
    'alter table early_request_children drop constraint early_request_children_check;alter table early_request_children add constraint early_request_children_check check(true)',
    'alter table early_request_children drop constraint early_request_children_pkey',
    'alter table early_request_children drop constraint early_request_children_pkey;alter table early_request_children add constraint early_request_children_pkey primary key(parent_id)',
    'alter table early_request_children drop constraint early_request_children_parent_id_group_key_key;alter table early_request_children add constraint early_request_children_parent_id_group_key_key unique(parent_id)',
    'alter table early_request_children drop constraint early_request_children_child_id_fkey;alter table early_request_children add constraint early_request_children_child_id_fkey FOREIGN KEY (child_id) REFERENCES purchase_early_requests(id) on delete cascade',
    'alter table early_request_children drop constraint early_request_children_parent_id_fkey;alter table early_request_children add constraint early_request_children_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES purchase_early_requests(id) on delete cascade',
    'alter table packing_slip_sources drop constraint packing_slip_sources_qty_check;alter table packing_slip_sources add constraint packing_slip_sources_qty_check check(true)',
    'alter table packing_slip_sources drop constraint packing_slip_sources_received_before_check;alter table packing_slip_sources add constraint packing_slip_sources_received_before_check check(true)',
    'alter table packing_slip_sources drop constraint packing_slip_sources_check;alter table packing_slip_sources add constraint packing_slip_sources_check check(true)',
    'alter table packing_slip_sources drop constraint packing_slip_sources_pkey',
    'alter table packing_slip_sources drop constraint packing_slip_sources_pkey;alter table packing_slip_sources add constraint packing_slip_sources_pkey primary key(allocation_id,slip_id)',
    'alter table packing_slip_sources drop constraint packing_slip_sources_slip_id_allocation_id_key;alter table packing_slip_sources add constraint packing_slip_sources_slip_id_allocation_id_key unique(slip_id)',
    'alter table packing_slip_sources drop constraint packing_slip_sources_slip_id_fkey;alter table packing_slip_sources add constraint packing_slip_sources_slip_id_fkey FOREIGN KEY (slip_id) REFERENCES packing_slips(id) on delete cascade',
    'alter table packing_slip_sources drop constraint packing_slip_sources_allocation_id_fkey;alter table packing_slip_sources add constraint packing_slip_sources_allocation_id_fkey FOREIGN KEY (allocation_id) REFERENCES purchase_early_request_allocations(id) on delete cascade',
    'alter table packing_slip_sources drop constraint packing_slip_sources_po_line_id_fkey;alter table packing_slip_sources add constraint packing_slip_sources_po_line_id_fkey FOREIGN KEY (po_line_id) REFERENCES incoming_shipment_lines(id) on delete cascade',
    'alter table packing_slip_sources drop constraint packing_slip_sources_order_line_id_fkey;alter table packing_slip_sources add constraint packing_slip_sources_order_line_id_fkey FOREIGN KEY (order_line_id) REFERENCES sales_order_lines(id) on delete cascade',
    'alter table packing_slip_trips drop constraint packing_slip_trips_pkey',
    'alter table packing_slip_trips drop constraint packing_slip_trips_pkey;alter table packing_slip_trips add constraint packing_slip_trips_pkey primary key(delivery_id,slip_id)',
    'alter table packing_slip_trips drop constraint packing_slip_trips_slip_id_fkey;alter table packing_slip_trips add constraint packing_slip_trips_slip_id_fkey FOREIGN KEY (slip_id) REFERENCES packing_slips(id) on delete cascade',
    'alter table packing_slip_trips drop constraint packing_slip_trips_delivery_id_fkey;alter table packing_slip_trips add constraint packing_slip_trips_delivery_id_fkey FOREIGN KEY (delivery_id) REFERENCES deliveries(id) on delete cascade',
    'alter table purchase_early_request_lines drop constraint purchase_early_request_lines_order_line_id_fkey;alter table purchase_early_request_lines add constraint purchase_early_request_lines_order_line_id_fkey FOREIGN KEY (order_line_id) REFERENCES sales_order_lines(id) on delete cascade',
    'alter table purchase_early_request_lines drop constraint chk_early_line_owner;alter table purchase_early_request_lines add constraint chk_early_line_owner check(true)',
    'drop index idx_slip_sources_allocation;create index idx_slip_sources_allocation on packing_slip_sources(order_line_id)',
    'drop index idx_slip_trips_delivery;create index idx_slip_trips_delivery on packing_slip_trips(slip_id)',
    'drop index uq_early_sku_owner;create unique index uq_early_sku_owner on purchase_early_request_lines(request_id,sku)',
    'drop index idx_early_order_line;create index idx_early_order_line on purchase_early_request_lines(order_line_id) WHERE order_line_id IS NULL',
  ]) await assert.rejects(txn(async q=>{await q.unsafe(bad);await q.unsafe(gate);}),/Invalid packing (constraint|index) definition/,bad);
  for(const t of ['packing_slip_sources','packing_slip_trips','early_request_children']){
   const columns=t==='early_request_children'?['child_id','parent_id','group_key','proof']:
     t==='packing_slip_sources'?['slip_id','allocation_id','po_line_id','order_line_id','qty','received_before','created_by','created_at','snapshot']:
     ['slip_id','delivery_id','created_by','created_at'];
   const col=t==='early_request_children'?'child_id':'slip_id';
   await assert.rejects(txn(async q=>{
    await q`alter table ${q(t)} drop constraint ${q(t+'_pkey')}`;
    await q`insert into ${q(t)} (${q(columns)}) select ${q(columns)} from ${q(t)} on conflict (${q(col)}) do nothing`;
   }),{code:'42P10'});
   await txn(async q=>{await q.unsafe(gate);await q`insert into ${q(t)} (${q(columns)}) select ${q(columns)} from ${q(t)} on conflict (${q(col)}) do nothing`;});
  }
  await txn(async q=>{await q.unsafe(gate);await old(q,2);await trip(q,2);});
  await txn(async q=>{
    await q.unsafe(gate);
    for(const table of ['packing_slip_sources','packing_slip_trips','early_request_children']){
      const rows=await q`select * from ${q(table)}`;assert.equal(rows.length,3,table);
    }
  });
  await assert.rejects(txn(async q=>{await trip(q,2,'D2');}),/Conflicting trip/);
  await assert.rejects(txn(async q=>{await q.unsafe('alter table audit_logs disable trigger packing_writer');await q.unsafe(gate);}),/Missing active packing writer bridge/);
  for(const table of ['packing_slip_sources','packing_slip_trips','early_request_children'])
    await assert.rejects(txn(async q=>{await q`delete from ${q(table)}`;await q.unsafe(gate);}),/Unmatched packing evidence/);
  // A disposable non-owner role. Never modify grants outside the scratch schema.
  await db`create role ${db(role)} nologin nosuperuser nobypassrls`;
  const asWriter=async(q:postgres.TransactionSql)=>{await q`set local role ${q(role)}`;};
  await txn(async q=>{
    await q`grant usage on schema ${q(ns)} to ${q(role)}`;
    await q`grant select on packing_slips,sales_order_lines,deliveries,purchase_early_requests,purchase_early_request_lines,purchase_early_request_allocations,incoming_shipment_lines to ${q(role)}`;
    await q`grant select,insert on audit_logs to ${q(role)}`;
  });
  await assert.rejects(txn(async q=>{await asWriter(q);await old(q,3);}),/permission denied/);
  await txn(async q=>{
   for(const t of ['packing_slip_sources','packing_slip_trips','early_request_children']){
    await q`grant select,insert on ${q(t)} to ${q(role)}`;
    await q`create policy read_links on ${q(t)} for select to ${q(role)} using(true)`;
   }
  });
  await assert.rejects(txn(async q=>{await asWriter(q);await q.unsafe(acl);}),/Invalid packing ACL/);
  await assert.rejects(txn(async q=>{await asWriter(q);await old(q,3);}),/row-level security/);
  await txn(async q=>{
    for(const t of ['packing_slip_sources','packing_slip_trips','early_request_children'])
      await q`create policy add_links on ${q(t)} for insert to ${q(role)} with check(true)`;
  });
  await assert.rejects(txn(async q=>{await q`revoke select on purchase_early_request_lines from ${q(role)}`;await asWriter(q);await q.unsafe(acl);}),/Missing source read access/);
  await assert.rejects(txn(async q=>{await q`grant update on packing_slip_sources to ${q(role)}`;await asWriter(q);await q.unsafe(acl);}),/Invalid packing ACL/);
  await txn(async q=>{await q`set transaction read only`;await asWriter(q);await q.unsafe(acl);await q.unsafe(gate);});
  for(const t of ['packing_slip_sources','packing_slip_trips']){
   for(const change of ['drop column created_by','drop column created_by, add column created_by text',
     'alter column created_by type varchar(40)','alter column created_at drop not null',
     "alter column created_by set default 'bogus'",'add column extra text not null default \'x\'']){
     await assert.rejects(txn(async q=>{
       await q.unsafe('alter table '+t+' '+change);
       await q.unsafe(gate);
     }),/Invalid packing column layout/,change);
   }
   // Even a writer that missed the gate must not swap time and actor.
   await assert.rejects(txn(async q=>{
     await q.unsafe('alter table '+t+' drop column created_by, add column created_by text');
     await asWriter(q);
     await q`insert into audit_logs(id,action,entity_id,data,actor_id,created_at) values
       ('T3','packing-trip','s3','{"deliveryId":"D"}','staff-test','2026-12-30'),
       ('s3','packing-early-plan','A','{"poLine":"P","orderLineId":"L","receivedBefore":0,"qty":1300}','staff-test','2026-12-30')`;
     const [link]=await q`select created_by,created_at from ${q(t)} where slip_id='s3'`;
     assert.equal(link?.created_by,'staff-test');
     assert.equal(link?.created_at,'2026-12-30');
     throw new Error('rollback reordered fixture');
   }),/rollback reordered fixture/);
  }
  await txn(async q=>{await asWriter(q);await old(q,3);});
  await txn(async q=>{
   await asWriter(q);
   await q`insert into packing_slip_trips (slip_id, delivery_id, created_by, created_at) values ('s4','D',null,'t')`;
   await q`insert into packing_slip_sources (slip_id, allocation_id, po_line_id, order_line_id, qty, received_before, created_by, created_at, snapshot) select 's4',allocation_id,po_line_id,order_line_id,qty,received_before,created_by,created_at,snapshot from packing_slip_sources where slip_id='s3'`;
   await q`insert into early_request_children (child_id, parent_id, group_key, proof) values ('c4','p4','k','{"childIds":["c4"]}')`;
   await old(q,4);
  });
  for(const t of ['packing_slip_sources','packing_slip_trips','early_request_children']){
   await assert.rejects(txn(async q=>{await asWriter(q);await q`delete from ${q(t)}`;}),/permission denied/);
   await txn(async q=>{assert.equal((await q`select * from ${q(t)}`).length,5);await q.unsafe(gate);});
  }
 }finally{await db`drop schema if exists ${db(ns)} cascade`;await db`drop role if exists ${db(role)}`;await db.end();}
});

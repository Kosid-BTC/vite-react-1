// QA fixture only. Requires pg module and explicitly named disposable loopback PostgreSQL database.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { setTimeout as sleep } from 'node:timers/promises';
import { evaluateRenewal } from '../renewal-policy.mjs';
const req=createRequire(import.meta.url);
const { Client }=req(process.env.CEO_QA_PG_MODULE || 'pg');
const url=new URL(process.env.CEO_QA_PG_URL || '');
assert.equal(url.protocol,'postgresql:');
assert.equal(url.hostname,'127.0.0.1');
assert.equal(url.pathname,'/ceo_recurring_billing_disposable_qa');
assert.equal(url.search,'');
assert.equal(url.hash,'');
const open=async()=>{
  const c=new Client({connectionString:url.href, statement_timeout:7000, lock_timeout:4000});
  await c.connect();return c;
};
const ns='ceo_recurring_billing_qa';
const c=await open(), concurrency=await open(), competing=await open();
const a={workspace:'qa_a',account:'acct_fixture',livemode:false,customer:'cus_fixture_a',
  subscription:'sub_fixture_a',plan:'growth',price:'price_fixture_growth',taxRate:'txr_fixture_vat'};
const b={...a,workspace:'qa_b',customer:'cus_fixture_b',subscription:'sub_fixture_b'};
const call=async(conn,event,map,decision)=>{
  const result=await conn.query(`SELECT ${ns}.apply_paid_period($1,$2,$3,$4::jsonb) AS result`,[event,map.price,map.taxRate,decision]);
  return result.rows[0].result;
};
const invoice=(map,n,start=1000,end=2000,initial=false)=>({
  ...map,event:'invoice.paid',status:'paid',outOfBand:false,refundedOrDisputed:false,
  collectionMethod:'charge_automatically',allocationCount:1,paymentStatus:'succeeded',
  invoice:'in_'+n,payment:'pi_'+n,currency:'thb',amountDue:159430,amountPaid:159430,
  amountReceived:159430,discount:0,creditApplied:0,billingReason:initial?'subscription_create':'subscription_cycle',
  lines:[{kind:'subscription',id:'il_'+n,proration:false,price:map.price,taxRate:map.taxRate,
    quantity:1,currency:'thb',net:149000,tax:10430,start,end}]
});
const prev=(decision)=>decision;
const check=(actual,expected)=>assert.deepEqual(actual,expected);
const conflict=(reason)=>({status:'conflict',reason});
const decision=(map,...params)=>evaluateRenewal(map,invoice(map,...params.slice(0,4)),params[4]);
let checks=0;
try {
  await c.query(await readFile(new URL('./setup.sql',import.meta.url),'utf8'));
  const access=(await c.query(`SELECT nspacl::text AS schema_acl,
    (SELECT proacl::text FROM pg_proc WHERE oid='${ns}.apply_paid_period(text,text,text,jsonb)'::regprocedure) AS rpc_acl
    FROM pg_namespace WHERE nspname=$1`,[ns])).rows[0];
  assert(!access.schema_acl.includes('{=')); assert(!access.schema_acl.includes(',='));
  assert(!access.rpc_acl.includes('{=')); assert(!access.rpc_acl.includes(',='));
  checks++;
  for(const m of [a,b]) await c.query(`INSERT INTO ${ns}.checkout_mapping VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
    [m.workspace,m.account,m.livemode,m.customer,m.subscription,m.plan,m.price,m.taxRate]);
  const first=decision(a,'a_init',1000,2000,true);
  check(await call(c,'evt_live_flag',a,{...first,livemode:true}),conflict('invalid_decision'));
  check(await call(c,'evt_bad_period',a,{...first,paidThrough:1000}),conflict('invalid_period'));
  check(await call(c,'evt_bad_amount',a,{...first,total:159431}),conflict('amount_mismatch'));
  for(const field of ['account','customer','subscription','workspace','plan']){
    check(await call(c,'evt_bad_scope_'+field,a,{...first,[field]:'wrong'}),conflict('scope_mismatch'));
  }
  check(await call(c,'evt_wrong_price',{...a,price:'price_wrong'},first),conflict('scope_mismatch'));
  check(await call(c,'evt_wrong_tax',{...a,taxRate:'txr_wrong'},first),conflict('scope_mismatch'));
  check(await call(c,'evt_first',a,first),{status:'applied',paidThrough:2000}); checks+=11;
  check(await call(c,'evt_first',a,first),{status:'duplicate',paidThrough:2000});
  check(await call(c,'evt_first_alias',a,first),{status:'duplicate',paidThrough:2000});
  check(await call(c,'evt_first_alias',a,{...first,invoice:'in_changed'}),conflict('receipt_identity_conflict'));
  check(await call(c,'evt_bad_alias',a,{...first,payment:'pi_changed'}),conflict('receipt_identity_conflict'));checks+=4;
  check(await call(c,'evt_gap',a,{...first,invoice:'in_gap',payment:'pi_gap',invoiceLine:'il_gap',periodStart:2001,paidThrough:3000,expectedPreviousPaidThrough:2000}),conflict('period_gap_or_overlap'));
  check(await call(c,'evt_overlap',a,{...first,invoice:'in_overlap',payment:'pi_overlap',invoiceLine:'il_overlap',periodStart:1999,paidThrough:3000,expectedPreviousPaidThrough:2000}),conflict('period_gap_or_overlap'));
  check(await call(c,'evt_stale',a,decision(a,'stale',1000,2900,true)),conflict('stale_expectation'));
  const repriced={...a,price:'price_replaced'};
  await c.query(`UPDATE ${ns}.checkout_mapping SET price=$1 WHERE workspace=$2`,[repriced.price,a.workspace]);
  const changedPrice=decision(repriced,'repriced',2000,3000,false,prev(first));
  check(await call(c,'evt_repriced',repriced,changedPrice),conflict('existing_price_tax_mismatch'));
  await c.query(`UPDATE ${ns}.checkout_mapping SET price=$1 WHERE workspace=$2`,[a.price,a.workspace]);
  checks+=4;
  const bfirst=decision(b,'b_init',1000,2000,true);
  check(await call(c,'evt_first',b,bfirst),conflict('receipt_identity_conflict')); // cross-workspace same event
  check(await call(c,'evt_bad_invoice',b,{...bfirst,invoice:first.invoice}),conflict('receipt_identity_conflict'));
  check(await call(c,'evt_bad_payment',b,{...bfirst,payment:first.payment}),conflict('receipt_identity_conflict'));
  check(await call(c,'evt_bad_line',b,{...bfirst,invoiceLine:first.invoiceLine}),conflict('receipt_identity_conflict'));
  check((await c.query(`SELECT count(*)::int AS n FROM ${ns}.paid_period WHERE workspace=$1`,[b.workspace])).rows[0].n,0);
  check(await call(c,'evt_b_first',b,bfirst),{status:'applied',paidThrough:2000});checks+=6;
  const renewed=decision(a,'a_renew',2000,3000,false,prev(first));
  const rival=decision(a,'a_rival',2000,3100,false,prev(first));
  await c.query('BEGIN');
  let duplicateResult, rivalResult;
  try {
    check(await call(c,'evt_a_renew',a,renewed),{status:'applied',paidThrough:3000});
    duplicateResult=call(concurrency,'evt_a_renew',a,renewed);
    rivalResult=call(competing,'evt_a_rival',a,rival);
    // Verify PostgreSQL really put both independent sessions behind c's mapping-row lock.
    let verifiedBlocked=false;
    for(let i=0;i<60;i++){
      const monitor=await c.query('SELECT pg_stat_clear_snapshot()');
      assert.equal(monitor.rowCount,1);
      const status=await c.query(`SELECT pid,wait_event_type FROM pg_stat_activity WHERE pid=ANY($1::int[])`,[[concurrency.processID,competing.processID]]);
      if(status.rows.length===2&&status.rows.every(row=>row.wait_event_type==='Lock')){verifiedBlocked=true;break;}
      await sleep(30);
    }
    assert(verifiedBlocked,'both contenders wait on the mapping lock');
    await c.query('COMMIT');
  }catch(err){await c.query('ROLLBACK');await Promise.allSettled([duplicateResult,rivalResult]);throw err;}
  check(await duplicateResult,{status:'duplicate',paidThrough:3000});
  check(await rivalResult,conflict('stale_expectation'));checks+=4;
  // Make the final write fail after PostgreSQL inserted the period/event. All writes must roll back.
  await c.query(`CREATE FUNCTION ${ns}.fail_write() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'injected failure'; END $$;
    CREATE TRIGGER qa_fail_write BEFORE UPDATE ON ${ns}.entitlement FOR EACH ROW EXECUTE FUNCTION ${ns}.fail_write()`);
  const next=decision(a,'a_next',3000,4000,false,prev(renewed));
  await assert.rejects(()=>call(c,'evt_a_next',a,next),/injected failure/);
  await c.query(`DROP TRIGGER qa_fail_write ON ${ns}.entitlement`);
  const after=(await c.query(`SELECT
    (SELECT count(*)::int FROM ${ns}.accepted_event WHERE event_id='evt_a_next') AS events,
    (SELECT count(*)::int FROM ${ns}.paid_period WHERE invoice='in_a_next') AS periods`)).rows[0];
  check(after,{events:0,periods:0});
  check(await call(c,'evt_a_next',a,next),{status:'applied',paidThrough:4000});
  check((await c.query(`SELECT workspace,paid_through::int FROM ${ns}.entitlement ORDER BY workspace`)).rows,
    [{workspace:a.workspace,paid_through:4000},{workspace:b.workspace,paid_through:2000}]);checks+=4;
  console.log('PASS:',checks,'assertions, actual PostgreSQL transaction and 3 independent sessions; all synthetic QA only');
} finally {await Promise.all([c.end(),concurrency.end(),competing.end()]);}

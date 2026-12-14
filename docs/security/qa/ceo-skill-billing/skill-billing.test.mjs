import assert from 'node:assert/strict';
import test from 'node:test';
import { makeSkillBilling, PURCHASE_KIND } from './skill-billing.mjs';

const workspaceId='cc000000-0000-4000-8000-000000000001';
const userId='cc000000-0000-4000-8000-000000000002';
const intentId='cc000000-0000-4000-8000-000000000003';
const skillId='synthetic';
function fixture() {
  const config={sandboxEnabled:true,accountId:'acct_cEoFake',integrationSuffix:'abcdwxyz',
    origin:'https://qa.example.test',projectRef:'abcdefghijklmnopqrst',expectedIsolatedProjectRef:'abcdefghijklmnopqrst'};
  const offer={enabled:true,priceId:'price_fake',productId:'prod_fake',taxRateId:'txr_fake',
    currency:'thb',unitAmount:10000,totalAmount:10000,taxBehavior:'inclusive'};
  const intent={...offer,id:intentId,workspaceId,skillId,accountId:config.accountId,
    livemode:false,customerId:'cus_fake',canCreateSession:true,sessionId:null};
  const fresh={id:'cs_test_fake',customer:intent.customerId,currency:'thb',amount_subtotal:10000,
    amount_total:10000,livemode:false,mode:'payment',metadata:{purchase_kind:PURCHASE_KIND,
      purchase_intent:intent.id},client_reference_id:intent.id,status:'open',url:'https://checkout.stripe.com/c/pay/cs_test_fake'};
  const paid={...structuredClone(fresh),status:'complete',payment_status:'paid',line_items:{has_more:false,
    data:[{quantity:1,currency:'thb',amount_subtotal:10000,amount_total:10000,amount_discount:0,
    price:{id:offer.priceId,product:offer.productId},taxes:[{rate:{id:offer.taxRateId}}]}]},
    payment_intent:{id:'pi_fake',status:'succeeded',livemode:false,currency:'thb',amount_received:10000,
      customer:intent.customerId,latest_charge:{id:'ch_fake',paid:true,captured:true,refunded:false,
        disputed:false,amount_refunded:0,livemode:false,currency:'thb',amount_captured:10000,payment_intent:'pi_fake'}}};
  const event={id:'evt_fake',livemode:false,type:'checkout.session.completed',data:{object:structuredClone(fresh)}};
  const price={id:offer.priceId,active:true,livemode:false,type:'one_time',recurring:null,unit_amount:offer.unitAmount,
    currency:'thb',product:offer.productId,tax_behavior:'inclusive'};
  const tax={id:offer.taxRateId,active:true,livemode:false,country:'TH',inclusive:true};
  const logs={created:[],granted:[],signatures:[],settled:new Set()};
  const stripe={accountId:async()=>config.accountId,retrievePrice:async()=>price,retrieveTaxRate:async()=>tax,
    createSession:async(arg, option)=>{logs.created.push([arg,option]); return fresh;},
    retrieveSession:async(_id, options)=>options?paid:fresh,
    verifyWebhook:async (raw,sig)=>{logs.signatures.push({raw,sig});if(sig!=='valid-fixture')throw Error('signature');return event;}};
  const store={resolveActor:async x=>x==='signed-in'?{userId}:null,
    getOwnerMembership:async()=>({workspaceId,userId,role:'owner'}),
    getApprovedOffer:async()=>offer,stripeCustomer:async()=>intent.customerId,hasEffectiveSkill:async()=>false,
    reserveIntent:async()=>intent,bindSession:async(_,sid)=>{intent.sessionId=sid;return true;},
    findIntent:async()=>intent,
    grantSkillOnce:async r=>{if(logs.settled.has(r.paymentId))return 'duplicate';
      logs.settled.add(r.paymentId);logs.granted.push(r);return 'granted';}};
  const api=makeSkillBilling({config,stripe,store});
  const checkout=(params={})=>api.checkout({sessionToken:'signed-in',workspaceId,skillId,...params});
  const webhook=(params={})=>{intent.sessionId ??= fresh.id;return api.webhook({rawBody:' fixture ',signature:'valid-fixture',...params});};
  return {config,offer,intent,fresh,paid,event,price,tax,logs,stripe,store,checkout,webhook};
}
const check=(name, edit, want, route='checkout')=>test(name,async()=>{
  const f=fixture();edit(f);const result=await f[route]();assert.equal(result.code,want);assert.equal(f.logs.granted.length,0);
});
test('creates hosted one-time Checkout without a subscription and reuses durable Session',async()=>{
  const f=fixture(); const a=await f.checkout(); const b=await f.checkout();
  assert.equal(a.code,'checkout_ready');assert.deepEqual(a,b);assert.equal(f.logs.created.length,1);
  const [[params,{idempotencyKey}]]=f.logs.created;
  assert.equal(params.mode,'payment');assert.equal(params.subscription_data,undefined);
  assert.equal(params.line_items[0].price,'price_fake');assert.equal(params.line_items[0].quantity,1);
  assert.ok(idempotencyKey.endsWith(intentId));assert.equal(f.logs.granted.length,0);
});
test('different Stripe event IDs for the same payment still grant only one matching skill',async()=>{
  const f=fixture();
  assert.equal((await f.webhook()).code,'granted');
  f.event.id='evt_retry';f.event.type='checkout.session.async_payment_succeeded';
  assert.equal((await f.webhook()).code,'duplicate');
  assert.equal(f.logs.granted.length,1);
  assert.equal(f.logs.granted[0].workspaceId,workspaceId);
  assert.equal(f.logs.granted[0].skillId,skillId);
  assert.equal(f.logs.granted[0].plan,undefined);
  assert.equal(f.logs.signatures[0].raw,' fixture ');
});
check('blocked on production origin',f=>f.config.origin='https://ceoaithailand.org','sandbox_disabled');
check('blocked on known production DB',f=>f.config.projectRef=f.config.expectedIsolatedProjectRef='waigsnxhrlwtiotspaim','sandbox_disabled');
check('tenant member cannot pay as owner',f=>f.store.getOwnerMembership=async()=>({workspaceId,userId,role:'member'}),'owner_required');
check('other tenant record cannot pass ownership',f=>f.store.getOwnerMembership=async()=>({workspaceId:intentId,userId,role:'owner'}),'owner_required');
check('not for sale without approved catalog',f=>f.offer.enabled=false,'skill_not_for_sale');
check('not a recurring offer',f=>f.price.recurring={interval:'month'},'catalog_mismatch');
check('Price not reused from other account',f=>f.stripe.accountId=async()=> 'acct_other','stripe_account_mismatch');
check('bound Stripe Customer is required',f=>f.store.stripeCustomer=async()=>null,'customer_not_linked');
check('uncertain old create cannot get fresh session',f=>f.intent.canCreateSession=false,'checkout_review_required');
check('requires durable session bind before redirect',f=>f.store.bindSession=async()=>false,'intent_binding_unavailable');
check('wrong taxable provenance stops creation',f=>f.tax.country='US','tax_mismatch');
check('foreign payment link is not shown',f=>f.fresh.url='https://example.test/c/pay/cs_test_fake','unexpected_checkout');
check('normal subscription event is not a Skill',f=>f.event.data.object.metadata.purchase_kind='subscription','not_skill_purchase','webhook');
check('unpaid or delayed completion is not proof',f=>f.paid.payment_status='unpaid','payment_not_confirmed','webhook');
check('async success sees pending payment and retries',f=>{f.event.type='checkout.session.async_payment_succeeded';f.paid.payment_status='unpaid';},'payment_readback_not_ready','webhook');
check('wrong Customer cannot unlock',f=>f.paid.customer='cus_other','checkout_readback_mismatch','webhook');
check('wrong price even at same amount cannot unlock',f=>f.paid.line_items.data[0].price.id='price_other','payment_evidence_mismatch','webhook');
check('wrong tax rate cannot unlock',f=>f.paid.line_items.data[0].taxes[0].rate.id='txr_other','payment_evidence_mismatch','webhook');
check('refunded payment cannot grant access',f=>f.paid.payment_intent.latest_charge.refunded=true,'payment_evidence_mismatch','webhook');
check('paid event from other mode denied',f=>f.event.livemode=true,'event_scope_mismatch','webhook');
check('different Session cannot unlock even with same purchase intent',f=>f.event.data.object.id='cs_test_other','intent_scope_mismatch','webhook');
check('invalid signature cannot unlock',f=>f.stripe.verifyWebhook=async()=>{throw Error('bad');},'bad_signature','webhook');
check('not acknowledged as granted when store fails',f=>f.store.grantSkillOnce=async()=>null,'grant_not_confirmed','webhook');
check('wrong gross amount cannot unlock',f=>f.paid.amount_total--,'checkout_readback_mismatch','webhook');
check('wrong quantity cannot unlock',f=>f.paid.line_items.data[0].quantity=2,'payment_evidence_mismatch','webhook');

test('legacy Checkout rejects tagged Skill at an identical legacy Growth price',async()=>{
  const { legacyCheckoutSkipReason } = await import('../../../../supabase/functions/_shared/stripe-checkout-purpose.mjs');
  assert.equal(legacyCheckoutSkipReason({payment_status:'paid',amount_total:149000,metadata:{purchase_kind:PURCHASE_KIND}}),'skill_purchase_ignored');
});
test('legacy Checkout rejects no-payment, unpaid and missing statuses at valid legacy amounts',async()=>{
  const { legacyCheckoutSkipReason } = await import('../../../../supabase/functions/_shared/stripe-checkout-purpose.mjs');
  for(const status of ['no_payment_required','unpaid',undefined,null]) {
    assert.equal(legacyCheckoutSkipReason({payment_status:status,amount_total:149000}),
      'checkout_payment_unconfirmed');
  }
});
test('legacy Checkout permits a paid untagged link without altering plan selection',async()=>{
  const { legacyCheckoutSkipReason } = await import('../../../../supabase/functions/_shared/stripe-checkout-purpose.mjs');
  assert.equal(legacyCheckoutSkipReason({payment_status:'paid',amount_total:149000,metadata:null}), null);
  assert.equal(legacyCheckoutSkipReason({payment_status:'paid',amount_total:590000,metadata:{plan_id:'scale'} }), null);
});

function expiryFixture() {
  const f=fixture(), original={...f.intent,sessionId:f.fresh.id};
  const next={...f.intent,id:'cc000000-0000-4000-8000-000000000004'};
  const expired={...f.fresh,status:'expired',payment_status:'unpaid',payment_intent:null,after_expiration:null,url:null};
  const fresh={...f.fresh,id:'cs_test_replacement',client_reference_id:next.id,
    metadata:{purchase_kind:PURCHASE_KIND,purchase_intent:next.id},url:'https://checkout.stripe.com/c/pay/cs_test_replacement'};
  let released=false;
  const logicalSessions=new Map();
  f.store.reserveIntent=async()=>released?next:original;
  f.store.releaseExpiredIntent=async scope=>{
    assert.deepEqual(scope,{intentId:original.id,sessionId:original.sessionId,workspaceId,skillId,accountId:f.config.accountId,livemode:false});
    if(released)return 'already_released';
    released=true; return 'released';
  };
  f.stripe.retrieveSession=async id=>id===original.sessionId?expired:id===fresh.id?fresh:null;
  f.stripe.createSession=async (params,{idempotencyKey})=>{
    assert.equal(params.client_reference_id,next.id);
    assert.ok(idempotencyKey.endsWith(next.id));
    if(!logicalSessions.has(idempotencyKey))logicalSessions.set(idempotencyKey,fresh);
    return logicalSessions.get(idempotencyKey);
  };
  f.store.bindSession=async (intent,sid)=>{
    if(intent!==next.id||(next.sessionId&&next.sessionId!==sid)) return false;
    next.sessionId=sid; return true;
  };
  return {f,original,next,expired,fresh,logicalSessions,wasReleased:()=>released};
}
test('verified expired attempt allows only one replacement session from two tabs',async()=>{
  const v=expiryFixture();
  const result=await Promise.all([v.f.checkout(),v.f.checkout()]);
  assert.deepEqual(result.map(r=>r.code),['checkout_ready','checkout_ready']);
  assert.equal(new Set(result.map(r=>r.url)).size,1);
  assert.equal(v.logicalSessions.size,1);
  assert.equal(v.next.sessionId,v.fresh.id);
  assert.equal(v.original.sessionId,v.f.fresh.id);
});
for(const [name,change,code] of [
  ['complete and unpaid is pending',{status:'complete'},'checkout_pending_confirmation'],
  ['complete and paid is pending confirmation',{status:'complete',payment_status:'paid'},'checkout_pending_confirmation'],
  ['expired but linked PaymentIntent needs review',{payment_intent:'pi_unknown'},'checkout_review_required'],
  ['expired recovery link may still create another session',{after_expiration:{recovery:{enabled:true}}},'checkout_review_required'],
  ['expired but paid is not replaceable',{payment_status:'paid'},'checkout_review_required'],
  ['wrong customer must not release slot',{customer:'cus_other'},'unexpected_checkout'],
])test(name,async()=>{
  const v=expiryFixture();Object.assign(v.expired,change);assert.equal((await v.f.checkout()).code,code);
  assert.equal(v.wasReleased(),false);assert.equal(v.logicalSessions.size,0);
});
test('release must be confirmed by store before reserving another purchase',async()=>{
  const v=expiryFixture();v.f.store.releaseExpiredIntent=async()=>null;
  assert.equal((await v.f.checkout()).code,'expiry_release_not_confirmed');
  assert.equal(v.logicalSessions.size,0);
});

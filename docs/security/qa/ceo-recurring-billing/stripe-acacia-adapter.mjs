// QA-only Stripe SDK adapter, deliberately not installed in a deployable function.
export const STRIPE_QA_API_VERSION='2025-01-27.acacia';
const ref = x => typeof x === 'string' ? x : x?.id;
const starts=(v,p)=>typeof v==='string'&&v.startsWith(p)&&v.length>p.length;
const assert=(v)=>{ if(!v) throw new Error('stripe_qa_readback_rejected'); };

export function newStripeQABoundary({Stripe, apiKey, signingSecret, expectedAccount}) {
  assert(typeof Stripe==='function' && starts(apiKey,'sk_test_') &&
         starts(signingSecret,'whsec_') && starts(expectedAccount,'acct_'));
  const client=new Stripe(apiKey,{apiVersion:STRIPE_QA_API_VERSION});
  return {
    verifyWebhook(raw,header) {
      return client.webhooks.constructEventAsync(raw,header,signingSecret);
    },
    async inspectInvoice(invoiceId) {
      assert(starts(invoiceId,'in_'));
      const account=await client.accounts.retrieve();
      assert(account?.id===expectedAccount);
      const i=await client.invoices.retrieve(invoiceId);
      assert(i?.id===invoiceId && i.livemode===false && i.paid===true &&
             i.paid_out_of_band===false && i.amount_remaining===0);
      const customer=ref(i.customer), subscription=ref(i.subscription), payment=ref(i.payment_intent);
      assert(starts(customer,'cus_') && starts(subscription,'sub_') && starts(payment,'pi_'));
      const p=await client.paymentIntents.retrieve(payment,{expand:['latest_charge']});
      const c=p?.latest_charge;
      assert(p?.id===payment && p.livemode===false && ref(p.invoice)===invoiceId &&
             ref(p.customer)===customer && p.currency===i.currency &&
             c?.object==='charge' && c.livemode===false && c.paid===true && c.captured===true &&
             ref(c.payment_intent)===payment && ref(c.customer)===customer && c.currency===i.currency &&
             c.amount_captured===p.amount_received && ref(i.charge)===c.id);
      assert(i.lines?.has_more===false && i.lines.data?.length===1);
      const [line]=i.lines.data;
      assert(line.tax_amounts?.length===1 && ref(line.subscription)===subscription && line.currency===i.currency);
      const [tax]=line.tax_amounts;
      assert(i.total_tax_amounts?.length===1 && ref(i.total_tax_amounts[0].tax_rate)===ref(tax.tax_rate) &&
             i.total_tax_amounts[0].amount===tax.amount && tax.inclusive===false &&
             Array.isArray(i.total_discount_amounts) && i.total_discount_amounts.length===0 &&
             i.starting_balance===0 && i.ending_balance===0 &&
             i.pre_payment_credit_notes_amount===0 && i.post_payment_credit_notes_amount===0);
      return {invoice:invoiceId,account:account.id,livemode:false,customer,subscription,payment,
        status:i.status,outOfBand:i.paid_out_of_band,collectionMethod:i.collection_method,
        billingReason:i.billing_reason,currency:i.currency,amountDue:i.amount_due,amountPaid:i.amount_paid,
        amountReceived:p.amount_received,paymentStatus:p.status,
        refundedOrDisputed:!(c.refunded===false && c.amount_refunded===0 && c.disputed===false),
        // Acacia has a single invoice PI link. Later Basil allocation shapes fail closed above.
        allocationCount:1,discount:0,creditApplied:0,lines:[{id:line.id,kind:line.type,
          proration:line.proration,price:ref(line.price),taxRate:ref(tax.tax_rate),
          quantity:line.quantity,currency:line.currency,net:line.amount,tax:tax.amount,
          start:line.period?.start,end:line.period?.end}]};
    },
  };
}

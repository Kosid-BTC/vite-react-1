// QA-only pure policy. Never call with request JSON, webhook JSON alone, or browser metadata.
// Caller must verify the Stripe signature and read current invoice, its allocated payment,
// and the exact recurring line from the pinned Stripe API/account. Normalize only then.
// map + previous must be read from server-owned storage in the same transaction as the write.
// This module does not verify provider evidence itself or grant access.
const NET = Object.freeze({growth:149000, scale:590000});
const period = v => Number.isSafeInteger(v) && v > 0;
const id = (v,prefix) => typeof v === 'string' && v.startsWith(prefix) && v.length>prefix.length;
const reject = reason => ({action:'no_change',reason});

export function evaluateRenewal(map, invoice, previous=null) {
  if (!map || !invoice || map.livemode !== false || invoice.livemode !== false)
    return reject('sandbox_only');
  if (!Object.hasOwn(NET,map.plan) || !id(map.account,'acct_') ||
      !id(map.customer,'cus_') || !id(map.subscription,'sub_') ||
      !id(map.price,'price_') || !id(map.taxRate,'txr_') ||
      typeof map.workspace !== 'string' || !map.workspace)
    return reject('mapping_missing');
  for (const key of ['account','customer','subscription','workspace'])
    if (invoice[key] !== map[key]) return reject('scope_mismatch');
  if (invoice.event !== 'invoice.paid' || invoice.status !== 'paid' ||
      invoice.outOfBand !== false || invoice.refundedOrDisputed !== false ||
      invoice.collectionMethod !== 'charge_automatically' ||
      invoice.allocationCount !== 1 || invoice.paymentStatus !== 'succeeded' ||
      !id(invoice.invoice,'in_') || !id(invoice.payment,'pi_'))
    return reject('payment_not_verified');
  if (!Array.isArray(invoice.lines) || invoice.lines.length !== 1) return reject('line_mismatch');
  const [line] = invoice.lines;
  if (!line || line.kind !== 'subscription' || line.proration !== false ||
      line.price !== map.price || line.taxRate !== map.taxRate ||
      line.quantity !== 1 || line.currency !== 'thb' || invoice.currency !== 'thb' ||
      !id(line.id,'il_')) return reject('line_mismatch');
  const net = NET[map.plan], tax = net*7/100, total = net+tax;
  if (line.net !== net || line.tax !== tax || invoice.amountDue !== total ||
      invoice.amountPaid !== total || invoice.amountReceived !== total ||
      invoice.discount !== 0 || invoice.creditApplied !== 0) return reject('amount_mismatch');
  if (!period(line.start) || !period(line.end) || line.start >= line.end)
    return reject('period_invalid');
  if (previous) {
    if (previous.workspace !== map.workspace || previous.account !== map.account ||
        previous.customer !== map.customer || previous.subscription !== map.subscription ||
        previous.plan !== map.plan || !period(previous.paidThrough))
      return reject('existing_rights_require_review');
    if (previous.invoice === invoice.invoice || previous.payment === invoice.payment)
      return reject('duplicate');
    if (line.end <= previous.paidThrough) return reject('stale');
    if (line.start !== previous.paidThrough) return reject('period_gap_or_overlap');
    if (invoice.billingReason !== 'subscription_cycle') return reject('unexpected_billing_reason');
  } else if (invoice.billingReason !== 'subscription_create') return reject('missing_initial_invoice');
  return {action:'record_paid_period',workspace:map.workspace,account:map.account,
    customer:map.customer,subscription:map.subscription,plan:map.plan,
    livemode:false,invoice:invoice.invoice,payment:invoice.payment,
    invoiceLine:line.id,periodStart:line.start,paidThrough:line.end,net,tax,total,
    expectedPreviousPaidThrough:previous?.paidThrough ?? null};
}

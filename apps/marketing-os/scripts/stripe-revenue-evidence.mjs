// Offline QA contract only. No network, DB, authentication, or runtime enablement.
// A trusted, separately authorized reconciliation exporter must first verify Stripe
// account, catalog, payment allocations, refunds, dispute losses and completeness.
// An HMAC proves provenance from that exporter, not that its assertions are true.
import { createHmac, timingSafeEqual } from 'node:crypto';

const schema = 'ceo-stripe-revenue-v1';
const currency = 'THB';
const cap = 1_000_000_000_000; // satang, input safety limit, not a revenue target
const amount = n => Number.isSafeInteger(n) && n >= 0 && n <= cap;
const uuid = s => typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s) && s !== '00000000-0000-0000-0000-000000000000';
const account = s => typeof s === 'string' && /^acct_[a-zA-Z0-9]+$/.test(s);
const digest = s => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);
const exact = (o, keys) => o !== null && typeof o === 'object'
  && !Array.isArray(o) && Object.keys(o).length === keys.length
  && keys.every(k => Object.hasOwn(o, k));
const iso = s => typeof s === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(s)
  && Number.isFinite(Date.parse(s)) && new Date(s).toISOString() === s;
const day = s => typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s)
  && iso(s + 'T00:00:00.000Z');
const bangkokDayStart = s => Date.parse(s + 'T00:00:00+07:00');
const unavailable = reason => ({ status: 'UNVERIFIED', reason, actualMinor: null, progressPct: null });
const keyValid = k => Buffer.isBuffer(k) && k.length >= 32;
const hmac = (raw, key) => createHmac('sha256', key).update(raw, 'utf8').digest();

// The caller must provide these values from protected server configuration,
// never from browser JSON or a request-selected workspace.
export function verifyRevenueEvidence(raw, signature, key, trust, now = new Date()) {
  try {
    if (!keyValid(key) || typeof raw !== 'string' || Buffer.byteLength(raw) > 32768
      || !digest(signature)) return unavailable('SIGNATURE_OR_CONFIG');
    if (!timingSafeEqual(hmac(raw, key), Buffer.from(signature, 'hex'))) return unavailable('SIGNATURE_OR_CONFIG');
    if (!trust || !uuid(trust.workspaceId) || !account(trust.accountId) || !digest(trust.catalogDigest)
      || !Number.isInteger(trust.year) || trust.year < 2000 || trust.year > 9998
      || !amount(trust.targetMinor) || trust.targetMinor === 0 || !(now instanceof Date)
      || !Number.isFinite(now.getTime())) return unavailable('TRUST_CONFIG');
    const r = JSON.parse(raw);
    if (!exact(r, ['schema','source','project','workspaceId','accountId','mode','currency','catalogDigest',
      'year','coverageEndExclusive','generatedAt','reconciled','months'])) return unavailable('SCHEMA');
    if (r.schema !== schema || r.source !== 'stripe-reconciled-payments'
      || r.project !== 'ceo-ai-thailand' || r.mode !== 'live' || r.currency !== currency
      || r.accountId !== trust.accountId || r.workspaceId !== trust.workspaceId
      || r.catalogDigest !== trust.catalogDigest || r.year !== trust.year) return unavailable('SCOPE');
    if (r.reconciled !== true || !day(r.coverageEndExclusive) || !iso(r.generatedAt))
      return unavailable('INCOMPLETE_RECONCILIATION');
    const firstDay = String(trust.year) + '-01-01';
    const endDay = String(trust.year + 1) + '-01-01';
    const coveredTo = bangkokDayStart(r.coverageEndExclusive);
    const generated = Date.parse(r.generatedAt);
    if (r.coverageEndExclusive <= firstDay || r.coverageEndExclusive > endDay
      || coveredTo > generated || generated > now.getTime()
      || now.getTime() - generated > 48 * 3600 * 1000
      || (coveredTo < bangkokDayStart(endDay) && generated - coveredTo > 48 * 3600 * 1000))
      return unavailable('COVERAGE_OR_FRESHNESS');
    if (!Array.isArray(r.months) || r.months.length > 12) return unavailable('MONTHS');
    const expected = Array.from({ length: 12 }, (_, i) => String(trust.year) + '-' + String(i + 1).padStart(2, '0'))
      .filter(m => m + '-01' < r.coverageEndExclusive);
    if (r.months.length !== expected.length) return unavailable('COVERAGE_GAP');
    let collected = 0, vat = 0, refunds = 0, refundVat = 0, losses = 0, held = 0;
    const months = [];
    for (let i = 0; i < expected.length; i++) {
      const m = r.months[i];
      if (!exact(m, ['month','collectedMinor','vatMinor','refundedMinor','refundedVatMinor',
        'disputeLossExVatMinor','disputeHeldMinor','paidInvoiceCount'])
        || m.month !== expected[i]
        || ![m.collectedMinor,m.vatMinor,m.refundedMinor,m.refundedVatMinor,
          m.disputeLossExVatMinor,m.disputeHeldMinor,m.paidInvoiceCount].every(amount)
        || m.vatMinor > m.collectedMinor || m.refundedVatMinor > m.refundedMinor)
        return unavailable('INVALID_MONTH');
      // Monthly refunds may relate to a prior period; net cash sales may be negative.
      // Dispute losses must be actual non-overlapping losses after tax adjustment;
      // open dispute holds are separately reported, not double-deducted.
      const net = m.collectedMinor - m.vatMinor - m.refundedMinor + m.refundedVatMinor - m.disputeLossExVatMinor;
      collected += m.collectedMinor; vat += m.vatMinor; refunds += m.refundedMinor;
      refundVat += m.refundedVatMinor; losses += m.disputeLossExVatMinor; held += m.disputeHeldMinor;
      months.push({ month:m.month, netMinor:net, paidInvoiceCount:m.paidInvoiceCount, disputeHeldMinor:m.disputeHeldMinor });
    }
    const actualMinor = collected - vat - refunds + refundVat - losses;
    return {
      status:'VERIFIED_EXPORT', source:'Stripe', currency, year:trust.year,
      coverageEndExclusive:r.coverageEndExclusive, generatedAt:r.generatedAt,
      actualMinor, targetMinor:trust.targetMinor, progressPct:actualMinor/trust.targetMinor*100,
      remainingMinor:Math.max(0, trust.targetMinor-actualMinor),
      collectedMinor:collected, vatMinor:vat, refundedMinor:refunds, refundedVatMinor:refundVat,
      disputeLossExVatMinor:losses, disputeHeldMinor:held, months
    };
  } catch { return unavailable('INVALID_INPUT'); }
}

// Run only in the trusted exporter, AFTER authoritative reconciliation.
// There is deliberately no public signing endpoint or client-accessible key.
export function signRevenueEvidence(report, key) {
  if (!keyValid(key)) throw new Error('signer_not_configured');
  const raw = JSON.stringify(report);
  return { raw, signature: hmac(raw,key).toString('hex') };
}

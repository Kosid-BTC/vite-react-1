/** Pure contract regression checks. Run: npx tsx scripts/verify-ceo-backoffice-contract.ts */
import assert from 'node:assert/strict';
import {
  isBackOfficeIntelligenceEligible,
  resolveAudienceAlias,
  isMappingAttested,
  buildMarketingIntelligenceSnapshot,
  type AudienceContext,
  type DevelopmentMappingAttestation,
  type MarketingSignal,
} from '../src/lib/marketing-intelligence/ceo-backoffice-contract';

const now = new Date('2026-11-15T12:00:00.000Z');
const primaryWorkspaceId = '11111111-1111-4111-8111-111111111111';
const supplementaryWorkspaceId = '22222222-2222-4222-8222-222222222222';
const otherPrimaryWorkspaceId = '33333333-3333-4333-8333-333333333333';
const otherSupplementaryWorkspaceId = '44444444-4444-4444-8444-444444444444';
const audience: AudienceContext = {
  segmentCode: 'seller',
  onboardingStage: 'post_onboarding',
  hasVerifiedBusinessSignals: true,
};
const mapping: DevelopmentMappingAttestation = {
  primary: {
    projectRef: 'roprejhnhoaqlctltwfs',
    workspaceId: primaryWorkspaceId,
    consentEventId: 'primary-consent-1',
    evidenceSha256: 'a'.repeat(64),
    verifiedAt: '2026-11-14T00:00:00Z',
  },
  supplementary: {
    projectRef: 'tdeuyycqbbktacmxgktn',
    workspaceId: supplementaryWorkspaceId,
    consentEventId: 'supplementary-consent-1',
    evidenceSha256: 'b'.repeat(64),
    verifiedAt: '2026-11-14T01:00:00Z',
  },
  reviewEventId: 'mock-independent-review-event',
  reviewEvidenceSha256: 'c'.repeat(64),
  expiresAt: '2026-11-16T00:00:00Z',
  revokedAt: null,
  revocationReason: null,
};
const evidence = {
  sourceProject: 'ceo-ai-backoffice' as const,
  sourceTable: 'verified_sales',
  sourceRecordId: 'record-1',
  observedAt: '2026-11-15T11:00:00Z',
};
const signal: MarketingSignal = {
  metric: 'revenue',
  value: 100,
  unit: 'THB',
  periodStart: '2026-11-01',
  periodEnd: '2026-11-15',
  evidence,
};
const build = (
  attestation: DevelopmentMappingAttestation | null,
  signals: MarketingSignal[] = [signal],
  audienceContext: AudienceContext = audience,
  primaryId = primaryWorkspaceId,
  supplementaryId = supplementaryWorkspaceId,
) => buildMarketingIntelligenceSnapshot({
  primaryWorkspaceId: primaryId,
  supplementaryWorkspaceId: supplementaryId,
  audience: audienceContext,
  mapping: attestation,
  now,
  signals,
});

assert.equal(isBackOfficeIntelligenceEligible(audience), true);
assert.equal(resolveAudienceAlias('employee'), 'sidebiz', 'employee is a canonical sidebiz alias, not a new segment');
assert.equal(resolveAudienceAlias('growth'), 'owner', 'growth is a canonical owner alias, not a new segment');
assert.equal(resolveAudienceAlias('seller'), 'seller');
assert.equal(isBackOfficeIntelligenceEligible({ ...audience, segmentCode: 'employee' }), false, 'employee remains beginner-only');
const validInput = {
  primaryWorkspaceId,
  supplementaryWorkspaceId,
  audience,
  mapping,
  now,
  signals: [signal],
};
assert.equal(buildMarketingIntelligenceSnapshot(null), null, 'null runtime input fails closed');
assert.equal(buildMarketingIntelligenceSnapshot({ ...validInput, audience: null }), null, 'null audience fails closed');
assert.equal(buildMarketingIntelligenceSnapshot({
  ...validInput,
  audience: { segmentCode: 'owner', onboardingStage: 'post_onboarding', hasVerifiedBusinessSignals: true },
}), null, 'unknown audience segment fails closed');
assert.equal(buildMarketingIntelligenceSnapshot({ ...validInput, now: '2026-11-15T12:00:00Z' }), null, 'non-Date runtime clock fails closed');
assert.equal(buildMarketingIntelligenceSnapshot({ ...validInput, now: new Date('invalid') }), null, 'invalid runtime clock fails closed');
assert.equal(buildMarketingIntelligenceSnapshot({ ...validInput, signals: null }), null, 'null runtime signals fail closed');
assert.equal(build(mapping, [signal], { ...audience, onboardingStage: 'pre_signup' }), null, 'pre-signup must not receive advanced KPIs');
assert.equal(build(mapping, [signal], { ...audience, segmentCode: 'newbie' }), null, 'beginner segment must not receive advanced KPIs');
assert.equal(build(mapping, [signal], { ...audience, hasVerifiedBusinessSignals: false }), null, 'missing verified business signals must fail closed');
assert.equal(isMappingAttested(null, primaryWorkspaceId, supplementaryWorkspaceId, now), false, 'missing mapping must fail closed');
assert.equal(isMappingAttested(mapping, 'not-a-uuid', supplementaryWorkspaceId, now), false, 'primary workspace must be a UUID');
assert.equal(isMappingAttested(mapping, primaryWorkspaceId, 'target-a', now), false, 'supplementary workspace must be a UUID');
assert.equal(isMappingAttested({ ...mapping, primary: { ...mapping.primary, projectRef: 'bjozpwdtqbpwcxnqguka' } } as unknown as DevelopmentMappingAttestation, primaryWorkspaceId, supplementaryWorkspaceId, now), false, 'Production primary ref must not be accepted by Development contract');
assert.equal(isMappingAttested({ ...mapping, supplementary: { ...mapping.supplementary, projectRef: 'waigsnxhrlwtiotspaim' } } as unknown as DevelopmentMappingAttestation, primaryWorkspaceId, supplementaryWorkspaceId, now), false, 'Production supplementary ref must not be accepted by Development contract');
assert.equal(isMappingAttested({} as unknown as DevelopmentMappingAttestation, primaryWorkspaceId, supplementaryWorkspaceId, now), false, 'malformed mapping envelope must fail closed');
assert.equal(isMappingAttested([] as unknown as DevelopmentMappingAttestation, primaryWorkspaceId, supplementaryWorkspaceId, now), false, 'array mapping envelope must fail closed');
assert.equal(isMappingAttested(mapping, primaryWorkspaceId, supplementaryWorkspaceId, null as unknown as Date), false, 'malformed runtime clock must fail closed');
assert.equal(build(null), null, 'no mapping: no snapshot');
assert.equal(buildMarketingIntelligenceSnapshot({ ...validInput, mapping: { ...mapping, primary: null } }), null, 'null primary owner evidence must fail closed');
assert.equal(build({ ...mapping, revokedAt: '2026-11-15T11:00:00Z', revocationReason: 'owner revoked' }), null, 'revoked mapping');
assert.equal(build({ ...mapping, revocationReason: 'reason without timestamp' }), null, 'revocation reason without timestamp');
assert.equal(build({ ...mapping, expiresAt: '2026-11-15T12:00:00Z' }), null, 'expiry boundary');
assert.equal(build({ ...mapping, expiresAt: '2026-11-14T00:30:00Z' }), null, 'expiry before latest owner verification');
assert.equal(build({ ...mapping, primary: { ...mapping.primary, verifiedAt: '2026-11-16T00:00:00Z' } }), null, 'future primary owner attestation');
assert.equal(build({ ...mapping, supplementary: { ...mapping.supplementary, verifiedAt: '2026-11-16T00:00:00Z' } }), null, 'future supplementary owner attestation');
assert.equal(build({ ...mapping, primary: { ...mapping.primary, workspaceId: otherPrimaryWorkspaceId } }), null, 'primary tenant mismatch');
assert.equal(build({ ...mapping, supplementary: { ...mapping.supplementary, workspaceId: otherSupplementaryWorkspaceId } }), null, 'supplementary tenant mismatch');
assert.equal(build({ ...mapping, primary: { ...mapping.primary, consentEventId: ' ' } }), null, 'missing primary consent event');
assert.equal(build({ ...mapping, supplementary: { ...mapping.supplementary, consentEventId: '' } }), null, 'missing supplementary consent event');
assert.equal(build({ ...mapping, primary: { ...mapping.primary, evidenceSha256: 'not-a-digest' } }), null, 'invalid primary evidence digest');
assert.equal(build({ ...mapping, supplementary: { ...mapping.supplementary, evidenceSha256: 'C'.repeat(64) } }), null, 'digest must be normalized lowercase hex');
assert.equal(build({ ...mapping, reviewEventId: '' }), null, 'missing review event');
assert.equal(build(mapping, [signal], audience, ''), null, 'missing explicit primary workspace');
assert.equal(build(mapping, [signal], audience, primaryWorkspaceId, ''), null, 'missing explicit supplementary workspace');
assert.equal(build(mapping, [signal], audience, 'primary-a', supplementaryWorkspaceId), null, 'malformed primary workspace UUID must fail closed');
assert.equal(build(mapping, [signal], audience, primaryWorkspaceId, 'target-a'), null, 'malformed supplementary workspace UUID must fail closed');

const snapshot = build(mapping);
assert.ok(snapshot, 'valid dual-owner attestation and audience yield pure snapshot');
assert.equal(snapshot.audienceSegmentCode, 'seller');
assert.equal(snapshot.audienceAlias, 'seller');
assert.equal(snapshot.signals.length, 1);

const growthSnapshot = build(mapping, [signal], { ...audience, segmentCode: 'growth' });
assert.ok(growthSnapshot);
assert.equal(growthSnapshot.audienceSegmentCode, 'growth');
assert.equal(growthSnapshot.audienceAlias, 'owner', 'growth resolves to owner without creating an owner audience segment');
assert.deepEqual(snapshot.unavailableMetrics, ['gross_margin', 'customer_count', 'repeat_purchase_rate'], 'missing KPI must not be invented');

const invalid: MarketingSignal[] = [
  { ...signal, value: Number.NaN },
  { ...signal, evidence: { ...evidence, sourceTable: '   ' } },
  { ...signal, evidence: { ...evidence, sourceRecordId: '   ' } },
  { ...signal, evidence: { ...evidence, sourceRecordId: '' } },
  { ...signal, evidence: { ...evidence, observedAt: 'invalid' } },
  { ...signal, periodStart: '2026-11-20', periodEnd: '2026-11-01' },
  { ...signal, unit: 'count' },
  { ...signal, metric: 'customer_count', value: 1.5, unit: 'count' },
  { ...signal, metric: 'gross_margin', value: 1.2, unit: 'ratio' },
  { ...signal, metric: 'repeat_purchase_rate', value: -0.1, unit: 'ratio' },
];
assert.equal(build(mapping, invalid)?.signals.length, 0, 'invalid evidence, values and units rejected');
assert.equal(build(mapping, null as unknown as MarketingSignal[]), null, 'malformed signals collection fails closed');
assert.equal(build(mapping, [null as unknown as MarketingSignal])?.signals.length, 0, 'null signal row is excluded without throwing');
assert.equal(build(mapping, [{ ...signal, evidence: null } as unknown as MarketingSignal])?.signals.length, 0, 'null evidence object is excluded without throwing');


const nilWorkspaceId = '00000000-0000-0000-0000-000000000000';
assert.equal(build({ ...mapping, primary: { ...mapping.primary, workspaceId: nilWorkspaceId } }, [signal], audience, nilWorkspaceId), null, 'nil primary UUID must fail closed even with matching evidence');
assert.equal(build({ ...mapping, supplementary: { ...mapping.supplementary, workspaceId: nilWorkspaceId } }, [signal], audience, primaryWorkspaceId, nilWorkspaceId), null, 'nil supplementary UUID must fail closed even with matching evidence');

assert.equal(buildMarketingIntelligenceSnapshot(Object.create(validInput)), null, 'inherited envelope rejected');
assert.equal(build(Object.create(mapping)), null, 'inherited mapping rejected');
assert.equal(build({ ...mapping, primary: Object.create(mapping.primary) }), null, 'inherited owner evidence rejected');
assert.equal(buildMarketingIntelligenceSnapshot({ ...validInput, get mapping() { throw new Error('getter must not run'); } }), null, 'accessor rejected');
assert.equal(build(mapping, [Object.create(signal)])?.signals.length, 0, 'inherited signal rejected');

assert.equal(isMappingAttested({ ...mapping, primary: { ...mapping.primary, ownerUserId: 'forbidden-mock-id' } } as unknown as DevelopmentMappingAttestation, primaryWorkspaceId, supplementaryWorkspaceId, now), false, 'legacy owner identity must be rejected');
assert.equal(isMappingAttested({ ...mapping, reviewedByUserId: 'forbidden-mock-reviewer' } as unknown as DevelopmentMappingAttestation, primaryWorkspaceId, supplementaryWorkspaceId, now), false, 'legacy reviewer identity must be rejected');
assert.equal(isMappingAttested({ ...mapping, supplementary: { ...mapping.supplementary, email: 'forbidden@example.invalid' } } as unknown as DevelopmentMappingAttestation, primaryWorkspaceId, supplementaryWorkspaceId, now), false, 'unknown personal field must be rejected');
assert.equal(isMappingAttested({ ...mapping, reviewEvidenceSha256: 'bad' }, primaryWorkspaceId, supplementaryWorkspaceId, now), false, 'invalid independent review digest must fail closed');

// Strict field allowlist: no person identifiers may transit the pure snapshot boundary.
assert.equal(buildMarketingIntelligenceSnapshot({ ...validInput, email: 'synthetic@example.invalid' }), null, 'unknown envelope field rejected');
assert.equal(buildMarketingIntelligenceSnapshot({ ...validInput, audience: { ...audience, ownerUserId: 'synthetic-id' } }), null, 'unknown audience field rejected');
const extraSignal = { ...signal, customerId: 'synthetic-id' };
const extraEvidence = { ...signal, evidence: { ...evidence, email: 'synthetic@example.invalid' } };
assert.equal(build(mapping, [extraSignal])?.signals.length, 0, 'unknown signal field rejected');
assert.equal(build(mapping, [extraEvidence])?.signals.length, 0, 'unknown evidence field rejected');
assert.deepEqual(build(mapping, [extraSignal, extraEvidence, signal])?.signals, [signal], 'valid aggregate preserved, invalid rows excluded');
assert.deepEqual(build(mapping, [extraSignal])?.unavailableMetrics, ['revenue', 'gross_margin', 'customer_count', 'repeat_purchase_rate'], 'rejected aggregate is not evidence');

console.log('PASS: CEO Back Office contract checks (dual owner evidence, expiry/revocation, audience, provenance)');

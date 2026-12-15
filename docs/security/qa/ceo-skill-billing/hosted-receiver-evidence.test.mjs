import assert from 'node:assert/strict';
import test from 'node:test';
import { assertHostedSkillEvidence } from './hosted-receiver-evidence.mjs';
const fixture = {
  "livemode": false,
  "account": "acct_ceoTest",
  "approvedAccount": "acct_ceoTest",
  "inventoryComplete": true,
  "isolatedProject": "abcdefghijklmnopqrst",
  "catalog": {
    "approved": true,
    "priceId": "price_1",
    "currency": "thb",
    "unitAmount": 19900,
    "expectedTotal": 19900
  },
  "destinations": [
    {
      "role": "legacy_plan",
      "id": "legacy",
      "enabled": true,
      "projectRef": "abcdefghijklmnopqrst",
      "account": "acct_ceoTest",
      "livemode": false,
      "eventApiVersion": "2026-11-18.endive",
      "deploymentVersion": "v_fixture",
      "expectedDeploymentHash": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "observedDeploymentHash": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "checkoutEvents": [
        "checkout.session.completed",
        "checkout.session.async_payment_succeeded"
      ]
    },
    {
      "role": "standalone_skill",
      "id": "skill",
      "enabled": true,
      "projectRef": "abcdefghijklmnopqrst",
      "account": "acct_ceoTest",
      "livemode": false,
      "eventApiVersion": "2026-11-18.endive",
      "deploymentVersion": "v_fixture",
      "expectedDeploymentHash": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "observedDeploymentHash": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "checkoutEvents": [
        "checkout.session.completed",
        "checkout.session.async_payment_succeeded"
      ]
    }
  ],
  "runs": {
    "samePriceSkill": {
      "paymentId": "pi_abc",
      "paymentStatus": "paid",
      "priceId": "price_1",
      "amount": 19900,
      "currency": "thb",
      "deliveries": [
        {
          "destination": "legacy",
          "eventId": "evt_1",
          "status": 200
        },
        {
          "destination": "skill",
          "eventId": "evt_1",
          "status": 200
        }
      ],
      "skillGrants": 1,
      "planChanges": 0,
      "planMessages": 0
    },
    "samePriceReplay": {
      "paymentId": "pi_abc",
      "paymentStatus": "paid",
      "priceId": "price_1",
      "amount": 19900,
      "currency": "thb",
      "deliveries": [
        {
          "destination": "legacy",
          "eventId": "evt_2",
          "status": 200
        },
        {
          "destination": "skill",
          "eventId": "evt_2",
          "status": 200
        }
      ],
      "skillGrants": 0,
      "planChanges": 0,
      "planMessages": 0
    },
    "unpaidSkill": {
      "paymentId": "pi_abc",
      "paymentStatus": "unpaid",
      "priceId": "price_1",
      "amount": 19900,
      "currency": "thb",
      "deliveries": [
        {
          "destination": "legacy",
          "eventId": "evt_3",
          "status": 200
        },
        {
          "destination": "skill",
          "eventId": "evt_3",
          "status": 200
        }
      ],
      "skillGrants": 0,
      "planChanges": 0,
      "planMessages": 0
    },
    "legacyPlan": {
      "paymentId": "pi_abc",
      "paymentStatus": "paid",
      "priceId": "price_1",
      "amount": 19900,
      "currency": "thb",
      "deliveries": [
        {
          "destination": "legacy",
          "eventId": "evt_4",
          "status": 200
        },
        {
          "destination": "skill",
          "eventId": "evt_4",
          "status": 200
        }
      ],
      "skillGrants": 0,
      "planChanges": 1,
      "planMessages": 1
    }
  }
};
test('same-price settlement in both isolated hosted receivers passes evidence model', () => {
  assert.equal(assertHostedSkillEvidence(fixture).verified,'hosted_sandbox_evidence_only');
});
for (const [name, mutate] of [
 ['wrong account',e=>e.approvedAccount='acct_wrong'],
 ['live event',e=>e.livemode=true],
 ['unapproved offer',e=>e.catalog.approved=false],
 ['unexpected enabled receiver',e=>e.destinations.push({...e.destinations[0],id:'third'})],
 ['stale deployed membership code',e=>e.destinations[0].observedDeploymentHash='b'.repeat(64)],
 ['paid Skill upgrades plan',e=>e.runs.samePriceSkill.planChanges=1],
 ['unpaid Skill grants access',e=>e.runs.unpaidSkill.skillGrants=1],
 ['replay grants again',e=>e.runs.samePriceReplay.skillGrants=1],
 ['legacy paid link no longer upgrades plan',e=>e.runs.legacyPlan.planChanges=0],
 ['reused event id does not prove an independent delivery',e=>e.runs.samePriceReplay.deliveries=e.runs.samePriceSkill.deliveries],
 ['unverified gross',e=>e.catalog.expectedTotal++],
]) test(name,()=>{ const e=structuredClone(fixture); mutate(e); assert.throws(()=>assertHostedSkillEvidence(e)); });

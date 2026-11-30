import assert from "node:assert/strict";
import { evaluateConversion, type ConversionInput } from "../src/server/domain/conversion-intelligence";
const input: ConversionInput = {
  currency: "THB", spendMinor: 100000, conversations: 48, evidenceComplete: true,
  purchases: [
    { orderId: "test-1", evidenceId: "receipt-1", revenueMinor: 199000, variableCostMinor: 119400 },
    { orderId: "test-2", evidenceId: "receipt-2", revenueMinor: 199000, variableCostMinor: 119400 },
  ],
};
const result = evaluateConversion(input);
assert.equal(result.status, "CALCULATED");
if (result.status !== "CALCULATED") throw new Error("Expected calculated result");
assert.equal(result.purchases, 2);
assert.equal(result.roas, 3.98);
assert.equal(result.contributionAfterAdsMinor, 59200);
assert.equal(result.breakEvenRoas, 2.5);
assert.equal(result.recommendation, "HOLD");
assert.equal(evaluateConversion({...input, evidenceComplete:false}).status, "UNVERIFIED");
assert.equal(evaluateConversion({...input, purchases:[input.purchases[0],input.purchases[0]]}).status, "UNVERIFIED");
assert.equal(evaluateConversion({...input, spendMinor:-1}).status, "UNVERIFIED");
assert.equal(evaluateConversion({...input, purchases:[]}).recommendation, "HOLD");
console.log("Conversion intelligence domain assertions passed");

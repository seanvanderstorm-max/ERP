import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9KN Discrepancy remedies awaiting approval", async () => {
  await checkBaseline("case-in-review-open", {"from": "in_review", "to": null, "title": "Discrepancy remedies awaiting approval"});
});

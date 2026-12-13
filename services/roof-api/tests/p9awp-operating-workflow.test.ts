import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AWP Weekly record movement \u00b7 Discrepancy remedies awaiting approval", async () => {
  await checkRecordMovement("case-in-review-open", "in_review", null);
});

import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AWM Weekly record movement \u00b7 Time to approve a discrepancy remedy", async () => {
  await checkRecordMovement("case-in-review-to-accepted", "in_review", "accepted");
});

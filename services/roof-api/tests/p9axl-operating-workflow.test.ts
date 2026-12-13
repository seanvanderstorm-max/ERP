import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AXL Weekly record movement \u00b7 Closeouts awaiting independent review", async () => {
  await checkRecordMovement("closeout-in-review-open", "in_review", null);
});

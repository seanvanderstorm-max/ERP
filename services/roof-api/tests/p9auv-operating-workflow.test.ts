import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AUV Weekly record movement \u00b7 Estimates waiting for pricing approval", async () => {
  await checkRecordMovement("estimate-in-review-open", "in_review", null);
});

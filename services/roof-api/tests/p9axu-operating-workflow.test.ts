import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AXU Weekly record movement \u00b7 Cost allocations awaiting approval", async () => {
  await checkRecordMovement("allocation-in-review-open", "in_review", null);
});

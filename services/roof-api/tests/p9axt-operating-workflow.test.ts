import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AXT Weekly record movement \u00b7 Cost allocations returned for recoding", async () => {
  await checkRecordMovement("allocation-in-review-to-draft", "in_review", "draft");
});

import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AXY Weekly record movement \u00b7 Cost changes awaiting review", async () => {
  await checkRecordMovement("change-in-review-open", "in_review", null);
});

import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AXJ Weekly record movement \u00b7 Closeout packets returned for missing support", async () => {
  await checkRecordMovement("closeout-in-review-to-draft", "in_review", "draft");
});

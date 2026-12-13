import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AXH Weekly record movement \u00b7 Time to assemble a job closeout", async () => {
  await checkRecordMovement("closeout-draft-to-in-review", "draft", "in_review");
});

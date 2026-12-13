import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AXM Weekly record movement \u00b7 Time to submit a job-cost source", async () => {
  await checkRecordMovement("source-draft-to-in-review", "draft", "in_review");
});

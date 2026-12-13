import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AXR Weekly record movement \u00b7 Time to submit a job-cost allocation", async () => {
  await checkRecordMovement("allocation-draft-to-in-review", "draft", "in_review");
});
